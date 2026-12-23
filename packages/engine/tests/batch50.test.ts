/**
 * Batch 50 readings:
 * - "Its controller creates …" after a target, and "its controller …" about a trigger's own object,
 *   as last known once it has left (Resculpt, Cavalier of Dawn, Edric, Essence Sliver; CR 608.2h).
 * - "For each creature destroyed this way, its controller creates …" (Descent of the Dragons).
 * - "For each token you control, create a token that's a copy of it" (Second Harvest).
 * - "If X is 5 or more, destroy all other creatures" (Martial Coup).
 * - "If it was a creature card, …. Otherwise, …" about a target that moved (Cling to Dust).
 * - "Reveal the top card of your library. If it's a creature card, …" (Druidic Satchel).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch50-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Cavalier of Dawn'),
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
  creature('Scenario Zombie', 'Zombie'),
  creature('Scenario Sliver', 'Sliver'),
  creature('Scenario Statue', 'Golem', '2', 'Indestructible'),
  {
    name: 'Scenario Hound',
    typeLine: 'Legendary Creature — Dog',
    manaCost: '{W}',
    power: '2',
    toughness: '2',
  },
  { name: 'Scenario Relic', typeLine: 'Artifact', manaCost: '{1}' },
  { name: 'Scenario Shrine', typeLine: 'Enchantment', manaCost: '{1}' },
  spell('Scenario Study', 'Sorcery', 'You gain 3 life.', '{2}'),
  spell('Scenario Opus', 'Sorcery', 'You gain 3 life.', '{4}'),
  spell('Scenario Rally', 'Sorcery', 'Create a 1/1 white Soldier creature token.'),
  spell('Scenario Levy', 'Instant', 'Create a 1/1 white Soldier creature token.'),
  spell('Scenario Zap', 'Instant', 'Scenario Zap deals 2 damage to any target.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Peek', 'Instant', 'Draw a card.'),
  spell('Scenario Quake', 'Sorcery', 'Scenario Quake deals 3 damage to each creature.'),
  creature(
    'Scenario Mentor',
    'Human',
    '1',
    'Each other creature you control enters with an additional +1/+1 counter on it.',
  ),
  creature('Scenario Hydra', 'Hydra', '1', 'This creature enters with three +1/+1 counters on it.'),
  creature(
    'Scenario Herald',
    'Human',
    '1',
    'As this creature enters, choose a creature type.\nOther creatures you control of the chosen type get +1/+1.',
  ),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

/** Play one inline scenario. */
function runInline(card: string, scenario: Record<string, unknown>) {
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
    'batch50.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return { run: runScenario(parsed, entry), entry };
}

/** Play one inline scenario; returns its failures (empty when every expectation held). */
function play(card: string, scenario: Record<string, unknown>): string[] {
  const { run, entry } = runInline(card, scenario);
  return scenarioFailures(run, entry);
}

