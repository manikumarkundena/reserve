/* Reservé — Restaurant Reservation & Dining Intelligence Frontend */
(function () {
  const $ = s => document.querySelector(s);
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const OPS_PAGES = [
    { id: 'Overview', icon: '◈' },
    { id: 'Reservations', icon: '◷' },
    { id: 'Dining floor', icon: '⊞' },
    { id: 'Restaurants', icon: '⌂' },
    { id: 'Customers', icon: '☺' },
    { id: 'Payments', icon: '₹' },
    { id: 'Analytics', icon: '◔' },
  ];
  const STUDIO_PAGES = [
    { id: 'SQL Lab', icon: '⌘' },
    { id: 'MongoDB Lab', icon: '❖' },
    { id: 'Database design', icon: '⬡' },
    { id: 'Records', icon: '▤' },
    { id: 'Demo Guide', icon: '★' },
  ];

  const urlParams = new URLSearchParams(window.location.search);
  const state = {
    page: urlParams.get('page') || 'Overview',
    qid: Number(urlParams.get('qid') || 0),
    sqlCategory: 'All',
    sqlSearch: '',
    relation: 'Restaurant',
    recSearch: '',
    recSort: '',
    recDir: 'ASC',
    recPage: 1,
    designTab: urlParams.get('tab') || 'ER Model',
    erMode: 'compact',
    demoMode: 'fast',
    overviewFilter: { restaurant_id: '', date: new Date().toLocaleDateString('en-CA') },
    resFilter: { search: '', status: 'All', restaurant: 'All', page: 1 },
    custFilter: { search: '', page: 1 },
    version: 0,
  };

  function dtLocal(hourStr, offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hourStr}:00`;
  }

  function highlightSQL(sql) {
    const escaped = esc(sql);
    return escaped
      .replace(/(--[^\n]*)/g, '<span class="sql-cmt">$1</span>')
      .replace(/('[^']*')/g, '<span class="sql-str">$1</span>')
      .replace(/\b(SELECT|FROM|WHERE|JOIN|INNER|LEFT|RIGHT|ON|GROUP BY|HAVING|ORDER BY|LIMIT|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|VIEW|TRIGGER|PROCEDURE|CALL|START TRANSACTION|COMMIT|ROLLBACK|EXISTS|NOT EXISTS|IN|BETWEEN|LIKE|IS NULL|IS NOT NULL|DISTINCT|COUNT|SUM|AVG|MIN|MAX|ROUND|COALESCE|NULLIF|CASE|WHEN|THEN|ELSE|END|AND|OR|NOT|AS|EXPLAIN|ALL|FOR UPDATE|SIGNAL|SQLSTATE)\b/gi, '<span class="sql-kw">$1</span>');
  }

  function toast(msg, isError = false) {
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    $('#toastStack').appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  async function api(path, data = null) {
    const opts = data
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : {};
    const res = await fetch('/api/' + path, opts);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Request failed');
    return json;
  }

  function openDrawer(subtitle, title, html) {
    $('#drawerSubtitle').textContent = subtitle;
    $('#drawerTitle').textContent = title;
    $('#drawerBody').innerHTML = html;
    $('#drawerBackdrop').hidden = false;
    $('#drawer').classList.add('open');
    $('#drawer').setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    $('#drawer').classList.remove('open');
    $('#drawer').setAttribute('aria-hidden', 'true');
    $('#drawerBackdrop').hidden = true;
  }

  function openSqlDrawer(title, sql, tables, purpose, explanation, params = null) {
    const paramHtml = params ? `<p class="muted"><strong>Parameters:</strong> <code>${esc(JSON.stringify(params))}</code></p>` : '';
    openDrawer(
      'CONTEXTUAL SQL INSPECTOR',
      title,
      `<p><strong>Business Purpose:</strong> ${esc(purpose)}</p>
       <p><strong>Tables Involved:</strong> ${tables.map(t => `<span class="badge info">${esc(t)}</span>`).join(' ')}</p>
       ${paramHtml}
       <pre class="code-block">${highlightSQL(sql)}</pre>
       <p class="muted">${esc(explanation)}</p>
       <button class="btn secondary btn-sm" id="copyDrawerSql">Copy SQL</button>`
    );
    $('#copyDrawerSql')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(sql);
      toast('SQL copied to clipboard');
    });
  }

  function confirmModal(title, message, onConfirm) {
    $('#modalTitle').textContent = title;
    $('#modalMessage').textContent = message;
    $('#modalBackdrop').hidden = false;
    const cleanup = () => { $('#modalBackdrop').hidden = true; };
    $('#modalCancel').onclick = cleanup;
    $('#modalConfirm').onclick = async () => {
      cleanup();
      await onConfirm();
    };
  }

  function badge(val) {
    if (val === null || val === undefined) return '<span class="badge null-val">NULL</span>';
    return `<span class="badge ${esc(val)}">${esc(val)}</span>`;
  }

  function renderTable(rows, cols, opts = {}) {
    if (!rows || !rows.length) {
      return '<p class="muted" style="padding:14px 0">No matching records found.</p>';
    }
    const columns = cols || Object.keys(rows[0]);
    const statusCols = new Set(['status', 'payment_status', 'availability', 'vip_tier']);
    const numCols = new Set(['id', 'bookings', 'confirmed_bookings', 'party_size', 'table_number', 'capacity', 'change_no', 'reservation_id', 'customer_id', 'restaurant_id', 'table_id', 'distinct_restaurants', 'total_bookings', 'total_reservations', 'confirmed_count', 'assignment_count', 'cancelled_count']);
    const moneyCols = new Set(['total_revenue', 'amount', 'paid_revenue']);
    return `
      <div class="table-wrap">
        <table>
          <thead><tr>${columns.map(c => `<th data-sort="${esc(c)}" style="${opts.sortable ? 'cursor:pointer;' : ''}${numCols.has(c) || moneyCols.has(c) ? 'text-align:right;' : ''}">${esc(c)}${opts.sortCol === c ? (opts.sortDir === 'ASC' ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
          <tbody>
            ${rows.map(r => `<tr>${columns.map(c => {
              const v = r[c];
              if (v === null || v === undefined) return '<td><span class="badge null-val">NULL</span></td>';
              if (statusCols.has(c)) return `<td>${badge(v)}</td>`;
              if (moneyCols.has(c)) return `<td style="text-align:right;font-variant-numeric:tabular-nums">₹${Number(v).toLocaleString('en-IN')}</td>`;
              if (numCols.has(c)) return `<td style="text-align:right;font-variant-numeric:tabular-nums">${esc(v)}</td>`;
              return `<td>${esc(v)}</td>`;
            }).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  async function refreshHealthPills() {
    try {
      const h = await api('health');
      const mp = $('#mysqlPill');
      const mg = $('#mongoPill');
      mp.className = 'db-pill ' + (h.mysql.connected ? 'ok' : 'err');
      mp.innerHTML = `<span class="dot"></span><span>MySQL: ${h.mysql.connected ? 'Connected' : 'Setup Needed'}</span>`;
      mg.className = 'db-pill ' + (h.mongodb.connected ? 'ok' : 'err');
      mg.innerHTML = `<span class="dot"></span><span>MongoDB: ${h.mongodb.connected ? 'Connected' : 'Unavailable'}</span>`;
    } catch (_) { /* ignore */ }
  }

  function renderNav() {
    const all = [...OPS_PAGES, ...STUDIO_PAGES];
    const group = OPS_PAGES.some(p => p.id === state.page) ? 'OPERATIONS' : 'DATABASE STUDIO';
    $('#breadcrumb').textContent = `${group} / ${state.page.toUpperCase()}`;
    $('#pageTitle').textContent = state.page;

    const mkBtn = p => `<button class="nav-btn ${p.id === state.page ? 'active' : ''}" data-page="${esc(p.id)}"><i class="nav-icon">${p.icon}</i><span>${esc(p.id)}</span></button>`;
    $('#navOperations').innerHTML = OPS_PAGES.map(mkBtn).join('');
    $('#navStudio').innerHTML = STUDIO_PAGES.map(mkBtn).join('');
  }

  function skeletonHtml() {
    return `<div class="card"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:90%"></div><div class="skeleton" style="width:75%"></div></div>`;
  }

  async function renderPage() {
    const token = ++state.version;
    renderNav();
    const content = $('#content');
    content.innerHTML = skeletonHtml();

    try {
      let html = '';

      if (state.page === 'Overview') {
        const qs = new URLSearchParams(state.overviewFilter).toString();
        const [d, rests] = await Promise.all([api('overview?' + qs), api('records?table=Restaurant&limit=100')]);
        const selectedRestName = state.overviewFilter.restaurant_id
          ? (rests.rows.find(r => String(r.id) === String(state.overviewFilter.restaurant_id))?.name || 'Selected Outlet')
          : 'Global (all outlets)';
        const c = d.counts;
        const maxTrend = Math.max(1, ...d.trends.map(t => t.bookings || 0));

        html = `
          <div class="card" style="padding:14px 20px">
            <form id="overviewFilterForm" class="form-grid">
              <label>Restaurant Filter
                <select name="restaurant_id">
                  <option value="">All Restaurants</option>
                  ${rests.rows.map(r => `<option value="${r.id}" ${String(r.id) === String(state.overviewFilter.restaurant_id) ? 'selected' : ''}>${esc(r.name)} (${esc(r.location)})</option>`).join('')}
                </select>
              </label>
              <label>Reference Date
                <input type="date" name="date" value="${esc(d.date)}">
              </label>
              <button class="btn primary" type="submit">Apply Filters</button>
              <div class="flex-row">
                <button class="btn gold" type="button" data-page="Reservations">+ New Reservation</button>
                <button class="btn secondary" type="button" id="btnOverviewSql">View SQL</button>
              </div>
            </form>
          </div>

          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">Today's Reservations</div><div class="kpi-value">${c.today_reservations}</div><div class="kpi-sub">${esc(selectedRestName)} · ${esc(d.date)}</div></div>
            <div class="kpi-card"><div class="kpi-label">Confirmed Active</div><div class="kpi-value">${c.confirmed_reservations}</div><div class="kpi-sub">${esc(selectedRestName)} · Table assigned</div></div>
            <div class="kpi-card"><div class="kpi-label">Guests Expected</div><div class="kpi-value">${c.guests_expected}</div><div class="kpi-sub">${esc(selectedRestName)} · Confirmed &amp; Seated</div></div>
            <div class="kpi-card"><div class="kpi-label">Peak Occupancy (19:00–20:30)</div><div class="kpi-value">${c.occupancy_rate_pct}%</div><div class="kpi-sub">${c.available_tables_peak} of ${c.active_tables} tables free</div></div>
            <div class="kpi-card"><div class="kpi-label">Recorded Revenue (Demo)</div><div class="kpi-value">₹${Number(c.recorded_revenue || 0).toLocaleString('en-IN')}</div><div class="kpi-sub">${esc(selectedRestName)} · Paid deposits</div></div>
            <div class="kpi-card"><div class="kpi-label">Registered Guests</div><div class="kpi-value">${c.total_customers}</div><div class="kpi-sub">Global · With 1:1 profiles</div></div>
          </div>

          <div class="grid-2">
            <div class="card">
              <div class="card-head">
                <div><h2>Restaurant Performance</h2><p>Derived live from RestaurantCounts view</p></div>
                <button class="btn secondary btn-sm" id="btnRestSql">View SQL</button>
              </div>
              ${renderTable(d.restaurants, ['name', 'location', 'bookings', 'confirmed_bookings', 'total_revenue'])}
            </div>
            <div class="card">
              <div class="card-head">
                <div><h2>Reservation Volume by Date</h2><p>Actual grouped booking counts</p></div>
              </div>
              ${d.trends.length ? d.trends.map(t => `
                <div class="bar-row">
                  <span class="bar-label">${esc(t.booking_date)}</span>
                  <div class="bar-track"><div class="bar-fill" style="width:${Math.round((t.bookings / maxTrend) * 100)}%"></div></div>
                  <span class="bar-val">${t.bookings} (${t.guests}g)</span>
                </div>`).join('') : '<p class="muted">No reservation trends yet.</p>'}
            </div>
          </div>

          <div class="grid-2">
            <div class="card">
              <div class="card-head">
                <div><h2>Upcoming &amp; Recent Reservations</h2><p>From BookingDetails view</p></div>
                <button class="btn secondary btn-sm" id="btnBookSql">View SQL</button>
              </div>
              ${renderTable(d.bookings.slice(0, 10), ['id', 'customer', 'restaurant', 'table_number', 'start_time', 'party_size', 'status'])}
            </div>
            <div class="card">
              <div class="card-head">
                <div><h2>Recent Audit Activity</h2><p>Latest 5 status transitions logged by trigger</p></div>
                <button class="btn secondary btn-sm" id="btnViewAllAudit">View All →</button>
              </div>
              ${renderTable(d.audit.slice(0, 5), ['reservation_id', 'change_no', 'customer', 'old_status', 'new_status', 'changed_at'])}
            </div>
          </div>`;

        if (token !== state.version) return;
        content.innerHTML = html;
        $('#btnViewAllAudit')?.addEventListener('click', () => { state.relation = 'ReservationAudit'; state.page = 'Records'; renderPage(); });
        $('#overviewFilterForm')?.addEventListener('submit', e => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(e.target));
          state.overviewFilter = fd;
          renderPage();
        });
        $('#btnOverviewSql')?.addEventListener('click', () => openSqlDrawer('Overview KPI Queries', d.sql_map.metrics + '\n\n-- Occupancy:\n' + d.sql_map.occupancy, ['Reservation', 'DiningTable', 'TableAssignment', 'Payment', 'Customer'], 'Compute live dashboard metrics and peak-window occupancy.', 'All KPIs are computed directly from MySQL with parameterized filters.'));
        $('#btnRestSql')?.addEventListener('click', () => openSqlDrawer('Restaurant Performance View', d.sql_map.restaurants, ['RestaurantCounts', 'Restaurant', 'Reservation', 'Payment'], 'Summarize bookings and paid revenue per restaurant.', 'Queries the RestaurantCounts SQL view.'));
        $('#btnBookSql')?.addEventListener('click', () => openSqlDrawer('Booking Ledger View', d.sql_map.bookings, ['BookingDetails', 'Reservation', 'Customer', 'Restaurant', 'TableAssignment'], 'Display joined reservation ledger.', 'Queries BookingDetails view ordered by start_time DESC.'));
        return;
      }

      if (state.page === 'Reservations') {
        const [custs, rests, tbls, books] = await Promise.all([
          api('records?table=Customer&limit=200'),
          api('records?table=Restaurant&limit=100'),
          api('records?table=DiningTable&limit=200'),
          api('records?table=BookingDetails&sort=id&dir=DESC&limit=200'),
        ]);
        const resOpts = books.rows.map(b => `<option value="${b.id}">#${b.id} · ${esc(b.customer)} @ ${esc(b.restaurant)} (${b.status} · ${b.party_size}p)</option>`).join('');
        const pendingRows = books.rows.filter(b => b.status === 'Pending');
        const pendingOpts = pendingRows.map(b => `<option value="${b.id}" data-party="${b.party_size}" data-rest="${esc(b.restaurant)}">#${b.id} · ${esc(b.customer)} @ ${esc(b.restaurant)} (${b.party_size}p)</option>`).join('');

        const rf = state.resFilter;
        const filteredBooks = books.rows.filter(b => {
          if (rf.status !== 'All' && b.status !== rf.status) return false;
          if (rf.restaurant !== 'All' && String(b.restaurant_id) !== String(rf.restaurant)) return false;
          if (rf.search) {
            const hay = `${b.id} ${b.customer} ${b.restaurant} ${b.status} ${b.special_requests || ''}`.toLowerCase();
            if (!hay.includes(rf.search.toLowerCase())) return false;
          }
          return true;
        });
        const rPerPage = 10;
        const rPages = Math.max(1, Math.ceil(filteredBooks.length / rPerPage));
        rf.page = Math.min(rf.page, rPages);
        const pageBooks = filteredBooks.slice((rf.page - 1) * rPerPage, rf.page * rPerPage);

        html = `
          <div class="grid-2">
            <div class="card">
              <div class="card-head">
                <div><h2>1. Create Reservation</h2><p>Calls CreateReservation() stored procedure</p></div>
                <button class="btn secondary btn-sm" id="btnCreateSql">View SQL</button>
              </div>
              <form id="createResForm" class="form-grid">
                <label>Customer <select name="customer" required>${custs.rows.map(c => `<option value="${c.id}">${esc(c.name)} (${esc(c.email)})</option>`).join('')}</select></label>
                <label>Restaurant <select name="restaurant" id="resRestSelect" required>${rests.rows.map(r => `<option value="${r.id}">${esc(r.name)} · ${esc(r.location)}</option>`).join('')}</select></label>
                <label>Arrival <input type="datetime-local" name="start" id="resStart" required value="${dtLocal('19:00')}"></label>
                <label>Departure <input type="datetime-local" name="end" id="resEnd" required value="${dtLocal('20:30')}"></label>
                <label>Party Size <input type="number" name="party" id="resParty" min="1" max="30" required value="4"></label>
                <label>Source <select name="source"><option>Online</option><option>Telephone</option><option>Walk-in</option></select></label>
                <label style="grid-column:1/-1">Special Requests <input type="text" name="special_requests" placeholder="e.g., Window seat, birthday cake"></label>
                <button class="btn secondary" type="button" id="btnCheckAvail">Inspect Eligible Tables</button>
                <button class="btn primary" type="submit">Create Booking (Pending)</button>
              </form>
              <div id="availPreview" class="mt-1"></div>
            </div>

            <div class="card">
              <div class="card-head">
                <div><h2>2. Assign Table &amp; Lifecycle</h2><p>Row-locked AssignTable() &amp; audited transitions</p></div>
                <button class="btn secondary btn-sm" id="btnAssignSql">View SQL</button>
              </div>
              <form id="assignForm" class="form-grid">
                <label>Pending Reservation <select name="rid" id="assignRidSelect" required>${pendingOpts || resOpts}</select></label>
                <label>Eligible Dining Table <select name="tid" id="assignTidSelect" required>${tbls.rows.map(t => `<option value="${t.id}">T${t.table_number} (Rest #${t.restaurant_id} · ${t.capacity} seats · ${t.status})</option>`).join('')}</select></label>
                <button class="btn primary" type="submit">Confirm &amp; Assign Table</button>
              </form>
              <p class="muted mt-1" id="assignHint">${pendingRows.length ? `${pendingRows.length} pending reservation(s) awaiting table assignment.` : 'All reservations currently processed.'}</p>
              <hr style="border:0;border-top:1px solid var(--border);margin:14px 0">
              <form id="lifecycleForm" class="form-grid">
                <label>Reservation <select name="rid" id="lifeRidSelect" required>${resOpts}</select></label>
                <label>Valid Action
                  <select name="op" id="lifeOpSelect">
                    <option value="seat">Seat Guests (Confirmed → Seated)</option>
                    <option value="complete">Complete Service (→ Completed)</option>
                    <option value="cancel">Cancel Booking (→ Cancelled + RefundPending)</option>
                    <option value="noshow">Mark No-show (→ No-show)</option>
                  </select>
                </label>
                <button class="btn gold" type="submit">Apply Transition</button>
              </form>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <div><h2>Reservation Ledger</h2><p>${filteredBooks.length} matching reservation(s)</p></div>
            </div>
            <div class="form-grid" style="margin-bottom:14px">
              <label>Search <input type="search" id="resSearchIn" value="${esc(rf.search)}" placeholder="Guest, restaurant, ID..."></label>
              <label>Status
                <select id="resStatusIn">
                  ${['All', 'Pending', 'Confirmed', 'Seated', 'Completed', 'Cancelled', 'No-show'].map(s => `<option ${rf.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label>Restaurant
                <select id="resRestFilterIn">
                  <option value="All">All Restaurants</option>
                  ${rests.rows.map(r => `<option value="${r.id}" ${String(rf.restaurant) === String(r.id) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
                </select>
              </label>
              <button class="btn secondary" id="btnResFilterApply" type="button">Filter Ledger</button>
            </div>
            ${renderTable(pageBooks, ['id', 'customer', 'restaurant', 'table_number', 'start_time', 'end_time', 'party_size', 'booking_source', 'status', 'special_requests'])}
            <div class="flex-row mt-1" style="justify-content:space-between">
              <span class="muted">Page ${rf.page} of ${rPages}</span>
              <div class="flex-row">
                <button class="btn secondary btn-sm" id="resPrev" ${rf.page <= 1 ? 'disabled' : ''}>← Prev</button>
                <button class="btn secondary btn-sm" id="resNext" ${rf.page >= rPages ? 'disabled' : ''}>Next →</button>
              </div>
            </div>
          </div>`;

        if (token !== state.version) return;
        content.innerHTML = html;

        const bookById = Object.fromEntries(books.rows.map(b => [String(b.id), b]));
        async function syncEligibleTables() {
          const rid = $('#assignRidSelect')?.value;
          const b = bookById[rid];
          const tidSel = $('#assignTidSelect');
          const hint = $('#assignHint');
          if (!b || !tidSel) return;
          try {
            const q = new URLSearchParams({ restaurant: b.restaurant_id, start: b.start_time, end: b.end_time, party: b.party_size });
            const avail = await api('available-tables?' + q.toString());
            if (avail.rows.length) {
              tidSel.innerHTML = avail.rows.map(t => `<option value="${t.id}">T${t.table_number} (${t.capacity} seats · ${esc(t.shape)})</option>`).join('');
              if (hint) hint.textContent = `${avail.rows.length} eligible active table(s) at ${b.restaurant} for ${b.party_size} guests.`;
            } else {
              tidSel.innerHTML = '<option value="">No eligible tables free for this interval</option>';
              if (hint) hint.textContent = `No active tables at ${b.restaurant} with >= ${b.party_size} seats free for ${b.start_time}.`;
            }
          } catch (_) { /* keep existing options */ }
        }
        function syncLifecycleOps() {
          const rid = $('#lifeRidSelect')?.value;
          const b = bookById[rid];
          const opSel = $('#lifeOpSelect');
          if (!b || !opSel) return;
          const allowed = {
            Pending: [['cancel', 'Cancel Booking (Pending → Cancelled)']],
            Confirmed: [['seat', 'Seat Guests (Confirmed → Seated)'], ['complete', 'Complete Service (→ Completed)'], ['cancel', 'Cancel Booking (→ Cancelled + RefundPending)'], ['noshow', 'Mark No-show (→ No-show)']],
            Seated: [['complete', 'Complete Service (Seated → Completed)'], ['noshow', 'Mark No-show (→ No-show)']],
          }[b.status] || [];
          opSel.innerHTML = allowed.length
            ? allowed.map(([v, lbl]) => `<option value="${v}">${lbl}</option>`).join('')
            : `<option value="">No transitions from ${esc(b.status)}</option>`;
        }
        $('#assignRidSelect')?.addEventListener('change', syncEligibleTables);
        $('#lifeRidSelect')?.addEventListener('change', syncLifecycleOps);
        syncEligibleTables();
        syncLifecycleOps();

        $('#btnResFilterApply')?.addEventListener('click', () => {
          state.resFilter = { search: $('#resSearchIn').value, status: $('#resStatusIn').value, restaurant: $('#resRestFilterIn').value, page: 1 };
          renderPage();
        });
        $('#resPrev')?.addEventListener('click', () => { state.resFilter.page = Math.max(1, state.resFilter.page - 1); renderPage(); });
        $('#resNext')?.addEventListener('click', () => { state.resFilter.page += 1; renderPage(); });

        $('#btnCheckAvail')?.addEventListener('click', async () => {
          try {
            const q = new URLSearchParams({
              restaurant: $('#resRestSelect').value,
              start: $('#resStart').value.replace('T', ' '),
              end: $('#resEnd').value.replace('T', ' '),
              party: $('#resParty').value,
            });
            const avail = await api('available-tables?' + q.toString());
            $('#availPreview').innerHTML = `<p class="muted"><strong>${avail.row_count} eligible active table(s):</strong> ${avail.rows.map(t => `<span class="badge ok">T${t.table_number} (${t.capacity}p · ${t.shape})</span>`).join(' ') || 'None available for this slot'}</p>`;
          } catch (err) { toast(err.message, true); }
        });

        $('#createResForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try {
            const res = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'create' });
            toast(res.message);
            renderPage();
          } catch (err) { toast(err.message, true); }
        });

        $('#assignForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try {
            const res = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'assign' });
            toast(res.message);
            renderPage();
          } catch (err) { toast(err.message, true); }
        });

        $('#lifecycleForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.target));
          const exec = async () => {
            try {
              const res = await api('write', data);
              toast(res.message);
              renderPage();
            } catch (err) { toast(err.message, true); }
          };
          if (data.op === 'cancel') {
            confirmModal('Cancel Reservation?', `Cancel Reservation #${data.rid}? Any paid deposits will move to RefundPending and an audit record will be created.`, exec);
          } else {
            await exec();
          }
        });

        $('#btnCreateSql')?.addEventListener('click', () => openSqlDrawer('CreateReservation Procedure', 'CALL CreateReservation(customer_id, restaurant_id, start_time, end_time, party_size, booking_source, special_requests, @new_id);', ['Reservation'], 'Create a validated Pending reservation.', 'Enforces end_time > start_time and party_size > 0.'));
        $('#btnAssignSql')?.addEventListener('click', () => openSqlDrawer('AssignTable Procedure & Overlap Trigger', "START TRANSACTION;\nSELECT id, status INTO v_locked_id, v_table_status FROM DiningTable WHERE id = p_table_id FOR UPDATE;\nINSERT INTO TableAssignment(reservation_id, table_id) VALUES (p_reservation_id, p_table_id);\nUPDATE Reservation SET status = 'Confirmed' WHERE id = p_reservation_id;\nCOMMIT;\n\n-- Trigger ValidateTableAssignment checks:\n-- r.start_time < n.end_time AND r.end_time > n.start_time", ['DiningTable', 'TableAssignment', 'Reservation'], 'Row-locked assignment preventing concurrent double-booking.', 'Uses FOR UPDATE locking + half-open interval overlap detection.'));
        return;
      }

      if (state.page === 'Dining floor') {
        const rests = await api('records?table=Restaurant&limit=100');
        html = `
          <div class="card">
            <div class="card-head">
              <div><h2>Interactive Dining Floor</h2><p>Availability is computed dynamically for the selected time interval.</p></div>
              <button class="btn secondary btn-sm" id="btnFloorLogic">Database Logic</button>
            </div>
            <form id="floorForm" class="form-grid">
              <label>Restaurant <select name="restaurant">${rests.rows.map(r => `<option value="${r.id}">${esc(r.name)} (${esc(r.location)})</option>`).join('')}</select></label>
              <label>Arrival <input type="datetime-local" name="start" value="${dtLocal('19:00')}" required></label>
              <label>Departure <input type="datetime-local" name="end" value="${dtLocal('20:30')}" required></label>
              <label>Min Capacity <input type="number" name="capacity" min="1" value="1"></label>
              <label>Status Filter <select name="status"><option>All</option><option>Available</option><option>Reserved</option><option>Occupied</option><option>Maintenance</option></select></label>
              <button class="btn primary" type="submit">Check Floor</button>
            </form>
            <div id="floorSummary" class="floor-summary"></div>
            <div id="floorGrid" class="floor-grid"></div>
          </div>`;

        if (token !== state.version) return;
        content.innerHTML = html;

        let lastFloorData = null;
        const loadFloor = async () => {
          try {
            const fd = Object.fromEntries(new FormData($('#floorForm')));
            const d = await api('floor?' + new URLSearchParams(fd).toString());
            lastFloorData = d;
            const counts = { Available: 0, Reserved: 0, Occupied: 0, Maintenance: 0 };
            d.rows.forEach(t => { counts[t.availability] = (counts[t.availability] || 0) + 1; });
            $('#floorSummary').innerHTML = `
              <span class="badge ok">Available: ${counts.Available}</span>
              <span class="badge warn">Reserved: ${counts.Reserved}</span>
              <span class="badge err">Occupied (Seated): ${counts.Occupied}</span>
              <span class="badge null-val">Maintenance: ${counts.Maintenance}</span>`;

            $('#floorGrid').innerHTML = d.rows.length
              ? d.rows.map((t, i) => `
                <button type="button" class="table-tile shape-${esc(t.shape)} status-${esc(t.availability)}" data-tidx="${i}">
                  <strong>T${t.table_number}</strong>
                  <span class="tile-cap">${t.capacity} seats · ${esc(t.shape)}</span>
                  <span class="badge ${esc(t.availability)}" style="margin-top:6px">${esc(t.availability)}</span>
                  ${t.guest_name ? `<span class="tile-guest">${esc(t.guest_name)}</span>` : ''}
                </button>`).join('')
              : '<p class="muted">No tables match the selected filters.</p>';

            $('#floorGrid').querySelectorAll('[data-tidx]').forEach(btn => {
              btn.addEventListener('click', () => {
                const t = d.rows[Number(btn.dataset.tidx)];
                openDrawer(
                  'DINING TABLE DETAILS',
                  `Table T${t.table_number} (${t.capacity} Seats)`,
                  `<p><strong>Shape:</strong> ${esc(t.shape)} &nbsp;|&nbsp; <strong>Operational Status:</strong> ${badge(t.status)}</p>
                   <p><strong>Interval Availability:</strong> ${badge(t.availability)}</p>
                   ${t.active_reservation_id ? `
                     <div class="card" style="background:var(--ivory)">
                       <h3>Active / Overlapping Booking</h3>
                       <p><strong>Reservation:</strong> #${t.active_reservation_id}</p>
                       <p><strong>Guest:</strong> ${esc(t.guest_name)}</p>
                       <p><strong>Slot:</strong> ${esc(t.slot_summary)}</p>
                     </div>` : '<p class="muted">This table is free during the selected time interval.</p>'}
                   <div class="flex-row mt-2">
                     <button class="btn primary btn-sm" id="drawerGoRes">Go to Reservations</button>
                   </div>`
                );
                $('#drawerGoRes')?.addEventListener('click', () => { closeDrawer(); state.page = 'Reservations'; renderPage(); });
              });
            });
          } catch (err) { toast(err.message, true); }
        };

        $('#floorForm')?.addEventListener('submit', e => { e.preventDefault(); loadFloor(); });
        $('#btnFloorLogic')?.addEventListener('click', () => {
          if (lastFloorData) {
            openSqlDrawer('Interval Availability Query', lastFloorData.sql, ['DiningTable', 'TableAssignment', 'Reservation', 'Customer'], 'Evaluate table availability for a half-open time interval.', 'Uses r.start_time < requested_end AND r.end_time > requested_start so adjacent back-to-back bookings never collide.', lastFloorData.params);
          }
        });
        await loadFloor();
        return;
      }

      if (state.page === 'Restaurants') {
        const [rests, tbls] = await Promise.all([
          api('records?table=Restaurant&limit=100'),
          api('records?table=DiningTable&limit=200'),
        ]);
        const tCountByRest = {};
        tbls.rows.forEach(t => { tCountByRest[t.restaurant_id] = (tCountByRest[t.restaurant_id] || 0) + 1; });
        html = `
          <div class="kpi-grid">
            ${rests.rows.map(r => `
              <div class="kpi-card">
                <div class="kpi-label">${esc(r.location)} · ${esc(r.cuisine || 'Dining')}</div>
                <div class="kpi-value" style="font-size:21px">${esc(r.name)}</div>
                <div class="kpi-sub">${tCountByRest[r.id] || 0} tables · ${esc(String(r.opening_time || '11:00').slice(0,5))}–${esc(String(r.closing_time || '23:00').slice(0,5))}</div>
              </div>`).join('')}
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-head"><div><h2>Add Restaurant</h2></div></div>
              <form id="addRestForm" class="form-grid">
                <label>Name <input name="name" required></label>
                <label>Location <input name="location" required></label>
                <label>Cuisine <input name="cuisine" value="Contemporary Indian"></label>
                <label>Phone <input name="phone"></label>
                <button class="btn primary" type="submit">Add Restaurant</button>
              </form>
            </div>
            <div class="card">
              <div class="card-head"><div><h2>Add Dining Table</h2></div></div>
              <form id="addTableForm" class="form-grid">
                <label>Restaurant <select name="restaurant">${rests.rows.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label>
                <label>Table # <input type="number" name="number" min="1" required></label>
                <label>Capacity <input type="number" name="capacity" min="1" required></label>
                <label>Shape <select name="shape"><option>Rectangle</option><option>Round</option><option>Square</option><option>Booth</option></select></label>
                <button class="btn primary" type="submit">Add Table</button>
              </form>
            </div>
          </div>
          <div class="card"><h2>Restaurants</h2>${renderTable(rests.rows)}</div>
          <div class="card"><h2>Dining Tables</h2>${renderTable(tbls.rows)}</div>`;
        if (token !== state.version) return;
        content.innerHTML = html;
        $('#addRestForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try { const r = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'restaurant' }); toast(r.message); renderPage(); } catch (err) { toast(err.message, true); }
        });
        $('#addTableForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try { const r = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'table' }); toast(r.message); renderPage(); } catch (err) { toast(err.message, true); }
        });
        return;
      }

      if (state.page === 'Customers') {
        const [custs, profs] = await Promise.all([
          api('records?table=Customer&limit=200'),
          api('records?table=CustomerProfile&limit=200'),
        ]);
        const cf = state.custFilter;
        const filteredCusts = custs.rows.filter(c => !cf.search || `${c.id} ${c.name} ${c.email} ${c.phone || ''}`.toLowerCase().includes(cf.search.toLowerCase()));
        const cPages = Math.max(1, Math.ceil(filteredCusts.length / 10));
        cf.page = Math.min(cf.page, cPages);
        const pageCusts = filteredCusts.slice((cf.page - 1) * 10, cf.page * 10);
        const pageCids = new Set(pageCusts.map(c => c.id));
        const pageProfs = profs.rows.filter(p => pageCids.has(p.customer_id));

        html = `
          <div class="grid-2">
            <div class="card">
              <div class="card-head">
                <div><h2>Register Guest</h2><p>Fires CreateCustomerProfile AFTER INSERT trigger</p></div>
                <button class="btn secondary btn-sm" id="btnCustSql">View SQL</button>
              </div>
              <form id="addCustForm" class="form-grid">
                <label>Full Name <input name="name" required></label>
                <label>Email (Unique) <input type="email" name="email" required></label>
                <label>Phone <input name="phone"></label>
                <button class="btn primary" type="submit">Register Guest</button>
              </form>
            </div>
            <div class="card">
              <div class="card-head"><div><h2>Update 1:1 Guest Profile</h2><p>Shared primary key customer_id</p></div></div>
              <form id="updProfForm" class="form-grid">
                <label>Guest <select name="customer">${custs.rows.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
                <label>Seating <input name="seating" value="Window"></label>
                <label>Dietary <input name="dietary" value="Vegetarian"></label>
                <label>VIP Tier <select name="vip_tier"><option>Regular</option><option>Silver</option><option>Gold</option></select></label>
                <button class="btn gold" type="submit">Save Preferences</button>
              </form>
            </div>
          </div>
          <div class="card" style="padding:14px 20px">
            <div class="form-grid">
              <label>Search Guests <input type="search" id="custSearchIn" value="${esc(cf.search)}" placeholder="Name, email, phone..."></label>
              <button class="btn primary" id="btnCustSearch" type="button">Filter Guests</button>
              <div class="flex-row" style="justify-content:flex-end">
                <button class="btn secondary btn-sm" id="custPrev" ${cf.page <= 1 ? 'disabled' : ''}>← Prev</button>
                <span class="muted">Page ${cf.page}/${cPages}</span>
                <button class="btn secondary btn-sm" id="custNext" ${cf.page >= cPages ? 'disabled' : ''}>Next →</button>
              </div>
            </div>
          </div>
          <div class="grid-2">
            <div class="card"><h2>Customer Directory (${filteredCusts.length})</h2>${renderTable(pageCusts)}</div>
            <div class="card"><h2>1:1 Customer Profiles</h2>${renderTable(pageProfs)}</div>
          </div>`;
        if (token !== state.version) return;
        content.innerHTML = html;
        $('#btnCustSearch')?.addEventListener('click', () => { state.custFilter = { search: $('#custSearchIn').value, page: 1 }; renderPage(); });
        $('#custPrev')?.addEventListener('click', () => { state.custFilter.page = Math.max(1, state.custFilter.page - 1); renderPage(); });
        $('#custNext')?.addEventListener('click', () => { state.custFilter.page += 1; renderPage(); });
        $('#addCustForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try { const r = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'customer' }); toast(r.message); renderPage(); } catch (err) { toast(err.message, true); }
        });
        $('#updProfForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try { const r = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'profile' }); toast(r.message); renderPage(); } catch (err) { toast(err.message, true); }
        });
        $('#btnCustSql')?.addEventListener('click', () => openSqlDrawer('Customer Registration & Profile Trigger', 'INSERT INTO Customer(name, email, phone) VALUES (?, ?, ?);\n\n-- Trigger CreateCustomerProfile:\nINSERT INTO CustomerProfile(customer_id) VALUES (NEW.id);', ['Customer', 'CustomerProfile'], 'Automatically maintain 1:1 CustomerProfile on guest creation.', 'Demonstrates AFTER INSERT trigger and shared PK/FK 1:1 relationship.'));
        return;
      }

      if (state.page === 'Payments') {
        const [books, pays] = await Promise.all([
          api('records?table=BookingDetails&sort=id&dir=DESC&limit=100'),
          api('records?table=Payment&sort=id&dir=DESC&limit=100'),
        ]);
        html = `
          <div class="card" style="border-left:4px solid var(--gold)">
            <div class="card-head">
              <div><h2>Record Demonstration Deposit</h2><p>Simulated academic payment records only — no real payment gateway or card processing.</p></div>
            </div>
            <form id="addPayForm" class="form-grid">
              <label>Reservation <select name="rid">${books.rows.map(b => `<option value="${b.id}">#${b.id} · ${esc(b.customer)} (${b.status})</option>`).join('')}</select></label>
              <label>Amount (INR) <input type="number" name="amount" min="0" step="0.01" value="1000" required></label>
              <label>Method <select name="method"><option>Demo Deposit</option><option>UPI</option><option>Card</option><option>Cash</option></select></label>
              <button class="btn primary" type="submit">Record Demo Payment</button>
            </form>
          </div>
          <div class="card"><h2>Payment Ledger</h2>${renderTable(pays.rows)}</div>`;
        if (token !== state.version) return;
        content.innerHTML = html;
        $('#addPayForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try { const r = await api('write', { ...Object.fromEntries(new FormData(e.target)), op: 'payment' }); toast(r.message); renderPage(); } catch (err) { toast(err.message, true); }
        });
        return;
      }

      if (state.page === 'Analytics') {
        const [restPerf, cancelRates, multiCust, utilTables] = await Promise.all([
          api('query?id=restaurant-booking-counts'),
          api('query?id=restaurant-cancellation-rates'),
          api('query?id=customers-multiple-restaurants'),
          api('query?id=highest-utilization-tables'),
        ]);
        html = `
          <div class="grid-2">
            <div class="card">
              <div class="card-head"><div><h2>Restaurant Bookings &amp; Revenue</h2></div><button class="btn secondary btn-sm" data-viewq="restaurant-booking-counts">View SQL</button></div>
              ${renderTable(restPerf.rows, restPerf.columns)}
            </div>
            <div class="card">
              <div class="card-head"><div><h2>Cancellation Rates (%)</h2></div><button class="btn secondary btn-sm" data-viewq="restaurant-cancellation-rates">View SQL</button></div>
              ${renderTable(cancelRates.rows, cancelRates.columns)}
            </div>
            <div class="card">
              <div class="card-head"><div><h2>Multi-Restaurant Guests (M:N)</h2></div><button class="btn secondary btn-sm" data-viewq="customers-multiple-restaurants">View SQL</button></div>
              ${renderTable(multiCust.rows, multiCust.columns)}
            </div>
            <div class="card">
              <div class="card-head"><div><h2>Top Utilized Tables</h2></div><button class="btn secondary btn-sm" data-viewq="highest-utilization-tables">View SQL</button></div>
              ${renderTable(utilTables.rows, utilTables.columns)}
            </div>
          </div>`;
        if (token !== state.version) return;
        content.innerHTML = html;
        const qMap = {
          'restaurant-booking-counts': restPerf,
          'restaurant-cancellation-rates': cancelRates,
          'customers-multiple-restaurants': multiCust,
          'highest-utilization-tables': utilTables,
        };
        content.querySelectorAll('[data-viewq]').forEach(b => b.addEventListener('click', () => {
          const q = qMap[b.dataset.viewq];
          openSqlDrawer(q.title, q.sql, q.tables, q.problem, q.explanation);
        }));
        return;
      }

      if (state.page === 'SQL Lab') {
        const cats = ['All', 'Fundamentals', 'Aggregates', 'Joins', 'Subqueries', 'Advanced'];
        const filtered = window.SQL_CATALOG.map((q, i) => ({ ...q, idx: i })).filter(q =>
          (state.sqlCategory === 'All' || q.category === state.sqlCategory) &&
          (!state.sqlSearch || (q.title + ' ' + q.subcategory + ' ' + q.problem).toLowerCase().includes(state.sqlSearch.toLowerCase()))
        );
        const current = window.SQL_CATALOG[state.qid] || window.SQL_CATALOG[0];

        html = `
          <div class="grid-split">
            <div class="card">
              <h2>Query Catalog (${filtered.length})</h2>
              <input type="search" id="sqlSearchInput" placeholder="Search SQL concepts..." value="${esc(state.sqlSearch)}" class="mt-1">
              <div class="tabs mt-1" style="margin-bottom:10px">
                ${cats.map(c => `<button class="tab-btn ${state.sqlCategory === c ? 'active' : ''}" data-sqlcat="${c}" style="padding:4px 9px;font-size:11.5px">${c}</button>`).join('')}
              </div>
              <div class="catalog-list">
                ${filtered.map(q => `
                  <button class="catalog-item ${q.idx === state.qid ? 'active' : ''}" data-qid="${q.idx}">
                    <strong>${q.idx + 1}. ${esc(q.title)}</strong>
                    <small>${esc(q.category)} · ${esc(q.subcategory)}</small>
                  </button>`).join('')}
              </div>
            </div>

            <div>
              <div class="card">
                <div class="card-head">
                  <div>
                    <span class="badge pk">${esc(current.category)}</span>
                    <span class="badge info">${esc(current.subcategory)}</span>
                    <h2 class="mt-1">${esc(current.title)}</h2>
                  </div>
                  <div class="flex-row">
                    <button class="btn secondary btn-sm" id="btnCopySql">Copy SQL</button>
                    <button class="btn primary" id="btnRunSql">Execute on MySQL</button>
                  </div>
                </div>
                <p><strong>Business Problem:</strong> ${esc(current.problem)}</p>
                <p><strong>Tables:</strong> ${current.tables.map(t => `<span class="badge info">${esc(t)}</span>`).join(' ')}</p>
                <pre class="code-block">${highlightSQL(current.sql)}</pre>
                <p><strong>Explanation:</strong> ${esc(current.explanation)}</p>
                <p class="muted"><strong>Key Clauses:</strong> ${esc(current.clauses)} | <strong>Expected:</strong> ${esc(current.expected)}</p>
                <div id="sqlResultOut" class="mt-2"></div>
              </div>

              <div class="card">
                <div class="card-head">
                  <div><h2>Controlled Triggers, Transactions &amp; DML Sandbox</h2><p>Isolated from the read-only catalog above — safely executes COMMIT, ROLLBACK, DML, and Trigger validations without leaving test clutter.</p></div>
                </div>
                <div class="flex-row">
                  <button class="btn secondary btn-sm" data-sandbox="dml">DML (INSERT/UPDATE/DELETE)</button>
                  <button class="btn secondary btn-sm" data-sandbox="tx_commit">Transaction COMMIT</button>
                  <button class="btn secondary btn-sm" data-sandbox="tx_rollback">Transaction ROLLBACK</button>
                  <button class="btn secondary btn-sm" data-sandbox="trigger_profile">Trigger: Auto-Profile</button>
                  <button class="btn danger btn-sm" data-sandbox="trigger_overlap">Trigger: Overlap Rejection</button>
                </div>
                <div id="sandboxOut" class="mt-2"></div>
              </div>
            </div>
          </div>`;

        if (token !== state.version) return;
        content.innerHTML = html;

        $('#sqlSearchInput')?.addEventListener('input', e => { state.sqlSearch = e.target.value; renderPage(); });
        content.querySelectorAll('[data-sqlcat]').forEach(b => b.addEventListener('click', () => { state.sqlCategory = b.dataset.sqlcat; renderPage(); }));
        content.querySelectorAll('[data-qid]').forEach(b => b.addEventListener('click', () => { state.qid = Number(b.dataset.qid); renderPage(); }));
        $('#btnCopySql')?.addEventListener('click', () => { navigator.clipboard?.writeText(current.sql); toast('SQL copied'); });

        $('#btnRunSql')?.addEventListener('click', async () => {
          try {
            const res = await api('query?id=' + state.qid);
            $('#sqlResultOut').innerHTML = `
              <div class="flex-row" style="margin-bottom:8px">
                <span class="badge ok">${res.row_count} row(s)</span>
                <span class="badge info">${res.elapsed_ms} ms</span>
              </div>
              ${res.row_count ? renderTable(res.rows, res.columns) : '<p class="muted">0 rows returned — query executed cleanly against MySQL.</p>'}`;
          } catch (err) { toast(err.message, true); }
        });

        content.querySelectorAll('[data-sandbox]').forEach(b => b.addEventListener('click', async () => {
          try {
            const res = await api('lab/sandbox', { demo: b.dataset.sandbox });
            let extra = '';
            if (res.before) extra += `<h4>Before State</h4>${renderTable(res.before)}`;
            if (res.during) extra += `<h4>During Transaction</h4>${renderTable(res.during)}`;
            if (res.after) extra += `<h4>After State</h4>${renderTable(res.after)}`;
            if (res.database_error) extra += `<p class="badge err" style="padding:8px 12px;border-radius:8px;white-space:normal">Database Rejected (SQLSTATE 45000): ${esc(res.database_error)}</p>`;
            $('#sandboxOut').innerHTML = `<h3>${esc(res.title)}</h3><p>${esc(res.explanation)}</p><pre class="code-block">${highlightSQL(res.sql)}</pre>${extra}`;
          } catch (err) { toast(err.message, true); }
        }));
        return;
      }

      if (state.page === 'MongoDB Lab') {
        html = `
          <div class="card" style="border-left:4px solid var(--gold)">
            <div class="card-head">
              <div>
                <h2>MongoDB Document &amp; Aggregation Studio</h2>
                <p><strong>Polyglot Role:</strong> MySQL manages authoritative reservations, customers, table assignments, payments, and audits; MongoDB stores flexible restaurant menus, dietary tags, and customer reviews linked via <code>restaurant_id</code>.</p>
              </div>
              <button class="btn gold" id="btnMongoSeed">Seed Sample Documents</button>
            </div>
            <form id="mongoForm" class="form-grid">
              <label>Collection
                <select name="collection">
                  <option value="restaurant_details">restaurant_details</option>
                  <option value="customer_reviews">customer_reviews</option>
                  <option value="demo_lab">demo_lab (sandbox)</option>
                </select>
              </label>
              <label>Operation
                <select name="op">
                  <option value="find">find (All Documents)</option>
                  <option value="findOne">findOne (By Restaurant ID)</option>
                  <option value="insertOne">insertOne / $push Embedded Dish</option>
                  <option value="insertMany">insertMany (demo_lab)</option>
                  <option value="updateOne">updateOne ($set Positional Price)</option>
                  <option value="updateMany">updateMany ($gte + $inc)</option>
                  <option value="deleteOne">deleteOne / $pull Dish</option>
                  <option value="deleteMany">deleteMany (demo_lab)</option>
                  <option value="operators">Operators ($elemMatch / $in / $and / $regex)</option>
                  <option value="aggregate">Aggregation ($unwind → $group → $sort)</option>
                </select>
              </label>
              <label>Restaurant ID <input type="number" name="restaurant_id" value="1" min="1"></label>
              <label>Dish / Name / Pattern <input type="text" name="name" value="Paneer Tikka"></label>
              <label>Price / Threshold <input type="number" name="price" value="300"></label>
              <label>Operator Preset
                <select name="preset">
                  <option value="elemMatch">$elemMatch (veg &amp; price &lt; threshold)</option>
                  <option value="in_and_or">$and + $in + $or + $exists</option>
                  <option value="regex">$regex + $ne</option>
                </select>
              </label>
              <button class="btn primary" type="submit">Execute MongoDB</button>
            </form>
            <div id="mongoResultOut" class="mt-2"></div>
          </div>`;
        if (token !== state.version) return;
        content.innerHTML = html;

        const showMongo = res => {
          const beforeHtml = res.before_documents
            ? `<h4 class="mt-1">Before State</h4><pre class="code-block">${esc(JSON.stringify(res.before_documents, null, 2))}</pre>`
            : '';
          $('#mongoResultOut').innerHTML = `
            <div class="flex-row">
              <span class="badge ok">${esc(res.operation)}</span>
              <span class="badge info">Collection: ${esc(res.collection)}</span>
              <span class="badge pk">Affected / Returned: ${res.affected}</span>
            </div>
            ${res.purpose ? `<p class="mt-1"><strong>Purpose:</strong> ${esc(res.purpose)}</p>` : ''}
            ${res.explanation ? `<p class="muted">${esc(res.explanation)}</p>` : ''}
            <pre class="code-block">${esc(res.shell_query || '')}</pre>
            ${beforeHtml}
            ${res.before_documents ? '<h4 class="mt-1">After / Result State</h4>' : ''}
            <pre class="code-block">${esc(JSON.stringify(res.documents, null, 2))}</pre>`;
        };

        $('#btnMongoSeed')?.addEventListener('click', async () => {
          try { const r = await api('mongo', { op: 'seed' }); toast('MongoDB sample documents seeded'); showMongo(r); } catch (err) { toast(err.message, true); }
        });
        $('#mongoForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try { const r = await api('mongo', Object.fromEntries(new FormData(e.target))); showMongo(r); } catch (err) { toast(err.message, true); }
        });
        return;
      }

      if (state.page === 'Database design') {
        const meta = await api('design');
        if (token !== state.version) return;
        window.ReserveDesignStudio.render(content, state, meta, patch => {
          Object.assign(state, patch);
          renderPage();
        });
        return;
      }

      if (state.page === 'Records') {
        const relations = [...window.DB_TABLES, ...window.DB_VIEWS];
        const q = new URLSearchParams({
          table: state.relation,
          search: state.recSearch,
          sort: state.recSort,
          dir: state.recDir,
          page: state.recPage,
          limit: 50,
        });
        const d = await api('records?' + q.toString());
        if (token !== state.version) return;

        html = `
          <div class="card">
            <div class="card-head">
              <div><h2>Database Records Explorer</h2><p>${d.total} total rows in ${esc(state.relation)} (allowlisted)</p></div>
              <div class="flex-row">
                <button class="btn secondary btn-sm" id="btnRecSql">View SQL</button>
                <button class="btn secondary btn-sm" id="btnRecSchema">View Schema DDL</button>
                <button class="btn gold btn-sm" id="btnExportCsv">Export CSV</button>
              </div>
            </div>
            <div class="form-grid" style="margin-bottom:14px">
              <label>Relation (Table / View)
                <select id="recTableSelect">
                  ${relations.map(t => `<option value="${t}" ${t === state.relation ? 'selected' : ''}>${t}</option>`).join('')}
                </select>
              </label>
              <label>Search Rows <input type="search" id="recSearchInput" value="${esc(state.recSearch)}" placeholder="Filter any column..."></label>
              <button class="btn primary" id="btnRecApply" type="button">Apply</button>
            </div>
            ${renderTable(d.rows, d.columns, { sortable: true, sortCol: state.recSort, sortDir: state.recDir })}
            <div class="flex-row mt-1" style="justify-content:space-between">
              <span class="muted">Page ${d.page} · Showing ${d.rows.length} of ${d.total}</span>
              <div class="flex-row">
                <button class="btn secondary btn-sm" id="btnPrevPage" ${d.page <= 1 ? 'disabled' : ''}>← Prev</button>
                <button class="btn secondary btn-sm" id="btnNextPage" ${d.page * d.limit >= d.total ? 'disabled' : ''}>Next →</button>
              </div>
            </div>
          </div>`;
        content.innerHTML = html;

        $('#recTableSelect')?.addEventListener('change', e => { state.relation = e.target.value; state.recPage = 1; state.recSort = ''; renderPage(); });
        $('#btnRecApply')?.addEventListener('click', () => { state.recSearch = $('#recSearchInput').value; state.recPage = 1; renderPage(); });
        $('#btnPrevPage')?.addEventListener('click', () => { state.recPage = Math.max(1, state.recPage - 1); renderPage(); });
        $('#btnNextPage')?.addEventListener('click', () => { state.recPage += 1; renderPage(); });
        content.querySelectorAll('th[data-sort]').forEach(th => th.addEventListener('click', () => {
          const col = th.dataset.sort;
          state.recDir = (state.recSort === col && state.recDir === 'ASC') ? 'DESC' : 'ASC';
          state.recSort = col;
          renderPage();
        }));
        $('#btnRecSql')?.addEventListener('click', () => openSqlDrawer(`Select ${state.relation}`, d.sql, [state.relation], 'Browse allowlisted table or view records.', 'Uses allowlisted identifier + parameterized search/LIMIT/OFFSET.'));
        $('#btnRecSchema')?.addEventListener('click', async () => {
          try {
            const s = await api('schema?table=' + state.relation);
            const ddl = Object.values(s.ddl[0] || {}).join('\n');
            openDrawer('TABLE SCHEMA', state.relation, `<pre class="code-block">${highlightSQL(ddl)}</pre>${renderTable(s.columns)}`);
          } catch (err) { toast(err.message, true); }
        });
        $('#btnExportCsv')?.addEventListener('click', () => {
          if (!d.rows.length) return toast('No rows to export', true);
          const cols = d.columns;
          const csv = [cols.join(','), ...d.rows.map(r => cols.map(c => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
          a.download = `${state.relation}.csv`;
          a.click();
        });
        return;
      }

      if (state.page === 'Demo Guide') {
        if (token !== state.version) return;
        window.ReserveDemoGuide.render(content, state, (targetPage, patch = {}) => {
          Object.assign(state, patch, { page: targetPage });
          renderPage();
        });
        return;
      }
    } catch (err) {
      if (token !== state.version) return;
      const msg = String(err.message || 'Unknown error');
      const isConnErr = /credentials are not configured|access denied|can't connect|connection refused|timed out|lost connection/i.test(msg);
      content.innerHTML = `
        <div class="card" style="border-left:4px solid var(--danger)">
          <h2>${isConnErr ? 'Database Connection Required' : 'Query or Operation Error'}</h2>
          <p>${esc(msg)}</p>
          <p class="muted">${isConnErr
            ? 'Ensure local MySQL 8.0 is running, copy <code>.env.example</code> to <code>.env</code>, and configure <code>MYSQL_USER</code> and <code>MYSQL_PASSWORD</code> for the <code>tableledger</code> database.'
            : 'MySQL is connected, but the SQL query or schema operation returned an error above. Try clicking <strong>Migrate &amp; Seed</strong> or inspect the query in SQL Lab.'}</p>
          <button class="btn primary btn-sm" id="retryBtn">Retry</button>
        </div>`;
      $('#retryBtn')?.addEventListener('click', renderPage);
    }
  }

  // Global navigation & shell listeners
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-page]');
    if (btn) {
      state.page = btn.dataset.page;
      $('#sidebar').classList.remove('open');
      $('#sidebarBackdrop').hidden = true;
      renderPage();
    }
  });

  $('#drawerClose')?.addEventListener('click', closeDrawer);
  $('#drawerBackdrop')?.addEventListener('click', closeDrawer);
  $('#mobileMenuBtn')?.addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#sidebarBackdrop').hidden = false; });
  $('#collapseSidebar')?.addEventListener('click', () => { $('#sidebar').classList.remove('open'); $('#sidebarBackdrop').hidden = true; });
  $('#sidebarBackdrop')?.addEventListener('click', () => { $('#sidebar').classList.remove('open'); $('#sidebarBackdrop').hidden = true; });

  $('#btnHealthCheck')?.addEventListener('click', async () => {
    try {
      const h = await api('health');
      refreshHealthPills();
      openDrawer(
        'SYSTEM HEALTH & DEMO SETUP',
        'Database Connectivity',
        `<div class="card"><h3>MySQL 8.0 (${esc(h.mysql.database)})</h3>
           <p>${h.mysql.connected ? `<span class="badge ok">Connected</span> · ${h.mysql.tables_and_views} relations · ${h.mysql.views} views · ${h.mysql.triggers} triggers · ${h.mysql.procedures} procedures` : `<span class="badge err">Disconnected</span> ${esc(h.mysql.error)}`}</p>
         </div>
         <div class="card"><h3>MongoDB (${esc(h.mongodb.database)})</h3>
           <p>${h.mongodb.connected ? `<span class="badge ok">Connected (v${esc(h.mongodb.version)})</span> · Collections: ${esc((h.mongodb.collections || []).join(', ') || 'none yet')}` : `<span class="badge err">Unavailable</span> ${esc(h.mongodb.error)}`}</p>
         </div>
         <div class="card" style="background:var(--ivory)">
           <h3>Local Demo Administration</h3>
           <p class="muted">Safely apply idempotent schema updates and insert sample demonstration records if missing (never erases existing data).</p>
           <button id="drawerMigrateSeed" class="btn primary btn-sm" type="button">Run Idempotent Migrate &amp; Seed</button>
         </div>`
      );
      $('#drawerMigrateSeed')?.addEventListener('click', () => {
        confirmModal(
          'Run Idempotent Migration & Demo Seed?',
          'Safely adds any missing schema columns/routines without erasing existing data, and inserts sample demo records if missing.',
          async () => {
            try {
              await api('migrate', { seed: true });
              toast('Migration & demo seed completed');
              refreshHealthPills();
              closeDrawer();
              renderPage();
            } catch (err) { toast(err.message, true); }
          }
        );
      });
    } catch (err) { toast(err.message, true); }
  });

  refreshHealthPills();
  renderPage();
})();
