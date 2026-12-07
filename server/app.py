"""Authentication, normalized SQLite entity CRUD APIs, compressed photos, and static delivery."""

import hashlib
import json
import os
import re
import secrets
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

import db as store

PREFIX = "/solar-ops/"
MOBILE_ENTRY = PREFIX + "mobile"
STATE = store.STATE
UPLOAD_DIR = store.UPLOAD_DIR
ASSETS = Path(__file__).resolve().parent.parent / "dist"
SESSION_AGE = 12 * 60 * 60
USER_PATTERN = re.compile(r"[a-z0-9_.-]{2,32}")
SKU_PATTERN = re.compile(r"[A-Z0-9-]{1,24}")
PHOTO_ID_PATTERN = re.compile(r"[0-9a-f]{24}")
HASH_ROUTE = re.compile(r"#/[a-z]+(?:\?[^#\r\n]{0,500})?")
MAX_PHOTO_BYTES = 1_048_576  # 1 MB cap: compressed JPEG only
_last_cleanup_ts = 0.0

def _load_or_create_secret() -> str:
    STATE.mkdir(parents=True, exist_ok=True)
    secret_path = STATE / "secret"
    if not secret_path.exists():
        try:
            fd = os.open(secret_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            try:
                os.write(fd, (secrets.token_hex(32) + "\n").encode("utf-8"))
            finally:
                os.close(fd)
        except FileExistsError:
            pass
    return secret_path.read_text().strip()


app = Flask(__name__)
app.config.update(
    SECRET_KEY=_load_or_create_secret(),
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

store.init_db()


class ApiError(Exception):
    def __init__(self, status: int, error: str, message: str = "", extra: dict | None = None):
        super().__init__(message or error)
        self.status = status
        self.body = {"error": error}
        if message:
            self.body["message"] = message
        if extra:
            self.body.update(extra)


def db_conn():
    if "db" not in g:
        g.db = store.connect()
    return g.db


@app.teardown_appcontext
def close_db(_error):
    if "db" in g:
        g.db.close()


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _user_dict(row) -> dict:
    return {
        "username": row["username"],
        "displayName": row["display_name"] or row["username"],
        "role": row["role"] if row["role"] in store.ROLES else "field",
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


def csrf_token() -> str:
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(24)
    return session["csrf"]


def verify_csrf():
    expected = session.get("csrf")
    actual = request.form.get("csrf", "")
    if not expected or not actual.isascii() or not secrets.compare_digest(expected, actual):
        abort(403)


def verify_api_csrf() -> bool:
    expected = session.get("csrf")
    actual = request.headers.get("X-CSRF-Token", "")
    return bool(expected and actual.isascii() and secrets.compare_digest(expected, actual))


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


def run_write_tx(handler, roles=("admin",)):
    user, err = require_api_user()
    if err:
        return err
    if user["role"] not in roles:
        return jsonify({"error": "forbidden", "message": "当前角色没有这项操作权限。"}), 403
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403
    body = request.get_json(silent=True)
    if body is None:
        body = {}
    if not isinstance(body, dict):
        return jsonify({"error": "invalid_payload"}), 400
    conn = db_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        user = current_user_record()
        if not user:
            raise ApiError(401, "unauthorized")
        if user["role"] not in roles:
            raise ApiError(403, "forbidden", "当前角色没有这项操作权限。")
        result, status = handler(conn, user, body)
        conn.execute("COMMIT")
        return jsonify(result), status
    except ApiError as exc:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        return jsonify(exc.body), exc.status
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


@app.after_request
def secure_headers(response):
    if "Cache-Control" not in response.headers:
        response.headers["Cache-Control"] = "no-store, private"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Frame-Options"] = "DENY"
    return response


# ---- Authentication Routes ----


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
        row = db.execute("SELECT password_hash, active FROM users WHERE username=?", (username,)).fetchone()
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
            now_ts = int(time.time())
            db.execute("BEGIN IMMEDIATE")
            try:
                db.execute("DELETE FROM logins WHERE expires<=?", (now_ts,))
                old_token = session.get("auth")
                if old_token:
                    db.execute("DELETE FROM logins WHERE token_hash=?", (token_hash(old_token),))
                db.execute(
                    "INSERT INTO logins (token_hash, username, expires) VALUES (?, ?, ?)",
                    (token_hash(auth), username, now_ts + SESSION_AGE),
                )
                db.execute("COMMIT")
            except Exception:
                if db.in_transaction:
                    db.execute("ROLLBACK")
                raise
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
        db.execute("BEGIN IMMEDIATE")
        try:
            db.execute("DELETE FROM logins WHERE token_hash=?", (token_hash(token),))
            db.execute("COMMIT")
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
    session.clear()
    arguments = {}
    if request.form.get("view") == "mobile":
        arguments["view"] = "mobile"
    if language in {"en", "th"}:
        arguments["lang"] = language
    return redirect(url_for("login", **arguments), 303)


OFFICE_ROLES = {"admin", "dispatcher"}
ID_DOC_FIELDS = {"idCopy", "householdCopy"}


def ticket_owners(conn, user):
    """Resolve a legacy display name only when it cannot identify another account."""
    username = user["username"]
    name = user["displayName"]
    rows = conn.execute(
        """
        SELECT username FROM users
        WHERE LOWER(username)=LOWER(?)
           OR LOWER(COALESCE(NULLIF(TRIM(display_name), ''), username))=LOWER(?)
        """,
        (name, name),
    ).fetchall()
    ambiguous = conn.execute(
        "SELECT 1 FROM ambiguous_legacy_names WHERE LOWER(legacy_name)=LOWER(?)", (name,)
    ).fetchone()
    return {username, name} if len(rows) == 1 and not ambiguous else {username}


def same_team(user, team):
    return bool(user["team"]) and user["team"] == team


def scope_workspace(conn, user, payload):
    if user["role"] in OFFICE_ROLES:
        return payload

    if user["role"] == "field":
        owners = ticket_owners(conn, user)
        tickets = [ticket for ticket in payload["tickets"] if ticket["owner"] in owners]
        jobs = [job for job in payload["construction"] if same_team(user, job["team"])]
        for job in jobs:
            job.pop("surveyor", None)
            survey = job["survey"]
            for key in ID_DOC_FIELDS:
                survey.get("docs", {}).pop(key, None)
                survey.get("docPhotos", {}).pop(key, None)
    else:
        tickets = []
        jobs = [
            {
                "siteId": job["siteId"], "surveyor": user["username"], "stage": 0, "team": "",
                "installDate": "", "kitId": "", "survey": job["survey"], "entries": [], "handoff": None,
                "surveyLocked": bool(job["stage"] > 0 or job["handoff"]),
            }
            for job in payload["construction"] if job["surveyor"] == user["username"]
        ]
    site_ids = {record["siteId"] for record in tickets + jobs}
    sites = [site for site in payload["sites"] if site["id"] in site_ids]
    if user["role"] == "surveyor":
        visible_fields = {"id", "name", "contact", "region", "address", "access", "lat", "lng"}
        sites = [{**{key: site[key] for key in visible_fields}, "equipment": []} for site in sites]
    return {
        "sites": sites, "construction": jobs, "tickets": tickets, "plans": [], "templates": [],
        "parts": [], "replacements": [], "skus": [], "stockMoves": [],
    }


def scoped_photo_access(conn, user, photo_id, meta):
    if user["role"] in OFFICE_ROLES:
        return True
    if meta["scope"] == "id_doc" and user["role"] == "field":
        return False

    referenced = False
    for job in conn.execute(
        """SELECT surveyor_username, team, survey_doc_photos_json FROM construction_jobs
        WHERE INSTR(survey_doc_photos_json, ?) > 0""", (photo_id,)
    ):
        doc_photos = json.loads(job["survey_doc_photos_json"])
        if photo_id not in store._extract_photo_ids_from_value(doc_photos):
            continue
        referenced = True
        if user["role"] == "surveyor" and job["surveyor_username"] == user["username"]:
            return True
        if user["role"] == "field" and same_team(user, job["team"]):
            if photo_id in store._extract_photo_ids_from_value(
                [value for key, value in doc_photos.items() if key not in ID_DOC_FIELDS]
            ):
                return True

    for entry in conn.execute(
        """SELECT j.team, e.photos_json, e.evidence_photos_json FROM construction_stage_entries e
        JOIN construction_jobs j ON j.site_id=e.site_id
        WHERE INSTR(e.photos_json, ?) > 0 OR INSTR(e.evidence_photos_json, ?) > 0""",
        (photo_id, photo_id),
    ):
        if photo_id in store._extract_photo_ids_from_value(
            [json.loads(entry["photos_json"]), json.loads(entry["evidence_photos_json"])]
        ):
            referenced = True
            if user["role"] == "field" and same_team(user, entry["team"]):
                return True

    owners = ticket_owners(conn, user) if user["role"] == "field" else set()
    for ticket in conn.execute("SELECT owner, photos_json FROM tickets WHERE INSTR(photos_json, ?) > 0", (photo_id,)):
        if photo_id in store._extract_photo_ids_from_value(json.loads(ticket["photos_json"])):
            referenced = True
            if ticket["owner"] in owners:
                return True

    # Unattached uploads can be previewed by the person completing the form.
    return not referenced and meta["uploaded_by"] == user["username"]


def validate_photo_additions(conn, user, photo_ids, scope=None):
    error = store.check_photo_refs(conn, photo_ids, required_scope=scope)
    if error:
        raise ApiError(error[0], error[1]["error"], error[1]["message"], error[1])
    if user["role"] == "admin":
        return
    for photo_id in photo_ids:
        meta = conn.execute("SELECT scope, uploaded_by FROM photos WHERE photo_id=?", (photo_id,)).fetchone()
        if (meta["scope"] != (scope or "field") or meta["uploaded_by"] != user["username"]
                or not scoped_photo_access(conn, user, photo_id, meta)):
            raise ApiError(403, "forbidden_photo", "无权将该照片附到此记录。")


# ---- Workspace Snapshot Read / First-Boot Seed / Reset ----


@app.get(PREFIX + "api/state")
def get_state():
    conn = db_conn()
    conn.execute("BEGIN DEFERRED")
    try:
        user, err = require_api_user()
        if err:
            return err
        initialized, revision = store.get_meta_status(conn)
        if not initialized:
            return jsonify({"initialized": False, "revision": revision, "db": None})
        payload = scope_workspace(conn, user, store.load_full_workspace(conn))
        return jsonify({"initialized": True, "revision": revision, "db": payload})
    finally:
        if conn.in_transaction:
            conn.execute("COMMIT")


@app.get(PREFIX + "api/state/version")
def get_state_version():
    _user, err = require_api_user()
    if err:
        return err
    initialized, revision = store.get_meta_status(db_conn())
    return jsonify({"initialized": initialized, "revision": revision})


@app.post(PREFIX + "api/state/bootstrap")
def bootstrap_state():
    def _handle(conn, _user, body):
        initialized, revision = store.get_meta_status(conn)
        if initialized or revision > 0:
            raise ApiError(409, "already_initialized", "工作区已初始化。")
        db_obj = body.get("db")
        if not isinstance(db_obj, dict) or not isinstance(db_obj.get("sites"), list):
            raise ApiError(400, "invalid_payload", "无效的初始化数据包。")
        store.import_workspace_dict(conn, db_obj)
        next_rev = store.bump_revision(conn, initialized=True)
        return {"ok": True, "revision": next_rev, "initialized": True}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/state/reset")
def reset_state():
    def _handle(conn, _user, body):
        mode = str(body.get("mode", "blank")).strip()
        if mode not in {"blank", "uninitialized"}:
            raise ApiError(400, "invalid_reset_mode", "无效的重置模式。")
        keep_tpl = mode == "blank"
        store.clear_business_tables(conn, keep_standard_templates=keep_tpl)
        next_rev = store.bump_revision(conn, initialized=keep_tpl)
        return {
            "ok": True,
            "mode": mode,
            "initialized": keep_tpl,
            "revision": next_rev,
        }, 200

    return run_write_tx(_handle)


# ---- Compressed-Only Photo APIs ----


def cleanup_orphan_photos(conn, grace_seconds: int = 86400) -> int:
    cutoff = int(time.time()) - max(0, int(grace_seconds))
    orphans: list[str] = []
    conn.execute("BEGIN IMMEDIATE")
    try:
        referenced = store.collect_all_referenced_photo_ids(conn)
        rows = conn.execute("SELECT photo_id FROM photos WHERE created_at <= ?", (cutoff,)).fetchall()
        orphans = [r["photo_id"] for r in rows if r["photo_id"] not in referenced]
        if orphans:
            for start in range(0, len(orphans), 400):
                chunk = orphans[start : start + 400]
                placeholders = ",".join("?" for _ in chunk)
                conn.execute(f"DELETE FROM photos WHERE photo_id IN ({placeholders})", chunk)
        conn.execute("COMMIT")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    for pid in orphans:
        try:
            (UPLOAD_DIR / f"{pid}.jpg").unlink()
        except FileNotFoundError:
            pass
    return len(orphans)


@app.post(PREFIX + "api/photos")
def upload_photo():
    global _last_cleanup_ts
    user, err = require_api_user()
    if err:
        return err
    if not verify_api_csrf():
        return jsonify({"error": "csrf_failed"}), 403

    scope = request.args.get("scope", "field").strip()
    if scope not in store.PHOTO_SCOPES:
        return jsonify({"error": "invalid_photo_scope"}), 400
    allowed_roles = {"admin", "surveyor"} if scope == "id_doc" else {"admin", "surveyor", "field"}
    if user["role"] not in allowed_roles:
        return jsonify({"error": "forbidden", "message": "当前角色无权上传此类照片。"}), 403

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
    now_ts = int(time.time())
    conn = db_conn()
    conn.execute("BEGIN IMMEDIATE")
    try:
        user, err = require_api_user()
        if err:
            conn.execute("ROLLBACK")
            return err
        if user["role"] not in allowed_roles:
            conn.execute("ROLLBACK")
            return jsonify({"error": "forbidden", "message": "当前角色无权上传此类照片。"}), 403
        with open(tmp_path, "wb") as handle:
            handle.write(raw)
        os.replace(tmp_path, target)
        conn.execute(
            "INSERT INTO photos (photo_id, scope, uploaded_by, bytes, created_at) VALUES (?, ?, ?, ?, ?)",
            (photo_id, scope, user["username"], len(raw), now_ts),
        )
        conn.execute("COMMIT")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise

    if now_ts - _last_cleanup_ts >= 300:
        _last_cleanup_ts = now_ts
        try:
            cleanup_orphan_photos(conn, grace_seconds=86400)
        except Exception:
            pass

    return jsonify({"url": f"./api/photos/{photo_id}.jpg", "bytes": len(raw), "scope": scope}), 201


@app.get(PREFIX + "api/photos/<photo_id>.jpg")
def serve_photo(photo_id):
    if not PHOTO_ID_PATTERN.fullmatch(photo_id):
        abort(404)

    conn = db_conn()
    conn.execute("BEGIN DEFERRED")
    try:
        user, err = require_api_user()
        if err:
            return err
        meta = conn.execute("SELECT scope, uploaded_by FROM photos WHERE photo_id=?", (photo_id,)).fetchone()
        if meta is None:
            return jsonify({"error": "unclassified_photo", "message": "照片未完成安全分类登记，禁止访问。"}), 403
        if not scoped_photo_access(conn, user, photo_id, meta):
            return jsonify({"error": "forbidden_photo", "message": "无权查看该记录的附件。"}), 403
    finally:
        conn.execute("COMMIT")

    if meta["scope"] == "id_doc":
        conn.execute(
            "INSERT INTO photo_access_log (photo_id, username, accessed_at) VALUES (?, ?, ?)",
            (photo_id, user["username"], int(time.time())),
        )
    resp = send_from_directory(UPLOAD_DIR, f"{photo_id}.jpg", mimetype="image/jpeg", conditional=False)
    resp.headers["Cache-Control"] = "no-store, private"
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
    removed = cleanup_orphan_photos(db_conn(), grace_seconds=grace_seconds)
    return jsonify({"removed": removed})


# ---- Sites, Equipment & Parts APIs ----


def _validate_lat_lng(lat, lng):
    if (lat is None) != (lng is None):
        raise ApiError(400, "invalid_coords", "经纬度需要同时填写。")
    if lat is None:
        return None, None
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError):
        raise ApiError(400, "invalid_coords", "请填写有效的经纬度。") from None
    if not (-90 <= lat_f <= 90 and -180 <= lng_f <= 180):
        raise ApiError(400, "invalid_coords", "请填写有效的经纬度。")
    return lat_f, lng_f


@app.post(PREFIX + "api/sites")
def create_site():
    def _handle(conn, _user, body):
        name = str(body.get("name") or "").strip()[:80]
        region = str(body.get("region") or "").strip()[:40]
        if not name or not region:
            raise ApiError(400, "invalid_site", "请填写站点名称和区域。")
        lat, lng = _validate_lat_lng(body.get("lat"), body.get("lng"))
        try:
            capacity = float(body.get("capacity") or 0)
        except (TypeError, ValueError):
            capacity = 0.0
        state = str(body.get("state") or "在管").strip()
        if state not in store.VALID_SITE_STATES:
            raise ApiError(400, "invalid_state", "无效的服务状态。")
        site_id = store.next_entity_id(conn, "sites", "PV-", 0, 4)
        conn.execute(
            """
            INSERT INTO sites (
                id, seq, name, region, type, capacity, lat, lng, owner, access, state,
                date, contact, phone, address, service_start, service_end, service_source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '')
            """,
            (
                site_id,
                store.next_seq(conn, "sites"),
                name,
                region,
                str(body.get("type") or "农户屋顶").strip(),
                capacity,
                lat,
                lng,
                str(body.get("owner") or "").strip(),
                str(body.get("access") or "").strip(),
                state,
                str(body.get("date") or "").strip(),
                str(body.get("contact") or "").strip(),
                str(body.get("phone") or "").strip(),
                str(body.get("address") or "").strip(),
            ),
        )
        rev = store.bump_revision(conn)
        return {"id": site_id, "revision": rev}, 201

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/sites/<site_id>")
def update_site(site_id):
    def _handle(conn, _user, body):
        existing = conn.execute("SELECT * FROM sites WHERE id=?", (site_id,)).fetchone()
        if not existing:
            raise ApiError(404, "not_found", "站点不存在。")
        name = str(body.get("name") if "name" in body else existing["name"]).strip()[:80]
        region = str(body.get("region") if "region" in body else existing["region"]).strip()[:40]
        if not name or not region:
            raise ApiError(400, "invalid_site", "请填写站点名称和区域。")
        lat, lng = _validate_lat_lng(
            body.get("lat") if "lat" in body else existing["lat"],
            body.get("lng") if "lng" in body else existing["lng"],
        )
        state = str(body.get("state") if "state" in body else existing["state"]).strip()
        if state not in store.VALID_SITE_STATES:
            raise ApiError(400, "invalid_state", "无效的服务状态。")
        try:
            capacity = float(body.get("capacity") if "capacity" in body else existing["capacity"])
        except (TypeError, ValueError):
            capacity = float(existing["capacity"])
        conn.execute(
            """
            UPDATE sites
            SET name=?, region=?, type=?, capacity=?, lat=?, lng=?, owner=?, access=?,
                state=?, date=?, contact=?, phone=?, address=?
            WHERE id=?
            """,
            (
                name,
                region,
                str(body.get("type") if "type" in body else existing["type"]).strip(),
                capacity,
                lat,
                lng,
                str(body.get("owner") if "owner" in body else existing["owner"]).strip(),
                str(body.get("access") if "access" in body else existing["access"]).strip(),
                state,
                str(body.get("date") if "date" in body else existing["date"]).strip(),
                str(body.get("contact") if "contact" in body else existing["contact"]).strip(),
                str(body.get("phone") if "phone" in body else existing["phone"]).strip(),
                str(body.get("address") if "address" in body else existing["address"]).strip(),
                site_id,
            ),
        )
        rev = store.bump_revision(conn)
        return {"id": site_id, "revision": rev}, 200

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/sites/<site_id>/service")
def update_site_service(site_id):
    def _handle(conn, _user, body):
        existing = conn.execute("SELECT state FROM sites WHERE id=?", (site_id,)).fetchone()
        if not existing:
            raise ApiError(404, "not_found", "站点不存在。")
        if existing["state"] == "待移交":
            raise ApiError(409, "pending_handoff", "待移交站点请通过并网移交生效服务期。")
        start = str(body.get("start") or "").strip()
        source = str(body.get("source") or "").strip()[:120]
        if not store.valid_date(start) or not (1900 <= int(start[:4]) <= 9992) or not source:
            raise ApiError(400, "invalid_service", "请输入有效的服务开始日期和依据。")
        svc = store.make_service(start, source)
        conn.execute(
            "UPDATE sites SET service_start=?, service_end=?, service_source=? WHERE id=?",
            (svc["start"], svc["end"], svc["source"], site_id),
        )
        rev = store.bump_revision(conn)
        return {"service": svc, "revision": rev}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/sites/import")
def import_sites():
    def _handle(conn, _user, body):
        mode = str(body.get("mode") or "").strip()
        entries = body.get("entries")
        if mode not in {"add", "update"} or not isinstance(entries, list):
            raise ApiError(400, "invalid_import", "无效的导入数据。")
        if mode == "add":
            # Ensure site IDs don't collide cleanly inside transaction
            next_seq_val = store.next_seq(conn, "sites")
            existing_serials = {
                r[0].lower() for r in conn.execute("SELECT serial FROM site_equipment").fetchall()
            }
            for s in entries:
                for eq in s.get("equipment") or []:
                    ser = str(eq.get("serial") or "").strip().lower()
                    if ser and ser in existing_serials:
                        raise ApiError(409, "duplicate_serial", f"设备序列号 {eq.get('serial')} 已存在。")
                    if ser:
                        existing_serials.add(ser)
            for idx, s in enumerate(entries):
                sid = str(s.get("id") or "")
                if not sid or conn.execute("SELECT 1 FROM sites WHERE id=?", (sid,)).fetchone():
                    sid = store.next_entity_id(conn, "sites", "PV-", 0, 4)
                svc = s.get("service") or {}
                conn.execute(
                    """
                    INSERT INTO sites (
                        id, seq, name, region, type, capacity, lat, lng, owner, access, state,
                        date, contact, phone, address, service_start, service_end, service_source
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        sid,
                        next_seq_val + len(entries) - idx,
                        str(s.get("name") or ""),
                        str(s.get("region") or ""),
                        str(s.get("type") or "农户屋顶"),
                        float(s.get("capacity") or 0),
                        s.get("lat"),
                        s.get("lng"),
                        str(s.get("owner") or ""),
                        str(s.get("access") or ""),
                        str(s.get("state") or "在管"),
                        str(s.get("date") or ""),
                        str(s.get("contact") or ""),
                        str(s.get("phone") or ""),
                        str(s.get("address") or ""),
                        str(svc.get("start") or ""),
                        str(svc.get("end") or ""),
                        str(svc.get("source") or ""),
                    ),
                )
                for eq_idx, eq in enumerate(s.get("equipment") or []):
                    ser = str(eq.get("serial") or "").strip()
                    if ser:
                        conn.execute(
                            "INSERT INTO site_equipment (site_id, idx, model, serial, warranty) VALUES (?, ?, ?, ?, ?)",
                            (sid, eq_idx, str(eq.get("model") or ""), ser, str(eq.get("warranty") or "")),
                        )
        else:
            for item in entries:
                sid = str(item.get("id") or "")
                if not conn.execute("SELECT 1 FROM sites WHERE id=?", (sid,)).fetchone():
                    raise ApiError(404, "site_not_found", f"站点 {sid} 不存在。")
                owner = str(item.get("owner") or "").strip()
                cycle = item.get("cycle")
                if owner:
                    conn.execute("UPDATE sites SET owner=? WHERE id=?", (owner, sid))
                if isinstance(cycle, int) and cycle > 0:
                    conn.execute("UPDATE plans SET cycle=? WHERE site_id=? AND active=1", (cycle, sid))
        rev = store.bump_revision(conn)
        return {"count": len(entries), "revision": rev}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/sites/<site_id>/equipment")
def add_equipment(site_id):
    def _handle(conn, _user, body):
        if not conn.execute("SELECT 1 FROM sites WHERE id=?", (site_id,)).fetchone():
            raise ApiError(404, "not_found", "站点不存在。")
        model = str(body.get("model") or "").strip()[:80]
        serial = str(body.get("serial") or "").strip()[:80]
        warranty = str(body.get("warranty") or "").strip()
        if not model or not serial:
            raise ApiError(400, "invalid_equipment", "请填写设备型号和序列号。")
        if warranty and not store.valid_date(warranty):
            raise ApiError(400, "invalid_date", "质保到期日期格式无效。")
        if conn.execute("SELECT 1 FROM site_equipment WHERE serial=?", (serial,)).fetchone():
            raise ApiError(409, "duplicate_serial", "设备序列号已登记。")
        max_idx = conn.execute(
            "SELECT COALESCE(MAX(idx), -1) FROM site_equipment WHERE site_id=?", (site_id,)
        ).fetchone()[0]
        conn.execute(
            "INSERT INTO site_equipment (site_id, idx, model, serial, warranty) VALUES (?, ?, ?, ?, ?)",
            (site_id, int(max_idx) + 1, model, serial, warranty),
        )
        rev = store.bump_revision(conn)
        return {"ok": True, "revision": rev}, 201

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/sites/<site_id>/equipment/<int:idx>")
def update_or_replace_equipment(site_id, idx):
    def _handle(conn, _user, body):
        rows = conn.execute(
            "SELECT id, idx, model, serial, warranty FROM site_equipment WHERE site_id=? ORDER BY idx ASC, id ASC",
            (site_id,),
        ).fetchall()
        if not (0 <= idx < len(rows)):
            raise ApiError(404, "not_found", "设备记录不存在。")
        target = rows[idx]
        model = str(body.get("model") or "").strip()[:80]
        serial = str(body.get("serial") or "").strip()[:80]
        warranty = str(body.get("warranty") or "").strip()
        if not model or not serial:
            raise ApiError(400, "invalid_equipment", "请填写设备型号和序列号。")
        if warranty and not store.valid_date(warranty):
            raise ApiError(400, "invalid_date", "质保到期日期格式无效。")
        dup = conn.execute(
            "SELECT id FROM site_equipment WHERE serial=? AND id!=?", (serial, target["id"])
        ).fetchone()
        if dup:
            raise ApiError(409, "duplicate_serial", "设备序列号已登记。")
        if body.get("replacement"):
            date = str(body.get("date") or "").strip()
            ticket_id = str(body.get("ticketId") or "").strip()
            notes = str(body.get("notes") or "").strip()[:500]
            if not store.valid_date(date) or date > store.today_bangkok():
                raise ApiError(400, "invalid_date", "更换日期不能晚于今天。")
            if ticket_id:
                tk = conn.execute("SELECT site_id FROM tickets WHERE id=?", (ticket_id,)).fetchone()
                if not tk or tk["site_id"] != site_id:
                    raise ApiError(400, "invalid_ticket", "关联工单必须属于该站点。")
            rp_id = store.next_entity_id(conn, "equipment_replacements", "RP-")
            conn.execute(
                """
                INSERT INTO equipment_replacements (
                    id, seq, site_id, model, serial, warranty, old_serial, notes, date, ticket_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rp_id,
                    store.next_seq(conn, "equipment_replacements"),
                    site_id,
                    model,
                    serial,
                    warranty,
                    target["serial"],
                    notes,
                    date,
                    ticket_id,
                ),
            )
        conn.execute(
            "UPDATE site_equipment SET model=?, serial=?, warranty=? WHERE id=?",
            (model, serial, warranty, target["id"]),
        )
        rev = store.bump_revision(conn)
        return {"ok": True, "revision": rev}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/parts")
def create_part_usage():
    def _handle(conn, _user, body):
        site_id = str(body.get("siteId") or "").strip()
        if not conn.execute("SELECT 1 FROM sites WHERE id=?", (site_id,)).fetchone():
            raise ApiError(400, "invalid_site", "请选择有效的站点编号。")
        name = str(body.get("name") or "").strip()[:80]
        unit = str(body.get("unit") or "").strip()[:16]
        date = str(body.get("date") or store.today_bangkok()).strip()
        actor = str(body.get("actor") or "").strip()
        notes = str(body.get("notes") or "").strip()[:500]
        ticket_id = str(body.get("ticketId") or "").strip()
        try:
            amount = float(body.get("amount") or 1)
        except (TypeError, ValueError):
            amount = 0.0
        if not name or not unit or amount <= 0 or not store.valid_date(date):
            raise ApiError(400, "invalid_part", "请填写有效的备件名称、数量、单位和日期。")
        if ticket_id:
            tk = conn.execute("SELECT site_id FROM tickets WHERE id=?", (ticket_id,)).fetchone()
            if not tk or tk["site_id"] != site_id:
                raise ApiError(400, "invalid_ticket", "关联工单必须属于该站点。")
        part_id = store.next_entity_id(conn, "parts", "PT-")
        conn.execute(
            """
            INSERT INTO parts (id, seq, date, site_id, ticket_id, name, amount, unit, actor, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (part_id, store.next_seq(conn, "parts"), date, site_id, ticket_id, name, amount, unit, actor, notes),
        )
        rev = store.bump_revision(conn)
        return {"id": part_id, "revision": rev}, 201

    return run_write_tx(_handle)


# ---- Construction Survey, Stages & Handoff APIs ----


@app.post(PREFIX + "api/construction/survey")
def save_construction_survey():
    def _handle(conn, user, body):
        site_id = str(body.get("siteId") or "").strip()
        name = str(body.get("name") or "").strip()[:80]
        contact = str(body.get("contact") or "").strip()[:45]
        region = str(body.get("region") or "").strip()[:40]
        meter = str(body.get("meter") or "").strip()[:45]
        date = str(body.get("date") or "").strip()
        install_date = str(body.get("installDate") or "").strip()
        team = str(body.get("team") or "").strip()[:40]
        kit_id = str(body.get("kitId") or "house-6").strip()
        notes = str(body.get("notes") or "").strip()[:1000]
        address = str(body.get("address") or "").strip()[:160]
        access = str(body.get("access") or "").strip()[:160]
        docs = body.get("docs") if isinstance(body.get("docs"), dict) else {}
        doc_photos = body.get("docPhotos") if isinstance(body.get("docPhotos"), dict) else {}

        existing_job = (
            conn.execute("SELECT * FROM construction_jobs WHERE site_id=?", (site_id,)).fetchone()
            if site_id
            else None
        )
        existing_site = (
            conn.execute("SELECT * FROM sites WHERE id=?", (site_id,)).fetchone() if site_id else None
        )
        if site_id and (not existing_job or not existing_site):
            raise ApiError(404, "not_found", "勘查建档记录不存在。")

        surveyor = existing_job["surveyor_username"] if existing_job else ""
        if user["role"] == "surveyor":
            if existing_job and (surveyor != user["username"] or existing_job["stage"] > 0
                                 or existing_job["handoff_date"]):
                raise ApiError(403, "forbidden_survey", "只能编辑本人负责且尚未开工的勘查。")
            surveyor = user["username"]
            team = existing_job["team"] if existing_job else ""
            install_date = existing_job["install_date"] if existing_job else ""
            kit_id = existing_job["kit_id"] if existing_job else "house-6"
        elif "surveyor" in body:
            surveyor = str(body.get("surveyor") or "").strip()
            if surveyor and surveyor != (existing_job["surveyor_username"] if existing_job else ""):
                if not conn.execute(
                    "SELECT 1 FROM users WHERE username=? AND active=1 AND role='surveyor'", (surveyor,)
                ).fetchone():
                    raise ApiError(400, "invalid_surveyor", "请选择启用的外勤勘查账号。")
        assignment_only = user["role"] == "admin" and body.get("assignmentOnly") is True
        if assignment_only:
            if not surveyor or not name or not region:
                raise ApiError(400, "invalid_survey_assignment", "请填写站点、区域并选择勘查负责人。")
            if existing_job and (existing_job["survey_date"] or existing_job["stage"] > 0):
                raise ApiError(409, "survey_already_completed", "已完成的勘查资料不能改回待勘查。")
            date, meter, team, install_date = "", "", "", ""
            lat, lng = None, None
            docs, doc_photos = {}, {}
        else:
            if not name or not contact or not region or not meter:
                raise ApiError(400, "invalid_survey", "请输入站点、区域、住户姓名和电表号。")
            if not store.valid_date(date):
                raise ApiError(400, "invalid_date", "请填写有效日期。")
            lat, lng = _validate_lat_lng(body.get("lat"), body.get("lng"))
            if lat is None:
                raise ApiError(400, "invalid_coords", "请填写有效的经纬度。")

        if store.has_inline_image([doc_photos.get(key) for key in ID_DOC_FIELDS]):
            raise ApiError(400, "inline_id_doc_forbidden", "身份证/户口本敏感证件照片必须通过受控附件接口上传。")
        if install_date and not store.valid_date(install_date):
            raise ApiError(400, "invalid_date", "请填写有效日期。")

        existing_doc_photos = json.loads(existing_job["survey_doc_photos_json"] or "{}") if existing_job else {}
        existing_id_doc_pids = set()
        for k in ("idCopy", "householdCopy"):
            existing_id_doc_pids.update(store._extract_photo_ids_from_value(existing_doc_photos.get(k)))
        existing_other_pids = set()
        for k, v in existing_doc_photos.items():
            if k not in ("idCopy", "householdCopy"):
                existing_other_pids.update(store._extract_photo_ids_from_value(v))

        new_id_doc_pids = set()
        for k in ("idCopy", "householdCopy"):
            new_id_doc_pids.update(store._extract_photo_ids_from_value(doc_photos.get(k)))
        new_other_pids = set()
        for k, v in doc_photos.items():
            if k not in ("idCopy", "householdCopy"):
                new_other_pids.update(store._extract_photo_ids_from_value(v))

        validate_photo_additions(conn, user, new_id_doc_pids - existing_id_doc_pids, "id_doc")
        store.promote_id_doc_photos(conn, existing_id_doc_pids)
        validate_photo_additions(conn, user, new_other_pids - existing_other_pids)

        issued = bool(
            existing_job and conn.execute("SELECT 1 FROM stock_move_sites WHERE site_id=?", (site_id,)).fetchone()
        )
        effective_kit_id = existing_job["kit_id"] if issued else kit_id
        kit = store.DEMO_KITS.get(effective_kit_id)
        if not kit:
            raise ApiError(400, "invalid_kit", "请选择有效的物料套件。")

        clean_docs = {
            k: bool(docs.get(k))
            for k in ("idCopy", "householdCopy", "frontPhoto", "doorPhoto")
        }
        clean_doc_photos = {
            str(k): str(v)
            for k, v in doc_photos.items()
            if k in {"idCopy", "householdCopy", "frontPhoto", "doorPhoto"} and isinstance(v, str) and v
        }

        if existing_job and existing_site:
            conn.execute(
                """
                UPDATE sites
                SET name=?, contact=?, region=?, lat=?, lng=?, capacity=?, address=?, access=?
                WHERE id=?
                """,
                (name, contact, region, lat, lng, kit["capacity"], address, access, site_id),
            )
            conn.execute(
                """
                UPDATE construction_jobs
                SET team=?, install_date=?, kit_id=?, surveyor_username=?, survey_meter=?, survey_date=?,
                    survey_notes=?, survey_docs_json=?, survey_doc_photos_json=?
                WHERE site_id=?
                """,
                (
                    team,
                    install_date,
                    effective_kit_id,
                    surveyor,
                    meter,
                    date,
                    notes,
                    json.dumps(clean_docs, ensure_ascii=False),
                    json.dumps(clean_doc_photos, ensure_ascii=False),
                    site_id,
                ),
            )
            saved_id = site_id
        else:
            saved_id = store.next_entity_id(conn, "sites", "PV-", 0, 4)
            conn.execute(
                """
                INSERT INTO sites (
                    id, seq, name, region, type, capacity, lat, lng, owner, access, state,
                    date, contact, phone, address, service_start, service_end, service_source
                ) VALUES (?, ?, ?, ?, '农户屋顶', ?, ?, ?, '', ?, '待移交', '', ?, '', ?, '', '', '')
                """,
                (
                    saved_id,
                    store.next_seq(conn, "sites"),
                    name,
                    region,
                    kit["capacity"],
                    lat,
                    lng,
                    access,
                    contact,
                    address,
                ),
            )
            conn.execute(
                """
                INSERT INTO construction_jobs (
                    site_id, seq, stage, team, install_date, kit_id, surveyor_username,
                    survey_meter, survey_date, survey_notes, survey_docs_json, survey_doc_photos_json,
                    handoff_date, handoff_owner
                ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '')
                """,
                (
                    saved_id,
                    store.next_seq(conn, "construction_jobs"),
                    team,
                    install_date,
                    effective_kit_id,
                    surveyor,
                    meter,
                    date,
                    notes,
                    json.dumps(clean_docs, ensure_ascii=False),
                    json.dumps(clean_doc_photos, ensure_ascii=False),
                ),
            )
        rev = store.bump_revision(conn)
        return {"siteId": saved_id, "revision": rev}, 200 if existing_job else 201

    return run_write_tx(_handle, roles=("admin", "surveyor"))


@app.put(PREFIX + "api/construction/<site_id>/stages/<int:stage_index>")
def save_construction_stage(site_id, stage_index):
    def _handle(conn, user, body):
        if not (0 <= stage_index <= 5):
            raise ApiError(400, "invalid_stage", "无效的施工阶段。")
        job = conn.execute("SELECT * FROM construction_jobs WHERE site_id=?", (site_id,)).fetchone()
        if not job:
            raise ApiError(404, "not_found", "施工档案不存在。")
        if user["role"] == "field" and not same_team(user, job["team"]):
            raise ApiError(403, "forbidden_team", "只能更新本安装队的施工进度。")
        if stage_index > 0 and job["surveyor_username"] and not job["survey_date"]:
            raise ApiError(409, "survey_pending", "请先完成勘查，再开始施工。")
        advance = stage_index > int(job["stage"])
        if advance and int(job["stage"]) != stage_index - 1:
            raise ApiError(409, "stage_conflict", "施工阶段已更新，请刷新后重试。")

        date = str(body.get("date") or "").strip()
        notes = str(body.get("notes") or "").strip()[:1600]
        author = str(body.get("author") or "").strip()
        photos = body.get("photos") if isinstance(body.get("photos"), list) else []
        evidence = body.get("evidence") if isinstance(body.get("evidence"), list) else []
        evidence_photos = body.get("evidencePhotos") if isinstance(body.get("evidencePhotos"), dict) else {}
        sample = bool(body.get("sample"))
        if user["role"] == "field":
            author = user["username"]
            sample = False
        if not notes or not store.valid_date(date) or date > store.today_bangkok():
            raise ApiError(400, "invalid_stage_entry", "请填写说明和实际记录日期。")

        expected_ver = body.get("expectedVersion")
        existing_entry = conn.execute(
            "SELECT photos_json, evidence_photos_json, version FROM construction_stage_entries WHERE site_id=? AND stage=?",
            (site_id, stage_index),
        ).fetchone()
        current_ver = int(existing_entry["version"] or 1) if existing_entry else 0
        if (
            expected_ver is None
            or not isinstance(expected_ver, int)
            or isinstance(expected_ver, bool)
            or expected_ver != current_ver
        ):
            raise ApiError(
                409,
                "stage_conflict",
                "缺少阶段版本或该施工阶段已被他人更新，请刷新页面核对后再保存。",
            )

        old_pids = set()
        if existing_entry:
            old_pids.update(store._extract_photo_ids_from_value(json.loads(existing_entry["photos_json"] or "[]")))
            old_pids.update(
                store._extract_photo_ids_from_value(json.loads(existing_entry["evidence_photos_json"] or "{}"))
            )
        new_pids = store._extract_photo_ids_from_value(photos) | store._extract_photo_ids_from_value(evidence_photos)
        validate_photo_additions(conn, user, new_pids - old_pids)

        clean_ev_photos = {
            str(k): [str(p) for p in v if isinstance(p, str)]
            for k, v in evidence_photos.items()
            if isinstance(v, list) and len(v) > 0
        }
        updated_str = store.today_bangkok() if existing_entry else ""
        next_ver = current_ver + 1 if existing_entry else 1
        conn.execute(
            """
            INSERT INTO construction_stage_entries (
                site_id, stage, date, author, notes, photos_json,
                evidence_json, evidence_photos_json, sample, updated, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(site_id, stage) DO UPDATE SET
                date=excluded.date,
                author=excluded.author,
                notes=excluded.notes,
                photos_json=excluded.photos_json,
                evidence_json=excluded.evidence_json,
                evidence_photos_json=excluded.evidence_photos_json,
                sample=excluded.sample,
                updated=excluded.updated,
                version=excluded.version
            """,
            (
                site_id,
                stage_index,
                date,
                author,
                notes,
                json.dumps([str(p) for p in photos if isinstance(p, str)], ensure_ascii=False),
                json.dumps([str(ev) for ev in evidence if isinstance(ev, str)], ensure_ascii=False),
                json.dumps(clean_ev_photos, ensure_ascii=False),
                1 if sample else 0,
                updated_str,
                next_ver,
            ),
        )
        if advance:
            conn.execute("UPDATE construction_jobs SET stage=? WHERE site_id=?", (stage_index, site_id))
        if stage_index == 2:
            conn.execute("UPDATE sites SET date=? WHERE id=?", (date, site_id))
        rev = store.bump_revision(conn)
        return {"ok": True, "version": next_ver, "revision": rev}, 200

    return run_write_tx(_handle, roles=("admin", "field"))


@app.post(PREFIX + "api/construction/<site_id>/handoff")
def handoff_construction(site_id):
    def _handle(conn, _user, body):
        job = conn.execute("SELECT * FROM construction_jobs WHERE site_id=?", (site_id,)).fetchone()
        if not job:
            raise ApiError(404, "not_found", "施工档案不存在。")
        if int(job["stage"]) != 5 or job["handoff_date"]:
            raise ApiError(409, "handoff_conflict", "当前站点已移交，或并网阶段已变化。")
        date = str(body.get("date") or "").strip()
        owner = str(body.get("owner") or "").strip()
        approved_row = conn.execute(
            "SELECT date FROM construction_stage_entries WHERE site_id=? AND stage=5", (site_id,)
        ).fetchone()
        approved = approved_row["date"] if approved_row else ""
        if not store.valid_date(date) or (approved and date < approved) or date > store.today_bangkok():
            raise ApiError(400, "invalid_date", "移交日期需在并网通过日与今天之间。")
        if not owner:
            raise ApiError(400, "invalid_owner", "请选择运维负责人。")
        svc = store.make_service(date, "施工移交")
        conn.execute(
            "UPDATE construction_jobs SET handoff_date=?, handoff_owner=? WHERE site_id=?",
            (date, owner, site_id),
        )
        conn.execute(
            "UPDATE sites SET state='在管', owner=?, service_start=?, service_end=?, service_source=? WHERE id=?",
            (owner, svc["start"], svc["end"], svc["source"], site_id),
        )
        rev = store.bump_revision(conn)
        return {"ok": True, "revision": rev}, 200

    return run_write_tx(_handle)


# ---- Tickets, Plans & Templates APIs ----


def _resolve_display_name(conn, person_ref: str) -> str:
    if not person_ref:
        return ""
    row = conn.execute(
        "SELECT display_name, username FROM users WHERE username=?", (person_ref,)
    ).fetchone()
    if row:
        return row["display_name"] or row["username"]
    return person_ref


def _advance_plan_if_due(conn, ticket_row, today_str: str):
    plan_id = ticket_row["plan_id"]
    occ = ticket_row["occurrence"]
    if not plan_id or not occ:
        return
    plan = conn.execute("SELECT id, date, mode, cycle FROM plans WHERE id=?", (plan_id,)).fetchone()
    if plan and plan["date"] == occ:
        base_date = occ if plan["mode"] == "固定周期" else today_str
        next_due = store.day_shift(base_date, int(plan["cycle"]))
        conn.execute("UPDATE plans SET date=? WHERE id=?", (next_due, plan_id))


def validate_work_assignee(conn, owner):
    row = conn.execute("SELECT role, active FROM users WHERE username=?", (owner,)).fetchone()
    if row and (not row["active"] or row["role"] not in {"admin", "field"}):
        raise ApiError(400, "invalid_assignee", "请选择有运维作业权限的启用账号。")


@app.post(PREFIX + "api/tickets")
def create_ticket():
    def _handle(conn, _user, body):
        site_id = str(body.get("siteId") or "").strip()
        site = conn.execute("SELECT id, state FROM sites WHERE id=?", (site_id,)).fetchone()
        if not site:
            raise ApiError(400, "invalid_site", "请选择有效的站点编号。")
        if site["state"] != "在管":
            raise ApiError(409, "site_inactive", "该站点已暂停或终止服务。恢复在管后可新建工单。")
        title = str(body.get("title") or "").strip()[:100]
        description = str(body.get("description") or "").strip()[:1200]
        if not title or not description:
            raise ApiError(400, "invalid_ticket", "工单标题和作业描述不能为空。")
        owner = str(body.get("owner") or "").strip()
        validate_work_assignee(conn, owner)
        tk_type = str(body.get("type") or "故障维修").strip()
        priority = str(body.get("priority") or "普通").strip()
        due = str(body.get("due") or store.today_bangkok()).strip()
        source = str(body.get("source") or "人工登记").strip()
        parent_id = str(body.get("parentId") or "").strip()
        review = bool(body.get("review")) or priority == "紧急"
        checks = list(store.DEFAULT_CHECKS) if tk_type == "定期巡检" else []
        tk_id = store.next_entity_id(conn, "tickets", "WO-", 1048)
        tk_uid = secrets.token_hex(12)
        now_str = store.now_iso()
        log_entries = [{"label": f"建立工单 · {source}", "at": now_str}]
        status = "assigned" if owner else "new"
        conn.execute(
            """
            INSERT INTO tickets (
                id, uid, seq, site_id, title, type, priority, status, resume_status,
                owner, due, description, created, source, checks_json, results_json,
                photos_json, review, log_json, notes, completed, parent, plan_id,
                occurrence, followup_needed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, NULL, '[]', ?, ?, '', '', ?, '', '', 0)
            """,
            (
                tk_id,
                tk_uid,
                store.next_seq(conn, "tickets"),
                site_id,
                title,
                tk_type,
                priority,
                status,
                owner,
                due,
                description,
                store.today_bangkok(),
                source,
                json.dumps(checks, ensure_ascii=False),
                1 if review else 0,
                json.dumps(log_entries, ensure_ascii=False),
                parent_id,
            ),
        )
        if parent_id:
            parent_row = conn.execute("SELECT log_json FROM tickets WHERE id=?", (parent_id,)).fetchone()
            if parent_row:
                p_logs = json.loads(parent_row["log_json"] or "[]")
                p_logs.insert(0, {"label": f"已建立关联维修工单 {tk_id}", "at": now_str})
                conn.execute(
                    "UPDATE tickets SET log_json=? WHERE id=?",
                    (json.dumps(p_logs, ensure_ascii=False), parent_id),
                )
        rev = store.bump_revision(conn)
        return {"id": tk_id, "revision": rev}, 201

    return run_write_tx(_handle)


@app.post(PREFIX + "api/tickets/assign")
def assign_tickets():
    def _handle(conn, _user, body):
        ticket_ids = body.get("ticketIds")
        owner = str(body.get("owner") or "").strip()
        validate_work_assignee(conn, owner)
        due = str(body.get("due") or "").strip()
        notes = str(body.get("notes") or "").strip()[:500]
        if not isinstance(ticket_ids, list) or not ticket_ids or not owner or not store.valid_date(due):
            raise ApiError(400, "invalid_assign", "请选择工单、执行人和有效计划日期。")
        next_name = _resolve_display_name(conn, owner)
        now_str = store.now_iso()
        updated_count = 0
        for tid in ticket_ids:
            tk = conn.execute("SELECT * FROM tickets WHERE id=?", (str(tid),)).fetchone()
            if not tk or tk["status"] not in {"new", "assigned", "working", "paused"}:
                continue
            prev_name = _resolve_display_name(conn, tk["owner"])
            prefix = f"转派 {prev_name} → " if tk["owner"] and tk["owner"] != owner else "安排 "
            due_suffix = f"（原计划 {tk['due']}）" if tk["due"] and tk["due"] != due else ""
            note_suffix = f" · {notes}" if notes else ""
            logs = json.loads(tk["log_json"] or "[]")
            logs.insert(0, {"label": f"{prefix}{next_name} · {due}{due_suffix}{note_suffix}", "at": now_str})
            next_status = "assigned" if tk["status"] == "new" else tk["status"]
            conn.execute(
                "UPDATE tickets SET owner=?, due=?, status=?, log_json=? WHERE id=?",
                (owner, due, next_status, json.dumps(logs, ensure_ascii=False), tk["id"]),
            )
            updated_count += 1
        rev = store.bump_revision(conn)
        return {"updated": updated_count, "revision": rev}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/tickets/<ticket_id>/transition")
def transition_ticket(ticket_id):
    def _handle(conn, user, body):
        tk = conn.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
        if not tk:
            raise ApiError(404, "not_found", "工单不存在。")
        if user["role"] == "field" and tk["owner"] not in ticket_owners(conn, user):
            raise ApiError(403, "forbidden_ticket", "只能处理本人负责的工单。")
        target = str(body.get("target") or "").strip()
        reason = str(body.get("reason") or "").strip()[:500]
        if target not in store.VALID_TICKET_STATUSES:
            raise ApiError(400, "invalid_status", "无效的工单状态。")
        allowed_no_reason = {
            "assigned": {"working"},
            "review": {"done"},
            "paused": {"new", "assigned", "working"},
        }
        allowed_with_reason = {
            "new": {"paused", "cancelled"},
            "assigned": {"working", "paused", "cancelled"},
            "working": {"paused", "cancelled"},
            "paused": {"new", "assigned", "working", "cancelled"},
            "review": {"done", "working", "assigned", "cancelled"},
            "done": {"working", "assigned", "new"},
            "cancelled": {"assigned", "new"},
        }
        allowed_targets = allowed_with_reason.get(tk["status"], set()) if reason else allowed_no_reason.get(tk["status"], set())
        if target not in allowed_targets:
            raise ApiError(409, "invalid_transition", "当前工单状态不支持该流转，请刷新后重试。")

        if user["role"] == "field":
            allowed_field = {
                "assigned": {"working", "paused"},
                "working": {"paused"},
                "paused": {"working", "assigned"} if tk["resume_status"] == "assigned" else {"working"},
            }
            if target not in allowed_field.get(tk["status"], set()):
                raise ApiError(403, "forbidden_transition", "现场账号只能开工、暂停或继续本人负责的工单。")

        status_was = tk["status"]
        resume_status = status_was if target == "paused" else tk["resume_status"]
        today_str = store.today_bangkok()
        completed = tk["completed"]
        if target == "done":
            completed = today_str
            _advance_plan_if_due(conn, tk, today_str)
        elif status_was == "done":
            completed = ""

        logs = json.loads(tk["log_json"] or "[]")
        label = f"{store.STATUS_LABELS.get(status_was, status_was)} → {store.STATUS_LABELS.get(target, target)}"
        if reason:
            label += f" · {reason}"
        logs.insert(0, {"label": label, "at": store.now_iso()})
        conn.execute(
            "UPDATE tickets SET status=?, resume_status=?, completed=?, log_json=? WHERE id=?",
            (target, resume_status, completed, json.dumps(logs, ensure_ascii=False), ticket_id),
        )
        rev = store.bump_revision(conn)
        return {"ok": True, "status": target, "revision": rev}, 200

    return run_write_tx(_handle, roles=("admin", "field"))


@app.post(PREFIX + "api/tickets/<ticket_id>/work")
def submit_ticket_work(ticket_id):
    def _handle(conn, user, body):
        req_key = str(body.get("requestId") or request.headers.get("X-Idempotency-Key") or "").strip()[:128]
        endpoint_key = f"ticket_work:{ticket_id}"
        ticket_uid = str(body.get("ticketUid") or "").strip()
        notes = str(body.get("notes") or "").strip()[:1200]
        photos = body.get("photos") if isinstance(body.get("photos"), list) else []
        results = body.get("results") if isinstance(body.get("results"), list) else []
        followup = bool(body.get("alertFollowup"))
        tk = conn.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
        if not tk:
            raise ApiError(404, "not_found", "工单不存在。")
        if user["role"] == "field" and tk["owner"] not in ticket_owners(conn, user):
            raise ApiError(403, "forbidden_ticket", "只能提交本人负责的工单。")
        if not ticket_uid or ticket_uid != (tk["uid"] or ""):
            raise ApiError(
                409,
                "ticket_mismatch",
                "缺少有效工单唯一标识或原工单已失效，离线记录未写入新工单。",
            )
        req_hash = store.hash_payload(
            {
                "ticketUid": ticket_uid,
                "notes": notes,
                "photos": photos,
                "results": results,
                "alertFollowup": followup,
            }
        )
        if req_key:
            try:
                cached = store.get_idempotent_response(conn, req_key, endpoint_key, req_hash)
            except store.IdempotencyMismatchError:
                raise ApiError(
                    409,
                    "idempotency_payload_mismatch",
                    "原现场记录已提交且本次修改了内容，请先刷新核对工单状态。",
                )
            if cached:
                return cached
        if tk["status"] != "working":
            raise ApiError(409, "invalid_status", "当前工单状态已变化，请刷新后重试。")
        checks = json.loads(tk["checks_json"] or "[]")
        if checks and (len(results) != len(checks) or any(r not in {"正常", "异常", "不适用"} for r in results)):
            raise ApiError(400, "invalid_checks", "请完成所有检查项的确认。")
        if not notes:
            raise ApiError(400, "invalid_notes", "请填写发现的问题与处理结果。")

        old_pids = store._extract_photo_ids_from_value(json.loads(tk["photos_json"] or "[]"))
        new_pids = store._extract_photo_ids_from_value(photos)
        validate_photo_additions(conn, user, new_pids - old_pids)

        target = "review" if tk["review"] else "done"
        today_str = store.today_bangkok()
        completed = tk["completed"]
        if target == "done":
            completed = today_str
            _advance_plan_if_due(conn, tk, today_str)

        logs = json.loads(tk["log_json"] or "[]")
        logs.insert(
            0,
            {
                "label": f"{store.STATUS_LABELS.get(tk['status'], tk['status'])} → {store.STATUS_LABELS[target]} · 已提交现场记录",
                "at": store.now_iso(),
            },
        )
        conn.execute(
            """
            UPDATE tickets
            SET status=?, notes=?, photos_json=?, results_json=?, completed=?,
                followup_needed=?, log_json=?
            WHERE id=?
            """,
            (
                target,
                notes,
                json.dumps([str(p) for p in photos if isinstance(p, str)], ensure_ascii=False),
                json.dumps(results, ensure_ascii=False) if checks else None,
                completed,
                1 if followup else int(tk["followup_needed"] or 0),
                json.dumps(logs, ensure_ascii=False),
                ticket_id,
            ),
        )
        rev = store.bump_revision(conn)
        resp = {"ok": True, "status": target, "revision": rev, "ticketUid": tk["uid"] or ""}
        if req_key:
            store.save_idempotent_response(conn, req_key, endpoint_key, 200, resp, req_hash)
        return resp, 200

    return run_write_tx(_handle, roles=("admin", "field"))


@app.post(PREFIX + "api/plans")
def create_plan():
    def _handle(conn, _user, body):
        site_id = str(body.get("siteId") or "").strip()
        if not conn.execute("SELECT 1 FROM sites WHERE id=?", (site_id,)).fetchone():
            raise ApiError(400, "invalid_site", "请选择有效的站点编号。")
        name = str(body.get("name") or "").strip()[:80]
        if not name:
            raise ApiError(400, "invalid_plan", "请输入计划名称。")
        template = str(body.get("template") or "TP-01").strip()
        mode = str(body.get("mode") or "固定周期").strip()
        date = str(body.get("date") or store.today_bangkok()).strip()
        owner = str(body.get("owner") or "").strip()
        validate_work_assignee(conn, owner)
        active = bool(body.get("active", True))
        try:
            cycle = int(body.get("cycle") or 90)
        except (TypeError, ValueError):
            cycle = 90
        if cycle < 1 or not store.valid_date(date):
            raise ApiError(400, "invalid_plan", "请填写有效的周期和日期。")
        plan_id = store.next_entity_id(conn, "plans", "PL-")
        conn.execute(
            """
            INSERT INTO plans (id, seq, site_id, name, cycle, mode, date, owner, template, active, linked)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
            """,
            (plan_id, store.next_seq(conn, "plans"), site_id, name, cycle, mode, date, owner, template, 1 if active else 0),
        )
        rev = store.bump_revision(conn)
        return {"id": plan_id, "revision": rev}, 201

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/plans/<plan_id>")
def update_plan(plan_id):
    def _handle(conn, _user, body):
        plan = conn.execute("SELECT * FROM plans WHERE id=?", (plan_id,)).fetchone()
        if not plan:
            raise ApiError(404, "not_found", "巡检计划不存在。")
        site_id = str(body.get("siteId") if "siteId" in body else plan["site_id"]).strip()
        if not conn.execute("SELECT 1 FROM sites WHERE id=?", (site_id,)).fetchone():
            raise ApiError(400, "invalid_site", "请选择有效的站点编号。")
        name = str(body.get("name") if "name" in body else plan["name"]).strip()[:80]
        date = str(body.get("date") if "date" in body else plan["date"]).strip()
        if not name or not store.valid_date(date):
            raise ApiError(400, "invalid_plan", "请填写有效的名称与日期。")
        if date != plan["date"] or site_id != plan["site_id"]:
            open_tk = conn.execute(
                """
                SELECT 1 FROM tickets
                WHERE plan_id=? AND occurrence=? AND status NOT IN ('done', 'cancelled')
                """,
                (plan_id, plan["date"]),
            ).fetchone()
            if open_tk:
                raise ApiError(409, "open_ticket_exists", "本期已生成未结工单。请先结案，再修改站点或下次应做日期。")
        conn.execute(
            """
            UPDATE plans SET site_id=?, name=?, template=?, mode=?, cycle=?, date=?, owner=?, active=?
            WHERE id=?
            """,
            (
                site_id,
                name,
                str(body.get("template") if "template" in body else plan["template"]).strip(),
                str(body.get("mode") if "mode" in body else plan["mode"]).strip(),
                int(body.get("cycle") if "cycle" in body else plan["cycle"]),
                date,
                str(body.get("owner") if "owner" in body else plan["owner"]).strip(),
                1 if body.get("active", bool(plan["active"])) else 0,
                plan_id,
            ),
        )
        rev = store.bump_revision(conn)
        return {"id": plan_id, "revision": rev}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/plans/generate")
def generate_due_plans():
    def _handle(conn, _user, _body):
        horizon = store.day_shift(store.today_bangkok(), 14)
        today_str = store.today_bangkok()
        now_str = store.now_iso()
        candidates = conn.execute(
            """
            SELECT p.*
            FROM plans p
            JOIN sites s ON s.id = p.site_id
            WHERE p.active=1 AND p.date <= ? AND s.state='在管'
              AND NOT EXISTS (
                  SELECT 1 FROM tickets t WHERE t.plan_id = p.id AND t.occurrence = p.date
              )
            ORDER BY p.seq DESC
            """,
            (horizon,),
        ).fetchall()
        created = 0
        for plan in candidates:
            tpl = conn.execute(
                "SELECT type, items_json FROM inspection_templates WHERE id=?", (plan["template"],)
            ).fetchone()
            tk_id = store.next_entity_id(conn, "tickets", "WO-", 1048)
            tk_uid = secrets.token_hex(12)
            checks_json = tpl["items_json"] if tpl else json.dumps(store.DEFAULT_CHECKS, ensure_ascii=False)
            tk_type = tpl["type"] if tpl else "定期巡检"
            status = "assigned" if plan["owner"] else "new"
            conn.execute(
                """
                INSERT INTO tickets (
                    id, uid, seq, site_id, title, type, priority, status, resume_status,
                    owner, due, description, created, source, checks_json, results_json,
                    photos_json, review, log_json, notes, completed, parent, plan_id,
                    occurrence, followup_needed
                ) VALUES (?, ?, ?, ?, ?, ?, '普通', ?, '', ?, ?, ?, ?, '巡检计划', ?, NULL, '[]', 0, ?, '', '', '', ?, ?, 0)
                """,
                (
                    tk_id,
                    tk_uid,
                    store.next_seq(conn, "tickets"),
                    plan["site_id"],
                    plan["name"],
                    tk_type,
                    status,
                    plan["owner"],
                    plan["date"],
                    f"由{plan['mode']}计划生成，请按清单记录现场结果。",
                    today_str,
                    checks_json,
                    json.dumps([{"label": "建立工单 · 巡检计划", "at": now_str}], ensure_ascii=False),
                    plan["id"],
                    plan["date"],
                ),
            )
            created += 1
        if created > 0:
            rev = store.bump_revision(conn)
        else:
            _init, rev = store.get_meta_status(conn)
        return {"created": created, "revision": rev}, 200

    return run_write_tx(_handle)


@app.post(PREFIX + "api/templates")
def create_template():
    def _handle(conn, _user, body):
        name = str(body.get("name") or "").strip()[:80]
        tk_type = str(body.get("type") or "定期巡检").strip()
        items = body.get("items") if isinstance(body.get("items"), list) else []
        clean_items = [str(x).strip() for x in items if str(x).strip()]
        if not name or not (1 <= len(clean_items) <= 20):
            raise ApiError(400, "invalid_template", "请填写名称和 1 至 20 项检查内容。")
        tpl_id = store.next_entity_id(conn, "inspection_templates", "TP-")
        conn.execute(
            "INSERT INTO inspection_templates (id, seq, name, type, items_json) VALUES (?, ?, ?, ?, ?)",
            (tpl_id, store.next_seq(conn, "inspection_templates"), name, tk_type, json.dumps(clean_items, ensure_ascii=False)),
        )
        rev = store.bump_revision(conn)
        return {"id": tpl_id, "revision": rev}, 201

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/templates/<template_id>")
def update_template(template_id):
    def _handle(conn, _user, body):
        if not conn.execute("SELECT 1 FROM inspection_templates WHERE id=?", (template_id,)).fetchone():
            raise ApiError(404, "not_found", "巡检模板不存在。")
        name = str(body.get("name") or "").strip()[:80]
        tk_type = str(body.get("type") or "定期巡检").strip()
        items = body.get("items") if isinstance(body.get("items"), list) else []
        clean_items = [str(x).strip() for x in items if str(x).strip()]
        if not name or not (1 <= len(clean_items) <= 20):
            raise ApiError(400, "invalid_template", "请填写名称和 1 至 20 项检查内容。")
        conn.execute(
            "UPDATE inspection_templates SET name=?, type=?, items_json=? WHERE id=?",
            (name, tk_type, json.dumps(clean_items, ensure_ascii=False), template_id),
        )
        rev = store.bump_revision(conn)
        return {"id": template_id, "revision": rev}, 200

    return run_write_tx(_handle)


# ---- Warehouse SKUs & Stock Moves APIs ----


@app.post(PREFIX + "api/skus")
def create_sku():
    def _handle(conn, _user, body):
        sku_id = str(body.get("id") or "").strip().upper()
        model = str(body.get("model") or "").strip()[:60]
        unit = str(body.get("unit") or "").strip()[:10]
        min_qty = body.get("min")
        if not SKU_PATTERN.fullmatch(sku_id) or not model or not unit or not isinstance(min_qty, int) or min_qty < 0:
            raise ApiError(400, "invalid_sku", "请填写有效的编码、型号、单位和库存下限。")
        if conn.execute("SELECT 1 FROM skus WHERE id=?", (sku_id,)).fetchone():
            raise ApiError(409, "duplicate_sku", "此物料编码已存在。")
        conn.execute(
            "INSERT INTO skus (id, seq, model, unit, min_qty) VALUES (?, ?, ?, ?, ?)",
            (sku_id, store.next_seq(conn, "skus"), model, unit, min_qty),
        )
        rev = store.bump_revision(conn)
        return {"id": sku_id, "revision": rev}, 201

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/skus/<sku_id>")
def update_sku(sku_id):
    def _handle(conn, _user, body):
        key = sku_id.strip().upper()
        existing = conn.execute("SELECT * FROM skus WHERE id=?", (key,)).fetchone()
        if not existing:
            raise ApiError(404, "not_found", "物料型号不存在。")
        model = str(body.get("model") or "").strip()[:60]
        unit = str(body.get("unit") or "").strip()[:10]
        min_qty = body.get("min")
        if not model or not unit or not isinstance(min_qty, int) or min_qty < 0:
            raise ApiError(400, "invalid_sku", "请填写有效的型号、单位和库存下限。")
        if unit != existing["unit"] and conn.execute("SELECT 1 FROM stock_move_lines WHERE sku_id=?", (key,)).fetchone():
            raise ApiError(409, "sku_in_use", "该型号已有流水，计量单位须继续沿用。")
        conn.execute("UPDATE skus SET model=?, unit=?, min_qty=? WHERE id=?", (model, unit, min_qty, key))
        rev = store.bump_revision(conn)
        return {"id": key, "revision": rev}, 200

    return run_write_tx(_handle)


def insert_stock_receipts(conn, receipts, operator):
    first_id = int(store.next_entity_id(conn, "stock_moves", "MV-").removeprefix("MV-"))
    first_seq = store.next_seq(conn, "stock_moves")
    created_at = store.now_iso()
    move_ids = [f"MV-{first_id + index:02d}" for index in range(len(receipts))]
    conn.executemany(
        """
        INSERT INTO stock_moves (id, seq, date, install_date, created_at, type, operator, team, notes)
        VALUES (?, ?, ?, '', ?, '入库', ?, '', ?)
        """,
        (
            (move_id, first_seq + index, date, created_at, operator, notes)
            for index, (move_id, (_, _, date, notes)) in enumerate(zip(move_ids, receipts))
        ),
    )
    conn.executemany(
        "INSERT INTO stock_move_lines (move_id, sku_id, qty) VALUES (?, ?, ?)",
        ((move_id, sku_id, qty) for move_id, (sku_id, qty, _, _) in zip(move_ids, receipts)),
    )
    return move_ids


@app.post(PREFIX + "api/stock-moves/receive")
def receive_stock():
    def _handle(conn, _user, body):
        req_key = str(body.get("requestId") or request.headers.get("X-Idempotency-Key") or "").strip()[:128]
        sku_id = str(body.get("sku") or "").strip().upper()
        qty = body.get("qty")
        date = str(body.get("date") or "").strip()
        operator = str(body.get("operator") or "").strip()
        notes = str(body.get("notes") or "").strip()[:400]
        req_hash = store.hash_payload(
            {"sku": sku_id, "qty": qty, "date": date, "operator": operator, "notes": notes}
        )
        if req_key:
            try:
                cached = store.get_idempotent_response(conn, req_key, "stock_receive", req_hash)
            except store.IdempotencyMismatchError:
                raise ApiError(
                    409,
                    "idempotency_payload_mismatch",
                    "原入库请求已入账且本次修改了入库内容，请先刷新核对已入账库存流水。",
                )
            if cached:
                return cached
        if not isinstance(qty, int) or isinstance(qty, bool) or qty <= 0 or not store.valid_date(date) or date > store.today_bangkok():
            raise ApiError(400, "invalid_receive", "请填写有效的进货日期和数量。")
        if not conn.execute("SELECT 1 FROM skus WHERE id=?", (sku_id,)).fetchone():
            raise ApiError(404, "invalid_sku", "该型号不可用。")
        move_id, = insert_stock_receipts(conn, [(sku_id, qty, date, notes)], operator)
        rev = store.bump_revision(conn)
        resp = {"id": move_id, "revision": rev}
        if req_key:
            store.save_idempotent_response(conn, req_key, "stock_receive", 201, resp, req_hash)
        return resp, 201

    return run_write_tx(_handle)


@app.post(PREFIX + "api/stock-moves/import-receipts")
def import_stock_receipts():
    def _handle(conn, user, body):
        rows = body.get("rows") if isinstance(body, dict) else None
        if not isinstance(rows, list) or not 1 <= len(rows) <= 500:
            raise ApiError(400, "invalid_receipt_rows", "每次可导入 1 至 500 行进货明细。")

        today = store.today_bangkok()
        sku_ids = {row[0] for row in conn.execute("SELECT id FROM skus")}
        receipts = []
        for row in rows:
            if not isinstance(row, dict):
                raise ApiError(400, "invalid_receipt_rows", "请使用进货导入模板。")
            sku_id = str(row.get("sku") or "").strip().upper()
            date = str(row.get("date") or "").strip()
            qty = row.get("qty")
            notes = row.get("notes", "")
            if sku_id not in sku_ids:
                raise ApiError(400, "invalid_sku", "物料编码不存在，请核对编码参考。")
            if not store.valid_date(date) or date > today:
                raise ApiError(400, "invalid_receive_date", "进货日期须为有效日期且不能晚于今天。")
            if type(qty) is not int or not 1 <= qty <= 1_000_000:
                raise ApiError(400, "invalid_receive_qty", "进货数量须为 1 至 1,000,000 的整数。")
            if not isinstance(notes, str) or len(notes.strip()) > 400:
                raise ApiError(400, "invalid_receive_notes", "备注不能超过 400 个字符。")
            receipts.append((sku_id, qty, date, notes.strip()))

        request_key = f"receipts:{store.hash_payload(sorted(receipts))}"
        cached = store.get_idempotent_response(conn, request_key, "stock_import")
        if cached:
            response, _ = cached
            return {**response, "duplicate": True}, 200

        ids = insert_stock_receipts(conn, receipts, user["username"])
        response = {"count": len(ids), "revision": store.bump_revision(conn)}
        store.save_idempotent_response(conn, request_key, "stock_import", 201, response)
        return response, 201

    return run_write_tx(_handle)


@app.post(PREFIX + "api/stock-moves/issue")
def issue_stock():
    def _handle(conn, _user, body):
        req_key = str(body.get("requestId") or request.headers.get("X-Idempotency-Key") or "").strip()[:128]
        install_date = str(body.get("installDate") or "").strip()
        out_date = str(body.get("date") or "").strip()
        team = str(body.get("team") or "").strip()
        operator = str(body.get("operator") or "").strip()
        notes = str(body.get("notes") or "").strip()[:400]
        expected_batch = body.get("expectedBatch")
        if not store.valid_date(install_date) or not store.valid_date(out_date) or out_date > store.today_bangkok():
            raise ApiError(400, "invalid_issue", "请填写有效的实际出库日期。")
        if not isinstance(expected_batch, list) or len(expected_batch) == 0:
            raise ApiError(409, "batch_changed", "缺少已确认的住户与套件清单，请刷新页面重新核对后再出库。")
        confirmed = sorted(
            (str(item.get("siteId") or ""), str(item.get("kitId") or ""))
            for item in expected_batch
            if isinstance(item, dict)
        )
        req_hash = store.hash_payload(
            {
                "installDate": install_date,
                "date": out_date,
                "team": team,
                "operator": operator,
                "notes": notes,
                "expectedBatch": confirmed,
            }
        )
        if req_key:
            try:
                cached = store.get_idempotent_response(conn, req_key, "stock_issue", req_hash)
            except store.IdempotencyMismatchError:
                raise ApiError(
                    409,
                    "idempotency_payload_mismatch",
                    "原出库请求已入账且本次内容已变更，请先刷新核对出库流水。",
                )
            if cached:
                return cached

        rows = conn.execute(
            """
            SELECT cj.site_id, cj.kit_id
            FROM construction_jobs cj
            WHERE cj.install_date=?
              AND (? = '' OR cj.team=?)
              AND cj.handoff_date=''
              AND NOT EXISTS (SELECT 1 FROM stock_move_sites sms WHERE sms.site_id = cj.site_id)
            ORDER BY cj.seq DESC
            """,
            (install_date, team, team),
        ).fetchall()
        if not rows:
            raise ApiError(409, "empty_batch", "该日没有待发料住户。")

        batch = [(r["site_id"], r["kit_id"]) for r in rows]
        if confirmed != sorted(batch):
            raise ApiError(409, "batch_changed", "待发料住户或套件规格已变化，请重新核对后再确认出库。")

        totals: dict[str, int] = {}
        for _sid, kit_id in batch:
            kit = store.DEMO_KITS.get(kit_id)
            if not kit:
                raise ApiError(400, "invalid_kit", f"套件 {kit_id} 不可用。")
            for sku_id, qty in kit["amounts"].items():
                totals[sku_id] = totals.get(sku_id, 0) + int(qty)

        balance = store.compute_stock_balance(conn)
        for sku_id, need_qty in totals.items():
            if need_qty > balance.get(sku_id, 0):
                raise ApiError(409, "insufficient_stock", "库存已变化，本批物料无法全部出库。")

        move_id = store.next_entity_id(conn, "stock_moves", "MV-")
        conn.execute(
            """
            INSERT INTO stock_moves (id, seq, date, install_date, created_at, type, operator, team, notes)
            VALUES (?, ?, ?, ?, ?, '出库', ?, ?, ?)
            """,
            (move_id, store.next_seq(conn, "stock_moves"), out_date, install_date, store.now_iso(), operator, team, notes),
        )
        for sku_id, need_qty in totals.items():
            conn.execute("INSERT INTO stock_move_lines (move_id, sku_id, qty) VALUES (?, ?, ?)", (move_id, sku_id, need_qty))
        for sid, _ in batch:
            conn.execute("INSERT INTO stock_move_sites (move_id, site_id) VALUES (?, ?)", (move_id, sid))

        rev = store.bump_revision(conn)
        resp = {"id": move_id, "issuedCount": len(batch), "revision": rev}
        if req_key:
            store.save_idempotent_response(conn, req_key, "stock_issue", 201, resp, req_hash)
        return resp, 201

    return run_write_tx(_handle)


# ---- Platform Account Management APIs ----


@app.get(PREFIX + "api/me")
def get_me():
    user, err = require_api_user()
    if err:
        return err
    return jsonify(user)


@app.post(PREFIX + "api/me/password")
def change_my_password():
    def _handle(conn, user, body):
        current_pw = str(body.get("currentPassword") or "")
        new_pw = str(body.get("newPassword") or "")
        if not 8 <= len(new_pw) <= 256:
            raise ApiError(400, "invalid_password", "新密码长度需为 8 至 256 位。")
        row = conn.execute("SELECT password_hash FROM users WHERE username=?", (user["username"],)).fetchone()
        if not row or len(current_pw) > 256 or not check_password_hash(row["password_hash"], current_pw):
            raise ApiError(400, "wrong_password", "当前密码不正确。")
        current_token = token_hash(session.get("auth", ""))
        conn.execute(
            "UPDATE users SET password_hash=? WHERE username=?",
            (generate_password_hash(new_pw), user["username"]),
        )
        conn.execute(
            "DELETE FROM logins WHERE username=? AND token_hash!=?",
            (user["username"], current_token),
        )
        return {"ok": True}, 200

    return run_write_tx(_handle, roles=store.ROLES)


@app.get(PREFIX + "api/staff")
def list_staff():
    user, err = require_api_user()
    if err:
        return err
    db = db_conn()
    rows = db.execute(
        "SELECT username, display_name, role, team FROM users WHERE active=1 ORDER BY created_at ASC, username ASC"
    ).fetchall()
    amb_rows = db.execute("SELECT legacy_name FROM ambiguous_legacy_names ORDER BY legacy_name ASC").fetchall()
    if user["role"] == "surveyor":
        rows = [row for row in rows if row["username"] == user["username"]]
    elif user["role"] == "field":
        rows = [
            row for row in rows
            if row["username"] == user["username"]
            or (user["team"] and row["role"] == "field" and row["team"] == user["team"])
        ]
    if user["role"] not in {"admin", "dispatcher"}:
        visible_names = {row["display_name"] for row in rows}
        amb_rows = [row for row in amb_rows if row["legacy_name"] in visible_names]
    return jsonify(
        {
            "staff": [
                {
                    "username": row["username"],
                    "displayName": row["display_name"] or row["username"],
                    "role": row["role"] if row["role"] in store.ROLES else "field",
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


def refresh_workspace_access(conn):
    initialized, _ = store.get_meta_status(conn)
    if initialized:
        store.bump_revision(conn)


@app.post(PREFIX + "api/users")
def create_user():
    def _handle(conn, _admin, body):
        username = str(body.get("username") or "").strip().lower()
        password = str(body.get("password") or "")
        display_name = str(body.get("displayName") or "").strip()[:40] or username
        role = str(body.get("role") or "field").strip()
        team = str(body.get("team") or "").strip()[:40]
        if not USER_PATTERN.fullmatch(username):
            raise ApiError(400, "invalid_username", "账号需为 2-32 位小写字母、数字或 . _ - 字符。")
        if not 8 <= len(password) <= 256:
            raise ApiError(400, "invalid_password", "密码长度需为 8 至 256 位。")
        if role not in store.ROLES:
            raise ApiError(400, "invalid_role", "无效角色类型。")
        if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
            raise ApiError(409, "duplicate_user", "该账号已存在。")
        if conn.execute("SELECT 1 FROM retired_usernames WHERE username=?", (username,)).fetchone():
            raise ApiError(409, "retired_username", "该账号曾关联历史记录，请换一个用户名。")
        now_ts = int(time.time())
        conn.execute(
            "INSERT INTO users (username, password_hash, display_name, role, team, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
            (username, generate_password_hash(password), display_name, role, team, now_ts),
        )
        same_count = conn.execute(
            "SELECT COUNT(*) FROM users WHERE (CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END)=?",
            (display_name,),
        ).fetchone()[0]
        uname_matches_other_disp = conn.execute(
            "SELECT TRIM(display_name) AS d FROM users WHERE LOWER(TRIM(display_name))=LOWER(?) AND username!=?",
            (username, username),
        ).fetchone()
        disp_matches_other_uname = conn.execute(
            "SELECT 1 FROM users WHERE LOWER(username)=LOWER(?) AND username!=?",
            (display_name, username),
        ).fetchone()
        if same_count > 1 or disp_matches_other_uname:
            conn.execute(
                "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                (display_name, now_ts),
            )
        if uname_matches_other_disp and uname_matches_other_disp["d"]:
            conn.execute(
                "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                (uname_matches_other_disp["d"], now_ts),
            )
        row = conn.execute(
            "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
            (username,),
        ).fetchone()
        refresh_workspace_access(conn)
        return {"user": _user_dict(row)}, 201

    return run_write_tx(_handle)


@app.patch(PREFIX + "api/users/<username>")
def update_user(username):
    def _handle(conn, admin, body):
        target_name = username.strip().lower()
        existing = conn.execute(
            "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
            (target_name,),
        ).fetchone()
        if not existing:
            raise ApiError(404, "not_found", "账号不存在。")

        display_name = (
            str(body["displayName"]).strip()[:40] if "displayName" in body else existing["display_name"]
        ) or target_name
        role = str(body["role"]).strip() if "role" in body else existing["role"]
        team = str(body["team"]).strip()[:40] if "team" in body else existing["team"]
        active = bool(body["active"]) if "active" in body else bool(existing["active"])
        new_pw = body.get("password")

        if role not in store.ROLES:
            raise ApiError(400, "invalid_role", "无效角色类型。")
        if new_pw is not None and new_pw != "" and not 8 <= len(str(new_pw)) <= 256:
            raise ApiError(400, "invalid_password", "新密码长度需为 8 至 256 位。")
        if target_name == admin["username"] and (not active or role != "admin"):
            raise ApiError(400, "cannot_disable_self", "不能停用或降级当前登录的管理员账号。")
        if existing["role"] == "admin" and existing["active"] == 1 and (role != "admin" or not active):
            other_admins = conn.execute(
                "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND username!=?",
                (target_name,),
            ).fetchone()[0]
            if other_admins == 0:
                raise ApiError(400, "last_admin", "系统至少需保留一位启用中的管理员。")

        now_ts = int(time.time())
        old_display = (existing["display_name"] or "").strip() or target_name
        ambiguous_legacy = False
        migrated_count = 0

        if old_display != display_name and old_display != target_name:
            already_amb = conn.execute(
                "SELECT 1 FROM ambiguous_legacy_names WHERE LOWER(legacy_name)=LOWER(?)", (old_display,)
            ).fetchone()
            username_conflict = conn.execute(
                "SELECT 1 FROM users WHERE LOWER(username)=LOWER(?) AND username!=?",
                (old_display, target_name),
            ).fetchone()
            matches_count = conn.execute(
                "SELECT COUNT(*) FROM users WHERE (CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END)=?",
                (old_display,),
            ).fetchone()[0]
            if already_amb or matches_count > 1 or username_conflict:
                ambiguous_legacy = True
                conn.execute(
                    "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                    (old_display, now_ts),
                )
            elif matches_count == 1:
                # Single-DB atomic migration in the exact same SQLite transaction!
                for sql_stmt in (
                    "UPDATE tickets SET owner=? WHERE owner=?",
                    "UPDATE sites SET owner=? WHERE owner=?",
                    "UPDATE plans SET owner=? WHERE owner=?",
                    "UPDATE parts SET actor=? WHERE actor=?",
                    "UPDATE stock_moves SET operator=? WHERE operator=?",
                    "UPDATE construction_jobs SET handoff_owner=? WHERE handoff_owner=?",
                    "UPDATE construction_stage_entries SET author=? WHERE author=?",
                ):
                    cur = conn.execute(sql_stmt, (target_name, old_display))
                    migrated_count += cur.rowcount or 0
        elif conn.execute(
            "SELECT 1 FROM ambiguous_legacy_names WHERE LOWER(legacy_name)=LOWER(?)", (display_name,)
        ).fetchone():
            ambiguous_legacy = True

        conn.execute(
            "UPDATE users SET display_name=?, role=?, team=?, active=? WHERE username=?",
            (display_name, role, team, 1 if active else 0, target_name),
        )
        new_same_count = conn.execute(
            "SELECT COUNT(*) FROM users WHERE (CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END)=?",
            (display_name,),
        ).fetchone()[0]
        new_uname_conflict = conn.execute(
            "SELECT 1 FROM users WHERE LOWER(username)=LOWER(?) AND username!=?",
            (display_name, target_name),
        ).fetchone()
        if new_same_count > 1 or new_uname_conflict:
            ambiguous_legacy = True
            conn.execute(
                "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                (display_name, now_ts),
            )
        if new_pw:
            conn.execute(
                "UPDATE users SET password_hash=? WHERE username=?",
                (generate_password_hash(str(new_pw)), target_name),
            )
            conn.execute("DELETE FROM logins WHERE username=?", (target_name,))
        elif not active or role != existing["role"] or team != existing["team"]:
            conn.execute("DELETE FROM logins WHERE username=?", (target_name,))

        updated = conn.execute(
            "SELECT username, display_name, role, team, active, created_at FROM users WHERE username=?",
            (target_name,),
        ).fetchone()
        refresh_workspace_access(conn)
        return {
            "user": _user_dict(updated),
            "migratedRecords": migrated_count,
            "ambiguousLegacyName": ambiguous_legacy,
        }, 200

    return run_write_tx(_handle)


@app.delete(PREFIX + "api/users/<username>")
def delete_user(username):
    def _handle(conn, admin, _body):
        target_name = username.strip().lower()
        if target_name == admin["username"]:
            raise ApiError(400, "cannot_delete_self", "不能删除当前登录的管理员账号。")
        existing = conn.execute("SELECT role, active, display_name FROM users WHERE username=?", (target_name,)).fetchone()
        if not existing:
            raise ApiError(404, "not_found", "账号不存在。")
        if existing["role"] == "admin" and existing["active"] == 1:
            other_admins = conn.execute(
                "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND username!=?",
                (target_name,),
            ).fetchone()[0]
            if other_admins == 0:
                raise ApiError(400, "last_admin", "系统至少需保留一位启用中的管理员。")
        conn.execute("DELETE FROM logins WHERE username=?", (target_name,))
        referenced = conn.execute(
            """
            SELECT 1 FROM tickets WHERE owner=?
            UNION ALL SELECT 1 FROM construction_jobs WHERE surveyor_username=?
            UNION ALL SELECT 1 FROM photos WHERE uploaded_by=?
            LIMIT 1
            """,
            (target_name, target_name, target_name),
        ).fetchone()
        if referenced:
            conn.execute("INSERT OR IGNORE INTO retired_usernames (username) VALUES (?)", (target_name,))
        display_name = existing["display_name"] or target_name
        if conn.execute("SELECT 1 FROM tickets WHERE LOWER(owner)=LOWER(?) LIMIT 1", (display_name,)).fetchone():
            conn.execute(
                "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                (display_name, int(time.time())),
            )
        conn.execute("DELETE FROM users WHERE username=?", (target_name,))
        refresh_workspace_access(conn)
        return {"ok": True}, 200

    return run_write_tx(_handle)


# ---- Static Delivery ----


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
    if role not in store.ROLES:
        raise SystemExit("Role must be admin, dispatcher, field, or surveyor.")
    now_ts = int(time.time())
    with closing(store.connect()) as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            if conn.execute("SELECT 1 FROM retired_usernames WHERE username=?", (username,)).fetchone():
                raise SystemExit("This username is linked to former account records.")
            conn.execute(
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
            conn.execute("DELETE FROM logins WHERE username=?", (username,))
            conn.execute("COMMIT")
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise


if __name__ == "__main__":
    store.init_db()
    if len(sys.argv) >= 3 and sys.argv[1] == "set-user":
        cli_role = sys.argv[3] if len(sys.argv) >= 4 else "admin"
        set_user(sys.argv[2], sys.stdin.readline().rstrip("\r\n"), role=cli_role)
    elif sys.argv[1:] != ["init"]:
        raise SystemExit("Usage: app.py init or app.py set-user USERNAME [ROLE]")
