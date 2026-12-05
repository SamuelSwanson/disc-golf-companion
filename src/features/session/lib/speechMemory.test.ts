import { describe, expect, it } from "vitest";
import { ECHO_GRACE_MS, SpeechMemory } from "./speechMemory";

describe("SpeechMemory", () => {
  it("ignores a long phrase the coach just said, whenever it arrives", () => {
    const m = new SpeechMemory();
    m.said("Turn your back to me.", 1, 0);
    m.ended(1000);
    expect(m.isOwnVoice("turn your back to me", 60_000)).toBe(true);
  });

  it("ignores a short echo only while the coach speaks or just after", () => {
    const m = new SpeechMemory();
    m.said("Paused.", 1, 0);
    m.ended(500);
    expect(m.isOwnVoice("paused", 500 + ECHO_GRACE_MS - 1)).toBe(true);
    expect(m.isOwnVoice("paused", 500 + ECHO_GRACE_MS + 1)).toBe(false);
  });

  it("does not mistake a command for a part of a word the coach said", () => {
    const m = new SpeechMemory();
    m.said("Paused.", 1, 0);
    expect(m.isOwnVoice("pause", 10)).toBe(false);
  });

  it("matches across several recent lines joined by the recogniser", () => {
    const m = new SpeechMemory();
    m.said("Side on.", 1, 0);
    m.said("Throw one.", 1, 100);
    expect(m.isOwnVoice("side on throw one", 200)).toBe(true);
  });

  it("forgets lines older than the last few", () => {
    const m = new SpeechMemory();
    for (const t of ["one one one", "two two two", "three three three", "four four four", "five five five"]) m.said(t, 1, 0);
    expect(m.isOwnVoice("one one one", 0)).toBe(false);
    expect(m.isOwnVoice("five five five", 0)).toBe(true);
  });

  it("an empty or unheard result is never an echo", () => {
    const m = new SpeechMemory();
    m.said("Hello there", 1, 0);
    expect(m.isOwnVoice("   ", 0)).toBe(false);
  });
});
