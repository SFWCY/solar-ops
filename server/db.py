"""Unified normalized SQLite persistence layer for Solar Ops."""

import hashlib
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

STATE = Path(os.environ.get("SOLAR_STATE", "/var/lib/solar-ops"))
DB_PATH = STATE / "solar_ops.sqlite3"
LEGACY_ACCOUNTS_DB = STATE / "accounts.sqlite3"
LEGACY_STATE_DB = STATE / "app_state.sqlite3"
UPLOAD_DIR = STATE / "uploads"

ROLES = {"admin", "dispatcher", "field", "surveyor"}
PHOTO_SCOPES = {"field", "id_doc"}
VALID_TICKET_STATUSES = {"new", "assigned", "working", "paused", "review", "done", "cancelled"}
VALID_SITE_STATES = {"在管", "待移交", "暂停", "终止服务"}

STATUS_LABELS = {
    "new": "待派单",
    "assigned": "待上门",
    "working": "处理中",
    "paused": "已暂缓",
    "review": "待验收",
    "done": "已完成",
    "cancelled": "已取消",
}

DEFAULT_CHECKS = [
    "检查组件外观与积灰",
    "查看逆变器运行与告警",
    "检查线缆、接头和固定件",
    "核对接地与现场防护",
]

STANDARD_TEMPLATES = [
    {
        "id": "TP-01",
        "name": "光伏站点标准巡检",
        "type": "定期巡检",
        "items": list(DEFAULT_CHECKS),
    },
    {
        "id": "TP-02",
        "name": "组件清洗",
        "type": "组件清洗",
        "items": ["确认作业条件与现场防护", "清洗组件表面", "检查清洗后组件及现场"],
    },
]

DEMO_KITS = {
    "house-6": {
        "id": "house-6",
        "name": "6 kWp 屋顶套件",
        "capacity": 6,
        "amounts": {"PV-550": 11, "INV-6": 1, "BOX-2": 1, "KIT-R": 1},
    },
    "house-10": {
        "id": "house-10",
        "name": "10 kWp 屋顶套件",
        "capacity": 10,
        "amounts": {"PV-550": 18, "INV-10": 1, "BOX-2": 1, "KIT-R": 2},
    },
}

BANGKOK_TZ = ZoneInfo("Asia/Bangkok")
PHOTO_URL_RE = re.compile(r"api/photos/([0-9a-f]{24})\.jpg")


def today_bangkok() -> str:
    return datetime.now(BANGKOK_TZ).strftime("%Y-%m-%d")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def valid_date(value: str) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return True
    except ValueError:
        return False


def day_shift(date_str: str, days: int) -> str:
    dt = datetime.strptime(date_str, "%Y-%m-%d") + timedelta(days=int(days))
    return dt.strftime("%Y-%m-%d")


def service_end(start_str: str) -> str:
    year, month, day = (int(part) for part in start_str.split("-"))
    end_year = year + 7
    # Handle Feb 29 cleanly
    try:
        return datetime(end_year, month, day).strftime("%Y-%m-%d")
    except ValueError:
        return datetime(end_year, month, 28).strftime("%Y-%m-%d")


def make_service(start_str: str, source: str) -> dict:
    return {"start": start_str, "end": service_end(start_str), "source": source}


def connect() -> sqlite3.Connection:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA busy_timeout=10000")
    db.execute("PRAGMA foreign_keys=ON")
    return db


def _extract_photo_ids_from_value(val) -> set[str]:
    pids: set[str] = set()
    if isinstance(val, str):
        pids.update(PHOTO_URL_RE.findall(val))
    elif isinstance(val, list):
        for item in val:
            pids.update(_extract_photo_ids_from_value(item))
    elif isinstance(val, dict):
        for v in val.values():
            pids.update(_extract_photo_ids_from_value(v))
    return pids


def has_inline_image(val) -> bool:
    if isinstance(val, str):
        return val.strip().lower().startswith("data:image/")
    if isinstance(val, list):
        return any(has_inline_image(item) for item in val)
    if isinstance(val, dict):
        return any(has_inline_image(v) for v in val.values())
    return False


def _extract_id_doc_pids_from_workspace(db_obj: dict) -> set[str]:
    pids: set[str] = set()
    for job in db_obj.get("construction") or []:
        if not isinstance(job, dict):
            continue
        doc_photos = (job.get("survey") or {}).get("docPhotos") or {}
        for key in ("idCopy", "householdCopy"):
            pids.update(_extract_photo_ids_from_value(doc_photos.get(key)))
    return pids


def promote_id_doc_photos(conn: sqlite3.Connection, photo_ids) -> int:
    targets = sorted(set(photo_ids or []))
    if not targets:
        return 0
    changed = 0
    for start in range(0, len(targets), 400):
        chunk = targets[start : start + 400]
        placeholders = ",".join("?" for _ in chunk)
        cur = conn.execute(
            f"UPDATE photos SET scope='id_doc' WHERE photo_id IN ({placeholders}) AND scope!='id_doc'",
            chunk,
        )
        changed += cur.rowcount or 0
    return changed


