/**
 * Batch 43 readings:
 * - "This ability triggers only once each turn" on non-object heads (Poetic Ingenuity, Basim Ibn
 *   Ishaq, Harnesser of Storms): a second event that turn makes no trigger at all (CR 603.2h).
 * - "Do this only once each turn" after an optional trigger (Nykthos Paragon, Ondu
 *   Spiritdancer): the trigger happens each time until the player has said yes that turn, and
 *   not again after that (CR 603.2h).
 * - "Reveal/Look at the top N cards. You may put a <filter> card from among them into your hand.
 *   Put the rest into your graveyard." (Satyr Wayfinder, Grisly Salvage).
 * - "Mill N cards. You may put a <filter> card from among them into your hand." (Eerie
 *   Gravestone): only the cards milled this way, and the pick may be declined.
 * - "Return target … card from your graveyard to the battlefield tapped" (Helping Hand,
 *   Undergrowth Recon, Floral Evoker, Altanak).
 * - "Sacrifice a <noun> [other than this creature]" as an effect (Demonic Taskmaster, Roiling
 *   Regrowth): the controller picks one of theirs on resolution; with none, nothing happens.
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch43-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Enchantment', types = ['Enchantment']) =>
  interpretCard({
    ...pinned('Poetic Ingenuity'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    subtypes: [],
    manaCost: '{U}',
  } as OracleCard);

const relic = { name: 'Scenario Relic', typeLine: 'Artifact', manaCost: '{1}' };
const blink = {
  name: 'Scenario Blink',
  typeLine: 'Instant',
  manaCost: '{W}',
  oracleText:
    "Exile target creature you control, then return that card to the battlefield under its owner's control.",
};
const glyph = { name: 'Scenario Glyph', typeLine: 'Enchantment', manaCost: '{W}' };
const balm = {
  name: 'Scenario Balm',
  typeLine: 'Instant',
  manaCost: '{W}',
  oracleText: 'You gain 3 life.',
};
const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};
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
    'batch43.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

describe('batch 43', () => {
  it('batch43-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('poetic-ingenuity-once-each-turn — only the first artifact spell each turn makes a Dinosaur', () => {
    expect(
      play(
        'Poetic Ingenuity',
        {
          seats: {
            P1: {
              battlefield: ['Poetic Ingenuity', 'Island', 'Island'],
              hand: ['Scenario Relic', 'Scenario Relic'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Relic/' },
            { player: 'P1', choose: '/^Cast Scenario Relic/' },
          ],
          expect: [
            { event: { type: 'tokenCreated', count: 1 } },
            { zone: { player: 'P1', zone: 'battlefield', has: ['Dinosaur'] } },
          ],
        },
        [relic],
      ),
    ).toEqual([]);
  });

  it('poetic-ingenuity-next-turn — the limit resets on a later turn', () => {
    expect(
      play(
        'Poetic Ingenuity',
        {
          seats: {
            P1: {
              battlefield: ['Poetic Ingenuity', 'Island'],
              hand: ['Scenario Relic', 'Scenario Relic'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Relic/' },
            { player: 'P1', choose: '/^Cast Scenario Relic/' },
          ],
          continue: { throughPrecombatMains: 4 },
          expect: [{ event: { type: 'tokenCreated', count: 2 } }],
        },
        [relic],
      ),
    ).toEqual([]);
  });

  it('ondu-spiritdancer-do-once — the copy entering and a second enchantment make no more tokens', () => {
    expect(
      play(
        'Ondu Spiritdancer',
        {
          seats: {
            P1: {
              battlefield: ['Ondu Spiritdancer', 'Plains', 'Plains'],
              hand: ['Scenario Glyph', 'Scenario Glyph'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Glyph/' },
            { player: 'P1', choose: 'Yes' },
            { player: 'P1', choose: '/^Cast Scenario Glyph/' },
          ],
          expect: [
            { event: { type: 'tokenCreated', count: 1 } },
            // Once it has been done, the ability doesn't trigger again that turn (CR 603.2h).
            { event: { type: 'triggerSkippedNoChoice', count: 0 } },
          ],
        },
        [glyph],
      ),
    ).toEqual([]);
  });

  it('ondu-spiritdancer-declined-first — saying no leaves the once-each-turn choice open', () => {
    expect(
      play(
        'Ondu Spiritdancer',
        {
          seats: {
            P1: {
              battlefield: ['Ondu Spiritdancer', 'Plains', 'Plains'],
              hand: ['Scenario Glyph', 'Scenario Glyph'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Glyph/' },
            { player: 'P1', choose: 'No' },
            { player: 'P1', choose: '/^Cast Scenario Glyph/' },
            { player: 'P1', choose: 'Yes' },
          ],
          expect: [
            { event: { type: 'tokenCreated', count: 1 } },
            // The copy it made is an enchantment entering after the yes: no trigger (CR 603.2h).
            { event: { type: 'triggerSkippedNoChoice', count: 0 } },
          ],
        },
        [glyph],
      ),
    ).toEqual([]);
  });

  it('ondu-spiritdancer-new-object — after a blink the returned Spiritdancer may copy again', () => {
    // CR 400.7: the Spiritdancer that returns is a new object, with no memory of the yes.
    expect(
      play(
        'Ondu Spiritdancer',
        {
          seats: {
            P1: {
              battlefield: ['Ondu Spiritdancer', 'Plains', 'Plains', 'Plains'],
              hand: ['Scenario Glyph', 'Scenario Glyph', 'Scenario Blink'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Glyph/' },
            { player: 'P1', choose: 'Yes' },
            { player: 'P1', choose: '/^Cast Scenario Blink/', targets: ['Ondu Spiritdancer'] },
            { player: 'P1', choose: '/^Cast Scenario Glyph/' },
            { player: 'P1', choose: 'Yes' },
          ],
          expect: [{ event: { type: 'tokenCreated', count: 2 } }],
        },
        [glyph, blink],
      ),
    ).toEqual([]);
  });

  it('satyr-wayfinder-dig — a land goes to hand and the other revealed cards are milled', () => {
    expect(
      play(
        'Satyr Wayfinder',
        {
          seats: {
            P1: {
              battlefield: ['Forest', 'Forest'],
              hand: ['Satyr Wayfinder'],
              libraryTop: ['Scenario Bear', 'Mountain', 'Scenario Ogre', 'Scenario Balm', 'Island'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Satyr Wayfinder/' },
            { player: 'P1', choose: '/Mountain/' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'hand', has: ['Mountain'] } },
            {
              zone: {
                player: 'P1',
                zone: 'graveyard',
                has: ['Scenario Bear', 'Scenario Ogre', 'Scenario Balm'],
                lacks: ['Island', 'Mountain'],
              },
            },
            { event: { type: 'revealCard', count: 4 } },
          ],
        },
        [bear, ogre, balm],
      ),
    ).toEqual([]);
  });

  it('satyr-wayfinder-no-land — with no land among them every card is milled', () => {
    expect(
      play(
        'Satyr Wayfinder',
        {
          seats: {
            P1: {
              battlefield: ['Forest', 'Forest'],
              hand: ['Satyr Wayfinder'],
              libraryTop: ['Scenario Bear', 'Scenario Ogre', 'Scenario Balm', 'Scenario Bear'],
            },
          },
          script: [{ player: 'P1', choose: '/^Cast Satyr Wayfinder/' }],
          expect: [
            {
              zone: {
                player: 'P1',
                zone: 'graveyard',
                has: ['Scenario Bear', 'Scenario Ogre', 'Scenario Balm', 'Scenario Bear'],
              },
            },
            { zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Bear'] } },
          ],
        },
        [bear, ogre, balm],
      ),
    ).toEqual([]);
  });

  it('eerie-gravestone-mill-pick — a creature milled this way may go to hand', () => {
    expect(
      play(
        'Eerie Gravestone',
        {
          seats: {
            P1: {
              battlefield: ['Eerie Gravestone', 'Swamp', 'Swamp'],
              libraryTop: ['Scenario Balm', 'Scenario Ogre', 'Island', 'Scenario Bear'],
            },
          },
          script: [
            { player: 'P1', choose: '/Eerie Gravestone/' },
            { player: 'P1', choose: '/Scenario Ogre/' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'hand', has: ['Scenario Ogre'] } },
            {
              zone: {
                player: 'P1',
                zone: 'graveyard',
                has: ['Eerie Gravestone', 'Scenario Balm', 'Island', 'Scenario Bear'],
              },
            },
          ],
        },
        [bear, ogre, balm],
      ),
    ).toEqual([]);
  });

  it('eerie-gravestone-decline — the pick may be declined', () => {
    expect(
      play(
        'Eerie Gravestone',
        {
          seats: {
            P1: {
              battlefield: ['Eerie Gravestone', 'Swamp', 'Swamp'],
              libraryTop: ['Scenario Balm', 'Scenario Ogre', 'Island', 'Scenario Bear'],
            },
          },
          script: [
            { player: 'P1', choose: '/Eerie Gravestone/' },
            { player: 'P1', choose: "/Don't put/" },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Ogre', 'Scenario Bear'] } },
            {
              zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Ogre', 'Scenario Bear'] },
            },
          ],
        },
        [bear, ogre, balm],
      ),
    ).toEqual([]);
  });

  it('eerie-gravestone-only-milled — a creature already in the graveyard is not offered', () => {
    expect(
      play(
        'Eerie Gravestone',
        {
          seats: {
            P1: {
              battlefield: ['Eerie Gravestone', 'Swamp', 'Swamp'],
              graveyard: ['Scenario Ogre'],
              libraryTop: ['Scenario Balm', 'Island', 'Island', 'Scenario Balm'],
            },
          },
          script: [{ player: 'P1', choose: '/Eerie Gravestone/' }],
          expect: [
            { zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Ogre'] } },
            { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Ogre'] } },
          ],
        },
        [ogre, balm],
      ),
    ).toEqual([]);
  });

  it('helping-hand-tapped — the creature card returns to the battlefield tapped', () => {
    expect(
      play(
        'Helping Hand',
        {
          seats: {
            P1: {
              battlefield: ['Plains'],
              hand: ['Helping Hand'],
              graveyard: ['Scenario Bear'],
            },
          },
          script: [{ player: 'P1', choose: '/^Cast Helping Hand/', targets: ['Scenario Bear'] }],
          expect: [
            { zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Bear'] } },
            { tapped: { card: 'Scenario Bear', equals: true } },
          ],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('helping-hand-mana-value — a creature card with mana value 4 is not a legal target', () => {
    expect(() =>
      play(
        'Helping Hand',
        {
          seats: {
            P1: {
              battlefield: ['Plains'],
              hand: ['Helping Hand'],
              graveyard: ['Scenario Ogre'],
            },
          },
          script: [{ player: 'P1', choose: '/^Cast Helping Hand/' }],
          expect: [],
        },
        [ogre],
      ),
    ).toThrow(/unused step/);
  });

  it('demonic-taskmaster-sacrifices-another — the upkeep trigger sacrifices another creature', () => {
    expect(
      play(
        'Demonic Taskmaster',
        {
          seats: { P1: { battlefield: ['Demonic Taskmaster', 'Scenario Bear'] } },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [
            { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Bear'] } },
            { zone: { player: 'P1', zone: 'battlefield', has: ['Demonic Taskmaster'] } },
          ],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('demonic-taskmaster-alone — with no other creature it stays and nothing is sacrificed', () => {
    expect(
      play(
        'Demonic Taskmaster',
        {
          seats: { P1: { battlefield: ['Demonic Taskmaster'] } },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [
            { zone: { player: 'P1', zone: 'battlefield', has: ['Demonic Taskmaster'] } },
            { event: { type: 'sacrifice', count: 0 } },
          ],
        },
        [],
      ),
    ).toEqual([]);
  });

  it('do-once-requires-optional — "Do this only once each turn" after a mandatory trigger stays unparsed', () => {
    const def = probe(
      'Whenever you gain life, put a +1/+1 counter on each creature you control. Do this only once each turn.',
    );
    expect(def.unmodeledReasons).not.toEqual([]);
  });

  it('sacrifice-another-spell — "sacrifice another creature" in a spell stays unparsed', () => {
    const def = probe('Sacrifice another creature. Draw two cards.', 'Sorcery', ['Sorcery']);
    expect(def.unmodeledReasons).not.toEqual([]);
  });
});
