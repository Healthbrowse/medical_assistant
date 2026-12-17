"""Exercise both locales against the built app with no remote services."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
import sys

DIST = Path(__file__).resolve().parents[1] / "dist"
HOST = "http://localhost:8041"
AUTH = """export function createClient(){return {auth:{
 getSession:async()=>({data:{session:localStorage.guest?null:{
 access_token:'fixture',user:{id:'fixture',email:'test@example.test'}}}}),
 onAuthStateChange(){},mfa:{listFactors:async()=>({data:{all:[]}})}
}}}"""


def check(browser, width):
    context = browser.new_context(viewport={"width": width, "height": 820}, service_workers="block")
    errors = []
    requests = []
    reviewer = False
    preview = True

    def route(r):
        url = urlsplit(r.request.url)
        path = url.path
        if not r.request.url.startswith(HOST + "/"):
            return r.abort()
        if path == "/supabase-client.js":
            return r.fulfill(content_type="text/javascript", body=AUTH)
        if path.startswith("/api/"):
            requests.append(path)
            return r.fulfill(json={
                "reviewer": reviewer, "clinicianValidation": preview, "supabaseUrl": "https://fixture.example.test", "supabaseAnonKey": "fixture",
                "settings": {"readingMode": "General reader", "theme": "system", "timezone": "UTC"},
                "items": [], "profile": {"firstName": "Search", "lastName": "Test"},
                "version": "research-v1", "accepted": True,
            })
        file = (DIST / (path.lstrip("/") or "index.html")).resolve()
        if file.is_relative_to(DIST) and file.is_file():
            return r.fulfill(path=file)
        r.fulfill(status=404, body="Not found")

    context.route("**/*", route)
    context.on("weberror", lambda error: errors.append(str(error.error)))
    account = context.new_page()
    account.goto(HOST + "/account.html#settings")
    picker = account.locator("#settingsLanguage")
    expect(picker).to_be_visible()
    expect(picker).to_have_value("en")
    desk = context.new_page()
    desk.goto(HOST)
    expect(desk.locator("#query")).to_be_visible()
    desk.fill("#query", "Search")
    picker.select_option("hi")
    expect(account.locator("#preferencesTitle")).to_have_text("प्राथमिकताएँ")
    expect(desk.locator("#searchSubmit")).to_have_text("खोजें")
    expect(desk.locator("#query")).to_have_value("Search")
    expect(desk.locator("#query")).to_have_attribute("placeholder", "बीमारी, उपचार या अध्ययन खोजें…")
    expect(desk.locator(".hb-language,#responseLanguage")).to_have_count(0)
    desk.evaluate("""() => {
      for(const cls of ['answer-text','buddy-user-message','test-label']){
        const el=document.createElement('p');el.className=cls;el.textContent='Search';document.body.append(el)
      }
    }""")
    expect(desk.locator(".test-label")).to_have_text("खोजें")
    for cls in ["answer-text", "buddy-user-message"]:
        expect(desk.locator("." + cls).last).to_have_text("Search")
    expect(desk.locator("#focusTopics button").first).to_have_text("स्तन कैंसर")
    expect(desk.locator(".library-grid strong").first).to_have_text("स्वास्थ्य विषय")
    expect(desk.locator("#question")).to_have_attribute("placeholder", "Buddy से अगला सवाल पूछें…")
    expect(account.locator("#firstName")).to_have_value("Search")
    account.reload()
    expect(picker).to_have_value("hi")
    for page in [account, desk]:
        expect(page.locator("html")).to_have_attribute("lang", "hi")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(desk.locator("#agentsLauncher")).to_have_text("एआई एजेंट")
    desk.locator("#agentsLauncher").click(timeout=4000)
    expect(desk.locator("#buddyToolTitle")).to_have_text("एआई एजेंट")
    expect(desk.locator(".agent-entry").first).to_contain_text("मेडिकल रिपोर्ट एजेंट")
    expect(desk.locator(".agent-entry").last).to_be_disabled()
    assert desk.locator("#copilot").evaluate("e => e.scrollWidth <= e.clientWidth+1")
    desk.keyboard.press("Escape")
    expect(desk.locator("#question")).to_be_visible()
    desk.locator("#buddyClose").click()
    page = context.new_page()
    for file in sorted(DIST.glob("*.html")):
        if file.name not in ("account.html", "index.html"):
            page.goto(HOST + "/" + file.name)
            expect(page.locator("html")).to_have_attribute("lang", "hi")
    page.evaluate("localStorage.guest='yes'")
    page.goto(HOST + "/account.html")
    expect(page.locator("#authSubmit")).to_have_text("लॉग इन करें")
    picker.select_option("en")
    expect(desk.locator("#searchSubmit")).to_have_text("Search")
    expect(page.locator("#authSubmit")).to_have_text("Log in")
    expect(desk.locator(".test-label")).to_have_text("Search")
    desk.evaluate("localStorage.removeItem('guest')")
    desk.locator("#buddyLauncher").click(timeout=4000)
    upload = desk.locator('#ask input[type="file"]')
    reports = [
        {"name":"chest.txt","mimeType":"text/plain","buffer":b"Imaging Note: Chest X-ray shows a 3.2 cm right hilar mass; non-contrast CT head is negative."},
        {"name":"heart.txt","mimeType":"text/plain","buffer":b"ECG shows nonspecific T-wave flattening in V3-V4."},
    ]
    desk.evaluate("Object.defineProperty(window, 'LanguageModel', {value: undefined, configurable: true})")
    upload.set_input_files(reports)
    expect(desk.locator("#attachmentText")).to_have_value(reports[0]["buffer"].decode())
    desk.locator(".attachment-primary").click()
    expect(desk.locator("#attachmentText")).to_have_value(reports[1]["buffer"].decode())
    desk.locator(".attachment-primary").click()
    panel = desk.locator(".report-summary")
    expect(panel).to_be_visible()
    expect(panel.locator("blockquote")).to_have_count(3)
    expect(panel).to_contain_text("3.2 cm right hilar mass")
    expect(panel).to_contain_text("CT head is negative")
    expect(panel).to_contain_text("T-wave flattening")
    assert panel.evaluate("e => e.scrollWidth <= e.clientWidth+1")
    composer = desk.locator("#question")
    composer.fill("My own question")
    panel.locator("button").first.click()
    expect(composer).to_have_value("My own question")
    composer.fill("")
    panel.locator("button").first.click()
    expect(composer).to_have_value("Quote the imaging findings and impression separately. Keep size, location, side and comparison dates as reported. What follow-up is explicitly recommended in the report? Cite the passage or say it is not stated.")
    assert not any(x.startswith("/api/ai/answer") for x in requests)
    # Build an entirely synthetic PDF in the browser, then use the actual PDF worker.
    source = context.new_page()
    source.set_content("<p>EEG findings: Slowing is present. No seizures recorded.</p>")
    pdf = source.pdf()
    source.close()
    upload.set_input_files({"name": "eeg.pdf", "mimeType": "application/pdf", "buffer": pdf})
    expect(desk.locator("#attachmentText")).to_have_value("EEG findings: Slowing is present. No seizures recorded.")
    desk.locator(".attachment-primary").click()
    expect(panel).to_contain_text("No seizures recorded.")
    expect(panel.locator("blockquote")).to_have_count(5)
    expect(desk.locator(".attachment-trigger")).to_be_disabled()
    assert not any(x.startswith("/api/ai/answer") for x in requests)
    desk.evaluate("document.dispatchEvent(new Event('healthbrowse-session-cleared'))")
    expect(panel).to_have_count(0)
    # Production configuration, with manual review through the menu.
    reviewer = True
    preview = False
    desk.reload()
    desk.locator("#agentsLauncher").click(timeout=5000)
    expect(desk.locator(".agent-entry[href]")).to_have_attribute("href", "/account.html#clinician-review")
    with desk.expect_file_chooser() as chooser:
        desk.locator(".agent-entry").first.click()
    chooser.value.set_files(reports[0])
    expect(desk.locator(".agent-list blockquote")).to_have_count(0)
    desk.locator(".attachment-primary").click()
    expect(panel).to_contain_text("3.2 cm right hilar mass")
    desk.locator(".buddy-back").click()
    expect(panel).to_have_count(0)
    desk.locator("#buddyAgents").click()
    desk.get_by_text("Clinical Findings Agent", exact=True).click()
    expect(panel).to_contain_text("CT head is negative")
    panel.locator("button").last.click()
    expect(composer).to_be_visible()
    assert composer.input_value()
    assert not any(x.startswith("/api/ai/answer") for x in requests)
    assert "/api/me/translate" not in requests
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=sys.argv[1] if len(sys.argv) > 1 else None)
        for size in (390, 1440):
            check(browser, size)
        browser.close()
