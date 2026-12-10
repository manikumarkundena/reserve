"""Reservé — Restaurant Reservation & Dining Intelligence Platform.

Flask backend serving the operational hospitality UI, SQL Lab, MongoDB Lab,
Database Design Studio metadata, and live database endpoints.
"""
from __future__ import annotations

import os
import time
from datetime import date, datetime, time as dt_time, timedelta
from decimal import Decimal
from pathlib import Path

from bson import ObjectId
from bson.json_util import dumps
from flask import Flask, jsonify, redirect, render_template, request
import mysql.connector as mysql
from pymongo import MongoClient

from queries import ALL_RELATIONS, SQL_CATALOG, TABLES, VIEWS
from sql.migrate import migrate_schema, seed_demo_data

BASE = Path(__file__).parent


def load_env_file() -> None:
    """Load key=value pairs from .env if present without overwriting OS env."""
    env_path = BASE / ".env"
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


load_env_file()

app = Flask(__name__)


def json_safe(val):
    """Convert MySQL/Python types to JSON-serializable values."""
    if isinstance(val, (datetime, date)):
        return val.isoformat(sep=" ") if isinstance(val, datetime) else val.isoformat()
    if isinstance(val, dt_time):
        return str(val)
    if isinstance(val, timedelta):
        return str(val)
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (bytes, bytearray)):
        return val.decode("utf-8", errors="replace")
    return val


def sanitize_rows(rows: list[dict]) -> list[dict]:
    return [{k: json_safe(v) for k, v in row.items()} for row in rows]


def mysql_config() -> dict:
    user = os.getenv("MYSQL_USER", "").strip()
    password = os.getenv("MYSQL_PASSWORD", "")
    if not user or user == "your_mysql_user":
        raise RuntimeError(
            "MySQL credentials are not configured. Copy .env.example to .env and set MYSQL_USER and MYSQL_PASSWORD."
        )
    return {
        "host": os.getenv("MYSQL_HOST", "localhost").strip() or "localhost",
        "port": int(os.getenv("MYSQL_PORT", "3306")),
        "user": user,
        "password": password,
        "database": os.getenv("MYSQL_DATABASE", "tableledger").strip() or "tableledger",
        "connection_timeout": 5,
    }


_MIGRATED = False


def connect():
    global _MIGRATED
    conn = mysql.connect(**mysql_config())
    if not _MIGRATED:
        try:
            migrate_schema(conn, mysql_config()["database"])
            _MIGRATED = True
        except Exception:
            conn.rollback()
    return conn


def read_query(cur, sql: str, args: tuple = ()) -> dict:
    t0 = time.perf_counter()
    cur.execute(sql, args)
    rows = sanitize_rows(cur.fetchall())
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "columns": list(cur.column_names),
        "rows": rows,
        "row_count": len(rows),
        "elapsed_ms": elapsed_ms,
    }


def get_mongo_db():
    url = os.getenv("MONGO_URL", "mongodb://localhost:27017").strip() or "mongodb://localhost:27017"
    db_name = os.getenv("MONGO_DB", "reserve").strip() or "reserve"
    client = MongoClient(url, serverSelectionTimeoutMS=3000)
    return client, client[db_name]


@app.get("/")
def landing():
    return render_template("welcome.html")


@app.get("/app")
def workspace():
    return render_template("index.html", catalog=SQL_CATALOG, tables=TABLES, views=VIEWS)


@app.get("/welcome")
def welcome_redirect():
    return redirect("/", code=302)


@app.get("/api/health")
def health():
    """Independent health check for MySQL and MongoDB without exposing credentials."""
    status = {
        "app": "Reservé",
        "mysql": {"connected": False, "database": os.getenv("MYSQL_DATABASE", "tableledger")},
        "mongodb": {"connected": False, "database": os.getenv("MONGO_DB", "reserve")},
    }
    try:
        db = connect()
        cur = db.cursor()
        db_name = mysql_config()["database"]
        cur.execute("SHOW TABLES")
        tbls = [r[0] for r in cur.fetchall()]
        cur.execute(
            "SELECT COUNT(*) FROM INFORMATION_SCHEMA.VIEWS WHERE TABLE_SCHEMA=%s", (db_name,)
        )
        views_count = cur.fetchone()[0]
        cur.execute(
            "SELECT COUNT(*) FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA=%s", (db_name,)
        )
        triggers_count = cur.fetchone()[0]
        cur.execute(
            "SELECT COUNT(*) FROM INFORMATION_SCHEMA.ROUTINES WHERE ROUTINE_SCHEMA=%s AND ROUTINE_TYPE='PROCEDURE'",
            (db_name,),
        )
        procs_count = cur.fetchone()[0]
        cur.execute("SHOW VARIABLES LIKE %s", ("log_bin_trust_function_creators",))
        lbt_row = cur.fetchone()
        lbt_on = bool(lbt_row and str(lbt_row[1]).upper() in ("ON", "1", "TRUE"))
        cur.close()
        db.close()
        status["mysql"].update(
            {
                "connected": True,
                "tables_and_views": len(tbls),
                "views": views_count,
                "triggers": triggers_count,
                "procedures": procs_count,
                "log_bin_trust_function_creators": lbt_on,
            }
        )
        if triggers_count < 4 and not lbt_on:
            status["mysql"]["warning"] = (
                "MySQL triggers require admin to run: SET GLOBAL log_bin_trust_function_creators = 1; "
                "and execute sql/enable_triggers.sql"
            )
    except Exception as exc:
        status["mysql"]["error"] = str(exc)

    try:
        client, mdb = get_mongo_db()
        info = client.server_info()
        cols = mdb.list_collection_names()
        client.close()
        status["mongodb"].update(
            {"connected": True, "version": info.get("version"), "collections": cols}
        )
    except Exception as exc:
        status["mongodb"]["error"] = str(exc)

    return jsonify(status)


