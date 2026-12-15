// Joins items into sets wherever `linked` says two belong together (and
// through them, anything linked to either), keeping their order: sets come
// in the order of their first item, and items in their own order.
//
// A union-find over the items' indexes. Each lookup points every index it
// passes straight at the root, so chains stay short: without that, a long
// run of linked items (500 shapes on one page) walks the whole chain for
// every pair, and grouping grows with the cube of the count.
export const linkedSets = <T>(
  items: readonly T[],
  linked: (item: T, other: T) => boolean
): T[][] => {
  const parents = items.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parents[root] !== root) {
      root = parents[root] ?? root;
    }
    let at = index;
    while (at !== root) {
      const next = parents[at] ?? root;
      parents[at] = root;
      at = next;
    }
    return root;
  };
  for (const [index, item] of items.entries()) {
    for (const [other, candidate] of items.entries()) {
      if (
        other !== index &&
        find(index) !== find(other) &&
        linked(item, candidate)
      ) {
        parents[find(index)] = find(other);
      }
    }
  }
  const sets = new Map<number, T[]>();
  for (const [index, item] of items.entries()) {
    const root = find(index);
    const set = sets.get(root);
    if (set) {
      set.push(item);
    } else {
      sets.set(root, [item]);
    }
  }
  return [...sets.values()];
};