def check_photo_refs(
    conn: sqlite3.Connection,
    photo_ids,
    required_scope: str | None = None,
) -> tuple[int, dict] | None:
    targets = sorted(set(photo_ids or []))
    if not targets:
        return None
    scopes: dict[str, str] = {}
    for start in range(0, len(targets), 400):
        chunk = targets[start : start + 400]
        placeholders = ",".join("?" for _ in chunk)
        rows = conn.execute(
            f"SELECT photo_id, scope FROM photos WHERE photo_id IN ({placeholders})",
            chunk,
        ).fetchall()
        for r in rows:
            scopes[r["photo_id"]] = r["scope"]
    missing = [pid for pid in targets if pid not in scopes]
    if missing:
        return (
            422,
            {
                "error": "missing_photo_ref",
                "missing": missing,
                "message": "部分引用照片尚未完成上传或已被清理，请重新上传后再保存。",
            },
        )
    if required_scope:
        invalid = [pid for pid in targets if scopes.get(pid) != required_scope]
        if invalid:
            return (
                400,
                {
                    "error": "invalid_id_doc_scope",
                    "invalid": invalid,
                    "message": "身份证/户口本证件字段只能引用受控证件附件（id_doc）。",
                },
            )
    return None


def collect_all_referenced_photo_ids(conn: sqlite3.Connection) -> set[str]:
    referenced: set[str] = set()
    for row in conn.execute("SELECT photos_json FROM tickets WHERE photos_json!='[]'").fetchall():
        referenced.update(PHOTO_URL_RE.findall(row["photos_json"] or ""))
    for row in conn.execute(
        "SELECT survey_doc_photos_json FROM construction_jobs WHERE survey_doc_photos_json!='{}'"
    ).fetchall():
        referenced.update(PHOTO_URL_RE.findall(row["survey_doc_photos_json"] or ""))
    for row in conn.execute(
        "SELECT photos_json, evidence_photos_json FROM construction_stage_entries"
    ).fetchall():
        referenced.update(PHOTO_URL_RE.findall(row["photos_json"] or ""))
        referenced.update(PHOTO_URL_RE.findall(row["evidence_photos_json"] or ""))
    return referenced


def next_entity_id(
    conn: sqlite3.Connection,
    table: str,
    prefix: str,
    floor: int = 0,
    width: int = 2,
    id_col: str = "id",
) -> str:
    rows = conn.execute(f"SELECT {id_col} FROM {table} WHERE {id_col} LIKE ?", (f"{prefix}%",)).fetchall()
    best = floor
    plen = len(prefix)
    for row in rows:
        raw_id = str(row[0] or "")
        if not raw_id.startswith(prefix):
            continue
        suffix = raw_id[plen:]
        if suffix.isdigit() and len(suffix) <= 12:
            best = max(best, int(suffix))
    return prefix + str(best + 1).zfill(width)


def next_seq(conn: sqlite3.Connection, table: str) -> int:
    row = conn.execute(f"SELECT COALESCE(MAX(seq), 0) FROM {table}").fetchone()
    return int(row[0] or 0) + 1


def get_meta_status(conn: sqlite3.Connection) -> tuple[bool, int]:
    rows = dict(conn.execute("SELECT key, value FROM meta WHERE key IN ('initialized', 'revision')").fetchall())
    initialized = rows.get("initialized") == "1"
    revision = int(rows.get("revision") or 0)
    return initialized, revision


def bump_revision(conn: sqlite3.Connection, initialized: bool = True) -> int:
    _init, rev = get_meta_status(conn)
    next_rev = rev + 1
    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('revision', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (str(next_rev),),
    )
    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('initialized', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        ("1" if initialized else "0",),
    )
    return next_rev


class IdempotencyMismatchError(Exception):
    """Raised when an idempotency key is reused with different business payload."""


def hash_payload(data) -> str:
    return hashlib.sha256(
        json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ).hexdigest()


def get_idempotent_response(conn: sqlite3.Connection, key: str, endpoint: str, payload_hash: str = ""):
    clean = (key or "").strip()[:128]
    if not clean:
        return None
    row = conn.execute(
        "SELECT status_code, response_json, payload_hash FROM idempotency_keys WHERE key=? AND endpoint=?",
        (clean, endpoint),
    ).fetchone()
    if not row:
        return None
    stored_hash = row["payload_hash"] or ""
    if stored_hash and payload_hash and stored_hash != payload_hash:
        raise IdempotencyMismatchError("idempotency_payload_mismatch")
    if (not stored_hash) and payload_hash:
        raise IdempotencyMismatchError("idempotency_payload_mismatch")
    try:
        return json.loads(row["response_json"]), int(row["status_code"])
    except Exception:
        return None


def save_idempotent_response(
    conn: sqlite3.Connection,
    key: str,
    endpoint: str,
    status_code: int,
    payload: dict,
    payload_hash: str = "",
):
    clean = (key or "").strip()[:128]
    if not clean:
        return
    now_ts = int(time.time())
    conn.execute("DELETE FROM idempotency_keys WHERE created_at < ?", (now_ts - 30 * 86400,))
    conn.execute(
        """
        INSERT INTO idempotency_keys (key, endpoint, status_code, response_json, payload_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(key) DO NOTHING
        """,
        (clean, endpoint, int(status_code), json.dumps(payload, ensure_ascii=False), payload_hash, now_ts),
    )


