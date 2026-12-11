import asyncio
import json
import os
import shutil
import subprocess
import uuid
from pathlib import Path
from urllib.parse import unquote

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
        db.execute("BEGIN IMMEDIATE")
        db.execute("""
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(username),
                status TEXT NOT NULL, size_bytes INTEGER NOT NULL
            )
        """)
        columns = {column[1] for column in db.execute("PRAGMA table_info(jobs)")}
        if "trail_frames" not in columns:
            db.execute("ALTER TABLE jobs ADD COLUMN trail_frames INTEGER")
        if "redraw_frames" not in columns:
            db.execute("ALTER TABLE jobs ADD COLUMN redraw_frames INTEGER")
            if "redraw_status" in columns:
                db.execute("UPDATE jobs SET redraw_status = NULL")
        if "redraw_status" not in columns:
            db.execute("ALTER TABLE jobs ADD COLUMN redraw_status TEXT")
        if "filename" not in columns:
            db.execute("ALTER TABLE jobs ADD COLUMN filename TEXT")
        if "created_at" not in columns:
            db.execute("ALTER TABLE jobs ADD COLUMN created_at TEXT")
        db.execute("""
            CREATE TABLE IF NOT EXISTS job_feedback (
                job_id TEXT PRIMARY KEY REFERENCES jobs(id),
                vote TEXT NOT NULL, tags TEXT NOT NULL, reason TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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


def check_queue_capacity(db):
    count = db.execute("""
        SELECT count(*) FROM jobs WHERE status IN ('queued', 'processing')
        OR redraw_status IN ('queued', 'processing')
    """).fetchone()[0]
    if count >= MAX_PENDING_JOBS:
        raise HTTPException(503, "分析佇列已滿，請稍後再上傳。")


def save_job(job_id, owner, size, trail_frames, filename):
    status = "queued" if os.getenv("DRAGON_MODEL_EXECUTABLE") else "awaiting_model"
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        check_queue_capacity(db)
        db.execute("""
            INSERT INTO jobs(id, owner, status, size_bytes, trail_frames, filename, created_at)
            VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        """, (job_id, owner, status, size, trail_frames, filename))
    return status


async def receive_video(request: Request, owner: str, trail_frames: int):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "請從本站上傳。")
    if request.headers.get("content-type") != "video/mp4":
        raise HTTPException(415, "請上傳一支 MP4 影片。")
    if int(request.headers.get("content-length") or 0) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "影片超過 512 MiB。")
    if UPLOAD_LIMIT.locked():
        raise HTTPException(503, "目前有其他影片正在上傳，請稍後再試。")

    job_id = uuid.uuid4().hex
    # 用於畫面顯示，磁碟上的檔名仍由伺服器決定。
    filename = unquote(request.headers.get("x-video-name", "")[:4096])
    filename = "".join(char for char in filename if char.isprintable()).strip()[:255] or None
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
            status = await run_in_threadpool(save_job, job_id, owner, size, trail_frames, filename)
            stored = True
        except OSError as exc:
            raise HTTPException(503, "伺服器無法儲存或讀取影片。") from exc
        finally:
            if not stored:
                shutil.rmtree(folder, ignore_errors=True)
    return {"id": job_id, "status": status, "filename": filename}


def list_jobs(owner, limit, offset):
    with database() as db:
        rows = db.execute("""
            SELECT id, status, filename, created_at FROM jobs
            WHERE owner = ? ORDER BY rowid DESC LIMIT ? OFFSET ?
        """, (owner, limit + 1, offset)).fetchall()
    return {
        "items": [dict(zip(("id", "status", "filename", "created_at"), row)) for row in rows[:limit]],
        "has_more": len(rows) > limit,
    }


def get_job(job_id, owner):
    with database() as db:
        row = db.execute("SELECT status, size_bytes, trail_frames, redraw_status, filename FROM jobs WHERE id = ? AND owner = ?",
                         (job_id, owner)).fetchone()
    if row is None:
        raise HTTPException(404, "找不到這次的影片任務。")
    status, size, trail_frames, redraw_status, filename = row
    return {
        "id": job_id, "status": status, "size_bytes": size, "filename": filename,
        "trail_frames": trail_frames, "redraw_status": redraw_status,
        "can_redraw": status == "succeeded" and (job_folder(job_id) / "paddle-points.csv").is_file(),
        "video_url": f"/api/jobs/{job_id}/video?trail={trail_frames or 0}" if status == "succeeded" else None,
    }


def request_redraw(job_id, owner, frames):
    job = get_job(job_id, owner)
    if not job["can_redraw"] or not os.getenv("DRAGON_MODEL_EXECUTABLE"):
        raise HTTPException(409, "這筆影片沒有可用的推論座標，請重新上傳。")
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        current, status = db.execute(
            "SELECT trail_frames, redraw_status FROM jobs WHERE id = ?", (job_id,)
        ).fetchone()
        if status in ("queued", "processing"):
            raise HTTPException(409, "槳影正在更新，請稍候。")
        if current != frames:
            check_queue_capacity(db)
            db.execute("UPDATE jobs SET redraw_frames = ?, redraw_status = 'queued' WHERE id = ?", (frames, job_id))
    return get_job(job_id, owner)


def save_feedback(job_id, owner, vote, tags, reason):
    if get_job(job_id, owner)["status"] != "succeeded":
        raise HTTPException(409, "分析完成後才能送出反饋。")
    cleaned_tags = list(dict.fromkeys(tag.strip() for tag in tags if tag.strip()))
    with database() as db:
        db.execute("""
            INSERT INTO job_feedback(job_id, vote, tags, reason) VALUES (?, ?, ?, ?)
            ON CONFLICT(job_id) DO UPDATE SET vote=excluded.vote, tags=excluded.tags,
            reason=excluded.reason, updated_at=CURRENT_TIMESTAMP
        """, (job_id, vote, json.dumps(cleaned_tags, ensure_ascii=False), reason.strip()))
