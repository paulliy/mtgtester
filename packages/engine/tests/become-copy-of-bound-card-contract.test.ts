/**
 * Contract tests for the `becomeCopyOfBoundCard` primitive, started with card:new --primitive:
 * "Search your library for a Dragon permanent card and put it into your graveyard. If you do, ~
 * becomes a copy of that card until end of turn" (Scion of the Ur-Dragon). The source permanent
 * takes the bound card's printed copiable values (CR 707.2); an empty binding copies nothing.
 * Contract tests may not use the scenario runner (their evidence hashes this file's closure).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/cards/ability';
import { validateCardDefinition } from '../src/cards/authoring-validation';
import { deriveCardCapabilities } from '../src/cards/capabilities';
import { EFFECT_REFERENCE_CONTRACTS } from '../src/cards/effect-reference-contracts';
import { interpretCard } from '../src/cards/interpret';
import { ofSubtype } from '../src/cards/selector';
import { spell } from '../src/cards/templates';
import { computeCharacteristics } from '../src/effects/continuous';
import { executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { script } from './script';
import { conjure, copies, forest, gameConfig, oracle, pump, pumpStrict, spawn } from './fixtures';

const search: Effect = {
  op: 'searchLibrary',
  filter: ofSubtype('Dragon'),
  destinations: [{ zone: 'graveyard' }],
  bind: 'found',
};
const copy: Effect = { op: 'becomeCopyOfBoundCard', binding: 'found', untilEot: true };
const ability = spell({ effects: [search, copy], description: 'Search, then become a copy' });

function game(): GameContext {
  return createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(6, forest) })),
      { seed: 'become-copy-of-bound-card-contract' },
    ),
  );
}

const shifter = () =>
  oracle({
    name: 'Contract Shifter',
    typeLine: 'Creature — Shapeshifter',
    manaCost: '{3}',
    power: '2',
    toughness: '2',
    subtypes: ['Shapeshifter'],
  });
const dragon = () =>
  oracle({
    name: 'Contract Dragon',
    typeLine: 'Creature — Dragon',
    manaCost: '{4}{R}',
    power: '5',
    toughness: '5',
    oracleText: 'Flying',
    keywords: ['Flying'],
    subtypes: ['Dragon'],
  });
const sorcery = () =>
  interpretCard(oracle({ name: 'Contract Card', typeLine: 'Sorcery', manaCost: '{R}' }));
/** The pinned Rest in Peace: "If a card or token would be put into a graveyard from anywhere, exile it instead." */
const restInPeace = (): OracleCard => {
  const fixture = JSON.parse(
    readFileSync(join(import.meta.dirname, 'fixtures/graveyard-hand-oracle.json'), 'utf8'),
  ) as { cards: { card: OracleCard }[] };
  const entry = fixture.cards.find((candidate) => candidate.card.name === 'Rest in Peace');
  if (entry === undefined) throw new Error('missing pinned Oracle fixture for Rest in Peace');
  return entry.card;
};

describe('becomeCopyOfBoundCard primitive contract', () => {
  it('executes through a real spell or ability, with the engine path', () => {
    const ctx = game();
    const self = spawn(ctx, 'P1', shifter());
    const card = conjure(ctx, 'P1', dragon(), 'library');
    pump(
      executeAbility(ctx, self, ability, []),
      script([
        { prompt: 'search your library', choose: 'Put Contract Dragon into your graveyard' },
      ]),
      { strict: true },
    );
    expect(ctx.state.players[0]!.graveyard.map((entry) => entry.cardId)).toContain(card.cardId);
    expect(self.name).toBe('Contract Dragon');
    expect(self.copyUntilEot).toBe(true);
    const chars = computeCharacteristics(ctx, self);
    expect([chars.power, chars.toughness]).toEqual([5, 5]);
    expect(chars.subtypes).toEqual(['Dragon']);
    expect(chars.keywords).toContain('flying');
    expect(
      ctx.state.eventLog.filter((event) => event.type === 'becomeCopy').map((e) => e.payload),
    ).toEqual([{ source: 'Contract Shifter', target: 'Contract Dragon', untilEot: true }]);
    // The values were locked in: the card leaving the graveyard doesn't change the copy.
    ctx.state.players[0]!.graveyard.length = 0;
    expect(computeCharacteristics(ctx, self).power).toBe(5);
  });

  it('finds the card in exile when a replacement effect exiled it instead (CR 400.7j)', () => {
    const ctx = game();
    spawn(ctx, 'P2', restInPeace());
    const self = spawn(ctx, 'P1', shifter());
    const card = conjure(ctx, 'P1', dragon(), 'library');
    pump(
      executeAbility(ctx, self, ability, []),
      script([
        { prompt: 'search your library', choose: 'Put Contract Dragon into your graveyard' },
      ]),
      { strict: true },
    );
    expect(ctx.state.players[0]!.graveyard.map((entry) => entry.cardId)).not.toContain(card.cardId);
    expect(ctx.state.exile.map((entry) => entry.cardId)).toContain(card.cardId);
    expect(self.name).toBe('Contract Dragon');
    expect(computeCharacteristics(ctx, self).power).toBe(5);
  });

  it('does nothing it should not: the negative case', () => {
    // Nothing found: the binding is empty, so the source stays itself ("if you do").
    const ctx = game();
    const self = spawn(ctx, 'P1', shifter());
    conjure(ctx, 'P2', dragon(), 'library');
    pumpStrict(executeAbility(ctx, self, ability, []));
    expect(self.name).toBe('Contract Shifter');
    expect(self.copyOriginal).toBeUndefined();
    expect(computeCharacteristics(ctx, self).power).toBe(2);
    expect(ctx.state.eventLog.some((event) => event.type === 'becomeCopy')).toBe(false);
  });

  it('validation rejects malformed IR for it', () => {
    const withEffects = (effects: unknown[]) =>
      validateCardDefinition({
        ...sorcery(),
        modeled: true,
        unmodeledReasons: [],
        spellAbility: spell({ effects: effects as Effect[], description: 'Copy' }),
      });
    expect(withEffects([search, copy])).toEqual([]);
    // The binding must come from an earlier effect of the same list.
    expect(withEffects([copy]).length).toBeGreaterThan(0);
    expect(withEffects([copy, search]).length).toBeGreaterThan(0);
    expect(withEffects([search, { ...copy, binding: 'elsewhere' }]).length).toBeGreaterThan(0);
  });

  it('every reference it reads or writes resolves (effect-reference-contracts)', () => {
    // It reads a binding, which validateEffectReferences checks, and no target slot.
    expect(EFFECT_REFERENCE_CONTRACTS.becomeCopyOfBoundCard).toEqual({});
  });

  it('its capability tag matches what the executor supports', () => {
    expect(deriveCardCapabilities({ ...sorcery(), spellAbility: ability })).toContain(
      'Effect.becomeCopyOfBoundCard',
    );
  });
});
