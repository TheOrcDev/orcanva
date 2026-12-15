# 08. let two different models decide on their own. then make them argue

Status: done (slice 1: decision 0001, server PNG rendering, PR #19)

Fit: good (both Claude Opus 5.5 on Claude Hub and Gemini 4 Neon on Antigravity are available for true blind cross-family debate, and Orcanva has concrete expensive-to-reverse architecture forks ahead with 0 ADRs today)

## Measured baseline

- Metric:
  - Architecture Decision Records (ADRs) in the repo: **0** (no `docs/decisions/` or `plans/` directory exists).
  - Recorded blind two-model independent decisions + round-two arguments: **0**.
  - Available distinct model families: **2** — **Claude Opus 5.5** (Claude Hub) and **Gemini 4 Neon** (Antigravity).
  - Concrete expensive-to-reverse architectural decisions currently open or looming in Orcanva (identified from codebase + open PR #8 + `DEVELOPMENT.md`):
    1. **Server-side / MCP rendering architecture** (immediate — open PR `#8` already hit font/glyph/rotation divergence in `lib/export/server-png.ts` vs client Konva rendering): maintain a custom server-side SVG/Sharp/font renderer vs headless browser/Canvas rendering vs a shared pure layout IR consumed by both Konva and server export.
    2. **Collaboration conflict semantics as rich text & tables scale** (`lib/collab/sync-state.ts` + `outbox.ts`): keep whole-element row-level LWW on Neon Realtime vs introduce field/sub-element merge or CRDTs (Yjs/Automerge) for concurrent text/table edits.
    3. **Long-term client canvas engine & offline/guest storage model** (optional follow-up): Konva 2D + shared WebGL2 offscreen context vs unified WebGL/WebGPU renderer.
- Value: **0** ADRs; **0** recorded two-model debates; **2** active model families available.
- Command or tool that produced it:
  - `ls -la` (verified no `docs/` or `plans/` directory)
  - `gh pr list --state all` (inspected PR #8 findings on `lib/export/server-png.ts` & `lib/export/server-fonts.ts`)
  - Read `DEVELOPMENT.md` lines 198–227 and `lib/collab/sync-state.ts`
- Machine and input: Linux x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14
- Re-measured before slice 1 (2026-12-15, `main` at `dde86a8`):
  - ADRs: still **0**. `docs/` now exists (`docs/cross-model-review.md`, from plan 03) and so does `plans/delusional/`, but there is no `docs/decisions/` and no decision record anywhere (`find . -path ./node_modules -prune -o -iname "*adr*" -print`, `-path "*decisions*"`: nothing).
  - Recorded two-model debates: still **0**. Cross-model _reviews_ exist since plan 03 (every PR's Review block), but none is a blind decision followed by an argument.
  - Decision #1 is still open: PR #8 (`fix(mcp): export_png fonts and rotation, ...`) is still open, last updated 2026-12-07; `lib/export/server-png.ts` on `main` is 378 lines, SVG + `sharp`, with no catalog font files.
  - Antigravity (`agy`) in this worker's own shell on the worker machine: not signed in (`agy models`: "Please sign in to view available models"). Agent threads the coordinator starts on that machine are signed in, so the coordinator started the Neon side as its own fresh thread.

## Delusional target

The prompt taken literally (100x, half, every, zero):

Run a strict blind two-model decision and adversarial debate (**Claude Opus 5.5** vs **Gemini 4 Neon**) on **every** expensive-to-reverse architectural fork in Orcanva, test every factual claim against evidence, and record each ADR in the repo for the owner's final call.

Where the target is real, and where it is not (one or two lines):

This is **100% real** for 1–2 concrete, high-stakes decisions right now (starting with **Decision #1: Server/MCP PNG rendering parity** and **Decision #2: Collaboration LWW vs sub-element merge/CRDT**). Applying it to small tactical choices would violate the guardrail ("do not use it for small ones").

## Likely real gain

- **Estimated:** Prevents expensive rework on MCP/server export parity (PR #8's exact pain point) and collaboration scaling by surfacing hidden constraints (Vercel serverless size limits, font licensing/bundling, Docker Alpine image bloat, Neon HTTP transaction constraints, offline/guest behavior) before code is written — producing 2 concise ADRs (`docs/decisions/0001-*.md`, `0002-*.md`) with verified evidence for the owner to decide.

## Steps

1. **Frame Decision #1 (and #2) as crisp, constraint-backed briefs.** Write each decision as one question with hard verified constraints from the repo (Vercel + Alpine Docker `output: "standalone"` target, 40 Google Fonts + curved text + WebGL filters/effects + tables, Neon HTTP no interactive transactions, zero-cost open-source hosting). Confirm with the owner which 1–2 decisions to debate first.
2. **Round 1 — Blind independent positions (fresh sessions, zero shared context).**
   - Give the exact same brief to **Claude Opus 5.5** (fresh Claude Hub session) and **Gemini 4 Neon** (fresh Antigravity session) independently.
   - Neither model sees the other's answer. Record both full proposals, trade-offs, and key factual claims verbatim.
3. **Round 2 — Cross-examination / strongest objections.**
   - Show Claude Opus 5.5's answer to Gemini 4 Neon and ask for its strongest objections and failure modes; show Gemini 4 Neon's answer to Claude Opus 5.5 and ask for the same.
   - Record what changed, which assumptions collapsed, and what concrete factual claims remain disputed.
4. **Verify disputed factual claims against real evidence.** Test every material claim (e.g., actual Docker image size delta, serverless bundle limit, `resvg`/Sharp/Canvas/Playwright font-shaping support for Anton/curved text/RTL, Neon Realtime payload limits) using commands or primary documentation — never accept a confident model's assertion unverified.
5. **Write the ADR(s) under `docs/decisions/` and stop for the owner's call.** Record the question, both Round 1 positions, Round 2 objections, verified evidence, rejected options, and recommended pick — clearly leaving the final decision to the repo owner.

## Risks and guardrails

- Risk: Context contamination (passing one model's framing into the other's Round 1 prompt), both models hallucinating the same library limitation without verification, or debating a trivial decision not worth the ceremony.
- Guardrail (from `references/08-two-models-argue.md`):
  - **Fresh sessions** with zero shared context for Round 1.
  - **Different model families** (**Claude Opus 5.5** vs **Gemini 4 Neon**).
  - **Check arguments against evidence** — run a real check or cite primary docs for every material claim.
  - **The owner makes the final call**; models advise.
  - **Write the decision down** in the repo (what, why, what was rejected).
  - **Only for decisions expensive to reverse** — never for small choices.
- Rollback: Pure markdown ADRs in `docs/decisions/`; zero runtime code changed.

## Effort

**S** — Running two fresh cross-model sessions + one objection round + fact-checking 3–5 concrete technical claims per decision takes minimal time and yields high architectural clarity.

## Proof to show when done

- Before: `0` ADRs and `0` recorded cross-model debates in the repo.
- After: `docs/decisions/0001-<slug>.md` (and `0002` if approved) containing verbatim Round 1 positions from Claude Opus 5.5 and Gemini 4 Neon, Round 2 objections, command/doc verification results for disputed claims, and options ready for owner sign-off.
- Test that fails on the old code: Not a code bugfix — verification is the empirical evidence log disproving or confirming every contested factual claim from Round 2 (e.g., reproducing a concrete rendering/font/bundle failure case).
- Reviewer (different model) and findings: Inherently cross-checked by both Claude Opus 5.5 and Gemini 4 Neon; each model audits the final ADR summary to verify its objections and evidence were faithfully represented.

## Ledger

### Slice 1: decision 0001, server PNG rendering

Record: [`docs/decisions/0001-server-png-rendering.md`](../../docs/decisions/0001-server-png-rendering.md). The brief and the four answers are kept word for word next to it in [`docs/decisions/0001/`](../../docs/decisions/0001/). No rendering code changed.

- Round 1, blind. Claude Opus 5.5 ran as a fresh subagent; Gemini 4 Neon ran as a fresh agent thread started by the coordinator. Each got only the brief and a read-only `dde86a8` checkout, and the Opus answer was kept out of every checkout until Neon's was written.
  - Opus picked **B**: headless Chromium runs the editor's own `StaticPage`.
  - Neon picked **Konva-free shared Canvas 2D painters** on `@napi-rs/canvas`.
  - Both had medium confidence. Both rejected A (patching `server-png.ts`).
- Round 2. Each model, in its own Round 1 session, got the other's answer.
  - Neither changed its pick.
  - Opus added a fallback, **Konva ≥ 10.10 on `@napi-rs/canvas`**, after learning from Neon that Konva now has a napi backend and that the stdio MCP server has no Next server.
  - Neon added `fitTextElement` / `fitRows` before painting, after learning from Opus that text and tables auto-fit after mount.
- Facts that surfaced or gained weight in the argument:
  - The stdio MCP server has no Next server (Opus named the cost in Round 1; Neon showed it matters more).
  - `StaticPage` outside the editor doesn't wait for its images.
  - Filters silently drop without WebGL2, so B depends on SwiftShader (Opus had the fact, not the risk).
  - Konva's transforms, clipping and opacity would have to be redone by a Konva-free painter.
  - The blur samples mipmaps.
  - Google Fonts slices faces by `unicode-range`.
- Fact checks: **17** disputed or load-bearing claims, each checked by reading the code, running something on the worker machine, or a primary source. Graded by side (25 claims): **Opus 6 right, 3 partly, 1 wrong** (row 8: B is "mostly plumbing"); **Neon 10 right, 4 partly, 1 wrong** (row 1: Vercel bundle headroom for `@sparticuz/chromium`). Row 7 (browser calls to inject) is partly right on both sides: the shared painter's own surface is 5 `document.*` calls and 1 guarded check, plus browser-only constructors (`ImageData`, `Path2D`, `DOMMatrix`, `instanceof HTMLImageElement`) that neither counted. Neon said about 4; Opus said 29, counting every browser-only call in those libraries.
  - Measured: `@sparticuz/chromium` is 76.5 MB in the bundle and about 230 MB unpacked into `/tmp`. Alpine `chromium` on v3.24 is 322.3 MiB as a package, but adding it to the runner in Docker grows the image by **860 MiB and 233 packages** (x86_64). `@napi-rs/canvas` musl/arm64 binaries are 28–36 MB.
  - Two `export_png` defects on `main` that nobody had reported:
    - Rounded image corners are ignored. Rendered with the repo's sharp (librsvg 2.63.2): `clip-path="inset(...)"` leaves the corner red, while a real `<clipPath>` control clips it.
    - Headerless tables stripe the wrong rows, and a table with no stripe colour loses its row fill with or without a header. Found by reading.
- Audit: Opus checked that the record states its position fairly and found 2 misstatements (credit for the stdio and WebGL2 points), both corrected. Neon's audit, its review of PR #19, was NOT PASS. It found 2 major defects (row 7 graded too harshly against Neon, and propagated; a one-sided error tally plus a spike list that left out Neon's pick) and 4 minor ones (row 3 judged on the package size alone; missing credit and option costs; README column; row 15 precision). All were fixed in the same PR. Re-measuring row 3 in Docker showed both models had underestimated the size.
- Not measurable here, and these decide between the options left: cold start on a Vercel Preview; WebGL2 inside serverless and Alpine Chromium; Skia vs Chrome text metrics across the 40 families; CPU filter time at 4096 × 4096.
- The owner's call (the record decides nothing):
  - Whether to prototype first (both models recommend a one-day spike per candidate).
  - Which candidates the spike covers.
  - What to do with PR #8 in the meantime.

## Result (fill in after the run)

```
Prompt: let two different models decide on their own. then make them argue
Baseline: 0 decision records, 0 recorded blind two-model debates (main dde86a8)
After: 1 decision record (docs/decisions/0001, server PNG rendering): 2 blind rounds by Claude Opus 5.5 and Gemini 4 Neon, 4 answers kept word for word, 17 rows of claims checked (25 claims graded by side), 2 export_png defects found on main
Target: every expensive-to-reverse decision argued blind and recorded. Real gain: 1 decision of the 2 the plan named, not every one; it is argued and recorded, not decided (the owner's call)
Why the gap: one slice; decision #2 (collab conflict semantics) was not argued; the deciding numbers need a Vercel deployment and a prototype
Reviewed by: Gemini 4 Neon, findings closed: 6 (PR #19: 2 major, 4 minor), plus 2 from Opus's own fairness audit
Tests added: none (a decision record, not a fix); the evidence log is the 17-row fact-check table; fail on old code: n/a
```

- After value: **1** decision record in the repo (from 0), with an index and the method (`docs/decisions/README.md`). **1** recorded blind two-model debate (from 0): Round 1 in fresh sessions, Round 2 with each model shown the other's answer, both picks unchanged. **17** rows of disputed or load-bearing claims checked by reading the code, running something on the worker machine, or a primary source. Graded by side: Opus 6 right, 3 partly, 1 wrong; Neon 10 right, 4 partly, 1 wrong.
- What the argument changed:
  - Neither model changed its pick. Opus added a fallback, Konva ≥ 10.10 on `@napi-rs/canvas`, after Neon pointed out Konva's new napi backend and the stdio server.
  - The fact checks overturned one claim from each side: Neon's Vercel bundle-headroom claim, and Opus's "mostly plumbing". They also measured a Docker cost for B (+860 MiB, 233 packages) larger than either model said.
- Found on `main` along the way (follow-ups, not fixed in this docs-only plan):
  - `export_png` ignores rounded image corners. librsvg ignores `clip-path="inset(...)"`, measured with a control.
  - Headerless tables stripe the wrong rows, and a table with no stripe colour loses its row fill.
- Real gain vs target: the target was every expensive-to-reverse decision. Real: 1 of the 2 the plan named (server PNG rendering), argued and recorded but not decided, as the method requires.
- Why the gap: the plan ran as one slice. Decision #2 (collaboration conflict semantics: row-level last-writer-wins vs field merge or CRDTs) was not argued. The numbers that would decide decision #1 (cold start on Vercel, WebGL2 in serverless Chromium, Skia vs Chrome text metrics, CPU filter time at 4K) need a deployment and a prototype, which aren't available here.
- Review findings closed:
  - Opus's audit of how the record describes it: 2 misstatements (credit for the stdio and WebGL2 points), fixed.
  - Neon's review of PR #19: NOT PASS with 2 major findings (row 7 graded against Neon; a one-sided tally and a spike list without Neon's pick) and 4 minor ones (row 3's size, missing credit and option costs, a README column, row 15 precision), all fixed. Re-review: PASS, 0 findings.
  - Both reviews found errors in the moderator's work, the same family as one adviser. A cross-family check of the record mattered as much as the debate.
- Tests added: none. This plan writes a decision record; its proof is the evidence log (17 fact-check rows, each with its command or source) and the four word-for-word answers.
- Follow-ups:
  - The owner's call on decision 0001: whether to prototype, which candidates, and PR #8 in the meantime. It's being asked separately.
  - Fix the two `export_png` defects (rows 6 and 15 of the record).
  - Decision #2 (collaboration conflict semantics), argued the same way, if the owner wants it.
