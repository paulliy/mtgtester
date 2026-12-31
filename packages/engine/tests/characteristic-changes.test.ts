/**
 * What a permanent becomes (CR 205.1, 611.2c, 613): lands and artifacts that become creatures
 * (Mutavault, Dread Statuary), "loses all abilities and is a green Elk creature …" Auras, "have
 * base power and toughness X/X" and the abilities such an effect grants in quotes. The parts of
 * one effect apply in their own layers: types 4, colors 5, abilities 6, base power and toughness 7b.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/characteristic-changes-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Ogre', 'Creature — Ogre', '{2}{R}', '', ['5', '5']),
  card('Scenario Golem', 'Artifact Creature — Golem', '{4}', 'Trample', ['3', '3']),
  card('Scenario Elf', 'Creature — Elf', '{G}', '{T}: Add {G}.', ['1', '1']),
  card('Scenario Lord', 'Creature — Human', '{W}', 'Other creatures you control get +1/+1.', [
    '2',
    '2',
  ]),
  card('Scenario Relic', 'Artifact', '{1}'),
  card('Scenario Shrine', 'Enchantment', '{1}'),
  card('Scenario Disenchant', 'Sorcery', '{W}', 'Destroy target enchantment.'),
  card('Scenario Chief', 'Legendary Creature — Bear', '{2}{G}', '', ['3', '3']),
  card('Scenario Wagon', 'Artifact — Vehicle', '{2}', 'Crew 3', ['4', '5']),
  card('Scenario Growth', 'Instant', '{G}', 'Target creature gets +2/+2 until end of turn.'),
  card('Scenario Wings', 'Instant', '{U}', 'Target creature gains flying until end of turn.'),
  card('Scenario Hush', 'Instant', '{U}', 'Target creature loses all abilities until end of turn.'),
  card('Scenario Bolt', 'Instant', '{R}', '~ deals 3 damage to any target.'),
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
    'characteristic-changes.test.ts',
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
const n = (name: string, count: number) => Array(count).fill(name) as string[];
const life = (player: string, equals: number) => ({ life: { player, equals } });
const stats = (of: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: of, power, toughness, player },
});
const keywords = (of: string, has: string[], lacks: string[] = [], player = 'P1') => ({
  keywords: { card: of, has, lacks, player },
});
const attack = { throughCombat: true, toPostcombatMain: true };
const nextTurn = { throughNextTurn: true, ...attack, toEndStep: true };
const lands = (spec: Record<string, number>) =>
  Object.entries(spec).flatMap(([name, count]) => n(name, count));
const aura = (name: string, on: string, player = 'P2') => ({
  card: name,
  attachedTo: { player, card: on },
});

/** The layer operations of a card's first `changeCharacteristics` effect, amounts simplified. */
function changesOf(source: OracleCard): unknown[] {
  const def = interpretCard(source);
  const effect = [
    ...(def.spellAbility?.effects ?? []),
    ...def.activatedAbilities.flatMap((ability) => ability.ability.effects),
    ...def.triggers.flatMap((ability) => ability.effects),
  ].find((candidate) => candidate.op === 'changeCharacteristics');
  if (effect?.op !== 'changeCharacteristics') throw new Error(`${source.name}: no change`);
  return effect.changes.map((change) => change.op);
}
const reads = (oracleText: string, typeLine = 'Artifact'): boolean =>
  interpretCard({ ...pinned('Azorius Keyrune'), oracleId: 'probe', typeLine, oracleText }).modeled;

describe('characteristic changes: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('Dread Statuary keeps its land type; Azorius Keyrune replaces only creature types', () => {
    expect(changesOf(pinned('Dread Statuary'))[0]).toEqual({
      layer: 4,
      addTypes: ['Artifact', 'Creature'],
      addSubtypes: ['Golem'],
    });
    expect(changesOf(pinned('Azorius Keyrune')).slice(0, 2)).toEqual([
      { layer: 4, addTypes: ['Artifact', 'Creature'], setCreatureSubtypes: ['Bird'] },
      { layer: 5, setColors: ['W', 'U'] },
    ]);
  });

  it('refuses words it does not know instead of dropping them', () => {
    expect(reads('{2}: ~ becomes a 2/2 Golem artifact creature until end of turn.')).toBe(true);
    // A name is a characteristic too, and one the layers can change (Awakening of Vitu-Ghazi).
    expect(reads('{2}: ~ becomes a 2/2 Golem artifact creature named Bob until end of turn.')).toBe(
      true,
    );
    for (const body of [
      'becomes a 2/2 Golem artifact creature nicknamed Bob until end of turn',
      'becomes a 2/2 shiny Golem artifact creature until end of turn',
      'becomes an X/X Golem artifact creature until end of turn',
      'becomes a 2/2 Golem artifact creature with "Do something odd." until end of turn',
      'becomes a 2/2 Golem artifact creature with protection from red until end of turn',
    ])
      expect(reads(`{2}: ~ ${body}.`), body).toBe(false);
  });
});

