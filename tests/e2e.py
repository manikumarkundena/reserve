"""End-to-end verification suite for Reservé (run while Flask is listening on :8000)."""
from __future__ import annotations

import concurrent.futures
import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

BASE = "http://127.0.0.1:8000"


def req(path: str, data: dict | None = None) -> tuple[int, dict]:
    body = json.dumps(data).encode("utf-8") if data is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    r = urllib.request.Request(BASE + path, data=body, headers=headers, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def main():
    # 1. Landing page (/), Workspace (/app), Backward-compat (/welcome -> /) & Health
    with urllib.request.urlopen(BASE + "/", timeout=5) as resp:
        assert resp.status == 200
        lhtml = resp.read().decode("utf-8")
        assert "Exceptional dining begins behind the scenes." in lhtml
        assert "/app" in lhtml
    with urllib.request.urlopen(BASE + "/app", timeout=5) as resp:
        assert resp.status == 200
        html = resp.read().decode("utf-8")
        assert "Reservé" in html
    with urllib.request.urlopen(BASE + "/welcome", timeout=5) as resp:
        assert resp.status == 200
        assert "Exceptional dining begins behind the scenes." in resp.read().decode("utf-8")
    print("[PASS] Landing (/), Workspace (/app), and /welcome redirect load cleanly")

    code, health = req("/api/health")
    assert code == 200, f"Health failed: {health}"
    print(f"[INFO] Health: MySQL={health['mysql']['connected']}, MongoDB={health['mongodb']['connected']}")

    # 2. MongoDB E2E (runs even if MySQL is not configured yet)
    if health["mongodb"]["connected"]:
        c, r = req("/api/mongo", {"op": "seed"})
        assert c == 200 and r["affected"] >= 4
        # Embedded array CRUD on restaurant_details
        c, r = req("/api/mongo", {"op": "insertOne", "collection": "restaurant_details", "restaurant_id": 1, "name": "E2E Test Dish", "price": 199, "vegetarian": True})
        assert c == 200
        c, r = req("/api/mongo", {"op": "updateOne", "collection": "restaurant_details", "restaurant_id": 1, "name": "E2E Test Dish", "price": 225})
        assert c == 200 and r["affected"] >= 1
        c, r = req("/api/mongo", {"op": "operators", "collection": "restaurant_details", "preset": "elemMatch", "price": 300})
        assert c == 200 and isinstance(r["documents"], list)
        c, r = req("/api/mongo", {"op": "aggregate"})
        assert c == 200 and len(r["documents"]) >= 1
        c, r = req("/api/mongo", {"op": "deleteOne", "collection": "restaurant_details", "restaurant_id": 1, "name": "E2E Test Dish"})
        assert c == 200

        # Document-level CRUD on customer_reviews & demo_lab (separate from embedded arrays)
        c, r = req("/api/mongo", {"op": "insertOne", "collection": "customer_reviews", "restaurant_id": 999, "name": "E2E Reviewer", "price": 5, "comment": "Document CRUD test"})
        assert c == 200 and r["affected"] == 1
        c, r = req("/api/mongo", {"op": "findOne", "collection": "customer_reviews", "restaurant_id": 999})
        assert c == 200 and len(r["documents"]) == 1
        c, r = req("/api/mongo", {"op": "deleteOne", "collection": "customer_reviews", "restaurant_id": 999})
        assert c == 200 and r["affected"] == 1
        c, r = req("/api/mongo", {"op": "insertMany", "collection": "demo_lab", "restaurant_id": 999})
        assert c == 200 and r["affected"] >= 2
        c, r = req("/api/mongo", {"op": "deleteMany", "collection": "demo_lab"})
        assert c == 200 and r["affected"] >= 2
        print("[PASS] MongoDB embedded array CRUD, document-level CRUD, operators, and aggregation verified")

    if not health["mysql"]["connected"]:
        print(f"[BLOCKED] MySQL not connected: {health['mysql'].get('error')}")
        raise SystemExit(2)

    # 3. Overview, Design, Records, Schema, SQL Catalog
    c, ov = req("/api/overview")
    assert c == 200 and "counts" in ov
    c, des = req("/api/design")
    assert c == 200 and des["live"] is True
    for t in ["Restaurant", "DiningTable", "Customer", "CustomerProfile", "Reservation", "TableAssignment", "Payment", "ReservationAudit", "BookingDetails", "RestaurantCounts", "ActiveAssignments"]:
        c, rec = req(f"/api/records?table={t}")
        assert c == 200 and "rows" in rec, f"Records failed for {t}: {rec}"
    for i in range(21):
        c, q = req(f"/api/query?id={i}")
        assert c == 200 and "rows" in q, f"SQL query {i} failed: {q}"
    print("[PASS] Overview, Design metadata, 11 Relations, and 21 SQL Catalog queries verified")

    # 4. Trigger & Workflow Tests (with tracked IDs & automatic cleanup)
    ts = int(time.time())
    c, cust = req("/api/write", {"op": "customer", "name": f"__TEST_E2E_{ts}", "email": f"e2e.{ts}@example.com", "phone": "9999999999"})
    assert c == 200
    cid = cust["customer_id"]
    created_rids: list[int] = []
    try:
        c, profs = req(f"/api/records?table=CustomerProfile&search={cid}")
        assert c == 200 and any(p["customer_id"] == cid for p in profs["rows"]), "CreateCustomerProfile trigger failed"
        print("[PASS] Customer registration & CreateCustomerProfile trigger verified")

        base_dt = (datetime.now() + timedelta(days=40 + (ts % 300))).replace(hour=18, minute=0, second=0, microsecond=0)
        s1 = base_dt.strftime("%Y-%m-%d %H:%M:%S")
        e1 = (base_dt + timedelta(hours=1)).strftime("%Y-%m-%d %H:%M:%S")
        s_overlap = (base_dt + timedelta(minutes=30)).strftime("%Y-%m-%d %H:%M:%S")
        e_overlap = (base_dt + timedelta(hours=1, minutes=30)).strftime("%Y-%m-%d %H:%M:%S")
        s_boundary = (base_dt + timedelta(hours=1)).strftime("%Y-%m-%d %H:%M:%S")
        e_boundary = (base_dt + timedelta(hours=2)).strftime("%Y-%m-%d %H:%M:%S")

        c, tbls = req("/api/records?table=DiningTable&limit=50")
        t4 = next(t for t in tbls["rows"] if t["restaurant_id"] == 1 and t["capacity"] >= 4 and t["status"] == "Active")
        t_other = next((t for t in tbls["rows"] if t["restaurant_id"] != 1 and t["status"] == "Active"), None)

        c, r1 = req("/api/write", {"op": "create", "customer": cid, "restaurant": 1, "start": s1, "end": e1, "party": 4, "source": "Online"})
        assert c == 200
        rid1 = r1["reservation_id"]
        created_rids.append(rid1)

        if t_other:
            c, _bad = req("/api/write", {"op": "assign", "rid": rid1, "tid": t_other["id"]})
            assert c == 400, "Cross-restaurant assignment should be rejected"

        c, ok = req("/api/write", {"op": "assign", "rid": rid1, "tid": t4["id"]})
        assert c == 200, f"Valid assignment failed: {ok}"

        c, r2 = req("/api/write", {"op": "create", "customer": cid, "restaurant": 1, "start": s_overlap, "end": e_overlap, "party": 2, "source": "Telephone"})
        assert c == 200
        created_rids.append(r2["reservation_id"])
        c, rej = req("/api/write", {"op": "assign", "rid": r2["reservation_id"], "tid": t4["id"]})
        assert c == 400 and "conflict" in rej["error"].lower(), f"Expected overlap rejection, got: {rej}"

        c, r3 = req("/api/write", {"op": "create", "customer": cid, "restaurant": 1, "start": s_boundary, "end": e_boundary, "party": 2, "source": "Walk-in"})
        assert c == 200
        created_rids.append(r3["reservation_id"])
        c, bok = req("/api/write", {"op": "assign", "rid": r3["reservation_id"], "tid": t4["id"]})
        assert c == 200, f"Boundary reservation should succeed: {bok}"

        c, pay = req("/api/write", {"op": "payment", "rid": rid1, "amount": 500, "method": "Demo Deposit"})
        assert c == 200
        c, can = req("/api/write", {"op": "cancel", "rid": rid1})
        assert c == 200
        c, aud = req(f"/api/records?table=ReservationAudit&search={rid1}")
        assert c == 200 and len(aud["rows"]) >= 2, "Audit records not generated"
        print("[PASS] Reservation lifecycle, overlap rejection, boundary slot, payment, cancel & audit verified")

        # 5. Concurrent double-booking test
        s_conc = (base_dt + timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S")
        e_conc = (base_dt + timedelta(days=1, hours=1)).strftime("%Y-%m-%d %H:%M:%S")
        _, rc1 = req("/api/write", {"op": "create", "customer": cid, "restaurant": 1, "start": s_conc, "end": e_conc, "party": 2})
        _, rc2 = req("/api/write", {"op": "create", "customer": cid, "restaurant": 1, "start": s_conc, "end": e_conc, "party": 2})
        created_rids.extend([rc1["reservation_id"], rc2["reservation_id"]])
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(req, "/api/write", {"op": "assign", "rid": rc1["reservation_id"], "tid": t4["id"]})
            f2 = pool.submit(req, "/api/write", {"op": "assign", "rid": rc2["reservation_id"], "tid": t4["id"]})
            res1, res2 = f1.result(), f2.result()
        codes = sorted([res1[0], res2[0]])
        assert codes == [200, 400], f"Expected [200, 400] under concurrency, got {codes}"
        print("[PASS] Concurrent assignment lock prevented double booking [200, 400]")
    finally:
        # Clean up ONLY the tracked test-created records
        from app import load_env_file, connect
        load_env_file()
        db = connect()
        cur = db.cursor()
        if created_rids:
            rfmt = ",".join(["%s"] * len(created_rids))
            cur.execute(f"DELETE FROM Payment WHERE reservation_id IN ({rfmt})", tuple(created_rids))
            cur.execute(f"DELETE FROM TableAssignment WHERE reservation_id IN ({rfmt})", tuple(created_rids))
            cur.execute(f"DELETE FROM ReservationAudit WHERE reservation_id IN ({rfmt})", tuple(created_rids))
            cur.execute(f"DELETE FROM Reservation WHERE id IN ({rfmt})", tuple(created_rids))
        cur.execute("DELETE FROM CustomerProfile WHERE customer_id = %s", (cid,))
        cur.execute("DELETE FROM Customer WHERE id = %s", (cid,))
        db.commit()
        db.close()

    # 6. Sandbox demos
    for demo in ["dml", "tx_commit", "tx_rollback", "trigger_profile", "trigger_overlap"]:
        c, sb = req("/api/lab/sandbox", {"demo": demo})
        assert c == 200, f"Sandbox {demo} failed: {sb}"
    print("[PASS] SQL Sandbox (DML, COMMIT, ROLLBACK, Triggers) verified")
    print("\nALL END-TO-END TESTS PASSED.")


if __name__ == "__main__":
    main()
