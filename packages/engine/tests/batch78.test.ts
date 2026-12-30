/**
 * Batch 78: one-off triggered abilities. The scenario files play each card's main line; these are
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
  spell('Scenario Gold', 'Instant', 'You gain 1 life.', '{W}{U}'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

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
    'batch78.test.ts',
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

describe('batch 78', () => {
  it('aerith-seven — 7 life gained returns the card to the battlefield', () => {
    expect(
      play('Aerith, Last Ancient', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              hand: ['Scenario Gain'],
              battlefield: ['Aerith, Last Ancient', 'Plains'],
              graveyard: ['Scenario Ogre'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Gain'), P1('Declare attackers', ['__no_attack__'])],
        expect: [zone('P1', 'battlefield', ['Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('aerith-less — less returns it to your hand', () => {
    expect(
      play('Aerith, Last Ancient', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              hand: ['Scenario Mend'],
              battlefield: ['Aerith, Last Ancient', 'Plains'],
              graveyard: ['Scenario Ogre'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Mend'), P1('Declare attackers', ['__no_attack__'])],
        expect: [zone('P1', 'hand', ['Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('cornucopia-colors — 1 life for each color, once each turn', () => {
    expect(
      play('Ancient Cornucopia', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Gold', 'Scenario Gold'],
              battlefield: ['Ancient Cornucopia', 'Plains', 'Plains', 'Island', 'Island'],
            },
            P2: {},
          },
        },
        script: [
          cast('Scenario Gold'),
          P1('/^(Yes|Use|Gain)/'),
          P1('Pass priority'),
          cast('Scenario Gold'),
        ],
        expect: [life('P1', 44)],
      }),
    ).toEqual([]);
  });
  it('skitterfang-choice — the target gains the chosen keyword', () => {
    expect(
      play("Atraxa's Skitterfang", {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [
                { card: "Atraxa's Skitterfang", counters: { oil: 2 } },
                'Scenario Bear',
              ],
            },
            P2: {},
          },
        },
        script: [
          P1('/^(Yes|Use|Remove)/'),
          P1('/^Targets for/', ['Scenario Bear']),
          P1('/flying/i'),
          P1('Declare attackers', ['__no_attack__', '__no_attack__']),
        ],
        expect: [
          { counters: { card: "Atraxa's Skitterfang", counter: 'oil', equals: 1, player: 'P1' } },
          { keywords: { card: 'Scenario Bear', player: 'P1', has: ['flying'] } },
        ],
      }),
    ).toEqual([]);
  });
  it('ayara-fourth — the fourth counter finds a card', () => {
    expect(
      play("Ayara's Oathsworn", {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [{ card: "Ayara's Oathsworn", counters: { '+1/+1': 3 } }],
              libraryTop: ['Scenario Ogre'],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('/Scenario Ogre/')],
        expect: [
          { counters: { card: "Ayara's Oathsworn", counter: '+1/+1', equals: 4, player: 'P1' } },
          zone('P1', 'hand', ['Scenario Ogre'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('ayara-full — no counter and no search at four', () => {
    expect(
      play("Ayara's Oathsworn", {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [{ card: "Ayara's Oathsworn", counters: { '+1/+1': 4 } }],
              libraryTop: ['Scenario Ogre'],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [
          { counters: { card: "Ayara's Oathsworn", counter: '+1/+1', equals: 4, player: 'P1' } },
          zone('P1', 'hand', [], ['Scenario Ogre']),
        ],
      }),
    ).toEqual([]);
  });
  it('belbe-mana — {C}{C} for each opponent who lost life', () => {
    expect(
      play('Belbe, Corrupted Observer', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true },
          seats: {
            P1: { hand: ['Scenario Boon'], battlefield: ['Belbe, Corrupted Observer'] },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2']), cast('Scenario Boon')],
        expect: [life('P2', 38), life('P1', 42)],
      }),
    ).toEqual([]);
  });
  it('beorn-bears — a trample counter, a Bear, and two cards for three Bears', () => {
    expect(
      play('Beorn the Fierce', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: ['Beorn the Fierce', 'Scenario Ogre', 'Scenario Bear'],
              libraryTop: ['Plains', 'Island'],
            },
            P2: {},
          },
        },
        script: [
          P1('Target Scenario Ogre'),
          P1('Declare attackers', ['__no_attack__', '__no_attack__', '__no_attack__']),
        ],
        expect: [
          { counters: { card: 'Scenario Ogre', counter: 'trample', equals: 1, player: 'P1' } },
          { stats: { card: 'Scenario Ogre', power: 6, toughness: 6, player: 'P1' } },
          zone('P1', 'hand', ['Plains', 'Island'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('betor-both — counters for life gained, a creature for life lost', () => {
    expect(
      play("Betor, Ancestor's Voice", {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              hand: ['Scenario Salve'],
              battlefield: ["Betor, Ancestor's Voice", 'Scenario Bear', 'Plains'],
            },
            P2: {},
          },
        },
        script: [
          cast('Scenario Salve'),
          P1('Declare attackers', ['__no_attack__', '__no_attack__']),
          P1('Target Scenario Bear'),
        ],
        expect: [
          { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 3, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
  });
  it('casal-pays — paying transforms her', () => {
    expect(
      play('Casal, Lurkwood Pathfinder // Casal, Pathbreaker Owlbear', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [
                'Casal, Lurkwood Pathfinder // Casal, Pathbreaker Owlbear',
                'Forest',
                'Forest',
              ],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('/^(Yes|Pay)/')],
        expect: [zone('P1', 'battlefield', ['Casal, Pathbreaker Owlbear'], [])],
      }),
    ).toEqual([]);
  });
  it('dormant-grove-six — a creature with toughness 6 transforms it', () => {
    expect(
      play('Dormant Grove // Gnarled Grovestrider', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [
                'Dormant Grove // Gnarled Grovestrider',
                { card: 'Scenario Ogre', counters: { '+1/+1': 1 } },
              ],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['__no_attack__', '__no_attack__'])],
        expect: [
          { counters: { card: 'Scenario Ogre', counter: '+1/+1', equals: 2, player: 'P1' } },
          zone('P1', 'battlefield', ['Gnarled Grovestrider'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('dormant-grove-small — a smaller one does not', () => {
    expect(
      play('Dormant Grove // Gnarled Grovestrider', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Dormant Grove // Gnarled Grovestrider', 'Scenario Ogre'] },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['__no_attack__'])],
        expect: [
          { counters: { card: 'Scenario Ogre', counter: '+1/+1', equals: 1, player: 'P1' } },
          zone('P1', 'battlefield', ['Dormant Grove'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('excava-spirit — a 1/1 Spirit with flying', () => {
    expect(
      play('Excava, the Risen Past', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Excava, the Risen Past'], graveyard: ['Scenario Ogre'] },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('Target Scenario Ogre')],
        expect: [
          { stats: { card: 'Scenario Ogre', power: 1, toughness: 1, player: 'P1' } },
          { keywords: { card: 'Scenario Ogre', player: 'P1', has: ['flying'] } },
          { counters: { card: 'Scenario Ogre', counter: 'finality', equals: 1, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
  });
  it("industrial-advancement-x — X is the sacrificed creature's mana value", () => {
    expect(
      play('Industrial Advancement', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              battlefield: ['Industrial Advancement', 'Scenario Ogre'],
              libraryTop: ['Plains', 'Island', 'Scenario Bear', 'Scenario Giant'],
            },
            P2: {},
          },
        },
        script: [
          P1('Declare attackers', ['__no_attack__']),
          P1('/Scenario Ogre/'),
          P1('/Scenario Bear/'),
        ],
        expect: [zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });
  it('krang-difference — up to four cards in hand', () => {
    expect(
      play('Krang, Master Mind', {
        ...{
          seats: {
            P1: {
              hand: ['Krang, Master Mind', 'Swamp'],
              battlefield: [
                'Island',
                'Island',
                'Island',
                'Island',
                'Island',
                'Island',
                'Island',
                'Island',
              ],
              libraryTop: ['Plains', 'Forest', 'Mountain', 'Scenario Bear'],
            },
            P2: {},
          },
        },
        script: [cast('Krang, Master Mind')],
        expect: [zone('P1', 'hand', ['Plains', 'Forest', 'Mountain', 'Swamp'], ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('planar-atlas-land — a land to the top', () => {
    expect(
      play('Planar Atlas', {
        ...{
          seats: {
            P1: {
              hand: ['Planar Atlas'],
              battlefield: ['Island', 'Island'],
              libraryTop: ['Scenario Bear', 'Forest', 'Scenario Ogre', 'Scenario Bear'],
            },
            P2: {},
          },
        },
        script: [cast('Planar Atlas'), P1('/^(Yes|Use|Look)/'), P1('/Forest/')],
        expect: [zone('P1', 'library', ['Forest', 'Scenario Bear', 'Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('prompto-four — four mana makes a Treasure', () => {
    expect(
      play('Prompto Argentum', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Epic', 'Scenario Boon'],
              battlefield: [
                'Prompto Argentum',
                'Mountain',
                'Mountain',
                'Mountain',
                'Mountain',
                'Mountain',
                'Mountain',
                'Mountain',
              ],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Boon'), cast('Scenario Epic')],
        expect: [zone('P1', 'battlefield', ['Treasure'], [])],
      }),
    ).toEqual([]);
  });
  it('prompto-two — two mana does not', () => {
    expect(
      play('Prompto Argentum', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Boon'],
              battlefield: ['Prompto Argentum', 'Mountain', 'Mountain'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Boon')],
        expect: [zone('P1', 'battlefield', [], ['Treasure'])],
      }),
    ).toEqual([]);
  });
  it('rotbelly-two — two Zombies, two creatures from each opponent', () => {
    expect(
      play('Ravenous Rotbelly', {
        ...{
          seats: {
            P1: {
              hand: ['Ravenous Rotbelly'],
              battlefield: [
                'Scenario Zombie',
                'Scenario Zombie',
                'Swamp',
                'Swamp',
                'Swamp',
                'Swamp',
                'Swamp',
              ],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
        },
        script: [
          cast('Ravenous Rotbelly'),
          P1('/Scenario Zombie/'),
          P1('/Scenario Zombie/'),
          P1('/no more/'),
        ],
        expect: [
          zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Ogre'], []),
          zone('P1', 'graveyard', ['Scenario Zombie', 'Scenario Zombie'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('samwise-return — a permanent that died this turn, and the Ring', () => {
    expect(
      play('Samwise the Stouthearted', {
        ...{
          seats: {
            P1: {
              hand: ['Samwise the Stouthearted', 'Scenario Doom'],
              battlefield: ['Scenario Ogre', 'Plains', 'Plains', 'Plains'],
            },
            P2: {},
          },
        },
        script: [
          cast('Scenario Doom', 'Scenario Ogre'),
          P1('Pass priority'),
          cast('Samwise the Stouthearted'),
          P1('Target Scenario Ogre'),
        ],
        expect: [zone('P1', 'hand', ['Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('scouring-swarm-insect — a tapped Insect with few lands in the graveyard', () => {
    expect(
      play('Scouring Swarm', {
        ...{
          seats: {
            P1: { hand: ['Scenario Tithe'], battlefield: ['Scouring Swarm', 'Swamp'] },
            P2: {},
          },
        },
        script: [cast('Scenario Tithe')],
        expect: [zone('P1', 'battlefield', ['Insect'], [])],
      }),
    ).toEqual([]);
  });
  it('scouring-swarm-copy — a copy with seven', () => {
    expect(
      play('Scouring Swarm', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Tithe'],
              battlefield: ['Scouring Swarm', 'Swamp'],
              graveyard: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Tithe')],
        expect: [zone('P1', 'battlefield', ['Scouring Swarm', 'Scouring Swarm'], [])],
      }),
    ).toEqual([]);
  });
  it('benton-draws — both players draw', () => {
    expect(
      play('Sergeant John Benton', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Sergeant John Benton'], libraryTop: ['Plains', 'Island'] },
            P2: { libraryTop: ['Swamp', 'Forest'] },
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [
          zone('P1', 'hand', ['Plains', 'Island'], []),
          zone('P2', 'hand', ['Swamp', 'Forest'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('shadow-puppeteers-dragon — a flyer becomes a 4/4 Dragon', () => {
    expect(
      play('Shadow Puppeteers', {
        ...{
          continue: { throughCombat: true },
          seats: { P1: { battlefield: ['Shadow Puppeteers', 'Scenario Faerie'] }, P2: {} },
        },
        script: [P1('Declare attackers', ['__no_attack__', 'P2']), P1('/^(Yes|Use)/')],
        expect: [
          { stats: { card: 'Scenario Faerie', power: 4, toughness: 4, player: 'P1' } },
          life('P2', 36),
        ],
      }),
    ).toEqual([]);
  });
  it('she-hulk-blockers — a counter for each blocker', () => {
    expect(
      play('She-Hulk, Wallbreaker', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['She-Hulk, Wallbreaker'] },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Elf'] },
          },
        },
        script: [
          P1('Declare attackers', ['P2']),
          P2('Declare blockers', ['She-Hulk, Wallbreaker', 'She-Hulk, Wallbreaker']),
          P1('All 7 damage to P2'),
        ],
        expect: [
          {
            counters: { card: 'She-Hulk, Wallbreaker', counter: '+1/+1', equals: 2, player: 'P1' },
          },
        ],
      }),
    ).toEqual([]);
  });
  it('su-chi-mana — eight mana that lasts the turn', () => {
    expect(
      play('Su-Chi Cave Guard', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Doom', 'Scenario Epic'],
              battlefield: ['Su-Chi Cave Guard', 'Swamp'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Doom', 'Su-Chi Cave Guard'), cast('Scenario Epic')],
        expect: [life('P1', 45)],
      }),
    ).toEqual([]);
  });
  it('swashbuckler-one — one Treasure, one creature with double strike', () => {
    expect(
      play('Swashbuckler Extraordinaire', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              hand: ['Swashbuckler Extraordinaire'],
              battlefield: ['Scenario Bear', 'Mountain', 'Mountain', 'Mountain'],
            },
            P2: {},
          },
        },
        script: [
          cast('Swashbuckler Extraordinaire'),
          P1('Declare attackers', ['P2']),
          P1('/Treasure/'),
          P1('Target Scenario Bear'),
        ],
        expect: [life('P2', 36)],
      }),
    ).toEqual([]);
  });
  it('war-machine-modified — only modified attackers', () => {
    expect(
      play('War Machine, Avenging Arsenal', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: [
                'War Machine, Avenging Arsenal',
                { card: 'Scenario Bear', counters: { '+1/+1': 1 } },
                'Scenario Elf',
              ],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2', 'P2', 'P2'])],
        expect: [life('P2', 30)],
      }),
    ).toEqual([]);
  });
  it('eowyn-human — another Human makes two Knights', () => {
    expect(
      play('Éowyn, Shieldmaiden', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { hand: ['Scenario Human'], battlefield: ['Éowyn, Shieldmaiden', 'Plains'] },
            P2: {},
          },
        },
        script: [
          cast('Scenario Human'),
          P1('Declare attackers', ['__no_attack__', '__no_attack__', '__no_attack__']),
        ],
        expect: [zone('P1', 'battlefield', ['Human Knight', 'Human Knight'], [])],
      }),
    ).toEqual([]);
  });
  it('eowyn-herself — her own arrival is not another Human', () => {
    expect(
      play('Éowyn, Shieldmaiden', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: {
              hand: ['Éowyn, Shieldmaiden'],
              battlefield: ['Island', 'Mountain', 'Plains', 'Plains', 'Plains'],
            },
            P2: {},
          },
        },
        script: [cast('Éowyn, Shieldmaiden')],
        expect: [zone('P1', 'battlefield', ['Éowyn, Shieldmaiden'], ['Human Knight'])],
      }),
    ).toEqual([]);
  });
  it('eowyn-none — no other Human, no Knights', () => {
    expect(
      play('Éowyn, Shieldmaiden', {
        ...{
          continue: { throughCombat: true },
          seats: { P1: { battlefield: ['Éowyn, Shieldmaiden'] }, P2: {} },
        },
        script: [P1('Declare attackers', ['__no_attack__'])],
        expect: [zone('P1', 'battlefield', [], ['Human Knight'])],
      }),
    ).toEqual([]);
  });
  it('niv-mizzet-pairs — only cards that are exactly two colors', () => {
    expect(
      play('Niv-Mizzet Reborn', {
        ...{
          seats: {
            P1: {
              hand: ['Niv-Mizzet Reborn'],
              battlefield: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'],
              libraryTop: [
                'Scenario Gold',
                'Scenario Goblin',
                'Plains',
                'Swamp',
                'Swamp',
                'Swamp',
                'Swamp',
                'Swamp',
                'Swamp',
                'Swamp',
              ],
            },
            P2: {},
          },
        },
        script: [cast('Niv-Mizzet Reborn')],
        expect: [zone('P1', 'hand', ['Scenario Gold'], ['Scenario Goblin', 'Plains'])],
      }),
    ).toEqual([]);
  });
  it('combustion-man-declined — no damage taken, the permanent is destroyed', () => {
    expect(
      play('Combustion Man', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Combustion Man'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
        },
        script: [
          P1('Declare attackers', ['P2']),
          P1('/^Targets for/', ['Scenario Bear']),
          P2('Decline'),
        ],
        expect: [zone('P2', 'graveyard', ['Scenario Bear'], []), life('P2', 36)],
      }),
    ).toEqual([]);
  });
  it('pia-damage — taking 3 keeps it in the graveyard', () => {
    expect(
      play("Pia's Revolution", {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Shatter'],
              battlefield: ["Pia's Revolution", 'Scenario Glass', 'Mountain'],
            },
            P2: {},
          },
        },
        script: [
          cast('Scenario Shatter', 'Scenario Glass'),
          P1('/^Targets for/', ['P2']),
          P2('/^Take 3/'),
        ],
        expect: [zone('P1', 'graveyard', ['Scenario Glass'], []), life('P2', 37)],
      }),
    ).toEqual([]);
  });
  it('kolaghan-new-name — no life lost for a new name', () => {
    expect(
      play('Dragonlord Kolaghan', {
        ...{
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Dragonlord Kolaghan'] },
            P2: { hand: ['Scenario Bear'], battlefield: ['Swamp'], graveyard: ['Scenario Ogre'] },
          },
        },
        script: [P2('/^Cast Scenario Bear/')],
        expect: [life('P2', 40)],
      }),
    ).toEqual([]);
  });
  it('moonshadow-token — a token is not a card', () => {
    expect(
      play('Moonshadow', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Horde', 'Scenario Doom'],
              battlefield: [{ card: 'Moonshadow', counters: { '-1/-1': 6 } }, 'Swamp', 'Swamp'],
            },
            P2: {},
          },
        },
        script: [cast('Scenario Horde'), P1('Pass priority'), cast('Scenario Doom', 'Soldier#1')],
        expect: [{ counters: { card: 'Moonshadow', counter: '-1/-1', equals: 6, player: 'P1' } }],
      }),
    ).toEqual([]);
  });
  it('lily-bowen-shrinks — over 16 power, all but one counter for life', () => {
    expect(
      play('Lily Bowen, Raging Grandma', {
        ...{
          turn: { player: 'P4' },
          continue: { throughPrecombatMains: 1 },
          seats: {
            P1: {
              battlefield: [{ card: 'Lily Bowen, Raging Grandma', counters: { '+1/+1': 18 } }],
            },
            P2: {},
          },
        },
        script: [],
        expect: [
          {
            counters: {
              card: 'Lily Bowen, Raging Grandma',
              counter: '+1/+1',
              equals: 1,
              player: 'P1',
            },
          },
          life('P1', 57),
        ],
      }),
    ).toEqual([]);
  });
  it('oathkeeper-bear — a creature that is not a Samurai stays dead', () => {
    expect(
      play("Oathkeeper, Takeno's Daisho", {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: [
                "Oathkeeper, Takeno's Daisho",
                'Scenario Bear',
                'Swamp',
                'Swamp',
                'Swamp',
              ],
            },
            P2: {},
          },
        },
        script: [
          P1('/Equip/', ['Scenario Bear']),
          P1('Pass priority'),
          cast('Scenario Doom', 'Scenario Bear'),
        ],
        expect: [zone('P1', 'graveyard', ['Scenario Bear'], [])],
      }),
    ).toEqual([]);
  });
  it('oathkeeper-destroyed — the equipped creature is exiled with it', () => {
    expect(
      play("Oathkeeper, Takeno's Daisho", {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Shatter'],
              battlefield: [
                "Oathkeeper, Takeno's Daisho",
                'Scenario Bear',
                'Swamp',
                'Swamp',
                'Swamp',
              ],
            },
            P2: {},
          },
        },
        script: [
          P1('/Equip/', ['Scenario Bear']),
          P1('Pass priority'),
          cast('Scenario Shatter', "Oathkeeper, Takeno's Daisho"),
        ],
        expect: [zone('P1', 'exile', ['Scenario Bear'], [])],
      }),
    ).toEqual([]);
  });
  it('norin-attack — an attacking creature scares him too', () => {
    expect(
      play('Norin the Wary', {
        ...{
          continue: { throughCombat: true },
          seats: { P1: { battlefield: ['Norin the Wary', 'Scenario Bear'] }, P2: {} },
        },
        script: [P1('Declare attackers', ['__no_attack__', 'P2'])],
        expect: [zone('P1', 'exile', ['Norin the Wary'], [])],
      }),
    ).toEqual([]);
  });
  it('obzedat-returns — he is back at your next upkeep', () => {
    expect(
      play('Obzedat, Ghost Council', {
        ...{
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,

            throughUpkeeps: 4,
          },
          seats: { P1: { battlefield: ['Obzedat, Ghost Council'] }, P2: {} },
        },
        script: [
          P1('Declare attackers', ['__no_attack__']),
          P1('/^(Yes|Use|Exile)/'),
          P1('/^Targets for/', ['P2']),
        ],
        expect: [zone('P1', 'battlefield', ['Obzedat, Ghost Council'], []), life('P1', 42)],
      }),
    ).toEqual([]);
  });
  it('kraken-nobody — no Fish when nobody taps', () => {
    expect(
      play('Reservoir Kraken', {
        ...{
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Reservoir Kraken'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
        },
        script: [P2('/Tap nothing/'), P1('Declare attackers', ['__no_attack__'])],
        expect: [zone('P1', 'battlefield', [], ['Fish'])],
      }),
    ).toEqual([]);
  });
  it('sin-prodder-hand — nobody takes the damage', () => {
    expect(
      play('Sin Prodder', {
        ...{
          turn: { player: 'P4' },
          continue: { throughPrecombatMains: 1 },
          seats: { P1: { battlefield: ['Sin Prodder'], libraryTop: ['Scenario Ogre'] }, P2: {} },
        },
        script: [
          P2('Decline'),
          { ...P1('Decline'), player: 'P3' },
          { ...P1('Decline'), player: 'P4' },
        ],
        expect: [zone('P1', 'hand', ['Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('spiralmancer-second — the second {X} spell is not copied', () => {
    expect(
      play('Owlin Spiralmancer', {
        ...{
          seats: {
            P1: {
              hand: ['Scenario Surge', 'Scenario Surge'],
              battlefield: ['Owlin Spiralmancer', 'Island', 'Island', 'Island', 'Island'],
            },
            P2: {},
          },
        },
        script: [
          P1('/Cast Scenario Surge.*X ?= ?1\\b/'),
          P1('/^(Yes|Copy|Use)/'),
          P1('/Cast Scenario Surge.*X ?= ?1\\b/'),
        ],
        expect: [life('P1', 43)],
      }),
    ).toEqual([]);
  });
  it('wedding-announcement-human — one attacker makes a Human, and the third counter transforms it', () => {
    expect(
      play('Wedding Announcement // Wedding Festivity', {
        ...{
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          seats: {
            P1: {
              battlefield: [
                { card: 'Wedding Announcement // Wedding Festivity', counters: { invitation: 2 } },
                'Scenario Bear',
              ],
            },
            P2: {},
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [zone('P1', 'battlefield', ['Human', 'Wedding Festivity'], [])],
      }),
    ).toEqual([]);
  });
  it('mogg-infestation-exiled-tokens — tokens exiled instead of dying make no Goblins', () => {
    expect(
      play('Mogg Infestation', {
        seats: {
          P1: {
            hand: ['Scenario Horde', 'Mogg Infestation'],
            battlefield: ['Rest in Peace', ...lands('Mountain', 6)],
          },
          P2: {},
        },
        script: [cast('Scenario Horde'), cast('Mogg Infestation', 'P1')],
        expect: [zone('P1', 'battlefield', [], ['Soldier', 'Goblin'])],
      }),
    ).toEqual([]);
  });
});
