/**
 * Batch 80: one-off triggered abilities, third part. The scenario files play each card's main line; these are
 * the cases next to it.
 */
import { describe, expect, it } from 'vitest';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const creature = (name: string, type: string, size = '2', oracleText?: string) => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost: '{1}',
  power: size,
  toughness: size,
  ...(oracleText === undefined ? {} : { oracleText }),
});
const spell = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const SUPPORT = [
  spell(
    'Scenario Mantle',
    'Enchantment — Aura',
    'Enchant creature\nEnchanted creature gets +2/+2.',
  ),
  creature('Scenario Vampire', 'Vampire'),
  creature('Scenario Ambusher', 'Rogue', '2', 'Flash'),
  { ...creature('Scenario Colossus', 'Giant', '7'), manaCost: '{5}{G}' },
  spell('Scenario Rite', 'Enchantment', 'You have hexproof.'),
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Mend', 'Instant', 'You gain 1 life.'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rummage', 'Sorcery', 'Discard a card, then draw a card.'),
  spell('Scenario Boon', 'Sorcery', 'You gain 2 life.', '{2}'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Glass', 'Artifact', '{T}: Add {C}.', '{2}'),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  creature('Scenario Bear', 'Bear'),
  { ...creature('Scenario Ogre', 'Ogre', '4'), manaCost: '{3}' },
  { ...creature('Scenario Goblin', 'Goblin', '1'), manaCost: '{R}' },
  { ...creature('Scenario Giant', 'Giant', '6'), manaCost: '{6}' },
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Zombie', 'Zombie'),
  creature('Scenario Human', 'Human'),
  creature('Scenario Faerie', 'Faerie', '1', 'Flying'),
  creature('Scenario Samurai', 'Samurai'),
  spell('Scenario Gain', 'Instant', 'You gain 7 life.'),
  spell('Scenario Surge', 'Sorcery', 'You gain X life.', '{X}{1}'),
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+0.\nEquip {1}'),
  spell('Scenario Shatter', 'Instant', 'Destroy target artifact.'),
  spell('Scenario Tithe', 'Sorcery', 'Sacrifice a land.'),
  spell('Scenario Horde', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
  { ...creature('Scenario Chief', 'Human', '3'), typeLine: 'Legendary Creature — Human' },
  spell(
    'Scenario Growth',
    'Sorcery',
    'Search your library for a basic land card, put it onto the battlefield, then shuffle.',
  ),
  spell('Scenario Oath', 'Enchantment', 'Creatures you control have vigilance.'),
  creature('Scenario Wall', 'Wall', '1', 'Defender'),
  creature('Scenario Myr', 'Myr', '1'),
  { ...spell('Scenario Buggy', 'Artifact — Vehicle', 'Crew 1', '{2}'), power: '3', toughness: '3' },
  spell('Scenario Theft', 'Sorcery', 'Gain control of target artifact.'),
  spell('Scenario Gold', 'Instant', 'You gain 1 life.', '{W}{U}'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});

let lastRun: ReturnType<typeof runScenario> | undefined;
/** Play one inline scenario; returns its failures (empty when every expectation held). */
function play(card: string, scenario: Record<string, unknown>): string[] {
  const names = JSON.stringify(scenario);
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: SUPPORT.filter((support) => names.includes(support.name)),
      scenarios: [
        {
          id: 'inline',
          title: `${card}: inline`,
          clauses: [1],
          instructions: ['inline'],
          expectedOutcome: 'inline',
          ...scenario,
        },
      ],
    },
    'batch80.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

describe('batch 80', () => {
  it('treasurer-third — two Treasures, then X damage', () => {
    expect(
      play('Rose Room Treasurer', {
        seats: {
          P1: {
            hand: ['Scenario Elf', 'Scenario Elf', 'Scenario Bear'],
            battlefield: ['Rose Room Treasurer', 'Mountain', 'Mountain', 'Mountain', 'Mountain'],
          },
          P2: {},
        },
        script: [
          cast('Scenario Elf'),
          cast('Scenario Elf'),
          cast('Scenario Bear'),
          P1('/X ?= ?2/'),
          P1('/^Targets for/', ['P2']),
        ],
        expect: [life('P2', 38), zone('P1', 'battlefield', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('treasurer-first — the first two each make a Treasure', () => {
    expect(
      play('Rose Room Treasurer', {
        seats: {
          P1: {
            hand: ['Scenario Elf', 'Scenario Elf'],
            battlefield: ['Rose Room Treasurer', 'Mountain', 'Mountain'],
          },
          P2: {},
        },
        script: [cast('Scenario Elf'), cast('Scenario Elf')],
        expect: [zone('P1', 'battlefield', ['Treasure', 'Treasure'])],
      }),
    ).toEqual([]);
  });
  it('vincent-seven — 7 power damages the other opponents', () => {
    expect(
      play('Vincent, Vengeful Atoner', {
        continue: { throughCombat: true },
        seats: {
          P1: { battlefield: [{ card: 'Vincent, Vengeful Atoner', counters: { '+1/+1': 4 } }] },
          P2: {},
        },
        script: [P1('Declare attackers', ['P2']), P1('/deals combat damage to an opponent/')],
        expect: [life('P2', 33), life('P3', 33), life('P4', 33)],
      }),
    ).toEqual([]);
  });
  it('vincent-three — less power damages only the attacked player', () => {
    expect(
      play('Vincent, Vengeful Atoner', {
        continue: { throughCombat: true },
        seats: { P1: { battlefield: ['Vincent, Vengeful Atoner'] }, P2: {} },
        script: [P1('Declare attackers', ['P2']), P1('/deals combat damage to an opponent/')],
        expect: [life('P2', 37), life('P3', 40)],
      }),
    ).toEqual([]);
  });
  it('sword-of-hours-roll — a high roll doubles the counters', () => {
    expect(
      play('Sword of Hours', {
        continue: { throughCombat: true },
        seats: {
          P1: {
            battlefield: [
              'Scenario Bear',
              { card: 'Sword of Hours', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
            ],
          },
          P2: {},
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [
          life('P2', 37),
          { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 2 } },
        ],
      }),
    ).toEqual([]);
  });
  it('clavileno-demon — the Vampire becomes a Demon and leaves one behind', () => {
    expect(
      play('Clavileño, First of the Blessed', {
        continue: { throughCombat: true },
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Clavileño, First of the Blessed', 'Scenario Vampire', 'Swamp'],
            libraryTop: ['Plains'],
          },
          P2: {},
        },
        script: [
          P1('Declare attackers', ['P2', 'P2']),
          P1('/^Targets for/', ['Scenario Vampire']),
          P1('Pass priority'),
          cast('Scenario Doom', 'Scenario Vampire'),
        ],
        expect: [zone('P1', 'battlefield', ['Vampire Demon']), zone('P1', 'hand', ['Plains'])],
      }),
    ).toEqual([]);
  });
  it('drake-alone — with nothing to exchange it is sacrificed', () => {
    expect(
      play('Gilded Drake', {
        seats: { P1: { hand: ['Gilded Drake'], battlefield: ['Island', 'Island'] }, P2: {} },
        script: [cast('Gilded Drake')],
        expect: [zone('P1', 'graveyard', ['Gilded Drake'])],
      }),
    ).toEqual([]);
  });
  it('drake-target-gone — it is sacrificed when its target dies in response', () => {
    expect(
      play('Gilded Drake', {
        seats: {
          P1: {
            hand: ['Gilded Drake', 'Scenario Doom'],
            battlefield: ['Island', 'Island', 'Swamp'],
          },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [
          cast('Gilded Drake'),
          P1('Pass priority'),
          P1('Target Scenario Ogre'),
          cast('Scenario Doom', 'Scenario Ogre'),
        ],
        expect: [
          zone('P1', 'graveyard', ['Gilded Drake']),
          zone('P2', 'graveyard', ['Scenario Ogre']),
        ],
      }),
    ).toEqual([]);
  });
  it('mage-bans-the-name — the owner cannot cast it again', () => {
    expect(() =>
      play('Reflector Mage', {
        continue: { throughCombat: true },
        seats: {
          P1: { hand: ['Reflector Mage'], battlefield: ['Island', 'Island', 'Plains'] },
          P2: { battlefield: ['Scenario Ambusher', 'Island', 'Island'] },
        },
        script: [cast('Reflector Mage'), P2('/^Cast Scenario Ambusher/')],
        expect: [life('P2', 40)],
      }),
    ).toThrow();
  });
  it('mage-other-names — other spells can still be cast', () => {
    expect(
      play('Reflector Mage', {
        continue: { throughCombat: true },
        seats: {
          P1: { hand: ['Reflector Mage'], battlefield: ['Island', 'Island', 'Plains'] },
          P2: { hand: ['Scenario Mend'], battlefield: ['Scenario Ambusher', 'Island', 'Island'] },
        },
        script: [
          cast('Reflector Mage'),
          P2('Pass priority'),
          P2('Pass priority'),
          P2('/^Cast Scenario Mend/'),
        ],
        expect: [life('P2', 41), zone('P2', 'hand', ['Scenario Ambusher'])],
      }),
    ).toEqual([]);
  });
  it('worldgorger-returns — everything returns when it dies', () => {
    expect(
      play('Worldgorger Dragon', {
        continue: { throughCombat: true },
        seats: {
          P1: {
            hand: ['Worldgorger Dragon'],
            battlefield: [
              'Scenario Bear',
              'Mountain',
              'Mountain',
              'Mountain',
              'Mountain',
              'Mountain',
              'Mountain',
            ],
          },
          P2: { hand: ['Scenario Doom'], battlefield: ['Swamp'] },
        },
        script: [
          cast('Worldgorger Dragon'),
          P2('Pass priority'),
          P2('Pass priority'),
          P2('/^Cast Scenario Doom/', ['Worldgorger Dragon']),
        ],
        expect: [
          zone('P1', 'battlefield', ['Scenario Bear', 'Mountain']),
          zone('P1', 'graveyard', ['Worldgorger Dragon']),
        ],
      }),
    ).toEqual([]);
  });
  it('resolve-upkeep — one delayed trigger waits for your next upkeep', () => {
    expect(
      play("Nahiri's Resolve", {
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        seats: { P1: { battlefield: ["Nahiri's Resolve", 'Scenario Bear'] }, P2: {} },
        script: [P1('Declare attackers', ['__no_attack__']), P1('Exile Scenario Bear')],
        expect: [zone('P1', 'exile', ['Scenario Bear'])],
      }),
    ).toEqual([]);
    const { ctx } = lastRun!.engine as unknown as {
      ctx: { state: { delayedTriggers: unknown[] } };
    };
    expect(ctx.state.delayedTriggers).toMatchObject([
      { when: 'upkeep', player: 'you', controllerId: 'P1', expiry: 'onFire' },
    ]);
  });
  it('owlbear-seven-lands — seven lands are not enough', () => {
    expect(
      play('Owlbear Cub', {
        continue: { throughCombat: true },
        seats: {
          P1: { battlefield: ['Owlbear Cub'], libraryTop: ['Scenario Ogre'] },
          P2: {
            battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'],
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [life('P2', 37), zone('P1', 'library', ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });
  it('calix-unenchanted — an unenchanted creature copies nothing', () => {
    expect(
      play('Calix, Guided by Fate', {
        continue: { throughCombat: true },
        seats: {
          P1: { battlefield: ['Calix, Guided by Fate', 'Scenario Bear', 'Scenario Rite'] },
          P2: {},
        },
        script: [P1('Declare attackers', ['__no_attack__', 'P2'])],
        expect: [life('P2', 38)],
      }),
    ).toEqual([]);
  });
  it('carpet-second-main — it is offered in the second main phase too', () => {
    expect(
      play('Carpet of Flowers', {
        continue: { throughCombat: true, toPostcombatMain: true },
        seats: {
          P1: { hand: ['Scenario Boon'], battlefield: ['Carpet of Flowers'] },
          P2: { battlefield: ['Island', 'Island'] },
        },
        script: [
          P1('/^Targets for/', ['P2']),
          P1('/^Yes/'),
          P1('/[Gg]reen|\\{G\\}/'),
          cast('Scenario Boon'),
        ],
        expect: [life('P1', 42)],
      }),
    ).toEqual([]);
  });
  it('damned-from-hand — a land played from hand makes nothing', () => {
    expect(
      play('The Lost and the Damned', {
        seats: { P1: { hand: ['Forest'], battlefield: ['The Lost and the Damned'] }, P2: {} },
        script: [P1('/Forest/')],
        expect: [zone('P1', 'battlefield', ['Forest'], ['Spawn'])],
      }),
    ).toEqual([]);
  });
  it('ritual-too-big — a creature worth two more cannot enter', () => {
    expect(
      play('Birthing Ritual', {
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        seats: {
          P1: {
            battlefield: ['Birthing Ritual', 'Scenario Bear'],
            libraryTop: ['Scenario Colossus'],
          },
          P2: {},
        },
        script: [P1('Declare attackers', ['__no_attack__']), P1('Sacrifice Scenario Bear')],
        expect: [
          zone('P1', 'library', ['Scenario Colossus']),
          zone('P1', 'graveyard', ['Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });
  it('ritual-declined — no sacrifice, no creature', () => {
    expect(
      play('Birthing Ritual', {
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        seats: {
          P1: { battlefield: ['Birthing Ritual', 'Scenario Bear'], libraryTop: ['Scenario Elf'] },
          P2: {},
        },
        script: [P1('Declare attackers', ['__no_attack__']), P1("Don't sacrifice a creature")],
        expect: [
          zone('P1', 'library', ['Scenario Elf']),
          zone('P1', 'battlefield', ['Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });
  it('ultron-creature — a noncreature copy is a creature that can be destroyed', () => {
    expect(
      play('Ultron, Artificial Malevolence', {
        seats: {
          P1: {
            hand: ['Scenario Glass', 'Scenario Doom'],
            battlefield: [
              'Ultron, Artificial Malevolence',
              'Island',
              'Island',
              'Island',
              'Island',
              'Swamp',
            ],
          },
          P2: {},
        },
        script: [
          cast('Scenario Glass'),
          P1('Pass priority'),
          P1('/^Pay/'),
          cast('Scenario Doom', 'Scenario Glass'),
        ],
        expect: [
          zone('P1', 'battlefield', ['Scenario Glass']),
          zone('P1', 'graveyard', [], ['Scenario Glass']),
        ],
      }),
    ).toEqual([]);
    expect(
      lastRun!.engine
        .getState()
        .battlefield.filter((permanent) => permanent.name === 'Scenario Glass'),
    ).toHaveLength(1);
  });
  it('palantir-draws — the opponent lets you draw', () => {
    expect(
      play('Palantír of Orthanc', {
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        seats: {
          P1: { battlefield: ['Palantír of Orthanc'], libraryTop: ['Scenario Ogre', 'Plains'] },
          P2: {},
        },
        script: [
          P1('/^Targets for/', ['P2']),
          P1('/^Keep|on top/'),
          P1('/^Keep|on top/'),
          P1('Keep the current top order'),
          P2('/draw a card/'),
        ],
        expect: [zone('P1', 'hand', ['Scenario Ogre']), life('P2', 40)],
      }),
    ).toEqual([]);
  });
  it('danitha-aura — an Aura from hand enchants her', () => {
    expect(
      play("Danitha, Benalia's Hope", {
        seats: {
          P1: {
            hand: ["Danitha, Benalia's Hope", 'Scenario Mantle'],
            battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains'],
          },
          P2: {},
        },
        script: [cast("Danitha, Benalia's Hope"), P1('Put Scenario Mantle onto the battlefield')],
        expect: [
          { stats: { card: "Danitha, Benalia's Hope", power: 6, toughness: 6, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
  });
  it('fury-declined — nothing is revealed without a sacrifice', () => {
    expect(
      play("Descendants' Fury", {
        continue: { throughCombat: true },
        seats: {
          P1: {
            battlefield: ["Descendants' Fury", 'Scenario Bear'],
            libraryTop: ['Scenario Bear'],
          },
          P2: {},
        },
        script: [P1('Declare attackers', ['P2']), P1("Don't sacrifice anything")],
        expect: [life('P2', 38), zone('P1', 'library', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('victor-third — the third time returns a creature', () => {
    expect(
      play("Victor, Valgavoth's Seneschal", {
        seats: {
          P1: {
            hand: ['Scenario Rite', 'Scenario Rite', 'Scenario Rite'],
            battlefield: ["Victor, Valgavoth's Seneschal", 'Mountain', 'Mountain', 'Mountain'],
            libraryTop: ['Plains', 'Island'],
          },
          P2: { graveyard: ['Scenario Ogre'] },
        },
        script: [
          cast('Scenario Rite'),
          P1('/graveyard/i'),
          P1('/graveyard/i'),
          cast('Scenario Rite'),
          cast('Scenario Rite'),
        ],
        expect: [zone('P1', 'battlefield', ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });
  it('zara-returns — the borrowed creature goes home at the end step', () => {
    expect(
      play('Zara, Renegade Recruiter', {
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        seats: {
          P1: { battlefield: ['Zara, Renegade Recruiter'] },
          P2: { hand: ['Scenario Ogre'] },
        },
        script: [P1('Declare attackers', ['P2']), P1('/Scenario Ogre/')],
        expect: [life('P2', 32), zone('P2', 'hand', ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });
  it('bringer-players — every player sacrifices and returns', () => {
    expect(
      play('Bringer of the Last Gift', {
        seats: {
          P1: {
            hand: ['Bringer of the Last Gift'],
            battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'],
          },
          P2: { battlefield: ['Scenario Bear'], graveyard: ['Scenario Ogre', 'Scenario Mend'] },
        },
        script: [cast('Bringer of the Last Gift')],
        expect: [
          zone('P2', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
          zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Mend']),
        ],
      }),
    ).toEqual([]);
  });
  it('blade-of-kin-declined — no reveal when declined', () => {
    expect(
      play('Heirloom Blade', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: [
              'Scenario Bear',
              { card: 'Heirloom Blade', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              'Swamp',
            ],
            libraryTop: ['Scenario Bear'],
          },
          P2: {},
        },
        script: [cast('Scenario Doom', 'Scenario Bear'), P1('/^No|Decline/')],
        expect: [zone('P1', 'library', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('sower-face-up-only — declining leaves the lands in exile', () => {
    expect(
      play('Oblivion Sower', {
        seats: {
          P1: {
            hand: ['Oblivion Sower'],
            battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'],
          },
          P2: { libraryTop: ['Island'] },
        },
        script: [cast('Oblivion Sower'), P1('/^Targets for/', ['P2']), P1('Put no more cards')],
        expect: [zone('P2', 'exile', ['Island'])],
      }),
    ).toEqual([]);
  });
});
