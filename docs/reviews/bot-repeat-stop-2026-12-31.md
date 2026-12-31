# Bot: stop accepting an offer that keeps coming back (2026-12-31)

Random decks packed with newly read cards found three games that never ended. In two, a pair of
heuristic bots raised each other's life bid by 1 without limit (Mages' Contest). In the third, two
Lucy MacLeans handed token copies back and forth until the engine stopped the game.

## Root cause

An "accept" option scores above "decline" (`decline` is worth 0), and nothing counted how often the
same offer had come back or what a bid would cost. An offer that repeats, or a bid with no ceiling,
was accepted every time.

## What ships

`repeatStop`, in two parts:

- The bot declines an offer it has already accepted 25 times this turn (`offerRepeatLimit`).
- It bids life only up to a quarter of its life total (`lifeBidShare`).

The policy version is bumped.

Position: `let-the-bid-stand`, a life bid that is already past what the bot should pay.

## Gate (ADR 0043)

- **Bench, 8 seeds** (`local-heuristic` against the version before): PASS, +1.2 points overall. The
  new position goes from 30% to 100% and no position is lower.
- **League, 100 games** (`fixed` against `fixed-before-repeat-stop`, seed `repeat93`): 49 to 49,
  none halted, two timed out. Win rate 0.50, interval 0.40 to 0.60: no measurable difference.
- The two timeouts are one deck pairing with the seats swapped. Both arms hit it: the cause was the
  mana planner replaying Treasures one at a time beside a Mox Amber, fixed separately.
- The three games now end.