@app.post("/api/migrate")
def run_migrate():
    """Run idempotent schema migration and optional demo seeding."""
    db = None
    try:
        body = request.get_json(silent=True) or {}
        db = connect()
        db_name = mysql_config()["database"]
        actions = migrate_schema(db, db_name)
        seeded = seed_demo_data(db) if body.get("seed", False) else {}
        return jsonify({"message": "Migration completed", "actions": actions, "seeded": seeded})
    except Exception as exc:
        if db:
            db.rollback()
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.get("/api/overview")
def overview():
    """Live overview dashboard backed by actual MySQL queries."""
    db = None
    try:
        db = connect()
        cur = db.cursor(dictionary=True)
        rid = request.args.get("restaurant_id", "").strip()
        target_date = request.args.get("date", "").strip() or date.today().isoformat()

        rest_filter = " AND r.restaurant_id = %s" if rid.isdigit() else ""
        t_rest_filter = " AND restaurant_id = %s" if rid.isdigit() else ""
        params_date = (target_date, int(rid)) if rid.isdigit() else (target_date,)
        params_rid = (int(rid),) if rid.isdigit() else ()

        metrics_sql = f"""
            SELECT
                (SELECT COUNT(*) FROM Reservation r WHERE DATE(r.start_time) = %s {rest_filter}) AS today_reservations,
                (SELECT COUNT(*) FROM Reservation r WHERE r.status = 'Confirmed' {rest_filter}) AS confirmed_reservations,
                (SELECT COALESCE(SUM(r.party_size), 0) FROM Reservation r WHERE r.status IN ('Confirmed','Seated') AND DATE(r.start_time) = %s {rest_filter}) AS guests_expected,
                (SELECT COUNT(*) FROM DiningTable WHERE status = 'Active' {t_rest_filter}) AS active_tables,
                (SELECT COUNT(*) FROM Customer) AS total_customers,
                (SELECT COALESCE(SUM(p.amount), 0) FROM Payment p JOIN Reservation r ON r.id = p.reservation_id WHERE p.payment_status = 'Paid' {rest_filter}) AS recorded_revenue
        """
        m_params = list(params_date)
        m_params.extend(params_rid)
        m_params.extend(params_date)
        m_params.extend(params_rid)
        m_params.extend(params_rid)

        metrics = read_query(cur, metrics_sql, tuple(m_params))["rows"][0]

        # Occupancy for selected date's peak evening window (19:00-20:30)
        occ_sql = f"""
            SELECT COUNT(DISTINCT a.table_id) AS busy_tables
            FROM TableAssignment a
            JOIN Reservation r ON r.id = a.reservation_id
            WHERE r.status IN ('Confirmed', 'Seated')
              AND r.start_time < TIMESTAMP(%s, '20:30:00')
              AND r.end_time > TIMESTAMP(%s, '19:00:00')
              {rest_filter}
        """
        occ_params = (target_date, target_date, int(rid)) if rid.isdigit() else (target_date, target_date)
        busy_tables = read_query(cur, occ_sql, occ_params)["rows"][0]["busy_tables"] or 0
        active_tables = metrics["active_tables"] or 0
        metrics["available_tables_peak"] = max(0, active_tables - busy_tables)
        metrics["occupancy_rate_pct"] = round((busy_tables / active_tables) * 100, 1) if active_tables else 0.0

        restaurants = read_query(cur, "SELECT * FROM RestaurantCounts ORDER BY bookings DESC")["rows"]
        bookings_sql = (
            "SELECT * FROM BookingDetails "
            + ("WHERE restaurant_id = %s " if rid.isdigit() else "")
            + "ORDER BY start_time DESC LIMIT 30"
        )
        bookings = read_query(cur, bookings_sql, params_rid)["rows"]
        audit = read_query(
            cur,
            "SELECT ra.*, r.customer_id, c.name AS customer "
            "FROM ReservationAudit ra "
            "JOIN Reservation r ON r.id = ra.reservation_id "
            "JOIN Customer c ON c.id = r.customer_id "
            "ORDER BY ra.changed_at DESC LIMIT 12",
        )["rows"]

        trends = read_query(
            cur,
            "SELECT DATE(start_time) AS booking_date, COUNT(*) AS bookings, "
            "SUM(party_size) AS guests "
            "FROM Reservation "
            "GROUP BY DATE(start_time) ORDER BY booking_date ASC LIMIT 14",
        )["rows"]

        return jsonify(
            {
                "counts": metrics,
                "restaurants": restaurants,
                "bookings": bookings,
                "audit": audit,
                "trends": trends,
                "date": target_date,
                "sql_map": {
                    "metrics": metrics_sql.strip(),
                    "restaurants": "SELECT * FROM RestaurantCounts ORDER BY bookings DESC",
                    "bookings": bookings_sql.strip(),
                    "occupancy": occ_sql.strip(),
                },
            }
        )
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.get("/api/floor")
def floor():
    """Interactive dining floor availability for a requested time interval."""
    db = None
    try:
        rid = int(request.args["restaurant"])
        start = request.args["start"]
        end = request.args["end"]
        min_cap = int(request.args.get("capacity", 1) or 1)
        status_filter = request.args.get("status", "All")
        if end <= start:
            return jsonify({"error": "Departure time must be after arrival time"}), 400

        db = connect()
        cur = db.cursor(dictionary=True)
        sql = """
            SELECT t.*,
                   CASE
                     WHEN t.status = 'Maintenance' THEN 'Maintenance'
                     WHEN EXISTS (
                       SELECT 1 FROM TableAssignment a
                       JOIN Reservation r ON r.id = a.reservation_id
                       WHERE a.table_id = t.id
                         AND r.status = 'Seated'
                         AND r.start_time < %s AND r.end_time > %s
                     ) THEN 'Occupied'
                     WHEN EXISTS (
                       SELECT 1 FROM TableAssignment a
                       JOIN Reservation r ON r.id = a.reservation_id
                       WHERE a.table_id = t.id
                         AND r.status = 'Confirmed'
                         AND r.start_time < %s AND r.end_time > %s
                     ) THEN 'Reserved'
                     ELSE 'Available'
                   END AS availability,
                   (
                     SELECT r.id FROM TableAssignment a
                     JOIN Reservation r ON r.id = a.reservation_id
                     WHERE a.table_id = t.id
                       AND r.status IN ('Confirmed','Seated')
                       AND r.start_time < %s AND r.end_time > %s
                     ORDER BY r.start_time ASC LIMIT 1
                   ) AS active_reservation_id,
                   (
                     SELECT c.name FROM TableAssignment a
                     JOIN Reservation r ON r.id = a.reservation_id
                     JOIN Customer c ON c.id = r.customer_id
                     WHERE a.table_id = t.id
                       AND r.status IN ('Confirmed','Seated')
                       AND r.start_time < %s AND r.end_time > %s
                     ORDER BY r.start_time ASC LIMIT 1
                   ) AS guest_name,
                   (
                     SELECT CONCAT(DATE_FORMAT(r.start_time, '%H:%i'), ' - ', DATE_FORMAT(r.end_time, '%H:%i'), ' (', r.party_size, ' guests)')
                     FROM TableAssignment a
                     JOIN Reservation r ON r.id = a.reservation_id
                     WHERE a.table_id = t.id
                       AND r.status IN ('Confirmed','Seated')
                       AND r.start_time < %s AND r.end_time > %s
                     ORDER BY r.start_time ASC LIMIT 1
                   ) AS slot_summary
            FROM DiningTable t
            WHERE t.restaurant_id = %s
              AND t.capacity >= %s
            ORDER BY t.table_number ASC
        """
        params = (end, start, end, start, end, start, end, start, end, start, rid, min_cap)
        res = read_query(cur, sql, params)
        rows = res["rows"]
        if status_filter != "All":
            rows = [r for r in rows if r["availability"] == status_filter]
        return jsonify(
            {
                "rows": rows,
                "columns": res["columns"],
                "sql": sql.strip(),
                "params": {"restaurant_id": rid, "start": start, "end": end, "min_capacity": min_cap},
            }
        )
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.get("/api/available-tables")
def available_tables():
    """Return eligible active tables for a reservation or requested interval."""
    db = None
    try:
        rid = int(request.args["restaurant"])
        start = request.args["start"]
        end = request.args["end"]
        party = int(request.args.get("party", 1))
        if end <= start:
            return jsonify({"error": "End time must follow start time"}), 400

        db = connect()
        cur = db.cursor(dictionary=True)
        sql = """
            SELECT t.id, t.table_number, t.capacity, t.shape
            FROM DiningTable t
            WHERE t.restaurant_id = %s
              AND t.status = 'Active'
              AND t.capacity >= %s
              AND NOT EXISTS (
                  SELECT 1 FROM TableAssignment a
                  JOIN Reservation r ON r.id = a.reservation_id
                  WHERE a.table_id = t.id
                    AND r.status IN ('Confirmed', 'Seated')
                    AND r.start_time < %s
                    AND r.end_time > %s
              )
            ORDER BY t.capacity ASC, t.table_number ASC
        """
        res = read_query(cur, sql, (rid, party, end, start))
        return jsonify({**res, "sql": sql.strip()})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.get("/api/records")