def clear_business_tables(conn: sqlite3.Connection, keep_standard_templates: bool = True):
    for tbl in (
        "idempotency_keys",
        "stock_move_sites",
        "stock_move_lines",
        "stock_moves",
        "skus",
        "equipment_replacements",
        "parts",
        "plans",
        "tickets",
        "construction_stage_entries",
        "construction_jobs",
        "site_equipment",
        "sites",
        "inspection_templates",
    ):
        conn.execute(f"DELETE FROM {tbl}")
    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('workspace_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (secrets.token_hex(12),),
    )
    if keep_standard_templates:
        total = len(STANDARD_TEMPLATES)
        for idx, tpl in enumerate(STANDARD_TEMPLATES):
            conn.execute(
                "INSERT INTO inspection_templates (id, seq, name, type, items_json) VALUES (?, ?, ?, ?, ?)",
                (
                    tpl["id"],
                    total - idx,
                    tpl["name"],
                    tpl["type"],
                    json.dumps(tpl["items"], ensure_ascii=False),
                ),
            )


def import_workspace_dict(conn: sqlite3.Connection, db_obj: dict):
    clear_business_tables(conn, keep_standard_templates=False)

    templates = db_obj.get("templates") or []
    t_len = len(templates)
    for idx, tpl in enumerate(templates):
        conn.execute(
            "INSERT INTO inspection_templates (id, seq, name, type, items_json) VALUES (?, ?, ?, ?, ?)",
            (
                str(tpl["id"]),
                t_len - idx,
                str(tpl.get("name") or ""),
                str(tpl.get("type") or "定期巡检"),
                json.dumps(tpl.get("items") or [], ensure_ascii=False),
            ),
        )

    sites = db_obj.get("sites") or []
    s_len = len(sites)
    seen_serials: set[str] = set()
    for idx, s in enumerate(sites):
        svc = s.get("service") or {}
        conn.execute(
            """
            INSERT INTO sites (
                id, seq, name, region, type, capacity, lat, lng, owner, access, state,
                date, contact, phone, address, service_start, service_end, service_source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(s["id"]),
                s_len - idx,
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
            serial = str(eq.get("serial") or "").strip()
            if not serial or serial.lower() in seen_serials:
                continue
            seen_serials.add(serial.lower())
            conn.execute(
                "INSERT INTO site_equipment (site_id, idx, model, serial, warranty) VALUES (?, ?, ?, ?, ?)",
                (str(s["id"]), eq_idx, str(eq.get("model") or ""), serial, str(eq.get("warranty") or "")),
            )

    jobs = db_obj.get("construction") or []
    j_len = len(jobs)
    for idx, job in enumerate(jobs):
        survey = job.get("survey") or {}
        handoff = job.get("handoff") or {}
        site_id = str(job["siteId"])
        conn.execute(
            """
            INSERT INTO construction_jobs (
                site_id, seq, stage, team, install_date, kit_id,
                survey_meter, survey_date, survey_notes, survey_docs_json, survey_doc_photos_json,
                handoff_date, handoff_owner, surveyor_username
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                site_id,
                j_len - idx,
                int(job.get("stage") or 0),
                str(job.get("team") or ""),
                str(job.get("installDate") or ""),
                str(job.get("kitId") or "house-6"),
                str(survey.get("meter") or ""),
                str(survey.get("date") or ""),
                str(survey.get("notes") or ""),
                json.dumps(survey.get("docs") or {}, ensure_ascii=False),
                json.dumps(survey.get("docPhotos") or {}, ensure_ascii=False),
                str(handoff.get("date") or ""),
                str(handoff.get("owner") or ""),
                str(job.get("surveyor") or ""),
            ),
        )
        for entry in job.get("entries") or []:
            conn.execute(
                """
                INSERT INTO construction_stage_entries (
                    site_id, stage, date, author, notes, photos_json,
                    evidence_json, evidence_photos_json, sample, updated, version
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    site_id,
                    int(entry.get("stage") or 0),
                    str(entry.get("date") or ""),
                    str(entry.get("author") or ""),
                    str(entry.get("notes") or ""),
                    json.dumps(entry.get("photos") or [], ensure_ascii=False),
                    json.dumps(entry.get("evidence") or [], ensure_ascii=False),
                    json.dumps(entry.get("evidencePhotos") or {}, ensure_ascii=False),
                    1 if entry.get("sample") else 0,
                    str(entry.get("updated") or ""),
                    max(1, int(entry.get("version") or 1)),
                ),
            )

    tickets = db_obj.get("tickets") or []
    tk_len = len(tickets)
    for idx, tk in enumerate(tickets):
        results = tk.get("results")
        tk_uid = str(tk.get("uid") or "").strip() or secrets.token_hex(12)
        conn.execute(
            """
            INSERT INTO tickets (
                id, uid, seq, site_id, title, type, priority, status, resume_status,
                owner, due, description, created, source, checks_json, results_json,
                photos_json, review, log_json, notes, completed, parent, plan_id,
                occurrence, followup_needed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(tk["id"]),
                tk_uid,
                tk_len - idx,
                str(tk["siteId"]),
                str(tk.get("title") or ""),
                str(tk.get("type") or "故障维修"),
                str(tk.get("priority") or "普通"),
                str(tk.get("status") or "new"),
                str(tk.get("resumeStatus") or ""),
                str(tk.get("owner") or ""),
                str(tk.get("due") or ""),
                str(tk.get("description") or ""),
                str(tk.get("created") or ""),
                str(tk.get("source") or "人工登记"),
                json.dumps(tk.get("checks") or [], ensure_ascii=False),
                json.dumps(results, ensure_ascii=False) if isinstance(results, list) else None,
                json.dumps(tk.get("photos") or [], ensure_ascii=False),
                1 if tk.get("review") else 0,
                json.dumps(tk.get("log") or [], ensure_ascii=False),
                str(tk.get("notes") or ""),
                str(tk.get("completed") or ""),
                str(tk.get("parent") or ""),
                str(tk.get("planId") or ""),
                str(tk.get("occurrence") or ""),
                1 if tk.get("followupNeeded") else 0,
            ),
        )

    plans = db_obj.get("plans") or []
    p_len = len(plans)
    for idx, pl in enumerate(plans):
        conn.execute(
            """
            INSERT INTO plans (
                id, seq, site_id, name, cycle, mode, date, owner, template, active, linked
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(pl["id"]),
                p_len - idx,
                str(pl["siteId"]),
                str(pl.get("name") or ""),
                int(pl.get("cycle") or 90),
                str(pl.get("mode") or "固定周期"),
                str(pl.get("date") or ""),
                str(pl.get("owner") or ""),
                str(pl.get("template") or "TP-01"),
                1 if pl.get("active", True) else 0,
                pl.get("linked"),
            ),
        )

    parts = db_obj.get("parts") or []
    pt_len = len(parts)
    for idx, pt in enumerate(parts):
        conn.execute(
            """
            INSERT INTO parts (id, seq, date, site_id, ticket_id, name, amount, unit, actor, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(pt["id"]),
                pt_len - idx,
                str(pt.get("date") or ""),
                str(pt["siteId"]),
                str(pt.get("ticketId") or ""),
                str(pt.get("name") or ""),
                float(pt.get("amount") or 1),
                str(pt.get("unit") or "个"),
                str(pt.get("actor") or ""),
                str(pt.get("notes") or ""),
            ),
        )

    repls = db_obj.get("replacements") or []
    rp_len = len(repls)
    for idx, rp in enumerate(repls):
        conn.execute(
            """
            INSERT INTO equipment_replacements (
                id, seq, site_id, model, serial, warranty, old_serial, notes, date, ticket_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(rp["id"]),
                rp_len - idx,
                str(rp["siteId"]),
                str(rp.get("model") or ""),
                str(rp.get("serial") or ""),
                str(rp.get("warranty") or ""),
                str(rp.get("oldSerial") or ""),
                str(rp.get("notes") or ""),
                str(rp.get("date") or ""),
                str(rp.get("ticketId") or ""),
            ),
        )

    skus = db_obj.get("skus") or []
    for idx, sku in enumerate(skus):
        conn.execute(
            "INSERT INTO skus (id, seq, model, unit, min_qty) VALUES (?, ?, ?, ?, ?)",
            (str(sku["id"]), idx + 1, str(sku.get("model") or ""), str(sku.get("unit") or ""), int(sku.get("min") or 0)),
        )

    moves = db_obj.get("stockMoves") or []
    m_len = len(moves)
    seen_issued_sites: set[str] = set()
    for idx, mv in enumerate(moves):
        move_id = str(mv["id"])
        mv_type = str(mv.get("type") or "入库")
        conn.execute(
            """
            INSERT INTO stock_moves (id, seq, date, install_date, created_at, type, operator, team, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                move_id,
                m_len - idx,
                str(mv.get("date") or ""),
                str(mv.get("installDate") or ""),
                str(mv.get("createdAt") or ""),
                mv_type,
                str(mv.get("operator") or ""),
                str(mv.get("team") or ""),
                str(mv.get("notes") or ""),
            ),
        )
        for line in mv.get("lines") or []:
            qty = int(line.get("qty") or 0)
            if qty > 0:
                conn.execute(
                    "INSERT INTO stock_move_lines (move_id, sku_id, qty) VALUES (?, ?, ?)",
                    (move_id, str(line["sku"]), qty),
                )
        if mv_type == "出库":
            for sid in mv.get("siteIds") or []:
                sid_str = str(sid)
                if sid_str not in seen_issued_sites:
                    seen_issued_sites.add(sid_str)
                    conn.execute(
                        "INSERT INTO stock_move_sites (move_id, site_id) VALUES (?, ?)",
                        (move_id, sid_str),
                    )


