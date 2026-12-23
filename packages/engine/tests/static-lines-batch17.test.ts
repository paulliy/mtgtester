/**
 * Copies with exceptions (CR 707.9), crewing with more than power (702.122a), exert (701.43),
 * reconfigure (702.151), impending (702.176), plot (702.170), and mana that pays only for
 * abilities.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import type { GameContext } from '../src/state/types';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch17-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const card = (
  name: string,
  typeLine: string,
  manaCost: string,
  oracleText = '',
  pt?: [string, string],
) => ({
  name,
  typeLine,
  ...(manaCost === '' ? {} : { manaCost }),
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const support = [
  card('Scenario Bear', 'Creature — Bear', '{1}{G}', '', ['2', '2']),
  card('Scenario Ogre', 'Creature — Ogre', '{4}', '', ['4', '4']),
  card('Scenario Rat', 'Creature — Rat', '{B}', '', ['1', '1']),
  card('Scenario Wisp', 'Creature — Spirit', '{1}{U}', 'Flying', ['1', '1']),
  card('Scenario Wurm', 'Creature — Wurm', '{4}{G}', '', ['5', '5']),
  card('Scenario Captain', 'Legendary Creature — Human Soldier', '{W}', '', ['3', '3']),
  card('Scenario Fount', 'Enchantment', '{1}', 'When this enchantment enters, you gain 3 life.'),
  card('Scenario Skiff', 'Artifact — Vehicle', '{1}', 'Crew 3', ['2', '2']),
  card('Scenario Barge', 'Artifact — Vehicle', '{3}', 'Crew 6', ['5', '5']),
  card('Scenario Rite', 'Instant', '{1}', 'Destroy target creature.'),
  card('Scenario Sweep', 'Sorcery', '{1}', 'Destroy all creatures.'),
  card('Scenario Hush', 'Sorcery', '{1}', 'Target creature loses all abilities until end of turn.'),
  card('Scenario Echo', 'Sorcery', '{1}', 'Copy target creature spell.'),
  card(
    'Scenario Lure',
    'Sorcery',
    '{1}',
    'Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn.',
  ),
  card(
    'Scenario Forge',
    'Enchantment',
    '{1}',
    'All artifacts are creatures in addition to their other types.',
  ),
  card('Scenario Pup', 'Creature — Dog', '{2}{G}', '', ['3', '3']),
  card(
    'Scenario Shackles',
    'Enchantment — Aura',
    '{1}',
    'Enchant creature\nEnchanted creature loses all abilities.',
  ),
  card('Scenario Tale', 'Sorcery', '{1}', 'You gain 5 life.'),
];

function run(card: string, scenario: Record<string, unknown>) {
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'inline',
          title: `${card}: inline`,
          clauses: [1],
          instructions: ['inline'],
          expectedOutcome: 'inline',
          ...scenario,
        },
      ],
    },
    'static-lines-batch17.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return { played: runScenario(parsed, entry), entry };
}
function play(card: string, scenario: Record<string, unknown>) {
  const { played, entry } = run(card, scenario);
  return scenarioFailures(played, entry);
}
const step = (player: string) => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const zone = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: name, ...rule },
});
const life = (player: string, equals: number) => ({ life: { player, equals } });
const toEnd = { throughCombat: true, toPostcombatMain: true, toEndStep: true };
const combat = { throughCombat: true, toPostcombatMain: true };
const none = p1('Declare attackers', ['__no_attack__']);
/** Whether the script can be played out: a step no option matches is an error. */
const offered = (name: string, scenario: Record<string, unknown>): boolean => {
  try {
    return play(name, { expect: [], ...scenario }).length === 0;
  } catch (error) {
    if (/unused|never offered|does not answer|matches 0/.test(String(error))) return false;
    throw error;
  }
};
const reads = (oracleText: string, typeLine: string, subtypes: string[] = []): boolean =>
  interpretCard({
    ...pinned('Hall of Echoes'),
    oracleId: 'probe',
    typeLine,
    types: [typeLine],
    subtypes,
    oracleText,
  }).modeled;

