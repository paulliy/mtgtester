/**
 * Instants whose sentences refer to each other, and the costs, shields and turn-long rules they use.
 *
 * - 118.8, 601.2b: additional costs, and choosing between two of them, as the spell is announced.
 * - 611.2c: a set of permanents that gains an ability is fixed; one a rule is about is not.
 * - 702.11d: "hexproof from [quality]". 702.27a: buyback. 702.96b: overload.
 * - 701.30: clash. 701.61a: forage. 701.68a: blight.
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
    readFileSync(new URL('./fixtures/instant-blocks-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'As an additional cost to cast this spell, return a blimp you control to its owner\u2019s hand.\nDraw a card.',
      'Buyback\u2014Sacrifice a land.\nDraw a card.',
      'As an additional cost to cast this spell, forage or discard a card.\nDraw a card.',
      'Counter target spell. If that spell targets a creature you control, instead counter that spell, scry 2, then draw a card.',
      'Until end of turn, whenever a player taps a Desert for mana, that player adds an additional {R}.',
      'Counter that spell instead if its controller has three or more poison counters.',
    ])
      expect(
        interpretCard(
          oracle({ name: 'Near Miss', typeLine: 'Instant', manaCost: '{2}{U}', oracleText: text }),
        ).modeled,
        text,
      ).toBe(false);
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
  creature('Lab Brute', '{2}', '4'),
  { ...creature('Lab Runner', '{1}', '3'), oracleText: 'Haste' },
  { ...creature('Lab Druid', '{1}', '1'), oracleText: '{T}: Add {C}.' },
  { ...creature('Lab Chief', '{2}', '3'), typeLine: 'Legendary Creature \u2014 Bear' },
  { ...creature('Lab Titan', '{6}', '6') },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Banner', 'Enchantment', '{1}', 'Creatures you control have trample.'),
  spell('Lab Ration', 'Artifact \u2014 Food', '{1}'),
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Sip', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Blue Sip', 'Instant', '{U}', 'You gain 3 life.'),
  spell('Lab Red Study', 'Sorcery', '{R}', 'You gain 3 life.'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Raze', 'Sorcery', '{B}', 'Destroy target creature.'),
  spell('Lab Drain', 'Instant', '{B}', 'Target player loses 5 life.'),
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to any target.'),
  spell('Lab Zap', 'Instant', '{1}', 'Lab Zap deals 1 damage to any target.'),
  spell('Lab Fog', 'Instant', '{1}', 'Target creature gets +1/+1 until end of turn.'),
  spell('Lab Negation', 'Instant', '{U}', 'Counter target spell.'),
  spell('Lab Refusal', 'Instant', '{R}', 'Counter target spell.'),
  spell('Lab Venom', 'Sorcery', '{1}', 'Each player gets three poison counters.'),
  spell('Lab Gift', 'Sorcery', '{1}', 'Target player draws two cards.'),
  spell(
    'Lab Echo',
    'Instant',
    '{U}',
    'Copy target instant or sorcery spell you control. You may choose new targets for the copy.',
  ),
  spell(
    'Lab Spear',
    'Artifact',
    '{1}',
    '{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.',
  ),
  spell('Lab Sage', 'Artifact', '{1}', '{T}: Draw a card.'),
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
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step|matches 0 of/);

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const counters = (card: string, counter: string, equals: number) => ({
  counters: { card, counter, equals },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];

/** Each of these creatures attacks P2. */
const attack = (count: number) => p1('Declare attackers', many('P2', count));
const aim = (...targets: string[]) => targets.map((target) => p1(`/^Target ${target}/`));
const enough = p1('/^Choose no more targets/');
/** P1 answers a spell cast on P2's own turn. */
const answered = (
  card: string,
  mine: { battlefield: unknown[]; hand?: string[]; graveyard?: string[] },
  theirs: { battlefield: unknown[]; hand: string[] },
) => ({
  ...theirTurn,
  seats: {
    P1: { ...mine, hand: [card, ...(mine.hand ?? [])] },
    P2: theirs,
  } as Play['seats'],
});
const study = p2('/^Cast Lab Study/');
const islands = (count: number) => many('Island', count);
const studying = { battlefield: ['Swamp'], hand: ['Lab Study'] };

