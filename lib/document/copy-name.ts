export const COPY_SUFFIX = " copy";
const MAX_NAME_LENGTH = 120;

// "Make a copy" names: the given name if there is one, otherwise the
// source plus " copy", trimmed to the design name limit.
export const copyDesignName = (
  sourceName: string,
  name: string | undefined
): string => {
  const chosen = name?.trim();
  if (chosen) {
    return chosen.slice(0, MAX_NAME_LENGTH);
  }
  return `${sourceName.slice(0, MAX_NAME_LENGTH - COPY_SUFFIX.length)}${COPY_SUFFIX}`;
};

// Names for designs started from one of the viewer's templates: the
// template's name and the first number no design in `taken` has, so ten made
// from one template (and their downloads, named after them) stay apart.
export const numberedDesignName = (
  templateName: string,
  taken: readonly string[]
): string => {
  const names = new Set(taken);
  let number = 0;
  let name = "";
  do {
    number += 1;
    const suffix = ` (${number})`;
    name = `${templateName.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`;
  } while (names.has(name));
  return name;
};
