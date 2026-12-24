/**
 * Statics that change what players may do or what it costs them, and replacements for how a card
 * enters, dies or is discarded.
 *
 * - 508.1a, 509.1a: attacking "as though it had haste", blocking "as though untapped".
 * - 510.1c: assigning combat damage as though the creature weren't blocked.
 * - 601.2f: a cost increase that depends on a spell's targets.
 * - 606.3: how often a planeswalker's loyalty abilities may be activated.
 * - 614.6, 616.1: exile instead of entering or dying, and who picks among several effects.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures, type ScenarioRun } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/permission-statics-oracle.json', import.meta.url), 'utf8'),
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
const support = [
  creature('Lab Bear', 'Bear'),
  creature('Lab Ogre', 'Ogre', '4'),
  creature('Lab Captain', 'Human', '3', '', '5'),
  creature('Lab Bird', 'Bird', '1', 'Flying'),
  creature('Lab Veil', 'Spirit', '2', 'Hexproof\nWard {3}'),
  { ...creature('Lab Leaf', 'Elf', '1'), manaCost: '{G}' },
  {
    ...card(
      'Lab Walker',
      'Legendary Planeswalker — Lab',
      '+1: You gain 2 life.\n−1: You lose 1 life.',
    ),
    loyalty: '3',
  },
  card('Lab Veto', 'Enchantment', 'You have hexproof.'),
  card('Lab Medallion', 'Artifact', 'Instant and sorcery spells you cast cost {1} less to cast.'),
  card('Lab Blade', 'Artifact — Equipment', 'Equipped creature gets +2/+0.\nEquip {1}'),
  card('Lab Ray', 'Instant', 'Lab Ray deals 3 damage to any target.'),
  card('Lab Blast', 'Sorcery', 'Lab Blast deals 3 damage to any target.'),
  card('Lab Bind', 'Instant', 'Tap up to two target creatures.'),
  card('Lab Shrink', 'Sorcery', 'Target creature gets -4/-0 until end of turn.'),
  card('Lab Wane', 'Sorcery', 'Target creature gets -1/-0 until end of turn.'),
  card(
    'Lab Flicker',
    'Instant',
    'Exile target creature you control, then return that card to the battlefield under your control.',
  ),
  card(
    'Lab Rise',
    'Sorcery',
    'Put target creature card from a graveyard onto the battlefield under your control.',
  ),
  card(
    'Lab Call',
    'Sorcery',
    'Search your library for a creature card, put it onto the battlefield, then shuffle.',
  ),
  card('Lab Litter', 'Sorcery', 'Create a 2/2 green Bear creature token.'),
  card('Lab Strike', 'Sorcery', 'Destroy target creature.'),
  card('Lab Sweep', 'Sorcery', 'Lab Sweep deals 2 damage to each creature.'),
  card('Lab Rot', 'Sorcery', 'Target player discards a card.'),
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
const act =
  (player: 'P1' | 'P2' | 'P3') =>
  (choose: string, ...targets: string[]) => ({
    player,
    choose,
    ...(targets.length === 0 ? {} : { targets }),
  });
const p1 = act('P1');
const p2 = act('P2');
const p3 = act('P3');
const wastes = (count: number): string[] => Array<string>(count).fill('Wastes');
const stats = (name: string, power: number, toughness: number) => ({
  stats: { card: name, power, toughness },
});
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const zone = (
  player: 'P1' | 'P2',
  name: 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone: name, ...facts } });
const combat = { continue: { throughCombat: true as const, toPostcombatMain: true as const } };
const theirTurn = { turn: { player: 'P2' as const } };
const UNUSED = /unused|does not answer|matches 0|no legal/i;

describe('reading', () => {
  it.each(pins.map((pin) => [pin.name, pin] as const))('reads all of %s', (_name, pin) => {
    const def = interpretCard(pin);
    expect(def.unmodeledReasons).toEqual([]);
    expect(def.modeled).toBe(true);
  });

  it.each([
    'You may activate the loyalty abilities of planeswalkers you control three times each turn rather than only once.',
    'Spells your opponents cast that target a creature you control cost {X} more to cast.',
    "If a nontoken permanent would enter and it wasn't cast, exile it instead.",
    'If a creature an opponent controls would die, exile it instead. When you do, you win the game.',
    'Untapped creatures you control can block as though they were tapped.',
    'Sacrifice a creature: Draw a card. Any player may activate this ability.',
    'All creatures can attack you as though those creatures had haste.',
    'Creatures your opponents control can be the targets of spells and abilities as though they had hexproof.',
  ])('still refuses "%s"', (oracleText) => {
    const def = interpretCard({
      ...(pins[0] as OracleCard),
      oracleId: 'refused' as OracleCard['oracleId'],
      name: 'Lab Text',
      typeLine: 'Enchantment',
      oracleText,
    });
    expect(def.modeled).toBe(false);
  });
});

describe('what may be activated, and when', () => {
  const walker = '/^Lab Walker: .*gain/';
  it('Oath of Teferi: any two loyalty abilities, and no third', () => {
    const seats = { P1: { battlefield: ['Oath of Teferi', 'Lab Walker'] } };
    play('Oath of Teferi', {
      seats,
      script: [p1(walker), p1(walker)],
      expect: [life('P1', 44), { counters: { card: 'Lab Walker', counter: 'loyalty', equals: 5 } }],
    });
    play('Oath of Teferi', {
      seats,
      script: [p1(walker), p1('/^Lab Walker: .*lose/')],
      expect: [life('P1', 41), { counters: { card: 'Lab Walker', counter: 'loyalty', equals: 3 } }],
    });
    expect(() =>
      play('Oath of Teferi', { seats, script: [p1(walker), p1(walker), p1(walker)] }),
    ).toThrow(UNUSED);
  });

  it("Oath of Teferi: another player's Oath doesn't help", () => {
    expect(() =>
      play('Oath of Teferi', {
        seats: { P1: { battlefield: ['Lab Walker'] }, P2: { battlefield: ['Oath of Teferi'] } },
        script: [p1(walker), p1(walker)],
      }),
    ).toThrow(UNUSED);
  });

  it("Leonin Shikari: equip on an opponent's turn, and nobody else's equipment", () => {
    const seats = { P1: { battlefield: ['Leonin Shikari', 'Lab Blade', 'Lab Bear', 'Wastes'] } };
    play('Leonin Shikari', {
      seats,
      ...theirTurn,
      script: [p1('/Equip/', 'Lab Bear')],
      expect: [stats('Lab Bear', 4, 2)],
    });
    expect(() =>
      play('Leonin Shikari', {
        seats: {
          P1: { battlefield: ['Lab Blade', 'Lab Bear', 'Wastes'] },
          P2: { battlefield: ['Leonin Shikari'] },
        },
        ...theirTurn,
        script: [p1('/Equip/', 'Lab Bear')],
      }),
    ).toThrow(UNUSED);
  });

  it('Feral Hydra: an opponent may pay for the counter', () => {
    play('Feral Hydra', {
      seats: {
        P1: { battlefield: [{ card: 'Feral Hydra', counters: { '+1/+1': 2 } }] },
        P2: { battlefield: wastes(3) },
      },
      script: [p2('/^Feral Hydra/')],
      expect: [stats('Feral Hydra', 3, 3)],
    });
  });

  it('Inquisitive Glimmer: unlocking a door costs {1} less, for its controller only', () => {
    const room = "Dollmaker's Shop // Porcelain Gallery";
    const script = [p1("/^Cast Dollmaker's Shop/"), p1('/^Unlock Porcelain Gallery/')];
    const plains = (count: number) => Array<string>(count).fill('Plains');
    // {W} for the enchantment spell and {3}{W}{W} for the door.
    play('Inquisitive Glimmer', {
      seats: { P1: { hand: [room], battlefield: ['Inquisitive Glimmer', ...plains(6)] } },
      script,
      expect: [{ event: { type: 'doorUnlocked' } }],
    });
    expect(() =>
      play('Inquisitive Glimmer', {
        seats: { P1: { hand: [room], battlefield: ['Inquisitive Glimmer', ...plains(5)] } },
        script,
      }),
    ).toThrow(UNUSED);
    expect(() =>
      play('Inquisitive Glimmer', {
        seats: {
          P1: { hand: [room], battlefield: plains(6) },
          P2: { battlefield: ['Inquisitive Glimmer'] },
        },
        script,
      }),
    ).toThrow(UNUSED);
  });
});

describe('hexproof and ward', () => {
  it("Nowhere to Run: hexproof is ignored and ward doesn't trigger", () => {
    const veil = { battlefield: ['Lab Veil'] };
    const mine = { hand: ['Lab Ray'], battlefield: ['Wastes'] };
    play('Nowhere to Run', {
      seats: { P1: { ...mine, battlefield: ['Nowhere to Run', 'Wastes'] }, P2: veil },
      script: [p1('/^Cast Lab Ray/', 'Lab Veil')],
      expect: [zone('P2', 'graveyard', { has: ['Lab Veil'] })],
    });
    // It says nothing about whose spells, so another opponent's work too.
    play('Nowhere to Run', {
      seats: { P1: { battlefield: ['Nowhere to Run'] }, P2: veil, P3: mine },
      script: [p3('/^Cast Lab Ray/', 'Lab Veil')],
      expect: [zone('P2', 'graveyard', { has: ['Lab Veil'] })],
    });
    // Its controller's own creatures keep their hexproof.
    expect(() =>
      play('Nowhere to Run', {
        seats: { P1: { battlefield: ['Nowhere to Run', 'Lab Veil'] }, P2: mine },
        script: [p2('/^Cast Lab Ray/', 'Lab Veil')],
      }),
    ).toThrow(UNUSED);
  });

  it('Detection Tower: players and creatures lose the shield for your spells only', () => {
    const p2Seat = { battlefield: ['Lab Veto', 'Lab Veil'] };
    const tower = p1('/^Detection Tower/');
    play('Detection Tower', {
      seats: {
        P1: { hand: ['Lab Blast'], battlefield: ['Detection Tower', ...wastes(2)] },
        P2: p2Seat,
      },
      script: [tower, p1('/^Cast Lab Blast/', 'P2')],
      expect: [life('P2', 37)],
    });
    // Ward still triggers: with nothing left to pay {3}, the spell is countered.
    play('Detection Tower', {
      seats: {
        P1: { hand: ['Lab Blast'], battlefield: ['Detection Tower', ...wastes(2)] },
        P2: p2Seat,
      },
      script: [tower, p1('/^Cast Lab Blast/', 'Lab Veil')],
      expect: [zone('P2', 'battlefield', { has: ['Lab Veil'] })],
    });
    expect(() =>
      play('Detection Tower', {
        seats: {
          P1: { hand: ['Lab Litter'], battlefield: ['Detection Tower', ...wastes(2)] },
          P2: p2Seat,
          P3: { hand: ['Lab Ray'], battlefield: ['Wastes'] },
        },
        // The sorcery waits for the tower's ability to resolve, so P3 acts after it.
        script: [tower, p1('/^Cast Lab Litter/'), p3('/^Cast Lab Ray/', 'P2')],
      }),
    ).toThrow(UNUSED);
  });
});

describe('a price for the targets', () => {
  const targets = (...names: string[]) => names.map((name) => p2(`/^Target ${name}/`));
  const bind = [p2('/^Cast Lab Bind.* \\{2\\} more/'), ...targets('Lab Bird', 'Lab Bear')];
  const caster = (count: number, ...more: string[]) => ({
    hand: ['Lab Bind'],
    battlefield: [...wastes(count), ...more],
  });
  it('Kasmina, Enigmatic Mentor: {2} more once, however many it targets', () => {
    const seats = (count: number, ...more: string[]) => ({
      P1: { battlefield: ['Kasmina, Enigmatic Mentor', 'Lab Bird', 'Lab Bear'] },
      P2: caster(count, ...more),
    });
    const tapped = [
      { tapped: { card: 'Lab Bird', equals: true } },
      { tapped: { card: 'Lab Bear', equals: true } },
    ];
    play('Kasmina, Enigmatic Mentor', { seats: seats(3), script: bind, expect: tapped });
    expect(() => play('Kasmina, Enigmatic Mentor', { seats: seats(2), script: bind })).toThrow(
      UNUSED,
    );
    // Reductions come after increases (CR 601.2f).
    play('Kasmina, Enigmatic Mentor', {
      seats: seats(2, 'Lab Medallion'),
      script: bind,
      expect: tapped,
    });
  });

  it('Kasmina, Enigmatic Mentor: planeswalkers count, players and your own spells do not', () => {
    const ray = { hand: ['Lab Ray'], battlefield: ['Wastes'] };
    const kasmina = { battlefield: ['Kasmina, Enigmatic Mentor', 'Lab Bear'] };
    play('Kasmina, Enigmatic Mentor', {
      seats: { P1: kasmina, P2: ray },
      script: [p2('/^Cast Lab Ray/', 'P1')],
      expect: [life('P1', 37)],
    });
    expect(() =>
      play('Kasmina, Enigmatic Mentor', {
        seats: { P1: kasmina, P2: ray },
        script: [p2('/^Cast Lab Ray/', 'Kasmina, Enigmatic Mentor')],
      }),
    ).toThrow(UNUSED);
    play('Kasmina, Enigmatic Mentor', {
      seats: { P1: { ...ray, battlefield: [...kasmina.battlefield, 'Wastes'] } },
      script: [p1('/^Cast Lab Ray/', 'Lab Bear')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
  });

  it('Jubilant Skybonder: {2} more for each creature with flying', () => {
    // The second target must then be the other creature with flying, so nothing asks for it.
    const both = [p2('/^Cast Lab Bind.* \\{4\\} more/'), ...targets('Jubilant Skybonder')];
    const seats = (count: number) => ({
      P1: { battlefield: ['Jubilant Skybonder', 'Lab Bird', 'Lab Bear'] },
      P2: caster(count),
    });
    play('Jubilant Skybonder', {
      seats: seats(5),
      script: both,
      expect: [
        { tapped: { card: 'Lab Bird', equals: true } },
        { tapped: { card: 'Jubilant Skybonder', equals: true } },
      ],
    });
    expect(() => play('Jubilant Skybonder', { seats: seats(4), script: both })).toThrow(UNUSED);
    // Only one of the two has flying.
    play('Jubilant Skybonder', {
      seats: seats(3),
      script: bind,
      expect: [{ tapped: { card: 'Lab Bear', equals: true } }],
    });
  });
});

describe('combat permissions', () => {
  it("Indomitable Might: the creature's controller chooses, blocked or not", () => {
    const seats = {
      P1: { battlefield: ['Lab Bear'] },
      P2: {
        battlefield: [
          { card: 'Indomitable Might', attachedTo: { player: 'P1' as const, card: 'Lab Bear' } },
          'Lab Ogre',
        ],
      },
    };
    const fight = [p1('Declare attackers', 'P2'), p2('Declare blockers', 'Lab Bear')];
    play('Indomitable Might', {
      seats,
      script: [...fight, p1('/^Deal 5 damage to P2/')],
      ...combat,
      expect: [life('P2', 35), zone('P2', 'battlefield', { has: ['Lab Ogre'] })],
    });
    play('Indomitable Might', {
      seats,
      script: [...fight, p1('Deal damage to its blockers')],
      ...combat,
      expect: [life('P2', 40), zone('P2', 'graveyard', { has: ['Lab Ogre'] })],
    });
  });

  it('Siege Behemoth: every creature you control, only while it attacks', () => {
    const seats = {
      P1: { battlefield: ['Siege Behemoth', 'Lab Bear'] },
      P2: { battlefield: ['Lab Ogre'] },
    };
    const block = p2('Declare blockers', 'Lab Bear');
    play('Siege Behemoth', {
      seats,
      script: [p1('Declare attackers', 'P2', 'P2'), block, p1('/^Deal 2 damage to P2/')],
      ...combat,
      expect: [life('P2', 31)],
    });
    expect(() =>
      play('Siege Behemoth', {
        seats,
        script: [p1('Declare attackers', '__no_attack__', 'P2'), block, p1('/^Deal 2 damage/')],
        ...combat,
      }),
    ).toThrow(UNUSED);
  });

  it("Frenzied Saddlebrute: new creatures may attack its controller's opponents, not its controller", () => {
    const seats = {
      P1: { battlefield: ['Frenzied Saddlebrute'] },
      P2: { hand: ['Lab Bear'], battlefield: ['Wastes'] },
    };
    play('Frenzied Saddlebrute', {
      seats,
      ...theirTurn,
      script: [p2('/^Cast Lab Bear/'), p2('Declare attackers', 'P3')],
      ...combat,
      expect: [life('P3', 38)],
    });
    expect(() =>
      play('Frenzied Saddlebrute', {
        seats,
        ...theirTurn,
        script: [p2('/^Cast Lab Bear/'), p2('Declare attackers', 'P1')],
        ...combat,
      }),
    ).toThrow();
    expect(() =>
      play('Frenzied Saddlebrute', {
        seats: { P2: seats.P2 },
        ...theirTurn,
        script: [p2('/^Cast Lab Bear/'), p2('Declare attackers', 'P3')],
        ...combat,
      }),
    ).toThrow(UNUSED);
  });

  it('Masako the Humorless: tapped creatures you control block', () => {
    const blockers = [{ card: 'Lab Ogre', tapped: true as const }];
    const spec = {
      ...theirTurn,
      script: [p2('Declare attackers', 'P1'), p1('Declare blockers', '__no_block__', 'Lab Bear')],
      ...combat,
    };
    const P2 = { battlefield: ['Lab Bear'] };
    play('Masako the Humorless', {
      seats: { P1: { battlefield: ['Masako the Humorless', ...blockers] }, P2 },
      ...spec,
      expect: [life('P1', 40), zone('P2', 'graveyard', { has: ['Lab Bear'] })],
    });
    expect(() =>
      play('Masako the Humorless', {
        seats: { P1: { battlefield: ['Lab Captain', ...blockers] }, P2 },
        ...spec,
      }),
    ).toThrow();
  });

  it('O-Naginata: it needs 3 power to stay on, its own bonus included', () => {
    const board = {
      hand: ['Lab Shrink', 'Lab Wane'],
      battlefield: ['O-Naginata', 'Lab Bear', 'Lab Captain', ...wastes(3)],
    };
    play('O-Naginata', {
      seats: { P1: board },
      script: [p1('/Equip/', 'Lab Bear')],
      expect: [stats('Lab Bear', 2, 2)],
    });
    const equip = p1('/Equip/', 'Lab Captain');
    play('O-Naginata', {
      seats: { P1: board },
      script: [equip, p1('/^Cast Lab Wane/', 'Lab Captain')],
      expect: [stats('Lab Captain', 5, 5), { keywords: { card: 'Lab Captain', has: ['trample'] } }],
    });
    play('O-Naginata', {
      seats: { P1: board },
      script: [equip, p1('/^Cast Lab Shrink/', 'Lab Captain')],
      expect: [
        stats('Lab Captain', -1, 5),
        { keywords: { card: 'Lab Captain', lacks: ['trample'] } },
        zone('P1', 'battlefield', { has: ['O-Naginata'] }),
      ],
    });
  });
});

describe('exiled instead', () => {
  it('Containment Priest: reanimated, blinked and searched creatures are exiled', () => {
    const board = { battlefield: ['Containment Priest', 'Wastes'] };
    play('Containment Priest', {
      seats: { P1: { ...board, hand: ['Lab Rise'], graveyard: ['Lab Ogre'] } },
      script: [p1('/^Cast Lab Rise/', 'Lab Ogre')],
      expect: [
        zone('P1', 'exile', { has: ['Lab Ogre'] }),
        zone('P1', 'battlefield', { lacks: ['Lab Ogre'] }),
      ],
    });
    play('Containment Priest', {
      seats: { P1: { hand: ['Lab Flicker'], battlefield: [...board.battlefield, 'Lab Bear'] } },
      script: [p1('/^Cast Lab Flicker/', 'Lab Bear')],
      expect: [
        zone('P1', 'exile', { has: ['Lab Bear'] }),
        zone('P1', 'battlefield', { lacks: ['Lab Bear'] }),
      ],
    });
    play('Containment Priest', {
      seats: { P1: { ...board, hand: ['Lab Call'], libraryTop: ['Lab Ogre'] } },
      script: [p1('/^Cast Lab Call/'), p1('/Lab Ogre/')],
      expect: [zone('P1', 'exile', { has: ['Lab Ogre'] })],
    });
  });

  it('Containment Priest: tokens and cast creatures enter', () => {
    play('Containment Priest', {
      seats: {
        P1: { hand: ['Lab Litter', 'Lab Ogre'], battlefield: ['Containment Priest', ...wastes(2)] },
      },
      script: [p1('/^Cast Lab Litter/'), p1('/^Cast Lab Ogre/')],
      expect: [zone('P1', 'battlefield', { has: ['Bear', 'Lab Ogre'] })],
    });
  });

  it.each([
    ['Nemata, Primeval Warden', 'Saproling'],
    ['Head of the Hunt', 'Wolf'],
  ] as const)('%s: a token for each creature an opponent loses', (name, token) => {
    play(name, {
      seats: {
        P1: { hand: ['Lab Sweep'], battlefield: [name, 'Lab Leaf', 'Wastes'] },
        P2: { battlefield: ['Lab Bear', 'Lab Bird', 'Lab Ogre'] },
      },
      script: [p1('/^Cast Lab Sweep/'), p1(`/create a ${token} token/`)],
      expect: [
        { event: { type: 'tokenCreated', payload: token, count: 2 } },
        zone('P2', 'exile', { has: ['Lab Bear', 'Lab Bird'] }),
        zone('P1', 'graveyard', { has: ['Lab Leaf'] }),
      ],
    });
  });

  it("Nemata, Primeval Warden: an opponent's token counts too", () => {
    play('Nemata, Primeval Warden', {
      seats: {
        P1: { battlefield: ['Nemata, Primeval Warden'] },
        P2: { hand: ['Lab Litter', 'Lab Strike'], battlefield: wastes(2) },
      },
      ...theirTurn,
      script: [p2('/^Cast Lab Litter/'), p2('/^Cast Lab Strike/', 'Bear')],
      expect: [zone('P1', 'battlefield', { has: ['Saproling'] })],
    });
  });

  it("Nemata, Primeval Warden: the dying creature's controller picks one of several effects", () => {
    const seats = {
      P1: { hand: ['Lab Strike'], battlefield: ['Nemata, Primeval Warden', 'Wastes'] },
      P2: { battlefield: ['Rest in Peace', 'Lab Bear'] },
    };
    const strike = p1('/^Cast Lab Strike/', 'Lab Bear');
    play('Nemata, Primeval Warden', {
      seats,
      script: [strike, p2('/^Exile Lab Bear$/')],
      expect: [
        zone('P2', 'exile', { has: ['Lab Bear'] }),
        zone('P1', 'battlefield', { lacks: ['Saproling'] }),
      ],
    });
    play('Nemata, Primeval Warden', {
      seats,
      script: [strike, p2('/^Exile Lab Bear with Nemata/')],
      expect: [zone('P1', 'battlefield', { has: ['Saproling'] })],
    });
  });
});

describe('discarded for an opponent', () => {
  const rot = { hand: ['Lab Rot'], battlefield: ['Wastes'] };
  it('Nephalia Academy: reveal it and keep it on top, or not', () => {
    const seats = { P1: { hand: ['Lab Bear'], battlefield: ['Nephalia Academy'] }, P2: rot };
    const cast = p2('/^Cast Lab Rot/', 'P1');
    play('Nephalia Academy', {
      seats,
      ...theirTurn,
      script: [cast, p1('/^Reveal Lab Bear/')],
      expect: [
        zone('P1', 'library', { has: ['Lab Bear'] }),
        zone('P1', 'graveyard', { lacks: ['Lab Bear'] }),
      ],
    });
    play('Nephalia Academy', {
      seats,
      ...theirTurn,
      script: [cast, p1('Discard it normally')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Bear'] })],
    });
  });

  it('Nephalia Academy: your own discard goes to the graveyard', () => {
    play('Nephalia Academy', {
      seats: {
        P1: { hand: ['Lab Rot', 'Lab Bear'], battlefield: ['Nephalia Academy', 'Wastes'] },
      },
      script: [p1('/^Cast Lab Rot/', 'P1')],
      expect: [zone('P1', 'graveyard', { has: ['Lab Bear', 'Lab Rot'] })],
    });
  });

  it("Wilt-Leaf Liege: onto the battlefield for an opponent's discard only", () => {
    play('Wilt-Leaf Liege', {
      seats: { P1: { hand: ['Wilt-Leaf Liege'], battlefield: ['Lab Leaf'] }, P2: rot },
      ...theirTurn,
      script: [p2('/^Cast Lab Rot/', 'P1')],
      expect: [
        zone('P1', 'battlefield', { has: ['Wilt-Leaf Liege'] }),
        zone('P1', 'graveyard', { lacks: ['Wilt-Leaf Liege'] }),
        stats('Lab Leaf', 2, 2),
      ],
    });
    play('Wilt-Leaf Liege', {
      seats: { P1: { hand: ['Lab Rot', 'Wilt-Leaf Liege'], battlefield: ['Wastes'] } },
      script: [p1('/^Cast Lab Rot/', 'P1')],
      expect: [zone('P1', 'graveyard', { has: ['Wilt-Leaf Liege'] })],
    });
  });
});
