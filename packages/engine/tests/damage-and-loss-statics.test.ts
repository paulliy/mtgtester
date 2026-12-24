/**
 * Damage prevention that does something besides, effects on a life total or on losing the game,
 * and activated abilities whose X is worked out as they are activated.
 *
 * - 104.3, 614.1a: "if you would lose the game, instead …".
 * - 119.7, 119.8: a life total that can't change can't be gained, lost or paid.
 * - 510.2, 615.5: damage dealt at the same time is one event for a prevention's other effect.
 * - 609.7: "a source of your choice" is chosen as the ability resolves.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(
      new URL('./fixtures/damage-and-loss-statics-oracle.json', import.meta.url),
      'utf8',
    ),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

const creature = (name: string, type: string, power = '2', oracleText = '', toughness = power) => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost: '{1}',
  power,
  toughness,
  oracleText,
});
const instant = (name: string, oracleText: string) => ({
  name,
  typeLine: 'Instant',
  manaCost: '{1}',
  oracleText,
});
const sorcery = (name: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine: 'Sorcery',
  manaCost,
  oracleText,
});
const support = [
  creature('Lab Bear', 'Bear'),
  creature('Lab Ogre', 'Ogre', '4'),
  creature('Lab Runner', 'Goblin', '1', 'Haste'),
  creature('Lab Elf', 'Elf', '1'),
  { ...creature('Lab Captain', 'Human', '3', '', '5'), typeLine: 'Legendary Creature — Human' },
  creature('Lab Pinger', 'Goblin', '1', '{T}: Lab Pinger deals 1 damage to any target.'),
  creature('Lab Martyr', 'Human', '1', 'Pay 2 life: You draw a card.'),
  instant('Lab Ray', 'Lab Ray deals 3 damage to any target.'),
  { ...instant('Lab Spark', 'Lab Spark deals 1 damage to any target.'), manaCost: '{R}' },
  sorcery('Lab Blast', 'Lab Blast deals 7 damage to any target.'),
  sorcery('Lab Sweep', 'Lab Sweep deals 2 damage to each creature.'),
  sorcery('Lab Toll', 'You lose 5 life.'),
  sorcery('Lab Study', 'Draw a card.'),
  sorcery('Lab Flood', 'Target player mills ten cards.'),
  sorcery('Lab Strike', 'Destroy target creature.'),
  sorcery('Lab Tome', 'You gain 5 life.', '{4}'),
  sorcery('Lab Quake', 'Lab Quake deals 7 damage to each player.'),
];

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<Pick<CardScenario, 'expect' | 'continue' | 'commanders' | 'manualMana' | 'turn' | 'end'>>;

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): ScenarioRun {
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
  const run = runScenario(file, scenario);
  expect(scenarioFailures(run, scenario)).toEqual([]);
  return run;
}
const p1 = (choose: string, ...targets: string[]) => ({
  player: 'P1' as const,
  choose,
  ...(targets.length === 0 ? {} : { targets }),
});
const wastes = (count: number): string[] => Array<string>(count).fill('Wastes');
const forests = (count: number): string[] => Array<string>(count).fill('Forest');
const mountains = (count: number): string[] => Array<string>(count).fill('Mountain');
const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const zone = (
  player: 'P1' | 'P2',
  name: 'hand' | 'battlefield' | 'graveyard' | 'exile',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone: name, ...facts } });
const combat = { continue: { throughCombat: true as const, toPostcombatMain: true as const } };
const UNUSED = /unused|does not answer|matches 0|no legal/i;

const swamps = (count: number): string[] => Array<string>(count).fill('Swamp');
/** The players who have lost the game by the end of a run. */
const losers = (run: ScenarioRun): string[] =>
  (run.engine.getState() as unknown as { players: { id: string; hasLost: boolean }[] }).players
    .filter((player) => player.hasLost)
    .map((player) => player.id);

