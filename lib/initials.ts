// On its own, away from lib/collab/identity.ts: the account menu is on every
// marketing page, and importing it from there brought zod along
export const initials = (name: string): string => {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const letters =
    words.length > 1
      ? `${words[0]?.[0]}${words.at(-1)?.[0]}`
      : name.slice(0, 2);
  return letters.toUpperCase();
};
