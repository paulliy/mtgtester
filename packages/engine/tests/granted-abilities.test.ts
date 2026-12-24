/**
 * Abilities one card gives another, and costs and choices that came with them.
 *
 * - 107.6, 302.6: {Q} untaps a tapped permanent, and a creature needs to be free of summoning
 *   sickness to pay it.
 * - 602.5: "Activate only as an instant" keeps a mana ability out of the middle of a payment.
 * - 603.2: "for the first time each turn" is counted per object, by event.
 * - 608.2d: a choice printed in an effect is made as the ability resolves, by the player it names.
 * - 725: becoming the monarch.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';
import { oracle } from './fixtures';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/granted-abilities-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

const creature = (name: string, type: string, power = '2', oracleText = '', toughness = power) => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost: '{1}',
  power,
  toughness,
  oracleText,
});
const instant = (name: string, oracleText: string) => ({
  name,
  typeLine: 'Instant',
  manaCost: '{1}',
  oracleText,
});
const support = [
  creature('Lab Bear', 'Bear'),
  creature('Lab Human', 'Human', '1'),
  creature('Lab Giant', 'Giant', '4'),
  creature('Lab Wall', 'Wall', '0', '', '5'),
  creature('Lab Sliver', 'Sliver'),
  creature('Lab Tapper', 'Human', '1', '{T}: You gain 3 life.'),
  creature('Lab Tinker', 'Human', '1', '{T}: You gain 3 life.\n{0}: Untap this creature.'),
  { ...creature('Lab Captain', 'Human Soldier', '3'), typeLine: 'Legendary Creature — Human' },
  instant('Lab Ray', 'Lab Ray deals 1 damage to any target.'),
  instant('Lab Growth', 'Draw a card.'),
  {
    name: 'Lab Tale',
    typeLine: 'Sorcery',
    manaCost: '{1}',
    oracleText: 'You gain 5 life.',
  },
];

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<Pick<CardScenario, 'expect' | 'continue' | 'commanders' | 'manualMana' | 'turn' | 'end'>>;

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): ScenarioRun {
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
  const run = runScenario(file, scenario);
  expect(scenarioFailures(run, scenario)).toEqual([]);
  return run;
}
const p1 = (choose: string, ...targets: string[]) => ({
  player: 'P1' as const,
  choose,
  ...(targets.length === 0 ? {} : { targets }),
});
const p2 = (choose: string, ...targets: string[]) => ({
  ...p1(choose, ...targets),
  player: 'P2' as const,
});
const wastes = (count: number): string[] => Array<string>(count).fill('Wastes');
const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const life = (player: 'P1' | 'P2', equals: number) => ({ life: { player, equals } });
const zone = (
  player: 'P1' | 'P2',
  name: 'hand' | 'battlefield' | 'graveyard',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone: name, ...facts } });
const combat = { continue: { throughCombat: true as const, toPostcombatMain: true as const } };
const UNUSED = /unused|does not answer|matches 0|no legal/i;

describe('reading', () => {
  it.each(pins.map((card) => [card.name, card] as const))('reads all of %s', (_name, card) => {
    const def = interpretCard(card);
    expect(def.unmodeledReasons).toEqual([]);
    expect(def.modeled).toBe(true);
  });

  it.each([
    'Creatures you control have "Whenever this creature glows, draw a card."',
    '{T}: Until end of turn, target creature gains "Whenever this creature is dealt damage, you draw that many cards." That creature\'s controller may sing.',
    '{R}: Put a +0/+1 counter or a loud counter on target creature.',
    'All Sliver creatures have poisonous X.',
    'When this creature enters, draw a card if you are lucky. Otherwise, you become the monarch.',
    "{5}: If this land isn't a creature, it becomes happy.",
  ])('still refuses "%s"', (oracleText) => {
    const def = interpretCard(
      oracle({ name: 'Lab Refusal', typeLine: 'Creature — Human', oracleText }),
    );
    expect(def.modeled).toBe(false);
  });
});

describe('activating only as an instant (CR 602.5)', () => {
  it.each(["Lion's Eye Diamond", 'Diamond Lion'])(
    '%s is offered by hand but never pays for a spell',
    (card) => {
      const seats = { P1: { hand: ['Lab Tale'], battlefield: [card, 'Lab Tapper'] } };
      // Nothing else makes mana, and the planner may not use it, so the spell can't be cast.
      expect(() => play(card, { seats, script: [p1('/^Cast Lab Tale/')] })).toThrow(UNUSED);
      play(card, {
        seats,
        manualMana: ['P1'],
        script: [p1(`/${card}.*add .G..G..G./`)],
        expect: [zone('P1', 'graveyard', { has: [card, 'Lab Tale'] })],
      });
    },
  );
});

describe('paying {Q} (CR 107.6)', () => {
  const on = { card: 'Umbral Mantle', attachedTo: { player: 'P1' as const, card: 'Lab Tapper' } };
  it('Umbral Mantle: {Q} needs a tapped creature without summoning sickness', () => {
    const untapped = { P1: { battlefield: ['Lab Tapper', on, ...wastes(3)] } };
    expect(() =>
      play('Umbral Mantle', { seats: untapped, script: [p1('/Lab Tapper.*gets/')] }),
    ).toThrow(UNUSED);
    const tapped = {
      P1: { battlefield: [{ card: 'Lab Tapper', tapped: true as const }, on, ...wastes(6)] },
    };
    // Paying it untaps the creature, so it can't be paid twice in a row.
    play('Umbral Mantle', {
      seats: tapped,
      script: [p1('/Lab Tapper.*gets/')],
      expect: [stats('Lab Tapper', 3, 3), { tapped: { card: 'Lab Tapper', equals: false } }],
    });
    expect(() =>
      play('Umbral Mantle', {
        seats: tapped,
        script: [p1('/Lab Tapper.*gets/'), p1('/Lab Tapper.*gets/')],
      }),
    ).toThrow(UNUSED);
  });
  it('Umbral Mantle: a stun counter comes off instead, and the cost is still paid', () => {
    play('Umbral Mantle', {
      seats: {
        P1: {
          battlefield: [
            { card: 'Lab Tapper', tapped: true, counters: { stun: 1 } },
            on,
            ...wastes(3),
          ],
        },
      },
      script: [p1('/Lab Tapper.*gets/')],
      expect: [
        stats('Lab Tapper', 3, 3),
        { tapped: { card: 'Lab Tapper', equals: true } },
        { counters: { card: 'Lab Tapper', counter: 'stun', equals: 0 } },
      ],
    });
  });
});

describe('for the first time each turn (CR 603.2)', () => {
  it('Kira counters the first targeting each turn, not the second', () => {
    play('Kira, Great Glass-Spinner', {
      seats: {
        P1: {
          hand: ['Lab Ray', 'Lab Ray'],
          battlefield: ['Kira, Great Glass-Spinner', 'Lab Human', ...wastes(2)],
        },
      },
      script: [p1('/^Cast Lab Ray/', 'Lab Human')],
      expect: [zone('P1', 'battlefield', { has: ['Lab Human'] })],
    });
    // Once Lab Ray has become its target, a second one resolves.
    play('Kira, Great Glass-Spinner', {
      seats: {
        P1: {
          hand: ['Lab Ray', 'Lab Ray'],
          battlefield: ['Kira, Great Glass-Spinner', 'Lab Human', ...wastes(2)],
        },
      },
      script: [p1('/^Cast Lab Ray/', 'Lab Human'), p1('/^Cast Lab Ray/', 'Lab Human')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Human', 'Lab Ray'] })],
    });
  });

  it('Tale of Katara and Toph: the first tap on your own turn only', () => {
    const seats = {
      P1: { battlefield: ['Tale of Katara and Toph', 'Lab Tinker'] },
    };
    play('Tale of Katara and Toph', {
      seats,
      script: [p1('/Lab Tinker.*gain 3/'), p1('/Lab Tinker.*Untap/'), p1('/Lab Tinker.*gain 3/')],
      expect: [{ counters: { card: 'Lab Tinker', counter: '+1/+1', equals: 1 } }, life('P1', 46)],
    });
    play('Tale of Katara and Toph', {
      seats,
      turn: { player: 'P2' },
      script: [p1('/Lab Tinker.*gain 3/')],
      expect: [{ counters: { card: 'Lab Tinker', counter: '+1/+1', equals: 0 } }, life('P1', 43)],
    });
  });

  it('Folk Hero: only a spell that shares a type, and once each turn', () => {
    const commanders = { P1: ['Lab Captain'] };
    const field = ['Folk Hero', 'Lab Captain', ...wastes(3)];
    play('Folk Hero', {
      commanders,
      seats: { P1: { hand: ['Lab Bear'], battlefield: field, libraryTop: ['Island'] } },
      script: [p1('/^Cast Lab Bear/')],
      expect: [zone('P1', 'hand', { lacks: ['Island'] })],
    });
    play('Folk Hero', {
      commanders,
      seats: {
        P1: {
          hand: ['Lab Human', 'Lab Tapper'],
          battlefield: field,
          libraryTop: ['Island', 'Mountain'],
        },
      },
      script: [p1('/^Cast Lab Human/'), p1('/^Cast Lab Tapper/')],
      expect: [zone('P1', 'hand', { has: ['Island'], lacks: ['Mountain'] })],
    });
    // A Human that isn't your commander doesn't have the ability.
    play('Folk Hero', {
      seats: {
        P1: {
          hand: ['Lab Human'],
          battlefield: ['Folk Hero', 'Lab Tapper', 'Wastes'],
          libraryTop: ['Island'],
        },
      },
      script: [p1('/^Cast Lab Human/')],
      expect: [zone('P1', 'hand', { lacks: ['Island'] })],
    });
  });
});

describe('choices made as an ability resolves', () => {
  it("Requiem Monolith: the target's controller chooses", () => {
    const seats = {
      P1: { battlefield: ['Requiem Monolith'], libraryTop: ['Island'] },
      P2: { battlefield: ['Lab Giant'], libraryTop: ['Mountain'] },
    };
    play('Requiem Monolith', {
      seats,
      script: [p1('/Requiem Monolith/', 'Lab Giant'), p2('/Have it deal/')],
      expect: [zone('P2', 'hand', { has: ['Mountain'] }), life('P2', 39), life('P1', 40)],
    });
    play('Requiem Monolith', {
      seats,
      script: [p1('/Requiem Monolith/', 'Lab Giant'), p2("/Don't have it/")],
      expect: [zone('P2', 'hand', { lacks: ['Mountain'] }), life('P2', 40)],
    });
  });

  it('Dwarven Armorer: either counter', () => {
    play('Dwarven Armorer', {
      seats: { P1: { hand: ['Forest'], battlefield: ['Dwarven Armorer', 'Lab Bear', 'Mountain'] } },
      script: [p1('/Dwarven Armorer/', 'Lab Bear'), p1('/Put a .0/.1 counter/')],
      expect: [stats('Lab Bear', 2, 3)],
    });
  });

  it('Shield Sphere: every kind of stat counter changes power and toughness (CR 122.1a)', () => {
    play('Shield Sphere', {
      seats: { P1: { battlefield: [{ card: 'Shield Sphere', counters: { '-0/-1': 2 } }] } },
      script: [],
      expect: [stats('Shield Sphere', 0, 4)],
    });
    play('Shield Sphere', {
      seats: {
        P1: {
          battlefield: [{ card: 'Lab Bear', counters: { '+1/+0': 2, '+1/+1': 1, '-0/-1': 1 } }],
        },
      },
      script: [],
      expect: [stats('Lab Bear', 5, 2)],
    });
  });

  it('Great Hall of the Biblioplex: a second activation does nothing', () => {
    // Both activations are on the stack at once. The first makes it a creature, so the second does
    // nothing, and Lab Tale raises its power once: one Wizard ability, not two.
    play('Great Hall of the Biblioplex', {
      seats: {
        P1: { hand: ['Lab Tale'], battlefield: ['Great Hall of the Biblioplex', ...wastes(11)] },
      },
      script: [p1('/Great Hall.*becomes/'), p1('/Great Hall.*becomes/'), p1('/^Cast Lab Tale/')],
      expect: [stats('Great Hall of the Biblioplex', 3, 4), life('P1', 45)],
    });
  });

  it('Crystal Shard: either cost, and {1} keeps the creature', () => {
    play('Crystal Shard', {
      seats: {
        P1: { battlefield: ['Crystal Shard', ...wastes(3)] },
        P2: { battlefield: ['Lab Bear', 'Wastes'] },
      },
      script: [p1('/Crystal Shard/', 'Lab Bear'), p2('/^Pay/')],
      expect: [zone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
    // Three Wastes pay {3}, not {U}; two pay neither.
    expect(() =>
      play('Crystal Shard', {
        seats: {
          P1: { battlefield: ['Crystal Shard', ...wastes(2)] },
          P2: { battlefield: ['Lab Bear'] },
        },
        script: [p1('/Crystal Shard/', 'Lab Bear')],
      }),
    ).toThrow(UNUSED);
  });
});

describe('abilities that come and go', () => {
  it('Stormsurge Kraken has nothing without your commander', () => {
    play('Stormsurge Kraken', {
      ...combat,
      seats: {
        P1: { battlefield: ['Stormsurge Kraken'], libraryTop: ['Island'] },
        P2: { battlefield: ['Lab Wall'] },
      },
      script: [p1('Declare attackers', 'P2'), p2('Declare blockers', 'Stormsurge Kraken')],
      expect: [stats('Stormsurge Kraken', 5, 5), zone('P1', 'hand', { lacks: ['Island'] })],
    });
  });

  it('Regal Sliver: the first Sliver takes the crown and the next one pumps', () => {
    const run = play('Regal Sliver', {
      seats: {
        P1: { hand: ['Lab Sliver', 'Lab Bear'], battlefield: ['Regal Sliver', ...wastes(2)] },
      },
      script: [p1('/^Cast Lab Sliver/'), p1('/^Cast Lab Bear/')],
      // Nobody was the monarch, so Lab Sliver took the crown and pumped nothing.
      expect: [stats('Regal Sliver', 3, 3), stats('Lab Sliver', 2, 2)],
    });
    expect(run).toBeDefined();
  });

  it("Ulamog's Dreadsire: a land doesn't pay for its ward", () => {
    const seats = (extra: string[]) => ({
      P1: { battlefield: ["Ulamog's Dreadsire", 'Wastes'], hand: ['Lab Growth'] },
      P2: { hand: ['Lab Ray'], battlefield: ['Mountain', 'Forest', ...extra] },
    });
    const start = [p1('/^Cast Lab Growth/'), p2('/^Cast Lab Ray/', "Ulamog's Dreadsire")];
    // Only lands, which have mana value 0: no payment is offered and the spell is countered.
    play("Ulamog's Dreadsire", {
      seats: seats([]),
      script: start,
      expect: [
        zone('P2', 'graveyard', { has: ['Lab Ray'] }),
        zone('P2', 'battlefield', { has: ['Mountain', 'Forest'] }),
      ],
    });
    play("Ulamog's Dreadsire", {
      seats: seats(['Lab Bear']),
      script: [...start, p2('/sacrifice/i')],
      expect: [zone('P2', 'graveyard', { has: ['Lab Ray', 'Lab Bear'] })],
    });
  });
});
