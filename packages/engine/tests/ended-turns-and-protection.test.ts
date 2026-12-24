/**
 * Effects that end the turn, mana abilities only their controller activates by hand, protection
 * from everything, protection that spares Auras, untargetable graveyards and a graveyard ability
 * with a conditional discount.
 *
 * - 724.1: ending the turn exiles the stack, removes everything from combat and skips straight to
 *   the cleanup step, so "at the beginning of the end step" abilities don't trigger.
 * - 702.16j and 702.16n: protection from everything, and "this effect doesn't remove Auras".
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(
      new URL('./fixtures/ended-turns-and-protection-oracle.json', import.meta.url),
      'utf8',
    ),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

const card = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, power: string, oracleText = '', manaCost = '{1}') => ({
  ...card(name, 'Creature — Bear', oracleText, manaCost),
  power,
  toughness: power,
});
const support = [
  creature('Lab Bear', '2'),
  creature('Lab Ogre', '4'),
  creature('Lab Green Bear', '2', '', '{G}'),
  { ...creature('Lab Captain', '2'), typeLine: 'Legendary Creature — Human' },
  {
    ...card('Lab Sage', 'Legendary Planeswalker — Sage', '+1: You gain 1 life.'),
    loyalty: '4',
  },
  creature('Lab Mourner', '2', 'When Lab Mourner dies, you gain 3 life.'),
  creature('Lab Exile', '2', 'When Lab Exile leaves the battlefield, you gain 3 life.'),
  card('Lab Clock', 'Enchantment', 'At the beginning of your end step, you gain 5 life.'),
  card('Lab Echo', 'Enchantment', 'Whenever you cast a spell, you gain 2 life.'),
  card('Lab Surge', 'Sorcery', 'Target creature gets +3/+3 until end of turn.'),
  card('Lab Gift', 'Sorcery', 'You gain 3 life.'),
  card('Lab Quick Gift', 'Instant', 'You gain 3 life.'),
  card('Lab Green Flash', 'Instant', 'You gain 3 life.', '{G}'),
  card('Lab Green Gift', 'Sorcery', 'You gain 3 life.', '{G}'),
  card('Lab Green Pair', 'Sorcery', 'You gain 3 life.', '{G}{G}'),
  card('Lab Large Gift', 'Sorcery', 'You gain 3 life.', '{2}{R}'),
  card('Lab Colored Gift', 'Sorcery', 'You gain 3 life.', '{1}{G}'),
  card('Lab Open Gift', 'Sorcery', 'You gain X life.', '{X}{G}'),
  card('Lab Zap', 'Sorcery', 'Lab Zap deals 3 damage to target creature.'),
  card('Lab Green Zap', 'Sorcery', 'Lab Green Zap deals 3 damage to target creature.', '{G}'),
  card('Lab Quake', 'Sorcery', 'Lab Quake deals 3 damage to each creature.'),
  card('Lab Regrowth', 'Sorcery', 'Return target card from your graveyard to your hand.'),
  card('Lab Recall', 'Sorcery', 'Return a card from your graveyard to your hand.'),
  card(
    'Lab Green Mark',
    'Enchantment — Aura',
    'Enchant creature\nEnchanted creature gets +1/+1.',
    '{G}',
  ),
  card('Lab Shield', 'Enchantment', 'Creatures you control have protection from green.'),
  card('Lab Archive', 'Enchantment', 'Whenever you discard a card, you gain 1 life.'),
  card('Lab Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+1.\nEquip {1}'),
  card('Lab Orrery', 'Artifact', 'You may cast spells as though they had flash.'),
  card('Lab Cave', 'Land', '{T}: Add {C}.'),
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

type SeatName = 'P1' | 'P2';
type ZoneName = 'battlefield' | 'graveyard' | 'hand' | 'exile' | 'library';
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: SeatName, choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = (choose: string, targets?: string[]) => step('P1', choose, targets);
const p2 = (choose: string, targets?: string[]) => step('P2', choose, targets);
const zone = (player: SeatName, name: ZoneName, facts: { has?: string[]; lacks?: string[] }) => ({
  zone: { player, zone: name, ...facts },
});
const life = (player: SeatName, equals: number) => ({ life: { player, equals } });
const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const on = (player: SeatName, card: string, host: string) => ({
  card,
  attachedTo: { player, card: host },
});
const fullTurn = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
} as const;

const reads = (oracleText: string, typeLine = 'Enchantment') =>
  interpretCard({
    ...(pins.find(({ name }) => name === 'Ground Seal') as OracleCard),
    name: 'Lab Reader',
    typeLine,
    oracleText,
    manaCost: '{1}',
  }).modeled;

/** Whether a script that uses every listed step can be played at all. */
const plays = (card: string, spec: Play): (() => void) => {
  return () => void play(card, spec);
};

