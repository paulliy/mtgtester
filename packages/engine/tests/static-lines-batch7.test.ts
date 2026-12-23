/**
 * Doubled life loss and mill (CR 614), mana abilities that count (CR 605), protection from card
 * and creature types (CR 702.16), attaching by an effect (CR 701.3), and tribal lands and lords.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch7-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Giant', 'Creature — Giant', '{4}{G}', '', ['4', '4']),
  card('Scenario Zombie', 'Creature — Zombie', '{B}', '', ['1', '1']),
  card('Scenario Sliver', 'Creature — Sliver', '{G}', '', ['1', '1']),
  card('Scenario Dragon', 'Creature — Dragon', '{R}', '', ['6', '6']),
  card('Scenario Elf', 'Creature — Elf', '{G}', '', ['1', '1']),
  card('Scenario Twin', 'Creature — Beast', '{G}{G}', '', ['3', '3']),
  card('Scenario Wizard', 'Creature — Wizard', '{U}', '', ['9', '9']),
  card('Scenario Strap', 'Artifact — Equipment', '{1}', 'Equipped creature has reach.\nEquip {1}'),
  card('Scenario Salve', 'Sorcery', '{W}', 'You gain 3 life.'),
  card('Scenario Drain', 'Sorcery', '{B}', 'Each player loses 2 life.'),
  card('Scenario Tide', 'Sorcery', '{X}{G}', 'You gain X life.'),
  card('Scenario Counter', 'Instant', '{U}', 'Counter target spell.'),
  card('Scenario Horde', 'Sorcery', '{G}', 'Create two 1/1 green Saproling creature tokens.'),
  card('Scenario Grove', 'Enchantment', '{G}', 'Dryads you control get +2/+2.'),
  card(
    'Scenario Storm Twin',
    'Creature — Elemental',
    '{3}{U}{U}',
    'Spells you cast with mana value 5 or greater cost {1} less to cast.',
    ['4', '5'],
  ),
  card('Scenario Jolt', 'Instant', '{G}', 'You gain 2 life.'),
  card('Scenario Growth', 'Instant', '{G/P}', 'Target creature gets +2/+2 until end of turn.'),
  card('Scenario Flask', 'Artifact', '{2}', '{T}, Pay 2 life: Add {G}.'),
  card('Scenario Prism', 'Artifact', '{2}', '{T}, Pay 1 life: Add {G}.'),
  card('Scenario Spark', 'Instant', '{G}{G}', 'You gain 2 life.'),
  card('Scenario Ripple', 'Instant', '{U}', 'You gain 2 life.'),
  card('Scenario Surge', 'Instant', '{G}{G}{G}', 'You gain 6 life.'),
  card('Scenario Census', 'Sorcery', '{G}', 'You gain 1 life for each Saproling you control.'),
];

/** pin-store refuses these two (two Oracle objects), so they play as a support card. */
const renamed = (name: string, as: string) => {
  const { typeLine, manaCost, oracleText, power, toughness } = pinned(name);
  return card(as, typeLine, manaCost ?? '', oracleText.replaceAll(name.split(',')[0]!, as), [
    power!,
    toughness!,
  ]);
};
support.push(
  renamed('Marwyn, the Nurturer', 'Scenario Nurturer'),
  renamed('Thryx, the Sudden Storm', 'Scenario Storm'),
);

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
    'static-lines-batch7.test.ts',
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
const life = (player: string, equals: number) => ({ life: { player, equals } });
const attack = { throughCombat: true, toPostcombatMain: true };

const reads = (oracleText: string, typeLine: string): boolean =>
  interpretCard({ ...pinned('Kher Keep'), oracleId: 'probe', typeLine, oracleText }).modeled;

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const land = 'Land';
    expect(reads('{T}: Add {C}. If you control a Bear, add {C}{C} instead.', land)).toBe(true);
    expect(reads('{T}: Add {C}. If you feel lucky, add {C}{C} instead.', land)).toBe(false);
    const enchantment = 'Enchantment';
    expect(reads('Nonbasic lands are Islands.', enchantment)).toBe(true);
    expect(reads('Nonbasic lands are Gates.', enchantment)).toBe(false);
    expect(reads('Cats you control have protection from Rats.', enchantment)).toBe(true);
    expect(reads('Cats you control have protection from sadness.', enchantment)).toBe(false);
  });
});

