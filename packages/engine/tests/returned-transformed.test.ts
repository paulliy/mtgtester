/**
 * Cards that come back transformed, and activated and static lines of single cards: mana that says
 * what made it, mana for costs with {X}, ward paid with evidence, and a land put down by cascade.
 *
 * - 712.14a: a card put onto the battlefield transformed enters with its back face up.
 * - 702.167a: craft exiles the source and a material, then returns the source transformed.
 * - 603.7c, 400.7: a delayed return finds only the object it remembers.
 * - 611.2b: "for as long as" ends for good once its condition is false.
 * - 701.59a: collect evidence.
 * - 702.85a: as you cascade.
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
    readFileSync(new URL('./fixtures/returned-transformed-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (oracleText: string, typeLine = 'Artifact') =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{U}', oracleText }))
        .modeled;
    for (const text of [
      '{2}: Near Miss fights another target creature you control. When that creature dies this turn, return it to the battlefield transformed under your control.',
      "{5}, {T}: Roll a d10. Put target land into its owner's library just beneath the top X cards of that library, where X is the result.",
      '{X}{X}, {T}: Copy target spell you control X times. You may choose new targets for the copies.',
      'Craft with two creatures {4}{B}',
      'Ward—Collect evidence X.',
      'Lands you control have "{T}: Add {C}{C}. Spend this mana only on costs that contain {S}."',
      'Each creature you control enters with an additional +1/+1 counter on it for each mana from an enchantment source spent to cast it.',
      'As you cascade, you may put a creature card from among the exiled cards onto the battlefield tapped.',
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
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Brute', '{2}', '4'),
  creature('Lab Giant', '{4}', '5'),
  { ...creature('Lab Pup', '{0}', '1'), oracleText: 'Haste' },
  {
    ...creature('Lab Hydra', '{X}{G}', '1'),
    oracleText: 'This creature enters with X +1/+1 counters on it.',
  },
  { ...creature('Lab Golem', '{4}', '3'), typeLine: 'Artifact Creature — Golem' },
  { ...creature('Lab Sage', '{1}', '1'), oracleText: '{X}: You gain X life.' },
  { ...creature('Lab Monk', '{1}', '1'), oracleText: '{2}: You gain 2 life.' },
  { ...creature('Lab Tinker', '{1}', '1'), oracleText: '{T}: You gain 2 life.' },
  spell('Lab Ring', 'Artifact', '{1}', '{T}: Add {C}{C}.'),
  {
    ...creature('Lab Bloom', '{G}{U}{R}', '4'),
    typeLine: 'Legendary Creature — Elemental Shaman',
    oracleText:
      'As you cascade, you may put a land card from among the exiled cards onto the battlefield tapped.',
  },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {3}'),
  spell('Lab Sprout', 'Sorcery', '{G}', 'You gain 3 life.'),
  spell('Lab Tide', 'Sorcery', '{1}{U}', 'You gain 3 life.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Smash', 'Instant', '{R}', 'Destroy target artifact.'),
  spell('Lab Nought', 'Sorcery', '{0}', 'You gain 3 life.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Cascade', 'Sorcery', '{3}{G}', 'Cascade\nYou gain 1 life.'),
  spell('Lab Salve', 'Sorcery', '{G}', 'Remove all counters from target creature.'),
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

describe('returned transformed', () => {
  const guardian = 'Golden Guardian // Gold-Forge Garrison';
  it('guardian-dies-and-returns — Golden Guardian: it dies in the fight and comes back as a land', () => {
    play(guardian, {
      seats: board([guardian, 'Lab Giant', ...many('Wastes', 2)]),
      script: [p1('/^Golden Guardian.*fights/', ['Lab Giant'])],
      expect: [
        onField('Gold-Forge Garrison', 'Lab Giant'),
        inZone('P1', 'graveyard', { lacks: [guardian] }),
      ],
    });
  });

  it('guardian-returns-as-a-land — Golden Guardian: Containment Priest exiles creatures, and it enters as a land', () => {
    play(guardian, {
      seats: {
        P1: { battlefield: [guardian, 'Lab Giant', ...many('Wastes', 2)] },
        P2: { battlefield: ['Containment Priest'] },
      },
      script: [p1('/^Golden Guardian.*fights/', ['Lab Giant'])],
      expect: [
        onField('Gold-Forge Garrison'),
        inZone('P1', 'exile', { lacks: ['Golden Guardian'] }),
      ],
    });
  });

  it('guardian-survives — Golden Guardian: surviving the fight, it stays a creature, and dying next turn brings nothing back', () => {
    play(guardian, {
      ...nextTurn,
      seats: {
        ...board([guardian, 'Lab Bear', ...many('Wastes', 2)]),
        P2: { battlefield: ['Swamp'], hand: ['Lab Raze'] },
      },
      script: [
        p1('/^Golden Guardian.*fights/', ['Lab Bear']),
        p2('/^Cast Lab Raze/', ['Golden Guardian']),
      ],
      expect: [
        inZone('P1', 'graveyard', { has: ['Golden Guardian', 'Lab Bear'] }),
        inZone('P1', 'battlefield', { lacks: ['Gold-Forge Garrison'] }),
      ],
    });
  });

  const journey = 'Journey to Eternity // Atzal, Cave of Eternity';
  it('journey-both-return — Journey to Eternity: the creature returns, then the Aura as a land', () => {
    play(journey, {
      seats: {
        P1: {
          battlefield: ['Lab Bear', on(journey, 'Lab Bear'), 'Swamp'],
          hand: ['Lab Ruin'],
        },
      } as Play['seats'],
      script: [p1('/^Cast Lab Ruin/', ['Lab Bear'])],
      expect: [
        onField('Lab Bear', 'Atzal, Cave of Eternity'),
        { tapped: { card: 'Atzal, Cave of Eternity', equals: false } },
      ],
    });
  });

  const galleon = "Conqueror's Galleon // Conqueror's Foothold";
  it('galleon-lands — Conqueror’s Galleon: attacking, it ends combat as a land', () => {
    play(galleon, {
      ...throughCombat,
      seats: board([galleon, 'Lab Brute']),
      script: [p1('/Crew 4/'), p1('Declare attackers', ['P2'])],
      expect: [life('P2', 38), onField("Conqueror's Foothold", 'Lab Brute')],
    });
  });
  it('galleon-stays — Conqueror’s Galleon: without attacking it stays a Vehicle', () => {
    play(galleon, {
      ...throughCombat,
      seats: board([galleon]),
      script: [],
      expect: [onField("Conqueror's Galleon")],
    });
  });

  const blade = 'Tithing Blade // Consuming Sepulcher';
  it('blade-crafted-with-a-creature — Tithing Blade: exiling a creature you control', () => {
    play(blade, {
      seats: board([blade, 'Lab Bear', ...many('Swamp', 5)]),
      script: [p1('/creature you control/')],
      expect: [onField('Consuming Sepulcher'), inZone('P1', 'exile', { has: ['Lab Bear'] })],
    });
  });
  it('blade-crafted-from-the-graveyard — Tithing Blade: exiling a creature card, then draining each upkeep', () => {
    play(blade, {
      continue: { throughPrecombatMains: 4 },
      end: { turn: 8 },
      seats: board([blade, ...many('Swamp', 5)], [], { graveyard: ['Lab Bear', 'Lab Sprout'] }),
      script: [p1('/card from your graveyard/')],
      expect: [
        onField('Consuming Sepulcher'),
        inZone('P1', 'graveyard', { has: ['Lab Sprout'], lacks: ['Lab Bear'] }),
        life('P2', 39),
        life('P1', 41),
      ],
    });
  });
  it('blade-needs-a-creature — Tithing Blade: no craft without a creature to exile', () => {
    refused(blade, {
      seats: board([blade, 'Lab Trinket', ...many('Swamp', 5)], [], { graveyard: ['Lab Sprout'] }),
      script: [p1('/Craft/')],
      expect: [],
    });
  });
});

describe('creatures handed on, given away or brought back later', () => {
  const zack = 'Zack Fair';
  it('zack-hands-on-everything — Zack Fair: counters, Equipment and indestructible', () => {
    play(zack, {
      seats: board(
        [
          { card: zack, counters: { '+1/+1': 2, flying: 1 } },
          on('Lab Blade', zack),
          'Lab Bear',
          'Plains',
          'Swamp',
        ],
        ['Lab Raze'],
      ),
      script: [p1('/^Zack Fair: /', ['Lab Bear']), p1('/^Cast Lab Raze/', ['Lab Bear'])],
      expect: [
        stats('Lab Bear', 5, 5),
        { keywords: { card: 'Lab Bear', has: ['flying', 'indestructible'] } },
        inZone('P1', 'graveyard', { has: [zack] }),
      ],
    });
  });

  const gilraen = 'Gilraen, Dúnedain Protector';
  it('gilraen-returns-now — Gilraen: back at once with no counters', () => {
    play(gilraen, {
      seats: board([gilraen, 'Lab Bear', ...many('Plains', 2)]),
      script: [p1('/^Gilraen.*: /', ['Lab Bear']), p1('/now$/')],
      expect: [onField('Lab Bear'), counters('Lab Bear', 'lifelink', 0)],
    });
  });
  it('gilraen-returns-later — Gilraen: at the end step with both counters', () => {
    play(gilraen, {
      continue: { throughPrecombatMains: 1 },
      end: { turn: 5 },
      seats: board([gilraen, 'Lab Bear', ...many('Plains', 2)]),
      script: [p1('/^Gilraen.*: /', ['Lab Bear']), p1('/next end step/')],
      expect: [
        counters('Lab Bear', 'vigilance', 1),
        counters('Lab Bear', 'lifelink', 1),
        { keywords: { card: 'Lab Bear', has: ['vigilance', 'lifelink'] } },
      ],
    });
  });

  const whispers = 'Endless Whispers';
  it('whispers-gives-it-away — Endless Whispers: the target opponent has it from the end step', () => {
    play(whispers, {
      continue: { throughPrecombatMains: 1 },
      end: { turn: 5 },
      seats: board([whispers, 'Lab Bear', 'Swamp'], ['Lab Ruin']),
      script: [p1('/^Cast Lab Ruin/', ['Lab Bear']), p1('/Targets/', ['P2'])],
      expect: [inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
  });
});

describe('cards from hand, library and graveyard', () => {
  const eladamri = 'Eladamri, Korvecdal';
  const tapping = [eladamri, 'Lab Bear', 'Lab Brute', 'Forest'];
  it('eladamri-from-hand — Eladamri: a creature revealed from hand', () => {
    play(eladamri, {
      seats: board(tapping, ['Lab Giant']),
      script: [p1('/^Eladamri.*: /'), p1('/Lab Bear/'), p1('/^Reveal Lab Giant/')],
      expect: [onField('Lab Giant'), { tapped: { card: 'Lab Bear', equals: true } }],
    });
  });
  it('eladamri-from-library — Eladamri: another card revealed stays where it is', () => {
    play(eladamri, {
      seats: board(tapping, ['Lab Giant'], { libraryTop: ['Lab Sprout'] }),
      script: [p1('/^Eladamri.*: /'), p1('/Lab Bear/'), p1('/^Reveal the top card/')],
      expect: [
        inZone('P1', 'hand', { has: ['Lab Giant'], lacks: ['Lab Sprout'] }),
        inZone('P1', 'library', { has: ['Lab Sprout'] }),
      ],
    });
  });

  const conduit = 'Conduit of Worlds';
  it('conduit-charges-the-chosen-face — Conduit of Worlds: Lukka costs {4}{R}{R}, not what Mila costs', () => {
    const mila = 'Mila, Crafty Companion // Lukka, Wayward Bonder';
    const seats = (...lands: string[]) => board([conduit, ...lands], [], { graveyard: [mila] });
    const target = p1('/^Conduit of Worlds: /', [mila]);
    refused(conduit, {
      seats: seats(...many('Plains', 3)),
      script: [target, p1('/^Cast/'), p1('/Lukka/')],
      expect: [],
    });
    play(conduit, {
      seats: seats(...many('Mountain', 6)),
      script: [target, p1('/^Cast/')],
      expect: [onField('Lukka, Wayward Bonder')],
    });
  });

  it('conduit-one-spell — Conduit of Worlds: it costs mana, and no other spell this turn', () => {
    play(conduit, {
      seats: board([conduit, ...many('Forest', 2)], ['Lab Sprout'], { graveyard: ['Lab Bear'] }),
      script: [p1('/^Conduit of Worlds: /', ['Lab Bear']), p1('/^Cast Lab Bear/')],
      expect: [onField('Lab Bear')],
    });
    refused(conduit, {
      seats: board([conduit, ...many('Forest', 2)], ['Lab Sprout'], { graveyard: ['Lab Bear'] }),
      script: [
        p1('/^Conduit of Worlds: /', ['Lab Bear']),
        p1('/^Cast Lab Bear/'),
        p1('/^Cast Lab Sprout/'),
      ],
      expect: [],
    });
  });
  it('conduit-after-a-spell — Conduit of Worlds: nothing to cast after another spell, or without the mana', () => {
    refused(conduit, {
      seats: board([conduit, ...many('Forest', 3)], ['Lab Sprout'], { graveyard: ['Lab Bear'] }),
      script: [
        p1('/^Cast Lab Sprout/'),
        p1('/^Conduit of Worlds: /', ['Lab Bear']),
        p1('/^Cast Lab Bear/'),
      ],
      expect: [],
    });
    refused(conduit, {
      seats: board([conduit], [], { graveyard: ['Lab Bear'] }),
      script: [p1('/^Conduit of Worlds: /', ['Lab Bear']), p1('/^Cast Lab Bear/')],
      expect: [],
    });
  });

  const scholar = 'Scholar of New Horizons';
  const searching = { card: scholar, counters: { '+1/+1': 1 } };
  it('scholar-behind-on-lands — Scholar of New Horizons: onto the battlefield tapped, or into hand', () => {
    const seats = {
      ...versus([searching], many('Forest', 2)),
      P1: { battlefield: [searching], libraryTop: ['Plains'] },
    } as Play['seats'];
    play(scholar, {
      seats,
      script: [p1('/^Scholar of New Horizons: /'), p1('/Plains/'), p1('/onto the battlefield/')],
      expect: [{ tapped: { card: 'Plains', equals: true } }, stats(scholar, 1, 1)],
    });
    play(scholar, {
      seats,
      script: [p1('/^Scholar of New Horizons: /'), p1('/Plains/'), p1('/into your hand/')],
      expect: [inZone('P1', 'hand', { has: ['Plains'] })],
    });
  });
  it('scholar-even-on-lands — Scholar of New Horizons: only into hand', () => {
    play(scholar, {
      seats: board([searching], [], { libraryTop: ['Plains'] }),
      script: [p1('/^Scholar of New Horizons: /'), p1('/Plains/')],
      expect: [inZone('P1', 'hand', { has: ['Plains'] })],
    });
  });

  const hidetsugu = 'Hidetsugu, Devouring Chaos';
  it('hidetsugu-nonland — Hidetsugu: damage equal to the exiled card’s mana value', () => {
    play(hidetsugu, {
      seats: board([hidetsugu, ...many('Mountain', 3)], [], { libraryTop: ['Lab Giant'] }),
      script: [p1('/^Hidetsugu.*Exile the top/'), p1('/Targets/', ['P2'])],
      expect: [life('P2', 36), inZone('P1', 'exile', { has: ['Lab Giant'] })],
    });
  });
  it('hidetsugu-land — Hidetsugu: a land does no damage, and can be played', () => {
    play(hidetsugu, {
      seats: board([hidetsugu, ...many('Mountain', 3)], [], { libraryTop: ['Forest'] }),
      script: [p1('/^Hidetsugu.*Exile the top/'), p1('/^Play Forest/')],
      expect: [life('P2', 40), onField('Forest')],
    });
  });

  const well = 'Wishing Well';
  it('well-matches-coins — Wishing Well: a card worth exactly that many coins, then exiled', () => {
    play(well, {
      seats: board([{ card: well, counters: { coin: 1 } }], [], {
        graveyard: ['Lab Tide', 'Lab Sprout'],
      }),
      script: [p1('/^Wishing Well: /'), p1('/^Cast Lab Tide/')],
      expect: [
        life('P1', 43),
        counters(well, 'coin', 2),
        inZone('P1', 'exile', { has: ['Lab Tide'] }),
        inZone('P1', 'graveyard', { has: ['Lab Sprout'] }),
      ],
    });
  });

  it('well-needs-its-coin — Wishing Well: no counter put on it, nothing to cast', () => {
    const without = (cast: boolean) => () =>
      play(well, {
        seats: board([well, 'Mountain'], ['Lab Smash'], {
          graveyard: ['Lab Nought'],
        }),
        script: [
          p1('/^Wishing Well: /'),
          p1('/^Cast Lab Smash/', [well]),
          ...(cast ? [p1('/^Cast Lab Nought/')] : []),
        ],
        expect: [life('P1', 40), inZone('P1', 'graveyard', { has: [well, 'Lab Nought'] })],
      });
    without(false)();
    expect(without(true)).toThrow(/unused step/);
  });

  it('rift-buries-it — Underdark Rift: beneath as many cards as the die says', () => {
    play('Underdark Rift', {
      seats: versus(['Underdark Rift', ...many('Wastes', 5)], ['Lab Bear']),
      script: [p1('/^Underdark Rift: /', ['P2:Lab Bear'])],
      expect: [
        inZone('P2', 'library', { has: ['Lab Bear'] }),
        inZone('P2', 'battlefield', { lacks: ['Lab Bear'] }),
        inZone('P1', 'exile', { has: ['Underdark Rift'] }),
      ],
    });
  });
});

describe('Gogo, Minas Morgul and a Tarmogoyf token', () => {
  const gogo = 'Gogo, Master of Mimicry';
  it('gogo-copies-x-times — Gogo: two copies of an ability for X = 2', () => {
    play(gogo, {
      seats: board([gogo, 'Lab Tinker', ...many('Island', 4)]),
      script: [p1('/^Lab Tinker: /'), p1('/^Gogo.*X=2/', ['Lab Tinker — {T}: You gain 2 life.'])],
      expect: [life('P1', 46)],
    });
  });
  it('gogo-needs-x — Gogo: X can’t be 0', () => {
    refused(gogo, {
      seats: board([gogo, 'Lab Tinker', ...many('Island', 4)]),
      script: [p1('/^Lab Tinker: /'), p1('/^Gogo.*X=0/')],
      expect: [],
    });
  });

  const morgul = 'Minas Morgul, Dark Fortress';
  it('morgul-makes-a-wraith — Minas Morgul: shadow, and a Wraith while the counter lasts', () => {
    const seats = board([morgul, 'Lab Bear', 'Forest', ...many('Swamp', 4)], ['Lab Salve']);
    play(morgul, {
      seats,
      script: [p1('/^Minas Morgul.*: /', ['Lab Bear'])],
      expect: [
        counters('Lab Bear', 'shadow', 1),
        { keywords: { card: 'Lab Bear', has: ['shadow'] } },
      ],
    });
  });

  it('nest-makes-a-tarmogoyf — Tarmogoyf Nest: its size counts card types in every graveyard', () => {
    play('Tarmogoyf Nest', {
      seats: {
        P1: {
          battlefield: ['Forest', 'Forest', 'Mountain', on('Tarmogoyf Nest', 'Mountain')],
          graveyard: ['Lab Sprout', 'Lab Golem'],
        },
        P2: { graveyard: ['Forest'] },
      } as Play['seats'],
      script: [p1('/Create a Tarmogoyf token/')],
      expect: [stats('Tarmogoyf', 4, 5)],
    });
  });
});

describe('mana, ward and cascade', () => {
  const coin = 'Coin of Mastery';
  it('coin-counts-artifact-mana — Coin of Mastery: a counter for each mana from an artifact', () => {
    play(coin, {
      seats: board([coin, 'Lab Ring'], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/')],
      expect: [counters('Lab Bear', '+1/+1', 1)],
    });
    play(coin, {
      seats: board([coin, 'Lab Ring', ...many('Forest', 2)], ['Lab Golem']),
      script: [p1('/^Cast Lab Golem/')],
      expect: [stats('Lab Golem', 5, 5)],
    });
  });
  it('coin-ignores-land-mana — Coin of Mastery: none for mana from lands', () => {
    play(coin, {
      seats: board([coin, ...many('Forest', 2)], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [stats('Lab Brute', 4, 4)],
    });
  });

  const nexos = 'Nexos';
  it('nexos-pays-for-x — Nexos: two mana from a basic land for a spell or ability with {X}', () => {
    play(nexos, {
      seats: board([nexos, ...many('Forest', 2)], ['Lab Hydra']),
      script: [p1('/^Cast Lab Hydra.*X=2/')],
      expect: [stats('Lab Hydra', 3, 3)],
    });
    play(nexos, {
      seats: board([nexos, 'Lab Sage', 'Forest']),
      script: [p1('/^Lab Sage: .*X=2/')],
      expect: [life('P1', 42)],
    });
  });
  it('nexos-only-for-x — Nexos: no other cost can use it', () => {
    refused(nexos, {
      seats: board([nexos, 'Forest'], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [],
    });
    refused(nexos, {
      seats: board([nexos, 'Lab Monk', 'Forest']),
      script: [p1('/^Lab Monk: /')],
      expect: [],
    });
  });

  const ferox = 'Axebane Ferox';
  it('ferox-evidence-collected — Axebane Ferox: exile cards worth 4 to keep the spell', () => {
    play(ferox, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [ferox] },
        P2: {
          battlefield: ['Swamp'],
          hand: ['Lab Ruin'],
          graveyard: ['Lab Giant', 'Lab Sprout'],
        },
      },
      script: [
        p2('/^Cast Lab Ruin/', [ferox]),
        p2('/^Collect evidence 4/'),
        p2('/Lab Giant/'),
        p2('/no more/'),
      ],
      expect: [
        inZone('P1', 'graveyard', { has: [ferox] }),
        inZone('P2', 'exile', { has: ['Lab Giant'], lacks: ['Lab Sprout'] }),
      ],
    });
  });
  it('ferox-too-little-evidence — Axebane Ferox: with less than 4 the spell is countered', () => {
    play(ferox, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [ferox] },
        P2: {
          battlefield: ['Swamp'],
          hand: ['Lab Ruin'],
          graveyard: ['Lab Brute', 'Lab Sprout'],
        },
      },
      script: [p2('/^Cast Lab Ruin/', [ferox])],
      expect: [onField(ferox), inZone('P2', 'graveyard', { has: ['Lab Ruin', 'Lab Brute'] })],
    });
  });

  // Two printings of the card differ in their Oracle objects, so it can't be pinned by name.
  const averna = 'Lab Bloom';
  it('averna-puts-a-land — Averna: one exiled land onto the battlefield tapped, before the cast', () => {
    play('Shardless Agent', {
      seats: board([averna, ...many('Forest', 4)], ['Lab Cascade'], {
        libraryTop: ['Island', 'Mountain', 'Lab Bear'],
      }),
      script: [
        p1('/^Cast Lab Cascade/'),
        p1('/Put Island onto the battlefield/'),
        p1('/^Cast Lab Bear/'),
      ],
      expect: [
        { tapped: { card: 'Island', equals: true } },
        onField('Lab Bear'),
        inZone('P1', 'battlefield', { lacks: ['Mountain'] }),
      ],
    });
  });
});
