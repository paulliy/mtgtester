/**
 * Snow mana and creatures that block more than one attacker.
 *
 * - 107.4h: {S} is paid with one mana of any type from a snow source, and "{S} spent" counts
 *   every snow mana spent, whichever part of the cost it paid.
 * - 509.1b, 510.1d: "can block an additional creature" effects add together, and a creature
 *   blocking several attackers divides its combat damage among them.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { canPay, manaValueOf, parseManaCost } from '../src/mana/cost';
import { createGame } from '../src/state/game';
import { blockedAttackers, removeFromCombat } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runCombatAndExtraCombats } from '../src/turn/turn';
import {
  copies,
  declareAttacks,
  declareBlocks,
  forest,
  gameConfig,
  oracle,
  pick,
  pump,
  spawn,
  splitDamage,
} from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/snow-and-extra-blocks-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);
const pinned = (name: string): OracleCard => {
  const found = pins.find((card) => card.name === name);
  if (found === undefined) throw new Error(`missing pinned Oracle fixture for ${name}`);
  return found;
};

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Each creature your opponents control can block an additional creature each combat.',
      'This creature can block an additional creature with flying each combat.',
      'You gain 1 life for each {G} spent to cast this spell.',
    ])
      expect(
        interpretCard(oracle({ name: 'Near Miss', typeLine: 'Creature — Bear', oracleText: text }))
          .modeled,
        text,
      ).toBe(false);
  });
});

describe('{S}', () => {
  it('reads as a pip worth one mana that a cost without snow mana can’t be paid with', () => {
    const parsed = parseManaCost('{1}{S}{S}');
    expect(parsed.cost).toMatchObject({ generic: 1, snow: 2 });
    expect(manaValueOf(parsed.cost)).toBe(3);
    const source = (cardId: string, snow: boolean) => ({
      cardId,
      units: [['G' as const]],
      costs: [],
      ...(snow ? { snow: true as const } : {}),
    });
    const pay = (...snow: boolean[]): boolean =>
      canPay(
        parsed.cost!,
        [],
        snow.map((s, i) => source(`land-${i}`, s)),
      );
    expect(pay(true, true, false)).toBe(true);
    expect(pay(true, false, true)).toBe(true);
    expect(pay(true, true, true)).toBe(true);
    expect(pay(true, false, false, false)).toBe(false);
    expect(pay(true, true)).toBe(false);
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<Pick<CardScenario, 'expect' | 'continue' | 'turn' | 'end'>>;
const bear = (name: string, power: string, toughness = power, oracleText = '') => ({
  name,
  typeLine: 'Creature — Bear',
  manaCost: '{1}',
  oracleText,
  power,
  toughness,
});
const support = [
  bear('Lab Bear', '2'),
  bear('Lab Ogre', '4'),
  bear('Lab Guard', '4', '9'),
  { ...bear('Lab Captain', '2'), typeLine: 'Legendary Creature — Human' },
  { name: 'Lab Frost', typeLine: 'Snow Sorcery', manaCost: '{1}', oracleText: 'You gain 1 life.' },
];

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'case',
          title: card,
          clauses: [1],
          instructions: ['Play the script.'],
          expectedOutcome: 'The listed facts hold.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1' as const,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const hand = (facts: { has?: string[]; lacks?: string[] }) => ({
  zone: { player: 'P1' as const, zone: 'hand' as const, ...facts },
});
const life = (equals: number) => ({ life: { player: 'P1' as const, equals } });
const stats = (card: string, size: number) => ({ stats: { card, power: size, toughness: size } });

describe('snow cards in play', () => {
  it('snow-pips-need-snow — a plain land can’t pay {S}, in any amount', () => {
    const animate = (battlefield: string[]) => () =>
      play('Faceless Haven', {
        seats: { P1: { battlefield: ['Faceless Haven', ...battlefield] } },
        script: [p1('/^Faceless Haven/')],
      });
    expect(animate(many('Snow-Covered Forest', 3))).not.toThrow();
    expect(animate(['Snow-Covered Forest', ...many('Forest', 5)])).toThrow();
  });

  it('snow-card-from-the-top — a card that isn’t snow stays on top', () => {
    for (const [card, lands] of [
      ['Scrying Sheets', ['Snow-Covered Forest', 'Forest']],
      ['Frost Augur', ['Snow-Covered Forest']],
    ] as const)
      play(card, {
        seats: { P1: { battlefield: [card, ...lands], libraryTop: ['Swamp'] } },
        script: [p1(`/^${card}/`)],
        expect: [hand({ lacks: ['Swamp'] })],
      });
  });

  it('snow-card-may-stay — taking the snow card is optional', () => {
    play('Frost Augur', {
      seats: {
        P1: {
          battlefield: ['Frost Augur', 'Snow-Covered Forest'],
          libraryTop: ['Snow-Covered Swamp'],
        },
      },
      script: [p1('/^Frost Augur/'), p1('/^(?!.*Snow-Covered Swamp)/')],
      expect: [hand({ lacks: ['Snow-Covered Swamp'] })],
    });
  });

  it('three-way-search — snow permanents, legendary cards and Sagas, and nothing else', () => {
    const find = (name: string) => () =>
      play('Search for Glory', {
        seats: {
          P1: {
            hand: ['Search for Glory'],
            battlefield: many('Plains', 3),
            libraryTop: [
              'Lab Captain',
              'The War in Heaven',
              'Snow-Covered Swamp',
              'Lab Bear',
              'Lab Frost',
            ],
          },
        },
        script: [p1('/^Cast Search for Glory/'), p1(`/${name}/`)],
        // No snow mana was spent, so no life.
        expect: [hand({ has: [name] }), life(40)],
      });
    for (const name of ['Lab Captain', 'The War in Heaven', 'Snow-Covered Swamp'])
      expect(find(name), name).not.toThrow();
    for (const name of ['Lab Bear', 'Lab Frost']) expect(find(name), name).toThrow();
  });

  it('snow-mana-first — a spell that counts snow mana is paid with as much as it can be', () => {
    play('Search for Glory', {
      seats: {
        P1: {
          hand: ['Search for Glory'],
          battlefield: [...many('Plains', 3), ...many('Snow-Covered Plains', 3)],
          libraryTop: ['Lab Captain'],
        },
      },
      script: [p1('/^Cast Search for Glory/'), p1('/Lab Captain/')],
      expect: [life(43)],
    });
  });

  it('distribute-choices — nothing chosen, or every counter placed', () => {
    const seats = {
      P1: {
        hand: ['Blessing of Frost'],
        battlefield: ['Lab Bear', 'Lab Ogre', ...many('Snow-Covered Forest', 4)],
        libraryTop: ['Swamp', 'Mountain'],
      },
    };
    play('Blessing of Frost', {
      seats,
      script: [p1('/^Cast Blessing of Frost/'), p1('/^Choose nothing$/')],
      expect: [stats('Lab Bear', 2), hand({ has: ['Swamp'], lacks: ['Mountain'] })],
    });
    play('Blessing of Frost', {
      seats,
      script: [
        p1('/^Cast Blessing of Frost/'),
        ...[1, 2, 3, 4].map((n) => p1(`/on Lab Bear \\(${n}\\)/`)),
      ],
      expect: [stats('Lab Bear', 6), stats('Lab Ogre', 4), hand({ has: ['Swamp', 'Mountain'] })],
    });
  });
});

/** P2 attacks nobody; P1 attacks P2 with `attackers`, and P2 answers as told. */
function combat(
  ctx: GameContext,
  attackers: EnginePermanent[],
  plan: {
    blocks: Record<string, string>;
    /** The option to pick for each further block, in order; anything left over is declined. */
    also?: RegExp[];
    /** A division, or the index of the "all damage to" option to pick. */
    split?: Record<string, number> | number;
  },
): { offers: string[][]; splits: number } {
  const also = [...(plan.also ?? [])];
  const offers: string[][] = [];
  let splits = 0;
  pump(
    runCombatAndExtraCombats(ctx),
    (decision) => {
      if (decision.presentationAttackDeclaration !== undefined)
        return declareAttacks(decision, (id) => (attackers.some((a) => a.id === id) ? 'P2' : null));
      if (decision.presentationBlockDeclaration !== undefined)
        return declareBlocks(decision, (id) => plan.blocks[id] ?? null);
      if (decision.options.some((option) => option.type === 'blockAnother')) {
        offers.push(decision.options.map((option) => option.description));
        return pick(decision, also.shift() ?? /^Block no more$/);
      }
      if (decision.combatDamageSplit !== undefined) {
        splits++;
        return typeof plan.split === 'number'
          ? { index: plan.split, targets: new Map() }
          : splitDamage(plan.split ?? {});
      }
      const pass = decision.options.findIndex((option) => option.type === 'pass');
      return { index: Math.max(pass, 0), targets: new Map() };
    },
    { strict: true },
  );
  return { offers, splits };
}