def records():
    """Safe allowlisted relation browser with search, sort, and pagination."""
    db = None
    try:
        table = request.args.get("table", "Restaurant")
        if table not in ALL_RELATIONS:
            return jsonify({"error": f"Unknown or disallowed relation: {table}"}), 400

        search = request.args.get("search", "").strip()
        sort_col = request.args.get("sort", "").strip()
        sort_dir = "DESC" if request.args.get("dir", "ASC").upper() == "DESC" else "ASC"
        page = max(1, int(request.args.get("page", 1)))
        limit = min(200, max(1, int(request.args.get("limit", 50))))
        offset = (page - 1) * limit

        db = connect()
        cur = db.cursor(dictionary=True)
        db_name = mysql_config()["database"]

        cur.execute(
            "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=%s AND TABLE_NAME=%s ORDER BY ORDINAL_POSITION",
            (db_name, table),
        )
        valid_cols = [r["COLUMN_NAME"] for r in cur.fetchall()]
        if not valid_cols:
            return jsonify({"error": f"Relation {table} not found in schema"}), 404

        where_sql = ""
        args: list = []
        if search:
            likes = " OR ".join(f"CAST(`{c}` AS CHAR) LIKE %s" for c in valid_cols)
            where_sql = f" WHERE ({likes})"
            args.extend([f"%{search}%"] * len(valid_cols))

        order_sql = f" ORDER BY `{sort_col}` {sort_dir}" if sort_col in valid_cols else ""
        count_sql = f"SELECT COUNT(*) AS total FROM `{table}`{where_sql}"
        cur.execute(count_sql, tuple(args))
        total = cur.fetchone()["total"]

        data_sql = f"SELECT * FROM `{table}`{where_sql}{order_sql} LIMIT %s OFFSET %s"
        res = read_query(cur, data_sql, tuple(args + [limit, offset]))

        # Fetch key metadata
        cur.execute(
            "SELECT COLUMN_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME "
            "FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE "
            "WHERE TABLE_SCHEMA=%s AND TABLE_NAME=%s",
            (db_name, table),
        )
        keys = sanitize_rows(cur.fetchall())

        return jsonify(
            {
                **res,
                "total": total,
                "page": page,
                "limit": limit,
                "sql": data_sql,
                "keys": keys,
            }
        )
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.get("/api/schema")
def schema_info():
    db = None
    try:
        table = request.args.get("table", "Restaurant")
        if table not in ALL_RELATIONS:
            return jsonify({"error": f"Invalid relation: {table}"}), 400
        db = connect()
        cur = db.cursor(dictionary=True)
        db_name = mysql_config()["database"]
        ddl = read_query(cur, f"SHOW CREATE TABLE `{table}`")
        cols = read_query(
            cur,
            "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA "
            "FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=%s AND TABLE_NAME=%s ORDER BY ORDINAL_POSITION",
            (db_name, table),
        )
        idxs = read_query(
            cur,
            "SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME, INDEX_TYPE "
            "FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=%s AND TABLE_NAME=%s",
            (db_name, table),
        )
        return jsonify({"ddl": ddl["rows"], "columns": cols["rows"], "indexes": idxs["rows"]})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.get("/api/design")
