/**
 * Batch 52: artifacts, enchantments and instants whose rules text no other card shares.
 *
 * - 603.7: delayed triggers for the next attack or the next spell, each firing once.
 * - 605.1a and 605.3b: a mana ability that also sets up a trigger still doesn't use the stack.
 * - 607.2a: "exiled with ~" and "the exiled card" name what that ability exiled.
 * - 122.1h: a finality counter. Hone counters add +1/+0 to the equipped creature.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/last-acts-oracle.json', import.meta.url), 'utf8'),
  ) as {
    cards: { card: OracleCard }[];
  }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const near = (oracleText: string, typeLine = 'Enchantment') =>
      expect(
        interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{W}', oracleText }))
          .modeled,
        oracleText,
      ).toBe(false);
    near(
      'Whenever a land an opponent controls is tapped for mana, tap all lands that player controls with the same name as that land.',
    );
    near(
      'Whenever a creature enters, if it was cast, exile it, then return one other card exiled with this artifact to the battlefield under its owner’s control.',
    );
    near(
      'At the beginning of each upkeep, creatures you control gain flying until end of turn if a creature you control has flying. The same is true for landwalk and vigilance.',
    );
    near(
      'When you next cast an instant spell, cast a sorcery spell, or activate an ability this turn, copy that spell or ability twice. You may choose new targets for the copies.',
      'Instant',
    );
    near(
      'Whenever a land with the same name as the exiled card is tapped for mana, its controller adds one mana of any type that land produced.',
    );
    near(
      '{T}: Add {C}{C}. When you next cast a spell with {X} in its mana cost this turn, you gain X life.',
      'Artifact',
    );
    near(
      'Whenever this Vehicle deals combat damage to a player, you may cast the exiled card without paying its mana cost. If you do, return this Vehicle to its owner’s hand.\nCrew 2',
      'Artifact — Vehicle',
    );
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<
    Pick<
      CardScenario,
      'expect' | 'commanders' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'
    >
  >;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string, oracleText = '') => ({
  ...spell(name, 'Creature — Bear', manaCost, oracleText),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Cub', '{1}', '2'),
  creature('Lab Brute', '{2}', '4'),
  creature('Lab Drake', '{1}', '2', 'Flying'),
  creature('Lab Fish', '{1}', '2', 'Islandwalk'),
  creature('Lab Knight', '{1}', '2', 'Protection from red'),
  creature('Lab Champion', '{1}', '3', 'Double strike'),
  { ...creature('Lab Wolf', '{1}', '2'), typeLine: 'Creature — Wolf' },
  { ...creature('Lab Lord', '{1}', '1'), typeLine: 'Creature — Time Lord' },
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature — Wall' },
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to any target.'),
  spell('Lab Fountain', 'Sorcery', '{X}', 'You gain X life.'),
  spell('Lab Raze', 'Sorcery', '{1}', 'Destroy target creature.'),
  spell('Lab Toll', 'Sorcery', '{1}', 'Target player sacrifices a creature of their choice.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{T}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Rally', 'Sorcery', '{1}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Relic', 'Artifact', '{3}'),
  spell('Lab Rush', 'Enchantment', '{1}', 'Artifacts you control have haste.'),
  { name: 'Lab Mill', typeLine: 'Land', oracleText: '{T}: Add {C}.' },
  { name: 'Lab Haven', typeLine: 'Land', oracleText: '{T}: Add {R} or {G}.' },
  {
    ...spell('Lab Walker', 'Legendary Planeswalker — Lab', '{1}', '+1: You gain 2 life.'),
    loyalty: '3',
  },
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
const step = (player: 'P1' | 'P2' | 'P3' | 'P4') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
/** The targets of a triggered ability. */
const aim = (...targets: string[]) => p1('/^Targets for/', targets);
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(
    /unused step|matches 0 of|does not answer/,
  );

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];