def load_full_workspace(conn: sqlite3.Connection) -> dict:
    equip_by_site: dict[str, list[dict]] = {}
    for erow in conn.execute(
        "SELECT site_id, model, serial, warranty FROM site_equipment ORDER BY site_id ASC, idx ASC, id ASC"
    ).fetchall():
        equip_by_site.setdefault(erow["site_id"], []).append(
            {"model": erow["model"], "serial": erow["serial"], "warranty": erow["warranty"]}
        )

    sites: list[dict] = []
    for s in conn.execute("SELECT * FROM sites ORDER BY seq DESC").fetchall():
        site_obj: dict = {
            "id": s["id"],
            "name": s["name"],
            "region": s["region"],
            "type": s["type"],
            "capacity": int(s["capacity"]) if float(s["capacity"]).is_integer() else float(s["capacity"]),
            "lat": s["lat"],
            "lng": s["lng"],
            "owner": s["owner"],
            "access": s["access"],
            "state": s["state"],
            "date": s["date"],
            "contact": s["contact"],
            "phone": s["phone"],
            "address": s["address"],
            "equipment": equip_by_site.get(s["id"], []),
        }
        if s["service_start"] or s["service_end"]:
            site_obj["service"] = {
                "start": s["service_start"],
                "end": s["service_end"],
                "source": s["service_source"],
            }
        sites.append(site_obj)

    entries_by_site: dict[str, list[dict]] = {}
    for ce in conn.execute("SELECT * FROM construction_stage_entries ORDER BY site_id ASC, stage ASC").fetchall():
        entry_obj: dict = {
            "stage": int(ce["stage"]),
            "date": ce["date"],
            "author": ce["author"],
            "notes": ce["notes"],
            "photos": json.loads(ce["photos_json"] or "[]"),
            "evidence": json.loads(ce["evidence_json"] or "[]"),
            "version": int(ce["version"] or 1),
        }
        ev_photos = json.loads(ce["evidence_photos_json"] or "{}")
        if ev_photos:
            entry_obj["evidencePhotos"] = ev_photos
        if ce["sample"]:
            entry_obj["sample"] = True
        if ce["updated"]:
            entry_obj["updated"] = ce["updated"]
        entries_by_site.setdefault(ce["site_id"], []).append(entry_obj)

    construction: list[dict] = []
    for cj in conn.execute("SELECT * FROM construction_jobs ORDER BY seq DESC").fetchall():
        doc_photos = json.loads(cj["survey_doc_photos_json"] or "{}")
        survey_obj: dict = {
            "meter": cj["survey_meter"],
            "date": cj["survey_date"],
            "notes": cj["survey_notes"],
            "docs": json.loads(cj["survey_docs_json"] or "{}"),
        }
        if doc_photos:
            survey_obj["docPhotos"] = doc_photos
        construction.append(
            {
                "siteId": cj["site_id"],
                "stage": int(cj["stage"]),
                "team": cj["team"],
                "surveyor": cj["surveyor_username"],
                "installDate": cj["install_date"],
                "kitId": cj["kit_id"],
                "survey": survey_obj,
                "entries": entries_by_site.get(cj["site_id"], []),
                "handoff": (
                    {"date": cj["handoff_date"], "owner": cj["handoff_owner"]}
                    if cj["handoff_date"]
                    else None
                ),
            }
        )

    tickets: list[dict] = []
    for tk in conn.execute("SELECT * FROM tickets ORDER BY seq DESC").fetchall():
        tk_obj: dict = {
            "id": tk["id"],
            "uid": tk["uid"],
            "siteId": tk["site_id"],
            "title": tk["title"],
            "type": tk["type"],
            "priority": tk["priority"],
            "status": tk["status"],
            "owner": tk["owner"],
            "due": tk["due"],
            "description": tk["description"],
            "created": tk["created"],
            "source": tk["source"],
            "checks": json.loads(tk["checks_json"] or "[]"),
            "review": bool(tk["review"]),
            "log": json.loads(tk["log_json"] or "[]"),
            "notes": tk["notes"],
            "completed": tk["completed"],
        }
        if tk["resume_status"]:
            tk_obj["resumeStatus"] = tk["resume_status"]
        if tk["results_json"] is not None:
            tk_obj["results"] = json.loads(tk["results_json"])
        photos = json.loads(tk["photos_json"] or "[]")
        if photos:
            tk_obj["photos"] = photos
        if tk["parent"]:
            tk_obj["parent"] = tk["parent"]
        if tk["plan_id"]:
            tk_obj["planId"] = tk["plan_id"]
        if tk["occurrence"]:
            tk_obj["occurrence"] = tk["occurrence"]
        if tk["followup_needed"]:
            tk_obj["followupNeeded"] = True
        tickets.append(tk_obj)

    plans: list[dict] = []
    for pl in conn.execute("SELECT * FROM plans ORDER BY seq DESC").fetchall():
        pl_obj: dict = {
            "id": pl["id"],
            "siteId": pl["site_id"],
            "name": pl["name"],
            "cycle": int(pl["cycle"]),
            "mode": pl["mode"],
            "date": pl["date"],
            "owner": pl["owner"],
            "template": pl["template"],
            "active": bool(pl["active"]),
        }
        if pl["linked"] is not None:
            pl_obj["linked"] = int(pl["linked"])
        plans.append(pl_obj)

    templates = [
        {
            "id": tp["id"],
            "name": tp["name"],
            "type": tp["type"],
            "items": json.loads(tp["items_json"] or "[]"),
        }
        for tp in conn.execute("SELECT * FROM inspection_templates ORDER BY seq DESC").fetchall()
    ]

    parts = [
        {
            "id": pt["id"],
            "date": pt["date"],
            "siteId": pt["site_id"],
            "ticketId": pt["ticket_id"],
            "name": pt["name"],
            "amount": int(pt["amount"]) if float(pt["amount"]).is_integer() else float(pt["amount"]),
            "unit": pt["unit"],
            "actor": pt["actor"],
            "notes": pt["notes"],
        }
        for pt in conn.execute("SELECT * FROM parts ORDER BY seq DESC").fetchall()
    ]

    replacements = [
        {
            "id": rp["id"],
            "siteId": rp["site_id"],
            "model": rp["model"],
            "serial": rp["serial"],
            "warranty": rp["warranty"],
            "oldSerial": rp["old_serial"],
            "notes": rp["notes"],
            "date": rp["date"],
            "ticketId": rp["ticket_id"],
        }
        for rp in conn.execute("SELECT * FROM equipment_replacements ORDER BY seq DESC").fetchall()
    ]

    skus = [
        {
            "id": sku["id"],
            "model": sku["model"],
            "unit": sku["unit"],
            "min": int(sku["min_qty"]),
        }
        for sku in conn.execute("SELECT * FROM skus ORDER BY seq ASC").fetchall()
    ]

    lines_by_move: dict[str, list[dict]] = {}
    for line in conn.execute("SELECT move_id, sku_id, qty FROM stock_move_lines ORDER BY id ASC").fetchall():
        lines_by_move.setdefault(line["move_id"], []).append({"sku": line["sku_id"], "qty": int(line["qty"])})

    sites_by_move: dict[str, list[str]] = {}
    for ms in conn.execute("SELECT move_id, site_id FROM stock_move_sites ORDER BY site_id ASC").fetchall():
        sites_by_move.setdefault(ms["move_id"], []).append(ms["site_id"])

    stock_moves: list[dict] = []
    for mv in conn.execute("SELECT * FROM stock_moves ORDER BY seq DESC").fetchall():
        mv_obj: dict = {
            "id": mv["id"],
            "date": mv["date"],
            "type": mv["type"],
            "operator": mv["operator"],
            "lines": lines_by_move.get(mv["id"], []),
            "notes": mv["notes"],
        }
        if mv["install_date"]:
            mv_obj["installDate"] = mv["install_date"]
        if mv["created_at"]:
            mv_obj["createdAt"] = mv["created_at"]
        if mv["team"]:
            mv_obj["team"] = mv["team"]
        site_ids = sites_by_move.get(mv["id"])
        if site_ids:
            mv_obj["siteIds"] = site_ids
        stock_moves.append(mv_obj)

    return {
        "sites": sites,
        "tickets": tickets,
        "plans": plans,
        "templates": templates,
        "parts": parts,
        "replacements": replacements,
        "construction": construction,
        "skus": skus,
        "stockMoves": stock_moves,
        "lifecycleVersion": 2,
    }


