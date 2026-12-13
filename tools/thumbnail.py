#!/usr/bin/env python3
"""Render the 3:2 Devpost thumbnail (1500x1000) from HTML, in the app's own colours."""
import os
from pathlib import Path

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    prev = os.environ.get("LD_LIBRARY_PATH") or ""
    os.environ["LD_LIBRARY_PATH"] = syslibs + (":" + prev if prev else "")
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "screens" / "thumbnail-3x2.png"

HTML = """<!doctype html><html><head><meta charset="utf-8"><style>
* { margin:0; padding:0; box-sizing:border-box }
body { width:1500px; height:1000px; background:#fbfaf7; color:#141a1f;
  font-family: "Inter", -apple-system, "Segoe UI", Arial, "Noto Sans KR", sans-serif;
  background-image: radial-gradient(900px 420px at 92% -12%, #eef1ea 0%, rgba(238,241,234,0) 62%); }
.wrap { padding:74px 78px; height:100%; display:flex; flex-direction:column; justify-content:space-between }
.top { display:flex; align-items:center; gap:18px }
.mark { width:64px; height:64px; border-radius:15px; background:#141a1f; display:flex; align-items:center; justify-content:center }
h1 { font-size:44px; letter-spacing:-.02em }
h1 span { color:#74776f; font-weight:500; font-size:22px; display:block; margin-top:6px; letter-spacing:0 }
.head { font-size:66px; line-height:1.06; letter-spacing:-.03em; max-width:1180px; margin-top:26px }
.head b { color:#0f7a5a }
.band { display:flex; gap:0; height:104px; border-radius:10px; overflow:hidden; margin-top:30px }
.seg { flex:1 }
.fly { background:#0f7a5a } .watch { background:#a96704 } .ground { background:#ab2a1c } .read { background:#eef0f4 }
.legend { display:flex; gap:22px; margin-top:16px; font-size:20px; color:#3d464e }
.stats { display:flex; gap:20px; margin-top:44px }
.stat { flex:1; border:1px solid #e0ddd3; border-radius:14px; padding:20px 22px; background:#fff }
.stat b { display:block; font-size:38px; letter-spacing:-.02em; margin-bottom:4px }
.stat span { font-size:18px; color:#74776f }
.stat.g b { color:#0f7a5a } .stat.a b { color:#a96704 } .stat.r b { color:#ab2a1c }
.dot { display:inline-block; width:12px; height:12px; border-radius:3px; margin-right:8px }
.foot { display:flex; justify-content:space-between; align-items:flex-end; font-size:21px; color:#3d464e }
.tag { font-size:15px; letter-spacing:.16em; text-transform:uppercase; color:#a96704; font-weight:700; margin-bottom:10px }
.mono { font-family: ui-monospace, Consolas, monospace; font-size:19px; color:#1f3b53 }
.chip { background:#e3f2ec; color:#0f7a5a; border:1px solid #b9dbcd; padding:10px 18px; border-radius:999px; font-weight:700; font-size:22px }
</style></head><body><div class="wrap">
  <div>
    <div class="top">
      <div class="mark"><svg width="40" height="40" viewBox="0 0 32 32"><path d="M8 21.5 16 9l8 12.5" stroke="#fbfaf7" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16" cy="23.5" r="2.2" fill="#f0a63a"/></svg></div>
      <h1>FlyWindow<span>the next hour your drone can actually fly</span></h1>
    </div>
    <div class="head">Every quarter hour of the next 48 hours, judged against the <b>clause that says no</b>.</div>
    <div class="band">
      <div class="seg ground" style="flex:9"></div><div class="seg watch" style="flex:13"></div>
      <div class="seg read" style="flex:2"></div><div class="seg ground" style="flex:1"></div>
      <div class="seg watch" style="flex:9"></div><div class="seg fly" style="flex:14"></div>
      <div class="seg watch" style="flex:3"></div><div class="seg fly" style="flex:6"></div>
      <div class="seg ground" style="flex:2"></div>
    </div>
    <div class="legend">
      <span><i class="dot" style="background:#0f7a5a"></i>fly</span>
      <span><i class="dot" style="background:#a96704"></i>watch — something unverified</span>
      <span><i class="dot" style="background:#ab2a1c"></i>ground — a hard limit</span>
    </div>
    <div class="stats">
      <div class="stat g"><b>3h 30m</b><span>the first window it can clear, with a 28% gust margin</span></div>
      <div class="stat a"><b>12</b><span>Part 107 findings, each quoting its clause and its number</span></div>
      <div class="stat r"><b>0</b><span>unverified fields ever counted as a pass</span></div>
    </div>
  </div>
  <div class="foot">
    <div>
      <div class="tag">SLAY HACKS 2026</div>
      <div class="mono">193 quarter-hours · Part 107 · Open-Meteo · NOAA sun</div>
    </div>
    <div class="chip">unknown is never a pass</div>
  </div>
</div></body></html>"""


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1500, "height": 1000}, device_scale_factor=1)
        pg.set_content(HTML, wait_until="load")
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT))
        b.close()
    print("wrote", OUT, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
