"""Browser E2E (optional). Install: pip install playwright && playwright install chromium"""
import os
import subprocess
import sys
import time

import pytest

pytest.importorskip("playwright")
from playwright.sync_api import sync_playwright


BASE = os.getenv("KHUSM_TEST_URL", "http://127.0.0.1:8000")


@pytest.fixture(scope="module")
def server_url():
    return BASE


def test_homepage_loads_3d_canvas(server_url):
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.goto(server_url, wait_until="networkidle", timeout=60_000)
        assert page.locator("#army3dStage canvas").count() == 1
        demo = page.locator("#demoModePill")
        if demo.count():
            assert "DEMO" in (demo.inner_text() or "").upper()
        browser.close()


if __name__ == "__main__":
    subprocess.check_call([sys.executable, "-m", "pytest", __file__, "-q"])