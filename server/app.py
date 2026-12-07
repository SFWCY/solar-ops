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
PHOTO_SCOPES = {"field", "id_doc"}
MAX_PHOTO_BYTES = 1_048_576  # 1 MB cap: accepts compressed JPEG only
MAX_STATE_BYTES = 6 * 1024 * 1024
_last_cleanup_ts = 0.0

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


def accounts_write_connect():
    db = sqlite3.connect(STATE / "accounts.sqlite3", timeout=10, isolation_level=None)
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


def _extract_photo_ids(text):
    return set(re.findall(r"api/photos/([0-9a-f]{24})\.jpg", text or ""))


def _extract_id_doc_photo_ids(db_obj):
    pids = set()
    construction = db_obj.get("construction") if isinstance(db_obj, dict) else None
    if not isinstance(construction, list):
        return pids
    for job in construction:
        if not isinstance(job, dict):
            continue
        survey = job.get("survey")
        if not isinstance(survey, dict):
            continue
        doc_photos = survey.get("docPhotos")
        if not isinstance(doc_photos, dict):
            continue
        for key in ("idCopy", "householdCopy"):
            val = doc_photos.get(key)
            if isinstance(val, str):
                pids.update(_extract_photo_ids(val))
            elif isinstance(val, list):
                for entry in val:
                    if isinstance(entry, str):
                        pids.update(_extract_photo_ids(entry))
    return pids