def design():
    """Return live INFORMATION_SCHEMA metadata for ER/Schema diagrams, triggers, procedures, views."""
    db = None
    sql_text = (BASE / "sql/schema.sql").read_text(encoding="utf-8")
    try:
        db = connect()
        cur = db.cursor(dictionary=True)
        db_name = mysql_config()["database"]

        cols = read_query(
            cur,
            "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA "
            "FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=%s AND TABLE_NAME IN ("
            + ",".join(["%s"] * len(TABLES))
            + ") ORDER BY TABLE_NAME, ORDINAL_POSITION",
            (db_name, *TABLES),
        )["rows"]

        fks = read_query(
            cur,
            "SELECT TABLE_NAME, COLUMN_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME "
            "FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE "
            "WHERE TABLE_SCHEMA=%s AND REFERENCED_TABLE_NAME IS NOT NULL",
            (db_name,),
        )["rows"]

        triggers = read_query(
            cur,
            "SELECT TRIGGER_NAME, EVENT_MANIPULATION, EVENT_OBJECT_TABLE, ACTION_TIMING, ACTION_STATEMENT "
            "FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA=%s ORDER BY EVENT_OBJECT_TABLE, ACTION_TIMING",
            (db_name,),
        )["rows"]

        routines = read_query(
            cur,
            "SELECT ROUTINE_NAME, ROUTINE_TYPE, ROUTINE_DEFINITION "
            "FROM INFORMATION_SCHEMA.ROUTINES WHERE ROUTINE_SCHEMA=%s ORDER BY ROUTINE_NAME",
            (db_name,),
        )["rows"]

        views = read_query(
            cur,
            "SELECT TABLE_NAME, VIEW_DEFINITION FROM INFORMATION_SCHEMA.VIEWS WHERE TABLE_SCHEMA=%s ORDER BY TABLE_NAME",
            (db_name,),
        )["rows"]

        indexes = read_query(
            cur,
            "SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, COLUMN_NAME, SEQ_IN_INDEX, INDEX_TYPE "
            "FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=%s ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
            (db_name,),
        )["rows"]

        return jsonify(
            {
                "sql": sql_text,
                "live": True,
                "columns": cols,
                "foreign_keys": fks,
                "triggers": triggers,
                "routines": routines,
                "views": views,
                "indexes": indexes,
            }
        )
    except Exception as exc:
        return jsonify({"sql": sql_text, "live": False, "error": str(exc)})
    finally:
        if db:
            db.close()


@app.get("/api/query")
def run_catalog_query():
    """Execute a read-only query from the SQL_CATALOG."""
    db = None
    try:
        qid = request.args.get("id", "0")
        entry = None
        if qid.isdigit() and 0 <= int(qid) < len(SQL_CATALOG):
            entry = SQL_CATALOG[int(qid)]
        else:
            entry = next((q for q in SQL_CATALOG if q["id"] == qid), None)
        if not entry:
            return jsonify({"error": "Query not found in catalog"}), 404

        db = connect()
        cur = db.cursor(dictionary=True)
        res = read_query(cur, entry["sql"])
        return jsonify({**res, **entry})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.post("/api/write")
