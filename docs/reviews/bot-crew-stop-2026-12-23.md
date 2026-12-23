# Bot: stop tapping once a Vehicle is crewed (2026-12-23)

Random game `rnd-668` ran past three minutes. The heuristic bot was crewing Adventurer's Airship
(crew 2) with its whole army, more than a hundred creatures, one decision each.

## Root cause

Crew taps any number of creatures (CR 702.122a), so the engine keeps offering `tapCost` options
after the crew's power is met, plus a "Stop tapping creatures" `decline`. `choiceValue` scores a
`decline` at 0 and a cheap creature's tap above 0, so the bot stopped only when it ran out of cheap
creatures.

## What ships

`crewStop`: a `tapCost` offered beside a `decline` scores below it. Crew is the only tap cost that
offers a `decline`, and only once the cost is paid. The policy version is bumped.

Position: `crew-with-two-not-the-team`, Night Scythe crewed by Grizzly Bears with Kalonian Tusker and
Serra Angel still untapped.

## Gate (ADR 0043)

- **Bench, 8 seeds** (`local-heuristic` against `local-heuristic-before-crew-stop`): PASS, +1.7
  points overall. The new position goes from 0% to 100% and no position is lower.
- **League, 100 games** (`fixed` against `fixed-before-crew-stop`): 50 to 48, two halted. Win rate
  0.51, interval 0.41 to 0.61: no measurable difference.
- `rnd-668` now ends on turn 41 after 246 decisions, in 6 seconds.
