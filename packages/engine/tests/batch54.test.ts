/**
 * Batch 54 readings:
 * - "A. If C, B instead": the replacement is read, never dropped.
 * - mass effects bounded by X, by a counted toughness, or by the player who controls or owns them.
 * - counters and returns aimed at abilities, legendary spells, or "spell or creature".
 * - "each player" lists, several kinds of counter at once, linked exile and return, "enters
 *   tapped", "deals damage to you" and "put into a graveyard from anywhere" triggers.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch54-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Whirlpool Rider'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
  } as OracleCard);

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
  creature('Scenario Bear', 'Bear'),
  creature('Scenario Ogre', 'Ogre', '3'),
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Titan', 'Giant', '6'),
  creature('Scenario Vampire', 'Vampire'),
  creature('Scenario Bird', 'Bird', '1', 'Flying'),
  { ...creature('Scenario Baron', 'Human', '3'), typeLine: 'Legendary Creature — Human' },
  creature('Scenario Pinger', 'Goblin', '1', '{T}: This creature deals 1 damage to any target.'),
  spell('Scenario Trinket', 'Artifact', ''),
  spell('Scenario Shrine', 'Enchantment', ''),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Tutor', 'Sorcery', 'You gain 1 life.'),
  spell('Scenario Theft', 'Sorcery', 'Gain control of target permanent.'),
  spell('Scenario Recall', 'Instant', "Return target spell or permanent to its owner's hand."),
  spell('Scenario Undo', 'Instant', 'Destroy target enchantment.'),
  spell('Scenario Wane', 'Instant', 'Remove a charge counter from target artifact.'),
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
    'batch54.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});

const COMBAT = { continue: { throughCombat: true } };
const END_STEP = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
};

describe('batch 54', () => {
  it('batch54-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch54-refusals — a replacement or a bound that cannot be read stays unread', () => {
    for (const line of [
      'When this creature enters, draw a card. If you control a Wibble, draw two cards instead.',
      'When this creature enters, draw a card. If a creature would die this turn, exile it instead.',
      'When this creature enters, destroy all creatures with mana value X or less.',
      "When this creature leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
      'When this creature enters, put a +1/+1 counter and a wibble counter on target creature.',
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  it('visions-of-beyond — Visions of Beyond counts any one graveyard', () => {
    const cast = (mine: number, theirs: number, has: string[], lacks: string[]) =>
      play('Visions of Beyond', {
        seats: {
          P1: {
            hand: ['Visions of Beyond'],
            battlefield: ['Island'],
            graveyard: lands('Swamp', mine),
            libraryTop: ['Forest', 'Plains', 'Mountain'],
          },
          P2: { graveyard: lands('Swamp', theirs) },
        },
        script: [P1('/^Cast Visions of Beyond/')],
        expect: [zone('P1', 'hand', has, lacks)],
      });
    expect(cast(0, 20, ['Forest', 'Plains', 'Mountain'], [])).toEqual([]);
    // Ten and ten are not one graveyard with twenty.
    expect(cast(10, 10, ['Forest'], ['Plains'])).toEqual([]);
  });

  it("witchs-oven — Witch's Oven makes two Foods for toughness 4 or greater", () => {
    const bake = (name: string, foods: string[]) =>
      play("Witch's Oven", {
        seats: { P1: { battlefield: ["Witch's Oven", name] } },
        script: [P1("/Witch's Oven/")],
        expect: [zone('P1', 'battlefield', foods), zone('P1', 'graveyard', [name])],
      });
    const foods = () =>
      lastRun!.engine.getState().battlefield.filter((perm) => perm.name === 'Food').length;
    expect(bake('Scenario Titan', ['Food'])).toEqual([]);
    expect(foods()).toBe(2);
    expect(bake('Scenario Bear', ['Food'])).toEqual([]);
    expect(foods()).toBe(1);
  });

  it('blade-of-the-bloodchief — Blade of the Bloodchief gives a Vampire two counters', () => {
    const wield = (name: string, size: number) =>
      play('Blade of the Bloodchief', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: [
              'Swamp',
              name,
              { card: 'Blade of the Bloodchief', attachedTo: { player: 'P1', card: name } },
            ],
          },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Ogre'])],
        expect: [stats(name, size, size)],
      });
    expect(wield('Scenario Vampire', 4)).toEqual([]);
    expect(wield('Scenario Bear', 3)).toEqual([]);
  });

  it('might-of-old-krosa — Might of Old Krosa is bigger only in your main phase', () => {
    const board = {
      P1: { hand: ['Might of Old Krosa'], battlefield: ['Forest', 'Scenario Bear'] },
    };
    expect(
      play('Might of Old Krosa', {
        seats: board,
        script: [P1('/^Cast Might of Old Krosa/', ['Scenario Bear'])],
        expect: [stats('Scenario Bear', 6, 6)],
      }),
    ).toEqual([]);
    expect(
      play('Might of Old Krosa', {
        seats: board,
        script: [
          P1('Declare attackers', ['P2']),
          P1('/^Cast Might of Old Krosa/', ['Scenario Bear']),
        ],
        expect: [life('P2', 36)],
        ...COMBAT,
      }),
    ).toEqual([]);
  });

  it('lofty-denial — Lofty Denial asks for {4} with a flyer', () => {
    const deny = (extra: string[], resolved: boolean) =>
      play('Lofty Denial', {
        seats: {
          P1: {
            hand: ['Lofty Denial', 'Scenario Tutor'],
            battlefield: [...lands('Island', 5), ...extra],
          },
        },
        // Two lands are left: enough for {1}, not for {4}.
        script: [
          P1('/^Cast Scenario Tutor/'),
          P1('/^Cast Lofty Denial/', ['Scenario Tutor']),
          ...(resolved ? [P1('/[Pp]ay/')] : []),
        ],
        expect: [life('P1', resolved ? 41 : 40)],
      });
    expect(deny([], true)).toEqual([]);
    expect(deny(['Scenario Bird'], false)).toEqual([]);
  });

  it('anticognition — Anticognition counters outright against a full graveyard', () => {
    const deny = (cards: number, countered: boolean) =>
      play('Anticognition', {
        seats: {
          P1: {
            hand: ['Anticognition', 'Scenario Bear'],
            battlefield: lands('Island', 5),
            libraryTop: ['Forest', 'Plains'],
          },
          P2: { graveyard: lands('Swamp', cards) },
        },
        script: [
          P1('/^Cast Scenario Bear/'),
          P1('/^Cast Anticognition/', ['Scenario Bear']),
          ...(countered
            ? [P1('/Forest on top/'), P1('/Plains on top/'), P1('Keep the current top order')]
            : [P1('/[Pp]ay/')]),
        ],
        expect: [zone('P1', countered ? 'graveyard' : 'battlefield', ['Scenario Bear'])],
      });
    expect(deny(8, true)).toEqual([]);
    expect(deny(7, false)).toEqual([]);
  });

  it('increasing-confusion — Increasing Confusion mills twice X from the graveyard', () => {
    const top = ['Swamp', 'Forest', 'Plains', 'Mountain', 'Island'];
    const mill = (from: 'hand' | 'graveyard', count: number) =>
      play('Increasing Confusion', {
        seats: {
          P1: { [from]: ['Increasing Confusion'], battlefield: lands('Island', 3) },
          P2: { libraryTop: top },
        },
        script: [P1('/Increasing Confusion.*X ?= ?2/', ['P2'])],
        expect: [zone('P2', 'graveyard', top.slice(0, count), top.slice(count))],
      });
    expect(mill('hand', 2)).toEqual([]);
    expect(mill('graveyard', 4)).toEqual([]);
  });

  it('the-final-days — The Final Days counts creature cards from the graveyard', () => {
    const horrors = () =>
      lastRun!.engine.getState().battlefield.filter((perm) => perm.name === 'Horror').length;
    expect(
      play('The Final Days', {
        seats: {
          P1: {
            graveyard: [
              'The Final Days',
              'Scenario Bear',
              'Scenario Ogre',
              'Scenario Elf',
              'Island',
            ],
            battlefield: lands('Swamp', 6),
          },
        },
        script: [P1('/The Final Days/')],
        expect: [zone('P1', 'battlefield', ['Horror']), zone('P1', 'exile', ['The Final Days'])],
      }),
    ).toEqual([]);
    expect(horrors()).toBe(3);
  });

  it("vicious-rivalry-and-fix-whats-broken — Vicious Rivalry and Fix What's Broken pay X life", () => {
    expect(
      play('Vicious Rivalry', {
        seats: {
          P1: {
            hand: ['Vicious Rivalry'],
            battlefield: lands('Swamp', 2).concat(lands('Forest', 2)),
          },
          P2: {
            battlefield: [
              'Scenario Bear',
              'Scenario Trinket',
              'Scenario Shrine',
              'Teysa, Envoy of Ghosts',
            ],
          },
        },
        script: [P1('/^Cast Vicious Rivalry.*X ?= ?1$/')],
        expect: [
          life('P1', 39),
          zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Trinket']),
          zone('P2', 'battlefield', ['Scenario Shrine', 'Teysa, Envoy of Ghosts']),
        ],
      }),
    ).toEqual([]);
    expect(
      play("Fix What's Broken", {
        seats: {
          P1: {
            hand: ["Fix What's Broken"],
            battlefield: ['Plains', 'Plains', 'Swamp', 'Swamp'],
            graveyard: [
              'Scenario Bear',
              'Scenario Trinket',
              'Scenario Shrine',
              'Amulet of Vigor',
              'Teysa, Envoy of Ghosts',
            ],
          },
        },
        script: [P1("/^Cast Fix What's Broken.*X ?= ?1$/")],
        expect: [
          life('P1', 39),
          zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Trinket', 'Amulet of Vigor']),
          zone('P1', 'graveyard', ['Scenario Shrine', 'Teysa, Envoy of Ghosts']),
        ],
      }),
    ).toEqual([]);
  });

  it('engulf-the-shore — Engulf the Shore compares toughness with your Islands', () => {
    expect(
      play('Engulf the Shore', {
        seats: {
          P1: {
            hand: ['Engulf the Shore'],
            battlefield: [...lands('Island', 3), 'Swamp', 'Scenario Bear'],
          },
          P2: { battlefield: ['Scenario Ogre', 'Scenario Titan', 'Island'] },
        },
        script: [P1('/^Cast Engulf the Shore/')],
        expect: [
          zone('P1', 'hand', ['Scenario Bear']),
          zone('P2', 'hand', ['Scenario Ogre']),
          zone('P2', 'battlefield', ['Scenario Titan']),
        ],
      }),
    ).toEqual([]);
  });

  it("hurkyls-recall — Hurkyl's Recall returns what the player owns, whoever controls it", () => {
    expect(
      play("Hurkyl's Recall", {
        seats: {
          P1: {
            hand: ["Hurkyl's Recall"],
            battlefield: ['Island', 'Island', 'Scenario Trinket'],
          },
          P2: {
            battlefield: [
              'Amulet of Vigor',
              { card: "Witch's Oven", controller: 'P3' },
              'Scenario Bear',
            ],
          },
        },
        script: [P1("/^Cast Hurkyl's Recall/", ['P2'])],
        expect: [
          zone('P2', 'hand', ['Amulet of Vigor', "Witch's Oven"]),
          zone('P2', 'battlefield', ['Scenario Bear']),
          zone('P1', 'battlefield', ['Scenario Trinket']),
        ],
      }),
    ).toEqual([]);
  });

  it('overwhelming-forces — Overwhelming Forces draws for each creature destroyed', () => {
    expect(
      play('Overwhelming Forces', {
        seats: {
          P1: {
            hand: ['Overwhelming Forces'],
            battlefield: [...lands('Swamp', 8), 'Scenario Elf'],
            libraryTop: ['Forest', 'Plains', 'Mountain'],
          },
          P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Scenario Trinket'] },
          P3: { battlefield: ['Scenario Titan'] },
        },
        script: [P1('/^Cast Overwhelming Forces/', ['P2'])],
        expect: [
          zone('P1', 'hand', ['Forest', 'Plains'], ['Mountain']),
          zone('P1', 'battlefield', ['Scenario Elf']),
          zone('P2', 'battlefield', ['Scenario Trinket']),
          zone('P3', 'battlefield', ['Scenario Titan']),
        ],
      }),
    ).toEqual([]);
  });

  it('tempest-caller — Tempest Caller taps only the chosen opponent’s creatures', () => {
    expect(
      play('Tempest Caller', {
        seats: {
          P1: { hand: ['Tempest Caller'], battlefield: [...lands('Island', 4), 'Scenario Elf'] },
          P2: { battlefield: ['Scenario Bear'] },
          P3: { battlefield: ['Scenario Ogre'] },
        },
        script: [
          P1('/^Cast Tempest Caller/'),
          { player: 'P1', choose: 'Targets for Tempest Caller', targets: ['P2'] },
        ],
        expect: [
          { tapped: { card: 'Scenario Bear', equals: true, player: 'P2' } },
          { tapped: { card: 'Scenario Ogre', equals: false, player: 'P3' } },
          { tapped: { card: 'Scenario Elf', equals: false } },
        ],
      }),
    ).toEqual([]);
  });

  it('winds-of-change — Winds of Change gives each player as many cards as they had', () => {
    expect(
      play('Winds of Change', {
        seats: {
          P1: { hand: ['Winds of Change', 'Island', 'Island'], battlefield: ['Mountain'] },
          P2: { hand: ['Forest', 'Forest', 'Forest'] },
        },
        script: [P1('/^Cast Winds of Change/')],
        expect: [],
      }),
    ).toEqual([]);
    const sizes = lastRun!.engine.getState().players.map((player) => player.hand.length);
    expect(sizes).toEqual([2, 3, 0, 0]);
  });

  it('death-cloud — Death Cloud takes X from every player', () => {
    expect(
      play('Death Cloud', {
        seats: {
          P1: { hand: ['Death Cloud'], battlefield: lands('Swamp', 5) },
          P2: {
            hand: ['Island', 'Island', 'Island'],
            battlefield: ['Scenario Bear', 'Forest', 'Forest'],
          },
        },
        script: [
          P1('/^Cast Death Cloud.*X ?= ?2/'),
          ...['', ''].map(() => ({ player: 'P2', choose: 'Discard Island' })),
          P1('Sacrifice Swamp'),
          P1('Sacrifice Swamp'),
        ],
        expect: [
          life('P1', 38),
          life('P2', 38),
          zone('P2', 'hand', ['Island']),
          zone('P2', 'graveyard', ['Scenario Bear', 'Forest', 'Forest', 'Island', 'Island']),
          zone('P1', 'graveyard', ['Swamp', 'Swamp']),
        ],
      }),
    ).toEqual([]);
  });

  it('mindslicer — Mindslicer empties every hand', () => {
    expect(
      play('Mindslicer', {
        seats: {
          P1: { hand: ['Scenario Doom', 'Island'], battlefield: ['Swamp', 'Mindslicer'] },
          P2: { hand: ['Forest', 'Plains'] },
        },
        script: [
          P1('/^Cast Scenario Doom/', ['Mindslicer']),
          { player: 'P2', choose: 'Discard Forest' },
        ],
        expect: [zone('P1', 'hand', [], ['Island']), zone('P2', 'graveyard', ['Forest', 'Plains'])],
      }),
    ).toEqual([]);
  });

  it('hindering-light-and-confound — Hindering Light and Confound check what the spell targets', () => {
    const counter = (card: string, target: string) =>
      play(card, {
        seats: {
          P1: {
            hand: [card, 'Scenario Doom'],
            battlefield: ['Swamp', 'Plains', 'Island', 'Island', 'Scenario Bear'],
            libraryTop: ['Mountain'],
          },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [P1('/^Cast Scenario Doom/', [target]), P1(`/^Cast ${card}/`, ['Scenario Doom'])],
        expect: [
          zone('P1', 'hand', ['Mountain']),
          zone(target === 'Scenario Bear' ? 'P1' : 'P2', 'battlefield', [target]),
        ],
      });
    expect(counter('Hindering Light', 'Scenario Bear')).toEqual([]);
    expect(counter('Confound', 'Scenario Ogre')).toEqual([]);
    // The spell targets nothing of yours, so Hindering Light has no legal target.
    expect(() => counter('Hindering Light', 'Scenario Ogre')).toThrow(/unused step/);
  });

  it('spell-or-permanent — "return target spell or permanent" reaches a permanent and a spell', () => {
    const bounce = (cast: string[], target: string, seat: string) =>
      play('Whirlpool Rider', {
        seats: {
          P1: {
            hand: [...cast, 'Scenario Recall'],
            battlefield: lands('Island', 3),
          },
          P2: { battlefield: ['Scenario Trinket'] },
        },
        script: [
          ...cast.map((name) => P1(`/^Cast ${name}/`)),
          P1('/^Cast Scenario Recall/', [target]),
        ],
        expect: [zone(seat, 'hand', [target])],
      });
    expect(bounce([], 'Scenario Trinket', 'P2')).toEqual([]);
    expect(bounce(['Scenario Bear'], 'Scenario Bear', 'P1')).toEqual([]);
  });

  it('evil-reawakened — Evil Reawakened adds two counters', () => {
    expect(
      play('Evil Reawakened', {
        seats: {
          P1: {
            hand: ['Evil Reawakened'],
            battlefield: lands('Swamp', 5),
            graveyard: ['Scenario Bear'],
          },
        },
        script: [P1('/^Cast Evil Reawakened/', ['Scenario Bear'])],
        expect: [stats('Scenario Bear', 4, 4)],
      }),
    ).toEqual([]);
  });

  it('the-locust-god — The Locust God returns to hand at the next end step', () => {
    expect(
      play('The Locust God', {
        seats: {
          P1: { hand: ['Scenario Doom'], battlefield: ['Swamp', 'The Locust God'] },
        },
        script: [P1('/^Cast Scenario Doom/', ['The Locust God'])],
        expect: [zone('P1', 'graveyard', ['The Locust God'])],
      }),
    ).toEqual([]);
    expect(
      play('The Locust God', {
        seats: {
          P1: { hand: ['Scenario Doom'], battlefield: ['Swamp', 'The Locust God'] },
        },
        script: [P1('/^Cast Scenario Doom/', ['The Locust God'])],
        expect: [zone('P1', 'hand', ['The Locust God'])],
        ...END_STEP,
      }),
    ).toEqual([]);
  });

  it('profane-memento — Profane Memento reads the graveyard’s owner', () => {
    const kill = (seat: 'P1' | 'P2', total: number) =>
      play('Profane Memento', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Swamp', 'Profane Memento', ...(seat === 'P1' ? ['Scenario Bear'] : [])],
          },
          ...(seat === 'P2'
            ? { P2: { battlefield: [{ card: 'Scenario Bear', controller: 'P1' }] } }
            : {}),
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Bear'])],
        expect: [life('P1', total), zone(seat, 'graveyard', ['Scenario Bear'])],
      });
    expect(kill('P2', 41)).toEqual([]);
    expect(kill('P1', 40)).toEqual([]);
  });

  it('sledge-class-seedship — Sledge-Class Seedship has its attack ability only at seven counters', () => {
    const def = interpretCard(pinned('Sledge-Class Seedship'));
    expect(def.staticEffects).toContainEqual(
      expect.objectContaining({
        op: {
          layer: 6,
          addTrigger: expect.objectContaining({
            trigger: expect.objectContaining({ when: 'attacks' }),
          }),
        },
        condition: {
          kind: 'hasCounters',
          selector: { kind: 'self' },
          counter: 'charge',
          cmp: '>=',
          n: 7,
        },
      }),
    );
    // Six counters are not enough to be a creature, so there is no attack to declare.
    expect(
      play('Sledge-Class Seedship', {
        seats: {
          P1: { battlefield: [{ card: 'Sledge-Class Seedship', counters: { charge: 6 } }] },
        },
        script: [],
        expect: [life('P2', 40)],
        ...COMBAT,
      }),
    ).toEqual([]);
    expect(
      play('Sledge-Class Seedship', {
        seats: {
          P1: {
            hand: ['Scenario Bear'],
            battlefield: [{ card: 'Sledge-Class Seedship', counters: { charge: 7 } }],
          },
        },
        script: [
          P1('Declare attackers', ['P2']),
          P1('/^(Yes|Use|Accept)/'),
          P1('Put Scenario Bear onto the battlefield'),
        ],
        expect: [zone('P1', 'battlefield', ['Scenario Bear']), life('P2', 36)],
        ...COMBAT,
      }),
    ).toEqual([]);
  });

  it('commune-with-lava — Commune with Lava exiles X cards you may play', () => {
    expect(
      play('Commune with Lava', {
        seats: {
          P1: {
            hand: ['Commune with Lava'],
            battlefield: lands('Mountain', 4),
            libraryTop: ['Forest', 'Plains', 'Swamp'],
          },
        },
        script: [P1('/^Cast Commune with Lava.*X ?= ?2/'), P1('/^Play Forest/')],
        expect: [zone('P1', 'battlefield', ['Forest']), zone('P1', 'exile', ['Plains'], ['Swamp'])],
      }),
    ).toEqual([]);
  });

  it('tainted-indulgence — Tainted Indulgence counts mana values, not cards', () => {
    const cast = (graveyard: string[], discards: boolean) =>
      play('Tainted Indulgence', {
        seats: {
          P1: {
            hand: ['Tainted Indulgence'],
            battlefield: ['Island', 'Swamp'],
            libraryTop: ['Forest', 'Plains'],
            graveyard,
          },
        },
        script: [P1('/^Cast Tainted Indulgence/'), ...(discards ? [P1('Discard Forest')] : [])],
        expect: [zone('P1', 'hand', discards ? ['Plains'] : ['Forest', 'Plains'])],
      });
    // Mana values 0, 1, 2, 4 and 7.
    const five = [
      'Swamp',
      'Scenario Bear',
      'Gift of the Viper',
      'Exhume',
      'Tempest Caller',
      'Teysa, Envoy of Ghosts',
    ];
    expect(cast(five, false)).toEqual([]);
    expect(cast([...five.slice(0, 5), 'Scenario Elf', 'Scenario Ogre'], true)).toEqual([]);
  });

  it('teysa-and-hissing-miasma — Teysa, Envoy of Ghosts and Hissing Miasma answer attacks on you', () => {
    const attack = (card: string, expected: unknown[]) =>
      play(card, {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: [{ card, tapped: true }] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [{ player: 'P2', choose: 'Declare attackers', targets: ['P1'] }],
        expect: expected,
        ...COMBAT,
      });
    expect(
      attack('Teysa, Envoy of Ghosts', [
        life('P1', 38),
        zone('P1', 'battlefield', ['Spirit']),
        zone('P2', 'graveyard', ['Scenario Bear']),
      ]),
    ).toEqual([]);
    expect(attack('Hissing Miasma', [life('P1', 38), life('P2', 39)])).toEqual([]);
  });

  it('lotus-field — Lotus Field sacrifices two lands', () => {
    expect(
      play('Lotus Field', {
        seats: { P1: { hand: ['Lotus Field'], battlefield: ['Forest', 'Island'] } },
        script: [P1('/^Play Lotus Field/'), P1('Sacrifice Forest'), P1('Sacrifice Island')],
        expect: [
          zone('P1', 'battlefield', ['Lotus Field'], ['Forest', 'Island']),
          { tapped: { card: 'Lotus Field', equals: true } },
        ],
      }),
    ).toEqual([]);
  });

  it('wildfire — Wildfire', () => {
    expect(
      play('Wildfire', {
        seats: {
          P1: { hand: ['Wildfire'], battlefield: lands('Mountain', 6) },
          P2: { battlefield: ['Forest', 'Forest', 'Scenario Bear', 'Scenario Titan'] },
        },
        script: [
          P1('/^Cast Wildfire/'),
          ...Array.from({ length: 4 }, () => P1('Sacrifice Mountain')),
        ],
        expect: [
          zone('P1', 'graveyard', lands('Mountain', 4)),
          zone('P2', 'battlefield', ['Scenario Titan'], ['Forest', 'Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });

  it('chart-a-course-after-attacking — Chart a Course keeps both cards after an attack', () => {
    expect(
      play('Chart a Course', {
        turn: { phase: 'precombatMain' },
        seats: {
          P1: {
            hand: ['Chart a Course'],
            battlefield: ['Island', 'Island', 'Scenario Bear'],
            libraryTop: ['Forest', 'Plains'],
          },
        },
        script: [
          P1('Pass priority'),
          P1('Declare attackers', ['P2']),
          P1('/^Cast Chart a Course/'),
        ],
        expect: [zone('P1', 'hand', ['Forest', 'Plains'])],
        ...END_STEP,
      }),
    ).toEqual([]);
  });

  it('composer-of-spring — Composer of Spring offers creatures only with six enchantments', () => {
    const cast = (shrines: number, pick: string) =>
      play('Composer of Spring', {
        seats: {
          P1: {
            hand: ['Scenario Shrine', 'Scenario Bear', 'Forest'],
            battlefield: ['Island', 'Composer of Spring', ...lands('Scenario Shrine', shrines)],
          },
        },
        script: [
          P1('/^Cast Scenario Shrine/'),
          P1('/^(Yes|Use|Accept)/'),
          P1(`Put ${pick} onto the battlefield`),
        ],
        expect: [zone('P1', 'battlefield', [pick]), { tapped: { card: pick, equals: true } }],
      });
    expect(cast(5, 'Scenario Bear')).toEqual([]);
    expect(cast(4, 'Forest')).toEqual([]);
    expect(() => cast(4, 'Scenario Bear')).toThrow();
  });

  it('batch54-station-threshold — Sledge-Class Seedship: a triggered ability survives losing the threshold', () => {
    const attackWith = (charge: number, script: unknown[]) =>
      play('Sledge-Class Seedship', {
        ...COMBAT,
        seats: {
          P1: {
            hand: ['Scenario Bear', 'Scenario Wane'],
            battlefield: [{ card: 'Sledge-Class Seedship', counters: { charge } }, 'Mountain'],
          },
        },
        script,
        expect: [
          zone('P1', 'battlefield', ['Scenario Bear']),
          zone('P1', 'graveyard', ['Scenario Wane']),
        ],
      });
    // The threshold says when it has the ability (CR 721.2a); it is not an intervening if.
    expect(
      attackWith(7, [
        P1('Declare attackers', ['P2']),
        P1('/Cast Scenario Wane/', ['Sledge-Class Seedship']),
        P1('/^(Yes|Use|Accept)/'),
        P1('Put Scenario Bear onto the battlefield'),
      ]),
    ).toEqual([]);
  });
});
