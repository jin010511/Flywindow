# FlyWindow

**Which of the next 48 hours your drone can actually fly — and the clause that says no.**

A drone pilot already has weather apps. What they do not have is an answer to the question they actually ask at 6 a.m.: *can I fly today, and if not, when?* Answering it means reading a forecast at the resolution the flight happens at, knowing the sun's position for that coordinate, knowing the airframe's own limits, and knowing which Part 107 clause each of those touches.

FlyWindow does that reading and returns one of three words — **FLY**, **WATCH**, **GROUND** — with the evidence under it: every finding quotes the clause and the number that tripped it, and anything the desk could not verify stays a **READ** instead of quietly becoming a pass.

> **Live:** <https://jin010511.github.io/Flywindow/> — static page, no build step, no account, no key.
> Open it and it runs once on load, or press **Find my windows**. Press **Here** to use the device's own position.

---

## What it actually does

| | |
| --- | --- |
| **15-minute resolution** | The next 48 hours are cut into 193 quarter-hour steps. Each step gets its own interpolated wind, gust, temperature, precipitation probability and amount, visibility and cloud cover, plus its computed sun elevation. Nothing is averaged across a day. |
| **Real forecast, no key** | Open-Meteo's forecast API supplies the numbers (CORS-enabled, no account). Ten-minute cache, two retries with jitter, a per-host circuit breaker after five failures, and a bundled capture so the page still runs when the network does not — labelled *sample capture*, never passed off as live. The footer prints what was fetched and which hours it covers. |
| **Computed sun** | Sunrise, sunset and civil twilight come from the NOAA solar-position algorithm, evaluated per step. The daylight rule (§107.29) therefore moves with latitude and season instead of using a fixed 07:00–19:00 box. |
| **Rules with their text** | 12 findings for FAA Part 107, each carrying its clause (§107.51(b), §107.51(c), §107.51(d), §107.29, §107.31, §107.39, §107.41, §107.43, §107.27, §107.49, §107.13, §107.65). A second pack summarises Korea's 초경량비행장치 limits (150 m, 야간, 관제권, 인구밀집) and is labelled as a summary, not as law. |
| **Unknown is not a pass** | Airspace authorization, NOTAM/TFR, VLOS, people underneath and cloud clearance: each is a declaration only the pilot can make. Unverified, the hour cannot be FLY — it is WATCH with a READ finding naming exactly what to check. A missing forecast value behaves the same way (`VIS_UNKNOWN`, not "fine"). |
| **What is still open** | The card under the timeline lists those READs with the one control that answers each. Answer it there and the same forecast is judged again — the desk never fills them in for you, and an hour a hard limit has grounded is labelled *blocked*, never *cleared*. |
| **Windows, not hours** | Consecutive FLY steps of 45 minutes or more become a window with its tightest gust margin; the flyable windows are listed with their length and margin, and clicking one opens its first quarter-hour. When nothing reaches FLY, the desk searches sliding 60-minute stretches and reports the least-bad hour and what holds it. |
| **Two models, neither allowed to sign** | A logistic-regression classifier trained *in the page* reads a free-text brief and proposes what the flight is, plus a people cue. A free language-model endpoint can rewrite the pilot brief. Both are verdict-locked: a brief that upgrades a stop is detected and discarded, and the deterministic writer's paragraph stands. |
| **Reproducible by link** | The mission — place, airframe limit, altitude, purpose, rule pack and all six answers — is encoded in the URL. *Share link* puts it there, and reopening it re-judges exactly that mission. *Copy* takes the brief to a message; *Print* puts the verdict, findings and brief on one sheet without the form. |

## Screens

| Open checks — nothing is cleared | After the pilot answers them |
| --- | --- |
| ![open checks](screens/01-open-checks.png) | ![cleared window](screens/02-cleared-window.png) |

| One quarter-hour, with evidence | A hard limit, not a warning |
| --- | --- |
| ![evidence](screens/03-evidence-hour.png) | ![ground](screens/04-ground-people.png) |

| The on-device model on a Korean brief | Korea's rule pack |
| --- | --- |
| ![model](screens/05-on-device-model.png) | ![korea](screens/06-korean-pack.png) |

| What the desk is allowed to claim | On a phone: verdict first, then a bar you can actually hit |
| --- | --- |
| ![method](screens/07-how-it-decides.png) | ![phone](screens/08-phone.png) |

## How it decides

1. **Read, then judge.** Interpolate the forecast to the quarter hour; compute the sun for that coordinate and instant.
2. **Apply the pack.** Weather rules (airframe wind/gust limit, precipitation amount and chance, temperature) run for every pack; pack rules add the legal ones.
3. **Verdict.** Any BLOCK → GROUND. Any READ or CAUTION → WATCH. Otherwise FLY. There is no path from "unknown" to FLY.
4. **Window.** Join the FLY steps; a window is 45 minutes or more. Pick the widest gust margin. Otherwise pick the least-bad hour and show what holds it.
5. **Prose last.** The brief is written from the findings; a model may rephrase it and is thrown away if it changes the verdict or invents a number.