describe('ended turns, manual mana and protection', () => {
  it.each(pins.map((pin) => [pin.name, pin] as const))('reads all of %s', (_name, pin) => {
    const definition = interpretCard(pin);
    expect(definition.unmodeledReasons).toEqual([]);
    expect(definition.modeled).toBe(true);
  });

  it('refuses close wordings', () => {
    expect(reads("Cards in graveyards can't be the targets of spells or abilities.")).toBe(true);
    expect(reads("Creature cards in graveyards can't be the targets of spells.")).toBe(false);
    expect(reads("Creatures you control get +1/+1. This effect doesn't remove Auras.")).toBe(false);
    expect(reads("Creatures you control have flying. This effect doesn't remove Auras.")).toBe(
      false,
    );
    expect(reads('Put a -0/-1 counter on target creature: Add {G}.')).toBe(false);
  });
});

describe('ending the turn', () => {
  it('Sundial of the Infinite: the end step and its triggers are skipped', () => {
    play('Sundial of the Infinite', {
      seats: { P1: { battlefield: ['Sundial of the Infinite', 'Lab Clock', 'Wastes'] } },
      script: [p1('/^Sundial of the Infinite/')],
      ...fullTurn,
      expect: [life('P1', 40), { event: { type: 'turnEndedEarly', count: 1 } }],
    });
  });

  it('Sundial of the Infinite: only during your turn', () => {
    expect(
      plays('Sundial of the Infinite', {
        turn: { player: 'P2' },
        seats: { P1: { battlefield: ['Sundial of the Infinite', 'Wastes'] } },
        script: [p1('/^Sundial of the Infinite/')],
        ...fullTurn,
      }),
    ).toThrow(/unused step/);
  });

  it('Time Stop: exiles the whole stack, itself included, and damage and bonuses wear off', () => {
    play('Time Stop', {
      seats: {
        P1: {
          hand: ['Lab Surge', 'Lab Large Gift'],
          battlefield: ['Lab Bear', ...many('Mountain', 4)],
        },
        P2: { hand: ['Time Stop'], battlefield: many('Island', 6) },
      },
      script: [
        p1('/^Cast Lab Surge/', ['Lab Bear']),
        p1('/^Cast Lab Large Gift/'),
        p2('/^Cast Time Stop/'),
      ],
      ...fullTurn,
      expect: [
        life('P1', 40),
        stats('Lab Bear', 2, 2),
        zone('P1', 'exile', { has: ['Lab Large Gift'] }),
        zone('P1', 'graveyard', { lacks: ['Lab Large Gift'] }),
        zone('P2', 'exile', { has: ['Time Stop'] }),
        zone('P2', 'graveyard', { lacks: ['Time Stop'] }),
      ],
    });
  });

  it('Time Stop: attackers deal no damage once the turn ends in combat', () => {
    play('Time Stop', {
      seats: {
        P1: { battlefield: ['Lab Ogre', 'Lab Clock'] },
        P2: { hand: ['Time Stop'], battlefield: many('Island', 6) },
      },
      script: [p1('Declare attackers', ['P2']), p2('/^Cast Time Stop/')],
      ...fullTurn,
      expect: [life('P2', 40), life('P1', 40), { tapped: { card: 'Lab Ogre', equals: true } }],
    });
  });

  it('Time Stop: a trigger already on the stack never resolves', () => {
    play('Time Stop', {
      seats: {
        P1: { hand: ['Lab Gift'], battlefield: ['Lab Echo', 'Wastes'] },
        P2: { hand: ['Time Stop'], battlefield: many('Island', 6) },
      },
      script: [p1('/^Cast Lab Gift/'), p2('/^Cast Time Stop/')],
      expect: [life('P1', 40), zone('P1', 'exile', { has: ['Lab Gift'] })],
    });
  });

  it('Time Stop: the next player’s turn follows as usual', () => {
    play('Time Stop', {
      seats: {
        P1: { hand: ['Time Stop'], battlefield: many('Island', 6) },
        P2: { hand: ['Lab Gift'], battlefield: ['Wastes'] },
      },
      script: [p1('/^Cast Time Stop/'), p2('/^Cast Lab Gift/')],
      continue: { throughPrecombatMains: 1 },
      expect: [life('P2', 43)],
    });
  });

  it('Ultima: waiting dies triggers are gone, and one from the cleanup discard still resolves', () => {
    play('Ultima', {
      seats: {
        P1: {
          hand: ['Ultima', ...many('Plains', 8)],
          battlefield: [
            'Lab Mourner',
            'Lab Clock',
            'Lab Archive',
            'Lab Blade',
            ...many('Plains', 5),
          ],
        },
        P2: { battlefield: ['Lab Ogre'] },
      },
      script: [p1('/^Cast Ultima/'), p1('/Plains/')],
      ...fullTurn,
      expect: [
        // Nothing from Lab Mourner (CR 724.1a) or Lab Clock; one from Lab Archive.
        life('P1', 41),
        zone('P1', 'exile', { has: ['Ultima'] }),
        zone('P1', 'graveyard', { has: ['Lab Mourner', 'Lab Blade', 'Plains'] }),
        zone('P2', 'graveyard', { has: ['Lab Ogre'] }),
      ],
    });
  });

  it("Day's Undoing: ends your own turn and is exiled", () => {
    play("Day's Undoing", {
      seats: {
        P1: {
          hand: ["Day's Undoing", 'Lab Bear'],
          graveyard: ['Lab Ogre'],
          battlefield: ['Lab Clock', ...many('Island', 3)],
        },
      },
      script: [p1("/^Cast Day's Undoing/")],
      ...fullTurn,
      expect: [
        life('P1', 40),
        zone('P1', 'exile', { has: ["Day's Undoing"] }),
        zone('P1', 'graveyard', { lacks: ['Lab Ogre', "Day's Undoing"] }),
        { event: { type: 'turnEndedEarly', count: 1 } },
      ],
    });
  });

  it('Obeka, Brute Chronologist: the player whose turn it is chooses', () => {
    const seats = {
      P1: { battlefield: ['Obeka, Brute Chronologist'] },
      P2: { battlefield: ['Lab Clock'] },
    };
    play('Obeka, Brute Chronologist', {
      turn: { player: 'P2' },
      seats,
      script: [p1('/^Obeka, Brute Chronologist/'), p2('/^End the turn/')],
      ...fullTurn,
      expect: [life('P2', 40)],
    });
    play('Obeka, Brute Chronologist', {
      turn: { player: 'P2' },
      seats,
      script: [p1('/^Obeka, Brute Chronologist/'), p2("/^Don't end the turn/")],
      ...fullTurn,
      expect: [life('P2', 45), { event: { type: 'turnEndedEarly', count: 0 } }],
    });
  });
});

