// Where a key press lands while a picture is being adjusted: in a popup
// (which owns its keys, Escape closing it), on a control that acts on Enter
// itself (a field, or a button or slider on the crop's own toolbar), or
// anywhere else (the canvas, the page)
export type CropKeyTarget = "popup" | "control" | "elsewhere";

type CropKeyAction = "commit" | "cancel";

// What a key does to the crop: Enter keeps the new framing unless a focused
// control would act on it (Cancel or Reset must not commit), and Escape
// puts it back unless a popup is closing. null leaves the key alone.
export const cropKeyAction = (
  key: string,
  target: CropKeyTarget
): CropKeyAction | null => {
  if (key === "Escape") {
    return target === "popup" ? null : "cancel";
  }
  if (key === "Enter") {
    return target === "elsewhere" ? "commit" : null;
  }
  return null;
};
