import assert from "node:assert/strict";
import { test } from "node:test";
import { articleSurface, behavioralParams, beginCheckoutParams, knownCheckoutSurface } from "../src/lib/analytics-events";

test("behavioral events project only their allowlisted scalar fields", () => {
  assert.deepEqual(behavioralParams("lockfile_resolved", {
    lockfile_format: "uv.lock", source_kind: "pasted", package_count: 0,
    input: "private dependency data", package_name: "private-package",
  }), { lockfile_format: "uv.lock", source_kind: "pasted", package_count: 0 });
  assert.deepEqual(behavioralParams("cli_authorized", {
    entry_surface: "cli_authorize", state: "fixture-state", port: 1234, code: "fixture-code",
  }), { entry_surface: "cli_authorize" });
});

test("Playground copy events never forward command text or package names", () => {
  for (const surface of ["playground_cli", "playground_upgrade"]) {
    assert.deepEqual(behavioralParams("command_copied", {
      surface, command_kind: "cli", command: "lockdocs internal-payroll-fixture --offline", package_name: "internal-payroll-fixture",
    }), { surface, command_kind: "cli" });
  }
  assert.equal(behavioralParams("command_copied", { surface: "playground_unknown", command_kind: "cli" }), null);
});

test("upgrade switches allow only the four bundled example IDs and no lockfile fields", () => {
  for (const example_id of ["next", "pydantic", "zod", "react"]) {
    assert.deepEqual(behavioralParams("upgrade_preview_switched", {
      example_id, package_name: "private-package", version: "1.2.3", filename: "private.lock",
    }), { example_id });
  }
  for (const example_id of ["Zod", "react-dom", "zod@4.6.7", ["react"], undefined]) {
    assert.equal(behavioralParams("upgrade_preview_switched", { example_id }), null);
  }
});

test("editorial Pro clicks allow only named surfaces, not paywall impressions", () => {
  for (const entry_surface of ["context7_alternative", "guide_cursor_claude_code"]) {
    assert.deepEqual(behavioralParams("pro_cta_clicked", {
      entry_surface, gclid: "TEST999", email: "fixture@example.test",
    }), { entry_surface });
    assert.equal(behavioralParams("paywall_view", { entry_surface }), null);
  }
  assert.equal(behavioralParams("pro_cta_clicked", { entry_surface: "guide_cursor_claude_code_unknown" }), null);
});

test("pricing proof clicks allow exactly the two named targets, not URLs or paywall impressions", () => {
  for (const entry_surface of ["pricing_proof_upgrade_report", "pricing_proof_private_sources"]) {
    assert.deepEqual(behavioralParams("pro_cta_clicked", { entry_surface, href: "/pro?token=private" }), { entry_surface });
    assert.equal(behavioralParams("paywall_view", { entry_surface }), null);
  }
  assert.equal(behavioralParams("pro_cta_clicked", { entry_surface: "/pro#private-sources" }), null);
});

test("only allowlisted article surfaces can report Pro clicks, not paywall impressions", () => {
  for (const [route, entry_surface] of [
    ["/compare", "article_compare"], ["/benchmarks", "article_benchmarks"],
    ["/guide", "article_guide"], ["/pro", "article_pro"],
    ["/guide/setup", "article_guide_setup"], ["/guide/ecosystems", "article_guide_ecosystems"],
    ["/guide/fetch", "article_guide_fetch"], ["/guide/how-it-works", "article_guide_how_it_works"],
    ["/reference", "article_reference"], ["/reference/tools", "article_reference_tools"],
    ["/capabilities", "article_capabilities"], ["/docs", "article_docs"], ["/zh-TW/docs", "article_docs_zh_tw"],
  ]) {
    assert.equal(articleSurface(route), entry_surface);
    assert.equal(knownCheckoutSurface(entry_surface), entry_surface);
    assert.deepEqual(behavioralParams("pro_cta_clicked", { entry_surface, token: "private-sentinel" }), { entry_surface });
    assert.equal(behavioralParams("paywall_view", { entry_surface }), null);
  }
  for (const route of ["/vision", "/legal/privacy", "/zh-TW/guide", "/pro?token=private", "constructor"]) {
    assert.equal(articleSurface(route), undefined);
    assert.equal(behavioralParams("pro_cta_clicked", { entry_surface: route }), null);
  }
});

