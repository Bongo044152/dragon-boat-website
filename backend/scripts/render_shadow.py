"""Redraw the paddle trail from unchanged, smoothed model coordinates."""
import csv
import json
import subprocess
from collections import deque

import cv2
import numpy as np


def draw_shadow(frame, trail):
    points = np.array(trail).reshape(-1, 2)
    x0, y0 = np.maximum(points.min(0) - 4, 0)
    x1, y1 = np.minimum(points.max(0) + 5, (frame.shape[1], frame.shape[0]))
    if x1 <= x0 or y1 <= y0:
        return

    mask = np.zeros((y1 - y0, x1 - x0), np.uint8)
    offset = np.array([x0, y0])
    for age, (start, end) in enumerate(trail, 1):
        cv2.line(mask, tuple(start - offset), tuple(end - offset),
                 255 * age // len(trail), 3, cv2.LINE_AA)
    region = frame[y0:y1, x0:x1]
    opacity = mask[..., None].astype(np.float32) / 255
    region[:] = region * (1 - opacity) + np.array([0, 255, 255], np.float32) * opacity


def render_shadow(source, table, output, scale):
    info = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,avg_frame_rate", "-of", "json", str(source),
    ]))["streams"][0]
    width, height = info["width"], info["height"]
    decode = ["ffmpeg", "-nostdin", "-v", "error", "-i", str(source),
              "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    encode = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24",
              "-s", f"{width}x{height}", "-r", info["avg_frame_rate"], "-i", "-",
              "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2",
              "-movflags", "+faststart", str(output)]
    trail = deque(maxlen=25)
    fields = ("p1x_sg", "p1y_sg", "p2x_sg", "p2y_sg")
    with table.open(newline="", encoding="utf-8") as rows, \
            subprocess.Popen(decode, stdout=subprocess.PIPE) as decoder, \
            subprocess.Popen(encode, stdin=subprocess.PIPE) as encoder:
        try:
            for row in csv.DictReader(rows):
                buffer = decoder.stdout.read(width * height * 3)
                if len(buffer) != width * height * 3:
                    raise ValueError("The source has fewer frames than the model output")
                frame = np.frombuffer(buffer, np.uint8).reshape(height, width, 3).copy()
                if row["detected"] == "1":
                    endpoints = np.array([float(row[field]) for field in fields]).reshape(2, 2)
                    midpoint = endpoints.mean(axis=0)
                    trail.append(np.rint(midpoint + (endpoints - midpoint) * scale).astype(int))
                    draw_shadow(frame, trail)
                    start, end = endpoints.astype(int)
                    cv2.circle(frame, tuple(start), 7, (0, 0, 255), -1)
                    cv2.circle(frame, tuple(end), 7, (255, 0, 0), -1)
                else:
                    trail.clear()
                    cv2.putText(frame, "NO DETECTION", (20, 50), cv2.FONT_HERSHEY_SIMPLEX,
                                1.2, (0, 0, 255), 3)
                encoder.stdin.write(frame.tobytes())
            encoder.stdin.close()
            if encoder.wait():
                raise OSError("Shadow video encoding failed")
        finally:
            if decoder.poll() is None:
                decoder.terminate()
            if encoder.poll() is None:
                encoder.terminate()