describe('reading', () => {
  it.each(pins.map((card) => [card.name, card] as const))('reads all of %s', (_name, card) => {
    const def = interpretCard(card);
    expect(def.unmodeledReasons).toEqual([]);
    expect(def.modeled).toBe(true);
  });

  it.each([
    "Your opponents' life totals can't change.",
    'If you would win the game, instead exile this enchantment and your life total becomes 1.',
    'If damage would be dealt to this enchantment while it has a charge counter on it, prevent that damage and remove a charge counter from this enchantment.',
    'If you control an artifact, damage that would reduce your life total to less than 1 reduces it to 1 instead.',
    '{T}: The next time a source of your choice would deal damage to you this turn, prevent half that damage, rounded up.',
    '{T}: The next time a white source would deal damage this turn, prevent that damage.',
    '{T}: You may play target Goblin card from your graveyard without paying its mana cost.',
    '{1}, Exile two creature cards from graveyards: Draw a card.',
  ])('still refuses "%s"', (oracleText) => {
    const def = interpretCard({
      ...(pins[0] as OracleCard),
      oracleId: 'refused' as OracleCard['oracleId'],
      name: 'Lab Text',
      typeLine: 'Enchantment',
      oracleText,
    });
    expect(def.modeled).toBe(false);
  });
});

