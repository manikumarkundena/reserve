"""Categorized SQL catalog and table allowlists for Reservé SQL Lab."""

TABLES = [
    "Restaurant",
    "DiningTable",
    "Customer",
    "CustomerProfile",
    "Reservation",
    "TableAssignment",
    "Payment",
    "ReservationAudit",
]

VIEWS = ["BookingDetails", "RestaurantCounts", "ActiveAssignments"]

ALL_RELATIONS = TABLES + VIEWS

SQL_CATALOG = [
    # --- 1. COMPLEX JOINS & REQUIRED QUERIES (Section 12) ---
    {
        "id": "booking-details-join",
        "title": "Reservation details with customer & restaurant",
        "category": "Joins",
        "subcategory": "3-Table INNER JOIN",
        "problem": "Retrieve a unified operational view of reservations with guest names, contact emails, restaurant names, and party sizes.",
        "tables": ["Reservation", "Customer", "Restaurant"],
        "sql": (
            "SELECT r.id AS reservation_id, c.name AS customer_name, c.email,\n"
            "       rt.name AS restaurant_name, rt.location,\n"
            "       r.start_time, r.end_time, r.party_size, r.status, r.booking_source\n"
            "FROM Reservation r\n"
            "INNER JOIN Customer c ON c.id = r.customer_id\n"
            "INNER JOIN Restaurant rt ON rt.id = r.restaurant_id\n"
            "ORDER BY r.start_time DESC;"
        ),
        "explanation": "Combines three normalized tables using foreign key joins so guest and restaurant details are displayed alongside each booking.",
        "clauses": "INNER JOIN matches rows with valid foreign keys; ORDER BY sorts newest reservations first.",
        "expected": "One row per reservation with resolved customer and restaurant names.",
        "viva": [
            "Why store customer_id instead of customer_name in Reservation? To satisfy 3NF and avoid update anomalies when a guest changes their phone or email."
        ],
    },
    {
        "id": "restaurant-booking-counts",
        "title": "Restaurant-wise reservation counts & revenue",
        "category": "Aggregates",
        "subcategory": "LEFT JOIN + GROUP BY",
        "problem": "Count total reservations, confirmed bookings, and paid revenue for every restaurant, including restaurants with zero bookings.",
        "tables": ["Restaurant", "Reservation", "Payment"],
        "sql": (
            "SELECT rt.id, rt.name, rt.location,\n"
            "       COUNT(DISTINCT r.id) AS total_reservations,\n"
            "       SUM(CASE WHEN r.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_count,\n"
            "       COALESCE(SUM(CASE WHEN p.payment_status = 'Paid' THEN p.amount ELSE 0 END), 0) AS paid_revenue\n"
            "FROM Restaurant rt\n"
            "LEFT JOIN Reservation r ON r.restaurant_id = rt.id\n"
            "LEFT JOIN Payment p ON p.reservation_id = r.id\n"
            "GROUP BY rt.id, rt.name, rt.location\n"
            "ORDER BY total_reservations DESC;"
        ),
        "explanation": "Uses LEFT JOIN so restaurants with zero bookings still appear with 0 instead of being dropped.",
        "clauses": "COUNT(DISTINCT r.id) prevents double-counting if multiple payments exist; COALESCE converts NULL revenue to 0.",
        "expected": "One summary row per restaurant.",
        "viva": [
            "Why LEFT JOIN instead of INNER JOIN? INNER JOIN would omit restaurants that have not yet received any reservations."
        ],
    },
    {
        "id": "customers-above-avg-bookings",
        "title": "Customers whose reservation count exceeds average",
        "category": "Subqueries",
        "subcategory": "Nested Non-Correlated Subquery",
        "problem": "Identify loyal guests whose total number of reservations is strictly greater than the average reservations per customer.",
        "tables": ["Customer", "Reservation"],
        "sql": (
            "SELECT c.id, c.name, c.email, COUNT(r.id) AS booking_count\n"
            "FROM Customer c\n"
            "LEFT JOIN Reservation r ON r.customer_id = c.id\n"
            "GROUP BY c.id, c.name, c.email\n"
            "HAVING COUNT(r.id) > (\n"
            "    SELECT AVG(cnt)\n"
            "    FROM (\n"
            "        SELECT COUNT(r2.id) AS cnt\n"
            "        FROM Customer c2\n"
            "        LEFT JOIN Reservation r2 ON r2.customer_id = c2.id\n"
            "        GROUP BY c2.id\n"
            "    ) AS per_customer\n"
            ")\n"
            "ORDER BY booking_count DESC;"
        ),
        "explanation": "The inner derived table computes each customer's booking count, the middle subquery computes the overall average, and HAVING filters customers above that average.",
        "clauses": "HAVING filters grouped rows after aggregation; the subquery is non-correlated because it executes independently once.",
        "expected": "Repeat customers with above-average reservation counts.",
        "viva": [
            "Is this correlated or non-correlated? Non-correlated: the inner query does not reference the outer Customer row `c`."
        ],
    },
    {
        "id": "restaurants-above-avg-revenue",
        "title": "Restaurants with revenue above calculated average",
        "category": "Subqueries",
        "subcategory": "Non-Correlated Subquery on View",
        "problem": "Find restaurants whose total paid revenue exceeds the average revenue across all restaurants.",
        "tables": ["Restaurant", "Reservation", "Payment", "RestaurantCounts"],
        "sql": (
            "SELECT id, name, location, bookings, total_revenue\n"
            "FROM RestaurantCounts\n"
            "WHERE total_revenue > (\n"
            "    SELECT AVG(total_revenue) FROM RestaurantCounts\n"
            ")\n"
            "ORDER BY total_revenue DESC;"
        ),
        "explanation": "Queries the RestaurantCounts view and compares each restaurant's revenue against the scalar average returned by the non-correlated subquery.",
        "clauses": "Single-row scalar subquery returns one number; WHERE filters rows exceeding it.",
        "expected": "High-performing restaurants above the portfolio average.",
        "viva": [
            "What happens if the inner query returns more than one row with `>`? MySQL raises Error 1242 (Subquery returns more than 1 row)."
        ],
    },
    {
        "id": "customers-never-reserved",
        "title": "Customers who have never made a reservation",
        "category": "Subqueries",
        "subcategory": "Correlated NOT EXISTS",
        "problem": "Find registered guests who have zero reservations so staff can send a welcome dining invitation.",
        "tables": ["Customer", "Reservation"],
        "sql": (
            "SELECT c.id, c.name, c.email, c.phone\n"
            "FROM Customer c\n"
            "WHERE NOT EXISTS (\n"
            "    SELECT 1\n"
            "    FROM Reservation r\n"
            "    WHERE r.customer_id = c.id\n"
            ");"
        ),
        "explanation": "For each outer Customer row `c`, the inner query checks whether any Reservation exists with `r.customer_id = c.id`. If none exists, `NOT EXISTS` is true.",
        "clauses": "Correlated subquery references `c.id` from the outer query; short-circuits on the first matching row.",
        "expected": "Customers with no rows in Reservation (e.g., Priya Menon in demo data).",
        "viva": [
            "Why prefer NOT EXISTS over NOT IN? NOT IN fails silently (returns empty set) if the subquery contains any NULL value."
        ],
    },
    {
        "id": "available-tables-interval",
        "title": "Available tables for interval (Correlated NOT EXISTS)",
        "category": "Subqueries",
        "subcategory": "Correlated Anti-Join",
        "problem": "Find all active dining tables seating at least 4 guests that are free tonight between 19:00 and 20:30.",
        "tables": ["DiningTable", "TableAssignment", "Reservation", "Restaurant"],
        "sql": (
            "SELECT t.id, rt.name AS restaurant, t.table_number, t.capacity, t.shape\n"
            "FROM DiningTable t\n"
            "JOIN Restaurant rt ON rt.id = t.restaurant_id\n"
            "WHERE t.status = 'Active'\n"
            "  AND t.capacity >= 4\n"
            "  AND NOT EXISTS (\n"
            "      SELECT 1\n"
            "      FROM TableAssignment a\n"
            "      JOIN Reservation r ON r.id = a.reservation_id\n"
            "      WHERE a.table_id = t.id\n"
            "        AND r.status IN ('Confirmed', 'Seated')\n"
            "        AND r.start_time < TIMESTAMP(CURRENT_DATE, '20:30:00')\n"
            "        AND r.end_time > TIMESTAMP(CURRENT_DATE, '19:00:00')\n"
            "  )\n"
            "ORDER BY rt.name, t.table_number;"
        ),
        "explanation": "Evaluates each table `t` against active assignments using the half-open interval overlap condition `existing_start < requested_end AND existing_end > requested_start`.",
        "clauses": "Correlated `a.table_id = t.id` checks conflicts per table; boundary-touching bookings (ending at 19:00 or starting at 20:30) do NOT conflict.",
        "expected": "Only active tables with capacity >= 4 and zero overlapping active reservations.",
        "viva": [
            "Why `<` and `>` instead of `<=` and `>=`? Strict inequalities allow back-to-back bookings at 19:00 without false conflicts."
        ],
    },
    {
        "id": "restaurants-min-confirmed",
        "title": "Restaurants with >= 1 confirmed reservation",
        "category": "Aggregates",
        "subcategory": "GROUP BY + HAVING",
        "problem": "List restaurants that currently have at least one Confirmed reservation.",
        "tables": ["Restaurant", "Reservation"],
        "sql": (
            "SELECT rt.id, rt.name, COUNT(r.id) AS confirmed_reservations\n"
            "FROM Restaurant rt\n"
            "JOIN Reservation r ON r.restaurant_id = rt.id\n"
            "WHERE r.status = 'Confirmed'\n"
            "GROUP BY rt.id, rt.name\n"
            "HAVING COUNT(r.id) >= 1\n"
            "ORDER BY confirmed_reservations DESC;"
        ),
        "explanation": "WHERE filters rows to Confirmed status before grouping; HAVING filters the resulting restaurant groups.",
        "clauses": "WHERE runs before GROUP BY; HAVING runs after GROUP BY.",
        "expected": "Restaurants with confirmed bookings.",
        "viva": [
            "What is the difference between WHERE and HAVING? WHERE filters individual rows before aggregation; HAVING filters aggregated groups."
        ],
    },
    {
        "id": "customers-multiple-restaurants",
        "title": "Customers who reserved at multiple restaurants",
        "category": "Aggregates",
        "subcategory": "M:N Relationship Analysis",
        "problem": "Find guests who have booked tables at 2 or more distinct restaurants across the platform.",
        "tables": ["Customer", "Reservation", "Restaurant"],
        "sql": (
            "SELECT c.id, c.name, c.email,\n"
            "       COUNT(DISTINCT r.restaurant_id) AS distinct_restaurants,\n"
            "       COUNT(r.id) AS total_bookings\n"
            "FROM Customer c\n"
            "JOIN Reservation r ON r.customer_id = c.id\n"
            "GROUP BY c.id, c.name, c.email\n"
            "HAVING COUNT(DISTINCT r.restaurant_id) >= 2\n"
            "ORDER BY distinct_restaurants DESC;"
        ),
        "explanation": "Demonstrates the M:N relationship between Customer and Restaurant resolved through Reservation.",
        "clauses": "COUNT(DISTINCT r.restaurant_id) counts unique restaurants visited per customer.",
        "expected": "Multi-restaurant diners (e.g., Karthik Iyer in demo data).",
        "viva": [
            "How is M:N between Customer and Restaurant represented in MySQL? Through the associative entity Reservation containing foreign keys to both."
        ],
    },
    {
        "id": "highest-utilization-tables",
        "title": "Tables with highest historical utilization",
        "category": "Subqueries",
        "subcategory": "Correlated >= ALL Subquery",
        "problem": "Find the most frequently assigned dining table(s) within each restaurant.",
        "tables": ["DiningTable", "TableAssignment", "Restaurant"],
        "sql": (
            "SELECT rt.name AS restaurant, t.id AS table_id, t.table_number, t.capacity,\n"
            "       COUNT(a.reservation_id) AS assignment_count\n"
            "FROM DiningTable t\n"
            "JOIN Restaurant rt ON rt.id = t.restaurant_id\n"
            "LEFT JOIN TableAssignment a ON a.table_id = t.id\n"
            "GROUP BY rt.name, t.id, t.restaurant_id, t.table_number, t.capacity\n"
            "HAVING COUNT(a.reservation_id) >= ALL (\n"
            "    SELECT COUNT(a2.reservation_id)\n"
            "    FROM DiningTable t2\n"
            "    LEFT JOIN TableAssignment a2 ON a2.table_id = t2.id\n"
            "    WHERE t2.restaurant_id = t.restaurant_id\n"
            "    GROUP BY t2.id\n"
            ")\n"
            "ORDER BY assignment_count DESC;"
        ),
        "explanation": "Compares each table's assignment count against all tables in the same restaurant (`t2.restaurant_id = t.restaurant_id`).",
        "clauses": "`>= ALL` succeeds when a table's count is greater than or equal to every peer table in its restaurant.",
        "expected": "Top-utilized table(s) per restaurant.",
        "viva": [
            "Why is `t2.restaurant_id = t.restaurant_id` needed? It scopes the comparison to tables within the same restaurant, making the subquery correlated."
        ],
    },
    {
        "id": "restaurant-cancellation-rates",
        "title": "Restaurant-wise cancellation rates",
        "category": "Aggregates",
        "subcategory": "Conditional Aggregation",
        "problem": "Calculate total bookings, cancelled bookings, and cancellation percentage for each restaurant.",
        "tables": ["Restaurant", "Reservation"],
        "sql": (
            "SELECT rt.id, rt.name,\n"
            "       COUNT(r.id) AS total_bookings,\n"
            "       SUM(CASE WHEN r.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled_count,\n"
            "       ROUND(100.0 * SUM(CASE WHEN r.status = 'Cancelled' THEN 1 ELSE 0 END) / NULLIF(COUNT(r.id), 0), 2) AS cancellation_rate_pct\n"
            "FROM Restaurant rt\n"
            "LEFT JOIN Reservation r ON r.restaurant_id = rt.id\n"
            "GROUP BY rt.id, rt.name\n"
            "ORDER BY cancellation_rate_pct DESC;"
        ),
        "explanation": "Computes cancellation KPIs safely using `NULLIF(..., 0)` to avoid division-by-zero when a restaurant has no bookings.",
        "clauses": "CASE expression inside SUM performs conditional counting; ROUND formats to 2 decimal places.",
        "expected": "Cancellation percentage per restaurant.",
        "viva": [
            "Why use NULLIF(COUNT(r.id), 0)? To prevent division-by-zero errors on restaurants with 0 reservations."
        ],
    },
    # --- 2. ADDITIONAL JOINS & SUBQUERIES ---
    {
        "id": "table-schedules-left-join",
        "title": "All tables with optional scheduled bookings",
        "category": "Joins",
        "subcategory": "Multi-table LEFT JOIN",
        "problem": "Inspect all dining tables and any reservations assigned to them, preserving unassigned tables.",
        "tables": ["DiningTable", "TableAssignment", "Reservation"],
        "sql": (
            "SELECT t.id AS table_id, t.restaurant_id, t.table_number, t.capacity,\n"
            "       a.reservation_id, r.start_time, r.end_time, r.status\n"
            "FROM DiningTable t\n"
            "LEFT JOIN TableAssignment a ON a.table_id = t.id\n"
            "LEFT JOIN Reservation r ON r.id = a.reservation_id\n"
            "ORDER BY t.restaurant_id, t.table_number;"
        ),
        "explanation": "Chained LEFT JOINs preserve every DiningTable even when no TableAssignment exists.",
        "clauses": "Unmatched right-side columns appear as NULL.",
        "expected": "All dining tables with NULL reservation columns where unassigned.",
        "viva": ["What happens if you put `r.status = 'Confirmed'` in WHERE instead of ON? It turns the LEFT JOIN into an INNER JOIN."],
    },
    {
        "id": "self-join-same-restaurant-peers",
        "title": "Pairwise tables in the same restaurant (Self Join)",
        "category": "Joins",
        "subcategory": "SELF JOIN",
        "problem": "Find pairs of distinct tables in the same restaurant whose combined capacity can accommodate a large group of 10+ guests.",
        "tables": ["DiningTable", "Restaurant"],
        "sql": (
            "SELECT rt.name AS restaurant,\n"
            "       t1.table_number AS table_a, t1.capacity AS cap_a,\n"
            "       t2.table_number AS table_b, t2.capacity AS cap_b,\n"
            "       (t1.capacity + t2.capacity) AS combined_capacity\n"
            "FROM DiningTable t1\n"
            "JOIN DiningTable t2 ON t1.restaurant_id = t2.restaurant_id AND t1.table_number < t2.table_number\n"
            "JOIN Restaurant rt ON rt.id = t1.restaurant_id\n"
            "WHERE t1.status = 'Active' AND t2.status = 'Active'\n"
            "  AND (t1.capacity + t2.capacity) >= 10\n"
            "ORDER BY rt.name, combined_capacity;"
        ),
        "explanation": "Joins DiningTable to itself (`t1` and `t2`) to find complementary table pairs in the same restaurant without duplicate symmetric pairs (`t1.table_number < t2.table_number`).",
        "clauses": "`t1.table_number < t2.table_number` avoids pairing a table with itself or listing (A,B) and (B,A).",
        "expected": "Valid adjacent-merge candidates for large parties.",
        "viva": ["Why use `t1.id < t2.id` in a self-join? To eliminate self-pairs and reverse duplicates."],
    },
    {
        "id": "relational-division-all-restaurants",
        "title": "Customers who completed dining at every restaurant",
        "category": "Subqueries",
        "subcategory": "Relational Division (Double NOT EXISTS)",
        "problem": "Find VIP guests who have completed at least one reservation at EVERY restaurant in the system.",
        "tables": ["Customer", "Restaurant", "Reservation"],
        "sql": (
            "SELECT c.id, c.name, c.email\n"
            "FROM Customer c\n"
            "WHERE NOT EXISTS (\n"
            "    SELECT 1\n"
            "    FROM Restaurant rt\n"
            "    WHERE NOT EXISTS (\n"
            "        SELECT 1\n"
            "        FROM Reservation r\n"
            "        WHERE r.customer_id = c.id\n"
            "          AND r.restaurant_id = rt.id\n"
            "          AND r.status = 'Completed'\n"
            "    )\n"
            ");"
        ),
        "explanation": "Implements relational division: 'There does not exist a restaurant where this customer does NOT have a Completed reservation.'",
        "clauses": "Double nested `NOT EXISTS` expresses universal quantification (FOR ALL) in SQL.",
        "expected": "Customers who have completed bookings at every listed restaurant (empty if none visited all).",
        "viva": ["How do you express 'FOR ALL' in SQL without a FORALL keyword? Using double negation with `NOT EXISTS ... NOT EXISTS`."],
    },
    # --- 3. FUNDAMENTALS ---
    {
        "id": "fundamental-where-orderby",
        "title": "Confirmed bookings (SELECT, WHERE, ORDER BY)",
        "category": "Fundamentals",
        "subcategory": "Filtering & Sorting",
        "problem": "List all confirmed reservations ordered chronologically by arrival time.",
        "tables": ["Reservation"],
        "sql": "SELECT id, customer_id, restaurant_id, start_time, end_time, party_size, status\nFROM Reservation\nWHERE status = 'Confirmed'\nORDER BY start_time ASC\nLIMIT 25;",
        "explanation": "Demonstrates basic projection (SELECT), selection (WHERE), sorting (ORDER BY), and row limiting (LIMIT).",
        "clauses": "WHERE filters before sorting; LIMIT caps output size.",
        "expected": "Confirmed reservations sorted earliest-first.",
        "viva": ["What is the logical execution order of SELECT, FROM, WHERE, ORDER BY, LIMIT? FROM -> WHERE -> SELECT -> ORDER BY -> LIMIT."],
    },
    {
        "id": "fundamental-distinct",
        "title": "Unique restaurant cities (DISTINCT)",
        "category": "Fundamentals",
        "subcategory": "Duplicate Elimination",
        "problem": "List all unique cities where Reservé partner restaurants operate.",
        "tables": ["Restaurant"],
        "sql": "SELECT DISTINCT location FROM Restaurant ORDER BY location;",
        "explanation": "DISTINCT removes duplicate location values from the result set.",
        "clauses": "DISTINCT applies across all selected columns.",
        "expected": "Unique city names.",
        "viva": ["Does DISTINCT treat multiple NULLs as one? Yes, in SQL DISTINCT groups all NULLs together."],
    },
    {
        "id": "fundamental-between-in",
        "title": "Mid-to-large tables (BETWEEN & IN)",
        "category": "Fundamentals",
        "subcategory": "Range & Set Membership",
        "problem": "Find active Round or Booth tables with seating capacity between 4 and 8.",
        "tables": ["DiningTable"],
        "sql": "SELECT id, restaurant_id, table_number, capacity, shape\nFROM DiningTable\nWHERE capacity BETWEEN 4 AND 8\n  AND shape IN ('Round', 'Booth', 'Rectangle')\n  AND status = 'Active';",
        "explanation": "BETWEEN is inclusive of both endpoints (4 and 8); IN checks membership in a discrete set.",
        "clauses": "`BETWEEN 4 AND 8` is equivalent to `>= 4 AND <= 8`.",
        "expected": "Active tables seating 4 to 8 guests.",
        "viva": ["Is BETWEEN inclusive or exclusive? Inclusive of both lower and upper bounds."],
    },
    {
        "id": "fundamental-like-isnull",
        "title": "Pattern matching & NULL handling (LIKE, IS NULL)",
        "category": "Fundamentals",
        "subcategory": "LIKE & IS NULL",
        "problem": "Find reservations where the guest did not enter any special requests (IS NULL) or customers whose name starts with 'A'.",
        "tables": ["Reservation", "Customer"],
        "sql": (
            "SELECT r.id, c.name, r.start_time, r.special_requests\n"
            "FROM Reservation r\n"
            "JOIN Customer c ON c.id = r.customer_id\n"
            "WHERE r.special_requests IS NULL OR c.name LIKE 'A%'\n"
            "ORDER BY r.id;"
        ),
        "explanation": "NULL cannot be compared with `= NULL`; SQL requires `IS NULL`. `LIKE 'A%'` matches any string starting with 'A'.",
        "clauses": "`%` matches zero or more characters; `_` matches exactly one character.",
        "expected": "Reservations with NULL special_requests or customer names beginning with A.",
        "viva": ["Why does `special_requests = NULL` return no rows? Because any comparison with NULL evaluates to UNKNOWN, not TRUE."],
    },
    {
        "id": "fundamental-aggregates",
        "title": "Platform booking summary (COUNT, AVG, MIN, MAX, SUM)",
        "category": "Aggregates",
        "subcategory": "Summary Statistics",
        "problem": "Compute overall reservation count, average party size, smallest party, largest party, and total expected guests.",
        "tables": ["Reservation"],
        "sql": (
            "SELECT COUNT(*) AS total_bookings,\n"
            "       ROUND(AVG(party_size), 2) AS avg_party_size,\n"
            "       MIN(party_size) AS smallest_party,\n"
            "       MAX(party_size) AS largest_party,\n"
            "       SUM(party_size) AS total_guests\n"
            "FROM Reservation;"
        ),
        "explanation": "Aggregates all rows in Reservation into a single summary row.",
        "clauses": "Aggregate functions ignore NULL values (except COUNT(*)).",
        "expected": "Single row with 5 summary metrics.",
        "viva": ["Difference between COUNT(*) and COUNT(column)? COUNT(*) counts all rows including NULLs; COUNT(column) skips NULLs."],
    },
    # --- 4. ADVANCED CONCEPTS (Views, EXPLAIN, Indexes, Audit) ---
    {
        "id": "advanced-view-bookingdetails",
        "title": "Querying BookingDetails View",
        "category": "Advanced",
        "subcategory": "SQL View",
        "problem": "Read the pre-joined BookingDetails view that abstracts Reservation, Customer, Restaurant, TableAssignment, and DiningTable.",
        "tables": ["BookingDetails"],
        "sql": "SELECT id, customer, restaurant, table_number, start_time, party_size, status\nFROM BookingDetails\nORDER BY start_time DESC;",
        "explanation": "Views encapsulate complex multi-table joins into a virtual relation for reuse and cleaner application queries.",
        "clauses": "Queries against a view are merged with the view's SELECT definition by the optimizer.",
        "expected": "Formatted booking ledger with assigned table numbers.",
        "viva": ["Does a standard MySQL view store data physically? No, it stores only the query definition; data comes from base tables dynamically."],
    },
    {
        "id": "advanced-explain-index",
        "title": "Query Optimizer Plan (EXPLAIN on ix_slot)",
        "category": "Advanced",
        "subcategory": "Indexing & EXPLAIN",
        "problem": "Inspect how MySQL uses the composite index `ix_slot (restaurant_id, start_time, end_time, status)` to filter time-window queries.",
        "tables": ["Reservation"],
        "sql": "EXPLAIN SELECT id, start_time, end_time, status\nFROM Reservation\nWHERE restaurant_id = 1 AND start_time >= CURRENT_DATE;",
        "explanation": "EXPLAIN outputs the optimizer's execution plan, showing `type`, `possible_keys`, `key`, `rows`, and `Extra`.",
        "clauses": "Composite index `ix_slot` follows leftmost-prefix matching on `restaurant_id` and `start_time`.",
        "expected": "Execution plan row showing `key = ix_slot` and `type = range` (or `ref`).",
        "viva": [
            "Why is `restaurant_id` first in `ix_slot`? Because queries almost always filter by a specific restaurant first, then by time range (leftmost prefix rule)."
        ],
    },
    {
        "id": "advanced-audit-history",
        "title": "Weak Entity Audit Trail (ReservationAudit)",
        "category": "Advanced",
        "subcategory": "Weak Entity & Trigger Output",
        "problem": "Inspect status transitions automatically recorded by the `AuditReservationStatus` trigger in the weak entity `ReservationAudit`.",
        "tables": ["ReservationAudit", "Reservation"],
        "sql": (
            "SELECT ra.reservation_id, ra.change_no, ra.old_status, ra.new_status, ra.changed_at,\n"
            "       r.party_size, r.start_time\n"
            "FROM ReservationAudit ra\n"
            "JOIN Reservation r ON r.id = ra.reservation_id\n"
            "ORDER BY ra.reservation_id DESC, ra.change_no ASC;"
        ),
        "explanation": "ReservationAudit has composite PK `(reservation_id, change_no)` where `change_no` is a partial key dependent on `reservation_id`.",
        "clauses": "Populated automatically by `AFTER UPDATE ON Reservation` trigger whenever status changes.",
        "expected": "Chronological state transition history per reservation.",
        "viva": [
            "Why is ReservationAudit a genuine weak entity? Its primary key `(reservation_id, change_no)` includes the owner's PK and it cannot be uniquely identified without `reservation_id`."
        ],
    },
]
