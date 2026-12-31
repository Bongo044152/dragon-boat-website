"""公開 API 的 OpenAPI 說明。只用來產生規格，不影響請求和回應。"""
from typing import Literal

from pydantic import BaseModel, Field

VERSION = "1.0"

DESCRIPTION = """龍舟划槳網站前端使用的 API（公開 port，主機上是 `http://127.0.0.1:18100`）。免登入。

流程：`POST /api/jobs` 上傳 → 每 2 秒 `GET /api/jobs/{job_id}` 直到 `succeeded` 或 `failed` → 選擇性送出回饋、提供影片。

- 除了上傳，其餘請求都要帶 `Authorization: Bearer <token>`，token 由上傳回應取得，只能操作自己那一筆。
- 影片要求：MP4、短邊 720–1080、長邊最多 1920、最長 5 分鐘、最大 512 MiB。
- 同一來源 IP 同時最多 2 筆分析，全站最多 4 筆。
- 分析結束後結果保留 30 分鐘，每次查詢重新計時。
- 錯誤回應是 `{"detail": "給使用者看的訊息"}`。
- 下架期間這組 API 全部回 503（管理 API 不受影響）。
- 帶 `Sec-Fetch-Site: cross-site` 的寫入請求回 403。
"""


class Error(BaseModel):
    detail: str


class Created(BaseModel):
    id: str
    token: str
    status: Literal["queued"]


class Progress(BaseModel):
    processed: int
    total: int


class Result(BaseModel):
    width: int
    height: int
    frames: list[list[float]] = Field(description=(
        "每幀一項：`[t]` 代表沒偵測到；`[t, p1x, p1y, p2x, p2y]` 是時間（秒）與兩端點的像素座標（平滑後），p1 握把端、p2 槳尖端"))
    raw_frames: list[list[float]] = Field(description="格式同 `frames`，座標是模型的原始輸出，未經平滑")
    confidence: list[float] = Field(default_factory=list, description="每幀的偵測信心值（0–1），順序同 `frames`；沒偵測到是 0")


class JobStatus(BaseModel):
    status: Literal["uploading", "queued", "processing", "cancelling", "succeeded", "failed"]
    ahead: int | None = Field(description="排隊時前面還有幾筆")
    phase: Literal["preparing", "inference", "finalizing"] | None
    progress: Progress | None
    result: Result | None = Field(description="succeeded 且 `include_result=true` 時才有")


ERRORS = {
    400: "請求內容有誤，或沒有確認同意保留影片",
    403: "跨站請求",
    404: "沒有這筆分析，或 token 不對、結果已過期",
    408: "上傳逾時",
    409: "分析尚未完成、尚未送出回饋，或回饋已被管理端移除",
    410: "分析被後台打斷（管理員取消、下架、重啟或更新），`detail` 是原因",
    413: "影片超過 512 MiB",
    415: "Content-Type 不是 video/mp4",
    422: "輸入格式不符，或影片不符合要求",
    429: "同一來源同時分析的數量已達上限",
    503: "下架維護中、名額已滿或尚未設定模型",
    507: "捐贈素材區已滿",
}


def responses(*codes):
    return {code: {"model": Error, "description": ERRORS[code]} for code in codes}


def request_spec(token=True, video=False, headers=()):
    spec = {}
    if token:
        spec["security"] = [{"jobToken": []}]
    if video:
        spec["requestBody"] = {"required": True, "content": {"video/mp4": {
            "schema": {"type": "string", "format": "binary"}}}}
    if headers:
        spec["parameters"] = [
            {"name": name, "in": "header", "required": True, "schema": {"type": "string", "enum": [value]}}
            for name, value in headers]
    return spec


def public_spec(app):
    spec = app.openapi()
    spec.setdefault("components", {})["securitySchemes"] = {"jobToken": {"type": "http", "scheme": "bearer"}}
    return spec
