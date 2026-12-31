"""在主機上量推論切段：影片長度 × 切幾段 × 每段幾個執行緒。只用 CPU，不碰正在跑的網站。

用推論映像開一個用完即丟的容器，資源限制和 deploy/compose.yaml 相同，測試影片在容器裡產生。
全部跑完約 1 小時，先確認網站沒有人在分析。在 repo 根目錄用 PowerShell 執行：

  Get-Content deploy/bench_segments.py -Raw | ssh server "docker run --rm -i --network none --cpus 6 --memory 4g --memory-swap 4g ghcr.io/bongo044152/dragon-boat-website:prod taskset -c 0,2,4,6,8,10 /opt/model-venv/bin/python -" | Tee-Object bench.log

可用環境變數（docker run 的 -e）：
  BENCH_LENGTHS  幀數清單，預設 "300,900,2700,9000"（30fps：10 秒、30 秒、90 秒、5 分鐘）
  BENCH_CONFIGS  「段數x執行緒」清單，預設 "1x0,1x4,1x6,2x3,2x6,2x2,3x2,6x1"；執行緒 0 是照線上現況由套件決定
  BENCH_LONG     超過 BENCH_LONG_FRAMES（預設 2700）的影片只跑這幾種，預設 "1x0,1x6,2x3"
  BENCH_CLIP     改用真實的 720p 30fps 影片（要掛進容器），長度不足的項目會跳過
"""
import glob
import json
import os
import subprocess
import sys
import tempfile
import time

LENGTHS = [int(item) for item in os.getenv("BENCH_LENGTHS", "300,900,2700,9000").split(",")]
CONFIGS = os.getenv("BENCH_CONFIGS", "1x0,1x4,1x6,2x3,2x6,2x2,3x2,6x1")
LONG = os.getenv("BENCH_LONG", "1x0,1x6,2x3")
LONG_FRAMES = int(os.getenv("BENCH_LONG_FRAMES", "2700"))

# 每一段各開一個行程。頭尾多讀一幀，三幀輸入才和不切時相同
CHILD = r'''
import json, subprocess, sys, time
import cv2, numpy as np, torch
from ultralytics import YOLO
clip, weights, start, end, total, threads = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7])
cv2.setNumThreads(1)
model = YOLO(weights)
model([np.zeros((720, 1280, 3), np.uint8)], imgsz=960, device="cpu", verbose=False)
if threads:
    torch.set_num_threads(threads)
first, last = max(0, start - 1), min(total - 1, end)
pipe = subprocess.Popen(["ffmpeg", "-v", "error", "-i", clip, "-vf", f"select=between(n\\,{first}\\,{last})",
                         "-fps_mode", "passthrough", "-pix_fmt", "bgr24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
def read():
    image = np.frombuffer(pipe.stdout.read(1280 * 720 * 3), np.uint8).reshape(720, 1280, 3)
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
def inputs():
    frames, loaded = {}, first
    for i in range(start, end):
        while loaded <= min(total - 1, i + 1):
            frames[loaded] = read()
            loaded += 1
        yield cv2.merge([frames[max(0, i - 1)], frames[i], frames[min(total - 1, i + 1)]])
        frames.pop(i - 1, None)
def run(batch):
    for result in model(batch, imgsz=960, conf=0.25, max_det=1, device="cpu", verbose=False):
        rows.append(result.keypoints.xy[0].cpu().numpy().ravel().tolist() if len(result.boxes) else None)
rows, batch, began = [], [], time.time()
for item in inputs():
    batch.append(item)
    if len(batch) == 8:
        run(batch)
        batch = []
if batch:
    run(batch)
pipe.wait()
try:
    import resource
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
except ImportError:  # Windows
    import ctypes
    from ctypes import wintypes
    class Counters(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [(name, ctypes.c_size_t) for name in "abcdefgh"]
    counters = Counters(cb=ctypes.sizeof(Counters))
    ctypes.windll.kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    ctypes.windll.psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
    ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb)
    peak = counters.a / 1024 / 1024  # a 是 PeakWorkingSetSize
print(json.dumps({"start": start, "rows": rows, "threads": torch.get_num_threads(), "peak": peak,
                  "infer": time.time() - began}))
'''


def run(clip, weights, frames, parts, threads):
    """回傳 (總秒數, 各段結果)；有任何一段失敗時結果是結束代碼。"""
    size = frames // parts
    began = time.time()
    children = [subprocess.Popen(
        [sys.executable, "-c", CHILD, clip, weights, str(index * size),
         str(frames if index == parts - 1 else (index + 1) * size), str(frames), str(threads)],
        stdout=subprocess.PIPE, text=True) for index in range(parts)]
    outputs = [child.communicate()[0].strip().splitlines() for child in children]
    wall = time.time() - began
    if any(child.returncode for child in children):
        return wall, [child.returncode for child in children]
    return wall, sorted((json.loads(lines[-1]) for lines in outputs), key=lambda item: item["start"])


def main():
    weights = os.getenv("BENCH_WEIGHTS") or sorted(glob.glob("/opt/dragon-model/*.pt"))[0]
    given = os.getenv("BENCH_CLIP")
    with tempfile.TemporaryDirectory() as folder:
        clip = given or os.path.join(folder, "bench.mp4")
        if not given:
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
                            "-frames:v", str(max(LENGTHS)), "-pix_fmt", "yuv420p", clip], check=True)
        available = int(subprocess.check_output(
            ["ffprobe", "-v", "error", "-count_packets", "-select_streams", "v:0",
             "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", clip], text=True).strip().rstrip(","))
        print(f"權重 {os.path.basename(weights)}，影片 {'真實' if given else '合成'} {available} 幀", flush=True)
        # total 是整個工作的秒數（含載入模型），infer 是最慢那一段純推論的秒數
        print("幀數,段數,每段執行緒,總秒數,推論秒數,推論fps,記憶體MB,比線上現況快%,不同幀", flush=True)
        for frames in LENGTHS:
            if frames > available:
                print(f"{frames},跳過：影片不夠長", flush=True)
                continue
            names = (LONG if frames > LONG_FRAMES else CONFIGS).split(",")
            base = reference = None
            # 最後再量一次第一種配方，看機器本身的誤差
            for name in names + names[:1]:
                parts, threads = map(int, name.split("x"))
                wall, outputs = run(clip, weights, frames, parts, threads)
                if outputs and isinstance(outputs[0], int):
                    print(f"{frames},{parts},{threads},失敗（代碼 {outputs}，-9 通常是記憶體不足）", flush=True)
                    continue
                rows = [row for item in outputs for row in item["rows"]]
                base = base or wall
                reference = reference or rows
                # 執行緒數不同會有極小的浮點差，超過 0.5 像素才算不同
                different = sum((a is None) != (b is None) or bool(a and max(abs(x - y) for x, y in zip(a, b)) > 0.5)
                                for a, b in zip(rows, reference)) + abs(len(rows) - len(reference))
                infer = max(item["infer"] for item in outputs)
                print(f"{frames},{parts},{outputs[0]['threads']},{wall:.1f},{infer:.1f},{frames / infer:.1f},"
                      f"{sum(item['peak'] for item in outputs):.0f},{100 * (1 - wall / base):.0f},{different}", flush=True)


if __name__ == "__main__":
    main()
