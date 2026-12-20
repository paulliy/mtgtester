/**
 * Batch 45 readings:
 * - Stun counters (CR 122.1d): "If a permanent with a stun counter on it would become untapped,
 *   instead remove a stun counter from it." Every untap in the engine goes through
 *   `untapPermanent`, so the untap step and untap effects both honor it; an untapped permanent
 *   can't become untapped, so it keeps its stun counters. "Tap target X and put N stun counters
 *   on it" (Freeze in Place, Grappling Kraken) and "enters tapped with six stun counters" (Baloth
 *   Prime) now read.
 * - "Tap up to N target X" (Plunge into Winter, High-Speed Hoverbike): a 0..N slot.
 * - "Whenever you scry" / "Whenever you scry or surveil" (Arwen Undómiel, Matoya): one event
 *   per keyword action; scry 0 and surveil 0 are no event (CR 701.22b, 701.25c).
 * - Ability labels with "from", "with" and similar connectors ("Leading from the Front —",
 *   Commissar Severina Raine) are stripped like other flavor labels.
 * - "Put a <counter> counter on it" after a sentence that targeted a permanent names that same
 *   permanent (Fully Grown, Mark of Mutiny), so their compiled patches retire.
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch45-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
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
    'batch45.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};
const wolf = {
  name: 'Scenario Wolf',
  typeLine: 'Creature — Wolf',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};
const wake = {
  name: 'Scenario Wake',
  typeLine: 'Sorcery',
  manaCost: '{U}',
  oracleText: 'Untap target creature.',
};
const nothing = {
  name: 'Scenario Nothing',
  typeLine: 'Sorcery',
  manaCost: '{U}',
  oracleText: 'Scry 0.',
};
const watch = {
  name: 'Scenario Watch',
  typeLine: 'Sorcery',
  manaCost: '{U}',
  oracleText: 'Surveil 1.',
};
const ogre = {
  name: 'Scenario Ogre',
  typeLine: 'Creature — Ogre',
  manaCost: '{4}',
  power: '4',
  toughness: '4',
};

describe('batch 45', () => {
  it('batch45-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('untap-sites-honor-stun — no engine code untaps a permanent except through untapPermanent', () => {
    const root = join(import.meta.dirname, '../src');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? files(join(dir, entry.name))
          : entry.name.endsWith('.ts')
            ? [join(dir, entry.name)]
            : [],
      );
    const offenders = files(root).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => /\.tapped = false;/.test(line))
        .map((line) => `${file.slice(root.length + 1)}: ${line.trim()}`),
    );
    expect(offenders).toEqual(['state/objects.ts: perm.tapped = false;']);
  });

  it('impede-momentum-untap-effect-removes-stun — an untap effect removes a stun counter instead', () => {
    expect(
      play(
        'Impede Momentum',
        {
          seats: {
            P1: {
              battlefield: ['Island', 'Island', 'Island'],
              hand: ['Impede Momentum', 'Scenario Wake'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            { player: 'P1', choose: '/^Cast Impede Momentum/', targets: ['Scenario Bear'] },
            { player: 'P1', choose: '/^Keep /' },
            { player: 'P1', choose: '/^Cast Scenario Wake/', targets: ['Scenario Bear'] },
          ],
          expect: [
            { tapped: { card: 'Scenario Bear', equals: true, player: 'P2' } },
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 2, player: 'P2' } },
          ],
        },
        [bear, wake],
      ),
    ).toEqual([]);
  });

  it('impede-momentum-untapped-keeps-stun — an untapped permanent keeps its stun counter in the untap step', () => {
    expect(
      play(
        'Impede Momentum',
        {
          seats: {
            P1: { battlefield: ['Island'] },
            P2: { battlefield: [{ card: 'Scenario Bear', counters: { stun: 1 } }] },
          },
          script: [],
          continue: { throughPrecombatMains: 1 },
          expect: [
            { tapped: { card: 'Scenario Bear', equals: false, player: 'P2' } },
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 1, player: 'P2' } },
          ],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('baloth-prime-enters-stunned — Baloth Prime enters tapped with six stun counters', () => {
    expect(
      play(
        'Baloth Prime',
        {
          seats: {
            P1: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest'], hand: ['Baloth Prime'] },
          },
          script: [{ player: 'P1', choose: '/^Cast Baloth Prime/' }],
          expect: [
            { tapped: { card: 'Baloth Prime', equals: true, player: 'P1' } },
            { counters: { card: 'Baloth Prime', counter: 'stun', equals: 6, player: 'P1' } },
          ],
        },
        [],
      ),
    ).toEqual([]);
  });

  it('grappling-kraken-landfall-stuns — a land entering taps and stuns an opponent creature', () => {
    expect(
      play(
        'Grappling Kraken',
        {
          seats: {
            P1: { battlefield: ['Grappling Kraken'], hand: ['Island'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [{ player: 'P1', choose: '/^Play Island/' }],
          expect: [
            { tapped: { card: 'Scenario Bear', equals: true, player: 'P2' } },
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 1, player: 'P2' } },
          ],
        },
        [bear],
      ),
    ).toEqual([]);
  });

  it('greatsword-of-tyr-counter-and-tap — the equipped attacker gets a counter and a defender is tapped', () => {
    expect(
      play(
        'Greatsword of Tyr',
        {
          seats: {
            P1: {
              battlefield: [
                'Scenario Bear',
                { card: 'Greatsword of Tyr', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              ],
            },
            P2: { battlefield: ['Scenario Wolf'] },
          },
          script: [
            { player: 'P1', choose: 'Declare attackers', targets: ['P2'] },
            { player: 'P1', choose: 'Target Scenario Wolf' },
          ],
          continue: { throughCombat: true },
          expect: [
            { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 1, player: 'P1' } },
            { tapped: { card: 'Scenario Wolf', equals: true, player: 'P2' } },
            { life: { player: 'P2', equals: 37 } },
          ],
        },
        [bear, wolf],
      ),
    ).toEqual([]);
  });

  it('matoya-archon-elder-surveil-draws — surveilling draws a card', () => {
    expect(
      play(
        'Matoya, Archon Elder',
        {
          seats: {
            P1: {
              battlefield: ['Matoya, Archon Elder', 'Island'],
              hand: ['Scenario Watch'],
              libraryTop: ['Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Watch/' },
            { player: 'P1', choose: 'Put Scenario Bear into your graveyard' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Bear'] } },
            { zone: { player: 'P1', zone: 'hand', has: ['Scenario Ogre'] } },
          ],
        },
        [watch, bear, ogre],
      ),
    ).toEqual([]);
  });

  it('matoya-archon-elder-scry-zero — scry 0 is no scry event, so nothing is drawn', () => {
    expect(
      play(
        'Matoya, Archon Elder',
        {
          seats: {
            P1: {
              battlefield: ['Matoya, Archon Elder', 'Island'],
              hand: ['Scenario Nothing'],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [{ player: 'P1', choose: '/^Cast Scenario Nothing/' }],
          expect: [{ zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Ogre'] } }],
        },
        [nothing, ogre],
      ),
    ).toEqual([]);
  });

  it('fully-grown-counter-on-same-target — the trample counter goes on the pumped creature', () => {
    const def = interpretCard(pinned('Fully Grown'));
    expect(def.spellAbility?.effects).toEqual([
      { op: 'pumpUntilEot', target: 0, power: 3, toughness: 3 },
      { op: 'putCounters', target: 0, counter: 'trample', count: 1 },
    ]);
    const mutiny = interpretCard(pinned('Mark of Mutiny'));
    expect(
      mutiny.spellAbility?.effects.map((effect) => [
        effect.op,
        'target' in effect ? effect.target : null,
      ]),
    ).toEqual([
      ['gainControlTarget', 0],
      ['putCounters', 0],
      ['untapTarget', 0],
      ['grantKeywordUntilEot', 0],
    ]);
  });

  it('high-speed-hoverbike-up-to-one — the enters trigger may tap no creature', () => {
    const def = interpretCard(pinned('High-Speed Hoverbike'));
    const trigger = def.triggers.find((candidate) => candidate.trigger?.when === 'enters');
    expect(trigger?.targets).toEqual([{ kind: 'creature', count: { min: 0, max: 1 } }]);
    expect(trigger?.effects).toEqual([{ op: 'tapEachChosen', targetSlot: 0 }]);
  });
  it('batch45-tap-up-to-faces — Dirgur Island Dragon // Skimming Strike and Ardenvale Tactician // Dizzying Swoop', () => {
    for (const name of [
      'Dirgur Island Dragon // Skimming Strike',
      'Ardenvale Tactician // Dizzying Swoop',
    ]) {
      const def = interpretCard(pinned(name));
      expect(def.unmodeledReasons, name).toEqual([]);
      expect(JSON.stringify(def), name).toContain('"op":"tapEachChosen"');
    }
  });
});
