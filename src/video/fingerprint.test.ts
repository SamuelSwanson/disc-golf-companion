// @vitest-environment node
// (Node provides crypto.subtle and Blob.arrayBuffer; jsdom lacks the latter.)
import { bytesToHex, computeFingerprint, FINGERPRINT_HEAD_BYTES, formatFingerprint, sha256Hex } from "./fingerprint";

const subtle = globalThis.crypto.subtle;
const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("fingerprint", () => {
  it("bytesToHex pads bytes", () => {
    expect(bytesToHex(new Uint8Array([0, 1, 15, 16, 255]))).toBe("00010f10ff");
  });
  it("sha256Hex matches a known vector", async () => {
    expect(await sha256Hex(enc("abc"), subtle)).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("formats size-duration-hash with rounded duration", () => {
    expect(formatFingerprint(1234, 2999.6, "abcd")).toBe("1234-3000-abcd");
  });
  it("hashes only the first 1 MiB", async () => {
    const head = new Uint8Array(FINGERPRINT_HEAD_BYTES).fill(7);
    const a = new Blob([head, new Uint8Array(10).fill(1)]);
    const b = new Blob([head, new Uint8Array(10).fill(2)]);
    const fa = await computeFingerprint(a, 1000, subtle);
    const fb = await computeFingerprint(b, 1000, subtle);
    expect(fa).toBe(fb);
    expect(fa).toBe(`${FINGERPRINT_HEAD_BYTES + 10}-1000-${await sha256Hex(head.buffer as ArrayBuffer, subtle)}`);
  });
});
