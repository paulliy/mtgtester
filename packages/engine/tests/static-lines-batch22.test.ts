/**
 * Abilities and flash permissions that last for the turn, changed counter placements, and what a
 * card returned to the battlefield enters as.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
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
  creature('Scenario Priest', 'Human Cleric', '{1}', ['1', '2']),
  creature('Scenario Colossus', 'Giant', '{4}', ['7', '7']),
  creature(
    'Scenario Lich',
    'Zombie Wizard',
    '{2}{B}',
    ['2', '2'],
    'Whenever another Zombie enters, you gain 4 life.',
  ),
  creature(
    'Scenario Elder',
    'Zombie Wizard',
    '{2}{B}',
    ['2', '2'],
    'Each other Zombie you control enters with an additional +1/+1 counter on it.',
  ),
  card('Scenario Lore', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Growth', 'Sorcery', '{1}', 'Put two +1/+1 counters on target creature.'),
  card('Scenario Blight', 'Sorcery', '{1}', 'Put two -1/-1 counters on target creature.'),
  card('Scenario Smite', 'Sorcery', '{1}', 'Destroy target creature.'),
  card(
    'Scenario Season',
    'Enchantment',
    '{G}',
    'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.',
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
    'static-lines-batch22.test.ts',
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

const stats = (name: string, power: number, toughness: number) => ({
  stats: { card: name, power, toughness },
});
const tapped = (name: string, equals: boolean, player = 'P1') => ({
  tapped: { card: name, equals, player },
});

describe('the pinned pool', () => {
  it.each(fixture.cards.map(({ card: pin }) => [pin.name, pin] as const))(
    '%s models',
    (_n, pin) => {
      expect(interpretCard(pin).unmodeledReasons).toEqual([]);
    },
  );
});

const theirs = { continue: { throughPrecombatMains: 1 } };

describe('abilities that last for the turn', () => {
  it('Vizkopa Guildmage: two activations are two triggers, and the next turn has none', () => {
    const drained = (script: unknown[], expected: number, rest = {}) =>
      play('Vizkopa Guildmage', {
        seats: {
          P1: {
            battlefield: ['Vizkopa Guildmage', ...n('Plains', 3), ...n('Swamp', 4)],
            hand: ['Scenario Lore'],
          },
        },
        script,
        ...rest,
        expect: [life('P2', expected)],
      });
    const drain = p1('/Vizkopa Guildmage.*[Ww]henever/');
    const gain = p1('/^Cast Scenario Lore/');
    expect(drained([drain, drain, gain, p1('/Vizkopa Guildmage/')], 30)).toEqual([]);
    // P2 casts a spell first, so P1 only gains life on their own next turn.
    expect(
      play('Vizkopa Guildmage', {
        seats: {
          P1: { battlefield: ['Vizkopa Guildmage', 'Plains', 'Swamp', 'Swamp'] },
          P2: { battlefield: ['Wastes'], hand: ['Scenario Lore'] },
        },
        script: [drain, p2('/^Cast Scenario Lore/')],
        ...theirs,
        expect: [life('P2', 45), life('P1', 40)],
      }),
    ).toEqual([]);
  });

  it('Glimpse of Nature ends with the turn', () => {
    const { played } = run('Glimpse of Nature', {
      seats: { P1: { battlefield: ['Forest'], hand: ['Glimpse of Nature'] } },
      script: [p1('/^Cast Glimpse of Nature/')],
      continue: { throughPrecombatMains: 1 },
      expect: [],
    });
    const state = played.engine.getState() as unknown as { players: { emblems: unknown[] }[] };
    expect(state.players.flatMap((player) => player.emblems)).toEqual([]);
  });

  it('Rite of Harmony: only your creatures and enchantments, and a card for each', () => {
    expect(
      play('Rite of Harmony', {
        seats: {
          P1: {
            battlefield: [...n('Forest', 3), 'Plains', 'Forest'],
            hand: ['Rite of Harmony', 'Scenario Bear', 'Scenario Season', 'Swamp'],
            libraryTop: ['Mountain', 'Island', 'Wastes'],
          },
        },
        script: [
          p1('/^Cast Rite of Harmony/'),
          p1('/^Play Swamp/'),
          p1('/^Cast Scenario Bear/'),
          p1('/^Cast Scenario Season/'),
        ],
        expect: [zone('hand', { has: ['Mountain', 'Island'], lacks: ['Wastes'] })],
      }),
    ).toEqual([]);
  });

  it('Theoretical Duplication copies a nontoken creature an opponent controls', () => {
    expect(
      play('Theoretical Duplication', {
        seats: {
          P1: { battlefield: n('Island', 3), hand: ['Theoretical Duplication'] },
          P2: { battlefield: n('Wastes', 2), hand: ['Scenario Bear', 'Scenario Lore'] },
        },
        turn: { player: 'P2' },
        script: [
          p2('/^Cast Scenario Lore/'),
          p1('/^Cast Theoretical Duplication/'),
          p2('/^Cast Scenario Bear/'),
        ],
        expect: [zone('battlefield', { has: ['Scenario Bear'] })],
      }),
    ).toEqual([]);
  });

  it('Dalkovan Encampment: one trigger however many attack, and the tokens are sacrificed', () => {
    expect(
      play('Dalkovan Encampment', {
        seats: {
          P1: {
            battlefield: [
              'Dalkovan Encampment',
              ...n('Plains', 3),
              'Scenario Bear',
              'Scenario Whelp',
            ],
          },
        },
        script: [
          p1('/Dalkovan Encampment.*[Ww]henever/'),
          p1('Declare attackers', ['P2', 'P2']),
          p1('/P2/'),
          p1('/P3/'),
        ],
        continue: { ...combat, toEndStep: true, throughNextTurn: true },
        expect: [life('P2', 36), life('P3', 39), zone('battlefield', { lacks: ['Warrior'] })],
      }),
    ).toEqual([]);
  });

  it('War Effort and Fire Navy Trebuchet make their attackers in combat', () => {
    const attack = (name: string, choices: number, expected: number) =>
      play(name, {
        seats: { P1: { battlefield: [name, 'Scenario Bear'] } },
        script: [p1('Declare attackers', ['P2']), ...n('/P2/', choices).map((c) => p1(c))],
        continue: combat,
        expect: [life('P2', expected)],
      });
    // 3 from the Bear with +1/+0 and 2 from the Warrior.
    expect(attack('War Effort', 1, 35)).toEqual([]);
    expect(attack('Fire Navy Trebuchet', 1, 36)).toEqual([]);
  });
});

describe('spells as though they had flash', () => {
  it('Quicken: the next sorcery only, and nothing but a sorcery', () => {
    const casts = (hand: string[], spells: string[]) =>
      offered('Quicken', {
        seats: {
          P1: { battlefield: ['Island', ...n('Wastes', 2)], hand: ['Quicken', ...hand] },
          P2: { battlefield: ['Wastes'], hand: ['Scenario Lore'] },
        },
        turn: { player: 'P2' },
        script: [
          p2('/^Cast Scenario Lore/'),
          p1('/^Cast Quicken/'),
          ...spells.map((spell) => p1(`/^Cast ${spell}/`)),
        ],
      });
    expect(casts(['Scenario Lore'], ['Scenario Lore'])).toBe(true);
    expect(casts(['Scenario Bear'], ['Scenario Bear'])).toBe(false);
    expect(casts(n('Scenario Lore', 2), n('Scenario Lore', 2))).toBe(false);
  });

  it('Winding Canyons: creature spells only', () => {
    const casts = (spell: string) =>
      offered('Winding Canyons', {
        seats: {
          P1: { battlefield: ['Winding Canyons', ...n('Wastes', 3)], hand: [spell] },
        },
        turn: { player: 'P2' },
        script: [p1('/Winding Canyons.*flash/'), p1(`/^Cast ${spell}/`)],
      });
    expect(casts('Scenario Bear')).toBe(true);
    expect(casts('Scenario Lore')).toBe(false);
  });

  it("Final-Word Phantom: not in an opponent's main phase", () => {
    const casts = (rest: Record<string, unknown>) =>
      offered('Final-Word Phantom', {
        seats: { P1: { battlefield: ['Final-Word Phantom', 'Wastes'], hand: ['Scenario Lore'] } },
        turn: { player: 'P2' },
        script: [p1('/^Cast Scenario Lore/')],
        ...rest,
      });
    expect(casts({})).toBe(false);
    expect(casts({ continue: combat })).toBe(false);
    expect(casts({ continue: { ...combat, toEndStep: true } })).toBe(true);
  });
});

describe('changed counter placements', () => {
  const placed = (name: string, spell: string, on: string, others: string[], size: number) =>
    play(name, {
      seats: { P1: { battlefield: [name, ...others, 'Wastes'], hand: [spell] } },
      script: [p1(`/^Cast ${spell}/`, [on])],
      expect: [stats(on, size, size)],
    });

  it('Vizier of Remedies: one fewer -1/-1 counter, never a +1/+1 one', () => {
    expect(
      placed('Vizier of Remedies', 'Scenario Blight', 'Scenario Ogre', ['Scenario Ogre'], 3),
    ).toEqual([]);
    expect(
      placed('Vizier of Remedies', 'Scenario Growth', 'Scenario Ogre', ['Scenario Ogre'], 6),
    ).toEqual([]);
  });

  it('Mowu, Loyal Companion: only for itself', () => {
    expect(
      placed('Mowu, Loyal Companion', 'Scenario Growth', 'Scenario Bear', ['Scenario Bear'], 4),
    ).toEqual([]);
  });

  it("Blightbeetle: nothing raises an opponent's count above zero, and yours are untouched", () => {
    expect(
      placed('Blightbeetle', 'Scenario Growth', 'Scenario Bear', ['Scenario Bear'], 4),
    ).toEqual([]);
    expect(
      play('Blightbeetle', {
        seats: {
          P1: { battlefield: ['Blightbeetle'] },
          P2: {
            battlefield: ['Scenario Season', 'Scenario Bear', 'Wastes'],
            hand: ['Scenario Growth'],
          },
        },
        turn: { player: 'P2' },
        script: [p2('/^Cast Scenario Growth/', ['Scenario Bear'])],
        expect: [stats('Scenario Bear', 2, 2)],
      }),
    ).toEqual([]);
  });

  it('Gorma, the Gullet: none died, none added', () => {
    expect(
      play('Gorma, the Gullet', {
        seats: { P1: { battlefield: ['Gorma, the Gullet', 'Wastes'], hand: ['Scenario Bear'] } },
        script: [p1('/^Cast Scenario Bear/')],
        expect: [stats('Scenario Bear', 2, 2)],
      }),
    ).toEqual([]);
  });
});

describe('what a returned card enters as', () => {
  it('Rise from the Grave: it is a Zombie for a replacement that reads it as it enters', () => {
    expect(
      play('Rise from the Grave', {
        seats: {
          P1: {
            battlefield: ['Scenario Elder', ...n('Swamp', 5)],
            hand: ['Rise from the Grave'],
            graveyard: ['Scenario Priest'],
          },
        },
        script: [p1('/^Cast Rise from the Grave/', ['Scenario Priest'])],
        expect: [stats('Scenario Priest', 2, 3)],
      }),
    ).toEqual([]);
  });

  it('Storm of Souls: each is a 1/1 with flying, and the card is exiled', () => {
    expect(
      play('Storm of Souls', {
        seats: {
          P1: {
            battlefield: n('Plains', 6),
            hand: ['Storm of Souls'],
            graveyard: ['Scenario Colossus', 'Scenario Ogre'],
          },
        },
        script: [p1('/^Cast Storm of Souls/')],
        expect: [
          stats('Scenario Colossus', 1, 1),
          stats('Scenario Ogre', 1, 1),
          { keywords: { card: 'Scenario Ogre', player: 'P1', has: ['flying'] } },
          zone('exile', { has: ['Storm of Souls'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('a second death is a new object, and a returned Angel stays dead', () => {
    expect(
      play("Valkyrie's Call", {
        seats: {
          P1: {
            battlefield: ["Valkyrie's Call", 'Scenario Bear', ...n('Wastes', 2)],
            hand: n('Scenario Smite', 2),
          },
        },
        script: [
          p1('/^Cast Scenario Smite/', ['Scenario Bear']),
          p1('/^Cast Scenario Smite/', ['Scenario Bear']),
        ],
        expect: [zone('graveyard', { has: ['Scenario Bear'] })],
      }),
    ).toEqual([]);
  });

  it('Terror of Towashi returns a Phyrexian when {3}{B} is paid', () => {
    expect(
      play('Terror of Towashi', {
        seats: {
          P1: {
            battlefield: ['Terror of Towashi', ...n('Swamp', 4)],
            graveyard: ['Scenario Bear'],
          },
        },
        script: [p1('Declare attackers', ['P2']), p1('/^Pay/')],
        continue: combat,
        expect: [life('P2', 36), zone('battlefield', { has: ['Scenario Bear'] })],
      }),
    ).toEqual([]);
  });

  it('a line that takes its abilities away stays unread', () => {
    const pin = fixture.cards[0]!.card;
    const read = (oracleText: string) =>
      interpretCard({
        ...pin,
        name: 'Scenario Probe',
        oracleId: 'probe',
        typeLine: 'Sorcery',
        types: ['Sorcery'],
        subtypes: [],
        supertypes: [],
        oracleText,
      } as OracleCard).modeled;
    const back = 'Return target creature card from your graveyard to the battlefield.';
    expect(read(`${back} It's a Skeleton in addition to its other types.`)).toBe(true);
    expect(
      read(`${back} It's a Skeleton in addition to its other types and has no abilities.`),
    ).toBe(false);
  });
});
