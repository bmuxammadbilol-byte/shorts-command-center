"""Remove burned-in text and captions from a video clip.

Used by tools/text_remover.ipynb (Google Colab, free GPU). It can also run on any
machine with an NVIDIA GPU:

    python text_remover.py input.mp4 output.mp4 --mode auto

How it works
1. Detect: EasyOCR's text detector (CRAFT) looks at every few frames and marks
   where text is. Each frame gets a mask from the detections around it.
2. Crop: the rows that ever contain text are grouped into horizontal bands.
   Only those bands (plus some picture above and below for context) go to the
   AI, so the rest of the frame stays untouched at full quality.
3. Inpaint: ProPainter (a video inpainting model) fills the masked pixels using
   what it sees in nearby frames, so the fill stays steady from frame to frame.
4. Rebuild: the filled pixels are blended back into the original frames only
   inside the mask, and the original audio is copied onto the new video.
"""
import argparse
import glob
import json
import math
import os
import shutil
import subprocess
import sys
import time

import cv2
import numpy as np

PROPAINTER_DIR = os.environ.get("PROPAINTER_DIR", "/content/ProPainter")
WORK_DIR = os.environ.get("TEXT_REMOVER_WORK", "/tmp/text_remover_work")

_reader = None


def log(msg):
    print(msg, flush=True)


# ---------------------------------------------------------------- video info

def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path],
        capture_output=True, text=True, check=True).stdout
    info = json.loads(out)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    has_audio = any(s["codec_type"] == "audio" for s in info["streams"])
    num, den = (v.get("avg_frame_rate") or v.get("r_frame_rate") or "30/1").split("/")
    fps = float(num) / float(den or 1) if float(num) else 30.0
    dur = float(info["format"].get("duration") or v.get("duration") or 0)
    return {"fps": fps, "has_audio": has_audio, "duration": dur}


def normalize(src, dst, fps, max_seconds=None):
    """Re-encode to constant frame rate, nearly lossless, so frames line up with
    the audio and OpenCV reads every frame. Phone clips are often variable rate."""
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", src]
    if max_seconds:
        cmd += ["-t", str(max_seconds)]
    cmd += ["-vf", f"fps={fps:.6f}", "-an", "-c:v", "libx264", "-preset", "veryfast",
            "-crf", "10", "-pix_fmt", "yuv420p", dst]
    subprocess.run(cmd, check=True)


def frame_count(path):
    cap = cv2.VideoCapture(path)
    n = 0
    while cap.grab():
        n += 1
    cap.release()
    return n


def read_frames(path):
    cap = cv2.VideoCapture(path)
    while True:
        ok, f = cap.read()
        if not ok:
            break
        yield f
    cap.release()


# ---------------------------------------------------------------- detection

def get_reader():
    global _reader
    if _reader is None:
        import easyocr
        import torch
        _reader = easyocr.Reader(["en"], gpu=torch.cuda.is_available(), verbose=False)
    return _reader


def detect_boxes(frame, sensitivity=0.5):
    """Return text boxes [x0, y0, x1, y1] in pixels for one BGR frame.
    sensitivity 0..1: higher finds fainter or more stylised text."""
    reader = get_reader()
    h, w = frame.shape[:2]
    canvas = min(1600, max(h, w))
    text_th = 0.75 - 0.4 * sensitivity      # 0.75 .. 0.35
    low = 0.45 - 0.25 * sensitivity          # 0.45 .. 0.20
    horiz, free = reader.detect(frame[:, :, ::-1], text_threshold=text_th, low_text=low,
                                link_threshold=0.3, canvas_size=canvas, mag_ratio=1.0,
                                width_ths=0.7, add_margin=0.1)
    boxes = []
    for x0, x1, y0, y1 in (horiz[0] if horiz else []):
        boxes.append([x0, y0, x1, y1])
    for pts in (free[0] if free else []):
        pts = np.array(pts)
        boxes.append([pts[:, 0].min(), pts[:, 1].min(), pts[:, 0].max(), pts[:, 1].max()])
    out = []
    for x0, y0, x1, y1 in boxes:
        x0, x1 = max(0, int(x0)), min(w, int(math.ceil(x1)))
        y0, y1 = max(0, int(y0)), min(h, int(math.ceil(y1)))
        if x1 - x0 >= 4 and y1 - y0 >= 4:
            out.append([x0, y0, x1, y1])
    return out


