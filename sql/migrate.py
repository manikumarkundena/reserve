"""Idempotent MySQL schema migration and optional demo data seeder for Reservé.

Preserves existing `tableledger` data while ensuring all columns, triggers,
stored procedures, and views required by Reservé are present.
"""
from __future__ import annotations

from datetime import datetime, timedelta


def _column_exists(cur, db: str, table: str, column: str) -> bool:
    cur.execute(
        """
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = %s AND TABLE_NAME = %s AND COLUMN_NAME = %s
        """,
        (db, table, column),
    )
    return cur.fetchone() is not None


def _column_type(cur, db: str, table: str, column: str) -> str:
    cur.execute(
        """
        SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = %s AND TABLE_NAME = %s AND COLUMN_NAME = %s
        """,
        (db, table, column),
    )
    row = cur.fetchone()
    return str(row[0]) if row else ""


def _trust_function_creators(cur) -> bool:
    cur.execute("SHOW VARIABLES LIKE %s", ("log_bin_trust_function_creators",))
    row = cur.fetchone()
    return bool(row and str(row[1]).upper() in ("ON", "1", "TRUE"))


def migrate_schema(conn, db_name: str = "tableledger") -> list[str]:
    """Safely add missing columns/enums and refresh views (and routines when permitted)."""
    actions: list[str] = []
    cur = conn.cursor()
    try:
        # 1. Restaurant columns
        if not _column_exists(cur, db_name, "Restaurant", "cuisine"):
            cur.execute("ALTER TABLE Restaurant ADD COLUMN cuisine VARCHAR(60) NOT NULL DEFAULT 'Contemporary Indian'")
            actions.append("Added Restaurant.cuisine")
        if not _column_exists(cur, db_name, "Restaurant", "opening_time"):
            cur.execute("ALTER TABLE Restaurant ADD COLUMN opening_time TIME NOT NULL DEFAULT '11:00:00'")
            actions.append("Added Restaurant.opening_time")
        if not _column_exists(cur, db_name, "Restaurant", "closing_time"):
            cur.execute("ALTER TABLE Restaurant ADD COLUMN closing_time TIME NOT NULL DEFAULT '23:00:00'")
            actions.append("Added Restaurant.closing_time")

        # 2. DiningTable columns
        if not _column_exists(cur, db_name, "DiningTable", "shape"):
            cur.execute("ALTER TABLE DiningTable ADD COLUMN shape ENUM('Round','Square','Rectangle','Booth') NOT NULL DEFAULT 'Rectangle'")
            actions.append("Added DiningTable.shape")
        if not _column_exists(cur, db_name, "DiningTable", "status"):
            cur.execute("ALTER TABLE DiningTable ADD COLUMN status ENUM('Active','Maintenance') NOT NULL DEFAULT 'Active'")
            actions.append("Added DiningTable.status")

        # 3. Customer & CustomerProfile columns
        if not _column_exists(cur, db_name, "Customer", "created_at"):
            cur.execute("ALTER TABLE Customer ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP")
            actions.append("Added Customer.created_at")
        if not _column_exists(cur, db_name, "CustomerProfile", "vip_tier"):
            cur.execute("ALTER TABLE CustomerProfile ADD COLUMN vip_tier ENUM('Regular','Silver','Gold') NOT NULL DEFAULT 'Regular'")
            actions.append("Added CustomerProfile.vip_tier")

        # 4. Reservation columns & status enum
        res_status_type = _column_type(cur, db_name, "Reservation", "status")
        if "No-show" not in res_status_type:
            cur.execute(
                "ALTER TABLE Reservation MODIFY COLUMN status "
                "ENUM('Pending','Confirmed','Seated','Completed','Cancelled','No-show') NOT NULL DEFAULT 'Pending'"
            )
            actions.append("Updated Reservation.status ENUM to include No-show")
        if not _column_exists(cur, db_name, "Reservation", "booking_source"):
            cur.execute("ALTER TABLE Reservation ADD COLUMN booking_source ENUM('Online','Telephone','Walk-in') NOT NULL DEFAULT 'Online'")
            actions.append("Added Reservation.booking_source")
        if not _column_exists(cur, db_name, "Reservation", "special_requests"):
            cur.execute("ALTER TABLE Reservation ADD COLUMN special_requests VARCHAR(255) DEFAULT NULL")
            actions.append("Added Reservation.special_requests")
        if not _column_exists(cur, db_name, "Reservation", "created_at"):
            cur.execute("ALTER TABLE Reservation ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP")
            actions.append("Added Reservation.created_at")

        # 5. Payment columns
        if not _column_exists(cur, db_name, "Payment", "payment_method"):
            cur.execute("ALTER TABLE Payment ADD COLUMN payment_method ENUM('UPI','Card','Cash','Demo Deposit') NOT NULL DEFAULT 'Demo Deposit'")
            actions.append("Added Payment.payment_method")
        if not _column_exists(cur, db_name, "Payment", "paid_at"):
            cur.execute("ALTER TABLE Payment ADD COLUMN paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP")
            actions.append("Added Payment.paid_at")

        # 6. Refresh views (always safe, does not require SUPER)
        cur.execute("""
            CREATE OR REPLACE VIEW BookingDetails AS
            SELECT
                r.id,
                r.customer_id,
                c.name AS customer,
                c.email AS customer_email,
                r.restaurant_id,
                rt.name AS restaurant,
                rt.location,
                r.start_time,
                r.end_time,
                r.party_size,
                r.status,
                r.booking_source,
                r.special_requests,
                ta.table_id,
                dt.table_number
            FROM Reservation r
            JOIN Customer c ON c.id = r.customer_id
            JOIN Restaurant rt ON rt.id = r.restaurant_id
            LEFT JOIN TableAssignment ta ON ta.reservation_id = r.id
            LEFT JOIN DiningTable dt ON dt.id = ta.table_id
        """)

        cur.execute("""
            CREATE OR REPLACE VIEW RestaurantCounts AS
            SELECT
                t.id,
                t.name,
                t.location,
                t.cuisine,
                COUNT(DISTINCT r.id) AS bookings,
                SUM(CASE WHEN r.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_bookings,
                COALESCE(SUM(CASE WHEN p.payment_status = 'Paid' THEN p.amount ELSE 0 END), 0) AS total_revenue
            FROM Restaurant t
            LEFT JOIN Reservation r ON r.restaurant_id = t.id
            LEFT JOIN Payment p ON p.reservation_id = r.id
            GROUP BY t.id, t.name, t.location, t.cuisine
        """)

        cur.execute("""
            CREATE OR REPLACE VIEW ActiveAssignments AS
            SELECT
                a.table_id,
                dt.table_number,
                dt.restaurant_id,
                r.id AS reservation_id,
                r.status,
                r.party_size,
                r.start_time,
                r.end_time
            FROM TableAssignment a
            JOIN Reservation r ON r.id = a.reservation_id
            JOIN DiningTable dt ON dt.id = a.table_id
            WHERE r.status IN ('Confirmed', 'Seated')
        """)
        actions.append("Refreshed 3 views")

        # 7. Triggers & Stored Procedures: only create missing ones (never DROP root-owned routines)
        cur.execute("SELECT TRIGGER_NAME FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA=%s", (db_name,))
        existing_trgs = {r[0].lower() for r in cur.fetchall()}
        cur.execute(
            "SELECT ROUTINE_NAME FROM INFORMATION_SCHEMA.ROUTINES WHERE ROUTINE_SCHEMA=%s AND ROUTINE_TYPE='PROCEDURE'",
            (db_name,),
        )
        existing_procs = {r[0].lower() for r in cur.fetchall()}

        if _trust_function_creators(cur):
            if "createcustomerprofile" not in existing_trgs:
                cur.execute("""
                    CREATE TRIGGER CreateCustomerProfile
                    AFTER INSERT ON Customer
                    FOR EACH ROW
                    BEGIN
                        INSERT IGNORE INTO CustomerProfile (customer_id) VALUES (NEW.id);
                    END
                """)
                actions.append("Created trigger CreateCustomerProfile")

            if "validatetableassignment" not in existing_trgs:
                cur.execute("""
                    CREATE TRIGGER ValidateTableAssignment
                    BEFORE INSERT ON TableAssignment
                    FOR EACH ROW
                    BEGIN
                        IF NOT EXISTS (
                            SELECT 1
                            FROM Reservation r
                            JOIN DiningTable t ON t.restaurant_id = r.restaurant_id
                            WHERE r.id = NEW.reservation_id
                              AND t.id = NEW.table_id
                              AND t.status = 'Active'
                              AND t.capacity >= r.party_size
                              AND r.status = 'Pending'
                        ) THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Invalid table, maintenance status, capacity mismatch, or non-pending reservation';
                        END IF;

                        IF EXISTS (
                            SELECT 1
                            FROM TableAssignment a
                            JOIN Reservation r ON r.id = a.reservation_id
                            JOIN Reservation n ON n.id = NEW.reservation_id
                            WHERE a.table_id = NEW.table_id
                              AND r.status IN ('Confirmed', 'Seated')
                              AND r.start_time < n.end_time
                              AND r.end_time > n.start_time
                        ) THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Table conflict: overlapping active reservation exists for this time interval';
                        END IF;
                    END
                """)
                actions.append("Created trigger ValidateTableAssignment")

            if "validatereservationupdate" not in existing_trgs:
                cur.execute("""
                    CREATE TRIGGER ValidateReservationUpdate
                    BEFORE UPDATE ON Reservation
                    FOR EACH ROW
                    BEGIN
                        IF NEW.start_time <> OLD.start_time
                           OR NEW.end_time <> OLD.end_time
                           OR NEW.party_size <> OLD.party_size
                           OR NEW.restaurant_id <> OLD.restaurant_id THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Cancel and rebook to change scheduling or restaurant';
                        END IF;

                        IF NEW.status = 'Confirmed' AND NOT EXISTS (
                            SELECT 1 FROM TableAssignment WHERE reservation_id = NEW.id
                        ) THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Table assignment required before confirming reservation';
                        END IF;

                        IF NEW.status <> OLD.status AND NOT (
                            (OLD.status = 'Pending' AND NEW.status IN ('Confirmed', 'Cancelled'))
                            OR (OLD.status = 'Confirmed' AND NEW.status IN ('Seated', 'Completed', 'Cancelled', 'No-show'))
                            OR (OLD.status = 'Seated' AND NEW.status IN ('Completed', 'No-show'))
                        ) THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Invalid reservation status transition';
                        END IF;
                    END
                """)
                actions.append("Created trigger ValidateReservationUpdate")

            if "auditreservationstatus" not in existing_trgs:
                cur.execute("""
                    CREATE TRIGGER AuditReservationStatus
                    AFTER UPDATE ON Reservation
                    FOR EACH ROW
                    BEGIN
                        IF NEW.status <> OLD.status THEN
                            INSERT INTO ReservationAudit (reservation_id, change_no, old_status, new_status)
                            SELECT NEW.id, COALESCE(MAX(change_no), 0) + 1, OLD.status, NEW.status
                            FROM ReservationAudit
                            WHERE reservation_id = NEW.id;
                        END IF;
                    END
                """)
                actions.append("Created trigger AuditReservationStatus")

            if "createreservation" not in existing_procs:
                cur.execute("""
                    CREATE PROCEDURE CreateReservation(
                        IN p_customer_id INT,
                        IN p_restaurant_id INT,
                        IN p_start DATETIME,
                        IN p_end DATETIME,
                        IN p_party_size INT,
                        IN p_source VARCHAR(20),
                        IN p_requests VARCHAR(255),
                        OUT p_reservation_id INT
                    )
                    BEGIN
                        IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start OR p_party_size <= 0 THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Invalid booking interval or party size';
                        END IF;

                        INSERT INTO Reservation (
                            customer_id, restaurant_id, start_time, end_time,
                            party_size, booking_source, special_requests
                        ) VALUES (
                            p_customer_id, p_restaurant_id, p_start, p_end,
                            p_party_size, COALESCE(NULLIF(p_source, ''), 'Online'), NULLIF(p_requests, '')
                        );
                        SET p_reservation_id = LAST_INSERT_ID();
                    END
                """)
                actions.append("Created procedure CreateReservation")

            if "assigntable" not in existing_procs:
                cur.execute("""
                    CREATE PROCEDURE AssignTable(IN p_reservation_id INT, IN p_table_id INT)
                    BEGIN
                        DECLARE v_locked_id INT DEFAULT NULL;
                        DECLARE v_table_status VARCHAR(20);
                        DECLARE v_res_status VARCHAR(20);
                        DECLARE EXIT HANDLER FOR SQLEXCEPTION
                        BEGIN
                            ROLLBACK;
                            RESIGNAL;
                        END;

                        START TRANSACTION;
                        SELECT id, status INTO v_locked_id, v_table_status
                        FROM DiningTable
                        WHERE id = p_table_id
                        FOR UPDATE;

                        IF v_locked_id IS NULL THEN
                            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unknown dining table';
                        END IF;
                        IF v_table_status <> 'Active' THEN
                            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Dining table is under maintenance';
                        END IF;

                        SELECT status INTO v_res_status
                        FROM Reservation
                        WHERE id = p_reservation_id
                        FOR UPDATE;

                        IF v_res_status IS NULL THEN
                            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unknown reservation';
                        END IF;

                        INSERT INTO TableAssignment (reservation_id, table_id)
                        VALUES (p_reservation_id, p_table_id);

                        UPDATE Reservation
                        SET status = 'Confirmed'
                        WHERE id = p_reservation_id;

                        COMMIT;
                    END
                """)
                actions.append("Created procedure AssignTable")

            if "cancelreservation" not in existing_procs:
                cur.execute("""
                    CREATE PROCEDURE CancelReservation(IN p_reservation_id INT)
                    BEGIN
                        DECLARE EXIT HANDLER FOR SQLEXCEPTION
                        BEGIN
                            ROLLBACK;
                            RESIGNAL;
                        END;

                        START TRANSACTION;
                        UPDATE Reservation
                        SET status = 'Cancelled'
                        WHERE id = p_reservation_id
                          AND status IN ('Pending', 'Confirmed');

                        IF ROW_COUNT() = 0 THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Cannot cancel reservation in its current status';
                        END IF;

                        UPDATE Payment
                        SET payment_status = 'RefundPending'
                        WHERE reservation_id = p_reservation_id
                          AND payment_status = 'Paid';

                        COMMIT;
                    END
                """)
                actions.append("Created procedure CancelReservation")

            if "completereservation" not in existing_procs:
                cur.execute("""
                    CREATE PROCEDURE CompleteReservation(IN p_reservation_id INT)
                    BEGIN
                        UPDATE Reservation
                        SET status = 'Completed'
                        WHERE id = p_reservation_id
                          AND status IN ('Confirmed', 'Seated');

                        IF ROW_COUNT() = 0 THEN
                            SIGNAL SQLSTATE '45000'
                                SET MESSAGE_TEXT = 'Only Confirmed or Seated reservations can be completed';
                        END IF;
                    END
                """)
                actions.append("Created procedure CompleteReservation")
        else:
            actions.append("Skipped trigger/routine DDL because log_bin_trust_function_creators=OFF")

        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()

    return actions


