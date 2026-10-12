import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePlayback, type Presentation } from "./usePlayback";

type FrameCb = (now: number, meta: { mediaTime: number }) => void;

/** A <video> whose presentation we drive by hand. */
function fakeVideo(opts: { rvfc: boolean }) {
  const v = document.createElement("video");
  let time = 0;
  let pending: FrameCb[] = [];
  const state = { seeking: false, paused: true, readyState: 0 };
  Object.defineProperty(v, "currentTime", {
    get: () => time,
    set: (t: number) => {
      time = t;
      state.seeking = true;
      v.dispatchEvent(new Event("seeking"));
    },
  });
  Object.defineProperty(v, "seeking", { get: () => state.seeking });
  Object.defineProperty(v, "paused", { get: () => state.paused });
  Object.defineProperty(v, "readyState", { get: () => state.readyState });
  v.play = vi.fn(async () => {
    state.paused = false;
  });
  v.pause = vi.fn(() => {
    state.paused = true;
  });
  if (opts.rvfc) {
    Object.assign(v, {
      requestVideoFrameCallback: (cb: FrameCb) => {
        pending.push(cb);
        return pending.length;
      },
      cancelVideoFrameCallback: () => {},
    });
  } else {
    Object.assign(v, { requestVideoFrameCallback: undefined });
  }
  return {
    v,
    /** Present a picture with this media time (fires pending frame callbacks). */
    present(mediaTimeSec: number) {
      const cbs = pending;
      pending = [];
      for (const cb of cbs) cb(performance.now(), { mediaTime: mediaTimeSec });
    },
    finishSeek() {
      state.seeking = false;
      v.dispatchEvent(new Event("seeked"));
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("usePlayback with a video", () => {
  it("follows the pose frame drawn for each presented picture during playback", () => {
    const fake = fakeVideo({ rvfc: true });
    const { result } = renderHook(() => usePlayback({ fps: 60, frameCount: 100, hasVideo: true }));
    const seen: Presentation[] = [];
    act(() => {
      result.current.bindVideo(fake.v);
    });
    act(() => {
      // Pretend the overlay matched pose frame 40 for every picture.
      result.current.setPresentHandler?.((p) => {
        seen.push(p);
        return 40;
      });
      result.current.play();
    });
    act(() => fake.present(0.6));
    expect(seen.at(-1)?.source).toBe("rvfc");
    expect(seen.at(-1)?.mediaTimeMs).toBeCloseTo(600);
    expect(seen.at(-1)?.playing).toBe(true);
    expect(result.current.frame).toBe(40);
  });

  it("without a pose match, maps the presented time with the mid-frame-consistent formula", () => {
    const fake = fakeVideo({ rvfc: true });
    const { result } = renderHook(() => usePlayback({ fps: 60, frameCount: 100, hasVideo: true }));
    act(() => result.current.bindVideo(fake.v));
    act(() => {
      result.current.setPresentHandler?.(() => null);
      result.current.play();
    });
    // First frame at 12 ms: picture PTS 162 ms is what seeking to frame 10 shows.
    act(() => fake.present(0.162));
    expect(result.current.frame).toBe(10);
  });

  it("keeps the requested frame after a seek and doesn't stall stepping", () => {
    const fake = fakeVideo({ rvfc: true });
    const { result } = renderHook(() => usePlayback({ fps: 60, frameCount: 100, hasVideo: true }));
    act(() => result.current.bindVideo(fake.v));
    const handler = vi.fn((p: Presentation) => p.targetFrame - 1); // overlay says "previous frame"
    act(() => result.current.setPresentHandler?.(handler));
    act(() => result.current.seek(20));
    expect(fake.v.currentTime).toBeCloseTo(20.5 / 60);
    expect(handler).not.toHaveBeenCalled(); // nothing redrawn before the new picture is shown
    act(() => fake.present(20 / 60));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(result.current.frame).toBe(19); // shows what is drawn
    act(() => result.current.step(1));
    expect(fake.v.currentTime).toBeCloseTo(21.5 / 60); // steps from the target, not the drawn frame
  });

  it("falls back to currentTime after 'seeked' when no frame callback arrives", () => {
    vi.useFakeTimers();
    const fake = fakeVideo({ rvfc: true });
    const { result } = renderHook(() => usePlayback({ fps: 60, frameCount: 100, hasVideo: true }));
    act(() => result.current.bindVideo(fake.v));
    const handler = vi.fn(() => null);
    act(() => result.current.setPresentHandler?.(handler));
    act(() => result.current.seek(5));
    act(() => fake.finishSeek());
    expect(handler).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ source: "seeked", targetFrame: 5 }));
    expect(result.current.frame).toBe(5);
  });

  it("uses 'seeked' immediately without requestVideoFrameCallback", () => {
    const fake = fakeVideo({ rvfc: false });
    const { result } = renderHook(() => usePlayback({ fps: 30, frameCount: 50, hasVideo: true }));
    act(() => result.current.bindVideo(fake.v));
    const handler = vi.fn(() => 7);
    act(() => result.current.setPresentHandler?.(handler));
    act(() => result.current.seek(7));
    act(() => fake.finishSeek());
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ source: "seeked" }));
    expect(result.current.frame).toBe(7);
  });
});

describe("usePlayback skeleton-only replay", () => {
  it("still steps by frame index", () => {
    const { result } = renderHook(() => usePlayback({ fps: 60, frameCount: 30, hasVideo: false }));
    act(() => result.current.seek(5));
    act(() => result.current.step(3));
    expect(result.current.frame).toBe(8);
    act(() => result.current.step(-100));
    expect(result.current.frame).toBe(0);
  });
});
