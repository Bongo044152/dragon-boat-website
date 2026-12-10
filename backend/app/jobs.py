import asyncio
import json
import os
import shutil
import subprocess
import uuid
from pathlib import Path

from fastapi import HTTPException, Request
from starlette.concurrency import run_in_threadpool

from .accounts import DEFAULT_DB, database


MAX_UPLOAD_BYTES = 512 * 1024 * 1024
UPLOAD_LIMIT = asyncio.Semaphore(2)
MAX_PENDING_JOBS = 8


def job_folder(job_id):
    return Path(os.getenv("DRAGON_UPLOAD_DIR", DEFAULT_DB.parent / "uploads")).resolve() / job_id


def initialize_jobs():
    with database() as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(username),
                status TEXT NOT NULL, size_bytes INTEGER NOT NULL
            )
        """)


def check_video(path: Path):
    try:
        metadata = subprocess.run([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
            "-enable_drefs", "0", "-select_streams", "V:0", "-show_entries",
            "stream=width,height:format=duration", "-of", "json", str(path),
        ], capture_output=True, check=True, timeout=20)
        info = json.loads(metadata.stdout)
        video = info["streams"][0]
        width, height = video["width"], video["height"]
        duration = float(info["format"]["duration"])
        if min(width, height) > 1080 or max(width, height) > 1920 or duration > 300:
            raise HTTPException(422, "請選擇最長 5 分鐘、畫質不超過 1080p 的影片。")
        if not duration > 0:
            raise ValueError("Missing duration")
        process = subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file",
            "-f", "mov", "-enable_drefs", "0", "-threads", "2", "-i", str(path),
            "-map", "0:V:0", "-an", "-frames:v", "1", "-c:v", "wrapped_avframe",
            "-f", "framehash", "-",
        ], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20)
    except FileNotFoundError as exc:
        raise HTTPException(503, "伺服器尚未安裝 FFmpeg。") from exc
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(422, "影片讀取逾時，請重新選檔。") from exc
    except (ValueError, KeyError, IndexError, subprocess.CalledProcessError) as exc:
        raise HTTPException(422, "無法讀取 MP4 的影像，請檢查檔案或重新匯出。") from exc
    if process.returncode or not any(line and not line.startswith(b"#") for line in process.stdout.splitlines()):
        raise HTTPException(422, "無法讀取 MP4 的影像，請檢查檔案或重新匯出。")


def save_job(job_id, owner, size):
    status = "queued" if os.getenv("DRAGON_MODEL_EXECUTABLE") else "awaiting_model"
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        count = db.execute("SELECT count(*) FROM jobs WHERE status IN ('queued', 'processing')").fetchone()[0]
        if count >= MAX_PENDING_JOBS:
            raise HTTPException(503, "分析佇列已滿，請稍後再上傳。")
        db.execute("INSERT INTO jobs VALUES (?, ?, ?, ?)", (job_id, owner, status, size))
    return status


async def receive_video(request: Request, owner: str):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "請從本站上傳。")
    if request.headers.get("content-type") != "video/mp4":
        raise HTTPException(415, "請上傳一支 MP4 影片。")
    if int(request.headers.get("content-length") or 0) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "影片超過 512 MiB。")
    if UPLOAD_LIMIT.locked():
        raise HTTPException(503, "目前有其他影片正在上傳，請稍後再試。")

    job_id = uuid.uuid4().hex
    folder = job_folder(job_id)
    path = folder / "input.mp4"
    async with UPLOAD_LIMIT:
        folder.mkdir(parents=True, exist_ok=False)
        stored = False
        try:
            size = 0
            with path.open("xb") as output:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise HTTPException(413, "影片超過 512 MiB。")
                    if chunk:
                        await run_in_threadpool(output.write, chunk)
            if not size:
                raise HTTPException(422, "影片是空檔案。")
            await run_in_threadpool(check_video, path)
            status = await run_in_threadpool(save_job, job_id, owner, size)
            stored = True
        except OSError as exc:
            raise HTTPException(503, "伺服器無法儲存或讀取影片。") from exc
        finally:
            if not stored:
                shutil.rmtree(folder, ignore_errors=True)
    return {"id": job_id, "status": status}


def get_job(job_id, owner):
    with database() as db:
        row = db.execute("SELECT status, size_bytes FROM jobs WHERE id = ? AND owner = ?",
                         (job_id, owner)).fetchone()
    if row is None:
        raise HTTPException(404, "找不到這次的影片任務。")
    return {"id": job_id, "status": row[0], "size_bytes": row[1],
            "video_url": f"/api/jobs/{job_id}/video" if row[0] == "succeeded" else None}