## Reachable without a mouse, readable in greyscale

- The 48-hour bar is 193 real `<button>`s behind **one Tab stop**: arrow keys walk it, Home/End jump, and each one reads its time, verdict and reason to a screen reader.
- The verdict is carried by **colour and pattern** (solid FLY, striped WATCH, cross-hatched GROUND), so it survives greyscale and colour-blindness. The verdict word is also announced through an `aria-live` region.
- The method sheet is a real dialog: `role="dialog"`, `aria-modal`, focus moves in, Escape closes it and returns focus.
- Every text/background pair clears WCAG AA (4.5:1) — `tools/audit.py` computes the ratios from the live CSS variables.
- No horizontal page scroll at 360, 390, 768, 1024 or 1440 px. On a phone the bar keeps a 16 px cell and scrolls sideways instead of shrinking 193 cells into 2 px targets.
- `prefers-reduced-motion` is respected; the print stylesheet keeps the verdict, findings and brief and drops the form.
- The device's own position can be used (**Here**) when the browser is allowed to share it; the fallback is a typed place name, and the page never pretends it knows where it is.

## The model, measured honestly

- 120 labelled briefs, written for this project (`data/corpus.js`), English and Korean, 5 purposes.
- Features: hashed unigrams and word prefixes, Korean character bigrams and whole words, signed hashing into 2,048 slots.
- Multinomial logistic regression trained in the tab: **~130 ms** for both heads.
- **5-fold cross-validation: 58% purpose accuracy (chance 20%), 75% people-cue accuracy.** That is a proposal engine, not an oracle, and the UI treats it that way: below 45% confidence it refuses to apply anything, and the people field is never filled for you.
- No weights leave the page, and no request is made to use it.

## What it does not do

- It is not an authorization. Airspace, NOTAMs and TFRs must be confirmed with the authority that owns them (LAANC / B4UFLY / DroneZone), which is exactly why those findings stay READ.
- Cloud clearance is checked as "not established" whenever cover is 50% or more unless the pilot states they can see 500 ft below / 2,000 ft horizontal. A cover percentage cannot show that; a person can.
- Wind is surface wind at 10 m. Wind aloft is not modelled; the gust margin is a surface-gust margin.
- Precipitation is blocked at 0.1 mm/h or a 40% chance, and the finding says which of the two it used. Between them it is a caution, not a pass.
- The Korea pack is a summary written from public guidance for demonstration; it is not legal advice, and the finding text says so.
- It decides about one flight, not a fleet, and it stores nothing: every run is local to the tab.

## Run it

Static files. Serve the folder and open it:

```bash
python3 -m http.server 8811
# http://127.0.0.1:8811/index.html
```

## Checks

```bash
python3 tests/test_flywindow.py     # 77 checks against the real page in Chromium
python3 tools/audit.py              # contrast, keyboard, dialog, print, layout, timing
```

The suite runs the page in Chromium and checks, among other things: the solar solver against known sunrise/sunset for Gumi; each rule's block/watch boundary; a missing visibility staying READ; night without lights blocking while night with lights only cautions; 160 m breaking the Korean limit; the model's cross-validation floors; the verdict lock rejecting a sentence that upgrades a GROUND hour and one that contradicts a cleared window; the window's end being the end of its last quarter-hour; a 30-minute green run never being sold as a window; a trace of rain being a caution while 0.6 mm blocks; the checks card turning a WATCH into a FLY when the pilot answers it; 193 focusable buttons behind one Tab stop with arrow-key navigation; patterned verdicts; the dialog's focus handling; AA contrast; no horizontal scroll at five widths; the print sheet; and a shared link reopening the same verdict from a fresh page.

`tools/audit.py` is the measurement side: it prints the contrast ratios it computes, the number of focusable segments, whether Escape closes the sheet, the first-verdict time, and the scroll width at five viewport widths. `--json` for a machine-readable record; `quality/` holds the round-by-round self-review.

## Files

```
index.html · styles.css        the desk
src/solar.js                   NOAA solar position, twilight search
src/rules.js                   rule packs + verdict + purpose notes
src/forecast.js                Open-Meteo, cache, retries, breaker, sample fallback
src/windows.js                 15-minute scan → windows → best hour
src/ml.js                      logistic regression trained in the page
src/brief.js                   deterministic writer + verdict-locked rewrite
data/corpus.js                 120 labelled briefs
data/sample-forecast.json      a real capture, used only when the network is gone
tools/shots.py                 the screenshots above, from real runs
tools/audit.py                 contrast, keyboard, layout and timing measurements
tools/record_demo.py           the demo video (Playwright + edge-tts + ffmpeg)
tools/thumbnail.py             the 3:2 project thumbnail, rendered from HTML
tests/test_flywindow.py        77 checks
quality/                       R0→R3 self-review and the audit record
```

MIT licensed. Forecast data © Open-Meteo (CC BY 4.0). Sun position: NOAA solar equations.