describe('doubled losses', () => {
  it('Bloodletter of Aclazotz doubles an effect for opponents only', () => {
    expect(
      play('Bloodletter of Aclazotz', {
        seats: {
          P1: { battlefield: ['Bloodletter of Aclazotz', 'Swamp'], hand: ['Scenario Drain'] },
        },
        script: [p1('/^Cast Scenario Drain/')],
        expect: [life('P1', 38), life('P2', 36), life('P3', 36)],
      }),
    ).toEqual([]);
  });

  it('Bloodletter of Aclazotz limits how often a life cost can be paid', () => {
    // At 3 life each Mana Confluence costs 2, so the third one could not be paid for.
    const run = (spell: string) => () =>
      play('Bloodletter of Aclazotz', {
        seats: {
          P1: { battlefield: ['Bloodletter of Aclazotz'] },
          P2: {
            life: 3,
            battlefield: n('Mana Confluence', 3),
            hand: ['Scenario Jolt', 'Scenario Surge'],
          },
        },
        script: [{ player: 'P2', choose: `/^Cast ${spell}/` }],
        expect: [life('P2', 3)],
      });
    expect(run('Scenario Surge')).toThrow(/unused step/);
    expect(run('Scenario Jolt')()).toEqual([]);
  });

  it('Bloodletter of Aclazotz lets a player pay all the life they have', () => {
    // CR 119.4 compares the 2 life paid with the life total, not the 4 life it makes them lose.
    const cast = (lifeTotal: number, battlefield: string[]) => () =>
      play('Bloodletter of Aclazotz', {
        seats: {
          P1: { battlefield: ['Bloodletter of Aclazotz'] },
          P2: { life: lifeTotal, battlefield, hand: ['Scenario Growth'] },
        },
        script: [{ player: 'P2', choose: '/^Cast Scenario Growth/' }],
        expect: [life('P1', 40)],
      });
    expect(cast(1, ['Scenario Bear'])).toThrow(/unused step/);
    expect(cast(2, ['Scenario Bear'])).not.toThrow(/unused step/);
  });

  it('Bloodletter of Aclazotz has the largest life payment made last', () => {
    // At 4 life: 1 life first (losing 2), then 2 life from the 2 left. The other order fails.
    const cast = (lifeTotal: number) => () =>
      play('Bloodletter of Aclazotz', {
        seats: {
          P1: { battlefield: ['Bloodletter of Aclazotz'] },
          P2: {
            life: lifeTotal,
            battlefield: ['Scenario Flask', 'Scenario Prism'],
            hand: ['Scenario Spark'],
          },
        },
        script: [{ player: 'P2', choose: '/^Cast Scenario Spark/' }],
        expect: [life('P1', 40)],
      });
    expect(cast(3)).toThrow(/unused step/);
    expect(cast(4)).not.toThrow(/unused step/);
  });

  it('two copies of Bloodletter of Aclazotz multiply', () => {
    expect(
      play('Bloodletter of Aclazotz', {
        seats: {
          P1: {
            battlefield: [...n('Bloodletter of Aclazotz', 2), 'Swamp'],
            hand: ['Scenario Drain'],
          },
        },
        script: [p1('/^Cast Scenario Drain/')],
        expect: [life('P1', 38), life('P2', 32)],
      }),
    ).toEqual([]);
  });

  it('Sulfuric Vortex stops life gain', () => {
    expect(
      play('Sulfuric Vortex', {
        seats: { P1: { battlefield: ['Sulfuric Vortex', 'Plains'], hand: ['Scenario Salve'] } },
        script: [p1('/^Cast Scenario Salve/')],
        expect: [life('P1', 40)],
      }),
    ).toEqual([]);
  });

  it('Adrix and Nev, Twincasters doubles created tokens', () => {
    expect(
      play('Adrix and Nev, Twincasters', {
        seats: {
          P1: {
            battlefield: ['Adrix and Nev, Twincasters', 'Forest', 'Forest'],
            hand: ['Scenario Horde', 'Scenario Census'],
          },
        },
        script: [p1('/^Cast Scenario Horde/'), p1('/^Cast Scenario Census/')],
        expect: [life('P1', 44)],
      }),
    ).toEqual([]);
  });
});

