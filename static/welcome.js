/* Reservé — Landing Page Interactivity */
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Scroll Reveal
  const els = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add('visible');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12 });
    els.forEach(el => io.observe(el));
  } else {
    els.forEach(el => el.classList.add('visible'));
  }

  // Product Showcase
  const CAPS = [
    {
      title: 'Reservation Orchestration',
      sub: 'Guided booking lifecycle & state machine',
      desc: 'Create validated reservations via CreateReservation(), assign eligible tables with row-level locking, and transition through Pending → Confirmed → Seated → Completed or Cancelled with full audit logging.',
      sql: "CALL CreateReservation(customer_id, restaurant_id, start_time, end_time, party_size);\nCALL AssignTable(reservation_id, table_id);",
      href: '/?page=Reservations',
      cta: 'Open Reservations →',
    },
    {
      title: 'Real-Time Table Availability',
      sub: 'Half-open interval conflict detection',
      desc: 'Back-to-back bookings never collide falsely. A table booked from 18:00 to 19:00 remains immediately available at 19:00 using strict inequality interval checks.',
      sql: "WHERE r.status IN ('Confirmed', 'Seated')\n  AND r.start_time < requested_end\n  AND r.end_time > requested_start",
      href: '/?page=Dining+floor',
      cta: 'Inspect Availability →',
    },
    {
      title: 'Interactive Dining Floor',
      sub: 'Shape-aware tables & details drawer',
      desc: 'Filter by restaurant, date, time window, minimum seating capacity, and availability status. Click any table to inspect its active reservation in a slide-over drawer.',
      sql: "SELECT t.*, CASE WHEN EXISTS (...) THEN 'Reserved' ELSE 'Available' END availability\nFROM DiningTable t WHERE restaurant_id = ?;",
      href: '/?page=Dining+floor',
      cta: 'Open Dining Floor →',
    },
    {
      title: 'Guest Profiles & Preferences',
      sub: '1:1 shared-PK profile automation',
      desc: 'Registering a customer fires the CreateCustomerProfile AFTER INSERT trigger, guaranteeing every guest has a 1:1 profile for seating, dietary preferences, and VIP tier.',
      sql: "CREATE TRIGGER CreateCustomerProfile AFTER INSERT ON Customer\nFOR EACH ROW INSERT INTO CustomerProfile(customer_id) VALUES (NEW.id);",
      href: '/?page=Customers',
      cta: 'Open Customers →',
    },
    {
      title: 'Restaurant Analytics',
      sub: 'Live KPIs, cancellation rates & utilization',
      desc: 'Compare restaurant booking volumes, demo deposit revenue, multi-restaurant repeat guests, and peak table utilization directly from SQL views and aggregate queries.',
      sql: "SELECT rt.name, COUNT(r.id) bookings, ROUND(100.0 * SUM(r.status='Cancelled') / NULLIF(COUNT(r.id),0), 2) cancel_pct\nFROM Restaurant rt LEFT JOIN Reservation r ON r.restaurant_id = rt.id GROUP BY rt.id;",
      href: '/?page=Analytics',
      cta: 'View Analytics →',
    },
    {
      title: 'SQL & MongoDB Intelligence',
      sub: '21 SQL demos, sandboxed TCL & PyMongo',
      desc: 'Run parameterized SQL demonstrations, transaction COMMIT/ROLLBACK sandboxes, EXPLAIN index plans, and MongoDB CRUD & aggregation pipelines side by side.',
      sql: "EXPLAIN SELECT id, start_time FROM Reservation WHERE restaurant_id = 1 AND start_time >= CURRENT_DATE;",
      href: '/?page=SQL+Lab',
      cta: 'Launch SQL Lab →',
    },
  ];

  let activeCap = 0;
  function renderShowcase() {
    const list = document.getElementById('capList');
    const detail = document.getElementById('capDetail');
    if (!list || !detail) return;
    list.innerHTML = CAPS.map((c, i) => `
      <button class="w-cap-btn ${i === activeCap ? 'active' : ''}" data-cap="${i}" type="button">
        <strong>${esc(c.title)}</strong>
        <small>${esc(c.sub)}</small>
      </button>`).join('');
    const cur = CAPS[activeCap];
    detail.innerHTML = `
      <h3>${esc(cur.title)}</h3>
      <p>${esc(cur.desc)}</p>
      <pre class="w-code">${esc(cur.sql)}</pre>
      <a href="${esc(cur.href)}" class="w-link">${esc(cur.cta)}</a>`;
    list.querySelectorAll('[data-cap]').forEach(b => b.addEventListener('click', () => {
      activeCap = Number(b.dataset.cap);
      renderShowcase();
    }));
  }
  renderShowcase();

  // Live Dining Floor Spotlight
  async function loadSpotlight(slot) {
    const grid = document.getElementById('welcomeFloorGrid');
    const summary = document.getElementById('welcomeFloorSummary');
    if (!grid) return;
    const [s, e] = slot.split('-');
    const today = new Date().toLocaleDateString('en-CA');
    try {
      const res = await fetch(`/api/floor?restaurant=1&start=${today}%20${s}:00&end=${today}%20${e}:00`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load floor');
      grid.innerHTML = data.rows.map(t => `
        <div class="w-tile ${esc(t.shape)} ${esc(t.availability)}">
          <strong>T${t.table_number}</strong>
          <span>${t.capacity} seats · ${esc(t.shape)}</span>
          <span style="margin-top:4px;font-weight:600">${esc(t.availability)}</span>
        </div>`).join('');
      const avail = data.rows.filter(t => t.availability === 'Available').length;
      if (summary) summary.textContent = `Olive Kitchen (${today} · ${slot}): ${avail} of ${data.rows.length} tables available`;
    } catch (err) {
      grid.innerHTML = `<p class="w-muted">${esc(err.message)}</p>`;
    }
  }

  document.querySelectorAll('[data-slot]').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('[data-slot]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    loadSpotlight(btn.dataset.slot);
  }));
  loadSpotlight('19:00-20:30');
})();
