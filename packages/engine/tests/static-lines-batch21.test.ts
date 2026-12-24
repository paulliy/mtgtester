/**
 * Costs that announce X by what they sacrifice or tap, permanents that enter with a counted number
 * of counters, and lines that read what happened earlier in the turn.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch21-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

const card = (
  name: string,
  typeLine: string,
  manaCost: string,
  oracleText = '',
  pt?: [string, string],
) => ({
  name,
  typeLine,
  ...(manaCost === '' ? {} : { manaCost }),
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const creature = (name: string, types: string, cost: string, pt: [string, string], text = '') =>
  card(name, `Creature — ${types}`, cost, text, pt);
const support = [
  creature('Scenario Bear', 'Bear', '{1}{G}', ['2', '2']),
  creature('Scenario Cub', 'Bear', '{G}', ['1', '1']),
  creature('Scenario Guard', 'Soldier', '{W}', ['1', '1']),
  creature('Scenario Ogre', 'Ogre', '{4}', ['4', '4']),
  creature('Scenario Wisp', 'Spirit', '{W}', ['-1', '3']),
  creature('Scenario Archer', 'Elf Archer', '{G}', ['1', '1']),
  creature('Scenario Squire', 'Human Knight', '{W}', ['1', '1']),
  creature('Scenario Shifter', 'Shapeshifter', '{1}', ['1', '1'], 'Changeling'),
  creature('Scenario Sprite', 'Faerie', '{2}{U}', ['1', '1'], 'Flash'),
  creature('Scenario Colossus', 'Giant', '{4}{G}', ['5', '5']),
  creature(
    'Scenario Horde',
    'Zombie',
    '{3}{B}',
    ['*', '*'],
    "Scenario Horde's power and toughness are each equal to the number of lands you control.",
  ),
  creature('Scenario Healer', 'Elf Druid', '{G}', ['1', '1'], '{T}: You gain 3 life.'),
  card('Scenario Hero', 'Legendary Creature — Human', '{W}', '', ['3', '3']),
  card('Scenario Coin', 'Artifact — Treasure', '{1}'),
  card('Scenario Engine', 'Artifact', '{3}'),
  card('Scenario Echo', 'Sorcery', '{3}', 'You gain 3 life.\nFlashback {3}'),
  card('Scenario Denial', 'Instant', '{U}', 'Counter target spell.'),
  card('Scenario Golem', 'Artifact Creature — Golem', '{1}', '', ['1', '1']),
  card('Scenario Sentry', 'Artifact Creature — Golem', '{1}', '', ['1', '1']),
  card(
    'Scenario Muster',
    'Artifact Creature — Golem',
    '{1}',
    'This creature enters with a +1/+1 counter on it for each other creature you control.',
    ['1', '1'],
  ),
  card(
    'Scenario Vault',
    'Sorcery',
    '{1}',
    'Return all artifact cards from your graveyard to the battlefield.',
  ),
];

function run(card: string, scenario: Record<string, unknown>) {
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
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
    'static-lines-batch20.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return { played: runScenario(parsed, entry), entry };
}
function play(card: string, scenario: Record<string, unknown>) {
  const { played, entry } = run(card, scenario);
  return scenarioFailures(played, entry);
}
const step = (player: string) => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const zone = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: name, ...rule },
});
const life = (player: string, equals: number) => ({ life: { player, equals } });
const combat = { throughCombat: true, toPostcombatMain: true };
/** Whether the script can be played out: a step no option matches is an error. */
const offered = (name: string, scenario: Record<string, unknown>): boolean => {
  try {
    return play(name, { expect: [], ...scenario }).length === 0;
  } catch (error) {
    if (/unused|never offered|does not answer|matches 0/.test(String(error))) return false;
    throw error;
  }
};

const stats = (name: string, power: number, toughness: number) => ({
  stats: { card: name, power, toughness },
});
const tapped = (name: string, equals: boolean, player = 'P1') => ({
  tapped: { card: name, equals, player },
});

describe('the pinned pool', () => {
  it.each(fixture.cards.map(({ card: pin }) => [pin.name, pin] as const))(
    '%s models',
    (_n, pin) => {
      expect(interpretCard(pin).unmodeledReasons).toEqual([]);
    },
  );
});

