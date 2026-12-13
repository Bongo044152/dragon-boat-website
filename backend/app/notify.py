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
BOT_NAME = "龍舟 Demo"
# Discord 會自己抓這張圖，所以要是公開網址
AVATAR_URL = "https://www.dragon.bongo.men/assets/notify-avatar.png"
GREEN, RED, ORANGE, GRAY = 0x8FD2BD, 0xE5646E, 0xE8AE69, 0x8494A7
RATING = "評分："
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


def card(title, color, rules=(), fields=(), description=None):
    """組成一則 Discord embed。"""
    embed = {"title": title, "color": color, "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
             "fields": [{"name": name, "value": value, "inline": True} for name, value in fields]}
    footer = [f"規則：{'、'.join(rules)}"] if rules else []
    commit = os.getenv("DRAGON_COMMIT", "unknown")
    if commit != "unknown":
        footer.append(commit[:7])
    if footer:
        embed["footer"] = {"text": "｜".join(footer)}
    if description:
        embed["description"] = description
    return embed


def quote(text):
    # 訪客輸入的文字放進程式碼區塊，markdown 連結才不會在頻道裡變成可點的
    return f"```\n{text.replace('```', chr(39) * 3)}\n```"


def post(webhook, embed):
    """送出一則訊息；成功回傳 None，失敗回傳原因（不含網址）。"""
    global last_error
    body = {"username": BOT_NAME, "avatar_url": AVATAR_URL, "embeds": [embed], "allowed_mentions": {"parse": []}}
    request = urllib.request.Request(
        webhook, data=json.dumps(body).encode(),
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


def send(webhook, embed):
    # 背景發送，不讓使用者的請求等 Discord
    task = asyncio.create_task(asyncio.to_thread(post, webhook, embed))
    tasks.add(task)
    task.add_done_callback(tasks.discard)


def event(name, title, color, fields=()):
    webhook, rules = load()
    matched = [rule.name for rule in rules if rule.enabled and rule.event == name]
    if webhook and matched:
        send(webhook, card(title, color, matched, fields))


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
    if not matched:
        return
    # 網站把星數放在標籤裡（評分：3 星），拆成獨立欄位顯示
    stars = next((int(tag[len(RATING)]) for tag in tags
                  if tag.startswith(RATING) and tag[len(RATING):len(RATING) + 1] in "12345" and len(tag) > len(RATING)), None)
    others = [tag.replace("`", "'") for tag in tags if not tag.startswith(RATING)]
    fields = [("評分", "★" * stars + "☆" * (5 - stars))] if stars else []
    fields.append(("影片", "有" if video else "尚無"))
    if others:
        fields.append(("標籤", " ".join(f"`{tag}`" for tag in others)))
    send(webhook, card(f"回饋 #{feedback_id}｜{'讚' if vote == 'up' else '倒讚'}", GREEN if vote == "up" else RED,
                       matched, fields, quote(reason) if reason else None))