def compute_stock_balance(conn: sqlite3.Connection) -> dict[str, int]:
    balance = {row["id"]: 0 for row in conn.execute("SELECT id FROM skus").fetchall()}
    rows = conn.execute(
        """
        SELECT l.sku_id, SUM(CASE WHEN m.type='出库' THEN -l.qty ELSE l.qty END) AS qty
        FROM stock_move_lines l
        JOIN stock_moves m ON m.id = l.move_id
        GROUP BY l.sku_id
        """
    ).fetchall()
    for row in rows:
        balance[row["sku_id"]] = int(row["qty"] or 0)
    return balance


def _create_schema(conn: sqlite3.Connection):
    schema_sql = """
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS users (
            username TEXT PRIMARY KEY,
            password_hash TEXT NOT NULL,
            display_name TEXT NOT NULL DEFAULT '',
            role TEXT NOT NULL DEFAULT 'field',
            team TEXT NOT NULL DEFAULT '',
            active INTEGER NOT NULL DEFAULT 1,
            created_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS logins (
            token_hash TEXT PRIMARY KEY,
            username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
            expires INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ambiguous_legacy_names (
            legacy_name TEXT PRIMARY KEY,
            recorded_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS retired_usernames (
            username TEXT PRIMARY KEY
        );

        CREATE TABLE IF NOT EXISTS photos (
            photo_id TEXT PRIMARY KEY,
            scope TEXT NOT NULL DEFAULT 'field',
            uploaded_by TEXT NOT NULL DEFAULT '',
            bytes INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS photo_access_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            photo_id TEXT NOT NULL,
            username TEXT NOT NULL,
            accessed_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sites (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            name TEXT NOT NULL,
            region TEXT NOT NULL DEFAULT '',
            type TEXT NOT NULL DEFAULT '农户屋顶',
            capacity REAL NOT NULL DEFAULT 0,
            lat REAL,
            lng REAL,
            owner TEXT NOT NULL DEFAULT '',
            access TEXT NOT NULL DEFAULT '',
            state TEXT NOT NULL DEFAULT '在管',
            date TEXT NOT NULL DEFAULT '',
            contact TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            service_start TEXT NOT NULL DEFAULT '',
            service_end TEXT NOT NULL DEFAULT '',
            service_source TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS site_equipment (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
            idx INTEGER NOT NULL,
            model TEXT NOT NULL,
            serial TEXT NOT NULL UNIQUE COLLATE NOCASE,
            warranty TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS construction_jobs (
            site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
            seq INTEGER NOT NULL,
            stage INTEGER NOT NULL DEFAULT 0,
            team TEXT NOT NULL DEFAULT '',
            install_date TEXT NOT NULL DEFAULT '',
            kit_id TEXT NOT NULL DEFAULT 'house-6',
            survey_meter TEXT NOT NULL DEFAULT '',
            survey_date TEXT NOT NULL DEFAULT '',
            survey_notes TEXT NOT NULL DEFAULT '',
            survey_docs_json TEXT NOT NULL DEFAULT '{}',
            survey_doc_photos_json TEXT NOT NULL DEFAULT '{}',
            handoff_date TEXT NOT NULL DEFAULT '',
            handoff_owner TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS construction_stage_entries (
            site_id TEXT NOT NULL REFERENCES construction_jobs(site_id) ON DELETE CASCADE,
            stage INTEGER NOT NULL,
            date TEXT NOT NULL DEFAULT '',
            author TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            photos_json TEXT NOT NULL DEFAULT '[]',
            evidence_json TEXT NOT NULL DEFAULT '[]',
            evidence_photos_json TEXT NOT NULL DEFAULT '{}',
            sample INTEGER NOT NULL DEFAULT 0,
            updated TEXT NOT NULL DEFAULT '',
            version INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY (site_id, stage)
        );

        CREATE TABLE IF NOT EXISTS tickets (
            id TEXT PRIMARY KEY,
            uid TEXT NOT NULL DEFAULT '',
            seq INTEGER NOT NULL,
            site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT '故障维修',
            priority TEXT NOT NULL DEFAULT '普通',
            status TEXT NOT NULL DEFAULT 'new',
            resume_status TEXT NOT NULL DEFAULT '',
            owner TEXT NOT NULL DEFAULT '',
            due TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            created TEXT NOT NULL DEFAULT '',
            source TEXT NOT NULL DEFAULT '人工登记',
            checks_json TEXT NOT NULL DEFAULT '[]',
            results_json TEXT,
            photos_json TEXT NOT NULL DEFAULT '[]',
            review INTEGER NOT NULL DEFAULT 0,
            log_json TEXT NOT NULL DEFAULT '[]',
            notes TEXT NOT NULL DEFAULT '',
            completed TEXT NOT NULL DEFAULT '',
            parent TEXT NOT NULL DEFAULT '',
            plan_id TEXT NOT NULL DEFAULT '',
            occurrence TEXT NOT NULL DEFAULT '',
            followup_needed INTEGER NOT NULL DEFAULT 0
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_plan_occ
            ON tickets(plan_id, occurrence)
            WHERE plan_id != '' AND occurrence != '';

        CREATE TABLE IF NOT EXISTS plans (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            cycle INTEGER NOT NULL DEFAULT 90,
            mode TEXT NOT NULL DEFAULT '固定周期',
            date TEXT NOT NULL DEFAULT '',
            owner TEXT NOT NULL DEFAULT '',
            template TEXT NOT NULL DEFAULT 'TP-01',
            active INTEGER NOT NULL DEFAULT 1,
            linked INTEGER
        );

        CREATE TABLE IF NOT EXISTS inspection_templates (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            name TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT '定期巡检',
            items_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE IF NOT EXISTS parts (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            date TEXT NOT NULL DEFAULT '',
            site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
            ticket_id TEXT NOT NULL DEFAULT '',
            name TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 1,
            unit TEXT NOT NULL DEFAULT '个',
            actor TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS equipment_replacements (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
            model TEXT NOT NULL,
            serial TEXT NOT NULL,
            warranty TEXT NOT NULL DEFAULT '',
            old_serial TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            date TEXT NOT NULL DEFAULT '',
            ticket_id TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS skus (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            model TEXT NOT NULL,
            unit TEXT NOT NULL,
            min_qty INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS stock_moves (
            id TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            date TEXT NOT NULL,
            install_date TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT '',
            type TEXT NOT NULL CHECK (type IN ('期初', '入库', '出库')),
            operator TEXT NOT NULL DEFAULT '',
            team TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS stock_move_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            move_id TEXT NOT NULL REFERENCES stock_moves(id) ON DELETE CASCADE,
            sku_id TEXT NOT NULL REFERENCES skus(id),
            qty INTEGER NOT NULL CHECK (qty > 0)
        );

        CREATE TABLE IF NOT EXISTS stock_move_sites (
            move_id TEXT NOT NULL REFERENCES stock_moves(id) ON DELETE CASCADE,
            site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
            PRIMARY KEY (move_id, site_id)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_issued_site_unique
            ON stock_move_sites(site_id);

        CREATE TABLE IF NOT EXISTS idempotency_keys (
            key TEXT PRIMARY KEY,
            endpoint TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            response_json TEXT NOT NULL,
            payload_hash TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL
        );
        """
    for stmt in schema_sql.split(";"):
        stmt_clean = stmt.strip()
        if stmt_clean:
            conn.execute(stmt_clean)