describe('mana that counts', () => {
  it('River of Tears makes blue again on the turn after its controller played a land', () => {
    expect(
      play('River of Tears', {
        seats: {
          P1: { battlefield: ['River of Tears'], hand: ['Forest', 'Scenario Ripple'] },
        },
        // On P1's own turn River of Tears makes only {B} after the land, so the first chance to
        // cast is on P2's turn.
        script: [p1('/^Play Forest/'), p1('/^Cast Scenario Ripple/')],
        continue: { throughPrecombatMains: 1 },
        expect: [life('P1', 42)],
      }),
    ).toEqual([]);
  });

  it('Marwyn, the Nurturer grows and taps for its power', () => {
    expect(
      play('Kher Keep', {
        seats: {
          P1: {
            battlefield: ['Scenario Nurturer', 'Forest'],
            hand: ['Scenario Elf', 'Scenario Twin'],
          },
        },
        script: [p1('/^Cast Scenario Elf/'), p1('/^Cast Scenario Twin/')],
        expect: [stats('Scenario Nurturer', 2, 2), battlefield({ has: ['Scenario Twin'] })],
      }),
    ).toEqual([]);
  });

  it('Thryx, the Sudden Storm discounts only mana value 5 or greater, and guards it', () => {
    expect(
      play('Kher Keep', {
        seats: {
          P1: {
            battlefield: ['Scenario Storm', ...n('Forest', 4)],
            hand: ['Scenario Giant'],
          },
          P2: { battlefield: ['Island'], hand: ['Scenario Counter'] },
        },
        script: [
          p1('/^Cast Scenario Giant/'),
          { player: 'P2', choose: '/^Cast Scenario Counter/', targets: ['Scenario Giant'] },
        ],
        expect: [battlefield({ has: ['Scenario Giant'] })],
      }),
    ).toEqual([]);
  });
});

describe('mana value of a spell being cast', () => {
  it.each([
    { x: 3, forests: 4, cast: true },
    { x: 4, forests: 4, cast: true },
    { x: 5, forests: 4, cast: false },
  ])('counts X=$x for Thryx, the Sudden Storm with $forests Forests', ({ x, forests, cast }) => {
    const run = () =>
      play('Kher Keep', {
        seats: {
          P1: { battlefield: ['Scenario Storm', ...n('Forest', forests)], hand: ['Scenario Tide'] },
        },
        script: [p1(`/^Cast Scenario Tide.*X=${x}\\b/`)],
        expect: [life('P1', 40 + x)],
      });
    if (cast) expect(run()).toEqual([]);
    else expect(run).toThrow(/unused step/);
  });

  it('offers a larger X that the discounts make cheaper than a smaller one', () => {
    // {X}{G} with three lands: X = 3 costs 4, X = 4 costs 5 less 2.
    const run = (x: number) => () =>
      play('Kher Keep', {
        seats: {
          P1: {
            battlefield: ['Scenario Storm', 'Scenario Storm Twin', ...n('Forest', 3)],
            hand: ['Scenario Tide'],
          },
        },
        script: [p1(`/^Cast Scenario Tide.*X=${x}\\b/`)],
        expect: [life('P1', 40 + x)],
      });
    expect(run(2)()).toEqual([]);
    expect(run(3)).toThrow(/unused step/);
    expect(run(4)()).toEqual([]);
    expect(run(5)).toThrow(/unused step/);
  });
});

