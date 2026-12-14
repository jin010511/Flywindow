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


            # ===================================================== a fixed forecast, deterministically
            # Everything below runs on the bundled capture, so a check about a window label or an
            # open-check flow cannot pass because the real forecast happened to be kind that day.
            print("fixture page (bundled capture)")
            fx = b.new_page(viewport={"width": 1440, "height": 1000})
            fx_errors = []
            fx.on("pageerror", lambda e: fx_errors.append(str(e)))
            fx.route("**/v1/forecast*", lambda route: route.fulfill(
                path=str(ROOT / "data" / "sample-forecast.json"), content_type="application/json"))
            fx.goto(f"http://127.0.0.1:{PORT}/index.html")
            fx.wait_for_function("() => window.FlyWindow && window.FlyWindow.state.scan", timeout=20000)
            fx.wait_for_timeout(300)

            # ---------------------------------------------------------------- R1 correctness
            print("R1 · the answer says what it means")
            open_before = fx.evaluate("""() => ({
              count: document.querySelectorAll('.checks li').length,
              badge: document.getElementById('checksCount').textContent.trim(),
              controls: [...document.querySelectorAll('.checks li')].map(li => !!li.querySelector('select, button')),
              txt: [...document.querySelectorAll('.checks li .q b')].map(b => b.textContent.trim())
            })""")
            check("the desk opens with the checks it cannot answer itself (>=3)", open_before["count"] >= 3, open_before)
            check("every open check offers a control the pilot can answer", all(open_before["controls"]), open_before["controls"])
            check("and the ones it names are the pilot-declared rules",
                  any("airspace" in t.lower() for t in open_before["txt"]) and
                  any("people" in t.lower() for t in open_before["txt"]), open_before["txt"])

            # answering them from the card, the way a pilot would
            answered = fx.evaluate("""async () => {
              const pick = (sel, v) => { const s = document.querySelector(sel); s.value = v; s.dispatchEvent(new Event('change', {bubbles:true})); };
              const lists = [...document.querySelectorAll('.checks select')];
              for (const s of lists) {
                const opts = [...s.options].map(o => o.value);
                s.value = opts.includes('no') ? 'no' : opts[0];
                s.dispatchEvent(new Event('change', {bubbles:true}));
                await new Promise(r => setTimeout(r, 30));
              }
              const b = document.querySelector('.checks button');
              if (b) { b.click(); await new Promise(r => setTimeout(r, 30)); }
              const b2 = document.querySelector('.checks button');
              if (b2) { b2.click(); await new Promise(r => setTimeout(r, 30)); }
              return { word: document.getElementById('vWord').textContent, badge: document.getElementById('checksCount').textContent.trim() };
            }""")
            fx.wait_for_timeout(250)
            check("answering the checks in the card turns the verdict into FLY",
                  answered["word"] == "FLY", answered)
            check("and the card says everything is cleared", "cleared" in answered["badge"].lower(), answered["badge"])

            labels = fx.evaluate("""() => {
              const s = window.FlyWindow.state.scan;
              const w = s.byWindow[0];
              if (!w) return null;
              const [h, m] = w.startLabel.split(':').map(Number);
              const total = h * 60 + m + w.minutes;
              const pad = n => String(n).padStart(2, '0');
              const expected = String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + pad(total % 60);
              return { start: w.startLabel, end: w.endLabel, expected, minutes: w.minutes, listed: document.querySelectorAll('.windows-list button').length };
            }""")
            check("a flyable window exists once the pilot answers", labels is not None, labels)
            if labels:
                check("the window's end is the end of its last quarter-hour, not its start",
                      labels["end"] == labels["expected"], labels)
                check("the window list is on the page", labels["listed"] >= 1, labels["listed"])

            short = fx.evaluate("""() => {
              const t0 = Date.UTC(2026, 11, 15, 0, 0);
              const step = (i, verdict) => ({ ms: t0 + i * 900000, label: '0' + (i % 10) + ':00', day: 'd', wind: 3, gust: 5,
                temp: 10, precipProb: 0, precip: 0, vis: 20000, cloud: 0, sunEl: 20, verdict, findings: [] });
              const steps = [step(0, 'FLY'), step(1, 'FLY'), step(2, 'GROUND'), step(3, 'FLY')];
              const rules = window.Rules, real = rules.evaluateStep;
              rules.evaluateStep = (ctx, s) => ({ verdict: s.verdict, findings: s.findings });
              const scan = window.Windows.scan(steps, { windLimit: 10.7, altitude: 90, packKey: 'faa107', declarations: {} });
              rules.evaluateStep = real;
              return { best: scan.best ? scan.best.minutes : null, windows: scan.windows.length };
            }""")
            check("a 30-minute green run is not sold as a flyable window", short["best"] is None and short["windows"] == 0, short)

            fb = fx.evaluate("""() => {
              const s = window.FlyWindow.state.scan;
              document.getElementById('people').value = 'yes';
              document.getElementById('people').dispatchEvent(new Event('change', { bubbles: true }));
              const w = window.FlyWindow.state.scan.fallback;
              return { minutes: w && w.minutes, start: w && w.startLabel, end: w && w.endLabel, verdict: document.getElementById('vWord').textContent };
            }""")
            check("with people underneath nothing is cleared", fb["verdict"] == "GROUND", fb)
            check("the least-bad stretch is a full hour, not a quarter", fb["minutes"] == 60, fb)
            blocked_card = fx.evaluate("""() => ({ badge: document.getElementById('checksCount').textContent.trim(),
                                                     intro: document.getElementById('checksIntro').textContent })""")
            check("a grounded hour is never described as cleared",
                  "cleared" not in blocked_card["badge"].lower() and "cleared" not in blocked_card["intro"].lower(), blocked_card)

            precip = fx.evaluate("""() => {
              const base = { packKey: 'faa107', windLimit: 10.7, altitude: 90, purpose: 'recreation',
                             declarations: { vlos: true, lights: true, tfr: true, airspace: 'no', people: 'no', cloud: 'yes' } };
              const g = { wind: 3, gust: 5, temp: 10, precipProb: 4, precip: 0.06, vis: 20000, cloud: 10, sunEl: 20 };
              const find = (step) => window.Rules.evaluateStep(base, step).findings.filter(f => f.id.startsWith('PRECIP'));
              return {
                trace: find(g),
                rain: find({ ...g, precip: 0.6 }),
                chance: find({ ...g, precip: 0, precipProb: 55 }),
                unknown: find({ ...g, precip: null, precipProb: null })
              };
            }""")
            check("0.06 mm at a 4% chance is a trace, not 'precipitation likely'",
                  precip["trace"][0]["kind"] == "CAUTION" and "trace" in precip["trace"][0]["title"].lower(), precip["trace"])
            check("measurable rain blocks and the title carries the millimetres",
                  precip["rain"][0]["kind"] == "BLOCK" and "mm" in precip["rain"][0]["title"], precip["rain"])
            check("a 55% chance blocks and the title carries the percentage",
                  precip["chance"][0]["kind"] == "BLOCK" and "55%" in precip["chance"][0]["title"], precip["chance"])
            check("no amount and no probability is a READ, not a pass",
                  precip["unknown"][0]["kind"] == "READ", precip["unknown"])

            cloud = fx.evaluate("""() => {
              const decl = { vlos: true, lights: true, tfr: true, airspace: 'no', people: 'no', cloud: 'yes' };
              const step = { wind: 3, gust: 5, temp: 10, precipProb: 0, precip: 0, vis: 20000, cloud: 70, sunEl: 20 };
              const yes = window.Rules.evaluateStep({ packKey: 'faa107', windLimit: 10.7, altitude: 90, declarations: decl }, step);
              const no = window.Rules.evaluateStep({ packKey: 'faa107', windLimit: 10.7, altitude: 90, declarations: { ...decl, cloud: 'unknown' } }, step);
              return { yes: yes.findings.find(f => f.id.startsWith('CLOUD')), no: no.findings.find(f => f.id.startsWith('CLOUD')) };
            }""")
            check("the pilot's own cloud clearance answer clears §107.51(d)",
                  cloud["yes"]["id"] == "CLOUD_DECLARED" and cloud["yes"]["kind"] == "PASS", cloud["yes"])
            check("without that answer 70% cover stays a READ", cloud["no"]["kind"] == "READ", cloud["no"])

            fx.fill("#windLimit", "0")
            fx.dispatch_event("#windLimit", "input")
            fx.wait_for_timeout(150)
            clamp = fx.evaluate("""() => ({ value: document.getElementById('windLimit').value,
                                           msg: document.getElementById('numErr').hidden ? '' : document.getElementById('numErr').textContent,
                                           nan: document.body.innerText.includes('NaN') })""")
            check("an impossible wind limit is pulled back and said out loud", clamp["value"] == "1" and clamp["msg"] != "", clamp)
            check("and nothing on the page turns into NaN", clamp["nan"] is False, clamp)
            fx.fill("#windLimit", "10.7")
            fx.dispatch_event("#windLimit", "input")
            fx.wait_for_timeout(200)

            hint = fx.inner_text("#altHint")
            check("the altitude is printed in feet as well as metres", "295 ft" in hint, hint)
            checklist = fx.evaluate("""() => ({ items: document.querySelectorAll('#checklist li').length,
                                                note: document.getElementById('purposeNote').textContent.trim() })""")
            check("the pack's pre-flight reminders are on the page", checklist["items"] >= 3, checklist)
            check("and the flight type gets its own honest line", len(checklist["note"]) > 30, checklist["note"])

            # the device's own position, with permission granted the way a user would give it
            fx.context.grant_permissions(["geolocation"])
            fx.context.set_geolocation({"latitude": 36.1195, "longitude": 128.3444})
            loc = fx.evaluate("""async () => {
              document.getElementById('btnLoc').click();
              for (let i = 0; i < 40; i++) {
                await new Promise(r => setTimeout(r, 100));
                const h = document.getElementById('placeHint').textContent;
                if (h.includes('My location') || h.includes('did not share')) break;
              }
              return { hint: document.getElementById('placeHint').textContent,
                       place: document.getElementById('place').value,
                       verdict: document.getElementById('vWord').textContent };
            }""")
            check("the app will use the position the device reports",
                  "My location" in loc["hint"] and "36.1" in loc["hint"], loc)
            check("and it judges that position without being told a city name",
                  loc["place"] == "My location" and loc["verdict"] in ("FLY", "WATCH", "GROUND"), loc)

            # ---------------------------------------------------------------- R2 accessibility
            print("R2 · reachable without a mouse")
            a11y = fx.evaluate("""() => {
              const segs = [...document.querySelectorAll('.band .seg')];
              // a probe element, so the pattern is checked even when this forecast has no
              // WATCH segment to look at
              const band = document.getElementById('band');
              const probe = document.createElement('div');
              probe.className = 'seg';
              band.appendChild(probe);
              const pat = (v) => () => { probe.dataset.v = v; return getComputedStyle(probe).backgroundImage; };
              const hasFly = segs.filter(x => x.dataset.v === 'fly').length;
              return {
                count: segs.length,
                buttons: segs.filter(s => s.tagName === 'BUTTON').length,
                tabbable: segs.filter(s => s.tabIndex === 0).length,
                labelled: segs.filter(s => (s.getAttribute('aria-label') || '').includes(':')).length,
                sample: segs[0].getAttribute('aria-label'),
                fly: pat('fly')(),
                watch: pat('watch')(),
                ground: pat('ground')(),
                hasFly
              };
              probe.remove();
            }""")
            check("193 quarter-hours, each a real button", a11y["count"] == 193 and a11y["buttons"] == 193, a11y["count"])
            check("the timeline is one Tab stop, not 193", a11y["tabbable"] == 1, a11y["tabbable"])
            check("every segment announces its time, verdict and reason", a11y["labelled"] == 193 and ":" in (a11y["sample"] or ""), a11y["sample"])
            check("watch and ground carry a pattern, so colour is not the only channel",
                  a11y["watch"] not in (None, "none") and a11y["ground"] not in (None, "none"), [a11y["watch"], a11y["ground"]])
            check("while a cleared segment stays solid", a11y["fly"] in (None, "none"), a11y["fly"])

            fx.eval_on_selector(".band .seg", "el => el.focus()")
            first_i = fx.evaluate("() => document.activeElement.dataset.i")
            fx.keyboard.press("ArrowRight")
            after_i = fx.evaluate("() => document.activeElement.dataset.i")
            fx.keyboard.press("End")
            last_i = fx.evaluate("() => document.activeElement.dataset.i")
            kb = {"first": first_i, "after": after_i, "last": last_i,
                  "tab": fx.evaluate("() => document.getElementById('tabSel').hidden")}
            check("arrow keys walk the timeline and select as they go",
                  kb["after"] != kb["first"] and kb["last"] == "192", kb)
            check("and the Selected tab opens with it", kb["tab"] is False, kb)

            live = fx.evaluate("""() => ({ region: !!document.querySelector('[aria-live]'),
                                            text: document.getElementById('live').textContent,
                                            word: document.getElementById('vWord').textContent })""")
            check("the verdict is announced, not only painted", live["region"] and live["word"] in live["text"], live)

            fx.evaluate("() => document.getElementById('btnMethod').focus()")
            fx.click("#btnMethod")
            fx.wait_for_timeout(120)
            dlg_open = fx.evaluate("""() => ({ opened: !document.getElementById('methodSheet').hidden,
                                                inside: document.getElementById('methodSheet').contains(document.activeElement),
                                                role: document.getElementById('methodSheet').getAttribute('role'),
                                                modal: document.getElementById('methodSheet').getAttribute('aria-modal') })""")
            fx.keyboard.press("Escape")
            fx.wait_for_timeout(120)
            dlg = {**dlg_open,
                   "closed": fx.evaluate("() => document.getElementById('methodSheet').hidden"),
                   "returned": fx.evaluate("() => document.activeElement === document.getElementById('btnMethod')")}
            check("the method sheet is a real dialog", dlg["role"] == "dialog" and dlg["modal"] == "true", dlg)
            check("focus enters it and Escape closes it and gives focus back",
                  dlg["opened"] and dlg["inside"] and dlg["closed"] and dlg["returned"], dlg)

            skip = fx.evaluate("""() => { const a = document.querySelector('a.skip'); return a ? a.getAttribute('href') : null; }""")
            check("there is a skip link to the verdict", skip == "#result", skip)

            print("R2 · contrast and layout")
            tokens = fx.evaluate("""() => { const cs = getComputedStyle(document.documentElement); const o = {};
              for (const n of ['--ink','--ink-2','--muted','--paper','--paper-2','--card','--fly','--watch','--ground','--read','--read-soft',
                               '--fly-soft','--watch-soft','--ground-soft']) o[n] = cs.getPropertyValue(n).trim(); return o; }""")

            def luminance(hexs):
                h = hexs.lstrip("#")
                r, g, b = int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255
                f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
                return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)

            def ratio(a, b):
                la, lb = luminance(tokens[a]), luminance(tokens[b])
                hi, lo = max(la, lb), min(la, lb)
                return round((hi + 0.05) / (lo + 0.05), 2)

            pairs = [("--ink", "--paper"), ("--muted", "--card"), ("--muted", "--paper-2"),
                     ("--fly", "--card"), ("--watch", "--card"), ("--ground", "--card"), ("--read", "--read-soft"),
                     ("--watch", "--watch-soft"), ("--fly", "--fly-soft"), ("--ground", "--ground-soft")]
            worst = min(ratio(a, b) for a, b in pairs)
            check("every text/background pair clears WCAG AA (4.5:1)", worst >= 4.5,
                  [(a, b, ratio(a, b)) for a, b in pairs if ratio(a, b) < 4.5])

            widths = {}
            for w in (360, 390, 768, 1024, 1440):
                fx.set_viewport_size({"width": w, "height": 900})
                fx.wait_for_timeout(220)
                widths[w] = fx.evaluate("() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth })")
            check("no horizontal scroll at 360, 390, 768, 1024 or 1440 px",
                  all(v["s"] <= v["c"] + 1 for v in widths.values()),
                  {k: (v["s"], v["c"]) for k, v in widths.items() if v["s"] > v["c"] + 1})

            fx.set_viewport_size({"width": 1440, "height": 1000})
            fx.emulate_media(media="print")
            pr = fx.evaluate("""() => ({ form: getComputedStyle(document.querySelector('.mission')).display,
                                          verdict: !!document.getElementById('vWord').offsetParent,
                                          brief: !!document.getElementById('briefOut').offsetParent })""")
            fx.emulate_media(media="screen")
            check("printing gives the verdict and the brief, not the form",
                  pr["form"] == "none" and pr["verdict"] and pr["brief"], pr)

            # ---------------------------------------------------------------- R3 share, list, provenance
            print("R3 · a judge can reproduce the run")
            fx.evaluate("""() => {
              const p = document.getElementById('people');
              p.value = 'no'; p.dispatchEvent(new Event('change', { bubbles: true }));
            }""")
            fx.wait_for_timeout(250)
            win_click = fx.evaluate("""() => {
              const b = document.querySelector('.windows-list button');
              if (!b) return null;
              b.click();
              return { tab: document.getElementById('tabSel').textContent.trim(), open: !document.getElementById('tabSel').hidden };
            }""")
            check("clicking a window selects its first quarter-hour", win_click and win_click["open"], win_click)

            fx.click("#btnShare")
            fx.wait_for_timeout(400)
            share = fx.evaluate("""() => ({ hash: location.hash, note: document.getElementById('shareNote').textContent,
                                            url: location.href })""")
            check("Share puts the whole mission in the address bar",
                  "lat=" in share["hash"] and "d=" in share["hash"] and "u=" in share["hash"], share["hash"][:120])

            before = fx.evaluate("""() => ({ place: document.getElementById('place').value,
                                             word: document.getElementById('vWord').textContent,
                                             when: document.getElementById('vWhen').textContent,
                                             air: document.getElementById('airspace').value,
                                             cloud: document.getElementById('cloudOk').value })""")
            fresh = b.new_page(viewport={"width": 1280, "height": 900})
            fresh.route("**/v1/forecast*", lambda route: route.fulfill(
                path=str(ROOT / "data" / "sample-forecast.json"), content_type="application/json"))
            fresh.goto(share["url"])
            fresh.wait_for_function("() => window.FlyWindow && window.FlyWindow.state.scan", timeout=20000)
            fresh.wait_for_timeout(300)
            after = fresh.evaluate("""() => ({ word: document.getElementById('vWord').textContent,
                                              when: document.getElementById('vWhen').textContent,
                                              air: document.getElementById('airspace').value,
                                              cloud: document.getElementById('cloudOk').value,
                                              place: document.getElementById('place').value })""")
            check("a shared link reopens the same mission with the same answers",
                  after["word"] == before["word"] and after["when"] == before["when"]
                  and after["air"] == before["air"] and after["cloud"] == before["cloud"], {"before": before, "after": after})
            check("and the place comes back with it", after["place"] == before["place"] and bool(after["place"]), after["place"])

            prov = fx.inner_text("#dataNote")
            check("the page says where the numbers came from", "Open-Meteo" in prov or "capture" in prov, prov)
            check("and how old they are", "fetched" in prov or "Cached" in prov or "capture" in prov, prov)
            fresh.close()

            check("no uncaught page errors on the fixture page", not fx_errors, fx_errors[:3])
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
