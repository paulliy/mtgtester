/**
 * One-off triggered abilities printed behind a name of their own ("Shooting Star — Whenever Auron
 * attacks, …"). The names have no rules meaning (CR 207.2d); these cases cover what they do.
 *
 * - 603.2h: "Do this only once each turn". 603.4: the intervening "if" of Void and Descend.
 * - 611.2b: a duration that ends when the source leaves. 614.5: doubled damage.
 * - 702.62: suspend. 707: copies.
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
    readFileSync(new URL('./fixtures/named-abilities-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Stagger \u2014 Whenever Near Miss deals combat damage to a player, until your next turn, if a source would deal damage to that player, it deals triple that damage instead.',
      'Decimate \u2014 When Near Miss enters, each opponent sacrifices a fifteenth of the creatures they control of their choice, rounded up.',
      'Sting \u2014 When Near Miss enters, tap up to one target creature. It loses flying for as long as Near Miss remains tapped.',
      'Blitz \u2014 At the beginning of your end step, if two counters were put on Near Miss this turn, put a +1/+1 counter on each other creature you control.',
      'Reflexes \u2014 At the beginning of your first main phase, until your next turn, Near Miss becomes a copy of up to one target artifact on the battlefield or artifact card in a graveyard, except it has haste.',
    ])
      expect(
        interpretCard(
          oracle({
            name: 'Near Miss',
            typeLine: 'Creature — Bear',
            manaCost: '{2}{U}',
            power: '2',
            toughness: '2',
            oracleText: text,
          }),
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
  {
    ...creature('Lab Greeter', '{1}', '2'),
    oracleText: 'Whenever another creature enters, you gain 1 life.',
  },
  spell(
    'Lab Blink',
    'Instant',
    '{W}',
    'Exile target creature you control, then return that card to the battlefield under your control.',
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
  spell('Lab Flare', 'Sorcery', '{R}', 'Lab Flare deals 1 damage to any target.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{1}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Rally', 'Sorcery', '{G}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Sage', 'Artifact', '{1}', '{T}: Draw a card.'),
  spell('Lab Quake', 'Sorcery', '{1}', 'Destroy target land.'),
  { ...creature('Lab Titan', '{3}', '5'), typeLine: 'Creature \u2014 Giant' },
  { ...creature('Lab Golem', '{1}', '3'), typeLine: 'Artifact Creature \u2014 Golem' },
  { ...creature('Lab Voyager', '{4}', '3'), oracleText: 'Warp {1}' },
  spell('Lab Forge', 'Sorcery', '{1}', 'Create a 1/1 colorless Thopter artifact creature token.'),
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
const wholeTurn = {
  throughCombat: true,
  toPostcombatMain: true,
  toEndStep: true,
  throughNextTurn: true,
} as const;
const throughCombat = { throughCombat: true, toPostcombatMain: true } as const;
const attack = (count = 1) => p1('Declare attackers', many('P2', count));
const stay = (count = 1) => p1('Declare attackers', many('__no_attack__', count));
const noBlock = p2('Declare blockers', ['__no_block__']);
const throughEndStep = { throughCombat: true, toPostcombatMain: true, toEndStep: true } as const;
const event = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

describe('entering', () => {
  it('omega-heartless-evolution — Omega, Heartless Evolution: one permanent from each opponent, and nothing for basic lands', () => {
    const omega = 'Omega, Heartless Evolution';
    const lands = [...many('Forest', 4), ...many('Island', 3)];
    const theirs = { P2: { battlefield: ['Lab Bear', 'Lab Cub'] } };
    play(omega, {
      seats: { ...board(lands, [omega]), ...theirs },
      script: [p1('/^Cast Omega/'), p1('/^Target Lab Bear/')],
      expect: [
        life('P1', 40),
        { tapped: { card: 'Lab Bear', equals: true } },
        { counters: { card: 'Lab Bear', counter: 'stun', equals: 0 } },
      ],
    });
    refused(omega, {
      seats: { ...board(lands, [omega]), ...theirs },
      script: [p1('/^Cast Omega/'), p1('/^Target Lab Bear/'), p1('/^Target Lab Cub/')],
    });
  });

  it('commander-sofia-daguerre — Commander Sofia Daguerre: only a legendary permanent, and none is fine', () => {
    const sofia = 'Commander Sofia Daguerre';
    refused(sofia, {
      seats: { ...board(plains(4), [sofia]), P2: { battlefield: ['Lab Bear', 'Lab Chief'] } },
      script: [p1('/^Cast Commander Sofia/'), p1('/^Target Lab Bear/')],
    });
    play(sofia, {
      seats: { ...board(plains(4), [sofia]), P2: { battlefield: ['Lab Chief'] } },
      script: [p1('/^Cast Commander Sofia/'), p1('/^Choose no/')],
      expect: [
        inZone('P2', 'battlefield', { has: ['Lab Chief'], lacks: ['Junk'] }),
        inZone('P1', 'battlefield', { lacks: ['Junk'] }),
      ],
    });
  });

  it('legate-lanius-caesars-ace — Legate Lanius, Caesar’s Ace: a tenth of eleven creatures is two', () => {
    const lanius = "Legate Lanius, Caesar's Ace";
    play(lanius, {
      seats: {
        ...board([...many('Swamp', 2), ...mountains(2)], [lanius]),
        P2: { battlefield: many('Lab Pup', 11) },
      },
      script: [
        p1('/^Cast Legate Lanius/'),
        p2('/Lab Pup/'),
        p2('/Lab Pup/'),
        p1('/an opponent sacrifices/'),
      ],
      expect: [stats(lanius, 4, 4)],
    });
  });

  it('dragon-turtle — Dragon Turtle: both stay tapped through their next untap steps', () => {
    play('Dragon Turtle', {
      end: { turn: 8 },
      continue: { throughPrecombatMains: 5 },
      seats: {
        ...board([...many('Island', 3), { card: 'Lab Cub', tapped: true }], ['Dragon Turtle']),
        P2: { battlefield: ['Lab Bear'] },
      },
      script: [p1('/^Cast Dragon Turtle/'), p1('/^Target Lab Bear/')],
      expect: [
        { tapped: { card: 'Dragon Turtle', equals: true } },
        { tapped: { card: 'Lab Bear', equals: true } },
        { tapped: { card: 'Lab Cub', equals: false } },
      ],
    });
  });

  it('the-wondrous-wasp — The Wondrous Wasp: the abilities come back when the Wasp leaves', () => {
    const wasp = 'The Wondrous Wasp';
    const seats = {
      ...board([...many('Island', 2), 'Swamp'], [wasp, 'Lab Raze']),
      P2: { battlefield: ['Lab Drake'] },
    };
    play(wasp, {
      seats,
      script: [
        p1('/^Cast The Wondrous Wasp/'),
        p1('/^Target Lab Drake/'),
        p1('/^Cast Lab Raze/', [wasp]),
      ],
      expect: [
        { tapped: { card: 'Lab Drake', equals: true } },
        { keywords: { card: 'Lab Drake', has: ['flying'] } },
      ],
    });
  });

  it('the-wondrous-wasp — The Wondrous Wasp: a creature sees the Wasp come back in one resolution', () => {
    const wasp = 'The Wondrous Wasp';
    play(wasp, {
      seats: {
        ...board(['Plains', ...many('Island', 2)], [wasp, 'Lab Blink']),
        P2: { battlefield: ['Lab Greeter'] },
      },
      script: [
        p1('/^Cast The Wondrous Wasp/'),
        p1('/^Target Lab Greeter/'),
        p1('/^Cast Lab Blink/', [wasp]),
        p1('/^Choose no/'),
      ],
      // Once as it was cast, and once more as it came back.
      expect: [life('P2', 42)],
    });
  });

  it('quistis-trepe — Quistis Trepe: the card stays put when you decline or can’t pay', () => {
    const quistis = 'Quistis Trepe';
    const theirs = { P2: { graveyard: ['Lab Rally'] } };
    play(quistis, {
      seats: { ...board(many('Island', 5), [quistis]), ...theirs },
      script: [p1('/^Cast Quistis Trepe/'), p1("/^Don't cast/")],
      expect: [dead('P2', 'Lab Rally')],
    });
    play(quistis, {
      seats: { ...board(many('Island', 3), [quistis]), ...theirs },
      script: [p1('/^Cast Quistis Trepe/')],
      expect: [dead('P2', 'Lab Rally')],
    });
  });

  it('sibylline-soothsayer — Sibylline Soothsayer: lands and cheap cards are passed over', () => {
    play('Sibylline Soothsayer', {
      seats: board(mountains(3), ['Sibylline Soothsayer'], {
        libraryTop: ['Forest', 'Lab Brute', 'Lab Titan'],
      }),
      script: [p1('/^Cast Sibylline Soothsayer/')],
      expect: [
        inZone('P1', 'exile', { has: ['Lab Titan'], lacks: ['Lab Brute', 'Forest'] }),
        event('suspended', 1, 'Lab Titan'),
      ],
    });
  });
});

describe('attacking', () => {
  it('auron-venerated-guardian — Auron, Venerated Guardian: equal power is safe, and the creature returns when he leaves', () => {
    const auron = 'Auron, Venerated Guardian';
    play(auron, {
      seats: { ...board([auron]), P2: { battlefield: ['Lab Chief'] } },
      continue: throughCombat,
      script: [attack(), noBlock],
      expect: [
        stats(auron, 3, 6),
        life('P2', 37),
        inZone('P2', 'battlefield', { has: ['Lab Chief'] }),
      ],
    });
    play(auron, {
      seats: { ...board([auron, 'Swamp'], ['Lab Ruin']), P2: { battlefield: ['Lab Bear'] } },
      continue: throughCombat,
      script: [attack(), p1('/^Cast Lab Ruin/', [auron])],
      expect: [dead('P1', auron), inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
  });

  it('craig-boone-novac-guard — Craig Boone, Novac Guard: the creature takes it, and one attacker isn’t enough', () => {
    const boone = 'Craig Boone, Novac Guard';
    const seats = { ...board([boone, 'Lab Cub']), P2: { battlefield: ['Lab Bear'] } };
    play(boone, {
      seats,
      continue: throughCombat,
      script: [attack(2), p1('/^Target Lab Bear/'), p2('/^Let Lab Bear/')],
      expect: [dead('P2', 'Lab Bear'), life('P2', 35), life('P1', 45)],
    });
    play(boone, {
      seats,
      continue: throughCombat,
      script: [p1('Declare attackers', ['P2', '__no_attack__']), noBlock],
      expect: [{ counters: { card: boone, counter: 'quest', equals: 0 } }, life('P2', 37)],
    });
  });

  it('midnight-crusader-shuttle — Midnight Crusader Shuttle: a sacrifice instead, or a creature that goes home at end of turn', () => {
    const shuttle = 'Midnight Crusader Shuttle';
    const seats = { ...board([shuttle, 'Lab Bear']), P2: { battlefield: ['Lab Brute'] } };
    const start = [p1('/Crew/'), attack()];
    play(shuttle, {
      seats,
      continue: throughCombat,
      script: [...start, p2('/^Sacrifice/')],
      expect: [dead('P2', 'Lab Brute'), life('P2', 37)],
    });
    play(shuttle, {
      seats,
      end: { turn: 5 },
      continue: wholeTurn,
      script: [...start, p2('/gains control/')],
      expect: [life('P2', 33), inZone('P2', 'battlefield', { has: ['Lab Brute'] })],
    });
  });

  it('lightning-army-of-one — Lightning, Army of One: that player’s permanents too, nobody else, until your next turn', () => {
    const lightning = 'Lightning, Army of One';
    play(lightning, {
      seats: {
        ...board([lightning, ...mountains(2)], ['Lab Flare', 'Lab Blaze']),
        P2: { battlefield: ['Lab Titan'] },
      },
      continue: throughCombat,
      script: [
        attack(),
        noBlock,
        p1('/^Cast Lab Flare/', ['P3']),
        p1('/^Cast Lab Blaze/', ['Lab Titan']),
      ],
      expect: [life('P2', 37), life('P3', 39), dead('P2', 'Lab Titan')],
    });
    play(lightning, {
      seats: board([lightning, { card: 'Mountain', tapped: true }], ['Lab Blaze']),
      continue: { throughCombat: true, throughPrecombatMains: 5 },
      script: [attack(), p1('/^Cast Lab Blaze/', ['P2'])],
      expect: [life('P2', 34)],
    });
  });
});

describe('steps', () => {
  it('wakka-devoted-guardian — Wakka, Devoted Guardian: no counter this turn, no counters for the team', () => {
    const wakka = 'Wakka, Devoted Guardian';
    play(wakka, {
      seats: board([{ card: wakka, counters: { '+1/+1': 1 } }, 'Lab Bear']),
      continue: throughEndStep,
      script: [stay(2)],
      expect: [stats(wakka, 5, 5), stats('Lab Bear', 2, 2)],
    });
  });

  it('elegy-acolyte — Elegy Acolyte: a warped spell counts, and a land leaving doesn’t', () => {
    const acolyte = 'Elegy Acolyte';
    play(acolyte, {
      seats: { ...board([acolyte, 'Swamp'], ['Lab Quake']), P2: { battlefield: ['Forest'] } },
      continue: throughEndStep,
      script: [p1('/^Cast Lab Quake/', ['Forest']), stay()],
      expect: [inZone('P1', 'battlefield', { lacks: ['Robot'] })],
    });
    play(acolyte, {
      seats: board([acolyte, 'Swamp'], ['Lab Voyager']),
      continue: throughEndStep,
      script: [p1('/^Cast Lab Voyager/'), stay(), p1('/^Elegy Acolyte/')],
      expect: [onField('Robot')],
    });
  });

  it('the-fifth-doctor — The Fifth Doctor: a creature that entered this turn has to wait', () => {
    play('The Fifth Doctor', {
      seats: board(['The Fifth Doctor', 'Plains'], ['Lab Bear']),
      continue: throughEndStep,
      script: [p1('/^Cast Lab Bear/'), stay()],
      expect: [stats('The Fifth Doctor', 3, 3), stats('Lab Bear', 2, 2)],
    });
  });

  it('cait-sith-fortune-teller — Cait Sith, Fortune Teller: you may play the card, and X is its mana value', () => {
    const cait = 'Cait Sith, Fortune Teller';
    play(cait, {
      seats: board([cait, 'Plains'], [], { libraryTop: ['Lab Study'] }),
      continue: throughCombat,
      script: [p1('/Keep/'), stay(), p1('/^Cast Lab Study/')],
      expect: [stats(cait, 4, 3), life('P1', 43)],
    });
    play(cait, {
      seats: board([cait], [], { libraryTop: ['Lab Study', 'Forest'] }),
      continue: throughCombat,
      script: [p1('/bottom/'), stay(), p1('/Forest/')],
      expect: [stats(cait, 3, 3), onField('Forest')],
    });
  });

  it('taskmaster-mercenary-mimic — Taskmaster, Mercenary Mimic: a graveyard card works, and he is himself again next turn', () => {
    const task = 'Taskmaster, Mercenary Mimic';
    const seats = { ...board([task]), P2: { graveyard: ['Lab Titan'] } };
    const turn = { player: 'P4' as const, number: 4 };
    play(task, {
      seats,
      turn,
      continue: { throughPrecombatMains: 1 },
      script: [p1('/^Target Lab Titan/')],
      expect: [stats(task, 5, 5)],
    });
    play(task, {
      seats,
      turn,
      continue: { throughPrecombatMains: 5 },
      script: [p1('/^Target Lab Titan/'), p1('/^Choose no/')],
      expect: [stats(task, 3, 5)],
    });
  });
});

describe('spells and tokens', () => {
  it('taigam-master-opportunist — Taigam, Master Opportunist: only the second spell, and a creature spell’s copy is a token', () => {
    const taigam = 'Taigam, Master Opportunist';
    play(taigam, {
      seats: board([taigam, ...plains(3)], many('Lab Study', 3)),
      script: Array.from({ length: 3 }, () => p1('/^Cast Lab Study/')),
      expect: [life('P1', 49), event('spellCopied', 1), event('suspended', 1)],
    });
    play(taigam, {
      seats: board([taigam, ...plains(2)], ['Lab Study', 'Lab Bear']),
      script: [p1('/^Cast Lab Study/'), p1('/^Cast Lab Bear/')],
      expect: [onField('Lab Bear'), inZone('P1', 'exile', { has: ['Lab Bear'] })],
    });
  });

  it('bygone-marvels — Bygone Marvels: seven permanent cards and an instant aren’t eight', () => {
    play('Bygone Marvels', {
      seats: board(many('Forest', 2), ['Bygone Marvels'], {
        graveyard: ['Lab Bear', 'Lab Ruin', ...plains(6)],
      }),
      script: [p1('/^Cast Bygone Marvels/', ['Lab Bear'])],
      expect: [
        event('spellCopied', 0),
        inZone('P1', 'hand', { has: ['Lab Bear'], lacks: ['Plains'] }),
        inZone('P1', 'exile', { has: ['Bygone Marvels'] }),
      ],
    });
  });

  it('the-master-gallifreys-end — The Master, Gallifrey’s End: they lose 4 life, and tokens don’t count', () => {
    const master = "The Master, Gallifrey's End";
    play(master, {
      seats: { ...board([master, 'Lab Golem', 'Swamp'], ['Lab Raze']), P2: { life: 41 } },
      script: [p1('/^Cast Lab Raze/', ['Lab Golem']), p1('/^Yes/'), p2('/^Lose 4 life/')],
      expect: [
        life('P2', 37),
        inZone('P1', 'exile', { has: ['Lab Golem'] }),
        inZone('P1', 'battlefield', { lacks: ['Lab Golem'] }),
      ],
    });
    play(master, {
      seats: board(
        [master, 'Lab Bear', ...many('Swamp', 3)],
        ['Lab Forge', 'Lab Raze', 'Lab Raze'],
      ),
      script: [
        p1('/^Cast Lab Forge/'),
        p1('/^Cast Lab Raze/', ['Thopter']),
        p1('/^Cast Lab Raze/', ['Lab Bear']),
      ],
      expect: [dead('P1', 'Lab Bear'), life('P2', 40)],
    });
  });

  it('lucy-maclean-positively-armed — Lucy MacLean, Positively Armed: once a turn, never its controller, and no card for a copy of your own', () => {
    const lucy = 'Lucy MacLean, Positively Armed';
    const give = [p1('/^Targets for/', ['P2']), p1('/^Yes/')];
    play(lucy, {
      seats: board([lucy, ...many('Forest', 2)], ['Lab Rally', 'Lab Rally']),
      script: [p1('/^Cast Lab Rally/'), ...give, p1('/^Cast Lab Rally/')],
      expect: [event('draw', 1, 'P1'), inZone('P2', 'battlefield', { has: ['Bear'] })],
    });
    refused(lucy, {
      seats: board([lucy, 'Forest'], ['Lab Rally']),
      script: [p1('/^Cast Lab Rally/'), p1('/^Targets for/', ['P1'])],
    });
    play(lucy, {
      ...theirTurn,
      seats: { ...board([lucy]), P2: { battlefield: ['Forest'], hand: ['Lab Rally'] } },
      script: [p2('/^Cast Lab Rally/'), p1('/^Targets for/', ['P1']), p1('/^Yes/')],
      expect: [event('draw', 0, 'P1'), onField('Bear')],
    });
  });
});
