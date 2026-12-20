import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY_MS, evaluateReturningReaders, RETURN_WINDOW_MS } from "../src/lib/returning-readers";

const T0 = Date.parse("2026-12-01T10:00:00Z");

test("separates copy events from verified citations and deduplicates 7-day consented returning readers", () => {
  const report = evaluateReturningReaders({
    asOfMs: T0 + 10 * DAY_MS,
    events: [
      // Reader A: multiple queries on Day 0 + multiple returning queries on Day 2 and Day 6 -> counts as 1 eligible, 1 returning.
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_a", consent: "analytics_only", source_kind: "pasted", citation_match: "exact_version" },
      { event_name: "verified_citation_viewed", event_time_ms: T0 + 2 * 3600_000, reader_id: "r_a", consent: "analytics_only", source_kind: "pasted", citation_match: "exact_version" },
      { event_name: "verified_citation_viewed", event_time_ms: T0 + 2 * DAY_MS, reader_id: "r_a", consent: "analytics_only", source_kind: "file", citation_match: "exact_version" },
      { event_name: "verified_citation_query", event_time_ms: T0 + 6 * DAY_MS, reader_id: "r_a", consent: "granted", source_kind: "cli", citation_match: "exact_version" },
      // Reader B: multiple queries only on Day 0, then a query past 7 days -> 1 eligible, 0 returning.
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_b", consent: "granted", source_kind: "pasted", citation_match: "exact_version" },
      { event_name: "verified_citation_viewed", event_time_ms: T0 + 3 * 3600_000, reader_id: "r_b", consent: "granted", source_kind: "pasted", citation_match: "exact_version" },
      { event_name: "verified_citation_viewed", event_time_ms: T0 + RETURN_WINDOW_MS + 1, reader_id: "r_b", consent: "granted", source_kind: "pasted", citation_match: "exact_version" },
      // Reader C: first verified at Day 0, revokes consent on Day 1, queries on Day 2 -> post-revocation excluded, 1 eligible, 0 returning.
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_c", consent: "granted", source_kind: "file", citation_match: "exact_version" },
      { event_name: "consent_revoked", event_time_ms: T0 + DAY_MS, reader_id: "r_c" },
      { event_name: "verified_citation_viewed", event_time_ms: T0 + 2 * DAY_MS, reader_id: "r_c", consent: "granted", source_kind: "file", citation_match: "exact_version" },
      // Reader D: unmatured cohort (Day 5, only 5 days elapsed by asOfMs=Day 10) -> excluded from 7d denominator.
      { event_name: "verified_citation_viewed", event_time_ms: T0 + 5 * DAY_MS, reader_id: "r_d", consent: "granted", source_kind: "pasted", citation_match: "exact_version" },
      // Copies: counted separately, never as verified citations.
      { event_name: "command_copied", event_time_ms: T0, reader_id: "r_copy", consent: "granted" },
      { event_name: "secure_docs_completed", event_time_ms: T0 + DAY_MS, reader_id: "r_copy", consent: "analytics_only", completion: "pin_report_copied" },
      // Excluded: sample, wrong_version, patrol, unconsented.
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_sample", consent: "granted", source_kind: "sample", citation_match: "exact_version" },
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_wrong", consent: "granted", source_kind: "pasted", citation_match: "wrong_version" },
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_patrol", consent: "granted", source_kind: "pasted", citation_match: "exact_version", is_patrol: true },
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_denied", consent: "denied", source_kind: "pasted", citation_match: "exact_version" },
    ],
    settledTransactions: [
      { transaction_id: "tx_1", net_revenue_usd: 99, settled: true },
      { transaction_id: "tx_1", net_revenue_usd: 99, settled: true },
      { transaction_id: "tx_pending", net_revenue_usd: 99, settled: false },
    ],
    computeCostUsd: 4.5,
    adSpendUsd: 12.25,
  });

  assert.deepEqual(report.copies, { command_copied_events: 1, pin_report_copied_events: 1 });
  assert.deepEqual(report.excluded, { sample: 1, wrong_version: 1, patrol: 1, unconsented: 1, post_revocation: 1 });
  assert.deepEqual(report.returning_verified_readers, {
    status: "measured",
    value: 1,
    eligible_first_verified_readers: 3,
    returning_rate: 0.3333,
    gaps: [],
  });
  assert.deepEqual(report.net_contribution_usd, {
    status: "measured",
    value: 82.25,
    settled_net_revenue_usd: 99,
    deduped_transactions: 1,
    gaps: [],
  });
});

test("reports unavailable instead of zero when cross-page identity, 7-day maturity, or costs are missing", () => {
  const noId = evaluateReturningReaders({
    asOfMs: T0 + 10 * DAY_MS,
    crossPageIdentityAvailable: false,
    events: [
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_1", consent: "granted", source_kind: "pasted", citation_match: "exact_version" },
    ],
    settledTransactions: [{ transaction_id: "tx_1", net_revenue_usd: 99, settled: true }],
    computeCostUsd: 2,
    adSpendUsd: null,
  });
  assert.equal(noId.returning_verified_readers.status, "unavailable");
  assert.equal(noId.returning_verified_readers.value, null);
  assert.ok(noId.returning_verified_readers.gaps.includes("missing_cross_page_reader_id"));
  assert.equal(noId.net_contribution_usd.status, "unavailable");
  assert.equal(noId.net_contribution_usd.value, null);
  assert.deepEqual(noId.net_contribution_usd.gaps, ["missing_ad_spend_usd"]);

  const unmatured = evaluateReturningReaders({
    asOfMs: T0 + 3 * DAY_MS,
    events: [
      { event_name: "verified_citation_viewed", event_time_ms: T0, reader_id: "r_1", consent: "granted", source_kind: "pasted", citation_match: "exact_version" },
    ],
  });
  assert.equal(unmatured.returning_verified_readers.status, "unavailable");
  assert.equal(unmatured.returning_verified_readers.value, null);
  assert.ok(unmatured.returning_verified_readers.gaps.includes("no_7d_matured_consented_cohort"));
});
