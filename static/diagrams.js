/* Reservé — Interactive SVG Diagram Engine (Chen ER, Crow's Foot Schema, Architecture) */
window.ReserveDiagrams = (function () {
  function attachPanZoom(stageEl, innerEl, toolbarEl) {
    if (!stageEl || !innerEl) return;
    let scale = 1, tx = 0, ty = 0, dragging = false, sx = 0, sy = 0;

    function apply() {
      innerEl.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    }

    stageEl.addEventListener('wheel', e => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1.12 : 0.89;
      scale = Math.min(2.8, Math.max(0.4, scale * delta));
      apply();
    }, { passive: false });

    stageEl.addEventListener('mousedown', e => {
      dragging = true;
      sx = e.clientX - tx;
      sy = e.clientY - ty;
    });
    window.addEventListener('mousemove', e => {
      if (!dragging) return;
      tx = e.clientX - sx;
      ty = e.clientY - sy;
      apply();
    });
    window.addEventListener('mouseup', () => { dragging = false; });

    if (toolbarEl) {
      toolbarEl.addEventListener('click', e => {
        const act = e.target.closest('[data-diag]')?.dataset.diag;
        if (!act) return;
        if (act === 'zoom-in') { scale = Math.min(2.8, scale * 1.2); apply(); }
        if (act === 'zoom-out') { scale = Math.max(0.4, scale * 0.82); apply(); }
        if (act === 'reset') { scale = 1; tx = 0; ty = 0; apply(); }
        if (act === 'fullscreen') { stageEl.classList.toggle('fullscreen'); }
        if (act === 'export-svg') {
          const svg = innerEl.querySelector('svg');
          if (!svg) return;
          const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = (svg.dataset.filename || 'reserve-diagram') + '.svg';
          a.click();
          URL.revokeObjectURL(url);
        }
      });
    }
  }

  function renderChenER(mode = 'compact') {
    const isDetailed = mode === 'detailed';
    const w = 1120, h = isDetailed ? 760 : 580;

    const entity = (x, y, name, weak = false, assoc = false) => {
      let g = `<g transform="translate(${x},${y})">`;
      if (weak) {
        g += `<rect x="-78" y="-26" width="156" height="52" rx="4" fill="#FDF4E3" stroke="#8B5E1A" stroke-width="2"/>`;
        g += `<rect x="-72" y="-20" width="144" height="40" rx="2" fill="none" stroke="#8B5E1A" stroke-width="1.5"/>`;
      } else if (assoc) {
        g += `<rect x="-78" y="-26" width="156" height="52" rx="4" fill="#E3F3EA" stroke="#102E26" stroke-width="2"/>`;
        g += `<polygon points="0,-22 70,0 0,22 -70,0" fill="#FFF9EC" stroke="#C8A96B" stroke-width="1.5"/>`;
      } else {
        g += `<rect x="-76" y="-24" width="152" height="48" rx="4" fill="#E3F3EA" stroke="#102E26" stroke-width="2"/>`;
      }
      g += `<text x="0" y="5" text-anchor="middle" font-family="Georgia,serif" font-size="13.5" font-weight="600" fill="#102E26">${name}</text></g>`;
      return g;
    };

    const diamond = (x, y, label, identifying = false) => {
      let g = `<g transform="translate(${x},${y})">`;
      g += `<polygon points="0,-28 64,0 0,28 -64,0" fill="#FFF9EC" stroke="#1D4035" stroke-width="1.8"/>`;
      if (identifying) {
        g += `<polygon points="0,-22 52,0 0,22 -52,0" fill="none" stroke="#8B5E1A" stroke-width="1.3"/>`;
      }
      g += `<text x="0" y="4" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="#102E26">${label}</text></g>`;
      return g;
    };

    const attr = (x, y, label, kind = 'normal') => {
      const dash = kind === 'derived' ? 'stroke-dasharray="4 3"' : '';
      const line = kind === 'pk'
        ? `<line x1="-26" y1="7" x2="26" y2="7" stroke="#102E26" stroke-width="1.3"/>`
        : kind === 'partial'
        ? `<line x1="-30" y1="7" x2="30" y2="7" stroke="#8B5E1A" stroke-width="1.3" stroke-dasharray="3 2"/>`
        : '';
      return `<g transform="translate(${x},${y})"><ellipse rx="46" ry="15" fill="#FFFEFA" stroke="#7A8E82" stroke-width="1.2" ${dash}/><text x="0" y="4" text-anchor="middle" font-size="10.5" fill="#202722">${label}</text>${line}</g>`;
    };

    const link = (x1, y1, x2, y2, card = '', lx = null, ly = null, doubleLine = false) => {
      const mx = lx ?? (x1 + x2) / 2;
      const my = ly ?? (y1 + y2) / 2 - 6;
      let s = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#5F6E65" stroke-width="${doubleLine ? 4 : 1.6}"/>`;
      if (doubleLine) {
        s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#FCFBF7" stroke-width="1.4"/>`;
      }
      if (card) {
        s += `<rect x="${mx - 16}" y="${my - 10}" width="32" height="16" rx="4" fill="#FCFBF7"/>`;
        s += `<text x="${mx}" y="${my + 2}" text-anchor="middle" font-size="11" font-weight="700" fill="#102E26">${card}</text>`;
      }
      return s;
    };

    let attrsSvg = '';
    if (isDetailed) {
      const attrLinks = [
        [150, 120, 70, 50], [150, 120, 150, 42], [150, 120, 235, 50],
        [950, 120, 875, 45], [950, 120, 960, 42], [950, 120, 1045, 50],
        [150, 340, 55, 295], [150, 340, 55, 345], [150, 340, 55, 395],
        [950, 340, 1055, 295], [950, 340, 1055, 345], [950, 340, 1055, 395],
        [550, 190, 465, 115], [550, 190, 550, 105], [550, 190, 635, 115],
        [240, 540, 145, 625], [240, 540, 240, 635], [240, 540, 335, 625],
        [860, 540, 770, 625], [860, 540, 865, 635], [860, 540, 960, 625],
      ];
      attrsSvg += attrLinks.map(([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#B8C4BA" stroke-width="1.1"/>`).join('');
      attrsSvg += [
        attr(70, 50, 'id', 'pk'), attr(150, 42, 'name'), attr(235, 50, 'location'),
        attr(875, 45, 'id', 'pk'), attr(960, 42, 'name'), attr(1045, 50, 'email (UK)'),
        attr(55, 295, 'id', 'pk'), attr(55, 345, 'table_no'), attr(55, 395, 'capacity'),
        attr(1055, 295, 'customer_id', 'pk'), attr(1055, 345, 'seating_pref'), attr(1055, 395, 'dietary_pref'),
        attr(465, 115, 'id', 'pk'), attr(550, 105, 'start / end'), attr(635, 115, 'party_size'),
        attr(145, 625, 'id', 'pk'), attr(240, 635, 'amount'), attr(335, 625, 'status'),
        attr(770, 625, 'change_no', 'partial'), attr(865, 635, 'old_status'), attr(960, 625, 'new_status'),
      ].join('');
    }

    return `<svg data-filename="reserve-chen-er-${mode}" viewBox="0 0 ${w} ${h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect width="${w}" height="${h}" fill="#FCFBF7"/>
      <text x="24" y="28" font-family="Georgia,serif" font-size="16" fill="#102E26">Reservé — Conceptual ER Diagram (Chen Notation · ${isDetailed ? 'Detailed' : 'Compact'})</text>
      ${attrsSvg}
      <!-- Relationships & Cardinalities -->
      ${link(150, 144, 150, 204, '1', 166, 178)}
      ${link(150, 260, 150, 316, 'N', 166, 290, true)}
      ${link(226, 120, 296, 155, '1', 262, 125)}
      ${link(404, 170, 472, 190, 'N', 438, 165, true)}
      ${link(950, 144, 950, 204, '1', 966, 178)}
      ${link(950, 260, 950, 316, '1', 966, 290, true)}
      ${link(874, 120, 804, 155, '1', 838, 125)}
      ${link(696, 170, 628, 190, 'N', 662, 165, true)}
      ${link(550, 216, 550, 272, '1', 566, 245)}
      ${link(550, 328, 550, 376, '0..1', 572, 354)}
      ${link(226, 340, 315, 385, '1', 265, 350)}
      ${link(425, 385, 472, 400, 'N', 448, 376)}
      ${link(490, 216, 305, 455, '1', 415, 315)}
      ${link(265, 495, 240, 516, 'N', 238, 502, true)}
      ${link(610, 216, 735, 380, '1', 680, 295)}
      ${link(790, 435, 860, 514, 'N', 835, 475, true)}

      <!-- Entities & Diamonds -->
      ${entity(150, 120, 'Restaurant')}
      ${diamond(150, 232, 'Owns')}
      ${entity(150, 340, 'DiningTable')}
      ${diamond(350, 160, 'Hosts')}
      ${entity(550, 190, 'Reservation', false, true)}
      ${diamond(750, 160, 'Makes')}
      ${entity(950, 120, 'Customer')}
      ${diamond(950, 232, 'Has Profile')}
      ${entity(950, 340, 'CustomerProfile')}
      ${diamond(550, 300, 'Assigned To')}
      ${entity(550, 400, 'TableAssignment')}
      ${diamond(365, 385, 'Uses Table')}
      ${diamond(280, 470, 'Paid By')}
      ${entity(240, 540, 'Payment')}
      ${diamond(765, 408, 'Audits', true)}
      ${entity(860, 540, 'ReservationAudit', true)}
    </svg>`;
  }

  function renderRelationalSchema(liveMeta) {
    const w = 1140, h = 680;
    const defaultCols = {
      Restaurant: ['PK id INT', 'name VARCHAR(100)', 'location VARCHAR(100)', 'cuisine VARCHAR(60)', 'phone VARCHAR(30)'],
      DiningTable: ['PK id INT', 'FK,UK restaurant_id INT', 'UK table_number INT', 'capacity INT CHECK(>0)', 'shape ENUM', 'status ENUM'],
      Customer: ['PK id INT', 'name VARCHAR(100)', 'UK email VARCHAR(150)', 'phone VARCHAR(30)'],
      CustomerProfile: ['PK,FK customer_id INT', 'seating_preference', 'dietary_preference', 'vip_tier ENUM'],
      Reservation: ['PK id INT', 'FK customer_id INT', 'FK restaurant_id INT', 'start_time DATETIME', 'end_time DATETIME', 'party_size INT', 'status ENUM', 'booking_source ENUM'],
      TableAssignment: ['PK,FK reservation_id INT', 'FK table_id INT', 'assigned_at TIMESTAMP'],
      Payment: ['PK id INT', 'FK reservation_id INT', 'amount DECIMAL(10,2)', 'payment_method ENUM', 'payment_status ENUM'],
      ReservationAudit: ['PK,FK reservation_id INT', 'PK change_no INT', 'old_status VARCHAR(20)', 'new_status VARCHAR(20)', 'changed_at TIMESTAMP'],
    };

    // Enrich from live INFORMATION_SCHEMA if available (normalize Windows lowercase table names)
    const canonical = {};
    Object.keys(defaultCols).forEach(k => { canonical[k.toLowerCase()] = k; });
    const colsByTable = { ...defaultCols };
    if (liveMeta && liveMeta.live && Array.isArray(liveMeta.columns)) {
      const fkSet = new Set((liveMeta.foreign_keys || []).map(f => `${f.TABLE_NAME.toLowerCase()}.${f.COLUMN_NAME.toLowerCase()}`));
      const grouped = {};
      for (const c of liveMeta.columns) {
        const key = canonical[c.TABLE_NAME.toLowerCase()] || c.TABLE_NAME;
        grouped[key] = grouped[key] || [];
        const tags = [];
        if (c.COLUMN_KEY === 'PRI') tags.push('PK');
        if (fkSet.has(`${c.TABLE_NAME.toLowerCase()}.${c.COLUMN_NAME.toLowerCase()}`)) tags.push('FK');
        if (c.COLUMN_KEY === 'UNI') tags.push('UK');
        const prefix = tags.length ? tags.join(',') + ' ' : '';
        grouped[key].push(`${prefix}${c.COLUMN_NAME} ${c.COLUMN_TYPE}`);
      }
      Object.assign(colsByTable, grouped);
    }

    const pos = {
      Restaurant: [40, 50],
      DiningTable: [40, 310],
      Customer: [830, 50],
      CustomerProfile: [830, 310],
      Reservation: [435, 50],
      TableAssignment: [435, 360],
      Payment: [40, 520],
      ReservationAudit: [830, 500],
    };

    const box = (name, x, y) => {
      const rows = (colsByTable[name] || []).slice(0, 9);
      const bh = 32 + rows.length * 19 + 8;
      let s = `<g transform="translate(${x},${y})">`;
      s += `<rect width="260" height="${bh}" rx="6" fill="#FFFEFA" stroke="#102E26" stroke-width="1.8"/>`;
      s += `<rect width="260" height="30" rx="6" fill="#102E26"/>`;
      s += `<rect y="20" width="260" height="10" fill="#102E26"/>`;
      s += `<text x="12" y="20" font-family="Georgia,serif" font-size="13.5" fill="#F5E4BD">${name}</text>`;
      rows.forEach((r, idx) => {
        const cy = 48 + idx * 19;
        const isPK = r.startsWith('PK');
        s += `<text x="12" y="${cy}" font-family="Consolas,monospace" font-size="11" fill="${isPK ? '#8B5E1A' : '#202722'}" font-weight="${isPK ? '700' : '400'}">${r.slice(0, 34)}</text>`;
      });
      s += `</g>`;
      return s;
    };

    const crow = (d, label, lx, ly) =>
      `<path d="${d}" fill="none" stroke="#1D4035" stroke-width="1.7"/>` +
      `<rect x="${lx - 22}" y="${ly - 9}" width="44" height="16" rx="4" fill="#FCFBF7"/>` +
      `<text x="${lx}" y="${ly + 3}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#102E26">${label}</text>`;

    return `<svg data-filename="reserve-relational-schema" viewBox="0 0 ${w} ${h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect width="${w}" height="${h}" fill="#FCFBF7"/>
      <text x="24" y="28" font-family="Georgia,serif" font-size="16" fill="#102E26">Reservé — Physical Relational Schema (Crow's Foot Notation${liveMeta?.live ? ' · Live INFORMATION_SCHEMA' : ''})</text>
      ${crow('M170 185 V310', '1 : N', 170, 248)}
      ${crow('M300 120 H435', '1 : N', 368, 120)}
      ${crow('M830 120 H695', '1 : N', 762, 120)}
      ${crow('M960 170 V310', '1 : 1', 960, 240)}
      ${crow('M565 250 V360', '1 : 0..1', 565, 305)}
      ${crow('M300 400 H435', '1 : N', 368, 400)}
      ${crow('M435 200 H355 V560 H300', '1 : N', 355, 500)}
      ${crow('M695 200 H765 V560 H830', '1 : N (Weak)', 765, 500)}
      ${Object.entries(pos).map(([name, [x, y]]) => box(name, x, y)).join('')}
    </svg>`;
  }

  function renderArchitectureDiagram() {
    return `<svg data-filename="reserve-architecture" viewBox="0 0 980 340" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect width="980" height="340" fill="#FCFBF7"/>
      <text x="24" y="28" font-family="Georgia,serif" font-size="16" fill="#102E26">Reservé — Hybrid Polyglot System Architecture</text>
      <g transform="translate(30,70)">
        <rect width="200" height="190" rx="10" fill="#E3F3EA" stroke="#102E26" stroke-width="1.8"/>
        <text x="100" y="30" text-anchor="middle" font-family="Georgia,serif" font-size="14" fill="#102E26">Browser Frontend</text>
        <text x="100" y="58" text-anchor="middle" font-size="11.5" fill="#202722">HTML5 · CSS3 · Vanilla JS</text>
        <text x="100" y="84" text-anchor="middle" font-size="11" fill="#5F6E65">• Operations Workspace</text>
        <text x="100" y="104" text-anchor="middle" font-size="11" fill="#5F6E65">• Interactive Dining Floor</text>
        <text x="100" y="124" text-anchor="middle" font-size="11" fill="#5F6E65">• SQL &amp; MongoDB Labs</text>
        <text x="100" y="144" text-anchor="middle" font-size="11" fill="#5F6E65">• SVG ER / Schema Studio</text>
        <text x="100" y="164" text-anchor="middle" font-size="11" fill="#5F6E65">• Contextual SQL Drawer</text>
      </g>
      <path d="M235 165 H345" stroke="#C8A96B" stroke-width="2.5" marker-end="url(#arrow)"/>
      <text x="290" y="154" text-anchor="middle" font-size="10.5" fill="#5F6E65">REST JSON</text>
      <g transform="translate(350,70)">
        <rect width="240" height="190" rx="10" fill="#FFF9EC" stroke="#8B5E1A" stroke-width="1.8"/>
        <text x="120" y="30" text-anchor="middle" font-family="Georgia,serif" font-size="14" fill="#102E26">Flask API Server (:8000)</text>
        <text x="120" y="58" text-anchor="middle" font-size="11.5" fill="#202722">Python 3 · app.py</text>
        <text x="120" y="84" text-anchor="middle" font-size="11" fill="#5F6E65">• Input &amp; Interval Validation</text>
        <text x="120" y="104" text-anchor="middle" font-size="11" fill="#5F6E65">• Parameterized SQL / Allowlists</text>
        <text x="120" y="124" text-anchor="middle" font-size="11" fill="#5F6E65">• Stored Procedure Invocations</text>
        <text x="120" y="144" text-anchor="middle" font-size="11" fill="#5F6E65">• Sandboxed Lab Operations</text>
        <text x="120" y="164" text-anchor="middle" font-size="11" fill="#5F6E65">• Env-based DB Credentials</text>
      </g>
      <path d="M595 125 H705" stroke="#102E26" stroke-width="2.2"/>
      <text x="650" y="114" text-anchor="middle" font-size="10.5" fill="#5F6E65">mysql-connector</text>
      <path d="M595 215 H705" stroke="#1D4035" stroke-width="2.2"/>
      <text x="650" y="204" text-anchor="middle" font-size="10.5" fill="#5F6E65">PyMongo</text>
      <g transform="translate(710,45)">
        <rect width="240" height="115" rx="10" fill="#102E26"/>
        <text x="120" y="28" text-anchor="middle" font-family="Georgia,serif" font-size="14" fill="#F5E4BD">MySQL 8.0 (tableledger)</text>
        <text x="120" y="52" text-anchor="middle" font-size="11" fill="#D5E0D9">Authoritative ACID Relational Store</text>
        <text x="120" y="74" text-anchor="middle" font-size="10.5" fill="#A7B9A8">8 Tables · 3 Views · 4 Triggers</text>
        <text x="120" y="94" text-anchor="middle" font-size="10.5" fill="#A7B9A8">4 Stored Procedures · Row Locking</text>
      </g>
      <g transform="translate(710,180)">
        <rect width="240" height="115" rx="10" fill="#1D4035"/>
        <text x="120" y="28" text-anchor="middle" font-family="Georgia,serif" font-size="14" fill="#F5E4BD">MongoDB (reserve)</text>
        <text x="120" y="52" text-anchor="middle" font-size="11" fill="#D5E0D9">Flexible Document Store</text>
        <text x="120" y="74" text-anchor="middle" font-size="10.5" fill="#A7B9A8">restaurant_details (embedded menus)</text>
        <text x="120" y="94" text-anchor="middle" font-size="10.5" fill="#A7B9A8">customer_reviews · Aggregation</text>
      </g>
    </svg>`;
  }

  function renderWorkflowDiagram() {
    const steps = [
      ['1. Guest', 'Select or register\n(Trigger -> Profile)'],
      ['2. Availability', 'Half-open overlap\nstart < req_end'],
      ['3. Reservation', 'CreateReservation()\nStatus: Pending'],
      ['4. Assign Table', 'AssignTable() FOR UPDATE\nStatus: Confirmed'],
      ['5. Payment', 'Record demo deposit\nStatus: Paid'],
      ['6. Service / Audit', 'Seat / Complete / Cancel\nTrigger -> Audit'],
    ];
    return `<svg data-filename="reserve-workflow" viewBox="0 0 980 150" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect width="980" height="150" fill="#FCFBF7"/>
      ${steps.map(([title, sub], i) => {
        const x = 16 + i * 160;
        const lines = sub.split('\n');
        return `${i > 0 ? `<path d="M${x - 16} 75 H${x}" stroke="#C8A96B" stroke-width="2.2"/>` : ''}
        <g transform="translate(${x},25)">
          <rect width="144" height="100" rx="8" fill="#FFFEFA" stroke="#102E26" stroke-width="1.5"/>
          <rect width="144" height="28" rx="8" fill="#102E26"/>
          <rect y="18" width="144" height="10" fill="#102E26"/>
          <text x="72" y="19" text-anchor="middle" font-size="11.5" font-weight="600" fill="#F5E4BD">${title}</text>
          <text x="72" y="54" text-anchor="middle" font-size="10.5" fill="#202722">${lines[0]}</text>
          <text x="72" y="74" text-anchor="middle" font-size="10" fill="#5F6E65">${lines[1] || ''}</text>
        </g>`;
      }).join('')}
    </svg>`;
  }

  return { attachPanZoom, renderChenER, renderRelationalSchema, renderArchitectureDiagram, renderWorkflowDiagram };
})();
