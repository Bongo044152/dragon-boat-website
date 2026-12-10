import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, SecretStr

from .accounts import authenticate, initialize, session_user
from .jobs import get_job, initialize_jobs, job_folder, list_jobs, receive_video, request_redraw, save_feedback
from .worker import start_worker


COOKIE = "dragon_session"
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app):
    initialize()
    initialize_jobs()
    stop = start_worker()
    try:
        yield
    finally:
        stop.set()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: SecretStr = Field(min_length=1, max_length=256)


class Feedback(BaseModel):
    vote: Literal["up", "down"]
    tags: list[Annotated[str, Field(max_length=32)]] = Field(default_factory=list, max_length=6)
    reason: str = Field(default="", max_length=1000)


class ShadowSettings(BaseModel):
    scale: int = Field(ge=50, le=150)


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    # 不將驗證失敗的密碼回傳至瀏覽器。
    return JSONResponse({"detail": "請檢查輸入格式。"}, status_code=422)


def require_user(request: Request):
    user = session_user(request.cookies.get(COOKIE))
    if not user:
        raise HTTPException(401, "請先登入。", headers={"Cache-Control": "no-store"})
    return user


@app.post("/api/auth/login")
def login(credentials: Credentials, request: Request, response: Response):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "請從本站登入。")
    username = credentials.username.strip()
    token = authenticate(username, credentials.password.get_secret_value(),
                         request.cookies.get(COOKIE, ""))
    if token is None:
        raise HTTPException(401, "帳號或密碼錯誤。")
    local = os.getenv("DRAGON_LOCAL_HTTP") == "1" and request.url.hostname in (
        "localhost", "127.0.0.1", "::1"
    )
    response.set_cookie(COOKIE, token, httponly=True, secure=not local, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return {"username": username}


@app.get("/api/auth/session")
def session(response: Response, username: str = Depends(require_user)):
    response.headers["Cache-Control"] = "no-store"
    return {"username": username}


@app.post("/api/jobs", status_code=201)
async def upload(request: Request, response: Response,
                 shadow_scale: Annotated[int, Query(ge=50, le=150)] = 100,
                 username: str = Depends(require_user)):
    response.headers["Cache-Control"] = "no-store"
    return await receive_video(request, username, shadow_scale)


@app.get("/api/jobs")
def job_history(response: Response, limit: Annotated[int, Query(ge=1, le=50)] = 20,
                offset: Annotated[int, Query(ge=0)] = 0, username: str = Depends(require_user)):
    response.headers["Cache-Control"] = "no-store"
    return list_jobs(username, limit, offset)


@app.put("/api/jobs/{job_id}/feedback", status_code=204)
def feedback(job_id: str, data: Feedback, request: Request, username: str = Depends(require_user)):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "請從本站送出反饋。")
    save_feedback(job_id, username, data.vote, data.tags, data.reason)


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str, response: Response, username: str = Depends(require_user)):
    response.headers["Cache-Control"] = "no-store"
    return get_job(job_id, username)


@app.put("/api/jobs/{job_id}/shadow")
def redraw_shadow(job_id: str, data: ShadowSettings, request: Request, response: Response,
                  username: str = Depends(require_user)):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "請從本站調整槳影。")
    response.headers["Cache-Control"] = "no-store"
    return request_redraw(job_id, username, data.scale)


@app.get("/api/jobs/{job_id}/video")
def result_video(job_id: str, username: str = Depends(require_user)):
    job = get_job(job_id, username)
    path = job_folder(job["id"]) / "result.mp4"
    if job["status"] != "succeeded" or not path.is_file():
        raise HTTPException(404, "分析結果尚未就緒。")
    return FileResponse(path, media_type="video/mp4", headers={"Cache-Control": "private, no-store"})


@app.get("/")
@app.get("/demo", dependencies=[Depends(require_user)])
def index():
    if not (DIST / "index.html").is_file():
        raise HTTPException(503, "請先建置前端，或使用 Vite 開發網址。")
    return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False))
