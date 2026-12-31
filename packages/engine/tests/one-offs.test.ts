/**
 * Batch 56: single cards. Naming a card and digging for it, turning a creature face down, taking
 * one damage for something else, looking for a card smaller than a die roll, an emblem with an
 * activated ability, and protection from a player.
 *
 * - 114.4: an emblem's abilities work from the command zone.
 * - 201.4: a player who names a card may name any card.
 * - 616.1f: damage a creature takes instead is damage to that creature.
 * - 702.16k: protection from a player covers everything that player controls.
 * - 708.2 and 712.16: a creature turned face down is a 2/2 with no text, and a double-faced
 *   permanent can't be turned face down.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(readFileSync(new URL('./fixtures/one-offs-oracle.json', import.meta.url), 'utf8')) as {
    cards: { card: OracleCard }[];
  }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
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
  spell('Lab Theft', 'Sorcery', '{1}', 'Gain control of target creature.'),
  creature('Lab Champion', '{1}', '3', 'Double strike'),
  { ...creature('Lab Wolf', '{1}', '2'), typeLine: 'Creature — Wolf' },
  { ...creature('Lab Lord', '{1}', '1'), typeLine: 'Creature — Time Lord' },
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature — Wall' },
  { ...creature('Lab Rogue', '{1}', '1'), typeLine: 'Creature — Human Villain' },
  { ...creature('Lab Dragon', '{G}', '3'), typeLine: 'Creature — Dragon' },
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to any target.'),
  spell(
    'Lab Twins',
    'Instant',
    '{R}',
    'Up to two target creatures each get +1/+1 until end of turn.',
  ),
  spell('Lab Charm', 'Enchantment', '{1}'),
  spell(
    'Lab Echo',
    'Instant',
    '{1}',
    'Copy target activated ability you control. You may choose new targets for the copy.',
  ),
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to any target.'),
  spell('Lab Fountain', 'Sorcery', '{X}', 'You gain X life.'),
  spell('Lab Raze', 'Sorcery', '{1}', 'Destroy target creature.'),
  spell('Lab Toll', 'Sorcery', '{1}', 'Target player sacrifices a creature of their choice.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{T}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Rally', 'Sorcery', '{1}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Relic', 'Artifact', '{3}'),
  spell('Lab Fury', 'Enchantment', '{1}', 'Creatures you control have haste.'),
  spell('Lab Purge', 'Sorcery', '{1}', 'Remove all counters from target permanent.'),
  spell('Lab Slime', 'Sorcery', '{1}', 'Put a slime counter on target enchantment.'),
  spell('Lab Rust', 'Sorcery', '{1}', 'Destroy all artifacts.'),
  spell('Lab Rouse', 'Sorcery', '{1}', 'Untap target creature.'),
  spell('Lab Rush', 'Enchantment', '{1}', 'Artifacts you control have haste.'),
  creature('Lab Biter', '{1}', '2', 'Toxic 2\nHaste'),
  creature('Lab Stinger', '{1}', '2', 'Toxic 1\nHaste'),
  { ...creature('Lab Hero', '{2}', '3', 'Flash'), typeLine: 'Legendary Creature — Human' },
  { ...creature('Lab Shade', '{1}', '1'), manaCost: '{B}' },
  creature('Lab Lurker', '{4}', '5', 'Morph {2}'),
  spell('Lab Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}'),
  spell(
    'Lab Vigor',
    'Enchantment — Aura',
    '{1}',
    'Enchant creature\nEnchanted creature gets +1/+0.',
  ),
  spell('Lab Growth', 'Sorcery', '{1}', 'Put two +1/+1 counters on target creature.'),
  spell('Lab Glow', 'Sorcery', '{1}', 'Put a +1/+1 counter on each creature you control.'),
  spell('Lab Font', 'Artifact', '{1}', '{1}{U}: Target player gains 2 life.'),
  spell('Lab Glance', 'Instant', '{1}{U}', 'Target player gains 2 life.'),
  { name: 'Lab Ruin', typeLine: 'Land', oracleText: '{T}, Sacrifice this land: Add {R}.' },
  { name: 'Lab Mill', typeLine: 'Land', oracleText: '{T}: Add {C}.' },
  { name: 'Lab Haven', typeLine: 'Land', oracleText: '{T}: Add {R} or {G}.' },
  {
    name: 'Lab Cradle',
    typeLine: 'Land',
    oracleText: '{T}: Add {G} for each creature you control.',
  },
  {
    ...spell('Lab Lure', 'Creature — Bear', '{1}', 'All creatures able to block Lab Lure do so.'),
    power: '2',
    toughness: '2',
  },
  {
    ...spell('Lab Siege', 'Battle — Siege', '{2}'),
    defense: '4',
  },
  {
    ...spell('Lab Walker', 'Legendary Planeswalker — Lab', '{1}', '+1: You gain 2 life.'),
    loyalty: '3',
  },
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
const attack = (count = 1) => p1('Declare attackers', many('P2', count));
const throughEndStep = { throughCombat: true, toPostcombatMain: true, toEndStep: true } as const;
const event = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const lands = (name: string, count: number) => many(name, count);

describe('naming a card', () => {
  it('demonic-consultation — Demonic Consultation: the named card, and everything above it is exiled', () => {
    const card = 'Demonic Consultation';
    const seats = {
      P1: {
        hand: [card],
        battlefield: ['Swamp'],
        libraryTop: [...many('Forest', 6), 'Lab Bear', 'Lab Cub', 'Lab Brute'],
      },
    } as Play['seats'];
    play(card, {
      seats,
      script: [p1('/^Cast Demonic/'), p1('/^Name Lab Cub/')],
      expect: [
        inZone('P1', 'hand', { has: ['Lab Cub'] }),
        inZone('P1', 'exile', { has: [...many('Forest', 6), 'Lab Bear'], lacks: ['Lab Brute'] }),
      ],
    });
  });
  it('demonic-consultation — Demonic Consultation: a name that is not there exiles the library', () => {
    const card = 'Demonic Consultation';
    play(card, {
      seats: {
        P1: {
          hand: [card],
          battlefield: ['Swamp'],
          libraryTop: [...many('Forest', 6), 'Lab Bear'],
        },
      } as Play['seats'],
      script: [p1('/^Cast Demonic/'), p1("/isn't in your deck/")],
      expect: [
        inZone('P1', 'exile', { has: [...many('Forest', 6), 'Lab Bear'] }),
        inZone('P1', 'hand', { lacks: ['Lab Bear'] }),
      ],
    });
  });
});

describe('turning a creature face down', () => {
  const card = 'Cyber Conversion';
  const mana = many('Island', 2);
  const theirs = (battlefield: string[]) => ({ P2: { battlefield } });
  const hidden = 'Face-down permanent';
  it('cyber-conversion — Cyber Conversion: a 2/2 Cyberman artifact with no abilities', () => {
    play(card, {
      seats: { ...board(mana, [card]), ...theirs(['Lab Fish', 'Lab Ward']) },
      script: [p1('/^Cast Cyber/', ['Lab Ward'])],
      expect: [event('turnedFaceDown', 1, 'Lab Ward'), stats(hidden, 2, 2)],
    });
    // It is an artifact now, so what destroys artifacts destroys it.
    play(card, {
      seats: { ...board([...mana, 'Mountain'], [card, 'Lab Rust']), ...theirs(['Lab Dragon']) },
      script: [p1('/^Cast Cyber/', ['Lab Dragon']), p1('/^Cast Lab Rust/')],
      expect: [dead('P2', 'Lab Dragon')],
    });
    // A Cyberman loses flying, and the counters on it stay.
    play(card, {
      seats: {
        ...board(mana, [card]),
        P2: { battlefield: [{ card: 'Lab Drake', counters: { '+1/+1': 1 } }] },
      },
      script: [p1('/^Cast Cyber/', ['Lab Drake'])],
      expect: [stats(hidden, 3, 3)],
    });
  });

  it('cyber-conversion — Cyber Conversion: morph turns it back, with what it had', () => {
    play(card, {
      ...theirTurn,
      seats: {
        ...board(mana, [card]),
        P2: { battlefield: ['Lab Lurker', ...many('Island', 3)], hand: ['Lab Study'] },
      },
      script: [p1('/^Cast Cyber/', ['Lab Lurker']), p2('/^Turn .*face up/')],
      expect: [stats('Lab Lurker', 5, 5)],
    });
  });

  it('cyber-conversion — Cyber Conversion: a double-faced creature stays as it is', () => {
    const turned = (target: string, name: string, times: number) =>
      play(card, {
        seats: { ...board(mana, [card]), ...theirs([target]) },
        script: [p1('/^Cast Cyber/', [name])],
        expect: [event('turnedFaceDown', times)],
      });
    turned('Golden Guardian // Gold-Forge Garrison', 'Golden Guardian', 0);
    turned('Boggart Trawler // Boggart Bog', 'Boggart Trawler // Boggart Bog', 0);
    // An Adventure is printed on the front, so its creature has one face.
    turned('Bonecrusher Giant // Stomp', 'Bonecrusher Giant // Stomp', 1);
  });
});

describe('damage taken instead', () => {
  const card = 'Martyrdom';
  const take = '/next 1 damage/';
  const redirected = (amount: number) => event('damageRedirected', 1, `"amount":${amount}`);
  const facing = (hand: string[], battlefield: unknown[] = ['Lab Ward']) => ({
    ...theirTurn,
    seats: {
      ...board([...battlefield, ...lands('Plains', 3)], [card]),
      P2: { battlefield: many('Mountain', 3), hand },
    } as Play['seats'],
  });
  it('martyrdom — Martyrdom: one damage for each activation', () => {
    play(card, {
      ...facing(['Lab Blaze']),
      script: [
        p1('/^Cast Martyrdom/', ['Lab Ward']),
        p1(take, ['P1']),
        p1(take, ['P1']),
        p2('/^Cast Lab Blaze/', ['P1']),
      ],
      expect: [life('P1', 39), redirected(2)],
    });
  });

  it('martyrdom — Martyrdom: for a creature, or a player who isn’t you', () => {
    // Lab Bear would die to three damage. It takes one, and Lab Ward the other two.
    play(card, {
      ...facing(['Lab Blaze'], ['Lab Ward', 'Lab Bear']),
      script: [
        p1('/^Cast Martyrdom/', ['Lab Ward']),
        p1(take, ['Lab Bear']),
        p1(take, ['Lab Bear']),
        p2('/^Cast Lab Blaze/', ['Lab Bear']),
      ],
      expect: [onField('Lab Bear', 'Lab Ward')],
    });
    play(card, {
      ...facing(['Lab Blaze']),
      script: [
        p1('/^Cast Martyrdom/', ['Lab Ward']),
        p1(take, ['P3']),
        p2('/^Cast Lab Blaze/', ['P3']),
      ],
      expect: [life('P3', 38), redirected(1)],
    });
  });

  it('martyrdom — Martyrdom: nothing once the creature is gone, and it can die of it', () => {
    play(card, {
      ...facing(['Lab Raze', 'Lab Blaze']),
      script: [
        p1('/^Cast Martyrdom/', ['Lab Ward']),
        p1(take, ['P1']),
        p2('/^Cast Lab Raze/', ['Lab Ward']),
        p2('/^Cast Lab Blaze/', ['P1']),
      ],
      expect: [life('P1', 37), event('damageRedirected', 0)],
    });
    play(card, {
      ...facing(['Lab Blaze'], ['Lab Bear']),
      script: [
        p1('/^Cast Martyrdom/', ['Lab Bear']),
        p1(take, ['P1']),
        p1(take, ['P1']),
        p1(take, ['P1']),
        p2('/^Cast Lab Blaze/', ['P1']),
      ],
      expect: [life('P1', 40), dead('P1', 'Lab Bear')],
    });
  });

  it('martyrdom — Martyrdom: only its caster may use the ability', () => {
    refused(card, {
      ...facing([]),
      script: [p1('/^Cast Martyrdom/', ['Lab Ward']), p2(take, ['P2'])],
    });
    // P2 takes the creature: P1 can still use it, and P2 still can't.
    const stolen = (player: 'P1' | 'P2') => ({
      ...theirTurn,
      seats: {
        ...board(['Lab Ward', ...lands('Plains', 3)], [card]),
        P2: { battlefield: many('Mountain', 3), hand: ['Lab Theft'] },
      } as Play['seats'],
      script: [
        p1('/^Cast Martyrdom/', ['Lab Ward']),
        p2('/^Cast Lab Theft/', ['Lab Ward']),
        step(player)(take, ['P3']),
      ],
      expect: [event('nextDamageWillBeRedirected', 1)],
    });
    play(card, stolen('P1'));
    refused(card, stolen('P2'));
  });
});

describe('a card smaller than the roll', () => {
  const card = 'Priority Boarding';
  const roll = p1('/Roll a d4/');
  const table = (top: string[], extra: unknown[] = []) =>
    ({
      P1: {
        battlefield: [card, "Bucknard's Everfull Purse", 'Mountain', ...extra],
        libraryTop: top,
      },
    }) as Play['seats'];
  it('priority-boarding — Priority Boarding: play a card smaller than the roll', () => {
    play(card, {
      seats: table(['Forest', 'Lab Bear']),
      script: [roll, p1('/^Yes/'), p1('/^Yes/'), p1('/^Play Forest/')],
      expect: [onField('Forest')],
    });
    // Declined twice over: nothing is revealed, or the card stays on top.
    play(card, {
      seats: table(['Forest']),
      script: [roll, p1('/^No/')],
      expect: [event('cardRevealed', 0), inZone('P1', 'library', { has: ['Forest'] })],
    });
    play(card, {
      seats: table(['Forest']),
      script: [roll, p1('/^Yes/'), p1('/^No/')],
      expect: [inZone('P1', 'exile', { lacks: ['Forest'] })],
    });
  });

  it('priority-boarding — Priority Boarding: a card as big as the roll stays', () => {
    play(card, {
      seats: table(['Lab Lurker']),
      script: [roll, p1('/^Yes/')],
      expect: [inZone('P1', 'library', { has: ['Lab Lurker'] })],
    });
  });

  it('priority-boarding — Priority Boarding: a trigger for each die, and one reveal a turn', () => {
    const dice = 'Valiant Endeavor';
    play(card, {
      seats: {
        P1: {
          battlefield: [card, ...many('Plains', 6)],
          hand: [dice],
          libraryTop: ['Forest', 'Plains'],
        },
      } as Play['seats'],
      script: [p1('/^Cast Valiant/'), p1('/^Choose 2/'), p1('/./'), p1('/^Yes/'), p1('/^Yes/')],
      expect: [inZone('P1', 'exile', { has: ['Forest'], lacks: ['Plains'] })],
    });
  });
});

describe('an emblem with an activated ability', () => {
  const card = 'Ob Nixilis of the Black Oath';
  const table = (extra: unknown[]) =>
    ({
      P1: {
        battlefield: [{ card, counters: { loyalty: 8 } }, ...extra, ...many('Swamp', 4)],
        libraryTop: many('Lab Bear', 6),
      },
    }) as Play['seats'];
  const use = p1('/You gain X life/');
  it('ob-nixilis-of-the-black-oath — Ob Nixilis: sacrifice a creature for its power', () => {
    play(card, {
      seats: table(['Lab Brute']),
      script: [p1('/emblem/'), use],
      expect: [
        life('P1', 44),
        inZone('P1', 'hand', { has: many('Lab Bear', 4) }),
        dead('P1', 'Lab Brute'),
      ],
    });
    // Twice, while there are creatures and mana for it.
    play(card, {
      seats: table(['Lab Brute', 'Lab Cub']),
      script: [p1('/emblem/'), use, p1('/Lab Cub/'), use],
      expect: [life('P1', 46), inZone('P1', 'hand', { has: many('Lab Bear', 6) })],
    });
    refused(card, { seats: table([]), script: [p1('/emblem/'), use] });
  });

  it('ob-nixilis-of-the-black-oath — Ob Nixilis: life from each opponent, and a Demon', () => {
    play(card, {
      seats: board([card]),
      script: [p1('/Each opponent loses 1 life/')],
      expect: [life('P1', 43), life('P2', 39), life('P3', 39)],
    });
    play(card, {
      seats: board([card]),
      script: [p1('/Demon/')],
      expect: [life('P1', 38), stats('Demon', 5, 5)],
    });
  });
});

describe('protection from a player', () => {
  const card = 'Noble Heritage';
  const commanders = { P1: ['Lab Hero'] };
  const table = (theirs: object) =>
    ({
      P1: { battlefield: [card, 'Lab Bear', ...lands('Plains', 2)] },
      ...theirs,
    }) as Play['seats'];
  const cast = p1('/^Cast Lab Hero/');
  it('noble-heritage — Noble Heritage: two counters for each player who wants them', () => {
    play(card, {
      commanders,
      seats: table({ P2: { battlefield: ['Lab Cub'] } }),
      script: [cast, p1('/Lab Hero/'), p2('/Lab Cub/')],
      expect: [
        stats('Lab Hero', 5, 5),
        stats('Lab Cub', 4, 4),
        event('playerProtectionFromPlayer', 1, 'P2'),
      ],
    });
  });

  it('noble-heritage — Noble Heritage: protection from who took them, and nobody else', () => {
    const bolt = (caster: 'P2' | 'P3', takes: boolean) => ({
      commanders,
      seats: table({ [caster]: { battlefield: ['Lab Cub', 'Mountain'], hand: ['Lab Bolt'] } }),
      script: [
        cast,
        p1('/Lab Hero/'),
        step(caster)(takes ? '/Lab Cub/' : '/^Put no counters/'),
        step(caster)('/^Cast Lab Bolt/', ['P1']),
      ],
      expect: [life('P1', 37)],
    });
    refused(card, bolt('P2', true));
    play(card, bolt('P2', false));
    refused(card, bolt('P3', true));
    // P3 has no creature to put them on, so P2's yes says nothing about P3.
    play(card, {
      commanders,
      seats: table({
        P2: { battlefield: ['Lab Cub'] },
        P3: { battlefield: ['Mountain'], hand: ['Lab Bolt'] },
      }),
      script: [cast, p1('/Lab Hero/'), p2('/Lab Cub/'), step('P3')('/^Cast Lab Bolt/', ['P1'])],
      expect: [life('P1', 37)],
    });
  });

  it('noble-heritage — Noble Heritage: damage from their creatures is prevented until your turn', () => {
    // P2 attacks P1 with the creature that took the counters.
    play(card, {
      ...theirTurn,
      commanders,
      continue: throughCombat,
      seats: {
        P1: { battlefield: [card, 'Lab Fury', ...lands('Plains', 2)] },
        P2: { battlefield: ['Lab Cub'] },
      } as Play['seats'],
      script: [
        p1('/^Cast Lab Hero/'),
        p2('/Lab Cub/'),
        p1('/Lab Hero/'),
        p2('Declare attackers', ['P1']),
        p1('Declare blockers', ['__no_block__']),
      ],
      expect: [life('P1', 40)],
    });
  });
});
