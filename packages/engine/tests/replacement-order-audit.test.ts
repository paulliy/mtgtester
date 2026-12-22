/**
 * Rules-audit fixes (2026-12-13): replacement order for counters and tokens (CR 616.1), and the
 * small discrepancies found alongside it. Oracle text is verbatim from Scryfall (checked
 * 2026-12-13); the test-only cards are named "Test ...".
 */
import { describe, expect, it } from 'vitest';
import type { Ability } from '../src/cards/ability';
import { interpretCard } from '../src/cards/interpret';
import { constant } from '../src/cards/value';
import { TREASURE } from '../src/cards/tokens';
import { executeAbility, payAbilityCosts, permanentSource } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import { computeCharacteristics } from '../src/effects/continuous';
import { createToken, createTokens, moveObject } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { bear, conjure, copies, forest, gameConfig, oracle, pick, pump, spawn } from './fixtures';

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1, 2, 3].map(() => ({ cards: copies(4, forest) })),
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

const doublingSeason = () =>
  oracle({
    name: 'Doubling Season',
    typeLine: 'Enchantment',
    manaCost: '{4}{G}',
    power: null,
    toughness: null,
    oracleText:
      'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.\nIf an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.',
  });

const hardenedScales = () =>
  oracle({
    name: 'Hardened Scales',
    typeLine: 'Enchantment',
    manaCost: '{G}',
    power: null,
    toughness: null,
    oracleText:
      'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.',
  });

const stridehangar = () =>
  oracle({
    name: 'Stridehangar Automaton',
    typeLine: 'Artifact Creature — Thopter',
    manaCost: '{3}{W}',
    power: '2',
    toughness: '3',
    oracleText:
      'Thopters you control get +1/+1.\nIf one or more artifact tokens would be created under your control, those tokens plus an additional 1/1 colorless Thopter artifact creature token with flying are created instead.',
  });

const queenAllenal = () =>
  oracle({
    name: 'Queen Allenal of Ruadach',
    typeLine: 'Legendary Creature — Elf Noble',
    manaCost: '{G}{W}{W}',
    power: '*',
    toughness: '*',
    oracleText:
      "Queen Allenal of Ruadach's power and toughness are each equal to the number of creatures you control.\nIf one or more creature tokens would be created under your control, those tokens plus a 1/1 white Soldier creature token are created instead.",
  });

const sarkhan = () =>
  oracle({
    name: 'Sarkhan, Dragon Ascendant',
    typeLine: 'Legendary Creature — Human Druid',
    manaCost: '{1}{R}',
    power: '2',
    toughness: '2',
    oracleText:
      'When Sarkhan enters, you may behold a Dragon. If you do, create a Treasure token. (To behold a Dragon, choose a Dragon you control or reveal a Dragon card from your hand.)\nWhenever a Dragon you control enters, put a +1/+1 counter on Sarkhan. Until end of turn, Sarkhan becomes a Dragon in addition to his other types and gains flying.',
  });

const testDragon = () =>
  oracle({
    name: 'Test Dragon',
    typeLine: 'Creature — Dragon',
    manaCost: '{4}{R}',
    power: '4',
    toughness: '4',
    oracleText: 'Flying',
  });

const putOneCounter: Ability = {
  kind: 'activated',
  targets: [],
  effects: [{ op: 'putCounters', target: 'source', counter: '+1/+1', count: 1 }],
};

const createOneTreasure: Ability = {
  kind: 'activated',
  targets: [],
  effects: [{ op: 'createToken', count: constant(1), spec: TREASURE }],
};

const named = (ctx: GameContext, name: string) =>
  ctx.state.battlefield.filter((permanent) => permanent.name === name);

