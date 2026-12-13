/* ml.js — a real (small) model that runs and trains in the browser tab.
 *
 * Multinomial logistic regression over hashed word/bigram features, plus a second
 * binary head for "this brief flies over people". Trained from data/corpus.js the
 * first time you ask for it, in the page, in milliseconds. No key, no request, no
 * model download: the whole thing is arithmetic on a 1024-slot hashed vector.
 *
 * What it may do: propose the purpose of a flight and flag a people cue.
 * What it may not do: touch the verdict. app.js only writes the proposal into the
 * form, and the pilot still has to accept it.
 *
 * Exposed as window.ML. */
(function () {
  const DIM = 2048;
  const PURPOSES = ['survey', 'inspection', 'delivery', 'public_safety', 'recreation'];

  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % DIM;
  }

  /** Lowercase, split, and emit Korean character bigrams (Korean compounds tightly). */
  function tokens(text) {
    const clean = String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ');
    const out = [];
    for (const w of clean.split(/\s+/)) {
      if (!w) continue;
      if (/[\uac00-\ud7a3]/.test(w)) {
        out.push('k:' + w);
        if (w.length === 1) out.push(w);
        for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
      } else {
        out.push(w);
        if (w.length > 4) out.push(w.slice(0, 4) + '*');
      }
    }
    return out;
  }

  function vector(text) {
    // Signed hashing keeps collisions from all pushing the same way.
    const v = new Map();
    const toks = tokens(text);
    for (const t of toks) {
      const h = hash(t);
      const sign = hash('s' + t) % 2 ? 1 : -1;
      v.set(h, (v.get(h) || 0) + sign);
    }
    if (v.size === 0) v.set(0, 1);
    return v;
  }

  function softmax(z) {
    const m = Math.max(...z);
    const e = z.map((x) => Math.exp(x - m));
    const s = e.reduce((a, b) => a + b, 0);
    return e.map((x) => x / s);
  }

  function trainHead(X, labels, K, iters) {
    const W = Array.from({ length: K }, () => new Float64Array(DIM));
    const lr = 0.45, l2 = 2e-4;
    const Y = labels.map((y) => { const a = new Array(K).fill(0); a[y] = 1; return a; });
    for (let it = 0; it < iters; it++) {
      const grad = Array.from({ length: K }, () => new Float64Array(DIM));
      for (let n = 0; n < X.length; n++) {
        const v = X[n];
        const z = new Array(K).fill(0);
        for (const [h, val] of v) for (let k = 0; k < K; k++) z[k] += W[k][h] * val;
        const p = softmax(z);
        for (let k = 0; k < K; k++) {
          const d = p[k] - Y[n][k];
          if (!d) continue;
          for (const [h, val] of v) grad[k][h] += d * val;
        }
      }
      const step = lr / (1 + it * 0.02);
      for (let k = 0; k < K; k++) for (let h = 0; h < DIM; h++) W[k][h] -= step * (grad[k][h] / X.length + l2 * W[k][h]);
    }
    return W;
  }

  function train(corpus) {
    const X = corpus.map((r) => vector(r[0]));
    const yPurpose = corpus.map((r) => PURPOSES.indexOf(r[1]));
    const yPeople = corpus.map((r) => (r[2] ? 1 : 0));
    const Wp = trainHead(X, yPurpose, PURPOSES.length, 400);
    const W2 = trainHead(X, yPeople, 2, 400);
    return { Wp, W2, n: corpus.length, purposes: PURPOSES };
  }

  function predict(model, text) {
    const v = vector(text);
    const z = model.purposes.map((_, k) => {
      let s = 0;
      for (const [h, val] of v) s += model.Wp[k][h] * val;
      return s;
    });
    const p = softmax(z);
    const ranked = model.purposes.map((label, i) => ({ label, prob: p[i] })).sort((a, b) => b.prob - a.prob);

    const z2 = [0, 1].map((k) => { let s = 0; for (const [h, val] of v) s += model.W2[k][h] * val; return s; });
    const p2 = softmax(z2);

    // Which words in this brief actually moved the decision.
    const win = model.purposes.indexOf(ranked[0].label);
    const contrib = [];
    for (const [h, val] of v) {
      const w = model.Wp[win][h] * val;
      if (Math.abs(w) > 0.05) contrib.push({ w, h });
    }
    contrib.sort((a, b) => b.w - a.w);
    const words = tokens(text);
    const byHash = new Map();
    for (const t of words) {
      const h = hash(t);
      if (!byHash.has(h) || Math.abs(hash(t) % 2 ? 1 : -1) > 0) byHash.set(h, t);
    }
    const top = contrib.slice(0, 5).map((c) => ({ word: byHash.get(c.h) || ('#' + c.h), weight: c.w }));

    return {
      purpose: ranked[0].label,
      confidence: ranked[0].prob,
      ranked,
      people: p2[1],
      peopleCue: p2[1] >= 0.5,
      top,
      labelled: model.n
    };
  }

  window.ML = { train, predict, PURPOSES, tokens };
})();
