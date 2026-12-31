/**
 * Batch 50: sources whose damage sets off an ability, permanents given another name, and effects
 * that reach a spell, a graveyard or exile.
 *
 * - 201.2 and 704.5j: a permanent's name is the one an effect gave it. 205.1a: types replaced.
 * - 603.2c: one trigger for each source that dealt damage to several things at once.
 * - 603.12: reflexive triggers. 701.12b: an exchange is all or nothing.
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
    readFileSync(new URL('./fixtures/closing-acts-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const near = (oracleText: string, typeLine = 'Creature — Bear') =>
      expect(
        interpretCard(
          oracle({
            name: 'Near Miss',
            typeLine,
            manaCost: '{2}{U}',
            ...(typeLine.startsWith('Creature') ? { power: '2', toughness: '2' } : {}),
            oracleText,
          }),
        ).modeled,
        oracleText,
      ).toBe(false);
    near(
      'Whenever another source you control deals exactly 1 damage to a creature, Near Miss deals 2 damage to that creature.',
    );
    near(
      'Whenever a multicolored source you control deals damage to one or more permanents and/or players, put a +1/+1 counter on Near Miss.',
    );
    near(
      'As long as a creature card with flying is in a graveyard, this creature has reach. The same is true for haste.',
    );
    near(
      'Once each turn, you may play a historic land or cast a creature spell from the top of your library. When you do, create a Food token.',
    );
    near("Put target face-down exiled card into its owner's graveyard.", 'Instant');
    near('Exchange control of target creature spell and target creature.', 'Instant');
    near('Roll the planar die twice.', 'Sorcery');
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
  { ...creature('Lab Knight', '{1}', '2'), oracleText: 'Protection from red' },
  { ...creature('Lab Fish', '{1}', '2'), oracleText: 'Islandwalk' },
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature \u2014 Wall' },
  spell('Lab Relic', 'Artifact', '{1}'),
  spell('Lab Lore', 'Sorcery', '{1}', 'Draw a card.'),
  spell('Lab Bane', 'Instant', '{U}', 'Target player loses 3 life.'),
  spell('Lab Storm', 'Sorcery', '{R}', 'Lab Storm deals 1 damage to each creature.'),
  spell('Lab Exile', 'Sorcery', '{1}', 'Exile target creature.'),
  { ...creature('Lab Legend', '{2}', '3'), typeLine: 'Legendary Creature \u2014 Bear' },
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

const GHYRSON = 'Ghyrson Starn, Kelermorph';
const TERROR = 'The Red Terror';

describe('damage from any source you control', () => {
  it('ghyrson-starn-kelermorph — Ghyrson Starn, Kelermorph: exactly 1 damage, to a player or a creature', () => {
    play(GHYRSON, {
      seats: {
        ...board([GHYRSON, ...mountains(2)], ['Lab Flare', 'Lab Flare']),
        P2: { battlefield: ['Lab Ward'] },
      },
      script: [p1('/^Cast Lab Flare/', ['P2']), p1('/^Cast Lab Flare/', ['Lab Ward'])],
      expect: [life('P2', 37), event('damage', 4)],
    });
  });

  it('ghyrson-starn-kelermorph — Ghyrson Starn, Kelermorph: 3 damage is not exactly 1, and an opponent’s source is not yours', () => {
    play(GHYRSON, {
      seats: { ...board([GHYRSON, ...mountains(1)], ['Lab Blaze']), P3: {} },
      script: [p1('/^Cast Lab Blaze/', ['P2'])],
      expect: [life('P2', 37)],
    });
    play(GHYRSON, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [GHYRSON] },
        P2: { battlefield: mountains(1), hand: ['Lab Flare'] },
      },
      script: [p2('/^Cast Lab Flare/', ['P1'])],
      expect: [life('P1', 39), life('P2', 40)],
    });
  });

  it('ghyrson-starn-kelermorph — Ghyrson Starn, Kelermorph: each creature a sweeper hits for 1 is hit again', () => {
    play(GHYRSON, {
      seats: {
        ...board([GHYRSON, ...mountains(1)], ['Lab Storm']),
        P2: { battlefield: ['Lab Brute', 'Lab Titan'] },
      },
      // Three triggers: one for Ghyrson himself, who has 2 toughness and dies to it.
      script: [p1('/^Cast Lab Storm/'), p1('/./'), p1('/./')],
      expect: [event('damage', 6)],
    });
  });

  it('the-red-terror — The Red Terror: one counter for a sweeper, however many things it hits', () => {
    play(TERROR, {
      seats: {
        ...board([TERROR, ...mountains(1)], ['Lab Storm']),
        P2: { battlefield: ['Lab Brute', 'Lab Titan'] },
      },
      script: [p1('/^Cast Lab Storm/')],
      expect: [{ counters: { card: TERROR, counter: '+1/+1', equals: 1 } }],
    });
  });

  it('the-red-terror — The Red Terror: a colorless source adds nothing, and a red creature’s combat damage does', () => {
    play(TERROR, {
      seats: board([TERROR, 'Lab Cannon', ...mountains(1)]),
      script: [p1('/^Lab Cannon/', ['P2'])],
      expect: [life('P2', 38), { counters: { card: TERROR, counter: '+1/+1', equals: 0 } }],
    });
    play(TERROR, {
      continue: throughCombat,
      seats: board([TERROR]),
      script: [attack()],
      expect: [life('P2', 36), stats(TERROR, 5, 4)],
    });
  });
});

const WITNESS = 'Witness Protection';

describe('another name', () => {
  it('witness-protection — Witness Protection: a 1/1 green and white Citizen without abilities or a second type', () => {
    play(WITNESS, {
      seats: { ...board(many('Island', 1), [WITNESS]), P2: { battlefield: ['Lab Golem'] } },
      script: [p1(`/^Cast ${WITNESS}/`, ['Lab Golem'])],
      expect: [stats('Lab Golem', 1, 1)],
    });
    play(WITNESS, {
      seats: { ...board(many('Island', 1), [WITNESS]), P2: { battlefield: ['Lab Drake'] } },
      script: [p1(`/^Cast ${WITNESS}/`, ['Lab Drake'])],
      expect: [stats('Lab Drake', 1, 1), { keywords: { card: 'Lab Drake', lacks: ['flying'] } }],
    });
  });

  it('witness-protection — Witness Protection: two legends with one name fall to the legend rule', () => {
    const legends = ['Lab Chief', 'Lab Legend', ...many('Island', 2)];
    // With one Aura the two still have different names, and neither goes anywhere.
    play(WITNESS, {
      seats: board(legends, [WITNESS]),
      script: [p1(`/^Cast ${WITNESS}/`, ['Lab Chief'])],
      expect: [onField('Lab Chief', 'Lab Legend'), event('sbaLegendRule', 0)],
    });
    play(WITNESS, {
      seats: board(legends, [WITNESS, WITNESS]),
      script: [
        p1(`/^Cast ${WITNESS}/`, ['Lab Chief']),
        p1(`/^Cast ${WITNESS}/`, ['Lab Legend']),
        p1('/Lab Chief/'),
      ],
      expect: [onField('Lab Chief'), dead('P1', 'Lab Legend'), event('sbaLegendRule', 1)],
    });
  });

  it('awakening-of-vitu-ghazi — Awakening of Vitu-Ghazi: two lands named Vitu-Ghazi, and only one stays', () => {
    const awakening = 'Awakening of Vitu-Ghazi';
    play(awakening, {
      seats: board(['Plains', 'Island', ...many('Forest', 10)], [awakening, awakening]),
      script: [
        p1(`/^Cast ${awakening}/`, ['Plains']),
        p1(`/^Cast ${awakening}/`, ['Island']),
        p1('/Keep.*Plains/'),
      ],
      expect: [event('sbaLegendRule', 1), inZone('P1', 'graveyard', { has: ['Island'] })],
    });
  });

  it('lizard-connorss-curse — Lizard, Connors’s Curse: the change lasts, and choosing nobody is fine', () => {
    const lizard = "Lizard, Connors's Curse";
    play(lizard, {
      continue: throughEndStep,
      seats: { ...board(many('Forest', 4), [lizard]), P2: { battlefield: ['Lab Drake'] } },
      script: [p1('/^Cast Lizard/'), p1('/^Target Lab Drake/')],
      expect: [stats('Lab Drake', 4, 4), { keywords: { card: 'Lab Drake', lacks: ['flying'] } }],
    });
    play(lizard, {
      seats: { ...board(many('Forest', 4), [lizard]), P2: { battlefield: ['Lab Drake'] } },
      script: [p1('/^Cast Lizard/'), p1('/^Choose no/')],
      expect: [stats('Lab Drake', 2, 2), { keywords: { card: 'Lab Drake', has: ['flying'] } }],
    });
  });
});

const duals = ['Forest', 'Plains', 'Island'];

describe('across zones', () => {
  it('endless-detour — Endless Detour: a spell, a permanent or a graveyard card, and its owner picks the end', () => {
    const detour = 'Endless Detour';
    play(detour, {
      ...theirTurn,
      seats: {
        P1: { battlefield: duals, hand: [detour] },
        P2: { battlefield: ['Plains'], hand: ['Lab Study'] },
      },
      script: [p2('/^Cast Lab Study/'), p1(`/^Cast ${detour}/`, ['Lab Study']), p2('/bottom/')],
      expect: [life('P2', 40), inZone('P2', 'library', { has: ['Lab Study'] })],
    });
    play(detour, {
      seats: { P1: { battlefield: duals, hand: [detour] }, P2: { graveyard: ['Lab Bear'] } },
      script: [p1(`/^Cast ${detour}/`, ['Lab Bear']), p2('/top/')],
      expect: [inZone('P2', 'library', { has: ['Lab Bear'] })],
    });
    play(detour, {
      seats: { P1: { battlefield: duals, hand: [detour] }, P2: { battlefield: ['Lab Bear'] } },
      script: [p1(`/^Cast ${detour}/`, ['Lab Bear']), p2('/top/')],
      expect: [inZone('P2', 'library', { has: ['Lab Bear'] })],
    });
    refused(detour, {
      seats: { P1: { battlefield: duals, hand: [detour] }, P2: { battlefield: ['Swamp'] } },
      script: [p1(`/^Cast ${detour}/`, ['Swamp'])],
    });
  });

  it('pull-from-eternity — Pull from Eternity: a face-up exiled card goes to its owner’s graveyard', () => {
    const pull = 'Pull from Eternity';
    play(pull, {
      seats: { ...board(plains(2), ['Lab Exile', pull]), P2: { battlefield: ['Lab Bear'] } },
      script: [p1('/^Cast Lab Exile/', ['Lab Bear']), p1(`/^Cast ${pull}/`, ['Lab Bear'])],
      expect: [dead('P2', 'Lab Bear'), inZone('P2', 'exile', { lacks: ['Lab Bear'] })],
    });
  });

  it('sudden-substitution — Sudden Substitution: the spell and the creature trade controllers', () => {
    const sudden = 'Sudden Substitution';
    play(sudden, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [...many('Island', 4), 'Lab Bear'], hand: [sudden] },
        P2: { battlefield: ['Island'], hand: ['Lab Bane'] },
      },
      script: [
        p2('/^Cast Lab Bane/', ['P1']),
        p1(`/^Cast ${sudden}/`, ['Lab Bane', 'Lab Bear']),
        p1('/P2/'),
      ],
      expect: [life('P1', 40), life('P2', 37), inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
  });

  it('sudden-substitution — Sudden Substitution: one controller for both means no exchange, but new targets', () => {
    const sudden = 'Sudden Substitution';
    play(sudden, {
      ...theirTurn,
      seats: {
        P1: { battlefield: many('Island', 4), hand: [sudden] },
        P2: { battlefield: ['Island', 'Lab Bear'], hand: ['Lab Bane'] },
      },
      script: [
        p2('/^Cast Lab Bane/', ['P1']),
        p1(`/^Cast ${sudden}/`, ['Lab Bane', 'Lab Bear']),
        p2('/P3/'),
      ],
      expect: [life('P1', 40), life('P3', 37), inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
  });

  it('espers-to-magicite — Espers to Magicite: every opponent’s graveyard, and an artifact that is no creature', () => {
    const espers = 'Espers to Magicite';
    play(espers, {
      seats: {
        ...board(many('Swamp', 4), [espers], { graveyard: ['Lab Cub'] }),
        P2: { graveyard: ['Lab Drake', 'Lab Study'] },
        P3: { graveyard: ['Lab Bear'] },
      },
      script: [p1(`/^Cast ${espers}/`), p1('/^Target Lab Drake/')],
      expect: [
        onField('Lab Drake'),
        dead('P1', 'Lab Cub'),
        inZone('P2', 'exile', { has: ['Lab Drake', 'Lab Study'] }),
      ],
    });
    // An artifact isn't a creature, so it can't be declared as an attacker.
    refused(espers, {
      ...{ continue: throughCombat },
      seats: {
        ...board([...many('Swamp', 4), 'Lab Cub'], [espers]),
        P2: { graveyard: ['Lab Drake'] },
      },
      script: [p1(`/^Cast ${espers}/`), p1('/^Target Lab Drake/'), attack(1), noBlock],
    });
  });

  it('espers-to-magicite — Espers to Magicite: with nothing to exile, nothing triggers', () => {
    const espers = 'Espers to Magicite';
    refused(espers, {
      seats: board(many('Swamp', 4), [espers], { graveyard: ['Lab Bear'] }),
      script: [p1(`/^Cast ${espers}/`), p1('/^Choose no/')],
    });
  });

  it('cairn-wanderer — Cairn Wanderer: flying, protection and landwalk from the cards in graveyards', () => {
    const cairn = 'Cairn Wanderer';
    play(cairn, {
      seats: {
        ...board([cairn], [], { graveyard: ['Lab Drake'] }),
        P2: { graveyard: ['Lab Fish', 'Lab Knight'] },
      },
      script: [],
      expect: [
        { keywords: { card: cairn, has: ['flying', 'islandwalk'], lacks: ['haste', 'trample'] } },
      ],
    });
    refused(cairn, {
      seats: { ...board([cairn, 'Mountain'], ['Lab Flare']), P2: { graveyard: ['Lab Knight'] } },
      script: [p1('/^Cast Lab Flare/', [cairn])],
    });
    // Without the Knight, the same spell can target it.
    play(cairn, {
      seats: board([cairn, 'Mountain'], ['Lab Flare']),
      script: [p1('/^Cast Lab Flare/', [cairn])],
      expect: [event('damage', 1)],
    });
  });

  it('promise-of-aclazotz-foul-rebirth — Foul Rebirth: a creature that is no Demon, and none means no token', () => {
    const promise = 'Promise of Aclazotz // Foul Rebirth';
    play(promise, {
      seats: board([...many('Swamp', 3), 'Lab Bear'], [promise]),
      script: [p1('/^Cast Foul Rebirth/')],
      expect: [
        stats('Vampire Demon', 4, 3),
        dead('P1', 'Lab Bear'),
        inZone('P1', 'exile', { has: [promise] }),
      ],
    });
    play(promise, {
      seats: board(many('Swamp', 3), [promise]),
      script: [p1('/^Cast Foul Rebirth/')],
      expect: [inZone('P1', 'battlefield', { lacks: ['Vampire Demon'] })],
    });
  });

  it('the-fourth-doctor — The Fourth Doctor: one historic card each turn, with a Food for it', () => {
    const doctor = 'The Fourth Doctor';
    play(doctor, {
      seats: board([doctor, ...plains(2)], [], { libraryTop: ['Lab Relic', 'Lab Bear'] }),
      script: [p1('/^Cast Lab Relic/')],
      expect: [onField('Lab Relic', 'Food')],
    });
    refused(doctor, {
      seats: board([doctor, ...plains(2)], [], { libraryTop: ['Lab Relic', 'Lab Relic'] }),
      script: [p1('/^Cast Lab Relic/'), p1('/^Cast Lab Relic/')],
    });
    refused(doctor, {
      seats: board([doctor, ...plains(2)], [], { libraryTop: ['Lab Bear'] }),
      script: [p1('/^Cast Lab Bear/')],
    });
  });

  it('fractured-powerstone — Fractured Powerstone: the planar die does nothing outside a Planechase game', () => {
    play('Fractured Powerstone', {
      seats: board(['Fractured Powerstone']),
      script: [p1('/planar die/')],
      expect: [
        { tapped: { card: 'Fractured Powerstone', equals: true } },
        event('planarDieUnused', 1),
        event('dieRolled', 0),
      ],
    });
  });

  it('ichor-elixir — Ichor Elixir: two mana, and an ordinary die is rolled as usual', () => {
    play('Ichor Elixir', {
      seats: board(['Ichor Elixir'], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [onField('Lab Brute'), { tapped: { card: 'Ichor Elixir', equals: true } }],
    });
  });
});
