/**
 * Aids for the next spell (CR 702.51, 702.126), persist and undying granted for a turn (702.79,
 * 702.93), damage redirected to a creature (614.9), looking at one hidden card (701.20a), copying
 * an ability by its source (707.10, 113.7), and other one-line activated and static abilities.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { EnginePlayerState, GameContext } from '../src/state/types';
import { visibleLibraryTops } from '../src/view/library-top';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch16-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Ghoul', 'Creature — Zombie', '{1}{B}', '', ['2', '2']),
  card('Scenario Count', 'Creature — Vampire', '{1}{B}', '', ['2', '4']),
  card('Scenario Asp', 'Creature — Snake', '{G}', 'Deathtouch, lifelink', ['1', '1']),
  card('Scenario Boar', 'Creature — Boar', '{3}{R}', 'Trample', ['4', '4']),
  card(
    'Scenario Spy',
    'Creature — Human Rogue',
    '{U}',
    'Whenever this creature deals combat damage to a player, you gain 7 life.',
    ['1', '1'],
  ),
  card('Scenario Saint', 'Creature — Human Cleric', '{W}', 'Protection from red', ['2', '2']),
  card('Scenario Captain', 'Legendary Creature — Human Soldier', '{W}', '', ['3', '3']),
  card('Scenario Gem', 'Artifact', '{2}', '{T}: You gain 2 life.'),
  card('Scenario Crown', 'Legendary Artifact', '{2}', '{T}: You gain 4 life.'),
  card('Scenario Trinket', 'Artifact', '{2}'),
  card('Scenario Vial', 'Artifact', '{2}', '{T}, Sacrifice this artifact: You gain 2 life.'),
  card('Scenario Tale', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Zap', 'Sorcery', '{1}', 'Destroy target creature.'),
  card('Scenario Sweep', 'Sorcery', '{1}', 'Destroy all creatures.'),
  card('Scenario Flare', 'Sorcery', '{R}', 'Scenario Flare deals 3 damage to any target.'),
  card('Scenario Quake', 'Sorcery', '{1}', 'Scenario Quake deals 2 damage to each player.'),
  card('Scenario Salve', 'Instant', '{1}', 'You gain 3 life.'),
  card('Scenario Flood', 'Sorcery', '{1}', 'Target player mills two cards.'),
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
    'static-lines-batch16.test.ts',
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
    ...pinned("Mishra's Bauble"),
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
const P2_TURN = { turn: { player: 'P2' } };

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const read = (yes: string, no: string, type = 'Artifact') => {
      expect(reads(yes, type)).toBe(true);
      expect(reads(no, type)).toBe(false);
    };
    read(
      '{T}: The next spell you cast this turn has convoke.',
      '{T}: The next spell you cast this turn has cascade.',
    );
    read(
      '{T}: Return a creature card at random from your graveyard to your hand.',
      "{T}: Return a creature card at random from target opponent's graveyard to your hand.",
    );
    read(
      'All damage that would be dealt to you is dealt to equipped creature instead.',
      'All damage that would be dealt to you is dealt to target creature instead.',
    );
    read(
      'This creature can block only creatures with flying.',
      'This creature can block only creatures with power 2 or less.',
      'Creature',
    );
    read(
      '{T}: Copy target activated or triggered ability you control from an enchantment source. You may choose new targets for the copy.',
      '{T}: Copy target activated or triggered ability you control from a snow source. You may choose new targets for the copy.',
    );
  });
});

describe('persist and undying granted for a turn', () => {
  it('Cauldron of Souls: each chosen creature returns with a -1/-1 counter, the others stay dead', () => {
    expect(
      play('Cauldron of Souls', {
        seats: {
          P1: {
            battlefield: [
              'Cauldron of Souls',
              'Swamp',
              'Scenario Bear',
              'Scenario Ghoul',
              'Scenario Count',
            ],
            hand: ['Scenario Sweep'],
          },
        },
        script: [
          p1('/Cauldron of Souls/'),
          p1('/^Target Scenario Bear/'),
          p1('/^Target Scenario Ghoul/'),
          p1('/no more targets/'),
          p1('/^Cast Scenario Sweep/'),
          p1('/Scenario Bear: Persist/'),
        ],
        expect: [
          counters('Scenario Bear', '-1/-1', 1),
          counters('Scenario Ghoul', '-1/-1', 1),
          zone('graveyard', { has: ['Scenario Count'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Cauldron Haze: a creature that already has a -1/-1 counter does not return', () => {
    expect(
      play('Cauldron Haze', {
        seats: {
          P1: {
            battlefield: [...n('Swamp', 3), { card: 'Scenario Ogre', counters: { '-1/-1': 1 } }],
            hand: ['Cauldron Haze', 'Scenario Zap'],
          },
        },
        script: [
          p1('/^Cast Cauldron Haze/'),
          p1('/^Target Scenario Ogre/'),
          p1('/^Cast Scenario Zap/', ['Scenario Ogre']),
        ],
        expect: [zone('graveyard', { has: ['Scenario Ogre'] })],
      }),
    ).toEqual([]);
  });

  it('Dusk Legion Sergeant: your Vampires only', () => {
    expect(
      play('Dusk Legion Sergeant', {
        seats: {
          P1: {
            battlefield: [
              'Dusk Legion Sergeant',
              ...n('Swamp', 3),
              'Scenario Count',
              'Scenario Bear',
            ],
            hand: ['Scenario Sweep'],
          },
        },
        script: [p1('/Dusk Legion Sergeant/'), p1('/^Cast Scenario Sweep/')],
        expect: [
          counters('Scenario Count', '-1/-1', 1),
          zone('graveyard', { has: ['Scenario Bear', 'Dusk Legion Sergeant'] }),
        ],
      }),
    ).toEqual([]);
  });
});

describe('a random card out of the graveyard', () => {
  it('Tomb Tyrant: a Zombie creature card, only on your turn and with three of them', () => {
    const activate = (graveyard: string[], player = 'P1') =>
      offered('Tomb Tyrant', {
        turn: { player },
        seats: {
          P1: { battlefield: ['Tomb Tyrant', ...n('Swamp', 3), 'Scenario Rat'], graveyard },
        },
        script: [p1('/Tomb Tyrant.*at random/'), p1('/Sacrifice Scenario Rat/')],
      });
    expect(activate(n('Scenario Ghoul', 3))).toBe(true);
    expect(activate(n('Scenario Ghoul', 2))).toBe(false);
    expect(activate(n('Scenario Ghoul', 3), 'P2')).toBe(false);
    expect(
      play('Tomb Tyrant', {
        seats: {
          P1: {
            battlefield: ['Tomb Tyrant', ...n('Swamp', 3), 'Scenario Rat'],
            graveyard: [...n('Scenario Ghoul', 3), 'Scenario Ogre'],
          },
        },
        script: [p1('/Tomb Tyrant.*at random/'), p1('/Sacrifice Scenario Rat/')],
        expect: [
          stats('Scenario Ghoul', 3, 3),
          zone('graveyard', {
            has: ['Scenario Ghoul', 'Scenario Ghoul', 'Scenario Ogre', 'Scenario Rat'],
          }),
        ],
      }),
    ).toEqual([]);
  });

  it('Charmbreaker Devils: nothing to return is no error, and the choice is nobody’s', () => {
    for (const [graveyard, has] of [
      [['Scenario Bear'], []],
      [['Scenario Bear', 'Scenario Tale'], ['Scenario Tale']],
    ] as const)
      expect(
        play('Charmbreaker Devils', {
          seats: { P1: { battlefield: ['Charmbreaker Devils'], graveyard: [...graveyard] } },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [zone('hand', { has: [...has], lacks: ['Scenario Bear'] })],
        }),
      ).toEqual([]);
  });
});

describe('looking at one hidden card', () => {
  const lookAt = (name: string, script: unknown[], seat: Record<string, unknown>) =>
    run(name, {
      seats: { P1: { battlefield: [name, 'Swamp'], hand: ['Scenario Flood'] }, P2: seat },
      script,
      expect: [],
    }).played;

  it("Mishra's Bauble: only its controller sees the card, until it moves", () => {
    const seat = { libraryTop: ['Scenario Ogre'] };
    const looked = lookAt("Mishra's Bauble", [p1("/Mishra's Bauble/", ['P2'])], seat);
    const tops = (played: typeof looked, viewer: string) =>
      visibleLibraryTops((played.engine as unknown as { ctx: GameContext }).ctx, viewer).map(
        (entry) => [entry.player, entry.card.name],
      );
    expect(tops(looked, 'P1')).toEqual([['P2', 'Scenario Ogre']]);
    expect(tops(looked, 'P2')).toEqual([]);
    expect(tops(looked, 'P3')).toEqual([]);
    // The shared log says that it happened, never which card.
    const event = looked.engine
      .getState()
      .eventLog.find((entry) => entry.type === 'lookAtLibraryTop');
    expect(JSON.stringify(event)).not.toContain('Ogre');

    const milled = lookAt(
      "Mishra's Bauble",
      [p1("/Mishra's Bauble/", ['P2']), p1('/^Cast Scenario Flood/', ['P2'])],
      seat,
    );
    expect(tops(milled, 'P1')).toEqual([]);
  });

  it("Urza's Bauble: one card of the hand, not the others", () => {
    const looked = lookAt("Urza's Bauble", [p1("/Urza's Bauble/", ['P2'])], {
      hand: ['Scenario Ogre', 'Scenario Bear', 'Scenario Rat'],
    });
    const viewer = looked.engine.getState().players.find((player) => player.id === 'P1') as
      EnginePlayerState | undefined;
    expect(viewer?.knownHandCards).toHaveLength(1);
  });
});

describe('copying an ability by its source', () => {
  it("The Peregrine Dynamo: another legendary source that isn't a commander", () => {
    const gains: Record<string, number> = { 'Scenario Crown': 4, 'Scenario Gem': 2 };
    const activated = (source: string, commanders?: Record<string, string[]>) =>
      offered('The Peregrine Dynamo', {
        seats: { P1: { battlefield: ['The Peregrine Dynamo', 'Swamp', source] } },
        ...(commanders === undefined ? {} : { commanders }),
        script: [
          p1(`/^${source}/`),
          p1('/The Peregrine Dynamo/', [`${source} — {T}: You gain ${gains[source]!} life.`]),
        ],
      });
    expect(activated('Scenario Crown')).toBe(true);
    expect(activated('Scenario Gem')).toBe(false);
    expect(activated('Scenario Crown', { P1: ['Scenario Crown'] })).toBe(false);
  });

  it('Abstruse Archaic: a colorless source, even one that left the battlefield', () => {
    expect(
      play('Abstruse Archaic', {
        seats: { P1: { battlefield: ['Abstruse Archaic', 'Swamp', 'Scenario Vial'] } },
        script: [
          p1('/^Scenario Vial/'),
          p1('/Abstruse Archaic/', [
            'Scenario Vial — {T}, Sacrifice this artifact: You gain 2 life.',
          ]),
        ],
        expect: [life('P1', 44)],
      }),
    ).toEqual([]);
  });
});

describe('the next spell you cast this turn', () => {
  it('Archway of Innovation: improvise for one spell only', () => {
    const cast = (script: unknown[]) =>
      offered('Archway of Innovation', {
        seats: {
          P1: {
            battlefield: [
              'Archway of Innovation',
              'Island',
              'Scenario Gem',
              'Scenario Trinket',
              'Scenario Crown',
            ],
            hand: ['Scenario Tale', 'Scenario Tale'],
          },
        },
        script,
      });
    const tale = p1('/^Cast Scenario Tale/');
    const archway = p1('/Archway of Innovation.*improvise/');
    expect(cast([archway, tale])).toBe(true);
    // The second spell has no improvise, and both lands are spent.
    expect(cast([archway, tale, tale])).toBe(false);
  });

  it('Wand of the Worldsoul: gone at the end of the turn', () => {
    expect(
      offered('Wand of the Worldsoul', {
        seats: {
          P1: {
            battlefield: ['Wand of the Worldsoul', 'Scenario Bear', 'Scenario Rat'],
            hand: ['Scenario Salve'],
          },
        },
        script: [p1('/Wand of the Worldsoul.*convoke/'), none, p2('/^Cast Scenario Salve/')],
        continue: { throughPrecombatMains: 1 },
      }),
    ).toBe(false);
  });
});

describe('damage redirected to a creature', () => {
  const attacked = (
    attacker: string,
    host: string,
    expect: unknown[],
    extra: Record<string, unknown> = {},
  ) =>
    play('Pariah', {
      ...P2_TURN,
      seats: {
        P1: {
          battlefield: [host, { card: 'Pariah', attachedTo: { player: 'P1', card: host } }],
        },
        P2: { battlefield: [attacker] },
      },
      script: [
        p2('Declare attackers', ['P1']),
        ...(host === 'Scenario Ogre' ? [p1('Declare blockers', ['__no_block__'])] : []),
      ],
      continue: combat,
      expect,
      ...extra,
    });

  it('Pariah: the redirected damage keeps its source and its abilities', () => {
    const unhurt = life('P1', 40);
    // Deathtouch destroys the creature and lifelink gains the life (CR 702.2b, 702.15b).
    expect(
      attacked('Scenario Asp', 'Scenario Ogre', [
        unhurt,
        life('P2', 41),
        zone('graveyard', { has: ['Scenario Ogre', 'Pariah'] }),
      ]),
    ).toEqual([]);
    // It is not combat damage to a player.
    expect(attacked('Scenario Spy', 'Scenario Ogre', [unhurt, life('P2', 40)])).toEqual([]);
    expect(
      attacked('Scenario Boar', 'Scenario Ogre', [
        unhurt,
        zone('graveyard', { has: ['Scenario Ogre'] }),
      ]),
    ).toEqual([]);
  });

  it('Pariah: protection prevents what is redirected (CR 702.16e)', () => {
    expect(
      play('Pariah', {
        seats: {
          P1: {
            battlefield: [
              'Mountain',
              'Scenario Saint',
              { card: 'Pariah', attachedTo: { player: 'P1', card: 'Scenario Saint' } },
            ],
            hand: ['Scenario Flare'],
          },
        },
        script: [p1('/^Cast Scenario Flare/', ['P1'])],
        expect: [life('P1', 40), zone('battlefield', { has: ['Scenario Saint', 'Pariah'] })],
      }),
    ).toEqual([]);
  });

  it("Pariah's Shield: a source that damages each player, and no redirection while unattached", () => {
    const quake = (attached: boolean) =>
      play("Pariah's Shield", {
        seats: {
          P1: {
            battlefield: [
              'Mountain',
              'Scenario Bear',
              attached
                ? { card: "Pariah's Shield", attachedTo: { player: 'P1', card: 'Scenario Bear' } }
                : "Pariah's Shield",
            ],
            hand: ['Scenario Quake'],
          },
        },
        script: [p1('/^Cast Scenario Quake/')],
        expect: [
          life('P1', attached ? 40 : 38),
          life('P2', 38),
          life('P3', 38),
          zone(attached ? 'graveyard' : 'battlefield', { has: ['Scenario Bear'] }),
          zone('battlefield', { has: ["Pariah's Shield"] }),
        ],
      });
    expect(quake(true)).toEqual([]);
    expect(quake(false)).toEqual([]);
  });
});

describe('one-line statics, counts and commander abilities', () => {
  it('Brazen Borrower: which attackers it can block', () => {
    const blocks = (attacker: string) =>
      offered('Brazen Borrower // Petty Theft', {
        ...P2_TURN,
        seats: {
          P1: { battlefield: ['Brazen Borrower // Petty Theft'] },
          P2: { battlefield: [attacker] },
        },
        script: [p2('Declare attackers', ['P1']), p1('Declare blockers', [attacker])],
        continue: combat,
      });
    expect(blocks('Scenario Wisp')).toBe(true);
    expect(blocks('Scenario Bear')).toBe(false);
  });

  it('Nezahal, Primal Tide: no maximum hand size', () => {
    expect(
      play('Nezahal, Primal Tide', {
        seats: { P1: { battlefield: ['Nezahal, Primal Tide'], hand: n('Island', 9) } },
        script: [none],
        continue: { ...toEnd, throughNextTurn: true },
        expect: [zone('hand', { has: n('Island', 9) })],
      }),
    ).toEqual([]);
  });

  it("Olivia's Wrath and Scavenger Regent: each creature that isn't of the type", () => {
    expect(
      play("Olivia's Wrath", {
        seats: {
          P1: {
            battlefield: [...n('Swamp', 5), 'Scenario Count', 'Scenario Count', 'Scenario Ogre'],
            hand: ["Olivia's Wrath"],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1("/^Cast Olivia's Wrath/")],
        expect: [
          stats('Scenario Ogre', 2, 2),
          zone('battlefield', { has: ['Scenario Count', 'Scenario Count'] }),
          zone('graveyard', { has: ['Scenario Bear'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Trenchpost: a card for each Locus', () => {
    expect(
      play('Trenchpost', {
        seats: {
          P1: { battlefield: ['Trenchpost', 'Trenchpost', ...n('Swamp', 3)] },
          P2: { libraryTop: ['Island', 'Plains', 'Mountain'] },
        },
        script: [p1('/Trenchpost.*mills/', ['P2'])],
        expect: [zone('graveyard', { has: ['Island', 'Plains'], lacks: ['Mountain'] }, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Audience with Trostani: the new Plant counts, and equal names count once', () => {
    expect(
      play('Audience with Trostani', {
        seats: {
          P1: {
            battlefield: n('Forest', 3),
            hand: ['Audience with Trostani'],
            libraryTop: ['Island', 'Plains'],
          },
        },
        script: [p1('/^Cast Audience with Trostani/')],
        expect: [
          zone('battlefield', { has: ['Plant'] }),
          zone('hand', { has: ['Island'], lacks: ['Plains'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Cloakwood Hermit: the Squirrels enter tapped', () => {
    const { played } = run('Cloakwood Hermit', {
      commanders: { P1: ['Scenario Captain'] },
      seats: {
        P1: {
          battlefield: ['Cloakwood Hermit', 'Scenario Captain', 'Swamp', 'Scenario Bear'],
          hand: ['Scenario Zap'],
        },
      },
      script: [p1('/^Cast Scenario Zap/', ['Scenario Bear']), none],
      continue: toEnd,
      expect: [],
    });
    const squirrels = played.engine
      .getState()
      .battlefield.filter((permanent) => permanent.name === 'Squirrel');
    expect(squirrels.map((permanent) => permanent.tapped)).toEqual([true, true]);
  });

  it('Popular Entertainer: the damaged player’s creature is goaded', () => {
    expect(
      play('Popular Entertainer', {
        commanders: { P1: ['Scenario Captain'] },
        seats: {
          P1: { battlefield: ['Popular Entertainer', 'Scenario Captain'] },
          P2: { battlefield: [{ card: 'Scenario Rat', tapped: true }] },
          P3: { battlefield: ['Scenario Ogre'] },
        },
        script: [p1('Declare attackers', ['P2'])],
        continue: combat,
        expect: [life('P2', 37), { event: { type: 'goad', payload: 'Scenario Rat', count: 1 } }],
      }),
    ).toEqual([]);
  });

  it('Moonring Island: two blue permanents', () => {
    const look = (blue: string[]) =>
      offered('Moonring Island', {
        seats: { P1: { battlefield: ['Moonring Island', 'Island', ...blue] } },
        script: [p1('/Moonring Island.*top card/', ['P2'])],
      });
    expect(look(['Scenario Spy', 'Scenario Wisp'])).toBe(true);
    expect(look(['Scenario Spy'])).toBe(false);
  });
});
