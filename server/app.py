"""Authentication and protected static delivery for the Solar Ops demo."""

import hashlib
import os
import re
import secrets
import sqlite3
import sys
import time
from contextlib import closing
from datetime import timedelta
from html import escape
from pathlib import Path

from flask import Flask, Response, abort, g, redirect, render_template, request, send_from_directory, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

PREFIX = "/solar-ops/"
MOBILE_ENTRY = PREFIX + "mobile"
STATE = Path(os.environ.get("SOLAR_STATE", "/var/lib/solar-ops"))
ASSETS = Path(__file__).resolve().parent.parent / "dist"
SESSION_AGE = 12 * 60 * 60
USER_PATTERN = re.compile(r"[a-z0-9_.-]{2,32}")
HASH_ROUTE = re.compile(r"#/[a-z]+(?:\?[^#\r\n]{0,500})?")
app = Flask(__name__)
app.config.update(
    SECRET_KEY=(STATE / "secret").read_text().strip(),
    SESSION_COOKIE_NAME="solar_ops_session",
    SESSION_COOKIE_PATH=PREFIX,
    SESSION_COOKIE_SECURE=os.environ.get("SOLAR_ALLOW_HTTP") != "1",
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(seconds=SESSION_AGE),
    SESSION_REFRESH_EACH_REQUEST=False,
    MAX_CONTENT_LENGTH=4096,
)

COPY = {
    "zh-CN": ("日巡 · 光伏运维", "登录工作台", "用户名", "密码", "登录", "用户名或密码有误。"),
    "en": ("Rixun · Solar Operations", "Sign in", "Username", "Password", "Sign in", "The username or password is incorrect."),
    "th": ("ริซุน · ปฏิบัติการโซลาร์", "เข้าสู่ระบบ", "ชื่อผู้ใช้", "รหัสผ่าน", "เข้าสู่ระบบ", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"),
}
DUMMY_HASH = generate_password_hash(secrets.token_hex(32))


def connect():
    db = sqlite3.connect(STATE / "accounts.sqlite3", timeout=5)
    db.execute("PRAGMA foreign_keys=ON")
    return db


def init_db():
    with closing(connect()) as db, db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY,
                password_hash TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS logins (
                token_hash TEXT PRIMARY KEY,
                username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
                expires INTEGER NOT NULL
            );
        """)


def db_conn():
    if "db" not in g:
        g.db = connect()
    return g.db


@app.teardown_appcontext
def close_db(_error):
    if "db" in g:
        g.db.close()


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def current_user():
    token = session.get("auth")
    if not token:
        return None
    row = db_conn().execute(
        "SELECT username FROM logins WHERE token_hash=? AND expires>?",
        (token_hash(token), int(time.time())),
    ).fetchone()
    return row[0] if row else None


def csrf_token():
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(24)
    return session["csrf"]


def verify_csrf():
    expected = session.get("csrf")
    actual = request.form.get("csrf", "")
    if not expected or not actual.isascii() or not secrets.compare_digest(expected, actual):
        abort(403)


@app.after_request
def secure_headers(response):
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.route(PREFIX + "login", methods=["GET", "POST"])
def login():
    raw_lang = request.values.get("lang", "zh-CN")
    language = raw_lang if raw_lang in COPY else "zh-CN"
    mobile = request.values.get("view") == "mobile"
    landing = MOBILE_ENTRY if mobile else PREFIX
    next_page = request.form.get("next", "")
    target = next_page if HASH_ROUTE.fullmatch(next_page) else ""
    if request.method == "POST":
        verify_csrf()
        username = request.form.get("username", "").strip().lower()
        password = request.form.get("password", "")
        db = db_conn()
        row = db.execute("SELECT password_hash FROM users WHERE username=?", (username,)).fetchone()
        valid = len(password) <= 256 and check_password_hash(row[0] if row else DUMMY_HASH, password)
        if row and valid:
            auth = secrets.token_urlsafe(32)
            now = int(time.time())
            with db:
                db.execute("DELETE FROM logins WHERE expires<=?", (now,))
                old_token = session.get("auth")
                if old_token:
                    db.execute("DELETE FROM logins WHERE token_hash=?", (token_hash(old_token),))
                db.execute("INSERT INTO logins VALUES (?, ?, ?)", (token_hash(auth), username, now + SESSION_AGE))
            session.clear()
            session.permanent = True
            session["auth"] = auth
            if language != "zh-CN":
                session["preferred_lang"] = language
            return redirect(landing + target, 303)
        return render_template("login.html", lang=language, words=COPY[language], csrf=csrf_token(),
                               target=target, mobile=mobile, error=True), 401
    if current_user():
        return redirect(landing)
    return render_template("login.html", lang=language, words=COPY[language], csrf=csrf_token(),
                           target="", mobile=mobile, error=False)


@app.post(PREFIX + "logout")
def logout():
    verify_csrf()
    token = session.get("auth")
    language = request.form.get("lang", "zh-CN")
    if token:
        db = db_conn()
        with db:
            db.execute("DELETE FROM logins WHERE token_hash=?", (token_hash(token),))
    session.clear()
    arguments = {}
    if request.form.get("view") == "mobile":
        arguments["view"] = "mobile"
    if language in {"en", "th"}:
        arguments["lang"] = language
    return redirect(url_for("login", **arguments), 303)


@app.get(PREFIX + "login-photo.jpg")
def login_photo():
    return send_from_directory(ASSETS, "solar.jpg")


@app.get(PREFIX + "fonts/<filename>")
def login_font(filename):
    if filename not in {"type.css", "instrument-sans.woff2", "noto-sans-sc-ui.woff2", "noto-sans-thai.woff2"}:
        abort(404)
    return send_from_directory(ASSETS / "fonts", filename)


@app.get(MOBILE_ENTRY + "/")
def canonical_mobile():
    return redirect(MOBILE_ENTRY)


@app.get(PREFIX)
@app.get(MOBILE_ENTRY, defaults={"asset": "mobile.html"})
@app.get(PREFIX + "<path:asset>")
def protected_site(asset="index.html"):
    username = current_user()
    entry_page = asset in {"index.html", "mobile.html"}
    if not username:
        if entry_page:
            return redirect(url_for("login", **({"view": "mobile"} if asset == "mobile.html" else {})))
        abort(401)
    if entry_page:
        document = (ASSETS / asset).read_text()
        metadata = (
            f'<meta name="solar-account" content="{escape(username, quote=True)}">\n'
            f'<meta name="solar-csrf" content="{csrf_token()}">\n'
            f'<meta name="solar-language" content="{session.get("preferred_lang", "")}">\n'
        )
        return Response(document.replace("<title>", metadata + "<title>", 1), mimetype="text/html")
    if asset == "sw.js":
        abort(404)
    return send_from_directory(ASSETS, asset, conditional=True)


def set_user(username, password):
    if not USER_PATTERN.fullmatch(username) or not 8 <= len(password) <= 256:
        raise SystemExit("Use a valid username and a password of 8 to 256 characters.")
    with closing(connect()) as db, db:
        db.execute("INSERT INTO users VALUES (?, ?) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash",
                   (username, generate_password_hash(password)))
        db.execute("DELETE FROM logins WHERE username=?", (username,))


if __name__ == "__main__":
    init_db()
    if len(sys.argv) == 3 and sys.argv[1] == "set-user":
        set_user(sys.argv[2], sys.stdin.readline().rstrip("\r\n"))
    elif sys.argv[1:] != ["init"]:
        raise SystemExit("Usage: app.py init or app.py set-user USERNAME")