const stats = (name: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: name, power, toughness, player },
});
const counters = (name: string, counter: string, equals: number) => ({
  counters: { card: name, counter, equals },
});
const tapped = (name: string, equals: boolean, player = 'P1') => ({
  tapped: { card: name, equals, player },
});
const theirs = { throughPrecombatMains: 1 };
const contextOf = (played: ReturnType<typeof run>['played']): GameContext =>
  (played.engine as unknown as { ctx: GameContext }).ctx;

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const read = (yes: string, no: string, type = 'Creature') => {
      expect(reads(yes, type)).toBe(true);
      expect(reads(no, type)).toBe(false);
    };
    read('{T}, Exert this creature: Draw a card.', '{T}, Exert target creature: Draw a card.');
    read('You may exert this creature as it attacks.', 'You may exert this creature as it blocks.');
    read('Impending 4—{1}{U}{U}', 'Impending X—{1}{U}{U}');
    read('Plot {R}', 'Plot—Discard a card.');
    read(
      'This creature crews Vehicles using its toughness rather than its power.',
      'This creature crews Vehicles using its mana value rather than its power.',
    );
    // Only an Equipment can have reconfigure.
    expect(reads('Reconfigure {2}', 'Artifact', ['Equipment'])).toBe(true);
    expect(reads('Reconfigure {2}', 'Artifact')).toBe(false);
  });
});

