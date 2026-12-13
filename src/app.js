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
  });

  ['windLimit', 'altitude', 'vlos', 'lights', 'tfr', 'airspace', 'people', 'ruleset'].forEach((id) => {
    $(id).addEventListener('change', rescan);
    $(id).addEventListener('input', rescan);
  });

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

  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (!b) return;
    state.tab = b.dataset.t;
    state.selected = null;
    renderTabs(); renderFindings(); renderBand();
  });

  $('band').addEventListener('click', (e) => {
    const seg = e.target.closest('.seg');
    if (!seg) return;
    const i = Number(seg.dataset.i);
    state.selected = i; state.tab = 'sel';
    const st = state.scan && state.scan.steps[i];
    if (st) { $('tabSel').textContent = `${st.day} ${st.label}`; $('tabSel').hidden = false; }
    renderTabs(); renderFindings(); renderBand();
  });

  $('btnMethod').addEventListener('click', () => ($('methodSheet').hidden = false));
  $('sheetX').addEventListener('click', () => ($('methodSheet').hidden = true));
  $('methodSheet').addEventListener('click', (e) => { if (e.target.id === 'methodSheet') $('methodSheet').hidden = true; });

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
        airspace: $('airspace').value,
        people: $('people').value
      }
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
    if (fc.source === 'live') { chip.dataset.s = 'live'; $('sourceText').textContent = `Open-Meteo · live · ${fc.timezoneAbbr}`; }
    else if (fc.source === 'cached') { chip.dataset.s = 'cached'; $('sourceText').textContent = `Open-Meteo · cached ${Math.round((Date.now() - fc.fetchedAt) / 60000)} min ago`; }
    else { chip.dataset.s = 'offline'; $('sourceText').textContent = 'sample capture · network unavailable'; }
  }

  // ------------------------------------------------------------------ render
  function render() { renderVerdict(); renderBand(); renderTabs(); renderFindings(); renderBrief(); $('stamp').textContent = 'run at ' + new Date().toLocaleTimeString('en-GB', { hour12: false }); }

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
  }

  function dayOf(ms) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
  }

  function renderBand() {
    const s = state.scan; if (!s) return;
    const band = $('band');
    band.innerHTML = '';
    s.steps.forEach((st, i) => {
      const d = document.createElement('div');
      d.className = 'seg' + (state.selected === i ? ' is-sel' : '');
      d.dataset.v = st.verdict.toLowerCase();
      d.dataset.i = i;
      const bad = st.findings.find((f) => f.kind === 'BLOCK');
      d.title = `${st.day} ${st.label} · ${st.verdict}${bad ? ' · ' + bad.title : ''}`;
      band.appendChild(d);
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
    const c = s.counts || {};
    $('bandNote').textContent = `${c.FLY || 0} quarter-hours flyable · ${c.WATCH || 0} need a check · ${c.GROUND || 0} blocked · 15-minute segments.`;
  }

  function renderTabs() {
    if (state.tab !== 'sel') $('tabSel').hidden = true;
    [...$('tabs').children].forEach((b) => b.classList.toggle('is-on', b.dataset.t === state.tab));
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
    $('placeHint').textContent = `${state.place.name} · ${state.place.lat.toFixed(2)}N ${state.place.lon.toFixed(2)}E`;
    run();
  });
})();
