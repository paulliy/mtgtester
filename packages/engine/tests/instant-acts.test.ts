/**
 * Instants that act on what they just did: counters moved or added, cards exiled for their owner,
 * and spells whose mana comes back later.
 *
 * - 107.3: X. 122: counters. 601.2b: optional additional costs, and what they copy (707.10).
 * - 603.7: delayed triggered abilities. 603.12: reflexive triggered abilities.
 * - 611.2c: a set of permanents that gains an ability is fixed as the spell resolves.
 * - 701.22: clash. 701.34: proliferate. 701.50: connive. 702.26: phasing.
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
    readFileSync(new URL('./fixtures/instant-acts-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Move any number of +1/+1 counters from target creature onto another target creature.',
      'Target creature gets -X/-X until end of turn. That creature gets an additional -3/-3 until end of turn if you control a Faerie.',
      'Exile target nonland permanent. For as long as that card remains exiled, you may cast it without paying its mana cost.',
      'Counter target activated ability. Activated abilities of that permanent cost {2} more to activate this turn.',
      'Search your library for three artifact cards and reveal them. Choose one of them at random and put that card into your hand. Shuffle the rest into your library.',
      'Proliferate, then choose any number of permanents your opponents control. Those permanents phase out.',
    ])
      expect(
        interpretCard(
          oracle({ name: 'Near Miss', typeLine: 'Instant', manaCost: '{2}{U}', oracleText: text }),
        ).modeled,
        text,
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
  { ...creature('Lab Runner', '{1}', '3'), oracleText: 'Haste' },
  { ...creature('Lab Druid', '{1}', '1'), oracleText: '{T}: Add {C}.' },
  { ...creature('Lab Chief', '{2}', '3'), typeLine: 'Legendary Creature \u2014 Bear' },
  { ...creature('Lab Titan', '{6}', '6') },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Banner', 'Enchantment', '{1}', 'Creatures you control have trample.'),
  spell('Lab Ration', 'Artifact \u2014 Food', '{1}'),
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Sip', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Blue Sip', 'Instant', '{U}', 'You gain 3 life.'),
  spell('Lab Red Study', 'Sorcery', '{R}', 'You gain 3 life.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Drain', 'Instant', '{B}', 'Target player loses 5 life.'),
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to any target.'),
  spell('Lab Zap', 'Instant', '{1}', 'Lab Zap deals 1 damage to any target.'),
  spell('Lab Fog', 'Instant', '{1}', 'Target creature gets +1/+1 until end of turn.'),
  spell('Lab Negation', 'Instant', '{U}', 'Counter target spell.'),
  spell('Lab Refusal', 'Instant', '{R}', 'Counter target spell.'),
  spell('Lab Venom', 'Sorcery', '{1}', 'Each player gets three poison counters.'),
  spell('Lab Gift', 'Sorcery', '{1}', 'Target player draws two cards.'),
  spell('Lab Sage', 'Artifact', '{1}', '{T}: Draw a card.'),
  { ...creature('Lab Wall', '{3}', '6'), power: '1' },
  { ...creature('Lab Vampire', '{1}{B}', '2'), typeLine: 'Creature \u2014 Vampire' },
  { ...creature('Lab Rogue', '{1}', '2'), typeLine: 'Creature \u2014 Rogue' },
  { ...creature('Lab Drake', '{1}', '2'), oracleText: 'Flying' },
  spell(
    'Lab Blade',
    'Artifact \u2014 Equipment',
    '{1}',
    'Equipped creature gets +1/+1.\nEquip {3}',
  ),
  spell('Lab Inferno', 'Sorcery', '{R}', 'Lab Inferno deals 5 damage to target creature.'),
  spell('Lab Growth', 'Sorcery', '{G}', 'Put a +1/+1 counter on target creature.'),
  {
    ...creature('Lab Sprite', '{1}', '1'),
    typeLine: 'Creature \u2014 Faerie',
    oracleText: 'Flying',
  },
  { ...creature('Lab Dwarf', '{1}', '2'), typeLine: 'Creature \u2014 Dwarf' },
  {
    ...creature('Lab Wagon', '{2}', '4'),
    typeLine: 'Artifact \u2014 Vehicle',
    oracleText: 'Crew 2',
  },
  spell('Lab Torch', 'Artifact', '{R}'),
  spell('Lab Font', 'Artifact', '{1}', '{1}: You gain 1 life.'),
  spell('Lab Insight', 'Sorcery', '{1}', 'Draw a card.'),
  spell('Lab Lesson', 'Sorcery', '{U}', 'Draw a card, then discard a card.'),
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
const counters = (card: string, counter: string, equals: number) => ({
  counters: { card, counter, equals },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];

const aim = (...targets: string[]) => targets.map((target) => p1(`/^Target ${target}/`));
const enough = p1('/^Choose no more targets/');
/** P1 answers a spell cast on P2's own turn. */
const answered = (
  card: string,
  mine: { battlefield: unknown[]; hand?: string[]; graveyard?: string[] },
  theirs: { battlefield: unknown[]; hand: string[] },
) => ({
  ...theirTurn,
  seats: {
    P1: { ...mine, hand: [card, ...(mine.hand ?? [])] },
    P2: theirs,
  } as Play['seats'],
});
const study = p2('/^Cast Lab Study/');
const islands = (count: number) => many('Island', count);

