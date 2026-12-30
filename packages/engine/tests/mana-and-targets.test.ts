/**
 * What pays for a spell, what a spell or ability targets, and what players may see.
 *
 * - 107.4f and K'rrik: 2 life for a black mana symbol, wherever a cost has one.
 * - 115.7b: "change a target" changes exactly one target, and only to a legal one.
 * - 608.2h: a source that left is judged by what it last blocked.
 * - 702.44a sunburst, 702.134a mentor.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { evaluateValueIn } from '../src/effects/values';
import { moveObject } from '../src/state/objects';
import { buildPlayerBoardState } from '../src/view/spectator';
import { buildPlayerView } from '../src/view/view';
import { conjure, oracle, pumpStrict, spawn } from './fixtures';
import { p, pod } from './pr10-helpers';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/mana-and-targets-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

const pinned = (name: string) => pins.find((card) => card.name === name)!;

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (typeLine: string, oracleText: string) =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{U}', oracleText }))
        .modeled;
    for (const text of [
      '{U}: Change the target of target spell or ability to another creature.',
      '{U}: Change a target of target spell or ability to target creature.',
      'For each {R} in a cost, you may pay 2 life rather than pay that mana.',
      'Spend only mana produced by artifacts to cast this spell.',
      'Your opponents play with the top card of their libraries revealed.',
      'Creature spells you control have lifelink and haste.',
      'As an additional cost to cast this spell, reveal a Merfolk card from your graveyard or pay {3}.',
      'Human creatures you control have protection from creatures of the chosen type.',
      "{R}: It deals 2 damage to target creature it's blocked by.",
    ])
      expect(reads('Creature — Test', text), text).toBe(false);
    // An instant has no object on the battlefield to become the target.
    expect(reads('Instant', 'Change a target of target spell or ability to this creature.')).toBe(
      false,
    );
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<
    Pick<
      CardScenario,
      'expect' | 'commanders' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'
    >
  >;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string) => ({
  ...spell(name, 'Creature — Bear', manaCost),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Giant', '{2}{G}{G}', '5'),
  { ...creature('Lab Ogre', '{1}', '2'), typeLine: 'Creature — Ogre' },
  { ...creature('Lab Squire', '{1}', '2'), typeLine: 'Creature — Human' },
  { ...creature('Lab Leader', '{3}{G}{W}', '3'), typeLine: 'Legendary Creature — Human' },
  { ...creature('Lab Shade', '{1}{B}{B}', '2'), typeLine: 'Creature — Shade' },
  { ...creature('Lab Rager', '{1}', '2'), oracleText: '{B}: You gain 1 life.' },
  {
    ...creature('Lab Construct', '{3}', '1'),
    typeLine: 'Creature — Construct',
    oracleText: 'Sunburst',
  },
  { ...creature('Lab Leech', '{1}', '2'), oracleText: 'Lifelink' },
  { ...creature('Lab Elf', '{G}', '1'), oracleText: '{T}: Add {G}.' },
  spell('Lab Spark', 'Instant', '{R}', 'Lab Spark deals 3 damage to any target.'),
  spell('Lab Mind', 'Instant', '{R}', 'Lab Mind deals 3 damage to target player.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Bane', 'Kindred Instant — Ogre', '{B}', 'Destroy target creature.'),
  spell(
    'Lab Pair',
    'Instant',
    '{B}',
    'Destroy target creature. Lab Pair deals 1 damage to target creature.',
  ),
];

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'case',
          title: card,
          clauses: [1],
          instructions: ['Play the script.'],
          expectedOutcome: 'The listed facts hold.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: 'P1' | 'P2', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const events = (type: string, count: number) => ({ event: { type, count } });
/** P2's fifth turn, so P1 can act only at instant speed. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

describe('mana', () => {
  const krrik = "K'rrik, Son of Yawgmoth";
  it("krrik-black-only — K'rrik, Son of Yawgmoth: life pays for {B} alone, and only for its controller", () => {
    const cast = (lands: string[], name = 'Lab Shade') => ({
      seats: { P1: { hand: [name], battlefield: [krrik, ...lands] } },
      script: [p1(`/^Cast ${name}/`)],
    });
    play(krrik, { ...cast(['Forest']), expect: [life('P1', 36), life('P2', 40)] });
    // Two black sources pay for as much as they can.
    play(krrik, { ...cast(many('Swamp', 3)), expect: [life('P1', 40)] });
    // The generic mana still has to be paid, and {G} can't be paid with life.
    refused(krrik, cast([]));
    refused(krrik, cast(['Swamp', 'Swamp'], 'Lab Giant'));
    refused(krrik, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [krrik] },
        P2: { hand: ['Lab Shade'], battlefield: ['Forest'] },
      },
      script: [p2('/^Cast Lab Shade/')],
    });
    // 2 life needs 2 life (CR 119.4).
    refused(krrik, {
      ...cast(['Forest']),
      seats: { P1: { life: 3, hand: ['Lab Shade'], battlefield: [krrik, 'Forest'] } },
    });
  });

  it("krrik-abilities — K'rrik, Son of Yawgmoth: activation costs count too", () => {
    play(krrik, {
      seats: { P1: { battlefield: [krrik, 'Lab Rager'] } },
      script: [p1('/^Lab Rager/')],
      expect: [life('P1', 39)],
    });
    refused(krrik, {
      seats: { P1: { battlefield: ['Lab Rager'] } },
      script: [p1('/^Lab Rager/')],
    });
  });

  it('painful-truths-colors — Painful Truths: two Swamps and an Island count as two colors, and colorless mana as none', () => {
    const cast = (battlefield: string[], equals: number) =>
      play('Painful Truths', {
        seats: { P1: { hand: ['Painful Truths'], battlefield } },
        script: [p1('/^Cast Painful Truths/')],
        expect: [life('P1', equals), events('draw', 40 - equals)],
      });
    cast(['Swamp', 'Swamp', 'Island'], 38);
    cast(['Swamp', 'Wastes', 'Wastes'], 39);
    // With lands to spare, the payment uses as many colors as it can.
    cast(['Swamp', 'Swamp', 'Swamp', 'Island', 'Plains'], 37);
  });

  it('sunburst-creature — sunburst gives a creature +1/+1 counters, and Pentad Prism none for colorless mana', () => {
    play('Pentad Prism', {
      seats: { P1: { hand: ['Lab Construct'], battlefield: ['Forest', 'Island', 'Wastes'] } },
      script: [p1('/^Cast Lab Construct/')],
      expect: [
        { counters: { card: 'Lab Construct', counter: '+1/+1', equals: 2 } },
        { stats: { card: 'Lab Construct', power: 3, toughness: 3 } },
      ],
    });
    play('Pentad Prism', {
      seats: { P1: { hand: ['Pentad Prism'], battlefield: many('Wastes', 2) } },
      script: [p1('/^Cast Pentad Prism/')],
      expect: [{ counters: { card: 'Pentad Prism', counter: 'charge', equals: 0 } }],
    });
  });

  it('myr-superion-lands — Myr Superion: lands can’t pay for it', () => {
    refused('Myr Superion', {
      seats: { P1: { hand: ['Myr Superion'], battlefield: many('Forest', 4) } },
      script: [p1('/^Cast Myr Superion/')],
    });
    refused('Myr Superion', {
      seats: { P1: { hand: ['Myr Superion'], battlefield: ['Forest', 'Lab Elf'] } },
      script: [p1('/^Cast Myr Superion/')],
    });
    play('Myr Superion', {
      seats: { P1: { hand: ['Myr Superion'], battlefield: many('Lab Elf', 2) } },
      script: [p1('/^Cast Myr Superion/')],
      expect: [inZone('P1', 'battlefield', { has: ['Myr Superion'] })],
    });
  });

  it('silvergill-adept-no-merfolk — Silvergill Adept: with no other Merfolk card it costs {3} more', () => {
    const cast = (islands: number) => ({
      seats: {
        P1: { hand: ['Silvergill Adept', 'Lab Bear'], battlefield: many('Island', islands) },
      },
      script: [p1('/^Cast Silvergill Adept/')],
    });
    // It's on the stack as the cost is paid, so it can't reveal itself.
    refused('Silvergill Adept', cast(4));
    play('Silvergill Adept', { ...cast(5), expect: [events('draw', 1)] });
  });

  it('cactus-preserve-any-zone — Cactus Preserve: your commander counts from any zone', () => {
    // It doesn't matter where your commander is (Cactus Preserve ruling).
    for (const zone of ['graveyard', 'hand', 'library', 'exile', 'command'] as const) {
      const ctx = pod(`cactus-${zone}`);
      const size = () =>
        evaluateValueIn(
          ctx,
          { kind: 'greatestCommanderManaValue', anyZone: true },
          { controllerId: 'P1' },
        );
      const card = oracle({
        name: 'Lab Leader',
        typeLine: 'Legendary Creature — Human',
        manaCost: '{3}{G}{W}',
        cmc: 5,
      });
      const leader = conjure(ctx, 'P1', card, zone, { isCommander: true });
      p(ctx, 'P1').commanderCardIds = [];
      expect(size(), zone).toBe(0);
      p(ctx, 'P1').commanderCardIds = [leader.cardId];
      expect(size(), zone).toBe(5);
    }
    // With no commander X is 0, and a 0/0 land creature dies.
    play('Cactus Preserve', {
      seats: { P1: { battlefield: ['Cactus Preserve', ...many('Forest', 3)] } },
      script: [p1('/^Cactus Preserve/')],
      expect: [inZone('P1', 'graveyard', { has: ['Cactus Preserve'] })],
    });
  });
});

describe('Spellskite', () => {
  it('spellskite-illegal-target — Spellskite: a spell that can’t target it keeps its target', () => {
    play('Spellskite', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Spellskite', 'Island'] },
        P2: { hand: ['Lab Mind'], battlefield: ['Mountain'] },
      },
      script: [p2('/^Cast Lab Mind/', ['P1']), p1('/^Spellskite/', ['Lab Mind'])],
      expect: [life('P1', 37), inZone('P1', 'battlefield', { has: ['Spellskite'] })],
    });
  });

  const pair = (script: Play['script'], expected: Play['expect']) =>
    play('Spellskite', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Spellskite', 'Lab Bear', 'Lab Giant', 'Island'] },
        P2: { hand: ['Lab Pair'], battlefield: ['Swamp'] },
      },
      script: [p2('/^Cast Lab Pair/', ['Lab Bear', 'Lab Giant']), ...script],
      expect: expected ?? [],
    });
  it('spellskite-choose-which — Spellskite: its controller picks which of two targets changes', () => {
    pair(
      [p1('/^Spellskite/', ['Lab Pair']), p1('Change Lab Bear')],
      [inZone('P1', 'battlefield', { has: ['Lab Bear', 'Lab Giant'], lacks: ['Spellskite'] })],
    );
    pair(
      [p1('/^Spellskite/', ['Lab Pair']), p1('Change Lab Giant')],
      [
        inZone('P1', 'graveyard', { has: ['Lab Bear'] }),
        inZone('P1', 'battlefield', { has: ['Spellskite', 'Lab Giant'] }),
      ],
    );
  });

  it('spellskite-left — Spellskite: nothing changes once it has left the battlefield', () => {
    play('Spellskite', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Spellskite', 'Lab Bear', 'Island'] },
        P2: { hand: ['Lab Ruin', 'Lab Bane'], battlefield: many('Swamp', 2) },
      },
      script: [
        p2('/^Cast Lab Ruin/', ['Lab Bear']),
        p1('/^Spellskite/', ['Lab Ruin']),
        p2('/^Cast Lab Bane/', ['Spellskite']),
      ],
      expect: [inZone('P1', 'graveyard', { has: ['Lab Bear', 'Spellskite'] })],
    });
  });
});

describe('creatures and combat', () => {
  it('tinder-wall-only-blocked — Tinder Wall: a creature it isn’t blocking can’t be targeted', () => {
    const block = (target: string): Play => ({
      ...theirTurn,
      ...throughCombat,
      seats: {
        P1: { battlefield: ['Tinder Wall', 'Mountain'] },
        P2: { battlefield: ['Lab Bear', 'Lab Ogre'] },
      },
      script: [
        p2('Declare attackers', ['P1', 'P1']),
        p1('Declare blockers', ['Lab Bear']),
        p1('/^Tinder Wall/', [target]),
      ],
      expect: [
        life('P1', 38),
        inZone('P2', 'graveyard', { has: ['Lab Bear'], lacks: ['Lab Ogre'] }),
      ],
    });
    play('Tinder Wall', block('Lab Bear'));
    expect(() => play('Tinder Wall', block('Lab Ogre'))).toThrow();
    // Outside combat it blocks nothing.
    refused('Tinder Wall', {
      seats: {
        P1: { battlefield: ['Tinder Wall', 'Mountain'] },
        P2: { battlefield: ['Lab Bear'] },
      },
      script: [p1('/^Tinder Wall.*damage/', ['Lab Bear'])],
    });
  });

  it('mentor-lesser-power — Tributary Instructor: mentor needs an attacker with less power', () => {
    const attack = (other: string, counters: number) =>
      play('Tributary Instructor', {
        ...throughCombat,
        seats: { P1: { battlefield: ['Tributary Instructor', other] } },
        script: [p1('Declare attackers', ['P2', 'P2'])],
        expect: [{ counters: { card: other, counter: '+1/+1', equals: counters } }],
      });
    attack('Lab Bear', 1);
    attack('Lab Giant', 0);
  });

  const staff = 'Caduceus, Staff of Hermes';
  it('caduceus-below-thirty — Caduceus, Staff of Hermes: below 30 life the creature has only lifelink', () => {
    const at = (total: number, size: number, has: string[], lacks: string[]) =>
      play(staff, {
        seats: {
          P1: {
            life: total,
            battlefield: [
              'Lab Bear',
              { card: staff, attachedTo: { player: 'P1', card: 'Lab Bear' } },
            ],
          },
        },
        script: [],
        expect: [
          { stats: { card: 'Lab Bear', power: size, toughness: size } },
          { keywords: { card: 'Lab Bear', has, lacks } },
        ],
      });
    at(30, 7, ['lifelink', 'indestructible'], []);
    at(29, 2, ['lifelink'], ['indestructible']);
  });

  it('caduceus-prevents — Caduceus, Staff of Hermes: the damage itself is prevented', () => {
    // Lifelink counts damage that was dealt, so P2 gains life only when it isn't prevented.
    const fight = (total: number, theirs: number) =>
      play(staff, {
        ...throughCombat,
        seats: {
          P1: {
            life: total,
            battlefield: [
              'Lab Bear',
              { card: staff, attachedTo: { player: 'P1', card: 'Lab Bear' } },
            ],
          },
          P2: { battlefield: ['Lab Leech'] },
        },
        script: [p1('Declare attackers', ['P2']), p2('Declare blockers', ['Lab Bear'])],
        expect: [life('P2', theirs)],
      });
    fight(30, 40);
    fight(20, 42);
  });

  it('heartflame-duelist-spells — Heartflame Duelist: only your own instant and sorcery spells have lifelink', () => {
    const duelist = 'Heartflame Duelist // Heartflame Slash';
    play(duelist, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [duelist] },
        P2: { hand: ['Lab Spark'], battlefield: ['Mountain'] },
      },
      script: [p2('/^Cast Lab Spark/', ['P1'])],
      expect: [life('P1', 37), life('P2', 40)],
    });
    // You gain what you lose when your own spell hits you.
    play(duelist, {
      seats: { P1: { hand: ['Lab Spark'], battlefield: [duelist, 'Mountain'] } },
      script: [p1('/^Cast Lab Spark/', ['P1'])],
      expect: [life('P1', 40)],
    });
  });

  it('riders-of-gavony-creatures-only — Riders of Gavony: only creatures of the chosen type are stopped', () => {
    const kill = (name: string, survives: boolean) =>
      play('Riders of Gavony', {
        ...throughCombat,
        seats: {
          P1: { hand: ['Riders of Gavony'], battlefield: ['Lab Squire', ...many('Plains', 4)] },
          P2: { hand: [name], battlefield: ['Swamp', { card: 'Lab Ogre', tapped: true }] },
        },
        script: [
          p1('/^Cast Riders of Gavony/'),
          p1('Ogre'),
          p1('Declare attackers', ['P2']),
          p2(`/^Cast ${name}/`, ['Lab Squire']),
        ],
        expect: [inZone('P1', survives ? 'battlefield' : 'graveyard', { has: ['Lab Squire'] })],
      });
    // A Kindred instant that's an Ogre isn't an Ogre creature.
    kill('Lab Bane', false);
    // A Bear can still block.
    play('Riders of Gavony', {
      ...throughCombat,
      seats: {
        P1: { hand: ['Riders of Gavony'], battlefield: ['Lab Squire', ...many('Plains', 4)] },
        P2: { battlefield: ['Lab Bear', { card: 'Lab Ogre', tapped: true }] },
      },
      script: [
        p1('/^Cast Riders of Gavony/'),
        p1('Ogre'),
        p1('Declare attackers', ['P2']),
        p2('Declare blockers', ['Lab Squire']),
      ],
      expect: [life('P2', 40)],
    });
  });
});

describe('Telepathy', () => {
  it('telepathy-hands — Telepathy: everyone sees its controller’s opponents’ hands until it leaves', () => {
    const ctx = pod('telepathy');
    const secret = (name: string) =>
      oracle({ name, typeLine: 'Sorcery', manaCost: '{1}', oracleText: 'Draw a card.' });
    conjure(ctx, 'P1', secret('Own Card'), 'hand');
    conjure(ctx, 'P2', secret('Second Card'), 'hand');
    conjure(ctx, 'P3', secret('Third Card'), 'hand');
    const seen = (viewer: string) =>
      (buildPlayerBoardState(ctx, viewer).knownHands ?? []).map(({ player, cards }) => [
        player,
        cards.map((card) => card.name),
      ]);
    expect(seen('P1')).toEqual([]);
    const telepathy = spawn(ctx, 'P1', pinned('Telepathy'));
    expect(seen('P1')).toEqual([
      ['P2', ['Second Card']],
      ['P3', ['Third Card']],
    ]);
    // Revealed is revealed to all (CR 701.20a), but Telepathy's controller keeps their own hidden.
    expect(seen('P2')).toEqual([['P3', ['Third Card']]]);
    // A card drawn later shows too, and the other views agree.
    conjure(ctx, 'P2', secret('Later Card'), 'hand');
    expect(
      buildPlayerView(ctx, 'P1').opponents.find(({ seat }) => seat === 'P2')?.knownHand,
    ).toHaveLength(2);
    pumpStrict(moveObject(ctx, telepathy, { zone: 'graveyard' }));
    expect(seen('P1')).toEqual([]);
  });
});
