#!/usr/bin/env python3
"""Capture the screenshots used in the Devpost gallery and the README.

    python3 tools/shots.py                 # site served from http://127.0.0.1:8811

Each shot is a real run against the live forecast: the declarations are toggled
the way a pilot would — and one of them is answered from the open-checks card
itself, which is the point of that card.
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


def answer_open_checks(pg):
    """Answer what a pilot can answer, using the buttons and selects on the checks card."""
    for _ in range(8):
        sel = pg.query_selector(".checks select")
        if sel:
            opts = [o.get_attribute("value") for o in sel.query_selector_all("option")]
            sel.select_option("no" if "no" in opts else opts[-1])
            pg.wait_for_timeout(260)
            continue
        btn = pg.query_selector(".checks button")
        if btn:
            btn.click()
            pg.wait_for_timeout(260)
            continue
        break
    pg.wait_for_timeout(500)


def main():
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1600, "height": 1120}, device_scale_factor=2)
        pg.goto(URL)
        pg.wait_for_timeout(4200)

        # 1. The honest first answer: the desk is waiting on the pilot, and says what for.
        pg.screenshot(path=str(OUT / "01-open-checks.png"))

        # 2. The pilot answers those checks — on the card, not in a hidden form.
        answer_open_checks(pg)
        pg.screenshot(path=str(OUT / "02-cleared-window.png"))

        # 3. A single quarter-hour, with its evidence.
        seg = pg.query_selector_all(".band .seg")
        if seg:
            seg[min(len(seg) - 1, int(len(seg) * 0.62))].click()
            pg.wait_for_timeout(400)
            pg.screenshot(path=str(OUT / "03-evidence-hour.png"))

        # 4. A hard limit broken: people under the route.
        pg.select_option("#people", "yes")
        pg.wait_for_timeout(500)
        pg.screenshot(path=str(OUT / "04-ground-people.png"))
        pg.select_option("#people", "no")
        pg.wait_for_timeout(300)

        # 5. The on-device model reading a Korean brief.
        pg.fill("#brief", "하천 제방 균열 확인, 왕복 3km, 사람 많은 둔치 위는 피해서 오전에")
        pg.click("#btnML")
        pg.wait_for_timeout(1600)
        pg.screenshot(path=str(OUT / "05-on-device-model.png"))

        # 6. The Korean rule pack.
        pg.select_option("#ruleset", "kr")
        pg.wait_for_timeout(700)
        pg.screenshot(path=str(OUT / "06-korean-pack.png"))

        # 7. The method sheet: what the desk is allowed to claim.
        pg.select_option("#ruleset", "faa107")
        pg.click("#btnMethod")
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / "07-how-it-decides.png"))
        pg.keyboard.press("Escape")

        # 8. A phone: the verdict first, the form after it.
        phone = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=3)
        phone.goto(URL)
        phone.wait_for_timeout(4000)
        answer_open_checks(phone)
        phone.wait_for_timeout(600)
        phone.evaluate("() => window.scrollTo(0, 0)")
        phone.wait_for_timeout(250)
        phone.screenshot(path=str(OUT / "08-phone.png"))

        b.close()
    print("wrote", sorted(x.name for x in OUT.glob("*.png")))


if __name__ == "__main__":
    main()
