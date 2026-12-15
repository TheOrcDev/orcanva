// A cache that keeps the `limit` entries used most recently, for module
// caches whose keys come from free-form input (font sizes, CSS colours) and
// would otherwise grow for as long as the tab is open (plan 06). A Map keeps
// insertion order, so the first key is the one used longest ago.
export interface Lru<K, V> {
  get: (key: K) => V | undefined;
  set: (key: K, value: V) => void;
  readonly size: number;
}

export const lru = <K, V>(limit: number): Lru<K, V> => {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`An LRU cache needs a limit of 1 or more, not ${limit}`);
  }
  const entries = new Map<K, V>();
  return {
    get: (key) => {
      if (!entries.has(key)) {
        return;
      }
      const value = entries.get(key) as V;
      // Used now: move it to the back
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    set: (key, value) => {
      entries.delete(key);
      entries.set(key, value);
      if (entries.size > limit) {
        const oldest = entries.keys().next();
        if (!oldest.done) {
          entries.delete(oldest.value);
        }
      }
    },
    get size() {
      return entries.size;
    },
  };
};
