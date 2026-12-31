import asyncio
import hmac
import json
import logging
import os
import shutil
from contextlib import asynccontextmanager
from logging.handlers import RotatingFileHandler
from pathlib import Path
from time import monotonic, time
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import admin, notify, pages, schemas, store
from .jobs import (INTERRUPTIONS, Jobs, client_address, log_timing, receive_video, reject_cross_site,
                   validate_upload)

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
ACCESS_COOKIE = "dragon_access"


@asynccontextmanager
async def lifespan(app):
    store.init()
    for part in store.DONATIONS.glob(".upload-*.part"):
        part.unlink()
    log_file = RotatingFileHandler(store.LOG, maxBytes=1024 * 1024, backupCount=1, encoding="utf-8")
    log_file.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    logging.getLogger("uvicorn.error").addHandler(log_file)
    app.state.jobs = Jobs()
    app.state.donation_uploading = False
    watcher = asyncio.create_task(app.state.jobs.watch())
    port = os.getenv("DRAGON_ADMIN_PORT")
    stop_admin = await admin.serve(app, watcher, int(port)) if port else None
    try:
        yield
    finally:
        if stop_admin:
            await stop_admin()
        await app.state.jobs.close(watcher)
        logging.getLogger("uvicorn.error").removeHandler(log_file)
        log_file.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None,
              title="dragon-boat public API", version=schemas.VERSION, description=schemas.DESCRIPTION,
              generate_unique_id_function=lambda route: route.name)


class Feedback(BaseModel):
    vote: Literal["up", "down"]
    tags: list[Annotated[str, Field(max_length=32)]] = Field(default_factory=list, max_length=6)
    reason: str = Field(default="", max_length=1000)


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    return JSONResponse({"detail": "請檢查輸入格式。"}, status_code=422)


@app.exception_handler(StarletteHTTPException)
async def http_error(request, exc):
    if exc.status_code == 404 and not request.url.path.startswith("/api/"):
        return pages.not_found()
    return await http_exception_handler(request, exc)


