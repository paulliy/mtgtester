/**
 * Batch 44 readings:
 * - "if an opponent / a player / you lost N or more life this turn" (Sygg, River Cutthroat,
 *   Knight of the Ebon Legion): one player's losses this turn summed, damage included (CR 119.3,
 *   120.3). `lifeLostThisTurn` now records amounts, not a flag.
 * - "if you created a token this turn" as an intervening-if (Bennie Bracks, Zoologist).
 * - "Populate." as a sentence (Wake the Reflections, Wayfaring Temple): copy a creature token
 *   you control (CR 701.36).
 * - "[You may] discard a card. If you do, <effect>." (Pia, Aether Ascetic, Formidable Speaker):
 *   the effect happens only if a card was discarded; "… draw two cards" is the rummage op.
 * - Creature-type target nouns: "target Wolf or Werewolf you control" (Howling Moon), "target
 *   Goblin or Orc you control" (Goblin-town), "target Halfling or Treefolk" (Treebeard).
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch44-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Enchantment', types = ['Enchantment']) =>
  interpretCard({
    ...pinned('Howling Moon'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    subtypes: [],
    manaCost: '{U}',
  } as OracleCard);

const bolt = {
  name: 'Scenario Bolt',
  typeLine: 'Instant',
  manaCost: '{R}',
  oracleText: 'Scenario Bolt deals 3 damage to any target.',
};
const shock = {
  name: 'Scenario Shock',
  typeLine: 'Instant',
  manaCost: '{R}',
  oracleText: 'Scenario Shock deals 2 damage to any target.',
};
const squire = {
  name: 'Scenario Squire',
  typeLine: 'Sorcery',
  manaCost: '{W}',
  oracleText: 'Create a 1/1 white Soldier creature token.',
};
const study = {
  name: 'Scenario Study',
  typeLine: 'Sorcery',
  manaCost: '{U}',
  oracleText: 'Draw a card.',
};
const wolf = {
  name: 'Scenario Wolf',
  typeLine: 'Creature — Wolf',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};
const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};
const glyph = { name: 'Scenario Glyph', typeLine: 'Enchantment', manaCost: '{W}' };
const ogre = {
  name: 'Scenario Ogre',
  typeLine: 'Creature — Ogre',
  manaCost: '{4}',
  power: '4',
  toughness: '4',
};

/** Run one inline scenario for `card` through the production engine; return its failures. */
function play(
  card: string,
  scenario: { seats: unknown; script: unknown[]; expect: unknown[]; continue?: unknown },
  supportCards: unknown[],
): string[] {
  const entry = {
    id: 'inline',
    title: `${card}: inline`,
    clauses: [1],
    instructions: ['inline'],
    expectedOutcome: 'inline',
    ...scenario,
  };
  const file = parseCardScenarioFile(
    { schemaVersion: 1, card, supportCards, scenarios: [entry] },
    'batch44.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

const toEnd = { throughCombat: true, toPostcombatMain: true, toEndStep: true };

describe('batch 44', () => {
  it('batch44-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('sygg-river-cutthroat-three-life — an opponent who lost 3 life lets Sygg draw', () => {
    expect(
      play(
        'Sygg, River Cutthroat',
        {
          seats: {
            P1: {
              battlefield: ['Sygg, River Cutthroat', 'Mountain'],
              hand: ['Scenario Bolt'],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Bolt/', targets: ['P2'] },
            { player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] },
            { player: 'P1', choose: 'Yes' },
          ],
          continue: toEnd,
          expect: [
            { life: { player: 'P2', equals: 37 } },
            { zone: { player: 'P1', zone: 'hand', has: ['Scenario Ogre'] } },
          ],
        },
        [bolt, ogre],
      ),
    ).toEqual([]);
  });

  it('sygg-river-cutthroat-split-loss — 2 life from one opponent and 2 from another is not enough', () => {
    expect(() =>
      play(
        'Sygg, River Cutthroat',
        {
          seats: {
            P1: {
              battlefield: ['Sygg, River Cutthroat', 'Mountain', 'Mountain'],
              hand: ['Scenario Shock', 'Scenario Shock'],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Shock/', targets: ['P2'] },
            { player: 'P1', choose: '/^Cast Scenario Shock/', targets: ['P3'] },
            { player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] },
            { player: 'P1', choose: 'Yes' },
          ],
          continue: toEnd,
          expect: [],
        },
        [shock, ogre],
      ),
    ).toThrow(/unused step/);
  });

  it('sygg-river-cutthroat-summed-loss — two 2-damage spells to one opponent add up to 4', () => {
    expect(
      play(
        'Sygg, River Cutthroat',
        {
          seats: {
            P1: {
              battlefield: ['Sygg, River Cutthroat', 'Mountain', 'Mountain'],
              hand: ['Scenario Shock', 'Scenario Shock'],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Shock/', targets: ['P2'] },
            { player: 'P1', choose: '/^Cast Scenario Shock/', targets: ['P2'] },
            { player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] },
            { player: 'P1', choose: 'Yes' },
          ],
          continue: toEnd,
          expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Ogre'] } }],
        },
        [shock, ogre],
      ),
    ).toEqual([]);
  });

  it('bennie-bracks-token-made — a token created this turn draws a card at the end step', () => {
    expect(
      play(
        'Bennie Bracks, Zoologist',
        {
          seats: {
            P1: {
              battlefield: ['Bennie Bracks, Zoologist', 'Plains'],
              hand: ['Scenario Squire'],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Squire/' },
            { player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] },
          ],
          continue: toEnd,
          expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Ogre'] } }],
        },
        [squire, ogre],
      ),
    ).toEqual([]);
  });

  it('bennie-bracks-no-token — with no token created, nothing is drawn', () => {
    expect(
      play(
        'Bennie Bracks, Zoologist',
        {
          seats: {
            P1: {
              battlefield: ['Bennie Bracks, Zoologist', 'Island'],
              hand: ['Scenario Study'],
              libraryTop: ['Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Study/' },
            { player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] },
          ],
          continue: toEnd,
          expect: [
            {
              zone: {
                player: 'P1',
                zone: 'hand',
                has: ['Scenario Bear'],
                lacks: ['Scenario Ogre'],
              },
            },
          ],
        },
        [study, bear, ogre],
      ),
    ).toEqual([]);
  });

  it('wake-the-reflections-populate — copies a creature token you control', () => {
    expect(
      play(
        'Wake the Reflections',
        {
          seats: {
            P1: {
              battlefield: ['Plains', 'Plains'],
              hand: ['Scenario Squire', 'Wake the Reflections'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Squire/' },
            { player: 'P1', choose: '/^Cast Wake the Reflections/' },
          ],
          expect: [{ event: { type: 'tokenCreated', count: 2 } }],
        },
        [squire],
      ),
    ).toEqual([]);
  });

  it('wake-the-reflections-no-token — a nontoken creature is not copied', () => {
    expect(
      play(
        'Wake the Reflections',
        {
          seats: {
            P1: { battlefield: ['Plains', 'Scenario Bear'], hand: ['Wake the Reflections'] },
          },
          script: [{ player: 'P1', choose: '/^Cast Wake the Reflections/' }],
          expect: [{ event: { type: 'tokenCreated', count: 0 } }],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('pia-aether-ascetic-discard-searches — a discard finds an enchantment card', () => {
    expect(
      play(
        'Pia, Aether Ascetic',
        {
          seats: {
            P1: {
              battlefield: ['Forest', 'Forest', 'Forest'],
              hand: ['Pia, Aether Ascetic', 'Scenario Bear'],
              libraryTop: ['Scenario Ogre', 'Scenario Glyph'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Pia/' },
            { player: 'P1', choose: 'Yes' },
            { player: 'P1', choose: 'Put Scenario Glyph into your hand' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'hand', has: ['Scenario Glyph'] } },
            { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Bear'] } },
          ],
        },
        [bear, ogre, glyph],
      ),
    ).toEqual([]);
  });

  it('pia-aether-ascetic-empty-hand — with no card to discard there is no search', () => {
    expect(
      play(
        'Pia, Aether Ascetic',
        {
          seats: {
            P1: {
              battlefield: ['Forest', 'Forest', 'Forest'],
              hand: ['Pia, Aether Ascetic'],
              libraryTop: ['Scenario Glyph'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Pia/' },
            { player: 'P1', choose: 'Yes' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Glyph'] } },
            { event: { type: 'shuffle', count: 0 } },
          ],
        },
        [glyph],
      ),
    ).toEqual([]);
  });

  it('howling-moon-wolf — the Wolf gets +2/+2 at the beginning of combat', () => {
    expect(
      play(
        'Howling Moon',
        {
          seats: { P1: { battlefield: ['Howling Moon', 'Scenario Wolf'] } },
          script: [{ player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] }],
          continue: { throughCombat: true },
          expect: [{ stats: { card: 'Scenario Wolf', power: 4, toughness: 4 } }],
        },
        [wolf],
      ),
    ).toEqual([]);
  });

  it('howling-moon-bear-not-pumped — with only a Bear, the trigger has no legal target', () => {
    expect(
      play(
        'Howling Moon',
        {
          seats: { P1: { battlefield: ['Howling Moon', 'Scenario Bear'] } },
          script: [{ player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] }],
          continue: { throughCombat: true },
          expect: [{ stats: { card: 'Scenario Bear', power: 2, toughness: 2 } }],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('howling-moon-tribe-target — a Bear is not a Wolf or Werewolf', () => {
    const def = interpretCard(pinned('Howling Moon'));
    expect(def.triggers?.[0]?.targets?.[0]).toEqual({
      kind: 'creature',
      filter: {
        kind: 'anyOf',
        of: [
          { kind: 'subtype', value: 'Wolf' },
          { kind: 'subtype', value: 'Werewolf' },
        ],
      },
      controller: 'you',
    });
  });

  it('created-token-condition-refuses-others — "if an opponent created a token" stays unparsed', () => {
    expect(
      probe(
        'At the beginning of each end step, if an opponent created a token this turn, draw a card.',
      ).unmodeledReasons,
    ).not.toEqual([]);
  });
});
