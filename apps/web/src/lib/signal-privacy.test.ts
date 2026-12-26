import assert from "node:assert/strict";
import { test } from "node:test";
import { initialCookiePrompt, preservedCookieSettingsParams, signalChoiceCookie } from "./signal-privacy";

test("regional prompt policy across the shared shell, private pages, rejection and GPC", () => {
  const regional = ["US", "JP", "HK", "CA", "AU"];
  const strict = ["AX", "GF", "GP", "MQ", "MF", "RE", "YT", "DE", "UK", "GB", "CH", "XX", "DE, US", ""];
  for (const country of [...regional, ...strict]) {
    const headers = new Headers();
    if (country) headers.set("CF-IPCountry", country);
    assert.equal(initialCookiePrompt(new Request("https://example.org/", { headers })), false);
    const prompt = (search = "") => initialCookiePrompt(new Request("https://example.org/pricing" + search, { headers }));
    assert.equal(prompt(), strict.includes(country), country || "missing");
    headers.set("Cookie", signalChoiceCookie + "=denied");
    assert.equal(prompt(), false);
    headers.delete("Cookie");
    headers.set("Sec-GPC", "1");
    assert.equal(prompt(), false);
    assert.equal(prompt("?cookie_settings=1"), true);
  }
});

test("preservedCookieSettingsParams keeps currency, entry_surface and billing while dropping cookie_settings and sensitive keys", () => {
  assert.deepEqual(
    preservedCookieSettingsParams("?currency=GBP&entry_surface=home_pro_band&billing=unavailable&cookie_settings=1&code=abc&state=xyz&token=t&session_id=s&email=a@b.c"),
    [["currency", "GBP"], ["entry_surface", "home_pro_band"], ["billing", "unavailable"]],
  );
  assert.deepEqual(preservedCookieSettingsParams(""), []);
});
