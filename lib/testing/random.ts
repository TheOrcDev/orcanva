// Test-only: a small seeded random source for property tests, so a run is
// the same every time and a failing case can be replayed from its seed.
// No dependency: the Park-Miller generator, which is plenty for test inputs
// and needs no bitwise operators (every step is exact in a double).

export interface Random {
  /** A float in [0, 1) */
  next: () => number;
  /** An integer in [min, max], both included */
  int: (min: number, max: number) => number;
  chance: (probability: number) => boolean;
  pick: <T>(items: readonly T[]) => T;
  shuffle: <T>(items: readonly T[]) => T[];
}

const MODULUS = 2_147_483_647;
const MULTIPLIER = 48_271;

export const seededRandom = (seed: number): Random => {
  // The state must be in [1, MODULUS - 1]
  let state = (Math.abs(Math.trunc(seed)) % (MODULUS - 1)) + 1;
  const next = () => {
    state = (state * MULTIPLIER) % MODULUS;
    return (state - 1) / (MODULUS - 1);
  };
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => {
    const item = items[int(0, items.length - 1)];
    if (item === undefined) {
      throw new Error("pick from an empty list");
    }
    return item;
  };
  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = int(0, index);
      [copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
    }
    return copy;
  };
  return {
    chance: (probability) => next() < probability,
    int,
    next,
    pick,
    shuffle,
  };
};

/**
 * Runs `check` once per seed, 1 to `runs`. A failure names its seed, so it
 * can be replayed with seededRandom(seed).
 */
export const forEachSeed = (
  runs: number,
  check: (random: Random, seed: number) => void
) => {
  for (let seed = 1; seed <= runs; seed += 1) {
    try {
      check(seededRandom(seed), seed);
    } catch (error) {
      throw new Error(`Failed with seed ${seed}`, { cause: error });
    }
  }
};
