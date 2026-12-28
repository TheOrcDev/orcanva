# The gates, and how to run each one

CI runs these on every pull request and on `main` ([ci.yml](../../../../.github/workflows/ci.yml), [review.yml](../../../../.github/workflows/review.yml)). Each runs the same way locally.

| Gate | Local command | Fails when | Added in |
| --- | --- | --- | --- |
| Lint and format | `pnpm lint` (fix with `pnpm exec ultracite fix`) | Any oxlint rule or oxfmt difference | Before plan 03 |
| Unused code | `pnpm knip` ([knip.jsonc](../../../../knip.jsonc)) | An unused file, dependency or export outside the folders it lists | PRs #28, #29 |
| Types | `pnpm typecheck` | Any TypeScript error | PR #10 |
| Tests and coverage | `pnpm test:coverage && pnpm coverage:check` | A failing test, or `lib/` or one of its directories under its floor | PRs #10, #18 |
| Production build | `pnpm build && pnpm build:check` | Sitemap, metadata, JSON-LD, the landing's hero preloads, or JavaScript sizes past their measured limits | PR #17 |
| Download formats | `pnpm formats:check` | qpdf, poppler, Info-ZIP, Python's zipfile or bsdtar reject a PDF or ZIP Orcanva writes | PR #20 |
| Metadata removal | `pnpm metadata:check` | exiftool still finds metadata after cleaning | PR #21 |
| Agent skills | `pnpm skills:check` | A skill leaks a path, address, id or secret, a link breaks, or a rule cites nothing | Plan 10 |
| Review block | `PR_BODY="$(gh pr view N --json body -q .body)" pnpm review:check` | The `## Review` block is missing, same-family, `pending` or `NOT PASS` | PR #10 |

`pnpm formats:check` needs qpdf, poppler, unzip, python3 and bsdtar; `pnpm metadata:check` needs exiftool. CI's "Format conformance" job pins its Ubuntu image, because a new image can change what those readers report.

## Proving a test fails on the old code

1. Commit the fix and its test.
2. Check out the parent's version of the fixed files only: `git checkout <fix>~1 -- <files>`.
3. Run the one test file and keep the failing output for the PR.
4. Restore the fix: `git checkout <fix> -- <files>`, then run it again to see it pass.

A test that fails only because a module it imports doesn't exist yet proves the file is new, not that the bug is caught (`5e8cd88`).

## Comparing build output

Build each commit in turn and copy `.next/static` and `.next/server` aside after each. Then compare file by file:

- `.next/static`: names and SHA-256 of every file. A changed JavaScript chunk is a behaviour change until shown otherwise.
- `.next/server/app`: prerendered HTML, RSC payloads and traces. Replace the build ID (a random 21-character token, the same in every page) and the stylesheet's file name before comparing.
- Server chunks: when their names change, compare them token by token. Module ids may differ; code may not.

The build may print an upgrade message after every stage has passed. Read the stages, not the last line.

## Timing tests that hold up in CI

The patterns from PRs #25 and #26, in [linked-sets.test.ts](../../../../lib/editor/linked-sets.test.ts) and [crc32-speed.test.ts](../../../../lib/export/crc32-speed.test.ts):

- Two workloads that should cost about the same, timed against each other: a chain against a star of the same size, or the new code against a byte-at-a-time reference.
- A few rounds taken in turn, keeping each side's quickest.
- A limit well clear of both sides' measured ratios, with those ratios written in a comment.
- Its own file, and hot-loop helpers inlined, so warm-up and coverage counting don't decide the result.
