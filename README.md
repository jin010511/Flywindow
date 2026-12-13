# FlyWindow

**Which of the next 48 hours your drone can actually fly — and the clause that says no.**

A drone pilot already has weather apps. What they do not have is an answer to the question they actually ask at 6 a.m.: *can I fly today, and if not, when?* Answering it means reading a forecast at the resolution the flight happens at, knowing the sun's position for that coordinate, knowing the airframe's own limits, and knowing which Part 107 clause each of those touches.

FlyWindow does that reading and returns one of three words — **FLY**, **WATCH**, **GROUND** — with the evidence under it: every finding quotes the clause and the number that tripped it, and anything the desk could not verify stays a **READ** instead of quietly becoming a pass.

> **Live:** <https://jin010511.github.io/Flywindow/> — static page, no build step, no account, no key.
> Open it and it runs once on load, or press **Find my windows**.

---

## What it actually does

| | |
| --- | --- |
| **15-minute resolution** | The next 48 hours are cut into 193 quarter-hour steps. Each step gets its own interpolated wind, gust, temperature, precipitation probability, visibility and cloud cover, plus its computed sun elevation. Nothing is averaged across a day. |
| **Real forecast, no key** | Open-Meteo's forecast API supplies the numbers (CORS-enabled, no account). Ten-minute cache, two retries with jitter, a per-host circuit breaker after five failures, and a bundled capture so the page still runs when the network does not — labelled *sample capture*, never passed off as live. |
| **Computed sun** | Sunrise, sunset and civil twilight come from the NOAA solar-position algorithm, evaluated per step. The daylight rule (§107.29) therefore moves with latitude and season instead of using a fixed 07:00–19:00 box. |
| **Rules with their text** | 12 findings for FAA Part 107, each carrying its clause (§107.51(b), §107.51(c), §107.51(d), §107.29, §107.31, §107.39, §107.41, §107.43, §107.27, §107.49, §107.13, §107.65). A second pack summarises Korea's 초경량비행장치 limits (150 m, 야간, 관제권, 인구밀집) and is labelled as a summary, not as law. |
| **Unknown is not a pass** | Airspace authorization, NOTAM/TFR, VLOS, people underneath: each is a declaration only the pilot can make. Unverified, the hour cannot be FLY — it is WATCH with a READ finding naming exactly what to check. A missing forecast value behaves the same way (`VIS_UNKNOWN`, not "fine"). |
| **Windows, not hours** | Consecutive FLY steps of 45 minutes or more become a window with its tightest gust margin. When nothing reaches FLY, the desk searches sliding 60-minute stretches and reports the least-bad hour with the rule that holds it. |
| **Two models, neither allowed to sign** | A logistic-regression classifier trained *in the page* reads a free-text brief and proposes what the flight is, plus a people cue. A free language-model endpoint can rewrite the pilot brief. Both are verdict-locked: a brief that upgrades a stop is detected and discarded, and the deterministic writer's paragraph stands. |

## Screens

| Open checks — nothing is cleared | After the pilot verifies |
| --- | --- |
| ![open checks](screens/01-open-checks.png) | ![cleared window](screens/02-cleared-window.png) |

| One hour, with evidence | A hard limit, not a warning |
| --- | --- |
| ![evidence](screens/03-evidence-hour.png) | ![ground](screens/04-ground-people.png) |

| The on-device model on a Korean brief | Korea's rule pack |
| --- | --- |
| ![model](screens/05-on-device-model.png) | ![korea](screens/06-korean-pack.png) |

On a phone the verdict comes first and the mission form follows it (`screens/07-phone.png`): judges open demos on whatever they are holding.

## How it decides

1. **Read, then judge.** Interpolate the forecast to the quarter hour; compute the sun for that coordinate and instant.
2. **Apply the pack.** Weather rules (airframe wind/gust limit, precipitation, temperature) run for every pack; pack rules add the legal ones.
3. **Verdict.** Any BLOCK → GROUND. Any READ or CAUTION → WATCH. Otherwise FLY. There is no path from "unknown" to FLY.
4. **Window.** Join the FLY steps; pick the widest gust margin. Otherwise pick the least-bad hour and show what holds it.
5. **Prose last.** The brief is written from the findings; a model may rephrase it and is thrown away if it changes the verdict or invents a number.

## The model, measured honestly

- 120 labelled briefs, written for this project (`data/corpus.js`), English and Korean, 5 purposes.
- Features: hashed unigrams and word prefixes, Korean character bigrams and whole words, signed hashing into 2,048 slots.
- Multinomial logistic regression trained in the tab: **~130 ms** for both heads.
- **5-fold cross-validation: 58% purpose accuracy (chance 20%), 75% people-cue accuracy.** That is a proposal engine, not an oracle, and the UI treats it that way: below 45% confidence it refuses to apply anything, and the people field is never filled for you.
- No weights leave the page, and no request is made to use it.

## What it does not do

- It is not an authorization. Airspace, NOTAMs and TFRs must be confirmed with the authority that owns them (LAANC / B4UFLY / DroneZone), which is exactly why those findings stay READ.
- Cloud clearance is checked as "not established" whenever cover is 50% or more: a cover percentage cannot show 500 ft below / 2,000 ft horizontal. A ceiling or the pilot's eyes can.
- Wind is surface wind at 10 m. Wind aloft is not modelled; the gust margin is a surface-gust margin.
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
python3 tests/test_flywindow.py
```

31 checks against the real page in Chromium: the solar solver against known sunrise/sunset for Gumi, each rule's block/watch boundary, the "unknown is not a pass" cases, both rule packs, the model's cross-validated behaviour, and the verdict lock rejecting a model sentence that upgrades a GROUND hour or contradicts a cleared window.

## Files

```
index.html · styles.css        the desk
src/solar.js                   NOAA solar position, twilight search
src/rules.js                   rule packs + verdict
src/forecast.js                Open-Meteo, cache, retries, breaker, sample fallback
src/windows.js                 15-minute scan → windows → best hour
src/ml.js                      logistic regression trained in the page
src/brief.js                   deterministic writer + verdict-locked rewrite
data/corpus.js                 120 labelled briefs
data/sample-forecast.json      a real capture, used only when the network is gone
tools/shots.py                 the screenshots above, from real runs
tools/record_demo.py           the demo video (Playwright + edge-tts + ffmpeg)
tools/thumbnail.py             the 3:2 project thumbnail, rendered from HTML
tests/test_flywindow.py        31 checks
```

MIT licensed. Forecast data © Open-Meteo (CC BY 4.0).
