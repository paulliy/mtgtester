/**
 * Activated abilities whose announced X is a mana value (CR 601.2b, 602.2b), and five alternative
 * costs: warp (CR 702.185), mayhem (702.187), freerunning (702.173), web-slinging (702.188) and
 * sneak on a permanent (702.190). Also the payment that turns generic mana into a color.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch15-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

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
const support = [
  card('Scenario Bear', 'Creature — Bear', '{1}{G}', '', ['2', '2']),
  card('Scenario Ogre', 'Creature — Ogre', '{4}', '', ['4', '4']),
  card('Scenario Rat', 'Creature — Rat', '{B}', '', ['1', '1']),
  card('Scenario Wall', 'Creature — Wall', '{W}', 'Defender', ['0', '5']),
  card('Scenario Cutter', 'Creature — Human Assassin', '{B}', '', ['2', '2']),
  card('Scenario Captain', 'Legendary Creature — Human Soldier', '{W}', '', ['3', '3']),
  card('Scenario Gem', 'Artifact', '{2}', '{T}: You gain 2 life.'),
  card('Scenario Idol', 'Artifact', '{3}', '{T}: You gain 4 life.'),
  card('Scenario Druid', 'Creature — Elf Druid', '{W}', '{T}: Add {W}.', ['1', '1']),
  card('Scenario Golem', 'Artifact Creature — Golem', '{2}', '', ['1', '1']),
  card('Scenario Shrine', 'Enchantment', '{W}'),
  card('Scenario Prowler', 'Creature — Ninja', '{3}{B}', 'Sneak {B}', ['3', '3']),
  card(
    'Scenario Mirror',
    'Enchantment',
    '{4}{U}',
    'Whenever you cast a Goblin or Ninja permanent spell, copy it. (The copy becomes a token.)',
  ),
  card('Scenario Rider', 'Creature — Goblin', '{3}{R}', 'Dash {R}', ['2', '1']),
  card('Scenario Chore', 'Sorcery', '{1}', 'Discard a card. You gain 3 life.'),
  card('Scenario Flood', 'Sorcery', '{1}', 'Target player mills two cards.'),
  card('Scenario Tale', 'Sorcery', '{W}', 'You gain 5 life.'),
  card('Scenario Grotto', 'Land', '', '{T}: Add {C}.\n{1}, {T}: Add one mana of any color.'),
  card(
    'Scenario Blink',
    'Instant',
    '{1}',
    "Exile target creature you control, then return that card to the battlefield under its owner's control.",
  ),
];

function play(card: string, scenario: Record<string, unknown>) {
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
    'static-lines-batch15.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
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
const toEnd = { throughCombat: true, toPostcombatMain: true, toEndStep: true };
const combat = { throughCombat: true, toPostcombatMain: true };
const none = p1('Declare attackers', ['__no_attack__']);
/** Whether the script can be played out: a step no option matches is an error. */
const offered = (name: string, scenario: Record<string, unknown>): boolean => {
  try {
    return play(name, { expect: [], ...scenario }).length === 0;
  } catch (error) {
    if (/unused|never offered|does not answer|matches 0/.test(String(error))) return false;
    throw error;
  }
};
const reads = (oracleText: string, typeLine: string, subtypes: string[] = []): boolean =>
  interpretCard({
    ...pinned('Pernicious Deed'),
    oracleId: 'probe',
    typeLine,
    types: [typeLine],
    subtypes,
    oracleText,
  }).modeled;

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    // An X nobody announces has no value to compare with.
    const destroy = 'Destroy each artifact with mana value X or less.';
    expect(reads(`{X}, {T}: ${destroy}`, 'Artifact')).toBe(true);
    expect(reads(`{2}, {T}: ${destroy}`, 'Artifact')).toBe(false);
    // The keywords belong to spells; a cost that isn't mana is another ability.
    for (const line of ['Warp {1}{G}', 'Mayhem {R}', 'Freerunning {B}', 'Sneak {B}']) {
      expect(reads(line, 'Creature')).toBe(true);
      expect(reads(line, 'Land')).toBe(false);
    }
    expect(reads('Mayhem', 'Land')).toBe(true);
    expect(reads('Mayhem', 'Creature')).toBe(false);
    expect(reads('Warp—Sacrifice a land', 'Creature')).toBe(false);
  });
});

