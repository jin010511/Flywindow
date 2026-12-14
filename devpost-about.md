## Inspiration

I fly a drone in Gumi, Korea. Every morning the same four tabs: a weather app that gives me a wind arrow for a postcode, the airframe manual where the real wind limit is buried, a sunrise table, and the drone rules I am supposed to know by heart. None of them answers the only question I actually have — *is there a stretch today I can fly, and if not, which limit is it?*

A drone flight is a specific aircraft, at a specific altitude, at a specific minute, under a specific rule. FlyWindow answers at that resolution, or it says why it cannot.

## What it does

The next 48 hours are cut into 193 quarter-hour steps. Each gets its own interpolated wind, gust, temperature, precipitation probability and amount, visibility and cloud cover, plus its computed sun elevation, and is judged against a rule pack: twelve findings for FAA Part 107, each quoting its clause, and a second pack summarising Korea's 초경량비행장치 limits. Consecutive FLY steps of 45 minutes or more become windows with their tightest gust margin; they are listed with length and margin, and clicking one opens its first quarter-hour. When nothing clears, it names the least-bad hour and the rule that holds it.

The rule that shapes everything else: **an unknown is never a pass.** Airspace, NOTAM/TFR, visual line of sight, people underneath, cloud clearance — each is a declaration only the pilot can make. Unverified, the hour is WATCH with a finding that says what to check, and a missing forecast value is `VIS_UNKNOWN`, not "fine".

Then the part I added after living with it: **the desk asks the pilot, and answers back.** The "What is still open" card lists those checks with the one control that answers each — *Class G, none needed*, *Nobody underneath*, *I checked, none active*, *I can see the clearance*. Answer one and the same forecast is re-judged without a reload. An hour a hard limit has grounded is labelled **blocked**, so "cleared" can never sit on top of a broken limit.

## How it maps to the criteria

The page lists the criteria twice; this maps the 100-point list.

**Innovation & Creativity (30).** The unit of the answer is a window at 15-minute resolution, not a day or an hour, and every answer carries the clause behind it. Refusing to guess — and then turning the refusal into a two-tap question — is the opposite of how weather apps behave.

**Technical Execution & Complexity (30).** Vanilla JS, no framework, no build step, no server. Quarter-hour interpolation; NOAA solar position with a bisection twilight search; a rule engine where each finding carries clause and number; retries, jitter, a circuit breaker, a ten-minute cache and a labelled offline capture; a classifier trained in the tab; a verdict lock that throws away model prose contradicting the rules. **77 checks** run against the real page in Chromium, plus a measurement script for contrast, keyboard reach, dialog behaviour, print and layout.

**Design & User Experience (20).** One screen: three words, the evidence under them, the checks between you and FLY. The 48-hour bar is 193 real buttons behind one Tab stop, with verdicts carried by colour *and* pattern so they survive greyscale. On a phone the verdict comes first and the bar keeps a 16 px cell instead of shrinking to 2 px targets. Share link, copy, and a print sheet without the form.

**Presentation & Impact (20).** Deployed and free, no account or key. The demo video records the live site. The README publishes the classifier's cross-validated numbers and the limits of the data, and every claim is reproducible with one command.

## Check it in two minutes

1. Open https://jin010511.github.io/Flywindow/ — the first answer is **WATCH**, because four things are unknown, and the page names them.
2. Press the four controls in **What is still open**. The verdict becomes **FLY** with a window, its length and its gust margin, judged again on the same forecast.
3. Press any square in the bar: every finding for that quarter-hour appears with its clause and its number. Clicking a listed window jumps to its first quarter-hour.
4. Press **Share link** and open it in a new tab: the same mission and the same answers come back.

## How I built it

Plain HTML, CSS and JavaScript — a folder that runs from GitHub Pages. The forecast is Open-Meteo (no key, CORS): cached ten minutes, two retries with jitter, a per-host circuit breaker, and a real capture bundled so the page still runs offline and says so. The footer prints when the numbers were fetched and which hours they cover. Sun position is computed, not fetched: the NOAA algorithm in `src/solar.js`, so the daylight rule moves with latitude and season.

