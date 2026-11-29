# Compact tactician observation: ablation, first pass (2026-11-29)

Each of the compact observation's rewrites was tested on its own, on own-turn priority decisions
where a spell or ability can be used. The decisions come from `compact-ab collect` (six offline
games, deterministic). Each arm was asked of Claude Haiku 5.5 through OpenRouter, using the table
seat configuration.

The run stopped after 144 of 420 points: the OpenRouter account ran out of credit (HTTP 402).
Spend was $0.53. `finished-points.txt` lists the 144 points where every arm answered.

"Differs from full" is how often the arm's answer differs from the two full answers in the
same-decision A/B; pass, pass-and-yield and yield count as one answer. `full3` is a fresh full
call in the ablation run, the drift baseline for the other arms.

| Arm                                                     | Differs from full | Prompt tokens saved |
| ------------------------------------------------------- | ----------------- | ------------------- |
| full3 (fresh full call)                                 | 4.3%              | —                   |
| trim: untapped flag and basic type lines dropped        | 5.0%              | 4.6%                |
| log: turn-structure and mana lines filtered             | 6.3%              | 3.4%                |
| graveyard: opponents' graveyards as names               | 6.4%              | 1.9%                |
| actions: action data trimmed                            | 6.6%              | 3.0%                |
| group: battlefield by seat, identical permanents merged | 7.3%              | 8.2%                |
| all five together                                       | 7.9%              | 19.0%               |

Every arm is inside the noise at this sample size (95% intervals about ±3 points). The remaining
276 points are left to a run on the Messages API with its own in-run baseline:

    bun run packages/server/src/cli/compact-ab.ts collect --out points.jsonl
    bun run packages/server/src/cli/compact-ab.ts ablate --in-run-baseline --via anthropic \
      --own-priority --points points.jsonl \
      --skip docs/reviews/compact-ablation-2026-11-29/finished-points.txt \
      --out ablation-anthropic.jsonl --max-usd 2
    bun run packages/server/src/cli/compact-ab.ts ablation-report --points points.jsonl \
      --answers ablation-anthropic.jsonl
