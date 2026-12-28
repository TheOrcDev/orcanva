// Runs `task` once the page has loaded and gone quiet, for work a first
// visit shouldn't wait on. One stalled picture holds "load" back for as long
// as it stalls: with a `limit`, the task stops waiting for it after that many
// milliseconds. Returns a cancel for effect cleanup.
export const afterLoad = (task: () => void, limit?: number): (() => void) => {
  const waiting = new AbortController();
  let limitTimer: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;

  // Safari has no requestIdleCallback. The page has loaded by now, so the next
  // task is late enough; a longer wait would hide the account corner for as
  // long on every full page load.
  const whenIdle = () => {
    waiting.abort();
    clearTimeout(limitTimer);
    if ("requestIdleCallback" in window) {
      idle = window.requestIdleCallback(task, { timeout: 3000 });
    } else {
      timer = setTimeout(task, 0);
    }
  };

  if (document.readyState === "complete") {
    whenIdle();
  } else {
    window.addEventListener("load", whenIdle, { signal: waiting.signal });
    if (limit !== undefined) {
      limitTimer = setTimeout(whenIdle, limit);
    }
  }

  return () => {
    waiting.abort();
    clearTimeout(limitTimer);
    clearTimeout(timer);
    if (idle !== undefined) {
      window.cancelIdleCallback(idle);
    }
  };
};
