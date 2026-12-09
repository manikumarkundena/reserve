/* Reservé — Database Design Studio (8-tab academic & schema explorer) */
window.ReserveDesignStudio = (function () {
  const esc = s => String(s ?? 'NULL').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const RELATIONSHIPS = [
    ['Restaurant', 'Owns', 'DiningTable', '1 : N', '1..1 / 0..N', 'DiningTable.restaurant_id -> Restaurant.id', 'UNIQUE(restaurant_id, table_number)', 'Each restaurant owns multiple numbered dining tables; table_number is unique per restaurant.'],
    ['Restaurant', 'Hosts', 'Reservation', '1 : N', '1..1 / 0..N', 'Reservation.restaurant_id -> Restaurant.id', 'INDEX ix_slot', 'A restaurant hosts many reservations over time.'],
    ['Customer', 'Makes', 'Reservation', '1 : N', '1..1 / 0..N', 'Reservation.customer_id -> Customer.id', 'INDEX ix_customer', 'A customer can make zero or more reservations.'],
    ['Customer', 'Has Profile', 'CustomerProfile', '1 : 1', '1..1 / 1..1', 'CustomerProfile.customer_id -> Customer.id', 'PK = FK (customer_id)', 'Shared primary key + AFTER INSERT trigger enforces strict 1:1 profile per customer.'],
    ['Reservation', 'Assigned To', 'TableAssignment', '1 : 0..1', '1..1 / 0..1', 'TableAssignment.reservation_id -> Reservation.id', 'PK = FK (reservation_id)', 'A pending reservation has 0 assignments; a confirmed/seated reservation has at most 1 assigned table.'],
    ['DiningTable', 'Uses Table', 'TableAssignment', '1 : N', '1..1 / 0..N', 'TableAssignment.table_id -> DiningTable.id', 'INDEX ix_table', 'A physical table can be assigned to many non-overlapping reservations across time.'],
    ['Reservation', 'Paid By', 'Payment', '1 : N', '1..1 / 0..N', 'Payment.reservation_id -> Reservation.id', 'INDEX ix_payment_res', 'A reservation can have zero, one, or multiple payment/deposit records.'],
    ['Reservation', 'Audits (Identifying)', 'ReservationAudit', '1 : N', '1..1 / 0..N', 'ReservationAudit.reservation_id -> Reservation.id', 'Composite PK(reservation_id, change_no)', 'Genuine weak entity: change_no is a partial key dependent on reservation_id.'],
    ['Customer', 'Dines At (Conceptual)', 'Restaurant', 'M : N', '0..N / 0..N', 'Resolved via Reservation associative entity', 'FKs customer_id & restaurant_id', 'Customers book multiple restaurants; restaurants serve multiple customers.'],
  ];

  const ENTITIES = [
    ['Restaurant', 'Strong Entity', 'id', 'name, location, cuisine, phone, opening_time, closing_time', 'Stores partner restaurant outlets and operating hours.'],
    ['DiningTable', 'Strong Entity (Alternate Key)', 'id', 'restaurant_id (FK), table_number, capacity, shape, status', 'Physical tables with composite candidate key (restaurant_id, table_number).'],
    ['Customer', 'Strong Entity', 'id', 'name, email (UK), phone, created_at', 'Registered guests; email is a candidate key enforced via UNIQUE.'],
    ['CustomerProfile', '1:1 Dependent Entity', 'customer_id (PK, FK)', 'seating_preference, dietary_preference, vip_tier', 'Automatically created via AFTER INSERT trigger on Customer.'],
    ['Reservation', 'Associative / Transactional Entity', 'id', 'customer_id (FK), restaurant_id (FK), start_time, end_time, party_size, status, booking_source, special_requests', 'Resolves M:N between Customer and Restaurant with time interval & lifecycle state.'],
    ['TableAssignment', '1:0..1 / 1:N Associative Entity', 'reservation_id (PK, FK)', 'table_id (FK), assigned_at', 'Links a reservation to at most one dining table; validated for overlap & capacity.'],
    ['Payment', 'Dependent Entity', 'id', 'reservation_id (FK), amount, payment_method, payment_status, paid_at', 'Simulated demonstration deposit/payment ledger linked to Reservation.'],
    ['ReservationAudit', 'Genuine Weak Entity', '(reservation_id, change_no)', 'old_status, new_status, changed_at', 'Identification-dependent on Reservation; change_no is a partial key.'],
  ];

  function render(container, state, liveMeta, onTabChange) {
    const tabs = [
      'ER Model',
      'Relational Schema',
      'Entity Dictionary',
      'Relationships',
      'Normalization',
      'Constraints',
      'Database Routines',
      'Architecture',
    ];
    const activeTab = state.designTab || 'ER Model';
    const erMode = state.erMode || 'compact';

    let body = '';

    if (activeTab === 'ER Model') {
      body = `
        <div class="diagram-toolbar" id="diagToolbar">
          <div class="flex-row">
            <button class="btn btn-sm ${erMode === 'compact' ? 'primary' : 'secondary'}" data-ermode="compact">Compact Conceptual ER</button>
            <button class="btn btn-sm ${erMode === 'detailed' ? 'primary' : 'secondary'}" data-ermode="detailed">Detailed Attribute ER</button>
          </div>
          <div class="flex-row">
            <button class="btn btn-sm secondary" data-diag="zoom-in">+ Zoom</button>
            <button class="btn btn-sm secondary" data-diag="zoom-out">- Zoom</button>
            <button class="btn btn-sm secondary" data-diag="reset">Fit</button>
            <button class="btn btn-sm secondary" data-diag="fullscreen">Fullscreen</button>
            <button class="btn btn-sm gold" data-diag="export-svg">Export SVG</button>
          </div>
        </div>
        <div class="diagram-stage" id="diagStage">
          <div class="diagram-inner" id="diagInner">${window.ReserveDiagrams.renderChenER(erMode)}</div>
        </div>
        <div class="diagram-legend">
          <span><strong>Rectangle:</strong> Strong Entity</span>
          <span><strong>Double Rectangle:</strong> Weak Entity (ReservationAudit)</span>
          <span><strong>Diamond inside Rect:</strong> Associative Entity (Reservation)</span>
          <span><strong>Double Diamond:</strong> Identifying Relationship (Audits)</span>
          <span><strong>Dashed Underline:</strong> Partial Key (change_no)</span>
        </div>`;
    } else if (activeTab === 'Relational Schema') {
      const ddl = liveMeta?.sql || '';
      body = `
        <div class="diagram-toolbar" id="diagToolbar">
          <span class="muted">Physical tables, PK/FK/UK keys, and Crow's Foot cardinalities${liveMeta?.live ? ' (verified against live INFORMATION_SCHEMA)' : ''}.</span>
          <div class="flex-row">
            <button class="btn btn-sm secondary" data-diag="zoom-in">+ Zoom</button>
            <button class="btn btn-sm secondary" data-diag="zoom-out">- Zoom</button>
            <button class="btn btn-sm secondary" data-diag="reset">Fit</button>
            <button class="btn btn-sm secondary" data-diag="fullscreen">Fullscreen</button>
            <button class="btn btn-sm gold" data-diag="export-svg">Export SVG</button>
          </div>
        </div>
        <div class="diagram-stage" id="diagStage">
          <div class="diagram-inner" id="diagInner">${window.ReserveDiagrams.renderRelationalSchema(liveMeta)}</div>
        </div>
        <details class="mt-2">
          <summary style="cursor:pointer;font-weight:600;color:var(--forest)">View Full DDL Script (sql/schema.sql)</summary>
          <pre class="code-block">${esc(ddl)}</pre>
        </details>`;
    } else if (activeTab === 'Entity Dictionary') {
      const cols = liveMeta?.columns || [];
      body = `
        <h3>Entity Classification &amp; Purpose</h3>
        <div class="table-wrap mt-1">
          <table>
            <thead><tr><th>Entity</th><th>Classification</th><th>Primary Key</th><th>Key Attributes</th><th>Business Purpose</th></tr></thead>
            <tbody>${ENTITIES.map(e => `<tr><td><strong>${esc(e[0])}</strong></td><td><span class="badge info">${esc(e[1])}</span></td><td><code>${esc(e[2])}</code></td><td>${esc(e[3])}</td><td>${esc(e[4])}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        ${cols.length ? `
          <h3 class="mt-2">Live Attribute Data Dictionary (INFORMATION_SCHEMA)</h3>
          <div class="table-wrap mt-1">
            <table>
              <thead><tr><th>Table</th><th>Column</th><th>Type</th><th>Nullable</th><th>Key</th><th>Default</th><th>Extra</th></tr></thead>
              <tbody>${cols.map(c => `<tr><td><strong>${esc(c.TABLE_NAME)}</strong></td><td><code>${esc(c.COLUMN_NAME)}</code></td><td><code>${esc(c.COLUMN_TYPE)}</code></td><td>${esc(c.IS_NULLABLE)}</td><td>${c.COLUMN_KEY ? `<span class="badge pk">${esc(c.COLUMN_KEY)}</span>` : '—'}</td><td>${c.COLUMN_DEFAULT === null ? '<span class="badge null-val">NULL</span>' : esc(c.COLUMN_DEFAULT)}</td><td>${esc(c.EXTRA || '—')}</td></tr>`).join('')}</tbody>
            </table>
          </div>` : ''}`;
    } else if (activeTab === 'Relationships') {
      body = `
        <h3>Relationship Inventory &amp; Cardinality Mapping</h3>
        <p class="muted">Distinguishes conceptual M:N relationships from physical foreign keys, 1:1 shared-PK enforcement, and 1:0..1 optionality.</p>
        <div class="table-wrap mt-1">
          <table>
            <thead><tr><th>Entity A</th><th>Relationship</th><th>Entity B</th><th>Cardinality</th><th>Participation</th><th>FK Implementation</th><th>Constraint / Index</th><th>Explanation</th></tr></thead>
            <tbody>${RELATIONSHIPS.map(r => `<tr><td><strong>${esc(r[0])}</strong></td><td>${esc(r[1])}</td><td><strong>${esc(r[2])}</strong></td><td><span class="badge ok">${esc(r[3])}</span></td><td>${esc(r[4])}</td><td><code>${esc(r[5])}</code></td><td><code>${esc(r[6])}</code></td><td>${esc(r[7])}</td></tr>`).join('')}</tbody>
          </table>
        </div>`;
    } else if (activeTab === 'Normalization') {
      body = `
        <h3>Normalization Progression (UNF → 1NF → 2NF → 3NF)</h3>
        <div class="grid-2 mt-1">
          <div class="card">
            <h3>Unnormalized (UNF) Booking Sheet</h3>
            <p class="muted"><code>BookingSheet(res_id, cust_name, cust_email, rest_name, rest_city, table_nums, start, end, party, payments[])</code></p>
            <ul>
              <li><strong>Insertion Anomaly:</strong> Cannot register a new restaurant or dining table without creating a reservation.</li>
              <li><strong>Update Anomaly:</strong> Changing a customer's email requires updating every past booking row.</li>
              <li><strong>Deletion Anomaly:</strong> Deleting a reservation erases the only copy of customer or restaurant details.</li>
            </ul>
          </div>
          <div class="card">
            <h3>First Normal Form (1NF)</h3>
            <p class="muted">Eliminate repeating groups (<code>table_nums</code>, <code>payments[]</code>) and ensure every attribute holds atomic values with a defined primary key.</p>
            <p>Payments and table assignments move to atomic rows keyed by <code>Payment.id</code> and <code>TableAssignment.reservation_id</code>.</p>
          </div>
          <div class="card">
            <h3>Second Normal Form (2NF)</h3>
            <p class="muted">A relation in 1NF is in 2NF if no non-prime attribute is partially dependent on a proper subset of any candidate key.</p>
            <ul>
              <li>Single-column PK tables (<code>Restaurant</code>, <code>Customer</code>, <code>Reservation</code>, <code>Payment</code>) have no composite keys, so partial dependencies cannot occur.</li>
              <li>Composite PK table <code>ReservationAudit(<u>reservation_id, change_no</u>, old_status, new_status, changed_at)</code>: all non-key attributes depend on the <em>full</em> pair <code>(reservation_id, change_no)</code>, not <code>reservation_id</code> alone.</li>
            </ul>
          </div>
          <div class="card">
            <h3>Third Normal Form (3NF)</h3>
            <p class="muted">A relation in 2NF is in 3NF if no non-prime attribute is transitively dependent on a candidate key.</p>
            <ul>
              <li><strong>Functional Dependencies:</strong>
                <br><code>Customer.id → name, email, phone</code> (and <code>email → id, name, phone</code>)
                <br><code>Restaurant.id → name, location, cuisine, phone</code>
                <br><code>Reservation.id → customer_id, restaurant_id, start_time, end_time, party_size, status</code>
              </li>
              <li>Customer and Restaurant descriptive attributes are factored out into their own relations, eliminating transitive dependencies in <code>Reservation</code>.</li>
            </ul>
          </div>
        </div>`;
    } else if (activeTab === 'Constraints') {
      const fks = liveMeta?.foreign_keys || [];
      const idxs = liveMeta?.indexes || [];
      body = `
        <h3>Integrity Constraints Summary</h3>
        <div class="grid-2 mt-1">
          <div class="card">
            <h3>Domain &amp; Entity Integrity</h3>
            <ul>
              <li><code>DiningTable.capacity &gt; 0</code> (CHECK)</li>
              <li><code>Reservation.party_size &gt; 0</code> (CHECK)</li>
              <li><code>Reservation.end_time &gt; start_time</code> (CHECK)</li>
              <li><code>Payment.amount &gt;= 0</code> (CHECK)</li>
              <li><code>Customer.email</code> (UNIQUE NOT NULL candidate key)</li>
              <li><code>DiningTable(restaurant_id, table_number)</code> (Composite UNIQUE)</li>
            </ul>
          </div>
          <div class="card">
            <h3>Foreign Keys (${fks.length})</h3>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Table.Column</th><th>References</th><th>Constraint</th></tr></thead>
                <tbody>${fks.map(f => `<tr><td><code>${esc(f.TABLE_NAME)}.${esc(f.COLUMN_NAME)}</code></td><td><code>${esc(f.REFERENCED_TABLE_NAME)}.${esc(f.REFERENCED_COLUMN_NAME)}</code></td><td>${esc(f.CONSTRAINT_NAME)}</td></tr>`).join('')}</tbody>
              </table>
            </div>
          </div>
        </div>
        <h3 class="mt-2">Physical Indexes (${idxs.length})</h3>
        <div class="table-wrap mt-1">
          <table>
            <thead><tr><th>Table</th><th>Index Name</th><th>Column</th><th>Seq</th><th>Unique</th><th>Type</th></tr></thead>
            <tbody>${idxs.map(i => `<tr><td><strong>${esc(i.TABLE_NAME)}</strong></td><td><code>${esc(i.INDEX_NAME)}</code></td><td><code>${esc(i.COLUMN_NAME)}</code></td><td>${i.SEQ_IN_INDEX}</td><td>${i.NON_UNIQUE === 0 ? '<span class="badge ok">YES</span>' : 'NO'}</td><td>${esc(i.INDEX_TYPE)}</td></tr>`).join('')}</tbody>
          </table>
        </div>`;
    } else if (activeTab === 'Database Routines') {
      const triggers = liveMeta?.triggers || [];
      const routines = liveMeta?.routines || [];
      const views = liveMeta?.views || [];
      body = `
        <h3>MySQL Triggers (${triggers.length})</h3>
        <div class="table-wrap mt-1">
          <table>
            <thead><tr><th>Trigger</th><th>Table</th><th>Timing</th><th>Event</th><th>Definition</th></tr></thead>
            <tbody>${triggers.map(t => `<tr><td><strong>${esc(t.TRIGGER_NAME)}</strong></td><td>${esc(t.EVENT_OBJECT_TABLE)}</td><td>${esc(t.ACTION_TIMING)}</td><td>${esc(t.EVENT_MANIPULATION)}</td><td><pre class="code-block" style="margin:0;max-width:520px">${esc(t.ACTION_STATEMENT)}</pre></td></tr>`).join('')}</tbody>
          </table>
        </div>
        <h3 class="mt-2">Stored Procedures (${routines.length})</h3>
        <div class="table-wrap mt-1">
          <table>
            <thead><tr><th>Procedure</th><th>Type</th><th>Body</th></tr></thead>
            <tbody>${routines.map(r => `<tr><td><strong>${esc(r.ROUTINE_NAME)}</strong></td><td>${esc(r.ROUTINE_TYPE)}</td><td><pre class="code-block" style="margin:0;max-width:620px">${esc(r.ROUTINE_DEFINITION)}</pre></td></tr>`).join('')}</tbody>
          </table>
        </div>
        <h3 class="mt-2">SQL Views (${views.length})</h3>
        <div class="table-wrap mt-1">
          <table>
            <thead><tr><th>View</th><th>Definition</th></tr></thead>
            <tbody>${views.map(v => `<tr><td><strong>${esc(v.TABLE_NAME)}</strong></td><td><pre class="code-block" style="margin:0;max-width:620px">${esc(v.VIEW_DEFINITION)}</pre></td></tr>`).join('')}</tbody>
          </table>
        </div>`;
    } else if (activeTab === 'Architecture') {
      body = `
        <h3>System Architecture</h3>
        <div class="diagram-stage" style="height:360px">${window.ReserveDiagrams.renderArchitectureDiagram()}</div>
        <h3 class="mt-2">End-to-End Reservation Workflow</h3>
        <div class="diagram-stage" style="height:170px">${window.ReserveDiagrams.renderWorkflowDiagram()}</div>
        <div class="grid-2 mt-2">
          <div class="card">
            <h3>MySQL 8.0 Responsibilities</h3>
            <p>Authoritative ACID transactional storage for restaurants, tables, guests, 1:1 profiles, reservations, row-locked table assignments, payments, and audit logs.</p>
          </div>
          <div class="card">
            <h3>MongoDB Responsibilities</h3>
            <p>Flexible document storage for restaurant menus (embedded dish arrays, dietary tags, pricing) and verified customer reviews without rigid schema migrations.</p>
          </div>
        </div>`;
    }

    container.innerHTML = `
      <div class="card">
        <div class="tabs">
          ${tabs.map(t => `<button class="tab-btn ${t === activeTab ? 'active' : ''}" data-dtab="${esc(t)}">${esc(t)}</button>`).join('')}
        </div>
        ${body}
      </div>`;

    container.querySelectorAll('[data-dtab]').forEach(b => b.addEventListener('click', () => onTabChange({ designTab: b.dataset.dtab })));
    container.querySelectorAll('[data-ermode]').forEach(b => b.addEventListener('click', () => onTabChange({ erMode: b.dataset.ermode })));

    const stage = container.querySelector('#diagStage');
    const inner = container.querySelector('#diagInner');
    const toolbar = container.querySelector('#diagToolbar');
    if (stage && inner) window.ReserveDiagrams.attachPanZoom(stage, inner, toolbar);
  }

  return { render };
})();
