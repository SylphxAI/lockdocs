// CSP-safe projection of sx/lockdocs_session/lockdocs_session.sx.
// Checked against the compiled kernel in tests/silex-projections.test.ts.

export function lsAttemptLifetimeMs(): number {
  return 1800000;
}

export function lsRetryCookieMaxAgeSec(): number {
  return 1800;
}

export function lsIntentHexLenOk(len: number): number {
  return len === 64 ? 1 : 0;
}

export function lsHexLowerByteOk(b: number): number {
  const digit = b >= 48 && b <= 57 ? 1 : 0;
  const hexA = b >= 97 && b <= 102 ? 1 : 0;
  return digit === 1 || hexA === 1 ? 1 : 0;
}

export function lsIntentActive(nowMs: number, mintedMs: number): number {
  return nowMs >= mintedMs && nowMs - mintedMs < 1800000 ? 1 : 0;
}

export function lsRetryCookieOk(
  matchCount: number,
  partCount: number,
  scopeEq: number,
  intentOk: number,
  nowMs: number,
  mintedMs: number,
): number {
  return matchCount === 1 &&
    partCount === 3 &&
    scopeEq === 1 &&
    intentOk === 1 &&
    nowMs >= mintedMs &&
    nowMs - mintedMs < 1800000
    ? 1
    : 0;
}

export function lsPricingQueryCountOk(paramCount: number): number {
  return paramCount >= 1 && paramCount <= 2 ? 1 : 0;
}

export function lsCliNextLenOk(len: number): number {
  return len >= 1 && len <= 300 ? 1 : 0;
}

export function lsCliPortOk(port: number): number {
  return port >= 1 && port <= 65535 ? 1 : 0;
}

export function lsSingleCandidateOk(count: number): number {
  return count === 1 ? 1 : 0;
}
