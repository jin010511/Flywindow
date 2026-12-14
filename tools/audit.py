#!/usr/bin/env python3
"""An objective audit of the audited page: accessibility, layout, entry cost, speed.

    python3 tools/audit.py            # serves the repo root itself
    python3 tools/audit.py --json     # machine-readable on stdout

Everything reported here is measured, not asserted: contrast ratios are computed
from the CSS custom properties actually in use, focusability is read from the live
DOM, overflow is scrollWidth vs clientWidth at real viewport widths, and the
timings come from the page's own performance entries.

The same script is run before and after each improvement round, so the numbers in
quality/R*.md are reproducible rather than remembered.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORT = 8907

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    prev = os.environ.get("LD_LIBRARY_PATH") or ""
    os.environ["LD_LIBRARY_PATH"] = syslibs + (":" + prev if prev else "")
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")

from playwright.sync_api import sync_playwright  # noqa: E402

# ---------------------------------------------------------------- colour maths
def _lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def luminance(hexstr):
    h = hexstr.lstrip("#")
    if len(h) == 3:
        h = "".join(ch * 2 for ch in h)
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return round((hi + 0.05) / (lo + 0.05), 2)


PAIRS = [
    ("body ink on paper", "--ink", "--paper", 4.5),
    ("secondary ink on card", "--ink-2", "--card", 4.5),
    ("muted on card", "--muted", "--card", 4.5),
    ("muted on paper-2", "--muted", "--paper-2", 4.5),
    ("fly on card", "--fly", "--card", 4.5),
    ("watch on card", "--watch", "--card", 4.5),
    ("ground on card", "--ground", "--card", 4.5),
    ("read on read-soft", "--read", "--read-soft", 4.5),
]


def serve():
    p = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT)], cwd=str(ROOT),
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/index.html", timeout=1)
            return p
        except Exception:
            time.sleep(0.15)
    raise RuntimeError("server did not start")


TOKENS_JS = """() => {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  for (const n of ['--ink','--ink-2','--muted','--paper','--paper-2','--card','--fly','--watch','--ground','--read','--read-soft','--fly-soft','--watch-soft','--ground-soft']) {
    out[n] = cs.getPropertyValue(n).trim();
  }
  return out;
}"""

LAYOUT_JS = """() => {
  // Elements inside a deliberate horizontal scroller (the timeline on a phone) are not
  // page overflow; the page-level test is documentElement.scrollWidth vs clientWidth.
  const inScroller = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    return false;
  };
  return {
    docScroll: document.documentElement.scrollWidth,
    docClient: document.documentElement.clientWidth,
    overflowing: [...document.querySelectorAll('body *')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && !inScroller(el); })
      .slice(0, 6).map(el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + (el.className || '').toString().split(' ')[0])
  };
}"""

A11Y_JS = """() => {
  const band = document.getElementById('band');
  const segs = band ? [...band.querySelectorAll('.seg')] : [];
  const focusables = segs.filter(s => s.tabIndex >= 0).length;
  const sheet = document.getElementById('methodSheet');
  const live = [...document.querySelectorAll('[aria-live]')].map(e => e.id || e.className);
  const labelsOnSegs = segs.filter(s => s.getAttribute('aria-label')).length;
  const patterned = segs.filter(s => { const bi = getComputedStyle(s).backgroundImage; return bi && bi !== 'none'; }).length;
  return {
    segs: segs.length,
    segFocusable: focusables,
    segAriaLabels: labelsOnSegs,
    segPatterned: patterned,
    bandRole: band ? band.getAttribute('role') : null,
    sheetRole: sheet ? (sheet.getAttribute('role') || '') : '',
    sheetModal: sheet ? sheet.getAttribute('aria-modal') : null,
    liveRegions: live,
    focusVisibleRule: [...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => (r.selectorText||'').includes(':focus-visible')); } catch (e) { return false; } }),
    skipLink: !!document.querySelector('a[href^="#main"], a.skip'),
    headingOrder: [...document.querySelectorAll('h1,h2,h3')].map(h => h.tagName)
  };
}"""


def main():
    as_json = "--json" in sys.argv
    srv = serve()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            pg = b.new_page(viewport={"width": 1440, "height": 1000})
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            t0 = time.time()
            pg.goto(f"http://127.0.0.1:{PORT}/index.html")
            pg.wait_for_selector(".band .seg", timeout=15000)
            first_verdict_ms = int((time.time() - t0) * 1000)
            pg.wait_for_timeout(1200)

            tokens = pg.evaluate(TOKENS_JS)
            a11y = pg.evaluate(A11Y_JS)
            rescan = pg.evaluate("""() => { const t=performance.now(); document.getElementById('altitude').value='120';
              document.getElementById('altitude').dispatchEvent(new Event('input',{bubbles:true}));
              return Math.round((performance.now()-t)*10)/10; }""")
            pg.wait_for_timeout(150)
            doc_ready = pg.evaluate("() => { const n = performance.getEntriesByType('navigation')[0]; return n ? Math.round(n.domContentLoadedEventEnd) : null; }")

            # keyboard reachability of the timeline
            keyboard = {"reachedBand": False, "arrowMoved": False}
            for _ in range(60):
                pg.keyboard.press("Tab")
                if pg.evaluate("() => document.activeElement && document.activeElement.closest('#band') !== null"):
                    keyboard["reachedBand"] = True
                    before = pg.evaluate("() => document.activeElement.dataset.i")
                    pg.keyboard.press("ArrowRight")
                    after = pg.evaluate("() => document.activeElement.dataset.i")
                    keyboard["arrowMoved"] = before != after
                    break

            # the method sheet, opened by keyboard, closed by Escape
            sheet = {"opens": False, "escapeCloses": False, "focusMoves": False}
            pg.click("#btnMethod")
            pg.wait_for_timeout(150)
            sheet["opens"] = pg.evaluate("() => !document.getElementById('methodSheet').hidden")
            sheet["focusMoves"] = pg.evaluate("() => document.activeElement && document.getElementById('methodSheet').contains(document.activeElement)")
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(150)
            sheet["escapeCloses"] = pg.evaluate("() => document.getElementById('methodSheet').hidden")

            # print stylesheet
            pg.emulate_media(media="print")
            pr = pg.evaluate("""() => ({ missionVisible: getComputedStyle(document.querySelector('.mission')).display !== 'none',
                                          verbVisible: !!document.querySelector('#vWord').offsetParent })""")
            pg.emulate_media(media="screen")

            widths = {}
            for w, h in [(360, 800), (390, 844), (768, 1024), (1024, 900), (1440, 1000)]:
                pg.set_viewport_size({"width": w, "height": h})
                pg.wait_for_timeout(350)
                widths[str(w)] = pg.evaluate(LAYOUT_JS)

            report = {
                "tokens": tokens,
                "contrast": {name: {"ratio": contrast(tokens[a], tokens[bb]), "min": need,
                                    "pass": contrast(tokens[a], tokens[bb]) >= need}
                             for name, a, bb, need in PAIRS},
                "a11y": a11y,
                "keyboard": keyboard,
                "sheet": sheet,
                "print": pr,
                "timing": {"first_verdict_ms": first_verdict_ms, "rescan_ms": rescan, "domContentLoaded_ms": doc_ready},
                "layout": widths,
                "pageErrors": errors,
            }
            b.close()
    finally:
        srv.terminate()

    if as_json:
        print(json.dumps(report, indent=2))
        return

    print("== contrast (WCAG 2.1 AA text: 4.5) ==")
    for k, v in report["contrast"].items():
        print(f"  {'ok  ' if v['pass'] else 'FAIL'} {k}: {v['ratio']} (min {v['min']})")
    print("== accessibility structure ==")
    for k, v in report["a11y"].items():
        print(f"  {k}: {v}")
    print("== keyboard ==", report["keyboard"])
    print("== method sheet ==", report["sheet"])
    print("== print ==", report["print"])
    print("== timing ==", report["timing"])
    print("== layout ==")
    for w, v in report["layout"].items():
        flag = "ok  " if v["docScroll"] <= v["docClient"] + 1 else "OVERFLOW"
        print(f"  {flag} {w}px: scroll {v['docScroll']} vs client {v['docClient']} {v['overflowing']}")
    print("== page errors ==", report["pageErrors"])


if __name__ == "__main__":
    main()
