/**
 * Batch 53: storms that take a cast spell apart, targets picked at random, a borrowed hand and a
 * creature bound by its counter.
 *
 * - 115.9a and 115.9b: "a single target" counts each targeting occurrence, "only a single permanent
 *   or player" counts the different objects.
 * - 607.2a: "exiled with ~" names what that permanent exiled.
 * - 611.2b: "for as long as" ends with its counter and doesn't start again.
 * - 707.12: a copy of a card is cast, but it is not a card.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/final-acts-oracle.json', import.meta.url), 'utf8'),
  ) as {
    cards: { card: OracleCard }[];
  }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const near = (oracleText: string, typeLine = 'Enchantment') =>
      expect(
        interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{W}', oracleText }))
          .modeled,
        oracleText,
      ).toBe(false);
    near(
      'Whenever a player casts a spell from their hand, that player exiles it, then exiles cards from the top of their library until they exile a card that shares a color with it. That player may cast that card without paying its mana cost. Then they put all cards exiled with this enchantment on the bottom of their library in a random order.',
    );
    near(
      'Whenever a player casts an instant or sorcery card, exile it. Then that player copies each instant or sorcery card exiled with this enchantment.',
    );
    near(
      'Whenever a spell or ability is put onto the stack, if it has two targets, reselect its targets at random.',
    );
    near(
      'When the fifth plan counter is put on this enchantment, sacrifice it. When you do, target opponent exiles the top five cards of their library.',
    );
    near(
      'Gain control of target spell that targets only a single creature. Copy it, then reselect the targets at random for the spell and the copy. The new targets can’t be you or a permanent you control.',
      'Instant',
    );
    near(
      'Return target creature card from an opponent’s graveyard to the battlefield under their control with a duty counter on it. For as long as that creature has a duty counter on it, it is goaded.',
      'Instant',
    );
    near(
      '{T}: Add {G}. When you spend this mana to cast a Dragon creature spell, it enters with two additional +1/+1 counters on it and gains hexproof until your next turn.',
      'Artifact',
    );
    near(
      'Destroy target nonland permanent if it’s a creature or if {G}{U} was spent to cast this spell.',
      'Instant',
    );
    near(
      'At the end of combat on your turn, if a player was dealt 6 or more damage this turn, transform this enchantment, then attach it to a creature you control.',
    );
    near(
      'Whenever a player puts a nontoken creature onto the battlefield, that player returns two lands they control to their owner’s hand.',
    );
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<
    Pick<
      CardScenario,
      'expect' | 'commanders' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'
    >
  >;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string, oracleText = '') => ({
  ...spell(name, 'Creature — Bear', manaCost, oracleText),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Cub', '{1}', '2'),
  creature('Lab Brute', '{2}', '4'),
  creature('Lab Drake', '{1}', '2', 'Flying'),
  creature('Lab Fish', '{1}', '2', 'Islandwalk'),
  creature('Lab Knight', '{1}', '2', 'Protection from red'),
  creature('Lab Champion', '{1}', '3', 'Double strike'),
  { ...creature('Lab Wolf', '{1}', '2'), typeLine: 'Creature — Wolf' },
  { ...creature('Lab Lord', '{1}', '1'), typeLine: 'Creature — Time Lord' },
  { ...creature('Lab Ward', '{1}', '6'), typeLine: 'Creature — Wall' },
  { ...creature('Lab Rogue', '{1}', '1'), typeLine: 'Creature — Human Villain' },
  { ...creature('Lab Dragon', '{G}', '3'), typeLine: 'Creature — Dragon' },
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to any target.'),
  spell(
    'Lab Twins',
    'Instant',
    '{R}',
    'Up to two target creatures each get +1/+1 until end of turn.',
  ),
  spell('Lab Charm', 'Enchantment', '{1}'),
  spell(
    'Lab Echo',
    'Instant',
    '{1}',
    'Copy target activated ability you control. You may choose new targets for the copy.',
  ),
  spell('Lab Study', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to any target.'),
  spell('Lab Fountain', 'Sorcery', '{X}', 'You gain X life.'),
  spell('Lab Raze', 'Sorcery', '{1}', 'Destroy target creature.'),
  spell('Lab Toll', 'Sorcery', '{1}', 'Target player sacrifices a creature of their choice.'),
  spell('Lab Cannon', 'Artifact', '{1}', '{T}: Lab Cannon deals 2 damage to any target.'),
  spell('Lab Rally', 'Sorcery', '{1}', 'Create a 2/2 green Bear creature token.'),
  spell('Lab Relic', 'Artifact', '{3}'),
  spell('Lab Fury', 'Enchantment', '{1}', 'Creatures you control have haste.'),
  spell('Lab Purge', 'Sorcery', '{1}', 'Remove all counters from target permanent.'),
  spell('Lab Slime', 'Sorcery', '{1}', 'Put a slime counter on target enchantment.'),
  spell('Lab Rust', 'Sorcery', '{1}', 'Destroy all artifacts.'),
  spell('Lab Rouse', 'Sorcery', '{1}', 'Untap target creature.'),
  spell('Lab Rush', 'Enchantment', '{1}', 'Artifacts you control have haste.'),
  { name: 'Lab Mill', typeLine: 'Land', oracleText: '{T}: Add {C}.' },
  { name: 'Lab Haven', typeLine: 'Land', oracleText: '{T}: Add {R} or {G}.' },
  {
    ...spell('Lab Walker', 'Legendary Planeswalker — Lab', '{1}', '+1: You gain 2 life.'),
    loyalty: '3',
  },
];
/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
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
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2' | 'P3' | 'P4') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
/** The targets of a triggered ability. */
const aim = (...targets: string[]) => p1('/^Targets for/', targets);
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(
    /unused step|matches 0 of|does not answer/,
  );

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];

