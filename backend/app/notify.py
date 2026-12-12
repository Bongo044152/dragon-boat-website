"""依過濾規則把事件推送到 Discord webhook。設定由管理 API 修改。"""
import asyncio
import json
import logging
import os
import urllib.request
from datetime import datetime, timezone
from http.client import HTTPException as ConnectionFailed
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import store

WEBHOOK_PREFIX = "https://discord.com/api/webhooks/"
CONFIG = store.DATA / "notify.json"
FEEDBACK_ONLY = ("vote", "has_comment", "has_video", "tags")
logger = logging.getLogger("uvicorn.error")
tasks = set()
last_error = None


class Rule(BaseModel):
    """一條規則裡的條件要全部成立；條件是 null 代表不限。"""
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=50)
    event: Literal["feedback", "analysis_failed", "site_online_changed"]
    enabled: bool = True
    vote: Literal["up", "down"] | None = Field(None, description="只用於 feedback")
    has_comment: bool | None = Field(None, description="只用於 feedback；理由欄有沒有寫，只選標籤不算")
    has_video: bool | None = Field(None, description="只用於 feedback；比對當下有沒有影片")
    tags: list[str] | None = Field(None, description="只用於 feedback；中任一個就算")

    @model_validator(mode="after")
    def conditions_match_event(self):
        if self.event != "feedback" and any(getattr(self, name) is not None for name in FEEDBACK_ONLY):
            raise ValueError("vote、has_comment、has_video、tags 只能用在 feedback")
        return self


DEFAULT_RULES = [Rule(name="倒讚", event="feedback", vote="down")]


def load():
    try:
        data = json.loads(CONFIG.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None, DEFAULT_RULES
    return data["webhook"], [Rule(**rule) for rule in data["rules"]]


def save(webhook, rules):
    temporary = CONFIG.with_suffix(".tmp")
    # 網址本身就是發文權限，只給服務帳號讀
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as output:
        json.dump({"webhook": webhook, "rules": [rule.model_dump() for rule in rules]}, output, ensure_ascii=False)
    temporary.replace(CONFIG)


def post(webhook, text):
    """送出一則訊息；成功回傳 None，失敗回傳原因（不含網址）。"""
    global last_error
    request = urllib.request.Request(
        webhook, data=json.dumps({"content": text[:1900], "allowed_mentions": {"parse": []}}).encode(),
        headers={"Content-Type": "application/json", "User-Agent": "dragon-boat-notify"})
    try:
        with urllib.request.urlopen(request, timeout=5):
            pass
    except (OSError, ConnectionFailed, ValueError) as exc:
        error = str(getattr(exc, "reason", None) or type(exc).__name__)
        at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        last_error = {"at": at, "detail": error}
        logger.warning("Notification failed: %s", error)
        return error
    last_error = None
    return None


def send(webhook, text):
    # 背景發送，不讓使用者的請求等 Discord
    task = asyncio.create_task(asyncio.to_thread(post, webhook, text))
    tasks.add(task)
    task.add_done_callback(tasks.discard)


def event(name, text):
    webhook, rules = load()
    matched = [rule.name for rule in rules if rule.enabled and rule.event == name]
    if webhook and matched:
        send(webhook, f"龍舟 Demo｜{text}\n規則：{'、'.join(matched)}")


def feedback(feedback_id, notified):
    """送出回饋和收到影片時各呼叫一次；notified 記住發過的規則，同一條不重複發。"""
    webhook, rules = load()
    if not webhook:
        return
    with store.database() as db:
        row = db.execute("SELECT vote, tags, reason, video FROM feedback WHERE id = ?", (feedback_id,)).fetchone()
    if not row:
        return
    vote, tags, reason, video = row[0], json.loads(row[1]), row[2], row[3]
    matched = []
    for rule in rules:
        key = rule.model_dump_json()
        if (rule.enabled and rule.event == "feedback" and key not in notified
                and rule.vote in (None, vote)
                and rule.has_comment in (None, bool(reason))
                and rule.has_video in (None, bool(video))
                and (rule.tags is None or set(rule.tags) & set(tags))):
            notified.add(key)
            matched.append(rule.name)
    if matched:
        send(webhook, "\n".join([
            f"龍舟 Demo｜回饋 #{feedback_id}（{'讚' if vote == 'up' else '倒讚'}）",
            f"規則：{'、'.join(matched)}",
            f"標籤：{'、'.join(tags) or '無'}",
            f"影片：{'有' if video else '尚無'}",
            f"理由：{reason or '無'}",
        ]))
