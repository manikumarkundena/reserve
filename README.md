# Reservé — Restaurant Reservation & Dining Intelligence Platform

**Academic Problem Statement:** Restaurant Reservation and Table Management System  
**Tech Stack:** Python Flask · HTML5 / CSS3 / Vanilla JS · MySQL 8.0 (`tableledger`) · MongoDB (`reserve`)

Reservé is both a multi-restaurant hospitality operations workspace and a complete DBMS academic microproject demonstrating relational modeling (1NF–3NF), Chen ER & Crow's Foot schema diagrams, triggers, stored procedures, row-locked transactions, indexing/EXPLAIN, and MongoDB CRUD/aggregation.

## Local Setup (No Docker Required)

1. **Ensure MySQL 8.0 and MongoDB are running** (or use a MongoDB Atlas URI).
2. **Configure environment variables:**
   ```powershell
   Copy-Item .env.example .env
   ```
   Edit `.env` and set `MYSQL_USER` and `MYSQL_PASSWORD` for your local `tableledger` database.
   - To use local MongoDB: `MONGO_URL=mongodb://localhost:27017`
   - To use MongoDB Atlas: `MONGO_URL=mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
3. **Initialize or migrate schema (optional if `tableledger` already exists):**
   - Fresh install: run `sql/schema.sql` in MySQL Workbench or MySQL CLI.
   - Existing `tableledger` database: open **DB Status** in the workspace (`/app`) and run **Migrate & Seed** (runs idempotent `sql/migrate.py` without erasing existing data).
4. **Start the application:**
   ```powershell
   .\start.ps1
   ```
   Then open **http://127.0.0.1:8000/** (public landing page) or **http://127.0.0.1:8000/app** (operational workspace & Database Studio).

## Key Features

- **Operations:** Overview KPIs, Reservations (Create, Check Eligible Tables, Row-Locked Assign, Seat, Complete, Cancel, No-show), Interactive Dining Floor (half-open interval availability & table details drawer), Restaurants, Customers (auto-profile trigger), Demo Payments, Analytics.
- **Database Studio:** SQL Lab (21+ categorized queries + controlled Triggers/Transactions/DML sandbox), MongoDB Lab (CRUD, `$elemMatch`/`$in`/`$and`/`$or`/`$regex`, `$unwind`→`$group`→`$sort` aggregation), Database Design Studio (Chen ER, Crow's Foot Schema, Entity Dictionary, Relationship Inventory, 1NF–3NF Normalization, Constraints, Routines, Architecture), Records Explorer, and Faculty Demo Guide.

## Verification & Tests

Run the automated end-to-end test suite while the server is running on port 8000:
```powershell
python tests/e2e.py
```

## Documentation

Full academic report, data dictionary, functional dependencies, normalization proof, viva Q&A, and traceability matrix are available in [`docs/ACADEMIC_REPORT.md`](docs/ACADEMIC_REPORT.md).
