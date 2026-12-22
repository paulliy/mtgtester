/**
 * Statics that add triggers, and statics that stop attacking, blocking, untapping or activating:
 * - "If a permanent entering / a creature dying / a creature attacking / … causes a triggered
 *   ability of a permanent you control to trigger, that ability triggers an additional time"
 *   (Yarok, Teysa Karlov, Isshin, Felix Five-Boots, Veyran). Each such permanent adds one, and
 *   "triggers only once each turn" still caps the total (CR 603.2d).
 * - Magecraft: "whenever you cast or copy" triggers once for the cast and once for each copy.
 * - "X don't untap during their controllers' untap steps" (Back to Basics, Meekstone, Crackdown).
 * - "Can't attack", "can't block", "activated abilities can't be activated" on Auras and boards.
 * - "As long as this card is in your graveyard and you control a Mountain, …" (Anger, CR 113.6b).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/extra-triggers-and-locks-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const creature = (name: string, power: string, toughness: string, oracleText = '') => ({
  name,
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power,
  toughness,
  oracleText,
});
const support = [
  creature('Scenario Bear', '2', '2'),
  creature('Scenario Ogre', '3', '3'),
  creature('Scenario Flyer', '2', '2', 'Flying'),
  creature('Scenario Raider', '1', '1', 'Whenever this creature attacks, you gain 1 life.'),
  creature('Scenario Mourner', '1', '1', 'Whenever another creature dies, you gain 1 life.'),
  creature(
    'Scenario Thief',
    '2',
    '2',
    'Whenever this creature deals combat damage to a player, you gain 1 life.',
  ),
  creature('Scenario Medic', '1', '1', 'When this creature enters, you gain 3 life.'),
  creature('Scenario Tapper', '1', '1', '{T}: You gain 1 life.'),
  creature('Scenario Elf', '1', '1', '{T}: Add {G}.'),
  {
    name: 'Scenario Adept',
    typeLine: 'Creature — Human Wizard',
    manaCost: '{U}',
    power: '1',
    toughness: '1',
    oracleText: 'When this creature enters, you gain 3 life.',
  },
  {
    name: 'Scenario Meadow',
    typeLine: 'Enchantment',
    manaCost: '{G}',
    oracleText: 'Whenever a land you control enters, you gain 1 life.',
  },
  {
    name: 'Scenario Altar',
    typeLine: 'Artifact',
    manaCost: '{1}',
    oracleText: '{T}, Sacrifice a creature: You gain 10 life.',
  },
  {
    name: 'Scenario Doom',
    typeLine: 'Sorcery',
    manaCost: '{B}',
    oracleText: 'Destroy all creatures.',
  },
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
    'extra-triggers-and-locks.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

const step = (player: string) => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: string, equals: number) => ({ life: { player, equals } });
const attack = { throughCombat: true, toPostcombatMain: true };
const combat = (P1: unknown[], P2: unknown[], script: unknown[], expect: unknown[], more = {}) => ({
  continue: attack,
  seats: { P1: { battlefield: P1, ...more }, P2: { battlefield: P2 } },
  script,
  expect,
});

const REFUSED = ['Riftstone Portal', 'Ensnaring Bridge'];
const MODELED = fixture.cards.map(({ card }) => card.name).filter((n) => !REFUSED.includes(n));

describe('extra triggers and locks', () => {
  it.each(MODELED)('%s parses with no unread line', (name) => {
    expect(interpretCard(pinned(name)).unmodeledReasons).toEqual([]);
  });

  it.each(REFUSED)('%s keeps its unread line explicit', (name) => {
    expect(interpretCard(pinned(name)).unmodeledReasons).not.toEqual([]);
  });

  it('isshin-doubles-attack-triggers — Isshin, Two Heavens as One: an attack trigger fires twice', () => {
    expect(
      play(
        'Isshin, Two Heavens as One',
        combat(
          ['Isshin, Two Heavens as One', 'Scenario Raider'],
          [],
          [p1('Declare attackers', ['__no_attack__', 'P2']), p1('/^Scenario Raider: /')],
          [life('P1', 42)],
        ),
      ),
    ).toEqual([]);
  });

  it('teysa-doubles-death-triggers — Teysa Karlov: another creature dying triggers twice', () => {
    expect(
      play('Teysa Karlov', {
        seats: {
          P1: {
            battlefield: ['Teysa Karlov', 'Scenario Mourner', 'Scenario Bear', 'Scenario Altar'],
          },
        },
        script: [
          p1('/^Scenario Altar: /'),
          p1('Sacrifice Scenario Bear'),
          p1('/^Scenario Mourner: /'),
        ],
        expect: [life('P1', 52)],
      }),
    ).toEqual([]);
  });

  it('teysa-dies-with-it — Teysa Karlov: creatures dying at the same time as Teysa still trigger twice', () => {
    expect(
      play('Teysa Karlov', {
        seats: {
          P1: {
            battlefield: ['Teysa Karlov', 'Scenario Mourner', 'Swamp'],
            hand: ['Scenario Doom'],
          },
        },
        script: [p1('/^Cast Scenario Doom/'), p1('/^Scenario Mourner: /')],
        expect: [life('P1', 42)],
      }),
    ).toEqual([]);
  });

  it('felix-doubles-combat-damage-triggers — Felix Five-Boots: a combat damage trigger fires twice', () => {
    expect(
      play(
        'Felix Five-Boots',
        combat(
          ['Felix Five-Boots', 'Scenario Thief'],
          [],
          [p1('Declare attackers', ['__no_attack__', 'P2']), p1('/^Scenario Thief: /')],
          [life('P1', 42), life('P2', 38)],
        ),
      ),
    ).toEqual([]);
  });

  it('greenwarden-doubles-landfall — Ancient Greenwarden: a land entering triggers twice, a creature once', () => {
    expect(
      play('Ancient Greenwarden', {
        seats: {
          P1: {
            battlefield: ['Ancient Greenwarden', 'Scenario Meadow'],
            hand: ['Forest', 'Scenario Medic'],
          },
        },
        script: [p1('/^Play Forest/'), p1('/^Scenario Meadow: /'), p1('/^Cast Scenario Medic/')],
        expect: [life('P1', 45)],
      }),
    ).toEqual([]);
  });

  it('naban-doubles-wizards-only — Naban, Dean of Iteration: only a Wizard entering adds a trigger', () => {
    expect(interpretCard(pinned('Naban, Dean of Iteration')).ruleStatics).toEqual([
      {
        kind: 'triggerAdditionalOnEvent',
        event: 'enters',
        filter: {
          kind: 'allOf',
          of: expect.arrayContaining([{ kind: 'subtype', value: 'Wizard' }]),
        },
      },
    ]);
  });

  it('two-doublers-add-up — Yarok, the Desecrated with Panharmonicon: one trigger becomes three', () => {
    expect(
      play('Yarok, the Desecrated', {
        seats: {
          P1: {
            battlefield: ['Yarok, the Desecrated', 'Panharmonicon', 'Forest'],
            hand: ['Scenario Medic'],
          },
        },
        script: [
          p1('/^Cast Scenario Medic/'),
          p1('/^Scenario Medic: /'),
          p1('/^Scenario Medic: /'),
        ],
        expect: [life('P1', 49)],
      }),
    ).toEqual([]);
  });

  it('arrest-stops-activated-abilities — Arrest: no activated ability, not even a mana ability', () => {
    for (const name of ['Scenario Tapper', 'Scenario Elf'])
      expect(() =>
        play('Arrest', {
          seats: {
            P1: {
              battlefield: [name, { card: 'Arrest', attachedTo: { player: 'P1', card: name } }],
            },
          },
          script: [p1(`/^${name}: /`)],
          expect: [],
        }),
      ).toThrow(/unused step/);
  });

  it("fetters-allow-mana-abilities — Faith's Fetters: a mana ability still pays, other abilities don't", () => {
    const fettered = (name: string, script: unknown[], expected: unknown[]) =>
      play("Faith's Fetters", {
        seats: {
          P1: {
            battlefield: [
              name,
              { card: "Faith's Fetters", attachedTo: { player: 'P1', card: name } },
            ],
            hand: ['Scenario Bear'],
          },
        },
        script,
        expect: expected,
      });
    expect(
      fettered(
        'Scenario Elf',
        [p1('/^Cast Scenario Bear/')],
        [{ zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Bear'] } }],
      ),
    ).toEqual([]);
    expect(() => fettered('Scenario Tapper', [p1('/^Scenario Tapper: /')], [])).toThrow(
      /unused step/,
    );
  });

  it("linvala-stops-opponents-only — Linvala, Keeper of Silence: your own creatures' abilities still work", () => {
    expect(
      play('Linvala, Keeper of Silence', {
        seats: { P1: { battlefield: ['Linvala, Keeper of Silence', 'Scenario Tapper'] } },
        script: [p1('/^Scenario Tapper: /')],
        expect: [life('P1', 41)],
      }),
    ).toEqual([]);
    expect(() =>
      play('Linvala, Keeper of Silence', {
        seats: {
          P1: { battlefield: ['Scenario Tapper'] },
          P2: { battlefield: ['Linvala, Keeper of Silence'] },
        },
        script: [p1('/^Scenario Tapper: /')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('meekstone-reads-power — Meekstone: power 3 or greater stays tapped, power 2 untaps', () => {
    expect(
      play('Meekstone', {
        continue: { throughPrecombatMains: 1 },
        seats: {
          P1: { battlefield: ['Meekstone'] },
          P2: {
            battlefield: [
              { card: 'Scenario Ogre', tapped: true },
              { card: 'Scenario Bear', tapped: true },
            ],
          },
        },
        script: [],
        expect: [
          { tapped: { card: 'Scenario Ogre', equals: true, player: 'P2' } },
          { tapped: { card: 'Scenario Bear', equals: false, player: 'P2' } },
        ],
      }),
    ).toEqual([]);
  });

  it('moat-spares-flyers — Magus of the Moat: a creature without flying cannot attack, one with flying can', () => {
    expect(
      play(
        'Magus of the Moat',
        combat(
          ['Scenario Bear', 'Scenario Flyer'],
          ['Magus of the Moat'],
          [p1('Declare attackers', ['P2'])],
          [life('P2', 38), { tapped: { card: 'Scenario Bear', equals: false } }],
        ),
      ),
    ).toEqual([]);
  });

  it('bower-passage-stops-flying-blockers — Bower Passage: a flyer cannot block your creature, a ground creature can', () => {
    const blockedBy = (name: string, block: unknown[], total: number) =>
      play(
        'Bower Passage',
        combat(
          ['Bower Passage', 'Scenario Bear'],
          [name],
          [p1('Declare attackers', ['P2']), ...block],
          [life('P2', total)],
        ),
      );
    expect(blockedBy('Scenario Flyer', [], 38)).toEqual([]);
    expect(blockedBy('Scenario Ogre', [p2('Declare blockers', ['Scenario Bear'])], 40)).toEqual([]);
  });

  it('archon-planeswalkers-stay-open — Blazing Archon: only attacks on you are stopped', () => {
    expect(interpretCard(pinned('Blazing Archon')).ruleStatics).toEqual([
      expect.objectContaining({ kind: 'attackRestriction', includePlaneswalkers: false }),
    ]);
  });

  it('anger-stops-when-it-leaves — Anger: on the battlefield it gives other creatures nothing', () => {
    expect(
      play('Anger', {
        seats: {
          P1: { battlefield: ['Anger', 'Mountain', 'Forest'], hand: ['Scenario Bear'] },
        },
        script: [p1('/^Cast Scenario Bear/')],
        expect: [{ keywords: { card: 'Scenario Bear', lacks: ['haste'] } }],
      }),
    ).toEqual([]);
  });

  it.each([
    ['Wonder', 'Island', 'flying'],
    ['Brawn', 'Forest', 'trample'],
  ])('%s: from the graveyard with a %s it gives %s, only to its owner', (name, land, keyword) => {
    expect(
      play(name, {
        seats: {
          P1: { battlefield: [land, 'Scenario Bear'], graveyard: [name] },
          P2: { battlefield: [land, 'Scenario Ogre'] },
        },
        script: [],
        expect: [
          { keywords: { card: 'Scenario Bear', has: [keyword] } },
          { keywords: { card: 'Scenario Ogre', lacks: [keyword], player: 'P2' } },
        ],
      }),
    ).toEqual([]);
  });
});