def seed_demo_data(conn) -> dict[str, int]:
    """Idempotently add rich demonstration records without erasing existing data."""
    cur = conn.cursor(dictionary=True)
    added = {"restaurants": 0, "tables": 0, "customers": 0, "reservations": 0, "payments": 0}
    try:
        restaurants = [
            ("Olive Kitchen", "Tumakuru", "Coastal & Contemporary", "+91-816-2250101"),
            ("Copper Table", "Bengaluru", "Modern North Indian", "+91-80-41128900"),
            ("Garden Room", "Mysuru", "Heritage South Indian", "+91-821-2427711"),
            ("Spice Pavilion", "Hyderabad", "Deccan Fine Dining", "+91-40-23358844"),
        ]
        for name, loc, cuisine, phone in restaurants:
            cur.execute("SELECT id FROM Restaurant WHERE name=%s AND location=%s", (name, loc))
            if not cur.fetchone():
                cur.execute(
                    "INSERT INTO Restaurant(name, location, cuisine, phone) VALUES(%s,%s,%s,%s)",
                    (name, loc, cuisine, phone),
                )
                added["restaurants"] += 1
            else:
                cur.execute(
                    "UPDATE Restaurant SET cuisine=%s, phone=COALESCE(phone, %s) WHERE name=%s AND location=%s",
                    (cuisine, phone, name, loc),
                )

        cur.execute("SELECT id, name FROM Restaurant")
        rest_map = {r["name"]: r["id"] for r in cur.fetchall()}

        table_specs = [
            ("Olive Kitchen", 1, 2, "Round", "Active"),
            ("Olive Kitchen", 2, 4, "Rectangle", "Active"),
            ("Olive Kitchen", 3, 6, "Booth", "Active"),
            ("Olive Kitchen", 4, 8, "Rectangle", "Active"),
            ("Olive Kitchen", 5, 4, "Square", "Maintenance"),
            ("Copper Table", 1, 2, "Round", "Active"),
            ("Copper Table", 2, 4, "Rectangle", "Active"),
            ("Copper Table", 3, 6, "Booth", "Active"),
            ("Copper Table", 4, 8, "Rectangle", "Active"),
            ("Garden Room", 1, 4, "Round", "Active"),
            ("Garden Room", 2, 6, "Rectangle", "Active"),
            ("Garden Room", 3, 2, "Square", "Active"),
            ("Spice Pavilion", 1, 4, "Booth", "Active"),
            ("Spice Pavilion", 2, 6, "Rectangle", "Active"),
        ]
        for rname, tnum, cap, shape, status in table_specs:
            rid = rest_map.get(rname)
            if not rid:
                continue
            cur.execute("SELECT id FROM DiningTable WHERE restaurant_id=%s AND table_number=%s", (rid, tnum))
            if not cur.fetchone():
                cur.execute(
                    "INSERT INTO DiningTable(restaurant_id, table_number, capacity, shape, status) VALUES(%s,%s,%s,%s,%s)",
                    (rid, tnum, cap, shape, status),
                )
                added["tables"] += 1

        customers = [
            ("Asha Rao", "asha@example.com", "+91-98450-11223", "Window", "Vegetarian", "Gold"),
            ("Dev Sharma", "dev@example.com", "+91-98451-22334", "Quiet corner", "No nuts", "Silver"),
            ("Mira Nair", "mira@example.com", "+91-98452-33445", "Patio", "Vegan", "Regular"),
            ("Karthik Iyer", "karthik@example.com", "+91-98453-44556", "Booth", "Gluten-free", "Gold"),
            ("Priya Menon", "priya@example.com", "+91-98454-55667", "Standard", "None", "Regular"),
            ("Rohan Verma", "rohan@example.com", "+91-98455-66778", "Window", "Jain", "Silver"),
        ]
        for name, email, phone, seat, diet, tier in customers:
            cur.execute("SELECT id FROM Customer WHERE email=%s", (email,))
            row = cur.fetchone()
            if not row:
                cur.execute("INSERT INTO Customer(name, email, phone) VALUES(%s,%s,%s)", (name, email, phone))
                cid = cur.lastrowid
                cur.execute("INSERT IGNORE INTO CustomerProfile(customer_id) VALUES(%s)", (cid,))
                cur.execute(
                    "UPDATE CustomerProfile SET seating_preference=%s, dietary_preference=%s, vip_tier=%s WHERE customer_id=%s",
                    (seat, diet, tier, cid),
                )
                added["customers"] += 1

        cur.execute("SELECT COUNT(*) AS n FROM Reservation")
        if cur.fetchone()["n"] < 6:
            cur.execute("SELECT id, email FROM Customer")
            cust_map = {c["email"]: c["id"] for c in cur.fetchall()}
            today = datetime.now().replace(minute=0, second=0, microsecond=0)
            d0 = today.replace(hour=19)
            d1 = (today + timedelta(days=1)).replace(hour=20)
            d_prev = (today - timedelta(days=2)).replace(hour=19)

            sample_bookings = [
                ("asha@example.com", "Olive Kitchen", d0, d0 + timedelta(hours=1, minutes=30), 4, "Online", "Anniversary table", "Confirmed", 2, 1200.00, "UPI"),
                ("dev@example.com", "Copper Table", d0, d0 + timedelta(hours=1, minutes=30), 4, "Telephone", "Quiet corner", "Seated", 2, 1500.00, "Card"),
                ("karthik@example.com", "Olive Kitchen", d1, d1 + timedelta(hours=1, minutes=30), 6, "Online", "Birthday cake", "Pending", None, 0, None),
                ("karthik@example.com", "Copper Table", d_prev, d_prev + timedelta(hours=2), 2, "Online", None, "Completed", 1, 900.00, "UPI"),
                ("karthik@example.com", "Garden Room", d_prev - timedelta(days=3), d_prev - timedelta(days=3) + timedelta(hours=1, minutes=30), 4, "Walk-in", None, "Completed", 1, 1100.00, "Cash"),
                ("karthik@example.com", "Spice Pavilion", d_prev - timedelta(days=5), d_prev - timedelta(days=5) + timedelta(hours=1, minutes=30), 4, "Online", None, "Completed", 1, 1800.00, "Card"),
                ("mira@example.com", "Garden Room", d0 + timedelta(hours=1), d0 + timedelta(hours=2, minutes=30), 4, "Online", "Vegan menu", "Cancelled", 1, 800.00, "UPI"),
                ("rohan@example.com", "Spice Pavilion", d1, d1 + timedelta(hours=2), 6, "Telephone", "Jain preparation", "Confirmed", 2, 2000.00, "Card"),
            ]

            for email, rname, st, en, party, src, req, status, tnum, amt, method in sample_bookings:
                cid = cust_map.get(email)
                rid = rest_map.get(rname)
                if not cid or not rid:
                    continue
                cur.execute(
                    "INSERT INTO Reservation(customer_id, restaurant_id, start_time, end_time, party_size, booking_source, special_requests) "
                    "VALUES(%s,%s,%s,%s,%s,%s,%s)",
                    (cid, rid, st, en, party, src, req),
                )
                res_id = cur.lastrowid
                added["reservations"] += 1

                if tnum is not None:
                    cur.execute("SELECT id FROM DiningTable WHERE restaurant_id=%s AND table_number=%s", (rid, tnum))
                    trow = cur.fetchone()
                    if trow:
                        if status == "Cancelled":
                            cur.execute("CALL AssignTable(%s, %s)", (res_id, trow["id"]))
                            if amt > 0:
                                cur.execute(
                                    "INSERT INTO Payment(reservation_id, amount, payment_method, payment_status) VALUES(%s,%s,%s,'Paid')",
                                    (res_id, amt, method or "Demo Deposit"),
                                )
                                added["payments"] += 1
                            cur.execute("CALL CancelReservation(%s)", (res_id,))
                        elif status in ("Confirmed", "Seated", "Completed"):
                            cur.execute("CALL AssignTable(%s, %s)", (res_id, trow["id"]))
                            if status == "Seated":
                                cur.execute("UPDATE Reservation SET status='Seated' WHERE id=%s", (res_id,))
                            elif status == "Completed":
                                cur.execute("CALL CompleteReservation(%s)", (res_id,))
                            if amt > 0:
                                cur.execute(
                                    "INSERT INTO Payment(reservation_id, amount, payment_method, payment_status) VALUES(%s,%s,%s,'Paid')",
                                    (res_id, amt, method or "Demo Deposit"),
                                )
                                added["payments"] += 1

        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()
    return added
