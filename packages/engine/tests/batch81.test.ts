/**
 * Batch 81: one-off triggered abilities, fourth part. The scenario files play each card's main line; these are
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
  spell('Scenario Mine', 'Land', '{T}, Sacrifice this land: You gain 1 life.', '{0}'),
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
    'batch81.test.ts',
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

const YES = '/^(Yes|Use|Pay|Return|Do)/';
const TARGETS = '/^Targets for/';
const tokens = (card: string, count: number) =>
  count === 0
    ? zone('P1', 'battlefield', [], [card])
    : { zone: { player: 'P1', zone: 'battlefield', has: Array<string>(count).fill(card) } };

describe('batch 81', () => {
  it('oubliette-leaves — the creature phases in tapped with its Aura', () => {
    expect(
      play('Oubliette', {
        seats: {
          P1: {
            hand: ['Oubliette', 'Scenario Break'],
            battlefield: ['Swamp', 'Swamp', 'Swamp', 'Mountain'],
          },
          P2: {
            battlefield: [
              'Scenario Ogre',
              { card: 'Scenario Mantle', attachedTo: { player: 'P2', card: 'Scenario Ogre' } },
            ],
          },
        },
        script: [
          cast('Oubliette'),
          P1('Pass priority'),
          P1('Pass priority'),
          cast('Scenario Break', 'Oubliette'),
        ],
        expect: [
          zone('P2', 'battlefield', ['Scenario Ogre', 'Scenario Mantle']),
          { tapped: { card: 'Scenario Ogre', player: 'P2', equals: true } },
        ],
      }),
    ).toEqual([]);
  });
  it('fatespinner-draw — no card and no draw step', () => {
    expect(
      play('Fatespinner', {
        seats: { P1: { battlefield: ['Fatespinner'] }, P2: { libraryTop: ['Plains'] } },
        script: [P2('/draw step/')],
        expect: [zone('P2', 'library', ['Plains']), zone('P2', 'hand', [], ['Plains'])],
        turn: { player: 'P1' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it('fatespinner-main — P2 gets no main phase to cast in', () => {
    expect(
      play('Fatespinner', {
        seats: {
          P1: { battlefield: ['Fatespinner'] },
          P2: { hand: ['Scenario Salve'], battlefield: ['Mountain'] },
        },
        script: [P2('/main phase/')],
        expect: [life('P2', 40), zone('P2', 'hand', ['Scenario Salve'])],
        turn: { player: 'P1' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it("advokist-truce — a player who takes counters can't attack you", () => {
    expect(
      play('Orzhov Advokist', {
        seats: { P1: { battlefield: ['Orzhov Advokist'] }, P2: { battlefield: ['Scenario Bear'] } },
        script: [P1('/no counters/'), P2('/Scenario Bear/')],
        expect: [
          { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 2, player: 'P2' } },
        ],
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
    const state = lastRun!.engine.getState() as unknown as {
      attackRequirements?: { restrictions: unknown }[];
    };
    expect(state.attackRequirements?.map((entry) => entry.restrictions)).toEqual([
      [{ kind: 'cantAttackPlayer', playerId: 'P1' }],
    ]);
  });
  it('yedora-forest — the face-down card taps for green', () => {
    expect(
      play('Yedora, Grave Gardener', {
        seats: {
          P1: {
            hand: ['Scenario Doom', 'Scenario Verdure'],
            battlefield: ['Yedora, Grave Gardener', 'Scenario Bear', 'Mountain'],
          },
          P2: {},
        },
        script: [cast('Scenario Doom', 'Scenario Bear'), P1(YES), cast('Scenario Verdure')],
        expect: [life('P1', 43)],
      }),
    ).toEqual([]);
  });
  it('crawling-second — a later land the same turn makes no Insect', () => {
    expect(
      play('Crawling Sensation', {
        seats: {
          P1: {
            hand: ['Scenario Grind', 'Scenario Grind'],
            battlefield: ['Crawling Sensation', 'Mountain', 'Mountain'],
            libraryTop: ['Forest', 'Island'],
          },
          P2: {},
        },
        script: [cast('Scenario Grind'), cast('Scenario Grind')],
        expect: [tokens('Insect', 1), zone('P1', 'graveyard', ['Forest', 'Island'])],
      }),
    ).toEqual([]);
  });
  it('crawling-two-costs — lands sacrificed to two activations are two events', () => {
    expect(
      play('Crawling Sensation', {
        seats: {
          P1: { battlefield: ['Crawling Sensation', 'Scenario Mine', 'Scenario Mine'] },
          P2: {},
        },
        script: [P1('/Scenario Mine/'), P1('/Scenario Mine/')],
        expect: [tokens('Insect', 1), life('P1', 42)],
      }),
    ).toEqual([]);
    const insects = lastRun!.engine
      .getState()
      .battlefield.filter((permanent) => permanent.name === 'Insect');
    expect(insects).toHaveLength(1);
  });
  it('bombardment-gone — cards exiled earlier are copied after it leaves', () => {
    expect(
      play('Arcane Bombardment', {
        seats: {
          P1: {
            hand: ['Scenario Salve', 'Scenario Mend'],
            battlefield: ['Arcane Bombardment', 'Mountain', 'Mountain'],
            graveyard: ['Scenario Boon'],
          },
          P2: { hand: ['Scenario Break'], battlefield: ['Mountain'] },
        },
        script: [
          cast('Scenario Mend'),
          P1('/Cast .*Scenario Boon/'),
          cast('Scenario Salve'),
          P2('/^Cast Scenario Break/', ['Arcane Bombardment']),
          P1('/Cast .*Scenario Boon/'),
          P1('/Cast .*Scenario Mend/'),
        ],
        expect: [life('P1', 49), zone('P1', 'graveyard', ['Arcane Bombardment'])],
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });
  it('terramancer-played — a land that was played is no event', () => {
    expect(
      play('Deep Gnome Terramancer', {
        seats: {
          P1: { battlefield: ['Deep Gnome Terramancer'], libraryTop: ['Plains'] },
          P2: { hand: ['Island'] },
        },
        script: [P2('/^Play Island/')],
        expect: [zone('P1', 'battlefield', [], ['Plains']), zone('P2', 'battlefield', ['Island'])],
        turn: { player: 'P2' },
      }),
    ).toEqual([]);
  });
  it('cair-andros-exact — exactly lethal damage has no excess', () => {
    expect(
      play('Fall of Cair Andros', {
        seats: {
          P1: { hand: ['Scenario Reaping'], battlefield: ['Fall of Cair Andros', 'Mountain'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [cast('Scenario Reaping', 'Scenario Bear')],
        expect: [tokens('Orc Army', 0), zone('P2', 'graveyard', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('render-no-warrior — damage from a Bear alone does nothing', () => {
    expect(
      play('Mindblade Render', {
        seats: { P1: { battlefield: ['Mindblade Render', 'Scenario Bear'] }, P2: {} },
        script: [P1('Declare attackers', ['__no_attack__', 'P2'])],
        expect: [life('P1', 40)],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('render-any-warrior — one card for two Warriors', () => {
    expect(
      play('Mindblade Render', {
        seats: { P1: { battlefield: ['Mindblade Render', 'Scenario Warrior'] }, P2: {} },
        script: [P1('Declare attackers', ['P2', 'P3'])],
        expect: [life('P1', 39)],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });
  it('sauron-ring-bearer — the Wraith stays while Sauron bears the Ring', () => {
    expect(
      play('Sauron, the Necromancer', {
        seats: {
          P1: {
            hand: ['Scenario Temptation'],
            battlefield: ['Sauron, the Necromancer', 'Mountain'],
            graveyard: ['Scenario Bear'],
          },
          P2: {},
        },
        script: [cast('Scenario Temptation'), P1('Declare attackers', ['P2']), P1('/P2/')],
        expect: [zone('P1', 'battlefield', ['Scenario Bear'])],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it('hofri-returns — the exiled card follows the Spirit', () => {
    expect(
      play('Hofri Ghostforge', {
        seats: {
          P1: {
            hand: ['Scenario Doom', 'Scenario Doom'],
            battlefield: ['Hofri Ghostforge', 'Scenario Bear', 'Mountain', 'Mountain'],
          },
          P2: {},
        },
        script: [
          cast('Scenario Doom', 'Scenario Bear'),
          P1('Pass priority'),
          P1('Pass priority'),
          cast('Scenario Doom', 'Scenario Bear'),
        ],
        expect: [
          zone('P1', 'graveyard', ['Scenario Bear']),
          zone('P1', 'exile', [], ['Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });
  it('baral-ragavan — casting nothing makes Ragavan', () => {
    expect(
      play('Baral and Kari Zev', {
        seats: {
          P1: { hand: ['Scenario Salve'], battlefield: ['Baral and Kari Zev', 'Mountain'] },
          P2: {},
        },
        script: [cast('Scenario Salve')],
        expect: [
          tokens('First Mate Ragavan', 1),
          { keywords: { card: 'First Mate Ragavan', player: 'P1', has: ['haste'] } },
        ],
      }),
    ).toEqual([]);
  });
  it('etrata-three — three hit counters lose the game', () => {
    expect(
      play('Etrata, the Silencer', {
        seats: {
          P1: { battlefield: ['Etrata, the Silencer', 'Scenario Assassin', 'Scenario Slayer'] },
          P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Scenario Elf'] },
        },
        script: [
          P1('Declare attackers', ['P2', 'P2', 'P2']),
          P2('Declare blockers', ['__no_block__', '__no_block__', '__no_block__']),
          P1('/^Etrata/'),
          P1(TARGETS, ['Scenario Elf']),
          P1('/^Scenario Assassin/'),
          P1(TARGETS, ['Scenario Bear']),
          P1(TARGETS, ['Scenario Ogre']),
        ],
        expect: [zone('P1', 'battlefield', [], ['Etrata, the Silencer', 'Scenario Assassin'])],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
    expect(lastRun!.engine.getState().players.find((player) => player.id === 'P2')?.hasLost).toBe(
      true,
    );
  });
  it('ochre-one — a single counter is too few', () => {
    expect(
      play('Ochre Jelly', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: [
              { card: 'Ochre Jelly', counters: { '+1/+1': 1 } },
              'Scenario Bear',
              'Mountain',
            ],
          },
          P2: {},
        },
        script: [cast('Scenario Doom', 'Ochre Jelly'), P1('Declare attackers', ['__no_attack__'])],
        expect: [zone('P1', 'battlefield', [], ['Ochre Jelly'])],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it("birthing-ritual-guarded — a creature that can't be sacrificed is not offered", () => {
    expect(
      play('Birthing Ritual', {
        seats: {
          P1: {
            battlefield: ['Birthing Ritual', 'Alexios, Deimos of Kosmos'],
            libraryTop: ['Scenario Bear'],
          },
          P2: {},
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [zone('P1', 'battlefield', ['Alexios, Deimos of Kosmos'], ['Scenario Bear'])],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });
  it("kaervek-x — a copy whose X can't be 0 is paid for with a real X", () => {
    expect(
      play('Kaervek, the Punisher', {
        seats: {
          P1: {
            hand: ['Scenario Shock'],
            battlefield: ['Kaervek, the Punisher', 'Mountain', 'Swamp', 'Swamp', 'Swamp'],
            graveyard: ['Scenario Drain'],
          },
          P2: {},
        },
        script: [
          cast('Scenario Shock', 'P2'),
          P1('Target Scenario Drain'),
          P1('/^Cast the copy/'),
          P1('X = 2'),
        ],
        expect: [life('P1', 40), life('P2', 38), zone('P1', 'exile', ['Scenario Drain'])],
      }),
    ).toEqual([]);
  });
  it("kaervek-x-short — nor is it offered when that X can't be paid", () => {
    expect(
      play('Kaervek, the Punisher', {
        seats: {
          P1: {
            hand: ['Scenario Shock'],
            battlefield: ['Kaervek, the Punisher', 'Mountain', 'Swamp'],
            graveyard: ['Scenario Drain'],
          },
          P2: {},
        },
        script: [cast('Scenario Shock', 'P2'), P1('Target Scenario Drain')],
        expect: [life('P1', 40), zone('P1', 'exile', ['Scenario Drain'])],
      }),
    ).toEqual([]);
  });
});
