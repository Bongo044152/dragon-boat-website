import asyncio
import csv
import json
import logging
import math
import os
import signal
import sys
from pathlib import Path
from time import monotonic

from . import notify, store
from .jobs import RESULT_SECONDS, log_timing


logger = logging.getLogger("uvicorn.error")
MAX_FRAMES = 36_000


async def command(*args, timeout, output=False, env=None):
    process = await asyncio.create_subprocess_exec(
        *args, stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE if output else asyncio.subprocess.DEVNULL,
        start_new_session=True, env=env,
    )
    try:
        async with asyncio.timeout(timeout):
            stdout, _ = await process.communicate()
        if process.returncode:
            raise OSError("Video processing command failed")
        return stdout
    finally:
        if process.returncode is None:
            await kill_tree(process)
            await process.communicate()


async def kill_tree(process):
    """連同子行程一起結束。正式環境是 Linux；Windows 沒有 killpg，本機開發時改用 taskkill。"""
    if sys.platform == "win32":
        killer = await asyncio.create_subprocess_exec(
            "taskkill", "/F", "/T", "/PID", str(process.pid),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        await killer.wait()
        return
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


async def video_timeline(source):
    data = json.loads(await command(
        "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
        "-enable_drefs", "0", "-threads", "1", "-select_streams", "V:0",
        "-show_entries", "frame=best_effort_timestamp_time:format=start_time:stream=width,height:stream_side_data=rotation",
        "-of", "json", str(source), timeout=90, output=True,
    ))
    timestamps = data["frames"]
    if not timestamps or len(timestamps) > MAX_FRAMES:
        raise ValueError("Unsupported frame count")
    start = float(data["format"].get("start_time", "0"))
    times = [round(float(frame["best_effort_timestamp_time"]) - start, 6) for frame in timestamps]
    if not all(math.isfinite(value) for value in times):
        raise ValueError("Invalid frame time")
    video = data["streams"][0]
    width, height = video["width"], video["height"]
    rotation = next((side["rotation"] for side in video.get("side_data_list", []) if "rotation" in side), 0)
    if rotation % 90:
        raise ValueError("Unsupported frame rotation")
    if rotation % 180:
        width, height = height, width
    return times, width, height


def read_points(times, width, height, table):
    fields = ("p1x_sg", "p1y_sg", "p2x_sg", "p2y_sg", "p1x", "p1y", "p2x", "p2y")
    frames, raw_frames, confidence = [], [], []
    with table.open(newline="", encoding="utf-8-sig") as raw:
        rows = csv.DictReader(raw)
        if not set((*fields, "detected")).issubset(rows.fieldnames or []):
            raise ValueError("Invalid point columns")
        for row, at in zip(rows, times, strict=True):
            if row["detected"] == "1":
                coords = [round(float(row[field]), 2) for field in fields]
                if not all(math.isfinite(value) for value in coords):
                    raise ValueError("Invalid coordinates")
                frames.append([at, *coords[:4]])
                raw_frames.append([at, *coords[4:]])
                score = float(row.get("conf") or 1)
                confidence.append(round(score, 3) if math.isfinite(score) else 1.0)
            else:
                frames.append([at])
                raw_frames.append([at])
                confidence.append(0.0)
    return {"width": width, "height": height, "frames": frames, "raw_frames": raw_frames, "confidence": confidence}


async def run_job(jobs, job):
    source = job.folder / "input.mp4"
    table = job.folder / "paddle-points.csv"
    executable = jobs.executable
    model = [sys.executable, executable] if Path(executable).suffix == ".py" else [executable]
    expired = False
    result = None
    log_timing(job.id, "queue", job.queued_at)
    try:
        started = monotonic()
        times, width, height = await video_timeline(source)
        log_timing(job.id, "scan_timestamps", started)
        job.phase = "inference"
        job.total_frames = len(times)
        started = monotonic()
        await command(*model, str(source), str(table), timeout=900, env={
            **os.environ, "DRAGON_PROGRESS_FILE": str(job.folder / "progress"),
            "DRAGON_TOTAL_FRAMES": str(job.total_frames), "DRAGON_JOB_ID": job.id,
            "DRAGON_FRAME_WIDTH": str(width), "DRAGON_FRAME_HEIGHT": str(height),
        })
        log_timing(job.id, "model_process", started)
        job.phase = "finalizing"
        started = monotonic()
        result = read_points(times, width, height, table)
        log_timing(job.id, "align_points", started)
    except asyncio.CancelledError:
        expired = True
    except (OSError, TimeoutError, ValueError, KeyError, IndexError, csv.Error):
        logger.warning("Analysis did not produce usable video coordinates.", exc_info=True)
    finally:
        started = monotonic()
        # 成功時只留原片供回饋沿用，失敗或取消則全部清掉
        if expired or result is None or not jobs.keep_video(job):
            if not jobs.cleanup(job.folder):
                result = None
        log_timing(job.id, "cleanup", started)
        log_timing(job.id, "server_total_" + ("cancelled" if expired else "ready" if result is not None else "failed"), job.started_at)
    outcome = "cancelled" if expired else "succeeded" if result is not None else "failed"
    if expired:
        jobs.items.pop(job.id, None)
    else:
        job.result = result
        job.expires = monotonic() + RESULT_SECONDS
        job.status = outcome
    with store.database() as db:
        db.execute("INSERT INTO analysis(status, duration_s, frames) VALUES (?, ?, ?)",
                   (outcome, round(monotonic() - job.started_at, 1), job.total_frames))
    if outcome == "failed":
        notify.event("analysis_failed", "分析失敗", notify.ORANGE,
                     [("耗時", f"{monotonic() - job.started_at:.0f} 秒"), ("幀數", str(job.total_frames))])
