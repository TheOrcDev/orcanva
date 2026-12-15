// A cursor an overlay sets on the Konva stage's container while the pointer
// is over one of its shapes. It remembers the container it set, so the
// overlay can put the cursor back when it unmounts mid-hover (Enter or
// Escape ending an adjustment): its shape never hears the pointer leave,
// and by then its ref to the stage is gone.
interface CursorTarget {
  style: { cursor: string };
}

interface StageCursor {
  // Sets `cursor` ("" for the default) on `container`, if there is one
  set: (container: CursorTarget | null | undefined, cursor: string) => void;
  // Puts back the default if this set one and it's still set
  reset: () => void;
}

export const createStageCursor = (): StageCursor => {
  let target: CursorTarget | null = null;
  let applied = "";
  return {
    reset: () => {
      if (target && applied && target.style.cursor === applied) {
        target.style.cursor = "";
      }
      target = null;
      applied = "";
    },
    set: (container, cursor) => {
      if (!container) {
        return;
      }
      container.style.cursor = cursor;
      target = cursor ? container : null;
      applied = cursor;
    },
  };
};
