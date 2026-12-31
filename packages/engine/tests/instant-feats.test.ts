/**
 * Instants with instructions of their own: taxes counted as they resolve, combat facts, and spells
 * that change hands.
 *
 * - 107.14: paying energy. 601.2f: a cost reduction that reads the chosen targets.
 * - 603.12: reflexive triggered abilities. 608.2h: last known information.
 * - 611.2c: a set of permanents that gains an ability is fixed as the spell resolves.
 * - 701.50: connive. 701.57: discover. 702.51: convoke.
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
    readFileSync(new URL('./fixtures/instant-feats-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Destroy target creature that blocked a legendary creature this turn.',
      'Destroy target creature. Each creature that convoked this spell explores.',
      'This spell costs {1}{U} less to cast if it targets a creature spell.\nCounter target spell.',
      'As an additional cost to cast this spell, sacrifice an artifact that dealt damage this turn.\nDraw a card.',
      'Draw two cards. Then discard a card unless you pay {E}{E}.',
      'Return to your hand all cards in your graveyard that you milled this turn.',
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

/** Each of these creatures attacks P2. */
const attack = (count: number) => p1('Declare attackers', many('P2', count));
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
const studying = { battlefield: ['Swamp'], hand: ['Lab Study'] };

/** Urge to Feed under another name: its pinned printings differ, so the pin store refuses it. */
const urge = pins.find((card) => card.name === 'Urge to Feed') as OracleCard;
support.push(spell('Lab Feast', 'Instant', '{B}{B}', urge.oracleText));

const grown = (card: string) => ({ card, counters: { '+1/+1': 1 } });

describe('taxes and counterspells', () => {
  it('leviathan-counts-after-surveil — Swallowed by Leviathan: the tax counts the surveiled cards', () => {
    const swallow = 'Swallowed by Leviathan';
    const game = (swamps: number) =>
      answered(
        swallow,
        { battlefield: islands(3) },
        { battlefield: many('Swamp', swamps), hand: ['Lab Study'] },
      );
    const cast = [study, p1(`/^Cast ${swallow}/`, ['Lab Study'])];
    const bin = [p1('/graveyard/'), p1('/graveyard/')];
    play(swallow, { ...game(2), script: [...cast, ...bin], expect: [life('P2', 40)] });
    play(swallow, {
      ...game(3),
      script: [...cast, ...bin, p2('/^Pay/')],
      expect: [life('P2', 43)],
    });
  });

  it('repulsive-mutation — Repulsive Mutation: the counters come first, and the spell is optional', () => {
    const mutation = 'Repulsive Mutation';
    const mine = { battlefield: ['Lab Bear', ...many('Forest', 2), ...islands(2)] };
    const cast = p1('/^Cast Repulsive Mutation.*X ?= ?2/', ['Lab Bear']);
    play(mutation, {
      ...answered(mutation, mine, { battlefield: many('Swamp', 5), hand: ['Lab Study'] }),
      script: [study, cast, ...aim('Lab Study'), p2('/^Pay/')],
      expect: [stats('Lab Bear', 4, 4), life('P2', 43)],
    });
    play(mutation, {
      seats: board(mine.battlefield, [mutation]),
      script: [cast],
      expect: [stats('Lab Bear', 4, 4)],
    });
  });

  it('aether-spike — Aether Spike: only the energy paid counts', () => {
    const spike = 'Aether Spike';
    const cast = [study, p1('/^Cast Aether Spike/', ['Lab Study'])];
    const game = answered(
      spike,
      { battlefield: islands(2) },
      { battlefield: many('Swamp', 2), hand: ['Lab Study'] },
    );
    play(spike, {
      ...game,
      script: [...cast, p1('/2/')],
      expect: [life('P2', 40), { energy: { player: 'P1', equals: 0 } }],
    });
    play(spike, {
      ...game,
      script: [...cast, p1('/1/'), p2('/^Pay/')],
      expect: [life('P2', 43), { energy: { player: 'P1', equals: 1 } }],
    });
  });

  it('brush-off — Brush Off: {1}{U} less for an instant or sorcery spell, full price otherwise', () => {
    const cast = p1('/^Cast Brush Off/', ['Lab Bear']);
    const bear = p2('/^Cast Lab Bear/');
    const theirs = { battlefield: ['Swamp'], hand: ['Lab Bear'] };
    play('Brush Off', {
      ...answered('Brush Off', { battlefield: islands(2) }, studying),
      script: [study, p1('/^Cast Brush Off/', ['Lab Study'])],
      expect: [life('P2', 40)],
    });
    refused('Brush Off', {
      ...answered('Brush Off', { battlefield: islands(3) }, theirs),
      script: [bear, cast],
    });
    play('Brush Off', {
      ...answered('Brush Off', { battlefield: islands(4) }, theirs),
      script: [bear, cast],
      expect: [inZone('P2', 'graveyard', { has: ['Lab Bear'] })],
    });
    // The blue mana comes off too: one Island and one Mountain can't make {U}{U}.
    refused('Brush Off', {
      ...answered('Brush Off', { battlefield: ['Mountain', 'Mountain'] }, studying),
      script: [study, p1('/^Cast Brush Off/', ['Lab Study'])],
    });
  });

  it('invert-polarity — Invert Polarity: the winner of the flip controls the permanent too', () => {
    const invert = 'Invert Polarity';
    const outcome = (seed: string, seat: 'P1' | 'P2', zone: 'battlefield' | 'graveyard') =>
      play(invert, {
        ...answered(
          invert,
          { battlefield: [...islands(2), 'Mountain'] },
          { battlefield: ['Swamp'], hand: ['Lab Bear'] },
        ),
        seed,
        script: [p2('/^Cast Lab Bear/'), p1('/^Cast Invert Polarity/', ['Lab Bear'])],
        expect: [inZone(seat, zone, { has: ['Lab Bear'] })],
      });
    outcome('inv-2', 'P1', 'battlefield');
    outcome('inv-1', 'P2', 'graveyard');
  });
});

