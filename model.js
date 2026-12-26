/* ============================================
   EDGE — Model 1.1 lab, position sizing and
   larger screenshot storage.
   Loads after app.js and uses its globals.
   ============================================ */
(function () {
  const SETUP_ID = 'model11';
  const LAB_KEY = 'edge_lab_v1';
  const TARGET = 50;
  const CHECKS = [
    ['window', 'Entry inside 14:30–16:30 UK (13:30 open when clocks are out of step)'],
    ['sweep', 'Swept a session or hourly high/low, with a clear target'],
    ['trigger', 'One candle closed beyond the gap: body ≥60% of range, ≥ gap size, within 5 candles'],
    ['target', 'Target at least 2R from the entry close'],
    ['stop', 'Hard stop at the swing high/low'],
    ['news', 'Flat 5 min before news, no entry until 5 min after'],
    ['limits', 'Within 10% drawdown per trade, 2 trades and 20% per day']
  ];
  const LEVELS = ['Session high/low', 'Hourly high/low'];
  const STATES = ['Calm', 'Rushed / FOMO', 'Chasing a loss', 'Tired', 'Overconfident'];
  const TYPES = { replay: 'Replay, taken', replaySkip: 'Replay, skipped', liveSkip: 'Live, skipped' };
  const $ = id => document.getElementById(id);

  try { state.lab = JSON.parse(localStorage.getItem(LAB_KEY)) || []; } catch (e) { state.lab = []; }

  /* ---------- screenshot storage (IndexedDB) ----------
     localStorage keeps a short "idb:" reference; the image itself lives in
     IndexedDB. A reference is only written after the image is safely stored. */
  const refs = new Map();      // data URL -> reference
  const pending = new Set();
  let dbPromise = null;
  function db() {
    if (!dbPromise) dbPromise = new Promise((res, rej) => {
      const r = indexedDB.open('edge_images', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('img');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbPromise;
  }
  async function idb(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('img', mode);
      const req = fn(tx.objectStore('img'));
      tx.oncomplete = () => res(req.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  }
  const isData = v => typeof v === 'string' && v.startsWith('data:image');
  const isRef = v => typeof v === 'string' && v.startsWith('idb:');
  const imagesOf = r => [...(r.screenshots || []), r.screenshot];

  function persist(key, list) {
    const fresh = new Set(list.flatMap(imagesOf).filter(v => isData(v) && !refs.has(v) && !pending.has(v)));
    fresh.forEach(url => {
      pending.add(url);
      const ref = 'idb:' + uid();
      idb('readwrite', s => s.put(url, ref))
        .then(() => { refs.set(url, ref); pending.delete(url); saveTrades(); saveLab(); })
        .catch(() => { pending.delete(url); }); // stays inline, as before
    });
    try {
      localStorage.setItem(key, JSON.stringify(list, (k, v) => (refs.has(v) ? refs.get(v) : v)));
      return true;
    } catch (err) {
      if (pending.size) return true; // retried once the images have moved out
      alert('Could not save: ' + err.message + '\nExport a backup now from Import / Backup.');
      return false;
    }
  }
  window.saveTrades = () => persist(STORAGE_KEYS.trades, state.trades);
  window.saveLab = () => persist(LAB_KEY, state.lab);

  async function hydrate() {
    const found = new Map();
    const all = [...state.trades, ...state.lab];
    const wanted = new Set(all.flatMap(imagesOf).filter(isRef));
    for (const ref of wanted) {
      try {
        const url = await idb('readonly', s => s.get(ref));
        if (url) { found.set(ref, url); refs.set(url, ref); }
      } catch (e) { /* keep the reference */ }
    }
    all.forEach(r => {
      if (r.screenshots) r.screenshots = r.screenshots.map(v => found.get(v) || v);
      if (found.has(r.screenshot)) r.screenshot = found.get(r.screenshot);
    });
    saveTrades(); saveLab();   // also moves any older inline images across
    renderAll(); renderModel();
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  /* ---------- playbook entry (added once, your rules text is untouched) ---------- */
  function ensureSetup() {
    if (state.playbook.setups.some(s => s.id === SETUP_ID)) return;
    state.playbook.setups.unshift({
      id: SETUP_ID, name: 'iFVG 1.1', session: 'NY AM', model: 'iFVG',
      entry: CHECKS.map(c => c[1]).join('. ') + '.',
      invalid: 'Consolidation with no FVGs, target already taken, or more than 5 candles in the gap.'
    });
    savePlaybook();
  }

  /* ---------- sizing ---------- */
  function riskFor(accountId) {
    const a = getAccount(accountId) || state.accounts.find(x => x.isLeader) || {};
    const dd = a.maxDrawdown || 2000;
    return { dd, trade: dd * 0.1, day: dd * 0.2 };
  }
  function sizeText(stop, accountId) {
    if (!(stop > 0)) return '';
    const r = riskFor(accountId);
    const mnq = Math.floor(r.trade / (stop * 2));
    if (mnq < 1) return `No trade: 1 MNQ risks $${stop * 2}, over your $${r.trade}.`;
    const nq = Math.floor(r.trade / (stop * 20));
    return `Max ${mnq} MNQ${nq ? ` (or ${nq} NQ)` : ''} — $${r.trade} is 10% of $${r.dd}`;
  }

  const checkboxes = (name, ticked) => CHECKS.map(([id, label]) =>
    `<label style="display:flex; gap:8px; align-items:flex-start; font-size:12.5px; margin:5px 0; text-transform:none; letter-spacing:0; font-weight:400; color:var(--text-primary);">
       <input type="checkbox" name="${name}" value="${id}" style="width:auto;" ${ticked.includes(id) ? 'checked' : ''}> <span>${label}</span></label>`).join('');
  const ticked = name => [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(i => i.value);

  /* ---------- hooks used by the live trade form ---------- */
  const isModel = () => $('tradeModel').value === 'setup:' + SETUP_ID;
  function paintLive(tickedIds) {
    $('modelChecks').innerHTML = isModel() ? `<label>Model 1.1 — tick what you met</label>${checkboxes('liveCheck', tickedIds || ticked('liveCheck'))}` : '';
    $('sizeHint').textContent = sizeText(parseFloat($('tradeStop').value), $('tradeAccount').value);
  }
  window.modelFormSync = t => {
    if (!t) { $('tradeModel').value = 'setup:' + SETUP_ID; $('tradeSession').value = 'NY AM'; }
    $('tradeLevel').value = (t && t.level) || '';
    $('tradeStop').value = (t && t.stopPts != null) ? t.stopPts : '';
    $('tradeState').value = (t && t.stateBefore) || '';
    $('modelChecks').innerHTML = '';
    paintLive((t && t.checks) || []);
  };
  window.modelCheck = () => {
    if (isModel() && state.ruleFollowed === true && ticked('liveCheck').length < CHECKS.length) {
      alert('You marked rules as followed but left a box unticked. Tick it, or choose No.');
      return false;
    }
    return true;
  };
  window.modelFields = () => ({
    level: $('tradeLevel').value,
    stopPts: $('tradeStop').value ? parseFloat($('tradeStop').value) : null,
    stateBefore: $('tradeState').value,
    checks: isModel() ? ticked('liveCheck') : []
  });
  ['tradeStop', 'tradeAccount', 'tradeModel'].forEach(id => $(id).addEventListener('input', () => paintLive()));
  $('tradeModel').addEventListener('change', () => paintLive());

  // Daily limit warning, shown after a live trade is saved.
  $('tradeForm').addEventListener('submit', () => {
    if ($('tradeModalOverlay').classList.contains('open')) return; // save was blocked
    const day = $('tradeDate').value;
    const list = getLeaderTrades().filter(t => t.date === day);
    const lost = -list.reduce((s, t) => s + Math.min(0, t.pnl), 0);
    const r = riskFor();
    if (list.length >= 2 || lost >= r.day) {
      alert(`Done for the day.\n${list.length} trade${list.length === 1 ? '' : 's'} logged, $${lost.toFixed(0)} lost (limit: 2 trades or $${r.day}).`);
    }
  });

  /* ---------- stats ---------- */
  const num = v => (v === null || v === undefined || v === '' || isNaN(v)) ? null : Number(v);
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const fr = v => v === null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2) + 'R';
  const pct = (n, d) => d ? Math.round(n / d * 100) + '%' : '—';

  function datasets() {
    const liveAll = getLeaderTrades().filter(t => t.setupId === SETUP_ID)
      .map(t => ({ r: num(t.rMultiple), rules: t.ruleFollowed, level: t.level, tf: t.timeframe }));
    const lab = t => state.lab.filter(x => x.type === t)
      .map(x => ({ r: num(x.r), rules: x.rules, level: x.level, tf: x.tf }));
    return { replay: lab('replay'), replaySkip: lab('replaySkip'), live: liveAll, liveSkip: lab('liveSkip') };
  }
  function column(taken, skipped) {
    const withR = taken.filter(t => t.r !== null);
    const marked = withR.filter(t => typeof t.rules === 'boolean');
    return [
      `${withR.length} / ${TARGET}`,
      pct(withR.filter(t => t.r > 0).length, withR.length),
      fr(avg(withR.map(t => t.r))),
      withR.length ? fr(withR.reduce((s, t) => s + t.r, 0)) : '—',
      pct(marked.filter(t => t.rules).length, marked.length),
      fr(avg(marked.filter(t => t.rules).map(t => t.r))),
      fr(avg(marked.filter(t => !t.rules).map(t => t.r))),
      fr(avg(skipped.map(t => t.r).filter(r => r !== null)))
    ];
  }
  function splitTable(title, rows, key) {
    const groups = {};
    rows.filter(t => t.r !== null).forEach(t => { (groups[t[key] || 'Not logged'] ||= []).push(t.r); });
    const body = Object.entries(groups).map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${v.length}</td><td>${fr(avg(v))}</td></tr>`).join('');
    return `<div class="card"><div class="card-title">By ${title}</div><div class="card-sub">Replay and live taken trades</div>
      <table class="mini-table"><thead><tr><th>${title}</th><th>Trades</th><th>Average R</th></tr></thead><tbody>${body || '<tr><td colspan="3">Nothing yet</td></tr>'}</tbody></table></div>`;
  }

  function renderModel() {
    const d = datasets();
    const rep = column(d.replay, d.replaySkip), live = column(d.live, d.liveSkip);
    const names = ['Trades taken', 'Win rate', 'Average R', 'Total R', 'By the rules', 'Average R, rules followed', 'Average R, rules broken', 'Average R, skipped setups'];
    const sorted = state.lab.slice().sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    $('page-model').innerHTML = `
      <div class="page-header">
        <div><div class="page-title">Model 1.1</div><div class="page-sub">Frozen until ${TARGET} trades. Live trades use “+ Log trade”.</div></div>
        <div class="page-actions"><button class="btn btn-primary" id="labAdd">+ Log replay / skip</button></div>
      </div>
      <div class="card" style="margin-bottom:16px;">
        <table class="mini-table"><thead><tr><th></th><th>Replay</th><th>Live</th></tr></thead>
        <tbody>${names.map((n, i) => `<tr><td>${n}</td><td>${rep[i]}</td><td>${live[i]}</td></tr>`).join('')}</tbody></table>
      </div>
      <div class="dash-row" style="margin-bottom:16px;">
        ${splitTable('entry timeframe', [...d.replay, ...d.live], 'tf')}
        ${splitTable('level swept', [...d.replay, ...d.live], 'level')}
      </div>
      <div class="card"><div class="card-title">Replay and skip log</div><div class="card-sub">Kept out of your P&amp;L and account stats</div>
        <table class="mini-table"><thead><tr><th>Date</th><th>Type</th><th>Direction</th><th>TF</th><th>Result</th><th>Rules</th><th></th></tr></thead>
        <tbody>${sorted.map(x => `<tr>
          <td>${fmtDateShort(x.date)} ${escapeHtml(x.time)}</td><td>${TYPES[x.type]}</td><td>${x.direction}</td><td>${escapeHtml(x.tf || '—')}</td>
          <td>${fr(num(x.r))}</td><td>${x.rules === true ? 'Yes' : x.rules === false ? 'No' : '—'}</td>
          <td><button class="btn btn-sm" data-edit="${x.id}">Edit</button> <button class="btn btn-sm btn-danger" data-del="${x.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="7">No entries yet</td></tr>'}</tbody></table>
      </div>`;
    $('labAdd').onclick = () => openLab(null);
    $('page-model').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openLab(state.lab.find(x => x.id === b.dataset.edit)));
    $('page-model').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (!confirm('Delete this entry?')) return;
      state.lab = state.lab.filter(x => x.id !== b.dataset.del);
      saveLab(); renderModel();
    });
  }

  /* ---------- replay / skip form ---------- */
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'labModal';
  document.body.appendChild(overlay);
  const opts = (list, val) => '<option value="">—</option>' + list.map(o => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('');
  const field = (label, html, full) => `<div class="form-field${full ? ' full' : ''}"><label>${label}</label>${html}</div>`;

  function openLab(entry) {
    const last = state.lab[state.lab.length - 1];
    const x = entry || { type: last ? last.type : 'replay', date: last ? last.date : todayISO(), time: '', direction: 'Long', level: '', tf: '', stop: null, r: null, rules: null, checks: [], stateBefore: '', note: '', screenshots: [] };
    let shots = (x.screenshots || []).slice();
    overlay.innerHTML = `<div class="modal">
      <div class="modal-header"><div class="modal-title">${entry ? 'Edit' : 'Log'} replay / skip</div><button type="button" class="btn btn-ghost btn-sm" id="labClose">✕</button></div>
      <form id="labForm"><div class="form-grid">
        ${field('Type', `<select id="labType">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === x.type ? 'selected' : ''}>${v}</option>`).join('')}</select>`, true)}
        ${field('Chart date', `<input type="date" id="labDate" required value="${x.date}">`)}
        ${field('Entry time (UK)', `<input type="time" id="labTime" required value="${x.time}">`)}
        ${field('Direction', `<select id="labDir">${['Long', 'Short'].map(o => `<option ${o === x.direction ? 'selected' : ''}>${o}</option>`).join('')}</select>`)}
        ${field('Entry timeframe', `<select id="labTf">${opts(['1m', '2m', '3m', '4m', '5m'], x.tf)}</select>`)}
        ${field('Level swept', `<select id="labLevel">${opts(LEVELS, x.level)}</select>`)}
        ${field('Stop (points)', `<input type="number" id="labStop" step="0.25" min="0" value="${x.stop ?? ''}"><div id="labSize" style="font-size:11.5px; color:var(--text-secondary); margin-top:4px;"></div>`)}
        ${field('Result (R) — for a skip, what it would have done', `<input type="number" id="labR" step="0.1" value="${x.r ?? ''}">`, true)}
        ${field('Rules met', checkboxes('labCheck', x.checks || []), true)}
        ${field('State before', `<select id="labState">${opts(STATES, x.stateBefore)}</select>`, true)}
        ${field('Notes / why skipped', `<textarea id="labNote">${escapeHtml(x.note)}</textarea>`, true)}
        ${field('Screenshots', `<input type="file" id="labFiles" accept="image/*" multiple><div id="labThumbs" style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;"></div>`, true)}
      </div><div class="modal-footer"><button type="submit" class="btn btn-primary">Save</button></div></form></div>`;
    openModal('labModal');
    const thumbs = () => {
      $('labThumbs').innerHTML = shots.map((s, i) => `<span><img src="${s}" data-i="${i}" style="height:60px; cursor:pointer;"> <button type="button" class="btn btn-sm" data-rm="${i}">✕</button></span>`).join('');
      $('labThumbs').querySelectorAll('img').forEach(im => im.onclick = () => openLightboxFrom(shots, im.dataset.i));
      $('labThumbs').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { shots.splice(+b.dataset.rm, 1); thumbs(); });
    };
    thumbs();
    const size = () => { $('labSize').textContent = sizeText(parseFloat($('labStop').value)); };
    size();
    $('labStop').oninput = size;
    $('labClose').onclick = () => closeModal('labModal');
    $('labFiles').onchange = async e => {
      for (const f of Array.from(e.target.files)) {
        try { shots.push(await compressImage(f)); } catch (err) { alert(err.message); }
      }
      e.target.value = '';
      thumbs();
    };
    $('labForm').onsubmit = e => {
      e.preventDefault();
      const checks = ticked('labCheck');
      const type = $('labType').value;
      const data = {
        id: entry ? entry.id : uid(), type, date: $('labDate').value, time: $('labTime').value,
        direction: $('labDir').value, tf: $('labTf').value, level: $('labLevel').value,
        stop: num($('labStop').value), r: num($('labR').value),
        rules: type === 'replay' ? checks.length === CHECKS.length : null,
        checks, stateBefore: $('labState').value, note: $('labNote').value.trim(), screenshots: shots
      };
      if (entry) state.lab[state.lab.findIndex(y => y.id === entry.id)] = data;
      else state.lab.push(data);
      if (saveLab()) { closeModal('labModal'); renderModel(); showToast('Saved'); }
    };
  }

  document.querySelector('.nav-item[data-page="model"]').addEventListener('click', renderModel);

  ensureSetup();
  renderPlaybook();
  renderModel();
  hydrate();
})();
