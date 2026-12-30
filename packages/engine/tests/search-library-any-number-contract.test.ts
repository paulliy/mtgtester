/**
 * Contract tests for the `searchLibraryAnyNumber` primitive, started with card:new --primitive:
 * "Search your library for any number of Dragon creature cards, put them onto the battlefield"
 * (Sarkhan Unbroken). Cards are picked one at a time until "Done"; the chosen cards then move
 * together, so they enter at the same time (CR 603.6a). Shuffling is a separate effect. Contract
 * tests may not use the scenario runner (their evidence hashes this file's closure).
 */
import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/cards/ability';
import { validateCardDefinition } from '../src/cards/authoring-validation';
import { deriveCardCapabilities } from '../src/cards/capabilities';
import { EFFECT_REFERENCE_CONTRACTS } from '../src/cards/effect-reference-contracts';
import { interpretCard } from '../src/cards/interpret';
import { allOf, ofSubtype, ofType } from '../src/cards/selector';
import { spell } from '../src/cards/templates';
import { executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import type { PendingDecision } from '../src/decisions';
import { conjure, copies, forest, gameConfig, oracle, pump, spawn } from './fixtures';

const effect: Effect = {
  op: 'searchLibraryAnyNumber',
  filter: allOf(ofType('Creature'), ofSubtype('Dragon')),
  destination: { zone: 'battlefield' },
};
const ability = spell({ effects: [effect], description: 'Search for any number of Dragons' });

function game(): GameContext {
  return createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(6, forest) })),
      { seed: 'search-any-number-contract' },
    ),
  );
}

const dragon = (name: string) =>
  oracle({
    name,
    typeLine: 'Creature — Dragon',
    manaCost: '{4}{R}',
    power: '4',
    toughness: '4',
    subtypes: ['Dragon'],
  });
const source = (ctx: GameContext) =>
  spawn(ctx, 'P1', oracle({ name: 'Contract Searcher', typeLine: 'Artifact', manaCost: '{1}' }));
const sorcery = () =>
  interpretCard(oracle({ name: 'Contract Card', typeLine: 'Sorcery', manaCost: '{R}' }));
const onField = (ctx: GameContext, seat: string) =>
  ctx.state.battlefield.filter((perm) => perm.controllerId === seat).map((perm) => perm.name);

/** Answer each pick with the first option whose description matches the next pattern. */
function picks(patterns: RegExp[], asked: string[][]) {
  return (decision: PendingDecision) => {
    asked.push(decision.options.map((option) => option.description));
    const pattern = patterns[asked.length - 1];
    const index = decision.options.findIndex((option) => pattern?.test(option.description));
    return { index: index < 0 ? decision.options.length - 1 : index, targets: new Map() };
  };
}

describe('searchLibraryAnyNumber primitive contract', () => {
  it('executes through a real spell or ability, with the engine path', () => {
    const ctx = game();
    conjure(ctx, 'P1', dragon('Contract Red Dragon'), 'library');
    conjure(ctx, 'P1', dragon('Contract Blue Dragon'), 'library');
    conjure(ctx, 'P1', dragon('Contract Green Dragon'), 'library');
    const library = ctx.state.players[0]!.library.length;
    const asked: string[][] = [];
    pump(
      executeAbility(ctx, source(ctx), ability, []),
      picks([/Red Dragon/, /Blue Dragon/, /^Done/], asked),
      { strict: true },
    );
    // Picks narrow as cards are chosen, and the decline turns into "Done" after the first pick.
    expect(asked).toHaveLength(3);
    expect(asked[0]!.join(' | ')).toMatch(/Find nothing/);
    expect(asked[1]!.join(' | ')).not.toMatch(/Red Dragon/);
    expect(asked[1]!.join(' | ')).toMatch(/Done \(1 chosen\)/);
    expect(onField(ctx, 'P1')).toEqual(
      expect.arrayContaining(['Contract Red Dragon', 'Contract Blue Dragon']),
    );
    expect(onField(ctx, 'P1')).not.toContain('Contract Green Dragon');
    expect(ctx.state.players[0]!.library.length).toBe(library - 2);
  });

  it('does nothing it should not: the negative case', () => {
    // Non-matching cards and the opponent's library are never offered, and "Find nothing" moves
    // nothing.
    const ctx = game();
    conjure(ctx, 'P1', dragon('Contract Red Dragon'), 'library');
    conjure(
      ctx,
      'P1',
      oracle({
        name: 'Contract Wurm',
        typeLine: 'Creature — Wurm',
        manaCost: '{5}{G}',
        power: '6',
        toughness: '6',
        subtypes: ['Wurm'],
      }),
      'library',
    );
    conjure(
      ctx,
      'P1',
      oracle({
        name: 'Contract Dragon Lore',
        typeLine: 'Enchantment — Dragon',
        manaCost: '{1}{R}',
        subtypes: ['Dragon'],
      }),
      'library',
    );
    conjure(ctx, 'P2', dragon('Contract Rival Dragon'), 'library');
    const library = ctx.state.players[0]!.library.length;
    const field = ctx.state.battlefield.length;
    const asked: string[][] = [];
    pump(executeAbility(ctx, source(ctx), ability, []), picks([/Find nothing/], asked), {
      strict: true,
    });
    expect(asked).toHaveLength(1);
    const offered = asked[0]!.join(' | ');
    expect(offered).toMatch(/Red Dragon/);
    expect(offered).not.toMatch(/Wurm|Lore|Rival/);
    expect(ctx.state.players[0]!.library.length).toBe(library);
    expect(ctx.state.battlefield.length).toBe(field + 1);
  });

  it('validation rejects malformed IR for it', () => {
    const withEffect = (candidate: unknown) =>
      validateCardDefinition({
        ...sorcery(),
        modeled: true,
        unmodeledReasons: [],
        spellAbility: spell({ effects: [candidate as Effect], description: 'Search' }),
      });
    expect(withEffect(effect)).toEqual([]);
    expect(
      withEffect({ op: 'searchLibraryAnyNumber', destination: { zone: 'battlefield' } }).length,
    ).toBeGreaterThan(0);
    expect(
      withEffect({
        op: 'searchLibraryAnyNumber',
        filter: { kind: 'bogus' },
        destination: { zone: 'battlefield' },
      }).length,
    ).toBeGreaterThan(0);
  });

  it('every reference it reads or writes resolves (effect-reference-contracts)', () => {
    // The card in a graveyard whose name the found cards share (Secret Salvage).
    expect(EFFECT_REFERENCE_CONTRACTS.searchLibraryAnyNumber).toEqual({
      sameNameAs: { domains: ['graveyard'], selection: 'ordinary', optional: true },
    });
  });

  it('its capability tag matches what the executor supports', () => {
    expect(deriveCardCapabilities({ ...sorcery(), spellAbility: ability })).toContain(
      'Effect.searchLibraryAnyNumber',
    );
  });
});