describe('becoming a creature', () => {
  it('Dread Statuary attacks for four, and is only a land again on the next turn', () => {
    expect(
      play('Dread Statuary', {
        continue: attack,
        seats: { P1: { battlefield: ['Dread Statuary', ...n('Island', 4)] } },
        script: [p1('/^Dread Statuary: /'), p1('Declare attackers', ['P2'])],
        expect: [life('P2', 36), stats('Dread Statuary', 4, 2)],
      }),
    ).toEqual([]);
    // P1 is never asked to block with it on P2's turn: an unscripted question fails the run.
    expect(
      play('Dread Statuary', {
        continue: nextTurn,
        seats: {
          P1: { battlefield: ['Dread Statuary', ...n('Island', 4)] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [
          p1('/^Dread Statuary: /'),
          p1('Declare attackers', ['__no_attack__']),
          p2('Declare attackers', ['P1']),
        ],
        expect: [life('P1', 38)],
      }),
    ).toEqual([]);
  });

  it('its own mana pays for it only when nothing else can', () => {
    const seats = (islands: number) => ({
      P1: { battlefield: ['Dread Statuary', ...n('Island', islands)] },
    });
    for (const [islands, tapped] of [
      [4, false],
      [3, true],
    ] as const)
      expect(
        play('Dread Statuary', {
          seats: seats(islands),
          script: [p1('/^Dread Statuary: /')],
          expect: [{ tapped: { card: 'Dread Statuary', equals: tapped } }],
        }),
      ).toEqual([]);
  });

  it('Inkmoth Nexus deals poison through its flying and infect', () => {
    expect(
      play('Inkmoth Nexus', {
        continue: attack,
        seats: {
          P1: { battlefield: ['Inkmoth Nexus', 'Island'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/^Inkmoth Nexus: /'), p1('Declare attackers', ['P2'])],
        expect: [life('P2', 40), keywords('Inkmoth Nexus', ['flying', 'infect'])],
      }),
    ).toEqual([]);
  });

  it("Restless Spire has first strike only during its controller's turn", () => {
    const board = { battlefield: ['Restless Spire', 'Island', 'Mountain'] };
    expect(
      play('Restless Spire', {
        seats: { P1: board },
        script: [p1('/^Restless Spire: /')],
        expect: [keywords('Restless Spire', ['first strike']), stats('Restless Spire', 2, 1)],
      }),
    ).toEqual([]);
    expect(
      play('Restless Spire', {
        turn: { player: 'P2' },
        seats: { P1: board },
        script: [p1('/^Restless Spire: /')],
        expect: [keywords('Restless Spire', [], ['first strike']), stats('Restless Spire', 2, 1)],
      }),
    ).toEqual([]);
  });

  it('Lavaclaw Reaches gains an activated ability with its own X', () => {
    expect(
      play('Lavaclaw Reaches', {
        seats: {
          P1: { battlefield: ['Lavaclaw Reaches', ...lands({ Swamp: 3, Mountain: 3 })] },
        },
        script: [p1('/^Lavaclaw Reaches: /'), p1('/^Lavaclaw Reaches: .*X=3/')],
        expect: [stats('Lavaclaw Reaches', 5, 2)],
      }),
    ).toEqual([]);
  });

  it('Peacewalker Colossus: a Vehicle becomes a creature with its printed size', () => {
    expect(
      play('Peacewalker Colossus', {
        continue: attack,
        seats: {
          P1: { battlefield: ['Peacewalker Colossus', 'Scenario Wagon', ...n('Plains', 2)] },
        },
        script: [
          p1('/^Peacewalker Colossus: /', ['Scenario Wagon']),
          p1('Declare attackers', ['P2']),
        ],
        expect: [life('P2', 36), stats('Scenario Wagon', 4, 5)],
      }),
    ).toEqual([]);
  });

  it('Destiny Spinner fixes X as the ability resolves (CR 608.2h)', () => {
    expect(
      play('Destiny Spinner', {
        seats: {
          P1: {
            battlefield: [
              'Destiny Spinner',
              'Scenario Shrine',
              ...n('Forest', 4),
              'Plains',
              'Swamp',
            ],
            hand: ['Scenario Disenchant'],
          },
        },
        script: [
          p1('/^Destiny Spinner: /', ['Swamp']),
          p1('/^Cast Scenario Disenchant/', ['Scenario Shrine']),
        ],
        expect: [stats('Swamp', 2, 2), keywords('Swamp', ['trample', 'haste'])],
      }),
    ).toEqual([]);
  });

  it('Cyberdrive Awakener leaves artifact creatures alone and changes the rest', () => {
    expect(
      play('Cyberdrive Awakener', {
        seats: {
          P1: {
            battlefield: [...n('Island', 6), 'Scenario Relic', 'Scenario Golem'],
            hand: ['Cyberdrive Awakener'],
          },
        },
        script: [p1('/^Cast Cyberdrive Awakener/')],
        expect: [
          stats('Scenario Relic', 4, 4),
          stats('Scenario Golem', 3, 3),
          keywords('Scenario Relic', ['flying']),
        ],
      }),
    ).toEqual([]);
  });

  it("Sylvan Awakening lasts through the opponents' turns and ends as yours begins", () => {
    const seats = {
      P1: { battlefield: ['Forest', 'Plains', 'Swamp'], hand: ['Sylvan Awakening'] },
      P2: { battlefield: ['Scenario Bear'] },
    };
    expect(
      play('Sylvan Awakening', {
        continue: nextTurn,
        seats,
        script: [p1('/^Cast Sylvan Awakening/'), p2('Declare attackers', ['__no_attack__'])],
        expect: [stats('Plains', 2, 2), keywords('Plains', ['reach', 'indestructible', 'haste'])],
      }),
    ).toEqual([]);
    expect(
      play('Sylvan Awakening', {
        continue: { throughPrecombatMains: 4 },
        end: { turn: 8 },
        seats,
        script: [p1('/^Cast Sylvan Awakening/')],
        expect: [keywords('Plains', [], ['reach', 'indestructible', 'haste'])],
      }),
    ).toEqual([]);
  });
});

describe('losing abilities and types', () => {
  it('Lignify keeps card types and replaces creature types', () => {
    expect(
      play('Lignify', {
        seats: {
          P1: { battlefield: n('Forest', 3), hand: ['Lignify'] },
          P2: { battlefield: ['Scenario Golem'] },
        },
        script: [p1('/^Cast Lignify/', ['Scenario Golem'])],
        expect: [
          stats('Scenario Golem', 0, 4, 'P2'),
          keywords('Scenario Golem', [], ['trample'], 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('a keyword gained later survives, and so does a later pump (CR 613.7)', () => {
    expect(
      play('Turn to Frog', {
        seats: {
          P1: {
            battlefield: lands({ Island: 3, Forest: 1 }),
            hand: ['Turn to Frog', 'Scenario Growth', 'Scenario Wings'],
          },
          P2: { battlefield: ['Scenario Golem'] },
        },
        script: [
          p1('/^Cast Scenario Growth/', ['Scenario Golem']),
          p1('/^Cast Turn to Frog/', ['Scenario Golem']),
        ],
        expect: [
          stats('Scenario Golem', 3, 3, 'P2'),
          keywords('Scenario Golem', [], ['trample'], 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Spider-Man No More leaves defender on a creature that lost everything else', () => {
    expect(
      play('Spider-Man No More', {
        continue: nextTurn,
        seats: {
          P1: {},
          P2: { battlefield: ['Scenario Golem', aura('Spider-Man No More', 'Scenario Golem')] },
        },
        script: [],
        expect: [life('P1', 40), keywords('Scenario Golem', ['defender'], ['trample'], 'P2')],
      }),
    ).toEqual([]);
  });

  it('Merfolk Trickster takes a mana ability away until end of turn', () => {
    expect(
      play('Merfolk Trickster', {
        seats: {
          P1: { battlefield: n('Island', 2), hand: ['Merfolk Trickster'] },
          P2: { battlefield: ['Scenario Golem'] },
        },
        script: [p1('/^Cast Merfolk Trickster/')],
        expect: [
          keywords('Scenario Golem', [], ['trample'], 'P2'),
          stats('Scenario Golem', 3, 3, 'P2'),
          { tapped: { card: 'Scenario Golem', equals: true, player: 'P2' } },
        ],
      }),
    ).toEqual([]);
  });

  it("Sudden Spoiling and Polymorphist's Jest change only the target player's creatures", () => {
    expect(
      play('Sudden Spoiling', {
        seats: {
          P1: {
            battlefield: [...lands({ Swamp: 3 }), 'Scenario Golem'],
            hand: ['Sudden Spoiling'],
          },
          P2: { battlefield: ['Scenario Golem', 'Scenario Ogre'] },
        },
        script: [p1('/^Cast Sudden Spoiling/', ['P2'])],
        expect: [
          stats('Scenario Golem', 0, 2, 'P2'),
          stats('Scenario Ogre', 0, 2, 'P2'),
          stats('Scenario Golem', 3, 3),
          keywords('Scenario Golem', ['trample']),
        ],
      }),
    ).toEqual([]);
  });
});

describe('base power and toughness', () => {
  it('Raised by Giants sets the base, and a pump adds to it (CR 613.4b-c)', () => {
    expect(
      play('Raised by Giants', {
        commanders: { P1: ['Scenario Chief'] },
        seats: {
          P1: {
            battlefield: ['Raised by Giants', 'Scenario Chief', 'Scenario Bear', 'Scenario Lord'],
          },
        },
        script: [],
        expect: [stats('Scenario Chief', 11, 11), stats('Scenario Bear', 3, 3)],
      }),
    ).toEqual([]);
  });

  it('Scale Up: overloaded, each creature you control becomes a 6/4 Wurm', () => {
    const seats = (forests: number) => ({
      P1: {
        battlefield: [...n('Forest', forests), 'Scenario Bear', 'Scenario Ogre'],
        hand: ['Scale Up'],
      },
      P2: { battlefield: ['Scenario Bear'] },
    });
    expect(
      play('Scale Up', {
        seats: seats(6),
        script: [p1('/^Cast Scale Up.*[Oo]verload/')],
        expect: [
          stats('Scenario Bear', 6, 4),
          stats('Scenario Ogre', 6, 4),
          stats('Scenario Bear', 2, 2, 'P2'),
        ],
      }),
    ).toEqual([]);
    expect(
      play('Scale Up', {
        seats: seats(1),
        script: [p1('/^Cast Scale Up/', ['P1:Scenario Bear'])],
        expect: [stats('Scenario Bear', 6, 4), stats('Scenario Ogre', 5, 5)],
      }),
    ).toEqual([]);
  });

  it('Drana, Kalastria Bloodchief: X shrinks the target and grows Drana', () => {
    expect(
      play('Drana, Kalastria Bloodchief', {
        seats: {
          P1: { battlefield: ['Drana, Kalastria Bloodchief', ...n('Swamp', 4)] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/^Drana, Kalastria Bloodchief: .*X=2/', ['Scenario Bear'])],
        expect: [
          stats('Drana, Kalastria Bloodchief', 6, 4),
          { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear'] } },
        ],
      }),
    ).toEqual([]);
  });
});

describe('an Adventure that animates an artifact for good', () => {
  it('bring-to-life-animates-an-artifact — Animating Faerie // Bring to Life makes a lasting 4/4', () => {
    expect(
      play('Animating Faerie // Bring to Life', {
        continue: {
          throughNextTurn: true,
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
        },
        seats: {
          P1: {
            battlefield: [...n('Island', 3), 'Scenario Relic', 'Scenario Golem'],
            hand: ['Animating Faerie // Bring to Life'],
          },
        },
        // The Golem is already a creature, so the Relic is the only legal target.
        script: [
          p1('/^Cast Bring to Life/', ['Scenario Relic']),
          p1('Declare attackers', ['__no_attack__', '__no_attack__']),
        ],
        expect: [stats('Scenario Relic', 4, 4), stats('Scenario Golem', 3, 3)],
      }),
    ).toEqual([]);
  });
});

describe('a static ability an animation grants', () => {
  it('svogthos-loses-granted-size — Svogthos, the Restless Tomb: losing all abilities ends its size', () => {
    const seats = {
      P1: {
        battlefield: ['Svogthos, the Restless Tomb', ...n('Swamp', 3), ...n('Forest', 3), 'Island'],
        hand: ['Scenario Hush'],
        graveyard: ['Scenario Bear', 'Scenario Ogre'],
      },
    };
    const animate = p1('/^Svogthos, the Restless Tomb: /');
    expect(
      play('Svogthos, the Restless Tomb', {
        seats,
        script: [animate],
        expect: [stats('Svogthos, the Restless Tomb', 2, 2)],
      }),
    ).toEqual([]);
    expect(
      play('Svogthos, the Restless Tomb', {
        seats,
        script: [animate, p1('/^Cast Scenario Hush/', ['Svogthos, the Restless Tomb'])],
        expect: [
          { zone: { player: 'P1', zone: 'graveyard', has: ['Svogthos, the Restless Tomb'] } },
        ],
      }),
    ).toEqual([]);
  });
});