const dead = (player: 'P1' | 'P2', ...has: string[]) => inZone(player, 'graveyard', { has });
const throughCombat = { throughCombat: true, toPostcombatMain: true } as const;
const attack = (count = 1) => p1('Declare attackers', many('P2', count));
const noBlock = p2('Declare blockers', ['__no_block__']);
const ending = 'gameOver' as const;
const throughEndStep = { throughCombat: true, toPostcombatMain: true, toEndStep: true } as const;
const event = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const lands = (name: string, count: number) => many(name, count);
const has = (player: 'P1' | 'P2', ...names: string[]) =>
  inZone(player, 'battlefield', { has: names });
const lacks = (player: 'P1' | 'P2', ...names: string[]) =>
  inZone(player, 'battlefield', { lacks: names });
/** P2's turn, from before its upkeep, once P1's has ended. */
const theirNext = { turn: { player: 'P1' as const, number: 4 } };
const nextMain = { throughPrecombatMains: 1 } as const;
/** P4's turn, so that P1's upkeep comes next. */
const beforeMine = { turn: { player: 'P4' as const, number: 4 }, continue: nextMain };
const nothing = ['__no_block__'];

describe('Vehicles and Equipment', () => {
  it('the-belligerent — The Belligerent: a Treasure, then the library’s top is playable', () => {
    const ship = 'The Belligerent';
    const seats = board([ship, 'Lab Brute', 'Mountain'], [], {
      libraryTop: ['Lab Study', 'Island', 'Lab Cub'],
    });
    const start = [p1('/Crew/'), p1('Declare attackers', ['P2'])];
    play(ship, {
      continue: throughCombat,
      seats,
      script: [...start, p1('/^Cast Lab Study/'), p1('/^Play Island/')],
      expect: [life('P1', 43), onField('Treasure', 'Island')],
    });
    // Only once it has attacked.
    refused(ship, { seats, script: [p1('/^Cast Lab Study/')] });
  });

  it('tardis — TARDIS: the next spell has cascade, if you control a Time Lord', () => {
    const tardis = 'TARDIS';
    const spec = (helper: string): Play => ({
      continue: throughCombat,
      seats: board(
        [tardis, 'Lab Brute', helper, ...lands('Mountain', 4)],
        ['Lab Relic', 'Lab Study'],
        {
          libraryTop: ['Island', 'Lab Cub', 'Lab Bear'],
        },
      ),
      script: [
        p1('/Crew/'),
        p1('/^Tap Lab Brute/'),
        p1('/^Stop tapping/'),
        p1('Declare attackers', ['P2', '__no_attack__']),
        p1('/^Cast Lab Relic/'),
      ],
    });
    const run = spec('Lab Lord');
    // The second spell has no cascade.
    play(tardis, {
      ...run,
      script: [...run.script, p1('/^Cast Lab Cub/'), p1('/^Cast Lab Study/')],
      expect: [onField('Lab Relic', 'Lab Cub'), life('P1', 43)],
    });
    refused(tardis, {
      ...spec('Lab Wolf'),
      script: [...spec('Lab Wolf').script, p1('/^Cast Lab Cub/')],
    });
  });

  it('smugglers-buggy — Smuggler’s Buggy: the exiled card is cast and the Vehicle comes back', () => {
    const buggy = "Smuggler's Buggy";
    const spec = (...answer: Play['script']): Play => ({
      continue: throughCombat,
      seats: board(['Lab Brute', 'Lab Rush', ...lands('Mountain', 4)], [buggy], {
        libraryTop: ['Lab Study', 'Island', 'Island', 'Island'],
      }),
      script: [
        p1(`/^Cast ${buggy}/`),
        p1('/Lab Study/'),
        p1('/Crew/'),
        p1('Declare attackers', ['P2']),
        ...answer,
      ],
    });
    play(buggy, {
      ...spec(p1('/^Play Lab Study/')),
      expect: [life('P1', 43), inZone('P1', 'hand', { has: [buggy] })],
    });
    play(buggy, {
      ...spec(p1('/^Leave the card/')),
      expect: [life('P1', 40), onField(buggy)],
    });
  });

  it('dream-thiefs-bandana — Dream-Thief’s Bandana: their top card is yours to play, with any mana', () => {
    const bandana = "Dream-Thief's Bandana";
    play(bandana, {
      continue: throughCombat,
      seats: {
        ...board([on(bandana, 'Lab Bear'), 'Lab Bear', 'Island']),
        P2: { libraryTop: ['Lab Blaze', 'Lab Cub'] },
      },
      script: [attack(), p1('/^Cast Lab Blaze/', ['P2'])],
      expect: [life('P2', 35), dead('P2', 'Lab Blaze')],
    });
    // A land is played, not cast.
    play(bandana, {
      continue: throughCombat,
      seats: {
        ...board([on(bandana, 'Lab Bear'), 'Lab Bear']),
        P2: { libraryTop: ['Forest', 'Lab Cub'] },
      },
      script: [attack(), p1('/^Play Forest/')],
      expect: [onField('Forest')],
    });
  });

  it('nazgul-battle-mace — Nazgûl Battle-Mace: a sacrificed permanent is yours unless they pay 3 life', () => {
    const mace = 'Nazgûl Battle-Mace';
    const spec = (choice: string, lifeTotal = 40): Play => ({
      continue: throughCombat,
      seats: {
        ...board([on(mace, 'Lab Bear'), 'Lab Bear']),
        P2: { battlefield: ['Lab Relic'], life: lifeTotal },
      },
      script: [attack(), ...(choice === '' ? [] : [p2(choice)])],
    });
    play(mace, { ...spec('/^Decline/'), expect: [onField('Lab Relic'), life('P2', 38)] });
    play(mace, { ...spec('/^Pay 3 life/'), expect: [dead('P2', 'Lab Relic'), life('P2', 35)] });
    // Two life can't pay for three.
    refused(mace, spec('/^Pay 3 life/', 2));
  });

  it('nazgul-battle-mace — Nazgûl Battle-Mace: a token is no nontoken permanent', () => {
    const mace = 'Nazgûl Battle-Mace';
    const spec = (...victims: string[]): Play => ({
      ...theirTurn,
      seats: {
        ...board([on(mace, 'Lab Bear'), 'Lab Bear']),
        P2: { battlefield: [...lands('Mountain', 2), ...victims], hand: ['Lab Rally', 'Lab Toll'] },
      },
      script: [p2('/^Cast Lab Rally/'), p2('/^Cast Lab Toll/', ['P2'])],
    });
    refused(mace, { ...spec(), script: [...spec().script, p2('/^Decline/')] });
    play(mace, { ...spec(), expect: [lacks('P1', 'Bear'), lacks('P2', 'Bear')] });
  });

  it('sting-bilbos-sword — Sting, Bilbo’s Sword: a hone counter for each of their creatures', () => {
    const sting = "Sting, Bilbo's Sword";
    const spec = (script: Play['script']): Play => ({
      seats: {
        ...board(['Lab Bear', ...lands('Plains', 5)], [sting]),
        P2: { battlefield: ['Lab Cub', 'Lab Brute', 'Lab Relic'] },
        P3: { battlefield: ['Lab Wolf'] },
      },
      script: [p1('/^Cast Sting/'), ...script],
    });
    play(sting, {
      ...spec([aim('P2'), p1('/^Target Lab Bear/')]),
      expect: [stats('Lab Bear', 4, 2), { counters: { card: sting, counter: 'hone', equals: 2 } }],
    });
    // It may stay off, and the counters work once it is equipped.
    play(sting, {
      ...spec([aim('P2'), p1('/no more/'), p1('/Equip/', ['Lab Bear'])]),
      expect: [stats('Lab Bear', 4, 2)],
    });
    play(sting, {
      ...spec([aim('P4'), p1('/^Target Lab Bear/')]),
      expect: [stats('Lab Bear', 2, 2)],
    });
  });
});

