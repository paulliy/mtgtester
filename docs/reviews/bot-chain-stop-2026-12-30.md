# Bot: end a Chain of Smog that can cost nobody a card (2026-12-30)

Random game `3210` ran past its 90 second limit. Three heuristic bots were passing copies of Chain of
Smog around, more than 6,000 decisions in one main phase, with no cards left to discard.

## Root cause

"Target player discards two cards. That player may copy this spell and may choose a new target for
that copy." The copy is free, so only a player's choice ends the chain. The bot had no opinion on
the offer and kept accepting it. The other Chains cost a land, mana or a card for each copy, so they
run out.

## What ships

`chainStop`: the bot refuses the copy when its own hand is empty or no opponent holds a card. A seat
then copies only after losing cards of its own, so hands shrink with every copy and the chain ends.
Card traits gain `freeDiscardChain`, which only Chain of Smog has among the pinned cards. A bot
without card knowledge applies the rule to every Chain. The policy version is bumped.

Position: `end-the-empty-chain`, a Chain of Smog aimed at P1 with every hand empty.

## Gate (ADR 0043)

- **Bench, 8 seeds** (`local-heuristic` against `local-heuristic-before-chain-stop`): PASS, +1.2
  points overall. The new position goes from 30% to 100% and no position is lower.
- **League, 100 games** (`fixed` against `fixed-before-chain-stop`, seed `chain75`): 50 to 50, none
  halted. Win rate 0.50, interval 0.40 to 0.60: no measurable difference.
- Game `3210` now ends in 7 seconds.