def pct_box(box_pct, w, h):
    """box_pct = (left, top, right, bottom) in percent of the frame."""
    l, t, r, b = box_pct
    return [int(w * l / 100), int(h * t / 100), int(math.ceil(w * r / 100)), int(math.ceil(h * b / 100))]


def inside(box, area):
    """Keep the part of box inside area, or None."""
    x0, y0 = max(box[0], area[0]), max(box[1], area[1])
    x1, y1 = min(box[2], area[2]), min(box[3], area[3])
    return [x0, y0, x1, y1] if x1 > x0 and y1 > y0 else None


def plan_masks(video, n, w, h, mode, box_pct, sensitivity, every):
    """Return a list of n box lists (one per frame) to erase."""
    area = pct_box(box_pct, w, h)
    if mode == "box":
        return [[area] for _ in range(n)]
    samples = {}
    cap = cv2.VideoCapture(video)
    t0 = time.time()
    for i in range(n):
        if i % every == 0 or i == n - 1:
            ok, f = cap.read()
            if not ok:
                break
            bx = detect_boxes(f, sensitivity)
            if mode == "auto_in_box":
                bx = [b for b in (inside(b, area) for b in bx) if b]
            samples[i] = bx
            if len(samples) % 50 == 0:
                log(f"  looked at {i + 1}/{n} frames ({time.time() - t0:.0f}s)")
        else:
            cap.grab()
    cap.release()
    keys = sorted(samples)
    per_frame = []
    for i in range(n):
        # frames between two checks get the text from both checks, so text
        # that appears or disappears in between is still covered
        before = max((k for k in keys if k <= i), default=None)
        after = min((k for k in keys if k >= i), default=None)
        nb = list(samples.get(before, []))
        if after != before:
            nb += samples.get(after, [])
        per_frame.append(nb)
    return per_frame


def pad_box(b, w, h, pad_scale):
    bh = b[3] - b[1]
    p = int(max(4, pad_scale * bh))
    return [max(0, b[0] - p), max(0, b[1] - p), min(w, b[2] + p), min(h, b[3] + p)]


def boxes_to_mask(boxes, w, h, pad_scale):
    m = np.zeros((h, w), np.uint8)
    for b in boxes:
        x0, y0, x1, y1 = pad_box(b, w, h, pad_scale)
        m[y0:y1, x0:x1] = 255
    return m


