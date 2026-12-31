/**
 * Replicate a permanent gives to spells, equip discounts, copies that last until a turn begins,
 * and static lines about what a permanent is attached to.
 *
 * - 702.56a: replicate copies the spell once for each time its cost was paid.
 * - 601.2f: an equip ability's price can depend on the creature it targets.
 * - 611.2b, 707.2: a copy effect lasting "until your next turn" ends as that turn begins.
 * - 613.8a: "as long as it's blocking" is answered inside the layers.
 * - 701.14b: creatures fight only when both are still legal targets.
 * - 702.89a: umbra armor.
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
    readFileSync(new URL('./fixtures/replicate-and-equip-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (oracleText: string, typeLine = 'Artifact — Equipment') =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{U}', oracleText }))
        .modeled;
    for (const text of [
      'Each Sliver spell your opponents cast has replicate. The replicate cost is equal to its mana cost.',
      'Equip abilities your opponents activate that target this creature cost {2} less to activate.',
      '{2}{U}: Target Shapeshifter becomes a copy of target creature until your next upkeep.',
      "As long as another player controls enchanted creature, it can't block. Otherwise, this Aura has umbra armor.",
      "Near Miss isn't legendary if it's a creature.",
      "Equipped creature has first strike as long as it's blocking or blocked by a Wall or Bogeyman.",
      "{1}{U}, {T}: Copy target spell an opponent controls that wasn't cast.",
      'Tap two untapped creatures you control: You may put a creature card from your hand that shares a color with each creature tapped this way onto the battlefield.',
      'As this creature enters, remove all counters from all creatures. This creature enters with a +1/+1 counter on it for each counter removed this way.',
    ])
      expect(reads(text), text).toBe(false);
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
  {
    ...creature('Lab Duelist', '{1}', '1'),
    oracleText: '{0}: Target player loses 50 life. Activate only during your turn.',
  },
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Brute', '{2}', '4'),
  creature('Lab Giant', '{2}{G}{G}', '5'),
  { ...creature('Lab Sliver', '{1}', '3'), typeLine: 'Creature — Sliver' },
  { ...creature('Lab Ooze', '{1}', '2'), typeLine: 'Creature — Ooze' },
  { ...creature('Lab Goblin', '{1}', '3'), typeLine: 'Creature — Goblin' },
  { ...creature('Lab Ogre', '{1}', '3'), typeLine: 'Creature — Ogre' },
  { ...creature('Lab Viper', '{1}', '1'), typeLine: 'Creature — Snake', oracleText: 'Deathtouch' },
  { ...creature('Lab Adept', '{1}', '1'), typeLine: 'Creature — Elf Wizard' },
  { ...creature('Lab Champion', '{1}', '2'), typeLine: 'Creature — Human Warrior' },
  { ...creature('Lab Ranger', '{7}', '6'), typeLine: 'Creature — Elf Warrior' },
  { ...creature('Lab Scholar', '{7}', '6'), typeLine: 'Creature — Elf Druid' },
  {
    ...creature('Lab Leader', '{3}{G}{W}', '3'),
    typeLine: 'Legendary Creature — Human',
  },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {3}'),
  spell('Lab Sprout', 'Sorcery', '{G}', 'You gain 3 life.'),
  spell('Lab Flood', 'Sorcery', '{G}{G}{G}', 'You gain 3 life.'),
  spell('Lab Recall', 'Instant', '{W}', 'Remove target blocking creature from combat.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Blaze', 'Sorcery', '{R}{R}', 'Lab Blaze deals 3 damage to target player.'),
  spell(
    'Lab Echo',
    'Instant',
    '{U}',
    'Copy target instant or sorcery spell you control. You may choose new targets for the copy.',
  ),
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
const step = (player: 'P1' | 'P2') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const counters = (card: string, counter: string, equals: number) => ({
  counters: { card, counter, equals },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];
const versus = (mine: unknown[], theirs: unknown[], hand: string[] = []) =>
  ({ ...board(mine, hand), P2: { battlefield: theirs } }) as Play['seats'];
const nextTurn = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true, throughNextTurn: true },
} as const;

describe('replicate', () => {
  const hatchery = 'Hatchery Sliver';
  it('replicate-slivers-you-cast — Hatchery Sliver: other creatures, and opponents’ Slivers, have no replicate', () => {
    refused(hatchery, {
      seats: board([hatchery, ...many('Forest', 4)], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear.*replicate/')],
      expect: [],
    });
    refused(hatchery, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [hatchery] },
        P2: { battlefield: many('Forest', 4), hand: ['Lab Sliver'] },
      },
      script: [p2('/^Cast Lab Sliver.*replicate/')],
      expect: [],
    });
  });

  it('replicate-declined — Hatchery Sliver: with no replicate paid there is one Sliver', () => {
    play(hatchery, {
      seats: board([hatchery, 'Forest'], ['Lab Sliver']),
      script: [p1('/^Cast Lab Sliver/')],
      expect: [onField(hatchery, 'Lab Sliver')],
    });
    refused(hatchery, {
      seats: board([hatchery, 'Forest'], ['Lab Sliver']),
      script: [p1('/^Cast Lab Sliver.*replicate 1/')],
      expect: [],
    });
  });
});

describe('equip discounts', () => {
  const mauler = 'Dwarven Mauler';
  it('mauler-only-target — Dwarven Mauler: equipping another creature costs full price', () => {
    expect(() =>
      play(mauler, {
        seats: board([mauler, 'Lab Bear', 'Lab Blade', 'Plains']),
        script: [p1('/^Lab Blade: Equip/', ['Lab Bear'])],
        expect: [],
      }),
    ).toThrow(/matches 0 of: Dwarven Mauler/);
    play(mauler, {
      seats: board([mauler, 'Lab Bear', 'Lab Blade', ...many('Plains', 3)]),
      script: [p1('/^Lab Blade: Equip \\{3\\}/', ['Lab Bear'])],
      expect: [stats('Lab Bear', 3, 3)],
    });
  });
});

describe('Hope of Ghirapur', () => {
  const hope = 'Hope of Ghirapur';
  it('hope-needs-damage — Hope of Ghirapur: a player it dealt no combat damage to can’t be targeted', () => {
    refused(hope, {
      seats: board([hope]),
      script: [p1('/^Hope of Ghirapur: /', ['P2'])],
      expect: [],
    });
  });

  it('hope-noncreature-only — Hope of Ghirapur: the target can’t cast a noncreature spell on their turn', () => {
    refused(hope, {
      seats: {
        P1: { battlefield: [hope] },
        P2: { battlefield: ['Forest'], hand: ['Lab Sprout'] },
      },
      script: [
        p1('Declare attackers', ['P2']),
        p1('/^Hope of Ghirapur: /', ['P2']),
        p2('/^Cast Lab Sprout/'),
      ],
      expect: [],
      ...nextTurn,
    });
  });

  it('hope-controller-gone — Hope of Ghirapur: the ban ends when the turn of a player who left would have begun', () => {
    const seats = {
      P1: { battlefield: [hope] },
      P2: { battlefield: ['Lab Duelist', 'Forest'], hand: ['Lab Sprout'] },
    } as Play['seats'];
    const script = [
      p1('Declare attackers', ['P2']),
      p1('/^Hope of Ghirapur: /', ['P2']),
      p2('/^Lab Duelist: /', ['P1']),
      p2('/^Cast Lab Sprout/'),
    ];
    const until = (mains: number): Pick<Play, 'continue'> => ({
      continue: { throughCombat: true, toPostcombatMain: true, throughPrecombatMains: mains },
    });
    // P1 leaves on P2's turn; P3 and P4 play theirs before P1's would have begun.
    refused(hope, { seats, script, expect: [], ...until(3) });
    play(hope, { seats, script, expect: [life('P2', 42)], ...until(4) });
  });
});

describe('Shapesharer', () => {
  const sharer = 'Shapesharer';
  it('sharer-ends — Shapesharer: the copy ends as its controller’s next turn begins', () => {
    const borrow = {
      seats: versus([sharer, ...many('Island', 3)], ['Lab Giant']),
      script: [p1('/^Shapesharer: /', [sharer, 'Lab Giant'])],
    };
    play(sharer, { ...borrow, expect: [onField('Lab Giant')] });
    play(sharer, {
      ...borrow,
      continue: { throughPrecombatMains: 4 },
      end: { turn: 8 },
      expect: [onField(sharer), inZone('P1', 'battlefield', { lacks: ['Lab Giant'] })],
    });
  });

  it('sharer-shapeshifter — Shapesharer: only a Shapeshifter can become the copy', () => {
    expect(() =>
      play(sharer, {
        seats: versus([sharer, 'Lab Bear', ...many('Island', 3)], ['Lab Giant']),
        script: [p1('/^Shapesharer: /', ['Lab Bear', 'Lab Giant'])],
        expect: [],
      }),
    ).toThrow(/matches 0 of/);
  });
});

describe('Radiant Lotus', () => {
  const lotus = 'Radiant Lotus';
  it('lotus-itself — Radiant Lotus: it can sacrifice itself for three mana', () => {
    play(lotus, {
      seats: board([lotus], ['Lab Flood']),
      script: [p1('/^Radiant Lotus: /', ['P1']), p1('/[Gg]reen|\\{G\\}/'), p1('/^Cast Lab Flood/')],
      expect: [life('P1', 43), inZone('P1', 'graveyard', { has: [lotus] })],
    });
  });
});

describe('Arena', () => {
  const arena = 'Arena';
  it('arena-fight — Arena: both creatures are tapped and deal damage to each other', () => {
    play(arena, {
      seats: versus([arena, 'Lab Ogre', ...many('Wastes', 3)], ['Lab Brute']),
      script: [p1('/^Arena: /', ['Lab Ogre'])],
      expect: [
        inZone('P1', 'graveyard', { has: ['Lab Ogre'] }),
        { tapped: { card: 'Lab Brute', equals: true } },
      ],
    });
  });

  it('arena-one-target-gone — Arena: with one creature gone the other is still tapped, and there is no fight', () => {
    play(arena, {
      seats: versus([arena, 'Lab Ogre', ...many('Wastes', 3), 'Swamp'], ['Lab Bear'], ['Lab Ruin']),
      script: [p1('/^Arena: /', ['Lab Ogre']), p1('/^Cast Lab Ruin/', ['Lab Ogre'])],
      expect: [
        { tapped: { card: 'Lab Bear', equals: true } },
        inZone('P2', 'battlefield', { has: ['Lab Bear'] }),
      ],
    });
  });
});

describe('Dog Umbra', () => {
  const umbra = 'Dog Umbra';
  it('umbra-not-theirs — Dog Umbra: on another player’s creature it has no umbra armor', () => {
    play(umbra, {
      seats: {
        P1: { battlefield: ['Swamp', on(umbra, 'Lab Ogre', 'P2')], hand: ['Lab Ruin'] },
        P2: { battlefield: ['Lab Ogre'] },
      },
      script: [p1('/^Cast Lab Ruin/', ['Lab Ogre'])],
      expect: [
        inZone('P2', 'graveyard', { has: ['Lab Ogre'] }),
        inZone('P1', 'graveyard', { has: [umbra] }),
      ],
    });
  });

  it('umbra-yours-attacks — Dog Umbra: your own creature can still attack', () => {
    play(umbra, {
      seats: board(['Lab Ogre', on(umbra, 'Lab Ogre')]),
      script: [p1('Declare attackers', ['P2'])],
      expect: [life('P2', 37)],
      ...throughCombat,
    });
  });
});

describe('Aeve, Progenitor Ooze', () => {
  const aeve = 'Aeve, Progenitor Ooze';
  it('aeve-counts-oozes — Aeve, Progenitor Ooze: a counter for each other Ooze, and none for other creatures', () => {
    play(aeve, {
      seats: board(['Lab Ooze', 'Lab Ooze', 'Lab Bear', ...many('Forest', 5)], [aeve]),
      script: [p1('/^Cast Aeve/')],
      expect: [stats(aeve, 4, 4)],
    });
  });

  it('aeve-storm — Aeve, Progenitor Ooze: tokens aren’t legendary, so every storm copy stays', () => {
    play(aeve, {
      seats: board(many('Forest', 7), ['Lab Sprout', 'Lab Sprout', aeve]),
      script: [p1('/^Cast Lab Sprout/'), p1('/^Cast Lab Sprout/'), p1('/^Cast Aeve/')],
      expect: [onField(aeve, aeve, aeve)],
    });
  });
});

describe('Thief of Blood', () => {
  const thief = 'Thief of Blood';
  it('thief-no-counters — Thief of Blood: with nothing to take it is 1/1', () => {
    play(thief, {
      seats: board(['Lab Bear', ...many('Swamp', 6)], [thief]),
      script: [p1('/^Cast Thief of Blood/')],
      expect: [stats(thief, 1, 1), counters(thief, '+1/+1', 0)],
    });
  });
});

describe('The Lunar Whale', () => {
  const whale = 'The Lunar Whale';
  it('whale-needs-attack — The Lunar Whale: before it attacks, the top card can’t be played', () => {
    refused(whale, {
      seats: board([whale, 'Lab Bear', 'Forest'], [], { libraryTop: ['Lab Sprout'] }),
      script: [p1('/^Cast Lab Sprout/')],
      expect: [],
    });
  });
});

describe('Cryptic Gateway', () => {
  const gateway = 'Cryptic Gateway';
  it('gateway-shares-with-each — Cryptic Gateway: sharing a type with only one of the two isn’t enough', () => {
    refused(gateway, {
      seats: board([gateway, 'Lab Adept', 'Lab Champion'], ['Lab Scholar']),
      script: [p1('/^Cryptic Gateway: /'), p1('/Lab Adept/'), p1('/Lab Scholar/')],
      expect: [],
    });
  });
});

describe('Mirror Shield', () => {
  const shield = 'Mirror Shield';
  it('shield-blocking — Mirror Shield: blocking a creature with deathtouch destroys it too', () => {
    play(shield, {
      ...theirTurn,
      seats: versus(['Lab Bear', on(shield, 'Lab Bear')], ['Lab Viper']),
      script: [p2('Declare attackers', ['P1']), p1('Declare blockers', ['Lab Viper'])],
      expect: [
        inZone('P2', 'graveyard', { has: ['Lab Viper'] }),
        onField('Lab Bear'),
        life('P1', 40),
      ],
      ...throughCombat,
    });
  });

  it('shield-needs-deathtouch — Mirror Shield: a blocker without deathtouch isn’t destroyed', () => {
    play(shield, {
      seats: versus(['Lab Bear', on(shield, 'Lab Bear')], ['Lab Ogre']),
      script: [p1('Declare attackers', ['P2']), p2('Declare blockers', ['Lab Bear'])],
      expect: [inZone('P2', 'battlefield', { has: ['Lab Ogre'] }), onField('Lab Bear')],
      ...throughCombat,
    });
  });
});

describe('Errant, Street Artist', () => {
  const errant = 'Errant, Street Artist';
  it('errant-not-cast-spells — Errant, Street Artist: a spell that was cast can’t be targeted', () => {
    refused(errant, {
      seats: board([errant, 'Forest', ...many('Island', 2)], ['Lab Sprout']),
      script: [p1('/^Cast Lab Sprout/'), p1('/^Errant, Street Artist: /')],
      expect: [],
    });
  });
});

describe('Thunderclap Drake', () => {
  const drake = 'Thunderclap Drake';
  it('drake-no-commander — Thunderclap Drake: with no commander cast there are no copies', () => {
    play(drake, {
      commanders: { P1: ['Lab Leader'] },
      seats: board([drake, ...many('Island', 3), 'Mountain', 'Mountain'], ['Lab Blaze']),
      script: [p1('/^Thunderclap Drake: /'), p1('/^Cast Lab Blaze/', ['P2'])],
      expect: [life('P2', 37), life('P3', 40)],
    });
  });

  it('drake-discount-kind — Thunderclap Drake: creature spells cost full price', () => {
    refused(drake, {
      seats: board([drake, 'Wastes'], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [],
    });
  });
});

describe('Sting, the Glinting Dagger', () => {
  const sting = 'Sting, the Glinting Dagger';
  const fight = (blocker: string) => ({
    seats: versus(['Lab Bear', on(sting, 'Lab Bear')], [blocker]),
    script: [p1('Declare attackers', ['P2']), p2('Declare blockers', ['Lab Bear'])],
    ...throughCombat,
  });
  it('sting-goblin-or-orc — Sting, the Glinting Dagger: first strike comes only from fighting a Goblin or Orc', () => {
    play(sting, {
      ...fight('Lab Goblin'),
      expect: [onField('Lab Bear'), inZone('P2', 'graveyard', { has: ['Lab Goblin'] })],
    });
    play(sting, {
      ...fight('Lab Ogre'),
      expect: [
        inZone('P1', 'graveyard', { has: ['Lab Bear'] }),
        inZone('P2', 'graveyard', { has: ['Lab Ogre'] }),
      ],
    });
  });

  it('sting-blocker-removed — Sting, the Glinting Dagger: a Goblin removed from combat no longer counts', () => {
    play(sting, {
      seats: {
        P1: { battlefield: ['Lab Bear', on(sting, 'Lab Bear'), 'Plains'], hand: ['Lab Recall'] },
        P2: { battlefield: ['Lab Goblin', 'Lab Ogre'] },
      } as Play['seats'],
      script: [
        p1('Declare attackers', ['P2']),
        p2('Declare blockers', ['Lab Bear', 'Lab Bear']),
        p1('/^Cast Lab Recall/', ['Lab Goblin']),
      ],
      ...throughCombat,
      expect: [
        inZone('P1', 'graveyard', { has: ['Lab Bear'] }),
        inZone('P2', 'battlefield', { has: ['Lab Goblin'] }),
      ],
    });
  });

  it('sting-blocking — Sting, the Glinting Dagger: it works while blocking too', () => {
    play(sting, {
      ...theirTurn,
      seats: versus(['Lab Bear', on(sting, 'Lab Bear')], ['Lab Goblin']),
      script: [p2('Declare attackers', ['P1']), p1('Declare blockers', ['Lab Goblin'])],
      expect: [onField('Lab Bear'), inZone('P2', 'graveyard', { has: ['Lab Goblin'] })],
      ...throughCombat,
    });
  });
});