describe('abilities whose X is a mana value', () => {
  it('Pernicious Deed: X bounds the mana value, lands and planeswalkers stay', () => {
    const after = (x: number, stays: string[], goes: string[]) =>
      play('Pernicious Deed', {
        seats: {
          P1: { battlefield: ['Pernicious Deed', ...n('Forest', 4)] },
          P2: {
            battlefield: [
              'Island',
              'Scenario Rat',
              'Scenario Gem',
              'Scenario Idol',
              'Scenario Ogre',
            ],
          },
        },
        script: [p1(`/Pernicious Deed.*X=${x}/`)],
        expect: [
          zone('battlefield', { has: ['Island', ...stays], lacks: goes }, 'P2'),
          zone('graveyard', { has: goes, lacks: stays }, 'P2'),
        ],
      });
    expect(
      after(0, ['Scenario Rat', 'Scenario Gem', 'Scenario Idol', 'Scenario Ogre'], []),
    ).toEqual([]);
    expect(after(2, ['Scenario Idol', 'Scenario Ogre'], ['Scenario Rat', 'Scenario Gem'])).toEqual(
      [],
    );
    expect(
      after(4, [], ['Scenario Rat', 'Scenario Gem', 'Scenario Idol', 'Scenario Ogre']),
    ).toEqual([]);
  });

  it('The Mycosynth Gardens: X must be the mana value of a nontoken artifact you control', () => {
    const copies = (x: number, target: string) =>
      offered('The Mycosynth Gardens', {
        seats: {
          P1: {
            battlefield: [
              'The Mycosynth Gardens',
              ...n('Forest', 4),
              'Scenario Gem',
              'Scenario Idol',
              'Scenario Bear',
            ],
          },
          P2: { battlefield: ['Scenario Golem'] },
        },
        script: [p1(`/The Mycosynth Gardens.*X=${x}/`, [target])],
      });
    expect(copies(2, 'Scenario Gem')).toBe(true);
    expect(copies(3, 'Scenario Idol')).toBe(true);
    expect(copies(3, 'Scenario Gem')).toBe(false);
    expect(copies(2, 'Scenario Golem')).toBe(false);
    expect(copies(2, 'Scenario Bear')).toBe(false);
  });

  it('Gorilla Shaman: pays X twice, noncreature artifacts only', () => {
    const eats = (lands: number, target: string) =>
      offered('Gorilla Shaman', {
        seats: {
          P1: { battlefield: ['Gorilla Shaman', ...n('Mountain', lands)] },
          P2: { battlefield: ['Scenario Gem', 'Scenario Golem'] },
        },
        script: [p1('/Gorilla Shaman.*X=2/', [target])],
      });
    expect(eats(5, 'Scenario Gem')).toBe(true);
    expect(eats(4, 'Scenario Gem')).toBe(false);
    expect(eats(5, 'Scenario Golem')).toBe(false);
  });

  it('Likeness Looter and Lazav, the Multifarious: a creature card in your graveyard', () => {
    const becomes = (name: string) =>
      play(name, {
        seats: {
          P1: {
            battlefield: [name, ...n('Island', 4)],
            graveyard: ['Scenario Ogre', 'Scenario Bear'],
          },
        },
        script: [p1(`/${name}.*X=4/`, ['Scenario Ogre'])],
        expect: [
          {
            stats: {
              card: name.startsWith('Lazav') ? name : 'Scenario Ogre',
              power: 4,
              toughness: 4,
            },
          },
        ],
      });
    expect(becomes('Likeness Looter')).toEqual([]);
    expect(becomes('Lazav, the Multifarious')).toEqual([]);
    expect(
      offered('Likeness Looter', {
        seats: {
          P1: { battlefield: ['Likeness Looter', ...n('Island', 4)] },
          P2: { graveyard: ['Scenario Ogre'] },
        },
        script: [p1('/Likeness Looter.*X=4/', ['Scenario Ogre'])],
      }),
    ).toBe(false);
  });

  it('a land that turns {1} into a color pays for a colored spell', () => {
    const cast = (battlefield: string[]) =>
      offered('The Mycosynth Gardens', {
        seats: { P1: { battlefield, hand: ['Scenario Tale'] } },
        script: [p1('/^Cast Scenario Tale/')],
      });
    expect(cast(['The Mycosynth Gardens', 'Forest'])).toBe(true);
    expect(cast(['Scenario Grotto', 'Forest'])).toBe(true);
    // It can't pay for itself, and its own {C} is the same tap.
    expect(cast(['Scenario Grotto'])).toBe(false);
    expect(cast(['Scenario Grotto', 'Scenario Grotto'])).toBe(true);
    expect(cast(['Forest', 'Forest'])).toBe(false);
  });
});

