/**
 * Abilities that statics and emblems give to cards in other zones (CR 113.6, 114.4), waterbend and
 * other help with an ability's mana, "has all activated abilities of" (613.1f), devour (702.82)
 * and affinity (702.41).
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
  readFileSync(new URL('./fixtures/static-lines-batch18-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Rogue', 'Creature — Human Rogue', '{1}', '', ['3', '3']),
  card('Scenario Healer', 'Creature — Elf Druid', '{G}', '{T}: You gain 3 life.', ['1', '1']),
  card('Scenario Tinker', 'Creature — Goblin', '{R}', '{T}: You gain 3 life.', ['1', '1']),
  card('Scenario Druid', 'Creature — Elf Druid', '{G}', '{T}: Add {G}.', ['1', '1']),
  card(
    'Scenario Count',
    'Creature — Shade',
    '{1}',
    "Scenario Count's power and toughness are each equal to the number of lands you control.",
    ['*', '*'],
  ),
  card('Scenario Tale', 'Instant', '{1}', 'You gain 5 life.'),
  card('Scenario Peek', 'Sorcery', '{1}', 'Draw a card.'),
  card('Scenario Study', 'Sorcery', '{1}', 'Draw two cards.'),
  card('Scenario Rite', 'Instant', '{1}', 'Destroy target creature.'),
  card('Scenario Relic', 'Artifact', '{2}'),
  card('Scenario Town', 'Land — Town', '', '{T}: Add {U}.'),
  card(
    'Scenario Mirror',
    'Creature — Shapeshifter',
    '{1}',
    'You may have this creature enter as a copy of any creature on the battlefield.',
    ['0', '1'],
  ),
  card('Scenario Hush', 'Sorcery', '{1}', 'Target creature loses all abilities until end of turn.'),
  card('Scenario Gift', 'Enchantment', '{1}', 'Creatures you control have "{T}: You gain 1 life."'),
  card('Scenario Void', 'Enchantment', '{1}', 'All creatures lose all abilities.'),
  card(
    'Scenario Twin',
    'Sorcery',
    '{1}',
    "Create a token that's a copy of target creature you control.",
  ),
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
    'static-lines-batch18.test.ts',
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
    ...pinned('Mycoloth'),
    oracleId: 'probe',
    typeLine,
    types: [typeLine],
    subtypes,
    oracleText,
  }).modeled;

const stats = (name: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: name, power, toughness, player },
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
    read(
      'Each land card in your hand has cycling {R}.',
      'Each land card in your graveyard has cycling {R}.',
    );
    read(
      'Each creature card in your graveyard has unearth {2}.',
      "Each creature card in an opponent's graveyard has unearth {2}.",
    );
    read('Waterbend {4}: Draw a card.', 'Waterbend—Discard a card: Draw a card.');
    read(
      'This creature has all activated abilities of all creature cards in all graveyards.',
      'This creature has all triggered abilities of all creature cards in all graveyards.',
    );
    // Nothing the card does exiles anything it could be linked to (CR 607.2a).
    expect(
      reads(
        'This creature has all activated abilities of all creature cards exiled with it.',
        'Creature',
      ),
    ).toBe(false);
    read('Devour 1', 'Devour X, where X is the number of lands you control');
    read('Affinity for Slivers', 'Affinity for snails you once loved');
  });
});

describe('abilities given to cards in other zones (CR 113.6)', () => {
  it("Return the Past: no flashback on another player's turn", () => {
    const seats = {
      P1: { battlefield: ['Return the Past', 'Island'], graveyard: ['Scenario Tale'] },
    };
    const script = [p1('/^Cast Scenario Tale/')];
    expect(offered('Return the Past', { seats, script })).toBe(true);
    expect(offered('Return the Past', { seats, script, turn: { player: 'P2' } })).toBe(false);
  });

  it('Rhet-Tomb Mystic gives cycling to creature cards only', () => {
    const cycle = (name: string) =>
      offered('Rhet-Tomb Mystic', {
        seats: { P1: { battlefield: ['Rhet-Tomb Mystic', ...n('Island', 2)], hand: [name] } },
        script: [p1(`/${name}.*[Cc]ycling/`)],
      });
    expect([cycle('Scenario Bear'), cycle('Scenario Relic'), cycle('Forest')]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('Solemn Doomguide gives unearth to its four classes only', () => {
    const unearth = (name: string) =>
      offered('Solemn Doomguide', {
        seats: { P1: { battlefield: ['Solemn Doomguide', ...n('Swamp', 2)], graveyard: [name] } },
        script: [p1(`/${name}.*[Uu]nearth/`)],
      });
    expect([unearth('Scenario Rogue'), unearth('Scenario Bear')]).toEqual([true, false]);
  });

  it("Graywater's Fixer: encore costs the card's mana value", () => {
    const encore = (lands: number) =>
      offered("Graywater's Fixer", {
        seats: {
          P1: {
            battlefield: [{ card: "Graywater's Fixer", tapped: true }, ...n('Swamp', lands)],
            graveyard: ['Scenario Rogue'],
          },
        },
        script: [p1('/Scenario Rogue.*[Ee]ncore/')],
        expect: [zone('exile', { has: ['Scenario Rogue'] })],
      });
    expect([encore(0), encore(1)]).toEqual([false, true]);
  });

  it('Young Deathclaws: scavenge reads a "*" power where the card is', () => {
    expect(
      play('Young Deathclaws', {
        seats: {
          P1: {
            battlefield: ['Young Deathclaws', ...n('Forest', 3)],
            graveyard: ['Scenario Count'],
          },
        },
        script: [p1('/Scenario Count.*[Ss]cavenge/', ['Young Deathclaws'])],
        expect: [stats('Young Deathclaws', 7, 5)],
      }),
    ).toEqual([]);
  });

  it("Wrenn and Six's emblem gives instant and sorcery cards retrace", () => {
    const emblem = (name: string, activate: boolean) =>
      offered('Wrenn and Six', {
        seats: {
          P1: {
            battlefield: [{ card: 'Wrenn and Six', counters: { loyalty: 7 } }, 'Mountain'],
            hand: ['Forest'],
            graveyard: [name],
          },
        },
        script: [...(activate ? [p1('/Wrenn and Six.*7/')] : []), p1(`/^Cast ${name}/`)],
      });
    expect(emblem('Scenario Tale', true)).toBe(true);
    expect(emblem('Scenario Tale', false)).toBe(false);
    expect(emblem('Scenario Rogue', true)).toBe(false);
  });

  it("Ob Nixilis Reignited: the emblem's owner loses life for each player's draw", () => {
    expect(
      play('Ob Nixilis Reignited', {
        seats: {
          P1: {
            battlefield: [{ card: 'Ob Nixilis Reignited', counters: { loyalty: 8 } }],
          },
        },
        script: [p1('/Ob Nixilis Reignited.*8/', ['P2'])],
        continue: { throughPrecombatMains: 1 },
        // Its own draw step counts too.
        expect: [life('P2', 38), life('P1', 40)],
      }),
    ).toEqual([]);
  });
});

describe('waterbend (artifacts and creatures help with generic mana)', () => {
  it('The Unagi of Kyoshi Island: ward—waterbend may be paid by tapping', () => {
    const target = (helpers: string[]) =>
      play('The Unagi of Kyoshi Island', {
        seats: {
          P1: { battlefield: ['The Unagi of Kyoshi Island'] },
          P2: { battlefield: ['Swamp', ...helpers], hand: ['Scenario Rite'] },
        },
        turn: { player: 'P2' },
        script: [
          p2('/^Cast Scenario Rite/', ['The Unagi of Kyoshi Island']),
          ...(helpers.length === 4 ? [p2('Waterbend {4}')] : []),
        ],
        expect: [
          helpers.length === 4
            ? zone('graveyard', { has: ['The Unagi of Kyoshi Island'] })
            : zone('battlefield', { has: ['The Unagi of Kyoshi Island'] }),
        ],
      });
    expect(target([...n('Scenario Relic', 2), ...n('Scenario Ogre', 2)])).toEqual([]);
    expect(target(n('Scenario Relic', 3))).toEqual([]);
  });

  it("The Unagi of Kyoshi Island draws two on an opponent's second draw", () => {
    const { played, entry } = run('The Unagi of Kyoshi Island', {
      seats: {
        P1: { battlefield: ['The Unagi of Kyoshi Island'], libraryTop: ['Forest', 'Plains'] },
        P2: { battlefield: ['Island'], hand: ['Scenario Study'] },
      },
      turn: { player: 'P2' },
      script: [p2('/^Cast Scenario Study/')],
      expect: [zone('hand', { has: ['Forest', 'Plains'] })],
    });
    expect(scenarioFailures(played, entry)).toEqual([]);
  });

  it('Waterbender Ascension: creatures and artifacts pay only generic mana', () => {
    expect(
      play('Waterbender Ascension', {
        seats: {
          P1: {
            battlefield: [
              'Waterbender Ascension',
              ...n('Scenario Relic', 2),
              ...n('Scenario Bear', 2),
              'Scenario Ogre',
            ],
          },
          P2: { battlefield: ['Scenario Rat'] },
        },
        script: [
          p1('/^Waterbender Ascension/', ['Scenario Ogre']),
          p1('Declare attackers', ['P2']),
        ],
        continue: combat,
        expect: [
          life('P2', 36),
          { counters: { card: 'Waterbender Ascension', counter: 'quest', equals: 1 } },
        ],
      }),
    ).toEqual([]);
  });

  it("Katara, Water Tribe's Hope: X can't be 0, and taps count toward X", () => {
    const seats = {
      P1: {
        battlefield: [
          { card: "Katara, Water Tribe's Hope", tapped: true },
          ...n('Scenario Relic', 3),
          { card: 'Scenario Rat', tapped: true },
        ],
      },
    };
    expect(
      play("Katara, Water Tribe's Hope", {
        seats,
        script: [p1("/^Katara, Water Tribe's Hope.*X ?= ?3/")],
        expect: [stats('Scenario Rat', 3, 3)],
      }),
    ).toEqual([]);
    expect(
      offered("Katara, Water Tribe's Hope", {
        seats,
        script: [p1("/^Katara, Water Tribe's Hope.*X ?= ?0/")],
      }),
    ).toBe(false);
  });

  it('Water Tribe Rallier finds a small creature', () => {
    expect(
      play('Water Tribe Rallier', {
        seats: {
          P1: {
            battlefield: ['Water Tribe Rallier', ...n('Plains', 2), ...n('Scenario Relic', 3)],
            libraryTop: ['Scenario Ogre', 'Scenario Rogue', 'Forest', 'Plains'],
          },
        },
        script: [p1('/^Water Tribe Rallier/'), p1('/Scenario Rogue/')],
        expect: [zone('hand', { has: ['Scenario Rogue'], lacks: ['Scenario Ogre'] })],
      }),
    ).toEqual([]);
  });
});

describe('"has all activated abilities of" (CR 613.1f)', () => {
  it("Necrotic Ooze: mana abilities too, and nothing once the card is gone or the Ooze can't have them", () => {
    const ooze = (battlefield: string[], graveyard: string[]) => ({
      seats: {
        P1: { battlefield: ['Necrotic Ooze', ...battlefield], graveyard, hand: ['Scenario Tale'] },
      },
      script: [p1('/^Cast Scenario Tale/')],
      expect: [life('P1', 45)],
    });
    expect(offered('Necrotic Ooze', ooze([], ['Scenario Druid']))).toBe(true);
    expect(offered('Necrotic Ooze', ooze([], []))).toBe(false);
    expect(offered('Necrotic Ooze', ooze(['Scenario Void'], ['Scenario Druid']))).toBe(false);
  });

  it('Dark Impostor has the abilities of the creatures it exiled, not of other cards', () => {
    const script = [
      p1('/^Dark Impostor.*Exile/', ['Scenario Healer']),
      p1('/^Dark Impostor.*3 life/'),
    ];
    expect(
      play('Dark Impostor', {
        seats: {
          P1: { battlefield: ['Dark Impostor', ...n('Swamp', 6)] },
          P2: { battlefield: ['Scenario Healer'] },
        },
        script,
        expect: [life('P1', 43), stats('Dark Impostor', 3, 3)],
      }),
    ).toEqual([]);
    expect(
      offered('Dark Impostor', {
        seats: { P1: { battlefield: ['Dark Impostor'], graveyard: ['Scenario Healer'] } },
        script: script.slice(1),
      }),
    ).toBe(false);
  });

  it('Conspicuous Snoop has the abilities of a Goblin card on top of your library', () => {
    const snoop = (top: string) =>
      offered('Conspicuous Snoop', {
        seats: { P1: { battlefield: ['Conspicuous Snoop'], libraryTop: [top] } },
        script: [p1('/^Conspicuous Snoop.*3 life/')],
        expect: [life('P1', 43)],
      });
    expect([snoop('Scenario Tinker'), snoop('Scenario Healer')]).toEqual([true, false]);
  });

  it('Experiment Kraj needs the +1/+1 counter, and copies granted abilities too', () => {
    const kraj = (healer: unknown, other: string[], choice: string) =>
      offered('Experiment Kraj', {
        seats: {
          P1: { battlefield: ['Experiment Kraj', ...other] },
          P2: { battlefield: [healer] },
        },
        script: [p1(choice)],
      });
    const counted = { card: 'Scenario Healer', counters: { '+1/+1': 1 } };
    expect(kraj(counted, [], '/^Experiment Kraj.*3 life/')).toBe(true);
    expect(kraj('Scenario Healer', [], '/^Experiment Kraj.*3 life/')).toBe(false);
  });

  it('Marvin, Murderous Mimic: abilities another effect gave your creatures, whichever came first', () => {
    // Marvin has the granted ability itself and a second one from Scenario Bear.
    for (const battlefield of [
      ['Marvin, Murderous Mimic', 'Scenario Bear', 'Scenario Gift'],
      ['Scenario Gift', 'Scenario Bear', 'Marvin, Murderous Mimic'],
    ]) {
      const { played } = run('Marvin, Murderous Mimic', {
        seats: { P1: { battlefield } },
        script: [],
        expect: [],
      });
      const ctx = contextOf(played);
      const marvin = ctx.state.battlefield.find((perm) => perm.name.startsWith('Marvin'))!;
      expect(computeCharacteristics(ctx, marvin).activatedAbilities).toHaveLength(2);
    }
  });
});

describe('devour (CR 702.82)', () => {
  it('Mycoloth copied by a creature or a token devours as well', () => {
    expect(
      play('Mycoloth', {
        seats: {
          P1: {
            battlefield: ['Mycoloth', 'Scenario Rat', 'Forest'],
            hand: ['Scenario Mirror'],
          },
        },
        script: [
          p1('/^Cast Scenario Mirror/'),
          p1('Copy Mycoloth'),
          p1('/Scenario Rat/'),
          p1('Sacrifice no more creatures'),
        ],
        expect: [zone('graveyard', { has: ['Scenario Rat'], lacks: ['Mycoloth'] })],
      }),
    ).toEqual([]);
    expect(
      play('Mycoloth', {
        seats: {
          P1: { battlefield: ['Mycoloth', 'Scenario Rat', 'Forest'], hand: ['Scenario Twin'] },
        },
        script: [
          p1('/^Cast Scenario Twin/', ['Mycoloth']),
          p1('/Scenario Rat/'),
          p1('Sacrifice no more creatures'),
        ],
        expect: [zone('battlefield', { has: ['Mycoloth', 'Mycoloth'], lacks: ['Scenario Rat'] })],
      }),
    ).toEqual([]);
  });

  it('Mycoloth without its abilities devours nothing', () => {
    expect(
      play('Mycoloth', {
        seats: {
          P1: {
            battlefield: [...n('Forest', 5), 'Scenario Rat', 'Scenario Void'],
            hand: ['Mycoloth'],
          },
        },
        script: [p1('/^Cast Mycoloth/')],
        expect: [stats('Mycoloth', 4, 4), zone('battlefield', { has: ['Scenario Rat'] })],
      }),
    ).toEqual([]);
  });

  it("Dragon Broodmother's token devours as it enters", () => {
    expect(
      play('Dragon Broodmother', {
        seats: {
          P1: { battlefield: [{ card: 'Dragon Broodmother', tapped: true }, 'Scenario Rat'] },
        },
        script: [none, p1('/Scenario Rat/'), p1('Sacrifice no more creatures')],
        continue: {
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
          throughPrecombatMains: 1,
        },
        expect: [stats('Dragon', 3, 3), zone('graveyard', { has: ['Scenario Rat'] })],
      }),
    ).toEqual([]);
  });
});

describe('affinity (CR 702.41)', () => {
  it('Travel the Overworld costs {1} less for each Town', () => {
    const travel = (lands: string[]) =>
      offered('Travel the Overworld', {
        seats: { P1: { battlefield: lands, hand: ['Travel the Overworld'] } },
        script: [p1('/^Cast Travel the Overworld/')],
      });
    expect(travel(n('Scenario Town', 4))).toBe(true);
    expect(travel(n('Scenario Town', 3))).toBe(false);
    expect(travel(n('Island', 6))).toBe(false);
  });
});
