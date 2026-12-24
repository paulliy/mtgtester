/**
 * One-off activated abilities: what each does past its plain case.
 *
 * - 107.3a: X announced through a cost ("remove X time counters").
 * - 303.4f: a token copy of an Aura enters attached to something its controller chooses.
 * - 603.7: a delayed trigger that watches one creature, for this turn only.
 * - 607.2a: "exiled with" links two abilities of one permanent.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/one-off-activations-oracle.json', import.meta.url), 'utf8'),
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
const card = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const support = [
  creature('Lab Bear', 'Bear'),
  creature('Lab Ogre', 'Ogre', '4'),
  creature('Lab Bird', 'Bird', '1', 'Flying'),
  creature('Lab Herald', 'Cleric', '1', 'When this creature enters, you gain 5 life.'),
  { ...creature('Lab Imp', 'Devil', '2', '', '1'), manaCost: '{R}' },
  { ...creature('Lab Robot', 'Construct'), typeLine: 'Artifact Creature — Construct' },
  { ...creature('Lab Noble', 'Noble'), typeLine: 'Legendary Creature — Human Noble' },
  creature('Lab Dream', 'Nightmare', '3'),
  card('Lab Shrine', 'Enchantment', ''),
  card('Lab Garb', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature gets +1/+1.'),
  card('Lab Orb', 'Artifact', ''),
  card('Lab Rock', 'Artifact', '{T}: Add {C}.'),
  card('Lab Crown', 'Legendary Artifact', ''),
  card('Lab Snack', 'Artifact — Food', '{2}, {T}, Sacrifice this artifact: You gain 3 life.'),
  card('Lab Relic', 'Artifact', '{1}, Exile this card from your graveyard: You gain 2 life.'),
  card('Lab Zap', 'Sorcery', 'Destroy target creature.'),
  card('Lab White Zap', 'Sorcery', 'Destroy target white creature.'),
  card('Lab Flare', 'Sorcery', 'Lab Flare deals 3 damage to target creature.'),
  card('Lab Ray', 'Sorcery', 'Lab Ray deals 3 damage to target player.'),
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

const wastes = (count: number) => Array<string>(count).fill('Wastes');
const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1' as const,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p2 = (choose: string, targets?: string[]) => ({
  ...p1(choose, targets),
  player: 'P2' as const,
});
const zone = (
  player: 'P1' | 'P2' | 'P3',
  name: 'battlefield' | 'graveyard' | 'hand' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone: name, ...facts } });
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const nextTurn = { continue: { throughPrecombatMains: 4 }, end: { turn: 8 } };

const reads = (oracleText: string, name = 'Lab Reader') =>
  interpretCard({
    ...(pins[0] as OracleCard),
    name,
    typeLine: 'Artifact',
    oracleText,
    manaCost: '{1}',
  }).modeled;

describe('one-off activated abilities', () => {
  it.each(pins.map((pin) => [pin.name, pin] as const))('reads all of %s', (_name, pin) => {
    const definition = interpretCard(pin);
    expect(definition.unmodeledReasons).toEqual([]);
    expect(definition.modeled).toBe(true);
  });

  it('refuses close wordings it cannot play faithfully', () => {
    expect(
      reads(
        '{5}: Destroy each nonland permanent without a fate counter on it, then remove all time counters from all permanents.',
      ),
    ).toBe(false);
    expect(reads('{5}: Put each creature card exiled with Lab Other onto the battlefield.')).toBe(
      false,
    );
    expect(reads('{5}: Choose up to two artifacts, then destroy the rest.')).toBe(false);
    expect(
      reads('{T}: Mill two cards. Then you may exile Lab Reader. When you do, draw a card.'),
    ).toBe(false);
  });
});

describe('sacrifices and destruction', () => {
  const liliana = { card: 'Liliana, Dreadhorde General', counters: { loyalty: 9 } };

  it('Liliana, Dreadhorde General: one permanent may be kept for two types', () => {
    play('Liliana, Dreadhorde General', {
      seats: {
        P1: { battlefield: [liliana] },
        P2: { battlefield: ['Lab Robot', 'Lab Bear', 'Lab Orb'] },
      },
      script: [p1('/^Liliana.*each opponent chooses/i'), p2('/Lab Robot/'), p2('/Lab Robot/')],
      expect: [
        zone('P2', 'battlefield', { has: ['Lab Robot'], lacks: ['Lab Bear', 'Lab Orb'] }),
        zone('P2', 'graveyard', { has: ['Lab Bear', 'Lab Orb'] }),
      ],
    });
  });

  it('Liliana, Dreadhorde General: every opponent, and not you', () => {
    play('Liliana, Dreadhorde General', {
      seats: {
        P1: { battlefield: [liliana, 'Lab Bear', 'Lab Ogre'] },
        P2: { battlefield: ['Lab Bear', 'Lab Ogre'] },
        P3: { battlefield: ['Lab Bear', 'Lab Bird'] },
      },
      script: [
        p1('/^Liliana.*each opponent chooses/i'),
        p2('/Lab Bear/'),
        { player: 'P3', choose: '/Lab Bird/' },
      ],
      expect: [
        zone('P1', 'battlefield', { has: ['Lab Bear', 'Lab Ogre'] }),
        zone('P2', 'graveyard', { has: ['Lab Ogre'], lacks: ['Lab Bear'] }),
        zone('P3', 'graveyard', { has: ['Lab Bear'], lacks: ['Lab Bird'] }),
      ],
    });
  });

  it('Oblivion Stone: what it spares, and every fate counter goes', () => {
    play('Oblivion Stone', {
      seats: {
        P1: {
          battlefield: [
            'Oblivion Stone',
            { card: 'Lab Orb', counters: { fate: 2 } },
            'Lab Shrine',
            ...wastes(5),
          ],
        },
        P2: { battlefield: [{ card: 'Lab Ogre', counters: { fate: 1, '+1/+1': 1 } }, 'Forest'] },
      },
      script: [p1('/^Oblivion Stone.*Destroy each/i')],
      expect: [
        zone('P1', 'battlefield', { has: ['Lab Orb', 'Wastes'], lacks: ['Lab Shrine'] }),
        zone('P2', 'battlefield', { has: ['Lab Ogre', 'Forest'] }),
        { counters: { card: 'Lab Orb', counter: 'fate', equals: 0 } },
        { counters: { card: 'Lab Ogre', counter: 'fate', equals: 0, player: 'P2' } },
        { counters: { card: 'Lab Ogre', counter: '+1/+1', equals: 1, player: 'P2' } },
      ],
    });
  });

  it('Papalymo Totolymo: only an opponent who lost life', () => {
    play('Papalymo Totolymo', {
      seats: {
        P1: { battlefield: ['Papalymo Totolymo', ...wastes(4)] },
        P2: { battlefield: ['Lab Ogre'] },
      },
      script: [p1('/^Papalymo/')],
      expect: [zone('P2', 'battlefield', { has: ['Lab Ogre'] })],
    });
  });

  it('Mount Doom: up to two are spared, and it needs a legendary artifact', () => {
    const lands = ['Mount Doom', 'Swamp', 'Swamp', 'Swamp', ...Array<string>(4).fill('Mountain')];
    play('Mount Doom', {
      seats: {
        P1: { battlefield: [...lands, 'Lab Crown', 'Lab Bear'] },
        P2: { battlefield: ['Lab Ogre', 'Lab Orb'] },
      },
      script: [p1('/^Mount Doom.*Choose up to two/i'), p1('/^Keep none/')],
      expect: [
        zone('P1', 'graveyard', { has: ['Mount Doom', 'Lab Crown', 'Lab Bear'] }),
        zone('P2', 'graveyard', { has: ['Lab Ogre'], lacks: ['Lab Orb'] }),
      ],
    });
    expect(() =>
      play('Mount Doom', {
        seats: { P1: { battlefield: [...lands, 'Lab Orb'] } },
        script: [p1('/^Mount Doom.*Choose up to two/i')],
      }),
    ).toThrow(/unused step/);
  });

  it("Arcum Dagsson: the creature's controller searches, or doesn't", () => {
    const spec = (choice: string, rest: ReturnType<typeof p2>[] = []) => ({
      seats: {
        P1: { battlefield: ['Arcum Dagsson'] },
        P2: { battlefield: ['Lab Robot'], libraryTop: ['Lab Orb', 'Lab Robot'] },
      },
      script: [p1('/^Arcum Dagsson/', ['Lab Robot']), p2(choice), ...rest],
    });
    play('Arcum Dagsson', {
      ...spec('/^Search/', [p2('/Lab Orb/')]),
      expect: [
        zone('P2', 'battlefield', { has: ['Lab Orb'], lacks: ['Lab Robot'] }),
        zone('P1', 'battlefield', { lacks: ['Lab Orb'] }),
      ],
    });
    play('Arcum Dagsson', {
      ...spec('/^Do not search/'),
      expect: [
        zone('P2', 'graveyard', { has: ['Lab Robot'] }),
        zone('P2', 'battlefield', { lacks: ['Lab Orb'] }),
      ],
    });
  });
});

describe('cards exiled and returned', () => {
  it('Ghost Vacuum: only creature cards, and only the ones it exiled', () => {
    play('Ghost Vacuum', {
      seats: {
        P1: { battlefield: ['Ghost Vacuum', ...wastes(6)] },
        P2: { graveyard: ['Lab Orb', 'Lab Ogre'] },
      },
      script: [p1('/^Ghost Vacuum.*Exile target/i', ['Lab Orb']), p1('/^Ghost Vacuum.*Put each/i')],
      ...nextTurn,
      expect: [
        zone('P1', 'battlefield', { lacks: ['Lab Orb', 'Ghost Vacuum'] }),
        zone('P2', 'exile', { has: ['Lab Orb'] }),
        zone('P2', 'graveyard', { has: ['Lab Ogre'] }),
      ],
    });
  });

  it('Endless Sands: what it exiled comes back, and nothing else', () => {
    play('Endless Sands', {
      seats: {
        P1: { battlefield: ['Endless Sands', 'Lab Herald', 'Lab Bear', ...wastes(4)] },
      },
      script: [
        p1('/^Endless Sands.*Exile target/i', ['Lab Herald']),
        p1('/^Endless Sands.*Return each/i'),
      ],
      ...nextTurn,
      expect: [zone('P1', 'battlefield', { has: ['Lab Herald', 'Lab Bear'] }), life('P1', 45)],
    });
  });

  it("Legion's Initiative: back at the next combat, able to attack", () => {
    play("Legion's Initiative", {
      seats: {
        P1: { battlefield: ["Legion's Initiative", 'Lab Imp', 'Mountain', 'Plains'] },
        P2: { battlefield: ['Lab Bear'] },
      },
      script: [p1("/^Legion's Initiative/")],
      expect: [
        zone('P1', 'exile', { has: ['Lab Imp', "Legion's Initiative"] }),
        zone('P2', 'battlefield', { has: ['Lab Bear'] }),
      ],
    });
    play("Legion's Initiative", {
      seats: { P1: { battlefield: ["Legion's Initiative", 'Lab Imp', 'Mountain', 'Plains'] } },
      script: [p1("/^Legion's Initiative/"), p1('Declare attackers', ['P2'])],
      continue: { throughCombat: true, toPostcombatMain: true },
      expect: [life('P2', 38)],
    });
  });

  it('Saffi Eriksdotter: not a creature another player owns', () => {
    play('Saffi Eriksdotter', {
      seats: {
        P1: { hand: ['Lab Zap'], battlefield: ['Saffi Eriksdotter', ...wastes(1)] },
        P2: { battlefield: ['Lab Ogre'] },
      },
      script: [p1('/^Saffi/', ['Lab Ogre']), p1('/^Cast Lab Zap/', ['Lab Ogre'])],
      expect: [
        zone('P2', 'graveyard', { has: ['Lab Ogre'] }),
        zone('P1', 'battlefield', { lacks: ['Lab Ogre'] }),
      ],
    });
  });

  it('Saffi Eriksdotter: only this turn', () => {
    play('Saffi Eriksdotter', {
      seats: {
        P1: { battlefield: ['Saffi Eriksdotter', 'Lab Ogre'] },
        P2: { hand: ['Lab Zap'], battlefield: wastes(1) },
      },
      script: [p1('/^Saffi/', ['Lab Ogre']), p2('/^Cast Lab Zap/', ['Lab Ogre'])],
      continue: { throughPrecombatMains: 1 },
      expect: [zone('P1', 'graveyard', { has: ['Lab Ogre', 'Saffi Eriksdotter'] })],
    });
  });

  it('Hourglass of the Lost: exactly X, and no more counters than it has', () => {
    const seats = {
      P1: {
        battlefield: [{ card: 'Hourglass of the Lost', counters: { time: 1 } }],
        graveyard: ['Lab Bear', 'Lab Shrine', 'Forest', 'Lab Zap', 'Hourglass of the Lost'],
      },
    };
    play('Hourglass of the Lost', {
      seats,
      script: [p1('/^Hourglass.*X ?= ?1/')],
      expect: [
        zone('P1', 'battlefield', { has: ['Lab Bear', 'Lab Shrine'], lacks: ['Forest'] }),
        zone('P1', 'graveyard', { has: ['Forest', 'Lab Zap', 'Hourglass of the Lost'] }),
      ],
    });
    expect(() =>
      play('Hourglass of the Lost', { seats, script: [p1('/^Hourglass.*X ?= ?2/')] }),
    ).toThrow(/unused step/);
  });

  it('Xu-Ifit, Osteoharmonist: it enters without its abilities', () => {
    play('Xu-Ifit, Osteoharmonist', {
      seats: {
        P1: { battlefield: ['Xu-Ifit, Osteoharmonist'], graveyard: ['Lab Herald'] },
      },
      script: [p1('/^Xu-Ifit/', ['Lab Herald'])],
      expect: [zone('P1', 'battlefield', { has: ['Lab Herald'] }), life('P1', 40)],
    });
  });
});

describe('copies', () => {
  it('Abyssal Harvester: only a card put there this turn', () => {
    expect(() =>
      play('Abyssal Harvester', {
        seats: {
          P1: { battlefield: ['Abyssal Harvester'] },
          P2: { graveyard: ['Lab Ogre'] },
        },
        script: [p1('/^Abyssal Harvester/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Abyssal Harvester: the earlier Nightmare token goes, a nontoken stays', () => {
    const run = play('Abyssal Harvester', {
      seats: {
        P1: {
          hand: ['Lab Zap', 'Lab Zap'],
          battlefield: ['Abyssal Harvester', 'Lab Dream', 'Wastes'],
        },
        P2: { battlefield: ['Lab Ogre', 'Lab Bear'] },
      },
      script: [
        p1('/^Cast Lab Zap/', ['Lab Ogre']),
        p1('/^Abyssal Harvester/', ['Lab Ogre']),
        p1('/^Cast Lab Zap/', ['Lab Bear']),
        p1('/^Abyssal Harvester/', ['Lab Bear']),
      ],
      ...nextTurn,
      expect: [
        zone('P1', 'battlefield', { has: ['Lab Bear', 'Lab Dream'], lacks: ['Lab Ogre'] }),
        { stats: { card: 'Lab Bear', power: 2, toughness: 2, player: 'P1' } },
      ],
    });
    const copy = run.engine.getState().battlefield.find((perm) => perm.name === 'Lab Bear');
    expect(copy).toMatchObject({ isToken: true });
  });

  it('Yenna, Redtooth Regent: a second one with that name can’t be chosen', () => {
    expect(() =>
      play('Yenna, Redtooth Regent', {
        seats: {
          P1: { battlefield: ['Yenna, Redtooth Regent', 'Lab Shrine', 'Lab Shrine', ...wastes(2)] },
        },
        script: [p1('/^Yenna/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Yenna, Redtooth Regent: no untap for an enchantment that isn’t an Aura', () => {
    play('Yenna, Redtooth Regent', {
      seats: {
        P1: { battlefield: ['Yenna, Redtooth Regent', 'Lab Shrine', ...wastes(2)] },
        // Another player's permanent with that name doesn't matter.
        P2: { battlefield: ['Lab Shrine'] },
      },
      script: [p1('/^Yenna/', ['Lab Shrine'])],
      expect: [{ tapped: { card: 'Yenna, Redtooth Regent', equals: true, player: 'P1' } }],
    });
  });

  it('Yenna, Redtooth Regent: the copied Aura can go on another creature', () => {
    play('Yenna, Redtooth Regent', {
      seats: {
        P1: {
          battlefield: [
            'Yenna, Redtooth Regent',
            'Lab Bear',
            { card: 'Lab Garb', attachedTo: { player: 'P1', card: 'Lab Bear' } },
            ...wastes(2),
          ],
          libraryTop: ['Forest', 'Island'],
        },
        P2: { battlefield: ['Lab Ogre'] },
      },
      script: [
        p1('/^Yenna/', ['Lab Garb']),
        p1('/^Enchant Lab Ogre/'),
        p1('/Keep Forest/'),
        p1('/Keep Island/'),
        p1('/Keep the current/'),
      ],
      expect: [
        { stats: { card: 'Lab Bear', power: 3, toughness: 3, player: 'P1' } },
        { stats: { card: 'Lab Ogre', power: 5, toughness: 5, player: 'P2' } },
        { tapped: { card: 'Yenna, Redtooth Regent', equals: false, player: 'P1' } },
      ],
    });
  });
});

describe('looking, searching and gathering', () => {
  it('Sorin the Mirthless: declining keeps the card and the life', () => {
    play('Sorin the Mirthless', {
      seats: {
        P1: {
          battlefield: [{ card: 'Sorin the Mirthless', counters: { loyalty: 4 } }],
          libraryTop: ['Lab Ogre'],
        },
      },
      script: [p1('/^Sorin.*Look at the top/i'), p1("/^(Don't|Leave|Keep)/")],
      expect: [
        zone('P1', 'hand', { lacks: ['Lab Ogre'] }),
        zone('P1', 'library', { has: ['Lab Ogre'] }),
        life('P1', 40),
      ],
    });
  });

  it('Moonsilver Key: an artifact without a mana ability is not found', () => {
    expect(() =>
      play('Moonsilver Key', {
        seats: {
          P1: { battlefield: ['Moonsilver Key', 'Wastes'], libraryTop: ['Lab Orb', 'Lab Rock'] },
        },
        script: [p1('/^Moonsilver Key/'), p1('/Lab Orb/')],
      }),
    ).toThrow(/does not answer[\s\S]*Put Lab Rock/);
  });

  it("Surveyor's Scope: one more land is not enough", () => {
    play("Surveyor's Scope", {
      seats: {
        P1: { battlefield: ["Surveyor's Scope", 'Plains'], libraryTop: ['Forest', 'Island'] },
        P2: { battlefield: wastes(3) },
        P3: { battlefield: wastes(2) },
      },
      script: [p1("/^Surveyor's Scope/"), p1('/Forest/')],
      expect: [
        zone('P1', 'battlefield', { has: ['Forest'], lacks: ['Island'] }),
        zone('P1', 'exile', { has: ["Surveyor's Scope"] }),
      ],
    });
  });

  it('Campfire: commanders from both zones, and the rest shuffled in', () => {
    play('Campfire', {
      commanders: { P1: ['Lab Noble'] },
      seats: {
        P1: { battlefield: ['Campfire', ...wastes(2)], graveyard: ['Lab Bear', 'Lab Orb'] },
        P2: { graveyard: ['Lab Ogre'] },
      },
      script: [p1('/^Campfire.*Put all commanders/i'), p1('/^Let Lab Noble/')],
      expect: [
        zone('P1', 'hand', { has: ['Lab Noble'], lacks: ['Lab Bear'] }),
        zone('P1', 'library', { has: ['Lab Bear', 'Lab Orb'] }),
        zone('P2', 'graveyard', { has: ['Lab Ogre'] }),
      ],
    });
  });

  it('Eden, Seat of the Sanctum: keep it, or never return itself', () => {
    const seats = (top: string[]) => ({
      P1: { battlefield: ['Eden, Seat of the Sanctum', ...wastes(5)], libraryTop: top },
    });
    play('Eden, Seat of the Sanctum', {
      seats: seats(['Lab Ogre', 'Lab Bear']),
      script: [p1('/^Eden.*Mill two/i'), p1("/^Don't sacrifice/")],
      expect: [
        zone('P1', 'battlefield', { has: ['Eden, Seat of the Sanctum'] }),
        zone('P1', 'graveyard', { has: ['Lab Ogre', 'Lab Bear'] }),
      ],
    });
    play('Eden, Seat of the Sanctum', {
      seats: seats(['Lab Zap', 'Lab Ray']),
      script: [p1('/^Eden.*Mill two/i'), p1('/^Sacrifice Eden/')],
      expect: [
        zone('P1', 'graveyard', { has: ['Eden, Seat of the Sanctum'] }),
        zone('P1', 'hand', { lacks: ['Eden, Seat of the Sanctum'] }),
      ],
    });
  });
});

describe('counting and colors', () => {
  it('Soulbright Flamekin: only the third resolution, and only if you want it', () => {
    const third = (last: ReturnType<typeof p1>) => ({
      seats: {
        P1: {
          battlefield: ['Soulbright Flamekin', 'Lab Bear', ...Array<string>(6).fill('Mountain')],
        },
      },
      script: [...Array(3).fill(p1('/^Soulbright Flamekin/', ['Lab Bear'])), last],
    });
    const mana = (run: ScenarioRun) => run.engine.getState().players[0]!.manaPool.R;
    expect(mana(play('Soulbright Flamekin', third(p1('/^Add \\{R\\}/'))))).toBe(8);
    expect(mana(play('Soulbright Flamekin', third(p1("/^Don't add/"))))).toBe(0);
    expect(() =>
      play('Soulbright Flamekin', {
        ...third(p1('/^Add/')),
        script: [
          ...Array(2).fill(p1('/^Soulbright Flamekin/', ['Lab Bear'])),
          p1('/^Add \\{R\\}/'),
        ],
      }),
    ).toThrow(/matches 0 of|unused step/);
  });

  it('Scuttlemutt: one color or several, until end of turn', () => {
    const paint = (choice: string, after: ReturnType<typeof p1 | typeof p2>, rest = {}) => ({
      seats: {
        P1: { hand: ['Lab White Zap'], battlefield: ['Scuttlemutt', ...wastes(1)] },
        P2: { hand: ['Lab White Zap'], battlefield: ['Lab Bear', ...wastes(1)] },
      },
      script: [p1('/^Scuttlemutt.*becomes/i', ['Lab Bear']), p1(choice), after],
      ...rest,
    });
    const zap = p1('/^Cast Lab White Zap/', ['Lab Bear']);
    const dead = [zone('P2', 'graveyard', { has: ['Lab Bear'] })];
    play('Scuttlemutt', { ...paint('/^Make it white$/', zap), expect: dead });
    play('Scuttlemutt', {
      ...paint('/^Make it white, blue, black, red, green$/', zap),
      expect: dead,
    });
    expect(() => play('Scuttlemutt', paint('/^Make it blue$/', zap))).toThrow(/unused step/);
    // P2's turn: it's colorless again.
    expect(() =>
      play(
        'Scuttlemutt',
        paint('/^Make it white$/', p2('/^Cast Lab White Zap/', ['Lab Bear']), {
          continue: { throughPrecombatMains: 1 },
        }),
      ),
    ).toThrow(/unused step/);
  });

  it('Bonecache Overseer: two cards are not enough', () => {
    const use = (relics: number) => ({
      seats: {
        P1: {
          battlefield: ['Bonecache Overseer', ...wastes(3)],
          graveyard: Array<string>(3).fill('Lab Relic'),
          libraryTop: ['Island'],
        },
      },
      script: [...Array(relics).fill(p1('/^Lab Relic/')), p1('/^Bonecache Overseer/')],
    });
    play('Bonecache Overseer', { ...use(3), expect: [life('P1', 45)] });
    expect(() => play('Bonecache Overseer', use(2))).toThrow(/unused step/);
  });

  it('Bonecache Overseer: a sacrificed Food', () => {
    play('Bonecache Overseer', {
      seats: {
        P1: {
          battlefield: ['Bonecache Overseer', 'Lab Snack', ...wastes(2)],
          libraryTop: ['Island'],
        },
      },
      script: [p1('/^Lab Snack/'), p1('/^Bonecache Overseer/')],
      expect: [life('P1', 42), zone('P1', 'hand', { has: ['Island'] })],
    });
  });
});
