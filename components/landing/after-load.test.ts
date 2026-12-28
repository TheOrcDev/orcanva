// PR #39 review: the account corner waited on "load" with no limit, so one
// stalled picture kept "Sign in" hidden for as long as it stalled
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { afterLoad } from "@/components/landing/after-load";

const LIMIT = 1000;

let page: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", { readyState: "interactive" });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("afterLoad", () => {
  it("stops waiting for a page that never finishes loading at its limit", () => {
    const task = vi.fn();
    afterLoad(task, LIMIT);
    vi.advanceTimersByTime(LIMIT - 1);
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(task).toHaveBeenCalledOnce();
    // A load that comes after all doesn't run it again
    page.dispatchEvent(new Event("load"));
    vi.runAllTimers();
    expect(task).toHaveBeenCalledOnce();
  });

  // The stubbed window has no requestIdleCallback, like Safari's
  it("runs once, right away, when the page loads before the limit", () => {
    const task = vi.fn();
    afterLoad(task, LIMIT);
    vi.advanceTimersByTime(100);
    page.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(task).toHaveBeenCalledOnce();
  });

  it("waits for the load, however long, without a limit", () => {
    const task = vi.fn();
    afterLoad(task);
    vi.advanceTimersByTime(60_000);
    expect(task).not.toHaveBeenCalled();
    page.dispatchEvent(new Event("load"));
    vi.runAllTimers();
    expect(task).toHaveBeenCalledOnce();
  });

  it("runs nothing once cancelled, before or after the load", () => {
    const task = vi.fn();
    afterLoad(task, LIMIT)();
    const cancel = afterLoad(task, LIMIT);
    page.dispatchEvent(new Event("load"));
    cancel();
    page.dispatchEvent(new Event("load"));
    vi.runAllTimers();
    expect(task).not.toHaveBeenCalled();
  });
});
