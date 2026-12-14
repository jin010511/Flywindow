# SLAY HACKS 2026 submission

**Project:** FlyWindow — which of the next 48 hours your drone can actually fly, and the clause that says no.
**Entrant:** Kim Jin-gyu (김진규), solo. Hanseo University, Unmanned Aircraft Systems (on leave of absence). Gumi, Republic of Korea.
**Repo:** https://github.com/jin010511/Flywindow (MIT)
**Live:** https://jin010511.github.io/Flywindow/

## The problem

A drone pilot does not lack weather data. Weather apps give a temperature for a city and a wind arrow for a postcode. What the pilot needs at 6 a.m. is narrower: *is there a stretch of today that clears every limit on this aircraft, at this altitude, under this rule set — and if not, which limit is it?*

Answering it by hand means four different readings that most pilots do only informally: the forecast at the hour they will actually fly, the sun at that coordinate (because daylight is a rule, not a preference), the airframe's published wind limit rather than "it felt fine last time", and the Part 107 clause each answer belongs to.

## What FlyWindow does

- Cuts the next 48 hours into **193 quarter-hour steps** and judges each on its own interpolated wind, gust, temperature, precipitation probability and amount, visibility and cloud cover, plus its NOAA-computed sun elevation.
- Runs them through a **rule pack** (FAA Part 107 with 12 cited findings; a Korean 초경량비행장치 summary pack as a second pack) and returns **FLY / WATCH / GROUND**.
- Turns the FLY steps into **windows** of 45 minutes or more with their tightest gust margin, lists them with length and margin, and when nothing is flyable names the least-bad hour and what holds it.
- Keeps everything it could not verify as a **READ**: airspace authorization, NOTAM/TFR, VLOS, people underneath, cloud clearance, a missing forecast field. Unknown never becomes a pass.
- **Puts those READs on the page as questions the pilot can answer in place** — Class G, nobody underneath, NOTAMs checked, clearance seen — and re-judges the same forecast the moment one is answered. A grounded hour is labelled *blocked*, never *cleared*.
- Reads a free-text brief with a **classifier trained in the page** (120 labelled briefs, ~130 ms) to propose the flight's purpose and a people cue — and refuses to apply it below 45% confidence.
- Writes the pilot brief deterministically, with an optional free language-model rewrite that is **discarded if it upgrades a stop** or invents a number.
- Encodes the whole mission in the URL (**Share link**), copies the brief, and prints a field sheet without the form.
- Works from a keyboard and in greyscale: the timeline is 193 real buttons behind one Tab stop with arrow-key navigation, verdicts carry colour *and* pattern, and the verdict is announced in an `aria-live` region.

## How it maps to the judging criteria

The hackathon page lists the criteria twice — a five-part breakdown (25/25/20/15/15) in the body and a four-part 100-point list under "Judging Criteria". This maps the four-part one and folds the AI-integration points into it.

| Criterion (points) | What is there |
| --- | --- |
| Innovation & Creativity (30) | The unit of the answer is a *window at 15-minute resolution*, not a day or an hour, and every answer carries its clause. The desk's central rule — an unverified field can never produce FLY — is the opposite of how weather apps behave, and the open-checks card turns that refusal into a two-tap conversation instead of a dead end. |
| Technical Execution & Complexity (30) | Interpolation to the quarter hour; NOAA solar position with a bisection twilight search; a rule engine where each finding carries clause + number; retries, jitter, a circuit breaker, a ten-minute cache and a labelled offline capture; a logistic regression trained in the tab; a verdict lock that discards model prose contradicting the rules; **77 checks** against the real page in Chromium plus `tools/audit.py` for contrast, keyboard, dialog, print and layout. |
| Design & User Experience (20) | One screen: three words, the evidence under them, the checks that stand between the pilot and FLY. Colour + pattern verdicts, one Tab stop on the timeline, mobile keeps a 16 px cell and scrolls instead of shrinking to 2 px targets, share/copy/print, AA contrast on ten text pairs, no horizontal scroll at 360–1440 px. |
| Presentation & Impact (20) | Deployed, free, no account or key. The demo video records the live site. The README publishes the classifier's cross-validated numbers and the limits of the data, and every claim above is reproducible with one command. |

## Tested, not asserted

`python3 tests/test_flywindow.py` → **77 checks, all passing**, including:

- sunrise 07:2x and sunset 17:0x KST for Gumi on 2026-12-13 from the solar solver;
- 150 m AGL breaches the 400 ft ceiling, 3 km visibility breaches 3 SM, a gust above the manual limit blocks, a thin margin cautions;
- a missing visibility is READ and the hour is WATCH, not FLY;
- night without anti-collision lights blocks; night with lights is a caution;
- people underneath without a category grounds the flight; unverified airspace cannot be FLY;
- 160 m breaches the Korean 150 m limit;
- a 0.06 mm trace at 4% is a CAUTION and 0.6 mm blocks, each saying which number it used;
- the pilot's own cloud-clearance answer converts the READ into a PASS, and without it the hour stays a READ;
- a window's end is the end of its last quarter-hour; a 30-minute green run is not a window; the least-bad stretch is a full hour;
- the checks card turns WATCH into FLY when answered, and never says "cleared" over a grounded hour;
- the timeline is 193 buttons behind one Tab stop, arrow keys move and select, WATCH/GROUND carry a pattern;
- the method sheet is a dialog, Escape closes it and focus returns;
- AA contrast on ten text/background pairs; no horizontal scroll at 360/390/768/1024/1440;
- the print sheet keeps the verdict and brief and drops the form;
- a shared link reopens the same verdict and the same answers from a fresh page;
- the device position can be used when the browser allows it.

`python3 tools/audit.py` prints the measurements behind the accessibility claims (contrast ratios, focusable segments, dialog behaviour, first-verdict time, scroll width at five widths). `quality/R0-R3-self-review.md` records the five-perspective scoring before and after each round, with the deductions that remain.

## Honest limits

Surface wind only (no wind aloft), cloud clearance only as "not established" unless the pilot declares it, no live airspace or NOTAM feed (by design: the desk will not claim what it cannot read), Korean pack is a demonstration summary, and it decides about one flight, not a fleet. All stated in the README and in the UI's "How it decides" sheet.

## Built with

Vanilla JavaScript, HTML and CSS — no framework, no build step, no server. Open-Meteo forecast + geocoding APIs, the browser's geolocation, NOAA solar-position algorithm, 14 CFR Part 107 (eCFR text), a logistic regression implemented in `src/ml.js`, a free OpenAI-compatible endpoint used only for prose. Playwright, edge-tts and ffmpeg were used for the screenshots and the demo video.

## Submission record

- Submitted to SLAY HACKS 2026 on Devpost: **2026-12-13 18:48 KST** (deadline 2026-12-26 07:00 KST per the Devpost countdown; the edit page states "deadline: December 25, 2026 17:00PM EST")
- Project page: https://devpost.com/software/flywindow (#1347703) — 5/5 steps, video demo https://youtu.be/5IG1HosVSlU embedded
- Confirmation screenshot: `contest-board/projects/flywindow-2026/submission-confirmation.png`
- **Revised and resubmitted 2026-12-15**: source pushed to `main`, GitHub Pages rebuilt, Devpost description and gallery replaced (9 images), ZIP replaced. Self-review and audit: `quality/`.