function pod(): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, forest) })),
      { seed: 'extra-blocks' },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}
const body = (name: string, power: number, toughness: number, oracleText = '') =>
  oracle({
    name,
    typeLine: 'Creature — Bear',
    power: String(power),
    toughness: String(toughness),
    oracleText,
  });
const lifeOf = (ctx: GameContext, id: string) => ctx.state.players.find((p) => p.id === id)!.life;
const alive = (ctx: GameContext, perm: EnginePermanent) =>
  ctx.state.battlefield.some((p) => p.id === perm.id);

describe('blocking more than one creature', () => {
  const board = (attackerText: string[], ...statics: string[]) => {
    const ctx = pod();
    for (const name of statics) spawn(ctx, 'P2', pinned(name));
    const attackers = attackerText.map((text, i) =>
      spawn(ctx, 'P1', body(`Raider ${i + 1}`, 2, 3, text)),
    );
    const guard = spawn(ctx, 'P2', body('Guard', 4, 20, 'Whenever Guard blocks, you gain 1 life.'));
    return { ctx, attackers, guard };
  };

  it('blocks-add-together — two Brave the Sands let a creature block three attackers', () => {
    for (const [copies, blocked] of [
      [0, 1],
      [1, 2],
      [2, 3],
    ] as const) {
      const { ctx, attackers, guard } = board(['', '', '', ''], ...many('Brave the Sands', copies));
      combat(ctx, attackers, {
        blocks: { [guard.id]: attackers[0]!.id },
        also: [/Raider 2/, /Raider 3/, /Raider 4/],
      });
      // 2 damage for each unblocked attacker; "whenever it blocks" triggered once (CR 509.3a).
      expect(lifeOf(ctx, 'P2')).toBe(40 - 2 * (4 - blocked) + 1);
    }
  });

  it('blocker-divides-damage — its controller splits its damage among the attackers', () => {
    const { ctx, attackers, guard } = board(['', ''], 'Brave the Sands');
    const [first, second] = attackers as [EnginePermanent, EnginePermanent];
    const { splits } = combat(ctx, attackers, {
      blocks: { [guard.id]: first.id },
      also: [/Raider 2/],
      split: { [first.id]: 1, [second.id]: 3 },
    });
    expect(splits).toBe(1);
    expect([alive(ctx, first), alive(ctx, second)]).toEqual([true, false]);
    expect([first.damageMarked, guard.damageMarked]).toEqual([1, 4]);
    expect(guard.blocking).toBeNull();
    expect(guard.alsoBlocking).toBeUndefined();
  });

  it('all-damage-to-one — picking "all damage to" a creature without a division sends it there', () => {
    for (const chosen of [0, 1]) {
      const { ctx, attackers, guard } = board(['', ''], 'Brave the Sands');
      combat(ctx, attackers, {
        blocks: { [guard.id]: attackers[0]!.id },
        also: [/Raider 2/],
        split: chosen,
      });
      expect(attackers.map((attacker) => alive(ctx, attacker))).toEqual([
        chosen !== 0,
        chosen !== 1,
      ]);
    }
  });

  it('blocked-attacker-leaves — an attacker that dies first leaves all the damage to the other', () => {
    const { ctx, attackers, guard } = board(['', ''], 'Brave the Sands');
    const [first, second] = attackers as [EnginePermanent, EnginePermanent];
    const quick = spawn(ctx, 'P2', body('Quick Guard', 3, 3, 'First strike'));
    const { splits } = combat(ctx, attackers, {
      blocks: { [guard.id]: first.id, [quick.id]: first.id },
      also: [/Raider 2/],
    });
    expect(splits).toBe(0);
    expect([alive(ctx, first), alive(ctx, second)]).toEqual([false, false]);
    expect(guard.damageMarked).toBe(2);
  });

  it('attacker-removed-from-combat — the creature goes on blocking the other attackers', () => {
    const { ctx, attackers, guard } = board(['', '', '']);
    const [first, second, third] = attackers as [EnginePermanent, EnginePermanent, EnginePermanent];
    guard.blocking = first.id;
    guard.alsoBlocking = [second.id, third.id];
    removeFromCombat(ctx, first);
    expect(blockedAttackers(guard)).toEqual([second.id, third.id]);
    removeFromCombat(ctx, third);
    expect(blockedAttackers(guard)).toEqual([second.id]);
    removeFromCombat(ctx, second);
    expect(blockedAttackers(guard)).toEqual([]);
  });

  it('extra-block-limits — evasion, menace and blocker limits hold for the extra blocks', () => {
    const { ctx, attackers, guard } = board(
      ['', 'Flying', 'Menace', "Raider 4 can't be blocked by more than one creature."],
      'Brave the Sands',
    );
    const second = spawn(ctx, 'P2', body('Second Guard', 1, 20));
    const { offers } = combat(ctx, attackers, {
      blocks: { [guard.id]: attackers[0]!.id, [second.id]: attackers[3]!.id },
      also: [/Raider 3/],
    });
    expect(offers).toEqual([
      // Second Guard could still join on the menace attacker; Raider 4 is full.
      ['Guard also blocks Raider 3', 'Block no more'],
      ['Second Guard also blocks Raider 1', 'Second Guard also blocks Raider 3', 'Block no more'],
    ]);
    // Second Guard declined, so one creature can't block the menace attacker: 2 flying, 2 menace.
    expect(lifeOf(ctx, 'P2')).toBe(40 - 4 + 1);
  });

  it('two-extra-blocks-beat-menace — two extra blocks together are legal', () => {
    const { ctx, attackers, guard } = board(['', 'Menace'], 'Brave the Sands');
    const second = spawn(ctx, 'P2', body('Second Guard', 1, 20));
    combat(ctx, attackers, {
      blocks: { [guard.id]: attackers[0]!.id, [second.id]: attackers[0]!.id },
      also: [/Raider 2/, /Raider 2/],
    });
    expect(lifeOf(ctx, 'P2')).toBe(41);
  });

  it('extra-block-lure — a lured creature must also block the second lure', () => {
    const lure = 'All creatures able to block this creature do so.';
    const { ctx, attackers, guard } = board([lure, lure], 'Brave the Sands');
    const { offers } = combat(ctx, attackers, { blocks: { [guard.id]: attackers[0]!.id } });
    expect(offers).toEqual([]);
    expect(lifeOf(ctx, 'P2')).toBe(41);
  });

  it('valor-made-real-one-turn — the permission is gone on a later turn', () => {
    for (const [turn, damage] of [
      [3, 0],
      [2, 2],
    ] as const) {
      const { ctx, attackers, guard } = board(['', '']);
      guard.blocksAnyNumberTurn = turn;
      combat(ctx, attackers, { blocks: { [guard.id]: attackers[0]!.id }, also: [/Raider 2/] });
      expect(lifeOf(ctx, 'P2')).toBe(41 - damage);
    }
  });
});
