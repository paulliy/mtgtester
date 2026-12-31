/**
 * Batch 51: triggered abilities of artifacts and enchantments, and what they make players do.
 *
 * - 603.2 and 603.10a: an ability that looks back at what left (Equipment coming off, a creature
 *   that died with counters). 603.3d: another player chooses the ability's targets.
 * - 608.2d: a choice nobody can carry out isn't offered. 701.12b: an exchange is all or nothing.
 * - 611.2b: "for as long as you control ~" ends once and doesn't come back.
 * - 714.2d: a Saga's final chapter ability.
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
    readFileSync(new URL('./fixtures/relic-acts-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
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
      'Whenever a spell or ability an opponent controls destroys a creature you control, you may destroy target permanent that opponent controls.',
    );
    near(
      'At the beginning of your upkeep, you may exchange control of target nonland permanent you control and target nonland permanent an opponent controls with greater mana value.',
    );
    near(
      "Whenever a creature enters, that creature's controller may have it deal damage equal to its toughness to any target of their choice.",
    );
    near(
      'Whenever an artifact, creature, or enchantment enters, its controller chooses target permanent another player controls that shares a color with it. Exchange control of those permanents.',
    );
    near(
      "At the beginning of each player's upkeep, this enchantment deals X damage to that player, where X is the number of tapped lands they controlled at the beginning of this turn.",
    );
    near(
      "At the beginning of combat on each opponent's turn, that player may exile two cards from their graveyard. If the player doesn't, creatures they control can't attack you this turn.",
    );
    near(
      'Whenever this Vehicle attacks, target creature that crewed it this turn fights another target creature.\nCrew 1',
      'Artifact — Vehicle',
    );
    near(
      'Whenever this Equipment becomes unattached from a permanent, exile that permanent.\nEquip {1}',
      'Artifact — Equipment',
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
const creature = (name: string, manaCost: string, size: string) => ({
  ...spell(name, 'Creature — Bear', manaCost),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Cub', '{1}', '2'),
  creature('Lab Brute', '{2}', '4'),
  { ...creature('Lab Chief', '{2}', '3'), typeLine: 'Legendary Creature \u2014 Bear' },
  { ...creature('Lab Drake', '{1}', '2'), oracleText: 'Flying' },
  { ...creature('Lab Wolf', '{1}', '2'), typeLine: 'Creature \u2014 Wolf' },
  { ...creature('Lab Pup', '{1}', '2'), typeLine: 'Creature \u2014 Wolf' },
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to any target.'),
  spell('Lab Flare', 'Sorcery', '{R}', 'Lab Flare deals 1 damage to any target.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{1}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Rally', 'Sorcery', '{G}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Sage', 'Artifact', '{1}', '{T}: Draw a card.'),
  spell('Lab Quake', 'Sorcery', '{1}', 'Destroy target land.'),
  { ...creature('Lab Titan', '{3}', '5'), typeLine: 'Creature \u2014 Giant' },
  { ...creature('Lab Golem', '{1}', '3'), typeLine: 'Artifact Creature \u2014 Golem' },
  { ...creature('Lab Voyager', '{4}', '3'), oracleText: 'Warp {1}' },
  { ...creature('Lab Knight', '{1}', '2'), oracleText: 'Protection from red' },
  { ...creature('Lab Fish', '{1}', '2'), oracleText: 'Islandwalk' },
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature \u2014 Wall' },
  spell('Lab Relic', 'Artifact', '{1}'),
  spell('Lab Lore', 'Sorcery', '{1}', 'Draw a card.'),
  spell('Lab Bane', 'Instant', '{U}', 'Target player loses 3 life.'),
  spell('Lab Storm', 'Sorcery', '{R}', 'Lab Storm deals 1 damage to each creature.'),
  spell('Lab Exile', 'Sorcery', '{1}', 'Exile target creature.'),
  { ...creature('Lab Legend', '{2}', '3'), typeLine: 'Legendary Creature \u2014 Bear' },
  spell(
    'Lab Blade',
    'Artifact \u2014 Equipment',
    '{1}',
    'Equipped creature gets +1/+0.\nEquip {1}',
  ),
  spell('Lab Smash', 'Sorcery', '{R}', 'Destroy target artifact.'),
  spell('Lab Grind', 'Sorcery', '{U}', 'Target player mills three cards.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Seal', 'Enchantment', '{1}'),
  spell(
    'Lab Wing',
    'Enchantment \u2014 Aura',
    '{W}',
    'Enchant creature\nEnchanted creature gets +1/+1.',
  ),
  spell('Lab Hoard', 'Artifact', '{5}'),
  { ...creature('Lab Cycler', '{4}', '3'), oracleText: 'Cycling {1}' },
  { ...spell('Lab Walker', 'Legendary Planeswalker \u2014 Lab', '{1}'), loyalty: '3' },
  spell('Lab Forge', 'Sorcery', '{1}', 'Create a 1/1 colorless Thopter artifact creature token.'),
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

const plains = (count: number) => many('Plains', count);
const mountains = (count: number) => many('Mountain', count);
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
const curse = (card: string, player: 'P1' | 'P2' = 'P2') => ({ card, enchantedPlayer: player });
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

describe('Equipment that comes off', () => {
  it.each([
    ['grafted-exoskeleton', 'Grafted Exoskeleton', 4, 4],
    ['grafted-wargear', 'Grafted Wargear', 5, 4],
  ] as const)(
    '%s — %s: moving it sacrifices the creature it was on',
    (_id, card, power, toughness) => {
      play(card, {
        seats: board([on(card, 'Lab Bear'), 'Lab Bear', 'Lab Cub', ...lands('Plains', 2)]),
        script: [p1('/Equip/', ['Lab Cub'])],
        expect: [dead('P1', 'Lab Bear'), stats('Lab Cub', power, toughness)],
      });
    },
  );

  it('grafted-wargear — Grafted Wargear: destroying the Equipment counts, and its first equip doesn’t', () => {
    play('Grafted Wargear', {
      seats: board([on('Grafted Wargear', 'Lab Bear'), 'Lab Bear', 'Mountain'], ['Lab Smash']),
      script: [p1('/^Cast Lab Smash/', ['Grafted Wargear'])],
      expect: [dead('P1', 'Lab Bear', 'Grafted Wargear')],
    });
    play('Grafted Wargear', {
      seats: board(['Grafted Wargear', 'Lab Bear']),
      script: [p1('/Equip/', ['Lab Bear'])],
      expect: [onField('Lab Bear')],
    });
  });

  it('grafted-exoskeleton — Grafted Exoskeleton: infect, and a creature that already died isn’t sacrificed', () => {
    play('Grafted Exoskeleton', {
      continue: throughCombat,
      seats: board([on('Grafted Exoskeleton', 'Lab Bear'), 'Lab Bear']),
      script: [attack()],
      expect: [life('P2', 40), { poison: { player: 'P2', equals: 4 } }],
    });
    play('Grafted Exoskeleton', {
      seats: board(
        [on('Grafted Exoskeleton', 'Lab Bear'), 'Lab Bear', 'Lab Cub', 'Swamp'],
        ['Lab Raze'],
      ),
      script: [p1('/^Cast Lab Raze/', ['Lab Bear'])],
      expect: [onField('Lab Cub', 'Grafted Exoskeleton')],
    });
  });
});

describe('Equipment in a fight', () => {
  it('sword-of-kaldra — Sword of Kaldra: the creature that was dealt damage is exiled', () => {
    play('Sword of Kaldra', {
      continue: throughCombat,
      seats: {
        ...board([on('Sword of Kaldra', 'Lab Bear'), 'Lab Bear']),
        P2: { battlefield: [{ card: 'Lab Ward', counters: { '+1/+1': 5 } }] },
      },
      script: [attack(), p2('Declare blockers', ['Lab Bear'])],
      expect: [inZone('P2', 'exile', { has: ['Lab Ward'] })],
    });
  });

  it('sword-of-kaldra — Sword of Kaldra: a creature that died of it stays in the graveyard', () => {
    play('Sword of Kaldra', {
      continue: throughCombat,
      seats: {
        ...board([on('Sword of Kaldra', 'Lab Bear'), 'Lab Bear']),
        P2: { battlefield: ['Lab Cub'] },
      },
      script: [attack(), p2('Declare blockers', ['Lab Bear'])],
      expect: [dead('P2', 'Lab Cub')],
    });
  });

  it('kusari-gama — Kusari-Gama: the damage reaches the defender’s other creatures', () => {
    play('Kusari-Gama', {
      continue: throughCombat,
      seats: {
        ...board([on('Kusari-Gama', 'Lab Brute'), 'Lab Brute', 'Lab Bear', ...lands('Plains', 2)]),
        P2: { battlefield: ['Lab Ward', 'Lab Titan', 'Lab Golem'] },
        P3: { battlefield: ['Lab Cub'] },
      },
      // The ability it gives makes Lab Brute a 5/4 before it attacks.
      script: [
        p1('/\\+1\\/\\+0/'),
        p1('Declare attackers', ['P2', '__no_attack__']),
        p2('Declare blockers', ['Lab Brute', '__no_block__', '__no_block__']),
      ],
      expect: [
        dead('P2', 'Lab Titan', 'Lab Golem'),
        has('P2', 'Lab Ward'),
        onField('Lab Bear'),
        { event: { type: 'damage', count: 4 } },
      ],
    });
  });

  it('kusari-gama — Kusari-Gama: damage to a creature that isn’t blocking does nothing more', () => {
    play('Kusari-Gama', {
      ...theirTurn,
      continue: throughCombat,
      seats: {
        P1: { battlefield: [on('Kusari-Gama', 'Lab Brute'), 'Lab Brute'] },
        P2: { battlefield: ['Lab Bear', 'Lab Cub'] },
      },
      script: [
        p2('Declare attackers', ['P1', '__no_attack__']),
        p1('Declare blockers', ['Lab Bear']),
      ],
      expect: [dead('P2', 'Lab Bear'), has('P2', 'Lab Cub')],
    });
  });

  it('holy-avenger — Holy Avenger: an Aura from hand for each time it deals damage', () => {
    play('Holy Avenger', {
      continue: throughCombat,
      seats: board([on('Holy Avenger', 'Lab Bear'), 'Lab Bear'], ['Lab Wing', 'Lab Wing']),
      script: [attack(), p1('/Lab Wing/'), p1('/Lab Wing/')],
      // 2 first-strike damage, then 3 with the first Aura on it.
      expect: [life('P2', 35), stats('Lab Bear', 4, 4)],
    });
  });

  it('holy-avenger — Holy Avenger: only an Aura that can enchant it', () => {
    refused('Holy Avenger', {
      continue: throughCombat,
      seats: board([on('Holy Avenger', 'Lab Bear'), 'Lab Bear'], ['Lab Seal']),
      script: [attack(), p1('/Lab Seal/')],
    });
  });

  it('grappling-hook — Grappling Hook: the target has to block it', () => {
    const seats = {
      ...board([on('Grappling Hook', 'Lab Brute'), 'Lab Brute']),
      P2: { battlefield: ['Lab Bear'] },
    };
    play('Grappling Hook', {
      continue: throughCombat,
      seats,
      script: [attack(), aim('Lab Bear'), p1('/^(Yes|Accept|Have)/')],
      expect: [dead('P2', 'Lab Bear'), life('P2', 40)],
    });
    refused('Grappling Hook', {
      continue: throughCombat,
      seats,
      script: [attack(), aim('Lab Bear'), p1('/^(Yes|Accept|Have)/'), noBlock],
    });
    play('Grappling Hook', {
      continue: throughCombat,
      seats,
      script: [attack(), aim('Lab Bear'), p1('/^(No|Decline)/'), noBlock],
      expect: [has('P2', 'Lab Bear'), life('P2', 32)],
    });
  });
});

describe('Vehicles and their crew', () => {
  const crew = p1('/Crew/');
  it('golden-argosy — Golden Argosy: the crew is exiled, and comes back tapped at the next end step', () => {
    const seats = board(['Golden Argosy', 'Lab Bear']);
    const sail = [crew, p1('Declare attackers', ['P2'])];
    play('Golden Argosy', {
      continue: throughCombat,
      seats,
      script: sail,
      expect: [inZone('P1', 'exile', { has: ['Lab Bear'] }), life('P2', 37)],
    });
    play('Golden Argosy', {
      continue: throughEndStep,
      seats,
      script: sail,
      expect: [onField('Lab Bear'), { tapped: { card: 'Lab Bear', equals: true } }],
    });
  });

  it('subterranean-schooner — Subterranean Schooner: a creature that crewed it explores', () => {
    play('Subterranean Schooner', {
      continue: throughCombat,
      seats: board(['Subterranean Schooner', 'Lab Bear'], [], { libraryTop: ['Forest'] }),
      script: [crew, p1('Declare attackers', ['P2'])],
      expect: [
        inZone('P1', 'hand', { has: ['Forest'] }),
        { counters: { card: 'Lab Bear', counter: '+1/+1', equals: 0 } },
      ],
    });
  });

  it('possession-engine — Possession Engine: the creature is yours and held back until the Vehicle goes', () => {
    const cast = p1('/^Cast Possession Engine/');
    play('Possession Engine', {
      seats: {
        ...board(lands('Island', 5), ['Possession Engine']),
        P2: { battlefield: ['Lab Titan'] },
      },
      script: [cast],
      expect: [onField('Lab Titan')],
    });
    play('Possession Engine', {
      seats: {
        ...board([...lands('Island', 5), 'Mountain'], ['Possession Engine', 'Lab Smash']),
        P2: { battlefield: ['Lab Titan'] },
      },
      script: [cast, p1('/^Cast Lab Smash/', ['Possession Engine'])],
      expect: [has('P2', 'Lab Titan')],
    });
  });

  it('possession-engine — Possession Engine: the creature can’t block, and it can crew', () => {
    const seats = {
      ...board([...lands('Island', 5)], ['Possession Engine']),
      P2: { battlefield: ['Lab Titan', 'Lab Bear'] },
    };
    play('Possession Engine', {
      continue: {
        throughCombat: true,
        toPostcombatMain: true,
        toEndStep: true,
        throughNextTurn: true,
      },
      end: ending,
      seats,
      script: [p1('/^Cast Possession Engine/'), aim('Lab Titan'), p2('Declare attackers', ['P1'])],
      expect: [life('P1', 38)],
    });
  });
});

describe('enchantments and artifacts that watch the table', () => {
  it('karmic-justice — Karmic Justice: an opponent’s spell destroys your artifact', () => {
    const seats = {
      P1: { battlefield: ['Karmic Justice', 'Lab Relic'] },
      P2: { battlefield: ['Mountain', 'Lab Titan'], hand: ['Lab Smash'] },
      P3: { battlefield: ['Lab Golem'] },
    };
    const smash = p2('/^Cast Lab Smash/', ['Lab Relic']);
    play('Karmic Justice', {
      ...theirTurn,
      seats,
      script: [smash, aim('Lab Titan'), p1('/^(Yes|Destroy)/')],
      expect: [dead('P2', 'Lab Titan')],
    });
    refused('Karmic Justice', { ...theirTurn, seats, script: [smash, aim('Lab Golem')] });
  });

  it('karmic-justice — Karmic Justice: not for a creature, and not for your own spell', () => {
    refused('Karmic Justice', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Karmic Justice', 'Lab Bear'] },
        P2: { battlefield: ['Swamp'], hand: ['Lab Raze'] },
      },
      script: [p2('/^Cast Lab Raze/', ['Lab Bear']), aim('Swamp')],
    });
    refused('Karmic Justice', {
      seats: {
        ...board(['Karmic Justice', 'Lab Relic', 'Mountain'], ['Lab Smash']),
        P2: { battlefield: ['Lab Titan'] },
      },
      script: [p1('/^Cast Lab Smash/', ['Lab Relic']), aim('Lab Titan')],
    });
  });

  it('historian-s-boon — Historian’s Boon: a Soldier for an enchantment and an Angel for a final chapter', () => {
    const sagaAt = (lore: number) => ({
      ...beforeMine,
      seats: board(["Historian's Boon", { card: "Urza's Saga", counters: { lore } }]),
      script: [],
    });
    play("Historian's Boon", {
      ...sagaAt(2),
      end: ending,
      script: [p1("/Urza's Saga/")],
      expect: [onField('Angel'), lacks('P1', 'Soldier'), stats('Angel', 4, 4)],
    });
    play("Historian's Boon", { ...sagaAt(1), end: ending, expect: [lacks('P1', 'Angel')] });
    play("Historian's Boon", {
      seats: board(["Historian's Boon", 'Plains'], ['Lab Seal']),
      script: [p1('/^Cast Lab Seal/')],
      expect: [onField('Soldier'), lacks('P1', 'Angel')],
    });
    play("Historian's Boon", {
      seats: board(lands('Plains', 4), ["Historian's Boon"]),
      script: [p1("/^Cast Historian's Boon/")],
      expect: [onField('Soldier'), lacks('P1', 'Angel')],
    });
  });

  it('confusion-in-the-ranks — Confusion in the Ranks: the creature’s controller picks, and both change hands', () => {
    play('Confusion in the Ranks', {
      seats: {
        ...board(['Confusion in the Ranks', 'Plains'], ['Lab Bear']),
        P2: { battlefield: ['Lab Titan', 'Lab Relic'] },
      },
      script: [p1('/^Cast Lab Bear/')],
      expect: [onField('Lab Titan'), has('P2', 'Lab Bear', 'Lab Relic')],
    });
    play('Confusion in the Ranks', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Confusion in the Ranks', 'Lab Titan', 'Lab Brute'] },
        P2: { battlefield: ['Plains'], hand: ['Lab Bear'] },
      },
      script: [p2('/^Cast Lab Bear/'), p2('/^Targets for/', ['Lab Brute'])],
      expect: [onField('Lab Bear', 'Lab Titan'), has('P2', 'Lab Brute')],
    });
  });

  it('confusion-in-the-ranks — Confusion in the Ranks: nothing shares a type, so nothing happens', () => {
    play('Confusion in the Ranks', {
      seats: {
        ...board(['Confusion in the Ranks', 'Plains'], ['Lab Bear']),
        P2: { battlefield: ['Lab Relic', 'Swamp'] },
      },
      script: [p1('/^Cast Lab Bear/')],
      expect: [onField('Lab Bear'), has('P2', 'Lab Relic')],
    });
  });

  it('pandemonium — Pandemonium: each creature’s controller decides and aims', () => {
    play('Pandemonium', {
      seats: board(['Pandemonium', ...lands('Plains', 2)], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/'), aim('P2'), p1('/^Have/')],
      expect: [life('P2', 36)],
    });
    play('Pandemonium', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Pandemonium'] },
        P2: { battlefield: ['Plains'], hand: ['Lab Bear'] },
      },
      script: [p2('/^Cast Lab Bear/'), p2('/^Targets for/', ['P1']), p2('/^Have/')],
      expect: [life('P1', 38)],
    });
    play('Pandemonium', {
      seats: board(['Pandemonium', ...lands('Plains', 2)], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/'), aim('P2'), p1('/^Decline/')],
      expect: [life('P2', 40)],
    });
  });

  it('expedited-inheritance — Expedited Inheritance: the damaged creature’s controller gets the cards', () => {
    play('Expedited Inheritance', {
      seats: board(['Expedited Inheritance', 'Lab Ward', ...lands('Mountain', 2)], ['Lab Blaze'], {
        libraryTop: ['Lab Relic', 'Lab Bear', 'Lab Cub', 'Lab Brute'],
      }),
      script: [p1('/^Cast Lab Blaze/', ['Lab Ward']), p1('/^Exile/'), p1('/^Cast Lab Relic/')],
      expect: [
        onField('Lab Relic'),
        inZone('P1', 'exile', { has: ['Lab Bear', 'Lab Cub'], lacks: ['Lab Brute'] }),
      ],
    });
    play('Expedited Inheritance', {
      seats: {
        ...board(['Expedited Inheritance', 'Mountain'], ['Lab Flare']),
        P2: { battlefield: ['Lab Ward'], libraryTop: ['Lab Relic', 'Lab Bear'] },
      },
      script: [p1('/^Cast Lab Flare/', ['Lab Ward']), p2('/^Exile/')],
      expect: [inZone('P2', 'exile', { has: ['Lab Relic'], lacks: ['Lab Bear'] })],
    });
  });

  it('sentinel-tower — Sentinel Tower: one more damage for each spell before', () => {
    play('Sentinel Tower', {
      seats: board(['Sentinel Tower', 'Mountain', 'Mountain'], ['Lab Flare', 'Lab Flare']),
      // 1 and then 2 from the Tower, beside 1 from each spell.
      script: [
        p1('/^Cast Lab Flare/', ['P2']),
        aim('P3'),
        p1('/^Cast Lab Flare/', ['P2']),
        aim('P3'),
      ],
      expect: [life('P2', 38), life('P3', 37)],
    });
  });

  it('sentinel-tower — Sentinel Tower: not in another player’s turn', () => {
    play('Sentinel Tower', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Sentinel Tower'] },
        P2: { battlefield: ['Mountain'], hand: ['Lab Flare'] },
      },
      script: [p2('/^Cast Lab Flare/', ['P3'])],
      expect: [life('P3', 39), event('damage', 1)],
    });
  });

  it('veilstone-amulet — Veilstone Amulet: after a spell, opponents can’t target your creatures', () => {
    const seats = (hand: string[]) => ({
      P1: { battlefield: ['Veilstone Amulet', 'Lab Bear', 'Plains'], hand: [...hand, 'Forest'] },
      P2: { battlefield: ['Swamp'], hand: ['Lab Ruin'] },
    });
    refused('Veilstone Amulet', {
      seats: seats(['Lab Relic']),
      script: [p1('/^Cast Lab Relic/'), p1('/^Play Forest/'), p2('/^Cast Lab Ruin/', ['Lab Bear'])],
      continue: throughCombat,
    });
    play('Veilstone Amulet', {
      seats: seats([]),
      script: [p2('/^Cast Lab Ruin/', ['Lab Bear'])],
      expect: [dead('P1', 'Lab Bear')],
      continue: throughCombat,
    });
  });

  it('puca-s-covenant — Puca’s Covenant: a card worth no more than the counters it had', () => {
    const seats = {
      ...board(
        ["Puca's Covenant", { card: 'Lab Bear', counters: { '+1/+1': 2 } }, 'Swamp'],
        ['Lab Raze'],
        { graveyard: ['Lab Chief', 'Lab Titan', 'Lab Study'] },
      ),
    };
    const raze = p1('/^Cast Lab Raze/', ['Lab Bear']);
    play("Puca's Covenant", {
      seats,
      script: [raze, p1('/^(Yes|Return)/')],
      expect: [inZone('P1', 'hand', { has: ['Lab Chief'] }), dead('P1', 'Lab Bear', 'Lab Titan')],
    });
    refused("Puca's Covenant", { seats, script: [raze, p1('/Lab Titan/')] });
    refused("Puca's Covenant", { seats, script: [raze, p1('/Lab Study/')] });
  });

  it('puca-s-covenant — Puca’s Covenant: no counters, no trigger, and the dead creature can’t return itself', () => {
    refused("Puca's Covenant", {
      seats: board(["Puca's Covenant", 'Lab Bear', 'Swamp'], ['Lab Raze'], {
        graveyard: ['Lab Chief'],
      }),
      script: [p1('/^Cast Lab Raze/', ['Lab Bear']), p1('/^(Yes|Return)/')],
    });
    refused("Puca's Covenant", {
      seats: board(
        ["Puca's Covenant", { card: 'Lab Bear', counters: { '+1/+1': 2 } }, 'Swamp'],
        ['Lab Raze'],
      ),
      script: [p1('/^Cast Lab Raze/', ['Lab Bear']), p1('/^(Yes|Return)/')],
    });
  });

  it('astral-drift — Astral Drift: cycling another card, or Astral Drift itself', () => {
    const seats = (battlefield: string[], hand: string[]) => ({
      ...board([...battlefield, ...lands('Plains', 3)], hand),
      P2: { battlefield: ['Lab Titan'] },
    });
    const drift = p1('/^(Yes|Exile)/');
    play('Astral Drift', {
      seats: seats(['Astral Drift'], ['Lab Cycler']),
      script: [p1('/Cycling/'), drift],
      expect: [inZone('P2', 'exile', { has: ['Lab Titan'] })],
    });
    play('Astral Drift', {
      seats: seats([], ['Astral Drift']),
      script: [p1('/Cycling/'), drift],
      expect: [inZone('P2', 'exile', { has: ['Lab Titan'] }), dead('P1', 'Astral Drift')],
    });
    play('Astral Drift', {
      continue: throughEndStep,
      end: ending,
      seats: seats(['Astral Drift'], ['Lab Cycler']),
      script: [p1('/Cycling/'), drift],
      expect: [has('P2', 'Lab Titan')],
    });
    refused('Astral Drift', { seats: seats([], ['Lab Cycler']), script: [p1('/Cycling/'), drift] });
  });

  it('gatewatch-beacon — Gatewatch Beacon: a loyalty counter moves to your new planeswalker', () => {
    play('Gatewatch Beacon', {
      seats: board(
        [{ card: 'Gatewatch Beacon', counters: { loyalty: 3 } }, 'Plains'],
        ['Lab Walker'],
      ),
      script: [p1('/^Cast Lab Walker/'), p1('/^(Yes|Move)/')],
      expect: [
        { counters: { card: 'Lab Walker', counter: 'loyalty', equals: 4 } },
        { counters: { card: 'Gatewatch Beacon', counter: 'loyalty', equals: 2 } },
      ],
    });
    refused('Gatewatch Beacon', {
      seats: board(
        [{ card: 'Gatewatch Beacon', counters: { loyalty: 0 } }, 'Plains'],
        ['Lab Walker'],
      ),
      script: [p1('/^Cast Lab Walker/'), p1('/^(Yes|Move)/')],
    });
  });

  it('gatewatch-beacon — Gatewatch Beacon: it enters with three and isn’t a planeswalker', () => {
    play('Gatewatch Beacon', {
      seats: board(lands('Plains', 3), ['Gatewatch Beacon']),
      script: [p1('/^Cast Gatewatch Beacon/')],
      expect: [{ counters: { card: 'Gatewatch Beacon', counter: 'loyalty', equals: 3 } }],
    });
  });

  it('echoing-assault — Echoing Assault: a 1/1 copy attacks the same player, with menace, and is sacrificed', () => {
    const seats = {
      ...board(['Echoing Assault', 'Lab Brute']),
      P2: { battlefield: ['Lab Ward'] },
    };
    play('Echoing Assault', {
      continue: throughCombat,
      seats,
      script: [attack(), noBlock],
      expect: [life('P2', 35), event('tokenCreated', 1)],
    });
    play('Echoing Assault', {
      continue: throughEndStep,
      end: ending,
      seats,
      script: [attack(), noBlock],
      expect: [event('tokenCreated', 1), event('tokenCeased', 1)],
    });
  });

  it('echoing-assault — Echoing Assault: once for each player attacked', () => {
    play('Echoing Assault', {
      continue: throughCombat,
      seats: board(['Echoing Assault', 'Lab Bear', 'Lab Brute']),
      script: [p1('Declare attackers', ['P2', 'P3']), p1('/./')],
      expect: [event('tokenCreated', 2)],
    });
  });

  it('saving-grace — Saving Grace: the enchanted creature takes your damage', () => {
    play('Saving Grace', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Lab Ward', ...lands('Plains', 2)], hand: ['Saving Grace'] },
        P2: { battlefield: ['Mountain'], hand: ['Lab Blaze'] },
      },
      script: [p1('/^Cast Saving Grace/', ['Lab Ward']), p2('/^Cast Lab Blaze/', ['P1'])],
      expect: [life('P1', 40), stats('Lab Ward', 6, 9)],
    });
  });

  it('saving-grace — Saving Grace: a creature that is already enchanted protects nobody later', () => {
    play('Saving Grace', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Lab Ward', on('Saving Grace', 'Lab Ward')] },
        P2: { battlefield: ['Mountain'], hand: ['Lab Blaze'] },
      },
      script: [p2('/^Cast Lab Blaze/', ['P1'])],
      expect: [life('P1', 37)],
    });
  });
});

describe('Curses', () => {
  it('fraying-sanity — Fraying Sanity: what the player milled this turn, again', () => {
    play('Fraying Sanity', {
      continue: throughEndStep,
      seats: { ...board([curse('Fraying Sanity'), 'Island'], ['Lab Grind']) },
      script: [p1('/^Cast Lab Grind/', ['P2'])],
      expect: [event('mill', 6)],
    });
    play('Fraying Sanity', {
      continue: throughEndStep,
      seats: { ...board([curse('Fraying Sanity'), 'Island'], ['Lab Grind']) },
      script: [p1('/^Cast Lab Grind/', ['P3'])],
      expect: [event('mill', 3)],
    });
  });

  it('curse-of-shaken-faith — Curse of Shaken Faith: every spell after the first', () => {
    const seats = (count: number) => ({
      P1: { battlefield: [curse('Curse of Shaken Faith')] },
      P2: { battlefield: lands('Plains', count), hand: many('Lab Relic', count) },
    });
    const relic = p2('/^Cast Lab Relic/');
    play('Curse of Shaken Faith', {
      ...theirTurn,
      seats: seats(1),
      script: [relic],
      expect: [life('P2', 40)],
    });
    play('Curse of Shaken Faith', {
      ...theirTurn,
      seats: seats(3),
      script: [relic, relic, relic],
      expect: [life('P2', 36), life('P1', 40)],
    });
  });

  it('curse-of-echoes — Curse of Echoes: each other player may copy it', () => {
    play('Curse of Echoes', {
      ...theirTurn,
      seats: {
        P1: { battlefield: [curse('Curse of Echoes')] },
        P2: { battlefield: ['Plains'], hand: ['Lab Study'] },
      },
      script: [p2('/^Cast Lab Study/'), step('P3')('/^Don/'), step('P4')('/^Don/'), p1('/^Copy/')],
      expect: [life('P1', 43), life('P2', 43), life('P3', 40)],
    });
    play('Curse of Echoes', {
      seats: board([curse('Curse of Echoes'), 'Plains'], ['Lab Study']),
      script: [p1('/^Cast Lab Study/')],
      expect: [life('P1', 43), life('P2', 40)],
    });
  });

  it('curse-of-surveillance — Curse of Surveillance: a card for each Curse, for the players you choose', () => {
    play('Curse of Surveillance', {
      ...theirNext,
      continue: nextMain,
      seats: {
        P1: {
          battlefield: [curse('Curse of Surveillance'), curse('Curse of Shaken Faith')],
          libraryTop: ['Lab Bear', 'Lab Cub', 'Lab Brute'],
        },
      },
      script: [p1('/Target P1/'), p1('/no more/')],
      expect: [inZone('P1', 'hand', { has: ['Lab Bear', 'Lab Cub'], lacks: ['Lab Brute'] })],
    });
  });
});

describe('at the beginning of a turn', () => {
  it('power-surge — Power Surge: lands left untapped before the untap step', () => {
    play('Power Surge', {
      ...beforeMine,
      seats: board(['Power Surge', 'Mountain', 'Mountain', { card: 'Island', tapped: true }]),
      script: [],
      expect: [life('P1', 38)],
    });
  });

  it('oath-of-lieges — Oath of Lieges: a basic land for the player who is behind', () => {
    const seats = {
      P1: { battlefield: ['Oath of Lieges', 'Plains'], libraryTop: ['Forest'] },
      P2: { battlefield: lands('Island', 3) },
    };
    play('Oath of Lieges', {
      ...beforeMine,
      seats,
      script: [p1('/^Search/'), p1('/Forest/')],
      expect: [onField('Forest')],
    });
    refused('Oath of Lieges', {
      ...beforeMine,
      seats: { ...seats, P2: { battlefield: ['Island'] } },
      script: [p1('/^Search/'), p1('/Forest/')],
    });
  });

  it('puca-s-mischief — Puca’s Mischief: a trade for something worth no more', () => {
    const seats = {
      P1: { battlefield: ["Puca's Mischief", 'Lab Chief'] },
      P2: { battlefield: ['Lab Bear', 'Lab Hoard'] },
    };
    play("Puca's Mischief", {
      ...beforeMine,
      seats,
      script: [p1('/./', ['Lab Chief', 'Lab Bear']), p1('/^(Yes|Exchange)/')],
      expect: [onField('Lab Bear'), has('P2', 'Lab Chief')],
    });
    refused("Puca's Mischief", {
      ...beforeMine,
      seats,
      script: [p1('/./', ['Lab Chief', 'Lab Hoard'])],
    });
  });

  it('thran-turbine — Thran Turbine: mana for abilities, not for spells', () => {
    const yes = p1('/^(Yes|Add)/');
    const seats = board(['Thran Turbine', 'Lab Cannon'], ['Lab Bane']);
    play('Thran Turbine', {
      ...beforeMine,
      seats,
      script: [yes, p1('/^Lab Cannon/', ['P2'])],
      expect: [life('P2', 38)],
    });
    refused('Thran Turbine', {
      ...beforeMine,
      seats: board(['Thran Turbine'], ['Lab Jolt']),
      script: [yes, p1('/^Cast Lab Jolt/')],
    });
  });

  it('web-of-inertia — Web of Inertia: no card exiled, no attack on you', () => {
    const seats = (graveyard: string[]) => ({
      P1: { battlefield: ['Web of Inertia'] },
      P2: { battlefield: ['Lab Bear'], graveyard },
    });
    play('Web of Inertia', {
      ...theirTurn,
      continue: throughCombat,
      seats: seats(['Lab Study']),
      script: [p2('/^Exile/'), p2('Declare attackers', ['P1'])],
      expect: [life('P1', 38), inZone('P2', 'exile', { has: ['Lab Study'] })],
    });
    refused('Web of Inertia', {
      ...theirTurn,
      continue: throughCombat,
      seats: seats(['Lab Study']),
      script: [p2('/^Decline/'), p2('Declare attackers', ['P1'])],
    });
    refused('Web of Inertia', {
      ...theirTurn,
      continue: throughCombat,
      seats: seats([]),
      script: [p2('Declare attackers', ['P1'])],
    });
    play('Web of Inertia', {
      ...theirTurn,
      continue: throughCombat,
      seats: seats([]),
      script: [p2('Declare attackers', ['P3'])],
      expect: [life('P3', 38)],
    });
  });
});
