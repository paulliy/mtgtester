/**
 * Batch 14 readings:
 * - "when you cycle this card, …" (Titanoth Rex, Krosan Tusker, Vizier of Tumbling Sands): the
 *   card's own trigger, from the zone it was cycled to (CR 702.29c), above the cycling draw;
 * - "whenever you cycle another card, …" (Drannith Stinger, Flourishing Fox): a discard that pays
 *   a cycling cost, and only that;
 * - "whenever you cycle or discard (another) card, …" (Curator of Mysteries, Drake Haven): the
 *   discard trigger, once per cycled card (CR 702.29d);
 * - "whenever you commit a crime, …" (Raven of Fell Omens, Hardbristle Bandit, Deepmuck
 *   Desperado): a spell or ability that targets an opponent, what they control, or a card in their
 *   graveyard (CR 700.13), with "this ability triggers only once each turn";
 * - "when you cast this spell, …" (Desolation Twin): the spell's own trigger from the stack.
 * The normal cast and activation paths for one card of each are in the scenario files named in
 * the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { discardCard, playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import {
  bear,
  bolt,
  conjure,
  copies,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch14-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(20, island) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}

const lands = (ctx: GameContext, color: string, n: number, seat: 'P1' | 'P2' = 'P1'): void => {
  for (let i = 0; i < n; i++)
    spawn(
      ctx,
      seat,
      oracle({
        name: `Cost Land ${seat}${color}${i}`,
        typeLine: 'Land',
        oracleText: `{T}: Add {${color}}.`,
      }),
    );
};

function act(
  ctx: GameContext,
  seat: 'P1' | 'P2',
  sourceId: string,
  kind: 'castSpell' | 'activateAbility',
  targets: Map<number, string> = new Map(),
) {
  const player = playerById(ctx, seat);
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === kind && payload.objectId === sourceId;
  });
  expect(option, `${kind} ${sourceId}`).toBeDefined();
  return applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
    index: 0,
    targets,
  });
}

/** Cycle a hand card through its normal priority action. */
const cycle = (ctx: GameContext, seat: 'P1' | 'P2', cardId: string) =>
  pumpStrict(act(ctx, seat, cardId, 'activateAbility'));

const stackNames = (ctx: GameContext): string[] =>
  ctx.state.stack.map((entry) => entry.description);

