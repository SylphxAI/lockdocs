export const DAY_MS = 24 * 60 * 60 * 1000;
export const RETURN_WINDOW_MS = 7 * DAY_MS;

export type ConsentLevel = "granted" | "analytics_only" | "denied" | "unknown";

export type LockdocsTelemetryEvent = {
  event_name:
    | "verified_citation_viewed"
    | "verified_citation_query"
    | "command_copied"
    | "secure_docs_completed"
    | "consent_revoked"
    | string;
  event_time_ms: number;
  reader_id?: string | null;
  consent?: ConsentLevel;
  source_kind?: "sample" | "pasted" | "file" | "cli" | "mcp";
  citation_match?: "exact_version" | "wrong_version" | "missing" | "list_only";
  completion?: string;
  is_sample?: boolean;
  is_patrol?: boolean;
};

export type SettledTransaction = {
  transaction_id: string;
  net_revenue_usd: number;
  settled: boolean;
};

export type MetricReading<T> = {
  status: "measured" | "unavailable";
  value: T | null;
  gaps: string[];
};

export type ReturningReadersReport = {
  observable_scope: string[];
  copies: {
    command_copied_events: number;
    pin_report_copied_events: number;
  };
  verified_citations: {
    qualifying_events: number;
    unique_consented_readers: number;
  };
  excluded: {
    sample: number;
    wrong_version: number;
    patrol: number;
    unconsented: number;
    post_revocation: number;
  };
  returning_verified_readers: MetricReading<number> & {
    eligible_first_verified_readers: number | null;
    returning_rate: number | null;
  };
  net_contribution_usd: MetricReading<number> & {
    settled_net_revenue_usd: number;
    deduped_transactions: number;
  };
};

function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function isConsented(consent: ConsentLevel | undefined): boolean {
  return consent === "granted" || consent === "analytics_only";
}

