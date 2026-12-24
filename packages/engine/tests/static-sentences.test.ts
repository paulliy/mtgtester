/**
 * Whole static sentences (CR 604, 611.3a): several predicates about one subject, an "as long as"
 * condition before or after them, a condition about the attached creature itself, quoted abilities
 * in the list, and emblems with static abilities (CR 114.4).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-sentences-oracle.json', import.meta.url), 'utf8'),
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
  manaCost,
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const support = [
  card('Scenario Bear', 'Creature — Bear', '{G}', '', ['2', '2']),
  card('Scenario Chief', 'Legendary Creature — Bear', '{2}{G}', '', ['3', '3']),
  card('Scenario Relic', 'Artifact', '{1}'),
  card('Scenario Shrine', 'Enchantment', '{1}'),
  card('Scenario Strap', 'Artifact — Equipment', '{1}', 'Equipped creature has reach.\nEquip {1}'),
  card(
    'Scenario Mantle',
    'Enchantment — Aura',
    '{1}{R}',
    'Enchant creature\nEnchanted creature has first strike.',
  ),
  card('Scenario Pact', 'Sorcery', '{1}', 'You gain 1 life.'),
  card('Scenario Wrath', 'Sorcery', '{1}', 'Destroy all creatures.'),
  card('Scenario Shatter', 'Sorcery', '{1}', 'Destroy target artifact.'),
  card('Scenario Zap', 'Instant', '{R}', 'Destroy target creature.'),
  card('Scenario Purge', 'Sorcery', '{1}', 'Exile target card from a graveyard.'),
];

function play(card: string, scenario: Record<string, unknown>) {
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
    'static-sentences.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}
const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const stats = (name: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: name, power, toughness, player },
});
const keywords = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  keywords: { card: name, player, ...rule },
});
const battlefield = (rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: 'battlefield', ...rule },
});
const on = (name: string, host: string, player = 'P1') => ({
  card: name,
  attachedTo: { player, card: host },
});
const attack = { throughCombat: true, toPostcombatMain: true };

const reads = (oracleText: string, typeLine: string): boolean =>
  interpretCard({ ...pinned('Combat Research'), oracleId: 'probe', typeLine, oracleText }).modeled;

describe('static sentences: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses a predicate, subject or condition it does not know', () => {
    const equipment = 'Artifact — Equipment';
    expect(reads('As long as equipped creature is legendary, it has trample.', equipment)).toBe(
      true,
    );
    for (const line of [
      'As long as equipped creature is shiny, it has trample.',
      'As long as equipped creature is legendary, it has trample and does something odd.',
      'As long as equipped creature is legendary, ~ has trample.',
      // "It" would be the creature the condition is about, which is not this card.
      'As long as you control a Bear, it has trample.',
      // The other effects would need the set it had before its type changed (CR 613.6).
      'As long as equipped creature is legendary, it gets +1/+1 and is a Bear in addition to its other types.',
      'Equipped creature gets +1/+1, has trample, and hums.',
      'Equipped creature has trample and "Do something odd."',
      // Nobody checks a condition on this kind of rule, so it can't be dropped.
      "Creatures can't attack you as long as you control three or more artifacts.",
      // A static ability granted in quotes is not read.
      'Equipped creature has trample and "Creatures you control have flying."',
    ])
      expect(reads(line, equipment), line).toBe(false);
  });

  it('refuses an emblem whose ability needs a source on the battlefield', () => {
    const emblem = (text: string) =>
      reads(`−3: You get an emblem with "${text}"`, 'Legendary Planeswalker — Elspeth');
    expect(emblem('Creatures you control get +1/+1.')).toBe(true);
    expect(emblem('Other creatures you control get +1/+1.')).toBe(false);
    expect(emblem('Creatures you control have something odd.')).toBe(false);
  });
});

describe('conditions about the attached creature', () => {
  it('Combat Research gives a legendary creature +1/+1 and ward, and a Bear only the draw', () => {
    const run = (host: string, expected: object[]) =>
      play('Combat Research', {
        seats: {
          P1: { battlefield: [host, on('Combat Research', host)] },
          // One Mountain casts the spell and leaves nothing to pay for ward.
          P2: { battlefield: ['Mountain'], hand: ['Scenario Zap'] },
        },
        script: [{ player: 'P2', choose: '/^Cast Scenario Zap/', targets: [host] }],
        expect: expected,
      });
    expect(run('Scenario Chief', [stats('Scenario Chief', 4, 4)])).toEqual([]);
    expect(run('Scenario Bear', [battlefield({ lacks: ['Scenario Bear'] })])).toEqual([]);
  });

  it("Shardmage's Rescue gives hexproof only on the turn it entered", () => {
    const seats = {
      P1: { battlefield: ['Plains', 'Scenario Bear'], hand: ["Shardmage's Rescue"] },
    };
    const cast = p1("/^Cast Shardmage's Rescue/", ['Scenario Bear']);
    expect(
      play("Shardmage's Rescue", {
        seats,
        script: [cast],
        expect: [stats('Scenario Bear', 3, 3), keywords('Scenario Bear', { has: ['hexproof'] })],
      }),
    ).toEqual([]);
    expect(
      play("Shardmage's Rescue", {
        continue: { throughPrecombatMains: 1 },
        seats,
        script: [cast],
        expect: [stats('Scenario Bear', 3, 3), keywords('Scenario Bear', { lacks: ['hexproof'] })],
      }),
    ).toEqual([]);
  });
});

describe('conditions about the board, a graveyard or the source', () => {
  it('Jor Kadeen loses the bonus as the third artifact leaves', () => {
    const run = (script: object[], power: number) =>
      play('Jor Kadeen, the Prevailer', {
        seats: {
          P1: {
            battlefield: [
              'Island',
              'Jor Kadeen, the Prevailer',
              ...n('Scenario Relic', 2),
              'Scenario Strap',
            ],
            hand: ['Scenario Shatter'],
          },
        },
        script,
        expect: [stats('Jor Kadeen, the Prevailer', power, 4)],
      });
    expect(run([], 8)).toEqual([]);
    expect(run([p1('/^Cast Scenario Shatter/', ['Scenario Strap'])], 5)).toEqual([]);
  });

  it('Indomitable Archangel gives its artifacts shroud with three of them', () => {
    const run = (relics: number, rule: 'has' | 'lacks') =>
      play('Indomitable Archangel', {
        seats: {
          P1: {
            battlefield: [
              'Indomitable Archangel',
              ...n('Scenario Relic', relics),
              'Etched Champion',
            ],
          },
        },
        script: [],
        expect: [
          keywords('Etched Champion', { [rule]: ['shroud'] }),
          keywords('Indomitable Archangel', { lacks: ['shroud'] }),
        ],
      });
    expect(run(2, 'has')).toEqual([]);
    expect(run(1, 'lacks')).toEqual([]);
  });

  it('Etched Champion has protection from red only with three artifacts', () => {
    const run = (relics: number) =>
      play('Etched Champion', {
        seats: {
          P1: {
            battlefield: ['Mountain', 'Etched Champion', ...n('Scenario Relic', relics)],
            hand: ['Scenario Zap'],
          },
        },
        script: [p1('/^Cast Scenario Zap/', ['Etched Champion'])],
        expect: [battlefield({ lacks: ['Etched Champion'] })],
      });
    expect(run(1)).toEqual([]);
    // With no legal target the spell is never offered.
    expect(() => run(2)).toThrow(/unused step/);
  });

  it("Elvish Reclaimer shrinks when a land card leaves its controller's graveyard", () => {
    expect(
      play('Elvish Reclaimer', {
        seats: {
          P1: {
            battlefield: ['Island', 'Elvish Reclaimer'],
            graveyard: ['Plains', 'Mountain', 'Swamp'],
            hand: ['Scenario Purge'],
          },
        },
        script: [p1('/^Cast Scenario Purge/', ['Swamp'])],
        expect: [stats('Elvish Reclaimer', 1, 2)],
      }),
    ).toEqual([]);
  });

  it('Skyknight Squire flies and becomes a Knight at its third counter', () => {
    const run = (counters: number, rule: 'has' | 'lacks') =>
      play('Skyknight Squire', {
        seats: {
          P1: {
            battlefield: ['Forest', { card: 'Skyknight Squire', counters: { '+1/+1': counters } }],
            hand: ['Scenario Bear'],
          },
        },
        script: [p1('/^Cast Scenario Bear/')],
        expect: [keywords('Skyknight Squire', { [rule]: ['flying'] })],
      });
    expect(run(2, 'has')).toEqual([]);
    expect(run(1, 'lacks')).toEqual([]);
  });

  it("Jace's Phantasm counts one opponent's graveyard, never the opponents' together", () => {
    const run = (p2: number, p3: number, power: number) =>
      play("Jace's Phantasm", {
        seats: {
          P1: { battlefield: ["Jace's Phantasm"] },
          P2: { graveyard: n('Island', p2) },
          P3: { graveyard: n('Island', p3) },
        },
        script: [],
        expect: [stats("Jace's Phantasm", power, power)],
      });
    expect(run(10, 0, 5)).toEqual([]);
    expect(run(9, 9, 1)).toEqual([]);
  });
});

describe('counts', () => {
  it('Kellan counts Auras and Equipment attached to it, for the other creatures', () => {
    expect(
      play('Kellan, the Fae-Blooded // Birthright Boon', {
        seats: {
          P1: {
            battlefield: [
              'Kellan, the Fae-Blooded // Birthright Boon',
              'Scenario Bear',
              on('Scenario Strap', 'Kellan, the Fae-Blooded // Birthright Boon'),
              on('Scenario Mantle', 'Kellan, the Fae-Blooded // Birthright Boon'),
              'Scenario Strap',
            ],
          },
        },
        script: [],
        expect: [stats('Scenario Bear', 4, 2)],
      }),
    ).toEqual([]);
  });

  it('Thran Power Suit counts itself and the Aura, and gives ward', () => {
    expect(
      play('Thran Power Suit', {
        seats: {
          P1: {
            battlefield: [
              'Scenario Bear',
              on('Thran Power Suit', 'Scenario Bear'),
              on('Scenario Mantle', 'Scenario Bear'),
            ],
          },
          P2: { battlefield: ['Mountain'], hand: ['Scenario Zap'] },
        },
        script: [{ player: 'P2', choose: '/^Cast Scenario Zap/', targets: ['Scenario Bear'] }],
        expect: [stats('Scenario Bear', 4, 4)],
      }),
    ).toEqual([]);
  });

  it('Moon-Vigil Adherents adds its two counts', () => {
    expect(
      play('Moon-Vigil Adherents', {
        seats: {
          P1: {
            battlefield: ['Moon-Vigil Adherents', 'Scenario Bear'],
            graveyard: ['Scenario Bear', 'Scenario Relic'],
          },
        },
        script: [],
        expect: [stats('Moon-Vigil Adherents', 3, 3)],
      }),
    ).toEqual([]);
  });
});

describe('quoted grants', () => {
  it('Sporoloth Ancient lets each creature spend its own spore counters', () => {
    expect(
      play('Sporoloth Ancient', {
        seats: {
          P1: {
            battlefield: ['Sporoloth Ancient', { card: 'Scenario Bear', counters: { spore: 2 } }],
          },
        },
        script: [p1('/^Scenario Bear: .*Saproling/')],
        expect: [
          battlefield({ has: ['Saproling'] }),
          { counters: { card: 'Scenario Bear', counter: 'spore', equals: 0 } },
        ],
      }),
    ).toEqual([]);
  });
});

describe('emblems with static abilities', () => {
  it("Elspeth, Knight-Errant: the emblem keeps its owner's permanents from being destroyed", () => {
    expect(
      play('Elspeth, Knight-Errant', {
        seats: {
          P1: {
            battlefield: [
              'Island',
              { card: 'Elspeth, Knight-Errant', counters: { loyalty: 8 } },
              'Scenario Bear',
            ],
            hand: ['Scenario Wrath'],
          },
          P2: { battlefield: ['Scenario Chief'] },
        },
        script: [p1('/^Elspeth, Knight-Errant: .*emblem/'), p1('/^Cast Scenario Wrath/')],
        expect: [
          battlefield({ has: ['Scenario Bear'], lacks: ['Elspeth, Knight-Errant'] }),
          battlefield({ lacks: ['Scenario Chief'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it("Elspeth, Sun's Champion: the emblem's bonus counts in combat", () => {
    const elspeth = (loyalty: number) => ({
      card: "Elspeth, Sun's Champion",
      counters: { loyalty },
    });
    expect(
      play("Elspeth, Sun's Champion", {
        continue: attack,
        seats: { P1: { battlefield: [elspeth(7), 'Scenario Bear'], hand: [] } },
        script: [p1("/^Elspeth, Sun's Champion: .*emblem/"), p1('Declare attackers', ['P2'])],
        expect: [{ life: { player: 'P2', equals: 36 } }],
      }),
    ).toEqual([]);
  });
});
