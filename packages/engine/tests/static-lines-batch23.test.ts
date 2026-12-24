/**
 * Power and toughness that follow a value or switch, permanents that enter as something else, and
 * spells cast from exile or the top of the library.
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
  readFileSync(new URL('./fixtures/static-lines-batch22-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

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
const creature = (name: string, types: string, cost: string, pt: [string, string], text = '') =>
  card(name, `Creature — ${types}`, cost, text, pt);
const support = [
  creature('Scenario Bear', 'Bear', '{1}', ['2', '2']),
  creature('Scenario Whelp', 'Bear', '{1}', ['1', '1']),
  creature('Scenario Ogre', 'Ogre', '{4}', ['4', '4']),
  creature('Scenario Brute', 'Ogre', '{4}', ['5', '1']),
  creature('Scenario Wisp', 'Spirit', '{U}', ['1', '1']),
  creature('Scenario Imp', 'Devil', '{R}', ['1', '1']),
  creature('Scenario Rat', 'Rat', '{B}', ['2', '2']),
  creature('Scenario Lancer', 'Human Knight', '{W}', ['1', '4']),
  creature('Scenario Squire', 'Human Knight', '{W}', ['2', '2'], 'First strike'),
  creature('Scenario Lurker', 'Beast', '{B}', ['2', '2'], 'Swampwalk, islandwalk'),
  creature('Scenario Healer', 'Elf Druid', '{G}', ['1', '1'], '{T}: You gain 3 life.'),
  creature('Scenario Grower', 'Elf Druid', '{G}', ['1', '1'], '{T}: Add {G}.'),
  card('Scenario Captain', 'Legendary Creature — Human Soldier', '{1}', '', ['3', '3']),
  card('Scenario Robot', 'Artifact Creature — Construct', '{1}', '', ['2', '2']),
  card('Scenario Lens', 'Artifact', '{1}'),
  card('Scenario Town', 'Land — Town', ''),
  card('Scenario Shrine', 'Enchantment', '{3}'),
  card('Scenario Trial', 'Enchantment', '{4}'),
  card('Scenario Flag', 'Enchantment', '{1}', 'Mutants you control have flying.'),
  card('Scenario Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +0/+0.\nEquip {1}'),
  card(
    'Scenario Halo',
    'Enchantment — Aura',
    '{W}',
    'Enchant creature\nEnchanted creature gets +1/+1.',
  ),
  card('Scenario Lore', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Growth', 'Sorcery', '{1}', 'Put two +1/+1 counters on target creature.'),
  card('Scenario Smite', 'Sorcery', '{1}', 'Destroy target creature.'),
  card('Scenario Sweep', 'Sorcery', '{1}', 'Destroy all creatures.'),
  card('Scenario Banish', 'Sorcery', '{1}', 'Exile target creature.'),
  card(
    'Scenario Duel',
    'Sorcery',
    '{1}',
    "Target creature you control fights target creature you don't control.",
  ),
  card('Scenario Denial', 'Instant', '{U}', 'Counter target spell.'),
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
    'static-lines-batch23.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return { played: runScenario(parsed, entry), entry };
}
/** What each permanent is as the layers have it, in a finished run. */
function permanents(played: ReturnType<typeof run>['played']) {
  const { ctx } = played.engine as unknown as { ctx: GameContext };
  return ctx.state.battlefield.map((perm) => {
    const { types, power, toughness } = computeCharacteristics(ctx, perm);
    return { name: perm.name, isToken: perm.isToken, types, power, toughness };
  });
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
const combat = { throughCombat: true, toPostcombatMain: true };
/** Whether the script can be played out: a step no option matches is an error. */
const offered = (name: string, scenario: Record<string, unknown>): boolean => {
  try {
    return play(name, { expect: [], ...scenario }).length === 0;
  } catch (error) {
    if (/unused|never offered|does not answer|matches 0/.test(String(error))) return false;
    throw error;
  }
};

const stats = (name: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: name, power, toughness, player },
});
const counters = (name: string, counter: string, equals: number) => ({
  counters: { card: name, counter, equals },
});
const keywords = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  keywords: { card: name, player, ...rule },
});
const attack = (targets: string[]) => p1('Declare attackers', targets);
const block = (targets: string[]) => p2('Declare blockers', targets);