describe('cards', () => {
  it('ancient-excavation — Ancient Excavation: an empty hand draws and discards nothing', () => {
    const dig = 'Ancient Excavation';
    const mana = [...islands(2), ...many('Swamp', 2)];
    play(dig, {
      seats: board(mana, [dig, 'Lab Bear', 'Lab Brute']),
      script: [p1(`/^Cast ${dig}/`), p1('/^Discard Lab Bear/'), p1('/^Discard Lab Brute/')],
      expect: [inZone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Brute'] })],
    });
    play(dig, {
      seats: board(mana, [dig]),
      script: [p1(`/^Cast ${dig}/`)],
      expect: [{ event: { type: 'draw', payload: 'P1', count: 0 } }],
    });
  });

  it('commanders-insight — Commander’s Insight: only X cards without a commander cast', () => {
    const insight = "Commander's Insight";
    play(insight, {
      seats: board(islands(5), [insight]),
      script: [p1("/^Cast Commander's Insight.*X ?= ?2/", ['P1'])],
      expect: [{ event: { type: 'draw', payload: 'P1', count: 2 } }],
    });
    play(insight, {
      commanders: { P1: ['Lab Chief'] },
      seats: board([...islands(4), 'Swamp', 'Swamp'], [insight]),
      script: [
        p1('/^Cast Lab Chief/'),
        // P2 has cast no commander.
        p1("/^Cast Commander's Insight.*X ?= ?1/", ['P2']),
      ],
      expect: [{ event: { type: 'draw', payload: 'P2', count: 1 } }],
    });
  });

  it('shadow-of-the-grave — Shadow of the Grave: only cards discarded this turn', () => {
    const shadow = 'Shadow of the Grave';
    play(shadow, {
      seats: board(['Island', 'Swamp', 'Swamp'], [shadow, 'Lab Lesson', 'Lab Bear'], {
        graveyard: ['Lab Brute'],
      }),
      script: [
        p1('/^Cast Lab Lesson/'),
        p1('/^Discard Lab Bear/'),
        p1('/^Cast Shadow of the Grave/'),
      ],
      expect: [inZone('P1', 'hand', { has: ['Lab Bear'], lacks: ['Lab Brute', 'Lab Lesson'] })],
    });
  });

  it('rush-of-inspiration — Rush of Inspiration: no energy, or no wish to pay it, costs a card', () => {
    const rush = 'Rush of Inspiration // Crackling Falls';
    const discards = (count: number) => ({ event: { type: 'discard', count } });
    const cast = p1('/^Cast Rush of Inspiration/');
    play(rush, {
      seats: board(islands(3), [rush]),
      script: [cast],
      expect: [discards(1)],
    });
    play(rush, {
      seats: board(islands(3), [rush], { energy: 2 }),
      script: [cast, p1("/^(?:Don't|Do not|Decline)/")],
      expect: [discards(1), { energy: { player: 'P1', equals: 2 } }],
    });
    play(rush, {
      seats: board(islands(3), [rush], { energy: 2 }),
      script: [cast, p1('/^Pay/')],
      expect: [discards(0), { energy: { player: 'P1', equals: 0 } }],
    });
  });

  it('isildurs-fateful-strike — Isildur’s Fateful Strike: a hand of four or fewer is left alone', () => {
    const strike = "Isildur's Fateful Strike";
    const game = (cards: number) => ({
      ...board(['Lab Chief', ...many('Swamp', 4)], [strike]),
      P2: { battlefield: ['Lab Brute'], hand: ['Lab Titan', ...many('Island', cards - 1)] },
    });
    const cast = p1(`/^Cast ${strike}/`, ['Lab Brute']);
    play(strike, {
      seats: game(6),
      script: [cast, p2('/^Exile Lab Titan/'), p2('/^Exile Island/')],
      expect: [inZone('P2', 'exile', { has: ['Lab Titan', 'Island'] })],
    });
    play(strike, {
      seats: game(4),
      script: [cast],
      expect: [
        inZone('P2', 'graveyard', { has: ['Lab Brute'] }),
        inZone('P2', 'hand', { has: ['Lab Titan'] }),
      ],
    });
  });
});

describe('creatures', () => {
  it('mutational-advantage — Mutational Advantage: a permanent without counters gets nothing', () => {
    const advantage = 'Mutational Advantage';
    const field = [grown('Lab Bear'), 'Lab Brute', 'Forest', 'Forest', 'Island', 'Mountain'];
    play(advantage, {
      seats: board([...field, 'Forest'], [advantage, 'Lab Growth', 'Lab Inferno']),
      script: [
        p1(`/^Cast ${advantage}/`),
        p1('/^Proliferate Lab Bear/'),
        // A counter that arrives later doesn't bring the shield with it.
        p1('/^Cast Lab Growth/', ['Lab Brute']),
        p1('/^Cast Lab Inferno/', ['Lab Brute']),
      ],
      expect: [
        stats('Lab Bear', 4, 4),
        { keywords: { card: 'Lab Bear', has: ['hexproof', 'indestructible'] } },
        inZone('P1', 'graveyard', { has: ['Lab Brute'] }),
      ],
    });
  });

  it('dead-before-sunrise — Dead Before Sunrise: outlaws only', () => {
    const sunrise = 'Dead Before Sunrise';
    const seats = {
      ...board(['Lab Rogue', 'Lab Bear', ...many('Mountain', 4)], [sunrise]),
      P2: { battlefield: ['Lab Runner'] },
    };
    play(sunrise, {
      seats,
      script: [p1(`/^Cast ${sunrise}/`), p1('/Lab Rogue/', ['Lab Runner'])],
      expect: [
        inZone('P2', 'graveyard', { has: ['Lab Runner'] }),
        stats('Lab Rogue', 3, 2),
        stats('Lab Bear', 2, 2),
      ],
    });
    refused(sunrise, {
      seats,
      script: [p1(`/^Cast ${sunrise}/`), p1('/Lab Bear/', ['Lab Runner'])],
    });
  });

  it('chance-for-glory — Chance for Glory: the extra turn is the last one', () => {
    const chance = 'Chance for Glory';
    play(chance, {
      seats: board(['Lab Bear', 'Mountain', 'Mountain', 'Plains'], [chance]),
      script: [
        p1(`/^Cast ${chance}/`),
        p1('Declare attackers', ['__no_attack__']),
        p1('Declare attackers', ['__no_attack__']),
      ],
      continue: {
        throughCombat: true,
        toPostcombatMain: true,
        toEndStep: true,
        throughNextTurn: true,
      },
      end: 'gameOver',
      expect: [{ event: { type: 'loseGame', payload: 'P1' } }],
    });
  });

  it('lethal-scheme — Lethal Scheme: paid with mana alone, nothing connives', () => {
    const scheme = 'Lethal Scheme';
    const target = { P2: { battlefield: ['Lab Brute'] } };
    const cast = p1(`/^Cast ${scheme}/`, ['Lab Brute']);
    play(scheme, {
      seats: { ...board(['Lab Bear', 'Lab Bear', 'Swamp', 'Swamp'], [scheme]), ...target },
      script: [cast],
      expect: [{ event: { type: 'draw', payload: 'P1', count: 2 } }],
    });
    play(scheme, {
      seats: { ...board(many('Swamp', 4), [scheme]), ...target },
      script: [cast],
      expect: [
        inZone('P2', 'graveyard', { has: ['Lab Brute'] }),
        { event: { type: 'draw', payload: 'P1', count: 0 } },
      ],
    });
  });

  it('zoyowas-justice — Zoyowa’s Justice: never a permanent with mana value 0', () => {
    const justice = "Zoyowa's Justice";
    const cast = (target: string) => p1(`/^Cast ${justice}/`, [target]);
    play(justice, {
      seats: { ...board(many('Mountain', 2), [justice]), P2: { battlefield: ['Lab Trinket'] } },
      script: [cast('Lab Trinket'), p2('/hand/')],
      expect: [inZone('P2', 'hand', { has: ['Lab Trinket'] })],
    });
    refused(justice, {
      seats: { ...board(many('Mountain', 2), [justice]), P2: { battlefield: ['Island'] } },
      script: [cast('Island')],
    });
  });

  it('zimones-hypothesis — Zimone’s Hypothesis: without the counter, odd leaves the evens alone', () => {
    const hypothesis = "Zimone's Hypothesis";
    play(hypothesis, {
      seats: {
        ...board(['Lab Bear', ...islands(5)], [hypothesis]),
        P2: { battlefield: ['Lab Runner', 'Lab Brute'] },
      },
      script: [p1(`/^Cast ${hypothesis}/`), p1("/^Don't put/"), p1('/^Odd/')],
      expect: [
        onField('Lab Bear'),
        inZone('P2', 'hand', { has: ['Lab Runner'], lacks: ['Lab Brute'] }),
      ],
    });
  });

  it('yunas-whistle — Yuna’s Whistle: the counters follow the mana value of the card', () => {
    const whistle = "Yuna's Whistle";
    play(whistle, {
      seats: board(['Lab Bear', ...many('Forest', 3)], [whistle], {
        libraryTop: ['Island', 'Lab Titan'],
      }),
      script: [p1(`/^Cast ${whistle}/`)],
      expect: [counters('Lab Bear', '+1/+1', 6), inZone('P1', 'hand', { has: ['Lab Titan'] })],
    });
  });

  it('ride-down — Ride Down: only the creature it blocked tramples', () => {
    const ride = 'Ride Down';
    play(ride, {
      seats: {
        ...board(['Lab Brute', 'Lab Bear', 'Mountain', 'Plains'], [ride]),
        P2: { battlefield: ['Lab Wall'] },
      },
      script: [
        attack(2),
        p2('Declare blockers', ['Lab Brute']),
        p1(`/^Cast ${ride}/`, ['Lab Wall']),
      ],
      ...throughCombat,
      expect: [
        life('P2', 34),
        { keywords: { card: 'Lab Brute', has: ['trample'] } },
        { keywords: { card: 'Lab Bear', lacks: ['trample'] } },
      ],
    });
  });

  it('you-cannot-pass — You Cannot Pass!: nothing that met only ordinary creatures', () => {
    const pass = 'You Cannot Pass!';
    const game = (attacker: string) => ({
      seats: {
        ...board([attacker, 'Plains'], [pass]),
        P2: { battlefield: ['Lab Wall'] },
      } as Play['seats'],
      script: [
        attack(1),
        p2('Declare blockers', [attacker]),
        p1('/^Cast You Cannot Pass!/', ['Lab Wall']),
      ],
      ...throughCombat,
    });
    play(pass, {
      ...game('Lab Chief'),
      expect: [inZone('P2', 'graveyard', { has: ['Lab Wall'] })],
    });
    refused(pass, game('Lab Bear'));
  });

  it('treacherous-greed — Treacherous Greed: a creature that dealt no damage can’t pay', () => {
    const greed = 'Treacherous Greed';
    const mana = ['Plains', 'Swamp', 'Swamp'];
    const cast = p1(`/^Cast ${greed}/`);
    refused(greed, { seats: board(['Lab Bear', ...mana], [greed]), script: [cast] });
    play(greed, {
      seats: board(['Lab Bear', ...mana], [greed]),
      script: [attack(1), cast],
      ...throughCombat,
      expect: [life('P1', 43), life('P2', 35), inZone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
  });

  it('urge-to-feed — Urge to Feed: a tapped Vampire stays hungry', () => {
    const seats = {
      ...board(
        ['Lab Vampire', { card: 'Lab Vampire', tapped: true }, 'Swamp', 'Swamp'],
        ['Lab Feast'],
      ),
      P2: { battlefield: ['Lab Brute'] },
    } as Play['seats'];
    play('Lab Feast', {
      seats,
      script: [p1('/^Cast Lab Feast/', ['Lab Brute']), p1('/Lab Vampire/')],
      expect: [
        { stats: { card: 'Lab Brute', power: 1, toughness: 1, player: 'P2' } },
        { event: { type: 'counters', count: 1 } },
      ],
    });
  });

  it('back-for-more — Back for More: the fight is optional', () => {
    const back = 'Back for More';
    const seats = {
      ...board([...many('Swamp', 3), ...many('Forest', 3)], [back], { graveyard: ['Lab Brute'] }),
      P2: { battlefield: ['Lab Runner'] },
    };
    const cast = p1(`/^Cast ${back}/`, ['Lab Brute']);
    play(back, {
      seats,
      script: [cast, ...aim('Lab Runner')],
      expect: [onField('Lab Brute'), inZone('P2', 'graveyard', { has: ['Lab Runner'] })],
    });
    play(back, {
      seats,
      script: [cast, enough],
      expect: [onField('Lab Brute'), inZone('P2', 'battlefield', { has: ['Lab Runner'] })],
    });
  });

  it('battlefield-improvisation — Battlefield Improvisation: no Equipment outside combat', () => {
    const improvise = 'Battlefield Improvisation';
    play(improvise, {
      seats: board(['Lab Bear', 'Lab Blade', 'Plains', 'Plains'], [improvise]),
      script: [p1(`/^Cast ${improvise}/`, ['Lab Bear'])],
      expect: [stats('Lab Bear', 4, 4)],
    });
  });
});
