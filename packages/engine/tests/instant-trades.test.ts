/**
 * Instants that trade creatures, cards, control or a lost game for something else.
 *
 * - 104.3: losing the game, and replacing it (614.6). 119.7-8: life that can't be gained or lost.
 * - 406.3: cards exiled face down. 701.38: voting. 701.40, 701.58: face-down creatures.
 * - 400.7, 603.7: cards that return later are found where they were put.
 * - 608.2h: who controlled a permanent that has left.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import type { GameContext } from '../src/state/types';
import { buildPlayerView } from '../src/view/view';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/instant-trades-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Target player gains control of up to three target nonattacking creatures. Untap those creatures. They block this turn if able.',
      'Exile any number of target creatures. For each creature exiled this way, its controller reveals cards from the top of their library until they reveal a creature card, puts that card onto the battlefield, then puts the rest on the bottom of their library in a random order.',
      'The next time you would lose the game, instead draw seven cards and your life total becomes 1.',
      'Roll two six-sided dice. Return any number of cards with total mana value X or less from your graveyard to the battlefield, where X is the total of those results.',
      "Return target creature to its owner's hand. Gain control of all Auras that were attached to it, then attach them to another creature.",
      'For each Aura and Equipment you control, attach it to a creature you control.',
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

/** Everything the player who is asked next can see, as the text of their view and options. */
function stoppedView(card: string, spec: Play): string {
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
          expectedOutcome: 'The next choice is asked.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const run = runScenario(file, file.scenarios[0] as CardScenario, { stopAtChoice: true });
  expect(run.stoppedAt?.decidingPlayer).toBe('P2');
  const { ctx } = run.engine as unknown as { ctx: GameContext };
  return JSON.stringify([run.stoppedAt, buildPlayerView(ctx, 'P2')]);
}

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
const counters = (card: string, counter: string, equals: number) => ({
  counters: { card, counter, equals },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];

const aim = (...targets: string[]) => targets.map((target) => p1(`/^Target ${target}/`));
const enough = p1('/^Choose no more targets/');
const islands = (count: number) => many('Island', count);

const swamps = (count: number) => many('Swamp', count);
const toEndStep = { continue: { toEndStep: true } } as const;

describe('creatures', () => {
  it('domineering-will — Domineering Will: another player gets them, up to three', () => {
    const will = 'Domineering Will';
    const seats = {
      P1: { hand: [will], battlefield: islands(4) },
      P2: { battlefield: [{ card: 'Lab Brute', tapped: true }, 'Lab Bear'] },
    } as Play['seats'];
    const cast = p1('/^Cast Domineering Will/', ['P3']);
    play(will, {
      seats,
      script: [cast, ...aim('Lab Brute'), enough],
      expect: [
        { zone: { player: 'P3', zone: 'battlefield', has: ['Lab Brute'] } },
        { tapped: { card: 'Lab Brute', equals: false, player: 'P3' } },
        inZone('P2', 'battlefield', { has: ['Lab Bear'] }),
      ],
    });
    // No creature at all is a legal choice.
    play(will, { seats, script: [cast, enough], expect: [life('P2', 40)] });
  });

  it('this-is-how-it-ends — This Is How It Ends: the owner may give up another creature', () => {
    const ends = 'This Is How It Ends';
    play(ends, {
      seats: {
        P1: { hand: [ends], battlefield: swamps(4) },
        P2: { battlefield: ['Lab Brute', 'Lab Bear', 'Lab Wall'] },
      },
      script: [
        p1('/^Cast This Is How It Ends/', ['Lab Brute']),
        p2('/^Shuffle another creature/'),
        p2('/Lab Bear/'),
      ],
      expect: [
        life('P2', 40),
        inZone('P2', 'library', { has: ['Lab Brute', 'Lab Bear'] }),
        inZone('P2', 'battlefield', { has: ['Lab Wall'], lacks: ['Lab Bear'] }),
      ],
    });
  });

  it('chaos-mutation — Chaos Mutation: one creature per player, and a library may run dry', () => {
    const chaos = 'Chaos Mutation';
    const cast = p1('/^Cast Chaos Mutation/');
    const lands = [...islands(4), 'Mountain'];
    refused(chaos, {
      seats: {
        P1: { hand: [chaos], battlefield: lands },
        P2: { battlefield: ['Lab Bear', 'Lab Brute'] },
      },
      script: [cast, ...aim('Lab Bear', 'Lab Brute')],
    });
    // P2 has no creature card to find.
    play(chaos, {
      seats: { P1: { hand: [chaos], battlefield: lands }, P2: { battlefield: ['Lab Bear'] } },
      script: [cast, ...aim('Lab Bear')],
      expect: [
        inZone('P2', 'exile', { has: ['Lab Bear'] }),
        inZone('P2', 'battlefield', { lacks: ['Lab Bear'] }),
      ],
    });
  });

  it('wild-magic-surge — Wild Magic Surge: skips cards that share no type, even instants', () => {
    const surge = 'Wild Magic Surge';
    play(surge, {
      seats: {
        P1: { hand: [surge], battlefield: many('Mountain', 2) },
        P2: { battlefield: ['Lab Bear'], libraryTop: ['Lab Trinket', 'Lab Sip', 'Lab Brute'] },
      },
      script: [p1('/^Cast Wild Magic Surge/', ['Lab Bear'])],
      expect: [
        inZone('P2', 'battlefield', { has: ['Lab Brute'], lacks: ['Lab Trinket'] }),
        inZone('P2', 'library', { has: ['Lab Trinket', 'Lab Sip'] }),
      ],
    });
    refused(surge, {
      seats: { P1: { hand: [surge], battlefield: ['Lab Bear', ...many('Mountain', 2)] } },
      script: [p1('/^Cast Wild Magic Surge/', ['Lab Bear'])],
    });
  });

  it('synthetic-destiny — Synthetic Destiny: as many creatures as were exiled, no more', () => {
    const destiny = 'Synthetic Destiny';
    play(destiny, {
      ...toEndStep,
      seats: board(['Lab Bear', ...islands(6)], [destiny], {
        libraryTop: ['Lab Trinket', 'Lab Brute', 'Lab Titan'],
      }),
      script: [p1('/^Cast Synthetic Destiny/')],
      expect: [
        onField('Lab Brute'),
        inZone('P1', 'library', { has: ['Lab Trinket', 'Lab Titan'] }),
        inZone('P1', 'exile', { has: ['Lab Bear'] }),
      ],
    });
  });

  it('fleeting-reflection — Fleeting Reflection: no copy is needed, and it ends with the turn', () => {
    const fleeting = 'Fleeting Reflection';
    const seats = board(
      [{ card: 'Lab Bear', tapped: true }, 'Lab Titan', ...islands(2)],
      [fleeting],
    );
    const cast = p1('/^Cast Fleeting Reflection/', ['Lab Bear']);
    play(fleeting, {
      seats,
      script: [cast, enough],
      expect: [
        { tapped: { card: 'Lab Bear', equals: false, player: 'P1' } },
        { keywords: { card: 'Lab Bear', has: ['hexproof'] } },
      ],
    });
    play(fleeting, {
      seats,
      continue: { throughPrecombatMains: 1 },
      end: { turn: 5 },
      script: [cast, ...aim('Lab Titan')],
      expect: [onField('Lab Bear', 'Lab Titan')],
    });
  });

  it('showstopping-surprise — Showstopping Surprise: turns a face-down creature up first', () => {
    const surprise = 'Showstopping Surprise';
    support.push({ ...creature('Lab Lurker', '{4}', '4'), oracleText: 'Morph {9}' });
    play(surprise, {
      seats: {
        ...board([...many('Mountain', 8)], [surprise, 'Lab Lurker']),
        P2: { battlefield: ['Lab Brute', 'Lab Wall'] },
      } as Play['seats'],
      script: [
        p1('/^Cast .*face.down/i'),
        p1('/^Cast Showstopping Surprise/', ['Face-down permanent']),
      ],
      expect: [
        stats('Lab Lurker', 4, 4),
        inZone('P2', 'graveyard', { has: ['Lab Brute'] }),
        inZone('P2', 'battlefield', { has: ['Lab Wall'] }),
      ],
    });
  });

  it('rescue-from-the-underworld — Rescue from the Underworld: a card that left the graveyard stays gone', () => {
    const rescue = 'Rescue from the Underworld';
    const seats = board(['Lab Bear', ...swamps(5)], [rescue], { graveyard: ['Lab Titan'] });
    const cast = p1('/^Cast Rescue from the Underworld/', ['Lab Titan']);
    // Nothing returns before your next upkeep.
    play(rescue, {
      seats,
      ...toEndStep,
      script: [cast],
      expect: [
        inZone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Titan'] }),
        inZone('P1', 'exile', { has: [rescue] }),
      ],
    });
    support.push(spell('Lab Burial', 'Sorcery', '{1}', 'Exile target card from a graveyard.'));
    play(rescue, {
      seats: board(['Lab Bear', ...swamps(6)], [rescue, 'Lab Burial'], {
        graveyard: ['Lab Titan'],
      }),
      continue: { throughPrecombatMains: 4 },
      end: { turn: 8 },
      script: [cast, p1('/^Cast Lab Burial/', ['Lab Titan'])],
      expect: [onField('Lab Bear'), inZone('P1', 'exile', { has: ['Lab Titan'] })],
    });
    // Without a creature to sacrifice, it can't be cast.
    refused(rescue, {
      seats: board(swamps(5), [rescue], { graveyard: ['Lab Titan'] }),
      script: [cast],
    });
  });

  it('fumble — Fumble: with no other creature, you still take the Equipment', () => {
    const fumble = 'Fumble';
    play(fumble, {
      seats: {
        P1: { hand: [fumble], battlefield: islands(2) },
        P2: {
          battlefield: [
            'Lab Brute',
            { card: 'Lab Blade', attachedTo: { player: 'P2', card: 'Lab Brute' } },
          ],
        },
      } as Play['seats'],
      script: [p1('/^Cast Fumble/', ['Lab Brute'])],
      expect: [onField('Lab Blade'), inZone('P2', 'hand', { has: ['Lab Brute'] })],
    });
  });

  it('inventory-management — Inventory Management: each may stay where it is, and nobody can respond', () => {
    const inventory = 'Inventory Management';
    const blade = { card: 'Lab Blade', attachedTo: { player: 'P1', card: 'Lab Bear' } };
    const seats = {
      ...board(['Lab Bear', 'Lab Brute', blade, 'Mountain', 'Plains'], [inventory]),
      P2: { battlefield: ['Island'], hand: ['Lab Negation'] },
    } as Play['seats'];
    const cast = p1('/^Cast Inventory Management/');
    play(inventory, {
      seats,
      script: [cast, p1('/^Leave Lab Blade/')],
      expect: [stats('Lab Bear', 3, 3), stats('Lab Brute', 4, 4)],
    });
    refused(inventory, {
      seats,
      script: [cast, p2('/^Cast Lab Negation/', [inventory])],
    });
  });

  it('become-anonymous — Become Anonymous: a token, or a creature another player owns, can’t be hidden', () => {
    const anonymous = 'Become Anonymous';
    const cast = p1('/^Cast Become Anonymous/', ['Lab Brute']);
    refused(anonymous, {
      seats: {
        ...board(islands(4), [anonymous]),
        P2: { battlefield: ['Lab Brute'] },
      } as Play['seats'],
      script: [cast],
    });
    play(anonymous, {
      seats: board(['Lab Brute', ...islands(4)], [anonymous], { libraryTop: ['Lab Trinket'] }),
      script: [cast],
      expect: [
        { event: { type: 'zoneChange', payload: 'Face-down permanent', count: 6 } },
        inZone('P1', 'battlefield', { lacks: ['Lab Brute', 'Lab Trinket'] }),
      ],
    });
  });

  it('unexplained-absence — Unexplained Absence: one permanent per player, and the owner’s controller cloaks', () => {
    const absence = 'Unexplained Absence';
    const cast = p1('/^Cast Unexplained Absence/');
    refused(absence, {
      seats: {
        ...board(many('Plains', 4), [absence]),
        P2: { battlefield: ['Lab Trinket', 'Lab Bear'] },
      } as Play['seats'],
      script: [cast, ...aim('Lab Trinket', 'Lab Bear')],
    });
    play(absence, {
      seats: {
        ...board(['Lab Banner', ...many('Plains', 4)], [absence]),
        P2: { battlefield: ['Lab Trinket'] },
      } as Play['seats'],
      script: [cast, ...aim('Lab Trinket'), enough],
      expect: [
        onField('Lab Banner'),
        { event: { type: 'zoneChange', payload: 'Face-down permanent', count: 1 } },
      ],
    });
  });

  it('trap-the-trespassers — Trap the Trespassers: your own creatures can’t be voted for', () => {
    const trap = 'Trap the Trespassers';
    const cast = p1('/^Cast Trap the Trespassers/');
    const seats = {
      ...board(['Lab Bear', ...islands(3)], [trap]),
      P2: { battlefield: ['Lab Brute', 'Lab Wall'] },
    } as Play['seats'];
    refused(trap, { seats, script: [cast, p1('/Lab Bear/')] });
    const vote = (player: string, name: string) => ({ player, choose: `/${name}/` });
    play(trap, {
      seats,
      script: [
        cast,
        p1('/Lab Brute/'),
        p2('/Lab Wall/'),
        vote('P3', 'Lab Brute'),
        vote('P4', 'Lab Brute'),
      ] as Play['script'],
      expect: [
        counters('Lab Brute', 'stun', 3),
        counters('Lab Wall', 'stun', 1),
        { event: { type: 'vote', count: 4 } },
        { tapped: { card: 'Lab Wall', equals: true, player: 'P2' } },
      ],
    });
  });
});

describe('cards and life', () => {
  it('stunning-reversal — Stunning Reversal: works once, and only this turn', () => {
    const reversal = 'Stunning Reversal';
    const seats = board(
      [...swamps(5), ...many('Mountain', 2)],
      [reversal, 'Lab Drain', 'Lab Bolt'],
      { life: 5 },
    );
    const cast = p1('/^Cast Stunning Reversal/');
    play(reversal, {
      seats,
      script: [p1('/^Cast Lab Drain/', ['P1']), cast],
      expect: [life('P1', 1), { event: { type: 'draw', payload: 'P1', count: 7 } }],
    });
    // The second loss isn't replaced.
    support.push(spell('Lab Siphon', 'Sorcery', '{B}', 'Target player loses 5 life.'));
    play(reversal, {
      seats: board(swamps(6), [reversal, 'Lab Siphon', 'Lab Siphon'], { life: 5 }),
      script: [cast, p1('/^Cast Lab Siphon/', ['P1']), p1('/^Cast Lab Siphon/', ['P1'])],
      expect: [{ event: { type: 'playerEliminated', payload: 'P1', count: 1 } }],
    });
    // Seven draws from an empty library: the player falls to the next check (CR 704.5b).
    support.push(spell('Lab Deluge', 'Sorcery', '{B}', 'Exile all cards from your library.'));
    play(reversal, {
      seats: board(swamps(6), [reversal, 'Lab Siphon', 'Lab Deluge'], { life: 5 }),
      script: [p1('/^Cast Lab Deluge/'), p1('/^Cast Lab Siphon/', ['P1']), cast],
      expect: [
        { event: { type: 'gameLossReplaced', count: 1 } },
        { event: { type: 'playerEliminated', payload: 'P1', count: 1 } },
      ],
    });
  });

  it('pair-o-dice-lost — Pair o’ Dice Lost: a card worth more than the roll stays', () => {
    const pair = "Pair o' Dice Lost";
    support.push(creature('Lab Leviathan', '{13}', '13'));
    const cast = p1("/^Cast Pair o' Dice Lost/");
    const seats = board(many('Forest', 5), [pair], { graveyard: ['Lab Leviathan', 'Lab Bear'] });
    refused(pair, { seats, script: [cast, p1('/^Return Lab Leviathan/')] });
    play(pair, {
      seats,
      script: [cast, p1('/^Return no more/')],
      expect: [
        inZone('P1', 'graveyard', { has: ['Lab Leviathan', 'Lab Bear'] }),
        inZone('P1', 'exile', { has: [pair] }),
      ],
    });
  });

  it('hostile-negotiations — Hostile Negotiations: the opponent may take the face-up pile', () => {
    const hostile = 'Hostile Negotiations';
    const [first, second] = [
      ['Lab Bear', 'Lab Brute', 'Lab Titan'],
      ['Lab Trinket', 'Lab Study', 'Lab Sip'],
    ] as const;
    play(hostile, {
      seats: board(swamps(4), [hostile], { libraryTop: [...first, ...second] }),
      script: [
        p1('/^Cast Hostile Negotiations/'),
        p1('/^Turn pile 2 face up/'),
        p1('/P2/'),
        p2('/face-up pile: Lab Trinket, Lab Study, Lab Sip/'),
      ],
      expect: [
        inZone('P1', 'hand', { has: [...second] }),
        inZone('P1', 'graveyard', { has: [...first] }),
        life('P1', 37),
      ],
    });
    // The opponent sees only how many cards the face-down pile has, and so does the log.
    play(hostile, {
      seats: board(swamps(4), [hostile], { libraryTop: [...first, ...second] }),
      script: [
        p1('/^Cast Hostile Negotiations/'),
        p1('/^Turn pile 2 face up/'),
        p1('/P2/'),
        p2('/^Choose the face-down pile: 3 cards$/'),
      ],
      expect: [
        inZone('P1', 'hand', { has: [...first] }),
        { event: { type: 'zoneChange', payload: 'Face-down card', count: 3 } },
        { event: { type: 'zoneChange', payload: 'Lab Bear', count: 0 } },
        { event: { type: 'revealCard', payload: 'Lab Trinket', count: 1 } },
      ],
    });
    // While the opponent chooses, their view names the cards of the face-up pile only.
    const asked = stoppedView(hostile, {
      seats: board(swamps(4), [hostile], { libraryTop: [...first, ...second] }),
      script: [p1('/^Cast Hostile Negotiations/'), p1('/^Turn pile 2 face up/'), p1('/P2/')],
    });
    for (const name of second) expect(asked).toContain(name);
    for (const name of first) expect(asked).not.toContain(name);
  });

  it('invoke-calamity — Invoke Calamity: the two spells share the six mana', () => {
    const calamity = 'Invoke Calamity';
    support.push(spell('Lab Tome', 'Sorcery', '{4}', 'Draw a card.'));
    const cast = p1('/^Cast Invoke Calamity/');
    const seats = board(many('Mountain', 5), [calamity, 'Lab Tome'], {
      graveyard: ['Lab Tome', 'Lab Sip', 'Lab Bear'],
    });
    refused(calamity, {
      seats,
      script: [cast, p1('/^Cast Lab Tome/'), p1('/^Cast Lab Tome/')],
    });
    refused(calamity, { seats, script: [cast, p1('/^Cast Lab Bear/')] });
    play(calamity, {
      seats,
      script: [cast, p1('/^Cast Lab Sip/'), p1('/^Cast no more/')],
      expect: [
        life('P1', 43),
        inZone('P1', 'exile', { has: ['Lab Sip', calamity] }),
        inZone('P1', 'graveyard', { has: ['Lab Tome'] }),
      ],
    });
  });

  it('aurelias-fury — Aurelia’s Fury: a player dealt damage can still cast creatures', () => {
    const fury = "Aurelia's Fury";
    const seats = {
      ...board(['Plains', ...many('Mountain', 2)], [fury]),
      P2: { battlefield: [...islands(3)], hand: ['Lab Study', 'Lab Bear'] },
    } as Play['seats'];
    const cast = p1("/^Cast Aurelia's Fury.*X ?= ?1/");
    refused(fury, {
      ...theirTurn,
      seats,
      script: [p2('/^Cast Lab Bear/'), cast, ...aim('P2'), p2('/^Cast Lab Study/')],
    });
    play(fury, {
      ...theirTurn,
      seats: {
        ...seats,
        P2: { battlefield: islands(3), hand: ['Lab Study', 'Lab Bear'] },
      } as Play['seats'],
      script: [p2('/^Cast Lab Study/'), cast, ...aim('P2'), p2('/^Cast Lab Bear/')],
      expect: [life('P2', 42), inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
  });
});

describe('earlier instants', () => {
  it('Everybody Lives!: an exchange that raises a life total still happens', () => {
    support.push({
      ...spell(
        'Lab Tree',
        'Creature — Plant',
        '{4}',
        "{T}: Exchange your life total with this creature's toughness.",
      ),
      power: '0',
      toughness: '13',
    } as never);
    const lives = 'Everybody Lives!';
    const lands = [...many('Plains', 2), 'Swamp', 'Mountain'];
    // A land drop waits for the stack to empty.
    const script = [p1('/^Cast Everybody Lives/'), p1('/^Play Island/'), p1('/^Lab Tree/')];
    play(lives, {
      seats: board([...lands, 'Lab Tree'], [lives, 'Island'], { life: 5 }),
      script,
      expect: [life('P1', 13), stats('Lab Tree', 0, 5)],
    });
    play(lives, {
      seats: board([...lands, 'Lab Tree'], [lives, 'Island']),
      script,
      expect: [life('P1', 40), stats('Lab Tree', 0, 13)],
    });
  });

  it("Semester's End: a copy gets the counter for what it enters as", () => {
    const semester = "Semester's End";
    support.push(
      {
        ...spell(
          'Lab Mimic',
          'Creature — Shapeshifter',
          '{3}',
          'You may have this creature enter as a copy of any planeswalker on the battlefield.',
        ),
        power: '1',
        toughness: '1',
      } as never,
      {
        ...spell('Lab Walker', 'Legendary Planeswalker — Jace', '{3}', '+1: You gain 1 life.'),
        loyalty: '3',
      } as never,
    );
    play(semester, {
      ...toEndStep,
      seats: {
        ...board(['Lab Mimic', ...many('Plains', 4)], [semester]),
        P2: { battlefield: ['Lab Walker'] },
      } as Play['seats'],
      script: [p1("/^Cast Semester's End/"), ...aim('Lab Mimic'), p1('/^Copy Lab Walker/')],
      expect: [{ counters: { card: 'Lab Walker', counter: 'loyalty', equals: 4, player: 'P1' } }],
    });
  });
});