def write_operation():
    """Validated operational write endpoints using procedures and parameterized SQL."""
    db = None
    try:
        f = request.get_json(silent=True) or {}
        op = f.get("op", "")
        db = connect()
        cur = db.cursor(dictionary=True)

        if op == "create":
            start = f.get("start", "").replace("T", " ")
            end = f.get("end", "").replace("T", " ")
            party = int(f.get("party", 0))
            if not start or not end or end <= start:
                return jsonify({"error": "Departure time must be strictly after arrival time"}), 400
            if party <= 0 or party > 30:
                return jsonify({"error": "Party size must be between 1 and 30"}), 400
            source = f.get("source", "Online")
            requests_txt = (f.get("special_requests") or "").strip()
            db_name = mysql_config()["database"]
            cur.execute(
                "SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.PARAMETERS WHERE SPECIFIC_SCHEMA=%s AND SPECIFIC_NAME='CreateReservation'",
                (db_name,),
            )
            param_count = cur.fetchone()["cnt"]
            if param_count >= 8:
                args = (
                    int(f["customer"]),
                    int(f["restaurant"]),
                    start,
                    end,
                    party,
                    source,
                    requests_txt,
                    0,
                )
                res_args = cur.callproc("CreateReservation", args)
                new_id = res_args[7]
            else:
                cur.callproc("CreateReservation", (int(f["customer"]), int(f["restaurant"]), start, end, party))
                cur.execute("SELECT LAST_INSERT_ID() AS id")
                new_id = cur.fetchone()["id"]
                cur.execute(
                    "UPDATE Reservation SET booking_source=%s, special_requests=%s WHERE id=%s",
                    (source, requests_txt or None, new_id),
                )
            db.commit()
            return jsonify(
                {
                    "message": f"Reservation #{new_id} created (Pending)",
                    "reservation_id": new_id,
                    "sql": "CALL CreateReservation(%s, %s, %s, %s, %s, %s, %s, @new_id);",
                    "affected": 1,
                }
            )

        if op == "assign":
            rid = int(f["rid"])
            tid = int(f["tid"])
            cur.callproc("AssignTable", (rid, tid))
            db.commit()
            return jsonify(
                {
                    "message": f"Table #{tid} assigned to Reservation #{rid} (Confirmed)",
                    "sql": "CALL AssignTable(%s, %s);",
                    "affected": 1,
                }
            )

        if op == "cancel":
            rid = int(f["rid"])
            cur.callproc("CancelReservation", (rid,))
            db.commit()
            return jsonify(
                {
                    "message": f"Reservation #{rid} cancelled & audit logged",
                    "sql": "CALL CancelReservation(%s);",
                    "affected": 1,
                }
            )

        if op == "complete":
            rid = int(f["rid"])
            cur.callproc("CompleteReservation", (rid,))
            db.commit()
            return jsonify(
                {
                    "message": f"Reservation #{rid} marked Completed",
                    "sql": "CALL CompleteReservation(%s);",
                    "affected": 1,
                }
            )

        if op == "seat":
            rid = int(f["rid"])
            sql = "UPDATE Reservation SET status='Seated' WHERE id=%s AND status='Confirmed'"
            cur.execute(sql, (rid,))
            if cur.rowcount == 0:
                raise ValueError("Only Confirmed reservations can be seated")
            db.commit()
            return jsonify({"message": f"Guests seated for Reservation #{rid}", "sql": sql, "affected": cur.rowcount})

        if op == "noshow":
            rid = int(f["rid"])
            sql = "UPDATE Reservation SET status='No-show' WHERE id=%s AND status IN ('Confirmed','Seated')"
            cur.execute(sql, (rid,))
            if cur.rowcount == 0:
                raise ValueError("Only Confirmed or Seated reservations can be marked No-show")
            db.commit()
            return jsonify({"message": f"Reservation #{rid} marked No-show", "sql": sql, "affected": cur.rowcount})

        if op == "customer":
            name = (f.get("name") or "").strip()
            email = (f.get("email") or "").strip()
            phone = (f.get("phone") or "").strip()
            if not name or "@" not in email:
                return jsonify({"error": "Valid guest name and email are required"}), 400
            sql = "INSERT INTO Customer(name, email, phone) VALUES(%s, %s, %s)"
            cur.execute(sql, (name, email, phone))
            cid = cur.lastrowid
            db.commit()
            return jsonify(
                {
                    "message": f"Guest '{name}' (#{cid}) registered; CustomerProfile auto-created by trigger",
                    "customer_id": cid,
                    "sql": sql,
                    "affected": 1,
                }
            )

        if op == "profile":
            sql = "UPDATE CustomerProfile SET seating_preference=%s, dietary_preference=%s, vip_tier=%s WHERE customer_id=%s"
            cur.execute(
                sql,
                (
                    f.get("seating", "Standard"),
                    f.get("dietary", "None"),
                    f.get("vip_tier", "Regular"),
                    int(f["customer"]),
                ),
            )
            db.commit()
            return jsonify({"message": "Customer profile updated", "sql": sql, "affected": cur.rowcount})

        if op == "restaurant":
            name = (f.get("name") or "").strip()
            loc = (f.get("location") or "").strip()
            if not name or not loc:
                return jsonify({"error": "Restaurant name and location are required"}), 400
            sql = "INSERT INTO Restaurant(name, location, cuisine, phone) VALUES(%s, %s, %s, %s)"
            cur.execute(
                sql,
                (name, loc, f.get("cuisine", "Contemporary Indian"), f.get("phone", "")),
            )
            db.commit()
            return jsonify({"message": f"Restaurant '{name}' added", "sql": sql, "affected": 1})

        if op == "table":
            cap = int(f.get("capacity", 0))
            num = int(f.get("number", 0))
            if cap <= 0 or num <= 0:
                return jsonify({"error": "Table number and capacity must be positive"}), 400
            sql = "INSERT INTO DiningTable(restaurant_id, table_number, capacity, shape, status) VALUES(%s, %s, %s, %s, %s)"
            cur.execute(
                sql,
                (int(f["restaurant"]), num, cap, f.get("shape", "Rectangle"), f.get("status", "Active")),
            )
            db.commit()
            return jsonify({"message": f"Table T{num} ({cap} seats) added", "sql": sql, "affected": 1})

        if op == "table_status":
            sql = "UPDATE DiningTable SET status=%s WHERE id=%s"
            cur.execute(sql, (f["status"], int(f["tid"])))
            db.commit()
            return jsonify({"message": "Table operational status updated", "sql": sql, "affected": cur.rowcount})

        if op == "payment":
            amt = float(f.get("amount", 0))
            if amt < 0:
                return jsonify({"error": "Payment amount cannot be negative"}), 400
            sql = "INSERT INTO Payment(reservation_id, amount, payment_method, payment_status) VALUES(%s, %s, %s, 'Paid')"
            cur.execute(sql, (int(f["rid"]), amt, f.get("method", "Demo Deposit")))
            db.commit()
            return jsonify({"message": f"Demo deposit of INR {amt:.2f} recorded", "sql": sql, "affected": 1})

        return jsonify({"error": f"Unknown operation: {op}"}), 404
    except Exception as exc:
        if db:
            db.rollback()
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.post("/api/lab/sandbox")
def lab_sandbox():
    """Controlled SQL demonstrations for Triggers, Transactions (COMMIT/ROLLBACK), and DML."""
    db = None
    try:
        body = request.get_json(silent=True) or {}
        demo = body.get("demo", "")
        db = connect()
        cur = db.cursor(dictionary=True)

        if demo in ("dml", "tx_commit", "tx_rollback"):
            cur.execute(
                "CREATE TABLE IF NOT EXISTS reserve_lab_demo ("
                "id INT PRIMARY KEY AUTO_INCREMENT, label VARCHAR(60) NOT NULL, amount DECIMAL(10,2) NOT NULL DEFAULT 0)"
            )
            cur.execute("DELETE FROM reserve_lab_demo")
            cur.execute("INSERT INTO reserve_lab_demo(label, amount) VALUES ('Deposit A', 500.00), ('Deposit B', 1200.00)")
            db.commit()
            before = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]

            if demo == "dml":
                cur.execute("INSERT INTO reserve_lab_demo(label, amount) VALUES ('Walk-in Deposit', 750.00)")
                cur.execute("UPDATE reserve_lab_demo SET amount = 900.00 WHERE label = 'Deposit A'")
                during = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]
                cur.execute("DELETE FROM reserve_lab_demo WHERE label = 'Deposit B'")
                db.commit()
                after = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]
                return jsonify({
                    "title": "Controlled DML (INSERT / UPDATE / DELETE)",
                    "before": before,
                    "during": during,
                    "after": after,
                    "sql": "INSERT INTO reserve_lab_demo ...;\nUPDATE reserve_lab_demo SET amount=900 WHERE label='Deposit A';\nDELETE FROM reserve_lab_demo WHERE label='Deposit B';",
                    "explanation": "Executed safely against isolated table `reserve_lab_demo` without touching production reservations.",
                })

            if demo == "tx_commit":
                cur.execute("UPDATE reserve_lab_demo SET amount = amount + 250 WHERE label = 'Deposit A'")
                during = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]
                db.commit()
                after = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]
                return jsonify({
                    "title": "Transaction COMMIT (Atomicity & Durability)",
                    "before": before,
                    "during": during,
                    "after": after,
                    "sql": "START TRANSACTION;\nUPDATE reserve_lab_demo SET amount = amount + 250 WHERE label = 'Deposit A';\nCOMMIT;",
                    "explanation": "Changes made inside the transaction become permanent after COMMIT.",
                })

            if demo == "tx_rollback":
                cur.execute("DELETE FROM reserve_lab_demo")
                during = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]
                db.rollback()
                after = read_query(cur, "SELECT * FROM reserve_lab_demo")["rows"]
                return jsonify({
                    "title": "Transaction ROLLBACK (Atomicity Recovery)",
                    "before": before,
                    "during": during,
                    "after": after,
                    "sql": "START TRANSACTION;\nDELETE FROM reserve_lab_demo;\n-- Verified 0 rows mid-transaction\nROLLBACK;\n-- Original rows restored!",
                    "explanation": "All rows were deleted inside the transaction, then ROLLBACK restored the exact pre-transaction state.",
                })

        if demo == "trigger_profile":
            ts = int(time.time())
            email = f"demo.guest.{ts}@example.com"
            cur.execute("INSERT INTO Customer(name, email, phone) VALUES (%s, %s, %s)", ("Demo Guest", email, "+91-90000-00000"))
            cid = cur.lastrowid
            profile = read_query(cur, "SELECT * FROM CustomerProfile WHERE customer_id = %s", (cid,))["rows"]
            # Clean up temporary demo guest (delete child CustomerProfile first due to FK)
            cur.execute("DELETE FROM CustomerProfile WHERE customer_id = %s", (cid,))
            cur.execute("DELETE FROM Customer WHERE id = %s", (cid,))
            db.commit()
            return jsonify({
                "title": "Trigger: CreateCustomerProfile (AFTER INSERT ON Customer)",
                "customer_id": cid,
                "after": profile,
                "sql": "INSERT INTO Customer(name, email, phone) VALUES ('Demo Guest', ..., ...);\n-- Trigger automatically executes:\nINSERT INTO CustomerProfile(customer_id) VALUES (NEW.id);",
                "explanation": "Inserting a Customer row automatically triggered creation of a 1:1 CustomerProfile row, then the temporary demo row was cleaned up.",
            })

        if demo == "trigger_overlap":
            # Find an active confirmed assignment to test overlap rejection cleanly
            cur.execute(
                "SELECT a.table_id, r.restaurant_id, r.start_time, r.end_time "
                "FROM TableAssignment a JOIN Reservation r ON r.id = a.reservation_id "
                "WHERE r.status IN ('Confirmed','Seated') LIMIT 1"
            )
            existing = cur.fetchone()
            if not existing:
                return jsonify({"error": "No active confirmed reservation found to demonstrate overlap rejection"}), 400

            cur.execute("SELECT id FROM Customer LIMIT 1")
            cust = cur.fetchone()
            cur.execute(
                "INSERT INTO Reservation(customer_id, restaurant_id, start_time, end_time, party_size) VALUES (%s,%s,%s,%s,2)",
                (cust["id"], existing["restaurant_id"], existing["start_time"], existing["end_time"]),
            )
            temp_res_id = cur.lastrowid
            db.commit()
            rejected_msg = ""
            try:
                cur.callproc("AssignTable", (temp_res_id, existing["table_id"]))
                db.commit()
            except Exception as err:
                db.rollback()
                rejected_msg = str(err)
            finally:
                cur.execute("DELETE FROM Reservation WHERE id = %s", (temp_res_id,))
                db.commit()

            return jsonify({
                "title": "Trigger: ValidateTableAssignment Overlap Rejection",
                "rejected": bool(rejected_msg),
                "database_error": rejected_msg,
                "tested_table_id": existing["table_id"],
                "interval": f"{json_safe(existing['start_time'])} -> {json_safe(existing['end_time'])}",
                "sql": "CALL AssignTable(temp_reservation_id, occupied_table_id);\n-- Blocked by BEFORE INSERT trigger using:\n-- r.start_time < n.end_time AND r.end_time > n.start_time",
                "explanation": "MySQL rejected the overlapping assignment with SQLSTATE 45000 and rolled back cleanly.",
            })

        return jsonify({"error": f"Unknown sandbox demo: {demo}"}), 400
    except Exception as exc:
        if db:
            db.rollback()
        return jsonify({"error": str(exc)}), 400
    finally:
        if db:
            db.close()


