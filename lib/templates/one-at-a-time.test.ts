import { expect, it } from "vitest";

import { createTurn } from "@/lib/templates/one-at-a-time";

const card = {};
const otherCard = {};

it("lets a double click through once, even before anything rendered", () => {
  const turn = createTurn();
  expect([turn.take(card), turn.take(card)]).toEqual([true, false]);
});

it("keeps everyone else out until the one who has the turn is done", () => {
  const turn = createTurn();
  turn.take(card);
  expect(turn.take(otherCard)).toBe(false);
  // A card that never had the turn unmounting, or finishing a render
  turn.release(otherCard);
  expect(turn.take(otherCard)).toBe(false);
  turn.release(card);
  expect(turn.take(otherCard)).toBe(true);
});
