/**
 * Issue #95 (known gap `copy-of-departed-object`): "Copies read the event object after it left;
 * there is no last-known copiable value."
 *
 * A trigger that copies its event object ("create a token that's a copy of it", "becomes a copy
 * of it") still copies it after it has left the battlefield, using its copiable values as it last
 * existed (CR 608.2h, 707.2). The event object is not a target (CR 115.10a), so its leaving does
 * not stop the ability. CR 608.2h: an effect that needs information from an object no longer in
 * the zone it was expected to be in uses that object's last known information.
 *
 * Last-known copiable values are the object's, not its card's: a Clone that entered as a copy of
 * a Dragon and then left is still copied as that Dragon (CR 707.3), not as a 0/0 Clone.
 *
 * Oracle text is the pinned EDHREC text (packages/server/fixtures/edhrec-pinned-oracle.json).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { createGame } from '../src/state/game';
import { moveObject } from '../src/state/objects';
import { effectivePT } from '../src/state/queries';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { conjure, copies, forest, gameConfig, oracle, pump, pumpStrict, spawn } from './fixtures';
import { script } from './script';

const pinnedOracle = JSON.parse(
  readFileSync(new URL('../../server/fixtures/edhrec-pinned-oracle.json', import.meta.url), 'utf8'),
) as Array<{ card: OracleCard }>;
const pinned = (name: string): OracleCard => {
  const found = pinnedOracle.find((pin) => pin.card.name === name);
  if (found === undefined) throw new Error(`Missing pinned card ${name}`);
  return found.card;
};

const MIIRYM = pinned('Miirym, Sentinel Wyrm');
const SARKHAN = pinned('Sarkhan, Soul Aflame');
const CLONE = pinned('Clone');

const wyrm = () =>
  oracle({
    name: 'Test Wyrm',
    typeLine: 'Legendary Creature — Dragon',
    manaCost: '{4}{R}',
    power: '5',
    toughness: '5',
    oracleText: 'Flying',
  });

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1, 2, 3].map(() => ({ cards: copies(3, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 4,
    phase: 'precombatMain',
    step: null,
  });
  for (const p of ctx.state.players) conjure(ctx, p.id, forest(), 'library');
  return ctx;
}

/** Put a card onto the battlefield the way the game does, so its enters triggers queue. */
function enter(ctx: GameContext, card: OracleCard): EnginePermanent {
  const obj = conjure(ctx, 'P1', card, 'hand');
  return pumpStrict(moveObject(ctx, obj, { zone: 'battlefield', controllerId: 'P1' }))
    .value as EnginePermanent;
}

/** Return it to its owner's hand before the trigger it caused resolves. */
function bounce(ctx: GameContext, permanent: EnginePermanent): void {
  pumpStrict(moveObject(ctx, permanent, { zone: 'hand' }));
}

const tokens = (ctx: GameContext) => ctx.state.battlefield.filter((p) => p.isToken);

describe('Miirym: a token copy of a Dragon that has left', () => {
  it('is modeled as a trigger-object copy', () => {
    expect(interpretCard(MIIRYM).modeled).toBe(true);
  });

  it('positive: the Dragon is bounced in response, and the token still copies it', () => {
    const ctx = pod('lki-copy-miirym-bounce');
    spawn(ctx, 'P1', MIIRYM);
    const dragon = enter(ctx, wyrm());
    bounce(ctx, dragon);
    pumpStrict(runPrioritySequence(ctx));

    const made = tokens(ctx);
    expect(made).toHaveLength(1);
    const copy = made[0]!;
    expect(copy.name).toBe('Test Wyrm');
    expect(effectivePT(ctx, copy)).toEqual({ power: 5, toughness: 5 });
    const chars = computeCharacteristics(ctx, copy);
    expect(chars.subtypes).toContain('Dragon');
    expect(chars.keywords).toContain('flying');
    // "Except the token isn't legendary" still applies to the last-known copy.
    expect(chars.supertypes).not.toContain('Legendary');
    // The Dragon itself is in its owner's hand, not back on the battlefield.
    expect(ctx.state.battlefield.filter((p) => p.name === 'Test Wyrm')).toHaveLength(1);
  });

  it('control: with the Dragon still there, exactly one copy, as before', () => {
    const ctx = pod('lki-copy-miirym-stays');
    spawn(ctx, 'P1', MIIRYM);
    enter(ctx, wyrm());
    pumpStrict(runPrioritySequence(ctx));
    expect(tokens(ctx).map((t) => t.name)).toEqual(['Test Wyrm']);
    expect(ctx.state.battlefield.filter((p) => p.name === 'Test Wyrm')).toHaveLength(2);
  });

  it('negative: a departed Clone is copied as the Dragon it copied, not as a 0/0 Clone', () => {
    expect(interpretCard(CLONE).modeled).toBe(true);
    const ctx = pod('lki-copy-miirym-clone');
    spawn(ctx, 'P1', MIIRYM);
    spawn(ctx, 'P1', wyrm());
    const cloneCard = conjure(ctx, 'P1', CLONE, 'hand');
    const clone = pump(
      moveObject(ctx, cloneCard, { zone: 'battlefield', controllerId: 'P1' }),
      script([{ prompt: 'enter as a copy', choose: 'Test Wyrm' }]),
    ).value as EnginePermanent;
    expect(clone.name).toBe('Test Wyrm');
    bounce(ctx, clone);
    pumpStrict(runPrioritySequence(ctx));

    const made = tokens(ctx);
    expect(made).toHaveLength(1);
    expect(made[0]!.name).toBe('Test Wyrm');
    expect(effectivePT(ctx, made[0]!)).toEqual({ power: 5, toughness: 5 });
    expect(ctx.state.battlefield.some((p) => p.name === 'Clone')).toBe(false);
  });

  it("negative: a non-Dragon's departure triggers nothing, so no copy is made", () => {
    const ctx = pod('lki-copy-miirym-nondragon');
    spawn(ctx, 'P1', MIIRYM);
    const bear = enter(
      ctx,
      oracle({ name: 'Test Bear', manaCost: '{1}{G}', power: '2', toughness: '2' }),
    );
    bounce(ctx, bear);
    pumpStrict(runPrioritySequence(ctx));
    expect(tokens(ctx)).toHaveLength(0);
  });
});

describe('Sarkhan, Soul Aflame: becomes a copy of a Dragon that has left', () => {
  it('positive: the Dragon is bounced in response, and Sarkhan still becomes a copy of it', () => {
    expect(interpretCard(SARKHAN).modeled).toBe(true);
    const ctx = pod('lki-become-copy-sarkhan');
    const sarkhan = spawn(ctx, 'P1', SARKHAN);
    const dragon = enter(ctx, wyrm());
    bounce(ctx, dragon);
    pump(runPrioritySequence(ctx), script([{ prompt: 'Dragon ETB copy', choose: 'Yes' }]));

    // Copy of Test Wyrm, except its name is Sarkhan, Soul Aflame and it's legendary.
    expect(sarkhan.name).toBe('Sarkhan, Soul Aflame');
    expect(effectivePT(ctx, sarkhan)).toEqual({ power: 5, toughness: 5 });
    const chars = computeCharacteristics(ctx, sarkhan);
    expect(chars.keywords).toContain('flying');
    expect(chars.supertypes).toContain('Legendary');
  });
});
