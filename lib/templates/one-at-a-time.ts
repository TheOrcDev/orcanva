// One new design at a time, across everything on the page that makes one:
// each template's card and the New design dialog. React disables the button
// that was pressed, but only once it has rendered, and only that button.
interface Turn {
  // Whether `holder` may go ahead; no while anyone has the turn
  take: (holder: object) => boolean;
  // Gives it back; does nothing for anyone but the one who has it
  release: (holder: object) => void;
}

export const createTurn = (): Turn => {
  let current: object | null = null;
  return {
    release: (holder) => {
      if (current === holder) {
        current = null;
      }
    },
    take: (holder) => {
      if (current !== null) {
        return false;
      }
      current = holder;
      return true;
    },
  };
};
