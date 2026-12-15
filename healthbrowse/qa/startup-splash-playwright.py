"""Offline browser regression for the branded startup and authentication handoff.

Run after npm run build:
python qa/startup-splash-playwright.py [--chromium /path/to/chromium]
"""
import argparse
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[1] / "dist"
ORIGIN = "http://127.0.0.1:8037"
SESSION_JS = """export function createClient(){return {auth:{
 getSession:()=>new Promise(resolve=>{window.__fixtureReleaseAuth=()=>resolve({data:{session:null},error:null})}),
 onAuthStateChange(){}}}}"""


def wire(context, failed=False):
    def handle(route):
        url = urlsplit(route.request.url)
        if url.scheme + "://" + url.netloc != ORIGIN:
            route.abort()
        elif url.path == "/api/config":
            route.fulfill(status=503, json={}) if failed else route.fulfill(json={
                "supabaseUrl": "https://fixture.example.test",
                "supabaseAnonKey": "fixture-only",
            })
        elif url.path == "/supabase-client.js":
            route.fulfill(content_type="text/javascript", body=SESSION_JS)
        elif url.path.startswith("/api/"):
            route.fulfill(json={})
        else:
            asset = (DIST / (url.path.lstrip("/") or "index.html")).resolve()
            if asset.is_relative_to(DIST) and asset.is_file():
                route.fulfill(path=str(asset), content_type=mimetypes.guess_type(asset.name)[0] or "application/octet-stream")
            else:
                route.fulfill(status=404, body="Missing fixture asset")
    context.route("**/*", handle)


def expect_splash(page, selector):
    splash = page.locator(selector)
    expect(splash).to_be_visible()
    expect(splash.locator(".startup-wordmark")).to_have_text("HealthBrowse AI")
    logo = splash.locator(".startup-mark")
    expect(logo).to_be_visible()
    logo.evaluate("img => img.decode()")
    assert splash.evaluate("""el => {
        const r = el.getBoundingClientRect(), m = el.querySelector('.startup-mark').getBoundingClientRect();
        return r.left === 0 && r.top === 0 &&
            Math.abs(r.width - innerWidth) < 2 && Math.abs(r.height - innerHeight) < 2 &&
            Math.abs(m.left + m.width / 2 - innerWidth / 2) < 2 &&
            m.top > 0 && m.bottom < innerHeight &&
            document.documentElement.scrollWidth <= innerWidth;
    }""")
    if splash.locator(".startup-loader span").count():
        assert splash.locator(".startup-loader span").first.evaluate(
            "el => getComputedStyle(el).animationName === 'none'")


def release_auth(page):
    page.wait_for_function("typeof window.__fixtureReleaseAuth === 'function'")
    page.evaluate("window.__fixtureReleaseAuth()")


def check_flow(browser, width, theme, screenshots=None):
    context = browser.new_context(viewport={"width": width, "height": 780 if width < 768 else 900},
                                  color_scheme=theme, reduced_motion="reduce", service_workers="block")
    try:
        wire(context)
        page = context.new_page()
        page.goto(ORIGIN, wait_until="domcontentloaded")
        expect_splash(page, "#deskSessionStatus")
        expect(page.locator("#workspaceRail")).to_be_hidden()
        expect(page.locator("#main")).to_be_hidden()
        if screenshots:
            page.screenshot(path=str(screenshots / f"startup-{width}-{theme}.png"))
        release_auth(page)
        page.wait_for_url("**/account.html")
        expect_splash(page, "#accountLoading")
        expect(page.locator("#pageTitle")).to_be_hidden()
        expect(page.locator("#authPanel")).to_be_hidden()
        release_auth(page)
        expect(page.locator("#pageTitle")).to_have_text("Sign in", timeout=10000)
        expect(page.locator("#accountLoading")).to_be_hidden()
        expect(page.locator("#authPanel")).to_be_visible()
        expect(page.locator("#signupLink")).to_be_visible()
        expect(page.locator("#settingsShell")).to_be_hidden()
        if screenshots:
            page.screenshot(path=str(screenshots / f"signin-{width}-{theme}.png"))
        page.locator("#signupLink").click()
        page.wait_for_url("**/account.html?view=signup")
        expect_splash(page, "#accountLoading")
        release_auth(page)
        expect(page.locator("#pageTitle")).to_have_text("Create an account")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    finally:
        context.close()


def check_error(browser):
    context = browser.new_context(viewport={"width": 360, "height": 640}, reduced_motion="reduce")
    try:
        wire(context, failed=True)
        page = context.new_page()
        page.goto(ORIGIN, wait_until="domcontentloaded")
        expect(page.locator("#deskSessionRetry")).to_be_visible()
        expect_splash(page, "#deskSessionStatus")
        expect(page.locator("#deskSessionPlaceholder")).to_be_hidden()
        page.goto(ORIGIN + "/account.html")
        expect(page.locator("#authRetry")).to_be_visible()
        expect_splash(page, "#accountStartupNotice")
        expect(page.locator("#authReload")).to_be_visible()
        expect(page.locator("#settingsShell")).to_be_hidden()
    finally:
        context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium)
        try:
            for width in (360, 1440):
                for theme in ("light", "dark"):
                    check_flow(browser, width, theme, args.screenshots)
                    print(f"PASS {width}px {theme}: logo → sign in → sign up")
            check_error(browser)
            print("PASS startup errors: branded Retry and Reload")
        finally:
            browser.close()