def _promote_existing_id_doc_photos(sdb, id_doc_pids):
    targets = sorted(set(id_doc_pids or []))
    if not targets:
        return 0
    updated = 0
    for start in range(0, len(targets), 400):
        chunk = targets[start : start + 400]
        placeholders = ",".join("?" for _ in chunk)
        cur = sdb.execute(
            f"UPDATE photos SET scope='id_doc' WHERE photo_id IN ({placeholders}) AND scope!='id_doc'",
            chunk,
        )
        updated += cur.rowcount or 0
    return updated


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
            db.execute("""
                CREATE TABLE IF NOT EXISTS pending_owner_migrations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    old_name TEXT NOT NULL,
                    username TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS ambiguous_legacy_names (
                    legacy_name TEXT PRIMARY KEY,
                    recorded_at INTEGER NOT NULL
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
            now_ts = int(time.time())
            if total_count > 0 and admin_count == 0:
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
            dup_rows = db.execute(
                """
                SELECT CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END AS eff_name
                FROM users
                GROUP BY eff_name
                HAVING COUNT(*) > 1
                """
            ).fetchall()
            for dr in dup_rows:
                db.execute(
                    "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                    (dr["eff_name"], now_ts),
                )
            db.execute("COMMIT")
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    with closing(state_connect()) as sdb:
        sdb.execute("BEGIN IMMEDIATE")
        try:
            sdb.execute("""
                CREATE TABLE IF NOT EXISTS workspace_state (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    version INTEGER NOT NULL DEFAULT 0,
                    generation INTEGER NOT NULL DEFAULT 1,
                    payload TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    updated_by TEXT NOT NULL DEFAULT ''
                )
            """)
            ws_cols = {
                row["name"] for row in sdb.execute("PRAGMA table_info(workspace_state)").fetchall()
            }
            if "generation" not in ws_cols:
                sdb.execute(
                    "ALTER TABLE workspace_state ADD COLUMN generation INTEGER NOT NULL DEFAULT 1"
                )
            sdb.execute("""
                CREATE TABLE IF NOT EXISTS photos (
                    photo_id TEXT PRIMARY KEY,
                    scope TEXT NOT NULL DEFAULT 'field',
                    uploaded_by TEXT NOT NULL DEFAULT '',
                    bytes INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL DEFAULT 0
                )
            """)
            sdb.execute("""
                CREATE TABLE IF NOT EXISTS photo_access_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    photo_id TEXT NOT NULL,
                    username TEXT NOT NULL,
                    accessed_at INTEGER NOT NULL
                )
            """)
            ws_row = sdb.execute("SELECT payload FROM workspace_state WHERE id=1").fetchone()
            if ws_row and ws_row["payload"]:
                try:
                    existing_ws = json.loads(ws_row["payload"])
                    _promote_existing_id_doc_photos(sdb, _extract_id_doc_photo_ids(existing_ws))
                except Exception:
                    pass
            sdb.execute("COMMIT")
        except Exception:
            if sdb.in_transaction:
                sdb.execute("ROLLBACK")
            raise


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


def _empty_workspace_dict():
    return {
        "sites": [],
        "tickets": [],
        "plans": [],
        "templates": [
            {
                "id": "TP-01",
                "name": "光伏站点标准巡检",
                "type": "定期巡检",
                "items": ["检查支架、外观和接线状态", "检查逆变器和发电读数", "完成并现场签认"],
            },
            {
                "id": "TP-02",
                "name": "组件清洗",
                "type": "组件清洗",
                "items": ["确认作业条件与现场防护", "清洗组件表面", "检查清洗后组件及现场"],
            },
        ],
        "parts": [],
        "replacements": [],
        "construction": [],
        "skus": [],
        "stockMoves": [],
        "lifecycleVersion": 2,
    }


def _has_inline_id_doc(db_obj):
    construction = db_obj.get("construction")
    if not isinstance(construction, list):
        return False
    for job in construction:
        if not isinstance(job, dict):
            continue
        survey = job.get("survey")
        if not isinstance(survey, dict):
            continue
        doc_photos = survey.get("docPhotos")
        if not isinstance(doc_photos, dict):
            continue
        for key in ("idCopy", "householdCopy"):
            val = doc_photos.get(key)
            if isinstance(val, str) and val.strip().lower().startswith("data:image/"):
                return True
            if isinstance(val, list):
                for entry in val:
                    if isinstance(entry, str) and entry.strip().lower().startswith("data:image/"):
                        return True
    return False


def _find_missing_photo_refs(sdb, photo_ids):
    referenced = sorted(set(photo_ids or []))
    if not referenced:
        return []
    present = set()
    for start in range(0, len(referenced), 400):
        chunk = referenced[start : start + 400]
        placeholders = ",".join("?" for _ in chunk)
        rows = sdb.execute(
            f"SELECT photo_id FROM photos WHERE photo_id IN ({placeholders})",
            chunk,
        ).fetchall()
        present.update(r["photo_id"] for r in rows)
    return [pid for pid in referenced if pid not in present]


def _find_invalid_id_doc_scopes(sdb, id_doc_pids, existing_refs):
    targets = sorted(set(id_doc_pids or []))
    if not targets:
        return []
    scopes = {}
    for start in range(0, len(targets), 400):
        chunk = targets[start : start + 400]
        placeholders = ",".join("?" for _ in chunk)
        rows = sdb.execute(
            f"SELECT photo_id, scope FROM photos WHERE photo_id IN ({placeholders})",
            chunk,
        ).fetchall()
        for r in rows:
            scopes[r["photo_id"]] = r["scope"]
    invalid = []
    for pid in targets:
        if pid in scopes:
            if scopes[pid] != "id_doc":
                invalid.append(pid)
        elif pid not in existing_refs:
            invalid.append(pid)
    return invalid


def _migrate_legacy_owner_name_in_workspace(old_name, username, actor):
    if not old_name or not username or old_name == username:
        return 0
    now_ts = int(time.time())
    with closing(state_connect()) as sdb:
        sdb.execute("BEGIN IMMEDIATE")
        try:
            row = sdb.execute("SELECT version, payload FROM workspace_state WHERE id=1").fetchone()
            if not row or not row["payload"]:
                sdb.execute("COMMIT")
                return 0
            db_obj = json.loads(row["payload"])
            changes = 0
            for list_key, field in (
                ("tickets", "owner"),
                ("sites", "owner"),
                ("plans", "owner"),
                ("parts", "actor"),
                ("stockMoves", "operator"),
            ):
                items = db_obj.get(list_key)
                if isinstance(items, list):
                    for item in items:
                        if isinstance(item, dict) and item.get(field) == old_name:
                            item[field] = username
                            changes += 1
            jobs = db_obj.get("construction")
            if isinstance(jobs, list):
                for job in jobs:
                    if not isinstance(job, dict):
                        continue
                    handoff = job.get("handoff")
                    if isinstance(handoff, dict) and handoff.get("owner") == old_name:
                        handoff["owner"] = username
                        changes += 1
                    entries = job.get("entries")
                    if isinstance(entries, list):
                        for entry in entries:
                            if isinstance(entry, dict) and entry.get("author") == old_name:
                                entry["author"] = username
                                changes += 1
            if changes > 0:
                new_payload = json.dumps(db_obj, ensure_ascii=False, separators=(",", ":"))
                sdb.execute(
                    "UPDATE workspace_state SET version=?, payload=?, updated_at=?, updated_by=? WHERE id=1",
                    (row["version"] + 1, new_payload, now_ts, actor),
                )
            sdb.execute("COMMIT")
            return changes
        except Exception:
            if sdb.in_transaction:
                sdb.execute("ROLLBACK")
            raise


def _drain_pending_owner_migrations(target_username=None):
    total_migrated = 0
    with closing(accounts_write_connect()) as adb:
        if target_username:
            pending_rows = adb.execute(
                "SELECT id, old_name, username, actor FROM pending_owner_migrations WHERE username=? ORDER BY id ASC",
                (target_username,),
            ).fetchall()
        else:
            pending_rows = adb.execute(
                "SELECT id, old_name, username, actor FROM pending_owner_migrations ORDER BY id ASC"
            ).fetchall()
    for prow in pending_rows:
        changed = _migrate_legacy_owner_name_in_workspace(
            prow["old_name"], prow["username"], prow["actor"]
        )
        total_migrated += changed
        with closing(accounts_write_connect()) as adb:
            adb.execute("BEGIN IMMEDIATE")
            try:
                adb.execute("DELETE FROM pending_owner_migrations WHERE id=?", (prow["id"],))
                adb.execute("COMMIT")
            except Exception:
                if adb.in_transaction:
                    adb.execute("ROLLBACK")
                raise
    return total_migrated


def cleanup_orphan_photos(sdb, grace_seconds=86400):
    cutoff = int(time.time()) - max(0, int(grace_seconds))
    orphans = []
    sdb.execute("BEGIN IMMEDIATE")
    try:
        row = sdb.execute("SELECT payload FROM workspace_state WHERE id=1").fetchone()
        latest_payload = row["payload"] if row else ""
        referenced = set(re.findall(r"api/photos/([0-9a-f]{24})\.jpg", latest_payload or ""))
        rows = sdb.execute(
            "SELECT photo_id FROM photos WHERE created_at <= ?", (cutoff,)
        ).fetchall()
        orphans = [r["photo_id"] for r in rows if r["photo_id"] not in referenced]
        if orphans:
            for start in range(0, len(orphans), 400):
                chunk = orphans[start : start + 400]
                placeholders = ",".join("?" for _ in chunk)
                sdb.execute(f"DELETE FROM photos WHERE photo_id IN ({placeholders})", chunk)
        sdb.execute("COMMIT")
    except Exception:
        if sdb.in_transaction:
            sdb.execute("ROLLBACK")
        raise
    for pid in orphans:
        try:
            (UPLOAD_DIR / f"{pid}.jpg").unlink()
        except FileNotFoundError:
            pass
    return len(orphans)


@app.get(PREFIX + "api/state")
def get_state():
    _user, err = require_api_user()
    if err:
        return err
    _drain_pending_owner_migrations()
    row = state_db_conn().execute(
        "SELECT version, generation, payload, updated_at, updated_by FROM workspace_state WHERE id=1"
    ).fetchone()
    if not row or not row["payload"]:
        return jsonify(
            {
                "initialized": False,
                "version": row["version"] if row else 0,
                "generation": row["generation"] if row else 1,
                "updatedAt": row["updated_at"] if row else 0,
                "updatedBy": row["updated_by"] if row else "",
                "db": None,
            }
        )
    return jsonify(
        {
            "initialized": True,
            "version": row["version"],
            "generation": row["generation"],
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
        "SELECT version, generation, payload, updated_at, updated_by FROM workspace_state WHERE id=1"
    ).fetchone()
    if not row or not row["payload"]:
        return jsonify(
            {
                "initialized": False,
                "version": row["version"] if row else 0,
                "generation": row["generation"] if row else 1,
                "updatedAt": row["updated_at"] if row else 0,
                "updatedBy": row["updated_by"] if row else "",
            }
        )
    return jsonify(
        {
            "initialized": True,
            "version": row["version"],
            "generation": row["generation"],
            "updatedAt": row["updated_at"],
            "updatedBy": row["updated_by"],
        }
    )


@app.put(PREFIX + "api/state")
def put_state():
    global _last_cleanup_ts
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
    base_generation = body.get("baseGeneration")
    initialize = bool(body.get("initialize"))
    db_obj = body.get("db")
    if (
        not isinstance(base_version, int)
        or base_version < 0
        or (base_generation is not None and (not isinstance(base_generation, int) or base_generation < 1))
        or not isinstance(db_obj, dict)
        or not isinstance(db_obj.get("sites"), list)
        or not isinstance(db_obj.get("tickets"), list)
    ):
        return jsonify({"error": "invalid_payload"}), 400
    if _has_inline_id_doc(db_obj):
        return (
            jsonify(
                {
                    "error": "inline_id_doc_forbidden",
                    "message": "身份证/户口本敏感证件照片必须通过受控附件接口上传。",
                }
            ),
            400,
        )

    payload_text = json.dumps(db_obj, ensure_ascii=False, separators=(",", ":"))
    incoming_refs = _extract_photo_ids(payload_text)
    id_doc_pids = _extract_id_doc_photo_ids(db_obj)
    now_ts = int(time.time())
    sdb = state_db_conn()
    sdb.execute("BEGIN IMMEDIATE")
    try:
        row = sdb.execute(
            "SELECT version, generation, payload, updated_at, updated_by FROM workspace_state WHERE id=1"
        ).fetchone()
        if row is None:
            if base_version != 0 or (base_generation is not None and base_generation != 1):
                sdb.execute("ROLLBACK")
                return jsonify({"error": "uninitialized", "version": 0, "generation": 1}), 409
            existing_refs = set()
            missing_photos = _find_missing_photo_refs(sdb, incoming_refs)
            if missing_photos:
                sdb.execute("ROLLBACK")
                return (
                    jsonify(
                        {
                            "error": "missing_photo_ref",
                            "missing": missing_photos,
                            "message": "部分新增引用的照片尚未完成上传或已被清理，请重新上传后再保存。",
                        }
                    ),
                    422,
                )
            invalid_id_docs = _find_invalid_id_doc_scopes(sdb, id_doc_pids, existing_refs)
            if invalid_id_docs:
                sdb.execute("ROLLBACK")
                return (
                    jsonify(
                        {
                            "error": "invalid_id_doc_scope",
                            "invalid": invalid_id_docs,
                            "message": "身份证/户口本证件字段只能引用受控证件附件（id_doc）。",
                        }
                    ),
                    400,
                )
            new_version = 1
            generation = 1
            sdb.execute(
                "INSERT INTO workspace_state (id, version, generation, payload, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?)",
                (new_version, generation, payload_text, now_ts, user["username"]),
            )
            sdb.execute("COMMIT")
        elif base_generation is not None and row["generation"] != base_generation:
            sdb.execute("ROLLBACK")
            return (
                jsonify(
                    {
                        "error": "conflict",
                        "version": row["version"],
                        "generation": row["generation"],
                        "initialized": bool(row["payload"]),
                        "updatedAt": row["updated_at"],
                        "updatedBy": row["updated_by"],
                        "db": json.loads(row["payload"]) if row["payload"] else None,
                    }
                ),
                409,
            )
        elif row["payload"] == "" and not initialize:
            sdb.execute("ROLLBACK")
            return (
                jsonify(
                    {
                        "error": "workspace_reset",
                        "version": row["version"],
                        "generation": row["generation"],
                        "initialized": False,
                        "updatedAt": row["updated_at"],
                        "updatedBy": row["updated_by"],
                        "db": None,
                    }
                ),
                409,
            )
        elif row["version"] != base_version:
            sdb.execute("ROLLBACK")
            return (
                jsonify(
                    {
                        "error": "conflict",
                        "version": row["version"],
                        "generation": row["generation"],
                        "initialized": bool(row["payload"]),
                        "updatedAt": row["updated_at"],
                        "updatedBy": row["updated_by"],
                        "db": json.loads(row["payload"]) if row["payload"] else None,
                    }
                ),
                409,
            )
        else:
            existing_obj = json.loads(row["payload"]) if row["payload"] else {}
            existing_refs = _extract_photo_ids(row["payload"])
            existing_id_doc_pids = _extract_id_doc_photo_ids(existing_obj)
            missing_photos = _find_missing_photo_refs(sdb, incoming_refs - existing_refs)
            if missing_photos:
                sdb.execute("ROLLBACK")
                return (
                    jsonify(
                        {
                            "error": "missing_photo_ref",
                            "missing": missing_photos,
                            "message": "部分新增引用的照片尚未完成上传或已被清理，请重新上传后再保存。",
                        }
                    ),
                    422,
                )
            invalid_id_docs = _find_invalid_id_doc_scopes(
                sdb, id_doc_pids - existing_id_doc_pids, existing_refs
            )
            if invalid_id_docs:
                sdb.execute("ROLLBACK")
                return (
                    jsonify(
                        {
                            "error": "invalid_id_doc_scope",
                            "invalid": invalid_id_docs,
                            "message": "身份证/户口本证件字段只能引用受控证件附件（id_doc）。",
                        }
                    ),
                    400,
                )
            _promote_existing_id_doc_photos(sdb, existing_id_doc_pids)
            new_version = base_version + 1
            generation = row["generation"]
            sdb.execute(
                "UPDATE workspace_state SET version=?, payload=?, updated_at=?, updated_by=? WHERE id=1",
                (new_version, payload_text, now_ts, user["username"]),
            )
            sdb.execute("COMMIT")
    except Exception:
        if sdb.in_transaction:
            sdb.execute("ROLLBACK")
        raise

    if now_ts - _last_cleanup_ts >= 300:
        _last_cleanup_ts = now_ts
        try:
            cleanup_orphan_photos(sdb, grace_seconds=86400)
        except Exception:
            pass

    return jsonify(
        {
            "version": new_version,
            "generation": generation,
            "updatedAt": now_ts,
            "updatedBy": user["username"],
        }
    )


@app.post(PREFIX + "api/state/reset")
def reset_state():
    user, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    body = request.get_json(silent=True) or {}
    mode = str(body.get("mode", "blank")).strip()
    if mode not in {"blank", "uninitialized"}:
        return jsonify({"error": "invalid_reset_mode"}), 400
    next_payload = "" if mode == "uninitialized" else json.dumps(
        _empty_workspace_dict(), ensure_ascii=False, separators=(",", ":")
    )
    now_ts = int(time.time())
    sdb = state_db_conn()
    sdb.execute("BEGIN IMMEDIATE")
    try:
        row = sdb.execute("SELECT version, generation FROM workspace_state WHERE id=1").fetchone()
        if row is None:
            new_version = 1
            new_generation = 2
            sdb.execute(
                "INSERT INTO workspace_state (id, version, generation, payload, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?)",
                (new_version, new_generation, next_payload, now_ts, user["username"]),
            )
        else:
            new_version = row["version"] + 1
            new_generation = row["generation"] + 1
            sdb.execute(
                "UPDATE workspace_state SET version=?, generation=?, payload=?, updated_at=?, updated_by=? WHERE id=1",
                (new_version, new_generation, next_payload, now_ts, user["username"]),
            )
        sdb.execute("COMMIT")
    except Exception:
        if sdb.in_transaction:
            sdb.execute("ROLLBACK")
        raise
    return jsonify(
        {
            "ok": True,
            "mode": mode,
            "initialized": bool(next_payload),
            "version": new_version,
            "generation": new_generation,
        }
    )


# ---- Compressed-Only Photo Storage API ----


@app.post(PREFIX + "api/photos")
def upload_photo():
    user, err = require_api_user()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403

    scope = request.args.get("scope", "field").strip()
    if scope not in PHOTO_SCOPES:
        scope = "field"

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

    now_ts = int(time.time())
    sdb = state_db_conn()
    sdb.execute("BEGIN IMMEDIATE")
    try:
        sdb.execute(
            "INSERT INTO photos (photo_id, scope, uploaded_by, bytes, created_at) VALUES (?, ?, ?, ?, ?)",
            (photo_id, scope, user["username"], len(raw), now_ts),
        )
        sdb.execute("COMMIT")
    except Exception:
        if sdb.in_transaction:
            sdb.execute("ROLLBACK")
        raise

    return jsonify({"url": f"./api/photos/{photo_id}.jpg", "bytes": len(raw), "scope": scope}), 201


@app.get(PREFIX + "api/photos/<photo_id>.jpg")
def serve_photo(photo_id):
    user, err = require_api_user()
    if err:
        return err
    if not PHOTO_ID_PATTERN.fullmatch(photo_id):
        abort(404)

    sdb = state_db_conn()
    meta = sdb.execute(
        "SELECT scope, uploaded_by FROM photos WHERE photo_id=?", (photo_id,)
    ).fetchone()
    if meta is None:
        return jsonify({"error": "unclassified_photo", "message": "照片未完成安全分类登记，禁止访问。"}), 403
    scope = meta["scope"]
    if scope == "id_doc":
        if user["role"] not in {"admin", "dispatcher"} and meta["uploaded_by"] != user["username"]:
            return jsonify({"error": "forbidden_doc", "message": "无权查看证件附件。"}), 403
        sdb.execute("BEGIN IMMEDIATE")
        try:
            sdb.execute(
                "INSERT INTO photo_access_log (photo_id, username, accessed_at) VALUES (?, ?, ?)",
                (photo_id, user["username"], int(time.time())),
            )
            sdb.execute("COMMIT")
        except Exception:
            if sdb.in_transaction:
                sdb.execute("ROLLBACK")
            raise

    resp = send_from_directory(UPLOAD_DIR, f"{photo_id}.jpg", mimetype="image/jpeg", conditional=True)
    resp.headers["Cache-Control"] = "no-store, private" if scope == "id_doc" else "private, max-age=86400"
    return resp


@app.post(PREFIX + "api/photos/cleanup")
def trigger_photo_cleanup():
    _admin, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    body = request.get_json(silent=True) or {}
    grace_seconds = body.get("graceSeconds", 86400)
    if not isinstance(grace_seconds, int) or grace_seconds < 0:
        return jsonify({"error": "invalid_grace_seconds"}), 400
    sdb = state_db_conn()
    removed = cleanup_orphan_photos(sdb, grace_seconds=grace_seconds)
    return jsonify({"removed": removed})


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


@app.get(PREFIX + "api/staff")
def list_staff():
    _user, err = require_api_user()
    if err:
        return err
    db = db_conn()
    rows = db.execute(
        "SELECT username, display_name, role, team FROM users WHERE active=1 ORDER BY created_at ASC, username ASC"
    ).fetchall()
    amb_rows = db.execute(
        "SELECT legacy_name FROM ambiguous_legacy_names ORDER BY legacy_name ASC"
    ).fetchall()
    return jsonify(
        {
            "staff": [
                {
                    "username": row["username"],
                    "displayName": row["display_name"] or row["username"],
                    "role": row["role"] if row["role"] in ROLES else "field",
                    "team": row["team"] or "",
                }
                for row in rows
            ],
            "ambiguousLegacyNames": [row["legacy_name"] for row in amb_rows],
        }
    )


@app.get(PREFIX + "api/users")
def list_users():
    _admin, err = require_api_admin()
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

    now_ts = int(time.time())
    with closing(accounts_write_connect()) as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            if db.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
                db.execute("ROLLBACK")
                return jsonify({"error": "duplicate_user", "message": "该账号已存在。"}), 409
            db.execute(
                "INSERT INTO users (username, password_hash, display_name, role, team, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
                (username, generate_password_hash(password), display_name, role, team, now_ts),
            )
            same_name_count = db.execute(
                "SELECT COUNT(*) FROM users WHERE (CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END)=?",
                (display_name,),
            ).fetchone()[0]
            if same_name_count > 1:
                db.execute(
                    "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                    (display_name, now_ts),
                )
            row = db.execute(
                "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
                (username,),
            ).fetchone()
            db.execute("COMMIT")
            return jsonify({"user": _user_dict(row)}), 201
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise


@app.patch(PREFIX + "api/users/<username>")
def update_user(username):
    admin, err = require_api_admin()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    target_name = username.strip().lower()
    body = request.get_json(silent=True) or {}

    should_migrate = False
    ambiguous_legacy = False
    old_display = ""
    updated_dict = None
    with closing(accounts_write_connect()) as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            existing = db.execute(
                "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
                (target_name,),
            ).fetchone()
            if not existing:
                db.execute("ROLLBACK")
                return jsonify({"error": "not_found", "message": "账号不存在。"}), 404

            display_name = (
                str(body["displayName"]).strip()[:40] if "displayName" in body else existing["display_name"]
            ) or target_name
            role = str(body["role"]).strip() if "role" in body else existing["role"]
            team = str(body["team"]).strip()[:40] if "team" in body else existing["team"]
            active = bool(body["active"]) if "active" in body else bool(existing["active"])
            new_pw = body.get("password")

            if role not in ROLES:
                db.execute("ROLLBACK")
                return jsonify({"error": "invalid_role", "message": "无效角色类型。"}), 400
            if new_pw is not None and new_pw != "" and not 8 <= len(str(new_pw)) <= 256:
                db.execute("ROLLBACK")
                return jsonify({"error": "invalid_password", "message": "新密码长度需为 8 至 256 位。"}), 400
            if target_name == admin["username"] and (not active or role != "admin"):
                db.execute("ROLLBACK")
                return (
                    jsonify(
                        {
                            "error": "cannot_disable_self",
                            "message": "不能停用或降级当前登录的管理员账号。",
                        }
                    ),
                    400,
                )

            if existing["role"] == "admin" and existing["active"] == 1 and (role != "admin" or not active):
                other_admins = db.execute(
                    "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND username!=?",
                    (target_name,),
                ).fetchone()[0]
                if other_admins == 0:
                    db.execute("ROLLBACK")
                    return jsonify({"error": "last_admin", "message": "系统至少需保留一位启用中的管理员。"}), 400

            now_ts = int(time.time())
            old_display = (existing["display_name"] or "").strip() or target_name
            if old_display != display_name and old_display != target_name:
                already_ambiguous = db.execute(
                    "SELECT 1 FROM ambiguous_legacy_names WHERE legacy_name=?",
                    (old_display,),
                ).fetchone()
                matches_count = db.execute(
                    "SELECT COUNT(*) FROM users WHERE (CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END)=?",
                    (old_display,),
                ).fetchone()[0]
                if already_ambiguous or matches_count > 1:
                    ambiguous_legacy = True
                    db.execute(
                        "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                        (old_display, now_ts),
                    )
                elif matches_count == 1:
                    db.execute(
                        "INSERT INTO pending_owner_migrations (old_name, username, actor, created_at) VALUES (?, ?, ?, ?)",
                        (old_display, target_name, admin["username"], now_ts),
                    )
            else:
                if db.execute(
                    "SELECT 1 FROM ambiguous_legacy_names WHERE legacy_name=?",
                    (display_name,),
                ).fetchone():
                    ambiguous_legacy = True

            db.execute(
                "UPDATE users SET display_name=?, role=?, team=?, active=? WHERE username=?",
                (display_name, role, team, 1 if active else 0, target_name),
            )
            new_same_count = db.execute(
                "SELECT COUNT(*) FROM users WHERE (CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END)=?",
                (display_name,),
            ).fetchone()[0]
            if new_same_count > 1:
                ambiguous_legacy = True
                db.execute(
                    "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                    (display_name, now_ts),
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
            updated_dict = _user_dict(updated)
            db.execute("COMMIT")
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    migrated_count = _drain_pending_owner_migrations(target_username=target_name)
    return jsonify(
        {
            "user": updated_dict,
            "migratedRecords": migrated_count,
            "ambiguousLegacyName": ambiguous_legacy,
        }
    )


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

    with closing(accounts_write_connect()) as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            existing = db.execute(
                "SELECT role, active FROM users WHERE username=?", (target_name,)
            ).fetchone()
            if not existing:
                db.execute("ROLLBACK")
                return jsonify({"error": "not_found", "message": "账号不存在。"}), 404

            if existing["role"] == "admin" and existing["active"] == 1:
                other_admins = db.execute(
                    "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND username!=?",
                    (target_name,),
                ).fetchone()[0]
                if other_admins == 0:
                    db.execute("ROLLBACK")
                    return jsonify({"error": "last_admin", "message": "系统至少需保留一位启用中的管理员。"}), 400

            db.execute("DELETE FROM logins WHERE username=?", (target_name,))
            db.execute("DELETE FROM users WHERE username=?", (target_name,))
            db.execute("COMMIT")
            return jsonify({"ok": True})
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise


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
