/**
 * Batch 42 readings:
 * - A cast trigger's "copy it" / "copy that spell" (Double Vision, Double Down): one copy of the
 *   spell that was cast (CR 707.10). "You may choose new targets for the copy" lets the copy's
 *   controller change its targets (CR 707.10c); without it the copy keeps the original's.
 * - "Copy target [activated or] triggered ability you control. You may choose new targets for
 *   the copy." (Strionic Resonator, Kirol): a stack-object target that is never a spell.
 * - "Copy target artifact spell you control" (Drafna) / "… instant or sorcery spell" (Twincast).
 * - "Create a token that's a copy of that creature/artifact" after an object trigger
 *   (Necroduality, Mirrorworks): the trigger object, as "it" already read.
 * - Cast heads "from exile" / "from your graveyard" / "from your library" / "from your hand", and
 *   spell filters "outlaw" (CR 700.12), "permanent", "<tribe> or <tribe> creature|permanent",
 *   "<subtype> instant or sorcery", "<color word> spell with mana value N or greater".
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch42-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Enchantment', types = ['Enchantment']) =>
  interpretCard({
    ...pinned('Double Vision'),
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
const balm = {
  name: 'Scenario Balm',
  typeLine: 'Instant',
  manaCost: '{W}',
  oracleText: 'You gain 3 life.',
};
const knife = {
  name: 'Scenario Knife',
  typeLine: 'Kindred Instant — Rogue',
  manaCost: '{U}',
  oracleText: 'Scenario Knife deals 2 damage to any target.',
};
const rogue = {
  name: 'Scenario Rogue',
  typeLine: 'Creature — Human Rogue',
  manaCost: '{U}',
  power: '1',
  toughness: '1',
};
const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{U}',
  power: '2',
  toughness: '2',
};
const healer = {
  name: 'Scenario Healer',
  typeLine: 'Creature — Human Cleric',
  manaCost: '{W}',
  power: '1',
  toughness: '1',
  oracleText: 'When this creature enters, you gain 2 life.',
};
const relic = { name: 'Scenario Relic', typeLine: 'Artifact', manaCost: '{1}' };
const zombie = {
  name: 'Scenario Zombie',
  typeLine: 'Creature — Zombie',
  manaCost: '{B}',
  power: '2',
  toughness: '2',
};
const recall = {
  name: 'Scenario Recall',
  typeLine: 'Sorcery',
  manaCost: '{W}',
  oracleText: 'You gain 1 life.\nFlashback {W}',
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
    'batch42.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

const n = (land: string, count: number) => Array.from({ length: count }, () => land);

describe('batch 42', () => {
  it('batch42-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('double-down-copy-keeps-targets — a copy with no new-targets rider keeps the original target', () => {
    expect(
      play(
        'Double Down',
        {
          seats: { P1: { battlefield: ['Double Down', 'Island'], hand: ['Scenario Knife'] } },
          script: [{ player: 'P1', choose: '/^Cast Scenario Knife/', targets: ['P2'] }],
          expect: [
            { life: { player: 'P2', equals: 36 } },
            { event: { type: 'spellCopied', count: 1 } },
          ],
        },
        [knife],
      ),
    ).toEqual([]);
  });

  it('double-down-non-outlaw — a Bear spell is not an outlaw and is not copied', () => {
    expect(
      play(
        'Double Down',
        {
          seats: { P1: { battlefield: ['Double Down', 'Island'], hand: ['Scenario Bear'] } },
          script: [{ player: 'P1', choose: '/^Cast Scenario Bear/' }],
          expect: [{ event: { type: 'spellCopied', count: 0 } }],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('double-down-permanent-copy — an outlaw creature spell copy becomes a token', () => {
    expect(
      play(
        'Double Down',
        {
          seats: { P1: { battlefield: ['Double Down', 'Island'], hand: ['Scenario Rogue'] } },
          script: [{ player: 'P1', choose: '/^Cast Scenario Rogue/' }],
          expect: [
            { event: { type: 'spellCopied', count: 1 } },
            {
              zone: {
                player: 'P1',
                zone: 'battlefield',
                has: ['Scenario Rogue', 'Scenario Rogue'],
              },
            },
          ],
        },
        [rogue],
      ),
    ).toEqual([]);
  });

  it('double-vision-second-spell — only the first instant or sorcery each turn is copied', () => {
    expect(
      play(
        'Double Vision',
        {
          seats: {
            P1: {
              battlefield: ['Double Vision', 'Plains', 'Plains'],
              hand: ['Scenario Balm', 'Scenario Balm'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Balm/' },
            { player: 'P1', choose: '/^Cast Scenario Balm/' },
          ],
          expect: [
            { life: { player: 'P1', equals: 49 } },
            { event: { type: 'spellCopied', count: 1 } },
          ],
        },
        [balm],
      ),
    ).toEqual([]);
  });

  it('double-vision-new-targets — the copy of a burn spell may aim at another player', () => {
    expect(
      play(
        'Double Vision',
        {
          seats: { P1: { battlefield: ['Double Vision', 'Mountain'], hand: ['Scenario Bolt'] } },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Bolt/', targets: ['P2'] },
            { player: 'P1', choose: 'P3' },
          ],
          expect: [{ life: { player: 'P2', equals: 37 } }, { life: { player: 'P3', equals: 37 } }],
        },
        [bolt],
      ),
    ).toEqual([]);
  });

  it('strionic-resonator-copies-trigger — the enters trigger resolves twice', () => {
    expect(
      play(
        'Strionic Resonator',
        {
          seats: {
            P1: {
              battlefield: ['Strionic Resonator', 'Plains', 'Island', 'Island'],
              hand: ['Scenario Healer'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Healer/' },
            {
              player: 'P1',
              choose: '/Strionic Resonator/',
              targets: ['Scenario Healer — When this creature enters, you gain 2 life.'],
            },
          ],
          expect: [
            { life: { player: 'P1', equals: 44 } },
            { event: { type: 'abilityCopied', count: 1 } },
          ],
        },
        [healer],
      ),
    ).toEqual([]);
  });

  it('strionic-resonator-not-a-spell — a spell on the stack is not a legal target', () => {
    expect(() =>
      play(
        'Strionic Resonator',
        {
          seats: {
            P1: {
              battlefield: ['Strionic Resonator', 'Plains', 'Island', 'Island'],
              hand: ['Scenario Balm'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Balm/' },
            { player: 'P1', choose: '/Strionic Resonator/' },
          ],
          expect: [],
        },
        [balm],
      ),
    ).toThrow(/unused step/);
  });

  it('drafna-copies-artifact-spell — the copy of an artifact spell becomes a token', () => {
    expect(
      play(
        'Drafna, Founder of Lat-Nam',
        {
          seats: {
            P1: {
              battlefield: ['Drafna, Founder of Lat-Nam', ...n('Island', 4)],
              hand: ['Scenario Relic'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Relic/' },
            { player: 'P1', choose: '/Copy target artifact spell/', targets: ['Scenario Relic'] },
          ],
          expect: [
            { event: { type: 'spellCopied', count: 1 } },
            {
              zone: {
                player: 'P1',
                zone: 'battlefield',
                has: ['Scenario Relic', 'Scenario Relic'],
              },
            },
          ],
        },
        [relic],
      ),
    ).toEqual([]);
  });

  it('drafna-not-an-instant — an instant spell is not an artifact spell', () => {
    expect(() =>
      play(
        'Drafna, Founder of Lat-Nam',
        {
          seats: {
            P1: {
              battlefield: ['Drafna, Founder of Lat-Nam', 'Plains', ...n('Island', 3)],
              hand: ['Scenario Balm'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Balm/' },
            { player: 'P1', choose: '/Copy target artifact spell/' },
          ],
          expect: [],
        },
        [balm],
      ),
    ).toThrow(/unused step/);
  });

  it('necroduality-copies-zombie — one token copy, and the token does not trigger again', () => {
    expect(
      play(
        'Necroduality',
        {
          seats: { P1: { battlefield: ['Necroduality', 'Swamp'], hand: ['Scenario Zombie'] } },
          script: [{ player: 'P1', choose: '/^Cast Scenario Zombie/' }],
          expect: [
            {
              zone: {
                player: 'P1',
                zone: 'battlefield',
                has: ['Scenario Zombie', 'Scenario Zombie'],
              },
            },
            { event: { type: 'tokenCreated', count: 1 } },
          ],
        },
        [zombie],
      ),
    ).toEqual([]);
  });

  it('secrets-of-the-dead-graveyard-cast — a flashback cast draws, a hand cast does not', () => {
    expect(
      play(
        'Secrets of the Dead',
        {
          seats: {
            P1: {
              battlefield: ['Secrets of the Dead', 'Plains', 'Plains'],
              hand: ['Scenario Recall'],
              graveyard: ['Scenario Recall'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Recall \\(\\{W\\}\\)$/' },
            { player: 'P1', choose: '/from your graveyard/' },
          ],
          expect: [{ life: { player: 'P1', equals: 42 } }, { event: { type: 'draw', count: 1 } }],
        },
        [recall],
      ),
    ).toEqual([]);
  });

  it('cast-heads-parse — zone origins and the new spell filters', () => {
    const trig = (text: string) => probe(text).triggers[0]?.trigger;
    expect(trig('Whenever you cast a spell from exile, draw a card.')).toMatchObject({
      castFrom: 'exile',
    });
    expect(trig('Whenever you cast a spell from your library, draw a card.')).toMatchObject({
      castFrom: 'yourLibrary',
    });
    expect(trig('Whenever you cast a legendary spell from your hand, draw a card.')).toMatchObject({
      castFrom: 'hand',
    });
    // "Your graveyard" is the caster's own zone: an opponent casting from it is not this head.
    expect(
      probe('Whenever an opponent casts a spell from your graveyard, draw a card.').modeled,
    ).toBe(false);
    expect(trig('Whenever you cast a Beast or Bird creature spell, draw a card.')).toMatchObject({
      filter: {
        kind: 'allOf',
        of: [
          {
            kind: 'anyOf',
            of: [
              { kind: 'subtype', value: 'Beast' },
              { kind: 'subtype', value: 'Bird' },
            ],
          },
          { kind: 'type', value: 'Creature' },
        ],
      },
    });
  });

  it('copy-it-outside-a-cast-trigger — "copy it" after an enters head stays unparsed', () => {
    expect(probe('Whenever a creature you control enters, copy it.').modeled).toBe(false);
  });
});
