/**
 * Clones whose exception adds creature types: "You may have this creature enter as a copy of a
 * creature you control, except it's a Shapeshifter Rogue in addition to its other types"
 * (Glasspool Mimic), "…a creature an opponent controls, except it's a Faerie Shapeshifter in
 * addition to its other types and it has flying" (Malleable Impostor), "…a creature you control
 * with power 4 or greater, except it's a Dragon … and it has flying" (Deceptive Frostkite), and
 * "…except it's a Synth artifact creature in addition to its other types" (Synth Infiltrator).
 * The exception is part of the copy's copiable values (CR 707.9b), so a Clone copying it gets
 * the added types too.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { resolveTopOfStack } from '../src/stack/stack';
import { applyCopy } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { pump, spawn } from './fixtures';
import { bear, castFromHand, choose, pod } from './pr10-helpers';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/clone-subtypes-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

/** P1 casts `card` and answers its as-enters copy choice; returns the options and the copy. */
function castClone(ctx: GameContext, card: OracleCard, answer: RegExp | string) {
  castFromHand(ctx, 'P1', card);
  let offered: string[] = [];
  pump(
    resolveTopOfStack(ctx),
    (decision) => {
      offered = decision.options.map((option) => option.description);
      return choose(answer)(decision);
    },
    { strict: true },
  );
  const entered = ctx.state.battlefield.filter(
    (permanent) => permanent.controllerId === 'P1' && permanent.copyOriginal !== undefined,
  );
  return { offered, entered: entered[entered.length - 1] as EnginePermanent };
}

const chars = (ctx: GameContext, perm: EnginePermanent) => computeCharacteristics(ctx, perm);

