# Reservé — Restaurant Reservation and Table Management System
## DBMS Academic Microproject Report

---

## 1. Project Abstract
**Reservé** is a multi-restaurant reservation, dining floor management, and database intelligence platform. It combines an ACID-compliant **MySQL 8.0** relational backend (`tableledger`) for authoritative bookings, table assignments, payments, and audit trails with **MongoDB** (`reserve`) for flexible restaurant menus and customer reviews. The platform serves both as a realistic hospitality operations tool and an interactive DBMS demonstration studio.

## 2. Problem Statement
Multi-outlet restaurants face recurring operational challenges when managing bookings manually or with disconnected spreadsheets:
- Double-booking the same physical table across overlapping time windows.
- Assigning parties larger than a table's seating capacity or assigning tables under maintenance.
- Losing historical audit trails when reservations are seated, completed, or cancelled.
- Managing semi-structured, frequently changing menu items and customer reviews alongside strict transactional booking records.

## 3. Objectives & Scope
- Enforce **entity, referential, domain, and temporal overlap integrity** at the database level using constraints, triggers, and row-locked stored procedures.
- Demonstrate **1NF, 2NF, and 3NF** normalization, functional dependencies, strong/associative/weak entities, and 1:1, 1:N, M:N cardinalities.
- Provide live interactive **SQL Lab** (joins, subqueries, correlated `NOT EXISTS`, views, `EXPLAIN`, `COMMIT`/`ROLLBACK`) and **MongoDB Lab** (CRUD, operators, aggregation pipelines).
- **Out of Scope / Limitations:** Payment records are simulated demonstration deposits (no real payment gateway). The dining floor is a responsive shape-based grid rather than a drag-and-drop CAD floor plan. No production authentication or public internet exposure is intended.

## 4. Functional & Non-Functional Requirements
### Functional Requirements
1. Register customers with automatic 1:1 `CustomerProfile` creation via trigger.
2. Create reservations with date/time interval, party size, booking source, and special requests.
3. Inspect eligible tables and assign tables using row-level locking (`FOR UPDATE`) and half-open interval overlap prevention (`existing_start < requested_end AND existing_end > requested_start`).
4. Transition reservations through `Pending → Confirmed → Seated → Completed / Cancelled / No-show` with automatic `ReservationAudit` logging.
5. Record simulated deposits and automatically flag `RefundPending` on cancellation.
6. Execute categorized SQL queries, controlled transaction rollbacks, and MongoDB CRUD/aggregation operations.

### Non-Functional Requirements
- Parameterized SQL queries and allowlisted dynamic table identifiers.
- Environment-based database credentials (`.env` excluded from git).
- Local Windows PowerShell execution without requiring Docker.
- Responsive UI across desktop, tablet, and mobile viewports.

## 5. Technology Stack
- **Backend:** Python 3, Flask 3.x, `mysql-connector-python`, `pymongo`
- **Relational Database:** MySQL 8.0 (`tableledger`)
- **Document Database:** MongoDB (`reserve`)
- **Frontend:** HTML5, CSS3, Vanilla JavaScript, Custom SVG Diagrams

## 6. System Architecture
`Browser Frontend (HTML/CSS/JS)` → `REST JSON` → `Flask API (:8000)` → `MySQL 8.0 (tableledger)` + `MongoDB (reserve)`.
- **MySQL 8.0** owns authoritative transactional entities (`Restaurant`, `DiningTable`, `Customer`, `CustomerProfile`, `Reservation`, `TableAssignment`, `Payment`, `ReservationAudit`).
- **MongoDB** owns flexible semi-structured documents (`restaurant_details` with embedded `menu` arrays, `customer_reviews`), referencing MySQL `restaurant_id`.

## 7. Data Dictionary (8 Base Relations + 3 Views)

| Table | Classification | Primary Key | Key Constraints & Foreign Keys |
|---|---|---|---|
| `Restaurant` | Strong Entity | `id` | `UNIQUE(name, location)`, `opening_time`, `closing_time` |
| `DiningTable` | Strong Entity (Alt Key) | `id` | `FK restaurant_id → Restaurant(id)`, `UNIQUE(restaurant_id, table_number)`, `CHECK(capacity > 0)` |
| `Customer` | Strong Entity | `id` | `UNIQUE(email)` |
| `CustomerProfile` | 1:1 Dependent Entity | `customer_id` | `PK = FK customer_id → Customer(id) ON DELETE CASCADE` |
| `Reservation` | Associative Entity (M:N) | `id` | `FK customer_id`, `FK restaurant_id`, `CHECK(end_time > start_time)`, `CHECK(party_size > 0)`, `INDEX ix_slot` |
| `TableAssignment` | 1:0..1 / 1:N Associative | `reservation_id` | `PK = FK reservation_id → Reservation(id)`, `FK table_id → DiningTable(id)`, `INDEX ix_table` |
| `Payment` | Dependent Entity | `id` | `FK reservation_id → Reservation(id)`, `CHECK(amount >= 0)` |
| `ReservationAudit` | Genuine Weak Entity | `(reservation_id, change_no)` | `FK reservation_id → Reservation(id) ON DELETE CASCADE`; `change_no` is partial key |

**Views:** `BookingDetails`, `RestaurantCounts`, `ActiveAssignments`.

