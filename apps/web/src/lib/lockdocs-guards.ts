// CSP-safe projection of sx/lockdocs_guards/lockdocs_guards.sx.
// Checked against the compiled kernel in tests/silex-projections.test.ts.

export function lgGrantTtlMs(): number {
  return 90000;
}

export function lgConsentPortOk(port: number): number {
  return port >= 1 && port <= 65535 ? 1 : 0;
}

export function lgCodeLenOk(len: number): number {
  return len >= 1 && len <= 16000 ? 1 : 0;
}

export function lgEnvelopeLenOk(byteLen: number): number {
  return byteLen > 28 ? 1 : 0;
}

export function lgGrantExpOk(expMs: number, nowMs: number): number {
  return expMs > nowMs && expMs <= nowMs + 90000 ? 1 : 0;
}

export function lgGrantLenOk(len: number): number {
  return len >= 1 && len <= 4000 ? 1 : 0;
}

export function lgTargetOriginOk(isHttps: number, originEq: number): number {
  return isHttps === 1 && originEq === 1 ? 1 : 0;
}

export function lgSchemeHttpOrHttps(isHttp: number, isHttps: number): number {
  return isHttp === 1 || isHttps === 1 ? 1 : 0;
}

export function lgHostHeaderOk(hostPresent: number, hostEqUrl: number): number {
  return hostPresent === 0 || hostEqUrl === 1 ? 1 : 0;
}

export function lgPublicOriginVerdict(
  hasFwdPair: number,
  fwdHttpsAndMatch: number,
  hostPresent: number,
  hostMatchesTarget: number,
  isKnative: number,
  urlMatches: number,
): number {
  if (hasFwdPair === 0) return urlMatches === 1 ? 1 : 0;
  return fwdHttpsAndMatch === 1 && hostPresent === 1 && (hostMatchesTarget === 1 || isKnative === 1) ? 1 : 0;
}
