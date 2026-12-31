/**
 * Tokens created instead of others, types changed off the battlefield, and ways to cast a card
 * from a graveyard or exile that last a turn or come from the card that exiled it.
 *
 * - 614.1a, 614.5: "you may instead create" replaces the event once.
 * - 607.2a, 702.72a: champion and linked exile remember which card they exiled.
 * - 611.2c: cards "each … card in your graveyard" affects are fixed as the ability resolves.
 * - 603.12: "when its power becomes 20 this way" is a reflexive trigger.
 * - 701.61a: to forage is to exile three cards from your graveyard or sacrifice a Food.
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
    readFileSync(new URL('./fixtures/tokens-instead-oracle.json', import.meta.url), 'utf8'),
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
      'If an opponent would create one or more tokens, you may instead create that many 2/2 green Cat creature tokens.',
      'The first time you would create one or more tokens each combat, you may instead create that many tokens that are copies of equipped creature.',
      "{T}: Target creature card in an opponent's graveyard gains embalm until end of turn. The embalm cost is equal to its mana cost.",
      'Champion a blimp',
      '{1}: If you control Equipment named Near Miss and Sword of Kaldra, create Kaldra, a legendary 4/4 colorless Avatar creature token. Attach those Equipment to it.',
      'Lands you control and land cards in your hand are basic.',
    ])
      expect(reads(text), text).toBe(false);
    // Nothing it does exiles a card, so no card is "exiled with it".
    expect(
      reads(
        'You may cast Dinosaur creature spells from among cards you own exiled with this creature. If you cast a spell this way, that creature enters with a finality counter on it.',
        'Creature — Human Druid',
      ),
    ).toBe(false);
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
  { ...creature('Lab Elf', '{1}', '1'), typeLine: 'Creature — Elf' },
  { ...creature('Lab Raptor', '{1}{G}', '3'), typeLine: 'Creature — Dinosaur' },
  { ...creature('Lab Zombie', '{1}', '2'), typeLine: 'Creature — Zombie' },
  {
    ...creature('Lab Spark', '{4}{B}', '4'),
    typeLine: 'Creature \u2014 Elemental',
    oracleText: 'When this creature enters, you gain 3 life.\nEvoke {B}',
  },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Banner', 'Enchantment', '{1}', 'Elves you control get +1/+1.'),
  spell(
    'Lab Summons',
    'Artifact',
    '{1}',
    '{T}: You may put an Elf creature card from your hand onto the battlefield.',
  ),
  spell('Lab Engine', 'Artifact', '{4}'),
  spell('Lab Shrine', 'Enchantment', '{4}'),
  spell('Lab Blade', 'Artifact — Equipment', '{4}', 'Equipped creature gets +1/+1.\nEquip {3}'),
  spell('Lab Rally', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.'),
  spell('Lab Muster', 'Instant', '{W}', 'Create a 1/1 white Soldier creature token.'),
  spell('Lab Ration', 'Artifact — Food', '{1}'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to target creature.'),
  spell('Lab Surge', 'Sorcery', '{G}', 'Target creature gets +12/+0 until end of turn.'),
  spell(
    'Lab Harvest',
    'Sorcery',
    '{G}',
    'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.',
  ),
  { name: 'Lab Depths', typeLine: 'Land', oracleText: '{T}: Add {C}.' },
  spell('Lab Echo', 'Instant', '{U}', 'Return target creature to its owner\u2019s hand.'),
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
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step|matches 0 of/);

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
const nextTurn = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true, throughNextTurn: true },
} as const;

describe('tokens created instead', () => {
  const jinnie = "Jinnie Fay, Jetmir's Second";
  const rally = (card: unknown, more: unknown[] = []) =>
    board([card, 'Plains', ...more], ['Lab Rally']);
  it('jinnie-cats-dogs-or-neither — Jinnie Fay: that many Cats, that many Dogs, or the tokens themselves', () => {
    for (const [choice, name] of [
      ['/Cat/', 'Cat'],
      ['/Dog/', 'Dog'],
      ['/Create the tokens as they are|unchanged|Soldier/', 'Soldier'],
    ] as const)
      play(jinnie, {
        seats: rally(jinnie),
        script: [p1('/^Cast Lab Rally/'), p1(choice)],
        expect: [onField(name, name)],
      });
  });

  it('jinnie-one-token — Jinnie Fay: a 2/2 Cat with haste, or a 3/1 Dog with vigilance', () => {
    for (const [name, power, toughness, keyword] of [
      ['Cat', 2, 2, 'haste'],
      ['Dog', 3, 1, 'vigilance'],
    ] as const)
      play(jinnie, {
        seats: board([jinnie, 'Plains'], ['Lab Muster']),
        script: [p1('/^Cast Lab Muster/'), p1(`/${name}/`)],
        expect: [stats(name, power, toughness), { keywords: { card: name, has: [keyword] } }],
      });
  });

  it('jinnie-not-for-opponents — Jinnie Fay: an opponent’s tokens are theirs to create', () => {
    refused(jinnie, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [jinnie] },
        P2: { battlefield: ['Plains'], hand: ['Lab Rally'] },
      },
      script: [p2('/^Cast Lab Rally/'), p2('/Cat/')],
      expect: [],
    });
  });

  it('esix-first-time-only — Esix, Fractal Bloom: copies of another creature, the first time each of your turns', () => {
    const esix = 'Esix, Fractal Bloom';
    play(esix, {
      seats: board([esix, 'Lab Brute', 'Plains', 'Plains'], ['Lab Rally', 'Lab Muster']),
      script: [p1('/^Cast Lab Rally/'), p1('/Lab Brute/'), p1('/^Cast Lab Muster/')],
      expect: [onField(...many('Lab Brute', 3)), onField(...many('Soldier', 1))],
    });
    // On another player's turn the replacement doesn't apply.
    refused(esix, {
      ...theirTurn,
      seats: board([esix, 'Lab Brute', 'Plains'], ['Lab Muster']),
      script: [p1('/^Cast Lab Muster/'), p1('/Lab Brute/')],
      expect: [],
    });
  });

  it('mirrormind-crown-copies-its-host — Mirrormind Crown: only while attached to a creature', () => {
    const crown = 'Mirrormind Crown';
    play(crown, {
      seats: board(['Lab Brute', on(crown, 'Lab Brute'), 'Plains'], ['Lab Rally']),
      script: [p1('/^Cast Lab Rally/'), p1('/Lab Brute/')],
      expect: [onField(...many('Lab Brute', 3))],
    });
    refused(crown, {
      seats: board(['Lab Brute', crown, 'Plains'], ['Lab Rally']),
      script: [p1('/^Cast Lab Rally/'), p1('/Lab Brute/')],
      expect: [],
    });
  });
});

describe('types changed everywhere', () => {
  it('conspiracy-every-zone — Conspiracy: the chosen type replaces the others, on the battlefield and off it', () => {
    // Lab Bear is an Elf and not a Bear, so the Packmaster champions it; the Packmaster is no Warrior.
    play('Conspiracy', {
      seats: board(
        ['Lab Bear', 'Lab Banner', ...many('Swamp', 5), ...many('Forest', 4)],
        ['Conspiracy', "Wren's Run Packmaster"],
      ),
      script: [
        p1('/^Cast Conspiracy/'),
        p1('/^Elf$|Choose Elf|: Elf/'),
        p1("/^Cast Wren's Run Packmaster/"),
        p1('/Exile Lab Bear/'),
      ],
      expect: [inZone('P1', 'exile', { has: ['Lab Bear'] }), stats("Wren's Run Packmaster", 6, 6)],
    });
  });

  it('conspiracy-cards-in-hand — Conspiracy: a creature card in hand is only the chosen type', () => {
    const seats = board([...many('Swamp', 5), 'Lab Summons', 'Plains'], ['Conspiracy', 'Lab Elf']);
    const cast = [p1('/^Cast Conspiracy/'), p1('/^Goblin$|Choose Goblin|: Goblin/')];
    refused('Conspiracy', {
      seats,
      script: [...cast, p1('/^Lab Summons: /'), p1('/Put Lab Elf/')],
      expect: [],
    });
    play('Conspiracy', {
      seats,
      script: [p1('/^Lab Summons: /'), p1('/Put Lab Elf/')],
      expect: [onField('Lab Elf')],
    });
  });

  it('rootpath-purifier-makes-lands-basic — Rootpath Purifier: a nonbasic land card in your library is a basic land to a search', () => {
    const seats = (field: unknown[]) =>
      ({
        P1: {
          battlefield: [...field, 'Forest'],
          hand: ['Lab Harvest'],
          libraryTop: ['Lab Depths'],
        },
      }) as Play['seats'];
    play('Rootpath Purifier', {
      seats: seats(['Rootpath Purifier']),
      script: [p1('/^Cast Lab Harvest/'), p1('/Lab Depths/')],
      expect: [inZone('P1', 'hand', { has: ['Lab Depths'] })],
    });
    refused('Rootpath Purifier', {
      seats: seats(['Lab Bear']),
      script: [p1('/^Cast Lab Harvest/'), p1('/Find nothing/'), p1('/Lab Depths/')],
      expect: [],
    });
  });

  const bello = 'Bello, Bard of the Brambles';
  const ruin = (card: string) => [p1('/^Cast Lab Raze/', [card])];
  it('bello-on-your-turn — Bello, Bard of the Brambles: big artifacts and enchantments are 4/4s that draw', () => {
    play(bello, {
      seats: board([bello, 'Lab Engine', 'Lab Shrine']),
      script: [p1('Declare attackers', ['__no_attack__', 'P2', '__no_attack__'])],
      expect: [
        stats('Lab Engine', 4, 4),
        stats('Lab Shrine', 4, 4),
        { keywords: { card: 'Lab Shrine', has: ['indestructible', 'haste'] } },
        life('P2', 36),
        { event: { type: 'draw', count: 1 } },
      ],
      ...throughCombat,
    });
  });

  it('bello-leaves-these-alone — Bello, Bard of the Brambles: not Equipment, not cheap things, not on another turn', () => {
    for (const card of ['Lab Trinket', 'Lab Blade'])
      refused(bello, {
        seats: board([bello, card, 'Swamp'], ['Lab Raze']),
        script: ruin(card),
        expect: [],
      });
    refused(bello, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [bello, 'Lab Engine'] },
        P2: { battlefield: ['Swamp'], hand: ['Lab Raze'] },
      },
      script: [p2('/^Cast Lab Raze/', ['Lab Engine'])],
      expect: [],
    });
  });
});

describe('Spacecraft and planets', () => {
  it('inspirit-one-or-two-counters — Inspirit, Flagship Vessel: a +1/+1 counter or two charge counters', () => {
    const inspirit = 'Inspirit, Flagship Vessel';
    for (const [choice, counter, n] of [
      ['/\\+1\\/\\+1/', '+1/+1', 1],
      ['/charge/', 'charge', 2],
    ] as const)
      play(inspirit, {
        seats: board([{ card: inspirit, counters: { charge: 1 } }, 'Lab Trinket']),
        script: [p1('/^Target Lab Trinket/'), p1(choice)],
        expect: [counters('Lab Trinket', counter, n)],
        ...throughCombat,
      });
    // Below one charge counter it has no such ability.
    refused(inspirit, {
      seats: board([inspirit, 'Lab Trinket']),
      script: [p1('/^Target Lab Trinket/')],
      expect: [],
      ...throughCombat,
    });
  });

  it('synthesizer-labship-animates — Synthesizer Labship: another artifact is a 2/2 flier until end of turn', () => {
    const ship = 'Synthesizer Labship';
    const spec = {
      seats: board([{ card: ship, counters: { charge: 2 } }, 'Lab Engine']),
      script: [p1('/^Target Lab Engine/'), p1('Declare attackers', ['P2'])],
    };
    play(ship, { ...spec, expect: [life('P2', 38), stats('Lab Engine', 2, 2)], ...throughCombat });
    // It's an artifact creature only until end of turn.
    refused(ship, {
      seats: {
        ...spec.seats,
        P2: { battlefield: ['Swamp'], hand: ['Lab Raze'] },
      },
      script: [...spec.script, p2('/^Cast Lab Raze/', ['Lab Engine'])],
      expect: [],
      ...nextTurn,
    });
  });

  it('adagia-legendary-copy — Adagia, Windswept Bastion: the copy is legendary, the original stays', () => {
    const adagia = 'Adagia, Windswept Bastion';
    play(adagia, {
      seats: board([
        { card: adagia, counters: { charge: 12 } },
        'Lab Trinket',
        ...many('Plains', 4),
      ]),
      script: [p1('/token/', ['Lab Trinket'])],
      expect: [onField(...many('Lab Trinket', 2))],
    });
  });
});

describe('ways to cast or reuse a graveyard card', () => {
  it('cursecloth-embalms — Cursecloth Wrappings: a white Zombie token copy for the card’s mana cost, this turn', () => {
    const wrappings = 'Cursecloth Wrappings';
    const seats = board([wrappings, ...many('Forest', 2)], [], { graveyard: ['Lab Brute'] });
    const embalm = p1('/^Lab Brute \\(graveyard\\)/');
    play(wrappings, {
      seats,
      script: [p1('/^Cursecloth Wrappings: /', ['Lab Brute']), embalm],
      // A 4/4 with the +1/+1 Zombies you control get.
      expect: [stats('Lab Brute', 5, 5), inZone('P1', 'exile', { has: ['Lab Brute'] })],
    });
    refused(wrappings, { seats, script: [embalm], expect: [] });
  });

  it('locker-escape — The Grim Captain’s Locker: each creature card there now escapes for {3}{B} and four other cards', () => {
    const locker = "The Grim Captain's Locker";
    const escape = p1('/^Cast Lab Brute/');
    const seats = (others: number) =>
      board([locker, ...many('Swamp', 4)], [], {
        graveyard: ['Lab Brute', ...many('Lab Trinket', others)],
      });
    play(locker, {
      seats: seats(4),
      script: [
        p1('/^The Grim Captain.s Locker: .*[Ee]scape/'),
        escape,
        ...many('/^Exile Lab Trinket/', 3).map((choice) => p1(choice)),
      ],
      expect: [
        onField('Lab Brute'),
        inZone('P1', 'exile', { has: many('Lab Trinket', 4) }),
        inZone('P1', 'graveyard', { lacks: ['Lab Trinket'] }),
      ],
    });
    refused(locker, {
      seats: seats(3),
      script: [p1('/^The Grim Captain.s Locker: .*[Ee]scape/'), escape],
      expect: [],
    });
    refused(locker, { seats: seats(4), script: [escape], expect: [] });
  });

  it('osteomancer-forages — Osteomancer Adept: three other cards or a Food, and a finality counter', () => {
    const adept = 'Osteomancer Adept';
    const allow = p1('/^Osteomancer Adept: /');
    play(adept, {
      seats: board([adept, ...many('Swamp', 2)], [], {
        graveyard: ['Lab Brute', ...many('Lab Trinket', 3)],
      }),
      script: [
        allow,
        p1('/^Cast Lab Brute.*exile three/'),
        p1('/^Exile Lab Trinket/'),
        p1('/^Exile Lab Trinket/'),
      ],
      expect: [
        counters('Lab Brute', 'finality', 1),
        inZone('P1', 'exile', { has: many('Lab Trinket', 3) }),
      ],
    });
    play(adept, {
      seats: board([adept, 'Lab Ration', ...many('Swamp', 2)], [], { graveyard: ['Lab Brute'] }),
      script: [allow, p1('/^Cast Lab Brute.*sacrifice a Food/')],
      expect: [
        counters('Lab Brute', 'finality', 1),
        inZone('P1', 'graveyard', { has: ['Lab Ration'] }),
      ],
    });
    // Foraging is an additional cost, so it goes with another way to pay (evoke).
    play(adept, {
      seats: board([adept, 'Lab Ration', 'Swamp'], [], { graveyard: ['Lab Spark'] }),
      script: [
        allow,
        p1('/^Cast Lab Spark.*[Ee]voke.*sacrifice a Food/'),
        p1('/^Lab Spark: When this creature enters/'),
      ],
      expect: [
        life('P1', 43),
        inZone('P1', 'graveyard', { has: ['Lab Ration'] }),
        inZone('P1', 'exile', { has: ['Lab Spark'] }),
      ],
    });
    // Neither way to forage, or not a creature spell.
    for (const [card, field, graveyard] of [
      ['Lab Brute', [], many('Lab Trinket', 2)],
      ['Lab Trinket', ['Lab Ration'], []],
    ] as const)
      refused(adept, {
        seats: board([adept, ...field, ...many('Swamp', 2)], [], {
          graveyard: [card, ...graveyard],
        }),
        script: [allow, p1(`/^Cast ${card}/`)],
        expect: [],
      });
  });

  it('paleontologist-casts-what-it-exiled — Intrepid Paleontologist: your own Dinosaur, with a finality counter', () => {
    const digger = 'Intrepid Paleontologist';
    const field = [digger, ...many('Forest', 4)];
    const exile = (card: string) => p1('/^Intrepid Paleontologist: /', [card]);
    play(digger, {
      seats: board(field, [], { graveyard: ['Lab Raptor'] }),
      script: [exile('Lab Raptor'), p1('/^Cast Lab Raptor/')],
      expect: [counters('Lab Raptor', 'finality', 1)],
    });
    refused(digger, {
      seats: board(field, [], { graveyard: ['Lab Bear'] }),
      script: [exile('Lab Bear'), p1('/^Cast Lab Bear/')],
      expect: [],
    });
    refused(digger, {
      seats: { P1: { battlefield: field }, P2: { graveyard: ['Lab Raptor'] } },
      script: [exile('Lab Raptor'), p1('/^Cast Lab Raptor/')],
      expect: [],
    });
    // Without the creature that exiled it, nothing lets it be cast.
    refused(digger, {
      seats: board([...field, 'Swamp'], ['Lab Raze'], { graveyard: ['Lab Raptor'] }),
      script: [exile('Lab Raptor'), p1('/^Cast Lab Raze/', [digger]), p1('/^Cast Lab Raptor/')],
      expect: [],
    });
  });
});

describe('abilities of their own', () => {
  it('packmaster-champions — Wren’s Run Packmaster: another Elf goes to exile and comes back when it leaves', () => {
    const packmaster = "Wren's Run Packmaster";
    const seats = (...more: unknown[]) =>
      board([...many('Forest', 4), 'Swamp', ...more], [packmaster, 'Lab Raze']);
    const cast = p1("/^Cast Wren's Run Packmaster/");
    play(packmaster, {
      seats: seats('Lab Elf'),
      script: [cast, p1('/Exile Lab Elf/')],
      expect: [onField(packmaster), inZone('P1', 'exile', { has: ['Lab Elf'] })],
    });
    play(packmaster, {
      seats: seats('Lab Elf'),
      script: [cast, p1('/Exile Lab Elf/'), p1('/^Cast Lab Raze/', [packmaster])],
      expect: [onField('Lab Elf'), inZone('P1', 'graveyard', { has: [packmaster] })],
    });
    play(packmaster, {
      seats: seats('Lab Elf'),
      script: [cast, p1("/Sacrifice Wren's Run Packmaster/")],
      expect: [onField('Lab Elf'), inZone('P1', 'graveyard', { has: [packmaster] })],
    });
    // A Bear can't be championed, so there is no choice.
    play(packmaster, {
      seats: seats('Lab Bear'),
      script: [cast],
      expect: [onField('Lab Bear'), inZone('P1', 'graveyard', { has: [packmaster] })],
    });
  });

  it('inferno-reaches-twenty — Inferno of the Star Mounts: twenty damage only as its power becomes exactly 20', () => {
    const inferno = 'Inferno of the Star Mounts';
    const seats = (surges: number) =>
      board(
        [{ card: inferno, counters: { '+1/+1': 13 - (surges - 1) * 5 } }, ...many('Mountain', 2)],
        [],
      );
    const pump = p1('/^Inferno of the Star Mounts: /');
    play(inferno, {
      seats: seats(1),
      script: [pump, p1('/^Targets for/', ['P2'])],
      expect: [life('P2', 20), stats(inferno, 20, 19)],
    });
    play(inferno, {
      seats: seats(1),
      script: [pump, p1('/^Targets for/', ['P2']), pump],
      expect: [life('P2', 20), stats(inferno, 21, 19)],
    });
    play(inferno, {
      seats: seats(2),
      script: [pump],
      expect: [life('P2', 40), stats(inferno, 15, 14)],
    });
    // Destroyed in response with 20 power: nothing became 20, whatever it last had.
    refused(inferno, {
      seats: board(
        [{ card: inferno, counters: { '+1/+1': 14 } }, 'Mountain', 'Mountain', 'Swamp'],
        ['Lab Ruin'],
      ),
      script: [pump, p1('/^Cast Lab Ruin/', [inferno]), p1('/^Targets for/', ['P2'])],
      expect: [],
    });
  });

  it('kaldra-assembles — Helm of Kaldra: all three Equipment, and they are attached to the Avatar', () => {
    const helm = 'Helm of Kaldra';
    const pieces = [helm, 'Sword of Kaldra', 'Shield of Kaldra'];
    const call = p1('/^Helm of Kaldra: .*Kaldra/');
    play(helm, {
      seats: board([...pieces, 'Wastes']),
      script: [call],
      expect: [
        // The Sword gives +5/+5, the Helm and the Shield keywords.
        stats('Kaldra', 9, 9),
        {
          keywords: { card: 'Kaldra', has: ['first strike', 'trample', 'haste', 'indestructible'] },
        },
      ],
    });
    play(helm, {
      seats: {
        ...board([helm, 'Sword of Kaldra', 'Wastes']),
        P2: { battlefield: ['Shield of Kaldra'] },
      },
      script: [call],
      expect: [inZone('P1', 'battlefield', { lacks: ['Kaldra'] })],
    });
  });

  it('bloatfly-trades-counters — Bloatfly Swarm: a rad counter for each player for each counter removed', () => {
    const swarm = 'Bloatfly Swarm';
    const seats = (n: number) =>
      board([{ card: swarm, counters: { '+1/+1': n } }, 'Mountain'], ['Lab Blaze']);
    const rad = (count: number) => ({
      event: { type: 'counters', payload: `"counter":"rad","added":${count}`, count: 4 },
    });
    play(swarm, {
      seats: seats(5),
      script: [p1('/^Cast Lab Blaze/', [swarm])],
      expect: [counters(swarm, '+1/+1', 2), rad(3)],
    });
    // All the damage is prevented, but only two counters are there to remove.
    play(swarm, {
      seats: seats(2),
      script: [p1('/^Cast Lab Blaze/', [swarm])],
      expect: [inZone('P1', 'graveyard', { has: [swarm] }), rad(2)],
    });
  });
});