describe('damage prevention that does something besides', () => {
  it('Undergrowth Champion: one counter for damage dealt at the same time', () => {
    // Two blockers deal their damage together: all of it is prevented for a single counter.
    play('Undergrowth Champion', {
      seats: {
        P1: { battlefield: [{ card: 'Undergrowth Champion', counters: { '+1/+1': 2 } }] },
        P2: { battlefield: ['Lab Bear', 'Lab Ogre'] },
      },
      script: [
        p1('Declare attackers', 'P2'),
        {
          player: 'P2',
          choose: 'Declare blockers',
          targets: ['Undergrowth Champion', 'Undergrowth Champion'],
        },
        p1('/All 4 damage to Lab Bear/'),
      ],
      ...combat,
      expect: [stats('Undergrowth Champion', 3, 3)],
    });
  });

  it('Undergrowth Champion: no counter, no prevention', () => {
    play('Undergrowth Champion', {
      seats: { P1: { hand: ['Lab Ray'], battlefield: ['Undergrowth Champion', 'Wastes'] } },
      script: [p1('/^Cast Lab Ray/', 'Undergrowth Champion')],
      expect: [zone('P1', 'graveyard', { has: ['Undergrowth Champion'] })],
    });
  });

  it("Ugin's Conjurant: more damage than counters is still all prevented", () => {
    // Three damage takes both counters, and the 0/0 dies to its toughness, not to the damage.
    play("Ugin's Conjurant", {
      seats: {
        P1: {
          hand: ['Lab Ray'],
          battlefield: [{ card: "Ugin's Conjurant", counters: { '+1/+1': 2 } }, 'Wastes'],
        },
      },
      script: [p1('/^Cast Lab Ray/', "Ugin's Conjurant")],
      expect: [
        zone('P1', 'graveyard', { has: ["Ugin's Conjurant"] }),
        { event: { type: 'damagePrevented', payload: '/3/' } },
      ],
    });
  });

  it('Phyrexian Vindicator: one trigger for damage dealt at the same time', () => {
    play('Phyrexian Vindicator', {
      seats: {
        P1: { battlefield: ['Phyrexian Vindicator'] },
        P2: { battlefield: ['Lab Bear', 'Lab Ogre'] },
      },
      turn: { player: 'P2' },
      script: [
        { player: 'P2', choose: 'Declare attackers', targets: ['P1', '__no_attack__'] },
        p1('Declare blockers', 'Lab Bear'),
        p1('Targets for Phyrexian Vindicator', 'P2'),
      ],
      ...combat,
      expect: [life('P2', 38), life('P1', 40)],
    });
    // Two damage from the sweep triggers it once.
    play('Phyrexian Vindicator', {
      seats: { P1: { hand: ['Lab Sweep'], battlefield: ['Phyrexian Vindicator', 'Wastes'] } },
      script: [p1('/^Cast Lab Sweep/'), p1('Targets for Phyrexian Vindicator', 'P3')],
      expect: [life('P3', 38), stats('Phyrexian Vindicator', 5, 5)],
    });
  });

  it("Martyr's Cause: only the next time, and only that source", () => {
    const board = {
      P1: {
        hand: ['Lab Spark', 'Lab Spark'],
        battlefield: ["Martyr's Cause", 'Lab Bear', 'Lab Pinger', 'Mountain', 'Mountain'],
      },
    };
    const shield = [p1("/Martyr's Cause/", 'P1'), p1('/acrifice Lab Bear/'), p1('/^Lab Pinger$/')];
    // Another source's damage isn't prevented and leaves the shield up.
    play("Martyr's Cause", {
      seats: board,
      script: [...shield, p1('/^Cast Lab Spark/', 'P1'), p1('/^Lab Pinger/', 'P1')],
      expect: [life('P1', 39)],
    });
    // The same source is stopped once: the shield doesn't cover another player.
    play("Martyr's Cause", {
      seats: board,
      script: [...shield, p1('/^Lab Pinger/', 'P2')],
      expect: [life('P2', 39)],
    });
  });

  it('Penance: only a black or red source can be chosen', () => {
    // The colorless spell can't be chosen, so there is nothing to choose and nothing prevented.
    play('Penance', {
      seats: {
        P1: { hand: ['Lab Blast', 'Island'], battlefield: ['Penance', 'Wastes'] },
      },
      script: [p1('/^Cast Lab Blast/', 'P1'), p1('/Penance/')],
      expect: [life('P1', 33), zone('P1', 'hand', { lacks: ['Island'] })],
    });
  });

  it('Dark Sphere: half of 1 damage is nothing, and the shield is used', () => {
    play('Dark Sphere', {
      seats: { P1: { battlefield: ['Dark Sphere', 'Lab Pinger', 'Lab Bear'] } },
      script: [p1('/Dark Sphere/'), p1('/^Lab Pinger$/'), p1('/^Lab Pinger/', 'P1')],
      expect: [life('P1', 39)],
    });
  });

  it('Eiganjo Castle: the shield runs out', () => {
    // 2 of the first 3 damage is prevented; the next 3 arrives whole, for 4 in all.
    play('Eiganjo Castle', {
      seats: {
        P1: {
          hand: ['Lab Ray', 'Lab Blast'],
          battlefield: ['Eiganjo Castle', 'Plains', 'Wastes', 'Wastes', 'Lab Captain'],
        },
      },
      script: [p1('/Eiganjo Castle/', 'Lab Captain'), p1('/^Cast Lab Blast/', 'Lab Captain')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Captain'] })],
    });
  });
});

describe('life totals and losing the game', () => {
  const dying = (battlefield: string[]) => ({
    P1: { life: 4, hand: ['Lab Blast'], battlefield: [...battlefield, 'Wastes'] },
  });
  const blastMe = p1('/^Cast Lab Blast/', 'P1');

  it('Worship: without a creature the damage is lethal', () => {
    const run = play('Worship', {
      seats: dying(['Worship']),
      script: [blastMe],
    });
    expect(losers(run)).toEqual(['P1']);
  });

  it('Worship: it stops damage, not life loss', () => {
    play('Worship', {
      seats: {
        P1: {
          life: 6,
          hand: ['Lab Blast', 'Lab Toll'],
          battlefield: ['Worship', 'Lab Bear', 'Wastes', 'Wastes'],
        },
      },
      script: [p1('/^Cast Lab Toll/'), blastMe],
      expect: [life('P1', 1)],
    });
    const run = play('Worship', {
      seats: {
        P1: { life: 4, hand: ['Lab Toll'], battlefield: ['Worship', 'Lab Bear', 'Wastes'] },
      },
      script: [p1('/^Cast Lab Toll/')],
    });
    expect(losers(run)).toEqual(['P1']);
  });

  it("Platinum Emperion: life can't be paid", () => {
    expect(() =>
      play('Platinum Emperion', {
        seats: { P1: { battlefield: ['Platinum Emperion', 'Lab Martyr'] } },
        script: [p1('/Lab Martyr/')],
      }),
    ).toThrow(UNUSED);
    play('Platinum Emperion', {
      seats: { P1: { battlefield: ['Lab Martyr'] }, P2: { battlefield: ['Platinum Emperion'] } },
      script: [p1('/Lab Martyr/')],
      expect: [life('P1', 38)],
    });
  });

  it('Exquisite Archangel: an empty library is replaced too', () => {
    // The draw from an empty library would lose the game; it isn't drawn from again.
    play('Exquisite Archangel', {
      seats: {
        P1: {
          life: 20,
          hand: [...Array<string>(3).fill('Lab Flood'), 'Lab Study'],
          battlefield: ['Exquisite Archangel', ...wastes(4)],
        },
      },
      script: [
        ...Array.from({ length: 3 }, () => p1('/^Cast Lab Flood/', 'P1')),
        p1('/^Cast Lab Study/'),
      ],
      expect: [life('P1', 40), zone('P1', 'exile', { has: ['Exquisite Archangel'] })],
    });
  });

  it('Exquisite Archangel: it replaces the loss of its controller only', () => {
    const run = play('Exquisite Archangel', {
      seats: {
        P1: { hand: ['Lab Quake'], battlefield: ['Exquisite Archangel', 'Wastes'] },
        P2: { life: 3 },
      },
      script: [p1('/^Cast Lab Quake/')],
      expect: [life('P1', 33), zone('P1', 'battlefield', { has: ['Exquisite Archangel'] })],
    });
    expect(losers(run)).toEqual(['P2']);
  });

  it('The Golden Throne: its controller picks one replacement', () => {
    play('The Golden Throne', {
      seats: dying(['The Golden Throne', 'Exquisite Archangel']),
      script: [blastMe, p1('/Exile The Golden Throne/')],
      expect: [life('P1', 1), zone('P1', 'battlefield', { has: ['Exquisite Archangel'] })],
    });
  });
});

describe('X worked out as the ability is activated', () => {
  it('Beguiler of Wills: the bound is checked again on resolution', () => {
    const seats = {
      P1: { hand: ['Lab Ray'], battlefield: ['Beguiler of Wills', 'Lab Elf', 'Wastes'] },
      P2: { battlefield: ['Lab Bear', 'Lab Ogre'] },
    };
    expect(() =>
      play('Beguiler of Wills', { seats, script: [p1('/Beguiler of Wills/', 'Lab Ogre')] }),
    ).toThrow(UNUSED);
    // With the Elf gone in response only one creature is left, and power 2 is too much.
    play('Beguiler of Wills', {
      seats,
      script: [p1('/Beguiler of Wills/', 'Lab Bear'), p1('/^Cast Lab Ray/', 'Lab Elf')],
      expect: [zone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
  });

  it('Agility Bobblehead: X is fixed on activation', () => {
    // One Bobblehead takes one target; two take two.
    expect(() =>
      play('Agility Bobblehead', {
        seats: {
          P1: { battlefield: ['Agility Bobblehead', 'Lab Bear', 'Lab Ogre', ...wastes(3)] },
        },
        script: [p1('/Agility Bobblehead/'), p1('/Lab Bear/'), p1('/Lab Ogre/')],
      }),
    ).toThrow(UNUSED);
    play('Agility Bobblehead', {
      seats: {
        P1: {
          battlefield: [
            'Agility Bobblehead',
            'Luck Bobblehead',
            'Lab Bear',
            'Lab Ogre',
            ...wastes(3),
          ],
        },
      },
      script: [p1('/Agility Bobblehead/'), p1('/Lab Bear/'), p1('/Lab Ogre/')],
      expect: [
        { keywords: { card: 'Lab Bear', has: ['haste'] } },
        { keywords: { card: 'Lab Ogre', has: ['haste'] } },
      ],
    });
  });

  it('Agility Bobblehead: a creature with haste can block', () => {
    play('Agility Bobblehead', {
      seats: {
        P1: { battlefield: ['Agility Bobblehead', 'Lab Bear', ...wastes(3)] },
        P2: { battlefield: ['Lab Runner', 'Lab Elf'] },
      },
      script: [
        p1('/Agility Bobblehead/'),
        p1('/Lab Bear/'),
        p1('Declare attackers', 'P2'),
        { player: 'P2', choose: 'Declare blockers', targets: ['Lab Bear'] },
      ],
      ...combat,
      expect: [life('P2', 40), zone('P2', 'graveyard', { has: ['Lab Runner'] })],
    });
  });

  it('Luck Bobblehead: seven dice, and seven 6s win the game', () => {
    const def = interpretCard(pins.find((card) => card.name === 'Luck Bobblehead') as OracleCard);
    const roll = def.activatedAbilities[0]?.ability.effects[0];
    expect(roll).toMatchObject({
      op: 'rollDice',
      sides: 6,
      winIfRolled: { result: 6, times: 7 },
    });
    play('Luck Bobblehead', {
      seats: { P1: { battlefield: ['Luck Bobblehead', 'Wastes'] } },
      script: [p1('/Luck Bobblehead/')],
      expect: [{ event: { type: 'dieRolled', count: 1 } }],
    });
  });

  it('Perception Bobblehead: nothing over mana value 3', () => {
    expect(() =>
      play('Perception Bobblehead', {
        seats: {
          P1: { battlefield: ['Perception Bobblehead', ...wastes(3)], libraryTop: ['Lab Tome'] },
        },
        script: [p1('/Perception Bobblehead/'), p1('/^Cast Lab Tome/')],
      }),
    ).toThrow(UNUSED);
  });
});

describe('costs and choices', () => {
  it('Hex Parasite: fewer than X, and counters of different kinds', () => {
    play('Hex Parasite', {
      seats: {
        P1: { battlefield: ['Hex Parasite', ...swamps(5)] },
        P2: { battlefield: [{ card: 'Lab Bear', counters: { '+1/+1': 1, stun: 2 } }] },
      },
      script: [
        p1('/Hex Parasite.*X=4/', 'Lab Bear'),
        p1('/Remove a stun counter/'),
        p1('/Remove a \\+1\\/\\+1 counter/'),
        p1('/Remove no more/'),
      ],
      expect: [
        stats('Hex Parasite', 3, 1),
        { counters: { card: 'Lab Bear', counter: 'stun', equals: 1 } },
      ],
    });
  });

  it('Elven Passage: an Elf card can be revealed, or not', () => {
    const seats = {
      P1: { hand: ['Lab Elf'], battlefield: ['Elven Passage'], libraryTop: ['Forest'] },
    };
    const script = [p1('/Elven Passage/'), p1('/Forest/')];
    play('Elven Passage', {
      seats,
      script: [...script, p1('/^Reveal/')],
      expect: [{ tapped: { card: 'Forest', equals: false } }],
    });
    play('Elven Passage', {
      seats,
      script: [...script, p1("/^Don't|^Decline/")],
      expect: [{ tapped: { card: 'Forest', equals: true } }],
    });
  });

  it('Elven Passage: no Elf, no untap', () => {
    play('Elven Passage', {
      seats: { P1: { battlefield: ['Elven Passage', 'Lab Bear'], libraryTop: ['Forest'] } },
      script: [p1('/Elven Passage/'), p1('/Forest/')],
      expect: [{ tapped: { card: 'Forest', equals: true } }, life('P1', 39)],
    });
  });

  it('Lena, Selfless Champion: power equal to hers is not less', () => {
    play('Lena, Selfless Champion', {
      seats: {
        P1: {
          battlefield: [
            { card: 'Lena, Selfless Champion', counters: { '+1/+1': 1 } },
            'Lab Captain',
            'Lab Ogre',
          ],
        },
      },
      script: [p1('/^Lena/')],
      expect: [
        { keywords: { card: 'Lab Captain', has: ['indestructible'] } },
        { keywords: { card: 'Lab Ogre', lacks: ['indestructible'] } },
      ],
    });
  });

  it('Night Soil: both cards come from the same graveyard', () => {
    const board = { battlefield: ['Night Soil', 'Wastes'] };
    expect(() =>
      play('Night Soil', {
        seats: {
          P1: { ...board, graveyard: ['Lab Bear'] },
          P2: { graveyard: ['Lab Ogre', 'Forest'] },
        },
        script: [p1('/Night Soil/')],
      }),
    ).toThrow(UNUSED);
    // Once one of P2's cards is taken, the other has to be P2's too.
    play('Night Soil', {
      seats: {
        P1: { ...board, graveyard: ['Lab Bear', 'Lab Runner'] },
        P2: { graveyard: ['Lab Ogre', 'Lab Elf'] },
      },
      script: [p1('/Night Soil/'), p1('/Exile Lab Ogre/')],
      expect: [
        zone('P2', 'exile', { has: ['Lab Ogre', 'Lab Elf'] }),
        zone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Runner'] }),
      ],
    });
  });

  it('Gristle Glutton: an empty hand draws nothing', () => {
    play('Gristle Glutton', {
      seats: { P1: { battlefield: ['Gristle Glutton', 'Lab Bear'], libraryTop: ['Swamp'] } },
      script: [p1('/Gristle Glutton/'), p1('/Blight Lab Bear/')],
      expect: [stats('Lab Bear', 1, 1), zone('P1', 'hand', { lacks: ['Swamp'] })],
    });
  });
});