describe('copies with exceptions (CR 707.9)', () => {
  const copying = (
    name: string,
    land: string,
    lands: number,
    copied: string,
    own: string[] = [],
  ) => ({
    seats: {
      P1: { battlefield: [...n(land, lands), ...own], hand: [name] },
      ...(own.includes(copied) ? {} : { P2: { battlefield: [copied] } }),
    },
    script: [p1(`/^Cast ${name}/`), p1(`Copy ${copied}`)],
  });

  it('Sakashima the Impostor keeps its name and returns at the next end step', () => {
    const base = copying('Sakashima the Impostor', 'Island', 8, 'Scenario Ogre');
    expect(
      play('Sakashima the Impostor', { ...base, expect: [stats('Sakashima the Impostor', 4, 4)] }),
    ).toEqual([]);
    expect(
      play('Sakashima the Impostor', {
        ...base,
        script: [...base.script, p1('/^Sakashima the Impostor.*: return/')],
        continue: toEnd,
        expect: [zone('hand', { has: ['Sakashima the Impostor'] })],
      }),
    ).toEqual([]);
  });

  it('Imposter Mech is a Vehicle with crew 3, not a creature', () => {
    const { played, entry } = run('Imposter Mech', {
      ...copying('Imposter Mech', 'Island', 2, 'Scenario Wurm'),
      expect: [zone('battlefield', { has: ['Scenario Wurm'] })],
    });
    expect(scenarioFailures(played, entry)).toEqual([]);
    const ctx = contextOf(played);
    const copy = ctx.state.battlefield.find(
      (perm) => perm.name === 'Scenario Wurm' && perm.controllerId === 'P1',
    )!;
    const chars = computeCharacteristics(ctx, copy);
    expect([chars.types, chars.subtypes]).toEqual([['Artifact'], ['Vehicle']]);
  });

  it("Estrid's Invocation may leave and copy again each upkeep", () => {
    expect(
      play("Estrid's Invocation", {
        ...copying("Estrid's Invocation", 'Island', 3, 'Scenario Fount', ['Scenario Fount']),
        script: [
          p1("/^Cast Estrid's Invocation/"),
          p1('Copy Scenario Fount'),
          p1('/^(Yes|Exile|Use)/'),
          p1('Copy Scenario Fount'),
        ],
        continue: { throughUpkeeps: 4 },
        expect: [life('P1', 46)],
      }),
    ).toEqual([]);
  });

  it('Undercover Operative gets a shield counter only for your own creature', () => {
    const own = copying('Undercover Operative', 'Island', 4, 'Scenario Ogre');
    const shields = (played: ReturnType<typeof run>['played']) =>
      played.engine
        .getState()
        .battlefield.filter((perm) => perm.controllerId === 'P1' && !perm.name.includes('Island'))
        .map((perm) => perm.counters['shield'] ?? 0);
    expect(shields(run('Undercover Operative', { ...own, expect: [] }).played)).toEqual([0]);
    const mine = copying('Undercover Operative', 'Island', 4, 'Scenario Ogre', ['Scenario Ogre']);
    expect(shields(run('Undercover Operative', { ...mine, expect: [] }).played)).toEqual([0, 1]);
  });

  it('Callidus Assassin enters tapped and destroys the creature it copied', () => {
    expect(
      play('Callidus Assassin', {
        seats: {
          P1: {
            battlefield: [...n('Island', 3), ...n('Swamp', 3)],
            hand: ['Callidus Assassin'],
          },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [
          p1('/^Cast Callidus Assassin/'),
          p1('Copy Scenario Ogre'),
          p1('/^Target Scenario Ogre/'),
        ],
        expect: [
          tapped('Scenario Ogre', true),
          zone('graveyard', { has: ['Scenario Ogre'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Moritte of the Frost: a creature copy is bigger, legendary and every creature type', () => {
    const { played, entry } = run('Moritte of the Frost', {
      seats: {
        P1: {
          battlefield: [...n('Island', 4), 'Forest', 'Scenario Wisp'],
          hand: ['Moritte of the Frost'],
        },
      },
      script: [p1('/^Cast Moritte of the Frost/'), p1('Copy Scenario Wisp')],
      expect: [],
    });
    expect(scenarioFailures(played, entry)).toEqual([]);
    const ctx = contextOf(played);
    const copy = ctx.state.battlefield.filter((perm) => perm.name === 'Scenario Wisp').at(-1)!;
    const chars = computeCharacteristics(ctx, copy);
    expect(copy.counters['+1/+1']).toBe(2);
    expect(chars.supertypes).toEqual(expect.arrayContaining(['Legendary', 'Snow']));
    expect(chars.subtypes).toEqual(expect.arrayContaining(['Spirit', 'Goblin']));
  });

  it('Superior Spider-Man is a 4/4 with its own name, and exiles the card', () => {
    expect(
      play('Superior Spider-Man', {
        seats: {
          P1: {
            battlefield: [...n('Island', 2), ...n('Swamp', 2)],
            hand: ['Superior Spider-Man'],
          },
          P2: { graveyard: ['Scenario Wisp'] },
        },
        script: [p1('/^Cast Superior Spider-Man/'), p1('Copy Scenario Wisp')],
        expect: [
          stats('Superior Spider-Man', 4, 4),
          { keywords: { card: 'Superior Spider-Man', has: ['flying'] } },
          zone('exile', { has: ['Scenario Wisp'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });
});

describe('crewing with more than power (CR 702.122a)', () => {
  it('Hotshot Mechanic, a 2/1, crews 3 and not 6', () => {
    const crew = (vehicle: string) =>
      offered('Hotshot Mechanic', {
        seats: { P1: { battlefield: ['Hotshot Mechanic', vehicle] } },
        script: [p1(`/${vehicle}.*Crew/`)],
      });
    expect(crew('Scenario Skiff')).toBe(true);
    expect(crew('Scenario Barge')).toBe(false);
  });

  it('Giant Ox without its abilities crews with its power', () => {
    const crew = (extra: object[]) =>
      offered('Giant Ox', {
        seats: { P1: { battlefield: ['Giant Ox', 'Scenario Skiff', ...extra] } },
        script: [p1('/Scenario Skiff.*Crew/')],
      });
    expect(crew([])).toBe(true);
    const shackles = { card: 'Scenario Shackles', attachedTo: { player: 'P1', card: 'Giant Ox' } };
    expect(crew([shackles])).toBe(false);
  });

  it('Shorikai, Genesis Engine makes a Pilot that crews for 3', () => {
    expect(
      play('Shorikai, Genesis Engine', {
        seats: {
          P1: {
            battlefield: ['Shorikai, Genesis Engine', 'Plains', 'Scenario Skiff'],
            libraryTop: ['Island', 'Island'],
          },
        },
        script: [
          p1('/^Shorikai, Genesis Engine.*Draw two/'),
          p1('/Discard Island/'),
          p1('/Scenario Skiff.*Crew/'),
        ],
        expect: [tapped('Pilot', true), zone('hand', { has: ['Island'] })],
      }),
    ).toEqual([]);
  });

  it("Valor's Flagship: cycling it for X makes X Pilots", () => {
    expect(
      play("Valor's Flagship", {
        seats: { P1: { battlefield: n('Plains', 5), hand: ["Valor's Flagship"] } },
        script: [p1('/Cycling.*X=2/')],
        expect: [
          zone('battlefield', { has: ['Pilot', 'Pilot'] }),
          zone('graveyard', { has: ["Valor's Flagship"] }),
        ],
      }),
    ).toEqual([]);
  });

  it("Prodigy's Prototype: one Pilot however many Vehicles attack", () => {
    const { played } = run("Prodigy's Prototype", {
      seats: {
        P1: {
          battlefield: ["Prodigy's Prototype", 'Scenario Skiff', 'Scenario Ogre', 'Scenario Bear'],
        },
      },
      script: [
        p1("/Prodigy's Prototype.*Crew/"),
        p1('/^Tap Scenario Bear/'),
        p1('Stop tapping creatures'),
        p1('/Scenario Skiff.*Crew/'),
        p1('Declare attackers', ['P2', 'P2']),
      ],
      continue: combat,
      expect: [],
    });
    expect(
      played.engine.getState().battlefield.filter((perm) => perm.name === 'Pilot'),
    ).toHaveLength(1);
  });

  it('Cloudspire Coordinator counts the Vehicles that entered this turn', () => {
    expect(
      play('Cloudspire Coordinator', {
        seats: {
          P1: {
            battlefield: ['Cloudspire Coordinator', 'Scenario Barge', ...n('Plains', 2)],
            hand: ['Scenario Skiff', 'Scenario Tale'],
          },
        },
        // The Skiff has entered once a sorcery can be cast.
        script: [
          p1('/^Cast Scenario Skiff/'),
          p1('/^Cast Scenario Tale/'),
          p1('/^Cloudspire Coordinator/'),
        ],
        expect: [stats('Pilot', 1, 1)],
      }),
    ).toEqual([]);
  });
});

describe('exert (CR 701.43)', () => {
  it('Combat Celebrant: one more combat, and only one exert each turn', () => {
    expect(
      play('Combat Celebrant', {
        seats: { P1: { battlefield: ['Combat Celebrant', 'Scenario Bear'] } },
        script: [
          p1('Declare attackers', ['P2', 'P2']),
          p1('Exert Combat Celebrant'),
          p1('Declare attackers', ['P2']),
        ],
        continue: combat,
        expect: [life('P2', 32), tapped('Combat Celebrant', true)],
      }),
    ).toEqual([]);
  });

  it("Glorybringer: exerted by another player, it untaps in its owner's untap step", () => {
    expect(
      play('Glorybringer', {
        seats: {
          P1: { battlefield: ['Mountain'], hand: ['Scenario Lure'] },
          P2: { battlefield: ['Glorybringer'] },
        },
        script: [
          p1('/^Cast Scenario Lure/', ['Glorybringer']),
          p1('Declare attackers', ['P2']),
          p1('Exert Glorybringer'),
        ],
        continue: { ...toEnd, ...theirs },
        end: { turn: 5 },
        expect: [life('P2', 36), tapped('Glorybringer', false, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Glorybringer without its abilities can’t be exerted', () => {
    expect(
      play('Glorybringer', {
        seats: {
          P1: { battlefield: ['Glorybringer', 'Mountain'], hand: ['Scenario Hush'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [
          p1('/^Cast Scenario Hush/', ['Glorybringer']),
          p1('Declare attackers', ['P2']),
          step('P2')('Declare blockers', ['__no_block__']),
        ],
        continue: combat,
        expect: [life('P2', 36), zone('battlefield', { has: ['Scenario Bear'] }, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Pride Sovereign makes two lifelink Cats and stays tapped next turn', () => {
    expect(
      play('Pride Sovereign', {
        seats: { P1: { battlefield: ['Pride Sovereign', 'Plains'] } },
        script: [p1('/^Pride Sovereign/')],
        continue: { throughPrecombatMains: 4 },
        end: { turn: 8 },
        expect: [
          zone('battlefield', { has: ['Cat', 'Cat'] }),
          stats('Pride Sovereign', 4, 4),
          tapped('Pride Sovereign', true),
          tapped('Plains', false),
        ],
      }),
    ).toEqual([]);
  });

  it('Angel of Condemnation: the exiled creature returns when it leaves', () => {
    const seats = {
      P1: { battlefield: ['Angel of Condemnation', ...n('Plains', 4)], hand: ['Scenario Rite'] },
      P2: { battlefield: ['Scenario Ogre'] },
    };
    const exile = p1('/^Angel of Condemnation.*until this creature leaves/', ['Scenario Ogre']);
    expect(
      play('Angel of Condemnation', {
        seats,
        script: [exile],
        expect: [zone('exile', { has: ['Scenario Ogre'] }, 'P2')],
      }),
    ).toEqual([]);
    expect(
      play('Angel of Condemnation', {
        seats: { ...seats, P2: { ...seats.P2, battlefield: ['Scenario Ogre', 'Plains'] } },
        script: [exile, p1('/^Cast Scenario Rite/', ['Angel of Condemnation'])],
        expect: [zone('battlefield', { has: ['Scenario Ogre'] }, 'P2')],
      }),
    ).toEqual([]);
  });
});

describe('reconfigure (CR 702.151)', () => {
  const attach = p1('/^Rabbit Battery.*: attach/', ['Scenario Bear']);

  it('Rabbit Battery stays attached without its abilities, and is no creature', () => {
    expect(
      play('Rabbit Battery', {
        seats: { P1: { battlefield: ['Rabbit Battery', 'Mountain', 'Scenario Bear'] } },
        script: [attach],
        expect: [
          stats('Scenario Bear', 3, 3),
          { keywords: { card: 'Scenario Bear', has: ['haste'] } },
        ],
      }),
    ).toEqual([]);
    const unattach = (script: object[]) =>
      offered('Rabbit Battery', {
        seats: { P1: { battlefield: ['Rabbit Battery', ...n('Mountain', 2), 'Scenario Bear'] } },
        script: [...script, p1('/^Rabbit Battery.*unattach/')],
      });
    expect(unattach([attach])).toBe(true);
    expect(unattach([])).toBe(false);
  });

  it('Rabbit Battery comes off when something makes it a creature again (CR 704.5p)', () => {
    expect(
      play('Rabbit Battery', {
        seats: {
          P1: {
            battlefield: ['Rabbit Battery', ...n('Mountain', 2), 'Scenario Bear'],
            hand: ['Scenario Forge'],
          },
        },
        script: [attach, p1('/^Cast Scenario Forge/')],
        expect: [stats('Scenario Bear', 2, 2), stats('Rabbit Battery', 1, 1)],
      }),
    ).toEqual([]);
  });
});

describe('impending and plot (CR 702.176, 702.170)', () => {
  const impending = (name: string) => p1(`/^Cast ${name}.*impending/`);

  it('Overlord of the Mistmoors: a creature once the last time counter is gone', () => {
    const { played } = run('Overlord of the Mistmoors', {
      seats: { P1: { battlefield: n('Plains', 4), hand: ['Overlord of the Mistmoors'] } },
      script: [impending('Overlord of the Mistmoors')],
      expect: [],
    });
    const ctx = contextOf(played);
    const overlord = ctx.state.battlefield.find((perm) => perm.name.startsWith('Overlord'))!;
    const read = () => {
      const { types, subtypes } = computeCharacteristics(ctx, overlord);
      return { types, subtypes };
    };
    expect(read()).toEqual({ types: ['Enchantment'], subtypes: [] });
    overlord.counters['time'] = 0;
    expect(read()).toEqual({
      types: ['Enchantment', 'Creature'],
      subtypes: ['Avatar', 'Horror'],
    });
  });

  it('Overlord of the Floodpits: time counters matter only if it was cast for impending', () => {
    const { played } = run('Overlord of the Floodpits', {
      seats: {
        P1: {
          battlefield: [{ card: 'Overlord of the Floodpits', counters: { time: 2 } }],
        },
      },
      script: [none],
      continue: toEnd,
      expect: [],
    });
    const ctx = contextOf(played);
    const overlord = ctx.state.battlefield.find((perm) => perm.name.startsWith('Overlord'))!;
    expect(computeCharacteristics(ctx, overlord).types).toContain('Creature');
    expect(overlord.counters['time']).toBe(2);
  });

  it('Slickshot Show-Off: a plotted card waits for a later turn, and a main phase', () => {
    const cast = (scenario: Record<string, unknown>) =>
      offered('Slickshot Show-Off', {
        seats: {
          P1: {
            battlefield: [...n('Mountain', 4), 'Scenario Ogre'],
            hand: ['Slickshot Show-Off'],
          },
        },
        script: [p1('/^Plot Slickshot Show-Off/'), p1('/^Cast Slickshot Show-Off/')],
        ...scenario,
      });
    // The same turn, main phase with an empty stack.
    expect(cast({})).toBe(false);
    // Another player's turn.
    expect(cast({ continue: { throughPrecombatMains: 1 } })).toBe(false);
    expect(cast({ continue: { throughPrecombatMains: 4 }, end: { turn: 8 } })).toBe(true);
  });

  it('Demonic Ruckus: plotted, then cast for free on its target', () => {
    expect(
      play('Demonic Ruckus', {
        seats: {
          P1: { battlefield: ['Mountain', 'Scenario Bear'], hand: ['Demonic Ruckus'] },
        },
        script: [p1('/^Plot Demonic Ruckus/'), p1('/^Cast Demonic Ruckus/', ['Scenario Bear'])],
        continue: { throughPrecombatMains: 4 },
        end: { turn: 8 },
        expect: [stats('Scenario Bear', 3, 3), tapped('Mountain', false)],
      }),
    ).toEqual([]);
  });
});

describe('mana for abilities, and mana that hastens', () => {
  it('Cryptic Trilobite pays for abilities, not spells', () => {
    const board = (battlefield: string[], hand: string[], choose: string) =>
      offered('Cryptic Trilobite', {
        seats: {
          P1: {
            battlefield: [{ card: 'Cryptic Trilobite', counters: { '+1/+1': 2 } }, ...battlefield],
            hand,
          },
        },
        script: [p1(choose)],
      });
    expect(board(['Reckoner Bankbuster'], [], '/^Reckoner Bankbuster.*Draw/')).toBe(true);
    expect(board([], ['Scenario Tale'], '/^Cast Scenario Tale/')).toBe(false);
  });

  it('Generator Servant hastens the creature it paid for', () => {
    expect(
      play('Generator Servant', {
        seats: {
          P1: { battlefield: ['Generator Servant', 'Forest'], hand: ['Scenario Pup'] },
        },
        script: [p1('/^Cast Scenario Pup/'), p1('Declare attackers', ['P2'])],
        continue: combat,
        expect: [life('P2', 37), zone('graveyard', { has: ['Generator Servant'] })],
      }),
    ).toEqual([]);
  });
});

describe('web-slinging paid with another source’s tap cost', () => {
  const spider = 'Spider-Man, Web-Slinger';
  const drum = card(
    'Scenario Drum',
    'Artifact',
    '{1}',
    '{T}, Tap an untapped creature you control: Add one mana of any color.',
  );

  it('Spider-Man, Web-Slinger: a creature tapped for Scenario Drum can be returned', () => {
    support.push(drum);
    for (const [battlefield, returned, left] of [
      [['Scenario Drum', 'Scenario Bear'], 'Scenario Bear', []],
      // The Drum takes the returned creature, not the other one.
      [['Scenario Drum', 'Scenario Bear', 'Scenario Ogre'], 'Scenario Ogre', ['Scenario Bear']],
      [['Scenario Drum', 'Plains', 'Scenario Bear'], 'Scenario Bear', []],
    ] as const)
      expect(
        play(spider, {
          seats: { P1: { battlefield: [...battlefield], hand: [spider] } },
          script: [
            p1(`/^Cast ${spider}.*web-slinging/`),
            ...(left.length > 0 ? [p1(`/${returned}/`)] : []),
          ],
          expect: [
            zone('battlefield', { has: [spider, ...left] }),
            zone('hand', { has: [returned] }),
            tapped('Scenario Drum', true),
            ...left.map((name) => tapped(name, false)),
          ],
        }),
      ).toEqual([]);
    expect(
      offered(spider, {
        seats: { P1: { battlefield: ['Plains', 'Scenario Bear'], hand: [spider] } },
        script: [p1(`/^Cast ${spider}.*web-slinging/`)],
      }),
    ).toBe(false);
  });
});
