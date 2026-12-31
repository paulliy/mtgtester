/**
 * Batch 82: one-off triggered abilities, fifth part. The scenario files play each card's main line; these are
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
  spell('Scenario Break', 'Instant', 'Destroy target enchantment.'),
  creature('Scenario Warrior', 'Warrior'),
  creature(
    'Scenario Assassin',
    'Assassin',
    '1',
    "Whenever Scenario Assassin deals combat damage to a player, exile target creature that player controls and put a hit counter on that card. That player loses the game if they own three or more exiled cards with hit counters on them. Scenario Assassin's owner shuffles Scenario Assassin into their library.",
  ),
  creature(
    'Scenario Slayer',
    'Assassin',
    '1',
    "Whenever Scenario Slayer deals combat damage to a player, exile target creature that player controls and put a hit counter on that card. That player loses the game if they own three or more exiled cards with hit counters on them. Scenario Slayer's owner shuffles Scenario Slayer into their library.",
  ),
  spell('Scenario Temptation', 'Sorcery', 'The Ring tempts you.'),
  spell('Scenario Grind', 'Sorcery', 'Mill a card.'),
  spell('Scenario Verdure', 'Sorcery', 'You gain 3 life.', '{G}'),
  spell('Scenario Reaping', 'Instant', 'Scenario Reaping deals 2 damage to target creature.'),
  spell('Scenario Drain', 'Sorcery', "You gain X life. X can't be 0.", '{X}{B}'),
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
    'batch82.test.ts',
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

const TARGETS = '/^Targets for/';
describe('batch 82', () => {
  it('foxglove-no-cards — with no cards drawn, a creature from hand', () => {
    expect(
      play('Mr. Foxglove', {
        seats: { P1: { hand: ['Scenario Ogre'], battlefield: ['Mr. Foxglove'] }, P2: {} },
        script: [P1('Declare attackers', ['P2']), P1('/Scenario Ogre/')],
        expect: [
          zone('P1', 'battlefield', ['Scenario Ogre'], []),
          zone('P1', 'hand', [], ['Plains']),
        ],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('dreadnought-too-little — declining sacrifices it', () => {
    expect(
      play('Phyrexian Dreadnought', {
        seats: { P1: { hand: ['Phyrexian Dreadnought'], battlefield: ['Mountain'] }, P2: {} },
        script: [cast('Phyrexian Dreadnought'), P1('Sacrifice Phyrexian Dreadnought')],
        expect: [
          zone('P1', 'battlefield', [], ['Phyrexian Dreadnought']),
          zone('P1', 'graveyard', ['Phyrexian Dreadnought'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('kairi-creature — a creature card is exiled and not cast', () => {
    expect(
      play('Hidetsugu and Kairi', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Hidetsugu and Kairi', 'Mountain'],
            libraryTop: ['Scenario Ogre'],
          },
          P2: {},
        },
        script: [cast('Scenario Doom', 'Hidetsugu and Kairi'), P1(TARGETS, ['P2'])],
        expect: [life('P2', 37), zone('P1', 'exile', ['Scenario Ogre'], [])],
      }),
    ).toEqual([]);
  });
  it('atemsis-five — five different values are not enough', () => {
    expect(
      play('Atemsis, All-Seeing', {
        seats: {
          P1: {
            hand: [
              'Scenario Giant',
              'Scenario Epic',
              'Scenario Ogre',
              'Scenario Boon',
              'Scenario Doom',
              'Scenario Salve',
            ],
            battlefield: ['Atemsis, All-Seeing'],
          },
          P2: { battlefield: ['Island'] },
        },
        script: [P1('Declare attackers', ['P2']), P1('/^(Yes|Use|Reveal|Do)/')],
        expect: [zone('P2', 'battlefield', ['Island'], []), life('P2', 36)],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('gollum-caught — a right guess takes Gollum out of combat', () => {
    expect(
      play('Gollum, Scheming Guide', {
        seats: {
          P1: { battlefield: ['Gollum, Scheming Guide'], libraryTop: ['Plains', 'Island'] },
          P2: {},
        },
        script: [
          P1('Declare attackers', ['P2']),
          P1('Keep the current top order'),
          P1('Choose land'),
          P1('/P2/'),
          P2('It is a land card'),
        ],
        expect: [life('P2', 40), zone('P1', 'hand', [], ['Plains'])],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('predicaments-right — a right guess leaves the card in hand', () => {
    expect(
      play('Master of Predicaments', {
        seats: { P1: { hand: ['Scenario Epic'], battlefield: ['Master of Predicaments'] }, P2: {} },
        script: [P1('Declare attackers', ['P2']), P2('Greater than 4')],
        expect: [life('P1', 40), zone('P1', 'hand', ['Scenario Epic'], [])],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('masticore-unfed — with no discard it is sacrificed', () => {
    expect(
      play('Argentum Masticore', {
        seats: {
          P1: { hand: ['Scenario Epic'], battlefield: ['Argentum Masticore'] },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [P1('Sacrifice Argentum Masticore')],
        expect: [
          zone('P1', 'graveyard', ['Argentum Masticore'], []),
          zone('P2', 'battlefield', ['Scenario Ogre'], []),
        ],
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it('radagast-same-type — a type you already have cannot be taken', () => {
    expect(
      play('Radagast the Brown', {
        seats: {
          P1: {
            hand: ['Scenario Bear'],
            battlefield: ['Radagast the Brown', 'Mountain'],
            libraryTop: ['Scenario Bear'],
          },
          P2: {},
        },
        script: [cast('Scenario Bear')],
        expect: [
          zone('P1', 'hand', [], ['Scenario Bear']),
          zone('P1', 'library', ['Scenario Bear'], []),
        ],
      }),
    ).toEqual([]);
  });
  it('elder-stranger — an unrelated card is not revealed', () => {
    expect(
      play('Leaf-Crowned Elder', {
        seats: {
          P1: { battlefield: ['Leaf-Crowned Elder'], libraryTop: ['Scenario Ogre'] },
          P2: {},
        },
        script: [],
        expect: [
          zone('P1', 'battlefield', [], ['Scenario Ogre']),
          zone('P1', 'hand', ['Scenario Ogre'], []),
        ],
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it('bane-sacrifice — sacrificing the enchantment avoids the damage', () => {
    expect(
      play("Enchanter's Bane", {
        seats: {
          P1: { battlefield: ["Enchanter's Bane"] },
          P2: { battlefield: ['Scenario Rite'] },
        },
        script: [P1(TARGETS, ['Scenario Rite']), P2('Sacrifice Scenario Rite')],
        expect: [life('P2', 40), zone('P2', 'graveyard', ['Scenario Rite'], [])],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it('champion-not-a-demon — another creature deals no damage', () => {
    expect(
      play('Aspiring Champion', {
        seats: {
          P1: { battlefield: ['Aspiring Champion'], libraryTop: ['Island', 'Scenario Ogre'] },
          P2: {},
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [
          life('P2', 37),
          life('P3', 40),
          zone('P1', 'battlefield', ['Scenario Ogre'], ['Aspiring Champion']),
        ],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('neera-once — only the first spell each turn', () => {
    expect(
      play('Neera, Wild Mage', {
        seats: {
          P1: {
            hand: ['Scenario Salve', 'Scenario Boon'],
            battlefield: ['Neera, Wild Mage', 'Mountain', 'Mountain', 'Mountain'],
            libraryTop: ['Island', 'Scenario Epic'],
          },
          P2: {},
        },
        script: [
          cast('Scenario Salve'),
          P1('Put it on the bottom'),
          P1('/Cast Scenario Epic/'),
          cast('Scenario Boon'),
        ],
        expect: [life('P1', 47)],
      }),
    ).toEqual([]);
  });
  it('neera-declined — the spell stays and resolves', () => {
    expect(
      play('Neera, Wild Mage', {
        seats: {
          P1: {
            hand: ['Scenario Salve'],
            battlefield: ['Neera, Wild Mage', 'Mountain'],
            libraryTop: ['Scenario Epic'],
          },
          P2: {},
        },
        script: [cast('Scenario Salve'), P1('Leave it on the stack')],
        expect: [life('P1', 43), zone('P1', 'library', ['Scenario Epic'], [])],
      }),
    ).toEqual([]);
  });
  it('courier-already — a permanent with that counter gets no more', () => {
    expect(
      play('Aven Courier', {
        seats: {
          P1: { battlefield: ['Aven Courier', { card: 'Scenario Bear', counters: { shield: 1 } }] },
          P2: {},
        },
        script: [P1('Declare attackers', ['P2', '__no_attack__']), P1(TARGETS, ['Scenario Bear'])],
        expect: [
          { counters: { card: 'Scenario Bear', counter: 'shield', equals: 1, player: 'P1' } },
        ],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('wild-pair-tokens — creatures that were not cast find nothing', () => {
    expect(
      play('Wild Pair', {
        seats: {
          P1: {
            hand: ['Scenario Horde'],
            battlefield: ['Wild Pair', 'Mountain'],
            libraryTop: ['Scenario Elf'],
          },
          P2: {},
        },
        script: [cast('Scenario Horde')],
        expect: [zone('P1', 'battlefield', ['Soldier', 'Soldier'], ['Scenario Elf'])],
      }),
    ).toEqual([]);
  });
  it('spider-man-keeps-webs — removing nothing draws nothing', () => {
    expect(
      play('Sensational Spider-Man', {
        seats: {
          P1: { battlefield: ['Sensational Spider-Man'], libraryTop: ['Plains'] },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [P1('Declare attackers', ['P2']), P1('Remove no more counters')],
        expect: [
          { counters: { card: 'Scenario Ogre', counter: 'stun', equals: 1, player: 'P2' } },
          {
            counters: { card: 'Sensational Spider-Man', counter: 'stun', equals: 0, player: 'P1' },
          },
          zone('P1', 'hand', [], ['Plains']),
        ],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('vanguard-same-power — a second creature with that power is not offered', () => {
    expect(
      play("Sigarda's Vanguard", {
        seats: {
          P1: {
            hand: ["Sigarda's Vanguard"],
            battlefield: [
              'Plains',
              'Plains',
              'Plains',
              'Plains',
              'Plains',
              'Scenario Bear',
              'Scenario Zombie',
            ],
          },
          P2: {},
        },
        script: [
          cast("Sigarda's Vanguard"),
          P1('/Scenario Bear/'),
          P1('Choose no more creatures'),
          P1('Declare attackers', ['P2', 'P2']),
        ],
        expect: [life('P2', 34)],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('portal-mage-main-phase — outside combat nothing triggers', () => {
    expect(
      play('Portal Mage', {
        seats: {
          P1: { hand: ['Portal Mage'], battlefield: ['Island', 'Island', 'Island'] },
          P2: {},
        },
        script: [cast('Portal Mage')],
        expect: [zone('P1', 'battlefield', ['Portal Mage'], [])],
      }),
    ).toEqual([]);
  });
  it('rip-untapped — an untapped Rip reveals nothing', () => {
    expect(
      play('Rip, Spawn Hunter', {
        seats: {
          P1: { battlefield: ['Rip, Spawn Hunter'], libraryTop: ['Scenario Bear'] },
          P2: {},
        },
        script: [P1('Declare attackers', ['__no_attack__'])],
        expect: [
          zone('P1', 'hand', [], ['Scenario Bear']),
          zone('P1', 'library', ['Scenario Bear'], []),
        ],
        continue: { throughCombat: true, toPostcombatMain: true },
      }),
    ).toEqual([]);
  });
  it('mog-noncreature — a noncreature discard grows each Moogle', () => {
    expect(
      play('Mog, Moogle Warrior', {
        seats: {
          P1: {
            hand: ['Scenario Epic'],
            battlefield: ['Mog, Moogle Warrior'],
            libraryTop: ['Island'],
          },
          P2: {},
        },
        script: [P1('Declare attackers', ['__no_attack__']), P1('/Scenario Epic/')],
        expect: [
          { counters: { card: 'Mog, Moogle Warrior', counter: '+1/+1', equals: 1, player: 'P1' } },
          zone('P1', 'battlefield', [], ['Moogle']),
        ],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it('zoyowa-no-descent — nothing happens without a descent', () => {
    expect(
      play('Zoyowa Lava-Tongue', {
        seats: { P1: { battlefield: ['Zoyowa Lava-Tongue'] }, P2: {} },
        script: [P1('Declare attackers', ['__no_attack__'])],
        expect: [life('P2', 40), life('P3', 40)],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it('thief-gives-back — the exiled creature returns at the end step', () => {
    expect(
      play('Identity Thief', {
        seats: { P1: { battlefield: ['Identity Thief'] }, P2: { battlefield: ['Scenario Ogre'] } },
        script: [P1('Declare attackers', ['P2']), P1('/^(Yes|Use|Exile|Do)/')],
        expect: [zone('P2', 'battlefield', ['Scenario Ogre'], [])],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it('charger-level — with no opponent ahead there is no search', () => {
    expect(
      play('Boreas Charger', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Boreas Charger', 'Mountain'],
            libraryTop: ['Plains'],
          },
          P2: {},
        },
        script: [cast('Scenario Doom', 'Boreas Charger')],
        expect: [zone('P1', 'library', ['Plains'], []), zone('P1', 'battlefield', [], ['Plains'])],
      }),
    ).toEqual([]);
  });
  it('bandar-gives-all — moving every counter kills the Bandar', () => {
    expect(
      play('Scrounging Bandar', {
        seats: {
          P1: {
            battlefield: [{ card: 'Scrounging Bandar', counters: { '+1/+1': 2 } }, 'Scenario Bear'],
          },
          P2: {},
        },
        script: [P1('Move 2')],
        expect: [
          zone('P1', 'graveyard', ['Scrounging Bandar'], []),
          { stats: { card: 'Scenario Bear', power: 4, toughness: 4, player: 'P1' } },
        ],
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it('cirdan-split — each player with no votes may put a permanent', () => {
    expect(
      play('Círdan the Shipwright', {
        seats: {
          P1: {
            hand: ['Scenario Ogre'],
            battlefield: ['Círdan the Shipwright'],
            libraryTop: ['Plains'],
          },
          P2: { libraryTop: ['Island', 'Island'] },
        },
        script: [
          P1('Declare attackers', ['P2']),
          P1('/P2/'),
          P2('/P2/'),
          { ...P1('/P3/'), player: 'P3' },
          { ...P1('/P4/'), player: 'P4' },
          P1('/Scenario Ogre/'),
        ],
        expect: [
          zone('P1', 'battlefield', ['Scenario Ogre'], []),
          zone('P2', 'hand', ['Island', 'Island'], []),
        ],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('drifter-land — a land on top changes nothing', () => {
    expect(
      play('Vesuvan Drifter', {
        seats: { P1: { battlefield: ['Vesuvan Drifter'], libraryTop: ['Plains'] }, P2: {} },
        script: [P1('Reveal it'), P1('Declare attackers', ['P2'])],
        expect: [life('P2', 38), zone('P1', 'battlefield', ['Vesuvan Drifter'], [])],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
});