function isVerifiedEventName(name: string): boolean {
  return name === "verified_citation_viewed" || name === "verified_citation_query";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function evaluateReturningReaders(input: {
  events: readonly LockdocsTelemetryEvent[];
  asOfMs: number;
  crossPageIdentityAvailable?: boolean;
  settledTransactions?: readonly SettledTransaction[];
  computeCostUsd?: number | null;
  adSpendUsd?: number | null;
}): ReturningReadersReport {
  const sorted = [...input.events].sort((a, b) => a.event_time_ms - b.event_time_ms);
  const copies = { command_copied_events: 0, pin_report_copied_events: 0 };
  const excluded = { sample: 0, wrong_version: 0, patrol: 0, unconsented: 0, post_revocation: 0 };

  const revokedAt = new Map<string, number>();
  for (const ev of sorted) {
    if ((ev.event_name === "consent_revoked" || ev.consent === "denied") && ev.reader_id) {
      const prev = revokedAt.get(ev.reader_id);
      if (prev === undefined || ev.event_time_ms < prev) {
        revokedAt.set(ev.reader_id, ev.event_time_ms);
      }
    }
  }

  let missingReaderId = false;
  let qualifyingEvents = 0;
  const perReader = new Map<string, number[]>();

  for (const ev of sorted) {
    if (ev.event_time_ms > input.asOfMs) continue;
    if (ev.is_patrol) {
      excluded.patrol++;
      continue;
    }
    if (ev.event_name === "command_copied") {
      if (isConsented(ev.consent)) copies.command_copied_events++;
      else excluded.unconsented++;
      continue;
    }
    if (ev.event_name === "secure_docs_completed" && ev.completion === "pin_report_copied") {
      if (ev.is_sample || ev.source_kind === "sample") {
        excluded.sample++;
      } else if (isConsented(ev.consent)) {
        copies.pin_report_copied_events++;
      } else {
        excluded.unconsented++;
      }
      continue;
    }
    if (!isVerifiedEventName(ev.event_name)) continue;

    if (ev.is_sample || ev.source_kind === "sample") {
      excluded.sample++;
      continue;
    }
    if (ev.citation_match !== "exact_version") {
      excluded.wrong_version++;
      continue;
    }
    if (!isConsented(ev.consent)) {
      excluded.unconsented++;
      continue;
    }
    const reader = typeof ev.reader_id === "string" && ev.reader_id.trim() ? ev.reader_id.trim() : null;
    if (!reader) {
      missingReaderId = true;
      continue;
    }
    const revoked = revokedAt.get(reader);
    if (revoked !== undefined && ev.event_time_ms >= revoked) {
      excluded.post_revocation++;
      continue;
    }

    qualifyingEvents++;
    const list = perReader.get(reader);
    if (list) list.push(ev.event_time_ms);
    else perReader.set(reader, [ev.event_time_ms]);
  }

  const identityAvailable = input.crossPageIdentityAvailable !== false && !missingReaderId;
  const gaps: string[] = [];
  if (!identityAvailable) gaps.push("missing_cross_page_reader_id");

  const observable_scope = [
    "consented_browser_and_verified_citation_events",
    "copies_separated_from_verified_citations",
    "samples_wrong_version_patrols_and_post_revocation_excluded",
  ];

  let returningReading: ReturningReadersReport["returning_verified_readers"];
  if (!identityAvailable) {
    returningReading = {
      status: "unavailable",
      value: null,
      eligible_first_verified_readers: null,
      returning_rate: null,
      gaps,
    };
  } else {
    let eligible = 0;
    let returning = 0;
    for (const times of perReader.values()) {
      const first = times[0];
      if (input.asOfMs - first < RETURN_WINDOW_MS) continue;
      eligible++;
      const firstDay = utcDayKey(first);
      const returned = times.some(
        (t) => t > first && t - first <= RETURN_WINDOW_MS && utcDayKey(t) !== firstDay
      );
      if (returned) returning++;
    }
    if (eligible === 0) {
      gaps.push("no_7d_matured_consented_cohort");
      returningReading = {
        status: "unavailable",
        value: null,
        eligible_first_verified_readers: 0,
        returning_rate: null,
        gaps,
      };
    } else {
      returningReading = {
        status: "measured",
        value: returning,
        eligible_first_verified_readers: eligible,
        returning_rate: Math.round((returning / eligible) * 10000) / 10000,
        gaps: [],
      };
    }
  }

  const seenTx = new Set<string>();
  let settledRevenue = 0;
  for (const tx of input.settledTransactions ?? []) {
    if (!tx.settled || !tx.transaction_id || seenTx.has(tx.transaction_id)) continue;
    seenTx.add(tx.transaction_id);
    settledRevenue += tx.net_revenue_usd;
  }
  settledRevenue = round2(settledRevenue);

  const costGaps: string[] = [];
  if (typeof input.computeCostUsd !== "number" || !Number.isFinite(input.computeCostUsd)) {
    costGaps.push("missing_compute_cost_usd");
  }
  if (typeof input.adSpendUsd !== "number" || !Number.isFinite(input.adSpendUsd)) {
    costGaps.push("missing_ad_spend_usd");
  }
  const netContribution: ReturningReadersReport["net_contribution_usd"] = costGaps.length
    ? {
        status: "unavailable",
        value: null,
        settled_net_revenue_usd: settledRevenue,
        deduped_transactions: seenTx.size,
        gaps: costGaps,
      }
    : {
        status: "measured",
        value: round2(settledRevenue - (input.computeCostUsd as number) - (input.adSpendUsd as number)),
        settled_net_revenue_usd: settledRevenue,
        deduped_transactions: seenTx.size,
        gaps: [],
      };

  return {
    observable_scope,
    copies,
    verified_citations: {
      qualifying_events: qualifyingEvents,
      unique_consented_readers: identityAvailable ? perReader.size : 0,
    },
    excluded,
    returning_verified_readers: returningReading,
    net_contribution_usd: netContribution,
  };
}
