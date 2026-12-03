"""Exercise the responsive research workspace with the offline Browser and Buddy fixture."""
import argparse
import importlib
import os

from playwright.sync_api import expect, sync_playwright

qa = importlib.import_module("general-playwright")
AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]


def scan(page):
    violations = page.evaluate("""async tags => (await axe.run(document, {
        runOnly: {type: 'tag', values: tags}
    })).violations.map(rule => [rule.id, rule.nodes.map(node => node.target)])""", AXE_TAGS)
    assert not violations, violations


def enter_desk(page):
    page.goto(qa.ORIGIN)
    expect(page.locator("#notice")).to_contain_text("Ready.", timeout=15000)
    if page.locator("#welcome").is_visible():
        page.locator("#consent").check()
        page.locator("#enterDesk").click()


def check_layout(browser, service, width):
    mobile = width < 768
    context = browser.new_context(viewport={"width": width, "height": 780 if mobile else 900},
                                  reduced_motion="reduce", service_workers="block")
    errors = []
    try:
        qa.wire_context(context, service, "flash", [])
        context.route("**/api/me/desk-agreement", lambda route: route.fulfill(json={"accepted": True}))
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        enter_desk(page)
        expect(page.locator("#card")).to_be_hidden()
        expect(page.get_by_role("link", name="Chat history", exact=True)).to_have_count(1)
        if mobile:
            expect(page.locator(".mobile-brand")).to_have_text("HealthBrowse AI")
            expect(page.locator(".mobile-brand img")).to_be_visible()
            nav = page.locator("#workspaceNav > :visible")
            expect(nav).to_have_count(4)
            assert nav.evaluate_all("items => items.every(el => el.getBoundingClientRect().height >= 48)")
            assert page.locator(".starter-row").evaluate("el => el.scrollWidth > el.clientWidth")
        else:
            toggle = page.get_by_role("button", name="Collapse sidebar")
            toggle.click()
            expect(page.get_by_role("button", name="Expand sidebar")).to_be_visible()
            enter_desk(page)
            page.get_by_role("button", name="Expand sidebar").click()

        page.add_script_tag(path=str(qa.APP / "node_modules/axe-core/axe.min.js"))
        for theme in ("light", "dark"):
            page.get_by_role("button", name=theme.capitalize(), exact=True).click()
            expect(page.locator("html")).to_have_attribute("data-theme", theme)
            page.locator(".hero-art img").evaluate("img => img.decode()")
            if mobile:
                assert page.locator(".hero-art img").evaluate("img => {\n                    const r=img.getBoundingClientRect(), h=img.closest('.desk-hero').getBoundingClientRect();\n                    const intro=img.closest('.desk-hero').querySelector('.intro').getBoundingClientRect();\n                    return r.width>=48 && r.height>=48 && r.left>=intro.right && r.right<=h.right &&\n                        r.top>=h.top && r.bottom<=h.bottom;\n                }")
            page.evaluate("document.fonts.ready")
            assert page.evaluate("""() => document.fonts.check('16px Inter') &&
                document.fonts.check('40px "Instrument Serif"') &&
                document.documentElement.scrollWidth <= innerWidth""")
            expect(page.locator("#searchSubmit")).to_be_in_viewport()
            scan(page)

        account = page.locator("#deskAccount > summary")
        if mobile:
            account.click()
        model = page.locator("#browserModelMenu > summary")
        model.click()
        scan(page)
        picker = page.get_by_label("Browser model", exact=True)
        picker.select_option(service.info["models"]["flash"])
        selected = picker.locator("option:checked").inner_text()
        expect(page.locator("#modelChoice")).to_have_text(selected)
        page.keyboard.press("Escape")
        expect(model).to_be_focused()
        page.locator("#deskHelp > summary").click()
        expect(page.get_by_role("link", name="Help center")).to_be_visible()
        page.keyboard.press("Escape")
        if mobile:
            page.keyboard.press("Escape")
            expect(account).to_be_focused()

        page.get_by_role("radio", name="Clinicians").check()
        expect(page.locator("#roleHint")).not_to_contain_text("A clear explanation")
        page.get_by_role("radio", name="General", exact=True).check()
        page.keyboard.press("Control+k")
        expect(page.locator("#query")).to_be_focused()
        page.locator("#railLibrary").click()
        expect(page.locator("#readingLibrary")).to_be_focused()
        expect(page.locator("#railLibrary")).to_have_attribute("aria-current", "location")
        page.locator("#deskResearch").click()
        launcher = page.locator("#buddyLauncher")
        launcher.click()
        expect(page.locator("#buddyDialog")).to_be_visible()
        scan(page)
        page.keyboard.press("Escape")
        expect(launcher).to_be_focused()

        page.get_by_role("button", name="Type 2 diabetes", exact=True).click()
        expect(page.locator("#query")).to_have_value("")
        expect(page.locator("#card .cardhead")).to_contain_text("diabetes", ignore_case=True)
        expect(page.locator("#card .suggested-articles")).to_be_visible()
        actions = page.get_by_role("group", name="Save this topic")
        controls = actions.locator("button,a")
        expect(controls).to_have_count(3)
        boxes = controls.evaluate_all("""items => items.map(el => {
            const r = el.getBoundingClientRect();
            return {left: r.left, right: r.right, middle: (r.top + r.bottom) / 2, height: r.height};
        })""")
        assert all(b["height"] >= 44 and b["left"] >= 0 and b["right"] <= width for b in boxes), boxes
        if width == 1440:
            assert max(b["middle"] for b in boxes) - min(b["middle"] for b in boxes) <= 1, boxes
        guide = page.locator("#card .topic-source-guide")
        summary = guide.locator("summary")
        summary.focus()
        summary.press("Enter")
        expect(guide.locator("li a")).to_have_count(10)
        expect(guide.locator("li a").first).to_be_visible()
        expect(summary).to_contain_text("10 organizations")
        summary.press("Space")
        expect(guide.locator("li a").first).to_be_hidden()
        page.wait_for_function("""() => {
            const answer = document.querySelector('#card .cardhead')?.getBoundingClientRect();
            const links = document.querySelector('#card .suggested-articles')?.getBoundingClientRect();
            if (!answer?.width || !links?.width) return false;
            return matchMedia('(min-width: 78rem)').matches
                ? links.left >= answer.right - 1 : links.top >= answer.bottom - 1;
        }""")
        scan(page)
        assert not errors, errors
    finally:
        context.close()