describe('counter replacement order (CR 616.1, Hardened Scales ruling)', () => {
  it('asks the creature’s controller, and Hardened Scales first gives 4 counters', () => {
    const ctx = pod('scales-first');
    spawn(ctx, 'P1', doublingSeason());
    spawn(ctx, 'P1', hardenedScales());
    const target = spawn(ctx, 'P1', bear());
    const { decisions } = pump(
      executeAbility(ctx, permanentSource(target), putOneCounter, []),
      (decision) => pick(decision, 'Hardened Scales'),
      { strict: true },
    );
    expect(decisions.map((decision) => decision.player)).toEqual(['P1']);
    expect(target.counters['+1/+1']).toBe(4);
  });

  it('Doubling Season first gives 3 counters', () => {
    const ctx = pod('season-first');
    spawn(ctx, 'P1', hardenedScales());
    spawn(ctx, 'P1', doublingSeason());
    const target = spawn(ctx, 'P1', bear());
    pump(
      executeAbility(ctx, permanentSource(target), putOneCounter, []),
      (decision) => pick(decision, 'Doubling Season'),
      { strict: true },
    );
    expect(target.counters['+1/+1']).toBe(3);
  });

  it('does not ask when the order cannot matter', () => {
    const ctx = pod('two-doublers');
    spawn(ctx, 'P1', doublingSeason());
    spawn(ctx, 'P1', doublingSeason());
    const target = spawn(ctx, 'P1', bear());
    const { decisions } = pump(
      executeAbility(ctx, permanentSource(target), putOneCounter, []),
      undefined,
      { strict: true },
    );
    expect(decisions).toHaveLength(0);
    expect(target.counters['+1/+1']).toBe(4);
  });

  it('asks as a creature enters with counters (CR 614.12)', () => {
    const ctx = pod('entering-order');
    spawn(ctx, 'P1', doublingSeason());
    spawn(ctx, 'P1', hardenedScales());
    const hydra = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Test Entering Hydra',
        typeLine: 'Creature — Hydra',
        manaCost: '{2}{G}',
        power: '0',
        toughness: '0',
        oracleText: 'Test Entering Hydra enters with one +1/+1 counter on it.',
      }),
      'hand',
    );
    const { decisions } = pump(
      moveObject(ctx, hydra, { zone: 'battlefield' }),
      (decision) => pick(decision, 'Doubling Season'),
      { strict: true },
    );
    expect(
      decisions.some((decision) => /Choose which effect applies first/.test(decision.prompt)),
    ).toBe(true);
    expect(named(ctx, 'Test Entering Hydra')[0]!.counters['+1/+1']).toBe(3);
  });

  it('Doubling Season does not double loyalty put on as a cost (ruling 2024-11-08)', () => {
    const ctx = pod('loyalty-cost');
    spawn(ctx, 'P1', doublingSeason());
    const walker = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Test Walker',
        typeLine: 'Legendary Planeswalker — Test',
        manaCost: '{2}{G}',
        power: null,
        toughness: null,
        loyalty: '3',
        oracleText: '+1: You gain 1 life.',
      }),
    );
    expect(walker.counters['loyalty']).toBe(6);
    const player = ctx.state.players.find((candidate) => candidate.id === 'P1')!;
    pump(payAbilityCosts(ctx, player, walker, [{ kind: 'loyalty', delta: 1 }], 'tap'), undefined, {
      strict: true,
    });
    expect(walker.counters['loyalty']).toBe(7);
  });
});

describe('token replacement order (CR 616.1, Stridehangar Automaton ruling)', () => {
  it('Stridehangar first, then Doubling Season: 2 Treasures and 2 Thopters', () => {
    const ctx = pod('stride-first');
    spawn(ctx, 'P1', doublingSeason());
    const source = spawn(ctx, 'P1', stridehangar());
    pump(
      executeAbility(ctx, permanentSource(source), createOneTreasure, []),
      (decision) => pick(decision, 'Stridehangar Automaton'),
      { strict: true },
    );
    expect(named(ctx, 'Treasure')).toHaveLength(2);
    expect(named(ctx, 'Thopter')).toHaveLength(2);
  });

  it('Doubling Season first: 2 Treasures and 1 Thopter', () => {
    const ctx = pod('season-first-tokens');
    spawn(ctx, 'P1', doublingSeason());
    const source = spawn(ctx, 'P1', stridehangar());
    pump(
      executeAbility(ctx, permanentSource(source), createOneTreasure, []),
      (decision) => pick(decision, 'Doubling Season'),
      { strict: true },
    );
    expect(named(ctx, 'Treasure')).toHaveLength(2);
    expect(named(ctx, 'Thopter')).toHaveLength(1);
  });

  it('two Stridehangar Automatons add two Thopters (CR 616.1f)', () => {
    const ctx = pod('two-striders');
    spawn(ctx, 'P1', stridehangar());
    spawn(ctx, 'P1', stridehangar());
    createToken(ctx, TREASURE, 'P1');
    expect(named(ctx, 'Treasure')).toHaveLength(1);
    expect(named(ctx, 'Thopter')).toHaveLength(2);
  });

  it('the additional Thopter enters tapped when the others do (Stridehangar ruling)', () => {
    const ctx = pod('tapped-extra');
    spawn(ctx, 'P1', stridehangar());
    createTokens(ctx, TREASURE, 1, 'P1', true);
    expect(named(ctx, 'Treasure')[0]!.tapped).toBe(true);
    expect(named(ctx, 'Thopter')[0]!.tapped).toBe(true);
  });

  it('a Thopter added for an artifact token lets Queen Allenal add a Soldier (CR 616.1f)', () => {
    const ctx = pod('stride-then-queen');
    spawn(ctx, 'P1', stridehangar());
    spawn(ctx, 'P1', queenAllenal());
    createToken(ctx, TREASURE, 'P1');
    expect(named(ctx, 'Thopter')).toHaveLength(1);
    expect(named(ctx, 'Soldier')).toHaveLength(1);
  });

  it('does not touch another player’s token event', () => {
    const ctx = pod('other-player');
    spawn(ctx, 'P1', stridehangar());
    spawn(ctx, 'P1', doublingSeason());
    createToken(ctx, TREASURE, 'P2');
    expect(named(ctx, 'Treasure')).toHaveLength(1);
    expect(named(ctx, 'Thopter')).toHaveLength(0);
  });
});

