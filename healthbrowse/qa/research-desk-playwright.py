"""Check the staging-derived research desk with the existing offline Browser fixture."""
import argparse
import importlib
import os

from playwright.sync_api import expect, sync_playwright

qa = importlib.import_module("general-playwright")


def check_layout(browser, service, width):
    context = browser.new_context(viewport={"width": width, "height": 900},
                                  reduced_motion="reduce", service_workers="block")
    try:
        qa.wire_context(context, service, "flash", [])
        page = context.new_page()
        page.goto(qa.ORIGIN)
        expect(page.locator("#notice")).to_contain_text("Ready.")
        if page.locator("#welcome").is_visible():
            page.locator("#consent").check()
            page.locator("#enterDesk").click()

        for theme in ("light", "dark"):
            toggle = page.get_by_role("button", name=theme.capitalize(), exact=True)
            menu = page.get_by_role("button", name="Menu", exact=True)
            if not toggle.is_visible():
                menu.click()
            toggle.click()
            if menu.is_visible() and menu.get_attribute("aria-expanded") == "true":
                menu.click()
            expect(page.locator("html")).to_have_attribute("data-theme", theme)
            image = page.locator(".desk-hero img")
            expect(image).to_be_in_viewport()
            image.evaluate("img => img.decode()")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

        if page.locator("#railBuddy").is_visible():
            page.locator("#railLibrary").click()
            expect(page.locator("#readingLibrary")).to_be_focused()
            assert page.locator(".research-resource-guide").evaluate("guide => guide.open")
            page.locator("#railBuddy").click()
            expect(page.locator("#buddyDialog")).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.locator("#railBuddy")).to_be_focused()

        page.get_by_role("button", name="Understanding a condition What is type 2 diabetes?").click()
        expect(page.locator("#query")).to_have_value("")
        heading = page.locator("#card .cardhead")
        articles = page.locator("#card .suggested-articles")
        expect(heading).to_contain_text("diabetes", ignore_case=True)
        expect(articles).to_be_visible()
        page.wait_for_function("""() => {
            const answer = document.querySelector('#card .cardhead')?.getBoundingClientRect();
            const links = document.querySelector('#card .suggested-articles')?.getBoundingClientRect();
            if (!answer?.width || !links?.width) return false;
            return matchMedia('(min-width: 78rem)').matches
                ? links.left >= answer.right - 1
                : links.top >= answer.bottom - 1;
        }""")
    finally:
        context.close()


if __name__ == "__main__":
    with qa.gateway(argparse.Namespace(live=False, max_calls=0)) as service, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
        for width in (1440, 768, 390, 320):
            check_layout(browser, service, width)
            print(f"Passed at {width}px in light and dark themes")
        browser.close()
