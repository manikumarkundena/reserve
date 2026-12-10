/* Reservé — Faculty Presentation & Viva Demo Guide */
window.ReserveDemoGuide = (function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STEPS = [
    { id: 1, fast: true, page: 'Overview', title: 'Landing Page & Product Capabilities', concept: 'Hospitality Product + Overview', click: 'Start on the Landing Page (/), click Enter Workspace →, and review Overview KPIs.', explain: 'Reservé is a multi-restaurant reservation and table management platform backed by MySQL 8.0 and MongoDB.', expected: 'Live counts, peak occupancy rate, restaurant performance, and recent audit activity.', query: 'SELECT * FROM RestaurantCounts ORDER BY bookings DESC;' },
    { id: 2, fast: true, page: 'Customers', title: 'Customer Registration & Auto-Profile Trigger', concept: 'AFTER INSERT Trigger & 1:1 Shared PK', click: 'Customers → Fill Register Guest form → Submit.', explain: 'Inserting into Customer fires `CreateCustomerProfile` trigger, automatically creating a 1:1 CustomerProfile row.', expected: 'Toast confirmation + new row in both Customer and CustomerProfile.', query: 'INSERT INTO Customer(name, email, phone) VALUES (?, ?, ?);' },
    { id: 3, fast: true, page: 'Reservations', title: 'Reservation Creation & Eligible Table Search', concept: 'Stored Procedure + Correlated NOT EXISTS', click: 'Reservations → Fill Create Reservation → Click Inspect Eligible Tables → Create Booking.', explain: 'Calls `CreateReservation` stored procedure and filters active tables by capacity and half-open interval availability.', expected: 'Eligible tables listed and new Pending reservation created.', query: 'CALL CreateReservation(cust_id, rest_id, start, end, party);' },
    { id: 4, fast: true, page: 'Reservations', title: 'Table Assignment & Overlap Rejection', concept: 'Row Locking (FOR UPDATE) + Half-Open Interval', click: 'Assign an eligible table, then attempt an overlapping booking (or use SQL Lab → Overlap Rejection).', explain: '`AssignTable` locks DiningTable FOR UPDATE; `ValidateTableAssignment` trigger rejects overlaps using `existing_start < requested_end AND existing_end > requested_start`.', expected: 'First assignment commits (Confirmed); overlapping assignment fails with SQLSTATE 45000.', query: 'CALL AssignTable(reservation_id, table_id);' },
    { id: 5, fast: true, page: 'Reservations', title: 'Reservation Status Change & Audit History', concept: 'Transaction + AFTER UPDATE Trigger + Weak Entity', click: 'Reservations → Cancel or Seat a booking → Check Overview / Records (ReservationAudit).', explain: '`CancelReservation` updates status to Cancelled and marks Paid payments as RefundPending; `AuditReservationStatus` inserts a sequential `change_no` row.', expected: 'ReservationAudit records old_status -> new_status.', query: 'CALL CancelReservation(reservation_id);' },
    { id: 6, fast: false, page: 'Dining floor', title: 'Interactive Dining Floor & Interval Check', concept: 'Correlated EXISTS Availability Query', click: 'Dining Floor → Change time interval → Click a table tile.', explain: 'Availability is computed dynamically for the chosen interval; adjacent back-to-back bookings (e.g. 19:00 after 17:30–19:00) remain Available.', expected: 'Color-coded table shapes + Table Details Drawer + Database Logic.', query: 'r.start_time < requested_end AND r.end_time > requested_start' },
    { id: 7, fast: true, page: 'Database design', title: 'ER Diagram & Relational Schema', concept: 'Chen ER + Crow\'s Foot + Weak Entity', click: 'Database Design → ER Model (Compact/Detailed) and Relational Schema.', explain: 'Shows 1:1 Customer–Profile, 1:0..1 Reservation–TableAssignment, M:N Customer–Restaurant via Reservation, and weak entity ReservationAudit.', expected: 'Interactive zoomable/exportable vector SVG diagrams.', query: 'SHOW TABLES;' },
    { id: 8, fast: false, page: 'Database design', title: 'Normalization (1NF → 2NF → 3NF)', concept: 'Functional Dependencies & Anomaly Removal', click: 'Database Design → Normalization.', explain: 'Explains decomposition from an unnormalized booking sheet to 2NF/3NF, evaluating composite keys and transitive dependencies.', expected: 'Structured 1NF/2NF/3NF breakdown.', query: '-- ReservationAudit(reservation_id, change_no) -> old_status, new_status, changed_at' },
    { id: 9, fast: true, page: 'SQL Lab', title: 'SQL Joins, Nested & Correlated Subqueries', concept: '3-Table Join, Non-Correlated vs Correlated', click: 'SQL Lab → Run queries #1, #3, #5, #6.', explain: 'Demonstrate 3-table join, non-correlated nested subquery, and correlated `NOT EXISTS` anti-join.', expected: 'Live MySQL result grid with execution time (ms) and row count.', query: 'SELECT c.* FROM Customer c WHERE NOT EXISTS (SELECT 1 FROM Reservation r WHERE r.customer_id = c.id);' },
    { id: 10, fast: true, page: 'SQL Lab', title: 'Triggers, Procedures, COMMIT, ROLLBACK & EXPLAIN', concept: 'TCL (COMMIT/ROLLBACK) & B-Tree Index Plan', click: 'SQL Lab → Controlled Sandbox → Run Transaction ROLLBACK & EXPLAIN query.', explain: 'Demonstrates atomicity via ROLLBACK on `reserve_lab_demo`, and `EXPLAIN` showing `ix_slot` index usage.', expected: 'Pre-transaction rows restored on ROLLBACK; EXPLAIN shows key `ix_slot`.', query: 'EXPLAIN SELECT id, start_time, end_time, status FROM Reservation WHERE restaurant_id=1 AND start_time >= CURRENT_DATE;' },
    { id: 11, fast: true, page: 'MongoDB Lab', title: 'MongoDB CRUD, Operators & Aggregation', concept: 'Document Model, Embedded Arrays & Pipeline', click: 'MongoDB Lab → Seed → Insert Dish → Filter ($elemMatch) → Aggregate.', explain: 'Menus are embedded arrays in `restaurant_details` referencing MySQL `restaurant_id`. Demonstrates document-level CRUD, `$push`/`$set`/`$pull`, `$elemMatch`, and `$unwind` → `$group` → `$sort`.', expected: 'Live MongoDB JSON documents with before/after state and per-restaurant average prices.', query: 'db.restaurant_details.aggregate([{$unwind:"$menu"},{$group:{_id:"$name",avg:{$avg:"$menu.price"}}}])' },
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