describe('warp', () => {
  const warped = p1('/^Cast Bygone Colossus.*warp/');
  const seats = (lands: number, hand: string[] = []) => ({
    P1: { battlefield: n('Forest', lands), hand: ['Bygone Colossus', ...hand] },
  });

  it('Drix Fatemaker: warped, exiled at the end step, cast from exile only on a later turn', () => {
    const drix = (script: unknown[], rest: Record<string, unknown>) => ({
      seats: {
        P1: { battlefield: [...n('Forest', 6), 'Scenario Bear'], hand: ['Drix Fatemaker'] },
      },
      script,
      ...rest,
    });
    const first = [
      p1('/^Cast Drix Fatemaker.*warp/'),
      p1('Targets for Drix Fatemaker', ['Scenario Bear']),
      none,
    ];
    expect(
      play(
        'Drix Fatemaker',
        drix(first, { continue: toEnd, expect: [zone('exile', { has: ['Drix Fatemaker'] })] }),
      ),
    ).toEqual([]);
    const again = [
      p1('/^Cast Drix Fatemaker.*from exile/'),
      p1('Targets for Drix Fatemaker', ['Scenario Bear']),
    ];
    expect(offered('Drix Fatemaker', drix([...first, ...again], { continue: toEnd }))).toBe(false);
    expect(
      play(
        'Drix Fatemaker',
        drix([...first, ...again], {
          continue: { ...toEnd, throughPrecombatMains: 4 },
          expect: [
            zone('battlefield', { has: ['Drix Fatemaker'] }),
            { stats: { card: 'Scenario Bear', power: 4, toughness: 4 } },
          ],
          end: { turn: 8 },
        }),
      ),
    ).toEqual([]);
  });

  it('Eusocial Engineering: a copy of the warped spell is exiled too', () => {
    const run = (mode: string) =>
      play('Eusocial Engineering', {
        seats: {
          P1: {
            battlefield: [...n('Forest', 8), 'Cosmic Crucible'],
            hand: ['Eusocial Engineering'],
          },
        },
        script: [
          p1(`/^Cast Eusocial Engineering.*${mode}/`),
          p1('/^Copy Eusocial Engineering/'),
          ...(mode === 'warp' ? [p1('/^Eusocial Engineering: Warp/')] : []),
        ],
        continue: toEnd,
        expect: [
          zone(
            'battlefield',
            mode === 'warp'
              ? { lacks: ['Eusocial Engineering'] }
              : { has: n('Eusocial Engineering', 2) },
          ),
        ],
      });
    expect(run('warp')).toEqual([]);
    expect(run('\\{3\\}')).toEqual([]);
  });

  it('Drix Fatemaker: cast for its mana cost, it stays', () => {
    expect(
      play('Drix Fatemaker', {
        seats: {
          P1: { battlefield: [...n('Forest', 4), 'Scenario Bear'], hand: ['Drix Fatemaker'] },
        },
        script: [
          p1('/^Cast Drix Fatemaker \\(\\{3\\}\\{G\\}\\)/'),
          p1('Targets for Drix Fatemaker', ['Scenario Bear']),
          none,
        ],
        continue: toEnd,
        expect: [zone('battlefield', { has: ['Drix Fatemaker'] })],
      }),
    ).toEqual([]);
  });

  it('Drix Fatemaker: a warped creature that left and came back stays (CR 400.7)', () => {
    expect(
      play('Bygone Colossus', {
        seats: seats(4, ['Forest', 'Scenario Blink']),
        script: [warped, p1('/^Play Forest/'), p1('/^Cast Scenario Blink/', ['Bygone Colossus'])],
        continue: toEnd,
        expect: [
          zone('battlefield', { has: ['Bygone Colossus'] }),
          zone('exile', { lacks: ['Bygone Colossus'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Bygone Colossus: warp works from the hand, never from exile or the graveyard', () => {
    expect(offered('Bygone Colossus', { seats: seats(3), script: [warped] })).toBe(true);
    expect(offered('Bygone Colossus', { seats: seats(2), script: [warped] })).toBe(false);
    expect(
      offered('Bygone Colossus', {
        seats: { P1: { battlefield: n('Forest', 3), graveyard: ['Bygone Colossus'] } },
        script: [warped],
      }),
    ).toBe(false);
    expect(
      offered('Bygone Colossus', {
        seats: seats(3),
        script: [warped, none, warped],
        continue: { ...toEnd, throughPrecombatMains: 4 },
      }),
    ).toBe(false);
  });
});

describe('mayhem', () => {
  const chore = p1('/^Cast Scenario Chore/');
  const bolt = p1("/^Cast Electro's Bolt.*mayhem/", ['Scenario Ogre']);

  it("Electro's Bolt: only on the turn it was discarded, and only from being discarded", () => {
    const cast = (
      hand: string[],
      script: unknown[],
      rest: Record<string, unknown> = {},
      more: Record<string, unknown> = {},
    ) =>
      offered("Electro's Bolt", {
        seats: {
          P1: { battlefield: [...n('Mountain', 3), 'Swamp'], hand, ...more },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script,
        ...rest,
      });
    expect(cast(['Scenario Chore', "Electro's Bolt"], [chore, bolt])).toBe(true);
    // Already there, or milled there, it wasn't discarded.
    expect(cast([], [bolt], {}, { graveyard: ["Electro's Bolt"] })).toBe(false);
    expect(
      cast(
        ['Scenario Flood'],
        [p1('/^Cast Scenario Flood/', ['P1']), bolt],
        {},
        {
          libraryTop: n("Electro's Bolt", 2),
        },
      ),
    ).toBe(false);
    // Cast once and back in the graveyard, it is a new object nobody discarded (CR 400.7).
    expect(
      offered("Electro's Bolt", {
        seats: {
          P1: { battlefield: n('Mountain', 6), hand: ['Scenario Chore', "Electro's Bolt"] },
          P2: { battlefield: n('Scenario Ogre', 1).concat('Scenario Wall') },
        },
        script: [chore, bolt, p1("/^Cast Electro's Bolt.*mayhem/", ['Scenario Wall'])],
      }),
    ).toBe(false);
  });

  it("Swarm, Being of Bees and Electro's Bolt: the timing rules still apply, on that turn only", () => {
    // Discarded on P1's turn; on P2's turn even a flash card's mayhem is over.
    const swarm = p1('/^Cast Swarm, Being of Bees.*mayhem/');
    const seats = {
      P1: { battlefield: n('Swamp', 2), hand: ['Scenario Chore', 'Swarm, Being of Bees'] },
    };
    expect(offered('Swarm, Being of Bees', { seats, script: [chore, swarm] })).toBe(true);
    expect(
      play('Swarm, Being of Bees', {
        seats,
        script: [chore],
        continue: { throughUpkeeps: 1 },
        expect: [zone('graveyard', { has: ['Swarm, Being of Bees'] })],
      }),
    ).toEqual([]);
  });

  it('Oscorp Industries: played only on the turn it was discarded, as the land for the turn', () => {
    const cast = (hand: string[], script: unknown[], graveyard: string[] = []) =>
      offered('Oscorp Industries', {
        seats: { P1: { battlefield: ['Mountain'], hand, graveyard } },
        script,
      });
    const industries = p1('/^Play Oscorp Industries/');
    expect(cast(['Scenario Chore', 'Oscorp Industries'], [chore, industries])).toBe(true);
    expect(cast([], [industries], ['Oscorp Industries'])).toBe(false);
    expect(
      cast(
        ['Mountain', 'Scenario Chore', 'Oscorp Industries'],
        [p1('/^Play Mountain/'), chore, industries],
      ),
    ).toBe(false);
  });
});

describe('freerunning', () => {
  const run = p1('/^Cast Merciless Harlequin.*freerunning/');
  const after = (
    attacker: string,
    extra: Record<string, unknown> = {},
    p2seat: Record<string, unknown> = {},
    script: unknown[] = [p1('Declare attackers', ['P2'])],
    commanders: string[] = [],
  ) =>
    offered('Merciless Harlequin', {
      commanders: { P1: commanders },
      seats: {
        P1: {
          battlefield: [...n('Swamp', 2), attacker],
          hand: ['Merciless Harlequin'],
          ...extra,
        },
        P2: p2seat,
      },
      script: [...script, run],
      continue: combat,
    });

  it('Merciless Harlequin: an Assassin or a commander must have dealt combat damage to a player', () => {
    expect(after('Scenario Cutter')).toBe(true);
    expect(after('Scenario Bear')).toBe(false);
    expect(after('Scenario Captain')).toBe(false);
    expect(after('Scenario Captain', {}, {}, undefined, ['Scenario Captain'])).toBe(true);
    expect(after('Scenario Cutter', {}, {}, [none])).toBe(false);
    // Blocked, it damages no player.
    expect(
      after('Scenario Cutter', {}, { battlefield: ['Scenario Wall'] }, [
        p1('Declare attackers', ['P2']),
        p2('Declare blockers', ['Scenario Cutter']),
      ]),
    ).toBe(false);
  });

  it('Merciless Harlequin: the damage must have been dealt under your control, this turn', () => {
    // P2's Assassin hits P1, and P1's next turn begins.
    const later = (cast: string) =>
      offered('Merciless Harlequin', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: n('Swamp', 3), hand: ['Merciless Harlequin'] },
          P2: { battlefield: ['Scenario Cutter'] },
        },
        script: [p2('Declare attackers', ['P1']), p1(cast)],
        continue: { ...toEnd, throughPrecombatMains: 3 },
      });
    expect(later('/^Cast Merciless Harlequin/')).toBe(true);
    expect(later('/^Cast Merciless Harlequin.*freerunning/')).toBe(false);
  });
});

describe('web-slinging', () => {
  it('Spider-Man, Web-Slinger: only a tapped creature you control can be returned', () => {
    const cast = (battlefield: unknown[], theirs: unknown[] = []) =>
      offered('Spider-Man, Web-Slinger', {
        seats: {
          P1: { battlefield, hand: ['Spider-Man, Web-Slinger'] },
          P2: { battlefield: theirs },
        },
        script: [p1('/^Cast Spider-Man, Web-Slinger.*web-slinging/')],
      });
    const tapped = (name: string) => ({ card: name, tapped: true });
    expect(cast(['Plains', tapped('Scenario Bear')])).toBe(true);
    expect(cast(['Plains', 'Scenario Bear'])).toBe(false);
    expect(cast(['Plains', tapped('Scenario Gem')])).toBe(false);
    expect(cast(['Plains'], [tapped('Scenario Bear')])).toBe(false);
    expect(cast(['Forest', tapped('Scenario Bear')])).toBe(false);
  });

  it('Spider-Man, Web-Slinger: a creature tapped for this payment can be returned', () => {
    const spider = 'Spider-Man, Web-Slinger';
    const cast = p1(`/^Cast ${spider}.*web-slinging/`);
    const seats = (battlefield: string[]) => ({ P1: { battlefield, hand: [spider] } });
    // The Druid makes the mana even when Plains could.
    for (const extra of [[], ['Plains'], ['Plains', 'Scenario Gem']])
      expect(
        play(spider, {
          seats: seats(['Scenario Druid', ...extra]),
          script: [cast],
          expect: [
            zone('battlefield', { has: [spider, ...extra] }),
            zone('hand', { has: ['Scenario Druid'] }),
            ...(extra.length > 0 ? [{ tapped: { card: 'Plains', equals: false } }] : []),
          ],
        }),
      ).toEqual([]);
    // An untapped creature that makes no mana stays untapped.
    expect(offered(spider, { seats: seats(['Plains', 'Scenario Bear']), script: [cast] })).toBe(
      false,
    );
  });
});

describe('sneak on a creature', () => {
  const saki = 'Oroku Saki, Shredder Rising';
  const sneak = p1(`/^Cast ${saki}.*sneak/`);
  const seats = (extra: string[] = [], theirs: string[] = []) => ({
    P1: { battlefield: [...n('Swamp', 2), 'Scenario Bear', ...extra], hand: [saki] },
    P2: { battlefield: theirs },
  });
  const swing = p1('Declare attackers', ['P2']);

  it('Oroku Saki, Shredder Rising: only in your declare blockers step, for an unblocked attacker', () => {
    expect(offered(saki, { seats: seats(), script: [swing, sneak], continue: combat })).toBe(true);
    expect(offered(saki, { seats: seats(), script: [sneak] })).toBe(false);
    expect(offered(saki, { seats: seats(), script: [none, sneak], continue: combat })).toBe(false);
    expect(
      offered(saki, {
        seats: seats([], ['Scenario Wall']),
        script: [swing, p2('Declare blockers', ['Scenario Bear']), sneak],
        continue: combat,
      }),
    ).toBe(false);
  });

  it('Oroku Saki, Shredder Rising: enters tapped, attacking the same player', () => {
    expect(
      play(saki, {
        seats: seats(),
        script: [p1('Declare attackers', ['P3']), sneak],
        continue: combat,
        expect: [
          life('P3', 37),
          life('P2', 40),
          { tapped: { card: saki, equals: true } },
          zone('hand', { has: ['Scenario Bear'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('a triggered copy of a sneaked creature spell attacks too, and a dashed one returns', () => {
    const seat = (land: string, hand: string) => ({
      P1: { battlefield: [...n(land, 2), 'Scenario Bear', 'Scenario Mirror'], hand: [hand] },
    });
    // Two 3/3s attack in place of the returned Bear.
    expect(
      play('Eusocial Engineering', {
        seats: seat('Swamp', 'Scenario Prowler'),
        script: [swing, p1('/^Cast Scenario Prowler.*sneak/')],
        continue: combat,
        expect: [life('P2', 34), zone('battlefield', { has: n('Scenario Prowler', 2) })],
      }),
    ).toEqual([]);
    // Both have haste, and the token leaves with the card.
    expect(
      play('Eusocial Engineering', {
        seats: seat('Mountain', 'Scenario Rider'),
        script: [
          p1('/^Cast Scenario Rider.*[Dd]ash/'),
          p1('Declare attackers', n('P2', 3)),
          p1('/^Scenario Rider: Dash/'),
        ],
        continue: toEnd,
        expect: [
          life('P2', 34),
          zone('battlefield', { lacks: ['Scenario Rider'] }),
          zone('hand', { has: ['Scenario Rider'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Raphael, the Nightwatcher: a sneaked-in attacker has double strike at once', () => {
    expect(
      play('Raphael, the Nightwatcher', {
        seats: {
          P1: {
            battlefield: [...n('Mountain', 3), 'Scenario Bear'],
            hand: ['Raphael, the Nightwatcher'],
          },
        },
        script: [swing, p1('/^Cast Raphael, the Nightwatcher.*sneak/')],
        continue: combat,
        expect: [life('P2', 40 - 2 * Number(pinned('Raphael, the Nightwatcher').power))],
      }),
    ).toEqual([]);
  });
});
