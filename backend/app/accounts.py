import hashlib
import hmac
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path


DEFAULT_DB = Path(__file__).resolve().parents[1] / "data" / "accounts.sqlite3"
SESSION_SECONDS = 12 * 60 * 60
ITERATIONS = 600_000


@contextmanager
def database():
    path = Path(os.environ.get("DRAGON_DB", DEFAULT_DB))
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    try:
        db.execute("PRAGMA foreign_keys = ON")
        with db:
            yield db
    finally:
        db.close()


def initialize():
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY NOT NULL,
                salt BLOB NOT NULL, digest BLOB NOT NULL, iterations INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash BLOB PRIMARY KEY NOT NULL,
                username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
                expires INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
        """)


def derive(password, salt, iterations):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)


def create_account(username, password):
    username = username.strip()
    if not 1 <= len(username) <= 64 or not 12 <= len(password) <= 256:
        raise ValueError("帳號須為 1 至 64 字，密碼須為 12 至 256 字。")
    salt = secrets.token_bytes(16)
    with database() as db:
        db.execute("INSERT INTO users(username, salt, digest, iterations) VALUES (?, ?, ?, ?)",
                   (username, salt, derive(password, salt, ITERATIONS), ITERATIONS))


def token_hash(token):
    return hashlib.sha256(token.encode()).digest()


def authenticate(username, password, previous_token):
    with database() as db:
        row = db.execute("SELECT salt, digest, iterations FROM users WHERE username = ?",
                         (username,)).fetchone()
        # 未知帳號也執行相同成本的雜湊，避免用回應時間判斷帳號是否存在。
        salt, expected, rounds = row or (bytes(16), bytes(32), ITERATIONS)
        if not hmac.compare_digest(derive(password, salt, rounds), expected) or not row:
            return None
        token = secrets.token_urlsafe(32)
        now = int(time.time())
        db.execute("DELETE FROM sessions WHERE expires <= ? OR token_hash = ?",
                   (now, token_hash(previous_token)))
        db.execute("INSERT INTO sessions(token_hash, username, expires) VALUES (?, ?, ?)",
                   (token_hash(token), username, now + SESSION_SECONDS))
        return token


def session_user(token):
    if not token:
        return None
    with database() as db:
        row = db.execute("SELECT username FROM sessions WHERE token_hash = ? AND expires > ?",
                         (token_hash(token), int(time.time()))).fetchone()
        return row[0] if row else None