def _migrate_legacy_databases_if_needed(conn: sqlite3.Connection, now_ts: int):
    meta_rows = dict(conn.execute("SELECT key, value FROM meta").fetchall())
    has_initialized_key = "initialized" in meta_rows

    if not conn.execute("SELECT 1 FROM users LIMIT 1").fetchone() and LEGACY_ACCOUNTS_DB.exists():
        with closing(sqlite3.connect(LEGACY_ACCOUNTS_DB, timeout=10)) as ldb:
            ldb.row_factory = sqlite3.Row
            tables = {r["name"] for r in ldb.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            if "users" in tables:
                for u in ldb.execute(
                    "SELECT username, password_hash, display_name, role, team, active, created_at FROM users"
                ).fetchall():
                    conn.execute(
                        "INSERT OR IGNORE INTO users (username, password_hash, display_name, role, team, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (
                            u["username"],
                            u["password_hash"],
                            u["display_name"],
                            u["role"],
                            u["team"],
                            u["active"],
                            u["created_at"],
                        ),
                    )
            if "logins" in tables:
                for lg in ldb.execute("SELECT token_hash, username, expires FROM logins").fetchall():
                    conn.execute(
                        "INSERT OR IGNORE INTO logins (token_hash, username, expires) VALUES (?, ?, ?)",
                        (lg["token_hash"], lg["username"], lg["expires"]),
                    )
            if "ambiguous_legacy_names" in tables:
                for am in ldb.execute("SELECT legacy_name, recorded_at FROM ambiguous_legacy_names").fetchall():
                    conn.execute(
                        "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                        (am["legacy_name"], am["recorded_at"]),
                    )

    if not has_initialized_key:
        init_val = "0"
        rev_val = 0
        if LEGACY_STATE_DB.exists():
            with closing(sqlite3.connect(LEGACY_STATE_DB, timeout=10)) as sdb:
                sdb.row_factory = sqlite3.Row
                tables = {
                    r["name"] for r in sdb.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                }
                if "photos" in tables:
                    for ph in sdb.execute(
                        "SELECT photo_id, scope, uploaded_by, bytes, created_at FROM photos"
                    ).fetchall():
                        conn.execute(
                            "INSERT OR IGNORE INTO photos (photo_id, scope, uploaded_by, bytes, created_at) VALUES (?, ?, ?, ?, ?)",
                            (ph["photo_id"], ph["scope"], ph["uploaded_by"], ph["bytes"], ph["created_at"]),
                        )
                if "photo_access_log" in tables:
                    for al in sdb.execute(
                        "SELECT photo_id, username, accessed_at FROM photo_access_log"
                    ).fetchall():
                        conn.execute(
                            "INSERT INTO photo_access_log (photo_id, username, accessed_at) VALUES (?, ?, ?)",
                            (al["photo_id"], al["username"], al["accessed_at"]),
                        )
                if "workspace_state" in tables:
                    ws = sdb.execute("SELECT version, payload FROM workspace_state WHERE id=1").fetchone()
                    if ws:
                        rev_val = int(ws["version"] or 0)
                        if ws["payload"]:
                            ws_obj = json.loads(ws["payload"])
                            import_workspace_dict(conn, ws_obj)
                            promote_id_doc_photos(conn, _extract_id_doc_pids_from_workspace(ws_obj))
                            init_val = "1"
                            rev_val = max(1, rev_val)
        conn.execute(
            "INSERT OR IGNORE INTO meta (key, value) VALUES ('initialized', ?)",
            (init_val,),
        )
        conn.execute(
            "INSERT OR IGNORE INTO meta (key, value) VALUES ('revision', ?)",
            (str(rev_val),),
        )


