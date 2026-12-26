// Generated from sx/lockdocs_money/lockdocs_money.sx — do not edit by hand.
// CSP-safe exact TypeScript projection (zero dependencies, zero runtime wasm eval).
// Verify: python3 sx/lockdocs_money/generate.py --check

export function lmParentSegByteOk(b: number): boolean {
  return (
    (b >= 48 && b <= 57) ||
    (b >= 65 && b <= 90) ||
    (b >= 97 && b <= 122) ||
    b === 95 ||
    b === 45
  );
}

export function lmIsParentSegment(value: string, minLen = 1, maxLen = 128): boolean {
  if (value.length < minLen || value.length > maxLen) return false;
  for (let i = 0; i < value.length; i++) {
    if (!lmParentSegByteOk(value.charCodeAt(i))) return false;
  }
  return true;
}

export function lmIsMoneyParent(parent: string): boolean {
  const parts = parent.split("/");
  return (
    parts.length === 6 &&
    parts[0] === "orgs" &&
    parts[2] === "projects" &&
    parts[4] === "envs" &&
    lmIsParentSegment(parts[1], 1, 256) &&
    lmIsParentSegment(parts[3], 1, 256) &&
    lmIsParentSegment(parts[5], 1, 256)
  );
}

export function lmCurrencyDecDiv(code: 0 | 1 | 2): 1 | 100 | 1000 {
  if (code === 1) return 1;
  if (code === 2) return 1000;
  return 100;
}

export function lmTermsLenOk(termsLen: number, verLen: number): boolean {
  return termsLen >= 1 && termsLen <= 1200 && verLen >= 1 && verLen <= 64;
}

export function lmSeatsValid(seats: number): boolean {
  return Number.isSafeInteger(seats) && seats >= 1;
}

export function lmTokenLenOk(len: number): boolean {
  return len >= 1 && len <= 16384;
}

export function lmPageTokenLenOk(len: number): boolean {
  return len <= 2048;
}

export function lmEntitlementStatus(
  ok: boolean,
  subMatch: boolean,
  boolOk: boolean,
  entitled: boolean,
): 0 | 1 | 2 {
  if (!ok || !subMatch || !boolOk) return 0;
  return entitled ? 2 : 1;
}

export function lmHttpsOriginCharBad(b: number): boolean {
  return b <= 32 || b === 35 || b === 37 || b === 47 || b === 63 || b === 64 || b === 92;
}

export function lmHttpsOriginShapeOk(value: string): boolean {
  if (!value.startsWith("https://")) return false;
  const end = value.endsWith("/") ? value.length - 1 : value.length;
  if (end <= 8) return false;
  for (let i = 8; i < end; i++) {
    if (lmHttpsOriginCharBad(value.charCodeAt(i))) return false;
  }
  return true;
}
