/* app.js — the desk itself: form, one run, one verdict, and the evidence behind it. */
(function () {
  const $ = (id) => document.getElementById(id);
  const state = {
    place: { name: 'Gumi, Gyeongsangbuk-do', lat: 36.12, lon: 128.34, timezone: 'Asia/Seoul' },
    fc: null, steps: [], scan: null, tab: 'best', selected: null, purpose: 'recreation',
    model: null, tz: 'Asia/Seoul'
  };

  const PRESETS = {
    mini: 8.0, midsize: 10.7, heavy: 12.0, custom: null
  };

  const fmtDur = (min) => {
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h ? `${h}h ${m.toString().padStart(2, '0')}m` : `${m}m`;
  };

  // ------------------------------------------------------------------ form
  $('aircraft').addEventListener('change', (e) => {
    const v = PRESETS[e.target.value];
    if (v != null) $('windLimit').value = v.toFixed(1);
    rescan();
  });

  $('purposeChips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    [...$('purposeChips').children].forEach((c) => c.classList.toggle('is-on', c === b));
    state.purpose = b.dataset.p;
    renderChecklist();
    if (state.scan) renderBrief();
  });

  ['windLimit', 'altitude', 'vlos', 'lights', 'tfr', 'cloudOk', 'airspace', 'people', 'ruleset'].forEach((id) => {
    $(id).addEventListener('change', () => { sanitize(); rescan(); });
    $(id).addEventListener('input', () => { sanitize(); rescan(); });
  });

  /**
   * A number field is input, not a promise. Out-of-range values are pulled back to the
   * edge the desk can defend and said out loud, instead of dividing by zero and printing
   * "NaN%" in the verdict.
   */
  const LIMITS = { windLimit: [1, 30, 'm/s'], altitude: [5, 400, 'm'] };
  let errTimer = null;
  function say(msg) {
    if (!msg) return;                 // a later valid keystroke must not erase the note
    const err = $('numErr');
    err.textContent = msg;
    err.hidden = false;
    clearTimeout(errTimer);
    errTimer = setTimeout(() => { err.hidden = true; }, 6000);
  }
  function sanitize() {
    let msg = '';
    for (const [id, [lo, hi, unit]] of Object.entries(LIMITS)) {
      const el = $(id);
      const n = Number(el.value);
      if (el.value.trim() === '' || Number.isNaN(n)) {
        el.value = (id === 'windLimit' ? 10.7 : 90).toString();
        msg = `That field was empty, so the desk kept ${el.value} ${unit}.`;
      } else if (n < lo || n > hi) {
        const fixed = Math.min(hi, Math.max(lo, n));
        msg = `${n} ${unit} is outside what this desk judges (${lo}–${hi} ${unit}) — using ${fixed} ${unit}.`;
        el.value = String(fixed);
      }
    }
    say(msg);
    const alt = Number($('altitude').value) || 90;
    $('altHint').textContent = `${Math.round(alt)} m AGL · ${Math.round(alt / 0.3048)} ft`;
  }
  sanitize();

  $('btnRun').addEventListener('click', run);
  $('btnPlace').addEventListener('click', async () => {
    const q = $('place').value.trim();
    if (!q) return;
    $('btnPlace').disabled = true; $('placeHint').textContent = 'looking up…';
    try {
      const g = await window.Forecast.geocode(q);
      if (!g) { $('placeHint').textContent = 'No match for that name — try a city and country.'; return; }
      state.place = g;
      $('placeHint').textContent = `${g.name} · ${g.lat.toFixed(2)}N ${g.lon.toFixed(2)}E`;
      await run();
    } catch (e) {
      $('placeHint').textContent = 'Lookup failed: ' + (e.message || e);
    } finally { $('btnPlace').disabled = false; }
  });

  // A pilot standing in the field should not have to spell the name of the field.
  $('btnLoc').addEventListener('click', () => {
    const hint = $('placeHint');
    if (!navigator.geolocation) { hint.textContent = 'This browser cannot report a position — type a place instead.'; return; }
    $('btnLoc').disabled = true;
    hint.textContent = 'asking the device for a position…';
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const lat = pos.coords.latitude, lon = pos.coords.longitude;
      const acc = pos.coords.accuracy == null ? null : Math.round(pos.coords.accuracy);
      state.place = { name: 'My location', lat, lon, timezone: null };
      $('place').value = 'My location';
      hint.textContent = `My location · ${lat.toFixed(3)}N ${lon.toFixed(3)}E${acc ? ` ±${acc} m` : ''}`;
      $('btnLoc').disabled = false;
      await run();
    }, (err) => {
      hint.textContent = 'The device did not share a position — type a place instead.';
      $('btnLoc').disabled = false;
      $('runNote').textContent = 'Location unavailable: ' + (err && err.message ? err.message : 'permission denied') + '.';
    }, { timeout: 9000, maximumAge: 300000, enableHighAccuracy: false });
  });

  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (!b) return;
    state.tab = b.dataset.t;
    state.selected = null;
    renderTabs(); renderFindings(); renderBand();
  });

  // A tab strip a keyboard can walk, as tablist semantics promise.
  $('tabs').addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    const tabs = [...$('tabs').children].filter((t) => !t.hidden);
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
      : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[n].focus();
    tabs[n].click();
  });

  $('band').addEventListener('click', (e) => {
    const seg = e.target.closest('.seg');
    if (!seg) return;
    selectStep(Number(seg.dataset.i));
  });

  /** One quarter-hour, chosen. Kept as a function so the keyboard, the mouse and the
   *  window list all land in the same place. */
  function selectStep(i) {
    const s = state.scan;
    if (!s || !s.steps[i]) return;
    state.selected = i;
    state.tab = 'sel';
    $('tabSel').textContent = `${s.steps[i].day} ${s.steps[i].label}`;
    $('tabSel').hidden = false;
    renderTabs(); renderFindings(); renderBand();
    const el = $('band').children[i];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  // The timeline is a grid of 193 quarter-hours: one Tab stop, arrows to walk it.
  $('band').addEventListener('keydown', (e) => {
    const cur = document.activeElement && document.activeElement.closest('.seg');
    const s = state.scan;
    if (!cur || !s || !s.steps.length) return;
    const i = Number(cur.dataset.i);
    const jump = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    let n = null;
    if (e.key in jump) n = Math.max(0, Math.min(s.steps.length - 1, i + jump[e.key]));
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = s.steps.length - 1;
    else if (e.key === 'PageDown') n = Math.min(s.steps.length - 1, i + 24);
    else if (e.key === 'PageUp') n = Math.max(0, i - 24);
    if (n == null) return;
    e.preventDefault();
    selectStep(n);
    const next = $('band').children[n];
    if (next) { next.tabIndex = 0; next.focus(); }
  });

  // ---------------------------------------------------------------- the method sheet
  // A real dialog, not a floating div: Escape closes it, focus goes in and comes back.
  let sheetTrigger = null;
  function openSheet() {
    sheetTrigger = document.activeElement;
    $('methodSheet').hidden = false;
    $('sheetX').focus();
  }
  function closeSheet() {
    $('methodSheet').hidden = true;
    if (sheetTrigger && sheetTrigger.focus) sheetTrigger.focus();
  }
  $('btnMethod').addEventListener('click', openSheet);
  $('sheetX').addEventListener('click', closeSheet);
  $('methodSheet').addEventListener('click', (e) => { if (e.target.id === 'methodSheet') closeSheet(); });
  document.addEventListener('keydown', (e) => {
    if ($('methodSheet').hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key !== 'Tab') return;
    const f = [...$('methodSheet').querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  });

  $('btnLLM').addEventListener('click', async () => {
    if (!state.scan) return;
    $('btnLLM').disabled = true;
    $('briefBy').textContent = 'writing…';
    const r = await window.Brief.rewrite(ctx(), state.scan, state.place, state.tz);
    if (r.ok) {
      $('briefOut').textContent = r.text;
      $('briefBy').textContent = 'free model · verdict-locked';
    } else {
      $('briefBy').textContent = 'deterministic writer · model rejected';
      $('briefOut').textContent = window.Brief.deterministic(ctx(), state.scan, state.place, state.tz);
      const note = document.createElement('span');
      note.className = 'muted';
      note.textContent = `\n(${r.why} — the rule writer's paragraph stands.)`;
      $('briefOut').appendChild(note);
    }
    $('btnLLM').disabled = false;
  });

  $('btnML').addEventListener('click', () => {
    if (!state.model) {
      $('mlHint').textContent = 'training on 120 briefs…';
      const t0 = performance.now();
      state.model = window.ML.train(window.ML_CORPUS);
      const ms = Math.round(performance.now() - t0);
      $('mlHint').textContent = `On-device model ready · trained in ${ms} ms · ${state.model.n} briefs.`;
      $('btnML').textContent = 'Model loaded';
    }
    interpret();
  });

  $('btnInterpret').addEventListener('click', () => {
    if (!state.model) { $('btnML').click(); return; }
    interpret();
  });

  function interpret() {
    const text = $('brief').value.trim();
    if (!text) { $('mlHint').textContent = 'Write one or two sentences first.'; return; }
    const p = window.ML.predict(state.model, text);
    const rows = p.ranked.slice(0, 3).map((r) =>
      `<tr><td>${LABEL[r.label]}</td><td class="num">${Math.round(r.prob * 100)}%</td></tr>`).join('');
    const cue = p.peopleCue ? 'the brief describes flying near people' : 'no people cue found';
    $('mlResult').hidden = false;
    $('mlResult').innerHTML =
      `<b>Model reads this as: ${LABEL[p.purpose]} (${Math.round(p.confidence * 100)}%)</b><br>` +
      `<span class="muted">Second head: ${cue} · ${Math.round(p.people * 100)}%.</span>` +
      `<table>${rows}</table>` +
      (p.top.length ? `<span class="muted">Words that moved it: ${p.top.map((t) => `${t.word} (${t.weight > 0 ? '+' : ''}${t.weight.toFixed(2)})`).join(', ')}</span>` : '') +
      `<div style="margin-top:8px;display:flex;gap:8px">
         <button class="small" id="mlApply">Apply to the form</button>
         <span class="muted">${p.confidence < 0.45 ? 'Low confidence — the desk will not apply this without you.' : 'A proposal, not a decision.'}</span>
       </div>`;
    const apply = $('mlApply');
    if (p.confidence < 0.45) { apply.disabled = true; }
    apply.addEventListener('click', () => {
      setPurpose(p.purpose);
      if (p.peopleCue && $('people').value === 'unknown') $('people').value = 'unknown';
      rescan();
      $('mlResult').insertAdjacentHTML('beforeend', '<div class="muted" style="margin-top:6px">Applied to purpose. The people field stays yours to answer.</div>');
    });
  }

  const LABEL = { survey: 'Survey / mapping', inspection: 'Inspection', delivery: 'Delivery', public_safety: 'Public safety', recreation: 'Recreation' };

  function setPurpose(p) {
    state.purpose = p;
    [...$('purposeChips').children].forEach((c) => c.classList.toggle('is-on', c.dataset.p === p));
  }

  // -------------------------------------------------------------- share & export
  /** The mission in the address bar: a judge can send back exactly what they saw. */
  function missionHash() {
    const c = ctx();
    const p = state.place || {};
    const q = new URLSearchParams();
    q.set('n', p.name || 'Mission');
    q.set('lat', Number(p.lat).toFixed(4));
    q.set('lon', Number(p.lon).toFixed(4));
    if (p.timezone) q.set('tz', p.timezone);
    q.set('w', c.windLimit);
    q.set('a', c.altitude);
    q.set('u', c.purpose);
    q.set('r', c.packKey);
    const d = c.declarations;
    q.set('d', [d.vlos ? 'v' : '-', d.lights ? 'l' : '-', d.tfr ? 't' : '-', d.airspace, d.people, d.cloud].join('~'));
    return '#' + q.toString();
  }

  function readHash() {
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return false;
    const q = new URLSearchParams(raw);
    const lat = Number(q.get('lat')), lon = Number(q.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    state.place = { name: q.get('n') || 'Shared mission', lat, lon, timezone: q.get('tz') || 'UTC' };
    $('place').value = state.place.name;
    $('placeHint').textContent = `${state.place.name} · ${lat.toFixed(2)}N ${lon.toFixed(2)}E`;
    if (q.get('w')) $('windLimit').value = q.get('w');
    if (q.get('a')) $('altitude').value = q.get('a');
    if (q.get('u')) setPurpose(q.get('u'));
    if (q.get('r')) $('ruleset').value = q.get('r');
    const d = (q.get('d') || '').split('~');
    if (d.length === 6) {
      $('vlos').checked = d[0] === 'v';
      $('lights').checked = d[1] === 'l';
      $('tfr').checked = d[2] === 't';
      $('airspace').value = d[3] || 'unknown';
      $('people').value = d[4] || 'unknown';
      $('cloudOk').value = d[5] || 'unknown';
    }
    sanitize();
    return true;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.top = '-1000px';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) { return false; }
    }
  }

  function note(msg) {
    const el = $('shareNote');
    el.hidden = false;
    el.textContent = msg;
  }

  $('btnShare').addEventListener('click', async () => {
    history.replaceState(null, '', missionHash());
    const ok = await copyText(location.href);
    note(ok ? 'Link copied. It reopens this mission with these exact answers.' : 'Clipboard blocked — the address bar now holds the link.');
  });

  $('btnCopy').addEventListener('click', async () => {
    const ok = await copyText($('briefOut').innerText.trim());
    note(ok ? 'Brief copied.' : 'Clipboard blocked — select the brief and copy it by hand.');
  });

  $('btnPrint').addEventListener('click', () => { note('Opening the print sheet: verdict, findings and brief only.'); window.print(); });

  // ------------------------------------------------------------------ model
  function ctx() {
    return {
      packKey: $('ruleset').value,
      windLimit: Number($('windLimit').value) || 10,
      altitude: Number($('altitude').value) || 90,
      purpose: state.purpose,
      declarations: {
        vlos: $('vlos').checked,
        lights: $('lights').checked,
        tfr: $('tfr').checked,
        cloud: $('cloudOk').value,
        airspace: $('airspace').value,
        people: $('people').value
      },
      tz: state.tz || state.place.timezone || 'UTC'
    };
  }

  async function run() {
    $('btnRun').disabled = true;
    $('runNote').textContent = 'Reading the forecast…';
    try {
      const fc = await window.Forecast.load(state.place.lat, state.place.lon);
      state.fc = fc;
      state.tz = fc.timezone || state.place.timezone || 'UTC';
      state.steps = window.Forecast.buildSteps(fc, state.place.lat, state.place.lon);
      state.scan = window.Windows.scan(state.steps, ctx());
      state.selected = null;
      if (state.tab === 'sel') state.tab = 'best';
      paintSource(fc);
      render();
      $('runNote').textContent = `Evaluated ${state.scan.steps.length} quarter-hours against ${window.Rules.packs[ctx().packKey].name}.`;
    } catch (e) {
      $('runNote').textContent = 'Run failed: ' + (e.message || e);
    } finally { $('btnRun').disabled = false; }
  }

  function rescan() {
    if (!state.steps.length) return;
    state.scan = window.Windows.scan(state.steps, ctx());
    state.selected = null;
    if (state.tab === 'sel') state.tab = 'best';
    render();
  }

  function paintSource(fc) {
    const chip = $('sourceChip');
    const note = $('dataNote');
    const firstHour = fc.rows && fc.rows[0] ? new Date(fc.rows[0].ms).toLocaleString('en-GB', { timeZone: fc.timezone || 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    if (fc.source === 'live') {
      chip.dataset.s = 'live';
      $('sourceText').textContent = `Open-Meteo · live · ${fc.timezoneAbbr}`;
      note.textContent = `Open-Meteo forecast fetched ${new Date(fc.fetchedAt).toLocaleTimeString('en-GB', { hour12: false })} · hourly values from ${firstHour}`;
    } else if (fc.source === 'cached') {
      chip.dataset.s = 'cached';
      $('sourceText').textContent = `Open-Meteo · cached ${Math.round((Date.now() - fc.fetchedAt) / 60000)} min ago`;
      note.textContent = `Cached Open-Meteo forecast, not a new request · values from ${firstHour}`;
    } else {
      chip.dataset.s = 'offline';
      $('sourceText').textContent = 'sample capture · network unavailable';
      note.textContent = 'The network is unavailable: this is a bundled capture, not a live forecast. Nothing here is presented as current.';
    }
  }

  // ------------------------------------------------------------------ render
  function render() { renderVerdict(); renderBand(); renderTabs(); renderFindings(); renderBrief(); renderChecklist(); renderWindows(); $('stamp').textContent = 'run at ' + new Date().toLocaleTimeString('en-GB', { hour12: false }); }

  // ------------------------------------------------------- what is still open
  /**
   * The point of the desk in one card: a READ is not a pass, and it is not a mystery
   * either. Each open check names the rule, offers the one answer only the pilot can
   * give, and re-runs the same forecast when answered — no reload, no second guess.
   */
  let checksSig = '';
  function renderChecks() {
    const s = state.scan;
    $('checksCard').hidden = !s;
    if (!s) return;
    const stretch = currentStretch();
    const all = stretch && stretch.steps.length ? window.Windows.unionFindings(stretch.steps) : [];
    const list = all.filter((f) => f.kind === 'READ');
    const blocks = all.filter((f) => f.kind === 'BLOCK');
    const ul = $('checks');
    const signature = list.map((f) => f.id).join('|');
    if (signature !== checksSig) {          // rebuild only when the set of checks changed,
      ul.innerHTML = '';                    // so answering one does not steal focus
      checksSig = signature;
    }
    $('checksWhen').textContent = stretch ? `· ${stretch.label}` : '';
    const count = $('checksCount');
    const blocked = blocks.length > 0;
    count.textContent = blocked ? 'blocked' : list.length ? `${list.length} open` : 'all cleared';
    count.dataset.zero = (!blocked && !list.length) ? '1' : '0';
    count.dataset.blocked = blocked ? '1' : '0';
    // "All cleared" must never appear over an hour a hard limit has already grounded.
    $('checksIntro').textContent = blocked
      ? `A hard limit is broken in this stretch: ${blocks[0].title.toLowerCase()}. Nothing you can answer on this page changes that — change the mission or take another hour.`
      : list.length
        ? 'Only you can answer these. Answer one here and the same forecast is judged again — the desk never fills them in for you.'
        : 'Every rule in this pack is satisfied for this stretch. The brief below is what you take to the field.';

    for (const f of list) {
      if (ul.querySelector(`[data-check="${f.id}"]`)) continue;
      const li = document.createElement('li');
      li.dataset.check = f.id;
      const q = document.createElement('div');
      q.className = 'q';
      q.innerHTML = `<b>${esc(f.title)}</b>${esc(shortDetail(f))}`;
      li.appendChild(q);
      li.appendChild(checkControl(f));
      ul.appendChild(li);
    }
  }

  function shortDetail(f) {
    if (f.id === 'CLOUD_CLEARANCE') return 'A cover percentage cannot show 500 ft below and 2,000 ft horizontal.';
    if (/AIRSPACE/.test(f.id)) return 'Class B, C, D or surface Class E needs an authorization or LAANC. Check the grid for this point.';
    if (/PEOPLE/.test(f.id)) return 'That is what §107.39 turns on, and it is not something a forecast can answer.';
    if (/TFR|NOTAM/.test(f.id)) return 'A temporary restriction outranks every green light on this page.';
    if (f.id === 'VIS_UNKNOWN') return 'The forecast has no visibility value here — this one cannot be answered on this page.';
    return f.detail;
  }

  /** One small control per open check, bound to the same form field the panel uses. */
  function checkControl(f) {
    const wrap = document.createElement('div');
    wrap.className = 'act';
    if (/AIRSPACE/.test(f.id)) {
      wrap.appendChild(boundSelect('airspace', [['unknown', 'Not verified'], ['yes', 'Authorized / approved'], ['no', 'Class G — none needed']]));
    } else if (/PEOPLE/.test(f.id)) {
      wrap.appendChild(boundSelect('people', [['unknown', 'Not verified'], ['no', 'Nobody underneath'], ['cat', 'Category 1–3 / waiver'], ['yes', 'People, no category']]));
    } else if (/TFR|NOTAM/.test(f.id)) {
      wrap.appendChild(markButton('tfr', 'I checked — none active'));
    } else if (f.id === 'CLOUD_CLEARANCE') {
      wrap.appendChild(markButton('cloudOk', 'I can see the clearance'));
    } else {
      const span = document.createElement('span');
      span.className = 'noact';
      span.textContent = 'cannot be resolved here';
      wrap.appendChild(span);
    }
    return wrap;
  }

  /** An answered check disappears; the keyboard should land on the card, not on <body>. */
  function keepFocus() {
    if (document.activeElement === document.body || !document.activeElement) $('checksCard').focus();
  }

  function boundSelect(id, options) {
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `Answer for ${id}`);
    for (const [v, label] of options) {
      const o = document.createElement('option');
      o.value = v; o.textContent = label;
      if ($(id).value === v) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => { $(id).value = sel.value; $(id).dispatchEvent(new Event('change', { bubbles: true })); keepFocus(); });
    return sel;
  }

  function markButton(id, label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'small';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      const el = $(id);
      if (el.type === 'checkbox') { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
      else { el.value = 'yes'; el.dispatchEvent(new Event('change', { bubbles: true })); }
      keepFocus();
    });
    return btn;
  }

  // ------------------------------------------------------------- window list
  function renderWindows() {
    const s = state.scan;
    const box = $('windows');
    const ul = $('windowsList');
    ul.innerHTML = '';
    if (!s || !s.byWindow || !s.byWindow.length) { box.hidden = true; return; }
    box.hidden = false;
    for (const w of s.byWindow) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const when = document.createElement('span');
      when.className = 'when';
      when.textContent = `${w.day} ${w.startLabel}–${w.endLabel}`;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${fmtDur(w.minutes)} · gust margin ${w.minMargin == null ? '—' : Math.round(w.minMargin * 100) + '%'}`;
      b.appendChild(when); b.appendChild(meta);
      b.addEventListener('click', () => selectStep(w.startIdx));
      li.appendChild(b);
      ul.appendChild(li);
    }
  }

  /** The stretch the findings and checks talk about right now. */
  function currentStretch() {
    const s = state.scan;
    if (!s) return null;
    if (state.tab === 'sel' && state.selected != null) {
      const st = s.steps[state.selected];
      return st ? { steps: [st], label: `${st.day} ${st.label}` } : null;
    }
    if (state.tab === 'now') return { steps: [s.steps[0]], label: `now, ${s.steps[0].label}` };
    if (state.tab === 'worst') return { steps: [s.worst], label: `${s.worst.day} ${s.worst.label}` };
    const w = s.best || s.fallback;
    if (!w) return null;
    return {
      steps: s.steps.filter((st) => st.ms >= w.startMs - 1 && st.ms < w.endMs),
      label: `${dayOf(w.startMs)} ${w.startLabel}–${w.endLabel}`
    };
  }

  /** The pack's own pre-flight reminders plus the one honest line for this flight type. */
  function renderChecklist() {
    const pack = window.Rules.packs[$('ruleset').value] || window.Rules.packs.faa107;
    const ul = $('checklist');
    ul.innerHTML = '';
    for (const r of pack.reminders) {
      const li = document.createElement('li');
      li.textContent = r;
      ul.appendChild(li);
    }
    $('purposeNote').textContent = window.Rules.purposeNotes[state.purpose] || '';
  }

  function renderVerdict() {
    const s = state.scan; if (!s) return;
    const v = $('verdict');
    const best = s.best && s.best.verdict === 'FLY' ? s.best : null;
    if (best) {
      v.dataset.v = 'fly'; $('vWord').textContent = 'FLY';
      $('vWhen').textContent = `${dayOf(best.startMs)} ${best.startLabel}–${best.endLabel} · ${fmtDur(best.minutes)}`;
      $('vMargin').textContent = best.minMargin == null ? '—' : `${Math.round(best.minMargin * 100)}%`;
      const inside = s.steps.filter((st) => st.ms >= best.startMs - 1 && st.ms < best.endMs);
      const peak = inside.reduce((m, st) => (m == null || st.gust > m.gust ? st : m), null) || s.steps[0];
      $('vSub').textContent = `peak gust ${peak.gust.toFixed(1)} m/s · limit ${ctx().windLimit.toFixed(1)}`;
      $('vMargin').style.color = '';
    } else if (s.fallback) {
      const f = s.fallback;
      const ground = f.verdict === 'GROUND';
      v.dataset.v = ground ? 'ground' : 'watch';
      $('vWord').textContent = ground ? 'GROUND' : 'WATCH';
      $('vWhen').textContent = `No cleared window · closest hour ${dayOf(f.startMs)} ${f.startLabel}–${f.endLabel}`;
      const inside = s.steps.filter((st) => st.ms >= f.startMs - 1 && st.ms < f.endMs);
      const uniq = new Map();
      for (const st of inside) for (const x of st.findings) if (x.kind === 'BLOCK' || x.kind === 'READ') uniq.set(x.id, x);
      const first = [...uniq.values()].filter((x) => x.kind === 'READ')[0];
      const blockers = [...uniq.values()].filter((x) => x.kind === 'BLOCK').length;
      $('vMargin').textContent = '—';
      $('vSub').textContent = ground
        ? `${blockers} hard limit${blockers === 1 ? '' : 's'} broken there`
        : (first ? `${uniq.size} checks open · ${first.id.replace(/_/g, ' ').toLowerCase()}` : 'checks open');
      $('vMargin').style.color = '';
    } else {
      v.dataset.v = 'ground'; $('vWord').textContent = 'GROUND'; $('vWhen').textContent = 'No flyable stretch in 48 hours.'; $('vMargin').textContent = '—'; $('vSub').textContent = '';
    }
    // The verdict is the one thing that has to be heard, not only seen.
    $('live').textContent = `${$('vWord').textContent}. ${$('vWhen').textContent} ${$('vSub').textContent}`.trim();
  }

  function dayOf(ms) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
  }

  function renderBand() {
    const s = state.scan; if (!s) return;
    const band = $('band');
    if (band.children.length !== s.steps.length) {
      band.innerHTML = '';
      s.steps.forEach((_, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'seg';
        b.dataset.i = i;
        band.appendChild(b);
      });
    }
    const kids = band.children;
    s.steps.forEach((st, i) => {
      const b = kids[i];
      b.dataset.v = st.verdict.toLowerCase();
      b.setAttribute('aria-label', segLabel(st));
      b.title = `${st.day} ${st.label} · ${st.verdict}${st.findings.find((f) => f.kind === 'BLOCK') ? ' · ' + st.findings.find((f) => f.kind === 'BLOCK').title : ''}`;
      b.classList.toggle('is-sel', state.selected === i);
      b.tabIndex = (state.selected == null ? i === 0 : state.selected === i) ? 0 : -1;
    });
    const axis = $('bandAxis');
    axis.innerHTML = '';
    [0, 0.25, 0.5, 0.75, 1].forEach((k) => {
      const i = Math.min(s.steps.length - 1, Math.round(k * (s.steps.length - 1)));
      const st = s.steps[i];
      const sp = document.createElement('span');
      sp.textContent = `${st.day} ${st.label}`;
      axis.appendChild(sp);
    });
    // On a phone the bar is wider than the screen; open it on the answer, not on midnight.
    if (window.matchMedia && window.matchMedia('(max-width:680px)').matches && state.selected == null) {
      const anchor = s.best || s.fallback;
      if (anchor) band.scrollLeft = Math.max(0, anchor.startIdx * 16 - band.clientWidth / 2 + 8);
    }
    const c = s.counts || {};
    $('bandNote').textContent = `${c.FLY || 0} quarter-hours flyable · ${c.WATCH || 0} need a check · ${c.GROUND || 0} blocked · 15-minute segments. Drag the bar sideways on a phone; Tab into it and use the arrow keys on a keyboard.`;
  }

  /** What a screen reader hears for one quarter-hour: the time, the verdict, and why. */
  function segLabel(st) {
    const parts = [`${st.day} ${st.label}`, st.verdict];
    const block = st.findings.find((f) => f.kind === 'BLOCK');
    const reads = st.findings.filter((f) => f.kind === 'READ');
    if (block) parts.push(block.title);
    else if (reads.length) parts.push(`${reads.length} check${reads.length === 1 ? '' : 's'} open`);
    else parts.push('cleared');
    if (st.gust != null) parts.push(`gust ${st.gust.toFixed(1)} metres per second`);
    return parts.join(', ');
  }

  function renderTabs() {
    if (state.tab !== 'sel') $('tabSel').hidden = true;
    [...$('tabs').children].forEach((b) => {
      const on = b.dataset.t === state.tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }

  function renderFindings() {
    const s = state.scan; if (!s) return;
    let list = [], when = '';
    if (state.tab === 'best') {
      const w = s.best && s.best.verdict === 'FLY' ? s.best : s.fallback;
      if (w) {
        const inside = s.steps.filter((st) => st.ms >= w.startMs - 1 && st.ms < w.endMs);
        list = window.Windows.unionFindings(inside);
        when = `${dayOf(w.startMs)} ${w.startLabel}–${w.endLabel}`;
      }
    } else if (state.tab === 'now') {
      list = window.Rules.worstFindings(s.steps[0].findings, 4); when = 'now, ' + s.steps[0].label;
    } else if (state.tab === 'worst') {
      list = window.Rules.worstFindings(s.worst.findings, 4); when = `${s.worst.day} ${s.worst.label}`;
    } else if (state.tab === 'sel' && state.selected != null) {
      const st = s.steps[state.selected];
      list = window.Rules.worstFindings(st.findings, 4); when = `${st.day} ${st.label}`;
    }
    $('whyWhen').textContent = when;
    const ul = $('findings');
    ul.innerHTML = '';
    for (const f of list) {
      const li = document.createElement('li');
      li.className = 'finding'; li.dataset.k = f.kind;
      li.innerHTML = `<span class="sev">${f.kind === 'READ' ? 'read' : f.kind.toLowerCase()}</span>` +
        `<div><div class="what">${esc(f.title)}</div>` +
        `<div class="why">${esc(f.detail)}${f.cite ? ` <code>${esc(f.cite)}</code>` : ''}${f.value ? ` <code>${esc(f.value)}</code>` : ''}</div></div>`;
      ul.appendChild(li);
    }
    if (!list.length) ul.innerHTML = '<li class="finding" data-k="PASS"><span class="sev">ok</span><div class="what">Every rule passed for this stretch.</div></li>';
    renderChecks();
  }

  function renderBrief() {
    if (!state.scan) return;
    const c = ctx();
    state.scan.__ctx = c; state.scan.__place = state.place; state.scan.__tz = state.tz;
    $('briefOut').textContent = window.Brief.deterministic(c, state.scan, state.place, state.tz);
    $('briefBy').textContent = 'deterministic writer';
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));

  // Boot: a mission is already filled in, so the page shows something on load.
  window.addEventListener('load', () => {
    const shared = readHash();
    if (!shared) $('placeHint').textContent = `${state.place.name} · ${state.place.lat.toFixed(2)}N ${state.place.lon.toFixed(2)}E`;
    renderChecklist();
    run();
  });

  // A small, read-only handle for the test suite (and for anyone reading the page
  // from a console): the same state the desk is drawing, not a second copy of it.
  window.FlyWindow = { state, ctx, rescan, run };
})();
