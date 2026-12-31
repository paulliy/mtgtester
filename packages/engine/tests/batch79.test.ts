/**
 * Batch 79: one-off triggered abilities, second part. The scenario files play each card's main line; these are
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
    'batch79.test.ts',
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

describe('batch 79', () => {
  it('anduril-ordinary — a nonlegendary carrier gets tapped Spirits', () => {
    expect(
      play('Andúril, Flame of the West', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: ['Andúril, Flame of the West', 'Scenario Bear', 'Plains', 'Plains'],
            },
            P2: {},
          },
        },
        script: [P1('/Equip/', ['Scenario Bear']), P1('Declare attackers', ['P2'])],
        expect: [life('P2', 35), zone('P1', 'battlefield', ['Spirit', 'Spirit'], [])],
      }),
    ).toEqual([]);
  });
  it('conundrum-first-land — one land does nothing', () => {
    expect(
      play('Confounding Conundrum', {
        ...{
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Confounding Conundrum'] },
            P2: { hand: ['Forest'], battlefield: ['Island'] },
          },
        },
        script: [P2('/Forest/')],
        expect: [zone('P2', 'battlefield', ['Island', 'Forest'], [])],
      }),
    ).toEqual([]);
  });
  it('phelia-theirs — no counter for a card they own', () => {
    expect(
      play('Phelia, Exuberant Shepherd', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: { battlefield: ['Phelia, Exuberant Shepherd'] },
            P2: { battlefield: ['Scenario Glass'] },
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('Target Scenario Glass')],
        expect: [
          zone('P2', 'battlefield', ['Scenario Glass'], []),
          { counters: { card: 'Phelia, Exuberant Shepherd', counter: '+1/+1', equals: 0 } },
        ],
      }),
    ).toEqual([]);
  });
  it('fishing-gear-land-declined — declining creates a Fish', () => {
    expect(
      play('Fishing Gear', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Fishing Gear', 'Scenario Bear', 'Island', 'Island'] },
            P2: { libraryTop: ['Scenario Ogre'] },
          },
        },
        script: [
          P1('/Equip/', ['Scenario Bear']),
          P1('Declare attackers', ['P2']),
          P1('/^Leave Scenario Ogre/'),
        ],
        expect: [
          zone('P1', 'battlefield', ['Fish'], []),
          zone('P2', 'exile', ['Scenario Ogre'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('fishing-gear-instant — an instant creates a Fish', () => {
    expect(
      play('Fishing Gear', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Fishing Gear', 'Scenario Bear', 'Island', 'Island'] },
            P2: { libraryTop: ['Scenario Mend'] },
          },
        },
        script: [P1('/Equip/', ['Scenario Bear']), P1('Declare attackers', ['P2'])],
        expect: [
          zone('P1', 'battlefield', ['Fish'], []),
          zone('P2', 'exile', ['Scenario Mend'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('hammer-of-nazahn-itself — attaches as it enters', () => {
    expect(
      play('Hammer of Nazahn', {
        ...{
          seats: {
            P1: {
              hand: ['Hammer of Nazahn'],
              battlefield: ['Scenario Bear', 'Plains', 'Plains', 'Plains', 'Plains'],
            },
            P2: {},
          },
        },
        script: [cast('Hammer of Nazahn'), P1('/^Yes/')],
        expect: [{ stats: { card: 'Scenario Bear', power: 4, toughness: 2 } }],
      }),
    ).toEqual([]);
  });
  it('hydroelectric-specimen — a spell is aimed at it instead', () => {
    expect(
      play('Hydroelectric Specimen // Hydroelectric Laboratory', {
        ...{
          turn: { player: 'P2' },
          seats: {
            P1: {
              hand: ['Hydroelectric Specimen // Hydroelectric Laboratory'],
              battlefield: ['Scenario Ogre', 'Island', 'Island', 'Island'],
            },
            P2: { hand: ['Scenario Shock'], battlefield: ['Mountain'] },
          },
        },
        script: [
          P2('/^Cast Scenario Shock/', ['Scenario Ogre']),
          cast('Hydroelectric Specimen'),
          P1('/^Yes/'),
        ],
        expect: [
          zone(
            'P1',
            'battlefield',
            ['Hydroelectric Specimen // Hydroelectric Laboratory', 'Scenario Ogre'],
            [],
          ),
          zone('P2', 'graveyard', ['Scenario Shock'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('storm-of-saruman — the second spell is copied', () => {
    expect(
      play('Storm of Saruman', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Salve', 'Scenario Bear'],
              battlefield: ['Storm of Saruman', 'Plains', 'Forest'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Salve'), cast('Scenario Bear')],
        expect: [life('P1', 43), zone('P1', 'battlefield', ['Scenario Bear'], [])],
      }),
    ).toEqual([]);
  });
  it('storm-of-saruman-legend — a copy that is not legendary, so both stay', () => {
    expect(
      play('Storm of Saruman', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Salve', 'Scenario Chief'],
              battlefield: ['Storm of Saruman', 'Plains', 'Forest'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Salve'), cast('Scenario Chief')],
        expect: [zone('P1', 'battlefield', ['Scenario Chief', 'Scenario Chief'], [])],
      }),
    ).toEqual([]);
  });
  it('fear-of-impostors — a countered spell manifests dread', () => {
    expect(
      play('Fear of Impostors', {
        ...{
          turn: { player: 'P2' },
          seats: {
            P1: { hand: ['Fear of Impostors'], battlefield: ['Island', 'Island', 'Island'] },
            P2: {
              hand: ['Scenario Salve'],
              battlefield: ['Plains'],
              libraryTop: ['Scenario Bear', 'Scenario Ogre'],
            },
          },
        },
        script: [P2('/^Cast Scenario Salve/'), cast('Fear of Impostors'), P2('/Scenario Bear/')],
        expect: [life('P2', 40), zone('P2', 'graveyard', ['Scenario Salve', 'Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('claim-jumper-twice — two Plains while behind on lands', () => {
    expect(
      play('Claim Jumper', {
        ...{
          seats: {
            P1: {
              hand: ['Claim Jumper'],
              battlefield: ['Plains', 'Plains', 'Plains'],
              libraryTop: ['Plains', 'Plains'],
            },
            P2: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island'] },
          },
        },
        script: [
          cast('Claim Jumper'),
          P1('/^Search/'),
          P1('/Plains/'),
          P1('/^Search/'),
          P1('/Plains/'),
        ],
        expect: [
          zone(
            'P1',
            'battlefield',
            ['Claim Jumper', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'],
            [],
          ),
        ],
      }),
    ).toEqual([]);
  });
  it('claim-jumper-once — one Plains catches up', () => {
    expect(
      play('Claim Jumper', {
        ...{
          seats: {
            P1: {
              hand: ['Claim Jumper'],
              battlefield: ['Plains', 'Plains', 'Plains'],
              libraryTop: ['Plains', 'Plains'],
            },
            P2: { battlefield: ['Island', 'Island', 'Island', 'Island'] },
          },
        },
        script: [cast('Claim Jumper'), P1('/^Search/'), P1('/Plains/')],
        expect: [
          zone('P1', 'battlefield', ['Claim Jumper', 'Plains', 'Plains', 'Plains', 'Plains'], []),
          zone('P1', 'library', ['Plains'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('vulpine-harvester — returns an artifact within their total power', () => {
    expect(
      play('Vulpine Harvester', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Vulpine Harvester'], graveyard: ['Scenario Glass'] },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [zone('P1', 'battlefield', ['Scenario Glass'], [])],
      }),
    ).toEqual([]);
  });
  it('vulpine-harvester-too-big — a greater mana value stays', () => {
    expect(
      play('Vulpine Harvester', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Vulpine Harvester'], graveyard: ['Coveted Jewel'] },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [zone('P1', 'graveyard', ['Coveted Jewel'], [])],
      }),
    ).toEqual([]);
  });
  it('kinetic-ooze-five — X = 5 destroys and draws', () => {
    expect(
      play('Kinetic Ooze', {
        ...{
          seats: {
            P1: {
              hand: ['Kinetic Ooze'],
              battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'],
              libraryTop: ['Plains'],
            },
            P2: { battlefield: ['Scenario Glass'] },
          },
        },
        script: [P1('/Cast Kinetic Ooze.*X ?= ?5\\b/'), P1('Target Scenario Glass')],
        expect: [
          zone('P2', 'graveyard', ['Scenario Glass'], []),
          zone('P1', 'hand', ['Plains'], []),
          { counters: { card: 'Kinetic Ooze', counter: '+1/+1', equals: 5 } },
        ],
      }),
    ).toEqual([]);
  });
  it('kinetic-ooze-ten — X = 10 doubles the others', () => {
    expect(
      play('Kinetic Ooze', {
        ...{
          seats: {
            P1: {
              hand: ['Kinetic Ooze'],
              battlefield: [
                { card: 'Scenario Bear', counters: { '+1/+1': 2 } },
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
                'Forest',
              ],
            },
            P2: {},
          },
        },
        script: [P1('/Cast Kinetic Ooze.*X ?= ?10\\b/'), P1('Target Scenario Bear')],
        expect: [
          { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 4 } },
          { counters: { card: 'Kinetic Ooze', counter: '+1/+1', equals: 10 } },
        ],
      }),
    ).toEqual([]);
  });
  it('bronze-bombshell — a thief sacrifices it and takes 7', () => {
    expect(
      play('Bronze Bombshell', {
        ...{
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Bronze Bombshell'] },
            P2: { hand: ['Scenario Theft'], battlefield: ['Island'] },
          },
        },
        script: [P2('/^Cast Scenario Theft/', ['Bronze Bombshell'])],
        expect: [life('P2', 33), zone('P1', 'graveyard', ['Bronze Bombshell'], [])],
      }),
    ).toEqual([]);
  });
  it('koskun-falls-taps — tapping a creature keeps it', () => {
    expect(
      play('Koskun Falls', {
        ...{
          turn: { player: 'P4' },
          continue: { throughPrecombatMains: 1 },
          seats: { P1: { battlefield: ['Koskun Falls', 'Scenario Bear'] }, P2: {} },
        },
        script: [P1('/Scenario Bear/')],
        expect: [zone('P1', 'battlefield', ['Koskun Falls'], [])],
      }),
    ).toEqual([]);
  });
  it('koskun-falls-alone — no creature to tap', () => {
    expect(
      play('Koskun Falls', {
        ...{
          turn: { player: 'P4' },
          continue: { throughPrecombatMains: 1 },
          seats: { P1: { battlefield: ['Koskun Falls'] }, P2: {} },
        },
        script: [],
        expect: [zone('P1', 'graveyard', ['Koskun Falls'], [])],
      }),
    ).toEqual([]);
  });
  it('spider-man-noir — a counter, then that many looks', () => {
    expect(
      play('Spider-Man Noir', {
        ...{
          continue: { throughCombat: true },
          seats: { P1: { battlefield: ['Spider-Man Noir'], libraryTop: ['Plains'] }, P2: {} },
        },
        script: [P1('Declare attackers', ['P2']), P1('/graveyard|Graveyard/')],
        expect: [
          { counters: { card: 'Spider-Man Noir', counter: '+1/+1', equals: 1 } },
          zone('P1', 'graveyard', ['Plains'], []),
          life('P2', 35),
        ],
      }),
    ).toEqual([]);
  });
  it('myr-battlesphere — X damage for X Myr', () => {
    expect(
      play('Myr Battlesphere', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Myr Battlesphere', 'Scenario Myr', 'Scenario Myr'] },
            P2: {},
          },
        },
        script: [
          P1('Declare attackers', ['P2', '__no_attack__', '__no_attack__']),
          P1('/Scenario Myr/'),
          P1('/Scenario Myr/'),
        ],
        expect: [life('P2', 32)],
      }),
    ).toEqual([]);
  });
  it('orcrist — a Treasure for each of the type', () => {
    expect(
      play('Orcrist, Goblin-cleaver', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [
                'Orcrist, Goblin-cleaver',
                'Scenario Bear',
                'Scenario Bear',
                'Scenario Ogre',
                'Plains',
                'Plains',
                'Plains',
              ],
            },
            P2: {},
          },
        },
        script: [
          P1('/Equip/', ['Scenario Ogre']),
          P1('Declare attackers', ['__no_attack__', '__no_attack__', 'P2']),
          P1('/^Bear/'),
        ],
        expect: [zone('P1', 'battlefield', ['Treasure', 'Treasure'], [])],
      }),
    ).toEqual([]);
  });
  it('rammas-echor — defenders gain exalted', () => {
    expect(
      play('Rammas Echor, Ancient Shield', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Rammas Echor, Ancient Shield', 'Scenario Wall', 'Scenario Bear'] },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [life('P2', 37)],
      }),
    ).toEqual([]);
  });
  it('mobilizer-mech — another Vehicle wakes up', () => {
    expect(
      play('Mobilizer Mech', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Mobilizer Mech', 'Scenario Buggy', 'Scenario Ogre'] },
            P2: {},
          },
        },
        script: [
          P1('/Crew 3|Mobilizer Mech/'),
          P1('Target Scenario Buggy'),
          P1('Declare attackers', ['P2', 'P2']),
        ],
        expect: [life('P2', 34)],
      }),
    ).toEqual([]);
  });
  it('show-of-confidence — a copy for each other instant or sorcery', () => {
    expect(
      play('Show of Confidence', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Mend', 'Show of Confidence'],
              battlefield: ['Scenario Bear', 'Plains', 'Plains', 'Plains'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Mend'), cast('Show of Confidence', 'Scenario Bear')],
        expect: [{ counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 2 } }],
      }),
    ).toEqual([]);
  });
  it('show-of-confidence-alone — no other spell, no copy', () => {
    expect(
      play('Show of Confidence', {
        ...{
          seats: {
            P1: {
              hand: ['Show of Confidence'],
              battlefield: ['Scenario Bear', 'Plains', 'Plains', 'Plains'],
            },
            P2: {},
          },
        },
        script: [cast('Show of Confidence', 'Scenario Bear')],
        expect: [{ counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 1 } }],
      }),
    ).toEqual([]);
  });
  it('feast-of-the-victorious-dead — life and counters for the dead', () => {
    expect(
      play('Feast of the Victorious Dead', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Feast of the Victorious Dead', 'Scenario Bear', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
        },
        script: [
          cast('Scenario Doom', 'Scenario Ogre'),
          P1('Declare attackers', ['__no_attack__']),
          P1('/Scenario Bear/'),
        ],
        expect: [
          life('P1', 41),
          { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 1 } },
        ],
      }),
    ).toEqual([]);
  });
  it('raph-and-leo — a second combat, once', () => {
    expect(
      play('Raph & Leo, Sibling Rivals', {
        ...{
          continue: { throughCombat: true },
          seats: { P1: { battlefield: ['Raph & Leo, Sibling Rivals'] }, P2: {} },
        },
        script: [P1('Declare attackers', ['P2']), P1('Declare attackers', ['P2'])],
        expect: [life('P2', 36)],
      }),
    ).toEqual([]);
  });
  it('bristlebud-farmer — a Food for a card', () => {
    expect(
      play('Bristlebud Farmer', {
        ...{
          continue: { throughCombat: true },
          seats: { P1: { battlefield: ['Bristlebud Farmer', 'Bristlebud Farmer'] }, P2: {} },
        },
        script: [P1('Declare attackers', ['P2', '__no_attack__'])],
        expect: [life('P2', 35)],
      }),
    ).toEqual([]);
  });
  it('fireglass-mentor — one of two cards to play', () => {
    expect(
      play('Fireglass Mentor', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true },
          seats: {
            P1: {
              battlefield: ['Fireglass Mentor', 'Plains'],
              libraryTop: ['Scenario Salve', 'Scenario Ogre'],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('/Scenario Salve/'), cast('Scenario Salve')],
        expect: [life('P1', 43), zone('P1', 'exile', ['Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('coveted-jewel-blocked — a blocked attacker takes nothing', () => {
    expect(
      play('Coveted Jewel', {
        ...{
          turn: { player: 'P2' },
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Coveted Jewel', 'Scenario Ogre'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
        },
        script: [P2('Declare attackers', ['P1']), P1('Declare blockers', ['Scenario Bear'])],
        expect: [zone('P1', 'battlefield', ['Coveted Jewel'], [])],
      }),
    ).toEqual([]);
  });
  it('atraxa-kindred — a Kindred enchantment beside another enchantment', () => {
    expect(
      play('Atraxa, Grand Unifier', {
        ...{
          seats: {
            P1: {
              hand: ['Atraxa, Grand Unifier'],
              battlefield: ['Plains', 'Island', 'Swamp', 'Forest', 'Forest', 'Forest', 'Forest'],
              libraryTop: ['Eldrazi Conscription', 'Scenario Oath'],
            },
            P2: {},
          },
        },
        script: [
          cast('Atraxa, Grand Unifier'),
          P1('/Scenario Oath/'),
          P1('/Eldrazi Conscription/'),
          P1('Choose none of these'),
        ],
        expect: [zone('P1', 'hand', ['Eldrazi Conscription', 'Scenario Oath'], [])],
      }),
    ).toEqual([]);
  });
  it('tiana-declines — the choice waits for the end step', () => {
    expect(
      play("Tiana, Ship's Caretaker", {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              hand: ['Scenario Shatter'],
              battlefield: ["Tiana, Ship's Caretaker", 'Scenario Blade', 'Mountain'],
            },
            P2: {},
          },
        },
        script: [
          cast('Scenario Shatter', 'Scenario Blade'),
          P1('Declare attackers', ['__no_attack__']),
          P1('/^(No|Decline|Do not|Don)/'),
        ],
        expect: [zone('P1', 'graveyard', ['Scenario Blade'], [])],
      }),
    ).toEqual([]);
  });
});