@app.route("/api/mongo", methods=["GET", "POST"])
def mongo_api():
    """Genuine PyMongo CRUD, operators, and aggregation workspace."""
    client = None
    try:
        body = request.get_json(silent=True) or {}
        op = body.get("op") or request.args.get("op", "find")
        col_name = body.get("collection", "restaurant_details")
        if col_name not in ("restaurant_details", "customer_reviews", "demo_lab"):
            return jsonify({"error": "Disallowed collection name"}), 400

        client, mdb = get_mongo_db()
        col = mdb[col_name]

        if op == "seed":
            details = mdb["restaurant_details"]
            seed_docs = [
                {
                    "restaurant_id": 1,
                    "name": "Olive Kitchen",
                    "city": "Tumakuru",
                    "rating": 4.7,
                    "tags": ["Coastal", "Family dining", "Craft mocktails"],
                    "menu": [
                        {"name": "Paneer Tikka", "category": "Starter", "price": 249, "vegetarian": True, "spice": "Medium"},
                        {"name": "Neer Dosa & Ghee Roast", "category": "Main", "price": 389, "vegetarian": False, "spice": "Hot"},
                        {"name": "Truffle Herb Pasta", "category": "Main", "price": 349, "vegetarian": True, "spice": "Mild"},
                    ],
                },
                {
                    "restaurant_id": 2,
                    "name": "Copper Table",
                    "city": "Bengaluru",
                    "rating": 4.8,
                    "tags": ["Fine dining", "Tandoor", "Chef tasting"],
                    "menu": [
                        {"name": "Dal Makhani", "category": "Main", "price": 329, "vegetarian": True, "spice": "Mild"},
                        {"name": "Smoked Galouti Kebab", "category": "Starter", "price": 449, "vegetarian": False, "spice": "Medium"},
                        {"name": "Saffron Phirni", "category": "Dessert", "price": 219, "vegetarian": True, "spice": "None"},
                    ],
                },
                {
                    "restaurant_id": 3,
                    "name": "Garden Room",
                    "city": "Mysuru",
                    "rating": 4.6,
                    "tags": ["Outdoor", "Vegan friendly", "Heritage"],
                    "menu": [
                        {"name": "Mysore Pak Tart", "category": "Dessert", "price": 229, "vegetarian": True, "spice": "None"},
                        {"name": "Jackfruit Biryani", "category": "Main", "price": 359, "vegetarian": True, "spice": "Medium"},
                    ],
                },
                {
                    "restaurant_id": 4,
                    "name": "Spice Pavilion",
                    "city": "Hyderabad",
                    "rating": 4.9,
                    "tags": ["Deccan", "Private dining"],
                    "menu": [
                        {"name": "Subz Dum Biryani", "category": "Main", "price": 379, "vegetarian": True, "spice": "Medium"},
                        {"name": "Haleem Croquettes", "category": "Starter", "price": 419, "vegetarian": False, "spice": "Hot"},
                    ],
                },
            ]
            for doc in seed_docs:
                details.update_one({"restaurant_id": doc["restaurant_id"]}, {"$setOnInsert": doc}, upsert=True)

            reviews = mdb["customer_reviews"]
            if reviews.count_documents({}) == 0:
                reviews.insert_many(
                    [
                        {"restaurant_id": 1, "customer": "Asha Rao", "rating": 5, "comment": "Warm service and great Paneer Tikka", "verified_visit": True},
                        {"restaurant_id": 2, "customer": "Dev Sharma", "rating": 5, "comment": "Quiet corner table was perfect", "verified_visit": True},
                        {"restaurant_id": 3, "customer": "Mira Nair", "rating": 4, "comment": "Lovely garden seating and vegan options", "verified_visit": True},
                        {"restaurant_id": 4, "customer": "Rohan Verma", "rating": 5, "comment": "Authentic Jain-friendly service", "verified_visit": True},
                    ]
                )
            docs = list(details.find({}, {"_id": 0}))
            return app.response_class(
                dumps({"operation": "seed", "collection": "restaurant_details", "affected": len(seed_docs), "documents": docs, "shell_query": "db.restaurant_details.updateOne({restaurant_id: ...}, {$setOnInsert: ...}, {upsert: true})"}),
                mimetype="application/json",
            )

        rid = int(body.get("restaurant_id", 1) or 1)
        dish_name = (body.get("name") or "Chef Special").strip()
        price = float(body.get("price", 299) or 299)
        veg = bool(body.get("vegetarian", True))

        if op == "find":
            docs = list(col.find({}))
            return app.response_class(
                dumps({"operation": "find", "collection": col_name, "affected": len(docs), "documents": docs, "shell_query": f"db.{col_name}.find({{}})"}),
                mimetype="application/json",
            )

        if op == "findOne":
            doc = col.find_one({"restaurant_id": rid})
            return app.response_class(
                dumps({"operation": "findOne", "collection": col_name, "affected": 1 if doc else 0, "documents": [doc] if doc else [], "shell_query": f"db.{col_name}.findOne({{restaurant_id: {rid}}})"}),
                mimetype="application/json",
            )

        if op == "insertOne":
            if col_name == "restaurant_details":
                dish = {"name": dish_name, "category": body.get("category", "Special"), "price": price, "vegetarian": veg, "spice": "Medium"}
                res = col.update_one({"restaurant_id": rid}, {"$push": {"menu": dish}}, upsert=True)
                docs = list(col.find({"restaurant_id": rid}, {"_id": 0}))
                return app.response_class(
                    dumps({"operation": "updateOne ($push embedded menu item)", "collection": col_name, "affected": res.modified_count + (1 if res.upserted_id else 0), "documents": docs, "shell_query": f"db.restaurant_details.updateOne({{restaurant_id: {rid}}}, {{$push: {{menu: {dish}}}}})"}),
                    mimetype="application/json",
                )
            else:
                new_doc = {"restaurant_id": rid, "customer": dish_name, "rating": min(5, max(1, int(price) if price <= 5 else 5)), "comment": body.get("comment", "Great dining experience"), "verified_visit": True}
                res = col.insert_one(new_doc)
                docs = list(col.find({"_id": res.inserted_id}))
                return app.response_class(
                    dumps({"operation": "insertOne", "collection": col_name, "affected": 1, "documents": docs, "shell_query": f"db.{col_name}.insertOne({new_doc})"}),
                    mimetype="application/json",
                )

        if op == "insertMany":
            demo = mdb["demo_lab"]
            batch = [
                {"restaurant_id": rid, "tag": "Seasonal Tasting", "price": 499, "active": True},
                {"restaurant_id": rid, "tag": "Chef Pairing", "price": 799, "active": True},
            ]
            res = demo.insert_many(batch)
            docs = list(demo.find({}))
            return app.response_class(
                dumps({"operation": "insertMany", "collection": "demo_lab", "affected": len(res.inserted_ids), "documents": docs, "shell_query": "db.demo_lab.insertMany([...])"}),
                mimetype="application/json",
            )

        if op == "updateOne":
            before_docs = list(col.find({"restaurant_id": rid}, {"_id": 0}))
            res = col.update_one({"restaurant_id": rid, "menu.name": dish_name}, {"$set": {"menu.$.price": price}})
            docs = list(col.find({"restaurant_id": rid}, {"_id": 0}))
            return app.response_class(
                dumps({"operation": "updateOne ($set positional)", "collection": col_name, "affected": res.modified_count, "before_documents": before_docs, "documents": docs, "purpose": "Update the price of an embedded dish inside a restaurant menu document.", "explanation": "Uses positional operator menu.$.price to update only the matching dish element.", "shell_query": f"db.restaurant_details.updateOne({{restaurant_id: {rid}, 'menu.name': '{dish_name}'}}, {{$set: {{'menu.$.price': {price}}}}})"}),
                mimetype="application/json",
            )

        if op == "updateMany":
            before_docs = list(col.find({"rating": {"$gte": 4.5}}, {"_id": 0}))
            res = col.update_many({"rating": {"$gte": 4.5}}, {"$inc": {"rating": 0.0}})
            docs = list(col.find({"rating": {"$gte": 4.5}}, {"_id": 0}))
            return app.response_class(
                dumps({"operation": "updateMany ($gte + $inc)", "collection": col_name, "affected": res.matched_count, "before_documents": before_docs, "documents": docs, "purpose": "Batch-update multiple restaurant documents matching a rating threshold.", "explanation": "Matches all documents with rating >= 4.5 and applies $inc atomically per document.", "shell_query": "db.restaurant_details.updateMany({rating: {$gte: 4.5}}, {$inc: {rating: 0}})"}),
                mimetype="application/json",
            )

        if op == "deleteOne":
            if col_name == "restaurant_details":
                before_docs = list(col.find({"restaurant_id": rid}, {"_id": 0}))
                res = col.update_one({"restaurant_id": rid}, {"$pull": {"menu": {"name": dish_name}}})
                docs = list(col.find({"restaurant_id": rid}, {"_id": 0}))
                return app.response_class(
                    dumps({"operation": "updateOne ($pull embedded item)", "collection": col_name, "affected": res.modified_count, "before_documents": before_docs, "documents": docs, "purpose": "Remove a specific dish from a restaurant's embedded menu array.", "explanation": "$pull removes matching array elements without deleting the parent restaurant document.", "shell_query": f"db.restaurant_details.updateOne({{restaurant_id: {rid}}}, {{$pull: {{menu: {{name: '{dish_name}'}}}}}})"}),
                    mimetype="application/json",
                )
            before_docs = list(col.find({"restaurant_id": rid}))
            res = col.delete_one({"restaurant_id": rid})
            docs = list(col.find({}))
            return app.response_class(
                dumps({"operation": "deleteOne", "collection": col_name, "affected": res.deleted_count, "before_documents": before_docs, "documents": docs, "purpose": "Delete a single top-level document matching restaurant_id.", "explanation": "Removes one document from the collection (distinct from $pull on an array).", "shell_query": f"db.{col_name}.deleteOne({{restaurant_id: {rid}}})"}),
                mimetype="application/json",
            )

        if op == "deleteMany":
            demo = mdb["demo_lab"]
            before_docs = list(demo.find({}))
            res = demo.delete_many({"active": True})
            docs = list(demo.find({}))
            return app.response_class(
                dumps({"operation": "deleteMany (sandboxed demo_lab)", "collection": "demo_lab", "affected": res.deleted_count, "before_documents": before_docs, "documents": docs, "purpose": "Remove all active demonstration documents in the sandboxed demo_lab collection.", "explanation": "Demonstrates bulk document deletion safely isolated from restaurant_details.", "shell_query": "db.demo_lab.deleteMany({active: true})"}),
                mimetype="application/json",
            )

        if op == "operators":
            preset = body.get("preset", "elemMatch")
            if preset == "elemMatch":
                q = {"menu": {"$elemMatch": {"vegetarian": True, "price": {"$lt": price}}}}
                shell = f"db.restaurant_details.find({{menu: {{$elemMatch: {{vegetarian: true, price: {{$lt: {price}}}}}}}}})"
            elif preset == "in_and_or":
                q = {"$and": [{"city": {"$in": ["Bengaluru", "Mysuru", "Tumakuru"]}}, {"$or": [{"rating": {"$gte": 4.7}}, {"tags": {"$exists": True}}]}]}
                shell = "db.restaurant_details.find({$and: [{city: {$in: ['Bengaluru','Mysuru','Tumakuru']}}, {$or: [{rating: {$gte: 4.7}}, {tags: {$exists: true}}]}]})"
            else:
                q = {"name": {"$regex": dish_name or ".*", "$options": "i"}, "rating": {"$ne": 0}}
                shell = f"db.restaurant_details.find({{name: {{$regex: '{dish_name}', $options: 'i'}}, rating: {{$ne: 0}}}})"
            docs = list(col.find(q, {"_id": 0}))
            return app.response_class(
                dumps({"operation": f"operators ({preset})", "collection": col_name, "affected": len(docs), "documents": docs, "shell_query": shell}),
                mimetype="application/json",
            )

        if op == "aggregate":
            pipeline = [
                {"$unwind": "$menu"},
                {"$match": {"menu.price": {"$gt": 0}}},
                {
                    "$group": {
                        "_id": "$name",
                        "restaurant_id": {"$first": "$restaurant_id"},
                        "dish_count": {"$sum": 1},
                        "avg_price": {"$avg": "$menu.price"},
                        "min_price": {"$min": "$menu.price"},
                        "max_price": {"$max": "$menu.price"},
                    }
                },
                {"$project": {"_id": 0, "restaurant": "$_id", "restaurant_id": 1, "dish_count": 1, "avg_price": {"$round": ["$avg_price", 2]}, "min_price": 1, "max_price": 1}},
                {"$sort": {"avg_price": -1}},
                {"$limit": 10},
            ]
            docs = list(mdb["restaurant_details"].aggregate(pipeline))
            return app.response_class(
                dumps({"operation": "aggregation ($unwind -> $match -> $group -> $project -> $sort -> $limit)", "collection": "restaurant_details", "affected": len(docs), "documents": docs, "shell_query": "db.restaurant_details.aggregate([\n  {$unwind: '$menu'},\n  {$match: {'menu.price': {$gt: 0}}},\n  {$group: {_id: '$name', dish_count: {$sum: 1}, avg_price: {$avg: '$menu.price'}}},\n  {$sort: {avg_price: -1}},\n  {$limit: 10}\n])"}),
                mimetype="application/json",
            )

        return jsonify({"error": f"Unknown MongoDB operation: {op}"}), 400
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    finally:
        if client:
            client.close()


if __name__ == "__main__":
    host = os.getenv("FLASK_HOST", "127.0.0.1")
    port = int(os.getenv("FLASK_PORT", "8000"))
    debug = os.getenv("FLASK_DEBUG", "0") == "1"
    app.run(host=host, port=port, debug=debug)
