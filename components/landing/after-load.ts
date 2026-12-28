// Runs `task` once the page has loaded and gone quiet, for work a first
// visit shouldn't wait on. Returns a cancel for effect cleanup.
export const afterLoad = (task: () => void): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;

  // Safari has no requestIdleCallback
  const whenIdle = () => {
    if ("requestIdleCallback" in window) {
      idle = window.requestIdleCallback(task, { timeout: 3000 });
    } else {
      timer = setTimeout(task, 1000);
    }
  };

  if (document.readyState === "complete") {
    whenIdle();
  } else {
    window.addEventListener("load", whenIdle, { once: true });
  }

  return () => {
    window.removeEventListener("load", whenIdle);
    clearTimeout(timer);
    if (idle !== undefined) {
      window.cancelIdleCallback(idle);
    }
  };
};