describe('the pinned pool', () => {
  it.each(fixture.cards.map(({ card: pin }) => [pin.name, pin] as const))(
    '%s models',
    (_n, pin) => {
      expect(interpretCard(pin).unmodeledReasons).toEqual([]);
    },
  );
});

describe('power and toughness from a value (CR 613.4b)', () => {
  it('PuPu UFO: the count is locked in, and counters still add to it', () => {
    expect(
      play('PuPu UFO', {
        seats: {
          P1: {
            battlefield: ['PuPu UFO', ...n('Scenario Town', 3), ...n('Wastes', 4)],
            hand: ['Scenario Growth'],
          },
        },
        script: [p1('/PuPu UFO.*base power/'), p1('/^Cast Scenario Growth/', ['PuPu UFO'])],
        expect: [stats('PuPu UFO', 5, 6)],
      }),
    ).toEqual([]);
  });

  it('Starfield of Nyx: four enchantments are not enough, and neither it nor an Aura changes', () => {
    const board = (cast: boolean) => ({
      seats: {
        P1: {
          battlefield: [
            'Starfield of Nyx',
            'Scenario Shrine',
            'Scenario Trial',
            'Scenario Bear',
            { card: 'Scenario Halo', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
            'Wastes',
          ],
          hand: ['Scenario Flag'],
        },
      },
      script: cast ? [p1('/^Cast Scenario Flag/')] : [],
    });
    expect(
      play('Starfield of Nyx', {
        ...board(true),
        expect: [
          stats('Scenario Shrine', 3, 3),
          stats('Scenario Trial', 4, 4),
          stats('Scenario Flag', 1, 1),
          stats('Scenario Bear', 3, 3),
        ],
      }),
    ).toEqual([]);
    const typesOf = (cast: boolean) => {
      const { played } = run('Starfield of Nyx', { ...board(cast), expect: [] });
      return permanents(played)
        .filter((perm) => perm.name !== 'Scenario Bear' && perm.types.includes('Creature'))
        .map((perm) => perm.name)
        .sort();
    };
    expect(typesOf(false)).toEqual([]);
    expect(typesOf(true)).toEqual(['Scenario Flag', 'Scenario Shrine', 'Scenario Trial']);
  });

  it('Zur, Eternal Schemer: what it animated stays a creature after Zur is gone', () => {
    expect(
      play('Zur, Eternal Schemer', {
        seats: {
          P1: {
            battlefield: ['Zur, Eternal Schemer', 'Scenario Trial', 'Plains', ...n('Wastes', 2)],
            hand: ['Scenario Smite'],
          },
        },
        script: [
          p1('/Zur, Eternal Schemer/', ['Scenario Trial']),
          p1('/^Cast Scenario Smite/', ['Zur, Eternal Schemer']),
        ],
        expect: [
          stats('Scenario Trial', 4, 4),
          keywords('Scenario Trial', { lacks: ['hexproof'] }),
        ],
      }),
    ).toEqual([]);
  });

  it("Heroes' Podium: a lone legend gets nothing", () => {
    expect(
      play("Heroes' Podium", {
        seats: { P1: { battlefield: ["Heroes' Podium", 'Scenario Captain'] } },
        script: [],
        expect: [stats('Scenario Captain', 3, 3)],
      }),
    ).toEqual([]);
  });
});

describe('switching power and toughness (CR 613.4d)', () => {
  it('Twisted Image: counters put on later are applied before the switch', () => {
    expect(
      play('Twisted Image', {
        seats: {
          P1: {
            battlefield: ['Scenario Lancer', 'Island', 'Wastes'],
            hand: ['Twisted Image', 'Scenario Growth'],
          },
        },
        script: [
          p1('/^Cast Twisted Image/', ['Scenario Lancer']),
          p1('/^Cast Scenario Growth/', ['Scenario Lancer']),
        ],
        expect: [stats('Scenario Lancer', 6, 3)],
      }),
    ).toEqual([]);
  });

  it('Wandering Fumarole: two switches undo each other', () => {
    const activate = p1('/Wandering Fumarole.*[Ss]witch/');
    expect(
      play('Wandering Fumarole', {
        seats: {
          P1: { battlefield: ['Wandering Fumarole', ...n('Island', 2), ...n('Mountain', 2)] },
        },
        script: [p1('/Wandering Fumarole.*becomes/'), activate, activate],
        expect: [stats('Wandering Fumarole', 1, 4)],
      }),
    ).toEqual([]);
  });

  it('Inversion Behemoth switches each of several targets', () => {
    expect(
      play('Inversion Behemoth', {
        seats: {
          P1: { battlefield: ['Inversion Behemoth', 'Scenario Lancer'] },
          P2: { battlefield: ['Scenario Brute'] },
        },
        script: [
          p1('/Target Scenario Lancer/'),
          p1('/Target Scenario Brute/'),
          p1('/Choose no more targets/'),
          attack(['__no_attack__', '__no_attack__']),
        ],
        continue: combat,
        expect: [stats('Scenario Lancer', 4, 1), stats('Scenario Brute', 1, 5, 'P2')],
      }),
    ).toEqual([]);
  });
});

describe('what a permanent enters as (CR 614.12)', () => {
  it('Master Biomancer: the creature is a Mutant, and opponents get nothing', () => {
    expect(
      play('Master Biomancer', {
        seats: {
          P1: {
            battlefield: ['Master Biomancer', 'Scenario Flag', 'Wastes'],
            hand: ['Scenario Whelp'],
          },
        },
        script: [p1('/^Cast Scenario Whelp/')],
        expect: [stats('Scenario Whelp', 3, 3), keywords('Scenario Whelp', { has: ['flying'] })],
      }),
    ).toEqual([]);
    expect(
      play('Master Biomancer', {
        seats: {
          P1: { battlefield: ['Master Biomancer'] },
          P2: { battlefield: ['Wastes'], hand: ['Scenario Whelp'] },
        },
        turn: { player: 'P2' },
        script: [p2('/^Cast Scenario Whelp/')],
        expect: [stats('Scenario Whelp', 1, 1, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Displaced Dinosaurs: a legendary creature is a 7/7, and counters add to it', () => {
    expect(
      play('Displaced Dinosaurs', {
        seats: {
          P1: {
            battlefield: ['Displaced Dinosaurs', 'Wastes', 'Wastes'],
            hand: ['Scenario Captain', 'Scenario Growth'],
          },
        },
        script: [
          p1('/^Cast Scenario Captain/'),
          p1('/^Cast Scenario Growth/', ['Scenario Captain']),
        ],
        expect: [stats('Scenario Captain', 9, 9)],
      }),
    ).toEqual([]);
  });

  it("Tromell, Seymour's Butler: a counter as each enters, then proliferate that many times", () => {
    expect(
      play("Tromell, Seymour's Butler", {
        seats: {
          P1: {
            battlefield: ["Tromell, Seymour's Butler", ...n('Wastes', 3)],
            hand: ['Scenario Bear', 'Scenario Whelp'],
          },
        },
        script: [p1('/^Cast Scenario Bear/'), p1('/^Cast Scenario Whelp/')],
        expect: [stats('Scenario Bear', 3, 3), stats('Scenario Whelp', 2, 2)],
      }),
    ).toEqual([]);
  });

  it('Zameck Guildmage: only this turn, and only your creatures', () => {
    expect(
      play('Zameck Guildmage', {
        seats: {
          P1: { battlefield: ['Zameck Guildmage', 'Forest', 'Island'] },
          P2: { battlefield: ['Wastes'], hand: ['Scenario Bear'] },
        },
        turn: { player: 'P2' },
        script: [p1('/Zameck Guildmage.*enters/'), p2('/^Cast Scenario Bear/')],
        expect: [stats('Scenario Bear', 2, 2, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Littjara Mirrorlake: only the token has the counter', () => {
    const { played } = run('Littjara Mirrorlake', {
      seats: {
        P1: {
          battlefield: ['Littjara Mirrorlake', 'Scenario Bear', ...n('Forest', 4), 'Island'],
        },
      },
      script: [p1('/Littjara Mirrorlake.*copy/', ['Scenario Bear'])],
      expect: [],
    });
    const bears = permanents(played).filter((perm) => perm.name === 'Scenario Bear');
    expect(bears.map((perm) => [perm.isToken, perm.power]).sort()).toEqual([
      [false, 2],
      [true, 3],
    ]);
  });
});

describe('casting from exile and the top of the library', () => {
  it('Misthollow Griffin and Squee, the Immortal are cast from exile for their mana cost', () => {
    for (const [name, land] of [
      ['Misthollow Griffin', 'Island'],
      ['Squee, the Immortal', 'Mountain'],
    ] as const) {
      const scenario = (lands: number) => ({
        seats: {
          P1: { battlefield: [name, 'Wastes', ...n(land, lands)], hand: ['Scenario Banish'] },
        },
        script: [p1('/^Cast Scenario Banish/', [name]), p1(`/^Cast ${name}/`)],
      });
      expect(offered(name, scenario(4))).toBe(true);
      expect(offered(name, scenario(2))).toBe(false);
    }
  });

  it('Into the Pit: it can sacrifice itself, but never a land', () => {
    const scenario = {
      seats: { P1: { battlefield: ['Into the Pit', 'Wastes'], libraryTop: ['Scenario Bear'] } },
      script: [p1('/^Cast Scenario Bear/')],
    };
    expect(
      play('Into the Pit', {
        ...scenario,
        expect: [
          zone('battlefield', { has: ['Scenario Bear', 'Wastes'] }),
          zone('graveyard', { has: ['Into the Pit'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Falco Spara, Pactweaver: a counter of your choice, and no cast without one', () => {
    const scenario = (shield: number, script: unknown[]) => ({
      seats: {
        P1: {
          battlefield: [
            { card: 'Falco Spara, Pactweaver', counters: { shield } },
            { card: 'Scenario Ogre', counters: { '+1/+1': shield } },
            'Wastes',
          ],
          libraryTop: ['Scenario Bear'],
        },
      },
      script,
    });
    const cast = p1('/^Cast Scenario Bear/');
    expect(offered('Falco Spara, Pactweaver', scenario(0, [cast]))).toBe(false);
    expect(
      play('Falco Spara, Pactweaver', {
        ...scenario(1, [cast, p1('/Scenario Ogre/')]),
        expect: [
          stats('Scenario Ogre', 4, 4),
          counters('Falco Spara, Pactweaver', 'shield', 1),
          zone('battlefield', { has: ['Scenario Bear'] }),
        ],
      }),
    ).toEqual([]);
  });
});

describe('granted keywords', () => {
  it('Corrosive Mentor: wither counts outside combat, only for black creatures, and not on players', () => {
    const duel = (fighter: string) => ({
      seats: {
        P1: { battlefield: ['Corrosive Mentor', fighter, 'Wastes'], hand: ['Scenario Duel'] },
        P2: { battlefield: ['Scenario Ogre'] },
      },
      script: [p1('/^Cast Scenario Duel/', [fighter, 'Scenario Ogre'])],
    });
    expect(
      play('Corrosive Mentor', {
        ...duel('Scenario Rat'),
        expect: [stats('Scenario Ogre', 2, 2, 'P2')],
      }),
    ).toEqual([]);
    expect(
      play('Corrosive Mentor', {
        ...duel('Scenario Bear'),
        expect: [stats('Scenario Ogre', 4, 4, 'P2')],
      }),
    ).toEqual([]);
    expect(
      play('Corrosive Mentor', {
        seats: { P1: { battlefield: ['Corrosive Mentor', 'Scenario Rat'] } },
        script: [attack(['__no_attack__', 'P2'])],
        continue: combat,
        expect: [life('P2', 38)],
      }),
    ).toEqual([]);
  });

  it('Cyberman Patrol: once for two blockers, and nothing for an unblocked attacker', () => {
    const attacked = (blockers: string[], expected: number, damage: unknown[] = []) =>
      play('Cyberman Patrol', {
        seats: {
          P1: { battlefield: ['Cyberman Patrol', 'Scenario Robot'] },
          P2: { battlefield: n('Scenario Bear', 2) },
        },
        script: [attack(['__no_attack__', 'P2']), block(blockers), ...damage],
        continue: combat,
        expect: [life('P2', expected)],
      });
    const divide = p1('/damage/');
    expect(attacked(['Scenario Robot', 'Scenario Robot'], 37, [divide])).toEqual([]);
    expect(attacked(['__no_block__', '__no_block__'], 38)).toEqual([]);
  });

  it('Urborg removes one of two abilities, and Hammerheim every landwalk', () => {
    expect(
      play('Urborg', {
        seats: { P1: { battlefield: ['Urborg', 'Scenario Squire'] } },
        script: [p1('/Urborg.*first strike/', ['Scenario Squire']), p1('/first strike/')],
        expect: [keywords('Scenario Squire', { lacks: ['first strike'] })],
      }),
    ).toEqual([]);
    expect(
      play('Hammerheim', {
        seats: { P1: { battlefield: ['Hammerheim', 'Scenario Lurker'] } },
        script: [p1('/Hammerheim.*landwalk/', ['Scenario Lurker'])],
        expect: [keywords('Scenario Lurker', { lacks: ['swampwalk', 'islandwalk'] })],
      }),
    ).toEqual([]);
  });
});

describe('decayed tokens (CR 702.147)', () => {
  it('Crowded Crypt: a Zombie that attacks is sacrificed at end of combat', () => {
    expect(
      play('Crowded Crypt', {
        seats: {
          P1: {
            battlefield: [{ card: 'Crowded Crypt', counters: { corpse: 1 } }, ...n('Swamp', 6)],
          },
        },
        turn: { player: 'P4' },
        script: [p1('/Crowded Crypt.*Zombie/'), attack(['P2'])],
        continue: { throughNextTurn: true, toEndStep: true, ...combat },
        expect: [life('P2', 38), zone('battlefield', { lacks: ['Zombie'] })],
      }),
    ).toEqual([]);
  });

  it('Ghoulish Procession: one Zombie for a mass death, however many died', () => {
    const { played } = run('Ghoulish Procession', {
      seats: {
        P1: {
          battlefield: ['Ghoulish Procession', 'Scenario Bear', 'Scenario Whelp', 'Wastes'],
          hand: ['Scenario Sweep'],
        },
      },
      script: [p1('/^Cast Scenario Sweep/')],
      expect: [],
    });
    const zombies = permanents(played).filter((perm) => perm.name === 'Zombie');
    expect(zombies.map((perm) => [perm.power, perm.toughness])).toEqual([[2, 2]]);
  });
});

describe('modified creatures (CR 700.9)', () => {
  it('Towashi Guide-Bot costs {1} less for each', () => {
    const scenario = (lands: number) => ({
      seats: {
        P1: {
          battlefield: [
            'Towashi Guide-Bot',
            { card: 'Scenario Bear', counters: { '+1/+1': 1 } },
            'Scenario Whelp',
            { card: 'Scenario Blade', attachedTo: { player: 'P1', card: 'Scenario Whelp' } },
            ...n('Wastes', lands),
          ],
        },
      },
      script: [p1('/Towashi Guide-Bot.*[Dd]raw/')],
    });
    expect(offered('Towashi Guide-Bot', scenario(2))).toBe(true);
    expect(offered('Towashi Guide-Bot', scenario(1))).toBe(false);
  });

  it('Thundering Raiju counts your other modified creatures', () => {
    expect(
      play('Thundering Raiju', {
        seats: {
          P1: {
            battlefield: ['Thundering Raiju', { card: 'Scenario Bear', counters: { '+1/+1': 1 } }],
          },
        },
        script: [attack(['P2', '__no_attack__']), p1('/Thundering Raiju/', ['Thundering Raiju'])],
        continue: combat,
        expect: [life('P2', 35), life('P3', 39), stats('Thundering Raiju', 4, 4)],
      }),
    ).toEqual([]);
  });

  it('Akki Battle Squad: one additional combat phase', () => {
    expect(
      play('Akki Battle Squad', {
        seats: {
          P1: {
            battlefield: ['Akki Battle Squad', { card: 'Scenario Bear', counters: { '+1/+1': 1 } }],
          },
        },
        script: [attack(['__no_attack__', 'P2']), attack(['__no_attack__', 'P2'])],
        continue: combat,
        expect: [life('P2', 34)],
      }),
    ).toEqual([]);
  });
});

describe('one-off abilities', () => {
  it("Magewright's Stone: a mana ability with {T} counts, a creature with none is no target", () => {
    const untap = (target: string) => ({
      seats: {
        P1: {
          battlefield: ["Magewright's Stone", { card: target, tapped: true }, 'Wastes'],
        },
      },
      script: [p1("/Magewright's Stone/", [target])],
    });
    expect(offered("Magewright's Stone", untap('Scenario Grower'))).toBe(true);
    expect(offered("Magewright's Stone", untap('Scenario Bear'))).toBe(false);
  });

  it('Domri, Anarch of Bolas: a sorcery can still be countered', () => {
    expect(
      play('Domri, Anarch of Bolas', {
        seats: {
          P1: { battlefield: ['Domri, Anarch of Bolas'], hand: ['Scenario Lore'] },
          P2: { battlefield: ['Island'], hand: ['Scenario Denial'] },
        },
        script: [
          p1('/Domri, Anarch of Bolas.*Add/'),
          p1('/G/'),
          p1('/^Cast Scenario Lore/'),
          p2('/^Cast Scenario Denial/', ['Scenario Lore']),
        ],
        expect: [life('P1', 40)],
      }),
    ).toEqual([]);
  });

  it('Crawling Barrens stays a land if you leave it as it is', () => {
    const { played } = run('Crawling Barrens', {
      seats: { P1: { battlefield: ['Crawling Barrens', ...n('Wastes', 4)] } },
      script: [p1('/Crawling Barrens.*counters/'), p1('/Leave it as it is/')],
      expect: [counters('Crawling Barrens', '+1/+1', 2)],
    });
    const barrens = permanents(played).find((perm) => perm.name === 'Crawling Barrens');
    expect(barrens?.types).toEqual(['Land']);
  });

  it('Elixir gains nothing when the graveyard holds only lands', () => {
    expect(
      play('Elixir', {
        seats: { P1: { battlefield: ['Elixir', ...n('Wastes', 5)], graveyard: ['Mountain'] } },
        script: [p1('/Elixir/')],
        expect: [life('P1', 40), zone('graveyard', { has: ['Mountain'] })],
      }),
    ).toEqual([]);
  });

  it('Gloomshrieker is exiled when it is one of many that die', () => {
    expect(
      play('Gloomshrieker', {
        seats: {
          P1: {
            battlefield: ['Gloomshrieker', 'Scenario Bear', 'Wastes'],
            hand: ['Scenario Sweep'],
          },
        },
        script: [p1('/^Cast Scenario Sweep/')],
        expect: [
          zone('exile', { has: ['Gloomshrieker'], lacks: ['Scenario Bear'] }),
          zone('graveyard', { has: ['Scenario Bear'], lacks: ['Gloomshrieker'] }),
        ],
      }),
    ).toEqual([]);
  });
});

describe('the other lines of these cards', () => {
  it.each([
    ['Littjara Mirrorlake', 'U'],
    ['Wandering Fumarole', 'U'],
    ['Wandering Fumarole', 'R'],
    ['Hammerheim', 'R'],
  ])('%s taps for {%s}', (land, color) => {
    const scenario = (name: string) => ({
      seats: { P1: { battlefield: [land], hand: [name] } },
      script: [p1(`/^Cast ${name}/`)],
    });
    const spell = color === 'U' ? 'Scenario Wisp' : 'Scenario Imp';
    expect(offered(land, scenario(spell))).toBe(true);
    expect(offered(land, scenario('Scenario Rat'))).toBe(false);
  });

  it('Falco Spara, Pactweaver enters with a shield counter', () => {
    expect(
      play('Falco Spara, Pactweaver', {
        seats: {
          P1: {
            battlefield: ['Forest', 'Plains', 'Island', 'Wastes'],
            hand: ['Falco Spara, Pactweaver'],
          },
        },
        script: [p1('/^Cast Falco Spara/')],
        expect: [counters('Falco Spara, Pactweaver', 'shield', 1)],
      }),
    ).toEqual([]);
  });

  it('Starfield of Nyx returns an enchantment card at your upkeep', () => {
    expect(
      play('Starfield of Nyx', {
        seats: {
          P1: {
            battlefield: ['Starfield of Nyx'],
            graveyard: ['Scenario Shrine', 'Scenario Bear'],
          },
        },
        turn: { player: 'P4' },
        script: [p1('Yes')],
        continue: { throughUpkeeps: 1 },
        expect: [
          zone('battlefield', { has: ['Scenario Shrine'] }),
          zone('graveyard', { has: ['Scenario Bear'] }),
        ],
      }),
    ).toEqual([]);
  });
});