describe('tribes', () => {
  it('Sliver Legion counts every other Sliver on the battlefield', () => {
    expect(
      play('Sliver Legion', {
        seats: {
          P1: { battlefield: ['Sliver Legion', 'Scenario Sliver', 'Scenario Bear'] },
          P2: { battlefield: ['Scenario Sliver'] },
        },
        script: [],
        expect: [
          stats('Sliver Legion', 9, 9),
          stats('Scenario Sliver', 3, 3),
          stats('Scenario Sliver', 3, 3, 'P2'),
          stats('Scenario Bear', 2, 2),
        ],
      }),
    ).toEqual([]);
  });

  it('Baneslayer Angel takes no damage from a Dragon that blocks it', () => {
    // Protection from Dragons also stops the Dragon from blocking (CR 702.16f): no block is offered.
    expect(
      play('Baneslayer Angel', {
        seats: {
          P1: { battlefield: ['Baneslayer Angel'] },
          P2: { battlefield: ['Scenario Dragon'] },
        },
        continue: attack,
        script: [p1('Declare attackers', ['P2'])],
        expect: [life('P1', 45), life('P2', 35)],
      }),
    ).toEqual([]);
  });

  it('Wellwisher gains 1 life for each Elf, whoever controls it', () => {
    expect(
      play('Wellwisher', {
        seats: {
          P1: { battlefield: ['Wellwisher', 'Scenario Bear'] },
          P2: { battlefield: ['Scenario Elf'] },
        },
        script: [p1('/^Wellwisher: /')],
        expect: [life('P1', 42)],
      }),
    ).toEqual([]);
  });

  it('Gempalm Polluter counts Zombies when it is cycled', () => {
    expect(
      play('Gempalm Polluter', {
        seats: {
          P1: {
            battlefield: ['Swamp', 'Swamp', 'Scenario Zombie'],
            hand: ['Gempalm Polluter'],
          },
          P2: { battlefield: ['Scenario Zombie'] },
        },
        script: [
          p1('/^Gempalm Polluter .hand.: Cycling/'),
          p1('Targets for Gempalm Polluter', ['P2']),
          p1('Yes'),
        ],
        expect: [life('P2', 38), life('P1', 40)],
      }),
    ).toEqual([]);
  });

  it('Geralf, Visionary Stitcher makes a Zombie the size of the toughness', () => {
    expect(
      play('Geralf, Visionary Stitcher', {
        seats: {
          P1: { battlefield: ['Geralf, Visionary Stitcher', 'Island', 'Scenario Giant'] },
        },
        script: [p1('/^Geralf, Visionary Stitcher: /')],
        expect: [stats('Zombie', 4, 4), keywords('Zombie', { has: ['flying'] })],
      }),
    ).toEqual([]);
  });
});

describe('lands become Islands', () => {
  it('Harbinger of the Seas leaves the creature type of Dryad Arbor (CR 305.7)', () => {
    expect(
      play('Harbinger of the Seas', {
        seats: {
          P1: {
            battlefield: ['Harbinger of the Seas', 'Dryad Arbor', 'Scenario Grove'],
            hand: ['Scenario Wizard'],
          },
        },
        script: [p1('/^Cast Scenario Wizard/')],
        expect: [
          stats('Dryad Arbor', 3, 3),
          battlefield({ has: ['Scenario Wizard'] }),
          { tapped: { card: 'Dryad Arbor', equals: true } },
        ],
      }),
    ).toEqual([]);
  });
});

describe('attaching and returning', () => {
  it('Magnetic Theft moves an Equipment between creatures of any player', () => {
    expect(
      play('Magnetic Theft', {
        seats: {
          P1: { battlefield: ['Mountain', 'Scenario Bear'], hand: ['Magnetic Theft'] },
          P2: { battlefield: ['Scenario Giant', on('Scenario Strap', 'Scenario Giant', 'P2')] },
        },
        script: [p1('/^Cast Magnetic Theft/', ['Scenario Strap', 'Scenario Bear'])],
        expect: [
          keywords('Scenario Bear', { has: ['reach'] }),
          keywords('Scenario Giant', { lacks: ['reach'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it("Urabrask's Forge sacrifices the Horror at the next end step", () => {
    expect(
      play("Urabrask's Forge", {
        seats: {
          P1: { battlefield: [{ card: "Urabrask's Forge", counters: { oil: 2 } }] },
        },
        continue: { ...attack, toEndStep: true },
        script: [p1('Declare attackers', ['P2'])],
        expect: [life('P2', 37), battlefield({ lacks: ['Phyrexian Horror'] })],
      }),
    ).toEqual([]);
  });
});
