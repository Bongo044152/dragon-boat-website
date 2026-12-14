import json
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

DATA = Path(os.getenv("DRAGON_MVP_DATA", "/data/mvp"))
DONATIONS = DATA / "donations"
FEEDBACK_DB = DATA / "feedback.sqlite3"
STATE = DATA / "state.json"
ACCESS_KEYS = DATA / "access_keys.json"
LOG = DATA / "logs" / "app.log"
DONATION_LIMIT = 5 * 1024**3


@contextmanager
def database():
    db = sqlite3.connect(FEEDBACK_DB)
    try:
        with db:
            yield db
    finally:
        db.close()


def init():
    DONATIONS.mkdir(parents=True, exist_ok=True, mode=0o700)
    LOG.parent.mkdir(exist_ok=True)
    with database() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS feedback (
            id INTEGER PRIMARY KEY, vote TEXT NOT NULL, tags TEXT NOT NULL,
            reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            video TEXT
        )""")
        # 舊資料庫沒有 video 欄
        if "video" not in [column[1] for column in db.execute("PRAGMA table_info(feedback)")]:
            db.execute("ALTER TABLE feedback ADD COLUMN video TEXT")
        db.execute("""CREATE TABLE IF NOT EXISTS analysis (
            id INTEGER PRIMARY KEY, status TEXT NOT NULL, duration_s REAL NOT NULL,
            frames INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")


def load_state():
    state = {"online": True, "updated_at": None, "update_failure": None}
    try:
        state.update(json.loads(STATE.read_text(encoding="utf-8")))
    except FileNotFoundError:
        pass
    return state


def load_access_keys():
    """尚未過期的通行金鑰。"""
    try:
        keys = json.loads(ACCESS_KEYS.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    return [item for item in keys if item["expires_at"] > time.time()]


def save_access_keys(keys):
    temporary = ACCESS_KEYS.with_suffix(".tmp")
    temporary.touch(mode=0o600)
    temporary.write_text(json.dumps(keys, ensure_ascii=False), encoding="utf-8")
    temporary.replace(ACCESS_KEYS)


def save_state(state):
    temporary = STATE.with_suffix(".tmp")
    temporary.write_text(json.dumps(state), encoding="utf-8")
    temporary.replace(STATE)
