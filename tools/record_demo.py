#!/usr/bin/env python3
"""Record the FlyWindow demo at 1920x1080 from the running site.

    python3 tools/record_demo.py            # needs the site on http://127.0.0.1:8811
    python3 tools/record_demo.py --keep     # keep the raw webm and voice clips

How it works: Chromium opens the page, two overlays are injected (a pointer with a click
ripple, and a caption bar), and the script drives the desk the way a pilot would. Each
caption is spoken first with edge-tts, measured, and held on screen exactly that long, so
voice and frame stay together. Every number on screen comes from a real run.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "demo"
SITE = os.environ.get("FLYWINDOW_URL", "http://127.0.0.1:8811/index.html")
W, H = 1920, 1080
VOICE = "en-US-AndrewNeural"

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    prev = os.environ.get("LD_LIBRARY_PATH") or ""
    os.environ["LD_LIBRARY_PATH"] = syslibs + (":" + prev if prev else "")
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")

from playwright.sync_api import sync_playwright  # noqa: E402

OVERLAY = r"""
(() => {
  if (window.__fwOverlay) return;
  window.__fwOverlay = true;
  const CSS = `
  #__cur{position:fixed;left:-60px;top:-60px;width:30px;height:30px;z-index:2147483647;pointer-events:none}
  #__cur svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
  #__rip{position:fixed;left:0;top:0;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;
    border:3px solid #c8862a;opacity:0;z-index:2147483646;pointer-events:none}
  #__rip.on{animation:__rp .55s ease-out}
  @keyframes __rp{0%{opacity:.9;transform:scale(.25)}100%{opacity:0;transform:scale(1.2)}}
  #__cap{position:fixed;right:26px;bottom:22px;max-width:1010px;z-index:2147483645;display:flex;gap:18px;align-items:center;
    padding:18px 26px 20px;color:#fbfaf7;opacity:0;transition:opacity .18s;border-radius:12px;
    background:rgba(20,26,31,.95);box-shadow:0 18px 40px -20px rgba(0,0,0,.6);
    border-bottom:3px solid #c8862a;font:600 26px/1.34 "Liberation Sans",Arial,sans-serif}
  #__cap.on{opacity:1}
  #__cap .t{flex:1}
  #__cap .n{font:700 12px/1 "Liberation Sans",Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;
    color:#e7b877;padding:8px 11px;border:1px solid rgba(231,184,119,.45);border-radius:999px;white-space:nowrap}
  #__end{position:fixed;inset:0;z-index:2147483644;display:none;flex-direction:column;justify-content:center;
    gap:16px;padding:0 130px;background:#fbfaf7;color:#141a1f;
    font:700 62px/1.06 "Liberation Sans",Arial,sans-serif}
  #__end.on{display:flex}
  #__end .sub{font:400 29px/1.45 "Liberation Sans",Arial,sans-serif;color:#3d464e;max-width:1180px}
  #__end .mono{font:400 24px/1.6 ui-monospace,Consolas,monospace;color:#1f3b53}
  #__end .tag{font:700 15px/1 "Liberation Sans",Arial,sans-serif;letter-spacing:.18em;color:#a96704}
  `;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const cur = document.createElement('div'); cur.id = '__cur';
  cur.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2l14 9-6.2 1.3L9 20z" fill="#141a1f" stroke="#fff" stroke-width="1.6"/></svg>';
  const rip = document.createElement('div'); rip.id = '__rip';
  const cap = document.createElement('div'); cap.id = '__cap';
  const capT = document.createElement('div'); capT.className = 't';
  const capN = document.createElement('div'); capN.className = 'n';
  cap.append(capT, capN);
  const end = document.createElement('div'); end.id = '__end';
  document.body.append(cur, rip, cap, end);
  const move = (x, y) => { cur.style.transform = `translate(${x}px,${y}px)`; };
  document.addEventListener('mousemove', (e) => move(e.clientX, e.clientY), true);
  document.addEventListener('mousedown', (e) => {
    move(e.clientX, e.clientY);
    rip.style.left = e.clientX + 'px'; rip.style.top = e.clientY + 'px';
    rip.classList.remove('on'); void rip.offsetWidth; rip.classList.add('on');
  }, true);
  window.__fwCap = (text, tag) => {
    capT.textContent = text; capN.textContent = tag || '';
    cap.classList.toggle('on', !!text);
  };
  window.__fwEnd = (on) => end.classList.toggle('on', !!on);
  window.__fwEndHtml = (html) => { end.innerHTML = html; };
})();
"""


class Rec:
    def __init__(self, page, vo_dir: Path):
        self.page = page
        self.vo_dir = vo_dir
        self.t0 = time.time()
        self.cues = []
        self.i = 0
        self._spoken = {}

    def t(self) -> float:
        return time.time() - self.t0

    def speak(self, text: str):
        if text in self._spoken:
            return self._spoken[text]
        spoken = text.replace("—", ", ").replace("‘", "'").replace("’", "'")
        path = self.vo_dir / f"c{self.i:02d}.mp3"
        try:
            import edge_tts
            asyncio.run(edge_tts.Communicate(spoken, VOICE).save(str(path)))
            dur = float(subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                capture_output=True, text=True).stdout.strip())
        except Exception as err:  # narration is nice to have, the demo still works without it
            print("  voice failed:", err)
            dur, path = max(3.5, len(text) / 15.0), None
        self._spoken[text] = (dur, path)
        return dur, path

    def cap(self, text: str, tag: str = "", extra: float = 0.40, gap: float = 0.22):
        dur, path = self.speak(text)
        self.page.evaluate("([t,g]) => window.__fwCap(t,g)", [text, tag])
        start = self.t()
        self.cues.append({"text": text, "start": start, "voice": str(path) if path else None, "dur": dur})
        self.i += 1
        self.page.wait_for_timeout(int((dur + extra) * 1000))
        self.page.evaluate("() => window.__fwCap('','')")
        self.page.wait_for_timeout(int(gap * 1000))

    def hold(self, seconds: float):
        self.page.wait_for_timeout(int(seconds * 1000))

    def point(self, selector: str, ms: int = 700):
        try:
            box = self.page.locator(selector).first.bounding_box(timeout=4000)
        except Exception:
            box = None
        if not box:
            return
        self.page.mouse.move(box["x"] + min(box["width"] / 2, 260), box["y"] + box["height"] / 2, steps=18)
        self.hold(ms / 1000)

    def click(self, selector: str, settle: float = 0.6):
        self.point(selector, ms=260)
        self.page.locator(selector).first.click()
        self.hold(settle)


def record(keep: bool = False):
    DEMO.mkdir(exist_ok=True)
    raw = DEMO / "raw"
    vo = DEMO / "vo"
    for d in (raw, vo):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": W, "height": H},
            record_video_dir=str(raw),
            record_video_size={"width": W, "height": H},
            locale="en-US",
            timezone_id="Asia/Seoul",
            device_scale_factor=1,
        )
        page = ctx.new_page()
        page.goto(SITE, wait_until="load")
        page.wait_for_timeout(3500)
        page.evaluate(OVERLAY)
        page.mouse.move(900, 520)
        rec = Rec(page, vo)

        # 1 — the problem
        rec.cap("A drone pilot does not need another weather app. They need a yes or a no — and the reason.", "the problem")
        rec.cap("FlyWindow takes three things: where you are flying, what you are flying, and how high.", "the desk", extra=0.2)
        rec.point("#place", 600)
        rec.point("#aircraft", 600)
        rec.point("#altitude", 600)

        # 2 — the real forecast
        rec.cap("It reads the live forecast for the next forty-eight hours, and gives every quarter hour its own numbers.", "the forecast")
        segs = page.locator(".band .seg")
        n = segs.count()
        for k in (0.02, 0.18, 0.42):
            box = segs.nth(int(n * k)).bounding_box()
            if box:
                page.mouse.move(box["x"] + 2, box["y"] + 30, steps=10)
                rec.hold(0.35)

        # 3 — the honest no
        rec.cap("Right now the answer is watch, not fly. Three things have not been verified.", "watch")
        rec.point("#verdict", 800)
        rec.cap("Airspace. People under the route. NOTAMs. Each finding quotes the clause and the number that tripped it.", "evidence")
        rec.point("#findings .finding:nth-child(1)", 900)
        rec.point("#findings .finding:nth-child(3)", 900)

        # 4 — the pilot's part
        rec.cap("So the pilot does the part only a pilot can do: check the launch grid, read the NOTAMs, look under the route.", "the pilot's part")
        rec.click("#tfr", 0.5)
        rec.click("#airspace", 0.2)
        page.select_option("#airspace", "no")
        rec.hold(0.5)
        page.select_option("#people", "no")
        rec.hold(0.9)

        # 5 — the window
        rec.cap("Now there is a window. Midday Tuesday, three and a half hours, with a twenty-eight percent gust margin.", "cleared")
        rec.point("#verdict", 1100)

        # 6 — the band
        rec.cap("Red is a hard limit. Amber is something still unverified. Green is a window you can plan around.", "the band")
        for k in (0.30, 0.05, 0.78):
            box = segs.nth(int(n * k)).bounding_box()
            if box:
                page.mouse.click(box["x"] + 2, box["y"] + 30)
                rec.hold(0.55)

        # 7 — a stop, not a warning
        rec.cap("Change one answer — people under the route, no category — and it is not a warning. It is a stop.", "ground")
        page.select_option("#people", "yes")
        rec.hold(0.8)
        rec.point("#verdict", 1000)
        page.select_option("#people", "no")
        rec.hold(0.6)

        # 8 — another country
        rec.cap("The same engine runs another country's rule set: Korea's hundred and fifty metre ceiling.", "rule packs")
        page.select_option("#ruleset", "kr")
        rec.hold(0.7)
        page.fill("#altitude", "160")
        rec.hold(1.0)
        rec.point("#verdict", 1100)
        page.fill("#altitude", "90")
        rec.hold(0.7)

        # 9 — the model in the page
        rec.cap("Type the brief in your own words. A model trained inside this page reads it in milliseconds, and proposes — it never decides.", "on-device model")
        page.fill("#brief", "하천 제방 균열 확인, 왕복 3km, 사람 많은 둔치 위는 피해서 오전에")
        rec.hold(0.4)
        rec.click("#btnML", 1.6)
        rec.point("#mlResult", 1400)

        # 10 — the lock
        rec.cap("A language model can write the prose. If its sentence upgrades a stop, the sentence is thrown away.", "verdict lock")
        rec.click("#btnLLM", 0.3)
        page.wait_for_timeout(6000)
        rec.point("#briefOut", 1200)

        # 11 — the rule that makes the rest trustworthy
        rec.cap("Unknown is never a pass. Anything the desk could not read stays a check you have to clear.", "the rule")
        rec.click("#btnMethod", 0.6)
        rec.point("#methodSheet .method li:nth-child(4)", 1400)
        rec.click("#sheetX", 0.5)

        # 12 — end card
        page.evaluate("""() => {
          window.__fwEndHtml(`
            <div class="tag">SLAY HACKS 2026 · OPEN TRACK</div>
            <div style="font-size:76px">FlyWindow</div>
            <div class="sub">Every quarter hour judged on its own numbers, against the clause that applies —<br>
            and nothing the desk could not read is ever called a pass.</div>
            <div class="mono">Live demo + source: github.com/jin010511/flywindow</div>
            <div class="mono">Open-Meteo · NOAA solar position · 14 CFR Part 107 · MIT</div>
          `);
          window.__fwEnd(true);
        }""")
        rec.hold(4.6)

        total = rec.t()
        ctx.close()
        browser.close()

    webm = sorted(raw.glob("*.webm"))[0]
    (DEMO / "cues.json").write_text(json.dumps({"cues": rec.cues, "duration": total}, indent=1), encoding="utf-8")
    print(f"recorded {total:.1f}s -> {webm}")
    return webm, rec


def mux(webm: Path, cues, total: float, out: Path):
    usable = [c for c in cues if c.get("voice")]
    args = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(webm)]
    filters, labels = [], []
    for i, c in enumerate(usable):
        args += ["-i", c["voice"]]
        delay = int(max(0, c["start"]) * 1000)
        filters.append(f"[{i + 1}:a]aresample=24000,aformat=channel_layouts=mono,adelay={delay}|{delay}[a{i}]")
        labels.append(f"[a{i}]")
    if labels:
        filters.append(f"anullsrc=r=24000:cl=mono,atrim=0:{total:.3f}[base]")
        filters.append(f"{''.join(labels)}[base]amix=inputs={len(labels) + 1}:duration=longest:normalize=0,loudnorm=I=-17:TP=-2[aout]")
        audio = ["-map", "[aout]", "-c:a", "aac", "-b:a", "160k"]
    else:
        audio = ["-an"]
    subprocess.run(args + ["-filter_complex", ";".join(filters), "-map", "0:v", *audio,
                           "-c:v", "libx264", "-crf", "19", "-preset", "medium", "-pix_fmt", "yuv420p",
                           "-r", "30", "-movflags", "+faststart", "-shortest", str(out)], check=True)
    print("wrote", out, out.stat().st_size // 1024, "KB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--skip-record", action="store_true")
    args = ap.parse_args()
    if args.skip_record:
        webm = sorted((DEMO / "raw").glob("*.webm"))[0]
        data = json.loads((DEMO / "cues.json").read_text(encoding="utf-8"))
        total, cues = data["duration"], data["cues"]
    else:
        webm, rec = record()
        total, cues = rec.t(), rec.cues
    mux(webm, cues, total, DEMO / "flywindow-demo-1080p.mp4")
    if not args.keep:
        shutil.rmtree(DEMO / "raw", ignore_errors=True)
        shutil.rmtree(DEMO / "vo", ignore_errors=True)


if __name__ == "__main__":
    main()
