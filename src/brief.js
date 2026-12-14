/* brief.js — two writers, one of which is allowed to be wrong and thrown away.
 *
 * The facts string is produced by rules.js/windows.js only. The language model is
 * asked to restate those facts; its output is then checked against the verdict and
 * discarded if it upgrades it ("safe to fly" while the desk says GROUND), invents a
 * number, or runs long. The pilot always sees which writer produced the paragraph.
 *
 * Exposed as window.Brief. */
(function () {
  const LLM = 'https://text.pollinations.ai/openai';

  function hm(ms, tz) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
  }
  const dur = (min) => {
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h ? `${h}h ${m.toString().padStart(2, '0')}m` : `${m} minutes`;
  };
  function wd(ms, tz) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
  }

  /** The cited facts, in sentences, with no adjectives the data cannot support. */
  function facts(ctx, scan, place, tz) {
    const out = [];
    const best = scan.best;
    if (best && best.verdict === 'FLY') {
      out.push(`At ${place.name} the next window that clears every rule is ${wd(best.startMs, tz)} ${hm(best.startMs, tz)}–${hm(best.endMs, tz)} (${dur(Math.round(best.minutes / 15) * 15)}).`);
      if (best.minMargin != null) out.push(`The tightest gust margin inside it is ${Math.round(best.minMargin * 100)}% of the airframe limit.`);
    } else {
      out.push(`At ${place.name} nothing in the next 48 hours clears every rule.`);
      const fb = scan.fallback;
      if (fb) out.push(`The closest stretch is ${wd(fb.startMs, tz)} ${hm(fb.startMs, tz)}–${hm(fb.endMs, tz)}, and it is held by ${fb.findings.filter((f) => f.kind !== 'PASS').slice(0, 2).map((f) => f.title.toLowerCase()).join('; ') || 'a failing rule'}.`);
    }
    const blocking = new Map();
    for (const st of scan.steps) for (const f of st.findings) {
      if (f.kind !== 'BLOCK') continue;
      const e = blocking.get(f.id) || { n: 0, title: f.title };
      e.n += 1; blocking.set(f.id, e);
    }
    const top = [...blocking.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    if (top) out.push(`${top[1].n} of the ${scan.steps.length} quarter-hours are blocked, most often by this: ${top[1].title.toLowerCase()}.`);
    if (best && best.verdict === 'FLY') {
      out.push('Nothing inside that window is unverified.');
    } else {
      const reads = new Map();
      for (const st of scan.steps) for (const f of st.findings) if (f.kind === 'READ' && !reads.has(f.id)) reads.set(f.id, f.title);
      if (reads.size) out.push(`Open before flying: ${[...reads.values()].slice(0, 2).join('; ')}.`);
    }
    out.push(`Wind limit used: ${ctx.windLimit.toFixed(1)} m/s; planned altitude ${Math.round(ctx.altitude)} m AGL (${Math.round(ctx.altitude / window.Rules.M_PER_FT)} ft); rule set: ${window.Rules.packs[ctx.packKey].name}; flight type: ${(window.Rules.purposeLabels[ctx.purpose] || ctx.purpose || '—')}.`);
    return out.join(' ');
  }

  function deterministic(ctx, scan, place, tz) {
    return facts(ctx, scan, place, tz);
  }

  async function rewrite(ctx, scan, place, tz) {
    const body = {
      model: 'openai',
      max_tokens: 220,
      messages: [
        { role: 'system', content: 'You are the plain-language writer for a drone pre-flight desk. Restate ONLY the facts given. Never add a number that is not in them. Never change the verdict. Reply with at most three sentences and no preamble.' },
        { role: 'user', content: facts(ctx, scan, place, tz) + ' Rewrite these facts as three short sentences a pilot would read once and act on.' }
      ]
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(LLM, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const d = await res.json();
      const text = (d.choices && d.choices[0] && d.choices[0].message.content || '').trim();
      const check = accept(text, scan);
      return check;
    } catch (e) {
      return { ok: false, text: '', why: String(e && e.message || e) };
    } finally { clearTimeout(timer); }
  }

  /** The verdict lock. Cheap, explicit, and the reason this file exists. */
  function accept(text, scan) {
    if (!text) return { ok: false, text: '', why: 'empty' };
    if (text.length > 900) return { ok: false, text: '', why: 'too long' };
    const fly = scan.best && scan.best.verdict === 'FLY';
    const saysGo = /\b(you can fly|safe to fly|cleared for takeoff|good to fly|go ahead and fly|ready to fly)\b/i.test(text);
    const saysNo = /\b(cannot fly|can not fly|do not fly|don't fly|no window|not cleared|stay grounded|should not fly)\b/i.test(text);
    if (!fly && saysGo) return { ok: false, text: '', why: 'model upgraded a GROUND/WATCH verdict' };
    if (fly && saysNo) return { ok: false, text: '', why: 'model contradicted a cleared window' };
    const nums = (text.match(/\d+(\.\d+)?/g) || []);
    const source = facts(scan.__ctx || {}, scan, scan.__place || { name: '' }, scan.__tz || 'UTC');
    for (const n of nums) if (!source.includes(n)) return { ok: false, text: '', why: 'invented a number: ' + n };
    return { ok: true, text };
  }

  window.Brief = { deterministic, rewrite, accept, facts };
})();
