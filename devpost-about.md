## Inspiration

I fly a drone in Gumi, Korea. Every morning the same four tabs: a weather app that gives me a wind arrow for a postcode, the airframe manual where the real wind limit is buried, a sunrise table, and the drone rules I am supposed to know by heart. None of them answers the only question I actually have — *is there a stretch today I can fly, and if not, which limit is it?*

Weather apps are built to give a number for a city. A drone flight is a specific aircraft, at a specific altitude, at a specific minute, under a specific rule. FlyWindow exists to answer at that resolution.

## What it does

FlyWindow cuts the next 48 hours into 193 quarter-hour steps. Each step gets its own interpolated wind, gust, temperature, precipitation probability and amount, visibility and cloud cover, plus its computed sun elevation — and is judged against a rule pack: twelve findings for FAA Part 107, each quoting its clause, and a second pack summarising Korea's 초경량비행장치 limits. Consecutive FLY steps of 45 minutes or more become windows with their tightest gust margin; they are listed with their length and margin, and clicking one opens its first quarter-hour. When nothing clears, it names the least-bad hour and the rule that holds it.

The rule that shapes everything else: **an unknown is never a pass.** Airspace authorization, NOTAM/TFR, visual line of sight, people underneath, cloud clearance — each is a declaration only the pilot can make. Unverified, the hour becomes WATCH with a finding that says exactly what to check. A missing forecast field behaves the same way: no visibility in the data is `VIS_UNKNOWN`, not "fine".

Then the part I added after living with it: **the desk asks the pilot, and answers back.** The "What is still open" card lists those checks with the one control that answers each — *Class G — none needed*, *Nobody underneath*, *I checked, none active*, *I can see the clearance*. Answer one and the same forecast is re-judged without a reload. An hour a hard limit has grounded is labelled **blocked** and says so plainly, so "cleared" can never sit on top of a broken limit.

## How it maps to the judging criteria

| Criterion (points) | What is there |
| --- | --- |
| **Innovation & Creativity (30)** — original, fresh angle on a real problem | The unit of the answer is a *window at 15-minute resolution*, not a day or an hour, and each answer carries the clause that produced it. The central rule — an unverified field can never produce FLY — is the opposite of how weather apps behave, and the open-checks card turns that refusal into a two-tap conversation instead of a dead end. |
| **Technical Execution & Complexity (30)** — functional, well-structured, robust | Vanilla JS, no framework, no build step, no server. Interpolation to the quarter hour; NOAA solar position with a bisection twilight search; a rule engine where every finding carries clause + number; retries, jitter, a circuit breaker, a ten-minute cache and a labelled offline capture; a classifier trained in the tab; a verdict lock that throws away model prose which contradicts the rules. **77 automated checks** run against the real page in Chromium, plus a measurement script for contrast, keyboard reach, dialog behaviour, print and layout. |
| **Design & User Experience (20)** — intuitive, responsive, appealing, a seamless journey | One screen: three words, the evidence under them, and the checks that stand between you and FLY. The 48-hour bar is 193 real buttons behind one Tab stop, verdicts carried by colour *and* pattern (solid / striped / cross-hatched) so they survive greyscale. On a phone the verdict comes first, the bar keeps a 16 px cell and scrolls sideways instead of shrinking into 2 px targets. Share link, copy, and a print sheet that carries the verdict, findings and brief without the form. |
| **Presentation & Impact (20)** — clear demo, deployable, practical | It is deployed and free to use with no account or key, on a URL anyone can open. The demo video records the live site. The README publishes the classifier's cross-validated numbers, the limits of the data, and how to re-run every check. |

## What a judge can check in two minutes

1. Open <https://jin010511.github.io/Flywindow/>. The first answer is **WATCH** — because four things are unknown, and the page says which four.
2. Press the four buttons/selects in **What is still open**. The verdict becomes **FLY** with a window, its length and its gust margin — judged again on the same forecast.
3. Press any square in the bar. Every finding for that quarter-hour appears with its clause and its number. Clicking a listed window jumps to its first quarter-hour.
4. Press **Share link**, open it in a new tab: the same mission and the same answers come back.
5. On a phone: the verdict first, one bar you can scroll with a thumb, and the same evidence below.

## How I built it

Plain HTML, CSS and JavaScript. No framework, no build step, no server — it is a folder that runs from GitHub Pages.

The forecast comes from Open-Meteo (no key, CORS-enabled), cached for ten minutes, retried twice with jitter, behind a per-host circuit breaker, with a real capture bundled so the page still runs offline and says so. The footer prints when the numbers were fetched and which hours they cover, so a stale number can never pass for a fresh one. Sun position is computed, not fetched: the NOAA solar algorithm in `src/solar.js`, with a bisection search for sunrise, sunset and civil twilight at that coordinate, so the daylight rule moves with latitude and season.

