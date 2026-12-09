/* Reservé — Landing Experience V2 Choreography */
(function () {
  const nav = document.getElementById('mainNav');
  if (nav) {
    window.addEventListener('scroll', () => {
      nav.classList.toggle('scrolled', window.scrollY > 12);
    }, { passive: true });
  }

  const STAGES = [
    {
      badge: '1 · Reservation Received',
      title: 'Meera Nair · Party of 4 · 19:30–21:00',
      desc: 'Request validated against operating hours and party capacity.',
      ringFill: '#1F4A3E',
      ringStroke: '#A7B9A8',
      t2Label: '4 SEATS · CHECKING',
    },
    {
      badge: '2 · Eligible Table Identified',
      title: 'Table T2 · Round 4-Top · Window Bay',
      desc: 'Correlated NOT EXISTS confirms zero overlapping Confirmed or Seated bookings.',
      ringFill: '#245849',
      ringStroke: '#C8A96B',
      t2Label: 'ELIGIBLE ✓',
    },
    {
      badge: '3 · Table Allocated (Row-Locked)',
      title: 'AssignTable(reservation_id, T2) Committed',
      desc: 'DiningTable row locked FOR UPDATE; Reservation status updated to Confirmed.',
      ringFill: '#3B2F1D',
      ringStroke: '#C8A96B',
      t2Label: 'RESERVED',
    },
    {
      badge: '4 · Guest Seated',
      title: 'Meera Nair Seated at Table T2',
      desc: 'Host marks arrival; AuditReservationStatus logs Confirmed → Seated.',
      ringFill: '#462424',
      ringStroke: '#E08B8B',
      t2Label: 'OCCUPIED',
    },
    {
      badge: '5 · Service Completed',
      title: 'Table T2 Released for Next Seating',
      desc: 'Service closed cleanly; historical audit and payment records preserved.',
      ringFill: '#1F4A3E',
      ringStroke: '#A7B9A8',
      t2Label: 'AVAILABLE',
    },
  ];

  let idx = 0;
  const badgeEl = document.getElementById('stageBadge');
  const titleEl = document.getElementById('stageTitle');
  const descEl = document.getElementById('stageDesc');
  const ringEl = document.getElementById('t2Ring');
  const labelEl = document.getElementById('t2Label');
  const pills = document.querySelectorAll('[data-stage]');

  function applyStage(i) {
    idx = i;
    const s = STAGES[i];
    if (badgeEl) badgeEl.textContent = s.badge;
    if (titleEl) titleEl.textContent = s.title;
    if (descEl) descEl.textContent = s.desc;
    if (ringEl) {
      ringEl.setAttribute('fill', s.ringFill);
      ringEl.setAttribute('stroke', s.ringStroke);
    }
    if (labelEl) labelEl.textContent = s.t2Label;
    pills.forEach(p => p.classList.toggle('active', Number(p.dataset.stage) === i));
  }

  pills.forEach(p => p.addEventListener('click', () => applyStage(Number(p.dataset.stage))));

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    setInterval(() => {
      applyStage((idx + 1) % STAGES.length);
    }, 3200);
  }
})();
