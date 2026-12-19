/**
 * Batch 38 readings:
 * - "When enchanted creature dies, return that card to the battlefield under your control"
 *   (Minion's Return), "… tapped under its owner's control" (Fungal Fortitude), "… with a +1/+1
 *   counter on it" (Unholy Indenture), "Whenever a creature you control without flying dies,
 *   return it … with a flying counter on it" (Luminous Broodmoth): the card the dying creature
 *   became in a graveyard (CR 400.7e), if it is still there.
 * - "Creatures your opponents control lose flying and can't have or gain flying" (the
 *   Archetypes): a layer-6 denial that holds against every grant, whatever its timestamp.
 * - "Equipped creature gets +1/+0 for each Equipment attached to it" (Golem-Skin Gauntlets),
 *   "Enchanted creature gets +2/+2 for each Aura attached to it" (Auramancer's Guise): "it" is the
 *   creature the source is attached to, and the source itself counts.
 * - "Target creature you control fights up to one target creature you don't control" (Smell
 *   Fear, Bridgeworks Battle): choosing no second creature is legal, and then nothing fights.
 * - "When this creature dies, put it on the bottom of its owner's library" (Murderous Rider).
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { effectivePT } from '../src/state/queries';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { moveObject } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { bear, copies, gameConfig, island, oracle, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch38-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Enchantment — Aura', types = ['Enchantment']) =>
  interpretCard({
    ...pinned("Minion's Return"),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    subtypes: [],
  } as OracleCard);

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(20, island) })),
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

/** Put the pending triggers on the stack and resolve everything. */
function settle(ctx: GameContext): void {
  pumpStrict(priorityCheckpoint(ctx));
  while (ctx.state.stack.length > 0) {
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
  }
}

const onBattlefield = (ctx: GameContext, name: string) =>
  ctx.state.battlefield.filter((perm) => perm.name === name);