describe('batch 14: cycle triggers, cycle-or-discard, crimes, cast-this-spell triggers', () => {
  it('batch14-parse — the pinned cards read their new shapes; the lines they cannot read stay out', () => {
    for (const name of [
      'Titanoth Rex',
      'Krosan Tusker',
      'Vizier of Tumbling Sands',
      'Void Beckoner',
      'Splendor Mare',
      'Drannith Stinger',
      'Flourishing Fox',
      'Curator of Mysteries',
      'Drake Haven',
      'Faith of the Devoted',
      'Archfiend of Ifnir',
      'Hardbristle Bandit',
      'Raven of Fell Omens',
      'Deepmuck Desperado',
      'Freestrider Lookout',
      'Desolation Twin',
      'Forsaken Miner',
      'Decree of Justice',
      'Hydroid Krasis',
    ])
      expect(interpretCard(pinned(name)).modeled, name).toBe(true);
    // "For the first time each turn" is not "only once each turn": it reads as its own event.
    expect(interpretCard(pinned('Valiant Rescuer')).triggers[0]?.trigger).toEqual({
      when: 'discardsCard',
      player: 'you',
      filter: { kind: 'other' },
      cycled: true,
      firstCycleThisTurn: true,
    });
    expect(interpretCard(pinned('Titanoth Rex')).triggers[0]?.trigger).toEqual({
      when: 'discardsCard',
      player: 'you',
      filter: { kind: 'self' },
      cycled: true,
    });
    expect(interpretCard(pinned('Curator of Mysteries')).triggers[0]?.trigger).toEqual({
      when: 'discardsCard',
      player: 'you',
      filter: { kind: 'other' },
    });
    expect(interpretCard(pinned('Raven of Fell Omens')).triggers[0]?.trigger).toEqual({
      when: 'commitsCrime',
      player: 'you',
      oncePerTurn: true,
    });
    expect(interpretCard(pinned('Desolation Twin')).triggers[0]?.trigger).toEqual({
      when: 'castsSpell',
      caster: 'you',
      filter: { kind: 'self' },
    });
  });

  it('batch14-titanoth-rex — Titanoth Rex: cycling it triggers from the graveyard, above the cycling draw', () => {
    const ctx = pod('titanoth');
    lands(ctx, 'G', 2);
    const ownBear = spawn(ctx, 'P1', bear());
    spawn(ctx, 'P2', bear());
    const rex = conjure(ctx, 'P1', pinned('Titanoth Rex'), 'hand');
    const handBefore = playerById(ctx, 'P1').hand.length;
    cycle(ctx, 'P1', rex.id);
    expect(playerById(ctx, 'P1').graveyard.map((card) => card.name)).toEqual(['Titanoth Rex']);
    // Its only legal target is the creature you control, so the target is chosen for you.
    pumpStrict(priorityCheckpoint(ctx));
    // The trigger is on top of the cycling ability: it resolves first.
    expect(ctx.state.stack).toHaveLength(2);
    expect(stackNames(ctx)[1]).toMatch(/trample counter/i);
    pumpStrict(resolveTopOfStack(ctx));
    expect(ownBear.counters['trample']).toBe(1);
    expect(playerById(ctx, 'P1').hand.length).toBe(handBefore - 1);
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P1').hand.length).toBe(handBefore);
  });

  it('batch14-discard-not-cycle — Titanoth Rex: discarding it to an effect is not cycling it', () => {
    const ctx = pod('titanoth-discard');
    spawn(ctx, 'P1', bear());
    const rex = conjure(ctx, 'P1', pinned('Titanoth Rex'), 'hand');
    pumpStrict(discardCard(ctx, rex, 'P1', 'effect'));
    expect(ctx.state.pendingTriggers).toHaveLength(0);
  });

  it('batch14-drannith-stinger — Drannith Stinger: cycling another card deals 1 to each opponent; other discards and opponents cycling do not', () => {
    const ctx = pod('stinger');
    lands(ctx, 'G', 4);
    lands(ctx, 'G', 3, 'P2');
    spawn(ctx, 'P1', pinned('Drannith Stinger'));
    const tusker = conjure(ctx, 'P1', pinned('Krosan Tusker'), 'hand');
    cycle(ctx, 'P1', tusker.id);
    // The Stinger and Tusker's own "you may search" trigger.
    expect(ctx.state.pendingTriggers.map((trigger) => trigger.sourceName).sort()).toEqual([
      'Drannith Stinger',
      'Krosan Tusker',
    ]);
    // Tusker's trigger goes on the stack first, so the Stinger's resolves first.
    pump(priorityCheckpoint(ctx), script([{ prompt: /simultaneously/, choose: /^Krosan Tusker/ }]));
    expect(stackNames(ctx).at(-1)).toMatch(/1 damage to each opponent/);
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P2').life).toBe(39);
    // A discard to an effect, and an opponent's cycling, are not "you cycle".
    pumpStrict(discardCard(ctx, conjure(ctx, 'P1', bear(), 'hand'), 'P1', 'effect'));
    const rivalTusker = conjure(ctx, 'P2', pinned('Krosan Tusker'), 'hand');
    cycle(ctx, 'P2', rivalTusker.id);
    expect(
      ctx.state.pendingTriggers.filter((trigger) => trigger.sourceName === 'Drannith Stinger'),
    ).toHaveLength(0);
  });

  it('batch14-curator — Curator of Mysteries: one cycled card is one discard, so one scry', () => {
    const ctx = pod('curator');
    lands(ctx, 'G', 4);
    spawn(ctx, 'P1', pinned('Curator of Mysteries'));
    const tusker = conjure(ctx, 'P1', pinned('Krosan Tusker'), 'hand');
    cycle(ctx, 'P1', tusker.id);
    expect(
      ctx.state.pendingTriggers.filter((trigger) => trigger.sourceName === 'Curator of Mysteries'),
    ).toHaveLength(1);
    // Cycling the Curator itself is not "another card".
    const ctx2 = pod('curator-self');
    lands(ctx2, 'U', 2);
    spawn(ctx2, 'P1', pinned('Curator of Mysteries'));
    const curator = conjure(ctx2, 'P1', pinned('Curator of Mysteries'), 'hand');
    cycle(ctx2, 'P1', curator.id);
    // The battlefield Curator sees another card (the hand copy) being cycled.
    expect(ctx2.state.pendingTriggers).toHaveLength(1);
  });

  it('batch14-raven — Raven of Fell Omens: a spell targeting an opponent is a crime, once each turn', () => {
    const ctx = pod('raven');
    lands(ctx, 'R', 3);
    spawn(ctx, 'P1', pinned('Raven of Fell Omens'));
    const first = conjure(ctx, 'P1', bolt(), 'hand');
    pumpStrict(act(ctx, 'P1', first.id, 'castSpell', new Map([[0, 'P2']])));
    expect(ctx.state.pendingTriggers.map((trigger) => trigger.sourceName)).toEqual([
      'Raven of Fell Omens',
    ]);
    expect(ctx.state.eventLog.filter((event) => event.type === 'crime')).toHaveLength(1);
    pumpStrict(priorityCheckpoint(ctx));
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P2').life).toBe(39);
    expect(playerById(ctx, 'P1').life).toBe(41);
    pumpStrict(resolveTopOfStack(ctx));
    // A second crime this turn does not trigger it again.
    const second = conjure(ctx, 'P1', bolt(), 'hand');
    pumpStrict(act(ctx, 'P1', second.id, 'castSpell', new Map([[0, 'P2']])));
    expect(ctx.state.pendingTriggers).toHaveLength(0);
  });

  it('batch14-not-a-crime — Raven of Fell Omens: targeting your own things, or no target, is no crime', () => {
    const ctx = pod('raven-innocent');
    lands(ctx, 'R', 3);
    spawn(ctx, 'P1', pinned('Raven of Fell Omens'));
    const ownBear = spawn(ctx, 'P1', bear());
    pumpStrict(
      act(ctx, 'P1', conjure(ctx, 'P1', bolt(), 'hand').id, 'castSpell', new Map([[0, 'P1']])),
    );
    pumpStrict(
      act(
        ctx,
        'P1',
        conjure(ctx, 'P1', bolt(), 'hand').id,
        'castSpell',
        new Map([[0, ownBear.id]]),
      ),
    );
    expect(ctx.state.pendingTriggers).toHaveLength(0);
    expect(ctx.state.eventLog.some((event) => event.type === 'crime')).toBe(false);
  });

  it("batch14-crime-after-costs — Raven of Fell Omens: sacrificed to pay the spell's cost, it does not see the crime (CR 601.2i)", () => {
    const ctx = pod('crime-after-costs');
    lands(ctx, 'R', 1);
    const raven = spawn(ctx, 'P1', pinned('Raven of Fell Omens'));
    const offering = oracle({
      name: 'Grim Offering',
      typeLine: 'Instant',
      manaCost: '{R}',
      oracleText:
        'As an additional cost to cast this spell, sacrifice a creature.\nTarget player loses 2 life.',
    });
    expect(interpretCard(offering).modeled).toBe(true);
    // The Raven is the only creature, so it is the forced sacrifice.
    pumpStrict(
      act(ctx, 'P1', conjure(ctx, 'P1', offering, 'hand').id, 'castSpell', new Map([[0, 'P2']])),
    );
    expect(ctx.state.battlefield.some((perm) => perm.id === raven.id)).toBe(false);
    // The crime happened, but no Raven was there to see it.
    expect(ctx.state.eventLog.filter((event) => event.type === 'crime')).toHaveLength(1);
    expect(ctx.state.pendingTriggers).toHaveLength(0);
  });

  it("batch14-crime-graveyard — Deepmuck Desperado: targeting a card in an opponent's graveyard is a crime", () => {
    const ctx = pod('crime-graveyard');
    lands(ctx, 'B', 2);
    spawn(ctx, 'P1', pinned('Deepmuck Desperado'));
    const rivalCard = conjure(ctx, 'P2', bear(), 'graveyard');
    const ownCard = conjure(ctx, 'P1', bear(), 'graveyard');
    const exiler = oracle({
      name: 'Grave Snatch',
      typeLine: 'Instant',
      manaCost: '{B}',
      oracleText: 'Exile target card from a graveyard.',
    });
    pumpStrict(
      act(
        ctx,
        'P1',
        conjure(ctx, 'P1', exiler, 'hand').id,
        'castSpell',
        new Map([[0, ownCard.id]]),
      ),
    );
    expect(ctx.state.pendingTriggers).toHaveLength(0);
    pumpStrict(
      act(
        ctx,
        'P1',
        conjure(ctx, 'P1', exiler, 'hand').id,
        'castSpell',
        new Map([[0, rivalCard.id]]),
      ),
    );
    expect(ctx.state.pendingTriggers.map((trigger) => trigger.sourceName)).toEqual([
      'Deepmuck Desperado',
    ]);
  });

  it('batch14-crime-trigger — Hardbristle Bandit: a triggered ability targeting an opponent, or countering their spell, is a crime', () => {
    const ctx = pod('crime-trigger');
    lands(ctx, 'R', 2);
    const bandit = spawn(ctx, 'P1', pinned('Hardbristle Bandit'));
    bandit.tapped = true;
    const pinger = oracle({
      name: 'Spark Imp',
      typeLine: 'Creature — Imp',
      manaCost: '{1}{R}',
      power: '1',
      toughness: '1',
      oracleText: 'When this creature enters, it deals 1 damage to target opponent.',
    });
    pumpStrict(act(ctx, 'P1', conjure(ctx, 'P1', pinger, 'hand').id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx));
    // The enters trigger goes on the stack aimed at P2 (the only opponent): that is the crime.
    // One checkpoint puts both on the stack: the enters trigger, then the Bandit's above it.
    pumpStrict(priorityCheckpoint(ctx));
    expect(stackNames(ctx)).toHaveLength(2);
    expect(stackNames(ctx)[1]).toMatch(/untap/i);
    pumpStrict(resolveTopOfStack(ctx));
    expect(bandit.tapped).toBe(false);

    // Countering a spell an opponent controls is a crime too (CR 700.13).
    const ctx2 = pod('crime-counter');
    lands(ctx2, 'U', 2);
    lands(ctx2, 'R', 1, 'P2');
    spawn(ctx2, 'P1', pinned('Deepmuck Desperado'));
    ctx2.state.currentTurnPlayer = 'P2';
    ctx2.state.activePlayerIndex = 1;
    pumpStrict(
      act(ctx2, 'P2', conjure(ctx2, 'P2', bolt(), 'hand').id, 'castSpell', new Map([[0, 'P2']])),
    );
    const negate = oracle({
      name: 'Quick Negate',
      typeLine: 'Instant',
      manaCost: '{1}{U}',
      oracleText: 'Counter target spell.',
    });
    pumpStrict(
      act(
        ctx2,
        'P1',
        conjure(ctx2, 'P1', negate, 'hand').id,
        'castSpell',
        new Map([[0, ctx2.state.stack.at(-1)!.id]]),
      ),
    );
    expect(ctx2.state.pendingTriggers.map((trigger) => trigger.sourceName)).toEqual([
      'Deepmuck Desperado',
    ]);
  });

  it('batch14-desolation-twin — Desolation Twin: the cast trigger resolves first and its token stays if the spell is countered', () => {
    const ctx = pod('desolation-twin');
    lands(ctx, 'C', 10);
    const twin = conjure(ctx, 'P1', pinned('Desolation Twin'), 'hand');
    pumpStrict(act(ctx, 'P1', twin.id, 'castSpell'));
    expect(ctx.state.pendingTriggers.map((trigger) => trigger.sourceName)).toEqual([
      'Desolation Twin',
    ]);
    pumpStrict(priorityCheckpoint(ctx));
    expect(ctx.state.stack).toHaveLength(2);
    pumpStrict(resolveTopOfStack(ctx));
    const eldrazi = ctx.state.battlefield.filter((perm) => perm.name === 'Eldrazi');
    expect(eldrazi).toHaveLength(1);
    // Remove the spell as if countered: the token is unaffected.
    ctx.state.stack.pop();
    expect(ctx.state.battlefield.filter((perm) => perm.name === 'Eldrazi')).toHaveLength(1);
    // A Desolation Twin already on the battlefield does not trigger on other spells.
    const ctx2 = pod('desolation-twin-board');
    lands(ctx2, 'R', 1);
    spawn(ctx2, 'P1', pinned('Desolation Twin'));
    pumpStrict(
      act(ctx2, 'P1', conjure(ctx2, 'P1', bolt(), 'hand').id, 'castSpell', new Map([[0, 'P2']])),
    );
    expect(ctx2.state.pendingTriggers).toHaveLength(0);
  });
});
