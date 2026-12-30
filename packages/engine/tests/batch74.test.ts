/**
 * Batch 74 readings:
 * - additional beginning phases and upkeep steps (CR 500.8).
 * - exiling a card, then a token that's a copy of it.
 * - copies of a spell for each other creature it could target, or aimed at one (CR 707.10d-e).
 * - tokens with several card types, and different tokens in one creation.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { pinStore } from './scenario/pin-store';
import { runScenario, scenarioFailures } from './scenario/runner';

const probe = (oracleText: string) =>
  interpretCard({
    ...pinStore.get('Leveler')!,
    name: 'Probe',
    oracleId: 'probe',
    typeLine: 'Creature — Bear',
    types: ['Creature'],
    subtypes: ['Bear'],
    oracleText,
  } as never);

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
  spell('Scenario Growth', 'Instant', 'Target creature gets +3/+3 until end of turn.'),
  spell(
    'Scenario Pair',
    'Instant',
    'Target creature gets +1/+1 until end of turn. Another target creature gets +1/+1 until end of turn.',
  ),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Glory', 'Instant', 'Target blue creature gets +3/+3 until end of turn.'),
  spell('Scenario Rummage', 'Sorcery', 'Discard a card, then draw a card.'),
  spell('Scenario Bell', 'Enchantment', 'At the beginning of your upkeep, you gain 1 life.'),
  creature('Scenario Bear', 'Bear'),
  creature('Scenario Ogre', 'Ogre', '3'),
  creature('Scenario Shroud', 'Bear', '2', 'Shroud'),
  creature('Scenario Shrine', 'Shrine', '1'),
  creature(
    'Scenario Mimic',
    'Shapeshifter',
    '1',
    'You may have this creature enter as a copy of any creature on the battlefield.',
  ),
  {
    ...creature('Scenario Tide', 'Elemental', '1'),
    power: '*',
    manaCost: '{9}',
    oracleText: "This creature's power is equal to the number of lands you control.",
  },
  { ...spell('Scenario Relic', 'Artifact', '{T}: Add {C}.'), manaCost: '{3}' },
  // The printed text of two cards whose Oracle objects differ between fixtures.
  {
    ...creature('Scenario Zada', 'Goblin', '3'),
    oracleText:
      'Whenever you cast an instant or sorcery spell that targets only Scenario Zada, copy that spell for each other creature you control that the spell could target. Each copy targets a different one of those creatures.',
  },
  spell(
    'Scenario Heroism',
    'Enchantment',
    'Whenever you cast a spell that targets only a single creature you control, create a 1/1 red Soldier creature token with haste, then copy that spell. The copy targets that token.',
  ),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

let lastRun: ReturnType<typeof runScenario> | undefined;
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
    'batch74.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

const tapped = (card: string, player: string, equals: boolean) => ({
  tapped: { card, player, equals },
});

describe('batch 74', () => {
  describe('what a card was, and what a "*" is, away from the battlefield', () => {
    it('saw-in-half-copy — the halves copy what the creature was a copy of', () => {
      expect(
        play('Saw in Half', {
          seats: {
            P1: {
              hand: ['Saw in Half', 'Scenario Mimic'],
              battlefield: [...lands('Swamp', 4)],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [
            cast('Scenario Mimic'),
            P1('Pass priority'),
            P1('/Scenario Ogre/'),
            cast('Saw in Half', 'P1:Scenario Ogre'),
          ],
          expect: [
            zone('P1', 'graveyard', ['Scenario Mimic']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
      expect(count('Scenario Ogre')).toBe(2);
      expect(count('Scenario Mimic')).toBe(0);
    });
    it('sapling-star — a revealed "*" power counts, evaluated in the library', () => {
      expect(
        play('Sapling of Colfenor', {
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: ['Sapling of Colfenor', ...lands('Island', 4)],
              libraryTop: ['Scenario Tide'],
            },
          },
          script: [P1('Declare attackers', ['P2'])],
          expect: [life('P1', 37), zone('P1', 'hand', ['Scenario Tide'])],
        }),
      ).toEqual([]);
    });
  });
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'Whenever you cast a spell that targets only this creature, copy that spell for each other creature you control.',
      'Whenever you attack, copy that spell. The copy targets this creature.',
      'When this creature enters, create a 1/1 red Soldier creature token with haste, then frobnicate that token.',
      'When this creature enters, create a 1/1 white and a 2/2 black creature token.',
      'At the beginning of your upkeep, there is an additional draw step after this step.',
      'When this creature enters, exile target creature card from a graveyard. If you exiled a card this way, create a token.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('copies aimed at creatures', () => {
    const seats = (hand: string, ...others: string[]) => ({
      P1: { hand: [hand], battlefield: ['Scenario Zada', ...others, 'Forest'] },
      P2: { battlefield: ['Scenario Ogre'] },
    });
    it('zada-skips-shroud — Zada, Hedron Grinder skips a creature the spell could not target', () => {
      expect(
        play('Mirrorwing Dragon', {
          seats: seats('Scenario Growth', 'Scenario Bear', 'Scenario Shroud'),
          script: [cast('Scenario Growth', 'Scenario Zada')],
          expect: [
            stats('Scenario Zada', 6, 6),
            stats('Scenario Bear', 5, 5),
            stats('Scenario Shroud', 2, 2),
            stats('Scenario Ogre', 3, 3, 'P2'),
          ],
        }),
      ).toEqual([]);
    });
    it('zada-two-targets — a spell with another target does not trigger Zada', () => {
      expect(
        play('Mirrorwing Dragon', {
          seats: seats('Scenario Pair', 'Scenario Bear'),
          script: [cast('Scenario Pair', 'Scenario Zada', 'Scenario Ogre')],
          expect: [
            stats('Scenario Zada', 4, 4),
            stats('Scenario Ogre', 4, 4, 'P2'),
            stats('Scenario Bear', 2, 2),
          ],
        }),
      ).toEqual([]);
    });
    it('mirrorwing-dragon-theirs — whoever casts the spell copies it for their creatures', () => {
      expect(
        play('Mirrorwing Dragon', {
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Mirrorwing Dragon', 'Scenario Bear'] },
            P2: { hand: ['Scenario Growth'], battlefield: ['Scenario Ogre', 'Forest'] },
          },
          script: [P2('/^Cast Scenario Growth/', ['Mirrorwing Dragon'])],
          expect: [
            stats('Mirrorwing Dragon', 7, 8),
            stats('Scenario Ogre', 6, 6, 'P2'),
            stats('Scenario Bear', 2, 2),
          ],
        }),
      ).toEqual([]);
    });
    it('precursor-golem-doom — a kill spell on one Golem is copied for the others', () => {
      expect(
        play('Precursor Golem', {
          seats: {
            P1: { hand: ['Precursor Golem', 'Scenario Doom'], battlefield: [...lands('Swamp', 6)] },
          },
          script: [
            cast('Precursor Golem'),
            P1('Pass priority'),
            cast('Scenario Doom', 'Precursor Golem'),
            P1('Keep this order'),
          ],
          expect: [zone('P1', 'graveyard', ['Precursor Golem'])],
        }),
      ).toEqual([]);
      expect(count('Golem')).toBe(0);
    });
    it('ivy-gleeful-spellthief-illegal — no copy when Ivy is no legal target', () => {
      expect(
        play('Ivy, Gleeful Spellthief', {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: ['Ivy, Gleeful Spellthief', 'Scenario Bear', 'Forest'],
            },
          },
          script: [cast('Scenario Growth', 'Ivy, Gleeful Spellthief')],
          expect: [stats('Ivy, Gleeful Spellthief', 5, 4), stats('Scenario Bear', 2, 2)],
        }),
      ).toEqual([]);
    });
    it('frontline-heroism-token — Frontline Heroism aims the copy at the token it made', () => {
      expect(
        play('Ivy, Gleeful Spellthief', {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: ['Scenario Heroism', 'Scenario Bear', 'Forest'],
            },
          },
          script: [cast('Scenario Growth', 'Scenario Bear')],
          expect: [stats('Scenario Bear', 5, 5), stats('Soldier', 4, 4)],
        }),
      ).toEqual([]);
    });
  });

  describe('additional phases and steps', () => {
    it('shadow-of-the-second-sun-theirs — the enchanted player gets the beginning phase', () => {
      expect(
        play('Shadow of the Second Sun', {
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: [{ card: 'Shadow of the Second Sun', enchantedPlayer: 'P2' }] },
            P2: {
              battlefield: [{ card: 'Scenario Bear', tapped: true }, 'Scenario Bell'],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [],
          expect: [
            tapped('Scenario Bear', 'P2', false),
            life('P2', 41),
            zone('P2', 'hand', ['Island'], ['Plains']),
          ],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        }),
      ).toEqual([]);
    });
    it('the-ninth-doctor-untaps — one more upkeep when it untaps', () => {
      expect(
        play('The Ninth Doctor', {
          turn: { player: 'P4' },
          seats: {
            P1: { battlefield: [{ card: 'The Ninth Doctor', tapped: true }, 'Scenario Bell'] },
          },
          script: [P1('/^The Ninth Doctor/')],
          expect: [life('P1', 42)],
          continue: { throughPrecombatMains: 1 },
        }),
      ).toEqual([]);
    });
    it('the-ninth-doctor-untapped — nothing extra when it was already untapped', () => {
      expect(
        play('The Ninth Doctor', {
          turn: { player: 'P4' },
          seats: { P1: { battlefield: ['The Ninth Doctor', 'Scenario Bell'] } },
          script: [],
          expect: [life('P1', 41)],
          continue: { throughPrecombatMains: 1 },
        }),
      ).toEqual([]);
    });
  });

  it('sanctum-of-fruitful-harvest-mana — one color, as many as your Shrines', () => {
    expect(
      play('Sanctum of Fruitful Harvest', {
        turn: { player: 'P4' },
        seats: {
          P1: {
            hand: ['Scenario Relic'],
            battlefield: ['Sanctum of Fruitful Harvest', 'Scenario Shrine', 'Scenario Shrine'],
          },
        },
        script: [P1('/\\{G\\}/'), cast('Scenario Relic')],
        expect: [zone('P1', 'battlefield', ['Scenario Relic'])],
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it('hashaton-unpaid — no token without the payment', () => {
    expect(
      play("Hashaton, Scarab's Fist", {
        seats: {
          P1: {
            hand: ['Scenario Rummage', 'Scenario Bear'],
            battlefield: ["Hashaton, Scarab's Fist", ...lands('Island', 4)],
          },
        },
        script: [cast('Scenario Rummage'), P1("Don't pay")],
        expect: [zone('P1', 'battlefield', [], ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });

  describe('tokens with several types, and several tokens', () => {
    const tokens = () =>
      lastRun!.engine.getState().battlefield.filter((perm) => perm.oracleId.startsWith('token:'));
    it('triplicate-titan-three — three Golems, each with its own keyword', () => {
      expect(
        play('Triplicate Titan', {
          seats: { P1: { hand: ['Scenario Doom'], battlefield: ['Triplicate Titan', 'Swamp'] } },
          script: [cast('Scenario Doom', 'Triplicate Titan')],
          expect: [zone('P1', 'graveyard', ['Triplicate Titan'])],
        }),
      ).toEqual([]);
      const made = tokens().map((perm) => perm.oracleId);
      expect(made).toHaveLength(3);
      for (const keyword of ['flying', 'vigilance', 'trample'])
        expect(made.filter((id) => id.includes(`"${keyword}"`))).toHaveLength(1);
    });
    it('staff-of-titania-dryad — a Forest Dryad land creature that taps for green', () => {
      const [trigger] = interpretCard(pinStore.get('Staff of Titania')!).triggers;
      expect(trigger!.effects[0]).toMatchObject({
        op: 'createToken',
        spec: {
          types: ['Land', 'Creature'],
          subtypes: ['Forest', 'Dryad'],
          manaAbilities: [{ units: [['G']] }],
        },
      });
    });
    it('hammer-of-purphoros-golem — an enchantment artifact creature', () => {
      const [ability] = interpretCard(pinStore.get('Hammer of Purphoros')!).activatedAbilities;
      expect(ability!.ability.effects[0]).toMatchObject({
        op: 'createToken',
        spec: { types: ['Enchantment', 'Artifact', 'Creature'], subtypes: ['Golem'] },
      });
    });
    it('forbidden-friendship-two — a hasty Dinosaur and a Human Soldier', () => {
      const [ability] = [interpretCard(pinStore.get('Forbidden Friendship')!).spellAbility];
      expect(ability!.effects).toMatchObject([
        {
          op: 'createToken',
          spec: { subtypes: ['Dinosaur'], colors: ['R'], keywords: ['haste'] },
          together: [{ spec: { subtypes: ['Human', 'Soldier'], colors: ['W'] } }],
        },
      ]);
    });
  });
});
