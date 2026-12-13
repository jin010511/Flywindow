#!/usr/bin/env python3
"""Capture the screenshots used in the Devpost gallery and the README.

    python3 tools/shots.py                 # site served from http://127.0.0.1:8811

Each shot is a real run: the declarations are toggled the way a pilot would,
and the numbers come from whatever the forecast API returned at capture time.
"""
import os
import sys
from pathlib import Path

syslibs = "/workspace/syslibs/usr/lib/x86_64-linux-gnu"
if Path(syslibs).exists():
    prev = os.environ.get("LD_LIBRARY_PATH") or ""
    os.environ["LD_LIBRARY_PATH"] = syslibs + (":" + prev if prev else "")
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "screens"
URL = os.environ.get("FLYWINDOW_URL", "http://127.0.0.1:8811/index.html")


def main():
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1600, "height": 1000}, device_scale_factor=2)
        pg.goto(URL)
        pg.wait_for_timeout(4000)

        # 1. The honest first answer: three checks are open, so nothing is cleared.
        pg.screenshot(path=str(OUT / "01-open-checks.png"))

        # 2. The pilot clears what only the pilot can clear.
        pg.check("#tfr")
        pg.select_option("#airspace", "no")
        pg.select_option("#people", "no")
        pg.wait_for_timeout(700)
        pg.screenshot(path=str(OUT / "02-cleared-window.png"))

        # 3. A single hour, with its evidence.
        seg = pg.query_selector_all(".band .seg")
        if seg:
            seg[min(len(seg) - 1, int(len(seg) * 0.62))].click()
            pg.wait_for_timeout(400)
            pg.screenshot(path=str(OUT / "03-evidence-hour.png"))

        # 4. A hard limit broken: people under the route.
        pg.select_option("#people", "yes")
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / "04-ground-people.png"))
        pg.select_option("#people", "no")

        # 5. The on-device model reading a Korean brief.
        pg.fill("#brief", "하천 제방 균열 확인, 왕복 3km, 사람 많은 둔치 위는 피해서 오전에")
        pg.click("#btnML")
        pg.wait_for_timeout(1500)
        pg.screenshot(path=str(OUT / "05-on-device-model.png"))

        # 6. The Korean rule pack.
        pg.select_option("#ruleset", "kr")
        pg.wait_for_timeout(700)
        pg.screenshot(path=str(OUT / "06-korean-pack.png"))

        b.close()
    print("wrote", sorted(x.name for x in OUT.glob("*.png")))


if __name__ == "__main__":
    main()
