"""管理 API。跑在另一個 port，只給主機本機用，沒有驗證；不要經反向代理公開。"""
import asyncio
import json
import os
import secrets
import signal
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from time import monotonic, time
from typing import Literal

import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from . import notify, schemas, store
from .jobs import ACTIVE_STATUSES, reject_cross_site

STARTED = monotonic()
# 不相容的變更（刪路徑、改欄位或語意）進主版號；只新增進次版號
API_VERSION = "1.5"
PUBLIC_URL = "https://www.dragon.bongo.men"

DESCRIPTION = """龍舟划槳網站的管理 API。

- 操作前先打 `GET /admin/health`：`api_version` 的主版號不是你支援的就不要操作。
- 位址是主機的 `http://127.0.0.1:18101`，沒有驗證。只能從主機本機（或 SSH tunnel）呼叫，不要經反向代理公開。
- 回饋和影片是同一筆紀錄：影片只能透過回饋取得，刪除時一起刪。`video` 是 `null` 代表沒有捐贈影片。
- 要把資料搬走：讀 `/admin/feedback`，下載各筆影片，確認存好後再 `DELETE` 那一筆。
- 這組 API 不受下架影響，下架期間照常可用。
- 網站前端用的公開 API 規格在 `GET /admin/public-openapi.json`。
- 推送通知：`PUT /admin/notify` 設定 Discord webhook 和規則。一條規則的條件要全部成立，任一條成立就發；要表達「或」就寫多條。送出回饋和收到影片時各比對一次（影片比回饋晚到），同一條規則對同一筆回饋只發一次。預設規則只有「倒讚」，沒設 webhook 就不發。
- 下架（`PUT /admin/online` 送 `false`）期間公開網站回 503、進行中的分析全部中止、自動更新停止；恢復上架時一起恢復。重啟後維持原本的上下架狀態。
- 內部通行連結：`POST /admin/access-keys` 新增一個網址（可同時存在多個），開過的瀏覽器在到期前不受下架影響。到期或 `DELETE` 後，該網址和 cookie 失效。
- `/admin/logs` 只有網站程式自己的 log；模型行程印出的錯誤要在主機看 `docker logs`。
- 網站整個掛掉時這組 API 也不會回應，只能用主機的 `docker logs`、`docker restart`。
- 帶 `Sec-Fetch-Site: cross-site` 的請求回 403。
"""

app = FastAPI(
    title="dragon-boat admin API", version=API_VERSION, description=DESCRIPTION,
    docs_url="/admin/docs", redoc_url=None, openapi_url="/admin/openapi.json",
    generate_unique_id_function=lambda route: route.name,
    dependencies=[Depends(reject_cross_site)])


class UpdateFailure(BaseModel):
    at: str = Field(description="ISO 8601，UTC")
    detail: str = Field(description="`pull` 代表連續拉不到 image；其餘是新版啟動失敗")


class State(BaseModel):
    online: bool
    updated_at: str | None = Field(description="上次自動部署成功的時間（ISO 8601，UTC）；還沒有紀錄時是 null")
    update_failure: UpdateFailure | None = Field(description="null 代表最近一次更新沒有失敗")


class Checks(BaseModel):
    database: bool
    model: bool = Field(description="推論程式存在")
    worker: bool = Field(description="分析排程還在跑")


class Health(BaseModel):
    ok: bool = Field(description="checks 全部通過；下架不算不健康")
    checks: Checks
    online: bool
    api_version: str
    commit: str = Field(description="建 image 時的 git commit SHA；本機建置是 `unknown`")


class Donations(BaseModel):
    count: int
    used_bytes: int
    limit_bytes: int


class Status(State):
    model_ready: bool
    uptime_s: int
    donations: Donations


class Job(BaseModel):
    id: str
    status: Literal["uploading", "queued", "processing", "cancelling"]
    phase: str = Field(description="只在 processing 時有意義：preparing、inference、finalizing")
    total_frames: int = Field(description="讀完影片時間軸前是 0")
    age_s: int = Field(description="從開始上傳起算的秒數")


