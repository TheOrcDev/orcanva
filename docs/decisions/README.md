# Decisions

Records of decisions that are expensive to reverse. Each one says what was asked, what was considered and rejected, the evidence, and who decides. Models advise; the owner makes the call.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-server-png-rendering.md) | How to render a design to PNG on the server | Proposed, waiting on the owner |

## How a decision is argued

1. Write the question as one brief, with the facts checked in the repository and the constraints.
2. Round 1: two models from different families (Claude Opus 5.5, Gemini 4 Neon) answer in fresh sessions. Neither sees the other's answer.
3. Round 2: each one gets the other's answer and gives its strongest objections, the claims it disputes, and its pick now.
4. Check every disputed or load-bearing claim against the code, a command, or a primary source. A confident model can still be wrong.
5. Write the record, and keep the brief and the answers word for word next to it (`NNNN/`). Each model checks that the record states its position fairly.

Use this only for decisions that are expensive to reverse.
