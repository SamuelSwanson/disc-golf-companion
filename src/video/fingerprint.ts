/** File fingerprint: `${size}-${round(durationMs)}-${sha256 hex of first 1 MiB}`. */

export const FINGERPRINT_HEAD_BYTES = 1024 * 1024;

export function bytesToHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

export async function sha256Hex(data: ArrayBuffer, subtle: SubtleCrypto = globalThis.crypto.subtle): Promise<string> {
  return bytesToHex(await subtle.digest("SHA-256", data));
}

export function formatFingerprint(sizeBytes: number, durationMs: number, headSha256Hex: string): string {
  return `${sizeBytes}-${Math.round(durationMs)}-${headSha256Hex}`;
}

/** Reads the first 1 MiB of a Blob/File and returns its fingerprint. */
export async function computeFingerprint(
  file: Blob,
  durationMs: number,
  subtle: SubtleCrypto = globalThis.crypto.subtle,
): Promise<string> {
  const head = await file.slice(0, FINGERPRINT_HEAD_BYTES).arrayBuffer();
  return formatFingerprint(file.size, durationMs, await sha256Hex(head, subtle));
}