describe('clones that add creature types', () => {
  it('clone-subtypes-pinned-interpret — each pinned clone reads its type exception', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(def.entersAsCopy, entry.card.name).toBeDefined();
    }
  });

  it('glasspool-mimic-adds-shapeshifter-rogue — it copies your creature and is also a Shapeshifter Rogue', () => {
    const ctx = pod('mimic');
    spawn(ctx, 'P1', bear('Ally Bear', { power: '3', toughness: '3' }));
    spawn(ctx, 'P2', bear('Foe Bear'));
    const { offered, entered } = castClone(
      ctx,
      pinned('Glasspool Mimic // Glasspool Shore'),
      /Ally Bear/,
    );
    // "a creature you control": an opponent's creature is not offered.
    expect(offered.some((text) => text.includes('Foe Bear'))).toBe(false);
    expect(entered.name).toBe('Ally Bear');
    const c = chars(ctx, entered);
    expect(c.subtypes).toEqual(expect.arrayContaining(['Bear', 'Shapeshifter', 'Rogue']));
    expect([c.power, c.toughness]).toEqual([3, 3]);
  });

  it('malleable-impostor-opponents-creature — only an opponent’s creature; it is a Faerie Shapeshifter with flying', () => {
    const ctx = pod('impostor');
    spawn(ctx, 'P1', bear('Ally Bear'));
    spawn(ctx, 'P2', bear('Foe Bear'));
    const { offered, entered } = castClone(ctx, pinned('Malleable Impostor'), /Foe Bear/);
    expect(offered.some((text) => text.includes('Ally Bear'))).toBe(false);
    const c = chars(ctx, entered);
    expect(c.subtypes).toEqual(expect.arrayContaining(['Bear', 'Faerie', 'Shapeshifter']));
    expect(c.keywords).toContain('flying');
  });

  it('deceptive-frostkite-power-four — only a creature you control with power 4 or greater is offered', () => {
    const ctx = pod('frostkite');
    spawn(ctx, 'P1', bear('Small Bear'));
    spawn(ctx, 'P1', bear('Big Bear', { power: '4', toughness: '4' }));
    const { offered, entered } = castClone(ctx, pinned('Deceptive Frostkite'), /Big Bear/);
    expect(offered.some((text) => text.includes('Small Bear'))).toBe(false);
    const c = chars(ctx, entered);
    expect(c.subtypes).toEqual(expect.arrayContaining(['Bear', 'Dragon']));
    expect(c.keywords).toContain('flying');
  });

  it('synth-infiltrator-artifact-synth — it is an artifact creature and a Synth', () => {
    const ctx = pod('synth');
    spawn(ctx, 'P2', bear('Foe Bear'));
    const { entered } = castClone(ctx, pinned('Synth Infiltrator'), /Foe Bear/);
    const c = chars(ctx, entered);
    expect(c.types).toEqual(expect.arrayContaining(['Artifact', 'Creature']));
    expect(c.subtypes).toEqual(expect.arrayContaining(['Bear', 'Synth']));
  });

  it('clone-subtypes-copiable — a Clone copying the Mimic copies the added types too (CR 707.9b)', () => {
    const ctx = pod('mimic-copy');
    spawn(ctx, 'P1', bear('Ally Bear'));
    const { entered: mimic } = castClone(
      ctx,
      pinned('Glasspool Mimic // Glasspool Shore'),
      /Ally Bear/,
    );
    // Two permanents are named Ally Bear now: pick the Mimic by its object id.
    castFromHand(ctx, 'P1', pinned('Clone'));
    pump(
      resolveTopOfStack(ctx),
      (decision) => {
        const index = decision.options.findIndex((option) =>
          option.presentation?.subjects?.some(
            (subject) => subject.kind === 'card' && subject.card.objectId === mimic.id,
          ),
        );
        expect(index, 'the Mimic is offered').not.toBe(-1);
        return { index, targets: new Map() };
      },
      { strict: true },
    );
    const clone = ctx.state.battlefield.find(
      (perm) => perm.copyOriginal?.name === 'Clone',
    ) as EnginePermanent;
    expect(clone.name).toBe('Ally Bear');
    expect(chars(ctx, clone).subtypes).toEqual(
      expect.arrayContaining(['Bear', 'Shapeshifter', 'Rogue']),
    );
  });

  it('clone-subtypes-layer-one — an older type-setting effect still wins over the copied subtypes', () => {
    const ctx = pod('mimic-layer');
    spawn(ctx, 'P1', bear('Ally Bear'));
    const { entered: mimic } = castClone(
      ctx,
      pinned('Glasspool Mimic // Glasspool Shore'),
      /Ally Bear/,
    );
    // A Frogify-style layer-4 effect on another creature, older than the copy that follows.
    const frog = spawn(ctx, 'P2', bear('Frogged Bear'));
    ctx.state.effects.push({
      id: 'eff-test-frog',
      sourceId: 'test-frogify',
      description: 'Frogged Bear is a 1/1 Frog',
      targetCardIds: [frog.cardId],
      kind: 'becomeCreature',
      duration: 'permanent',
      becomeCreature: {
        addSubtypes: ['Frog'],
        replaceTypes: ['Creature'],
        power: 1,
        toughness: 1,
        addKeywords: [],
      },
      timestamp: ctx.state.nextTimestamp++,
    });
    // Copying the Mimic later: its added subtypes are copiable values (layer 1), so the older
    // layer-4 effect still replaces them (CR 613.1a, 613.1d).
    applyCopy(ctx, frog, mimic);
    expect(chars(ctx, frog).subtypes).toEqual(['Frog']);
  });

  it('glasspool-mimic-declined — entering normally, it is a plain 0/0 Shapeshifter Rogue', () => {
    const ctx = pod('mimic-decline');
    spawn(ctx, 'P1', bear('Ally Bear'));
    castFromHand(ctx, 'P1', pinned('Glasspool Mimic // Glasspool Shore'));
    pump(resolveTopOfStack(ctx), choose(/Enter normally/), { strict: true });
    const mimic = ctx.state.battlefield.find((perm) => perm.name.startsWith('Glasspool Mimic'));
    expect(mimic).toBeDefined();
    expect(chars(ctx, mimic!).subtypes).toEqual(['Shapeshifter', 'Rogue']);
  });
});
