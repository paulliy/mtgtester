/**
 * Keyword abilities that a permanent gives to its controller's spells and cards, and casts from the
 * graveyard that mark the permanent they make.
 *
 * - 702.35a, 702.94a, 702.185a: madness, miracle and warp given to cards in a hand.
 * - 702.60a: ripple casts only revealed cards with the spell's name, and bottoms the rest.
 * - 702.76a: prowl needs combat damage from a creature sharing a creature type with the spell.
 * - 702.144a: demonstrate's opponent copies only if its controller did, and that copy resolves first.
 * - 702.153a: casualty is one creature of enough power, for one copy.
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
    readFileSync(new URL('./fixtures/granted-casting-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (oracleText: string) =>
      interpretCard(
        oracle({ name: 'Near Miss', typeLine: 'Creature — Test', manaCost: '{2}{U}', oracleText }),
      ).modeled;
    for (const text of [
      'Spells your opponents cast have ripple 4.',
      'Creature spells you cast have casualty X.',
      'Dinosaur spells you cast have prowl.',
      'Nonland cards in your graveyard have miracle {0}.',
      'Each enchantment card in your hand has miracle. Its miracle cost is equal to its mana cost.',
      "Each Vampire creature card you own that isn't on the battlefield has madness. The madness cost is equal to its mana cost reduced by {1}.",
      'Artifact cards in your graveyard have warp {2}{R}.',
      'Once during each of your turns, you may cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "This permanent has vanishing 3."',
      'Once during each of your turns, you may cast an instant or sorcery spell from your graveyard without paying its mana cost.',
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
  { ...creature('Lab Husk', '{1}', '2'), power: '0' },
  creature('Lab Giant', '{2}{G}{G}', '5'),
  { ...creature('Lab Dino', '{4}{G}', '5'), typeLine: 'Creature — Dinosaur' },
  { ...creature('Lab Raptor', '{1}', '2'), typeLine: 'Creature — Dinosaur' },
  { ...creature('Lab Vampire', '{1}{B}', '2'), typeLine: 'Creature — Vampire' },
  {
    ...creature('Lab Fiend', '{3}{B}', '4'),
    typeLine: 'Creature — Vampire',
    oracleText: 'Madness {B}',
  },
  { ...creature('Lab Sliver', '{1}', '3'), typeLine: 'Creature — Sliver' },
  { ...creature('Lab Human', '{1}', '2'), typeLine: 'Creature — Human' },
  { ...creature('Lab Ember', '{3}{R}{R}', '4'), typeLine: 'Creature — Elemental' },
  { ...creature('Lab Ambusher', '{1}', '2'), oracleText: 'Flash' },
  {
    ...creature('Lab Census', '{1}', '2'),
    oracleText:
      'When this creature enters, you gain life equal to the number of creatures your opponents control.',
  },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell(
    'Lab Crypt',
    'Enchantment',
    '{2}',
    'Once during each of your turns, you may cast a creature spell from your graveyard.',
  ),
  spell('Lab Engine', 'Artifact', '{2}'),
  spell('Lab Banner', 'Enchantment', '{2}{W}', 'Creatures you control get +1/+1.'),
  spell('Lab Sprout', 'Sorcery', '{G}', 'You gain 3 life.'),
  spell('Lab Moss', 'Sorcery', '{G}', 'You gain 5 life.'),
  spell('Lab Balm', 'Instant', '{G}', 'You gain 3 life.'),
  spell('Lab Study', 'Sorcery', '{U}', 'Draw a card.'),
  spell('Lab Trade', 'Sorcery', '{U}', 'Draw a card, then discard a card.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Lapse', 'Sorcery', '{U}', "Return target nonland permanent to its owner's hand."),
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

describe('ripple', () => {
  const stone = 'Thrumming Stone';
  it('ripple-same-name — Thrumming Stone: only cards with the spell’s name can be cast', () => {
    const cast = {
      seats: {
        P1: {
          battlefield: [stone, 'Forest'],
          hand: ['Lab Sprout'],
          libraryTop: ['Lab Moss', 'Lab Sprout', 'Island', 'Swamp', 'Lab Sprout'],
        },
      },
    };
    play(stone, {
      ...cast,
      script: [
        p1('/^Cast Lab Sprout/'),
        p1('/^Reveal/'),
        p1('/^Cast Lab Sprout without/'),
        p1('/^Keep the current/'),
        p1('/^Don.t reveal/'),
      ],
      // The fifth card was never revealed.
      expect: [life('P1', 46), inZone('P1', 'library', { has: ['Lab Moss', 'Lab Sprout'] })],
    });
    // The choice among the revealed cards never lists Lab Moss.
    expect(() =>
      play(stone, {
        ...cast,
        script: [p1('/^Cast Lab Sprout/'), p1('/^Reveal/'), p1('/^Cast Lab Moss/')],
        expect: [],
      }),
    ).toThrow(/does not answer.*Cast Lab Moss/s);
  });

  it('ripple-again — Thrumming Stone: a spell cast by ripple ripples too', () => {
    play(stone, {
      seats: {
        P1: {
          battlefield: [stone, 'Forest'],
          hand: ['Lab Sprout'],
          libraryTop: ['Lab Sprout', 'Plains', 'Island', 'Swamp', 'Lab Sprout'],
        },
      },
      script: [
        p1('/^Cast Lab Sprout/'),
        p1('/^Reveal/'),
        p1('/^Cast Lab Sprout without/'),
        p1('/^Keep the current/'),
        p1('/^Reveal/'),
        p1('/^Cast Lab Sprout without/'),
        p1('/^Keep the current/'),
        p1('/^Don.t reveal/'),
      ],
      expect: [life('P1', 49)],
    });
  });

  it('ripple-yours-only — Thrumming Stone: an opponent’s spells have no ripple', () => {
    refused(stone, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [stone] },
        P2: { battlefield: ['Forest'], hand: ['Lab Sprout'], libraryTop: ['Lab Sprout'] },
      },
      script: [p2('/^Cast Lab Sprout/'), p2('/^Reveal/')],
      expect: [],
    });
  });
});

describe('demonstrate', () => {
  const lecturer = 'Silverquill Lecturer';
  const cast = (hand: string) => ({
    seats: { P1: { battlefield: [lecturer, 'Forest'], hand: [hand] } },
  });
  it('demonstrate-declined — Silverquill Lecturer: with no copy for you, no opponent copies it', () => {
    play(lecturer, {
      ...cast('Lab Bear'),
      script: [p1('/^Cast Lab Bear/'), p1('/^Don.t copy/')],
      expect: [onField('Lab Bear'), inZone('P2', 'battlefield', { lacks: ['Lab Bear'] })],
    });
  });

  it('demonstrate-order — Silverquill Lecturer: the opponent’s copy resolves first, then yours', () => {
    play(lecturer, {
      ...cast('Lab Census'),
      script: [p1('/^Cast Lab Census/'), p1('/^Copy/'), p1('/^P2/')],
      // P2 counts the Lecturer alone; both of yours count P2's one.
      expect: [life('P2', 41), life('P1', 42)],
    });
  });

  it('demonstrate-creatures-only — Silverquill Lecturer: a sorcery has no demonstrate', () => {
    refused(lecturer, {
      ...cast('Lab Sprout'),
      script: [p1('/^Cast Lab Sprout/'), p1('/^Copy/')],
      expect: [],
    });
  });
});

describe('casualty', () => {
  const dragon = 'Silverquill, the Disputant';
  const cast = (hand: string, ...others: string[]) => ({
    seats: { P1: { battlefield: [dragon, 'Forest', ...others], hand: [hand] } },
  });
  it('casualty-one-creature — Silverquill, the Disputant: one creature is sacrificed for one copy', () => {
    play(dragon, {
      ...cast('Lab Sprout', 'Lab Bear', 'Lab Bear'),
      script: [p1('/^Cast Lab Sprout.*casualty/'), p1('/^Sacrifice Lab Bear/')],
      expect: [
        life('P1', 46),
        onField('Lab Bear'),
        inZone('P1', 'graveyard', { has: ['Lab Bear'] }),
      ],
    });
  });

  it('casualty-power — Silverquill, the Disputant: a creature with power 0 can’t pay for it', () => {
    refused(dragon, {
      ...cast('Lab Sprout', 'Lab Husk'),
      script: [p1('/^Cast Lab Sprout.*casualty/'), p1('/^Sacrifice Lab Husk/')],
      expect: [],
    });
  });

  it('casualty-optional — Silverquill, the Disputant: without it there’s no copy, and creature spells don’t have it', () => {
    play(dragon, {
      ...cast('Lab Sprout'),
      script: [p1('/^Cast Lab Sprout [^—]*$/')],
      expect: [life('P1', 43), onField(dragon)],
    });
    refused(dragon, {
      ...cast('Lab Bear', 'Lab Bear'),
      script: [p1('/^Cast Lab Bear.*casualty/')],
      expect: [],
    });
  });
});

describe('prowl', () => {
  const raptor = 'Hunting Velociraptor';
  const swing = (attacker: string, script: Play['script']) => ({
    seats: {
      P1: {
        battlefield: [raptor, attacker, ...many('Mountain', 3), 'Swamp'],
        hand: ['Lab Dino', 'Lab Raze'],
      },
    },
    script: [p1('Declare attackers', ['__no_attack__', 'P2']), ...script],
    ...throughCombat,
  });
  it('prowl-type — Hunting Velociraptor: the damage has to come from a creature sharing a type', () => {
    refused(raptor, { ...swing('Lab Bear', [p1('/^Cast Lab Dino/')]), expect: [] });
  });

  it('prowl-creature-gone — Hunting Velociraptor: it still works once the creature that dealt the damage is gone', () => {
    play(raptor, {
      ...swing('Lab Raptor', [p1('/^Cast Lab Raze/', ['Lab Raptor']), p1('/^Cast Lab Dino/')]),
      expect: [onField('Lab Dino'), inZone('P1', 'graveyard', { has: ['Lab Raptor'] })],
    });
  });

  it('prowl-from-the-graveyard — Hunting Velociraptor: with permission to cast from there, the prowl cost can be paid', () => {
    const cast = (...extra: string[]) => ({
      seats: {
        P1: {
          battlefield: [raptor, 'Lab Raptor', ...extra, ...many('Mountain', 3)],
          graveyard: ['Lab Dino'],
        },
      },
      script: [p1('Declare attackers', ['__no_attack__', 'P2']), p1('/^Cast Lab Dino/')],
      ...throughCombat,
    });
    play(raptor, { ...cast('Lab Crypt'), expect: [onField('Lab Dino')] });
    refused(raptor, { ...cast(), expect: [] });
  });

  it('prowl-no-damage — Hunting Velociraptor: before combat damage there’s no prowl cost', () => {
    refused(raptor, {
      seats: { P1: { battlefield: [raptor, ...many('Mountain', 3)], hand: ['Lab Dino'] } },
      script: [p1('/^Cast Lab Dino/')],
      expect: [],
    });
  });
});

describe('madness', () => {
  const gorger = 'Falkenrath Gorger';
  const trade = (card: string) => ({
    seats: {
      P1: {
        battlefield: [gorger, 'Island', ...many('Swamp', 5)],
        hand: ['Lab Trade', card, 'Lab Ruin'],
        libraryTop: ['Plains'],
      },
    },
  });
  it('gorger-gone — Falkenrath Gorger: the card can still be cast after the Gorger leaves', () => {
    play(gorger, {
      ...trade('Lab Vampire'),
      script: [
        p1('/^Cast Lab Trade/'),
        p1('/^Discard Lab Vampire/'),
        p1('/^Cast Lab Ruin/', [gorger]),
        p1('/^Cast Lab Vampire for its madness cost/'),
      ],
      expect: [onField('Lab Vampire'), inZone('P1', 'graveyard', { has: [gorger] })],
    });
  });

  it('gorger-two-costs — Falkenrath Gorger: a Vampire with its own madness lets you pick which to use', () => {
    for (const cost of ['\\{B\\}', '\\{3\\}\\{B\\}'])
      play(gorger, {
        ...trade('Lab Fiend'),
        script: [
          p1('/^Cast Lab Trade/'),
          p1('/^Discard Lab Fiend/'),
          p1(`/^Use madness ${cost}$/`),
          p1(`/^Cast Lab Fiend for its madness cost ${cost}$/`),
        ],
        expect: [onField('Lab Fiend')],
      });
  });

  it('gorger-vampires-you-own — Falkenrath Gorger: other creatures, and opponents’ Vampires, have no madness', () => {
    refused(gorger, {
      ...trade('Lab Bear'),
      script: [
        p1('/^Cast Lab Trade/'),
        p1('/^Discard Lab Bear/'),
        p1('/^Cast Lab Bear for its madness/'),
      ],
      expect: [],
    });
    refused(gorger, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [gorger] },
        P2: {
          battlefield: ['Island', 'Swamp', 'Swamp'],
          hand: ['Lab Trade', 'Lab Vampire'],
          libraryTop: ['Plains'],
        },
      },
      script: [
        p2('/^Cast Lab Trade/'),
        p2('/^Discard Lab Vampire/'),
        p2('/^Cast Lab Vampire for its madness/'),
      ],
      expect: [],
    });
  });
});

describe('slivercycling', () => {
  const homing = 'Homing Sliver';
  it('homing-every-hand — Homing Sliver: an opponent’s Slivers have it too', () => {
    play(homing, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [homing] },
        P2: {
          battlefield: many('Wastes', 3),
          hand: ['Lab Sliver'],
          libraryTop: ['Island', 'Lab Sliver'],
        },
      },
      script: [p2('/^Lab Sliver.*Slivercycling/'), p2('/^Put Lab Sliver/')],
      expect: [
        inZone('P2', 'hand', { has: ['Lab Sliver'] }),
        inZone('P2', 'graveyard', { has: ['Lab Sliver'] }),
      ],
    });
  });

  it('homing-slivers-only — Homing Sliver: a card that isn’t a Sliver can’t be slivercycled, or found', () => {
    const search = {
      seats: {
        P1: {
          battlefield: [homing, ...many('Wastes', 3)],
          hand: ['Lab Bear', 'Lab Sliver'],
          libraryTop: ['Lab Bear'],
        },
      },
      expect: [],
    };
    refused(homing, { ...search, script: [p1('/^Lab Bear.*Slivercycling/')] });
    refused(homing, {
      ...search,
      script: [p1('/^Lab Sliver.*Slivercycling/'), p1('/^Put Lab Bear/')],
    });
  });
});

describe('miracle', () => {
  const draws = (host: string, top: string[], lands: string[], hand: string[] = ['Lab Study']) => ({
    seats: { P1: { battlefield: [host, ...lands], hand, libraryTop: top } },
  });
  it('molecule-man-lands-and-later-draws — Molecule Man: a land has no miracle, nor does the turn’s second card', () => {
    const man = 'Molecule Man';
    refused(man, {
      ...draws(man, ['Forest'], ['Island']),
      script: [p1('/^Cast Lab Study/'), p1('/^Reveal/')],
      expect: [],
    });
    refused(man, {
      ...draws(man, ['Forest', 'Lab Bear'], many('Island', 2), many('Lab Study', 2)),
      script: [p1('/^Cast Lab Study/'), p1('/^Cast Lab Study/'), p1('/^Reveal/')],
      expect: [],
    });
  });

  it('aminatou-reduction — Aminatou, Veil Piercer: {4} takes off only generic mana', () => {
    const aminatou = 'Aminatou, Veil Piercer';
    const script = [
      p1('/^Cast Lab Study/'),
      p1('/^Reveal Lab Banner \\(miracle \\{W\\}\\)/'),
      p1('/^Cast Lab Banner for its miracle/'),
    ];
    play(aminatou, {
      ...draws(aminatou, ['Lab Banner'], ['Island', 'Plains']),
      script,
      expect: [onField('Lab Banner')],
    });
    refused(aminatou, {
      ...draws(aminatou, ['Lab Banner'], ['Island', 'Swamp']),
      script,
      expect: [],
    });
    refused(aminatou, {
      ...draws(aminatou, ['Lab Bear'], ['Island', 'Plains']),
      script: [p1('/^Cast Lab Study/'), p1('/^Reveal/')],
      expect: [],
    });
  });
});

describe('warp', () => {
  const tannuk = 'Tannuk, Steadfast Second';
  const cast = (hand: string) => ({
    seats: { P1: { battlefield: [tannuk, ...many('Mountain', 3)], hand: [hand] } },
    script: [p1(`/^Cast ${hand}.*warp/`)],
  });
  it('tannuk-red-or-artifact — Tannuk, Steadfast Second: red creatures have warp, and others don’t', () => {
    play(tannuk, { ...cast('Lab Ember'), expect: [onField('Lab Ember')] });
    refused(tannuk, { ...cast('Lab Giant'), expect: [] });
  });
});

describe('casts from the graveyard', () => {
  const from = (host: string | Record<string, unknown>, graveyard: string[], rest = {}) => ({
    seats: {
      P1: {
        battlefield: [host as string, ...many('Forest', 4), 'Swamp', 'Island'],
        graveyard,
        ...rest,
      },
    },
  });
  it('serra-paragon-once — Serra Paragon: one land or spell each turn, of mana value 3 or less', () => {
    const serra = 'Serra Paragon';
    refused(serra, {
      ...from(serra, ['Lab Bear', 'Lab Human']),
      script: [p1('/^Cast Lab Bear/'), p1('/^Cast Lab Human/')],
      expect: [],
    });
    refused(serra, {
      ...from(serra, ['Lab Bear', 'Plains']),
      script: [p1('/Plains/'), p1('/^Cast Lab Bear/')],
      expect: [],
    });
    refused(serra, {
      ...from(serra, ['Lab Giant']),
      script: [p1('/^Cast Lab Giant/')],
      expect: [],
    });
    refused(serra, {
      ...from(serra, ['Lab Sprout']),
      script: [p1('/^Cast Lab Sprout/')],
      expect: [],
    });
  });

  it('serra-paragon-your-turn — Serra Paragon: not on an opponent’s turn', () => {
    refused('Serra Paragon', {
      ...theirTurn,
      ...from('Serra Paragon', ['Lab Ambusher']),
      script: [p1('/^Cast Lab Ambusher/')],
      expect: [],
    });
  });

  it('serra-paragon-bounce — Serra Paragon: returned to hand and cast again, it no longer has the ability', () => {
    play('Serra Paragon', {
      ...from('Serra Paragon', ['Lab Bear'], { hand: ['Lab Lapse', 'Lab Raze'] }),
      script: [
        p1('/^Cast Lab Bear/'),
        p1('/^Cast Lab Lapse/', ['Lab Bear']),
        p1('/^Cast Lab Bear/'),
        p1('/^Cast Lab Raze/', ['Lab Bear']),
      ],
      expect: [inZone('P1', 'graveyard', { has: ['Lab Bear'] }), life('P1', 40)],
    });
  });

  it('eighth-doctor-historic — The Eighth Doctor: only historic cards, and even a bounce exiles them', () => {
    const doctor = 'The Eighth Doctor';
    refused(doctor, {
      ...from(doctor, ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/')],
      expect: [],
    });
    refused(doctor, { ...from(doctor, ['Plains']), script: [p1('/Plains/')], expect: [] });
    play(doctor, {
      ...from(doctor, ['Lab Trinket'], { hand: ['Lab Lapse'] }),
      script: [p1('/^Cast Lab Trinket/'), p1('/^Cast Lab Lapse/', ['Lab Trinket'])],
      expect: [
        inZone('P1', 'exile', { has: ['Lab Trinket'] }),
        inZone('P1', 'hand', { lacks: ['Lab Trinket'] }),
      ],
    });
  });

  it('arcade-gannon-limit — Arcade Gannon: artifact and Human spells up to the quest counters, once a turn', () => {
    const name = 'Arcade Gannon';
    const gannon = { card: name, counters: { quest: 1 } };
    play(name, {
      ...from(gannon, ['Lab Human']),
      script: [p1('/^Cast Lab Human/')],
      expect: [onField('Lab Human')],
    });
    for (const card of ['Lab Bear', 'Lab Engine'])
      refused(name, { ...from(gannon, [card]), script: [p1(`/^Cast ${card}/`)], expect: [] });
    refused(name, {
      ...from(gannon, ['Lab Human', 'Lab Trinket']),
      script: [p1('/^Cast Lab Human/'), p1('/^Cast Lab Trinket/')],
      expect: [],
    });
    refused(name, {
      ...from(name, ['Lab Trinket']),
      script: [p1('/^Cast Lab Trinket/')],
      expect: [],
    });
  });
});

describe('a free spell each turn', () => {
  const zaffai = 'Zaffai and the Tempests';
  const cast = (...hand: string[]) => ({
    seats: { P1: { battlefield: [zaffai], hand } },
    script: hand.map((card) => p1(`/^Cast ${card}/`)),
    expect: [],
  });
  it('zaffai-limits — Zaffai and the Tempests: one instant or sorcery, on your own turn', () => {
    refused(zaffai, cast('Lab Sprout', 'Lab Moss'));
    refused(zaffai, cast('Lab Bear'));
    refused(zaffai, { ...theirTurn, ...cast('Lab Balm') });
    play(zaffai, { ...cast('Lab Balm'), expect: [life('P1', 43)] });
  });
});