describe('batch 50', () => {
  it('batch50-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch50-refusals — a referent no earlier sentence supplies stays unread', () => {
    for (const line of [
      // Nothing was destroyed "this way".
      'When this creature enters, draw a card. For each creature destroyed this way, its controller creates a 3/3 green Centaur creature token.',
      // Exiled is not destroyed.
      'When this creature enters, exile all artifacts. For each permanent destroyed this way, its controller creates a 3/3 green Centaur creature token.',
      // A trigger does not carry the X its creature was cast with.
      'When this creature enters, if X is 5 or more, destroy all other creatures.',
      // "It" is no card an earlier sentence moved.
      'When this creature enters, draw a card. If it was a creature card, you gain 3 life.',
      // The branch would act on the revealed card itself.
      "When this creature enters, reveal the top card of your library. If it's a creature card, you gain life equal to its toughness.",
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  it('get-lost-maps — Get Lost: the destroyed permanent’s controller gets both Maps', () => {
    expect(
      play('Get Lost', {
        seats: {
          P1: { hand: ['Get Lost'], battlefield: [...lands('Plains', 2)] },
          P2: { battlefield: ['Scenario Shrine'] },
        },
        script: [P1('/^Cast Get Lost/', ['Scenario Shrine'])],

        expect: [
          {
            zone: {
              player: 'P2',
              zone: 'battlefield',
              has: ['Map', 'Map'],
              lacks: ['Scenario Shrine'],
            },
          },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Map'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('get-lost-indestructible — Get Lost: a creature that survives still gives its controller the Maps', () => {
    expect(
      play('Get Lost', {
        seats: {
          P1: { hand: ['Get Lost'], battlefield: [...lands('Plains', 2)] },
          P2: { battlefield: ['Scenario Statue'] },
        },
        script: [P1('/^Cast Get Lost/', ['Scenario Statue'])],

        expect: [
          { zone: { player: 'P2', zone: 'battlefield', has: ['Map', 'Map', 'Scenario Statue'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('rampage-of-the-clans-each — Rampage of the Clans: a Centaur for every destroyed permanent, for its own controller', () => {
    expect(
      play('Rampage of the Clans', {
        seats: {
          P1: {
            hand: ['Rampage of the Clans'],
            battlefield: [...lands('Forest', 4), 'Scenario Relic'],
          },
          P2: { battlefield: ['Scenario Relic', 'Scenario Shrine', 'Scenario Bear'] },
        },
        script: [P1('/^Cast Rampage of the Clans/')],

        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Centaur'],
              lacks: ['Scenario Relic'],
            },
          },
          {
            zone: {
              player: 'P2',
              zone: 'battlefield',
              has: ['Centaur', 'Centaur', 'Scenario Bear'],
              lacks: ['Scenario Relic', 'Scenario Shrine'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('cavalier-of-dawn-indestructible — Cavalier of Dawn: its controller creates the Golem even when the target survives', () => {
    expect(
      play('Cavalier of Dawn', {
        seats: {
          P1: { hand: ['Cavalier of Dawn'], battlefield: [...lands('Plains', 5)] },
          P2: { battlefield: ['Scenario Statue'] },
        },
        script: [P1('/^Cast Cavalier of Dawn/'), P1('Target Scenario Statue')],

        expect: [
          { zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Statue', 'Golem'] } },
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Cavalier of Dawn'],
              lacks: ['Golem'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('cavalier-of-dawn-no-target — Cavalier of Dawn: choosing no target creates no Golem', () => {
    expect(
      play('Cavalier of Dawn', {
        seats: {
          P1: { hand: ['Cavalier of Dawn'], battlefield: [...lands('Plains', 5)] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Cavalier of Dawn/'), P1('Choose no more targets')],

        expect: [
          { zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Bear'], lacks: ['Golem'] } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Golem'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('multiversal-incursion-legend — Multiversal Incursion: copies nontoken creatures only, and the copy of a legend stays beside it', () => {
    expect(
      play('Multiversal Incursion', {
        seats: {
          P1: {
            hand: ['Scenario Rally', 'Multiversal Incursion'],
            battlefield: [...lands('Island', 9), 'Scenario Hound', 'Plains'],
          },
        },
        script: [P1('/^Cast Scenario Rally/'), P1('/^Cast Multiversal Incursion/')],

        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Scenario Hound', 'Scenario Hound', 'Soldier'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('parallel-evolution-every-player — Parallel Evolution: each creature token’s controller copies it', () => {
    expect(
      play('Parallel Evolution', {
        seats: {
          P1: {
            hand: ['Scenario Rally', 'Parallel Evolution'],
            battlefield: lands('Forest', 7),
          },
          P2: { hand: ['Scenario Levy'], battlefield: ['Plains'] },
        },
        script: [
          P1('/^Cast Scenario Rally/'),
          { player: 'P2', choose: '/^Cast Scenario Levy/' },
          P1('/^Cast Parallel Evolution/'),
        ],
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: ['Soldier', 'Soldier'] } },
          { zone: { player: 'P2', zone: 'battlefield', has: ['Soldier', 'Soldier'] } },
          { zone: { player: 'P3', zone: 'battlefield', lacks: ['Soldier'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('rhys-doubles-tokens — Rhys the Redeemed: the second ability copies only creature tokens', () => {
    expect(
      play('Rhys the Redeemed', {
        seats: {
          P1: {
            hand: ['Scenario Rally'],
            battlefield: ['Rhys the Redeemed', ...lands('Forest', 7), 'Scenario Bear'],
          },
        },
        script: [
          P1('/^Cast Scenario Rally/'),
          P1('Pass priority'),
          P1('/^Rhys the Redeemed: .*For each creature token/'),
        ],

        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Soldier', 'Soldier', 'Scenario Bear'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('kindred-charge-exiles — Kindred Charge: the copy attacks with haste and is exiled at the next end step', () => {
    expect(
      play('Kindred Charge', {
        seats: {
          P1: {
            hand: ['Kindred Charge'],
            battlefield: [...lands('Mountain', 6), 'Scenario Bear', 'Scenario Giant'],
          },
        },
        script: [
          P1('/^Cast Kindred Charge/'),
          P1('Bear'),
          P1('Declare attackers', ['__no_attack__', '__no_attack__', 'P2']),
        ],
        continue: { throughCombat: true, throughPrecombatMains: 1 },
        expect: [
          { life: { player: 'P2', equals: 38 } },
          // One Scenario Bear again, not two.
          { stats: { card: 'Scenario Bear', power: 2, toughness: 2, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
  });

  it("generals-enforcer-not-a-creature — General's Enforcer: a noncreature card makes no Human", () => {
    expect(
      play("General's Enforcer", {
        seats: {
          P1: { battlefield: ["General's Enforcer", ...lands('Plains', 3), 'Swamp'] },
          P2: { graveyard: ['Scenario Study', 'Scenario Bear'] },
        },
        script: [P1("/^General's Enforcer: /", ['Scenario Study'])],

        expect: [
          { zone: { player: 'P2', zone: 'exile', has: ['Scenario Study'] } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Human Soldier'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('ethereal-absolution-creature-card — Ethereal Absolution: exiling a creature card from an opponent’s graveyard makes a Spirit', () => {
    expect(
      play('Ethereal Absolution', {
        seats: {
          P1: {
            battlefield: ['Ethereal Absolution', ...lands('Plains', 3), 'Swamp'],
            graveyard: ['Scenario Giant'],
          },
          P2: { graveyard: ['Scenario Bear', 'Scenario Study'] },
        },
        script: [P1('/^Ethereal Absolution: /', ['Scenario Bear'])],

        expect: [
          { zone: { player: 'P2', zone: 'exile', has: ['Scenario Bear'] } },
          { stats: { card: 'Spirit', power: 2, toughness: 2, player: 'P1' } },
          { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Giant'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('misfortune-teller-otherwise — Misfortune Teller: neither a creature nor a land card gains 3 life and makes nothing', () => {
    expect(
      play('Misfortune Teller', {
        seats: {
          P1: { hand: ['Misfortune Teller'], battlefield: [...lands('Swamp', 4)] },
          P2: { graveyard: ['Scenario Study', 'Scenario Bear'] },
        },
        script: [
          P1('/^Cast Misfortune Teller/'),
          P1('Targets for Misfortune Teller', ['Scenario Study']),
        ],

        expect: [
          { life: { player: 'P1', equals: 43 } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Rogue', 'Treasure'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('misfortune-teller-land — Misfortune Teller: a land card makes a Treasure and gains no life', () => {
    expect(
      play('Misfortune Teller', {
        seats: {
          P1: { hand: ['Misfortune Teller'], battlefield: [...lands('Swamp', 4)] },
          P2: { graveyard: ['Forest', 'Scenario Bear'] },
        },
        script: [P1('/^Cast Misfortune Teller/'), P1('Targets for Misfortune Teller', ['Forest'])],

        expect: [
          { life: { player: 'P1', equals: 40 } },
          { zone: { player: 'P1', zone: 'battlefield', has: ['Treasure'], lacks: ['Rogue'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('cemetery-recruitment-zombie — Cemetery Recruitment: returning a Zombie card draws', () => {
    expect(
      play('Cemetery Recruitment', {
        seats: {
          P1: {
            hand: ['Cemetery Recruitment'],
            battlefield: [...lands('Swamp', 2)],
            graveyard: ['Scenario Zombie', 'Scenario Bear'],
            libraryTop: ['Island'],
          },
        },
        script: [P1('/^Cast Cemetery Recruitment/', ['Scenario Zombie'])],

        expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Zombie', 'Island'] } }],
      }),
    ).toEqual([]);
  });

  it('cemetery-recruitment-other — Cemetery Recruitment: returning another creature card doesn’t draw', () => {
    expect(
      play('Cemetery Recruitment', {
        seats: {
          P1: {
            hand: ['Cemetery Recruitment'],
            battlefield: [...lands('Swamp', 2)],
            graveyard: ['Scenario Zombie', 'Scenario Bear'],
            libraryTop: ['Island'],
          },
        },
        script: [P1('/^Cast Cemetery Recruitment/', ['Scenario Bear'])],

        expect: [
          { zone: { player: 'P1', zone: 'hand', has: ['Scenario Bear'], lacks: ['Island'] } },
        ],
      }),
    ).toEqual([]);
  });

  it("brasss-bounty-lands — Brass's Bounty: one Treasure for each land you control", () => {
    expect(
      play("Brass's Bounty", {
        seats: {
          P1: { hand: ["Brass's Bounty"], battlefield: [...lands('Mountain', 7)] },
          P2: { battlefield: [...lands('Island', 3)] },
        },
        script: [P1("/^Cast Brass's Bounty/")],

        expect: [{ zone: { player: 'P1', zone: 'battlefield', has: lands('Treasure', 7) } }],
      }),
    ).toEqual([]);
  });

  it('elven-farsight-draws-a-creature — Elven Farsight: a revealed creature card is drawn', () => {
    expect(
      play('Elven Farsight', {
        seats: {
          P1: {
            hand: ['Elven Farsight'],
            battlefield: ['Forest'],
            libraryTop: ['Scenario Bear', 'Island', 'Swamp'],
          },
        },
        script: [
          P1('/^Cast Elven Farsight/'),
          P1('Keep Scenario Bear on top'),
          P1('Keep Island on top'),
          P1('Keep Swamp on top'),
          P1('Keep the current top order'),
          P1('Reveal it'),
        ],

        expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Bear'] } }],
      }),
    ).toEqual([]);
  });

  it('matter-reshaper-declined — Matter Reshaper: a permanent card kept off the battlefield goes to hand', () => {
    expect(
      play('Matter Reshaper', {
        seats: {
          P1: {
            battlefield: ['Matter Reshaper', 'Mountain'],
            hand: ['Scenario Doom'],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Matter Reshaper']), P1('Put it into your hand')],

        expect: [
          { zone: { player: 'P1', zone: 'hand', has: ['Scenario Bear'] } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Scenario Bear'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('matter-reshaper-accepted — Matter Reshaper: a permanent card with mana value 3 or less enters', () => {
    expect(
      play('Matter Reshaper', {
        seats: {
          P1: {
            battlefield: ['Matter Reshaper', 'Mountain'],
            hand: ['Scenario Doom'],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [
          P1('/^Cast Scenario Doom/', ['Matter Reshaper']),
          P1('Put it onto the battlefield'),
        ],

        expect: [{ zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Bear'] } }],
      }),
    ).toEqual([]);
  });

  it('matter-reshaper-other-card — Matter Reshaper: any other card goes to hand with no choice', () => {
    expect(
      play('Matter Reshaper', {
        seats: {
          P1: {
            battlefield: ['Matter Reshaper', 'Mountain'],
            hand: ['Scenario Doom'],
            libraryTop: ['Scenario Study'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Matter Reshaper'])],

        expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Study'] } }],
      }),
    ).toEqual([]);
  });

  it('gate-to-the-aether-each-player — Gate to the Aether: the player whose upkeep it is reveals, chooses and controls the card', () => {
    expect(
      play('Gate to the Aether', {
        seats: {
          P1: { battlefield: ['Gate to the Aether'] },
          P2: { libraryTop: ['Scenario Bear'] },
        },
        script: [{ player: 'P2', choose: 'Put it onto the battlefield' }],
        continue: { throughUpkeeps: 1 },
        expect: [
          { zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Bear'] } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Scenario Bear'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('essence-sliver-controller — Essence Sliver: the Sliver’s own controller gains the life', () => {
    expect(
      play('Essence Sliver', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Essence Sliver'] },
          P2: { battlefield: ['Scenario Sliver'] },
        },
        script: [{ player: 'P2', choose: 'Declare attackers', targets: ['P3'] }],
        continue: { throughCombat: true },
        expect: [
          { life: { player: 'P1', equals: 40 } },
          { life: { player: 'P2', equals: 42 } },
          { life: { player: 'P3', equals: 38 } },
        ],
      }),
    ).toEqual([]);
  });

  it("druids-call-its-controller — Druid's Call: the enchanted creature’s controller creates the Squirrels", () => {
    expect(
      play("Druid's Call", {
        seats: {
          P1: {
            hand: ['Scenario Zap'],
            battlefield: [
              { card: "Druid's Call", attachedTo: { player: 'P2', card: 'Scenario Giant' } },
              'Mountain',
            ],
          },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [P1('/^Cast Scenario Zap/', ['Scenario Giant'])],

        expect: [
          { zone: { player: 'P2', zone: 'battlefield', has: ['Squirrel', 'Squirrel'] } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Squirrel'] } },
        ],
      }),
    ).toEqual([]);
  });

  it("druids-call-lethal — Druid's Call: a creature that died still has a last known controller", () => {
    expect(
      play("Druid's Call", {
        seats: {
          P1: {
            hand: ['Scenario Zap'],
            battlefield: [
              { card: "Druid's Call", attachedTo: { player: 'P2', card: 'Scenario Bear' } },
              'Mountain',
            ],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Scenario Zap/', ['Scenario Bear'])],

        expect: [
          {
            zone: {
              player: 'P2',
              zone: 'battlefield',
              has: ['Squirrel', 'Squirrel'],
              lacks: ['Scenario Bear'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('genesis-chamber-each-controller — Genesis Chamber: the entering creature’s controller gets the Myr', () => {
    expect(
      play('Genesis Chamber', {
        seats: { P1: { battlefield: ['Genesis Chamber', 'Forest'], hand: ['Scenario Bear'] } },
        script: [P1('/^Cast Scenario Bear/')],

        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: ['Myr', 'Scenario Bear'] } },
          { zone: { player: 'P2', zone: 'battlefield', lacks: ['Myr'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('glorious-gale-not-legendary — Glorious Gale: countering a nonlegendary spell doesn’t tempt', () => {
    expect(
      play('Glorious Gale', {
        seats: {
          P1: {
            hand: ['Glorious Gale', 'Scenario Bear'],
            battlefield: [...lands('Island', 3), 'Scenario Giant'],
          },
        },
        script: [P1('/^Cast Scenario Bear/'), P1('/^Cast Glorious Gale/', ['Scenario Bear'])],

        expect: [{ zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Bear'] } }],
      }),
    ).toEqual([]);
  });

  it('reject-imperfection-small — Reject Imperfection: a spell of mana value 3 or less proliferates', () => {
    expect(
      play('Reject Imperfection', {
        seats: {
          P1: {
            hand: ['Reject Imperfection', 'Scenario Study'],
            battlefield: [
              ...lands('Island', 5),
              { card: 'Scenario Bear', counters: { '+1/+1': 1 } },
            ],
          },
        },
        script: [
          P1('/^Cast Scenario Study/'),
          P1('/^Cast Reject Imperfection/', ['Scenario Study']),
          P1('Proliferate Scenario Bear'),
        ],

        expect: [
          { stats: { card: 'Scenario Bear', power: 4, toughness: 4, player: 'P1' } },
          { life: { player: 'P1', equals: 40 } },
        ],
      }),
    ).toEqual([]);
  });

  it('reject-imperfection-large — Reject Imperfection: a spell of mana value 4 doesn’t', () => {
    expect(
      play('Reject Imperfection', {
        seats: {
          P1: {
            hand: ['Reject Imperfection', 'Scenario Opus'],
            battlefield: [
              ...lands('Island', 7),
              { card: 'Scenario Bear', counters: { '+1/+1': 1 } },
            ],
          },
        },
        script: [P1('/^Cast Scenario Opus/'), P1('/^Cast Reject Imperfection/', ['Scenario Opus'])],

        expect: [
          { stats: { card: 'Scenario Bear', power: 3, toughness: 3, player: 'P1' } },
          { life: { player: 'P1', equals: 40 } },
        ],
      }),
    ).toEqual([]);
  });

  it('aid-from-the-cowl-declined — Aid from the Cowl: a permanent kept off the battlefield may go to the bottom', () => {
    const aid = (last: string, top: string) =>
      play('Aid from the Cowl', {
        seats: {
          P1: {
            battlefield: ['Aid from the Cowl', 'Scenario Giant', 'Mountain', 'Mountain'],
            hand: ['Scenario Doom', 'Scenario Peek'],
            libraryTop: ['Scenario Bear', 'Scenario Zombie'],
          },
        },
        script: [
          P1('/^Cast Scenario Doom/', ['Scenario Giant']),
          P1("Don't put it onto the battlefield"),
          P1(last),
          // The next draw shows what is on top.
          P1('/^Cast Scenario Peek/'),
        ],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Scenario Bear'] } },
          { zone: { player: 'P1', zone: 'hand', has: [top] } },
        ],
      });
    expect(aid('Put it on the bottom of your library', 'Scenario Zombie')).toEqual([]);
    expect(aid('Leave it on top', 'Scenario Bear')).toEqual([]);
  });

  it('second-harvest-replacement-order — Second Harvest: its controller orders Queen Allenal and Doubling Season', () => {
    // Doubling Season first each time: 1 doubled plus 1 is 3 Soldiers, then 3 doubled plus 1 is 7.
    // Queen Allenal first: (1 + 1) doubled is 4, then (4 + 1) doubled is 10 (CR 616.1).
    const harvest = (first: string, soldiers: number) =>
      play('Second Harvest', {
        seats: {
          P1: {
            hand: ['Scenario Rally', 'Second Harvest'],
            battlefield: [
              'Forest',
              'Forest',
              'Forest',
              'Forest',
              'Plains',
              { card: 'Queen Allenal of Ruadach', tapped: true },
              'Doubling Season',
            ],
          },
        },
        script: [P1('/^Cast Scenario Rally/'), P1(first), P1('/^Cast Second Harvest/'), P1(first)],
        expect: [{ event: { type: 'tokenCreated', payload: 'Soldier', count: soldiers } }],
      });
    expect(harvest('/^Doubling Season: twice/', 10)).toEqual([]);
    expect(harvest('/^Queen Allenal of Ruadach: /', 14)).toEqual([]);
  });

  it("resculpt-replacement-order — Resculpt: the token's creator orders its replacements", () => {
    const resculpt = (first: string, soldiers: number) =>
      play('Resculpt', {
        seats: {
          P1: {
            hand: ['Resculpt'],
            battlefield: [
              'Island',
              'Island',
              'Scenario Relic',
              { card: 'Queen Allenal of Ruadach', tapped: true },
              'Doubling Season',
            ],
          },
        },
        script: [P1('/^Cast Resculpt/', ['Scenario Relic']), P1(first)],
        expect: [
          { event: { type: 'tokenCreated', payload: 'Elemental', count: 2 } },
          { event: { type: 'tokenCreated', payload: 'Soldier', count: soldiers } },
        ],
      });
    expect(resculpt('/^Doubling Season: twice/', 1)).toEqual([]);
    expect(resculpt('/^Queen Allenal of Ruadach: /', 2)).toEqual([]);
  });

  it('multiversal-incursion-fellow-entrants — Multiversal Incursion: a copy does not change how its fellow copies enter', () => {
    // Only the original Mentor was there first, so the Bear copy is 3/3 and 3 damage kills it. With
    // the Mentor copy's counter too it would be 4/4 (CR 614.12).
    expect(
      play('Multiversal Incursion', {
        seats: {
          P1: {
            hand: ['Multiversal Incursion', 'Scenario Quake'],
            battlefield: [...lands('Island', 9), 'Scenario Mentor', 'Scenario Bear'],
          },
        },
        script: [P1('/^Cast Multiversal Incursion/'), P1('/^Cast Scenario Quake/')],
        expect: [
          { event: { type: 'tokenCreated', payload: 'Scenario Bear', count: 1 } },
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              lacks: ['Scenario Bear', 'Scenario Mentor'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('multiversal-incursion-chooses-type — Multiversal Incursion: a copy makes its own as-enters choice', () => {
    expect(
      play('Multiversal Incursion', {
        seats: {
          P1: {
            hand: ['Multiversal Incursion', 'Scenario Bear'],
            battlefield: [...lands('Island', 10), 'Scenario Herald'],
          },
        },
        script: [P1('/^Cast Multiversal Incursion/'), P1('Bear'), P1('/^Cast Scenario Bear/')],
        expect: [{ stats: { card: 'Scenario Bear', power: 3, toughness: 3, player: 'P1' } }],
      }),
    ).toEqual([]);
  });

  it('multiversal-incursion-counter-order — Multiversal Incursion: each copy orders its entering-counter replacements', () => {
    // The original is tapped; Doubling Season makes two untapped copies. Three counters doubled plus 1 is 7, and three
    // plus 1 doubled is 8 (CR 616.1).
    const copies = (first: string) => {
      const { run } = runInline('Multiversal Incursion', {
        seats: {
          P1: {
            hand: ['Multiversal Incursion'],
            battlefield: [
              ...lands('Island', 9),
              { card: 'Scenario Hydra', tapped: true },
              'Doubling Season',
              'Hardened Scales',
            ],
          },
        },
        script: [P1('/^Cast Multiversal Incursion/'), P1(first), P1(first)],
        expect: [{ zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Hydra'] } }],
      });
      return run.engine
        .getState()
        .battlefield.filter((perm) => perm.name === 'Scenario Hydra' && !perm.tapped)
        .map((perm) => perm.counters['+1/+1']);
    };
    expect(copies('/^Doubling Season/')).toEqual([7, 7]);
    expect(copies('/^Hardened Scales/')).toEqual([8, 8]);
  });
});
