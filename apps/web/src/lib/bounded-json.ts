export const BODY_TOO_LARGE = Symbol("body_too_large");

export async function readBoundedText(request: Request, limit: number): Promise<string | typeof BODY_TOO_LARGE | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const parsed = Number(declared);
    if (Number.isFinite(parsed) && parsed > limit) {
      await request.body?.cancel().catch(() => {});
      return BODY_TOO_LARGE;
    }
  }
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        return BODY_TOO_LARGE;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function boundedJson(request: Request, limit: number): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return null;
  const raw = await readBoundedText(request, limit);
  if (raw === null || raw === BODY_TOO_LARGE) return null;
  try {
    const data = JSON.parse(raw);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}
