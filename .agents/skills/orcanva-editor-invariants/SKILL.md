---
name: orcanva-editor-invariants
description: Use when changing how Orcanva orders layers or pages (z-order keys, positionKey, page ids, SQL sorts), page actions (add, move, delete, duplicate), version snapshots, magic resize, or when writing a property or oracle test. Lessons from plan 07 and plan 01.
---

# Orcanva editor invariants

The rules the editor relies on without saying so, and how they broke. All 22 rules, with their checks and smallest counterexamples, are in [plan 07's ledger](../../../plans/delusional/07-find-every-hidden-rule.md).

## Rules

- Layer order is a fractional-indexing key per element (`lib/collab/positions.ts`). The server's `positionKey` must accept only keys the editor can build after, before and between. It once took `"b0"`, and every editor's next reorder beside it threw `invalid order key` (PR #15, rule 7).
- `isOrderKey` requires base 62. It once passed `"a~"`, which fractional-indexing reads as `"a0"`, so the next key sorted before it (PR #15, rule 13).
- Every SQL sort on position is position, then id, both ascending and `COLLATE "C"`, so Postgres orders like JavaScript's code-unit compare. A static test scans every source file for `ORDER BY` on position, over line breaks and in any case; a sort in `scripts/export-template.ts` once escaped it ([position-order.test.ts](../../../lib/db/position-order.test.ts), PR #15).
- A new page's id is letters, digits, `_` and `-` (`newPageIdSchema`). JavaScript and Postgres sort `"\u{10000}"` and `""` in opposite orders, so the editor and `getFirstPageId` could disagree on the first page. Stored pages keep any id, so old designs still load (PR #16, rule 10).
- Page actions are change sets that start from the page as it was, so one undo restores it. Adding puts the page right after the one asked. Deleting never removes the last page and writes out every element on it. Duplicating gives every element a fresh id in new groups ([page-actions.oracle.test.ts](../../../lib/editor/page-actions.oracle.test.ts), PR #16).
- Moving a page rewrites exactly one key, and it isn't always the moved page's: one step forward, the page it passes gets the new key. That's still the fewest possible, so it isn't a bug; don't "fix" it (PR #16, rule 15).
- A version shows each readable row exactly once: on its own page, or on the first page when its page isn't listed. Every other row is reported as skipped, never lost. A version with no page list falls back to one page like a version from before pages ([content.oracle.test.ts](../../../lib/versions/content.oracle.test.ts), PR #16 review).
- Hostile inputs come from the seeded generator in `lib/testing/random.ts`, and a failure names its seed. The seed is hashed into the start state: unhashed, seeds 1 to 300 all started near 0, so one property ran no assertions and another saw only 2-character keys ([random.test.ts](../../../lib/testing/random.test.ts), PR #15 review).
- Every property test asserts how much it exercised (keys checked, cases that turned up). A property that silently checks nothing passed review once (PR #15 review).
- A rule is proven only when its test fails on a seeded break of that rule. 6 seeded breaks passed the tests PR #15 started with, among them a `COLLATE "C"` dropped in a script and a multi-line `ORDER BY` (PR #15).
- Magic resize groups what moves together with a union-find that compresses paths (`lib/editor/linked-sets.ts`). Without compression it was cubic in the element count: 169 to 259 ms at 500 elements, now 2.3 to 3.3 ms. Output was checked identical on 180 resizes (PR #25).
- Typical designs (the templates' 3 to 15 elements) took about 0.02 ms to resize before and after that fix. Measure at the app's limits before claiming a speed-up for everyone (PR #25 review).
- New dependencies such as `fast-check` or `@tanstack/oracles` need the owner's OK. Property tests here use the repo's own generator (PR #15).

## Open questions

- Rule 8 (Q20): should the server raise its 200-character key limit, or rebalance long keys? Keys grow about one character per six swaps of two neighbouring layers. After 1,189 swaps one passes the limit, and that element's saves are refused. It's the owner's call, and it stays an `it.fails` test until then.
- Rules 12 and 22: does the live database apply the sorts the same way under concurrent writes, and does any stored page id fall outside the new-page alphabet? Both need a live Postgres. There are no credentials here, so both are unknown, not proven.
