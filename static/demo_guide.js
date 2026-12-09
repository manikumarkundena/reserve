/* Reservé — Faculty Presentation & Viva Demo Guide */
window.ReserveDemoGuide = (function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STEPS = [
    { id: 1, fast: true, page: 'Overview', title: 'Problem Statement & Live Overview', concept: 'Multi-restaurant ACID Operations', click: 'Open Overview dashboard and review KPIs.', explain: 'Reservé is a multi-restaurant reservation and table management system backed by MySQL 8.0 and MongoDB.', expected: 'Live counts, peak occupancy rate, restaurant performance, and recent audit activity.', query: 'SELECT * FROM RestaurantCounts ORDER BY bookings DESC;' },
    { id: 2, fast: false, page: 'Database design', title: 'Eight Normalized Relational Tables', concept: '3NF Schema & Entity Classification', click: 'Open Database Design → Entity Dictionary.', explain: '8 tables: Restaurant, DiningTable, Customer, CustomerProfile (1:1), Reservation (associative M:N), TableAssignment (1:0..1), Payment (1:N), ReservationAudit (weak entity).', expected: 'Live column definitions from INFORMATION_SCHEMA.', query: 'SHOW TABLES;' },
    { id: 3, fast: true, page: 'Database design', title: 'Conceptual ER Model (Chen Notation)', concept: 'Cardinalities, Weak Entity & Participation', click: 'Database Design → ER Model (toggle Compact / Detailed).', explain: 'Shows 1:1 Customer–Profile, M:N Customer–Restaurant via Reservation, and weak entity ReservationAudit with partial key change_no.', expected: 'Interactive zoomable/exportable Chen ER SVG diagram.', query: '-- Conceptual ER Model (Chen Notation)' },
    { id: 4, fast: false, page: 'Database design', title: 'Physical Relational Schema (Crow\'s Foot)', concept: 'PK, FK, UK & Crow\'s Foot Notation', click: 'Database Design → Relational Schema.', explain: 'Matches live MySQL tables, foreign keys, and indexes.', expected: 'Physical schema diagram + full DDL.', query: 'SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=\'tableledger\';' },
    { id: 5, fast: false, page: 'Database design', title: 'Normalization (1NF → 2NF → 3NF)', concept: 'Functional Dependencies & Anomaly Removal', click: 'Database Design → Normalization.', explain: 'Shows decomposition from unnormalized booking sheet to 3NF, evaluating composite keys and transitive dependencies.', expected: 'Structured 1NF/2NF/3NF breakdown.', query: '-- ReservationAudit(reservation_id, change_no) -> old_status, new_status, changed_at' },
    { id: 6, fast: true, page: 'Customers', title: 'Register Customer & Auto-Profile Trigger', concept: 'AFTER INSERT Trigger & 1:1 Shared PK', click: 'Customers → Fill Register Guest form → Submit.', explain: 'Inserting into Customer fires `CreateCustomerProfile` trigger, automatically creating a 1:1 CustomerProfile row.', expected: 'Toast confirmation + new row in both Customer and CustomerProfile.', query: 'INSERT INTO Customer(name, email, phone) VALUES (?, ?, ?);' },
    { id: 7, fast: true, page: 'Reservations', title: 'Create Reservation & Check Eligible Tables', concept: 'Stored Procedure + CHECK Constraints', click: 'Reservations → Create Booking → Check Available Tables.', explain: 'Calls `CreateReservation` stored procedure with `end_time > start_time` and `party_size > 0` checks.', expected: 'New Pending reservation created with OUT reservation_id.', query: 'CALL CreateReservation(cust_id, rest_id, start, end, party, source, req, @id);' },
    { id: 8, fast: true, page: 'Reservations', title: 'Assign Table & Reject Overlapping Booking', concept: 'Row Locking (FOR UPDATE) + Half-Open Interval', click: 'Assign a table, then attempt a second booking overlapping that same table/time (or use SQL Lab → Overlap Rejection).', explain: '`AssignTable` locks DiningTable FOR UPDATE; `ValidateTableAssignment` trigger rejects overlaps using `existing_start < requested_end AND existing_end > requested_start`.', expected: 'First assignment commits (Confirmed); overlapping assignment fails with SQLSTATE 45000.', query: 'CALL AssignTable(reservation_id, table_id);' },
    { id: 9, fast: false, page: 'Dining floor', title: 'Interactive Dining Floor & Interval Check', concept: 'Correlated EXISTS Availability Query', click: 'Dining Floor → Change time interval → Click a table tile.', explain: 'Availability is computed dynamically for the chosen interval, not a static column; boundary bookings (e.g. 19:00 after 17:30–19:00) remain Available.', expected: 'Color-coded table shapes + Table Details Drawer + Database Logic.', query: 'r.start_time < requested_end AND r.end_time > requested_start' },
    { id: 10, fast: true, page: 'Reservations', title: 'Cancel Reservation & Automatic Audit Trail', concept: 'Transaction + AFTER UPDATE Trigger + Weak Entity', click: 'Reservations → Cancel a booking → Check Overview/Records (ReservationAudit).', explain: '`CancelReservation` procedure updates status to Cancelled and marks Paid payments as RefundPending; `AuditReservationStatus` inserts a new `change_no` row.', expected: 'ReservationAudit records old_status -> Cancelled.', query: 'CALL CancelReservation(reservation_id);' },
    { id: 11, fast: true, page: 'SQL Lab', title: 'Complex Joins, Subqueries & Correlated NOT EXISTS', concept: '3-Table Join, Non-Correlated vs Correlated', click: 'SQL Lab → Run queries #1, #3, #5, #6.', explain: 'Demonstrate 3-table join, non-correlated nested subquery, and correlated `NOT EXISTS` (customers with 0 bookings / available tables).', expected: 'Live MySQL result grid with execution time (ms) and row count.', query: 'SELECT c.* FROM Customer c WHERE NOT EXISTS (SELECT 1 FROM Reservation r WHERE r.customer_id = c.id);' },
    { id: 12, fast: false, page: 'SQL Lab', title: 'Views, Transaction Rollback & EXPLAIN', concept: 'TCL (COMMIT/ROLLBACK) & B-Tree Index Plan', click: 'SQL Lab → Sandbox Panel → Run Transaction ROLLBACK & EXPLAIN query.', explain: 'Demonstrates atomicity via ROLLBACK on `reserve_lab_demo`, and `EXPLAIN` showing `ix_slot` index usage.', expected: 'Pre-transaction rows restored on ROLLBACK; EXPLAIN shows key `ix_slot`.', query: 'EXPLAIN SELECT * FROM Reservation WHERE restaurant_id=1 AND start_time >= CURRENT_DATE;' },
    { id: 13, fast: true, page: 'MongoDB Lab', title: 'MongoDB CRUD, Operators & Aggregation', concept: 'Document Model, Embedded Arrays & Pipeline', click: 'MongoDB Lab → Seed → Insert Dish → Filter ($elemMatch) → Aggregate.', explain: 'Menus are embedded arrays in `restaurant_details` referencing MySQL `restaurant_id`. Demonstrates `$push`, `$set`, `$elemMatch`, `$unwind`, `$group`, `$sort`.', expected: 'Live MongoDB JSON documents and per-restaurant average dish prices.', query: 'db.restaurant_details.aggregate([{$unwind:"$menu"},{$group:{_id:"$name",avg:{$avg:"$menu.price"}}}])' },
  ];

  function render(container, state, onNavigate) {
    const mode = state.demoMode || 'fast';
    const list = mode === 'fast' ? STEPS.filter(s => s.fast) : STEPS;

    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <h2>Faculty Presentation &amp; Viva Walkthrough</h2>
            <p>Repeatable step-by-step demonstration script with direct navigation to every live feature.</p>
          </div>
          <div class="flex-row">
            <button class="btn btn-sm ${mode === 'fast' ? 'primary' : 'secondary'}" data-dmode="fast">5-Minute Express Path (${STEPS.filter(s => s.fast).length} steps)</button>
            <button class="btn btn-sm ${mode === 'full' ? 'primary' : 'secondary'}" data-dmode="full">15-Minute Complete Demo (${STEPS.length} steps)</button>
          </div>
        </div>
        ${list.map((s, idx) => `
          <div class="card" style="border-left:4px solid var(--gold);margin-bottom:12px">
            <div class="card-head" style="margin-bottom:8px">
              <div>
                <span class="badge pk">Step ${idx + 1}</span>
                <strong style="margin-left:8px;font-size:15px">${esc(s.title)}</strong>
                <span class="badge info" style="margin-left:6px">${esc(s.concept)}</span>
              </div>
              <button class="btn btn-sm primary" data-gopage="${esc(s.page)}">Open ${esc(s.page)} →</button>
            </div>
            <p style="margin:4px 0"><strong>Click:</strong> ${esc(s.click)}</p>
            <p style="margin:4px 0"><strong>Explain:</strong> ${esc(s.explain)}</p>
            <p style="margin:4px 0"><strong>Expected:</strong> ${esc(s.expected)}</p>
            <pre class="code-block" style="margin:8px 0 0;padding:10px 12px">${esc(s.query)}</pre>
          </div>
        `).join('')}
      </div>`;

    container.querySelectorAll('[data-dmode]').forEach(b => b.addEventListener('click', () => onNavigate('Demo Guide', { demoMode: b.dataset.dmode })));
    container.querySelectorAll('[data-gopage]').forEach(b => b.addEventListener('click', () => onNavigate(b.dataset.gopage)));
  }

  return { render };
})();
