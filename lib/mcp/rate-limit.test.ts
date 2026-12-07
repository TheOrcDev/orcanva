import { describe, expect, it } from "vitest";

import { consumeTokenBudget, resetTokenBudget } from "@/lib/mcp/rate-limit";

describe("consumeTokenBudget", () => {
  it("allows a burst then refuses the rest of the window", () => {
    resetTokenBudget("a");
    const start = 1_000_000;
    for (let i = 0; i < 120; i += 1) {
      expect(consumeTokenBudget("a", start + i)).toBe(true);
    }
    expect(consumeTokenBudget("a", start + 120)).toBe(false);
    expect(consumeTokenBudget("b", start + 120)).toBe(true);
    expect(consumeTokenBudget("a", start + 60_000)).toBe(true);
  });
});
