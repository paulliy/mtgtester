/**
 * Abilities that are rules a permanent is given by another one, and draws replaced by something
 * other than more draws: what each does past its plain case.
 *
 * - 613.1f: a granted ability arrives in layer 6, so a later "loses all abilities" takes it away.
 * - 614.5: a replacement applies once to an event, so the draw inside one isn't replaced again.
 * - 614.11: a card draw is replaced one card at a time, even with an empty library.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { GameContext } from '../src/state/types';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { visibleLibraryTops } from '../src/view/library-top';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(
      new URL('./fixtures/granted-rules-and-draws-oracle.json', import.meta.url),
      'utf8',
    ),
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
const card = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const captain = (name: string, oracleText = '') => ({
  ...creature(name, 'Human Knight', '2', oracleText),
  typeLine: 'Legendary Creature — Human Knight',
});
const support = [
  creature('Lab Bear', 'Bear'),
  creature('Lab Ogre', 'Ogre', '4'),
  creature('Lab Human', 'Human', '1'),
  creature('Lab Healer', 'Elf', '1', '{T}: You gain 1 life.'),
  { ...creature('Lab Wyrm', 'Dragon', '4'), manaCost: '{3}' },
  captain('Lab Captain'),
  captain('Lab Marshal'),
  captain('Lab Drummer', '{T}: You gain 1 life.'),
  card('Lab Rock', 'Artifact', '{T}: Add {C}.'),
  card('Lab Muster', 'Sorcery', 'Create a 1/1 white Soldier creature token.'),
  card('Lab Peek', 'Sorcery', 'Draw a card.'),
  card('Lab Study', 'Sorcery', 'Draw two cards.'),
  card('Lab Gift', 'Sorcery', 'Target player draws a card.'),
  card('Lab Ledger', 'Enchantment', 'Whenever you draw a card, you gain 1 life.'),
  card('Lab Zap', 'Sorcery', 'Destroy target creature.'),
  card('Lab Hush', 'Sorcery', 'Target creature loses all abilities until end of turn.'),
  card('Lab Jab', 'Sorcery', 'Lab Jab deals 3 damage to target player.'),
  card('Lab Growth', 'Sorcery', 'You gain 3 life.', '{G}'),
  card('Lab Garden', 'Enchantment', 'Creatures you control have "{T}: You gain 1 life."'),
  card('Lab Turret', 'Artifact', '{1}: Lab Turret deals 3 damage to target player.'),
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

const wastes = (count: number) => Array<string>(count).fill('Wastes');
const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1' as const,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p2 = (choose: string, targets?: string[]) => ({
  ...p1(choose, targets),
  player: 'P2' as const,
});
const zone = (
  player: 'P1' | 'P2' | 'P3',
  name: 'battlefield' | 'graveyard' | 'hand' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone: name, ...facts } });
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });

const commander = { commanders: { P1: ['Lab Captain'] } };
const fullTurn = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
} as const;

const reads = (oracleText: string) =>
  interpretCard({
    ...(pins[0] as OracleCard),
    name: 'Lab Reader',
    typeLine: 'Enchantment',
    oracleText,
    manaCost: '{1}',
  }).modeled;

describe('granted rules and replaced draws', () => {
  it.each(pins.map((pin) => [pin.name, pin] as const))('reads all of %s', (_name, pin) => {
    const definition = interpretCard(pin);
    expect(definition.unmodeledReasons).toEqual([]);
    expect(definition.modeled).toBe(true);
  });

  it('refuses rules a permanent can’t be given yet, and close draw wordings', () => {
    // A cost of the creature's own spell, and a static the engine reads off the printed card.
    expect(reads('Commander creatures you own have "This spell costs {2} less to cast."')).toBe(
      false,
    );
    expect(reads('Commander creatures you own have "You have hexproof."')).toBe(false);
    expect(reads('Commander creatures you own have "Creatures you control have flying."')).toBe(
      false,
    );
    expect(
      reads(
        'The first time an opponent would draw a card each turn, they draw four cards instead.',
      ),
    ).toBe(false);
    expect(
      reads('If you would draw a card, exile the top two cards of your library instead.'),
    ).toBe(false);
    expect(
      reads(
        'If you would draw a card, you may instead choose artifact or nonartifact and reveal cards from the top of your library until you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom of your library in any order.',
      ),
    ).toBe(false);
  });
});

describe('rules given to a commander', () => {
  it('Inspiring Leader: only tokens, only yours, and only with the commander out', () => {
    play('Inspiring Leader', {
      ...commander,
      seats: {
        P1: {
          hand: ['Lab Muster', 'Lab Zap'],
          battlefield: ['Inspiring Leader', 'Lab Captain', 'Lab Bear', ...wastes(2)],
        },
      },
      script: [p1('/^Cast Lab Muster/'), p1('/^Cast Lab Zap/', ['Lab Captain'])],
      expect: [
        { stats: { card: 'Soldier', power: 1, toughness: 1 } },
        { stats: { card: 'Lab Bear', power: 2, toughness: 2 } },
      ],
    });
    play('Inspiring Leader', {
      ...commander,
      seats: {
        P1: { battlefield: ['Inspiring Leader', 'Lab Captain'] },
        P2: { hand: ['Lab Muster'], battlefield: ['Wastes'] },
      },
      turn: { player: 'P2' },
      script: [p2('/^Cast Lab Muster/')],
      expect: [{ stats: { card: 'Soldier', power: 1, toughness: 1, player: 'P2' } }],
    });
  });

  it('Inspiring Leader: a commander that loses its abilities', () => {
    play('Inspiring Leader', {
      ...commander,
      seats: {
        P1: {
          hand: ['Lab Muster', 'Lab Hush'],
          battlefield: ['Inspiring Leader', 'Lab Captain', ...wastes(2)],
        },
      },
      script: [p1('/^Cast Lab Muster/'), p1('/^Cast Lab Hush/', ['Lab Captain'])],
      expect: [{ stats: { card: 'Soldier', power: 1, toughness: 1 } }],
    });
  });

  it('Acolyte of Bahamut: the second Dragon costs full price', () => {
    expect(() =>
      play('Acolyte of Bahamut', {
        ...commander,
        seats: {
          P1: {
            hand: ['Lab Wyrm', 'Lab Wyrm'],
            battlefield: ['Acolyte of Bahamut', 'Lab Captain', ...wastes(3)],
          },
        },
        script: [p1('/^Cast Lab Wyrm/'), p1('/^Cast Lab Wyrm/')],
      }),
    ).toThrow(/unused step/);
    play('Acolyte of Bahamut', {
      ...commander,
      seats: {
        P1: {
          hand: ['Lab Wyrm', 'Lab Wyrm'],
          battlefield: ['Acolyte of Bahamut', 'Lab Captain', ...wastes(4)],
        },
      },
      script: [p1('/^Cast Lab Wyrm/'), p1('/^Cast Lab Wyrm/')],
      expect: [zone('P1', 'hand', { lacks: ['Lab Wyrm'] })],
    });
  });

  it('Acolyte of Bahamut: no commander, no discount', () => {
    expect(() =>
      play('Acolyte of Bahamut', {
        ...commander,
        seats: {
          P1: { hand: ['Lab Wyrm'], battlefield: ['Acolyte of Bahamut', 'Lab Bear', 'Wastes'] },
        },
        script: [p1('/^Cast Lab Wyrm/')],
      }),
    ).toThrow(/unused step/);
  });

  it('Tavern Brawler: a land adds nothing and can be played', () => {
    play('Tavern Brawler', {
      ...commander,
      seats: {
        P1: {
          battlefield: ['Tavern Brawler', { card: 'Lab Captain', tapped: true }],
          libraryTop: ['Island'],
        },
      },
      script: [p1('/^Play Island/')],
      continue: { throughPrecombatMains: 4 },
      expect: [zone('P1', 'battlefield', { has: ['Island'] })],
    });
  });

  it('Tavern Brawler: only your own upkeep', () => {
    play('Tavern Brawler', {
      ...commander,
      seats: {
        P1: { battlefield: ['Tavern Brawler', 'Lab Captain'], libraryTop: ['Lab Wyrm'] },
      },
      script: [],
      continue: { throughUpkeeps: 1 },
      expect: [
        zone('P1', 'exile', { lacks: ['Lab Wyrm'] }),
        { stats: { card: 'Lab Captain', power: 2, toughness: 2 } },
      ],
    });
  });

  const drummer = { commanders: { P1: ['Lab Drummer'] } };

  it('Haunted One: a creature that shares no type', () => {
    play('Haunted One', {
      ...drummer,
      seats: {
        P1: {
          hand: ['Lab Zap'],
          battlefield: ['Haunted One', 'Lab Drummer', 'Lab Bear', 'Wastes'],
        },
      },
      script: [p1('/^Lab Drummer/'), p1('/^Cast Lab Zap/', ['Lab Bear'])],
      expect: [
        zone('P1', 'graveyard', { has: ['Lab Bear'] }),
        { stats: { card: 'Lab Drummer', power: 4, toughness: 2 } },
      ],
    });
  });

  it('Haunted One: opponents’ creatures of the type get nothing', () => {
    play('Haunted One', {
      ...drummer,
      seats: {
        P1: { battlefield: ['Haunted One', 'Lab Drummer', 'Lab Human'] },
        P2: { battlefield: ['Lab Human'] },
      },
      script: [p1('/^Lab Drummer/')],
      expect: [
        { stats: { card: 'Lab Human', power: 3, toughness: 1, player: 'P1' } },
        { stats: { card: 'Lab Human', power: 1, toughness: 1, player: 'P2' } },
      ],
    });
  });

  it('Haunted One: a creature with a +1/+1 counter stays dead', () => {
    play('Haunted One', {
      ...drummer,
      seats: {
        P1: {
          hand: ['Lab Zap'],
          battlefield: [
            'Haunted One',
            'Lab Drummer',
            { card: 'Lab Human', counters: { '+1/+1': 1 } },
            'Wastes',
          ],
        },
      },
      script: [p1('/^Lab Drummer/'), p1('/^Cast Lab Zap/', ['Lab Human'])],
      expect: [zone('P1', 'graveyard', { has: ['Lab Human'] })],
    });
  });

  const cultist = ['Dragon Cultist', { card: 'Lab Captain', tapped: true as const }];

  it('Dragon Cultist: two sources that dealt less don’t add up', () => {
    const run = play('Dragon Cultist', {
      ...commander,
      seats: {
        P1: { hand: ['Lab Jab', 'Lab Jab'], battlefield: [...cultist, ...wastes(2)] },
      },
      script: [p1('/^Cast Lab Jab/', ['P2']), p1('/^Cast Lab Jab/', ['P2'])],
      ...fullTurn,
      expect: [life('P2', 34)],
    });
    expect(run.engine.getState().battlefield.some(({ name }) => name === 'Dragon')).toBe(false);
  });

  it('Dragon Cultist: one source’s hits add up', () => {
    play('Dragon Cultist', {
      ...commander,
      seats: { P1: { battlefield: [...cultist, 'Lab Turret', ...wastes(2)] } },
      script: [p1('/^Lab Turret/', ['P2']), p1('/^Lab Turret/', ['P3'])],
      ...fullTurn,
      expect: [life('P2', 37), { stats: { card: 'Dragon', power: 4, toughness: 4 } }],
    });
  });
});

describe('rules given by an Aura or Equipment', () => {
  it('Nerd Rage: nine cards are not enough', () => {
    play('Nerd Rage', {
      seats: {
        P1: {
          hand: Array<string>(9).fill('Lab Rock'),
          battlefield: [
            'Lab Bear',
            { card: 'Nerd Rage', attachedTo: { player: 'P1', card: 'Lab Bear' } },
          ],
        },
      },
      script: [p1('Declare attackers', ['P2'])],
      continue: { throughCombat: true, toPostcombatMain: true },
      expect: [life('P2', 38)],
    });
  });

  it('Nerd Rage: the creature’s controller has no maximum hand size', () => {
    const seats = (host: 'P1' | 'P2') => ({
      P1: {
        hand: Array<string>(9).fill('Lab Rock'),
        battlefield: [
          { card: 'Nerd Rage', attachedTo: { player: host, card: 'Lab Bear' } },
          ...(host === 'P1' ? [{ card: 'Lab Bear', tapped: true as const }] : []),
        ],
      },
      P2: { battlefield: host === 'P2' ? ['Lab Bear'] : [] },
    });
    const kept = play('Nerd Rage', {
      seats: seats('P1'),
      script: [],
      continue: { throughUpkeeps: 1 },
      expect: [zone('P1', 'graveyard', { lacks: ['Lab Rock'] })],
    });
    expect(kept.engine.getState().players[0]?.hand).toHaveLength(9);
  });

  it('Glowcap Lantern: the equipped creature’s controller sees the top card', () => {
    const seen = (attached: boolean) => {
      const run = play('Glowcap Lantern', {
        seats: {
          P1: {
            battlefield: [
              'Lab Bear',
              attached
                ? { card: 'Glowcap Lantern', attachedTo: { player: 'P1', card: 'Lab Bear' } }
                : 'Glowcap Lantern',
            ],
            libraryTop: ['Lab Ogre'],
          },
        },
        script: [],
      });
      return visibleLibraryTops((run.engine as unknown as { ctx: GameContext }).ctx, 'P1').map(
        ({ card: top }) => top.name,
      );
    };
    expect(seen(true)).toEqual(['Lab Ogre']);
    expect(seen(false)).toEqual([]);
  });

  it('Mark of Sakiko: the mana is gone next turn', () => {
    const seats = {
      P1: {
        hand: ['Lab Growth'],
        battlefield: [
          'Lab Bear',
          { card: 'Mark of Sakiko', attachedTo: { player: 'P1' as const, card: 'Lab Bear' } },
        ],
      },
    };
    const run = play('Mark of Sakiko', {
      seats,
      script: [p1('Declare attackers', ['P2'])],
      continue: { ...fullTurn.continue, throughNextTurn: true },
      end: { turn: 5 },
      expect: [life('P2', 38), zone('P1', 'hand', { has: ['Lab Growth'] })],
    });
    expect(JSON.stringify(run.engine.getState().players[0]?.manaPool)).not.toMatch(/[1-9]/);
  });

  const custody = (lands: string[]) => ({
    P1: {
      battlefield: [
        'Lab Ogre',
        { card: 'Custody Battle', attachedTo: { player: 'P1' as const, card: 'Lab Ogre' } },
        ...lands,
      ],
    },
  });

  it('Custody Battle: a land keeps it', () => {
    play('Custody Battle', {
      seats: custody(['Swamp']),
      script: [p1('/^Targets for/', ['P2']), p1('/^Sacrifice Swamp/')],
      continue: { throughUpkeeps: 4 },
      expect: [
        zone('P1', 'battlefield', { has: ['Lab Ogre'] }),
        zone('P1', 'graveyard', { has: ['Swamp'] }),
      ],
    });
  });

  it('Custody Battle: no land to sacrifice', () => {
    play('Custody Battle', {
      seats: custody([]),
      script: [p1('/^Targets for/', ['P3'])],
      continue: { throughUpkeeps: 4 },
      expect: [zone('P3', 'battlefield', { has: ['Lab Ogre'] })],
    });
  });
});

describe('replaced draws', () => {
  it('Abundance: the draw can be kept', () => {
    play('Abundance', {
      seats: {
        P1: {
          hand: ['Lab Peek'],
          battlefield: ['Abundance', 'Wastes'],
          libraryTop: ['Island', 'Lab Bear'],
        },
      },
      script: [p1('/^Cast Lab Peek/'), p1('/^Draw the card/')],
      expect: [zone('P1', 'hand', { has: ['Island'], lacks: ['Lab Bear'] })],
    });
  });

  it('Abundance: each draw is asked about, and taking a card this way is not a draw', () => {
    play('Abundance', {
      seats: {
        P1: {
          hand: ['Lab Study'],
          battlefield: ['Abundance', 'Lab Ledger', 'Wastes'],
          libraryTop: ['Island', 'Lab Bear', 'Lab Ogre'],
        },
      },
      script: [
        p1('/^Cast Lab Study/'),
        p1('/^Apply Abundance/'),
        p1('/^Land/'),
        p1('/^Draw the card/'),
      ],
      expect: [
        zone('P1', 'hand', { has: ['Island', 'Lab Bear'], lacks: ['Lab Ogre'] }),
        life('P1', 41),
      ],
    });
  });

  it('Eruth, Tormented Prophet: two draws exile four cards, and nothing was drawn', () => {
    play('Eruth, Tormented Prophet', {
      seats: {
        P1: {
          hand: ['Lab Study'],
          battlefield: ['Eruth, Tormented Prophet', 'Lab Ledger', 'Wastes'],
          libraryTop: ['Lab Bear', 'Lab Ogre', 'Lab Wyrm', 'Lab Human', 'Lab Rock'],
        },
      },
      script: [p1('/^Cast Lab Study/')],
      expect: [
        zone('P1', 'exile', { has: ['Lab Bear', 'Lab Ogre', 'Lab Wyrm', 'Lab Human'] }),
        zone('P1', 'library', { has: ['Lab Rock'] }),
        life('P1', 40),
      ],
    });
  });

  it('Scion of Halaster: only the first draw each turn', () => {
    play('Scion of Halaster', {
      ...commander,
      seats: {
        P1: {
          hand: ['Lab Peek', 'Lab Study'],
          battlefield: ['Scion of Halaster', 'Lab Captain', 'Lab Ledger', ...wastes(2)],
          libraryTop: ['Lab Bear', 'Lab Ogre', 'Lab Wyrm', 'Lab Human'],
        },
      },
      script: [p1('/^Cast Lab Peek/'), p1('/Lab Ogre/'), p1('/^Cast Lab Study/'), p1('/Ledger/')],
      expect: [
        zone('P1', 'graveyard', { has: ['Lab Ogre'] }),
        zone('P1', 'hand', { has: ['Lab Bear', 'Lab Wyrm', 'Lab Human'] }),
        life('P1', 43),
      ],
    });
  });

  it('Scion of Halaster: a second commander’s copy has nothing left to replace', () => {
    // Both replace the first draw: one is applied, and its own draw is still that first draw.
    play('Scion of Halaster', {
      commanders: { P1: ['Lab Captain', 'Lab Marshal'] },
      seats: {
        P1: {
          hand: ['Lab Study'],
          battlefield: ['Scion of Halaster', 'Lab Captain', 'Lab Marshal', 'Wastes'],
          libraryTop: ['Lab Bear', 'Lab Ogre', 'Lab Wyrm', 'Lab Human'],
        },
      },
      script: [
        p1('/^Cast Lab Study/'),
        p1('/^Apply Lab Captain/'),
        p1('/Lab Bear/'),
        p1('/Lab Ogre/'),
      ],
      expect: [
        zone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Ogre'] }),
        zone('P1', 'hand', { has: ['Lab Wyrm', 'Lab Human'] }),
      ],
    });
  });

  it('Reed Richards, Smartest Man: the draw step’s first card doesn’t count', () => {
    play('Reed Richards, Smartest Man', {
      seats: {
        P1: {
          hand: ['Lab Peek'],
          battlefield: ['Reed Richards, Smartest Man', 'Wastes'],
          libraryTop: ['Lab Bear', 'Lab Bear', 'Lab Bear', 'Lab Bear', 'Lab Ogre', 'Lab Wyrm'],
        },
      },
      script: [p1('/^Cast Lab Peek/')],
      continue: { throughPrecombatMains: 4 },
      end: { turn: 8 },
      expect: [zone('P1', 'hand', { has: ['Lab Ogre'], lacks: ['Lab Wyrm'] })],
    });
  });

  const chains = ['Chains of Mephistopheles', ...wastes(1)];

  it('Chains of Mephistopheles: an empty hand mills', () => {
    play('Chains of Mephistopheles', {
      seats: {
        P1: { hand: ['Lab Peek'], battlefield: chains, libraryTop: ['Lab Bear', 'Lab Ogre'] },
      },
      script: [p1('/^Cast Lab Peek/')],
      expect: [
        zone('P1', 'graveyard', { has: ['Lab Bear'], lacks: ['Lab Ogre'] }),
        zone('P1', 'hand', { lacks: ['Lab Bear', 'Lab Ogre'] }),
      ],
    });
  });

  it('Chains of Mephistopheles: the draw step’s own draw is left alone', () => {
    play('Chains of Mephistopheles', {
      seats: {
        P1: { battlefield: chains },
        P2: { libraryTop: ['Lab Bear', 'Lab Ogre'] },
      },
      script: [],
      continue: { throughPrecombatMains: 1 },
      expect: [zone('P2', 'hand', { has: ['Lab Bear'] })],
    });
  });

  it('Chains of Mephistopheles: an opponent’s draws too', () => {
    play('Chains of Mephistopheles', {
      seats: {
        P1: { hand: ['Lab Gift'], battlefield: chains },
        P2: { hand: ['Lab Rock', 'Lab Human'], libraryTop: ['Lab Bear', 'Lab Ogre'] },
      },
      script: [p1('/^Cast Lab Gift/', ['P2']), p2('/Lab Human/')],
      expect: [
        zone('P2', 'graveyard', { has: ['Lab Human'] }),
        zone('P2', 'hand', { has: ['Lab Rock', 'Lab Bear'], lacks: ['Lab Ogre'] }),
      ],
    });
  });
});