class HistoryItem(BaseModel):
    status: Literal["succeeded", "failed", "cancelled"]
    duration_s: float = Field(description="含上傳與排隊")
    frames: int
    created_at: str = Field(description="結束時間，UTC，格式 `YYYY-MM-DD HH:MM:SS`")


class History(BaseModel):
    total: int = Field(description="本次回傳的筆數，不是歷史總數")
    failed: int
    cancelled: int
    items: list[HistoryItem]


class Video(BaseModel):
    size: int
    url: str = Field(description="影片檔的路徑")


class FeedbackRecord(BaseModel):
    id: int
    vote: Literal["up", "down"]
    tags: list[str]
    reason: str
    created_at: str = Field(description="UTC，格式 `YYYY-MM-DD HH:MM:SS`")
    video: Video | None


def not_found(description):
    return {404: {"description": description}}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


async def serve(public, watcher, port):
    app.state.public = public
    app.state.jobs = public.state.jobs
    app.state.watcher = watcher
    server = uvicorn.Server(uvicorn.Config(
        app, host="0.0.0.0", port=port, lifespan="off", access_log=False, log_config=None))
    # serve() 會接管 signal，會蓋掉主服務的；改用不接管的 _serve()
    task = asyncio.create_task(server._serve())

    async def stop():
        server.should_exit = True
        await task

    return stop


def donation_path(name):
    path = store.DONATIONS / name if name else None
    return path if path and path.is_file() else None


@app.get("/admin/health", response_model=Health, summary="健康檢查與版本",
         responses={503: {"model": Health, "description": "有檢查沒通過"}})
def health(request: Request):
    try:
        with store.database() as db:
            db.execute("SELECT 1 FROM feedback LIMIT 1")
        database = True
    except sqlite3.Error:
        database = False
    executable = request.app.state.jobs.executable
    checks = {"database": database, "model": bool(executable) and Path(executable).is_file(),
              "worker": not request.app.state.watcher.done()}
    ok = all(checks.values())
    return JSONResponse({"ok": ok, "checks": checks, "online": store.load_state()["online"],
                         "api_version": API_VERSION, "commit": os.getenv("DRAGON_COMMIT", "unknown")},
                        status_code=200 if ok else 503)


@app.get("/admin/public-openapi.json", summary="公開 API 的 OpenAPI 規格")
def public_openapi(request: Request):
    return schemas.public_spec(request.app.state.public)


@app.get("/admin/status", response_model=Status, summary="網站狀態")
def status(request: Request):
    videos = [path.stat().st_size for path in store.DONATIONS.glob("*.mp4")]
    return {
        **store.load_state(),
        "model_ready": bool(request.app.state.jobs.executable),
        "uptime_s": round(monotonic() - STARTED),
        "donations": {"count": len(videos), "used_bytes": sum(videos), "limit_bytes": store.DONATION_LIMIT},
    }


@app.get("/admin/jobs", response_model=list[Job], summary="進行中的分析")
async def list_jobs(request: Request):
    return [
        {"id": job.id, "status": job.status, "phase": job.phase, "total_frames": job.total_frames,
         "age_s": round(monotonic() - job.started_at)}
        for job in request.app.state.jobs.items.values() if job.status in ACTIVE_STATUSES
    ]


@app.delete("/admin/jobs/{job_id}", status_code=204, response_class=Response,
            summary="取消分析", responses=not_found("沒有這筆分析"))
async def cancel_job(job_id: str, request: Request):
    jobs = request.app.state.jobs
    job = jobs.items.get(job_id)
    if not job:
        raise HTTPException(404, "沒有這筆分析。")
    jobs.interrupt([job], "cancelled")


@app.get("/admin/history", response_model=History, summary="最近的分析紀錄，新的在前")
def history(limit: int = Query(50, description="取最近幾筆，限制在 1–1000")):
    with store.database() as db:
        rows = db.execute(
            "SELECT status, duration_s, frames, created_at FROM analysis ORDER BY id DESC LIMIT ?",
            (max(1, min(limit, 1000)),)).fetchall()
    items = [dict(zip(("status", "duration_s", "frames", "created_at"), row)) for row in rows]
    return {
        "total": len(items),
        "failed": sum(item["status"] == "failed" for item in items),
        "cancelled": sum(item["status"] == "cancelled" for item in items),
        "items": items,
    }


