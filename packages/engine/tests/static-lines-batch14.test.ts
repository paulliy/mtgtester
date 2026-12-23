/**
 * Casting from the graveyard and the top of the library under limits (CR 601.3e); creatures that
 * stay only until the next end step (CR 603.7); mana counted from counters and cards; and
 * creatures that can't be blocked (CR 509.1b).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch14-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Bear', 'Creature — Bear', '{G}', '', ['2', '2']),
  card('Scenario Cub', 'Creature — Bear Warrior', '{G}', '', ['1', '1']),
  card('Scenario Ogre', 'Creature — Ogre', '{4}', '', ['4', '4']),
  card('Scenario Rat', 'Creature — Rat', '{B}', '', ['1', '1']),
  card('Scenario Ghoul', 'Creature — Zombie', '{1}{B}', '', ['2', '2']),
  card('Scenario Wisp', 'Creature — Spirit', '{1}{U}', 'Flying', ['1', '1']),
  card('Scenario Cinder', 'Creature — Elemental', '{4}{R}', '', ['4', '4']),
  card('Scenario Shifter', 'Creature — Shapeshifter', '{G}', 'Changeling', ['1', '1']),
  card('Scenario Tale', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Rite', 'Instant', '{1}', 'Destroy target creature.'),
  card('Scenario Recall', 'Instant', '{1}', "Return target permanent to its owner's hand."),
  card(
    'Scenario Blink',
    'Instant',
    '{1}',
    "Exile target creature you control, then return that card to the battlefield under its owner's control.",
  ),
  card('Scenario Growth', 'Instant', '{1}', 'Target creature gets +3/+3 until end of turn.'),
  card('Scenario Tide', 'Sorcery', '{U}{U}', 'You gain 5 life.'),
  card('Scenario Deluge', 'Sorcery', '{19}{U}', 'You gain 5 life.'),
  card('Scenario Night', 'Sorcery', '{B}{B}{B}', 'You gain 5 life.'),
  card('Scenario Delver', 'Sorcery', '{4}{B}', 'Delve\nYou gain 5 life.'),
  card(
    'Scenario Robe',
    'Enchantment — Aura',
    '{1}',
    'Enchant creature\nEnchanted creature gets +1/+1.',
  ),
  // Thieves' Tools and its Oracle text; the pool holds two objects for it, so it can't be pinned.
  card(
    'Scenario Tools',
    'Artifact — Equipment',
    '{1}{B}',
    "Equipped creature can't be blocked as long as its power is 3 or less.\nEquip {2}",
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
    'static-lines-batch14.test.ts',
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
const counters = (name: string, counter: string, equals: number) => ({
  counters: { card: name, counter, equals },
});
const on = (name: string, host: string, player = 'P1') => ({
  card: name,
  attachedTo: { player, card: host },
});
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
    ...pinned('Sneak Attack'),
    oracleId: 'probe',
    typeLine,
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
    const once = (what: string) =>
      `Once during each of your turns, you may cast ${what} from your graveyard.`;
    expect(reads(once('an Aura or Equipment spell'), 'Enchantment')).toBe(true);
    expect(reads(once('a spell you own'), 'Enchantment')).toBe(false);
    const sneak = (rest: string) =>
      `{R}: You may put a creature card from your hand onto the battlefield. ${rest}`;
    expect(reads(sneak('That creature gains haste.'), 'Enchantment')).toBe(true);
    expect(reads(sneak('That creature gains haste. Goad it.'), 'Enchantment')).toBe(false);
    expect(
      reads(sneak('Sacrifice the creature at the beginning of your next upkeep.'), 'Enchantment'),
    ).toBe(false);
    const tunnel = (what: string) =>
      `{4}: Two target creatures you control ${what} can't be blocked this turn.`;
    expect(reads(tunnel('that share a creature type'), 'Enchantment')).toBe(true);
    expect(reads(tunnel('that share a color'), 'Enchantment')).toBe(false);
  });
});

describe('limited permissions to cast and play from other zones', () => {
  it('Kess, Dissident Mage: one spell a turn, exiled afterwards', () => {
    const seats = {
      P1: {
        battlefield: ['Kess, Dissident Mage', ...n('Island', 2)],
        graveyard: n('Scenario Tale', 2),
      },
    };
    const tale = p1('/^Cast Scenario Tale/');
    expect(
      play('Kess, Dissident Mage', {
        seats,
        script: [tale],
        expect: [
          life('P1', 45),
          zone('exile', { has: ['Scenario Tale'] }),
          zone('graveyard', { has: ['Scenario Tale'] }),
        ],
      }),
    ).toEqual([]);
    expect(offered('Kess, Dissident Mage', { seats, script: [tale] })).toBe(true);
    expect(offered('Kess, Dissident Mage', { seats, script: [tale, tale] })).toBe(false);
  });

  it('Kess, Dissident Mage: only on your turn, only an instant or sorcery', () => {
    const cast = (graveyard: string, turn: string) =>
      offered('Kess, Dissident Mage', {
        turn: { player: turn },
        seats: {
          P1: {
            battlefield: ['Kess, Dissident Mage', 'Scenario Bear', ...n('Forest', 2)],
            graveyard: [graveyard],
          },
        },
        script: [
          p1(`/^Cast ${graveyard}/`, graveyard === 'Scenario Rite' ? ['Scenario Bear'] : []),
        ],
      });
    expect(cast('Scenario Rite', 'P1')).toBe(true);
    expect(cast('Scenario Rite', 'P2')).toBe(false);
    expect(cast('Scenario Cub', 'P1')).toBe(false);
  });

  it('Kess, Dissident Mage: a Kess that left and came back gives a new use (CR 400.7)', () => {
    expect(
      play('Kess, Dissident Mage', {
        seats: {
          P1: {
            battlefield: ['Kess, Dissident Mage', ...n('Island', 3)],
            graveyard: n('Scenario Tale', 2),
            hand: ['Scenario Blink', 'Forest'],
          },
        },
        script: [
          p1('/^Cast Scenario Tale/'),
          p1('/^Play Forest/'),
          p1('/^Cast Scenario Blink/', ['Kess, Dissident Mage']),
          p1('/^Cast Scenario Tale/'),
        ],
        expect: [life('P1', 50), zone('exile', { has: n('Scenario Tale', 2) })],
      }),
    ).toEqual([]);
  });

  it('Gisa and Geralf and Danitha: their kinds of spell, once, not exiled', () => {
    const cast = (name: string, graveyard: string[], script: unknown[]) =>
      offered(name, {
        seats: { P1: { battlefield: [name, 'Scenario Bear', ...n('Swamp', 6)], graveyard } },
        script,
      });
    const ghoul = p1('/^Cast Scenario Ghoul/');
    const robe = p1('/^Cast Scenario Robe/', ['Scenario Bear']);
    expect(cast('Gisa and Geralf', ['Scenario Ghoul'], [ghoul])).toBe(true);
    expect(cast('Gisa and Geralf', n('Scenario Ghoul', 2), [ghoul, ghoul])).toBe(false);
    expect(cast('Gisa and Geralf', ['Scenario Rat'], [p1('/^Cast Scenario Rat/')])).toBe(false);
    expect(cast("Danitha, New Benalia's Light", ['Scenario Robe'], [robe])).toBe(true);
    expect(cast("Danitha, New Benalia's Light", ['Scenario Ghoul'], [ghoul])).toBe(false);
  });

  it('Assemble the Players: small creatures only, once each turn', () => {
    const cast = (libraryTop: string[], script: unknown[]) =>
      offered('Assemble the Players', {
        seats: {
          P1: {
            battlefield: ['Assemble the Players', ...n('Forest', 5), ...n('Swamp', 2)],
            libraryTop,
          },
        },
        script,
      });
    const bear = p1('/^Cast Scenario Bear/');
    expect(cast(['Scenario Bear'], [bear])).toBe(true);
    expect(cast(['Scenario Ogre'], [p1('/^Cast Scenario Ogre/')])).toBe(false);
    expect(cast(['Scenario Tale'], [p1('/^Cast Scenario Tale/')])).toBe(false);
    expect(cast(['Scenario Bear', 'Scenario Rat'], [bear, p1('/^Cast Scenario Rat/')])).toBe(false);
  });

  it('Verge Rangers and Augur of Autumn: only while the condition holds', () => {
    const land = (theirs: number) =>
      offered('Verge Rangers', {
        seats: {
          P1: { battlefield: ['Verge Rangers', 'Plains'], libraryTop: ['Forest'] },
          P2: { battlefield: n('Island', theirs) },
        },
        script: [p1('/^Play Forest/')],
      });
    expect(land(2)).toBe(true);
    expect(land(1)).toBe(false);
    // The Augur is a 2/3: a 1/1 and a 4/4 make three different powers, two 2/2s don't.
    const coven = (others: string[]) =>
      offered('Augur of Autumn', {
        seats: {
          P1: {
            battlefield: ['Augur of Autumn', ...others, 'Forest'],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [p1('/^Cast Scenario Bear/')],
      });
    expect(coven(['Scenario Rat', 'Scenario Ogre'])).toBe(true);
    expect(coven(['Scenario Bear', 'Scenario Ogre'])).toBe(false);
  });

  it('Errant and Giada: flash or flying, nothing else', () => {
    const cast = (top: string) =>
      offered('Errant and Giada', {
        seats: {
          P1: { battlefield: ['Errant and Giada', ...n('Island', 3), 'Forest'], libraryTop: [top] },
        },
        script: [p1(`/^Cast ${top}/`)],
      });
    expect(cast('Scenario Wisp')).toBe(true);
    expect(cast('Errant and Giada')).toBe(false);
    expect(cast('Scenario Bear')).toBe(false);
  });
});

describe('creatures that stay until the end step', () => {
  const whip = p1('/Whip of Erebos/', ['Scenario Ogre']);
  const whipSeats = (hand: string[] = []) => ({
    P1: {
      battlefield: [...n('Swamp', 4), 'Whip of Erebos'],
      graveyard: ['Scenario Ogre'],
      hand,
    },
  });

  it('Whip of Erebos: exiled at the end step', () => {
    expect(
      play('Whip of Erebos', {
        seats: whipSeats(),
        script: [whip, none],
        continue: toEnd,
        expect: [
          zone('exile', { has: ['Scenario Ogre'] }),
          zone('graveyard', { lacks: ['Scenario Ogre'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Whip of Erebos: exiled instead of dying, and only that object', () => {
    const answer = (spell: string, place: string) =>
      play('Whip of Erebos', {
        seats: whipSeats(['Swamp', spell]),
        script: [whip, p1('/^Play Swamp/'), p1(`/^Cast ${spell}/`, ['Scenario Ogre'])],
        expect: [zone(place, { has: ['Scenario Ogre'] })],
      });
    expect(answer('Scenario Rite', 'exile')).toEqual([]);
    // "Anywhere else" covers a hand too.
    expect(answer('Scenario Recall', 'exile')).toEqual([]);
    // Exiled and returned, it is a new object: nothing exiles it at the end step (CR 400.7).
    expect(
      play('Whip of Erebos', {
        seats: whipSeats(['Swamp', 'Scenario Blink']),
        script: [whip, p1('/^Play Swamp/'), p1('/^Cast Scenario Blink/', ['Scenario Ogre'])],
        continue: toEnd,
        expect: [zone('battlefield', { has: ['Scenario Ogre'] })],
      }),
    ).toEqual([]);
  });

  it('Sneak Attack: hasty now, sacrificed at the end step', () => {
    expect(
      play('Sneak Attack', {
        seats: {
          P1: { battlefield: ['Sneak Attack', 'Mountain'], hand: ['Scenario Ogre'] },
        },
        script: [p1('/Sneak Attack/'), p1('/Scenario Ogre/'), p1('Declare attackers', ['P2'])],
        continue: toEnd,
        expect: [life('P2', 36), zone('graveyard', { has: ['Scenario Ogre'] })],
      }),
    ).toEqual([]);
  });

  it('Incandescent Soulstoke: Elementals only', () => {
    const run = (card: string) =>
      offered('Incandescent Soulstoke', {
        seats: {
          P1: { battlefield: ['Incandescent Soulstoke', ...n('Mountain', 2)], hand: [card] },
        },
        script: [p1('/Incandescent Soulstoke/'), p1(`/${card}/`)],
      });
    expect(run('Scenario Cinder')).toBe(true);
    expect(run('Scenario Ogre')).toBe(false);
  });

  it('Apprentice Necromancer: a hasty creature, sacrificed at the end step', () => {
    expect(
      play('Apprentice Necromancer', {
        seats: {
          P1: { battlefield: ['Apprentice Necromancer', 'Swamp'], graveyard: ['Scenario Ogre'] },
        },
        script: [
          p1('/Apprentice Necromancer/', ['Scenario Ogre']),
          p1('Declare attackers', ['P2']),
        ],
        continue: toEnd,
        expect: [
          life('P2', 36),
          zone('graveyard', { has: ['Scenario Ogre', 'Apprentice Necromancer'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Feldon of the Third Path: an artifact token copy that leaves the card behind', () => {
    const feldon = p1('/Feldon of the Third Path/', ['Scenario Ogre']);
    const seats = {
      P1: {
        battlefield: ['Feldon of the Third Path', ...n('Mountain', 3)],
        graveyard: ['Scenario Ogre'],
      },
    };
    expect(
      play('Feldon of the Third Path', {
        seats,
        script: [feldon, p1('Declare attackers', ['P2'])],
        continue: toEnd,
        expect: [
          life('P2', 36),
          zone('graveyard', { has: ['Scenario Ogre'] }),
          zone('battlefield', { lacks: ['Scenario Ogre'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('The Jolly Balloon Man: a flying 1/1 copy of another creature', () => {
    expect(
      play('The Jolly Balloon Man', {
        seats: {
          P1: { battlefield: ['The Jolly Balloon Man', 'Mountain', 'Scenario Ogre'] },
          P2: { battlefield: ['Scenario Rat'] },
        },
        script: [
          p1('/^The Jolly Balloon Man/', ['Scenario Ogre']),
          p1('Declare attackers', ['__no_attack__', 'P2']),
        ],
        continue: combat,
        expect: [life('P2', 39)],
      }),
    ).toEqual([]);
  });

  it('Splinter Twin: a hasty copy of the enchanted creature, exiled at the end step', () => {
    expect(
      play('Splinter Twin', {
        seats: { P1: { battlefield: ['Scenario Ogre', on('Splinter Twin', 'Scenario Ogre')] } },
        script: [p1('/Scenario Ogre/'), p1('Declare attackers', ['P2'])],
        continue: toEnd,
        expect: [
          life('P2', 36),
          { event: { type: 'tokenCeased', payload: '/Scenario Ogre/', count: 1 } },
        ],
      }),
    ).toEqual([]);
  });
});

describe('mana counted from counters and cards', () => {
  const cast = (name: string, spell: string, P1: Record<string, unknown>): boolean =>
    offered(name, {
      seats: { P1: { hand: [spell], ...P1 } },
      script: [p1(`/^Cast ${spell}/`)],
    });

  it('Astral Cornucopia: one color, one mana for each counter', () => {
    const run = (charge: number, spell: string) =>
      cast('Astral Cornucopia', spell, {
        battlefield: [{ card: 'Astral Cornucopia', counters: { charge } }],
      });
    expect(run(2, 'Scenario Tide')).toBe(true);
    expect(run(1, 'Scenario Tide')).toBe(false);
    expect(run(3, 'Scenario Night')).toBe(true);
  });

  it('The Eternity Elevator: the second mana ability needs twenty counters', () => {
    const run = (charge: number) =>
      cast('The Eternity Elevator', 'Scenario Deluge', {
        battlefield: [
          { card: 'The Eternity Elevator', counters: { charge } },
          ...n('Forest', 16),
          'Island',
        ],
      });
    expect(run(19)).toBe(true);
    const alone = (charge: number) =>
      cast('The Eternity Elevator', 'Scenario Deluge', {
        battlefield: [{ card: 'The Eternity Elevator', counters: { charge } }],
      });
    expect(alone(20)).toBe(true);
    expect(alone(19)).toBe(false);
  });

  it('Crypt of Agadeem: black creature cards in your graveyard only', () => {
    const run = (graveyard: string[]) =>
      cast('Crypt of Agadeem', 'Scenario Night', {
        battlefield: ['Crypt of Agadeem', ...n('Forest', 2)],
        graveyard,
      });
    expect(run(n('Scenario Rat', 3))).toBe(true);
    expect(run([...n('Scenario Rat', 2), 'Scenario Bear'])).toBe(false);
  });

  it('Crypt of Agadeem: delving the cards it counts never makes mana from them twice', () => {
    // {4}{B} with delve, two Forests for the Crypt and two black creature cards: whatever is
    // delved, the spell is either paid for in full or not offered. It never halts the game.
    const run = (forests: number, rats: number) =>
      cast('Crypt of Agadeem', 'Scenario Delver', {
        battlefield: ['Crypt of Agadeem', ...n('Forest', forests)],
        graveyard: n('Scenario Rat', rats),
      });
    expect(run(2, 5)).toBe(true);
    expect(run(2, 0)).toBe(false);
  });

  it('Susur Secundi, Void Altar: eleven counters are not twelve', () => {
    const run = (charge: number) =>
      offered('Susur Secundi, Void Altar', {
        seats: {
          P1: {
            battlefield: [
              { card: 'Susur Secundi, Void Altar', counters: { charge } },
              ...n('Swamp', 2),
              'Scenario Ogre',
            ],
          },
        },
        script: [p1('/Susur Secundi.*Sacrifice a creature/')],
        expect: [life('P1', 38)],
      });
    expect(run(12)).toBe(true);
    expect(run(11)).toBe(false);
  });
});

describe("creatures that can't be blocked", () => {
  /** Attack P2, whose Scenario Rat blocks if it may. */
  const attack = (
    name: string,
    P1: Record<string, unknown>,
    script: unknown[],
    attackers: string[],
    p2Life: number,
    blocks?: string[],
  ) =>
    play(name, {
      seats: { P1, P2: { battlefield: ['Scenario Rat'] } },
      script: [
        ...script,
        p1('Declare attackers', attackers),
        ...(blocks === undefined ? [] : [p2('Declare blockers', blocks)]),
      ],
      continue: combat,
      expect: [life('P2', p2Life)],
    });

  it('Secret Tunnel: the two targets must share a creature type', () => {
    const tunnel = (battlefield: string[], first: string) =>
      offered('Secret Tunnel', {
        seats: { P1: { battlefield: [...n('Forest', 4), 'Secret Tunnel', ...battlefield] } },
        script: [p1('/Secret Tunnel/'), p1(`/${first}/`)],
      });
    expect(tunnel(['Scenario Bear', 'Scenario Cub', 'Scenario Shifter'], 'Scenario Bear')).toBe(
      false,
    );
    expect(tunnel(['Scenario Bear', 'Scenario Cub', 'Scenario Rat'], 'Scenario Bear')).toBe(true);
  });

  it('Secret Tunnel: no pair, no activation', () => {
    const activate = (battlefield: string[]) =>
      offered('Secret Tunnel', {
        seats: { P1: { battlefield: [...n('Forest', 4), 'Secret Tunnel', ...battlefield] } },
        script: [p1('/Secret Tunnel/')],
      });
    expect(activate(['Scenario Bear', 'Scenario Rat'])).toBe(false);
  });

  it('Kaito, Cunning Infiltrator: up to one creature, or none', () => {
    expect(
      play('Kaito, Cunning Infiltrator', {
        seats: { P1: { battlefield: ['Kaito, Cunning Infiltrator'], libraryTop: ['Island'] } },
        script: [p1('/Kaito, Cunning Infiltrator.*\\+1/')],
        expect: [
          counters('Kaito, Cunning Infiltrator', 'loyalty', 4),
          zone('graveyard', { has: ['Island'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Jace, Arcane Strategist: every creature you control, whoever enters later', () => {
    expect(
      attack(
        'Jace, Arcane Strategist',
        {
          battlefield: [
            { card: 'Jace, Arcane Strategist', counters: { loyalty: 7 } },
            'Scenario Bear',
            'Scenario Ogre',
          ],
        },
        [p1('/Jace, Arcane Strategist.*[−-]7/')],
        ['P2', 'P2'],
        34,
      ),
    ).toEqual([]);
  });

  it('Break Through the Line: power 2 or less when targeted', () => {
    const activate = (target: string) =>
      offered('Break Through the Line', {
        seats: {
          P1: { battlefield: ['Mountain', 'Break Through the Line', target, 'Scenario Bear'] },
        },
        script: [p1('/^Break Through the Line/', [target])],
      });
    expect(activate('Scenario Rat')).toBe(true);
    expect(activate('Scenario Ogre')).toBe(false);
  });

  it("Thieves' Tools: power 3 or less, read as blockers are declared", () => {
    const wearing = (host: string) => [host, on('Scenario Tools', host), 'Forest'];
    expect(
      attack('Sneak Attack', { battlefield: wearing('Scenario Bear') }, [], ['P2'], 38),
    ).toEqual([]);
    expect(
      attack('Sneak Attack', { battlefield: wearing('Scenario Ogre') }, [], ['P2'], 40, [
        'Scenario Ogre',
      ]),
    ).toEqual([]);
    // Grown to 5/5 before blocks, the Bear can be blocked.
    expect(
      attack(
        'Sneak Attack',
        { battlefield: wearing('Scenario Bear'), hand: ['Scenario Growth'] },
        [p1('/^Cast Scenario Growth/', ['Scenario Bear'])],
        ['P2'],
        40,
        ['Scenario Bear'],
      ),
    ).toEqual([]);
  });
});