def _ensure_schema_upgrades(conn: sqlite3.Connection, now_ts: int):
    job_cols = {r["name"] for r in conn.execute("PRAGMA table_info(construction_jobs)")}
    if "surveyor_username" not in job_cols:
        conn.execute("ALTER TABLE construction_jobs ADD COLUMN surveyor_username TEXT NOT NULL DEFAULT ''")
    tk_cols = {r["name"] for r in conn.execute("PRAGMA table_info(tickets)").fetchall()}
    if "uid" not in tk_cols:
        conn.execute("ALTER TABLE tickets ADD COLUMN uid TEXT NOT NULL DEFAULT ''")
    st_cols = {r["name"] for r in conn.execute("PRAGMA table_info(construction_stage_entries)").fetchall()}
    if "version" not in st_cols:
        conn.execute("ALTER TABLE construction_stage_entries ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
    id_cols = {r["name"] for r in conn.execute("PRAGMA table_info(idempotency_keys)").fetchall()}
    if "payload_hash" not in id_cols:
        conn.execute("ALTER TABLE idempotency_keys ADD COLUMN payload_hash TEXT NOT NULL DEFAULT ''")
    conn.execute(
        "INSERT OR IGNORE INTO meta (key, value) VALUES ('workspace_id', ?)",
        (secrets.token_hex(12),),
    )


def init_db():
    now_ts = int(time.time())
    with closing(connect()) as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            _create_schema(conn)
            _ensure_schema_upgrades(conn, now_ts)
            _migrate_legacy_databases_if_needed(conn, now_ts)

            for r in conn.execute("SELECT id FROM tickets WHERE uid=''").fetchall():
                conn.execute("UPDATE tickets SET uid=? WHERE id=?", (secrets.token_hex(12), r["id"]))

            # Promote any existing misclassified idCopy/householdCopy photo references
            id_doc_pids: set[str] = set()
            for row in conn.execute(
                "SELECT survey_doc_photos_json FROM construction_jobs WHERE survey_doc_photos_json!='{}'"
            ).fetchall():
                try:
                    doc_map = json.loads(row["survey_doc_photos_json"] or "{}")
                    for k in ("idCopy", "householdCopy"):
                        id_doc_pids.update(_extract_photo_ids_from_value(doc_map.get(k)))
                except Exception:
                    pass
            promote_id_doc_photos(conn, id_doc_pids)

            # Rescue safety check if admin accounts are missing
            admin_count = conn.execute(
                "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1"
            ).fetchone()[0]
            total_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if total_count > 0 and admin_count == 0:
                conn.execute(
                    """
                    UPDATE users
                    SET role='admin',
                        active=1,
                        display_name=CASE WHEN display_name='' THEN username ELSE display_name END,
                        created_at=CASE WHEN created_at=0 THEN ? ELSE created_at END
                    """,
                    (now_ts,),
                )
            dup_rows = conn.execute(
                """
                SELECT CASE WHEN TRIM(display_name)='' THEN username ELSE TRIM(display_name) END AS eff_name
                FROM users
                GROUP BY eff_name
                HAVING COUNT(*) > 1
                """
            ).fetchall()
            for dr in dup_rows:
                conn.execute(
                    "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                    (dr["eff_name"], now_ts),
                )
            coll_rows = conn.execute(
                """
                SELECT DISTINCT TRIM(u1.display_name) AS eff_name
                FROM users u1
                JOIN users u2 ON LOWER(u2.username) = LOWER(TRIM(u1.display_name)) AND u1.username != u2.username
                WHERE TRIM(u1.display_name) != ''
                """
            ).fetchall()
            for cr in coll_rows:
                conn.execute(
                    "INSERT OR IGNORE INTO ambiguous_legacy_names (legacy_name, recorded_at) VALUES (?, ?)",
                    (cr["eff_name"], now_ts),
                )
            conn.execute("COMMIT")
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