@app.get("/admin/feedback", response_model=list[FeedbackRecord], summary="回饋列表（含影片資訊），新的在前")
def list_feedback(vote: Literal["up", "down"] | None = None):
    with store.database() as db:
        rows = db.execute(
            "SELECT id, vote, tags, reason, created_at, video FROM feedback "
            "WHERE ?1 IS NULL OR vote = ?1 ORDER BY id DESC", (vote,)).fetchall()
    result = []
    for feedback_id, choice, tags, reason, created_at, name in rows:
        path = donation_path(name)
        video = {"size": path.stat().st_size, "url": f"/admin/feedback/{feedback_id}/video"} if path else None
        result.append({"id": feedback_id, "vote": choice, "tags": json.loads(tags), "reason": reason,
                       "created_at": created_at, "video": video})
    return result


def feedback_video(feedback_id):
    with store.database() as db:
        row = db.execute("SELECT video FROM feedback WHERE id = ?", (feedback_id,)).fetchone()
    if not row:
        raise HTTPException(404, "沒有這筆回饋。")
    return donation_path(row[0])


@app.get("/admin/feedback/{feedback_id}/video", response_class=FileResponse, summary="該筆回饋的影片，支援 Range",
         responses={200: {"content": {"video/mp4": {}}}, **not_found("沒有這筆回饋，或沒有影片")})
def download(feedback_id: int):
    path = feedback_video(feedback_id)
    if not path:
        raise HTTPException(404, "這筆回饋沒有影片。")
    return FileResponse(path, media_type="video/mp4")


@app.delete("/admin/feedback/{feedback_id}", status_code=204, response_class=Response,
            summary="刪除回饋和它的影片，無法復原", responses=not_found("沒有這筆回饋"))
def delete_feedback(feedback_id: int):
    path = feedback_video(feedback_id)
    if path:
        path.unlink()
    with store.database() as db:
        db.execute("DELETE FROM feedback WHERE id = ?", (feedback_id,))


@app.get("/admin/logs", response_class=PlainTextResponse, summary="網站 log 的最後幾行")
def logs(lines: int = Query(200, description="限制在 1–5000")):
    text = []
    for path in (store.LOG.with_name(store.LOG.name + ".1"), store.LOG):
        if path.is_file():
            text += path.read_text(encoding="utf-8", errors="replace").splitlines()
    return "\n".join(text[-max(1, min(lines, 5000)):])


class Online(BaseModel):
    online: bool


@app.put("/admin/online", response_model=State, summary="下架或恢復上架（連同自動更新）")
async def set_online(data: Online, request: Request):
    state = store.load_state()
    changed = state["online"] != data.online
    state["online"] = data.online
    store.save_state(state)
    if changed:
        notify.event("site_online_changed", "網站已恢復上架" if data.online else "網站已下架",
                     notify.GREEN if data.online else notify.GRAY)
    if not data.online:
        jobs = request.app.state.jobs
        jobs.interrupt(list(jobs.items.values()), "offline")
    return state


class AccessKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=50, description="給誰用的")
    hours: int = Field(24, ge=1, le=720, description="有效時數，最多 720（30 天）")


class AccessKey(BaseModel):
    id: str
    name: str
    url: str = Field(description="給內部人員開的網址")
    created_at: str = Field(description="ISO 8601，UTC")
    expires_at: str = Field(description="ISO 8601，UTC")


