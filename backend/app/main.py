import asyncio
import json
import os
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from time import monotonic
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .jobs import Jobs, client_address, log_timing, receive_video, reject_cross_site, validate_upload

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
DATA = Path(os.getenv("DRAGON_MVP_DATA", "/data/mvp"))
DONATIONS = DATA / "donations"
FEEDBACK_DB = DATA / "feedback.sqlite3"
DONATION_LIMIT = 5 * 1024**3


@asynccontextmanager
async def lifespan(app):
    DONATIONS.mkdir(parents=True, exist_ok=True, mode=0o700)
    for part in DONATIONS.glob(".upload-*.part"):
        part.unlink()
    with sqlite3.connect(FEEDBACK_DB) as db:
        db.execute("""CREATE TABLE IF NOT EXISTS feedback (
            id INTEGER PRIMARY KEY, vote TEXT NOT NULL, tags TEXT NOT NULL,
            reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
    app.state.jobs = Jobs()
    app.state.donation_uploading = False
    watcher = asyncio.create_task(app.state.jobs.watch())
    try:
        yield
    finally:
        await app.state.jobs.close(watcher)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


class Feedback(BaseModel):
    vote: Literal["up", "down"]
    tags: list[Annotated[str, Field(max_length=32)]] = Field(default_factory=list, max_length=6)
    reason: str = Field(default="", max_length=1000)


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    return JSONResponse({"detail": "請檢查輸入格式。"}, status_code=422)


@app.middleware("http")
async def prevent_api_caching(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.post("/api/jobs", status_code=201)
async def upload(request: Request):
    validate_upload(request)
    jobs = request.app.state.jobs
    job = jobs.create(client_address(request))
    try:
        await receive_video(request, job.folder / "input.mp4", timing_job=job.id)
        job.queued_at = monotonic()
        job.status = "queued"
        return {"id": job.id, "token": job.token, "status": job.status}
    finally:
        jobs.uploads -= 1
        if job.status == "uploading":
            jobs.discard(job)


@app.get("/api/jobs/{job_id}")
async def status(job_id: str, request: Request, include_result: bool = True):
    jobs = request.app.state.jobs
    job = jobs.get(job_id, request)
    ahead = None
    if job.status == "queued":
        order = list(jobs.items.values())
        ahead = sum(other.status == "queued" for other in order[:order.index(job)])
        ahead += sum(other.status in {"processing", "cancelling"} for other in order)
    phase = job.phase if job.status == "processing" else None
    progress = None
    if phase and job.total_frames:
        try:
            processed = int((job.folder / "progress").read_text(encoding="ascii"))
            processed = max(0, min(processed, job.total_frames))
            progress = {"processed": processed, "total": job.total_frames}
            if processed == job.total_frames:
                phase = "finalizing"
        except (OSError, ValueError):
            pass
    payload = {"status": job.status, "ahead": ahead, "phase": phase, "progress": progress,
               "result": job.result if include_result else None}
    if payload["result"] is not None:
        started = monotonic()
        response = JSONResponse(payload)
        log_timing(job.id, "encode_response", started)
        return response
    return payload


@app.delete("/api/jobs/{job_id}", status_code=204, response_class=Response)
async def cancel(job_id: str, request: Request):
    reject_cross_site(request)
    jobs = request.app.state.jobs
    jobs.discard(jobs.get(job_id, request))


def completed_job(job_id, request):
    reject_cross_site(request)
    job = request.app.state.jobs.get(job_id, request)
    if job.status != "succeeded":
        raise HTTPException(409, "請等分析完成後再送出。")
    return job


@app.put("/api/jobs/{job_id}/feedback", status_code=204, response_class=Response)
async def feedback(job_id: str, data: Feedback, request: Request):
    job = completed_job(job_id, request)
    if not job.feedback_saved:
        tags = list(dict.fromkeys(tag.strip() for tag in data.tags if tag.strip()))
        with sqlite3.connect(FEEDBACK_DB) as db:
            db.execute("INSERT INTO feedback(vote, tags, reason) VALUES (?, ?, ?)",
                       (data.vote, json.dumps(tags, ensure_ascii=False), data.reason.strip()))
        job.feedback_saved = True


@app.post("/api/jobs/{job_id}/donation", status_code=204, response_class=Response)
async def donate(job_id: str, request: Request):
    validate_upload(request)
    job = completed_job(job_id, request)
    if request.headers.get("x-donate-video") != "yes":
        raise HTTPException(400, "請先確認同意保留影片。")
    if not job.feedback_saved:
        raise HTTPException(409, "請先送出反饋。")
    if job.donation == "saved":
        return
    if request.app.state.donation_uploading:
        raise HTTPException(503, "目前有其他影片正在提供，請稍後再試。")
    stored = sum(path.stat().st_size for path in DONATIONS.glob("*.mp4"))
    if stored >= DONATION_LIMIT:
        raise HTTPException(507, "素材區已滿，暫時無法收影片。")
    request.app.state.donation_uploading = True
    temporary = DONATIONS / f".upload-{uuid4().hex}.part"
    try:
        await receive_video(request, temporary, DONATION_LIMIT - stored)
        temporary.replace(DONATIONS / f"{uuid4().hex}.mp4")
        job.donation = "saved"
    finally:
        temporary.unlink(missing_ok=True)
        request.app.state.donation_uploading = False


@app.get("/")
@app.get("/demo")
def index():
    if not (DIST / "index.html").is_file():
        raise HTTPException(503, "請先建置前端。")
    return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False))
