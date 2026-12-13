/* windows.js — turning 192 judged quarter-hours into windows a pilot can plan around.
 *
 * A window is a run of consecutive FLY steps of at least 45 minutes. When nothing
 * reaches FLY, the desk still answers the useful question: what is the best hour,
 * and what exactly is standing in the way.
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

    const windows = [];
    let run = null;
    for (let i = 0; i < judged.length; i++) {
      const s = judged[i];
      if (s.verdict === 'FLY') {
        if (!run) run = { startIdx: i, endIdx: i, minMargin: s.gustMargin };
        else { run.endIdx = i; run.minMargin = Math.min(run.minMargin == null ? 9 : run.minMargin, s.gustMargin == null ? 9 : s.gustMargin); }
      } else if (run) { windows.push(finish(run, judged)); run = null; }
    }
    if (run) windows.push(finish(run, judged));

    const usable = windows.filter((w) => w.minutes >= 45);

    // Best: widest gust margin, then longest, then earliest.
    const ranked = (usable.length ? usable : windows).slice().sort((a, b) =>
      (b.minMargin - a.minMargin) || (b.minutes - a.minutes) || (a.startMs - b.startMs));

    const best = ranked[0] || null;

    // When nothing is flyable: the least-bad hour, searched as a sliding 60-minute stretch
    // so the answer is an hour a pilot can plan around, not a nine-hour shrug.
    let fallback = null;
    if (!best || best.verdict !== 'FLY') {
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
      if (pick) fallback = finish({ startIdx: pick.i, endIdx: pick.i + span - 1, minMargin: judged[pick.i].gustMargin }, judged);
    }

    const now = judged[0];
    const worst = judged.slice().sort((a, b) => (rank(b) - rank(a)))[0];
    const counts = judged.reduce((acc, s) => (acc[s.verdict] = (acc[s.verdict] || 0) + 1, acc), {});

    return { steps: judged, windows: usable, best, fallback, now, worst, counts };
  }

  function rank(s) {
    return s.verdict === 'GROUND' ? 3 : s.verdict === 'WATCH' ? 2 : 1;
  }

  function finish(run, judged) {
    const a = judged[run.startIdx], b = judged[run.endIdx];
    const inside = judged.slice(run.startIdx, run.endIdx + 1);
    return {
      startMs: a.ms, endMs: b.ms + STEP_MIN * 60000,
      startLabel: a.label, endLabel: b.label, day: a.day,
      minutes: inside.length * STEP_MIN,
      minMargin: run.minMargin == null ? null : run.minMargin,
      verdict: inside.some((s) => s.verdict === 'GROUND') ? 'GROUND' : inside.some((s) => s.verdict === 'WATCH') ? 'WATCH' : 'FLY',
      findings: window.Rules.worstFindings(inside[Math.floor(inside.length / 2)].findings, 5)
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