describe('enchantments and artifacts', () => {
  it('mirror-of-life-trapping — Mirror of Life Trapping: a cast creature swaps with the last one', () => {
    const mirror = 'Mirror of Life Trapping';
    play(mirror, {
      seats: board([mirror, ...lands('Mountain', 2)], ['Lab Bear', 'Lab Cub']),
      script: [p1('/^Cast Lab Bear/'), p1('/^Cast Lab Cub/')],
      expect: [onField('Lab Bear'), inZone('P1', 'exile', { has: ['Lab Cub'] })],
    });
    // A token wasn't cast, and neither was the one that came back.
    play(mirror, {
      seats: board([mirror, 'Mountain'], ['Lab Rally']),
      script: [p1('/^Cast Lab Rally/')],
      expect: [onField('Bear')],
    });
    // Whoever casts it.
    play(mirror, {
      ...theirTurn,
      seats: { ...board([mirror]), P2: { battlefield: ['Mountain'], hand: ['Lab Bear'] } },
      script: [p2('/^Cast Lab Bear/')],
      expect: [inZone('P2', 'exile', { has: ['Lab Bear'] })],
    });
  });

  it('impulsive-maneuvers — Impulsive Maneuvers: combat damage doubled or prevented', () => {
    const card = 'Impulsive Maneuvers';
    const totals = new Set<number>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f'])
      for (const equals of [36, 40])
        try {
          play(card, {
            continue: throughCombat,
            seed,
            seats: board([card, 'Lab Bear']),
            script: [attack()],
            expect: [life('P2', equals)],
          });
          totals.add(equals);
        } catch (error) {
          expect(String(error)).toMatch(/toEqual|deeply equal/);
        }
    expect([...totals].sort()).toEqual([36, 40]);
  });

  it('all-out-assault — All-Out Assault: a second combat, and an untap at the first attack', () => {
    const card = 'All-Out Assault';
    const seats = board(
      ['Lab Bear', ...lands('Mountain', 2), ...lands('Plains', 2), 'Swamp'],
      [card],
    );
    play(card, {
      continue: throughCombat,
      seats,
      script: [p1(`/^Cast ${card}/`), attack(), attack()],
      // 3 power, twice.
      expect: [life('P2', 34)],
    });
  });

  it('from-the-rubble — From the Rubble: only the chosen type, with a finality counter', () => {
    const card = 'From the Rubble';
    const seats = board(lands('Plains', 6), [card], { graveyard: ['Lab Wolf', 'Lab Bear'] });
    const start = [p1(`/^Cast ${card}/`), p1('/^(Choose )?Wolf$/')];
    // The Bear is no legal target, so the Wolf is the only one.
    play(card, {
      continue: throughEndStep,
      seats,
      script: start,
      expect: [
        onField('Lab Wolf'),
        dead('P1', 'Lab Bear'),
        { counters: { card: 'Lab Wolf', counter: 'finality', equals: 1 } },
      ],
    });
  });

  it('the-ruinous-powers — The Ruinous Powers: playing the card costs its owner life', () => {
    const card = 'The Ruinous Powers';
    play(card, {
      ...beforeMine,
      seats: {
        ...board([card, ...lands('Island', 3)]),
        P2: { libraryTop: ['Lab Relic'] },
        P3: { libraryTop: ['Lab Relic'] },
        P4: { libraryTop: ['Lab Relic'] },
      },
      script: [p1('/^Cast Lab Relic/')],
      expect: [onField('Lab Relic'), event('lifeLoss', 1)],
    });
  });

  it('mana-web — Mana Web: lands that share a type of mana tap together', () => {
    const card = 'Mana Web';
    play(card, {
      ...theirTurn,
      seats: {
        ...board([card, 'Mountain']),
        P2: { battlefield: ['Mountain', 'Lab Haven', 'Lab Mill', 'Forest'], hand: ['Lab Blaze'] },
      },
      script: [p2('/^Cast Lab Blaze/', ['P1'])],
      expect: [
        { tapped: { card: 'Lab Haven', equals: true, player: 'P2' } },
        { tapped: { card: 'Lab Mill', equals: false, player: 'P2' } },
        { tapped: { card: 'Mountain', equals: false, player: 'P1' } },
      ],
    });
  });

  it('concerted-effort — Concerted Effort: every listed ability is shared, landwalk and protection too', () => {
    const card = 'Concerted Effort';
    play(card, {
      ...beforeMine,
      seats: board([card, 'Lab Drake', 'Lab Fish', 'Lab Knight', 'Lab Champion', 'Lab Bear']),
      script: [],
      expect: [
        {
          keywords: {
            card: 'Lab Bear',
            has: ['flying', 'islandwalk', 'double strike'],
            lacks: ['vigilance'],
          },
        },
      ],
    });
  });

  it('extraplanar-lens — Extraplanar Lens: lands named like the exiled one make one more', () => {
    const card = 'Extraplanar Lens';
    const spec = (land: string): Play => ({
      seats: board(
        [{ card: 'Mountain', tapped: true }, ...lands('Island', 3)],
        [card, land, 'Lab Brute'],
      ),
      script: [
        p1(`/^Cast ${card}/`),
        aim('Mountain'),
        p1('/^(Yes|Exile)/'),
        p1(`/^Play ${land}/`),
        p1('/^Cast Lab Brute/'),
      ],
    });
    // One Mountain makes {R}{R}; a Forest makes only {G}.
    play(card, { ...spec('Mountain'), expect: [onField('Lab Brute')] });
    refused(card, spec('Forest'));
  });

  it('brass-infiniscope — Brass Infiniscope: the next spell with {X} draws and gains half X', () => {
    const card = 'Brass Infiniscope';
    play(card, {
      seats: board([card, ...lands('Mountain', 3)], ['Lab Fountain'], {
        libraryTop: ['Lab Cub', 'Lab Bear'],
      }),
      script: [p1('/^Cast Lab Fountain .*X=5/')],
      // 5 from the spell and 2 from the Infiniscope.
      expect: [life('P1', 47), inZone('P1', 'hand', { has: ['Lab Cub'] })],
    });
    // A spell without {X} doesn't set it off.
    play(card, {
      seats: board([card], ['Lab Study'], { libraryTop: ['Lab Cub', 'Lab Bear'] }),
      script: [p1('/^Cast Lab Study/')],
      expect: [life('P1', 43), inZone('P1', 'hand', { lacks: ['Lab Cub'] })],
    });
  });
});