describe('Sarkhan, Dragon Ascendant beholds a Dragon (CR 701.4a)', () => {
  const etb = () => interpretCard(sarkhan()).triggers[0]!;

  it('makes no Treasure with no Dragon to behold', () => {
    const ctx = pod('sarkhan-none');
    const source = spawn(ctx, 'P1', sarkhan());
    pump(executeAbility(ctx, permanentSource(source), etb(), []), undefined, { strict: true });
    expect(named(ctx, 'Treasure')).toHaveLength(0);
  });

  it('makes a Treasure when you control a Dragon', () => {
    const ctx = pod('sarkhan-control');
    const source = spawn(ctx, 'P1', sarkhan());
    spawn(ctx, 'P1', testDragon());
    pump(executeAbility(ctx, permanentSource(source), etb(), []), undefined, { strict: true });
    expect(named(ctx, 'Treasure')).toHaveLength(1);
  });

  it('makes a Treasure when you reveal a Dragon card from your hand, and not when you decline', () => {
    const ctx = pod('sarkhan-reveal');
    const source = spawn(ctx, 'P1', sarkhan());
    conjure(ctx, 'P1', testDragon(), 'hand');
    pump(
      executeAbility(ctx, permanentSource(source), etb(), []),
      (decision) => pick(decision, 'Reveal a Dragon card'),
      { strict: true },
    );
    expect(named(ctx, 'Treasure')).toHaveLength(1);

    const declined = pod('sarkhan-decline');
    const again = spawn(declined, 'P1', sarkhan());
    conjure(declined, 'P1', testDragon(), 'hand');
    pump(
      executeAbility(declined, permanentSource(again), etb(), []),
      (decision) => pick(decision, "Don't reveal"),
      { strict: true },
    );
    expect(named(declined, 'Treasure')).toHaveLength(0);
  });

  it('a Dragon entering gives Sarkhan a counter, and makes it a flying Dragon until end of turn', () => {
    const ctx = pod('sarkhan-dragon-enters');
    const source = spawn(ctx, 'P1', sarkhan());
    const [, dragonEnters, ...others] = interpretCard(sarkhan()).triggers;
    if (dragonEnters === undefined) throw new Error('Sarkhan has no Dragon trigger');
    expect(others).toEqual([]);
    pump(executeAbility(ctx, permanentSource(source), dragonEnters, []), undefined, {
      strict: true,
    });
    const chars = computeCharacteristics(ctx, source);
    expect(source.counters['+1/+1']).toBe(1);
    expect(chars.subtypes).toEqual(expect.arrayContaining(['Human', 'Druid', 'Dragon']));
    expect(chars.keywords).toContain('flying');
    expect([chars.power, chars.toughness]).toEqual([3, 3]);
  });
});

describe('"exile until this leaves" follows the exiled object (CR 400.7, 610.3)', () => {
  const exileUntil: Ability = {
    kind: 'triggered',
    targets: [{ kind: 'permanent' }],
    effects: [{ op: 'exileUntilSourceLeaves', targetSlot: 0 }],
  } as Ability;

  it('returns the object it exiled', () => {
    const ctx = pod('until-returns');
    const source = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Test Tribunal',
        typeLine: 'Enchantment',
        manaCost: '{3}{W}',
        power: null,
        toughness: null,
        oracleText: '',
      }),
    );
    const victim = spawn(ctx, 'P2', bear());
    pump(executeAbility(ctx, permanentSource(source), exileUntil, [victim.id]), undefined, {
      strict: true,
    });
    expect(ctx.state.exile.some((card) => card.cardId === victim.cardId)).toBe(true);
    pump(moveObject(ctx, source, { zone: 'graveyard' }), undefined, { strict: true });
    expect(ctx.state.battlefield.some((perm) => perm.cardId === victim.cardId)).toBe(true);
  });

  it('does not return the card after it left exile and was exiled again by something else', () => {
    const ctx = pod('until-new-object');
    const source = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Test Tribunal',
        typeLine: 'Enchantment',
        manaCost: '{3}{W}',
        power: null,
        toughness: null,
        oracleText: '',
      }),
    );
    const victim = spawn(ctx, 'P2', bear());
    pump(executeAbility(ctx, permanentSource(source), exileUntil, [victim.id]), undefined, {
      strict: true,
    });
    const exiled = ctx.state.exile.find((card) => card.cardId === victim.cardId)!;
    const inHand = pump(moveObject(ctx, exiled, { zone: 'hand' }), undefined, {
      strict: true,
    }).value!;
    pump(moveObject(ctx, inHand, { zone: 'exile' }), undefined, { strict: true });
    pump(moveObject(ctx, source, { zone: 'graveyard' }), undefined, { strict: true });
    expect(ctx.state.battlefield.some((perm) => perm.cardId === victim.cardId)).toBe(false);
    expect(ctx.state.exile.some((card) => card.cardId === victim.cardId)).toBe(true);
  });
});
