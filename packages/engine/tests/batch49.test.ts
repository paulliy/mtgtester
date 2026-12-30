/**
 * Batch 49 readings:
 * - "Reveal cards from the top of your library until you reveal …" with every printed way of placing
 *   the found cards and the rest (Polymorph, Hermit Druid, Balustrade Spy, The Ring Goes South).
 * - "Loses all abilities and becomes a blue Frog with base power and toughness 1/1" until end of
 *   turn, for a target or for a set of creatures (Turn to Frog, Sudden Spoiling).
 * - "Life total becomes …" (Biorhythm, Magister Sphinx, Repay in Kind; CR 119.5).
 * - "Flip a coin. If you win the flip, …" (The Gold Saucer).
 * - An amount read from the previous sentence's target, last known once it has left (Vendetta,
 *   Spell Swindle, Grisly Spectacle; CR 608.2h).
 * - "Then if this is the first time this ability has resolved this turn, …" (Nissa, Leyline Tamer).
 * - "Exhaust — …" may be activated only once (CR 702.177a).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch49-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Nekrataal'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
  } as OracleCard);

const creature = (name: string, type: string, size = '2', oracleText?: string) => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost: '{1}',
  power: size,
  toughness: size,
  ...(oracleText === undefined ? {} : { oracleText }),
});
const spell = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const SUPPORT = [
  creature('Scenario Bear', 'Bear'),
  creature('Scenario Giant', 'Giant', '4'),
  creature('Scenario Hawk', 'Bird', '1', 'Flying'),
  creature('Scenario Ghost', 'Spirit', '2', "This creature can't be blocked."),
  creature('Scenario Coward', 'Goblin', '2', "This creature can't block."),
  creature('Scenario Statue', 'Golem', '2', 'Indestructible'),
  { ...creature('Scenario Shade', 'Shade'), manaCost: '{B}' },
  {
    name: 'Isamaru, Hound of Konda',
    typeLine: 'Legendary Creature — Dog',
    manaCost: '{W}',
    power: '2',
    toughness: '2',
  },
  spell('Scenario Study', 'Sorcery', 'You gain 3 life.', '{2}'),
  spell(
    'Scenario Slick',
    'Enchantment — Aura',
    "Enchant creature\nEnchanted creature can't be blocked.",
    '{U}',
  ),
  spell('Scenario Twin', 'Instant', 'Copy target instant or sorcery spell.', '{U}'),
  spell('Scenario Token Maker', 'Sorcery', 'Create a 1/1 white Soldier creature token.'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

/** Play one inline scenario; returns its failures (empty when every expectation held). */
function play(card: string, scenario: Record<string, unknown>): string[] {
  const names = JSON.stringify(scenario);
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: SUPPORT.filter((support) => names.includes(support.name)),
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
    'batch49.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

describe('batch 49', () => {
  it('batch49-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('reveal-until-refusals — Polymorph: wording the reveal reader does not know stays unread, as printed', () => {
    const line =
      'Reveal cards from the top of your library until you reveal a creature card. Exile that card and put the rest on the bottom of your library in a random order.';
    const def = probe(`When this creature enters, ${line[0]!.toLowerCase()}${line.slice(1)}`);
    expect(def.modeled).toBe(false);
    expect(def.unmodeledReasons.join()).toContain('Exile that card and put the rest');
    // The merged form is internal: a reader sees the printed sentences.
    const atla = interpretCard(pinned('Atla Palani, Nest Tender'));
    expect(atla.triggers[0]!.description).toContain('Put that card onto the battlefield and the');
  });

  it('polymorph-takes-the-controller — Polymorph: an indestructible target survives and its controller still reveals', () => {
    expect(
      play('Polymorph', {
        seats: {
          P1: { hand: ['Polymorph'], battlefield: lands('Island', 4) },
          P2: { battlefield: ['Scenario Statue'], libraryTop: ['Scenario Giant'] },
        },
        script: [P1('/^Cast Polymorph/', ['Scenario Statue'])],
        expect: [
          {
            zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Statue', 'Scenario Giant'] },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('hermit-druid-mills-to-a-basic — Hermit Druid: only a basic land goes to hand, the rest to the graveyard', () => {
    expect(
      play('Hermit Druid', {
        seats: {
          P1: {
            battlefield: ['Hermit Druid', 'Forest'],
            libraryTop: ['Scenario Bear', 'The Gold Saucer', 'Swamp', 'Scenario Giant'],
          },
        },
        script: [P1('/^Hermit Druid: /')],
        expect: [
          { zone: { player: 'P1', zone: 'hand', has: ['Swamp'], lacks: ['The Gold Saucer'] } },
          {
            zone: {
              player: 'P1',
              zone: 'graveyard',
              has: ['Scenario Bear', 'The Gold Saucer'],
              lacks: ['Scenario Giant', 'Swamp'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('balustrade-spy-all-to-graveyard — Balustrade Spy: the land itself is milled too', () => {
    expect(
      play('Balustrade Spy', {
        seats: {
          P1: { hand: ['Balustrade Spy'], battlefield: lands('Swamp', 4) },
          P2: { libraryTop: ['Scenario Bear', 'Swamp', 'Scenario Giant'] },
        },
        script: [P1('/^Cast Balustrade Spy/'), P1('Targets for Balustrade Spy', ['P2'])],
        expect: [
          {
            zone: {
              player: 'P2',
              zone: 'graveyard',
              has: ['Scenario Bear', 'Swamp'],
              lacks: ['Scenario Giant'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('skyserpent-seeker-two-lands-once — Skyserpent Seeker: finds two lands, and exhaust works once', () => {
    const seats = {
      P1: {
        battlefield: ['Skyserpent Seeker', ...lands('Forest', 8)],
        libraryTop: ['Island', 'Scenario Bear', 'Swamp'],
      },
    };
    expect(
      play('Skyserpent Seeker', {
        seats,
        script: [P1('/^Skyserpent Seeker: /')],
        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Island', 'Swamp'],
              lacks: ['Scenario Bear'],
            },
          },
          { tapped: { card: 'Island', equals: true } },
          { stats: { card: 'Skyserpent Seeker', power: 2, toughness: 2, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
    expect(() =>
      play('Skyserpent Seeker', {
        seats,
        script: [P1('/^Skyserpent Seeker: /'), P1('/^Skyserpent Seeker: /')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('exhaust-label — Liliana the Repentant, Mindspring Merfolk: every "Exhaust —" ability is once only', () => {
    for (const name of ['Liliana the Repentant', 'Mindspring Merfolk', 'Skyserpent Seeker']) {
      const abilities = interpretCard(pinned(name)).activatedAbilities;
      expect(
        abilities.filter((ability) => ability.exhaust === true),
        name,
      ).toHaveLength(1);
    }
    // Power-up is also once only, but it isn't exhaust: it's cheaper on the turn it entered.
    const powerUp = probe('Power-up — {6}{R}: Put three +1/+1 counters on this creature.');
    expect(powerUp.activatedAbilities).toMatchObject([{ powerUp: true }]);
    expect(powerUp.activatedAbilities[0]?.exhaust).toBeUndefined();
  });

  it('sudden-spoiling-locks-its-set — Sudden Spoiling: only the target player and only creatures there now', () => {
    expect(
      play('Sudden Spoiling', {
        seats: {
          P1: {
            hand: ['Sudden Spoiling', 'Scenario Token Maker'],
            battlefield: [...lands('Swamp', 4), 'Scenario Giant', 'Scenario Hawk'],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Sudden Spoiling/', ['P1']), P1('/^Cast Scenario Token Maker/')],
        expect: [
          { stats: { card: 'Scenario Giant', power: 0, toughness: 2, player: 'P1' } },
          { keywords: { card: 'Scenario Hawk', lacks: ['flying'], player: 'P1' } },
          { stats: { card: 'Soldier', power: 1, toughness: 1, player: 'P1' } },
          { stats: { card: 'Scenario Bear', power: 2, toughness: 2, player: 'P2' } },
        ],
      }),
    ).toEqual([]);
  });

  it("polymorphists-jest-frogs — Polymorphist's Jest: each creature of the target player is a 1/1 Frog", () => {
    expect(
      play("Polymorphist's Jest", {
        seats: {
          P1: {
            hand: ["Polymorphist's Jest"],
            battlefield: [...lands('Island', 3), 'Scenario Bear'],
          },
          P2: { battlefield: ['Scenario Giant', 'Scenario Hawk'] },
        },
        script: [P1("/^Cast Polymorphist's Jest/", ['P2'])],
        expect: [
          { stats: { card: 'Scenario Giant', power: 1, toughness: 1, player: 'P2' } },
          { keywords: { card: 'Scenario Hawk', lacks: ['flying'], player: 'P2' } },
          { stats: { card: 'Scenario Bear', power: 2, toughness: 2, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
  });

  it('magister-sphinx-sets-life — Magister Sphinx: the target player goes to 10', () => {
    expect(
      play('Magister Sphinx', {
        seats: {
          P1: {
            hand: ['Magister Sphinx'],
            battlefield: [...lands('Plains', 5), 'Island', 'Swamp'],
          },
        },
        script: [P1('/^Cast Magister Sphinx/'), P1('Targets for Magister Sphinx', ['P2'])],
        expect: [{ life: { player: 'P2', equals: 10 } }, { life: { player: 'P1', equals: 40 } }],
      }),
    ).toEqual([]);
  });

  it('repay-in-kind-lowest — Repay in Kind: every life total becomes the lowest', () => {
    expect(
      play('Repay in Kind', {
        seats: {
          P1: { hand: ['Repay in Kind'], battlefield: lands('Swamp', 7) },
          P3: { life: 7 },
        },
        script: [P1('/^Cast Repay in Kind/')],
        expect: ['P1', 'P2', 'P3', 'P4'].map((player) => ({ life: { player, equals: 7 } })),
      }),
    ).toEqual([]);
  });

  it("grisly-spectacle-mills-last-known-power — Grisly Spectacle: mills the destroyed creature's power", () => {
    expect(
      play('Grisly Spectacle', {
        seats: {
          P1: { hand: ['Grisly Spectacle'], battlefield: lands('Swamp', 4) },
          P2: {
            battlefield: ['Scenario Giant'],
            libraryTop: ['Island', 'Plains', 'Forest', 'Mountain', 'Scenario Bear'],
          },
        },
        script: [P1('/^Cast Grisly Spectacle/', ['Scenario Giant'])],
        expect: [
          {
            zone: {
              player: 'P2',
              zone: 'graveyard',
              has: ['Scenario Giant', 'Island', 'Plains', 'Forest', 'Mountain'],
              lacks: ['Scenario Bear'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('vendetta-refuses-black — Vendetta: a black creature is not a legal target', () => {
    expect(() =>
      play('Vendetta', {
        seats: {
          P1: { hand: ['Vendetta'], battlefield: ['Swamp'] },
          P2: { battlefield: ['Scenario Shade'] },
        },
        script: [P1('/^Cast Vendetta/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('vendetta-amount-optional-target — Vendetta: "up to one target" may name no creature, for 0', () => {
    const body = (target: string) =>
      `When this creature enters, tap ${target}. You gain life equal to that creature's power.`;
    expect(probe(body('target creature')).modeled).toBe(true);
    const optional = probe(body('up to one target creature'));
    expect(optional.modeled).toBe(true);
    expect(optional.triggers[0]!.targets[0]).toMatchObject({ count: { min: 0, max: 1 } });
  });

  it("electrosiphon-energy — Electrosiphon: energy equal to the countered spell's mana value", () => {
    expect(
      play('Electrosiphon', {
        seats: {
          P1: {
            hand: ['Scenario Study', 'Electrosiphon'],
            battlefield: [...lands('Island', 5), 'Mountain'],
          },
        },
        script: [P1('/^Cast Scenario Study/'), P1('/^Cast Electrosiphon/', ['Scenario Study'])],
        expect: [{ energy: { player: 'P1', equals: 2 } }, { life: { player: 'P1', equals: 40 } }],
      }),
    ).toEqual([]);
  });

  it('spell-swindle-counters-a-copy — Spell Swindle: a copy of a spell has the mana value of the original', () => {
    expect(
      play('Spell Swindle', {
        seats: {
          P1: { hand: ['Scenario Study', 'Spell Swindle'], battlefield: lands('Island', 7) },
          P2: { hand: ['Scenario Twin'], battlefield: ['Island'] },
        },
        script: [
          P1('/^Cast Scenario Study/'),
          { player: 'P2', choose: '/^Cast Scenario Twin/', targets: ['Scenario Study'] },
          // The copy exists only once Scenario Twin has resolved.
          P1('Pass priority'),
          P1('/^Cast Spell Swindle/', ['Copy of Scenario Study']),
        ],
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: ['Treasure', 'Treasure'] } },
          { life: { player: 'P1', equals: 43 } },
          { life: { player: 'P2', equals: 40 } },
        ],
      }),
    ).toEqual([]);
  });

  it('turn-to-frog-removes-block-restrictions — Turn to Frog: printed "can\'t block" and "can\'t be blocked" go with the other abilities', () => {
    const attack = (frogs: string[], blocks: string) =>
      play('Turn to Frog', {
        seats: {
          P1: {
            hand: frogs.map(() => 'Turn to Frog'),
            battlefield: ['Scenario Ghost', ...lands('Island', 6)],
          },
          P2: { battlefield: ['Scenario Coward'] },
        },
        script: [
          ...frogs.map((target) => P1('/^Cast Turn to Frog/', [target])),
          P1('Declare attackers', ['P2']),
          ...(blocks === ''
            ? []
            : [{ player: 'P2', choose: 'Declare blockers', targets: [blocks] }]),
        ],
        continue: { throughCombat: true },
        expect: [{ life: { player: 'P2', equals: blocks === '' ? 38 : 40 } }],
      });
    // Both restrictions hold until both creatures are Frogs.
    expect(attack([], '')).toEqual([]);
    expect(attack(['Scenario Ghost', 'Scenario Coward'], 'Scenario Ghost')).toEqual([]);
  });

  it('turn-to-frog-keeps-imposed-evasion — Turn to Frog: an Aura that makes the creature unblockable still does', () => {
    expect(
      play('Turn to Frog', {
        seats: {
          P1: {
            hand: ['Turn to Frog'],
            battlefield: [
              'Scenario Giant',
              {
                card: 'Scenario Slick',
                attachedTo: { player: 'P1', card: 'Scenario Giant' },
              },
              ...lands('Island', 2),
            ],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Turn to Frog/', ['Scenario Giant']), P1('Declare attackers', ['P2'])],
        continue: { throughCombat: true },
        // Scenario Bear is offered no block, so the 1/1 Frog's damage gets through.
        expect: [{ life: { player: 'P2', equals: 39 } }],
      }),
    ).toEqual([]);
  });

  it('the-ring-goes-south-counts-legends — The Ring Goes South: reveals as many lands as legendary creatures', () => {
    expect(
      play('The Ring Goes South', {
        seats: {
          P1: {
            hand: ['The Ring Goes South'],
            battlefield: [...lands('Forest', 4), 'Isamaru, Hound of Konda'],
            libraryTop: ['Scenario Bear', 'Island', 'Swamp'],
          },
        },
        script: [P1('/^Cast The Ring Goes South/')],
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: ['Island'], lacks: ['Swamp'] } },
          { tapped: { card: 'Island', equals: true } },
        ],
      }),
    ).toEqual([]);
  });
});
