/**
 * Instants and permanents that strike a bargain: damage sent to one permanent or answered, coin
 * flips, bids, votes and tempting offers.
 *
 * - 614.9: redirected damage. 615.5: a prevention effect with something more to do.
 * - 705: flipping a coin. 706.2: natural results. 701.38: voting.
 * - 303.4: an Aura that returns attached to a creature.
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
    readFileSync(new URL('./fixtures/instant-bargains-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Choose a creature you control. All damage that would be dealt this turn to target player is dealt to the chosen creature instead.',
      'Prevent all damage that would be dealt by creatures this turn. Each opponent loses life equal to the damage prevented this way.',
      'You choose how each player votes this game.',
      "You and target spell's controller bid life. You start the bidding with a bid of 0. In turn order, each player may top the high bid. The bidding ends if the high bid stands. The high bidder loses life equal to the high bid. If you win the bidding, counter that spell.",
      'Choose a source an opponent controls and flip a coin. If you win the flip, the next time that source would deal damage this turn, it deals double that damage instead. If you lose the flip, the next time it would deal damage this turn, prevent that damage.',
      'The next artifact spell you cast this turn can be cast as though it had flash. That creature enters with an additional +1/+1 counter on it.',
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
  spell(
    'Lab Frenzy',
    'Sorcery',
    '{1}',
    'Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase followed by an additional main phase.',
  ),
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
  spell(
    'Lab Quake',
    'Sorcery',
    '{R}',
    'Lab Quake deals 2 damage to each creature without flying and each player.',
  ),
  spell('Lab Flare', 'Sorcery', '{R}', 'Lab Flare deals 1 damage to any target.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{1}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Negation', 'Instant', '{U}', 'Counter target spell.'),
  spell('Lab Rally', 'Sorcery', '{G}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Sage', 'Artifact', '{1}', '{T}: Draw a card.'),
  spell(
    'Lab Mantle',
    'Enchantment \u2014 Aura',
    '{1}',
    'Enchant creature\nEnchanted creature gets +2/+2.',
  ),
  spell(
    'Lab Council',
    'Sorcery',
    '{1}',
    'Will of the council \u2014 Starting with you, each player votes for time or knowledge. If time gets more votes, take an extra turn after this one. If knowledge gets more votes or the vote is tied, draw three cards.',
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
const attackMe = p2('Declare attackers', ['P1']);
const votes = (...picks: string[]) =>
  picks.map((pick, i) => ({ player: `P${i + 1}`, choose: `/${pick}/i` })) as Play['script'];
const wholeTurn = {
  throughCombat: true,
  toPostcombatMain: true,
  toEndStep: true,
  throughNextTurn: true,
} as const;
const throughCombat = { throughCombat: true, toPostcombatMain: true } as const;

describe('damage sent elsewhere', () => {
  it('gideons-sacrifice — Gideon’s Sacrifice: with the chosen creature gone, damage is dealt as usual', () => {
    const sacrifice = "Gideon's Sacrifice";
    const start = [p1("/^Cast Gideon's Sacrifice/"), p1('/^Choose Lab Bear/')];
    play(sacrifice, {
      seats: board(
        ['Lab Bear', 'Lab Cub', 'Plains', 'Swamp', ...mountains(2)],
        [sacrifice, 'Lab Raze', 'Lab Blaze', 'Lab Flare'],
      ),
      script: [
        ...start,
        p1('/^Cast Lab Flare/', ['P2']),
        p1('/^Cast Lab Raze/', ['Lab Bear']),
        p1('/^Cast Lab Blaze/', ['P1']),
      ],
      expect: [life('P1', 37), life('P2', 39)],
    });
    // It covers every permanent you control.
    play(sacrifice, {
      seats: board(['Lab Bear', 'Lab Chief', 'Plains', 'Mountain'], [sacrifice, 'Lab Blaze']),
      script: [...start, p1('/^Cast Lab Blaze/', ['Lab Chief'])],
      expect: [onField('Lab Chief'), dead('P1', 'Lab Bear')],
    });
  });

  it('heroic-sacrifice — Heroic Sacrifice: the counters may go nowhere, and only a death pays off', () => {
    const heroic = 'Heroic Sacrifice';
    const cast = p1(`/^Cast ${heroic}/`, ['Lab Cub']);
    const seats = (hand: string[]) =>
      board(
        [{ card: 'Lab Cub', counters: { '+1/+1': 1 } }, 'Lab Bear', ...plains(2), 'Mountain'],
        [heroic, ...hand],
      );
    play(heroic, {
      seats: seats(['Lab Blaze']),
      script: [cast, p1('/^Cast Lab Blaze/', ['Lab Bear']), p1('/^Choose no more targets/')],
      expect: [
        stats('Lab Bear', 2, 2),
        dead('P1', 'Lab Cub'),
        { event: { type: 'draw', payload: 'P1', count: 1 } },
      ],
    });
    play(heroic, {
      seats: seats(['Lab Flare']),
      script: [cast, p1('/^Cast Lab Flare/', ['P1'])],
      expect: [
        life('P1', 40),
        onField('Lab Cub'),
        { event: { type: 'draw', payload: 'P1', count: 0 } },
      ],
    });
  });

  it('chant-of-vitu-ghazi — Chant of Vitu-Ghazi: a spell’s damage still lands', () => {
    const chant = 'Chant of Vitu-Ghazi';
    play(chant, {
      seats: board([...plains(8), 'Mountain'], [chant, 'Lab Blaze']),
      script: [p1(`/^Cast ${chant}/`), p1('/^Cast Lab Blaze/', ['P1'])],
      expect: [life('P1', 37)],
    });
  });

  it('chant-of-vitu-ghazi-convoke — Chant of Vitu-Ghazi: creatures help cast it', () => {
    const chant = 'Chant of Vitu-Ghazi';
    play(chant, {
      seats: board([...plains(6), 'Lab Bear', 'Lab Cub'], [chant]),
      script: [p1(`/^Cast ${chant}/`)],
      expect: [
        dead('P1', chant),
        { tapped: { card: 'Lab Bear', equals: true } },
        { tapped: { card: 'Lab Cub', equals: true } },
      ],
    });
    refused(chant, {
      seats: board([...plains(6), 'Lab Bear'], [chant]),
      script: [p1(`/^Cast ${chant}/`)],
    });
  });

  it('new-way-forward — New Way Forward: another source, or the same one again, still hurts', () => {
    const forward = 'New Way Forward';
    const cannon = p2('/Lab Cannon deals 2 damage/', ['P1']);
    play(forward, {
      ...theirTurn,
      seats: {
        ...board([...plains(3), 'Island', 'Mountain'], [forward]),
        P2: { battlefield: ['Lab Cannon', ...mountains(3)], hand: ['Lab Blaze'] },
      } as Play['seats'],
      script: [
        cannon,
        p1(`/^Cast ${forward}/`),
        p1('/Lab Cannon/'),
        p2('/^Cast Lab Blaze/', ['P1']),
        cannon,
      ],
      expect: [
        life('P1', 35),
        life('P2', 38),
        { event: { type: 'draw', payload: 'P1', count: 2 } },
      ],
    });
  });

  it('judgment-of-alexander — Judgment of Alexander: only a creature’s damage is answered, and only by commanders', () => {
    const judgment = 'Judgment of Alexander';
    const seats = {
      ...board(['Lab Chief', 'Lab Brute', ...plains(3), 'Mountain'], [judgment, 'Lab Blaze']),
      P2: { battlefield: ['Lab Brute', 'Mountain'], hand: ['Lab Blaze'] },
    } as Play['seats'];
    play(judgment, {
      ...theirTurn,
      commanders: { P1: ['Lab Chief'] },
      continue: throughCombat,
      seats,
      script: [
        p2('/^Cast Lab Blaze/', ['P1']),
        p1(`/^Cast ${judgment}/`),
        attackMe,
        p1('Declare blockers', ['__no_block__', '__no_block__']),
      ],
      // The commander's 3 damage doesn't kill the 4/4, and Lab Brute doesn't help.
      expect: [life('P1', 40), inZone('P2', 'battlefield', { has: ['Lab Brute'] })],
    });
    play(judgment, {
      seats,
      script: [p1(`/^Cast ${judgment}/`), p1('/^Cast Lab Blaze/', ['P1'])],
      expect: [life('P1', 37)],
    });
  });

  it('desperate-gambit — Desperate Gambit: only the next damage is doubled or prevented', () => {
    const gambit = 'Desperate Gambit';
    const cannon = p1('/Lab Cannon deals 2 damage/', ['P2']);
    const spec = (seed: string): Play => ({
      seed,
      seats: board(['Lab Cannon', ...mountains(3)], [gambit]),
      script: [p1(`/^Cast ${gambit}/`), p1('/^Lab Cannon$/'), cannon, cannon],
    });
    play(gambit, { ...spec('Desperate Gambit-1'), expect: [life('P2', 34)] });
    play(gambit, { ...spec('Desperate Gambit-2'), expect: [life('P2', 38)] });
    // A second combat is another time: 8 and then 4.
    play(gambit, {
      seed: 'Desperate Gambit-1',
      continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      end: 'gameOver',
      seats: board(['Lab Brute', ...mountains(3)], [gambit, 'Lab Frenzy']),
      script: [
        p1(`/^Cast ${gambit}/`),
        p1('/^Lab Brute$/'),
        p1('Declare attackers', ['P2']),
        p1('/^Cast Lab Frenzy/'),
        p1('Declare attackers', ['P2']),
      ],
      expect: [life('P2', 28)],
    });
    // Creatures and players are damaged at one time, so one flip covers both.
    play(gambit, {
      seed: 'Desperate Gambit-1',
      seats: board(mountains(3), [gambit, 'Lab Quake']),
      script: [p1('/^Cast Lab Quake/'), p1(`/^Cast ${gambit}/`), p1('/^Lab Quake/')],
      expect: [life('P1', 36), life('P2', 36)],
    });
    play(gambit, {
      seed: 'Desperate Gambit-1',
      seats: board(['Lab Brute', ...mountains(3)], [gambit, 'Lab Quake']),
      script: [p1('/^Cast Lab Quake/'), p1(`/^Cast ${gambit}/`), p1('/^Lab Quake/')],
      expect: [
        life('P1', 36),
        life('P2', 36),
        inZone('P1', 'graveyard', { has: ['Lab Brute', 'Lab Quake'] }),
      ],
    });
  });
});

describe('votes, bids and offers', () => {
  it('sail-into-the-west — Sail into the West: a tie is for new cards, and each player may keep theirs', () => {
    const sail = 'Sail into the West';
    play(sail, {
      seats: board(['Forest', ...many('Island', 3)], [sail, 'Lab Bear'], {
        graveyard: ['Lab Brute'],
      }),
      script: [
        p1(`/^Cast ${sail}/`),
        ...votes('return', 'embark', 'return', 'embark'),
        p1('/^Discard/'),
        p2('/^(Keep|Don|Do not)/'),
        { player: 'P3', choose: '/^(Keep|Don|Do not)/' },
        { player: 'P4', choose: '/^(Keep|Don|Do not)/' },
      ] as Play['script'],
      expect: [
        dead('P1', 'Lab Bear', 'Lab Brute', sail),
        { event: { type: 'draw', payload: 'P1', count: 7 } },
        { event: { type: 'draw', payload: 'P2', count: 0 } },
      ],
    });
  });

  it('tempt-with-mayhem — Tempt with Mayhem: with no takers you still get one copy', () => {
    const tempt = 'Tempt with Mayhem';
    const no = "/^Don't copy/";
    play(tempt, {
      seats: board(mountains(4), [tempt, 'Lab Study']),
      script: [
        p1('/^Cast Lab Study/'),
        p1(`/^Cast ${tempt}/`, ['Lab Study']),
        p2(no),
        { player: 'P3', choose: no },
        { player: 'P4', choose: no },
      ] as Play['script'],
      expect: [life('P1', 46), life('P2', 40)],
    });
  });

  it('mages-contest — Mages’ Contest: the spell’s controller can pay to keep it', () => {
    const contest = "Mages' Contest";
    const start = [p2('/^Cast Lab Study/'), p1("/^Cast Mages' Contest/", ['Lab Study'])];
    const spec = (script: Play['script']): Play => ({
      ...theirTurn,
      seats: {
        ...board(mountains(3), [contest]),
        P2: { hand: ['Lab Study'], battlefield: ['Island'] },
      } as Play['seats'],
      script: [...start, ...script],
    });
    play(contest, {
      ...spec([p2('/^Bid 2 life/'), p1('/^Let the bid/')]),
      expect: [life('P1', 40), life('P2', 41)],
    });
    // A bid may be more life than its player has.
    refused(contest, spec([p2('/^Bid 42 life/')]));
    play(contest, {
      ...spec([p2('/^Bid 41 life/'), p1('/^Let the bid/')]),
      expect: [{ event: { type: 'playerEliminated', payload: 'P2', count: 1 } }],
    });
    // Two players who never pass still finish: the last raise on offer is 100 past both life totals.
    const raise = (bid: number) =>
      bid % 2 === 0 ? p2(`/^Bid ${bid} life/`) : p1(`/^Bid ${bid} life/`);
    play(contest, {
      ...spec(Array.from({ length: 139 }, (_, at) => raise(at + 2))),
      expect: [{ event: { type: 'playerEliminated', payload: 'P2', count: 1 } }],
    });
    // A bid of 1 may stand, and a bid must top the last one.
    play(contest, {
      ...spec([p2('/^Let the bid/')]),
      expect: [life('P1', 39), life('P2', 40)],
    });
    refused(contest, spec([p2('/^Bid 1 life/')]));
  });

  it('illusion-of-choice — Illusion of Choice: the next turn, players vote for themselves', () => {
    const illusion = 'Illusion of Choice';
    play(illusion, {
      continue: wholeTurn,
      seats: {
        ...board(['Island'], [illusion]),
        P2: { hand: ['Lab Council'], battlefield: ['Island'] },
      } as Play['seats'],
      script: [
        p1(`/^Cast ${illusion}/`),
        p2('/^Cast Lab Council/'),
        p2('/knowledge/i'),
        { player: 'P3', choose: '/knowledge/i' },
        { player: 'P4', choose: '/knowledge/i' },
        p1('/knowledge/i'),
      ] as Play['script'],
      expect: [{ event: { type: 'vote', count: 4 } }],
    });
  });
});

describe('creatures and the rest', () => {
  // Ancient Silver Dragon rolls a d20 as it deals combat damage.
  it('critical-hit — Critical Hit: only a natural 20 brings it back', () => {
    const hit = 'Critical Hit';
    const spec = (seed: string): Play => ({
      seed,
      continue: throughCombat,
      seats: board(['Ancient Silver Dragon'], [], { graveyard: [hit] }),
      script: [p1('Declare attackers', ['P2'])],
    });
    play(hit, { ...spec('Critical Hit-16'), expect: [inZone('P1', 'hand', { has: [hit] })] });
    play(hit, { ...spec('case'), expect: [dead('P1', hit)] });
  });

  it('savage-summoning — Savage Summoning: one creature spell, which can’t be countered', () => {
    const savage = 'Savage Summoning';
    const seats = {
      ...board(many('Forest', 4), [savage, 'Lab Bear', 'Lab Cub', 'Lab Study']),
      P2: { hand: ['Lab Negation'], battlefield: ['Island'] },
    } as Play['seats'];
    const start = [p1(`/^Cast ${savage}/`), p1('/^Cast Lab Bear/')];
    play(savage, {
      ...theirTurn,
      seats,
      script: [...start, p2('/^Cast Lab Negation/', ['Lab Bear'])],
      expect: [stats('Lab Bear', 3, 3)],
    });
    refused(savage, { ...theirTurn, seats, script: [...start, p1('/^Cast Lab Cub/')] });
    refused(savage, { ...theirTurn, seats, script: [start[0]!, p1('/^Cast Lab Study/')] });
  });

  it('savage-summoning-itself — Savage Summoning: can’t be countered either', () => {
    const savage = 'Savage Summoning';
    play(savage, {
      seats: {
        ...board(many('Forest', 1), [savage]),
        P2: { hand: ['Lab Negation'], battlefield: ['Island'] },
      } as Play['seats'],
      script: [p1(`/^Cast ${savage}/`), p2('/^Cast Lab Negation/', [savage])],
      expect: [{ event: { type: 'countered', count: 0 } }, dead('P2', 'Lab Negation')],
    });
  });

  it('master-of-the-wild-hunt — Master of the Wild Hunt: a tapped Wolf stays out of it', () => {
    const master = 'Master of the Wild Hunt';
    const activate = p1(`/${master}/`, ['Lab Brute']);
    const theirs = { P2: { battlefield: ['Lab Brute'] } };
    play(master, {
      seats: {
        ...board([master, 'Lab Wolf', { card: 'Lab Pup', tapped: true }]),
        ...theirs,
      } as Play['seats'],
      script: [activate, p2('/^Deal 4 to Lab Wolf/')],
      expect: [
        inZone('P2', 'battlefield', { has: ['Lab Brute'] }),
        dead('P1', 'Lab Wolf'),
        onField('Lab Pup'),
      ],
    });
    // Its controller may split the damage.
    play(master, {
      seats: { ...board([master, 'Lab Wolf', 'Lab Pup']), ...theirs } as Play['seats'],
      script: [activate, p2('/^Deal 2 to Lab Wolf/')],
      expect: [dead('P2', 'Lab Brute'), dead('P1', 'Lab Wolf', 'Lab Pup')],
    });
  });

  it('flickerform — Flickerform: a token never comes back, and neither do its Auras', () => {
    const flicker = 'Flickerform';
    play(flicker, {
      continue: { toEndStep: true },
      seats: board([...plains(6), 'Forest'], [flicker, 'Lab Rally']),
      script: [
        p1('/^Cast Lab Rally/'),
        p1(`/^Cast ${flicker}/`, ['Bear']),
        p1('/Exile enchanted creature/'),
      ],
      expect: [inZone('P1', 'exile', { has: [flicker] })],
    });
    // Each Aura returns to its owner's side.
    play(flicker, {
      continue: { toEndStep: true },
      seats: {
        ...board([
          'Lab Bear',
          { card: flicker, attachedTo: { player: 'P1', card: 'Lab Bear' } },
          ...plains(4),
        ]),
        P2: {
          battlefield: [{ card: 'Lab Mantle', attachedTo: { player: 'P1', card: 'Lab Bear' } }],
        },
      } as Play['seats'],
      script: [p1('/Exile enchanted creature/')],
      expect: [
        stats('Lab Bear', 4, 4),
        onField(flicker),
        inZone('P2', 'battlefield', { has: ['Lab Mantle'] }),
      ],
    });
  });

  it('lagoon-breach-ward — Horned Loch-Whale: wards off a spell, and enters untapped on your turn', () => {
    const whale = 'Horned Loch-Whale // Lagoon Breach';
    play(whale, {
      seats: {
        ...board(many('Island', 6), [whale]),
        P2: { hand: ['Lab Ruin'], battlefield: ['Swamp'] },
      } as Play['seats'],
      script: [p1('/^Cast Horned Loch-Whale/'), p2('/^Cast Lab Ruin/', [whale])],
      expect: [onField(whale), { tapped: { card: whale, equals: false } }, dead('P2', 'Lab Ruin')],
    });
  });

  it('lagoon-breach — Lagoon Breach: needs an attacker you don’t control', () => {
    const whale = 'Horned Loch-Whale // Lagoon Breach';
    const cast = p1('/Lagoon Breach/', ['Lab Brute']);
    const seats = {
      ...board(many('Island', 2), [whale]),
      P2: { battlefield: ['Lab Brute'] },
    } as Play['seats'];
    play(whale, {
      ...theirTurn,
      continue: throughCombat,
      seats,
      script: [attackMe, cast, p2('/top/')],
      expect: [
        life('P1', 40),
        inZone('P2', 'library', { has: ['Lab Brute'] }),
        inZone('P1', 'exile', { has: [whale] }),
      ],
    });
    refused(whale, { ...theirTurn, seats, script: [cast] });
  });

  it('island-sanctuary — Island Sanctuary: fliers still attack, and only a draw step’s draw is skipped', () => {
    const sanctuary = 'Island Sanctuary';
    const draw = p1('/Lab Sage/');
    const spec = (attacker: string, script: Play['script']): Play => ({
      turn: { player: 'P1', number: 4, phase: 'beginning', step: 'draw' },
      continue: wholeTurn,
      seats: {
        ...board([sanctuary, 'Lab Sage']),
        P2: { battlefield: [attacker] },
      } as Play['seats'],
      script: [draw, ...script],
    });
    const skip = p1('/^Apply Island Sanctuary/');
    refused(sanctuary, spec('Lab Brute', [skip, attackMe]));
    play(sanctuary, {
      ...spec('Lab Drake', [skip, attackMe]),
      expect: [life('P1', 38), { event: { type: 'draw', payload: 'P1', count: 0 } }],
    });
    play(sanctuary, {
      ...spec('Lab Brute', [p1('/^Draw the card/'), attackMe]),
      expect: [life('P1', 36), { event: { type: 'draw', payload: 'P1', count: 1 } }],
    });
    // A main phase's draw isn't replaced.
    play(sanctuary, {
      seats: board([sanctuary, 'Lab Sage']),
      script: [draw],
      expect: [{ event: { type: 'draw', payload: 'P1', count: 1 } }],
    });
  });

  it('mogg-assassin — Mogg Assassin: losing the flip destroys what the opponent chose', () => {
    const mogg = 'Mogg Assassin';
    const spec = (seed: string): Play => ({
      seed,
      seats: { ...board([mogg, 'Lab Bear']), P2: { battlefield: ['Lab Brute'] } } as Play['seats'],
      script: [p1(`/${mogg}/`, ['Lab Brute']), p2('/Lab Bear/')],
    });
    play(mogg, {
      ...spec('Mogg Assassin-2'),
      expect: [dead('P1', 'Lab Bear'), inZone('P2', 'battlefield', { has: ['Lab Brute'] })],
    });
    // You can't choose your own creature.
    refused(mogg, { ...spec('Mogg Assassin-2'), script: [p1(`/${mogg}/`, ['Lab Bear'])] });
  });
});
