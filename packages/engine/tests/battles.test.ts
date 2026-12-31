/**
 * Batch 55: battles (CR 310). A Siege has a protector, can be attacked by everyone else, loses
 * defense counters to damage, and is exiled and cast as its back face once the last one is gone.
 *
 * - 310.7 and 704.5v: with no defense it dies, unless an ability of it is still waiting.
 * - 310.8 and 310.11a: its controller chooses an opponent to protect it as it enters.
 * - 310.8c: only the protector can block creatures that attack it.
 * - 310.11b: defeated, it is exiled, then may be cast transformed without paying its mana cost.
 * - 506.4c: a creature whose battle left combat keeps attacking, and deals no damage.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(readFileSync(new URL('./fixtures/battles-oracle.json', import.meta.url), 'utf8')) as {
    cards: { card: OracleCard }[];
  }
).cards.map((entry) => entry.card);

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
  creature('Lab Brute', '{2}', '4'),
  creature('Lab Giant', '{4}', '6'),
  creature('Lab Champion', '{1}', '3', 'Double strike'),
  creature('Lab Rhino', '{1}', '5', 'Trample'),
  creature('Lab Healer', '{1}', '4', 'Lifelink'),
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature — Wall' },
  { ...creature('Lab Lout', '{1}', '4', 'Lab Lout attacks each combat if able.') },
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to any target.'),
  spell('Lab Blaze', 'Instant', '{R}', 'Lab Blaze deals 4 damage to any target.'),
  spell('Lab Purge', 'Sorcery', '{1}', 'Remove all counters from target permanent.'),
  spell('Lab Raze', 'Instant', '{1}', 'Destroy target permanent.'),
  spell('Lab Theft', 'Sorcery', '{1}', 'Gain control of target permanent.'),
  spell('Lab Denial', 'Instant', '{1}', 'Counter target spell.'),
  spell(
    'Lab Mirror',
    'Sorcery',
    '{1}',
    "Create a token that's a copy of target permanent you control.",
  ),
  spell('Lab Relic', 'Artifact', '{3}'),
  {
    ...spell('Lab Walker', 'Legendary Planeswalker — Lab', '{1}', '+1: You gain 2 life.'),
    loyalty: '5',
  },
  spell(
    'Lab Toll',
    'Enchantment',
    '{1}',
    "Creatures can't attack you or planeswalkers you control unless their controller pays {2} for each creature they control that's attacking you.",
  ),
  spell('Lab Exit', 'Instant', '{1}', 'Target player loses the game.'),
];
const scenarioOf = (card: string, spec: Play) =>
  parseCardScenarioFile(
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
/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = scenarioOf(card, spec);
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
const throughEndStep = { throughCombat: true, toPostcombatMain: true, toEndStep: true } as const;
const event = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const lands = (name: string, count: number) => many(name, count);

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
      'Whenever equipped creature deals combat damage to a battle, create a Treasure token.\nEquip {2}',
      'Artifact — Equipment',
    );
    near('When this enchantment enters, return target nonsiege permanent card to your hand.');
  });
});

const mercadia = 'Invasion of Mercadia // Kyren Flamewright';
const shandalar = 'Invasion of Shandalar // Leyline Surge';
const tolvada = 'Invasion of Tolvada // The Broken Sky';
const beatstick = 'Beamtown Beatstick';
const front = (card: string) => card.split(' // ')[0] as string;
const back = (card: string) => card.split(' // ')[1] as string;
const guardedBy = (player: string) => p1(`/^${player} protects/`);
const attackWith = (...targets: string[]) => p1('Declare attackers', targets);
const recast = (card: string) => p1(`/^Cast ${back(card)}/`);
const defense = (card: string, equals: number, player: 'P1' | 'P2' = 'P1') => ({
  counters: { player, card, counter: 'defense', equals },
});

describe('a Siege', () => {
  it('invasion-of-mercadia — Invasion of Mercadia: defeated by its own controller, it comes back as a creature', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: board([mercadia, 'Lab Brute', 'Lab Bear']),
      script: [guardedBy('P2'), attackWith(front(mercadia), 'P2'), recast(mercadia)],
      expect: [
        onField(back(mercadia)),
        stats(back(mercadia), 3, 3),
        life('P2', 38),
        event('battleDefeated', 1),
      ],
    });
  });

  it('keeps the damage, and stays, while it has defense counters left', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: board([mercadia, 'Lab Bear']),
      script: [guardedBy('P2'), attackWith(front(mercadia))],
      expect: [onField(front(mercadia)), defense(front(mercadia), 2), life('P2', 40)],
    });
  });

  it('may be left in exile', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: board([mercadia, 'Lab Brute']),
      script: [guardedBy('P2'), attackWith(front(mercadia)), p1('/^Leave/')],
      expect: [inZone('P1', 'exile', { has: [front(mercadia)] })],
    });
  });

  it('is attacked by another opponent, and never by its protector', () => {
    const theirs = { P1: { battlefield: [mercadia] } };
    play(mercadia, {
      ...theirTurn,
      continue: throughCombat,
      seats: { ...theirs, P2: { battlefield: ['Lab Bear'] } } as Play['seats'],
      script: [guardedBy('P3'), p2('Declare attackers', [front(mercadia)])],
      expect: [defense(front(mercadia), 2), life('P3', 40)],
    });
    refused(mercadia, {
      ...theirTurn,
      continue: throughCombat,
      seats: { ...theirs, P2: { battlefield: ['Lab Bear'] } } as Play['seats'],
      script: [guardedBy('P2'), p2('Declare attackers', [front(mercadia)])],
    });
  });

  it('is defended only by its protector', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: {
        ...board([mercadia, 'Lab Brute']),
        P2: { battlefield: ['Lab Ward'] },
        P3: { battlefield: ['Lab Giant'] },
      },
      script: [guardedBy('P2'), attackWith(front(mercadia)), p2('Declare blockers', ['Lab Brute'])],
      expect: [defense(front(mercadia), 4), dead('P1', 'Lab Brute')],
    });
    // P3 isn't asked: a creature attacking the battle attacks nothing of theirs.
    refused(mercadia, {
      continue: throughCombat,
      seats: { ...board([mercadia, 'Lab Brute']), P3: { battlefield: ['Lab Giant'] } },
      script: [
        guardedBy('P2'),
        attackWith(front(mercadia)),
        step('P3')('Declare blockers', ['Lab Brute']),
      ],
    });
  });

  it('takes the trample damage its blocked attacker has left', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: { ...board([mercadia, 'Lab Rhino']), P2: { battlefield: ['Lab Bear'] } },
      script: [
        guardedBy('P2'),
        attackWith(front(mercadia)),
        p2('Declare blockers', ['Lab Rhino']),
        {
          ...p1(`/^All 5 damage to ${front(mercadia)}/`),
          split: { 'Lab Bear': 2, [front(mercadia)]: 3 },
        },
      ],
      expect: [defense(front(mercadia), 1), life('P2', 40), dead('P2', 'Lab Bear')],
    });
  });

  it('gives lifelink its life, and its attacker nowhere to go once it is gone', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: board([mercadia, 'Lab Healer']),
      script: [guardedBy('P2'), attackWith(front(mercadia)), p1('/^Leave/')],
      expect: [life('P1', 44)],
    });
    // Defeated by a Bolt while a double striker attacks it: its first strike finishes it, and its
    // second hits nothing.
    play(mercadia, {
      continue: throughCombat,
      seats: board([mercadia, 'Lab Champion', 'Lab Champion']),
      script: [guardedBy('P2'), attackWith(front(mercadia), front(mercadia)), p1('/^Leave/')],
      expect: [life('P2', 40), inZone('P1', 'exile', { has: [front(mercadia)] })],
    });
  });

  it('loses defense to damage from a spell, and is defeated when its counters are removed', () => {
    play(mercadia, {
      seats: board([mercadia, 'Mountain'], ['Lab Bolt']),
      script: [guardedBy('P2'), p1('/^Cast Lab Bolt/', [front(mercadia)])],
      expect: [defense(front(mercadia), 1)],
    });
    play(mercadia, {
      seats: board([mercadia, 'Mountain'], ['Lab Purge']),
      script: [guardedBy('P2'), p1('/^Cast Lab Purge/', [front(mercadia)]), recast(mercadia)],
      expect: [onField(back(mercadia))],
    });
  });

  it('destroyed or taken away first, it is not defeated', () => {
    play(mercadia, {
      seats: board([mercadia, 'Mountain'], ['Lab Raze']),
      script: [guardedBy('P2'), p1('/^Cast Lab Raze/', [front(mercadia)])],
      expect: [dead('P1', front(mercadia)), event('battleDefeated', 0)],
    });
  });

  it('chooses a new protector when its protector takes it, and when that player leaves', () => {
    play(mercadia, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [mercadia] },
        P2: { battlefield: ['Mountain'], hand: ['Lab Theft'] },
      } as Play['seats'],
      script: [guardedBy('P2'), p2('/^Cast Lab Theft/', [front(mercadia)]), p2('/^P3 protects/')],
      expect: [inZone('P2', 'battlefield', { has: [front(mercadia)] })],
    });
    play(mercadia, {
      seats: board([mercadia, 'Mountain'], ['Lab Exit']),
      script: [guardedBy('P2'), p1('/^Cast Lab Exit/', ['P2']), guardedBy('P3')],
      expect: [onField(front(mercadia))],
    });
  });

  it('can have its back face countered like any spell', () => {
    play(mercadia, {
      seats: {
        ...board([mercadia, 'Mountain'], ['Lab Purge']),
        P2: { battlefield: ['Mountain'], hand: ['Lab Denial'] },
      },
      script: [
        guardedBy('P2'),
        p1('/^Cast Lab Purge/', [front(mercadia)]),
        recast(mercadia),
        p2('/^Cast Lab Denial/', [back(mercadia)]),
      ],
      expect: [dead('P1', front(mercadia))],
    });
  });

  it('as a token copy has a protector of its own, and no back face to cast', () => {
    play(mercadia, {
      seats: board([mercadia, 'Mountain', 'Mountain'], ['Lab Mirror', 'Lab Blaze']),
      script: [
        guardedBy('P2'),
        p1('/^Cast Lab Mirror/', [front(mercadia)]),
        guardedBy('P3'),
        p1('/^Don/'),
        p1('/^Cast Lab Blaze/', [`${front(mercadia)}#2`]),
      ],
      expect: [
        event('battleProtector', 2),
        onField(front(mercadia)),
        inZone('P1', 'exile', { lacks: [front(mercadia)] }),
        event('battleDefeated', 1),
      ],
    });
  });

  it('is not covered by a tax on attacking a player, and satisfies "attacks if able"', () => {
    play(mercadia, {
      continue: throughCombat,
      seats: { ...board([mercadia, 'Lab Lout']), P2: { battlefield: ['Lab Toll'] } },
      script: [guardedBy('P2'), attackWith(front(mercadia)), p1('/^Leave/')],
      expect: [life('P2', 40)],
    });
  });
});

describe('the pinned battles', () => {
  it('invasion-of-shandalar — Invasion of Shandalar: up to three permanent cards back, then Leyline Surge', () => {
    play(shandalar, {
      seats: {
        P1: {
          battlefield: lands('Forest', 5),
          hand: [shandalar],
          graveyard: ['Lab Bear', 'Lab Relic', 'Lab Bolt', 'Lab Giant'],
        },
      } as Play['seats'],
      script: [
        p1('/^Cast Invasion of Shandalar/'),
        guardedBy('P2'),
        p1('/^Target Lab Bear/'),
        p1('/^Target Lab Relic/'),
        p1('/^Target Lab Giant/'),
      ],
      expect: [
        inZone('P1', 'hand', { has: ['Lab Bear', 'Lab Relic', 'Lab Giant'] }),
        dead('P1', 'Lab Bolt'),
      ],
    });
  });

  it('invasion-of-tolvada — Invasion of Tolvada: any permanent card but a battle, then The Broken Sky', () => {
    const seats = {
      P1: {
        battlefield: [...lands('Plains', 3), ...lands('Swamp', 2)],
        hand: [tolvada],
        graveyard: ['Lab Giant', mercadia],
      },
    } as Play['seats'];
    play(tolvada, {
      seats,
      script: [p1('/^Cast Invasion of Tolvada/'), guardedBy('P2')],
      expect: [onField('Lab Giant'), dead('P1', mercadia)],
    });
    refused(tolvada, {
      seats,
      script: [p1('/^Cast Invasion of Tolvada/'), guardedBy('P2'), aim(front(mercadia))],
    });
    play(tolvada, {
      continue: throughEndStep,
      seats: board([tolvada, 'Lab Rhino']),
      script: [guardedBy('P2'), attackWith(front(tolvada)), recast(tolvada)],
      expect: [onField(back(tolvada), 'Spirit'), stats('Spirit', 2, 1)],
    });
  });
});

describe('damage to a player or battle', () => {
  it('beamtown-beatstick — Beamtown Beatstick: a Treasure for hitting a player or a battle', () => {
    for (const target of ['P2', front(tolvada)])
      play(beatstick, {
        continue: throughCombat,
        seats: board([tolvada, 'Lab Bear', on(beatstick, 'Lab Bear')]),
        script: [guardedBy('P2'), attackWith(target)],
        expect: [onField('Treasure'), stats('Lab Bear', 3, 2)],
      });
  });

  it('beamtown-beatstick — Beamtown Beatstick: nothing for hitting a planeswalker or a creature', () => {
    const walker = {
      card: 'Lab Walker',
      counters: { loyalty: 5 },
    };
    play(beatstick, {
      continue: throughCombat,
      seats: {
        ...board(['Lab Bear', on(beatstick, 'Lab Bear')]),
        P2: { battlefield: [walker] },
      } as Play['seats'],
      script: [attackWith('Lab Walker')],
      expect: [inZone('P1', 'battlefield', { lacks: ['Treasure'] })],
    });
  });

  it('beamtown-beatstick — Beamtown Beatstick: one creature can’t block it alone', () => {
    refused(beatstick, {
      continue: throughCombat,
      seats: {
        ...board(['Lab Bear', on(beatstick, 'Lab Bear')]),
        P2: { battlefield: ['Lab Ward'] },
      },
      script: [attackWith('P2'), p2('Declare blockers', ['Lab Bear']), p2('/zzz/')],
    });
  });
});