test("behavioral events refuse unknown names and missing or invalid values", () => {
  assert.equal(behavioralParams("toString", {}), null);
  assert.equal(behavioralParams("lockfile_resolved", { lockfile_format: "Cargo.lock", source_kind: "sample" }), null);
  for (const package_count of [-1, "3", 3.5, Infinity]) {
    assert.equal(behavioralParams("lockfile_resolved", { lockfile_format: "Cargo.lock", source_kind: "sample", package_count }), null);
  }
  assert.equal(behavioralParams("command_copied", { surface: "docs_code", command_kind: "fixture@example.test" }), null);
  assert.equal(behavioralParams("paywall_view", { entry_surface: "cli_authorize" }), null);
  assert.equal(behavioralParams("upgrade_preview_switched", { example_id: "private-package" }), null);
});

test("pricing buy intent permits only a known origin, currency and locale", () => {
  const params = { entry_surface: "article_pro", currency: "GBP", locale: "zh-TW" };
  assert.deepEqual(behavioralParams("pricing_buy_clicked", {
    ...params, next: "/pricing?token=private", email: "fixture@example.test", utm_content: "query text", gclid: "test-click-id",
  }), params);
  for (const invalid of [{ entry_surface: "pricing_proof_upgrade_report" }, { entry_surface: ["article_pro"] },
    { currency: "JPY" }, { locale: "xx" }, { locale: undefined }]) {
    assert.equal(behavioralParams("pricing_buy_clicked", { ...params, ...invalid }), null);
  }
});

test("checkout events keep a named source and never emit arbitrary input", () => {
  for (const surface of ["pricing", "home_pro_band", "playground_upgrade_cta", "playground_report_preview",
    "context7_alternative", "guide_cursor_claude_code", "article_pro"]) {
    assert.equal(knownCheckoutSurface(surface), surface);
    assert.equal(beginCheckoutParams("GBP", surface)?.entry_surface, surface);
  }
  for (const surface of [undefined, "", "pricing\n", "PRICING", "pricing_proof_private_sources", ["article_pro"], "reader@example.test"]) {
    assert.equal(knownCheckoutSurface(surface), undefined);
    assert.equal(beginCheckoutParams("GBP", surface)?.entry_surface, "pricing");
  }
  assert.equal(beginCheckoutParams("XXX", "article_pro"), null);
});

test("file resolutions allow only the known format, literal source kind, and pin count", () => {
  const params = { lockfile_format: "requirements.txt", source_kind: "file", package_count: 42 };
  assert.deepEqual(behavioralParams("lockfile_resolved", {
    ...params, filename: "project-private.txt", input: "private dependency data", email: "fixture@example.test",
  }), params);
  assert.equal(behavioralParams("lockfile_resolved", { ...params, source_kind: "upload" }), null);
  assert.equal(behavioralParams("lockfile_resolved", { ...params, lockfile_format: "project-private.txt" }), null);
});

test("pin report completion allows only a fixed action, never report fields", () => {
  assert.deepEqual(behavioralParams("secure_docs_completed", {
    completion: "pin_report_copied", filename: "internal.lock", content: "unpublished", package_count: 7,
  }), { completion: "pin_report_copied" });
  assert.equal(behavioralParams("secure_docs_completed", { completion: "clicked" }), null);
});

test("verified citation events allow only non-sample exact-version matches and strip package fields", () => {
  assert.deepEqual(behavioralParams("verified_citation_viewed", {
    lockfile_format: "package-lock.json", source_kind: "pasted", citation_match: "exact_version",
    package_name: "private-pkg", version: "1.2.3", filename: "internal.lock",
  }), { lockfile_format: "package-lock.json", source_kind: "pasted", citation_match: "exact_version" });
  assert.equal(behavioralParams("verified_citation_viewed", {
    lockfile_format: "package-lock.json", source_kind: "sample", citation_match: "exact_version",
  }), null);
  assert.equal(behavioralParams("verified_citation_viewed", {
    lockfile_format: "package-lock.json", source_kind: "file", citation_match: "wrong_version",
  }), null);
  assert.equal(behavioralParams("verified_citation_viewed", {
    lockfile_format: "package-lock.json", source_kind: "file", citation_match: "list_only",
  }), null);
});
