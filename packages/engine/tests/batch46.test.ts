/**
 * Batch 46 readings:
 * - Map tokens (CR 111.10s): "{1}, {T}, Sacrifice this token: Target creature you control
 *   explores. Activate only as a sorcery." (Spyglass Siren, Sentinel of the Nameless City,
 *   Fanatical Offering).
 * - "Whenever your commander enters or attacks" (Tome of Legends): a commander you own (CR 903.3);
 *   "a commander you control" (Norn's Choirmaster): under your control (CR 903.3d). Scenario files
 *   can now name each seat's commanders.
 * - "Put a <counter> counter on each X you control [and a <counter> counter on each Y you
 *   control]" for any counter the engine gives meaning to or none (Brokers Ascendancy, Sporesower
 *   Thallid). Hone counters grant +1/+0 by themselves (Dwalin, Weaponmaster's rulings), which the
 *   engine doesn't model, so Dwalin stays unread.
 * - "Untap those creatures." / "They gain <keyword> until end of turn." after that sentence name
 *   the same group (Virtue of Loyalty, Now for Wrath, Now for Ruin!, Spider-Man, Miles Morales).
 * - Finality counters (CR 122.1h): a permanent with one that would go to a graveyard from the
 *   battlefield is exiled instead; "return target … card from your graveyard to the battlefield
 *   with a <counter> counter on it" reads.
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { MAP } from '../src/cards/tokens';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch46-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string, typeLine = 'Sorcery', types = ['Sorcery']) =>
  interpretCard({
    ...pinned('Brokers Ascendancy'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    manaCost: '{U}',
  } as OracleCard);

/** Run one inline scenario for `card` through the production engine; return its failures. */
function play(
  card: string,
  scenario: {
    seats: unknown;
    script: unknown[];
    expect: unknown[];
    continue?: unknown;
    commanders?: unknown;
  },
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
    'batch46.test.ts',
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
const general = {
  name: 'Scenario General',
  typeLine: 'Legendary Creature — Human Soldier',
  manaCost: '{2}',
  power: '2',
  toughness: '2',
};
const rise = {
  name: 'Scenario Rise',
  typeLine: 'Sorcery',
  manaCost: '{B}',
  oracleText:
    'Return target creature card from your graveyard to the battlefield with a finality counter on it.',
};
const doom = {
  name: 'Scenario Doom',
  typeLine: 'Sorcery',
  manaCost: '{B}',
  oracleText: 'Destroy target creature.',
};
const colossus = {
  name: 'Scenario Colossus',
  typeLine: 'Artifact Creature — Golem',
  manaCost: '{4}',
  power: '4',
  toughness: '4',
  oracleText:
    "If Scenario Colossus would be put into a graveyard from anywhere, reveal Scenario Colossus and shuffle it into its owner's library instead.",
};
const bounce = {
  name: 'Scenario Bounce',
  typeLine: 'Sorcery',
  manaCost: '{U}',
  oracleText: "Return target creature to its owner's hand.",
};

describe('batch 46', () => {
  it('batch46-parse', () => {
    for (const { card: input } of fixture.cards) {
      if (input.name === 'Dwalin, Weaponmaster') continue;
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('dwalin-weaponmaster-hone-unread — Dwalin, Weaponmaster: hone counters have a meaning the engine lacks', () => {
    expect(interpretCard(pinned('Dwalin, Weaponmaster')).modeled).toBe(false);
  });

  it('map-token-spec — the Map token matches CR 111.10s', () => {
    expect(MAP.typeLine).toBe('Artifact — Map');
    const [ability] = MAP.activatedAbilities ?? [];
    expect(ability?.timing).toBe('sorcery');
    expect(ability?.costs.map((cost) => cost.kind)).toEqual(['mana', 'tap', 'sacrificeSelf']);
    expect(ability?.ability.targets).toEqual([{ kind: 'creature', controller: 'you' }]);
    expect(ability?.ability.effects).toEqual([{ op: 'explore', target: 0 }]);
  });

  it("norns-choirmaster-commander-subjects — Norn's Choirmaster reads a commander you control; Tome of Legends one you own", () => {
    const choir = interpretCard(pinned("Norn's Choirmaster"));
    expect(choir.triggers.map((trigger) => JSON.stringify(trigger.trigger))).toContain(
      JSON.stringify({
        when: 'enters',
        subject: {
          kind: 'permanent',
          selector: {
            kind: 'allOf',
            of: [{ kind: 'isCommander' }, { kind: 'controller', who: 'you' }],
          },
        },
      }),
    );
    const tome = interpretCard(pinned('Tome of Legends'));
    expect(JSON.stringify(tome.triggers)).toContain('{"kind":"owner","who":"you"}');
  });

  it('tome-of-legends-commander-enters — casting your commander from the command zone adds a page counter', () => {
    expect(
      play(
        'Tome of Legends',
        {
          seats: {
            P1: {
              battlefield: [{ card: 'Tome of Legends', counters: { page: 1 } }, 'Plains', 'Plains'],
            },
          },
          commanders: { P1: ['Scenario General'] },
          script: [{ player: 'P1', choose: '/^Cast Scenario General/' }],
          expect: [
            { zone: { player: 'P1', zone: 'battlefield', has: ['Scenario General'] } },
            { counters: { card: 'Tome of Legends', counter: 'page', equals: 2, player: 'P1' } },
          ],
        },
        [general],
      ),
    ).toEqual([]);
  });

  it('virtue-of-loyalty-counter-selector-refused — Virtue of Loyalty: a group read by its counters is not "those creatures"', () => {
    expect(
      probe(
        'Put a +1/+1 counter on each creature you control with a +1/+1 counter on it. Untap those creatures.',
      ).modeled,
    ).toBe(false);
    expect(
      probe(
        'Put a +1/+1 counter on each creature you control. Untap those creatures.',
      ).spellAbility?.effects.map((effect) => effect.op),
    ).toEqual(['putCountersEach', 'untapEach']);
  });

  it('finality-counter-exiles — a creature with a finality counter that would die is exiled', () => {
    expect(
      play(
        'Tome of Legends',
        {
          seats: {
            P1: {
              battlefield: ['Swamp', 'Swamp'],
              hand: ['Scenario Rise', 'Scenario Doom'],
              graveyard: ['Scenario Bear'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Rise/', targets: ['Scenario Bear'] },
            { player: 'P1', choose: '/^Cast Scenario Doom/', targets: ['Scenario Bear'] },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'exile', has: ['Scenario Bear'] } },
            { zone: { player: 'P1', zone: 'graveyard', lacks: ['Scenario Bear'] } },
          ],
        },
        [bear, rise, doom],
      ),
    ).toEqual([]);
  });

  it('finality-counter-competing-replacement — a finality counter and a shuffle-instead replacement let the controller choose (CR 616.1)', () => {
    expect(
      play(
        'Tome of Legends',
        {
          seats: {
            P1: {
              battlefield: ['Swamp', 'Swamp'],
              hand: ['Scenario Rise', 'Scenario Doom'],
              graveyard: ['Scenario Colossus'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Rise/', targets: ['Scenario Colossus'] },
            { player: 'P1', choose: '/^Cast Scenario Doom/', targets: ['Scenario Colossus'] },
            { player: 'P1', choose: 'Shuffle Scenario Colossus into your library' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'library', has: ['Scenario Colossus'] } },
            { zone: { player: 'P1', zone: 'exile', lacks: ['Scenario Colossus'] } },
          ],
        },
        [colossus, rise, doom],
      ),
    ).toEqual([]);
    expect(
      play(
        'Tome of Legends',
        {
          seats: {
            P1: {
              battlefield: ['Swamp', 'Swamp'],
              hand: ['Scenario Rise', 'Scenario Doom'],
              graveyard: ['Scenario Colossus'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Rise/', targets: ['Scenario Colossus'] },
            { player: 'P1', choose: '/^Cast Scenario Doom/', targets: ['Scenario Colossus'] },
            { player: 'P1', choose: 'Exile Scenario Colossus' },
          ],
          expect: [{ zone: { player: 'P1', zone: 'exile', has: ['Scenario Colossus'] } }],
        },
        [colossus, rise, doom],
      ),
    ).toEqual([]);
  });

  it('finality-counter-only-graveyard — a finality counter does not stop a return to hand', () => {
    expect(
      play(
        'Tome of Legends',
        {
          seats: {
            P1: {
              battlefield: ['Swamp', 'Island'],
              hand: ['Scenario Rise', 'Scenario Bounce'],
              graveyard: ['Scenario Bear'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Rise/', targets: ['Scenario Bear'] },
            { player: 'P1', choose: '/^Cast Scenario Bounce/', targets: ['Scenario Bear'] },
          ],
          expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Bear'] } }],
        },
        [bear, rise, bounce],
      ),
    ).toEqual([]);
  });
});
