/**
 * Contract tests for the `putCounterOnChosenPerColor` primitive, started with card:new
 * --primitive: "For each color, put a +1/+1 counter on a Dragon you control of that color. If you
 * put +1/+1 counters on five Dragons this way, you win the game" (Call the Spirit Dragons).
 * Contract tests may not use the scenario runner (their evidence hashes this file's closure).
 */
import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/cards/ability';
import { validateCardDefinition } from '../src/cards/authoring-validation';
import { deriveCardCapabilities } from '../src/cards/capabilities';
import { EFFECT_REFERENCE_CONTRACTS } from '../src/cards/effect-reference-contracts';
import { interpretCard } from '../src/cards/interpret';
import { allOf, ofSubtype, YOURS } from '../src/cards/selector';
import { spell } from '../src/cards/templates';
import { executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import type { PendingDecision } from '../src/decisions';
import type { GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, pump, spawn } from './fixtures';

const effect: Effect = {
  op: 'putCounterOnChosenPerColor',
  selector: allOf(YOURS, ofSubtype('Dragon')),
  counter: '+1/+1',
  winIfDistinctAtLeast: 5,
};
const ability = spell({ effects: [effect], description: 'For each color, a counter' });

function game(): GameContext {
  return createGame(
    gameConfig(
      [0, 1, 2].map(() => ({ cards: copies(6, forest) })),
      { seed: 'put-counter-per-color-contract' },
    ),
  );
}

const dragon = (name: string, manaCost: string) =>
  oracle({
    name,
    typeLine: 'Creature — Dragon',
    manaCost,
    // The fixture's colors are explicit; they follow the mana cost as on a real card.
    colors: (['W', 'U', 'B', 'R', 'G'] as const).filter((color) => manaCost.includes(color)),
    power: '2',
    toughness: '2',
    subtypes: ['Dragon'],
  });
const FIVE = [
  ['Contract White Dragon', '{W}'],
  ['Contract Blue Dragon', '{U}'],
  ['Contract Black Dragon', '{B}'],
  ['Contract Red Dragon', '{R}'],
  ['Contract Green Dragon', '{G}'],
] as const;
const source = (ctx: GameContext) =>
  spawn(ctx, 'P1', oracle({ name: 'Contract Caller', typeLine: 'Enchantment', manaCost: '{1}' }));
const sorcery = () =>
  interpretCard(oracle({ name: 'Contract Card', typeLine: 'Sorcery', manaCost: '{G}' }));
const lost = (ctx: GameContext) =>
  ctx.state.players.filter((player) => player.hasLost).map((player) => player.id);

describe('putCounterOnChosenPerColor primitive contract', () => {
  it('executes through a real spell or ability, with the engine path', () => {
    const ctx = game();
    const dragons = FIVE.map(([name, cost]) => spawn(ctx, 'P1', dragon(name, cost)));
    pump(executeAbility(ctx, source(ctx), ability, []), undefined, { strict: true });
    expect(dragons.map((perm) => perm.counters['+1/+1'])).toEqual([1, 1, 1, 1, 1]);
    // Five different Dragons got counters: P1 wins, so every other player loses (CR 104.2b).
    expect(lost(ctx)).toEqual(['P2', 'P3']);
    expect(ctx.state.eventLog.filter((event) => event.type === 'winGame')).toHaveLength(1);
  });

  it('does nothing it should not: the negative case', () => {
    // One five-color Dragon is chosen for every color: five counters on ONE Dragon, no win. An
    // opponent's Dragon and a non-Dragon get nothing, and the choice is offered where two match.
    const ctx = game();
    const prism = spawn(ctx, 'P1', dragon('Contract Prism Dragon', '{W}{U}{B}{R}{G}'));
    const red = spawn(ctx, 'P1', dragon('Contract Red Dragon', '{R}'));
    const rival = spawn(ctx, 'P2', dragon('Contract Rival Dragon', '{W}'));
    const bear = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Contract Bear',
        typeLine: 'Creature — Bear',
        manaCost: '{G}',
        power: '2',
        toughness: '2',
        subtypes: ['Bear'],
      }),
    );
    const asked: string[][] = [];
    pump(
      executeAbility(ctx, source(ctx), ability, []),
      (decision: PendingDecision) => {
        asked.push(decision.options.map((option) => option.description));
        const index = decision.options.findIndex((option) => /Prism/.test(option.description));
        return { index, targets: new Map() };
      },
      { strict: true },
    );
    expect(asked).toEqual([
      expect.arrayContaining([
        expect.stringMatching(/Prism.*\(red\)/),
        expect.stringMatching(/Contract Red Dragon \(red\)/),
      ]),
    ]);
    expect(prism.counters['+1/+1']).toBe(5);
    expect(red.counters['+1/+1']).toBeUndefined();
    expect(rival.counters['+1/+1']).toBeUndefined();
    expect(bear.counters['+1/+1']).toBeUndefined();
    expect(lost(ctx)).toEqual([]);

    // Without winIfDistinctAtLeast, five Dragons get counters and nobody wins.
    const quiet = game();
    FIVE.forEach(([name, cost]) => spawn(quiet, 'P1', dragon(name, cost)));
    const { winIfDistinctAtLeast: _win, ...noWin } = effect as Extract<
      Effect,
      { op: 'putCounterOnChosenPerColor' }
    >;
    pump(
      executeAbility(quiet, source(quiet), spell({ effects: [noWin], description: 'x' }), []),
      undefined,
      { strict: true },
    );
    expect(lost(quiet)).toEqual([]);
  });

  it('validation rejects malformed IR for it', () => {
    const withEffect = (candidate: unknown) =>
      validateCardDefinition({
        ...sorcery(),
        modeled: true,
        unmodeledReasons: [],
        spellAbility: spell({ effects: [candidate as Effect], description: 'Counters' }),
      });
    expect(withEffect(effect)).toEqual([]);
    expect(withEffect({ ...effect, selector: undefined }).length).toBeGreaterThan(0);
    expect(withEffect({ ...effect, selector: { kind: 'bogus' } }).length).toBeGreaterThan(0);
  });

  it('every reference it reads or writes resolves (effect-reference-contracts)', () => {
    // It chooses on resolution; it reads no target slot or earlier result.
    expect(EFFECT_REFERENCE_CONTRACTS.putCounterOnChosenPerColor).toEqual({});
  });

  it('its capability tag matches what the executor supports', () => {
    expect(deriveCardCapabilities({ ...sorcery(), spellAbility: ability })).toContain(
      'Effect.putCounterOnChosenPerColor',
    );
  });
});