describe('batch 38', () => {
  it('batch38-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('fungal-fortitude-returns-tapped-to-owner — the dead creature returns tapped under its owner’s control', () => {
    const ctx = pod('fungal');
    const host = spawn(ctx, 'P2', bear());
    const aura = spawn(ctx, 'P1', pinned('Fungal Fortitude'));
    aura.attachedTo = host.id;
    expect(effectivePT(ctx, host).power).toBe(4);
    pumpStrict(moveObject(ctx, host, { zone: 'graveyard' }));
    settle(ctx);
    const [returned] = onBattlefield(ctx, host.name);
    expect(returned?.controllerId).toBe('P2');
    expect(returned?.tapped).toBe(true);
    expect(returned?.id).not.toBe(host.id);
  });

  it('unholy-indenture-returns-under-your-control-with-counter — the dead creature comes back under your control with a +1/+1 counter', () => {
    const ctx = pod('indenture');
    const host = spawn(ctx, 'P2', bear());
    const aura = spawn(ctx, 'P1', pinned('Unholy Indenture'));
    aura.attachedTo = host.id;
    pumpStrict(moveObject(ctx, host, { zone: 'graveyard' }));
    settle(ctx);
    const [returned] = onBattlefield(ctx, host.name);
    expect(returned?.controllerId).toBe('P1');
    expect(returned?.counters['+1/+1']).toBe(1);
  });

  it('minions-return-card-left-graveyard-returns-nothing — a card that left the graveyard before the trigger resolves stays where it is', () => {
    const ctx = pod('minion-gone');
    const host = spawn(ctx, 'P2', bear());
    const aura = spawn(ctx, 'P1', pinned("Minion's Return"));
    aura.attachedTo = host.id;
    pumpStrict(moveObject(ctx, host, { zone: 'graveyard' }));
    pumpStrict(priorityCheckpoint(ctx));
    expect(ctx.state.stack).toHaveLength(1);
    const card = ctx.state.players[1]!.graveyard.find((c) => c.name === host.name)!;
    pumpStrict(moveObject(ctx, card, { zone: 'exile' }));
    settle(ctx);
    expect(onBattlefield(ctx, host.name)).toHaveLength(0);
    expect(ctx.state.exile.some((c) => c.name === host.name)).toBe(true);
  });

  it('minions-return-token-returns-nothing — an enchanted token ceases to exist, so nothing returns', () => {
    const ctx = pod('minion-token');
    const token = spawn(ctx, 'P2', bear());
    token.isToken = true;
    const aura = spawn(ctx, 'P1', pinned("Minion's Return"));
    aura.attachedTo = token.id;
    pumpStrict(moveObject(ctx, token, { zone: 'graveyard' }));
    settle(ctx);
    expect(onBattlefield(ctx, token.name)).toHaveLength(0);
  });

  it('archetype-denies-printed-and-counter-flying — an opponent’s printed flying and a flying counter are both denied; your own creatures fly', () => {
    const ctx = pod('archetype');
    spawn(ctx, 'P1', pinned('Archetype of Imagination'));
    const mine = spawn(ctx, 'P1', bear());
    const flyer = spawn(
      ctx,
      'P2',
      oracle({ name: 'Lab Bird', typeLine: 'Creature — Bird', oracleText: 'Flying' }),
    );
    const countered = spawn(ctx, 'P2', bear());
    countered.counters['flying'] = 1;
    expect(computeCharacteristics(ctx, mine).keywords).toContain('flying');
    expect(computeCharacteristics(ctx, flyer).keywords).not.toContain('flying');
    expect(computeCharacteristics(ctx, countered).keywords).not.toContain('flying');
  });

  it('auramancers-guise-counts-auras-on-enchanted-creature — +2/+2 for each Aura on the creature, itself included, and vigilance', () => {
    const ctx = pod('guise');
    const host = spawn(ctx, 'P1', bear());
    const guise = spawn(ctx, 'P1', pinned("Auramancer's Guise"));
    guise.attachedTo = host.id;
    expect(effectivePT(ctx, host)).toMatchObject({ power: 4, toughness: 4 });
    const other = spawn(ctx, 'P2', pinned('Fungal Fortitude'));
    other.attachedTo = host.id;
    // Two Auras (one of them the opponent's) and Fungal Fortitude's own +2/+0.
    expect(effectivePT(ctx, host)).toMatchObject({ power: 8, toughness: 6 });
    expect(computeCharacteristics(ctx, host).keywords).toContain('vigilance');
  });

  it('golem-skin-gauntlets-ignores-auras — Auras on the creature are not Equipment', () => {
    const ctx = pod('gauntlets');
    const host = spawn(ctx, 'P1', bear());
    const gauntlets = spawn(ctx, 'P1', pinned('Golem-Skin Gauntlets'));
    gauntlets.attachedTo = host.id;
    const aura = spawn(ctx, 'P1', pinned('Fungal Fortitude'));
    aura.attachedTo = host.id;
    // 2 + 1 (one Equipment) + 2 (Fungal Fortitude).
    expect(effectivePT(ctx, host)).toMatchObject({ power: 5, toughness: 2 });
  });

  it('batch38-refusals — shapes Archetype of Imagination and Smell Fear do not cover stay unread', () => {
    for (const text of [
      // A plain "lose" has a timestamp; only the full "can't have or gain" denial is read.
      'Creatures your opponents control lose flying.',
      "Creatures your opponents control lose flying and can't have or gain trample.",
      // A delayed return is another shape.
      'When enchanted creature dies, return that card to the battlefield under your control at the beginning of the next end step.',
      // The first creature isn't yours here.
      "Target creature fights up to one target creature you don't control.",
    ]) {
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
    }
  });

  it('batch38-ir', () => {
    const effectsOf = (name: string) => interpretCard(pinned(name)).triggers[0]?.effects;
    expect(effectsOf("Minion's Return")).toEqual([
      { op: 'returnDiedTriggerObject', returnUnder: 'sourceController' },
    ]);
    expect(effectsOf('Fungal Fortitude')).toEqual([
      { op: 'returnDiedTriggerObject', returnUnder: 'owner', tapped: true },
    ]);
    expect(effectsOf('Luminous Broodmoth')).toEqual([
      { op: 'returnDiedTriggerObject', returnUnder: 'owner', counter: 'flying' },
    ]);
    expect(interpretCard(pinned('Luminous Broodmoth')).triggers[0]?.trigger).toMatchObject({
      when: 'dies',
      subject: {
        kind: 'permanent',
        selector: {
          kind: 'allOf',
          of: expect.arrayContaining([
            { kind: 'not', of: { kind: 'hasKeyword', keyword: 'flying' } },
          ]),
        },
      },
    });
    expect(effectsOf('Murderous Rider // Swift End')).toEqual([
      { op: 'putDepartedSourceIntoLibrary', fromTop: 1, to: 'bottom' },
    ]);
    expect(interpretCard(pinned('Archetype of Courage')).staticEffects).toContainEqual(
      expect.objectContaining({ op: { layer: 6, denyKeywords: ['first strike'] } }),
    );
    expect(
      interpretCard(pinned('Bridgeworks Battle // Tanglespan Bridgeworks')).spellAbility?.effects,
    ).toEqual([
      { op: 'pumpUntilEot', target: 0, power: 2, toughness: 2 },
      { op: 'fightUpToOne', first: 0, secondSlot: 1 },
    ]);
  });
});