describe('instants', () => {
  it('repeated-reverberation — Repeated Reverberation: two copies of the next spell or loyalty ability', () => {
    const card = 'Repeated Reverberation';
    const start = p1(`/^Cast ${card}/`);
    const seats = board(['Lab Walker', ...lands('Mountain', 6)], [card, 'Lab Study', 'Lab Jolt']);
    // One trigger only: the second spell isn't copied.
    play(card, {
      seats,
      script: [start, p1('/^Cast Lab Jolt/'), p1('/^Cast Lab Study/')],
      expect: [life('P1', 52)],
    });
    play(card, {
      seats,
      script: [start, p1('/Lab Walker/'), p1('/^Cast Lab Study/')],
      expect: [life('P1', 49)],
    });
  });

  it('hellish-rebuke — Hellish Rebuke: what damages the caster is sacrificed and costs 2 life', () => {
    const card = 'Hellish Rebuke';
    play(card, {
      ...theirTurn,
      continue: throughCombat,
      seats: {
        ...board(lands('Swamp', 3), [card]),
        P2: { battlefield: ['Lab Bear', 'Lab Cub'] },
      },
      script: [p1(`/^Cast ${card}/`), p2('Declare attackers', ['P1', 'P3'])],
      expect: [dead('P2', 'Lab Bear'), has('P2', 'Lab Cub'), life('P2', 38), life('P1', 38)],
    });
  });

  it('duelists-flame — Duelist’s Flame: a blocked creature tramples over and digs for a card', () => {
    const card = "Duelist's Flame";
    const spec = (blocks: string[]): Play => ({
      continue: throughCombat,
      seats: {
        ...board(['Lab Bear', ...lands('Mountain', 5)], [card], {
          libraryTop: ['Island', 'Lab Relic', 'Island', 'Island'],
        }),
        P2: { battlefield: ['Lab Cub'] },
      },
      script: [attack(), p2('Declare blockers', blocks), p1(`/^Cast ${card} .*X=3/`, ['Lab Bear'])],
    });
    const run = spec(['Lab Bear']);
    play(card, {
      ...run,
      script: [
        ...run.script,
        { ...p1('/^All 5 damage to P2/'), split: { 'Lab Cub': 2, P2: 3 } },
        p1('/^Exile Lab Relic/'),
        p1('/^Cast Lab Relic/'),
      ],
      expect: [life('P2', 37), onField('Lab Relic')],
    });
    refused(card, spec(nothing));
  });
});
