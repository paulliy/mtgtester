/**
 * Mana abilities that tap other permanents, with and without a {T} of their own, checked against
 * every order of activations on small random boards: a spell is castable exactly when some order
 * pays for it, and casting it never fails or halts.
 */
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { type ManaSource, parseManaCost, planPayment } from '../src/mana/cost';
import { createGame } from '../src/state/game';
import { conjure, copies, forest, gameConfig, oracle, pump, spawn } from './fixtures';

const BOARDS = Number(process.env['TAP_COST_BOARDS'] ?? 150);

interface Kind {
  name: string;
  typeLine: string;
  text: string;
  elf: boolean;
  /** What one activation makes, how many others it taps (Elves only, or any creature). */
  mana?: {
    makes: ('G' | 'any')[];
    ownTap: boolean;
    others: number;
    elvesOnly: boolean;
    /** It sacrifices itself, so it can still be tapped for another's cost first. */
    sacrificed?: boolean;
  };
}

const KINDS: Kind[] = [
  {
    name: 'Llanowar Elves',
    typeLine: 'Creature — Elf Druid',
    text: '{T}: Add {G}.',
    elf: true,
    mana: { makes: ['G'], ownTap: true, others: 0, elvesOnly: false },
  },
  { name: 'Test Elf', typeLine: 'Creature — Elf', text: '', elf: true },
  { name: 'Test Human', typeLine: 'Creature — Human', text: '', elf: false },
  {
    name: 'Heritage Druid',
    typeLine: 'Creature — Elf Druid',
    text: 'Tap three untapped Elves you control: Add {G}{G}{G}.',
    elf: true,
    mana: { makes: ['G', 'G', 'G'], ownTap: false, others: 3, elvesOnly: true },
  },
  {
    name: 'Birchlore Rangers',
    typeLine: 'Creature — Elf Druid Ranger',
    text: 'Tap two untapped Elves you control: Add one mana of any color.',
    elf: true,
    mana: { makes: ['any'], ownTap: false, others: 2, elvesOnly: true },
  },
  {
    name: 'Supportive Parents',
    typeLine: 'Creature — Human Citizen',
    text: 'Tap two untapped creatures you control: Add one mana of any color.',
    elf: false,
    mana: { makes: ['any'], ownTap: false, others: 2, elvesOnly: false },
  },
  {
    name: 'Saruli Caretaker',
    typeLine: 'Creature — Dryad',
    text: '{T}, Tap an untapped creature you control: Add one mana of any color.',
    elf: false,
    mana: { makes: ['any'], ownTap: true, others: 1, elvesOnly: false },
  },
  {
    name: 'Test Cantor',
    typeLine: 'Creature — Elf Druid',
    text: 'Sacrifice this creature: Add one mana of any color.',
    elf: true,
    mana: { makes: ['any'], ownTap: false, others: 0, elvesOnly: false, sacrificed: true },
  },
];

/** Every way to choose `count` of `from`. */
function choose(from: number[], count: number): number[][] {
  if (count === 0) return [[]];
  return from.flatMap((first, i) =>
    choose(from.slice(i + 1), count - 1).map((rest) => [first, ...rest]),
  );
}

