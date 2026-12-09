# Reserve - Windows PowerShell Local Startup Script (No Docker Required)
$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=== Reserve - Dining Intelligence Platform ===" -ForegroundColor Cyan

# 1. Check Python
$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) {
    Write-Host "[ERROR] Python not found in PATH." -ForegroundColor Red
    exit 1
}
$pyVer = & python --version
Write-Host "[OK] Python: $pyVer" -ForegroundColor Green

# 2. Check required packages
& python -c "import flask, mysql.connector, pymongo" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[INFO] Installing requirements from requirements.txt..." -ForegroundColor Yellow
    & python -m pip install -r requirements.txt
}
Write-Host "[OK] Python dependencies verified (Flask, mysql-connector-python, pymongo)" -ForegroundColor Green

# 3. Check .env
if (-not (Test-Path ".env")) {
    Write-Host "[WARN] .env file not found. Copying .env.example to .env..." -ForegroundColor Yellow
    Copy-Item ".env.example" ".env"
    Write-Host "[ACTION REQUIRED] Edit .env and set MYSQL_USER and MYSQL_PASSWORD for database 'tableledger', then re-run .\start.ps1." -ForegroundColor Red
    exit 1
}

# 4. Validate MySQL & MongoDB independently
$checkScript = @'
from app import load_env_file, connect, get_mongo_db, mysql_config
from sql.migrate import migrate_schema
load_env_file()
try:
    c = connect()
    dbn = mysql_config()["database"]
    actions = migrate_schema(c, dbn)
    cur = c.cursor()
    cur.execute("SHOW TABLES")
    tbls = [r[0] for r in cur.fetchall()]
    print(f"[OK] MySQL connected ({len(tbls)} tables/views in {dbn})")
    for a in actions:
        print(f"     - {a}")
    c.close()
except Exception as e:
    print(f"[ERROR] MySQL check failed: {e}")
    raise SystemExit(1)

try:
    mc, mdb = get_mongo_db()
    v = mc.server_info().get("version")
    print(f"[OK] MongoDB connected (v{v})")
    mc.close()
except Exception as e:
    print(f"[WARN] MongoDB unavailable ({e}). MySQL operations will still run.")
'@

$checkScript | & python -
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "MySQL verification failed. Check .env credentials and ensure MySQL80 service is running." -ForegroundColor Red
    exit 1
}

# 5. Start Flask on port 8000
Write-Host ""
Write-Host "Starting Reserve on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
& python app.py