describe('what a spell costs besides mana', () => {
  it('returns-as-a-cost — Familiar’s Ruse and Deprive: a creature or a land goes back to hand', () => {
    const ruse = "Familiar's Ruse";
    play(ruse, {
      ...answered(ruse, { battlefield: ['Lab Bear', ...islands(2)] }, studying),
      script: [study, p1(`/^Cast ${ruse}/`, ['Lab Study'])],
      expect: [
        life('P2', 40),
        inZone('P1', 'hand', { has: ['Lab Bear'] }),
        inZone('P2', 'graveyard', { has: ['Lab Study'] }),
      ],
    });
    refused(ruse, {
      ...answered(ruse, { battlefield: ['Lab Trinket', ...islands(2)] }, studying),
      script: [study, p1(`/^Cast ${ruse}/`, ['Lab Study'])],
      expect: [],
    });
    // A land tapped for this very spell is a land you can return.
    play('Deprive', {
      ...answered('Deprive', { battlefield: islands(2) }, studying),
      script: [study, p1('/^Cast Deprive/', ['Lab Study']), p1('/^Return Island to hand/')],
      expect: [life('P2', 40), inZone('P1', 'hand', { has: ['Island'] })],
    });
  });

  it('forbid-buyback — Forbid: two discarded cards bring it back, and are optional', () => {
    const two = ['Lab Bear', 'Lab Brute'];
    play('Forbid', {
      ...answered('Forbid', { battlefield: islands(3), hand: two }, studying),
      script: [study, p1('/^Cast Forbid.*buyback/i', ['Lab Study']), p1('/^Discard Lab Bear/')],
      expect: [
        life('P2', 40),
        inZone('P1', 'hand', { has: ['Forbid'], lacks: two }),
        inZone('P1', 'graveyard', { has: two, lacks: ['Forbid'] }),
      ],
    });
    play('Forbid', {
      ...answered('Forbid', { battlefield: islands(3), hand: two }, studying),
      script: [study, p1('/^Cast Forbid(?!.*buyback)/i', ['Lab Study'])],
      expect: [life('P2', 40), inZone('P1', 'hand', { has: two, lacks: ['Forbid'] })],
    });
    // The spell itself isn't one of the two cards.
    refused('Forbid', {
      ...answered('Forbid', { battlefield: islands(3), hand: ['Lab Bear'] }, studying),
      script: [study, p1('/^Cast Forbid.*buyback/i', ['Lab Study'])],
      expect: [],
    });
  });

  it('feed-the-cycle-forages — Feed the Cycle: three cards, a Food, or {B}', () => {
    const feed = 'Feed the Cycle';
    const seats = (field: string[], graveyard: string[] = []) => ({
      ...board([...field, 'Swamp', 'Swamp'], [feed], { graveyard }),
      P2: { battlefield: ['Lab Brute'] },
    });
    const dies = inZone('P2', 'graveyard', { has: ['Lab Brute'] });
    play(feed, {
      seats: seats([], many('Lab Trinket', 3)),
      script: [
        p1('/^Cast Feed the Cycle.*exile three/', ['Lab Brute']),
        p1('/^Exile Lab Trinket/'),
        p1('/^Exile Lab Trinket/'),
      ],
      expect: [dies, inZone('P1', 'exile', { has: many('Lab Trinket', 3) })],
    });
    play(feed, {
      seats: seats(['Lab Ration']),
      script: [p1('/^Cast Feed the Cycle.*sacrifice a Food/', ['Lab Brute'])],
      expect: [dies, inZone('P1', 'graveyard', { has: ['Lab Ration'] })],
    });
    play(feed, {
      seats: seats(['Swamp']),
      script: [p1('/^Cast Feed the Cycle.*pay \\{B\\}/', ['Lab Brute'])],
      expect: [dies],
    });
    refused(feed, {
      seats: seats([], many('Lab Trinket', 2)),
      script: [p1('/^Cast Feed the Cycle/', ['Lab Brute'])],
      expect: [],
    });
  });

  it('blight-or-pay — Wild Unraveling and Bogslither’s Embrace: counters on your creature, or mana', () => {
    const wild = 'Wild Unraveling';
    play(wild, {
      ...answered(wild, { battlefield: ['Lab Brute', ...islands(2)] }, studying),
      script: [study, p1('/^Cast Wild Unraveling.*blight 2/', ['Lab Study'])],
      expect: [life('P2', 40), counters('Lab Brute', '-1/-1', 2)],
    });
    // The creature may die of it; the cost was still paid.
    play(wild, {
      ...answered(wild, { battlefield: ['Lab Bear', ...islands(2)] }, studying),
      script: [study, p1('/^Cast Wild Unraveling.*blight 2/', ['Lab Study'])],
      expect: [life('P2', 40), inZone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
    play(wild, {
      ...answered(wild, { battlefield: ['Lab Brute', ...islands(3)] }, studying),
      script: [study, p1('/^Cast Wild Unraveling.*pay \\{1\\}/', ['Lab Study'])],
      expect: [life('P2', 40), counters('Lab Brute', '-1/-1', 0)],
    });
    refused(wild, {
      ...answered(wild, { battlefield: islands(2) }, studying),
      script: [study, p1('/^Cast Wild Unraveling/', ['Lab Study'])],
      expect: [],
    });
    const embrace = "Bogslither's Embrace";
    play(embrace, {
      seats: {
        ...board(['Lab Brute', 'Swamp', 'Swamp'], [embrace]),
        P2: { battlefield: ['Lab Titan'] },
      },
      script: [p1(`/^Cast ${embrace}.*blight 1/`, ['Lab Titan'])],
      expect: [inZone('P2', 'exile', { has: ['Lab Titan'] }), counters('Lab Brute', '-1/-1', 1)],
    });
  });

  it('colored-discounts — Ertai’s Scorn and Even the Score: less blue mana after a busy opponent’s turn', () => {
    const scorn = "Ertai's Scorn";
    const two = { battlefield: many('Swamp', 2), hand: ['Lab Sip', 'Lab Study'] };
    play(scorn, {
      ...answered(scorn, { battlefield: islands(2) }, two),
      script: [p2('/^Cast Lab Sip/'), study, p1(`/^Cast ${scorn}/`, ['Lab Study'])],
      expect: [life('P2', 43)],
    });
    refused(scorn, {
      ...answered(scorn, { battlefield: islands(2) }, studying),
      script: [study, p1(`/^Cast ${scorn}/`, ['Lab Study'])],
      expect: [],
    });
    const score = 'Even the Score';
    // The draw step's card and three more are four; X is 2 with two lands.
    const sages = (count: number) => ({
      ...theirTurn,
      seats: {
        P1: { battlefield: islands(2), hand: [score] },
        P2: { battlefield: many('Lab Sage', count) },
      } as Play['seats'],
    });
    const draws = (count: number) => Array.from({ length: count }, () => p2('/^Lab Sage: /'));
    play(score, {
      ...sages(4),
      script: [...draws(4), p1('/^Cast Even the Score.*X ?= ?2/')],
      expect: [{ event: { type: 'draw', payload: 'P1', count: 2 } }],
    });
    refused(score, {
      ...sages(3),
      script: [...draws(3), p1('/^Cast Even the Score/')],
      expect: [],
    });
  });
});

describe('rules that last a turn', () => {
  it('tides — High Tide and Bubbling Muck: each player’s Islands or Swamps make one more', () => {
    play('High Tide', {
      seats: board(['Island', 'Island', 'Forest'], ['High Tide', 'Lab Brute']),
      script: [p1('/^Cast High Tide/'), p1('/^Cast Lab Brute/')],
      // One Island paid for High Tide; the other makes {U}{U}.
      expect: [onField('Lab Brute'), { tapped: { card: 'Forest', equals: false } }],
    });
    // Every player: P2 pays {2} with one Island.
    play('High Tide', {
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Island'], hand: ['High Tide'] },
        P2: { battlefield: ['Island'], hand: ['Lab Brute', 'Lab Study'] },
      },
      script: [study, p1('/^Cast High Tide/')],
      expect: [life('P2', 43)],
    });
    play('Bubbling Muck', {
      seats: board(['Swamp', 'Swamp'], ['Bubbling Muck', 'Lab Brute']),
      script: [p1('/^Cast Bubbling Muck/'), p1('/^Cast Lab Brute/')],
      expect: [onField('Lab Brute')],
    });
    // Only that land type.
    refused('Bubbling Muck', {
      seats: board(['Swamp', 'Island'], ['Bubbling Muck', 'Lab Brute']),
      script: [p1('/^Cast Bubbling Muck/'), p1('/^Cast Lab Brute/')],
      expect: [],
    });
  });

  it('veil-of-summer — Veil of Summer: a card after a blue or black spell, and nothing blue or black gets through', () => {
    const veil = 'Veil of Summer';
    const cast = p1('/^Cast Veil of Summer/');
    const mine = board(['Lab Bear', 'Forest', 'Forest'], [veil, 'Lab Study']);
    // P2's Negation can't counter the Study, and P1 drew for it being cast.
    play(veil, {
      seats: { ...mine, P2: { battlefield: ['Island'], hand: ['Lab Negation'] } },
      script: [p1('/^Cast Lab Study/'), p2('/^Cast Lab Negation/', ['Lab Study']), cast],
      expect: [life('P1', 43), { event: { type: 'draw', payload: 'P1', count: 1 } }],
    });
    // No blue or black spell, no card.
    play(veil, {
      seats: mine,
      script: [cast],
      expect: [{ event: { type: 'draw', payload: 'P1', count: 0 } }],
    });
    // A black spell already aimed at P1 or a creature has no legal target left.
    for (const [spellName, target] of [
      ['Lab Ruin', 'Lab Bear'],
      ['Lab Drain', 'P1'],
    ] as const)
      play(veil, {
        ...theirTurn,
        seats: { ...mine, P2: { battlefield: ['Swamp'], hand: [spellName] } },
        script: [p2(`/^Cast ${spellName}/`, [target]), cast],
        expect: [life('P1', 40), onField('Lab Bear')],
      });
    // A red one still hits.
    play(veil, {
      ...theirTurn,
      seats: { ...mine, P2: { battlefield: ['Mountain'], hand: ['Lab Bolt'] } },
      script: [p2('/^Cast Lab Bolt/', ['P1']), cast],
      expect: [life('P1', 37)],
    });
    // Losing hexproof loses "hexproof from black" too (CR 702.11).
    const spear = p2('/Lab Spear/');
    const ruin = p2('/^Cast Lab Ruin/', ['Lab Bear']);
    const armed = {
      ...mine,
      P2: { battlefield: ['Lab Spear', 'Swamp', 'Swamp'], hand: ['Lab Ruin'] },
    };
    play(veil, {
      seats: armed,
      script: [cast, p1('/^Cast Lab Study/'), spear, ruin],
      expect: [inZone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
    refused(veil, { seats: armed, script: [cast, p1('/^Cast Lab Study/'), ruin] });
  });

  it('autumns-veil — Autumn’s Veil: only blue and black spells are stopped, whoever casts them', () => {
    const veil = "Autumn's Veil";
    const cast = p1(`/^Cast ${veil}/`);
    const mine = board(['Lab Bear', 'Forest', 'Forest'], [veil, 'Lab Study']);
    const counterWith = (name: string, land: string) => ({
      seats: { ...mine, P2: { battlefield: [land], hand: [name] } },
      script: [p1('/^Cast Lab Study/'), p2(`/^Cast ${name}/`, ['Lab Study']), cast],
    });
    play(veil, { ...counterWith('Lab Negation', 'Island'), expect: [life('P1', 43)] });
    play(veil, { ...counterWith('Lab Refusal', 'Mountain'), expect: [life('P1', 40)] });
    play(veil, {
      ...theirTurn,
      seats: { ...mine, P2: { battlefield: ['Swamp'], hand: ['Lab Ruin'] } },
      script: [p2('/^Cast Lab Ruin/', ['Lab Bear']), cast],
      expect: [onField('Lab Bear')],
    });
    // It says nothing about you.
    play(veil, {
      ...theirTurn,
      seats: { ...mine, P2: { battlefield: ['Swamp'], hand: ['Lab Drain'] } },
      script: [p2('/^Cast Lab Drain/', ['P1']), cast],
      expect: [life('P1', 35)],
    });
    // Your own black spell can't target your creature either.
    refused(veil, {
      seats: board(['Lab Bear', 'Forest', 'Swamp'], [veil, 'Lab Raze']),
      script: [cast, p1('/^Cast Lab Raze/', ['Lab Bear'])],
      expect: [],
    });
  });

  it('salvation-and-fortitude — Surge of Salvation and Flare of Fortitude: hexproof, and damage or life held still', () => {
    const surge = 'Surge of Salvation';
    play(surge, {
      ...theirTurn,
      seats: {
        ...board(['Lab Bear', 'Plains'], [surge]),
        P2: { battlefield: ['Mountain'], hand: ['Lab Bolt'] },
      },
      script: [p2('/^Cast Lab Bolt/', ['P1']), p1(`/^Cast ${surge}/`)],
      expect: [life('P1', 40), onField('Lab Bear')],
    });
    const flare = 'Flare of Fortitude';
    play(flare, {
      seats: board(['Lab Bear', ...many('Plains', 5)], [flare, 'Lab Study']),
      script: [p1(`/^Cast ${flare}/`), p1('/^Cast Lab Study/')],
      expect: [
        life('P1', 40),
        { keywords: { card: 'Lab Bear', has: ['hexproof', 'indestructible'] } },
      ],
    });
  });
});

describe('countering', () => {
  it('counterflux-overload — Counterflux: one spell you don’t control, or each of them', () => {
    const flux = 'Counterflux';
    const lands = ['Island', 'Island', 'Mountain', 'Mountain'];
    const two = { battlefield: many('Swamp', 2), hand: ['Lab Sip', 'Lab Study'] };
    play(flux, {
      ...answered(flux, { battlefield: lands }, two),
      script: [study, p2('/^Cast Lab Sip/'), p1('/^Cast Counterflux.*[Oo]verload/')],
      expect: [life('P2', 40)],
    });
    play(flux, {
      ...answered(flux, { battlefield: lands }, two),
      script: [
        study,
        p2('/^Cast Lab Sip/'),
        p1('/^Cast Counterflux(?!.*[Oo]verload)/', ['Lab Study']),
      ],
      expect: [life('P2', 43)],
    });
    refused(flux, {
      seats: board([...lands, 'Island'], [flux, 'Lab Study']),
      script: [p1('/^Cast Lab Study/'), p1('/^Cast Counterflux(?!.*[Oo]verload)/', ['Lab Study'])],
      expect: [],
    });
  });

  it('crumple-to-the-bottom — Spell Crumple: both spells go under their owners’ libraries', () => {
    const crumple = 'Spell Crumple';
    play(crumple, {
      ...answered(crumple, { battlefield: islands(3) }, studying),
      script: [study, p1('/^Cast Spell Crumple/', ['Lab Study'])],
      expect: [
        life('P2', 40),
        inZone('P1', 'library', { has: [crumple] }),
        inZone('P2', 'library', { has: ['Lab Study'] }),
      ],
    });
  });

  it('banes-contingency — Bane’s Contingency: a scry and a card only when your commander was the target', () => {
    const bane = "Bane's Contingency";
    const aimed = (target: string) => ({
      ...answered(
        bane,
        { battlefield: ['Lab Chief', 'Lab Bear', ...islands(3)] },
        { battlefield: ['Swamp'], hand: ['Lab Ruin'] },
      ),
      commanders: { P1: ['Lab Chief'] },
      script: [p2('/^Cast Lab Ruin/', [target]), p1(`/^Cast ${bane}/`, ['Lab Ruin'])],
    });
    play(bane, {
      ...aimed('Lab Chief'),
      script: [
        ...aimed('Lab Chief').script,
        p1('/on top/'),
        p1('/on top/'),
        p1('/^Keep the current top order/'),
      ],
      expect: [onField('Lab Chief'), { event: { type: 'draw', payload: 'P1', count: 1 } }],
    });
    play(bane, {
      ...aimed('Lab Bear'),
      expect: [onField('Lab Bear'), { event: { type: 'draw', payload: 'P1', count: 0 } }],
    });
  });

  it('bring-the-ending — Bring the Ending: a poisoned player can’t pay for the spell', () => {
    const ending = 'Bring the Ending';
    const lands = many('Swamp', 4);
    play(ending, {
      ...answered(ending, { battlefield: islands(2) }, { battlefield: lands, hand: ['Lab Study'] }),
      script: [study, p1(`/^Cast ${ending}/`, ['Lab Study']), p2('/[Pp]ay/')],
      expect: [life('P2', 43)],
    });
    play(ending, {
      ...answered(
        ending,
        { battlefield: islands(2) },
        { battlefield: lands, hand: ['Lab Venom', 'Lab Study'] },
      ),
      script: [p2('/^Cast Lab Venom/'), study, p1(`/^Cast ${ending}/`, ['Lab Study'])],
      expect: [life('P2', 40), { poison: { player: 'P2', equals: 3 } }],
    });
  });

  it('power-sink — Power Sink: whoever doesn’t pay is left with tapped lands', () => {
    const sink = 'Power Sink';
    const against = (lands: number) =>
      answered(
        sink,
        { battlefield: [...islands(3), 'Forest'] },
        {
          battlefield: [...many('Swamp', lands - 1), 'Mountain', 'Lab Druid'],
          hand: ['Lab Study'],
        },
      );
    const cast = p1('/^Cast Power Sink.*X ?= ?2/', ['Lab Study']);
    play(sink, {
      ...against(3),
      script: [study, cast, p2("/[Dd]on't|[Dd]ecline|counter/")],
      expect: [
        life('P2', 40),
        { tapped: { card: 'Mountain', equals: true, player: 'P2' } },
        { tapped: { card: 'Lab Druid', equals: false, player: 'P2' } },
        { tapped: { card: 'Forest', equals: false, player: 'P1' } },
      ],
    });
    play(sink, {
      ...against(4),
      script: [study, cast, p2('/^[Pp]ay/')],
      expect: [life('P2', 43)],
    });
  });
});

describe('instructions that lean on each other', () => {
  it('dinas-guidance — Dina’s Guidance: the creature card goes to hand or graveyard', () => {
    const dina = "Dina's Guidance";
    for (const zone of ['hand', 'graveyard'] as const)
      play(dina, {
        seats: board(['Swamp', 'Forest', 'Forest'], [dina], { libraryTop: ['Lab Brute'] }),
        script: [p1(`/^Cast ${dina}/`), p1('/Lab Brute/'), p1(`/into your ${zone}/`)],
        expect: [inZone('P1', zone, { has: ['Lab Brute'] })],
      });
  });

  it('turn-the-earth — Turn the Earth: cards of several players go home, and nobody else shuffles', () => {
    const turn = 'Turn the Earth';
    play(turn, {
      seats: {
        ...board(['Forest'], [turn], { graveyard: ['Lab Bear'] }),
        P2: { graveyard: ['Lab Brute', 'Lab Trinket'] },
      },
      script: [p1('/^Cast Turn the Earth/'), ...aim('Lab Brute', 'Lab Trinket'), enough],
      expect: [
        life('P1', 42),
        inZone('P1', 'graveyard', { has: ['Lab Bear', turn] }),
        inZone('P2', 'library', { has: ['Lab Brute', 'Lab Trinket'] }),
        { event: { type: 'shuffle', count: 1 } },
      ],
    });
  });

  it('needle-drop — Needle Drop: only what was dealt damage this turn, player or creature', () => {
    const drop = 'Needle Drop';
    const seats = {
      ...board(['Mountain', 'Mountain'], [drop, 'Lab Zap']),
      P2: { battlefield: ['Lab Brute', 'Lab Bear'] },
    };
    play(drop, {
      seats,
      script: [p1('/^Cast Lab Zap/', ['P2']), p1('/^Cast Needle Drop/', ['P2'])],
      expect: [life('P2', 38), { event: { type: 'draw', payload: 'P1', count: 1 } }],
    });
    play(drop, {
      seats,
      script: [p1('/^Cast Lab Zap/', ['Lab Bear']), p1('/^Cast Needle Drop/', ['Lab Bear'])],
      expect: [inZone('P2', 'graveyard', { has: ['Lab Bear'] })],
    });
    refused(drop, {
      seats,
      script: [p1('/^Cast Lab Zap/', ['P2']), p1('/^Cast Needle Drop/', ['Lab Brute'])],
      expect: [],
    });
  });

  it('groundswell — Groundswell: +2/+2, or +4/+4 instead after a land', () => {
    const swell = 'Groundswell';
    play(swell, {
      seats: board(['Lab Bear', 'Forest'], [swell]),
      script: [p1('/^Cast Groundswell/', ['Lab Bear'])],
      expect: [stats('Lab Bear', 4, 4)],
    });
    play(swell, {
      seats: board(['Lab Bear', 'Forest'], [swell, 'Forest']),
      script: [p1('/^Play Forest/'), p1('/^Cast Groundswell/', ['Lab Bear'])],
      expect: [stats('Lab Bear', 6, 6)],
    });
  });

  it('bandage — Bandage: the next 1 damage to a player or a creature', () => {
    const seats = {
      ...board(['Lab Bear', 'Plains', 'Mountain'], ['Bandage']),
      P2: { battlefield: ['Mountain'], hand: ['Lab Bolt'] },
    };
    play('Bandage', {
      ...theirTurn,
      seats,
      script: [p2('/^Cast Lab Bolt/', ['P1']), p1('/^Cast Bandage/', ['P1'])],
      expect: [life('P1', 38), { event: { type: 'draw', payload: 'P1', count: 1 } }],
    });
    play('Bandage', {
      ...theirTurn,
      seats: { ...seats, P2: { battlefield: ['Mountain'], hand: ['Lab Zap'] } },
      script: [p2('/^Cast Lab Zap/', ['P1']), p1('/^Cast Bandage/', ['Lab Bear'])],
      expect: [life('P1', 39)],
    });
  });

  it('afterlife-insurance — Afterlife Insurance: a creature that dies this turn leaves a flying Spirit', () => {
    const insurance = 'Afterlife Insurance';
    play(insurance, {
      seats: board(['Lab Bear', ...many('Swamp', 3)], [insurance, 'Lab Raze']),
      script: [p1(`/^Cast ${insurance}/`), p1('/^Cast Lab Raze/', ['Lab Bear'])],
      expect: [stats('Spirit', 1, 1), { keywords: { card: 'Spirit', has: ['flying'] } }],
    });
  });

  it('terrifying-presence — Terrifying Presence: only the target deals combat damage', () => {
    const presence = 'Terrifying Presence';
    const cast = (target: string) => ({
      seats: board(['Lab Bear', 'Lab Brute', 'Forest', 'Forest'], [presence]),
      script: [p1('/^Cast Terrifying Presence/', [target]), attack(2)],
      ...throughCombat,
    });
    play(presence, { ...cast('Lab Bear'), expect: [life('P2', 38)] });
    play(presence, { ...cast('Lab Brute'), expect: [life('P2', 36)] });
  });

  it('baleful-mastery — Baleful Mastery: an opponent draws only for the cheaper cost', () => {
    const mastery = 'Baleful Mastery';
    const seats = {
      ...board(many('Swamp', 4), [mastery]),
      P2: { battlefield: ['Lab Titan'] },
    };
    for (const [script, count] of [
      [[p1('/^Cast Baleful Mastery.*\\{1\\}\\{B\\}/', ['Lab Titan']), p1('/^P2 to draw/')], 1],
      [[p1('/^Cast Baleful Mastery(?!.*\\{1\\}\\{B\\})/', ['Lab Titan'])], 0],
    ] as const)
      play(mastery, {
        seats,
        script: [...script],
        expect: [
          inZone('P2', 'exile', { has: ['Lab Titan'] }),
          { event: { type: 'draw', payload: 'P2', count } },
        ],
      });
  });

  it('vision-of-love — Vision of Love: an artifact or a card for two cards, or nothing', () => {
    const vision = 'Vision of Love';
    const seats = board(['Lab Trinket', 'Mountain', 'Mountain'], [vision, 'Lab Bear']);
    const cast = p1('/^Cast Vision of Love/');
    const drew = (count: number) => ({ event: { type: 'draw', payload: 'P1', count } });
    play(vision, {
      seats,
      script: [cast, p1('/Sacrifice an artifact/')],
      expect: [drew(2), inZone('P1', 'graveyard', { has: ['Lab Trinket'], lacks: ['Lab Bear'] })],
    });
    play(vision, {
      seats,
      script: [cast, p1('/Discard a card/')],
      expect: [drew(2), inZone('P1', 'graveyard', { has: ['Lab Bear'], lacks: ['Lab Trinket'] })],
    });
    play(vision, { seats, script: [cast, p1("/Don't draw/")], expect: [drew(0)] });
  });

  it('return-to-dust — Return to Dust: a second target only during your own main phase', () => {
    const dust = 'Return to Dust';
    const theirs = { battlefield: ['Lab Trinket', 'Lab Banner', 'Swamp'], hand: ['Lab Study'] };
    play(dust, {
      seats: { ...board(many('Plains', 4), [dust]), P2: theirs },
      script: [p1('/^Cast Return to Dust/', ['Lab Trinket']), ...aim('Lab Banner')],
      expect: [inZone('P2', 'exile', { has: ['Lab Trinket', 'Lab Banner'] })],
    });
    play(dust, {
      ...theirTurn,
      seats: { ...board(many('Plains', 4), [dust]), P2: theirs },
      script: [study, p1('/^Cast Return to Dust/', ['Lab Trinket'])],
      expect: [
        inZone('P2', 'exile', { has: ['Lab Trinket'] }),
        inZone('P2', 'battlefield', { has: ['Lab Banner'] }),
      ],
    });
    refused(dust, {
      ...theirTurn,
      seats: { ...board(many('Plains', 4), [dust]), P2: theirs },
      script: [study, p1('/^Cast Return to Dust/', ['Lab Trinket']), ...aim('Lab Banner')],
      expect: [],
    });
    // A copy wasn't cast, so it exiles only its first target (CR 707.10).
    play(dust, {
      seats: {
        ...board([...many('Plains', 4), 'Island'], [dust, 'Lab Echo']),
        P2: { battlefield: ['Lab Trinket', 'Lab Banner', 'Lab Ration', 'Lab Sage'] },
      },
      script: [
        p1('/^Cast Return to Dust/', ['Lab Trinket']),
        ...aim('Lab Banner'),
        p1('/^Cast Lab Echo/', [dust]),
        p1('/Lab Ration/'),
        p1('/Lab Sage/'),
      ],
      expect: [
        inZone('P2', 'exile', { has: ['Lab Trinket', 'Lab Banner', 'Lab Ration'] }),
        inZone('P2', 'battlefield', { has: ['Lab Sage'] }),
      ],
    });
  });

  it('whirlpool-whelm — Whirlpool Whelm: hand on a loss, and the library only if you win and want it', () => {
    const whelm = 'Whirlpool Whelm';
    const seats = (mine: string, theirs: string) => ({
      ...board(['Island', 'Island'], [whelm], { libraryTop: [mine] }),
      P2: { battlefield: ['Lab Brute'], libraryTop: [theirs] },
    });
    const cast = [
      p1('/^Cast Whirlpool Whelm/', ['Lab Brute']),
      p1('/^P2 to clash/'),
      p1('/^Keep /'),
      p2('/^Keep /'),
    ];
    play(whelm, {
      seats: seats('Lab Titan', 'Lab Bear'),
      script: [...cast, p1("/on top of its owner's library/")],
      expect: [inZone('P2', 'library', { has: ['Lab Brute'] })],
    });
    play(whelm, {
      seats: seats('Lab Titan', 'Lab Bear'),
      script: [...cast, p1("/to its owner's hand/")],
      expect: [inZone('P2', 'hand', { has: ['Lab Brute'] })],
    });
    play(whelm, {
      seats: seats('Lab Bear', 'Lab Titan'),
      script: cast,
      expect: [inZone('P2', 'hand', { has: ['Lab Brute'] })],
    });
  });

  it('run-for-your-life — Run for Your Life: only creatures with haste can block', () => {
    const run = 'Run for Your Life';
    const seats = (blocker: string) => ({
      ...board(['Lab Bear', 'Lab Brute', 'Island', 'Mountain'], [run]),
      P2: { battlefield: [blocker] },
    });
    const script = [p1('/^Cast Run for Your Life/'), ...aim('Lab Bear', 'Lab Brute'), attack(2)];
    play(run, {
      seats: seats('Lab Titan'),
      script,
      ...throughCombat,
      expect: [life('P2', 34), { keywords: { card: 'Lab Bear', has: ['haste'] } }],
    });
    play(run, {
      seats: seats('Lab Runner'),
      script: [...script, p2('/^Declare blockers/', ['Lab Bear'])],
      ...throughCombat,
      expect: [life('P2', 36)],
    });
  });

  it('contagion — Contagion: two -2/-1 counters on one creature or shared by two', () => {
    const seats = {
      ...board([], ['Contagion', 'Lab Ruin']),
      P2: { battlefield: ['Lab Brute', 'Lab Titan'] },
    };
    play('Contagion', {
      seats,
      script: [p1('/^Cast Contagion/'), ...aim('Lab Brute', 'Lab Titan')],
      expect: [
        life('P1', 39),
        stats('Lab Brute', 2, 3),
        stats('Lab Titan', 4, 5),
        inZone('P1', 'exile', { has: ['Lab Ruin'] }),
      ],
    });
    play('Contagion', {
      seats,
      script: [p1('/^Cast Contagion/'), ...aim('Lab Brute'), enough],
      expect: [stats('Lab Brute', 0, 2), stats('Lab Titan', 6, 6)],
    });
  });
});