Two models, both bounded. A logistic regression is **trained in the browser tab** from 120 labelled briefs I wrote (English and Korean, five purposes) in about 130 ms; it proposes the flight's purpose and a people cue, refuses to apply below 45% confidence, and never fills the people field for you. A free language model can rewrite the brief, and its text is discarded if it upgrades a stop, contradicts a cleared window, or invents a number.

The timeline is 193 buttons with a roving tabindex — one Tab stop, arrow keys to walk it, Home/End to jump, an `aria-label` per quarter-hour carrying time, verdict and reason. The verdict goes out through an `aria-live` region. The method sheet is a real dialog: `role="dialog"`, `aria-modal`, focus in, Escape out.

## What changed after the first submission (15 December)

I kept using my own tool for two days and it kept telling on me.

- **A window's end was labelled with the start of its last quarter-hour.** A 60-minute stretch read as 45 and disagreed with the brief on the same screen. Fixed, with a check that computes the expected end independently.
- **"Precipitation likely (4%)".** The stop came from a 0.06 mm trace while the sentence quoted the probability. Findings now say which number they used: *Forecast rain 0.38 mm in this hour* or *Precipitation likely (55%)*; a trace is a caution, not a block.
- **Colour was the only channel** and the bar could not be reached from a keyboard. It is now 193 buttons behind one Tab stop, with patterns for WATCH and GROUND, AA contrast everywhere, and no horizontal page scroll at 360 px.
- **The dead end became a conversation.** The open-checks card, the window list and the share link came from watching someone use it: they could see *why not*, but not *what now*.
- **Checks went from 31 to 77**, including the accessibility and layout claims, so the README points at a check rather than a promise.

## Challenges

**Deciding what the desk is allowed to claim.** My first version returned FLY almost always, because every rule it could not check simply did not fire. It made a better demo and a worse tool. Turning silence into READ made the first screen worse on purpose.

**Cloud clearance from a cover percentage.** Part 107 wants 500 ft below and 2,000 ft horizontally from cloud. A percentage cannot show that, so above 50% cover the finding is "clearance not established" until the pilot says otherwise. Judges can press that; it is the point.

**Korean text in a tiny classifier.** Character bigrams were not enough, so whole words went in too. 5-fold cross-validation ended at 58% purpose accuracy (chance 20%) and 75% on the people cue — published in the README, which is why the UI treats the model as a proposal with an abstain threshold.

**Honest small print.** A cached forecast, a bundled capture and a live request look identical on screen unless you make them look different. The chip and the footer now say which one you are reading.

## Accomplishments

77 checks against the real page in Chromium: the solar solver against known sunrise and sunset for Gumi; every rule's block/watch boundary; a missing visibility staying READ; night without lights blocking while night with lights only cautions; 160 m breaking the Korean limit; the model's cross-validation floors; the verdict lock rejecting a sentence that upgrades a GROUND hour; a window's end being the end of its last quarter-hour; a 30-minute green run never being sold as a window; 0.06 mm of rain being a caution while 0.6 mm blocks; the checks card turning WATCH into FLY and never saying "cleared" over a grounded hour; 193 buttons behind one Tab stop; patterned verdicts; the dialog's focus handling; AA contrast on ten text pairs; no horizontal scroll at 360–1440 px; the print sheet; and a shared link reopening the same verdict from a fresh page.

The other accomplishment is the shape of the answer. It is not a dashboard. It is three words and, under them, the clause and the number — and, when it cannot answer, the four things it needs from you.

## What I learned

Refusal is the feature: a tool that says "I don't know, here is what to check" is harder to build and far more useful than one that guesses. The second lesson came later — a refusal that cannot be acted on is only a wall. Turning each unknown into a control the pilot can answer, on the same screen, is what made it usable twice.

## What's next

Live airspace and NOTAM feeds, because those two READs matter most in practice; wind aloft instead of surface wind; a Korean-language interface; and more labelled briefs, so the abstain rate drops without being dressed up as accuracy.

*Everything above runs at https://jin010511.github.io/Flywindow/ — source and all 77 checks are in the repository: https://github.com/jin010511/Flywindow*