def find_bands(per_frame, w, h, pad_scale):
    """Group the rows that ever hold text into horizontal bands with context."""
    rows = np.zeros(h, bool)
    for boxes in per_frame:
        for b in boxes:
            x0, y0, x1, y1 = pad_box(b, w, h, pad_scale)
            rows[y0:y1] = True
    gap = max(24, h // 40)
    bands, y = [], 0
    while y < h:
        if rows[y]:
            s = y
            while y < h and (rows[y] or rows[y:y + gap].any()):
                y += 1
            bands.append([s, y])
        y += 1
    out = []
    for s, e in bands:
        ctx = max(48, (e - s) // 2)
        s2, e2 = max(0, s - ctx), min(h, e + ctx)
        if out and s2 <= out[-1][1]:
            out[-1][1] = e2
        else:
            out.append([s2, e2])
    return out


# ---------------------------------------------------------------- inpainting

def proc_size(cw, ch, max_pixels):
    s = min(1.0, math.sqrt(max_pixels / float(cw * ch)))
    pw = max(64, int(cw * s) // 8 * 8)
    ph = max(64, int(ch * s) // 8 * 8)
    return pw, ph


def run_propainter(frames_dir, masks_dir, out_dir, fp16=True, subvideo=60):
    cmd = [sys.executable, os.path.join(PROPAINTER_DIR, "inference_propainter.py"),
           "--video", frames_dir, "--mask", masks_dir, "--output", out_dir,
           "--save_frames", "--mask_dilation", "4", "--subvideo_length", str(subvideo),
           "--neighbor_length", "10", "--ref_stride", "10"]
    if fp16:
        cmd.append("--fp16")
    r = subprocess.run(cmd, cwd=PROPAINTER_DIR, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError("ProPainter failed:\n" + (r.stderr or r.stdout)[-3000:])
    res = sorted(glob.glob(os.path.join(out_dir, "*", "frames", "*.png")))
    return [cv2.imread(p) for p in res]


def inpaint_band(video, per_frame, band, w, h, pad_scale, max_pixels, chunk, overlap, fp16, tag):
    """Return {frame_index: filled crop (band size, BGR)} for frames that need it."""
    y0, y1 = band
    cw, ch = w, y1 - y0
    pw, ph = proc_size(cw, ch, max_pixels)
    n = len(per_frame)
    need = [any(inside(pad_box(b, w, h, pad_scale), [0, y0, w, y1]) for b in boxes) for boxes in per_frame]
    if not any(need):
        return {}
    base = os.path.join(WORK_DIR, tag)
    fdir, mdir = os.path.join(base, "frames"), os.path.join(base, "masks")
    shutil.rmtree(base, ignore_errors=True)
    os.makedirs(fdir)
    os.makedirs(mdir)
    for i, f in enumerate(read_frames(video)):
        if i >= n:
            break
        crop = cv2.resize(f[y0:y1], (pw, ph), interpolation=cv2.INTER_AREA)
        m = boxes_to_mask(per_frame[i], w, h, pad_scale)[y0:y1]
        m = cv2.resize(m, (pw, ph), interpolation=cv2.INTER_NEAREST)
        cv2.imwrite(os.path.join(fdir, f"{i:05d}.png"), crop)
        cv2.imwrite(os.path.join(mdir, f"{i:05d}.png"), m)

    # time chunks with overlap; skip chunks that have no text in this band
    step = chunk - overlap
    starts = list(range(0, max(1, n - overlap), step))
    result = {}
    t0 = time.time()
    for ci, s in enumerate(starts):
        e = min(n, s + chunk)
        if not any(need[s:e]):
            continue
        cdir = os.path.join(base, f"c{ci}")
        cf, cm, co = os.path.join(cdir, "f"), os.path.join(cdir, "m"), os.path.join(cdir, "o")
        os.makedirs(cf)
        os.makedirs(cm)
        for i in range(s, e):
            os.symlink(os.path.join(fdir, f"{i:05d}.png"), os.path.join(cf, f"{i:05d}.png"))
            os.symlink(os.path.join(mdir, f"{i:05d}.png"), os.path.join(cm, f"{i:05d}.png"))
        if e - s < 3:  # ProPainter needs a few frames; pad by repeating the last one
            for k in range(e - s, 3):
                os.symlink(os.path.join(fdir, f"{e - 1:05d}.png"), os.path.join(cf, f"{s + k:05d}.png"))
                os.symlink(os.path.join(mdir, f"{e - 1:05d}.png"), os.path.join(cm, f"{s + k:05d}.png"))
        outs = run_propainter(cf, cm, co, fp16=fp16)[: e - s]
        for k, o in enumerate(outs):
            i = s + k
            o = cv2.resize(o, (cw, ch), interpolation=cv2.INTER_CUBIC)
            if i in result:  # overlap with the previous chunk: cross-fade
                prev_end = min(n, starts[ci - 1] + chunk)
                a = (prev_end - i) / float(overlap + 1)
                result[i] = cv2.addWeighted(result[i], a, o, 1 - a, 0)
            else:
                result[i] = o
        shutil.rmtree(cdir, ignore_errors=True)
        log(f"  part {ci + 1}/{len(starts)} done ({time.time() - t0:.0f}s)")
    shutil.rmtree(base, ignore_errors=True)
    return result


# ---------------------------------------------------------------- main

def remove_text(src, dst, mode="auto", box_pct=(0, 0, 100, 100), sensitivity=0.5,
                pad_scale=0.35, every=3, max_pixels=420_000, chunk=120, overlap=10,
                fp16=True, preview_seconds=None, crf=16):
    """Clean one video. mode: 'auto' (all text), 'auto_in_box' (text inside the
    box only) or 'box' (erase the box on every frame). Returns dst."""
    t_start = time.time()
    os.makedirs(WORK_DIR, exist_ok=True)
    info = probe(src)
    fps = info["fps"]
    norm = os.path.join(WORK_DIR, "input_cfr.mp4")
    log("1/4 Preparing the video...")
    normalize(src, norm, fps, preview_seconds)
    n = frame_count(norm)
    cap = cv2.VideoCapture(norm)
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    log(f"   {w}x{h}, {n} frames, {fps:.2f} fps")

    log("2/4 Finding the text...")
    per_frame = plan_masks(norm, n, w, h, mode, box_pct, sensitivity, every)
    bands = find_bands(per_frame, w, h, pad_scale)
    with_text = sum(1 for b in per_frame if b)
    log(f"   text on {with_text}/{n} frames, {len(bands)} area(s) to clean")

    log("3/4 AI is filling in the text areas (the slow part)...")
    filled = []
    for bi, band in enumerate(bands):
        log(f"  area {bi + 1}/{len(bands)} (rows {band[0]}-{band[1]})")
        filled.append(inpaint_band(norm, per_frame, band, w, h, pad_scale, max_pixels,
                                   chunk, overlap, fp16, f"band{bi}"))

    log("4/4 Putting the video back together with the sound...")
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    cmd = ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
           "-s", f"{w}x{h}", "-r", f"{fps:.6f}", "-i", "-"]
    if info["has_audio"]:
        cmd += ["-i", src, "-map", "0:v", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k", "-shortest"]
    cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", str(crf), "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", dst]
    enc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    k = max(3, int(min(w, h) / 200))
    for i, f in enumerate(read_frames(norm)):
        if i >= n:
            break
        if per_frame[i]:
            m = boxes_to_mask(per_frame[i], w, h, pad_scale)
            m = cv2.dilate(m, np.ones((k, k), np.uint8))
            alpha = cv2.GaussianBlur(m, (0, 0), k).astype(np.float32)[..., None] / 255.0
            for band, res in zip(bands, filled):
                if i in res:
                    y0, y1 = band
                    a = alpha[y0:y1]
                    f[y0:y1] = (res[i] * a + f[y0:y1] * (1 - a)).astype(np.uint8)
        enc.stdin.write(f.tobytes())
    enc.stdin.close()
    enc.wait()
    if enc.returncode != 0:
        raise RuntimeError("ffmpeg could not write the video")
    os.remove(norm)
    log(f"Done in {time.time() - t_start:.0f}s -> {dst}")
    return dst


def preview(src, mode="auto", box_pct=(0, 0, 100, 100), sensitivity=0.5, pad_scale=0.35, shots=4):
    """Return a picture (BGR) of a few frames with what will be erased in red."""
    cap = cv2.VideoCapture(src)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    tiles = []
    for k in range(shots):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int((k + 0.5) * n / shots))
        ok, f = cap.read()
        if not ok:
            continue
        h, w = f.shape[:2]
        area = pct_box(box_pct, w, h)
        if mode == "box":
            boxes = [area]
        else:
            boxes = detect_boxes(f, sensitivity)
            if mode == "auto_in_box":
                boxes = [b for b in (inside(b, area) for b in boxes) if b]
        m = boxes_to_mask(boxes, w, h, pad_scale)
        over = f.copy()
        over[m > 0] = (0.45 * over[m > 0] + 0.55 * np.array([0, 0, 255])).astype(np.uint8)
        if mode != "auto":
            cv2.rectangle(over, tuple(area[:2]), (area[2] - 1, area[3] - 1), (0, 255, 255), max(2, w // 300))
        s = 480.0 / h
        tiles.append(cv2.resize(over, (int(w * s), 480)))
    cap.release()
    return np.hstack(tiles) if tiles else None


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--mode", default="auto", choices=["auto", "auto_in_box", "box"])
    ap.add_argument("--box", default="0,0,100,100", help="left,top,right,bottom in percent")
    ap.add_argument("--sensitivity", type=float, default=0.5)
    ap.add_argument("--pad", type=float, default=0.35)
    ap.add_argument("--every", type=int, default=3)
    ap.add_argument("--max-pixels", type=int, default=420_000)
    ap.add_argument("--chunk", type=int, default=120)
    ap.add_argument("--no-fp16", action="store_true")
    ap.add_argument("--preview-seconds", type=float)
    a = ap.parse_args()
    remove_text(a.src, a.dst, a.mode, tuple(float(x) for x in a.box.split(",")), a.sensitivity,
                a.pad, a.every, a.max_pixels, a.chunk, 10, not a.no_fp16, a.preview_seconds)