@app.middleware("http")
async def prevent_api_caching(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


def find_access_key(value, keys):
    return next((item for item in keys
                 if value and hmac.compare_digest(value.encode(), item["key"].encode())), None)


@app.middleware("http")
async def maintenance(request, call_next):
    keys = store.load_access_keys()
    # 通行連結：換成 cookie 後轉到不帶金鑰的網址
    if request.method in ("GET", "HEAD") and (item := find_access_key(request.query_params.get("key"), keys)):
        target = request.url.remove_query_params("key")
        location = "/" + target.path.lstrip("/") + (f"?{target.query}" if target.query else "")
        response = RedirectResponse(location, status_code=303, headers={"Cache-Control": "no-store"})
        response.set_cookie(ACCESS_COOKIE, item["key"], max_age=max(1, int(item["expires_at"] - time())),
                            httponly=True, secure=True, samesite="lax")
        return response
    if find_access_key(request.cookies.get(ACCESS_COOKIE), keys):
        return await call_next(request)
    # 通知的頭像由 Discord 來抓，下架通知也要拿得到
    if store.load_state()["online"] or request.url.path == "/assets/notify-avatar.png":
        return await call_next(request)
    if not request.url.path.startswith("/api/"):
        return pages.maintenance()
    message = (INTERRUPTIONS["offline"] if request.url.path.startswith("/api/jobs/")
               else "網站維護中，請稍後再試。")
    return JSONResponse({"detail": message}, status_code=503, headers={"Cache-Control": "no-store"})


@app.post("/api/jobs", status_code=201, summary="上傳影片並建立分析",
          responses=schemas.responses(400, 403, 408, 410, 413, 415, 422, 429, 503) | {201: {"model": schemas.Created}},
          openapi_extra=schemas.request_spec(token=False, video=True))
async def upload(request: Request):
    validate_upload(request)
    jobs = request.app.state.jobs
    job = jobs.create(client_address(request))
    try:
        try:
            await receive_video(request, job.folder / "input.mp4", timing_job=job.id)
        except (HTTPException, OSError):
            # 上傳途中被後台打斷時暫存檔已刪掉，回報打斷原因而不是檔案錯誤
            jobs.check_interrupted(job.id)
            raise
        jobs.check_interrupted(job.id)
        job.queued_at = monotonic()
        job.status = "queued"
        return {"id": job.id, "token": job.token, "status": job.status}
    finally:
        jobs.uploads -= 1
        if job.status == "uploading":
            jobs.discard(job)


@app.get("/api/jobs/{job_id}", summary="查詢進度與結果",
         responses=schemas.responses(404, 410, 422, 503) | {200: {"model": schemas.JobStatus}},
         openapi_extra=schemas.request_spec())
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


@app.delete("/api/jobs/{job_id}", status_code=204, response_class=Response, summary="取消分析",
            responses=schemas.responses(403, 404, 410, 503), openapi_extra=schemas.request_spec())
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


@app.put("/api/jobs/{job_id}/feedback", status_code=204, response_class=Response,
         summary="送出回饋（每筆分析只收第一次）",
         responses=schemas.responses(403, 404, 409, 410, 422, 503), openapi_extra=schemas.request_spec())
async def feedback(job_id: str, data: Feedback, request: Request):
    job = completed_job(job_id, request)
    if job.feedback_id is None:
        tags = list(dict.fromkeys(tag.strip() for tag in data.tags if tag.strip()))
        with store.database() as db:
            job.feedback_id = db.execute(
                "INSERT INTO feedback(vote, tags, reason) VALUES (?, ?, ?)",
                (data.vote, json.dumps(tags, ensure_ascii=False), data.reason.strip())).lastrowid
        notify.feedback(job.feedback_id, job.notified)


def donor(request):
    """可以提供影片的分析；已經收過就回傳 None。"""
    job = completed_job(request.path_params["job_id"], request)
    if request.headers.get("x-donate-video") != "yes":
        raise HTTPException(400, "請先確認同意保留影片。")
    if job.feedback_id is None:
        raise HTTPException(409, "請先送出回饋。")
    return None if job.donation == "saved" else job


async def keep_donation(request, job, write):
    """write(暫存路徑, 剩餘容量) 把影片寫進去，之後掛到這筆回饋上。"""
    if request.app.state.donation_uploading:
        raise HTTPException(503, "目前有其他影片正在提供，請稍後再試。")
    stored = sum(path.stat().st_size for path in store.DONATIONS.glob("*.mp4"))
    if stored >= store.DONATION_LIMIT:
        raise HTTPException(507, "儲存空間已滿，暫時無法收影片。")
    request.app.state.donation_uploading = True
    temporary = store.DONATIONS / f".upload-{uuid4().hex}.part"
    try:
        await write(temporary, store.DONATION_LIMIT - stored)
        video = store.DONATIONS / f"{uuid4().hex}.mp4"
        temporary.replace(video)
        with store.database() as db:
            linked = db.execute("UPDATE feedback SET video = ? WHERE id = ?",
                                (video.name, job.feedback_id)).rowcount
        if not linked:
            # 上傳途中回饋被管理端刪掉：影片不能沒有對應的回饋
            video.unlink()
            raise HTTPException(409, "這筆回饋已移除，影片未保留。")
        job.donation = "saved"
        notify.feedback(job.feedback_id, job.notified)
    finally:
        temporary.unlink(missing_ok=True)
        request.app.state.donation_uploading = False


@app.post("/api/jobs/{job_id}/donation", status_code=204, response_class=Response,
          summary="提供原始影片（要先送出回饋）",
          responses=schemas.responses(400, 403, 404, 408, 409, 410, 413, 415, 422, 503, 507),
          openapi_extra=schemas.request_spec(video=True, headers=[("x-donate-video", "yes")]))
async def donate(job_id: str, request: Request):
    validate_upload(request)
    if job := donor(request):
        await keep_donation(request, job, lambda path, capacity: receive_video(request, path, capacity))


@app.post("/api/jobs/{job_id}/donation/retained", status_code=204, response_class=Response,
          summary="提供暫存中的原始影片，不必重傳（要先送出回饋）",
          responses=schemas.responses(400, 403, 404, 409, 410, 503, 507),
          openapi_extra=schemas.request_spec(headers=[("x-donate-video", "yes")]))
async def donate_retained(job_id: str, request: Request):
    reject_cross_site(request)
    job = donor(request)
    if not job:
        return
    source = request.app.state.jobs.video(job)
    gone = HTTPException(404, "暫存影片已清除，請重新上傳。")
    if not source:
        raise gone

    async def copy(path, capacity):
        try:
            if source.stat().st_size > capacity:
                raise HTTPException(507, "儲存空間不足，暫時無法收影片。")
            await asyncio.to_thread(shutil.copyfile, source, path)
        except FileNotFoundError as exc:
            raise gone from exc

    await keep_donation(request, job, copy)


@app.get("/", include_in_schema=False)
@app.get("/demo", include_in_schema=False)
def index():
    if not (DIST / "index.html").is_file():
        raise HTTPException(503, "請先建置前端。")
    return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False))