const grown = (card: string) => ({ card, counters: { '+1/+1': 1 } });
const swamps = (count: number) => many('Swamp', count);
/** Runs to P1's next first main phase (turn 8). */
const nextFirstMain = { continue: { throughPrecombatMains: 3 }, end: { turn: 8 } } as const;
const toEndStep = { continue: { toEndStep: true } } as const;
const manaBack = (card: string, count: number) => ({
  event: { type: 'manaAdded', payload: card, count },
});

describe('creatures', () => {
  it('bioshift — Bioshift: only +1/+1 counters, and only between one player’s creatures', () => {
    const shift = 'Bioshift';
    const giver = { card: 'Lab Bear', counters: { '+1/+1': 2, stun: 1 } };
    play(shift, {
      seats: board([giver, 'Lab Brute', 'Island'], [shift]),
      script: [p1('/^Cast Bioshift/', ['Lab Bear', 'Lab Brute']), p1('/^Move 2/')],
      expect: [
        stats('Lab Bear', 2, 2),
        counters('Lab Bear', 'stun', 1),
        stats('Lab Brute', 6, 6),
        counters('Lab Brute', 'stun', 0),
      ],
    });
    refused(shift, {
      seats: { ...board([giver, 'Island'], [shift]), P2: { battlefield: ['Lab Brute'] } },
      script: [p1('/^Cast Bioshift/', ['Lab Bear', 'Lab Brute'])],
    });
  });

  it('faerie-fencing — Faerie Fencing: the Faerie counts as you cast, not as it resolves', () => {
    const fencing = 'Faerie Fencing';
    const theirs = { battlefield: ['Lab Brute', 'Swamp'], hand: ['Lab Ruin'] };
    const cast = p1('/^Cast Faerie Fencing.*X ?= ?1/', ['Lab Brute']);
    const died = inZone('P2', 'graveyard', { has: ['Lab Brute'] });
    play(fencing, {
      seats: { ...board(['Lab Sprite', ...swamps(2)], [fencing]), P2: theirs },
      script: [cast, p2('/^Cast Lab Ruin/', ['Lab Sprite'])],
      expect: [inZone('P1', 'graveyard', { has: ['Lab Sprite'] }), died],
    });
    play(fencing, {
      seats: { ...board(['Lab Bear', ...swamps(2)], [fencing]), P2: theirs },
      script: [cast],
      expect: [stats('Lab Brute', 3, 3)],
    });
  });

  it('fiery-annihilation — Fiery Annihilation: only an Equipment on that creature, and no Equipment is fine', () => {
    const fire = 'Fiery Annihilation';
    const mine = board(many('Mountain', 3), [fire]);
    const blade = { card: 'Lab Blade', attachedTo: { card: 'Lab Bear', player: 'P2' } };
    play(fire, {
      seats: { ...mine, P2: { battlefield: ['Lab Bear', 'Lab Brute', blade] } } as Play['seats'],
      script: [p1('/^Cast Fiery Annihilation/', ['Lab Brute'])],
      expect: [
        inZone('P2', 'exile', { has: ['Lab Brute'], lacks: ['Lab Blade'] }),
        stats('Lab Bear', 3, 3),
      ],
    });
    play(fire, {
      seats: { ...mine, P2: { battlefield: ['Lab Titan'] } },
      script: [p1('/^Cast Fiery Annihilation/', ['Lab Titan'])],
      expect: [stats('Lab Titan', 6, 6)],
    });
  });

  it('earthshape — Earthshape: the land’s power is the limit, and you gain hexproof', () => {
    const shape = 'Earthshape';
    const lands = ['Forest', ...many('Plains', 3)];
    play(shape, {
      seats: {
        ...board(['Lab Runner', 'Lab Brute', ...lands], [shape]),
        P2: { battlefield: ['Swamp', 'Swamp', 'Lab Bear'], hand: ['Lab Drain'] },
      },
      script: [p1('/^Cast Earthshape/', ['Forest'])],
      expect: [
        stats('Forest', 3, 3),
        { keywords: { card: 'Lab Runner', has: ['hexproof', 'indestructible'] } },
        { keywords: { card: 'Lab Brute', lacks: ['hexproof', 'indestructible'] } },
        { keywords: { card: 'Lab Bear', lacks: ['hexproof'] } },
      ],
    });
    const gift = (mine: string[]) => ({
      ...answered(
        shape,
        { battlefield: lands },
        { battlefield: swamps(2), hand: ['Lab Study', 'Lab Gift'] },
      ),
      script: [
        study,
        ...mine.map((land) => p1('/^Cast Earthshape/', [land])),
        p2('/^Cast Lab Gift/', ['P1']),
      ],
    });
    play(shape, gift([]));
    refused(shape, gift(['Forest']));
  });

  it('armed-and-armored — Armed and Armored: without a Dwarf, the Vehicles still wake up', () => {
    const armed = 'Armed and Armored';
    const cast = p1('/^Cast Armed and Armored/');
    play(armed, {
      seats: board(['Lab Bear', 'Lab Wagon', 'Lab Blade', ...many('Plains', 2)], [armed]),
      script: [cast],
      expect: [stats('Lab Bear', 2, 2), stats('Lab Wagon', 4, 4)],
    });
    play(armed, {
      seats: board(['Lab Dwarf', 'Lab Blade', ...many('Plains', 2)], [armed]),
      script: [cast, p1('/Lab Blade/')],
      expect: [stats('Lab Dwarf', 3, 3)],
    });
  });

  it('shellshock — Shellshock: a Mutagen for each creature damaged, and never your own creature', () => {
    const shock = 'Shellshock';
    const cast = p1('/^Cast Shellshock.*X ?= ?1/');
    const tokens = (count: number) => ({
      event: { type: 'tokenCreated', payload: 'Mutagen', count },
    });
    play(shock, {
      seats: {
        ...board(['Lab Bear', ...many('Mountain', 2)], [shock]),
        P2: { battlefield: ['Lab Brute'] },
      },
      script: [cast, ...aim('Lab Brute')],
      expect: [tokens(1), stats('Lab Bear', 2, 2)],
    });
    play(shock, {
      seats: board(['Lab Bear', ...many('Mountain', 2)], [shock]),
      script: [cast],
      expect: [tokens(0)],
    });
  });
});

