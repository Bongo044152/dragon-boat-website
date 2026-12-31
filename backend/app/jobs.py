import asyncio
import hashlib
import math
import json
import logging
import os
import secrets
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from time import monotonic

from fastapi import HTTPException, Request
from starlette.requests import ClientDisconnect

from . import store

MAX_UPLOAD_BYTES = 512 * 1024 * 1024
# 分析完成後結果保留的時間。排隊與分析中的任務不會過期。
RESULT_SECONDS = 30 * 60
# 分析完的影片暫存多久（從分析完成起算，不因頁面開著而延長），讓回饋不用重傳
VIDEO_SECONDS = 30 * 60
# 所有暫存影片合計上限，超過就先刪最舊的
VIDEO_LIMIT = 2 * 1024**3
MAX_ACTIVE = 4
MAX_TRACKED = 16
MAX_UPLOADS = 2
MAX_ACTIVE_PER_CLIENT = 2
ACTIVE_STATUSES = {"uploading", "queued", "processing", "cancelling"}
logger = logging.getLogger("uvicorn.error")
# 後台打斷分析時給使用者的訊息
INTERRUPTIONS = {
    "cancelled": "管理員取消了這次分析。",
    "offline": "網站進入維護，這次分析已中止，請稍後重新上傳。",
    "restart": "網站重新啟動或更新，這次分析已中斷，請重新上傳。",
}


def digest(authorization):
    return hashlib.sha256(authorization.encode()).hexdigest()


def log_timing(job_id, stage, started):
    logger.info("dragon_timing job=%s stage=%s elapsed_s=%.3f", job_id, stage, monotonic() - started)


@dataclass
class Job:
    id: str
    token: str
    folder: Path
    client: str = ""
    expires: float = math.inf
    video_expires: float = 0.0  # 0 代表沒有暫存影片
    started_at: float = field(default_factory=monotonic)
    queued_at: float = 0.0
    status: str = "uploading"
    phase: str = "preparing"
    total_frames: int = 0
    result: dict | None = None
    run: asyncio.Task | None = None
    feedback_id: int | None = None
    donation: str = ""
    notified: set = field(default_factory=set)


