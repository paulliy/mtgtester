/**
 * Batch 13 readings:
 * - "counter target spell. If that spell is countered this way, put it on top of / into / on your
 *   choice of the top or bottom of its owner's library or hand instead of into that player's
 *   graveyard" (Memory Lapse, Lapse of Certainty, Remand, Hinder);
 * - "target player takes an extra turn after this one" (Time Warp, Karn's Temporal Sundering,
 *   Beacon of Tomorrows);
 * - "each player shuffles their hand and graveyard into their library, then draws seven cards"
 *   (Timetwister, Echo of Eons, Time Reversal);
 * - "discard two cards unless you discard an artifact card" (Thirst for Knowledge and its kin);
 * - area fogs: "prevent all damage that would be dealt to you and creatures you control this turn"
 *   (Safe Passage), "… by creatures this turn" (Ethereal Haze), "… to you and creatures you control
 *   this turn by creatures" (Eerie Interference), "… this turn by creatures your opponents
 *   control" (Obscuring Haze), "… to creatures this turn" (Blinding Fog).
 * The normal cast paths for one card of each are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { dealDamageToCreature, dealDamageToPlayer, permanentSource } from '../src/effects/resolve';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import {
  bear,
  bolt,
  conjure,
  copies,
  divination,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch13-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string, seats = 2): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: seats }, () => ({ cards: copies(20, island) })),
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

function cast(
  ctx: GameContext,
  seat: 'P1' | 'P2',
  sourceId: string,
  targets: Map<number, string> = new Map(),
) {
  const player = playerById(ctx, seat);
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === sourceId;
  });
  expect(option, `cast ${sourceId}`).toBeDefined();
  return applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
    index: 0,
    targets,
  });
}

const choose =
  (description: string) =>
  (decision: PendingDecision): DecisionOutcome => {
    const index = decision.options.findIndex((option) => option.description === description);
    expect(
      index,
      `${description} in ${decision.options.map((o) => o.description).join(', ')}`,
    ).toBeGreaterThanOrEqual(0);
    return { index, targets: new Map() };
  };

const handNames = (ctx: GameContext, seat: 'P1' | 'P2'): string[] =>
  playerById(ctx, seat)
    .hand.map((card) => card.name)
    .sort();

const noncombat = { combat: false, sourceHasDeathtouch: false, sourceHasLifelink: false };
const hitCreature = (ctx: GameContext, from: EnginePermanent, to: EnginePermanent, n: number) =>
  pumpStrict(dealDamageToCreature(ctx, permanentSource(from), to, n, noncombat));
const hitPlayer = (ctx: GameContext, from: EnginePermanent, seat: 'P1' | 'P2', n: number) =>
  pumpStrict(
    dealDamageToPlayer(ctx, permanentSource(from), playerById(ctx, seat), n, {
      combat: false,
      sourceIsCommander: false,
      sourceHasLifelink: false,
    }),
  );

describe('batch 13: counters to library or hand, targeted extra turns, wheels, Thirst, area fogs', () => {
  it('batch13-parse — the pinned cards read their new shapes', () => {
    for (const card of fixture.cards)
      expect(
        interpretCard(card.card).modeled,
        `${card.card.name}: ${interpretCard(card.card).unmodeledReasons.join('; ')}`,
      ).toBe(true);
    expect(interpretCard(pinned('Hinder')).spellAbility?.effects).toEqual([
      expect.objectContaining({ op: 'counter', counteredTo: 'libraryTopOrBottom' }),
    ]);
    expect(interpretCard(pinned('Remand')).spellAbility?.effects[0]).toEqual(
      expect.objectContaining({ op: 'counter', counteredTo: 'hand' }),
    );
    expect(interpretCard(pinned('Time Warp')).spellAbility?.effects).toEqual([
      expect.objectContaining({ op: 'takeExtraTurn', player: expect.anything() }),
    ]);
    expect(interpretCard(pinned('Timetwister')).spellAbility?.effects[0]).toEqual({
      op: 'shuffleHandGraveyardIntoLibrary',
      players: 'each',
    });
    // An untargeted "you take an extra turn" keeps its own reading.
    expect(
      interpretCard(
        oracle({
          name: 'Own Turn Probe',
          typeLine: 'Sorcery',
          manaCost: '{3}{U}{U}',
          oracleText: 'Take an extra turn after this one.',
        }),
      ).spellAbility?.effects,
    ).toEqual([{ op: 'takeExtraTurn' }]);
    // A fog with neither a recipient nor a source named, or with a rider it cannot read, stays out.
    for (const oracleText of [
      'Prevent all damage that would be dealt this turn.',
      'Prevent all damage that would be dealt to creatures this turn by sources of the color of your choice.',
    ])
      expect(
        interpretCard(
          oracle({ name: 'Fog Probe', typeLine: 'Instant', manaCost: '{G}', oracleText }),
        ).spellAbility?.effects.some((effect) => effect.op === 'createDamageShield'),
        oracleText,
      ).not.toBe(true);
  });

  it('batch13-memory-lapse — Memory Lapse: the countered spell goes on top of its owner library, not the graveyard', () => {
    const ctx = pod('memory-lapse');
    lands(ctx, 'U', 5);
    const lapse = conjure(ctx, 'P1', pinned('Memory Lapse'), 'hand');
    const spell = conjure(ctx, 'P1', divination(), 'hand');
    pumpStrict(cast(ctx, 'P1', spell.id));
    const spellOnStack = ctx.state.stack.at(-1)!;
    pumpStrict(cast(ctx, 'P1', lapse.id, new Map([[0, spellOnStack.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.stack).toHaveLength(0);
    const p1 = playerById(ctx, 'P1');
    expect(p1.library[0]?.name).toBe('Test Divination');
    expect(p1.graveyard.map((card) => card.name)).toEqual(['Memory Lapse']);
  });

  it('batch13-remand — the countered spell returns to its owner hand, and Remand draws', () => {
    const ctx = pod('remand');
    lands(ctx, 'U', 5);
    lands(ctx, 'U', 3, 'P2');
    const remand = conjure(ctx, 'P1', pinned('Remand'), 'hand');
    const spell = conjure(ctx, 'P2', divination(), 'hand');
    // P2's spell is on the stack (Remand is an instant, so the stack order is what matters).
    ctx.state.currentTurnPlayer = 'P2';
    ctx.state.activePlayerIndex = 1;
    pumpStrict(cast(ctx, 'P2', spell.id));
    const p1HandBefore = playerById(ctx, 'P1').hand.length;
    pumpStrict(cast(ctx, 'P1', remand.id, new Map([[0, ctx.state.stack.at(-1)!.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(handNames(ctx, 'P2')).toContain('Test Divination');
    expect(playerById(ctx, 'P2').graveyard).toHaveLength(0);
    // Remand left the hand and one card was drawn.
    expect(playerById(ctx, 'P1').hand.length).toBe(p1HandBefore);
  });

  it('batch13-hinder — Hinder controller chooses the bottom of the owner library', () => {
    const ctx = pod('hinder');
    lands(ctx, 'U', 6);
    const hinder = conjure(ctx, 'P1', pinned('Hinder'), 'hand');
    const spell = conjure(ctx, 'P1', divination(), 'hand');
    pumpStrict(cast(ctx, 'P1', spell.id));
    pumpStrict(cast(ctx, 'P1', hinder.id, new Map([[0, ctx.state.stack.at(-1)!.id]])));
    const asked: string[] = [];
    pump(
      resolveTopOfStack(ctx),
      script([
        {
          prompt: 'on the top or bottom of its owner',
          answer: (decision) => {
            asked.push(decision.player);
            return choose('Put it on the bottom')(decision);
          },
        },
      ]),
    );
    expect(asked).toEqual(['P1']);
    const library = playerById(ctx, 'P1').library;
    expect(library.at(-1)?.name).toBe('Test Divination');
    expect(library[0]?.name).not.toBe('Test Divination');
  });

  it('batch13-lapse-flashback — a flashback spell countered by Memory Lapse is exiled, not put on the library', () => {
    const ctx = pod('lapse-flashback');
    lands(ctx, 'U', 10);
    const lapse = conjure(ctx, 'P1', pinned('Memory Lapse'), 'hand');
    const echo = conjure(ctx, 'P1', pinned('Echo of Eons'), 'graveyard');
    pumpStrict(cast(ctx, 'P1', echo.id));
    expect(ctx.state.stack.at(-1)?.exileOnResolution).toBe(true);
    pumpStrict(cast(ctx, 'P1', lapse.id, new Map([[0, ctx.state.stack.at(-1)!.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    const p1 = playerById(ctx, 'P1');
    expect(ctx.state.exile.map((card) => card.name)).toContain('Echo of Eons');
    expect(p1.library.some((card) => card.name === 'Echo of Eons')).toBe(false);
  });

  it('batch13-time-warp — Time Warp: the targeted player, not the caster, takes the extra turn', () => {
    const ctx = pod('time-warp');
    lands(ctx, 'U', 5);
    const warp = conjure(ctx, 'P1', pinned('Time Warp'), 'hand');
    pumpStrict(cast(ctx, 'P1', warp.id, new Map([[0, 'P2']])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.extraTurns).toEqual(['P2']);
  });

  it('batch13-time-warp-illegal — Time Warp: a target player who left the game gets no turn, and nobody else does', () => {
    const ctx = pod('time-warp-illegal', 3);
    lands(ctx, 'U', 5);
    const warp = conjure(ctx, 'P1', pinned('Time Warp'), 'hand');
    pumpStrict(cast(ctx, 'P1', warp.id, new Map([[0, 'P2']])));
    playerById(ctx, 'P2').hasLost = true;
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.extraTurns ?? []).toEqual([]);
  });

  it("batch13-sundering — Karn's Temporal Sundering: a legendary sorcery needs a legendary creature or planeswalker (CR 205.4d)", () => {
    const ctx = pod('sundering');
    lands(ctx, 'U', 6);
    const sundering = conjure(ctx, 'P1', pinned("Karn's Temporal Sundering"), 'hand');
    const offered = () =>
      computePriorityOptions(ctx, playerById(ctx, 'P1')).some((candidate) => {
        const payload = candidate.payload as PriorityActionPayload;
        return payload.kind === 'castSpell' && payload.objectId === sundering.id;
      });
    // A nonlegendary creature and a legendary land do not count.
    spawn(ctx, 'P1', bear());
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Legend Vale', typeLine: 'Legendary Land', supertypes: ['Legendary'] }),
    );
    expect(offered()).toBe(false);
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Legend Bear',
        typeLine: 'Legendary Creature — Bear',
        supertypes: ['Legendary'],
        subtypes: ['Bear'],
        manaCost: '{1}{G}',
        power: '2',
        toughness: '2',
      }),
    );
    expect(offered()).toBe(true);
    pump(
      cast(ctx, 'P1', sundering.id, new Map([[0, 'P2']])),
      script([
        { prompt: "Choose target 1 for Karn's Temporal Sundering", choose: 'Target Test Bear' },
      ]),
    );
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.extraTurns).toEqual(['P2']);
    expect(handNames(ctx, 'P1')).toContain('Test Bear');
    expect(ctx.state.exile.map((card) => card.name)).toContain("Karn's Temporal Sundering");
  });

  it('batch13-beacon — Beacon of Tomorrows gives the turn and shuffles itself into the library', () => {
    const ctx = pod('beacon');
    lands(ctx, 'U', 8);
    const beacon = conjure(ctx, 'P1', pinned('Beacon of Tomorrows'), 'hand');
    pumpStrict(cast(ctx, 'P1', beacon.id, new Map([[0, 'P1']])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.extraTurns).toEqual(['P1']);
    const p1 = playerById(ctx, 'P1');
    expect(p1.library.some((card) => card.name === 'Beacon of Tomorrows')).toBe(true);
    expect(p1.graveyard.some((card) => card.name === 'Beacon of Tomorrows')).toBe(false);
  });

  it('batch13-timetwister — Timetwister: every player shuffles hand and graveyard into their library, then draws seven', () => {
    const ctx = pod('timetwister');
    lands(ctx, 'U', 3);
    const twister = conjure(ctx, 'P1', pinned('Timetwister'), 'hand');
    conjure(ctx, 'P1', bear(), 'graveyard');
    conjure(ctx, 'P2', bear(), 'graveyard');
    conjure(ctx, 'P2', bolt(), 'hand');
    const exiled = conjure(ctx, 'P2', bear(), 'exile');
    const total = (seat: 'P1' | 'P2') => {
      const p = playerById(ctx, seat);
      return p.library.length + p.hand.length + p.graveyard.length;
    };
    const p1Total = total('P1') - 1; // Timetwister itself ends in the graveyard.
    const p2Total = total('P2');
    pumpStrict(cast(ctx, 'P1', twister.id));
    pumpStrict(resolveTopOfStack(ctx));
    for (const seat of ['P1', 'P2'] as const) expect(playerById(ctx, seat).hand).toHaveLength(7);
    expect(playerById(ctx, 'P1').graveyard.map((card) => card.name)).toEqual(['Timetwister']);
    expect(playerById(ctx, 'P2').graveyard).toHaveLength(0);
    expect(total('P1')).toBe(p1Total + 1);
    expect(total('P2')).toBe(p2Total);
    // Exile is not part of the wheel.
    expect(ctx.state.exile.map((card) => card.id)).toContain(exiled.id);
  });

  it('batch13-time-reversal-lost — a player who lost the game is not wheeled', () => {
    const ctx = pod('time-reversal-lost', 3);
    lands(ctx, 'U', 5);
    const reversal = conjure(ctx, 'P1', pinned('Time Reversal'), 'hand');
    conjure(ctx, 'P3', bear(), 'graveyard');
    playerById(ctx, 'P3').hasLost = true;
    const p3Hand = playerById(ctx, 'P3').hand.length;
    pumpStrict(cast(ctx, 'P1', reversal.id));
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P2').hand).toHaveLength(7);
    expect(playerById(ctx, 'P3').hand).toHaveLength(p3Hand);
    expect(playerById(ctx, 'P3').graveyard).toHaveLength(1);
    expect(ctx.state.exile.map((card) => card.name)).toEqual(['Time Reversal']);
  });

  it('batch13-thirst — Thirst for Knowledge: discarding one artifact card replaces discarding two', () => {
    const ctx = pod('thirst');
    lands(ctx, 'U', 3);
    const thirst = conjure(ctx, 'P1', pinned('Thirst for Knowledge'), 'hand');
    playerById(ctx, 'P1').hand.length = 0;
    playerById(ctx, 'P1').hand.push(thirst);
    conjure(
      ctx,
      'P1',
      oracle({ name: 'Spare Relic', typeLine: 'Artifact', manaCost: '{1}' }),
      'hand',
    );
    pumpStrict(cast(ctx, 'P1', thirst.id));
    pump(
      resolveTopOfStack(ctx),
      script([{ prompt: 'discard a matching card', choose: /Spare Relic/ }]),
    );
    const p1 = playerById(ctx, 'P1');
    expect(p1.hand).toHaveLength(3);
    expect(p1.graveyard.map((card) => card.name).sort()).toEqual([
      'Spare Relic',
      'Thirst for Knowledge',
    ]);
  });

  it('batch13-thirst-decline — Thirst for Knowledge: declining, or having no artifact, discards two cards', () => {
    for (const withArtifact of [true, false]) {
      const ctx = pod(`thirst-decline-${withArtifact}`);
      lands(ctx, 'U', 3);
      const thirst = conjure(ctx, 'P1', pinned('Thirst for Knowledge'), 'hand');
      playerById(ctx, 'P1').hand.length = 0;
      playerById(ctx, 'P1').hand.push(thirst);
      if (withArtifact)
        conjure(
          ctx,
          'P1',
          oracle({ name: 'Spare Relic', typeLine: 'Artifact', manaCost: '{1}' }),
          'hand',
        );
      pumpStrict(cast(ctx, 'P1', thirst.id));
      const prompts: string[] = [];
      const discardOne = (n: number) => ({
        prompt: `Discard a card (${n} of 2)`,
        answer: (decision: PendingDecision): DecisionOutcome => {
          prompts.push(decision.prompt);
          return { index: 0, targets: new Map() };
        },
      });
      pump(
        resolveTopOfStack(ctx),
        script([
          ...(withArtifact
            ? [{ prompt: 'discard a matching card', choose: 'Discard 2 cards instead' }]
            : []),
          discardOne(1),
          discardOne(2),
        ]),
      );
      const p1 = playerById(ctx, 'P1');
      expect(p1.hand, `artifact ${withArtifact}`).toHaveLength(withArtifact ? 2 : 1);
      expect(p1.graveyard, `artifact ${withArtifact}`).toHaveLength(3);
      if (!withArtifact)
        expect(prompts.some((prompt) => prompt.includes('discard a matching card'))).toBe(false);
    }
  });

  it('batch13-thirst-discovery — a nonbasic land is not a basic land card', () => {
    const ctx = pod('thirst-discovery');
    lands(ctx, 'U', 3);
    const thirst = conjure(ctx, 'P1', pinned('Thirst for Discovery'), 'hand');
    playerById(ctx, 'P1').hand.length = 0;
    playerById(ctx, 'P1').hand.push(thirst);
    conjure(ctx, 'P1', oracle({ name: 'Odd Vale', typeLine: 'Land' }), 'hand');
    pumpStrict(cast(ctx, 'P1', thirst.id));
    // Islands drawn are basic, so pick only the decline: nothing offered may be Odd Vale.
    pump(
      resolveTopOfStack(ctx),
      script([
        {
          prompt: 'discard a matching card',
          answer: (decision) => {
            expect(decision.options.some((option) => option.description.includes('Odd Vale'))).toBe(
              false,
            );
            return choose('Discard 2 cards instead')(decision);
          },
        },
        { prompt: 'Discard a card (1 of 2)', choose: /Odd Vale/ },
        {
          prompt: 'Discard a card (2 of 2)',
          answer: (decision) => choose(decision.options[0]!.description)(decision),
        },
      ]),
    );
    expect(playerById(ctx, 'P1').graveyard).toHaveLength(3);
  });

  it('batch13-safe-passage — Safe Passage: damage to you and your creatures is prevented, others still take it', () => {
    const ctx = pod('safe-passage');
    lands(ctx, 'W', 3);
    const passage = conjure(ctx, 'P1', pinned('Safe Passage'), 'hand');
    const ownBear = spawn(ctx, 'P1', bear());
    const rivalBear = spawn(ctx, 'P2', bear());
    pumpStrict(cast(ctx, 'P1', passage.id));
    pumpStrict(resolveTopOfStack(ctx));
    // A creature that arrives after resolution is protected too: it is a creature you control.
    const lateBear = spawn(ctx, 'P1', bear());
    hitCreature(ctx, rivalBear, ownBear, 2);
    hitCreature(ctx, rivalBear, lateBear, 2);
    hitPlayer(ctx, rivalBear, 'P1', 3);
    hitCreature(ctx, ownBear, rivalBear, 1);
    hitPlayer(ctx, ownBear, 'P2', 2);
    expect(ownBear.damageMarked).toBe(0);
    expect(lateBear.damageMarked).toBe(0);
    expect(playerById(ctx, 'P1').life).toBe(40);
    expect(rivalBear.damageMarked).toBe(1);
    expect(playerById(ctx, 'P2').life).toBe(38);
  });

  it('batch13-ethereal-haze — damage by creatures is prevented to anything, damage by other sources is not', () => {
    const ctx = pod('ethereal-haze');
    lands(ctx, 'W', 1);
    const haze = conjure(ctx, 'P1', pinned('Ethereal Haze'), 'hand');
    const ownBear = spawn(ctx, 'P1', bear());
    const rivalBear = spawn(ctx, 'P2', bear());
    const totem = spawn(
      ctx,
      'P2',
      oracle({ name: 'Spiked Totem', typeLine: 'Artifact', manaCost: '{1}' }),
    );
    pumpStrict(cast(ctx, 'P1', haze.id));
    pumpStrict(resolveTopOfStack(ctx));
    hitPlayer(ctx, rivalBear, 'P1', 2);
    hitCreature(ctx, ownBear, rivalBear, 2);
    hitPlayer(ctx, ownBear, 'P2', 2);
    expect(playerById(ctx, 'P1').life).toBe(40);
    expect(playerById(ctx, 'P2').life).toBe(40);
    expect(rivalBear.damageMarked).toBe(0);
    hitPlayer(ctx, totem, 'P1', 2);
    hitCreature(ctx, totem, ownBear, 1);
    expect(playerById(ctx, 'P1').life).toBe(38);
    expect(ownBear.damageMarked).toBe(1);
    // A creature CARD dealing damage from hand (a channel ability) is not a creature (CR 109.2).
    const sniper = conjure(ctx, 'P2', bear(), 'hand');
    pumpStrict(
      dealDamageToPlayer(
        ctx,
        { cardId: sniper.cardId, name: sniper.name, oracleId: sniper.oracleId, controllerId: 'P2' },
        playerById(ctx, 'P1'),
        2,
        { combat: false, sourceIsCommander: false, sourceHasLifelink: false },
      ),
    );
    expect(playerById(ctx, 'P1').life).toBe(36);
  });

  it('batch13-eerie-interference — only creature damage to you and your creatures is prevented', () => {
    const ctx = pod('eerie-interference');
    lands(ctx, 'W', 3);
    const eerie = conjure(ctx, 'P1', pinned('Eerie Interference'), 'hand');
    const ownBear = spawn(ctx, 'P1', bear());
    const rivalBear = spawn(ctx, 'P2', bear());
    const totem = spawn(
      ctx,
      'P2',
      oracle({ name: 'Spiked Totem', typeLine: 'Artifact', manaCost: '{1}' }),
    );
    pumpStrict(cast(ctx, 'P1', eerie.id));
    pumpStrict(resolveTopOfStack(ctx));
    hitPlayer(ctx, rivalBear, 'P1', 2);
    hitCreature(ctx, rivalBear, ownBear, 1);
    expect(playerById(ctx, 'P1').life).toBe(40);
    expect(ownBear.damageMarked).toBe(0);
    hitPlayer(ctx, totem, 'P1', 2);
    hitCreature(ctx, ownBear, rivalBear, 1);
    hitPlayer(ctx, ownBear, 'P2', 3);
    expect(playerById(ctx, 'P1').life).toBe(38);
    expect(rivalBear.damageMarked).toBe(1);
    expect(playerById(ctx, 'P2').life).toBe(37);
  });

  it('batch13-obscuring-haze — damage by opponents creatures is prevented, damage by your creatures is not', () => {
    const ctx = pod('obscuring-haze');
    lands(ctx, 'G', 3);
    const haze = conjure(ctx, 'P1', pinned('Obscuring Haze'), 'hand');
    const ownBear = spawn(ctx, 'P1', bear());
    const rivalBear = spawn(ctx, 'P2', bear());
    pumpStrict(cast(ctx, 'P1', haze.id));
    pumpStrict(resolveTopOfStack(ctx));
    hitPlayer(ctx, rivalBear, 'P1', 2);
    hitCreature(ctx, rivalBear, ownBear, 1);
    expect(playerById(ctx, 'P1').life).toBe(40);
    expect(ownBear.damageMarked).toBe(0);
    hitCreature(ctx, ownBear, rivalBear, 1);
    hitPlayer(ctx, ownBear, 'P2', 2);
    expect(rivalBear.damageMarked).toBe(1);
    expect(playerById(ctx, 'P2').life).toBe(38);
  });

  it('batch13-blinding-fog — damage to creatures is prevented, damage to players is not', () => {
    const ctx = pod('blinding-fog');
    lands(ctx, 'G', 3);
    const fog = conjure(ctx, 'P1', pinned('Blinding Fog'), 'hand');
    const ownBear = spawn(ctx, 'P1', bear());
    const rivalBear = spawn(ctx, 'P2', bear());
    pumpStrict(cast(ctx, 'P1', fog.id));
    pumpStrict(resolveTopOfStack(ctx));
    hitCreature(ctx, rivalBear, ownBear, 2);
    hitCreature(ctx, ownBear, rivalBear, 2);
    hitPlayer(ctx, rivalBear, 'P1', 2);
    expect(ownBear.damageMarked).toBe(0);
    expect(rivalBear.damageMarked).toBe(0);
    expect(playerById(ctx, 'P1').life).toBe(38);
  });
});