describe('blink, phasing and exile', () => {
  it('release-to-the-wind — Release to the Wind: the owner casts it, free, and only that player', () => {
    const release = 'Release to the Wind';
    const cast = p1(`/^Cast ${release}/`, ['Lab Bear']);
    const game = {
      ...theirTurn,
      seats: {
        P1: { battlefield: islands(3), hand: [release] },
        P2: { battlefield: ['Lab Bear', 'Swamp'], hand: ['Lab Study'] },
      } as Play['seats'],
    };
    play(release, {
      ...game,
      script: [study, cast, p2('/^Cast Lab Bear/')],
      expect: [inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
    refused(release, { ...game, script: [study, cast, p1('/^Cast Lab Bear/')] });
  });

  it('soul-partition — Soul Partition: no tax on your own card', () => {
    const partition = 'Soul Partition';
    const cast = p1(`/^Cast ${partition}/`, ['Lab Trinket']);
    play(partition, {
      seats: board(['Lab Trinket', ...many('Plains', 3)], [partition]),
      script: [cast, p1('/^Cast Lab Trinket/')],
      expect: [onField('Lab Trinket')],
    });
    refused(partition, {
      ...answered(
        partition,
        { battlefield: many('Plains', 2) },
        { battlefield: ['Lab Trinket', ...swamps(3)], hand: ['Lab Study'] },
      ),
      script: [study, cast, p2('/^Cast Lab Trinket/')],
    });
  });

  it('semesters-end — Semester’s End: each comes back once, with one counter', () => {
    const semester = "Semester's End";
    const seats = board(['Lab Bear', 'Lab Brute', ...many('Plains', 4)], [semester]);
    const cast = p1("/^Cast Semester's End/");
    play(semester, {
      seats,
      script: [cast, ...aim('Lab Bear'), enough],
      expect: [inZone('P1', 'exile', { has: ['Lab Bear'] }), onField('Lab Brute')],
    });
    play(semester, {
      ...toEndStep,
      seats,
      script: [cast, ...aim('Lab Bear'), enough],
      expect: [stats('Lab Bear', 3, 3), stats('Lab Brute', 4, 4)],
    });
  });

  it('ripples-of-potential — Ripples of Potential: a permanent without a new counter can’t phase out', () => {
    const ripples = 'Ripples of Potential';
    const cast = p1(`/^Cast ${ripples}/`);
    const seats = {
      ...board([grown('Lab Bear'), 'Lab Trinket', ...islands(2)], [ripples]),
      P2: { battlefield: [grown('Lab Brute')] },
    } as Play['seats'];
    play(ripples, {
      seats,
      script: [
        cast,
        p1('/^Proliferate Lab Bear/'),
        p1('/^Proliferate Lab Brute/'),
        p1('/^Phase out no more/'),
      ],
      expect: [stats('Lab Bear', 4, 4), stats('Lab Brute', 6, 6)],
    });
    refused(ripples, {
      seats,
      script: [
        cast,
        p1('/^Do not proliferate Lab Bear/'),
        p1('/^Do not proliferate Lab Brute/'),
        p1('/^Phase out Lab Bear/'),
      ],
    });
  });

  it('change-of-plans — Change of Plans: the creatures may stay', () => {
    const plans = 'Change of Plans';
    play(plans, {
      seats: board(['Lab Bear', ...islands(3)], [plans], { libraryTop: ['Lab Trinket'] }),
      script: [p1(`/^Cast ${plans}.*X ?= ?1/`), p1('/^Phase out no more/')],
      expect: [stats('Lab Bear', 3, 3), inZone('P1', 'graveyard', { has: ['Lab Trinket'] })],
    });
  });

  it('everybody-lives — Everybody Lives!: life can still be gained', () => {
    const lives = 'Everybody Lives!';
    const lands = [...many('Plains', 2), 'Swamp', 'Mountain'];
    play(lives, {
      seats: {
        ...board(lands, [lives, 'Lab Study']),
        P2: { battlefield: ['Lab Bear'] },
      },
      script: [p1('/^Cast Everybody Lives/'), p1('/^Cast Lab Study/')],
      expect: [
        life('P1', 43),
        { keywords: { card: 'Lab Bear', has: ['hexproof', 'indestructible'] } },
      ],
    });
    // P2 has hexproof, so Lab Gift can't be aimed at them.
    refused(lives, {
      seats: board(lands, [lives, 'Lab Gift']),
      script: [p1('/^Cast Everybody Lives/'), p1('/^Cast Lab Gift/', ['P2'])],
    });
  });
});

describe('counterspells', () => {
  it('plasm-capture — Plasm Capture: a spell with mana value 0 gives nothing', () => {
    const capture = 'Plasm Capture';
    const mine = { battlefield: [...islands(2), ...many('Forest', 2)] };
    const cast = (name: string) => [p2(`/^Cast ${name}/`), p1(`/^Cast ${capture}/`, [name])];
    play(capture, {
      ...answered(capture, mine, { battlefield: swamps(2), hand: ['Lab Brute'] }),
      ...nextFirstMain,
      script: [...cast('Lab Brute'), p1('/\\{G\\}/')],
      expect: [manaBack(capture, 1), inZone('P2', 'graveyard', { has: ['Lab Brute'] })],
    });
    support.push(spell('Lab Pebble', 'Artifact', '{0}'));
    play(capture, {
      ...answered(capture, mine, { battlefield: [], hand: ['Lab Pebble'] }),
      ...nextFirstMain,
      script: cast('Lab Pebble'),
      expect: [manaBack(capture, 0), inZone('P2', 'graveyard', { has: ['Lab Pebble'] })],
    });
  });

  it('scattering-stroke — Scattering Stroke: a lost clash gives no mana', () => {
    const stroke = 'Scattering Stroke';
    play(stroke, {
      ...throughCombat,
      seats: {
        ...board([...islands(4), 'Swamp'], [stroke, 'Lab Venom'], { libraryTop: ['Island'] }),
        P2: { libraryTop: ['Lab Titan'] },
      },
      script: [
        p1('/^Cast Lab Venom/'),
        p1(`/^Cast ${stroke}/`, ['Lab Venom']),
        p1('/P2/'),
        p1('/^Keep/'),
        p2('/^Keep/'),
      ],
      expect: [manaBack(stroke, 0), inZone('P1', 'graveyard', { has: ['Lab Venom'] })],
    });
  });

  it('trickbind — Trickbind: split second, and only that permanent goes quiet', () => {
    const bind = 'Trickbind';
    const label = 'Lab Font — {1}: You gain 1 life.';
    const game = (extra: string[]) => ({
      ...theirTurn,
      seats: {
        P1: { battlefield: islands(2), hand: [bind] },
        P2: { battlefield: ['Lab Font', ...swamps(3), ...extra], hand: ['Lab Sip'] },
      } as Play['seats'],
    });
    const start = [p2('/Lab Font/'), p1('/^Cast Trickbind/', [label])];
    play(bind, { ...game([]), script: start, expect: [life('P2', 40)] });
    refused(bind, { ...game([]), script: [...start, p2('/^(?!Cast).*Lab Font/')] });
    // The next turn it works again.
    play(bind, {
      ...game([]),
      continue: { throughPrecombatMains: 1 },
      end: { turn: 6 },
      script: [...start, p2('/^Cast Lab Sip/'), p2('/Lab Font/')],
      expect: [life('P2', 44)],
    });
  });
});

describe('cards', () => {
  it('read-the-runes — Read the Runes: a discard for each card really drawn', () => {
    const runes = 'Read the Runes';
    play(runes, {
      seats: board([...islands(3)], [runes], { libraryTop: ['Lab Bear', 'Lab Brute'] }),
      script: [
        p1(`/^Cast ${runes}.*X ?= ?2/`),
        p1('/^Don/'),
        p1('/^Discard Lab Bear/'),
        p1('/^Don/'),
      ],
      expect: [
        inZone('P1', 'hand', { lacks: ['Lab Bear', 'Lab Brute'] }),
        inZone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Brute'] }),
      ],
    });
  });

  it('siphon-insight — Siphon Insight: the other card goes to the bottom of their library', () => {
    const insight = 'Siphon Insight';
    const seats = {
      ...board(['Island', ...swamps(2)], [insight]),
      P2: { libraryTop: ['Lab Bear', 'Lab Torch'] },
    };
    const start = [p1(`/^Cast ${insight}/`, ['P2']), p1('/Lab Torch/')];
    play(insight, {
      seats,
      script: [...start, p1('/^Cast Lab Torch/')],
      expect: [onField('Lab Torch'), inZone('P2', 'library', { has: ['Lab Bear'] })],
    });
    refused(insight, { seats, script: [...start, p1('/^Cast Lab Bear/')] });
    // "Any color" isn't "any type": {C} still needs colorless mana.
    support.push(creature('Lab Prism', '{C}', '1'));
    const prism = (land: string): Play => ({
      seats: {
        ...board(['Island', 'Swamp', land], [insight]),
        P2: { libraryTop: ['Lab Prism', 'Lab Bear'] },
      } as Play['seats'],
      script: [p1(`/^Cast ${insight}/`, ['P2']), p1('/Lab Prism/'), p1('/^Cast Lab Prism/')],
    });
    refused(insight, prism('Swamp'));
    play(insight, { ...prism('Wastes'), expect: [onField('Lab Prism')] });
  });

  it('tainted-pact — Tainted Pact: a second card with the same name ends it with nothing', () => {
    const pact = 'Tainted Pact';
    const cast = p1(`/^Cast ${pact}/`);
    play(pact, {
      seats: board(swamps(2), [pact], { libraryTop: ['Lab Bear', 'Lab Bear', 'Lab Brute'] }),
      script: [cast, p1('/^Exile another/')],
      expect: [inZone('P1', 'hand', { lacks: ['Lab Bear', 'Lab Brute'] })],
    });
    play(pact, {
      seats: board(swamps(2), [pact], { libraryTop: ['Lab Bear'] }),
      script: [cast, p1('/^Take Lab Bear/')],
      expect: [inZone('P1', 'hand', { has: ['Lab Bear'] })],
    });
  });

  it('lim-duls-vault — Lim-Dûl’s Vault: keeping the first five costs no life', () => {
    const vault = "Lim-Dûl's Vault";
    play(vault, {
      seats: board(['Island', 'Island', 'Swamp'], [vault, 'Lab Insight'], {
        libraryTop: many('Lab Bear', 5),
      }),
      script: [
        p1('/^Cast Lim-D/'),
        p1('/^Keep these/'),
        p1('/^Keep the current top/'),
        p1('/^Cast Lab Insight/'),
      ],
      expect: [life('P1', 40), inZone('P1', 'hand', { has: ['Lab Bear'] })],
    });
  });

  it('plumb-the-forbidden — Plumb the Forbidden: with nothing sacrificed there are no copies', () => {
    const plumb = 'Plumb the Forbidden';
    const seats = board(['Lab Bear', ...swamps(2)], [plumb]);
    const draws = (count: number) => ({ event: { type: 'draw', payload: 'P1', count } });
    play(plumb, {
      seats,
      script: [p1('/^Cast Plumb the Forbidden(?!.*replicate)/')],
      expect: [draws(1), life('P1', 39), onField('Lab Bear')],
    });
    // The copies come from a trigger, so countering the original leaves them alone.
    play(plumb, {
      seats: { ...seats, P2: { battlefield: ['Island'], hand: ['Lab Negation'] } },
      script: [p1('/^Cast Plumb the Forbidden.*replicate 1/'), p2('/^Cast Lab Negation/', [plumb])],
      expect: [draws(1), life('P1', 39)],
    });
    refused(plumb, { seats, script: [p1('/^Cast Plumb the Forbidden.*replicate 2/')] });
  });

  it('signal-the-clans — Signal the Clans: two with the same name find you nothing', () => {
    const signal = 'Signal the Clans';
    const libraryTop = ['Lab Bear', 'Lab Bear', 'Lab Brute'];
    play(signal, {
      seats: board(['Mountain', 'Forest'], [signal], { libraryTop }),
      script: [
        p1(`/^Cast ${signal}/`),
        p1('/^Find Lab Bear/'),
        p1('/^Find Lab Bear/'),
        p1('/^Find Lab Brute/'),
      ],
      expect: [inZone('P1', 'hand', { lacks: ['Lab Bear', 'Lab Brute'] })],
    });
  });
});
