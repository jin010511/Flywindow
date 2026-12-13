# SLAY HACKS 2026 submission

**Project:** FlyWindow — which of the next 48 hours your drone can actually fly, and the clause that says no.
**Entrant:** Kim Jin-gyu (김진규), solo. Hanseo University, Unmanned Aircraft Systems (on leave of absence). Gumi, Republic of Korea.
**Repo:** https://github.com/jin010511/Flywindow (MIT)
**Live:** https://jin010511.github.io/Flywindow/

## The problem

A drone pilot does not lack weather data. Weather apps give a temperature for a city and a wind arrow for a postcode. What the pilot needs at 6 a.m. is narrower: *is there a stretch of today that clears every limit on this aircraft, at this altitude, under this rule set — and if not, which limit is it?*

Answering it by hand means four different readings that most pilots do only informally: the forecast at the hour they will actually fly, the sun at that coordinate (because daylight is a rule, not a preference), the airframe's published wind limit rather than "it felt fine last time", and the Part 107 clause each answer belongs to.

## What FlyWindow does

- Cuts the next 48 hours into **193 quarter-hour steps** and judges each on its own interpolated wind, gust, temperature, precipitation probability, visibility and cloud cover, plus its NOAA-computed sun elevation.
- Runs them through a **rule pack** (FAA Part 107 with 12 cited findings; a Korean 초경량비행장치 summary pack as a second pack) and returns **FLY / WATCH / GROUND**.
- Turns the FLY steps into **windows** with their tightest gust margin, and when nothing is flyable names the least-bad hour and what holds it.
- Keeps everything it could not verify as a **READ**: airspace authorization, NOTAM/TFR, VLOS, people underneath, a missing forecast field. Unknown never becomes a pass.
- Reads a free-text brief with a **classifier trained in the page** (120 labelled briefs, ~130 ms) to propose the flight's purpose and a people cue — and refuses to apply it below 45% confidence.
- Writes the pilot brief deterministically, with an optional free language-model rewrite that is **discarded if it upgrades a stop** or invents a number.

## How it maps to the judging criteria

| Criterion (weight) | What is there |
| --- | --- |
| Innovation and originality (25%) | The unit of the answer is a *window at 15-minute resolution*, not a day or an hour. The desk's central rule — an unverified field can never produce FLY — is the opposite of how weather apps behave. |
| Technical implementation (25%) | Interpolation to the quarter hour; NOAA solar position with a bisection twilight search; a rule engine where each finding carries clause + number; retries, jitter, a circuit breaker and a labelled offline capture; 31 checks running against the real page in Chromium. |
| Real-world impact (20%) | Drone operations are full of "it's probably fine" pre-flight decisions. The tool makes the four inputs of that decision explicit and refuses to sign on a guess; the Korean pack exists because that is where the author flies. |
| AI integration and responsible use (15%) | Two models, both bounded: an on-device classifier that only proposes fields and abstains under 45% confidence, and a language model that only writes prose and is verdict-locked by a checker in `src/brief.js`. The README publishes the cross-validated accuracy (58% purpose, 75% people cue) instead of implying an oracle. |
| User experience and presentation (15%) | One screen, three words, evidence directly under the verdict; every quarter hour is hoverable; the model's proposal is visible with its competing classes and the words that moved it. |

## Tested, not asserted

`python3 tests/test_flywindow.py` → **31 checks, all passing**, including:

- sunrise 07:2x and sunset 17:0x KST for Gumi on 2026-12-13 from the solar solver;
- 150 m AGL breaches the 400 ft ceiling, 3 km visibility breaches 3 SM, a gust above the manual limit blocks, a thin margin cautions;
- a missing visibility is READ and the hour is WATCH, not FLY;
- night without anti-collision lights blocks; night with lights is a caution;
- people underneath without a category grounds the flight; unverified airspace cannot be FLY;
- 160 m breaches the Korean 150 m limit;
- the model's 5-fold cross-validation floors (45% / 65%), plus three real predictions;
- the verdict lock rejecting a sentence that upgrades a GROUND hour and one that contradicts a cleared window.

## Honest limits

Surface wind only (no wind aloft), cloud clearance only as "not established" from cover, no live airspace or NOTAM feed (by design: the desk will not claim what it cannot read), Korean pack is a demonstration summary. All stated in the README and in the UI's "How it decides" sheet.

## Built with

Vanilla JavaScript, HTML and CSS — no framework, no build step, no server. Open-Meteo forecast + geocoding APIs, NOAA solar-position algorithm, 14 CFR Part 107 (eCFR text), a logistic regression implemented in `src/ml.js`, a free OpenAI-compatible endpoint used only for prose. Playwright, edge-tts and ffmpeg were used for the screenshots and the demo video.