class Jobs:
    def __init__(self):
        self.executable = os.getenv("DRAGON_MODEL_EXECUTABLE")
        self.root = Path("/tmp/dragon-inference")
        # This directory belongs exclusively to the current container.
        if self.root.exists():
            shutil.rmtree(self.root)
        self.root.mkdir(mode=0o700)
        self.items: dict[str, Job] = {}
        self.pending_cleanup: set[Path] = set()
        self.uploads = 0
        # 任務 id -> [授權標頭雜湊, 原因]。寫到磁碟，重啟後仍能回報
        try:
            self.interrupted = json.loads((store.DATA / "interrupted.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            self.interrupted = {}

    def interrupt(self, jobs, reason):
        for job in jobs:
            self.interrupted.setdefault(job.id, [digest(f"Bearer {job.token}"), reason])
        self.interrupted = dict(list(self.interrupted.items())[-100:])
        (store.DATA / "interrupted.json").write_text(json.dumps(self.interrupted), encoding="utf-8")
        for job in jobs:
            self.discard(job)

    def check_interrupted(self, job_id):
        if job_id in self.interrupted:
            raise HTTPException(410, INTERRUPTIONS[self.interrupted[job_id][1]])

    def create(self, client):
        if not self.executable:
            raise HTTPException(503, "目前尚未設定分析模型。")
        running = [job for job in self.items.values() if job.status in ACTIVE_STATUSES]
        if sum(job.client == client for job in running) >= MAX_ACTIVE_PER_CLIENT:
            raise HTTPException(429, f"同一個網路最多同時分析 {MAX_ACTIVE_PER_CLIENT} 支影片，請等其中一支完成。")
        active = len(running)
        if self.pending_cleanup or self.uploads >= MAX_UPLOADS or active >= MAX_ACTIVE:
            raise HTTPException(503, "目前分析名額已滿，請稍後再試。")
        if len(self.items) >= MAX_TRACKED:
            self.discard(next(job for job in self.items.values() if job.status in {"succeeded", "failed"}))
        folder = Path(tempfile.mkdtemp(dir=self.root))
        job = Job(folder.name, secrets.token_urlsafe(32), folder, client)
        self.items[job.id] = job
        self.uploads += 1
        return job

    def get(self, job_id, request):
        job = self.items.get(job_id)
        auth = request.headers.get("authorization", "")
        if job_id in self.interrupted and secrets.compare_digest(self.interrupted[job_id][0], digest(auth)):
            self.check_interrupted(job_id)
        if not job or job.expires <= monotonic() or not secrets.compare_digest(
            auth.encode(), f"Bearer {job.token}".encode()
        ):
            raise HTTPException(404, "這次分析已結束，請重新上傳。")
        if job.status in {"succeeded", "failed"}:
            job.expires = monotonic() + RESULT_SECONDS
        return job

    def discard(self, job):
        if job.run and not job.run.done():
            if job.status != "cancelling":
                job.status = "cancelling"
                job.run.cancel()
            return
        self.cleanup(job.folder)
        self.items.pop(job.id, None)

    def cleanup(self, folder):
        try:
            shutil.rmtree(folder)
        except FileNotFoundError:
            pass
        except OSError:
            if folder not in self.pending_cleanup:
                logger.error("Temporary analysis files could not be removed and will be retried.")
            self.pending_cleanup.add(folder)
            return False
        self.pending_cleanup.discard(folder)
        return True

    def keep_video(self, job):
        """分析成功後只留原片，其他暫存檔刪掉。回傳 False 代表清不掉。"""
        try:
            for path in job.folder.iterdir():
                if path.name != "input.mp4":
                    path.unlink()
        except OSError:
            return False
        job.video_expires = monotonic() + VIDEO_SECONDS
        kept = sorted((item for item in self.items.values() if item.video_expires), key=lambda item: item.video_expires)
        total = sum(self.video_size(item) for item in kept)
        for item in kept:
            if total <= VIDEO_LIMIT:
                break
            total -= self.video_size(item)
            self.drop_video(item)
        return True

    def video_size(self, job):
        try:
            return (job.folder / "input.mp4").stat().st_size
        except OSError:
            return 0

    def video(self, job):
        """還在期限內的暫存影片；沒有就回傳 None。"""
        path = job.folder / "input.mp4"
        return path if job.video_expires > monotonic() and path.is_file() else None

    def drop_video(self, job):
        job.video_expires = 0.0
        self.cleanup(job.folder)

    async def watch(self):
        while True:
            for folder in list(self.pending_cleanup):
                self.cleanup(folder)
            now = monotonic()
            for job in list(self.items.values()):
                if job.expires <= now:
                    self.discard(job)
                elif job.video_expires and job.video_expires <= now:
                    self.drop_video(job)
            if not any(job.run and not job.run.done() for job in self.items.values()):
                job = next((item for item in self.items.values() if item.status == "queued"), None)
                if job:
                    from .worker import run_job

                    job.status = "processing"
                    job.run = asyncio.create_task(run_job(self, job))
            await asyncio.sleep(0.5)

    async def close(self, watcher):
        watcher.cancel()
        await asyncio.gather(watcher, return_exceptions=True)
        running = [job.run for job in self.items.values() if job.run]
        self.interrupt(list(self.items.values()), "restart")
        await asyncio.gather(*running, return_exceptions=True)
        self.cleanup(self.root)


def client_address(request):
    # 反向代理把來源 IP 放在 X-Forwarded-For 最後一個；服務只聽 127.0.0.1，外部無法繞過代理。
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
    return forwarded or (request.client.host if request.client else "")


def reject_cross_site(request: Request):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "請從本站操作。")


def validate_upload(request):
    reject_cross_site(request)
    if request.headers.get("content-type") != "video/mp4":
        raise HTTPException(415, "請上傳一支 MP4 影片。")
    length = request.headers.get("content-length")
    if length is not None:
        try:
            size = int(length)
        except ValueError as exc:
            raise HTTPException(400, "無法判讀檔案大小。") from exc
        if size > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "影片超過 512 MiB。")


async def receive_video(request, path, capacity=MAX_UPLOAD_BYTES, timing_job=None):
    started = monotonic()
    size = 0
    with path.open("xb") as output:
        try:
            async with asyncio.timeout(180):
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise HTTPException(413, "影片超過 512 MiB。")
                    if size > capacity:
                        raise HTTPException(507, "儲存空間不足，暫時無法收影片。")
                    if chunk:
                        await asyncio.to_thread(output.write, chunk)
        except TimeoutError as exc:
            raise HTTPException(408, "上傳逾時，請再試一次。") from exc
        except ClientDisconnect as exc:
            raise HTTPException(499, "上傳連線已中斷。") from exc
    if not size:
        raise HTTPException(422, "影片是空檔案。")
    if timing_job:
        log_timing(timing_job, "upload", started)
    started = monotonic()
    await asyncio.to_thread(check_video, path)
    if timing_job:
        log_timing(timing_job, "validate", started)
    return size


def check_video(path: Path):
    try:
        metadata = subprocess.run([
            "ffprobe", "-v", "error", "-threads", "1", "-protocol_whitelist", "file", "-f", "mov",
            "-enable_drefs", "0", "-select_streams", "V:0", "-show_entries",
            "stream=width,height:format=duration", "-of", "json", str(path),
        ], capture_output=True, check=True, timeout=20)
        info = json.loads(metadata.stdout)
        video = info["streams"][0]
        width, height = video["width"], video["height"]
        duration = float(info["format"]["duration"])
        if min(width, height) < 720:
            raise HTTPException(422, "影片畫質至少要 720p。")
        if min(width, height) > 1080 or max(width, height) > 1920 or duration > 300:
            raise HTTPException(422, "請選擇最長 5 分鐘、畫質不超過 1080p 的影片。")
        if not duration > 0:
            raise ValueError("Missing duration")
        process = subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file",
            "-f", "mov", "-enable_drefs", "0", "-threads", "1", "-i", str(path),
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