const dead = (player: 'P1' | 'P2', ...has: string[]) => inZone(player, 'graveyard', { has });
const throughCombat = { throughCombat: true, toPostcombatMain: true } as const;
const attack = (count = 1) => p1('Declare attackers', many('P2', count));
const throughEndStep = { throughCombat: true, toPostcombatMain: true, toEndStep: true } as const;
const event = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const lands = (name: string, count: number) => many(name, count);
const has = (player: 'P1' | 'P2', ...names: string[]) =>
  inZone(player, 'battlefield', { has: names });
const lacks = (player: 'P1' | 'P2', ...names: string[]) =>
  inZone(player, 'battlefield', { lacks: names });

describe('storms that take a cast spell apart', () => {
  it('possibility-storm — Possibility Storm: a card that shares a type, then all of it goes under', () => {
    const storm = 'Possibility Storm';
    const spec = (...answer: Play['script']): Play => ({
      seats: board([storm, ...lands('Mountain', 2)], ['Lab Study'], {
        libraryTop: ['Island', 'Lab Bolt', 'Lab Fountain', 'Lab Blaze'],
      }),
      script: [p1('/^Cast Lab Study/'), ...answer],
    });
    // Lab Study never resolves; an instant and a land share no type with it.
    play(storm, {
      ...spec(p1('/^Cast Lab Fountain without/')),
      expect: [
        life('P1', 40),
        dead('P1', 'Lab Fountain'),
        inZone('P1', 'library', { has: ['Lab Study', 'Island', 'Lab Bolt'] }),
        inZone('P1', 'exile', { lacks: ['Lab Study', 'Island', 'Lab Bolt'] }),
      ],
    });
    play(storm, {
      ...spec(p1('/^Don.t cast it/')),
      expect: [inZone('P1', 'library', { has: ['Lab Study', 'Lab Fountain'] })],
    });
  });

  it('possibility-storm — Possibility Storm: only a spell cast from a hand, and any player’s', () => {
    const storm = 'Possibility Storm';
    // The free Lab Cub came from exile, so it isn't replaced again. P2 is the one who casts.
    play(storm, {
      ...theirTurn,
      seats: {
        ...board([storm]),
        P2: {
          battlefield: ['Mountain'],
          hand: ['Lab Bear'],
          libraryTop: ['Lab Study', 'Lab Cub', 'Lab Drake'],
        },
      },
      script: [p2('/^Cast Lab Bear/'), p2('/^Cast Lab Cub without/')],
      expect: [
        inZone('P2', 'battlefield', { has: ['Lab Cub'], lacks: ['Lab Bear', 'Lab Drake'] }),
        inZone('P2', 'library', { has: ['Lab Bear', 'Lab Study', 'Lab Drake'] }),
      ],
    });
  });

  it('eye-of-the-storm — Eye of the Storm: every exiled card is copied for whoever casts next', () => {
    const eye = 'Eye of the Storm';
    play(eye, {
      seats: board([eye, ...lands('Mountain', 3)], ['Lab Study', 'Lab Jolt']),
      script: [
        p1('/^Cast Lab Study \\(/'),
        p1('/^Cast the copy of Lab Study/'),
        // Two cards are exiled now, so both are copied.
        p1('/^Cast Lab Jolt \\(/'),
        p1('/^Cast the copy of Lab Study/'),
        p1('/^Cast the copy of Lab Jolt/'),
      ],
      expect: [
        life('P1', 49),
        inZone('P1', 'exile', { has: ['Lab Study', 'Lab Jolt'] }),
        inZone('P1', 'graveyard', { lacks: ['Lab Study', 'Lab Jolt'] }),
      ],
    });
    // The copies are optional.
    play(eye, {
      seats: board([eye, 'Mountain'], ['Lab Study']),
      script: [p1('/^Cast Lab Study \\(/'), p1('/^Cast no more/')],
      expect: [life('P1', 40), inZone('P1', 'exile', { has: ['Lab Study'] })],
    });
    // A creature card is left alone.
    play(eye, {
      seats: board([eye, 'Mountain'], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/')],
      expect: [onField('Lab Bear')],
    });
  });

  it('guff-rewrites-history — Guff Rewrites History: one permanent each, shuffled away for a free spell', () => {
    const guff = 'Guff Rewrites History';
    // Every other card in these libraries is a land, so each player finds what was shuffled in.
    play(guff, {
      seats: {
        ...board(['Lab Relic', ...lands('Mountain', 3)], [guff]),
        P2: { battlefield: ['Lab Bear', 'Lab Charm', 'Forest'] },
      },
      script: [
        p1('/^Cast Guff Rewrites History/'),
        p1('/^Target Lab Relic/'),
        // P2's enchantment and land are no choices, so Lab Bear needs no question.
        p1('/^Cast Lab Relic without/'),
        p2('/^Don.t cast it/'),
      ],
      expect: [
        onField('Lab Relic'),
        lacks('P2', 'Lab Bear'),
        has('P2', 'Lab Charm', 'Forest'),
        inZone('P2', 'exile', { has: ['Lab Bear'] }),
        event('zoneChange', 1, '"name":"Lab Bear","from":"battlefield","to":"library"'),
      ],
    });
  });
});

describe('targets at random', () => {
  it('grip-of-chaos — Grip of Chaos: a single target is reselected, among the legal ones', () => {
    const grip = 'Grip of Chaos';
    const pair = { P2: { battlefield: ['Lab Bear'] }, P3: { battlefield: ['Lab Cub'] } };
    const spec = (seed: string): Play => ({
      seed,
      seats: { ...board([grip, 'Mountain'], ['Lab Raze']), ...pair },
      script: [p1('/^Cast Lab Raze/', ['Lab Bear'])],
    });
    const dies = (seed: string, player: 'P2' | 'P3', card: string) =>
      play(grip, {
        ...spec(seed),
        expect: [{ zone: { player, zone: 'graveyard' as const, has: [card] } }],
      });
    // Either creature can be it, and never a player.
    dies('SEEDB', 'P2', 'Lab Bear');
    dies('SEEDC', 'P3', 'Lab Cub');
  });

  it('grip-of-chaos — Grip of Chaos: two targets, or none, are left alone', () => {
    const grip = 'Grip of Chaos';
    play(grip, {
      seats: board([grip, 'Mountain', 'Lab Bear', 'Lab Cub', 'Lab Drake'], ['Lab Twins']),
      script: [p1('/^Cast Lab Twins/'), p1('/Lab Bear/'), p1('/Lab Cub/')],
      expect: [stats('Lab Bear', 3, 3), stats('Lab Cub', 3, 3), stats('Lab Drake', 2, 2)],
    });
    play(grip, {
      seats: board([grip, 'Mountain'], ['Lab Study']),
      script: [p1('/^Cast Lab Study/')],
      expect: [life('P1', 43), event('triggerOnStack', 0, grip)],
    });
  });

  it('grip-of-chaos — Grip of Chaos: abilities and their copies count too', () => {
    const grip = 'Grip of Chaos';
    // Lab Cannon's ability, Lab Echo itself and the copy each have one target.
    play(grip, {
      seats: board([grip, 'Mountain', 'Lab Cannon'], ['Lab Echo']),
      script: [
        p1('/^Lab Cannon/', ['P2']),
        p1('/^Cast Lab Echo/', ['Lab Cannon — {T}: Lab Cannon deals 2 damage to any target.']),
        p1('/keep|Keep/'),
      ],
      expect: [event('triggerOnStack', 3, grip)],
    });
  });

  it('chefs-kiss — Chef’s Kiss: the spell and its copy hit someone else', () => {
    const kiss = "Chef's Kiss";
    const spec = (hand: string, targets: string[], mine: string[] = [], theirs: string[] = []) => ({
      ...theirTurn,
      seats: {
        ...board([...lands('Mountain', 3), ...mine], [kiss]),
        P2: { battlefield: [...lands('Mountain', 2), ...theirs], hand: [hand] },
      },
      script: [p2(`/^Cast ${hand}/`, targets), p1("/^Cast Chef's Kiss/", [hand])],
    });
    // Never you, whatever the seed.
    for (const seed of ['one', 'two', 'three', 'four'])
      play(kiss, {
        ...spec('Lab Bolt', ['P1'], ['Lab Ward']),
        seed,
        expect: [
          life('P1', 40),
          { counters: { card: 'Lab Ward', counter: '-1/-1', equals: 0 } },
          event('damage', 2, '"amount":3'),
          event('damage', 0, '"target":"P1"'),
        ],
      });
    // Only their creatures are left for "destroy target creature".
    play(kiss, {
      ...spec('Lab Raze', ['Lab Bear'], ['Lab Bear'], ['Lab Cub', 'Lab Drake', 'Lab Fish']),
      expect: [onField('Lab Bear')],
    });
    // Nobody but you controls a creature: the target can't change.
    play(kiss, {
      ...spec('Lab Raze', ['Lab Bear'], ['Lab Bear', 'Lab Cub']),
      expect: [dead('P1', 'Lab Bear'), onField('Lab Cub')],
    });
  });

  it('chefs-kiss — Chef’s Kiss: a spell without a single target can’t be taken', () => {
    const kiss = "Chef's Kiss";
    refused(kiss, {
      ...theirTurn,
      seats: {
        ...board(lands('Mountain', 3), [kiss]),
        P2: { battlefield: ['Mountain'], hand: ['Lab Study'] },
      },
      script: [p2('/^Cast Lab Study/'), p1("/^Cast Chef's Kiss/", ['Lab Study'])],
    });
  });
});

describe('borrowed cards and bound creatures', () => {
  const eden = 'Apple of Eden, Isu Relic';
  const borrow = (extra: Partial<Play>, ...script: Play['script']): Play => ({
    seats: {
      ...board([eden, 'Island', 'Mountain']),
      P2: { hand: ['Forest', 'Lab Blaze', 'Lab Brute'], libraryTop: ['Lab Drake', 'Lab Fish'] },
    },
    script: [p1('/Look at target opponent/', ['P2']), ...script],
    ...extra,
  });

  it('apple-of-eden-isu-relic — Apple of Eden: their hand is yours this turn, and each play draws them a card', () => {
    play(eden, {
      ...borrow({}, p1('/^Play Forest/'), p1('/^Cast Lab Blaze/', ['P3'])),
      expect: [
        life('P1', 36),
        life('P3', 37),
        onField('Forest'),
        dead('P1', eden),
        inZone('P2', 'hand', { has: ['Lab Drake', 'Lab Fish'], lacks: ['Lab Brute'] }),
        inZone('P2', 'exile', { has: ['Lab Brute'] }),
      ],
    });
  });

  it('apple-of-eden-isu-relic — Apple of Eden: what is left goes back at the end step', () => {
    play(eden, {
      ...borrow({ continue: throughEndStep, end: 'gameOver' }, p1('/^Play Forest/')),
      expect: [
        inZone('P2', 'hand', { has: ['Lab Drake', 'Lab Blaze', 'Lab Brute'], lacks: ['Lab Fish'] }),
      ],
    });
    // Four life is needed, and it works only as a sorcery.
    refused(eden, { ...borrow({}), seats: board([eden], [], { life: 3 }) });
    refused(eden, { ...borrow({}), ...theirTurn });
  });

  it('immortal-obligation — Immortal Obligation: goaded, and never at your throat', () => {
    const duty = 'Immortal Obligation';
    const seats = {
      ...board(lands('Plains', 2), [duty]),
      P2: {
        battlefield: ['Lab Fury', 'Mountain'],
        graveyard: ['Lab Bear', 'Lab Relic'],
        hand: ['Lab Purge'],
      },
    };
    const cast = p1('/^Cast Immortal Obligation/', ['Lab Bear']);
    const attacks = (who: string, ...before: Play['script']): Play => ({
      ...theirTurn,
      continue: throughCombat,
      end: 'gameOver',
      seats,
      script: [cast, ...before, p2('Declare attackers', [who])],
    });
    play(duty, {
      seats,
      script: [cast],
      expect: [
        has('P2', 'Lab Bear'),
        { counters: { card: 'Lab Bear', counter: 'duty', equals: 1 } },
      ],
    });
    // An artifact card is no creature card.
    refused(duty, { seats, script: [p1('/^Cast Immortal Obligation/', ['Lab Relic'])] });
    play(duty, { ...attacks('P3'), expect: [life('P3', 38)] });
    refused(duty, attacks('P1'));
    refused(duty, attacks('__no_attack__'));
    // Without its counter it is free again.
    const purge = p2('/^Cast Lab Purge/', ['Lab Bear']);
    play(duty, { ...attacks('P1', purge), expect: [life('P1', 38)] });
    play(duty, { ...attacks('__no_attack__', purge), expect: [has('P2', 'Lab Bear')] });
  });

  it('immortal-obligation — Immortal Obligation: it can’t block your creatures', () => {
    const duty = 'Immortal Obligation';
    const spec = (...blocks: string[]): Play => ({
      continue: throughCombat,
      end: 'gameOver',
      seats: {
        ...board([...lands('Plains', 2), 'Lab Brute'], [duty]),
        P2: { battlefield: ['Lab Ward'], graveyard: ['Lab Bear'] },
      },
      script: [
        p1('/^Cast Immortal Obligation/', ['Lab Bear']),
        attack(),
        p2('Declare blockers', blocks),
      ],
    });
    // Only Lab Ward is offered as a blocker.
    play(duty, { ...spec('Lab Brute'), expect: [life('P2', 40), has('P2', 'Lab Bear')] });
    expect(() => play(duty, spec('Lab Brute', 'Lab Brute'))).toThrow(/has 1 target slot/);
  });
});

describe('counters', () => {
  it('doom-reigns-supreme — Doom Reigns Supreme: the fifth plan counter pays off', () => {
    const doom = 'Doom Reigns Supreme';
    const spec = (plan: number, ...script: Play['script']): Play => ({
      seats: {
        ...board([{ card: doom, counters: { plan } }, 'Mountain'], ['Lab Rogue']),
        P2: { libraryTop: ['Lab Study', 'Lab Cub', 'Island', 'Lab Brute', 'Lab Bear', 'Lab Fish'] },
      },
      script: [p1('/^Cast Lab Rogue/'), ...script],
    });
    play(doom, {
      ...spec(4, aim('P2'), p1('/^Cast Lab Study/'), p1('/^Cast Lab Brute/')),
      expect: [
        life('P1', 44),
        life('P2', 39),
        life('P3', 39),
        dead('P1', doom),
        onField('Lab Rogue', 'Lab Brute'),
        inZone('P2', 'exile', { has: ['Lab Cub', 'Island', 'Lab Bear'], lacks: ['Lab Fish'] }),
      ],
    });
    // Two spells at most, and fewer if you like.
    play(doom, {
      ...spec(4, aim('P2'), p1('/^Cast no more/')),
      expect: [inZone('P2', 'exile', { has: ['Lab Study', 'Lab Brute'] })],
    });
    play(doom, {
      ...spec(3),
      expect: [onField(doom), { counters: { card: doom, counter: 'plan', equals: 4 } }],
    });
  });

  it('doom-reigns-supreme — Doom Reigns Supreme: only a Villain counts', () => {
    const doom = 'Doom Reigns Supreme';
    play(doom, {
      seats: board([{ card: doom, counters: { plan: 4 } }, 'Mountain'], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/')],
      expect: [life('P2', 40), { counters: { card: doom, counter: 'plan', equals: 4 } }],
    });
  });

  it('gutter-grime — Gutter Grime: each Ooze is as big as the slime', () => {
    const grime = 'Gutter Grime';
    const seats = {
      ...board(
        [grime, 'Lab Bear', { card: 'Lab Cub' }, ...lands('Mountain', 3)],
        ['Lab Raze', 'Lab Raze', 'Lab Raze', 'Lab Slime'],
      ),
      P2: { battlefield: ['Lab Drake'] },
    };
    const first = p1('/^Cast Lab Raze/', ['Lab Bear']);
    play(grime, { seats, script: [first], expect: [stats('Ooze', 1, 1)] });
    play(grime, {
      seats,
      script: [first, p1('/^Cast Lab Raze/', ['Lab Cub'])],
      expect: [
        event('tokenCreated', 2),
        { counters: { card: grime, counter: 'slime', equals: 2 } },
      ],
    });
    // A token already there grows with the counters.
    play(grime, {
      seats,
      script: [first, p1('/^Cast Lab Slime/', [grime])],
      expect: [stats('Ooze', 2, 2)],
    });
    // The token's own death and an opponent's creature add nothing.
    play(grime, {
      seats,
      script: [first, p1('/^Cast Lab Raze/', ['Ooze']), p1('/^Cast Lab Raze/', ['Lab Drake'])],
      expect: [
        event('tokenCreated', 1),
        { counters: { card: grime, counter: 'slime', equals: 1 } },
      ],
    });
  });

  it('jade-orb-of-dragonkind — Jade Orb of Dragonkind: a Dragon paid with it', () => {
    const orb = 'Jade Orb of Dragonkind';
    play(orb, {
      seats: board([orb], ['Lab Dragon']),
      script: [p1('/^Cast Lab Dragon/')],
      expect: [stats('Lab Dragon', 4, 4), { keywords: { card: 'Lab Dragon', has: ['hexproof'] } }],
    });
    // It wears off as your next turn starts; the counter stays.
    play(orb, {
      continue: { throughPrecombatMains: 4 },
      end: 'gameOver',
      seats: board([orb], ['Lab Dragon']),
      script: [p1('/^Cast Lab Dragon/')],
      expect: [
        stats('Lab Dragon', 4, 4),
        { keywords: { card: 'Lab Dragon', lacks: ['hexproof'] } },
      ],
    });
    // Other mana gives nothing, and neither does another creature.
    play(orb, {
      seats: board([{ card: orb, tapped: true }, 'Forest'], ['Lab Dragon']),
      script: [p1('/^Cast Lab Dragon/')],
      expect: [
        stats('Lab Dragon', 3, 3),
        { keywords: { card: 'Lab Dragon', lacks: ['hexproof'] } },
      ],
    });
    play(orb, {
      seats: board([orb], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/')],
      expect: [stats('Lab Bear', 2, 2), { keywords: { card: 'Lab Bear', lacks: ['hexproof'] } }],
    });
  });

  it('overburden — Overburden: a land back for each nontoken creature', () => {
    const burden = 'Overburden';
    play(burden, {
      seats: board([burden, 'Island', 'Mountain'], ['Lab Cub']),
      script: [p1('/^Cast Lab Cub/'), p1('/^Return Island/')],
      expect: [onField('Lab Cub', 'Mountain'), inZone('P1', 'hand', { has: ['Island'] })],
    });
    // Each player for their own.
    play(burden, {
      ...theirTurn,
      seats: { ...board([burden, 'Island']), P2: { battlefield: ['Mountain'], hand: ['Lab Cub'] } },
      script: [p2('/^Cast Lab Cub/')],
      expect: [onField('Island'), inZone('P2', 'hand', { has: ['Mountain'] })],
    });
    // Tokens and other permanents are free.
    play(burden, {
      seats: board([burden, ...lands('Mountain', 4)], ['Lab Rally', 'Lab Relic']),
      script: [p1('/^Cast Lab Rally/'), p1('/^Cast Lab Relic/')],
      expect: [onField('Bear', 'Lab Relic'), inZone('P1', 'hand', { lacks: ['Mountain'] })],
    });
  });
});

describe('mana and combat damage looked back at', () => {
  const mythos = 'Mythos of Nethroi';
  const destroy = (sources: string[], target: string): Play => ({
    seats: { ...board(sources, [mythos]), P2: { battlefield: ['Lab Bear', 'Lab Relic'] } },
    script: [p1('/^Cast Mythos of Nethroi/', [target])],
  });

  it('mythos-of-nethroi — Mythos of Nethroi: a creature always, anything else for {G}{W}', () => {
    play(mythos, {
      ...destroy(lands('Swamp', 3), 'Lab Bear'),
      expect: [dead('P2', 'Lab Bear')],
    });
    play(mythos, {
      ...destroy(lands('Swamp', 3), 'Lab Relic'),
      expect: [has('P2', 'Lab Relic')],
    });
    // Both colors are needed. The payment finds them although other lands could pay.
    play(mythos, {
      ...destroy(['Swamp', 'Swamp', 'Forest'], 'Lab Relic'),
      expect: [has('P2', 'Lab Relic')],
    });
    play(mythos, {
      ...destroy(['Swamp', 'Swamp', 'Island', 'Forest', 'Plains'], 'Lab Relic'),
      expect: [dead('P2', 'Lab Relic')],
    });
  });

  it('batwing-brume — Batwing Brume: each color does its own half', () => {
    const brume = 'Batwing Brume';
    const spec = (...sources: string[]): Play => ({
      ...theirTurn,
      continue: throughCombat,
      end: 'gameOver',
      seats: {
        ...board(sources, [brume]),
        P2: { battlefield: ['Lab Bear', 'Lab Cub', 'Lab Brute'] },
      },
      script: [
        // It is an instant: hold it until they attack.
        p2('Declare attackers', ['P1', 'P1', '__no_attack__']),
        p1('/^Cast Batwing Brume/'),
      ],
    });
    play(brume, { ...spec('Plains', 'Swamp'), expect: [life('P1', 40), life('P2', 38)] });
    play(brume, { ...spec('Plains', 'Plains'), expect: [life('P1', 40), life('P2', 40)] });
    play(brume, { ...spec('Swamp', 'Swamp'), expect: [life('P1', 36), life('P2', 38)] });
  });

  it('sidequest-play-blitzball — Sidequest: Play Blitzball: six combat damage to one player', () => {
    const quest = 'Sidequest: Play Blitzball // World Champion, Celestial Weapon';
    const spec = (mine: string[], attacks: string[], ...after: Play['script']): Play => ({
      continue: throughCombat,
      end: 'gameOver',
      seats: board([quest, ...mine]),
      script: [
        ...(mine.length > 1 ? [aim(mine[0] as string)] : []),
        p1('Declare attackers', attacks),
        ...after,
      ],
    });
    const champion = 'World Champion, Celestial Weapon';
    play(quest, {
      ...spec(['Lab Brute'], ['P2']),
      expect: [
        life('P2', 34),
        onField(champion),
        stats('Lab Brute', 8, 4),
        { keywords: { card: 'Lab Brute', has: ['double strike'] } },
      ],
    });
    // Two attackers add up, and you choose who gets the weapon.
    play(quest, {
      ...spec(['Lab Bear', 'Lab Cub'], ['P2', 'P2'], p1('/Lab Cub/')),
      expect: [life('P2', 34), onField(champion), stats('Lab Cub', 4, 2)],
    });
    // Four and two to different players is no six to one.
    play(quest, {
      ...spec(['Lab Bear', 'Lab Cub'], ['P2', 'P3']),
      expect: [life('P2', 36), life('P3', 38), lacks('P1', champion)],
    });
  });
});

describe('Equipment and Vehicles that remember', () => {
  it('Grafted Wargear leaving with other permanents still costs its creature', () => {
    play('Grafted Wargear', {
      seats: board(
        [on('Grafted Wargear', 'Lab Bear'), 'Lab Bear', 'Lab Cub', 'Lab Relic', 'Mountain'],
        ['Lab Rust'],
      ),
      script: [p1('/^Cast Lab Rust/')],
      expect: [dead('P1', 'Grafted Wargear', 'Lab Relic', 'Lab Bear'), onField('Lab Cub')],
    });
  });

  it('Golden Argosy exiles a creature that crewed it twice only once', () => {
    play('Golden Argosy', {
      continue: throughCombat,
      seats: board(['Golden Argosy', 'Lab Brute', 'Mountain'], ['Lab Rouse']),
      script: [
        p1('/Crew/'),
        p1('/^Cast Lab Rouse/', ['Lab Brute']),
        p1('/Crew/'),
        p1('Declare attackers', ['P2']),
      ],
      expect: [event('zoneChange', 1, '"name":"Lab Brute"')],
    });
  });
});
