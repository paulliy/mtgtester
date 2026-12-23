/**
 * Everflowing Chalice ("{C} for each charge counter on this") beside Springleaf Drum, whose cost
 * taps a creature. The mana planner treated an amount read from a source's own counters or power
 * as one the payment could raise, so a spell the board could not pay for halted the game while the
 * menu was built (random-deck game 249). There, a static that reads its controller's life
 * (Thraben Doomsayer) switched the planner's bounds off as well, though nothing could change life.
 */
import { describe, expect, it } from 'vitest';
import { computePriorityOptions } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { parseManaCost } from '../src/mana/cost';
import {
  characteristicsFixedDuringPayment,
  paymentLeavesLifeAlone,
} from '../src/mana/payment-stability';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { conjure, copies, forest, gameConfig, oracle, spawn } from './fixtures';

const chalice = () =>
  oracle({
    name: 'Everflowing Chalice',
    typeLine: 'Artifact',
    manaCost: '{0}',
    power: null,
    toughness: null,
    oracleText:
      'Multikicker {2}\nThis artifact enters with a charge counter on it for each time it was kicked.\n{T}: Add {C} for each charge counter on this artifact.',
  });
const marwyn = () =>
  oracle({
    name: 'Marwyn, the Nurturer',
    typeLine: 'Legendary Creature — Elf Druid',
    manaCost: '{2}{G}',
    power: '1',
    toughness: '1',
    oracleText: "{T}: Add an amount of {G} equal to Marwyn's power.",
  });
const drum = () =>
  oracle({
    name: 'Springleaf Drum',
    typeLine: 'Artifact',
    manaCost: '{1}',
    power: null,
    toughness: null,
    oracleText: '{T}, Tap an untapped creature you control: Add one mana of any color.',
  });
const doomsayer = () =>
  oracle({
    name: 'Thraben Doomsayer',
    typeLine: 'Creature — Human Cleric',
    manaCost: '{1}{W}{W}',
    power: '2',
    toughness: '2',
    oracleText:
      'Fateful hour — As long as you have 5 or less life, other creatures you control get +2/+2.',
  });
const talisman = () =>
  oracle({
    name: 'Pristine Talisman',
    typeLine: 'Artifact',
    manaCost: '{3}',
    power: null,
    toughness: null,
    oracleText: '{T}: Add {C}. You gain 1 life.',
  });

function game(): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(3, forest) })),
      { seed: 'counter-planner' },
    ),
  );
  ctx.strictInvariants = true;
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 4,
    phase: 'precombatMain',
    step: null,
  });
  return ctx;
}

/** A Chalice worth {C}{C}, a Drum with one creature to tap, and one Forest: four mana. */
function chaliceBoard(): GameContext {
  const ctx = game();
  spawn(ctx, 'P1', chalice()).counters['charge'] = 2;
  spawn(ctx, 'P1', drum());
  spawn(ctx, 'P1', forest());
  return ctx;
}

const elf = () => oracle({ name: 'Test Elf', typeLine: 'Creature — Elf', manaCost: '{G}' });

function offers(ctx: GameContext, manaCost: string): boolean {
  const card = oracle({
    name: 'Test Giant',
    typeLine: 'Creature — Giant',
    manaCost,
    power: '5',
    toughness: '5',
  });
  conjure(ctx, 'P1', card, 'hand');
  return computePriorityOptions(ctx, playerById(ctx, 'P1')).some(
    (action) => action.type === 'castSpell' && action.description.includes('Test Giant'),
  );
}

describe('a source that counts its own counters or power, beside a cost that taps a creature', () => {
  it('models every card here', () => {
    for (const card of [chalice(), marwyn(), drum(), doomsayer(), talisman()])
      expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('offers a spell that needs the Chalice, the Drum and the land', () => {
    const ctx = chaliceBoard();
    spawn(ctx, 'P1', elf());
    expect(offers(ctx, '{2}{G}{W}')).toBe(true);
  });

  it('does not offer a spell one mana above the board, and does not halt', () => {
    const ctx = chaliceBoard();
    spawn(ctx, 'P1', elf());
    expect(offers(ctx, '{3}{G}{W}')).toBe(false);
  });

  it('does not offer a spell whose colors the board lacks, and does not halt', () => {
    const ctx = chaliceBoard();
    spawn(ctx, 'P1', elf());
    expect(offers(ctx, '{W}{W}')).toBe(false);
  });

  it("counts Marwyn's power, and never taps Marwyn twice", () => {
    const ctx = game();
    spawn(ctx, 'P1', marwyn()).counters['+1/+1'] = 2;
    spawn(ctx, 'P1', drum());
    expect(offers(ctx, '{3}{G}')).toBe(false);
    spawn(ctx, 'P1', elf());
    expect(offers(ctx, '{2}{G}{W}')).toBe(true);
  });

  it('answers beside a static that reads life, which this payment cannot change', () => {
    const ctx = chaliceBoard();
    playerById(ctx, 'P1').life = 5;
    spawn(ctx, 'P1', doomsayer());
    expect(offers(ctx, '{2}{G}{W}')).toBe(true);
    const short = chaliceBoard();
    playerById(short, 'P1').life = 5;
    spawn(short, 'P1', doomsayer());
    expect(offers(short, '{W}{W}')).toBe(false);
  });
});

describe('a static that reads life during a payment', () => {
  const fixed = (cards: ReturnType<typeof oracle>[], cost: string): boolean =>
    paymentLeavesLifeAlone(
      parseManaCost(cost).cost!,
      cards.flatMap((card) => interpretCard(card).manaAbilities),
    );

  it('is fixed only while no life can be paid, gained or lost', () => {
    const statics = [interpretCard(doomsayer())];
    expect(characteristicsFixedDuringPayment(statics)).toBe(false);
    expect(characteristicsFixedDuringPayment(statics, true)).toBe(true);
    expect(fixed([chalice(), drum()], '{2}{W}')).toBe(true);
    expect(fixed([chalice(), talisman()], '{2}{W}')).toBe(false);
    expect(fixed([chalice()], '{2}{W/P}')).toBe(false);
  });
});