describe('mana abilities activated by hand', () => {
  it('Wall of Roots: once each turn, for a -0/-1 counter', () => {
    play('Wall of Roots', {
      manualMana: ['P1'],
      seats: { P1: { hand: ['Lab Green Gift'], battlefield: ['Wall of Roots'] } },
      script: [p1('/^Wall of Roots/'), p1('/^Cast Lab Green Gift/')],
      expect: [life('P1', 43), stats('Wall of Roots', 0, 4)],
    });
    expect(
      plays('Wall of Roots', {
        manualMana: ['P1'],
        seats: { P1: { hand: ['Lab Green Pair'], battlefield: ['Wall of Roots'] } },
        script: [p1('/^Wall of Roots/'), p1('/^Wall of Roots/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Wall of Roots: again on the next player’s turn', () => {
    play('Wall of Roots', {
      manualMana: ['P1'],
      seats: { P1: { hand: many('Lab Green Flash', 2), battlefield: ['Wall of Roots'] } },
      script: [
        p1('/^Wall of Roots/'),
        p1('/^Cast Lab Green Flash/'),
        p1('/^Wall of Roots/'),
        p1('/^Cast Lab Green Flash/'),
      ],
      continue: { throughPrecombatMains: 1 },
      expect: [life('P1', 46), stats('Wall of Roots', 0, 3)],
    });
  });

  it('Wall of Roots: a turn with nothing to spend the mana on isn’t stopped for', () => {
    expect(
      plays('Wall of Roots', {
        manualMana: ['P1'],
        seats: { P1: { hand: ['Lab Large Gift'], battlefield: ['Wall of Roots'] } },
        script: [p1('/^Wall of Roots/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Wall of Roots: automatic payment never puts the counter on it', () => {
    expect(
      plays('Wall of Roots', {
        seats: { P1: { hand: ['Lab Green Gift'], battlefield: ['Wall of Roots'] } },
        script: [p1('/^Cast Lab Green Gift/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Molt Tender: needs a card in your graveyard to exile', () => {
    play('Molt Tender', {
      manualMana: ['P1'],
      seats: {
        P1: { hand: ['Lab Green Gift'], graveyard: ['Lab Bear'], battlefield: ['Molt Tender'] },
      },
      script: [p1('/^Molt Tender.*add .G./i'), p1('/^Cast Lab Green Gift/')],
      expect: [
        life('P1', 43),
        zone('P1', 'exile', { has: ['Lab Bear'] }),
        { tapped: { card: 'Molt Tender', equals: true } },
      ],
    });
    expect(
      plays('Molt Tender', {
        manualMana: ['P1'],
        seats: { P1: { hand: ['Lab Green Gift'], battlefield: ['Molt Tender'] } },
        script: [p1('/^Molt Tender.*add .G./i')],
      }),
    ).toThrow(/unused step/);
  });

  it("Titans' Nest: the mana casts only a colored spell without {X}", () => {
    const seats = (spell: string) => ({
      P1: {
        hand: [spell],
        graveyard: ['Lab Bear', 'Lab Ogre'],
        battlefield: ["Titans' Nest", 'Forest'],
      },
    });
    const nest = p1("/^Titans' Nest/");
    play("Titans' Nest", {
      manualMana: ['P1'],
      seats: seats('Lab Colored Gift'),
      script: [nest, p1('/Lab Bear/'), p1('/^Cast Lab Colored Gift/')],
      expect: [life('P1', 43), zone('P1', 'exile', { has: ['Lab Bear'] })],
    });
    // A colorless spell, then an {X} spell with X = 1: neither can be paid for with it.
    expect(
      plays("Titans' Nest", {
        manualMana: ['P1'],
        seats: { P1: { ...seats('Lab Gift').P1, battlefield: ["Titans' Nest"] } },
        script: [nest, p1('/Lab Bear/'), p1('/^Cast Lab Gift/')],
      }),
    ).toThrow(/unused step/);
    expect(
      plays("Titans' Nest", {
        manualMana: ['P1'],
        seats: seats('Lab Open Gift'),
        script: [nest, p1('/Lab Bear/'), p1('/^Cast Lab Open Gift.*X ?= ?1/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Grinning Ignus: only as a sorcery, and back to its owner’s hand', () => {
    play('Grinning Ignus', {
      manualMana: ['P1'],
      seats: {
        P1: { hand: ['Lab Large Gift'], battlefield: ['Grinning Ignus', 'Mountain'] },
      },
      script: [p1('/^Mountain/'), p1('/^Grinning Ignus/'), p1('/^Cast Lab Large Gift/')],
      expect: [life('P1', 43), zone('P1', 'hand', { has: ['Grinning Ignus'] })],
    });
    expect(
      plays('Grinning Ignus', {
        manualMana: ['P1'],
        turn: { player: 'P2' },
        seats: {
          P1: { hand: ['Lab Quick Gift'], battlefield: ['Grinning Ignus', 'Mountain'] },
        },
        script: [p1('/^Mountain/'), p1('/^Grinning Ignus/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Pili-Pala: only while it is tapped, and it untaps', () => {
    play('Pili-Pala', {
      manualMana: ['P1'],
      seats: {
        P1: {
          hand: ['Lab Green Gift'],
          battlefield: [{ card: 'Pili-Pala', tapped: true }, ...many('Wastes', 2)],
        },
      },
      script: [
        p1('/^Wastes/'),
        p1('/^Wastes/'),
        p1('/^Pili-Pala.*add .G./i'),
        p1('/^Cast Lab Green Gift/'),
      ],
      expect: [life('P1', 43), { tapped: { card: 'Pili-Pala', equals: false } }],
    });
    expect(
      plays('Pili-Pala', {
        manualMana: ['P1'],
        seats: {
          P1: { hand: ['Lab Quick Gift'], battlefield: ['Pili-Pala', ...many('Wastes', 2)] },
        },
        script: [p1('/^Wastes/'), p1('/^Wastes/'), p1('/^Pili-Pala.*add .G./i')],
      }),
    ).toThrow(/unused step/);
  });
});

describe('protection', () => {
  const commanders = { P1: ['Lab Captain'] };

  it('Vexilus Praetor: your commander can’t be targeted, damaged or equipped, colorless or not', () => {
    const board = ['Vexilus Praetor', 'Lab Captain', 'Lab Blade', ...many('Wastes', 2)];
    for (const step of [
      p1('/^Cast Lab Zap/', ['Lab Captain']),
      p1('/^Lab Blade/', ['Lab Captain']),
    ])
      expect(
        plays('Vexilus Praetor', {
          commanders,
          seats: { P1: { hand: ['Lab Zap'], battlefield: board } },
          script: [step],
        }),
      ).toThrow();
    play('Vexilus Praetor', {
      commanders,
      seats: { P1: { hand: ['Lab Quake'], battlefield: board } },
      script: [p1('/^Cast Lab Quake/')],
      expect: [zone('P1', 'battlefield', { has: ['Lab Captain', 'Vexilus Praetor'] })],
    });
  });

  it('Vexilus Praetor: Auras and Equipment already on your commander come off', () => {
    play('Vexilus Praetor', {
      commanders,
      seats: {
        P1: {
          hand: ['Vexilus Praetor'],
          battlefield: [
            'Lab Captain',
            on('P1', 'Lab Blade', 'Lab Captain'),
            on('P1', 'Lab Green Mark', 'Lab Captain'),
            ...many('Plains', 4),
          ],
        },
      },
      script: [p1('/^Cast Vexilus Praetor/')],
      expect: [
        stats('Lab Captain', 2, 2),
        zone('P1', 'battlefield', { has: ['Lab Blade'] }),
        zone('P1', 'graveyard', { has: ['Lab Green Mark'] }),
      ],
    });
  });

  it('Vexilus Praetor: nothing can block your commander, and other creatures aren’t protected', () => {
    play('Vexilus Praetor', {
      commanders,
      seats: {
        P1: { battlefield: ['Vexilus Praetor', 'Lab Captain'] },
        P2: { battlefield: ['Lab Ogre'] },
      },
      script: [p1('Declare attackers', ['__no_attack__', 'P2'])],
      ...fullTurn,
      expect: [life('P2', 38)],
    });
    play('Vexilus Praetor', {
      commanders,
      seats: {
        P1: {
          hand: ['Lab Zap'],
          battlefield: ['Vexilus Praetor', 'Lab Captain', 'Lab Bear', 'Wastes'],
        },
      },
      script: [p1('/^Cast Lab Zap/', ['Lab Bear'])],
      expect: [zone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
  });

  it('Vexilus Praetor: a planeswalker commander is protected too', () => {
    const run = play('Vexilus Praetor', {
      commanders: { P1: ['Lab Sage'] },
      seats: { P1: { battlefield: ['Vexilus Praetor', 'Lab Sage'] } },
      script: [],
      expect: [zone('P1', 'battlefield', { has: ['Lab Sage'] })],
    });
    expect(JSON.stringify(run.engine.getState())).toContain('Lab Sage');
  });

  it('Spectra Ward: Auras already on the creature stay, a colored one can’t join them', () => {
    play('Spectra Ward', {
      seats: {
        P1: {
          hand: ['Spectra Ward'],
          battlefield: ['Lab Bear', on('P1', 'Lab Green Mark', 'Lab Bear'), ...many('Plains', 5)],
        },
      },
      script: [p1('/^Cast Spectra Ward/', ['Lab Bear'])],
      expect: [
        stats('Lab Bear', 5, 5),
        zone('P1', 'battlefield', { has: ['Lab Green Mark', 'Spectra Ward'] }),
      ],
    });
    expect(
      plays('Spectra Ward', {
        seats: {
          P1: {
            hand: ['Lab Green Mark'],
            battlefield: ['Lab Bear', 'Lab Ogre', on('P1', 'Spectra Ward', 'Lab Bear'), 'Forest'],
          },
        },
        script: [p1('/^Cast Lab Green Mark/', ['Lab Bear'])],
      }),
    ).toThrow();
  });

  it('Spectra Ward: another effect’s protection from green removes a green Aura as usual', () => {
    play('Spectra Ward', {
      seats: {
        P1: {
          hand: ['Lab Shield'],
          battlefield: [
            'Lab Bear',
            on('P1', 'Lab Green Mark', 'Lab Bear'),
            on('P1', 'Spectra Ward', 'Lab Bear'),
            'Wastes',
          ],
        },
      },
      script: [p1('/^Cast Lab Shield/')],
      expect: [
        stats('Lab Bear', 4, 4),
        zone('P1', 'graveyard', { has: ['Lab Green Mark'] }),
        zone('P1', 'battlefield', { has: ['Spectra Ward'] }),
      ],
    });
  });

  it('Spectra Ward: a colorless source still gets through', () => {
    play('Spectra Ward', {
      seats: {
        P1: {
          hand: ['Lab Zap'],
          battlefield: ['Lab Bear', 'Lab Ogre', on('P1', 'Spectra Ward', 'Lab Bear'), 'Wastes'],
        },
      },
      script: [p1('/^Cast Lab Zap/', ['Lab Bear'])],
      expect: [zone('P1', 'battlefield', { has: ['Lab Bear'] }), stats('Lab Bear', 4, 4)],
    });
    expect(
      plays('Spectra Ward', {
        seats: {
          P1: {
            hand: ['Lab Green Zap'],
            battlefield: ['Lab Bear', 'Lab Ogre', on('P1', 'Spectra Ward', 'Lab Bear'), 'Forest'],
          },
        },
        script: [p1('/^Cast Lab Green Zap/', ['Lab Bear'])],
      }),
    ).toThrow();
  });
});

describe('graveyards', () => {
  it('Ground Seal: no card in a graveyard can be a target, but one can still be chosen', () => {
    expect(
      plays('Ground Seal', {
        seats: {
          P1: {
            hand: ['Lab Regrowth'],
            graveyard: ['Lab Bear'],
            battlefield: ['Ground Seal', 'Wastes'],
          },
        },
        script: [p1('/^Cast Lab Regrowth/')],
      }),
    ).toThrow(/unused step/);
    play('Ground Seal', {
      seats: {
        P1: {
          hand: ['Lab Recall'],
          graveyard: ['Lab Bear'],
          battlefield: ['Ground Seal', 'Wastes'],
        },
      },
      script: [p1('/^Cast Lab Recall/')],
      expect: [zone('P1', 'hand', { has: ['Lab Bear'] })],
    });
  });

  it('Ground Seal: a spell whose graveyard target became illegal does nothing', () => {
    play('Ground Seal', {
      seats: {
        P1: {
          hand: ['Lab Regrowth', 'Ground Seal'],
          graveyard: ['Lab Bear'],
          battlefield: ['Lab Orrery', ...many('Forest', 3)],
        },
      },
      script: [p1('/^Cast Lab Regrowth/', ['Lab Bear']), p1('/^Cast Ground Seal/')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Regrowth'] })],
    });
  });

  it('Razorlash Transmogrant: {4} less with four nonbasic lands across the table', () => {
    const swamps = many('Swamp', 2);
    play('Razorlash Transmogrant', {
      seats: {
        P1: { graveyard: ['Razorlash Transmogrant'], battlefield: swamps },
        P2: { battlefield: many('Lab Cave', 4) },
      },
      script: [p1('/^Razorlash Transmogrant/')],
      expect: [stats('Razorlash Transmogrant', 4, 2)],
    });
    for (const lands of [many('Lab Cave', 3), [...many('Lab Cave', 3), 'Swamp']])
      expect(
        plays('Razorlash Transmogrant', {
          seats: {
            P1: { graveyard: ['Razorlash Transmogrant'], battlefield: swamps },
            P2: { battlefield: lands },
          },
          script: [p1('/^Razorlash Transmogrant/')],
        }),
      ).toThrow(/unused step/);
  });

  it('Razorlash Transmogrant: full price otherwise, and your own lands don’t count', () => {
    const spec = (caves: number): Play => ({
      seats: {
        P1: {
          graveyard: ['Razorlash Transmogrant'],
          battlefield: [...many('Lab Cave', caves), ...many('Swamp', 2)],
        },
      },
      script: [p1('/^Razorlash Transmogrant/')],
      expect: [stats('Razorlash Transmogrant', 4, 2)],
    });
    play('Razorlash Transmogrant', spec(4));
    expect(plays('Razorlash Transmogrant', { ...spec(3), expect: [] })).toThrow(/unused step/);
  });
});
