/**
 * "This ability triggers only once each turn" caps the trigger count, extra triggers included.
 *
 * CR 603.2d: an effect that makes an ability trigger additional times changes how many times it
 * triggers; the ability's own once-each-turn limit then caps that number. So Roaming Throne
 * (and every other "triggers an additional time" effect) never gets a once-each-turn ability
 * past its single firing. XMage (TriggeredAbilities.checkTrigger) and Forge
 * (TriggerHandler.limitByActivations) read it the same way.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { resolveTopOfStack } from '../src/stack/stack';
import { additionalTypedTriggerCopies } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { bolt, oracle, pumpStrict, spawn } from './fixtures';
import { castFromHand, p, pinned, pod, putPendingTriggersOnStack } from './pr10-helpers';

const batch14 = JSON.parse(
  readFileSync(new URL('./fixtures/batch14-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const raven = (): OracleCard => {
  const entry = batch14.cards.find((candidate) => candidate.card.name === 'Raven of Fell Omens');
  if (entry === undefined) throw new Error('missing pin for Raven of Fell Omens');
  return entry.card;
};

/** Roaming Throne on P1's battlefield, its creature type already chosen. */
function throne(ctx: GameContext, type: string): void {
  const permanent = spawn(ctx, 'P1', pinned('Roaming Throne'));
  permanent.chosenOption = type;
}

const pendingFrom = (ctx: GameContext, name: string): number =>
  ctx.state.pendingTriggers.filter((trigger) => trigger.sourceName === name).length;

describe('once-each-turn triggers and additional-trigger effects (CR 603.2d)', () => {
  it('once-per-turn-cap-crime — Raven of Fell Omens with Roaming Throne on Bird: one trigger, then none that turn', () => {
    const ctx = pod('once-cap-crime');
    throne(ctx, 'Bird');
    const bird = spawn(ctx, 'P1', raven());
    // The Throne does apply to the Raven: its other triggers would fire twice.
    expect(additionalTypedTriggerCopies(ctx, bird)).toBe(1);

    castFromHand(ctx, 'P1', bolt(), new Map([[0, 'P2']]));
    expect(pendingFrom(ctx, 'Raven of Fell Omens')).toBe(1);
    putPendingTriggersOnStack(ctx);
    expect(ctx.state.stack).toHaveLength(2);
    pumpStrict(resolveTopOfStack(ctx));
    expect(p(ctx, 'P1').life).toBe(41);
    expect(p(ctx, 'P2').life).toBe(39);
    pumpStrict(resolveTopOfStack(ctx));

    // A second crime the same turn triggers nothing, Throne or not.
    castFromHand(ctx, 'P1', bolt(), new Map([[0, 'P2']]));
    expect(pendingFrom(ctx, 'Raven of Fell Omens')).toBe(0);
  });

  it('once-per-turn-cap-subject — a once-each-turn enters watcher of the chosen type triggers once, not twice', () => {
    const ctx = pod('once-cap-subject');
    throne(ctx, 'Elf');
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Once Watcher',
        typeLine: 'Creature — Elf',
        power: '1',
        toughness: '1',
        oracleText:
          'Whenever another creature you control enters, you gain 1 life. This ability triggers only once each turn.',
      }),
    );
    const newcomer = (name: string) =>
      oracle({
        name,
        typeLine: 'Creature — Bear',
        manaCost: '{1}',
        cmc: 1,
        power: '2',
        toughness: '2',
      });
    castFromHand(ctx, 'P1', newcomer('Cap Bear'));
    pumpStrict(resolveTopOfStack(ctx));
    expect(pendingFrom(ctx, 'Once Watcher')).toBe(1);

    // Without the limit, the Throne doubles the same watcher (negative control).
    const control = pod('once-cap-control');
    throne(control, 'Elf');
    spawn(
      control,
      'P1',
      oracle({
        name: 'Every Watcher',
        typeLine: 'Creature — Elf',
        power: '1',
        toughness: '1',
        oracleText: 'Whenever another creature you control enters, you gain 1 life.',
      }),
    );
    castFromHand(control, 'P1', newcomer('Control Bear'));
    pumpStrict(resolveTopOfStack(control));
    expect(pendingFrom(control, 'Every Watcher')).toBe(2);
  });
});
