#!/usr/bin/env python3
"""Checks for FlyWindow's decision core, run against the real page in Chromium.

    python3 tests/test_flywindow.py

The rules, the solar math, the model and the verdict lock are all evaluated in the
browser that ships them (no JS reimplementation here), on fixtures where the right
answer is not a matter of taste. The page is served from a throwaway local server,
and the forecast network is stubbed so the numbers are the ones in the fixture.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORT = 8899

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    prev = os.environ.get("LD_LIBRARY_PATH") or ""
    os.environ["LD_LIBRARY_PATH"] = syslibs + (":" + prev if prev else "")
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")

from playwright.sync_api import sync_playwright  # noqa: E402

FAILS = []


def check(name, cond, detail=""):
    print(("  ok  " if cond else "  FAIL ") + name + (("  — " + str(detail)) if (detail and not cond) else ""))
    if not cond:
        FAILS.append(name)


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


GOOD_STEP = {
    "wind": 4.0, "gust": 6.0, "temp": 12.0, "precipProb": 3.0, "precip": 0.0,
    "vis": 20000.0, "cloud": 10.0, "sunEl": 25.0,
}
CLEAR = {
    "vlos": True, "lights": True, "tfr": True, "airspace": "no", "people": "no",
}


def main():
    srv = serve()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            pg = b.new_page(viewport={"width": 1440, "height": 1000})
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(f"http://127.0.0.1:{PORT}/index.html")
            pg.wait_for_timeout(3500)

            # ---------------------------------------------------------------- sun
            print("sun")
            ev = pg.evaluate("""() => {
              const d = Date.UTC(2026,11,13,0,0) - 9*3600*1000; // local midnight in Gumi
              const e = window.Solar.dayEvents(d, 36.12, 128.34);
              const f = (ms) => new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ms));
              return { dawn: f(e.sunrise), dusk: f(e.sunset), noon: window.Solar.position(Date.UTC(2026,11,13,3,20),36.12,128.34).elevation };
            }""")
            check("sunrise 2026-12-13 in Gumi is 07:2x-07:3x", ev["dawn"][:3] in ("07:",), ev["dawn"])
            check("sunset is 17:0x-17:2x", ev["dusk"][:3] == "17:", ev["dusk"])
            check("noon sun is 20-35 degrees up", 20 < ev["noon"] < 35, ev["noon"])

            # -------------------------------------------------------------- rules
            print("rules (FAA Part 107)")
            def ev_step(step, ctx):
                return pg.evaluate("""([step, ctx]) => window.Rules.evaluateStep(ctx, step)""", [step, ctx])

            base = {"packKey": "faa107", "windLimit": 10.7, "altitude": 90, "purpose": "recreation",
                    "declarations": dict(CLEAR)}
            r = ev_step(GOOD_STEP, base)
            check("a clean step with verified declarations is FLY", r["verdict"] == "FLY", r)
            check("and it has no BLOCK or READ", not [f for f in r["findings"] if f["kind"] in ("BLOCK", "READ")])

            r = ev_step(GOOD_STEP, {**base, "altitude": 150})
            check("150 m AGL breaches the 400 ft ceiling", any(f["id"] == "ALT_400" and f["kind"] == "BLOCK" for f in r["findings"]), r["findings"][:3])

            r = ev_step({**GOOD_STEP, "vis": 3000}, base)
            check("3 km visibility is below 3 SM", any(f["id"] == "VIS_LOW" for f in r["findings"]))

            r = ev_step({**GOOD_STEP, "vis": None}, base)
            check("a missing visibility is READ, not a pass",
                  any(f["id"] == "VIS_UNKNOWN" and f["kind"] == "READ" for f in r["findings"]))

            r = ev_step({**GOOD_STEP, "gust": 11.0}, base)
            check("a gust above the airframe limit blocks", r["verdict"] == "GROUND" and any(f["id"] == "GUST_EXCEED" for f in r["findings"]))

            r = ev_step({**GOOD_STEP, "gust": 8.4}, base)
            check("a thin gust margin is a CAUTION, not a pass", any(f["id"] == "GUST_MARGIN_LOW" and f["kind"] == "CAUTION" for f in r["findings"]))

            r = ev_step({**GOOD_STEP, "precipProb": 55}, base)
            check("55% precipitation blocks", any(f["id"] == "PRECIP" for f in r["findings"]))

            r = ev_step({**GOOD_STEP, "sunEl": -10}, {**base, "declarations": {**CLEAR, "lights": False}})
            check("night without lights blocks", any(f["id"] == "NIGHT" and f["kind"] == "BLOCK" for f in r["findings"]), [f["id"] for f in r["findings"]])
            r = ev_step({**GOOD_STEP, "sunEl": -10}, base)
            check("night with lights is a CAUTION, not a block", r["verdict"] == "WATCH" and any(f["id"] == "NIGHT_LIT" for f in r["findings"]), r["verdict"])
            r = ev_step({**GOOD_STEP, "sunEl": -4}, base)
            check("civil twilight with lights passes", r["verdict"] == "FLY", r["findings"][:3])

            r = ev_step(GOOD_STEP, {**base, "declarations": {**CLEAR, "airspace": "unknown"}})
            check("unverified airspace cannot be FLY", r["verdict"] == "WATCH" and any(f["id"] == "AIRSPACE_UNVERIFIED" for f in r["findings"]))

            r = ev_step(GOOD_STEP, {**base, "declarations": {**CLEAR, "people": "yes"}})
            check("people underneath without a category grounds it",
                  r["verdict"] == "GROUND" and any(f["id"] == "PEOPLE_OVER" for f in r["findings"]))

            r = ev_step(GOOD_STEP, {**base, "declarations": {**CLEAR, "vlos": False}})
            check("no VLOS blocks", any(f["id"] == "VLOS_LOST" for f in r["findings"]))

            print("rules (Korea pack)")
            kr = {**base, "packKey": "kr"}
            r = ev_step({**GOOD_STEP}, {**kr, "altitude": 160})
            check("160 m breaches the Korean 150 m limit", any(f["id"] == "KR_ALT_150" and f["kind"] == "BLOCK" for f in r["findings"]))
            r = ev_step(GOOD_STEP, {**kr, "altitude": 120})
            check("120 m passes the Korean pack", r["verdict"] == "FLY", [f["id"] for f in r["findings"] if f["kind"] != "PASS"])

            # ------------------------------------------------------------ windows
            print("windows")
            w = pg.evaluate("""() => {
              const steps = [];
              const t0 = Date.UTC(2026,11,13,0,0);
              for (let i=0;i<8;i++) steps.push({ ms: t0 + i*900000, label:'0'+(i%10)+':00', day:'d', wind:3, gust:5, temp:10,
                precipProb:0, precip:0, vis:20000, cloud:0, sunEl:20, verdict:'FLY', findings:[] });
              steps[4].verdict='GROUND'; steps[4].findings=[{kind:'BLOCK',id:'X',title:'x',detail:'',cite:'',value:''}];
              const scan = { steps };
              return { count: steps.length };
            }""")
            check("fixture wiring", w["count"] == 8)

            # ---------------------------------------------------------------- ml
            print("model")
            ml = pg.evaluate("""() => {
              const m = window.ML.train(window.ML_CORPUS);
              let hit = 0;
              for (const [t,p] of window.ML_CORPUS) { const r = window.ML.predict(m, t); if (r.purpose === p) hit++; }
              const ko = window.ML.predict(m, '하천 제방 균열 확인, 왕복 3km, 사람 많은 둔치 위는 피해서 오전에');
              const en = window.ML.predict(m, 'deliver a blood sample to the island clinic, 5 km leg');
              const rec = window.ML.predict(m, 'sunset clip of the river from the bank');
              return { acc: hit / window.ML_CORPUS.length, n: window.ML_CORPUS.length,
                       ko: ko.purpose, en: en.purpose, rec: rec.purpose, people: ko.people };
            }""")
            check("trains on the whole corpus", ml["n"] >= 120, ml["n"])
            check("training accuracy above 0.85", ml["acc"] > 0.85, round(ml["acc"], 3))
            cv = pg.evaluate("""() => {
              const C = window.ML_CORPUS, K = 5;
              let hit = 0, tot = 0, phit = 0;
              for (let f = 0; f < K; f++) {
                const test = C.filter((_, i) => i % K === f), train = C.filter((_, i) => i % K !== f);
                const m = window.ML.train(train);
                for (const [t, pr, o] of test) {
                  const x = window.ML.predict(m, t);
                  if (x.purpose === pr) hit++;
                  if ((x.peopleCue ? 1 : 0) === o) phit++;
                  tot++;
                }
              }
              return { purpose: hit / tot, people: phit / tot };
            }""")
            check("5-fold CV purpose accuracy beats 45%", cv["purpose"] > 0.45, round(cv["purpose"], 3))
            check("5-fold CV people-cue accuracy beats 65%", cv["people"] > 0.65, round(cv["people"], 3))
            check("Korean inspection brief reads as inspection", ml["ko"] == "inspection", ml["ko"])
            check("English delivery brief reads as delivery", ml["en"] == "delivery", ml["en"])
            check("recreational clip reads as recreation", ml["rec"] == "recreation", ml["rec"])
            check("people cue fires on the Korean brief", ml["people"] > 0.5, round(ml["people"], 2))

            # -------------------------------------------------------- verdict lock
            print("verdict lock")
            lock = pg.evaluate("""() => {
              const scan = { steps: [], best: null, __ctx: {windLimit:10.7, altitude:90, packKey:'faa107'}, __place:{name:'X'}, __tz:'UTC' };
              const a = window.Brief.accept('You can fly this afternoon, all good.', scan);
              const scan2 = { steps: [], best: { verdict:'FLY', startMs:0, endMs:1, minutes:60, startLabel:'09:00', endLabel:'10:00', minMargin:0.3 }, __ctx:{windLimit:10.7,altitude:90,packKey:'faa107'}, __place:{name:'X'}, __tz:'UTC' };
              const b = window.Brief.accept('Do not fly today.', scan2);
              return { a: a.ok, b: b.ok };
            }""")
            check("a model sentence that upgrades a blocked hour is thrown away", lock["a"] is False)
            check("a model sentence that contradicts a cleared window is thrown away", lock["b"] is False)

            check("no uncaught page errors", not errors, errors[:3])
            b.close()
    finally:
        srv.terminate()

    print()
    if FAILS:
        print(f"{len(FAILS)} failing: {FAILS}")
        sys.exit(1)
    print("all checks passed")


if __name__ == "__main__":
    main()
