/**
 * Batch 54: the last single sentences. Counters put on anything, a Vehicle that copies its crew, an
 * artifact that becomes its own reward, a tax on blocking and mana that copies what it pays for.
 *
 * - 106.7: the types of mana a land "could produce" are the ones its abilities would make now.
 * - 509.1c and 509.1d: a creature is never required to block at a cost, and each blocker is paid for.
 * - 601.2c: how many targets a spell may have is settled as it is cast.
 * - 605.1a and 605.5a: an ability that adds mana and does something else is still a mana ability.
 * - 707.2: a copy takes the printed values, then the exceptions its effect lists.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/loose-ends-oracle.json', import.meta.url), 'utf8'),
  ) as {
    cards: { card: OracleCard }[];
  }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const near = (oracleText: string, typeLine = 'Enchantment') =>
      expect(
        interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{W}', oracleText }))
          .modeled,
        oracleText,
      ).toBe(false);
    near(
      'Whenever an opponent puts one or more counters on a permanent or player, this enchantment deals that much damage to target opponent, creature an opponent controls, or planeswalker an opponent controls.',
    );
    near(
      'Whenever a legendary creature you control enters, you may have Near Miss become a legendary Equipment artifact named Everflame. If you do, it gains equip {3} and loses all other abilities.',
      'Legendary Artifact',
    );
    near(
      '{T}: Add {U}. When you spend this mana to cast a spell or activate an ability, copy that spell or ability twice. You may choose new targets for the copies.',
      'Land',
    );
    near(
      '{T}: Shuffle your graveyard and hand into your library, then draw that many cards.',
      'Land',
    );
    near(
      'Whenever a player taps a land for mana, that player adds two mana of any type that land produced, and this enchantment deals 1 damage to the player.',
    );
    near(
      'Return up to X target cards from your graveyard to your hand, where X is the number of black permanents your opponents control as you cast this spell.',
      'Instant',
    );
    near(
      '{X}{R}: This turn, creatures can’t block unless their controller sacrifices X lands for each blocking creature they control.',
    );
    near(
      'Look at target player’s hand, the top card of that player’s library, and any face-down permanents they control. Look at the top four cards of your library, then put them back in any order.',
      'Instant',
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
const creature = (name: string, manaCost: string, size: string, oracleText = '') => ({
  ...spell(name, 'Creature — Bear', manaCost, oracleText),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Cub', '{1}', '2'),
  creature('Lab Brute', '{2}', '4'),
  creature('Lab Drake', '{1}', '2', 'Flying'),
  creature('Lab Fish', '{1}', '2', 'Islandwalk'),
  creature('Lab Knight', '{1}', '2', 'Protection from red'),
  creature('Lab Champion', '{1}', '3', 'Double strike'),
  { ...creature('Lab Wolf', '{1}', '2'), typeLine: 'Creature — Wolf' },
  { ...creature('Lab Lord', '{1}', '1'), typeLine: 'Creature — Time Lord' },
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature — Wall' },
  { ...creature('Lab Rogue', '{1}', '1'), typeLine: 'Creature — Human Villain' },
  { ...creature('Lab Dragon', '{G}', '3'), typeLine: 'Creature — Dragon' },
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to any target.'),
  spell(
    'Lab Twins',
    'Instant',
    '{R}',
    'Up to two target creatures each get +1/+1 until end of turn.',
  ),
  spell('Lab Charm', 'Enchantment', '{1}'),
  spell(
    'Lab Echo',
    'Instant',
    '{1}',
    'Copy target activated ability you control. You may choose new targets for the copy.',
  ),
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to any target.'),
  spell('Lab Fountain', 'Sorcery', '{X}', 'You gain X life.'),
  spell('Lab Raze', 'Sorcery', '{1}', 'Destroy target creature.'),
  spell('Lab Toll', 'Sorcery', '{1}', 'Target player sacrifices a creature of their choice.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{T}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Rally', 'Sorcery', '{1}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Relic', 'Artifact', '{3}'),
  spell('Lab Fury', 'Enchantment', '{1}', 'Creatures you control have haste.'),
  spell('Lab Purge', 'Sorcery', '{1}', 'Remove all counters from target permanent.'),
  spell('Lab Slime', 'Sorcery', '{1}', 'Put a slime counter on target enchantment.'),
  spell('Lab Rust', 'Sorcery', '{1}', 'Destroy all artifacts.'),
  spell('Lab Rouse', 'Sorcery', '{1}', 'Untap target creature.'),
  spell('Lab Rush', 'Enchantment', '{1}', 'Artifacts you control have haste.'),
  creature('Lab Biter', '{1}', '2', 'Toxic 2\nHaste'),
  creature('Lab Stinger', '{1}', '2', 'Toxic 1\nHaste'),
  { ...creature('Lab Hero', '{2}', '3'), typeLine: 'Legendary Creature — Human' },
  { ...creature('Lab Shade', '{1}', '1'), manaCost: '{B}' },
  creature('Lab Lurker', '{4}', '5', 'Morph {2}'),
  spell('Lab Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}'),
  spell(
    'Lab Vigor',
    'Enchantment — Aura',
    '{1}',
    'Enchant creature\nEnchanted creature gets +1/+0.',
  ),
  spell('Lab Growth', 'Sorcery', '{1}', 'Put two +1/+1 counters on target creature.'),
  spell('Lab Glow', 'Sorcery', '{1}', 'Put a +1/+1 counter on each creature you control.'),
  spell('Lab Font', 'Artifact', '{1}', '{1}{U}: Target player gains 2 life.'),
  spell('Lab Glance', 'Instant', '{1}{U}', 'Target player gains 2 life.'),
  { name: 'Lab Ruin', typeLine: 'Land', oracleText: '{T}, Sacrifice this land: Add {R}.' },
  { name: 'Lab Mill', typeLine: 'Land', oracleText: '{T}: Add {C}.' },
  { name: 'Lab Haven', typeLine: 'Land', oracleText: '{T}: Add {R} or {G}.' },
  {
    name: 'Lab Cradle',
    typeLine: 'Land',
    oracleText: '{T}: Add {G} for each creature you control.',
  },
  {
    ...spell('Lab Lure', 'Creature — Bear', '{1}', 'All creatures able to block Lab Lure do so.'),
    power: '2',
    toughness: '2',
  },
  {
    ...spell('Lab Siege', 'Battle — Siege', '{2}'),
    defense: '4',
  },
  {
    ...spell('Lab Walker', 'Legendary Planeswalker — Lab', '{1}', '+1: You gain 2 life.'),
    loyalty: '3',
  },
];
const scenarioOf = (card: string, spec: Play) =>
  parseCardScenarioFile(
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
/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = scenarioOf(card, spec);
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2' | 'P3' | 'P4') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
/** The targets of a triggered ability. */
const aim = (...targets: string[]) => p1('/^Targets for/', targets);
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(
    /unused step|matches 0 of|does not answer/,
  );

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];