## 8. Functional Dependencies & Normalization (1NF → 2NF → 3NF)
- **Functional Dependencies:**
  - `Restaurant`: `id → name, location, cuisine, phone, opening_time, closing_time`; `(name, location) → id, ...`
  - `DiningTable`: `id → restaurant_id, table_number, capacity, shape, status`; `(restaurant_id, table_number) → id, ...`
  - `Customer`: `id → name, email, phone, created_at`; `email → id, name, phone, created_at`
  - `Reservation`: `id → customer_id, restaurant_id, start_time, end_time, party_size, status, booking_source, special_requests`
  - `ReservationAudit`: `(reservation_id, change_no) → old_status, new_status, changed_at`
- **1NF:** All repeating groups (multiple payments, table assignments) are factored into atomic rows; every column holds scalar values.
- **2NF:** Single-attribute PK tables cannot have partial dependencies. In `ReservationAudit`, whose PK is composite `(reservation_id, change_no)`, `old_status`, `new_status`, and `changed_at` depend on the *entire* composite key.
- **3NF:** Descriptive customer and restaurant attributes live in `Customer` and `Restaurant`, not `Reservation`, eliminating transitive dependencies and insertion/update/deletion anomalies.

## 9. Triggers, Stored Procedures & Transactions
- **4 Triggers:**
  1. `CreateCustomerProfile` (`AFTER INSERT ON Customer`): auto-creates 1:1 `CustomerProfile`.
  2. `ValidateTableAssignment` (`BEFORE INSERT ON TableAssignment`): validates Active status, same restaurant, `capacity >= party_size`, `Pending` status, and half-open interval overlap (`r.start_time < n.end_time AND r.end_time > n.start_time`).
  3. `ValidateReservationUpdate` (`BEFORE UPDATE ON Reservation`): enforces valid state machine transitions and prevents direct schedule tampering.
  4. `AuditReservationStatus` (`AFTER UPDATE ON Reservation`): appends `(reservation_id, MAX(change_no)+1, OLD.status, NEW.status)` into `ReservationAudit`.
- **4 Stored Procedures:** `CreateReservation`, `AssignTable` (with `START TRANSACTION`, `SELECT ... FOR UPDATE`, `COMMIT`, `ROLLBACK` handler), `CancelReservation`, `CompleteReservation`.

## 10. Indexing & Query Optimization
- `Reservation.ix_slot (restaurant_id, start_time, end_time, status)` accelerates interval availability and restaurant schedule queries via leftmost-prefix B-Tree range scans (`EXPLAIN` shows `key = ix_slot`).
- `TableAssignment.ix_table (table_id)` accelerates `NOT EXISTS` conflict checks per dining table.

## 11. MongoDB Operations
- **CRUD:** `find`, `findOne`, `insertOne` (`$push` embedded menu items), `insertMany`, `updateOne` (`$set` positional), `updateMany` (`$gte`, `$inc`), `deleteOne` (`$pull`), `deleteMany`.
- **Operators:** `$elemMatch`, `$in`, `$and`, `$or`, `$exists`, `$regex`, `$ne`, `$lt`, `$gte`.
- **Aggregation:** `$unwind: "$menu"` → `$match` → `$group` (avg/min/max/count) → `$project` → `$sort` → `$limit`.

## 12. Viva Questions & Answers
1. **Why is `ReservationAudit` a weak entity?** Its primary key `(reservation_id, change_no)` depends on the owner `Reservation.id` plus partial key `change_no`.
2. **How is 1:1 enforced between `Customer` and `CustomerProfile`?** `CustomerProfile.customer_id` is both `PRIMARY KEY` and `FOREIGN KEY`, preventing multiple profiles per customer, while `CreateCustomerProfile` trigger ensures every customer gets one.
3. **Why use `start_time < req_end AND end_time > req_start`?** Half-open interval overlap allows back-to-back bookings (e.g., 18:00–19:00 and 19:00–20:00) without false conflicts.
4. **How do you prevent concurrent double-booking?** `AssignTable` wraps the check and insert in a `START TRANSACTION` block and locks the `DiningTable` row with `SELECT ... FOR UPDATE`.
5. **Why use both MySQL and MongoDB?** MySQL guarantees ACID consistency for reservations and payments; MongoDB handles evolving nested menus and reviews without schema migrations.

## 13. Requirement Traceability Matrix (RTM)

| Requirement | Implementation Artifact | Verification |
|---|---|---|
| 8 Normalized Tables + 3 Views | `sql/schema.sql`, `sql/migrate.py` | `GET /api/design`, `GET /api/records` |
| 4 Triggers & 4 Stored Procedures | `sql/schema.sql`, `app.py` | `POST /api/write`, `POST /api/lab/sandbox` |
| Overlap & Concurrency Safety | `AssignTable` (`FOR UPDATE`) + `ValidateTableAssignment` | `tests/e2e.py` concurrent thread test |
| 21+ Categorized SQL Queries | `queries.py`, `GET /api/query` | SQL Lab UI & `tests/e2e.py` |
| MongoDB CRUD, Operators, Aggregation | `app.py` (`/api/mongo`) | MongoDB Lab UI & `tests/e2e.py` |
| Chen ER & Crow's Foot Diagrams | `static/diagrams.js`, `static/design_studio.js` | Database Design Studio UI + SVG export |
| Faculty Demo Guide & Docs | `static/demo_guide.js`, `docs/ACADEMIC_REPORT.md` | Demo Guide page |