describe('costs that announce X by what they sacrifice or tap', () => {
  it('Grim Hireling: X is at most the number of Treasures you control', () => {
    const activate = (x: number) =>
      offered('Grim Hireling', {
        seats: {
          P1: { battlefield: ['Grim Hireling', 'Swamp', 'Scenario Coin', 'Scenario Coin'] },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [
          p1(`/Grim Hireling.*X=${x}/`, ['Scenario Ogre']),
          ...(x === 1 ? [p1('Sacrifice Scenario Coin')] : []),
        ],
      });
    expect(activate(1)).toBe(true);
    expect(activate(2)).toBe(true);
    expect(activate(3)).toBe(false);
  });

  it("Scrap Welder: a card with the sacrificed artifact's mana value is too expensive", () => {
    const returns = (target: string) =>
      offered('Scrap Welder', {
        seats: {
          P1: {
            battlefield: ['Scrap Welder', 'Scenario Engine'],
            graveyard: ['Scenario Engine', 'Scenario Coin'],
          },
        },
        script: [p1('/Scrap Welder/', [target])],
      });
    expect(returns('Scenario Coin')).toBe(true);
    expect(returns('Scenario Engine')).toBe(false);
  });

  it('Sidisi, Regent of the Mire: it needs another creature, and X plus 1 exactly', () => {
    const returns = (battlefield: string[], target: string) =>
      offered('Sidisi, Regent of the Mire', {
        seats: {
          P1: {
            battlefield: ['Sidisi, Regent of the Mire', ...battlefield],
            graveyard: ['Scenario Bear', 'Grim Hireling'],
          },
        },
        script: [p1('/Sidisi/', [target])],
      });
    expect(returns(['Scenario Guard'], 'Scenario Bear')).toBe(true);
    expect(returns(['Scenario Guard'], 'Grim Hireling')).toBe(false);
    expect(returns([], 'Scenario Bear')).toBe(false);
  });

  it('Aryel, Knight of Windgrace: X Knights reach power X, not more', () => {
    const destroys = (knights: number, target: string) =>
      offered('Aryel, Knight of Windgrace', {
        seats: {
          P1: {
            battlefield: ['Aryel, Knight of Windgrace', 'Swamp', ...n('Scenario Squire', knights)],
          },
          P2: { battlefield: ['Scenario Bear', 'Scenario Guard'] },
        },
        script: [
          p1(`/Aryel.*X=${knights}/`, [target]),
          ...n('Tap Scenario Squire', knights - 1).map((choice) => p1(choice)),
        ],
      });
    expect(destroys(1, 'Scenario Guard')).toBe(true);
    expect(destroys(1, 'Scenario Bear')).toBe(false);
    expect(destroys(2, 'Scenario Bear')).toBe(true);
  });
});

describe('entering with counted counters', () => {
  it('Banner of Kinship: its bonus reaches creatures that arrive later', () => {
    expect(
      play('Banner of Kinship', {
        seats: {
          P1: {
            battlefield: ['Scenario Bear', ...n('Forest', 7)],
            hand: ['Banner of Kinship', 'Scenario Cub'],
          },
        },
        script: [p1('/^Cast Banner of Kinship/'), p1('/^Cast Scenario Cub/')],
        expect: [
          { counters: { card: 'Banner of Kinship', counter: 'fellowship', equals: 1 } },
          stats('Scenario Cub', 2, 2),
        ],
      }),
    ).toEqual([]);
  });

  it('Banner of Kinship: cards that enter with it are not there to count', () => {
    const returned = (graveyard: string[], already: string[], equals: number) =>
      play('Banner of Kinship', {
        seats: {
          P1: {
            battlefield: ['Wastes', ...already],
            hand: ['Scenario Vault'],
            graveyard,
          },
        },
        script: [p1('/^Cast Scenario Vault/')],
        expect: [
          zone('battlefield', { has: graveyard }),
          { counters: { card: 'Banner of Kinship', counter: 'fellowship', equals } },
        ],
      });
    expect(returned(['Scenario Golem', 'Banner of Kinship'], [], 0)).toEqual([]);
    expect(returned(['Banner of Kinship', 'Scenario Golem'], [], 0)).toEqual([]);
    expect(returned(['Scenario Golem', 'Banner of Kinship'], ['Scenario Sentry'], 1)).toEqual([]);
  });

  it('a creature that enters with a counter for each other creature leaves out fellow entrants', () => {
    expect(
      play('Banner of Kinship', {
        seats: {
          P1: {
            battlefield: ['Wastes', 'Scenario Sentry'],
            hand: ['Scenario Vault'],
            graveyard: ['Scenario Golem', 'Scenario Muster'],
          },
        },
        script: [p1('/^Cast Scenario Vault/')],
        expect: [stats('Scenario Muster', 2, 2)],
      }),
    ).toEqual([]);
  });

  it('Woe Strider: two +1/+1 counters only when it escapes', () => {
    expect(
      play('Woe Strider', {
        seats: {
          P1: {
            battlefield: n('Swamp', 5),
            graveyard: ['Woe Strider', ...n('Scenario Coin', 4)],
          },
        },
        script: [
          p1('/^Cast Woe Strider/'),
          ...n('Exile Scenario Coin', 3).map((choice) => p1(choice)),
        ],
        expect: [stats('Woe Strider', 5, 4)],
      }),
    ).toEqual([]);
    expect(
      play('Woe Strider', {
        seats: { P1: { battlefield: n('Swamp', 3), hand: ['Woe Strider'] } },
        script: [p1('/^Cast Woe Strider/')],
        expect: [stats('Woe Strider', 3, 2), zone('battlefield', { has: ['Goat'] })],
      }),
    ).toEqual([]);
  });

  it('Ancient Imperiosaur: mana from lands adds no counters', () => {
    expect(
      play('Ancient Imperiosaur', {
        seats: { P1: { battlefield: n('Forest', 7), hand: ['Ancient Imperiosaur'] } },
        script: [p1('/^Cast Ancient Imperiosaur/')],
        expect: [stats('Ancient Imperiosaur', 6, 6)],
      }),
    ).toEqual([]);
  });

  it('Slumbering Trudge: X=3 enters untapped without stun counters', () => {
    expect(
      play('Slumbering Trudge', {
        seats: { P1: { battlefield: n('Forest', 4), hand: ['Slumbering Trudge'] } },
        script: [p1('/^Cast Slumbering Trudge.*X=3/')],
        expect: [
          tapped('Slumbering Trudge', false),
          { counters: { card: 'Slumbering Trudge', counter: 'stun', equals: 0 } },
        ],
      }),
    ).toEqual([]);
  });

  it("Investigator's Journal: the player with the most creatures counts, not all of them", () => {
    expect(
      play("Investigator's Journal", {
        seats: {
          P1: {
            battlefield: ['Scenario Bear', ...n('Wastes', 2)],
            hand: ["Investigator's Journal"],
          },
          P2: { battlefield: ['Scenario Bear', 'Scenario Guard', 'Scenario Ogre'] },
        },
        script: [p1("/^Cast Investigator's Journal/")],
        expect: [{ counters: { card: "Investigator's Journal", counter: 'suspect', equals: 3 } }],
      }),
    ).toEqual([]);
  });

  it('Oath of Gideon: only planeswalkers its controller controls get the extra counter', () => {
    expect(
      play('Oath of Gideon', {
        seats: {
          P1: { battlefield: ['Oath of Gideon'] },
          P2: { battlefield: n('Swamp', 5), hand: ['Ob Nixilis Reignited'] },
        },
        turn: { player: 'P2' },
        script: [p2('/^Cast Ob Nixilis Reignited/')],
        expect: [
          {
            counters: {
              card: 'Ob Nixilis Reignited',
              counter: 'loyalty',
              equals: 5,
              player: 'P2',
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('Haldir, Lórien Lieutenant: other Elves get +1/+1 for each counter on him', () => {
    expect(
      play('Haldir, Lórien Lieutenant', {
        seats: {
          P1: {
            battlefield: ['Scenario Archer', 'Scenario Bear', ...n('Forest', 9)],
            hand: ['Haldir, Lórien Lieutenant'],
          },
        },
        script: [p1('/^Cast Haldir.*X=2/'), p1('/Haldir, Lórien Lieutenant.*vigilance/')],
        expect: [
          stats('Scenario Archer', 3, 3),
          { keywords: { card: 'Scenario Archer', player: 'P1', has: ['vigilance'] } },
          stats('Haldir, Lórien Lieutenant', 2, 2),
          stats('Scenario Bear', 2, 2),
        ],
      }),
    ).toEqual([]);
  });
});

describe('counted discounts', () => {
  const castable = (
    name: string,
    lands: string[],
    seat: Record<string, unknown> = {},
    spell = name,
    others: Record<string, unknown> = {},
  ) => {
    const {
      battlefield = [],
      hand = [spell],
      ...rest
    } = seat as {
      battlefield?: string[];
      hand?: string[];
    };
    return offered(name, {
      seats: { P1: { battlefield: [...battlefield, ...lands], hand, ...rest }, ...others },
      script: [p1(`/^Cast ${spell}/`)],
    });
  };

  it('Shadow of Mortality: life above the starting total adds nothing', () => {
    expect(castable('Shadow of Mortality', n('Swamp', 2), { life: 27 })).toBe(true);
    expect(castable('Shadow of Mortality', n('Swamp', 2), { life: 28 })).toBe(false);
    expect(castable('Shadow of Mortality', n('Swamp', 15), { life: 50 })).toBe(true);
    expect(castable('Shadow of Mortality', n('Swamp', 14), { life: 50 })).toBe(false);
  });

  it('Huskburster Swarm: only your creature cards count', () => {
    const swarm = (count: number, theirs = 0) =>
      castable(
        'Huskburster Swarm',
        n('Swamp', 3),
        { graveyard: [...n('Scenario Bear', count), 'Scenario Coin'] },
        'Huskburster Swarm',
        { P2: { graveyard: n('Scenario Bear', theirs) } },
      );
    expect(swarm(5)).toBe(true);
    expect(swarm(4, 3)).toBe(false);
  });

  it('Locket of Yesterdays: a card cast from the graveyard does not count itself', () => {
    const flashback = (copies: number, lands: number) =>
      offered('Locket of Yesterdays', {
        seats: {
          P1: {
            battlefield: ['Locket of Yesterdays', ...n('Plains', lands)],
            graveyard: n('Scenario Echo', copies),
          },
        },
        script: [p1('/^Cast Scenario Echo/')],
      });
    expect(flashback(1, 3)).toBe(true);
    expect(flashback(1, 2)).toBe(false);
    expect(flashback(2, 2)).toBe(true);
  });

  it('Valiant Changeling: every creature type still takes off only {5}', () => {
    const among = (creatures: string[], lands: number) =>
      castable('Valiant Changeling', n('Plains', lands), { battlefield: creatures });
    expect(among(['Scenario Shifter'], 2)).toBe(true);
    expect(among(['Scenario Shifter'], 1)).toBe(false);
    expect(among(['Scenario Archer', 'Scenario Archer'], 5)).toBe(true);
    expect(among(['Scenario Archer', 'Scenario Archer'], 4)).toBe(false);
  });

  it('Cunning Nightbonder: only spells with flash cost less', () => {
    const among = (spell: string, lands: string[]) =>
      castable('Cunning Nightbonder', lands, { battlefield: ['Cunning Nightbonder'] }, spell);
    expect(among('Scenario Sprite', n('Island', 2))).toBe(true);
    expect(among('Scenario Bear', ['Forest'])).toBe(false);
  });

  it("Cunning Nightbonder: a spell with flash can't be countered", () => {
    const after = (spell: string) =>
      play('Cunning Nightbonder', {
        seats: {
          P1: { battlefield: ['Cunning Nightbonder', ...n('Island', 2), 'Forest'], hand: [spell] },
          P2: { battlefield: ['Island'], hand: ['Scenario Denial'] },
        },
        script: [p1(`/^Cast ${spell}/`), p2('/^Cast Scenario Denial/', [spell])],
        expect: [zone('battlefield', { has: [spell] })],
      });
    expect(after('Scenario Sprite')).toEqual([]);
    expect(after('Scenario Bear')).not.toEqual([]);
  });

  it('Mobilized District: legendary creatures and planeswalkers cut the cost', () => {
    const animates = (lands: number) =>
      offered('Mobilized District', {
        seats: {
          P1: {
            battlefield: [
              'Mobilized District',
              'Scenario Hero',
              'Ob Nixilis Reignited',
              'Scenario Bear',
              ...n('Plains', lands),
            ],
          },
        },
        script: [p1('/Mobilized District.*becomes/')],
      });
    expect(animates(2)).toBe(true);
    expect(animates(0)).toBe(false);
  });
});

describe('what happened earlier in the turn', () => {
  it('Spear of Heliod: a creature that hit another player is no target', () => {
    const answers = (defender: string) =>
      offered('Spear of Heliod', {
        seats: {
          P1: { battlefield: ['Spear of Heliod', ...n('Plains', 3)] },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        turn: { player: 'P2' },
        script: [
          { player: 'P2', choose: 'Declare attackers', targets: [defender] },
          p1('/Spear of Heliod/', ['Scenario Ogre']),
        ],
        continue: combat,
      });
    expect(answers('P1')).toBe(true);
    expect(answers('P3')).toBe(false);
  });

  it('Blitzball: a nonlegendary creature scores no goal', () => {
    const scores = (attacker: string) =>
      offered('Blitzball', {
        seats: { P1: { battlefield: ['Blitzball', attacker] } },
        script: [p1('Declare attackers', ['P2']), p1('/Blitzball.*[Dd]raw/')],
        continue: combat,
      });
    expect(scores('Scenario Hero')).toBe(true);
    expect(scores('Scenario Ogre')).toBe(false);
  });

  it("Medomai the Ageless: it can't attack during the extra turn", () => {
    const attacksTwice = (attacker: string) =>
      offered('Medomai the Ageless', {
        seats: { P1: { battlefield: ['Medomai the Ageless', 'Scenario Hero'] } },
        script: [
          p1('Declare attackers', ['P2', '__no_attack__']),
          p1('Declare attackers', attacker === 'Scenario Hero' ? ['P2'] : ['P2', 'P2']),
        ],
        continue: {
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
          throughNextTurn: true,
        },
      });
    // On the extra turn only Scenario Hero is an eligible attacker, so there is one slot.
    expect(attacksTwice('Scenario Hero')).toBe(true);
    expect(() => attacksTwice('Medomai the Ageless')).toThrow('has 1 target slot(s)');
  });

  it("Serra Avenger: not on its controller's third turn", () => {
    const castOn = (turn: number) =>
      offered('Serra Avenger', {
        seats: { P1: { battlefield: n('Plains', 2), hand: ['Serra Avenger'] } },
        turn: { player: 'P1', number: turn },
        script: [p1('/^Cast Serra Avenger/')],
      });
    // Four players: turn 9 is P1's third and turn 13 its fourth.
    expect(castOn(9)).toBe(false);
    expect(castOn(13)).toBe(true);
  });

  it('Throatseeker: other attackers get no lifelink', () => {
    expect(
      play('Throatseeker', {
        seats: { P1: { battlefield: ['Throatseeker', 'Scenario Bear'] } },
        script: [p1('Declare attackers', ['P2', 'P2'])],
        continue: combat,
        expect: [life('P2', 35), life('P1', 43)],
      }),
    ).toEqual([]);
  });
});

describe('graveyards and the stack', () => {
  it('Carrion Grub: the greatest power, with a "*" card counted by its own ability', () => {
    const grub = (graveyard: string[], power: number) =>
      play('Carrion Grub', {
        seats: { P1: { battlefield: ['Carrion Grub', ...n('Swamp', 3)], graveyard } },
        script: [],
        expect: [stats('Carrion Grub', power, 5)],
      });
    expect(grub([], 0)).toEqual([]);
    expect(grub(['Scenario Coin', 'Scenario Bear', 'Scenario Ogre'], 4)).toEqual([]);
    expect(grub(['Scenario Horde', 'Scenario Bear', 'Scenario Guard'], 3)).toEqual([]);
    // A lone negative power is the greatest one there.
    expect(grub(['Scenario Wisp'], -1)).toEqual([]);
    expect(grub(['Scenario Wisp', 'Scenario Guard'], 1)).toEqual([]);
  });

  it('Wand of Vertebrae: five targets at most', () => {
    const shuffles = (count: number) =>
      offered('Wand of Vertebrae', {
        seats: {
          P1: {
            battlefield: ['Wand of Vertebrae', ...n('Wastes', 2)],
            graveyard: n('Scenario Bear', 7),
          },
        },
        script: [
          p1('/Wand of Vertebrae.*[Ss]huffle/'),
          ...n('/Scenario Bear/', count).map((choice) => p1(choice)),
        ],
      });
    expect(shuffles(5)).toBe(true);
    expect(shuffles(6)).toBe(false);
  });

  it('Mirrorshell Crab: the controller may pay {3} to keep the ability', () => {
    expect(
      play('Mirrorshell Crab', {
        seats: {
          P1: { battlefield: n('Island', 3), hand: ['Mirrorshell Crab'] },
          P2: { battlefield: ['Scenario Healer', ...n('Forest', 3)] },
        },
        turn: { player: 'P2' },
        script: [
          p2('/Scenario Healer/'),
          p1('/Mirrorshell Crab/', ['Scenario Healer — {T}: You gain 3 life.']),
          p2('/^Pay/'),
        ],
        expect: [life('P2', 43)],
      }),
    ).toEqual([]);
  });

  it('Balthor the Defiled: each player keeps their own creatures', () => {
    expect(
      play('Balthor the Defiled', {
        seats: {
          P1: { battlefield: ['Balthor the Defiled', ...n('Swamp', 3)] },
          P2: { graveyard: ['Grim Hireling', 'Scenario Ogre'] },
        },
        script: [p1('/Balthor/')],
        expect: [
          zone('battlefield', { has: ['Grim Hireling'] }, 'P2'),
          zone('graveyard', { has: ['Scenario Ogre'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });
});
