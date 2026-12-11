import logging
import os
import subprocess
import sys
from pathlib import Path
from threading import Event, Thread

from .accounts import database
from .jobs import job_folder


logger = logging.getLogger("uvicorn.error")


def claim_job():
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        job = db.execute("SELECT id, COALESCE(trail_frames, 25) FROM jobs WHERE status = 'queued' ORDER BY rowid LIMIT 1").fetchone()
        if job:
            db.execute("UPDATE jobs SET status = 'processing' WHERE id = ?", (job[0],))
            return (job[0], job[1], False)
        redraw = db.execute("SELECT id, redraw_frames FROM jobs WHERE redraw_status = 'queued' ORDER BY rowid LIMIT 1").fetchone()
        if redraw:
            db.execute("UPDATE jobs SET redraw_status = 'processing' WHERE id = ?", (redraw[0],))
            return (redraw[0], redraw[1], True)


def run_job(executable, job_id, trail_frames, redraw):
    folder = job_folder(job_id)
    raw = folder / "model-output.mp4"
    temporary = folder / "result.tmp.mp4"
    try:
        # 引數以陣列傳遞。執行檔由部署者設定，瀏覽器只提供影片。
        command = [sys.executable, executable] if Path(executable).suffix == ".py" else [executable]
        subprocess.run([*command, str(folder / "input.mp4"), str(raw)],
                       check=True, timeout=900, stdin=subprocess.DEVNULL,
                       env={**os.environ, "DRAGON_TRAIL_FRAMES": str(trail_frames),
                            "DRAGON_REDRAW_ONLY": "1" if redraw else "0"})
        if redraw:
            if not raw.stat().st_size:
                raise OSError("Empty redraw")
            raw.replace(folder / "result.mp4")
            return
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-y", "-i", str(raw),
            "-map", "0:V:0", "-map", "0:a:0?", "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-threads", "2", "-c:a", "aac", "-movflags", "+faststart", str(temporary),
        ], check=True, timeout=300)
        if not temporary.stat().st_size:
            raise OSError("Empty result")
        temporary.replace(folder / "result.mp4")
    finally:
        temporary.unlink(missing_ok=True)
        raw.unlink(missing_ok=True)


def work(executable, stop):
    while not stop.is_set():
        try:
            job = claim_job()
            if job:
                job_id, trail_frames, redraw = job
                status = "failed"
                try:
                    run_job(executable, job_id, trail_frames, redraw)
                    status = "succeeded"
                except (OSError, subprocess.SubprocessError):
                    logger.exception("Analysis failed for job %s", job_id)
                with database() as db:
                    if redraw and status == "succeeded":
                        db.execute("UPDATE jobs SET trail_frames = ?, redraw_status = NULL WHERE id = ?", (trail_frames, job_id))
                    elif redraw:
                        db.execute("UPDATE jobs SET redraw_status = 'failed' WHERE id = ?", (job_id,))
                    else:
                        db.execute("UPDATE jobs SET status = ? WHERE id = ?", (status, job_id))
                continue
        except Exception:
            logger.exception("Analysis worker could not process its queue")
        stop.wait(1)


def start_worker():
    stop = Event()
    if executable := os.getenv("DRAGON_MODEL_EXECUTABLE"):
        # 部署以單一 Uvicorn worker 執行。中斷的任務可由使用者重試。
        with database() as db:
            db.execute("UPDATE jobs SET status = 'failed' WHERE status = 'processing'")
            db.execute("UPDATE jobs SET redraw_status = 'queued' WHERE redraw_status = 'processing'")
        Thread(target=work, args=(executable, stop), daemon=True).start()
    return stop
