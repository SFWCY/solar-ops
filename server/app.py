"""Authentication, state sync, compressed photo storage, user management, and static delivery."""

import hashlib
import json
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

from flask import (
    Flask,
    Response,
    abort,
    g,
    jsonify,
    redirect,
    render_template,
    request,
    send_from_directory,
    session,
    url_for,
)
from werkzeug.security import check_password_hash, generate_password_hash

PREFIX = "/solar-ops/"
MOBILE_ENTRY = PREFIX + "mobile"
STATE = Path(os.environ.get("SOLAR_STATE", "/var/lib/solar-ops"))
STATE_DB = STATE / "app_state.sqlite3"
UPLOAD_DIR = STATE / "uploads"
ASSETS = Path(__file__).resolve().parent.parent / "dist"
SESSION_AGE = 12 * 60 * 60
USER_PATTERN = re.compile(r"[a-z0-9_.-]{2,32}")
PHOTO_ID_PATTERN = re.compile(r"[0-9a-f]{24}")
HASH_ROUTE = re.compile(r"#/[a-z]+(?:\?[^#\r\n]{0,500})?")
ROLES = {"admin", "dispatcher", "field"}
MAX_PHOTO_BYTES = 1_048_576  # 1 MB cap: accepts compressed JPEG only
MAX_STATE_BYTES = 6 * 1024 * 1024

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
    MAX_CONTENT_LENGTH=8 * 1024 * 1024,
)

