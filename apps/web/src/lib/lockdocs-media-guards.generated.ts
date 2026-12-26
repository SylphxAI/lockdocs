// Generated from sx/lockdocs_media_guards/lockdocs_media_guards.sx — do not edit by hand.
// Verify: python3 sx/lockdocs_media_guards/generate.py --check

export function ldmPreviewSizeOk(size: number): boolean {
  return size <= 400000;
}

export function ldmAdsIdOk(digits: number, allDigits: boolean): boolean {
  return allDigits && digits >= 6 && digits <= 15;
}

export function ldmIsGoogleAdsId(value: string): boolean {
  if (!value.startsWith("AW-")) return false;
  const rest = value.slice(3);
  for (let i = 0; i < rest.length; i++) {
    const c = rest.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return ldmAdsIdOk(rest.length, true);
}

export function ldmLabelLenOk(len: number, maxLen: number): boolean {
  return len >= 1 && len <= maxLen;
}

export function ldmTokenByteOk(b: number): boolean {
  return (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || b === 95 || b === 45;
}

export function ldmIsToken(value: string, maxLen: number): boolean {
  if (!ldmLabelLenOk(value.length, maxLen)) return false;
  for (let i = 0; i < value.length; i++) {
    if (!ldmTokenByteOk(value.charCodeAt(i))) return false;
  }
  return true;
}

export function ldmLowerHexByteOk(b: number): boolean {
  return (b >= 48 && b <= 57) || (b >= 97 && b <= 102);
}

export function ldmUpperAlphaByteOk(b: number): boolean {
  return b >= 65 && b <= 90;
}

export function ldmAdsConsentOk(adStorage: boolean, adUserData: boolean): boolean {
  return adStorage && adUserData;
}
