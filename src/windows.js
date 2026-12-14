/* windows.js — turning 192 judged quarter-hours into windows a pilot can plan around.
 *
 * A window is a run of consecutive FLY steps of at least 45 minutes. When nothing
 * reaches FLY, the desk still answers the useful question: what is the best hour,
 * and what exactly is standing in the way.
 *
 * A window's end is the end of its last step, not the start of it: a 09:00–09:45
 * run of three quarter-hours ends at 10:00, and the label says so. (The first
 * version labelled the end with the last step's start time, which made a 60-minute
 * fallback read as 45 minutes and disagreed with the brief.)
 *
 * Exposed as window.Windows. */
(function () {
  const STEP_MIN = 15;

  function scan(steps, ctx) {
    const judged = steps.map((s) => {
      const r = window.Rules.evaluateStep(ctx, s);
      const gustMargin = ctx.windLimit && s.gust != null ? (ctx.windLimit - s.gust) / ctx.windLimit : null;
      return { ...s, verdict: r.verdict, findings: r.findings, gustMargin };
    });

    const tz = ctx.tz || null;

    const windows = [];
    let run = null;
    for (let i = 0; i < judged.length; i++) {
      const s = judged[i];
      if (s.verdict === 'FLY') {
        if (!run) run = { startIdx: i, endIdx: i, minMargin: s.gustMargin };
        else { run.endIdx = i; run.minMargin = Math.min(run.minMargin == null ? 9 : run.minMargin, s.gustMargin == null ? 9 : s.gustMargin); }
      } else if (run) { windows.push(finish(run, judged, tz)); run = null; }
    }
    if (run) windows.push(finish(run, judged, tz));

    // Only a stretch of at least 45 minutes is a window a pilot can use. A shorter
    // green run is reported as "nothing usable" rather than dressed up as FLY.
    const usable = windows.filter((w) => w.minutes >= 45);

    // Best: widest gust margin, then longest, then earliest.
    const ranked = usable.slice().sort((a, b) =>
      (b.minMargin - a.minMargin) || (b.minutes - a.minutes) || (a.startMs - b.startMs));

    const best = ranked[0] || null;

    // The list a pilot plans around: the flyable windows, best first, at most four.
    const byWindow = ranked.slice(0, 4);

    // When nothing is flyable: the least-bad hour, searched as a sliding 60-minute stretch
    // so the answer is an hour a pilot can plan around, not a nine-hour shrug.
    let fallback = null;
    if (!best) {
      const span = 4; // four quarter-hours
      const weigh = (s) => 3 * s.findings.filter((f) => f.kind === 'BLOCK').length +
        s.findings.filter((f) => f.kind === 'READ').length +
        s.findings.filter((f) => f.kind === 'CAUTION').length;
      let pick = null;
      for (let i = 0; i + span <= judged.length; i++) {
        const slice = judged.slice(i, i + span);
        const score = slice.reduce((n, s) => n + weigh(s), 0);
        const blocks = slice.reduce((n, s) => n + s.findings.filter((f) => f.kind === 'BLOCK').length, 0);
        const cand = { i, score, blocks };
        if (!pick || cand.blocks < pick.blocks || (cand.blocks === pick.blocks && cand.score < pick.score)) pick = cand;
      }
      if (pick) fallback = finish({ startIdx: pick.i, endIdx: pick.i + span - 1, minMargin: judged[pick.i].gustMargin }, judged, tz);
    }

    const now = judged[0];
    const worst = judged.slice().sort((a, b) => (rank(b) - rank(a)))[0];
    const counts = judged.reduce((acc, s) => (acc[s.verdict] = (acc[s.verdict] || 0) + 1, acc), {});

    return { steps: judged, windows: usable, byWindow, best, fallback, now, worst, counts };
  }

  function rank(s) {
    return s.verdict === 'GROUND' ? 3 : s.verdict === 'WATCH' ? 2 : 1;
  }

  const pad = (n) => String(n).padStart(2, '0');

  /** "07:45" + 15 → "08:00", used when no timezone is available to format the instant. */
  function addMinutes(label, minutes) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(label || '').trim());
    if (!m) return label;
    const total = (Number(m[1]) * 60 + Number(m[2]) + minutes) % (24 * 60);
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  }

  function hm(ms, tz) {
    if (!tz) return null;
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
    } catch (e) { return null; }
  }

  function finish(run, judged, tz) {
    const a = judged[run.startIdx], b = judged[run.endIdx];
    const inside = judged.slice(run.startIdx, run.endIdx + 1);
    const endMs = b.ms + STEP_MIN * 60000;
    return {
      startMs: a.ms, endMs,
      startIdx: run.startIdx, endIdx: run.endIdx,
      startLabel: a.label, endLabel: hm(endMs, tz) || addMinutes(b.label, STEP_MIN),
      day: a.day,
      minutes: inside.length * STEP_MIN,
      minMargin: run.minMargin == null ? null : run.minMargin,
      verdict: inside.some((s) => s.verdict === 'GROUND') ? 'GROUND' : inside.some((s) => s.verdict === 'WATCH') ? 'WATCH' : 'FLY',
      findings: unionFindings(inside)
    };
  }

  /** Union of the findings across a window, worst first, deduped by rule id. */
  function unionFindings(list) {
    const seen = new Map();
    for (const s of list) for (const f of s.findings) {
      const prev = seen.get(f.id);
      if (!prev || window.Rules.order[f.kind] > window.Rules.order[prev.kind]) seen.set(f.id, f);
    }
    return window.Rules.worstFindings([...seen.values()], 5);
  }

  window.Windows = { scan, unionFindings };
})();