def check_saved_and_consent(browser, service):
    from urllib.parse import parse_qs, urlsplit

    saved = []
    context = browser.new_context(service_workers="block")
    try:
        qa.wire_context(context, service, "flash", [])
        agreements = {}

        def agreement_api(route):
            session = route.request.headers["authorization"]
            if route.request.method == "POST":
                agreements[session] = route.request.post_data_json
            route.fulfill(json=agreements.get(session, {"accepted": False}))

        context.route("**/api/me/desk-agreement", agreement_api)

        def saved_api(route):
            req = route.request
            if req.method == "POST":
                item = {**req.post_data_json, "id": "fixture-favourite"}
                saved.append(item)
                route.fulfill(json={"item": item})
            else:
                topic = parse_qs(urlsplit(req.url).query).get("topic", [None])[0]
                route.fulfill(json={"items": [row for row in saved if topic in (None, row["topic"])]})
        context.route("**/api/me/saved*", saved_api)
        page = context.new_page()
        enter_desk(page)
        page.get_by_role("button", name="Type 2 diabetes", exact=True).click()
        page.get_by_role("button", name="Add to favourites", exact=True).click()
        expect(page.get_by_role("button", name="Added to favourites")).to_be_disabled()
        expect(page.get_by_role("group", name="Save this topic").get_by_role("status")).to_have_text("Favourite saved.")
        page.get_by_role("link", name="View saved items").click()
        expect(page.locator("#savedItems")).to_contain_text("favourite")
        assert len(saved) == 1
        for section in ("chats", "settings"):
            page.goto(qa.ORIGIN + "/account.html#" + section)
            page.goto(qa.ORIGIN)
            expect(page.locator("#notice")).to_contain_text("Ready.")
            expect(page.locator("#welcome")).to_be_hidden()
        another = context.new_page()
        another.goto(qa.ORIGIN)
        expect(another.locator("#notice")).to_contain_text("Ready.")
        expect(another.locator("#welcome")).to_be_hidden()
        another.get_by_role("button", name="Type 2 diabetes", exact=True).click()
        expect(another.get_by_role("button", name="Added to favourites")).to_be_disabled()

        # The next account in the same browser must accept its own agreement.
        context.route("**/supabase-client.js", lambda route: route.fulfill(
            content_type="text/javascript", body=qa.SESSION_JS.replace("11111111", "22222222")
            .replace("fixture-session-only", "other-fixture-session")))
        page.reload()
        expect(page.locator("#welcome")).to_be_visible()
    finally:
        context.close()


if __name__ == "__main__":
    with qa.gateway(argparse.Namespace(live=False, max_calls=0)) as service, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
        for width in (1440, 768, 390, 320):
            check_layout(browser, service, width)
            print(f"Passed at {width}px in light and dark themes", flush=True)
        check_saved_and_consent(browser, service)
        print("Passed saved items and account-scoped consent navigation", flush=True)
        browser.close()