Two models, both bounded. A multinomial logistic regression is **trained in the browser tab** from 120 labelled briefs I wrote (English and Korean, 5 purposes): about 130 ms for both heads, no weights downloaded and no request made to use it. It proposes the flight's purpose and flags a people cue; below 45% confidence it refuses to apply anything, and it never fills the people field for you. A free language-model endpoint can rewrite the pilot brief — and that text is checked against the verdict: if it upgrades a stop, contradicts a cleared window, or invents a number that is not in the findings, it is thrown away and the deterministic writer's paragraph stands.

The timeline is 193 `<button>`s with a roving tabindex: one Tab stop, arrow keys to walk it, Home/End to jump, and an `aria-label` per quarter-hour carrying the time, the verdict and the reason. The verdict is announced through an `aria-live` region. The method sheet is a real dialog with `role="dialog"`, `aria-modal`, focus moved in and returned on Escape.

## What changed after the first submission (2026-12-15 revision)

I kept using my own tool for two days and it kept telling on me. This revision is the list of things it got wrong or made hard:

- **A window's end was labelled with the start of its last quarter-hour.** A 60-minute stretch read as 45, and disagreed with the brief on the same screen. Fixed, with a check that computes the expected end independently.
- **"Precipitation likely (4%)".** The stop was coming from a 0.06 mm trace while the sentence quoted the probability. Now the finding says which number it used: *Forecast rain 0.38 mm in this hour* or *Precipitation likely (55%)*, and a trace is a caution, not a block.
- **Colour was the only channel**, and the bar could not be reached from a keyboard at all. It is now 193 buttons behind one Tab stop, with patterns for WATCH and GROUND, AA contrast everywhere, and no horizontal page scroll at 360 px.
- **The dead ends became a conversation.** The open-checks card, the window list, and the share link all came from watching someone else use it: they could see *why not*, but not *what now*.
- **Tests went from 31 to 77**, including the accessibility and layout claims above, so the README can point at a check rather than a promise.

## Challenges

**Deciding what the desk is allowed to claim.** My first version returned FLY almost always, because every rule it could not check simply did not fire. It made a much better demo and a worse tool. Turning silence into READ made the first screen worse on purpose — the page now opens on WATCH and has to be told things only a pilot knows.

**Cloud clearance from a cover percentage.** Part 107 wants 500 ft below and 2,000 ft horizontally from cloud. A percentage cannot show that, so above 50% cover the finding is "clearance not established" until the pilot says they can see it. Judges of this hackathon can press that; it is the point.

**Korean text in a tiny classifier.** Character bigrams were not enough, so whole words went in too. 5-fold cross-validation ended at 58% purpose accuracy (chance is 20%) and 75% on the people cue. Those numbers are in the README, not hidden — which is why the UI treats the model as a proposal with an abstain threshold instead of an oracle.

**Being honest in the small print.** A cached forecast, a bundled capture and a live request all look identical on screen unless you make them look different. The chip and the footer now say which one you are reading, and the sample capture is labelled as one even when the network is the reason.

**Voice and captions in the demo.** The demo video is recorded from the live site by Playwright, with captions measured against synthesised speech so the frame and the sentence stay together; the first take had 13 caption timings and no audio at all, because a TTS call inside Playwright's event loop silently failed. Running it in a subprocess fixed that. (The video shows the interface as it was on 13 December; the 15 December revision added the open-checks card and the window list described above.)

## Accomplishments

77 checks run against the real page in Chromium (`tests/test_flywindow.py`): the solar solver against known sunrise/sunset for Gumi; every rule's block/watch boundary; a missing visibility staying READ; night without lights blocking while night with lights only cautions; 160 m breaking the Korean limit; the model's cross-validation floors; the verdict lock rejecting a sentence that upgrades a GROUND hour and one that contradicts a cleared window; a window's end being the end of its last quarter-hour; a 30-minute green run never being sold as a window; 0.06 mm of rain being a caution while 0.6 mm blocks; the checks card turning a WATCH into a FLY when the pilot answers it and never saying "cleared" over a grounded hour; 193 buttons behind one Tab stop; patterned verdicts; the dialog's focus handling; AA contrast on ten text/background pairs; no horizontal scroll at 360, 390, 768, 1024 and 1440 px; the print sheet; and a shared link reopening the same verdict from a fresh page.

The other accomplishment is the shape of the answer. It is not a dashboard. It is three words and, under them, the clause and the number — and, when it cannot answer, the four things it needs from you.

## What I learned

Refusal is the feature. A tool that says "I don't know, here is what to check" is harder to build and far more useful than one that guesses — and it is harder to demo, because the honest first screen says no. The second lesson came later: a refusal that cannot be acted on is only a wall. Turning each unknown into a control the pilot can answer, inside the same screen, is what made people use it twice.

## What's next

Live airspace and NOTAM feeds, because those two READs are the ones that matter most in practice; wind aloft instead of surface wind; a Korean-language interface for the Korean pack; and more labelled briefs, so the classifier's abstain rate drops without being dressed up as accuracy.

*Everything above runs at <https://jin010511.github.io/Flywindow/> — no account, no key. Source, the 120 briefs and all 77 checks are in the repository: <https://github.com/jin010511/Flywindow>.*
