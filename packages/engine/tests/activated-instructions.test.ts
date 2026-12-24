/**
 * One-off activated abilities whose sentences refer back to a cost, a target or each other.
 *
 * - 115.7, 601.2c: targets that depend on one another are offered only in legal pairs.
 * - 118.8, 608.2h: "the sacrificed creature" and "the discarded card" are the object that paid the
 *   cost, as it last existed.
 * - 305.7: a land that becomes a basic land type loses its other abilities.
 * - 601.2f: "costs {X} less", with X worked out once.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';
import { oracle } from './fixtures';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/activated-instructions-oracle.json', import.meta.url), 'utf8'),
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
const support = [
  creature('Lab Bear', 'Bear'),
  creature('Lab Elf', 'Elf', '1'),
  { ...creature('Lab Elder', 'Elf Druid', '3'), manaCost: '{1}{G}' },
  { ...creature('Lab Ogre', 'Ogre', '3'), manaCost: '{1}{R}' },
  { ...creature('Lab Titan', 'Giant', '6'), manaCost: '{4}{G}{G}' },
  creature('Lab Zombie', 'Zombie'),
  creature('Lab Wizard', 'Human Wizard', '1'),
  {
    ...creature('Lab Captain', 'Human Soldier', '3'),
    typeLine: 'Legendary Creature — Human',
    manaCost: '{W}',
  },
  { ...creature('Lab Relic', 'Construct', '1'), typeLine: 'Artifact Creature — Construct' },
  {
    name: 'Lab Rock',
    typeLine: 'Artifact',
    manaCost: '{1}',
    oracleText: '{T}: Add {C}{C}.',
  },
  { name: 'Lab Gem', typeLine: 'Artifact', manaCost: '{2}', oracleText: '' },
  {
    name: 'Lab Halo',
    typeLine: 'Enchantment — Aura',
    manaCost: '{W}',
    oracleText: 'Enchant creature\nEnchanted creature gets +1/+1.',
  },
  instant('Lab Ray', 'Lab Ray deals 1 damage to any target.'),
  { ...instant('Lab Scorch', 'Lab Scorch deals 1 damage to any target.'), manaCost: '{R}' },
  { ...instant('Lab Frost', 'Lab Frost deals 1 damage to any target.'), manaCost: '{W}' },
  { name: 'Lab Tale', typeLine: 'Sorcery', manaCost: '{1}', oracleText: 'You gain 5 life.' },
  { name: 'Lab Choir', typeLine: 'Sorcery', manaCost: '{4}{W}', oracleText: 'You gain 7 life.' },
  { name: 'Lab Spark', typeLine: 'Sorcery', manaCost: '{2}{R}', oracleText: 'You gain 1 life.' },
  { name: 'Lab Toll', typeLine: 'Sorcery', manaCost: '{1}', oracleText: 'You lose 2 life.' },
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

describe('reading', () => {
  it.each(pins.map((card) => [card.name, card] as const))('reads all of %s', (_name, card) => {
    const def = interpretCard(card);
    expect(def.unmodeledReasons).toEqual([]);
    expect(def.modeled).toBe(true);
  });

  it.each([
    // Nothing here is "the sacrificed creature", or more than one thing is.
    '{3}: Create two tokens that are copies of the sacrificed creature.',
    '{T}, Sacrifice two other creatures: Create two tokens that are copies of the sacrificed creature.',
    // Only the printed wordings are read.
    '{T}: Move two counters from target permanent you control onto a second target permanent.',
    '{T}: You may play the exiled card without paying its mana cost if you attacked with three or more creatures this turn.',
    '{T}: Target player mills three cards. If two cards that share a color were milled this way, repeat this process.',
    '{T}: Choose target artifact card in your graveyard. You may cast that card next turn.',
  ])('still refuses "%s"', (oracleText) => {
    const def = interpretCard(
      oracle({ name: 'Lab Refusal', typeLine: 'Creature — Human', oracleText }),
    );
    expect(def.modeled).toBe(false);
  });
});

describe('the object that paid the cost (CR 608.2h)', () => {
  it('Cleaver Skaab copies printed values, not counters', () => {
    const run = play('Cleaver Skaab', {
      seats: {
        P1: {
          battlefield: [
            'Cleaver Skaab',
            { card: 'Lab Zombie', counters: { '+1/+1': 3 } },
            ...wastes(3),
          ],
        },
      },
      script: [p1('/Cleaver Skaab/')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Zombie'] })],
    });
    const copies = (
      run.engine.getState() as unknown as {
        battlefield: { name: string; isToken: boolean; counters: object }[];
      }
    ).battlefield.filter(({ name }) => name === 'Lab Zombie');
    expect(copies.map(({ isToken, counters }) => ({ isToken, counters }))).toEqual([
      { isToken: true, counters: {} },
      { isToken: true, counters: {} },
    ]);
  });

  it('Pyre of Heroes offers only a matching type and mana value', () => {
    const seats = {
      P1: {
        battlefield: ['Pyre of Heroes', 'Lab Elf', ...wastes(2)],
        libraryTop: ['Lab Ogre', 'Lab Titan', 'Lab Elder'],
      },
    };
    play('Pyre of Heroes', {
      seats,
      script: [p1('/Pyre of Heroes/'), p1('/Lab Elder/')],
      expect: [zone('P1', 'battlefield', { has: ['Lab Elder'] })],
    });
    // Lab Ogre has the mana value but shares no type; Lab Titan has neither.
    for (const other of ['Lab Ogre', 'Lab Titan'])
      expect(() =>
        play('Pyre of Heroes', {
          seats,
          script: [p1('/Pyre of Heroes/'), p1(`/${other}/`)],
        }),
      ).toThrow(UNUSED);
  });

  it('Moria Scavenger: a land card gives no Army', () => {
    play('Moria Scavenger', {
      seats: {
        P1: { hand: ['Forest'], battlefield: ['Moria Scavenger'], libraryTop: ['Island'] },
      },
      script: [p1('/Moria Scavenger/')],
      expect: [
        zone('P1', 'hand', { has: ['Island'] }),
        zone('P1', 'battlefield', { lacks: ['Orc Army'] }),
      ],
    });
  });

  it('Wonderscape Sage: a basic land means a discard', () => {
    play('Wonderscape Sage', {
      seats: { P1: { battlefield: ['Wonderscape Sage', 'Forest'], libraryTop: ['Island'] } },
      script: [p1('/Wonderscape Sage/'), p1('/Island/')],
      expect: [
        zone('P1', 'hand', { has: ['Forest'], lacks: ['Island'] }),
        zone('P1', 'graveyard', { has: ['Island'] }),
      ],
    });
  });
});

describe('targets that depend on each other (CR 601.2c)', () => {
  it('Goblin Welder: the card must be in that player’s graveyard', () => {
    const seats = {
      P1: { battlefield: ['Goblin Welder', 'Lab Gem'], graveyard: ['Lab Bear'] },
      P2: { battlefield: ['Lab Relic'], graveyard: ['Grindstone'] },
    };
    expect(() =>
      play('Goblin Welder', { seats, script: [p1('/Goblin Welder/', 'Lab Gem', 'Grindstone')] }),
    ).toThrow(UNUSED);
    // P2 sacrifices and returns their own cards.
    play('Goblin Welder', {
      seats,
      script: [p1('/Goblin Welder/', 'Lab Relic', 'Grindstone')],
      expect: [
        zone('P2', 'battlefield', { has: ['Grindstone'], lacks: ['Lab Relic'] }),
        zone('P2', 'graveyard', { has: ['Lab Relic'] }),
        zone('P1', 'battlefield', { has: ['Lab Gem'] }),
      ],
    });
  });

  it('Goblin Welder: nothing happens once a target is gone', () => {
    play('Goblin Welder', {
      seats: {
        P1: {
          hand: ['Lab Ray'],
          battlefield: ['Goblin Welder', 'Lab Relic', 'Wastes'],
          graveyard: ['Lab Gem'],
        },
      },
      script: [p1('/Goblin Welder/', 'Lab Relic', 'Lab Gem'), p1('/^Cast Lab Ray/', 'Lab Relic')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Relic', 'Lab Gem'] })],
    });
  });

  it('Nesting Grounds: the controller picks the kind of counter', () => {
    play('Nesting Grounds', {
      seats: {
        P1: {
          battlefield: [
            'Nesting Grounds',
            { card: 'Lab Bear', counters: { '+1/+1': 2, stun: 1 } },
            'Lab Elf',
            'Wastes',
          ],
        },
      },
      script: [p1('/Nesting Grounds.*Move/', 'Lab Bear', 'Lab Elf'), p1('/Move a .1..1 counter/')],
      expect: [
        stats('Lab Bear', 3, 3),
        stats('Lab Elf', 2, 2),
        { counters: { card: 'Lab Bear', counter: 'stun', equals: 1 } },
      ],
    });
  });

  it('Priest of Forgotten Gods: several players, and none at all', () => {
    const seats = {
      P1: {
        battlefield: ['Priest of Forgotten Gods', 'Lab Bear', 'Lab Elf'],
        libraryTop: ['Island'],
      },
      P2: { battlefield: ['Lab Ogre'] },
    };
    play('Priest of Forgotten Gods', {
      seats,
      // P3 has no creature and still loses life.
      script: [
        p1('/Priest of Forgotten Gods/'),
        p1('Target P2'),
        p1('Target P3'),
        p1('Choose no more targets'),
      ],
      expect: [
        life('P2', 38),
        life('P3', 38),
        zone('P2', 'graveyard', { has: ['Lab Ogre'] }),
        zone('P1', 'hand', { has: ['Island'] }),
      ],
    });
    play('Priest of Forgotten Gods', {
      seats,
      script: [p1('/Priest of Forgotten Gods/'), p1('Choose no more targets')],
      expect: [life('P2', 40), zone('P1', 'hand', { has: ['Island'] })],
    });
  });
});

describe('searching and revealing', () => {
  it('Instrument of the Bards: no Treasure for a nonlegendary card', () => {
    play('Instrument of the Bards', {
      seats: {
        P1: {
          battlefield: [
            { card: 'Instrument of the Bards', counters: { harmony: 1 } },
            ...forests(4),
          ],
          libraryTop: ['Lab Elf', 'Lab Titan'],
        },
      },
      script: [p1('/Instrument of the Bards/'), p1('/Lab Elf/')],
      expect: [
        zone('P1', 'hand', { has: ['Lab Elf'] }),
        zone('P1', 'battlefield', { lacks: ['Treasure'] }),
      ],
    });
  });

  it('Oriq Loremage: no counter for another card', () => {
    play('Oriq Loremage', {
      seats: { P1: { battlefield: ['Oriq Loremage'], libraryTop: ['Lab Bear'] } },
      script: [p1('/Oriq Loremage/'), p1('/Lab Bear/')],
      expect: [stats('Oriq Loremage', 3, 3), zone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
  });

  it('Axgard Armory: either kind alone', () => {
    // The Aura is declined, and one card of the other kind can still be found.
    play('Axgard Armory', {
      seats: {
        P1: {
          battlefield: ['Axgard Armory', ...Array<string>(4).fill('Plateau')],
          libraryTop: ['Lab Halo', 'Vorpal Sword'],
        },
      },
      script: [
        p1('/Axgard Armory.*Search/'),
        p1('/fail|decline|nothing|stop/i'),
        p1('/Vorpal Sword/'),
      ],
      expect: [zone('P1', 'hand', { has: ['Vorpal Sword'], lacks: ['Lab Halo'] })],
    });
  });

  it('Loot counts your lands as the ability resolves', () => {
    const seats = {
      P1: {
        battlefield: ['Loot, Exuberant Explorer', ...forests(6)],
        libraryTop: ['Lab Titan', 'Lab Bear'],
      },
    };
    play('Loot, Exuberant Explorer', {
      seats,
      script: [p1('/Loot.*Look/'), p1('/Lab Titan/')],
      expect: [zone('P1', 'battlefield', { has: ['Lab Titan'] })],
    });
    // Six lands' worth of mana from fewer lands: a mana value of 6 is too much for five.
    expect(() =>
      play('Loot, Exuberant Explorer', {
        seats: {
          P1: {
            battlefield: ['Loot, Exuberant Explorer', ...forests(5), 'Lab Rock'],
            libraryTop: ['Lab Titan', 'Lab Bear'],
          },
        },
        script: [p1('/Loot.*Look/'), p1('/Lab Titan/')],
      }),
    ).toThrow(UNUSED);
  });

  it('Grindstone stops at colorless cards', () => {
    play('Grindstone', {
      seats: {
        P1: { battlefield: ['Grindstone', ...wastes(3)] },
        P2: { libraryTop: ['Lab Gem', 'Lab Gem', 'Lab Bear'] },
      },
      script: [p1('/Grindstone/', 'P2')],
      expect: [zone('P2', 'graveyard', { has: ['Lab Gem'], lacks: ['Lab Bear'] })],
    });
  });

  it('Goblin Charbelcher: any other land is not doubled', () => {
    play('Goblin Charbelcher', {
      seats: {
        P1: {
          battlefield: ['Goblin Charbelcher', ...wastes(3)],
          libraryTop: ['Lab Bear', 'Lab Gem', 'Forest'],
        },
      },
      script: [p1('/Goblin Charbelcher/', 'P2'), p1('/Keep the current bottom order/')],
      expect: [life('P2', 38)],
    });
  });

  it('Chaos Wand: a card not cast goes to the bottom of its library', () => {
    play('Chaos Wand', {
      seats: {
        P1: { battlefield: ['Chaos Wand', ...wastes(4)] },
        P2: { libraryTop: ['Island', 'Lab Tale'] },
      },
      script: [p1('/Chaos Wand/', 'P2'), p1("/Don't cast it/")],
      expect: [
        life('P1', 40),
        zone('P2', 'exile', { lacks: ['Island', 'Lab Tale'] }),
        zone('P2', 'graveyard', { lacks: ['Lab Tale'] }),
      ],
    });
  });
});

describe('for the turn', () => {
  it('Emry: the card is cast for its cost, only this turn', () => {
    const emry = 'Emry, Lurker of the Loch';
    const cast = [p1('/Emry.*Choose target/', 'Lab Gem'), p1('/^Cast Lab Gem/')];
    // One Wastes can't pay {2}.
    expect(() =>
      play(emry, {
        seats: { P1: { battlefield: [emry, 'Wastes'], graveyard: ['Lab Gem'] } },
        script: cast,
      }),
    ).toThrow(UNUSED);
    // Without the ability the card can't be cast from there at all.
    expect(() =>
      play(emry, {
        seats: { P1: { battlefield: [emry, ...wastes(2)], graveyard: ['Lab Gem'] } },
        script: [p1('/^Cast Lab Gem/')],
      }),
    ).toThrow(UNUSED);
  });

  it('Will, Scion of Peace: X is fixed as the ability resolves', () => {
    const will = 'Will, Scion of Peace';
    // Lab Tale gains 5 life before Will's ability, so {4}{W} costs {W}.
    play(will, {
      seats: {
        P1: { hand: ['Lab Tale', 'Lab Choir'], battlefield: [will, 'Wastes', 'Plains'] },
      },
      script: [p1('/^Cast Lab Tale/'), p1('/Will, Scion/'), p1('/^Cast Lab Choir/')],
      expect: [life('P1', 52)],
    });
    // Gained afterwards, it reduces nothing.
    expect(() =>
      play(will, {
        seats: {
          P1: { hand: ['Lab Tale', 'Lab Choir'], battlefield: [will, 'Wastes', 'Plains'] },
        },
        script: [p1('/Will, Scion/'), p1('/^Cast Lab Tale/'), p1('/^Cast Lab Choir/')],
      }),
    ).toThrow(UNUSED);
  });

  it('Kaza, Roil Chaser: only the next spell', () => {
    const kaza = 'Kaza, Roil Chaser';
    const field = (mountains: number) => [
      kaza,
      'Lab Wizard',
      ...Array<string>(mountains).fill('Mountain'),
    ];
    const script = [p1('/Kaza, Roil/'), p1('/^Cast Lab Spark/'), p1('/^Cast Lab Spark/')];
    play(kaza, {
      seats: { P1: { hand: ['Lab Spark', 'Lab Spark'], battlefield: field(4) } },
      script,
      expect: [life('P1', 42)],
    });
    expect(() =>
      play(kaza, {
        seats: { P1: { hand: ['Lab Spark', 'Lab Spark'], battlefield: field(3) } },
        script,
      }),
    ).toThrow(UNUSED);
  });

  it('Willowdusk, Essence Seer: life lost can be the greater', () => {
    play('Willowdusk, Essence Seer', {
      seats: {
        P1: {
          hand: ['Lab Toll'],
          battlefield: ['Willowdusk, Essence Seer', 'Lab Bear', ...wastes(2)],
        },
      },
      script: [p1('/^Cast Lab Toll/'), p1('/Willowdusk/', 'Lab Bear')],
      expect: [stats('Lab Bear', 4, 4)],
    });
  });

  it('Elsewhere Flask: the lands lose their other mana', () => {
    expect(() =>
      play('Elsewhere Flask', {
        seats: { P1: { hand: ['Lab Spark'], battlefield: ['Elsewhere Flask', ...mountains(3)] } },
        script: [p1('/Elsewhere Flask/'), p1('/Island/'), p1('/^Cast Lab Spark/')],
      }),
    ).toThrow(UNUSED);
  });

  it('Diamond City: one creature is not enough', () => {
    expect(() =>
      play('Diamond City', {
        seats: {
          P1: {
            hand: ['Lab Bear'],
            battlefield: [{ card: 'Diamond City', counters: { shield: 1 } }, 'Wastes'],
          },
        },
        script: [p1('/^Cast Lab Bear/'), p1('/Diamond City.*Move/', 'Lab Bear')],
      }),
    ).toThrow(UNUSED);
  });

  it('Windbrisk Heights: three different attackers this turn', () => {
    const run = (attackers: number) =>
      play('Windbrisk Heights', {
        seats: {
          P1: {
            hand: ['Windbrisk Heights'],
            libraryTop: ['Lab Tale', 'Island', 'Swamp', 'Forest'],
            battlefield: [...Array<string>(3).fill('Lab Bear'), 'Plains', 'Amulet of Vigor'],
          },
        },
        script: [
          p1('/Windbrisk Heights/'),
          p1('/Hideaway/'),
          p1('/Lab Tale/'),
          {
            player: 'P1' as const,
            choose: 'Declare attackers',
            targets: [0, 1, 2].map((i) => (i < attackers ? 'P2' : '__no_attack__')),
          },
          p1('/Windbrisk Heights.*play the exiled/'),
          p1('/Lab Tale|yes|play/i'),
        ],
        ...combat,
        expect: [life('P1', 45)],
      });
    run(3);
    expect(() => run(2)).toThrow(UNUSED);
  });

  it('Sly Instigator: unblockable on that player’s own turn', () => {
    const sly = 'Sly Instigator';
    const seats = {
      P1: { battlefield: [sly, 'Island'] },
      P2: { battlefield: ['Lab Bear'] },
      P3: { battlefield: ['Lab Ogre'] },
    };
    // P3 has a creature that could block, and is never asked to.
    play(sly, {
      seats,
      script: [
        p1('/Sly Instigator/', 'Lab Bear'),
        { player: 'P2' as const, choose: 'Declare attackers', targets: ['P3'] },
      ],
      continue: {
        throughNextTurn: true,
        throughCombat: true,
        toPostcombatMain: true,
        toEndStep: true,
      },
      expect: [life('P3', 38)],
    });
  });
});

describe('protection outside a color identity', () => {
  it("Commander's Plate: only colors outside the identity, and none without a commander", () => {
    const on = {
      card: "Commander's Plate",
      attachedTo: { player: 'P1' as const, card: 'Lab Captain' },
    };
    const seats = {
      P1: {
        hand: ['Lab Scorch', 'Lab Frost'],
        battlefield: ['Lab Captain', on, 'Mountain', 'Plains'],
      },
    };
    const commanders = { P1: ['Lab Captain'] };
    // The commander is white: a red spell can't target it, a white one can.
    expect(() =>
      play("Commander's Plate", {
        seats,
        commanders,
        script: [p1('/^Cast Lab Scorch/', 'Lab Captain')],
      }),
    ).toThrow(UNUSED);
    play("Commander's Plate", {
      seats,
      commanders,
      script: [p1('/^Cast Lab Frost/', 'Lab Captain')],
      expect: [stats('Lab Captain', 6, 6)],
    });
    play("Commander's Plate", {
      seats,
      script: [p1('/^Cast Lab Scorch/', 'Lab Captain')],
      expect: [stats('Lab Captain', 6, 6)],
    });
  });
});