COPY = {
    "zh-CN": ("日巡 · 光伏运维", "登录工作台", "用户名", "密码", "登录", "用户名或密码有误。"),
    "en": ("Rixun · Solar Operations", "Sign in", "Username", "Password", "Sign in", "The username or password is incorrect."),
    "th": ("ริซุน · ปฏิบัติการโซลาร์", "เข้าสู่ระบบ", "ชื่อผู้ใช้", "รหัสผ่าน", "เข้าสู่ระบบ", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"),
}
DUMMY_HASH = generate_password_hash(secrets.token_hex(32))


def connect():
    db = sqlite3.connect(STATE / "accounts.sqlite3", timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA busy_timeout=10000")
    db.execute("PRAGMA foreign_keys=ON")
    return db


def state_connect():
    db = sqlite3.connect(STATE_DB, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA busy_timeout=10000")
    return db


def init_db():
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(STATE / "accounts.sqlite3", timeout=10, isolation_level=None)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA busy_timeout=10000")
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE")
        try:
            db.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    username TEXT PRIMARY KEY,
                    password_hash TEXT NOT NULL,
                    display_name TEXT NOT NULL DEFAULT '',
                    role TEXT NOT NULL DEFAULT 'field',
                    team TEXT NOT NULL DEFAULT '',
                    active INTEGER NOT NULL DEFAULT 1,
                    created_at INTEGER NOT NULL DEFAULT 0
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS logins (
                    token_hash TEXT PRIMARY KEY,
                    username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
                    expires INTEGER NOT NULL
                )
            """)
            existing_cols = {
                row["name"] for row in db.execute("PRAGMA table_info(users)").fetchall()
            }
            migrations = [
                ("display_name", "ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''"),
                ("role", "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'field'"),
                ("team", "ALTER TABLE users ADD COLUMN team TEXT NOT NULL DEFAULT ''"),
                ("active", "ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1"),
                ("created_at", "ALTER TABLE users ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0"),
            ]
            for col_name, stmt in migrations:
                if col_name not in existing_cols:
                    db.execute(stmt)
            admin_count = db.execute(
                "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1"
            ).fetchone()[0]
            total_count = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if total_count > 0 and admin_count == 0:
                now_ts = int(time.time())
                db.execute(
                    """
                    UPDATE users
                    SET role='admin',
                        active=1,
                        display_name=CASE WHEN display_name='' THEN username ELSE display_name END,
                        created_at=CASE WHEN created_at=0 THEN ? ELSE created_at END
                    """,
                    (now_ts,),
                )
            db.execute("COMMIT")
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    with closing(state_connect()) as sdb:
        sdb.execute("""
            CREATE TABLE IF NOT EXISTS workspace_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                version INTEGER NOT NULL DEFAULT 0,
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                updated_by TEXT NOT NULL DEFAULT ''
            );
        """)


init_db()


def db_conn():
    if "db" not in g:
        g.db = connect()
    return g.db


def state_db_conn():
    if "sdb" not in g:
        g.sdb = state_connect()
    return g.sdb


@app.teardown_appcontext
def close_db(_error):
    if "db" in g:
        g.db.close()
    if "sdb" in g:
        g.sdb.close()


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _user_dict(row):
    return {
        "username": row["username"],
        "displayName": row["display_name"] or row["username"],
        "role": row["role"] if row["role"] in ROLES else "field",
        "team": row["team"] or "",
        "active": bool(row["active"]),
        "createdAt": int(row["created_at"] or 0),
    }


def current_user_record():
    token = session.get("auth")
    if not token:
        return None
    row = db_conn().execute(
        """
        SELECT u.username, u.display_name, u.role, u.team, u.active, u.created_at
        FROM logins l
        JOIN users u ON u.username = l.username
        WHERE l.token_hash=? AND l.expires>? AND u.active=1
        """,
        (token_hash(token), int(time.time())),
    ).fetchone()
    return _user_dict(row) if row else None


def current_user():
    rec = current_user_record()
    return rec["username"] if rec else None


def csrf_token():
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(24)
    return session["csrf"]


def verify_csrf():
    expected = session.get("csrf")
    actual = request.form.get("csrf", "")
    if not expected or not actual.isascii() or not secrets.compare_digest(expected, actual):
        abort(403)


def verify_api_csrf():
    expected = session.get("csrf")
    actual = request.headers.get("X-CSRF-Token", "")
    if not expected or not actual.isascii() or not secrets.compare_digest(expected, actual):
        return False
    return True


def require_api_user():
    user = current_user_record()
    if not user:
        return None, (jsonify({"error": "unauthorized"}), 401)
    return user, None


def require_api_admin():
    user, err = require_api_user()
    if err:
        return None, err
    if user["role"] != "admin":
        return None, (jsonify({"error": "forbidden", "message": "仅管理员可管理平台账号。"}), 403)
    return user, None


@app.after_request
def secure_headers(response):
    if "Cache-Control" not in response.headers:
        response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.route(PREFIX + "login", methods=["GET", "POST"])
def login():
    if request.content_length and request.content_length > 16384:
        abort(413)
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
        row = db.execute(
            "SELECT password_hash, active FROM users WHERE username=?", (username,)
        ).fetchone()
        valid = (
            row is not None
            and row["active"] == 1
            and len(password) <= 256
            and check_password_hash(row["password_hash"], password)
        )
        if not row:
            check_password_hash(DUMMY_HASH, password)
        if valid:
            auth = secrets.token_urlsafe(32)
            now = int(time.time())
            with db:
                db.execute("DELETE FROM logins WHERE expires<=?", (now,))
                old_token = session.get("auth")
                if old_token:
                    db.execute("DELETE FROM logins WHERE token_hash=?", (token_hash(old_token),))
                db.execute(
                    "INSERT INTO logins VALUES (?, ?, ?)",
                    (token_hash(auth), username, now + SESSION_AGE),
                )
            session.clear()
            session.permanent = True
            session["auth"] = auth
            if language != "zh-CN":
                session["preferred_lang"] = language
            return redirect(landing + target, 303)
        return (
            render_template(
                "login.html",
                lang=language,
                words=COPY[language],
                csrf=csrf_token(),
                target=target,
                mobile=mobile,
                error=True,
            ),
            401,
        )
    if current_user():
        return redirect(landing)
    return render_template(
        "login.html",
        lang=language,
        words=COPY[language],
        csrf=csrf_token(),
        target="",
        mobile=mobile,
        error=False,
    )


@app.post(PREFIX + "logout")
def logout():
    if request.content_length and request.content_length > 16384:
        abort(413)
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


# ---- Multi-device State Sync API ----


@app.get(PREFIX + "api/state")
def get_state():
    _user, err = require_api_user()
    if err:
        return err
    row = state_db_conn().execute(
        "SELECT version, payload, updated_at, updated_by FROM workspace_state WHERE id=1"
    ).fetchone()
    if not row:
        return jsonify({"initialized": False, "version": 0, "updatedAt": 0, "updatedBy": "", "db": None})
    return jsonify(
        {
            "initialized": True,
            "version": row["version"],
            "updatedAt": row["updated_at"],
            "updatedBy": row["updated_by"],
            "db": json.loads(row["payload"]),
        }
    )


@app.get(PREFIX + "api/state/version")
def get_state_version():
    _user, err = require_api_user()
    if err:
        return err
    row = state_db_conn().execute(
        "SELECT version, updated_at, updated_by FROM workspace_state WHERE id=1"
    ).fetchone()
    if not row:
        return jsonify({"initialized": False, "version": 0, "updatedAt": 0, "updatedBy": ""})
    return jsonify(
        {
            "initialized": True,
            "version": row["version"],
            "updatedAt": row["updated_at"],
            "updatedBy": row["updated_by"],
        }
    )


@app.put(PREFIX + "api/state")
def put_state():
    user, err = require_api_user()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    raw = request.get_data()
    if len(raw) > MAX_STATE_BYTES:
        return jsonify({"error": "state_too_large", "message": "数据体过大，请减少内嵌图片后再保存。"}), 413
    try:
        body = json.loads(raw.decode("utf-8"))
    except Exception:
        return jsonify({"error": "invalid_json"}), 400
    base_version = body.get("baseVersion")
    db_obj = body.get("db")
    if (
        not isinstance(base_version, int)
        or base_version < 0
        or not isinstance(db_obj, dict)
        or not isinstance(db_obj.get("sites"), list)
        or not isinstance(db_obj.get("tickets"), list)
    ):
        return jsonify({"error": "invalid_payload"}), 400

    payload_text = json.dumps(db_obj, ensure_ascii=False, separators=(",", ":"))
    now_ts = int(time.time())
    sdb = state_db_conn()
    sdb.execute("BEGIN IMMEDIATE")
    try:
        row = sdb.execute(
            "SELECT version, payload, updated_at, updated_by FROM workspace_state WHERE id=1"
        ).fetchone()
        if row is None:
            if base_version != 0:
                sdb.execute("ROLLBACK")
                return jsonify({"error": "uninitialized", "version": 0}), 409
            new_version = 1
            sdb.execute(
                "INSERT INTO workspace_state (id, version, payload, updated_at, updated_by) VALUES (1, ?, ?, ?, ?)",
                (new_version, payload_text, now_ts, user["username"]),
            )
            sdb.execute("COMMIT")
            return jsonify({"version": new_version, "updatedAt": now_ts, "updatedBy": user["username"]})

        if row["version"] != base_version:
            sdb.execute("ROLLBACK")
            return (
                jsonify(
                    {
                        "error": "conflict",
                        "version": row["version"],
                        "updatedAt": row["updated_at"],
                        "updatedBy": row["updated_by"],
                        "db": json.loads(row["payload"]),
                    }
                ),
                409,
            )

        new_version = base_version + 1
        sdb.execute(
            "UPDATE workspace_state SET version=?, payload=?, updated_at=?, updated_by=? WHERE id=1",
            (new_version, payload_text, now_ts, user["username"]),
        )
        sdb.execute("COMMIT")
        return jsonify({"version": new_version, "updatedAt": now_ts, "updatedBy": user["username"]})
    except Exception:
        sdb.execute("ROLLBACK")
        raise


@app.post(PREFIX + "api/state/reset")
def reset_state():
    _user, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    sdb = state_db_conn()
    sdb.execute("BEGIN IMMEDIATE")
    try:
        sdb.execute("DELETE FROM workspace_state WHERE id=1")
        sdb.execute("COMMIT")
    except Exception:
        sdb.execute("ROLLBACK")
        raise
    return jsonify({"ok": True})


# ---- Compressed-Only Photo Storage API ----


@app.post(PREFIX + "api/photos")
def upload_photo():
    _user, err = require_api_user()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403

    if "file" in request.files:
        raw = request.files["file"].read(MAX_PHOTO_BYTES + 1)
    else:
        raw = request.get_data()

    if not raw:
        return jsonify({"error": "empty_photo", "message": "照片内容为空。"}), 400
    if len(raw) > MAX_PHOTO_BYTES:
        return (
            jsonify(
                {
                    "error": "photo_too_large",
                    "message": "仅支持上传前端压缩后的照片（1 MB 以内），请勿直接上传原图。",
                }
            ),
            413,
        )
    if not raw.startswith(b"\xff\xd8\xff") or raw.rfind(b"\xff\xd9") < 2:
        return jsonify({"error": "invalid_jpeg", "message": "仅支持压缩后的 JPEG 照片。"}), 400

    photo_id = secrets.token_hex(12)
    target = UPLOAD_DIR / f"{photo_id}.jpg"
    tmp_path = UPLOAD_DIR / f".tmp-{photo_id}-{secrets.token_hex(4)}"
    with open(tmp_path, "wb") as handle:
        handle.write(raw)
    os.replace(tmp_path, target)
    return jsonify({"url": f"./api/photos/{photo_id}.jpg", "bytes": len(raw)}), 201


@app.get(PREFIX + "api/photos/<photo_id>.jpg")
def serve_photo(photo_id):
    _user, err = require_api_user()
    if err:
        return err
    if not PHOTO_ID_PATTERN.fullmatch(photo_id):
        abort(404)
    resp = send_from_directory(UPLOAD_DIR, f"{photo_id}.jpg", mimetype="image/jpeg", conditional=True)
    resp.headers["Cache-Control"] = "private, max-age=86400"
    return resp


# ---- Platform Account Management API ----


@app.get(PREFIX + "api/me")
def get_me():
    user, err = require_api_user()
    if err:
        return err
    return jsonify(user)


@app.post(PREFIX + "api/me/password")
def change_my_password():
    user, err = require_api_user()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    body = request.get_json(silent=True) or {}
    current_pw = str(body.get("currentPassword") or "")
    new_pw = str(body.get("newPassword") or "")
    if not 8 <= len(new_pw) <= 256:
        return jsonify({"error": "invalid_password", "message": "新密码长度需为 8 至 256 位。"}), 400

    db = db_conn()
    row = db.execute("SELECT password_hash FROM users WHERE username=?", (user["username"],)).fetchone()
    if not row or len(current_pw) > 256 or not check_password_hash(row["password_hash"], current_pw):
        return jsonify({"error": "wrong_password", "message": "当前密码不正确。"}), 400

    current_token = token_hash(session.get("auth", ""))
    with db:
        db.execute(
            "UPDATE users SET password_hash=? WHERE username=?",
            (generate_password_hash(new_pw), user["username"]),
        )
        db.execute(
            "DELETE FROM logins WHERE username=? AND token_hash!=?",
            (user["username"], current_token),
        )
    return jsonify({"ok": True})


@app.get(PREFIX + "api/users")
def list_users():
    _user, err = require_api_user()
    if err:
        return err
    rows = db_conn().execute(
        "SELECT username, display_name, role, team, active, created_at FROM users ORDER BY created_at ASC, username ASC"
    ).fetchall()
    return jsonify({"users": [_user_dict(row) for row in rows]})


@app.post(PREFIX + "api/users")
def create_user():
    _admin, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    body = request.get_json(silent=True) or {}
    username = str(body.get("username") or "").strip().lower()
    password = str(body.get("password") or "")
    display_name = str(body.get("displayName") or "").strip()[:40] or username
    role = str(body.get("role") or "field").strip()
    team = str(body.get("team") or "").strip()[:40]

    if not USER_PATTERN.fullmatch(username):
        return jsonify({"error": "invalid_username", "message": "账号需为 2-32 位小写字母、数字或 . _ - 字符。"}), 400
    if not 8 <= len(password) <= 256:
        return jsonify({"error": "invalid_password", "message": "密码长度需为 8 至 256 位。"}), 400
    if role not in ROLES:
        return jsonify({"error": "invalid_role", "message": "无效角色类型。"}), 400

    db = db_conn()
    if db.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        return jsonify({"error": "duplicate_user", "message": "该账号已存在。"}), 409

    now_ts = int(time.time())
    with db:
        db.execute(
            "INSERT INTO users (username, password_hash, display_name, role, team, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
            (username, generate_password_hash(password), display_name, role, team, now_ts),
        )
    row = db.execute(
        "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
        (username,),
    ).fetchone()
    return jsonify({"user": _user_dict(row)}), 201


@app.patch(PREFIX + "api/users/<username>")
def update_user(username):
    _admin, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    target_name = username.strip().lower()
    db = db_conn()
    existing = db.execute(
        "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
        (target_name,),
    ).fetchone()
    if not existing:
        return jsonify({"error": "not_found", "message": "账号不存在。"}), 404

    body = request.get_json(silent=True) or {}
    display_name = (
        str(body["displayName"]).strip()[:40] if "displayName" in body else existing["display_name"]
    ) or target_name
    role = str(body["role"]).strip() if "role" in body else existing["role"]
    team = str(body["team"]).strip()[:40] if "team" in body else existing["team"]
    active = bool(body["active"]) if "active" in body else bool(existing["active"])
    new_pw = body.get("password")

    if role not in ROLES:
        return jsonify({"error": "invalid_role", "message": "无效角色类型。"}), 400
    if new_pw is not None and new_pw != "" and not 8 <= len(str(new_pw)) <= 256:
        return jsonify({"error": "invalid_password", "message": "新密码长度需为 8 至 256 位。"}), 400

    # Ensure at least one active admin remains
    if existing["role"] == "admin" and existing["active"] == 1 and (role != "admin" or not active):
        other_admins = db.execute(
            "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND username!=?",
            (target_name,),
        ).fetchone()[0]
        if other_admins == 0:
            return jsonify({"error": "last_admin", "message": "系统至少需保留一位启用中的管理员。"}), 400

    with db:
        db.execute(
            "UPDATE users SET display_name=?, role=?, team=?, active=? WHERE username=?",
            (display_name, role, team, 1 if active else 0, target_name),
        )
        if new_pw:
            db.execute(
                "UPDATE users SET password_hash=? WHERE username=?",
                (generate_password_hash(str(new_pw)), target_name),
            )
            db.execute("DELETE FROM logins WHERE username=?", (target_name,))
        elif not active:
            db.execute("DELETE FROM logins WHERE username=?", (target_name,))

    updated = db.execute(
        "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
        (target_name,),
    ).fetchone()
    return jsonify({"user": _user_dict(updated)})


@app.delete(PREFIX + "api/users/<username>")
def delete_user(username):
    admin, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    target_name = username.strip().lower()
    if target_name == admin["username"]:
        return jsonify({"error": "cannot_delete_self", "message": "不能删除当前登录的管理员账号。"}), 400

    db = db_conn()
    existing = db.execute(
        "SELECT role, active FROM users WHERE username=?", (target_name,)
    ).fetchone()
    if not existing:
        return jsonify({"error": "not_found", "message": "账号不存在。"}), 404

    if existing["role"] == "admin" and existing["active"] == 1:
        other_admins = db.execute(
            "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND username!=?",
            (target_name,),
        ).fetchone()[0]
        if other_admins == 0:
            return jsonify({"error": "last_admin", "message": "系统至少需保留一位启用中的管理员。"}), 400

    with db:
        db.execute("DELETE FROM logins WHERE username=?", (target_name,))
        db.execute("DELETE FROM users WHERE username=?", (target_name,))
    return jsonify({"ok": True})


@app.get(PREFIX + "login-photo.jpg")
def login_photo():
    return send_from_directory(ASSETS, "solar.jpg")


@app.get(PREFIX + "fonts/<filename>")
def login_font(filename):
    if filename not in {"type.css", "instrument-sans.woff2", "noto-sans-thai.woff2"}:
        abort(404)
    return send_from_directory(ASSETS / "fonts", filename)


@app.get(MOBILE_ENTRY + "/")
def canonical_mobile():
    return redirect(MOBILE_ENTRY)


@app.get(PREFIX)
@app.get(MOBILE_ENTRY, defaults={"asset": "mobile.html"})
@app.get(PREFIX + "<path:asset>")
def protected_site(asset="index.html"):
    user = current_user_record()
    entry_page = asset in {"index.html", "mobile.html"}
    if not user:
        if entry_page:
            return redirect(url_for("login", **({"view": "mobile"} if asset == "mobile.html" else {})))
        abort(401)
    if entry_page:
        document = (ASSETS / asset).read_text()
        metadata = (
            f'<meta name="solar-account" content="{escape(user["username"], quote=True)}">\n'
            f'<meta name="solar-role" content="{escape(user["role"], quote=True)}">\n'
            f'<meta name="solar-csrf" content="{csrf_token()}">\n'
            f'<meta name="solar-language" content="{session.get("preferred_lang", "")}">\n'
        )
        return Response(document.replace("<title>", metadata + "<title>", 1), mimetype="text/html")
    if asset == "sw.js":
        abort(404)
    return send_from_directory(ASSETS, asset, conditional=True)


def set_user(username, password, role="admin", display_name="", team=""):
    if not USER_PATTERN.fullmatch(username) or not 8 <= len(password) <= 256:
        raise SystemExit("Use a valid username and a password of 8 to 256 characters.")
    if role not in ROLES:
        raise SystemExit("Role must be admin, dispatcher, or field.")
    now_ts = int(time.time())
    with closing(connect()) as db, db:
        db.execute(
            """
            INSERT INTO users (username, password_hash, display_name, role, team, active, created_at)
            VALUES (?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(username) DO UPDATE SET
              password_hash=excluded.password_hash,
              role=excluded.role,
              active=1
            """,
            (username, generate_password_hash(password), display_name or username, role, team, now_ts),
        )
        db.execute("DELETE FROM logins WHERE username=?", (username,))


if __name__ == "__main__":
    init_db()
    if len(sys.argv) >= 3 and sys.argv[1] == "set-user":
        cli_role = sys.argv[3] if len(sys.argv) >= 4 else "admin"
        set_user(sys.argv[2], sys.stdin.readline().rstrip("\r\n"), role=cli_role)
    elif sys.argv[1:] != ["init"]:
        raise SystemExit("Usage: app.py init or app.py set-user USERNAME [ROLE]")