const dead = (player: 'P1' | 'P2', ...has: string[]) => inZone(player, 'graveyard', { has });
const throughCombat = { throughCombat: true, toPostcombatMain: true } as const;
const attack = (count = 1) => p1('Declare attackers', many('P2', count));
const throughEndStep = { throughCombat: true, toPostcombatMain: true, toEndStep: true } as const;
const event = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const lands = (name: string, count: number) => many(name, count);

describe('counters, copies and rewards', () => {
  it('all-will-be-one — All Will Be One: as much damage as the counters you put on one thing', () => {
    const card = 'All Will Be One';
    play(card, {
      seats: board([card, 'Lab Bear', ...lands('Mountain', 1)], ['Lab Growth']),
      script: [p1('/^Cast Lab Growth/', ['Lab Bear']), aim('P2')],
      expect: [life('P2', 38), stats('Lab Bear', 4, 4)],
    });
    // One trigger for each permanent, and a creature an opponent controls may be the target.
    play(card, {
      seats: {
        ...board([card, 'Lab Bear', 'Lab Cub', 'Mountain'], ['Lab Glow']),
        P2: { battlefield: ['Lab Shade'] },
      },
      script: [p1('/^Cast Lab Glow/'), p1('/./'), aim('P2'), aim('Lab Shade')],
      expect: [life('P2', 39), dead('P2', 'Lab Shade')],
    });
    // The card names no battle, so P2's isn't a target. P2 still is.
    const besideSiege = (target: string) => ({
      seats: {
        ...board([card, 'Lab Bear', 'Mountain'], ['Lab Growth']),
        P2: { battlefield: ['Lab Siege'] },
      },
      script: [p2('/^P3 protects/'), p1('/^Cast Lab Growth/', ['Lab Bear']), aim(target)],
    });
    play(card, { ...besideSiege('P2'), expect: [life('P2', 38)] });
    refused(card, besideSiege('Lab Siege'));
    // Loyalty counters are counters: three as it enters and one for its ability.
    play(card, {
      seats: board([card, 'Mountain'], ['Lab Walker']),
      script: [p1('/^Cast Lab Walker/'), aim('P2'), p1('/You gain 2 life/'), aim('P3')],
      expect: [life('P2', 37), life('P3', 39)],
    });
  });

  it('all-will-be-one — All Will Be One: counters on a player, and only the ones you put', () => {
    const card = 'All Will Be One';
    // Two creatures with toxic hit P2 at once: one event of three poison counters.
    play(card, {
      continue: throughCombat,
      end: 'gameOver',
      seats: board([card, 'Lab Biter', 'Lab Stinger']),
      script: [attack(2), aim('P3')],
      expect: [life('P2', 36), life('P3', 37), { poison: { player: 'P2', equals: 3 } }],
    });
    // P2 puts the counters, so nothing happens.
    play(card, {
      ...theirTurn,
      seats: {
        ...board([card]),
        P2: { battlefield: ['Lab Bear', 'Mountain'], hand: ['Lab Growth'] },
      },
      script: [p2('/^Cast Lab Growth/', ['Lab Bear'])],
      expect: [life('P2', 40), life('P1', 40)],
    });
    refused(card, {
      seats: board([card, 'Lab Bear', 'Mountain'], ['Lab Growth']),
      script: [p1('/^Cast Lab Growth/', ['Lab Bear']), aim('P1')],
    });
  });

  it('animal-friend — Animal Friend: a Squirrel, and a counter for each other attachment', () => {
    const card = 'Animal Friend';
    play(card, {
      ...{ continue: throughCombat },
      seats: board([
        'Lab Bear',
        on(card, 'Lab Bear'),
        on('Lab Blade', 'Lab Bear'),
        on('Lab Vigor', 'Lab Bear'),
      ]),
      script: [attack()],
      expect: [stats('Squirrel', 3, 3)],
    });
    play(card, {
      ...{ continue: throughCombat },
      seats: board(['Lab Bear', on(card, 'Lab Bear'), on(card, 'Lab Bear')]),
      script: [attack(), p1('/./')],
      expect: [event('zoneChange', 0, 'zzz')],
    });
    play(card, {
      ...{ continue: throughCombat },
      seats: board(['Lab Bear', 'Lab Cub', on(card, 'Lab Bear'), on('Lab Blade', 'Lab Cub')]),
      script: [attack(2)],
      expect: [stats('Squirrel', 1, 1)],
    });
  });

  it('mindlink-mech — Mindlink Mech: a 4/3 flying copy of its pilot until end of turn', () => {
    const card = 'Mindlink Mech';
    play(card, {
      continue: throughCombat,
      end: 'gameOver',
      seats: board([card, 'Lab Champion']),
      script: [p1('/Crew/'), attack()],
      // Double strike comes with the copy.
      expect: [life('P2', 32)],
    });
    // A legendary pilot can't be copied.
    play(card, {
      continue: throughCombat,
      seats: board([card, 'Lab Hero']),
      script: [p1('/Crew/'), attack()],
      expect: [life('P2', 36), onField(card)],
    });
    // It is itself again when the turn ends.
    play(card, {
      continue: { ...throughEndStep, throughNextTurn: true },
      seats: board([card, 'Lab Champion']),
      script: [p1('/Crew/'), p1('Declare attackers', ['__no_attack__'])],
      expect: [onField(card, 'Lab Champion')],
    });
  });

  it('mindlink-mech — Mindlink Mech: only the first crewing each turn, and only its crew', () => {
    const card = 'Mindlink Mech';
    // Lab Champion didn't crew, so Lab Bear is the only target.
    const spec = (first: string, ...then: Play['script']): Play => ({
      continue: throughCombat,
      end: 'gameOver',
      seats: board([card, first, 'Lab Champion'], ['Forest']),
      script: [p1('/Crew/'), p1(`/^Tap ${first}/`), p1('/^Stop tapping/'), ...then],
    });
    play(card, { ...spec('Lab Bear', attack(2)), expect: [life('P2', 30)] });
    // Lab Hero is legendary, so nothing is copied, and Lab Champion is too late.
    play(card, {
      ...spec('Lab Hero', p1('/^Play Forest/'), p1('/Crew/'), attack()),
      expect: [life('P2', 36)],
    });
  });

  it('the-irencrag — The Irencrag: becomes Everflame, with equip and nothing else', () => {
    const card = 'The Irencrag';
    play(card, {
      seats: board([card, ...lands('Mountain', 5)], ['Lab Hero']),
      script: [
        p1('/^Cast Lab Hero/'),
        p1('/^(Yes|Do it|The Irencrag)/'),
        p1('/^(.*: )?Equip/', ['Lab Hero']),
      ],
      expect: [stats('Lab Hero', 6, 6)],
    });
    // It can't be tapped for mana any more, and saying no changes nothing.
    refused(card, {
      manualMana: ['P1'],
      seats: board([card, ...lands('Mountain', 2)], ['Lab Hero']),
      script: [p1('/^Cast Lab Hero/'), p1('/^(Yes|Do it)/'), p1('/Irencrag.*Add|Everflame.*Add/')],
    });
    refused(card, {
      seats: board([card, ...lands('Mountain', 5)], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/'), p1('/^(Yes|Do it)/')],
    });
  });
});

describe('mana that does more', () => {
  it('sunken-palace — Sunken Palace: the spell or ability its mana pays for is copied', () => {
    const card = 'Sunken Palace';
    const dug = [
      'Lab Bear',
      'Lab Cub',
      'Lab Brute',
      'Lab Drake',
      'Lab Fish',
      'Lab Study',
      'Lab Bolt',
    ];
    const seats = (field: string[], hand: string[]) =>
      board([card, 'Island', 'Forest', 'Mountain', ...field], hand, {
        graveyard: dug.slice(0, 7),
      });
    const paid = [
      p1('/^Island: add/'),
      p1('/^Forest: add/'),
      p1('/^Sunken Palace: add {U} .for/'),
      ...dug.slice(0, 6).map((name) => p1(`/^Exile ${name}$/`)),
    ];
    // The spell: two life for each player.
    play(card, {
      manualMana: ['P1'],
      seats: seats([], ['Lab Glance']),
      script: [...paid, p1('/^Cast Lab Glance/', ['P1']), p1('/P2/')],
      expect: [life('P1', 42), life('P2', 42)],
    });
    play(card, {
      manualMana: ['P1'],
      seats: seats(['Lab Font'], []),
      script: [...paid, p1('/gains 2 life/', ['P1']), p1('/P2/')],
      expect: [life('P1', 42), life('P2', 42)],
    });
    // Its plain mana copies nothing, and six cards can't pay.
    play(card, {
      seats: board([card, 'Mountain'], ['Lab Glance']),
      script: [p1('/^Cast Lab Glance/', ['P1'])],
      expect: [life('P1', 42)],
    });
    refused(card, {
      manualMana: ['P1'],
      seats: board([card, 'Island', 'Forest', 'Mountain'], ['Lab Glance'], {
        graveyard: dug.slice(0, 6),
      }),
      script: paid,
    });
  });

  it('trenzalore-clocktower — Trenzalore Clocktower: a time counter with each mana', () => {
    const card = 'Trenzalore Clocktower';
    play(card, {
      seats: board([card, 'Mountain'], ['Lab Glance']),
      script: [p1('/^Cast Lab Glance/', ['P1'])],
      expect: [life('P1', 42), { counters: { card, counter: 'time', equals: 1 } }],
    });
  });

  it('trenzalore-clocktower — Trenzalore Clocktower: twelve counters and a Time Lord regenerate you', () => {
    const card = 'Trenzalore Clocktower';
    const spec = (time: number, lord: string): Play => ({
      seats: board([{ card, counters: { time } }, lord, 'Island', 'Island'], ['Lab Bear'], {
        graveyard: ['Lab Cub'],
      }),
      script: [p1('/Shuffle your graveyard and hand/')],
    });
    play(card, {
      ...spec(12, 'Lab Lord'),
      expect: [
        inZone('P1', 'exile', { has: [card] }),
        inZone('P1', 'graveyard', { lacks: ['Lab Cub'] }),
        event('draw', 7),
      ],
    });
    refused(card, spec(11, 'Lab Lord'));
    refused(card, spec(12, 'Lab Bear'));
  });

  it('overabundance — Overabundance: one more mana of that type, and one damage', () => {
    const card = 'Overabundance';
    play(card, {
      seats: board([card, 'Mountain'], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [life('P1', 39), onField('Lab Brute')],
    });
    // Everyone's lands, but not an artifact's mana.
    play(card, {
      ...theirTurn,
      seats: { ...board([card]), P2: { battlefield: ['Mountain'], hand: ['Lab Brute'] } },
      script: [p2('/^Cast Lab Brute/')],
      expect: [life('P2', 39), life('P1', 40)],
    });
    play(card, {
      seats: board([card, 'Sol Ring'], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [life('P1', 40)],
    });
  });

  it('mana-web — Mana Web: a land that could make a type only for now, and one that left', () => {
    const card = 'Mana Web';
    // River of Tears makes {U} until its controller plays a land, and {B} after that.
    const river = (hand: string[], ...first: Play['script']): Play => ({
      ...theirTurn,
      manualMana: ['P2'],
      seats: {
        ...board([card]),
        P2: { battlefield: ['River of Tears', 'Island', 'Swamp'], hand },
      },
      script: [...first, p2('/^Island: add/')],
    });
    const tapped = (equals: boolean) => ({
      tapped: { card: 'River of Tears', equals, player: 'P2' as const },
    });
    play(card, { ...river(['Lab Study']), expect: [tapped(true)] });
    play(card, {
      ...river(['Lab Study', 'Forest'], p2('/^Play Forest/')),
      expect: [tapped(false)],
    });
    // With no creature Lab Cradle makes no mana at all, so it can't share a type with the Forest.
    const cradle = (...creatures: string[]): Play => ({
      ...theirTurn,
      manualMana: ['P2'],
      seats: {
        ...board([card]),
        P2: { battlefield: ['Lab Cradle', 'Forest', ...creatures], hand: ['Lab Study'] },
      },
      script: [p2('/^Forest: add/')],
      expect: [{ tapped: { card: 'Lab Cradle', equals: creatures.length > 0, player: 'P2' } }],
    });
    play(card, cradle());
    play(card, cradle('Lab Bear'));
    // Lab Ruin is sacrificed for its mana. What it could make is still known.
    play(card, {
      ...theirTurn,
      seats: {
        ...board([card]),
        P2: { battlefield: ['Lab Ruin', 'Mountain', 'Forest'], hand: ['Lab Study'] },
      },
      manualMana: ['P2'],
      script: [p2('/^Lab Ruin: add/')],
      expect: [
        { tapped: { card: 'Mountain', equals: true, player: 'P2' } },
        { tapped: { card: 'Forest', equals: false, player: 'P2' } },
      ],
    });
  });
});

describe('instants that count, and a price on blocking', () => {
  it('reap — Reap: as many cards as the opponent has black permanents', () => {
    const spec = (...cards: string[]): Play => ({
      seats: {
        ...board(lands('Forest', 2), ['Reap'], { graveyard: ['Lab Bear', 'Lab Cub', 'Lab Brute'] }),
        P2: { battlefield: ['Lab Shade', 'Lab Shade', 'Lab Cub', 'Swamp'] },
        P3: { battlefield: ['Lab Shade', 'Lab Shade', 'Lab Shade'] },
      },
      script: [p1('/^Cast Reap/', ['P2']), ...cards.map((name) => p1(`/^Target ${name}/`))],
    });
    play('Reap', {
      ...spec('Lab Bear', 'Lab Cub'),
      expect: [
        inZone('P1', 'hand', { has: ['Lab Bear', 'Lab Cub'] }),
        inZone('P1', 'graveyard', { has: ['Lab Brute'] }),
      ],
    });
    refused('Reap', spec('Lab Bear', 'Lab Cub', 'Lab Brute'));
  });

  it('war-cadence — War Cadence: X for each blocker, or no block', () => {
    const card = 'War Cadence';
    const spec = (theirLands: number, blocks: string[], ...x: string[]): Play => ({
      continue: throughCombat,
      end: 'gameOver',
      seats: {
        ...board([card, 'Lab Brute', 'Lab Brute', ...lands('Mountain', 3)]),
        P2: { battlefield: ['Lab Ward', 'Lab Ward', ...lands('Plains', theirLands)] },
      },
      script: [
        ...x.map((name) => p1(name)),
        attack(2),
        ...(blocks.length > 0 ? [p2('Declare blockers', blocks)] : []),
      ],
    });
    const two = '/This turn.*X=2/';
    // Two mana buys one blocker.
    play(card, { ...spec(2, ['Lab Brute#1', '__no_block__'], two), expect: [life('P2', 36)] });
    play(card, { ...spec(4, ['Lab Brute#1', 'Lab Brute#2'], two), expect: [life('P2', 40)] });
    refused(card, spec(2, ['Lab Brute#1', 'Lab Brute#2'], two));
    // With no mana there's no block to declare.
    play(card, { ...spec(0, ['__no_block__', '__no_block__'], two), expect: [life('P2', 32)] });
    play(card, { ...spec(0, ['Lab Brute#1', 'Lab Brute#2']), expect: [life('P2', 40)] });
    // A creature that has to block may stay home when blocking costs mana, but not when X is 0.
    const lured = (x: string, ...blocks: Play['script']): Play => ({
      continue: throughCombat,
      end: 'gameOver',
      seats: {
        ...board([card, 'Lab Lure', ...lands('Mountain', 2)]),
        P2: { battlefield: ['Lab Ward', 'Plains'] },
      },
      script: [p1(x), attack(), ...blocks],
    });
    // With X at 0 the only legal block is made without asking.
    play(card, { ...lured('/This turn.*X=0/'), expect: [life('P2', 40)] });
    const stay = p2('Declare blockers', ['__no_block__']);
    refused(card, lured('/This turn.*X=0/', stay));
    play(card, { ...lured('/This turn.*X=1/', stay), expect: [life('P2', 38)] });
  });

  it('spy-network — Spy Network: a hand, a top card, face-down creatures and your own top four', () => {
    const file = scenarioOf('Spy Network', {
      ...theirTurn,
      seats: {
        ...board(['Island'], ['Spy Network'], {
          libraryTop: ['Lab Bear', 'Lab Cub', 'Lab Brute', 'Lab Drake'],
        }),
        P2: {
          battlefield: lands('Plains', 4),
          hand: ['Lab Lurker', 'Lab Study'],
          libraryTop: ['Lab Fish'],
        },
      },
      script: [
        p2('/^Cast .*face down/'),
        // A sorcery, so the creature has resolved by now.
        p2('/^Cast Lab Study/'),
        p1('/^Cast Spy Network/', ['P2']),
        p1('/^Choose a new top order/'),
        ...['Lab Drake', 'Lab Brute', 'Lab Cub'].map((name) => p1(`/${name}/`)),
      ],
    });
    const { engine } = runScenario(file, file.scenarios[0] as CardScenario);
    const state = engine.getState();
    const top = state.players.find(({ id }) => id === 'P1')?.library.slice(0, 4);
    expect(top?.map(({ name }) => name)).toEqual(['Lab Drake', 'Lab Brute', 'Lab Cub', 'Lab Bear']);
    // P2 controls it and P1 has looked at it. P3 sees a face-down permanent.
    const seen = (seat: string) =>
      JSON.stringify(engine.playerState(seat).battlefield).includes('Lab Lurker');
    expect([seen('P1'), seen('P2'), seen('P3')]).toEqual([true, true, false]);
    expect(engine.view('P1').battlefield.map(({ name }) => name)).toContain(
      'Face-down permanent (Lab Lurker)',
    );
    expect(engine.view('P3').battlefield.map(({ name }) => name)).toContain('Face-down permanent');
  });
});
