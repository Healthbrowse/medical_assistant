"""Offline regression for approved clinician overviews across Browser and Buddy."""
import argparse
import importlib
import os

from playwright.sync_api import expect, sync_playwright

desk = importlib.import_module("research-desk-playwright")
qa = desk.qa


def check_clinician_decks(browser, service, width, generated):
    model = "aaditya/Llama3-OpenBioLLM-8B"
    context = browser.new_context(viewport={"width": width, "height": 850}, service_workers="block")
    try:
        qa.wire_context(context, service, "flash", [])
        config = service.query(profile="flash", path="/api/config")["data"]
        context.route("**/api/config", lambda r: r.fulfill(json={**config, "clinicianResearchModel": model}))
        context.route("**/api/me/desk-agreement", lambda r: r.fulfill(json={"accepted": True}))
        context.route("**/api/me/clinician-access", lambda r: r.fulfill(json={"status": "approved"}))
        requests = []

        def answer(route):
            request = route.request.post_data_json
            requests.append(request)
            source = {"id": "S1", "title": "Asthma", "url": "https://medlineplus.gov/asthma.html",
                      "quote": "Asthma is a chronic lung disease."}
            block = {"text": source["quote"], "references": [source], "section": "synthesis"}
            result = {"blocks": [block], "citations": [source]}
            decks = []
            if generated:
                result["generation"] = {"model": model, "label": "AI explanation"}
                if request["mode"] == "chat" and request["deck"] == 0:
                    decks = [{"deck": n, "title": f"Fixture deck {n}", "blocks": [block] if n == 1 else []}
                             for n in range(1, 7)]
            route.fulfill(json={"status": "generated" if generated else "sourced", "researchOnly": True,
                                "decks": decks, "answer": result})

        context.route("**/api/ai/answer", answer)
        page = context.new_page()
        desk.enter_desk(page)
        page.get_by_role("radio", name="Clinicians").check()
        page.locator("#query").fill("What is asthma?")
        page.locator("#searchSubmit").click()
        expect(page.locator("#card .clinical-report")).to_be_visible()
        page.locator("#buddyLauncher").click()
        page.locator("#buddyModel").select_option(model)
        entry = page.locator("#question")
        entry.fill("What is asthma?")
        entry.press("Enter")
        latest = page.locator("#thread .turn").last
        expect(latest.locator(".buddy-deck")).to_have_count(6)
        expect(entry).to_be_enabled()
        assert requests[-1]["mode"] == "chat" and requests[-1]["deck"] == 0, requests[-1]
        expect(latest.locator(".clinical-report")).to_be_visible()
        jump = latest.get_by_role("button", name="View six decks", exact=True)
        expect(jump).to_be_visible()
        jump.click()
        first_summary = latest.locator(".buddy-deck > summary").first
        expect(first_summary).to_be_focused()
        expect(first_summary).to_be_in_viewport()
        if generated:
            expect(latest.locator(".buddy-decks")).to_contain_text("Fixture deck 6")
            expect(latest).to_contain_text(model)
        last = latest.locator(".buddy-deck").last
        last.locator(":scope > summary").click()
        expect(last.locator(".buddy-deck-content")).to_be_visible()
        entry.fill("What are the symptoms of asthma?")
        entry.press("Enter")
        expect(entry).to_be_enabled()
        assert requests[-1]["mode"] == "chat" and requests[-1]["deck"] > 0, requests[-1]
        expect(page.locator("#thread .turn").last.locator(".buddy-deck")).to_have_count(0)
        page.locator("#buddyClose").click()
        cards = page.locator("#card .buddy-deck")
        expect(cards).to_have_count(6)
        page.locator("#card").get_by_role("button", name="View six decks", exact=True).click()
        expect(cards.first.locator(":scope > summary")).to_be_focused()
        expect(cards.first.locator(":scope > summary")).to_be_in_viewport()
        expect(cards.first.locator(":scope > summary")).to_be_visible()
        expect(page.locator("#card .buddy-decks .inline-citations a").first).to_be_visible()
        assert cards.first.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        page.locator("#query").fill("What are the symptoms of asthma?")
        page.locator("#searchSubmit").click()
        expect(page.locator("#card .answer-question")).to_contain_text("symptoms")
        expect(cards).to_have_count(0)
    finally:
        context.close()


if __name__ == "__main__":
    with qa.gateway(argparse.Namespace(live=False, max_calls=0)) as service, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
        for width in (1440, 390):
            for generated in (False, True):
                check_clinician_decks(browser, service, width, generated)
                print(f"Passed clinician decks at {width}px (generated={generated})", flush=True)
        browser.close()
