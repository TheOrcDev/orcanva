export const COPY_SUFFIX = " copy";

// "Make a copy" names: the given name if there is one, otherwise the
// source plus " copy", trimmed to the design name limit.
export const copyDesignName = (
  sourceName: string,
  name: string | undefined
): string => {
  const chosen = name?.trim();
  if (chosen) {
    return chosen.slice(0, 120);
  }
  return `${sourceName.slice(0, 120 - COPY_SUFFIX.length)}${COPY_SUFFIX}`;
};