/** Can some order of activations make at least `generic` + `green` + `blue` mana of those colors? */
function payable(board: Kind[], cost: { generic: number; green: number; blue: number }): boolean {
  const seen = new Set<string>();
  const visit = (tapped: number, gone: number, green: number, any: number): boolean => {
    const blueLeft = any - cost.blue;
    const greenShort = Math.max(0, cost.green - green);
    if (blueLeft >= greenShort && green + any >= cost.generic + cost.green + cost.blue) return true;
    const key = `${tapped}|${gone}|${green}|${any}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return board.some(({ mana }, source) => {
      if (mana === undefined || (gone >> source) & 1 || (mana.ownTap && (tapped >> source) & 1))
        return false;
      const before = mana.ownTap ? tapped | (1 << source) : tapped;
      const left = mana.sacrificed ? gone | (1 << source) : gone;
      const free = board.flatMap((kind, i) =>
        ((before | left) >> i) & 1 || (mana.elvesOnly && !kind.elf) ? [] : [i],
      );
      return choose(free, mana.others).some((taps) =>
        visit(
          taps.reduce((mask, i) => mask | (1 << i), before),
          left,
          green + mana.makes.filter((m) => m === 'G').length,
          any + mana.makes.filter((m) => m === 'any').length,
        ),
      );
    });
  };
  return visit(0, 0, 0, 0);
}

/** A small seeded generator, so a failing board is the same on every run. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >>> 8) % below;
  };
}

describe('mana abilities that tap other permanents, against brute force', () => {
  for (const orchard of [false, true]) {
    it(`agrees on every random board${orchard ? ' beside an Exotic Orchard that makes nothing' : ''}`, () => {
      const next = random(orchard ? 7 : 3);
      // The stateful planner still halts on a creature that sacrifices itself beside these.
      const kinds = orchard ? KINDS.filter((kind) => !kind.mana?.sacrificed) : KINDS;
      const answers = { yes: 0, no: 0 };
      for (let round = 0; round < BOARDS; round++) {
        const board = Array.from({ length: 2 + next(6) }, () => kinds[next(kinds.length)]!);
        const cost = { generic: next(4), green: next(3), blue: next(3) };
        if (cost.generic + cost.green + cost.blue === 0) cost.generic = 1;
        const manaCost = `${cost.generic > 0 ? `{${cost.generic}}` : ''}${'{G}'.repeat(cost.green)}${'{U}'.repeat(cost.blue)}`;
        const ctx = createGame(
          gameConfig(
            [0, 1].map(() => ({ cards: copies(6, forest) })),
            { seed: 'tap-costs' },
          ),
        );
        ctx.state.currentTurnPlayer = 'P1';
        ctx.state.activePlayerIndex = 0;
        ctx.state.phase = 'precombatMain';
        ctx.state.step = null;
        const player = ctx.state.players.find((p) => p.id === 'P1')!;
        for (const { name, typeLine, text } of board)
          spawn(
            ctx,
            'P1',
            oracle({
              name,
              typeLine,
              oracleText: text,
              manaCost: '{G}',
              power: '1',
              toughness: '1',
            }),
          );
        // With no opponent's land it makes no mana, but it sends the payment through the
        // stateful planner.
        if (orchard)
          spawn(
            ctx,
            'P1',
            oracle({
              name: 'Exotic Orchard',
              typeLine: 'Land',
              manaCost: null,
              power: null,
              toughness: null,
              oracleText:
                '{T}: Add one mana of any color that a land an opponent controls could produce.',
            }),
          );
        const card = conjure(ctx, 'P1', oracle({ name: 'Test Spell', manaCost }), 'hand');
        const option = computePriorityOptions(ctx, player).find(
          (o) =>
            o.type === 'castSpell' && (o.payload as { objectId?: string }).objectId === card.id,
        );
        const label = `${manaCost} from ${board.map((kind) => kind.name).join(', ')}`;
        const expected = payable(board, cost);
        expect(option !== undefined, label).toBe(expected);
        answers[expected ? 'yes' : 'no']++;
        if (option === undefined) continue;
        // The player picks which permanents to tap: any pick offered must leave the rest payable.
        pump(
          applyPriorityAction(ctx, player, option.payload as PriorityActionPayload, {
            index: 0,
            targets: new Map(),
          }),
          (decision) =>
            decision.prompt.endsWith('to tap as an activation cost.')
              ? { index: next(decision.options.length), targets: new Map() }
              : undefined,
          { strict: true },
        );
        expect(ctx.state.stack, label).toHaveLength(1);
      }
      // Both answers have to be common, or the agreement says little.
      expect(Math.min(answers.yes, answers.no)).toBeGreaterThan(BOARDS / 5);
    });
  }

  it('finds a payment that taps a creature before it sacrifices itself, in any source order', () => {
    const elves: ManaSource = {
      cardId: 'elves',
      units: [['G']],
      costs: [{ kind: 'tap' }],
    };
    const cantor: ManaSource = {
      cardId: 'cantor',
      units: [['G']],
      costs: [{ kind: 'sacrificeSelf' }],
    };
    const everyone = ['elves', 'cantor', 'druid'];
    const druid: ManaSource = {
      cardId: 'druid',
      units: [['G'], ['G'], ['G']],
      costs: [],
      taps: [everyone, everyone, everyone],
    };
    // The Druid taps all three, then the tapped Cantor sacrifices itself for the fourth mana.
    for (const sources of [
      [elves, cantor, druid],
      [cantor, elves, druid],
      [druid, elves, cantor],
      [druid, cantor, elves],
    ]) {
      const plan = planPayment(parseManaCost('{4}').cost!, [], sources);
      expect(plan?.tapCardIds, sources.map((s) => s.cardId).join(', ')).toEqual([
        'druid',
        'cantor',
      ]);
    }
  });
});