def iso(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat(timespec="seconds")


def access_key(item):
    return {"id": item["id"], "name": item["name"], "url": f"{PUBLIC_URL}/?key={item['key']}",
            "created_at": iso(item["created_at"]), "expires_at": iso(item["expires_at"])}


@app.post("/admin/access-keys", status_code=201, response_model=AccessKey, summary="新增內部通行連結")
async def create_access_key(data: AccessKeyCreate):
    created = int(time())
    item = {"id": secrets.token_hex(4), "name": data.name, "key": secrets.token_urlsafe(32),
            "created_at": created, "expires_at": created + data.hours * 3600}
    store.save_access_keys([*store.load_access_keys(), item])
    return access_key(item)


@app.get("/admin/access-keys", response_model=list[AccessKey], summary="尚未過期的通行連結")
async def list_access_keys():
    return [access_key(item) for item in store.load_access_keys()]


@app.delete("/admin/access-keys/{key_id}", status_code=204, response_class=Response,
            summary="停用一個通行連結", responses=not_found("沒有這個通行連結"))
async def delete_access_key(key_id: str):
    keys = store.load_access_keys()
    remaining = [item for item in keys if item["id"] != key_id]
    if len(remaining) == len(keys):
        raise HTTPException(404, "沒有這個通行連結。")
    store.save_access_keys(remaining)


class NotifyError(BaseModel):
    at: str = Field(description="ISO 8601，UTC")
    detail: str


class NotifyConfig(BaseModel):
    webhook: str | None = Field(description="只顯示末四碼；null 代表沒設定")
    rules: list[notify.Rule]
    last_error: NotifyError | None = Field(description="最近一次發送失敗的原因；之後成功或重啟就清掉")


class NotifyUpdate(BaseModel):
    webhook: str | None = Field(None, max_length=300, description="送 null 代表移除；不送代表不改")
    rules: list[notify.Rule] | None = Field(None, max_length=20, description="整份取代；不送代表不改")


class NotifyTest(BaseModel):
    ok: bool
    error: str | None


def notify_config():
    webhook, rules = notify.load()
    return {"webhook": f"…{webhook[-4:]}" if webhook else None, "rules": rules, "last_error": notify.last_error}


@app.get("/admin/notify", response_model=NotifyConfig, summary="通知設定")
def get_notify():
    return notify_config()


@app.put("/admin/notify", response_model=NotifyConfig, summary="修改 webhook 或規則")
async def put_notify(data: NotifyUpdate):
    webhook, rules = notify.load()
    if "webhook" in data.model_fields_set:
        # 只收 Discord：這組 API 沒有驗證，不能讓它對任意網址發請求
        if data.webhook is not None and not data.webhook.startswith(notify.WEBHOOK_PREFIX):
            raise HTTPException(422, f"webhook 必須以 {notify.WEBHOOK_PREFIX} 開頭。")
        webhook = data.webhook
        notify.last_error = None
    if data.rules is not None:
        rules = data.rules
    notify.save(webhook, rules)
    return notify_config()


@app.post("/admin/notify/test", response_model=NotifyTest, summary="發一則測試訊息",
          responses={409: {"description": "還沒設定 webhook"}})
def test_notify():
    webhook, _ = notify.load()
    if not webhook:
        raise HTTPException(409, "還沒設定 webhook。")
    error = notify.post(webhook, notify.card("測試通知", notify.GREEN, description="webhook 設定正確。"))
    return {"ok": error is None, "error": error}


@app.post("/admin/restart", status_code=202, response_class=Response, summary="重啟網站，進行中的分析會中斷")
async def restart():
    # 結束自己，由 container 的 restart policy 拉起來
    asyncio.get_running_loop().call_later(0.5, os.kill, os.getpid(), signal.SIGTERM)


class UpdateReport(BaseModel):
    event: Literal["deployed", "failed", "recovered"]
    detail: str = Field(default="", max_length=200)


@app.post("/admin/update-report", status_code=204, response_class=Response,
          summary="部署腳本回報更新結果（管理介面不要呼叫）")
async def update_report(data: UpdateReport):
    state = store.load_state()
    if data.event == "deployed":
        state.update(updated_at=now(), update_failure=None)
    elif data.event == "failed":
        state["update_failure"] = {"at": now(), "detail": data.detail}
    elif (state["update_failure"] or {}).get("detail") == data.detail:
        state["update_failure"] = None
    store.save_state(state)
