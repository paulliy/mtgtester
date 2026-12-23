/**
 * Batch 60 readings:
 * - events: blocked by a creature, connives, combat damage to a creature, noncombat damage.
 * - conditions on the event: the defending player, that creature, the step's player.
 * - one-shot spells, and the number of cards drawn this turn.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch60-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Goblin Arsonist'),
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
  creature('Scenario Giant', 'Giant', '5'),
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Toxin', 'Snake', '1', 'Infect'),
  { ...creature('Scenario Lion', 'Cat'), manaCost: '{1}{W}' },
  { ...creature('Scenario Totem', 'Golem', '1'), manaCost: '{W}{W}{W}{W}{W}' },
  creature('Scenario Schemer', 'Human', '2', '{T}: This creature connives.'),
  // Battle Cry Goblin's and Dreadhound's own lines: neither card can go in the pin store.
  creature(
    'Scenario Crier',
    'Goblin',
    '2',
    "Pack tactics — Whenever this creature attacks, if you attacked with creatures with total power 6 or greater this combat, create a 1/1 red Goblin creature token that's tapped and attacking.",
  ),
  creature(
    'Scenario Hound',
    'Dog',
    '6',
    'Whenever a creature dies or a creature card is put into a graveyard from a library, each opponent loses 1 life.',
  ),
  spell('Scenario Grind', 'Sorcery', 'Mill three cards.'),
  spell('Scenario Gain', 'Sorcery', 'You gain 1 life.'),
  spell('Scenario Pain', 'Sorcery', 'You lose 1 life.'),
  spell('Scenario Peek', 'Sorcery', 'Draw two cards.'),
  spell('Scenario Scry', 'Sorcery', 'Scry 1.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Venom', 'Sorcery', 'Each opponent gets a poison counter.'),
  spell('Scenario Feast', 'Sorcery', 'You gain 4 life.', '{4}'),
  spell('Scenario Sweep', 'Sorcery', 'Destroy all creatures.'),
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
    'batch60.test.ts',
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

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });
const COMBAT_TO_END = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
};
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

describe('batch 60', () => {
  it('batch60-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch60-refusals', () => {
    for (const text of [
      // Only an attacking creature has a defending player.
      'When this creature enters, if defending player is poisoned, draw a card.',
      // An upkeep has no creature to be "that creature".
      'At the beginning of your upkeep, if that creature entered this turn, draw a card.',
      // Creatures exiled from the battlefield are not "creature cards".
      'When this creature enters, exile all creatures. For each creature card exiled this way, create a 1/1 colorless Spirit creature token.',
      // "Then" does not turn an unread choice into a read one.
      'When this creature enters, discard your hand. Then you may dance.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('combat events', () => {
    it('infiltration-lens-unblocked — Infiltration Lens draws nothing for an unblocked creature', () => {
      expect(
        play('Infiltration Lens', {
          seats: {
            P1: {
              battlefield: [
                'Scenario Ogre',
                { card: 'Infiltration Lens', attachedTo: { player: 'P1', card: 'Scenario Ogre' } },
              ],
              libraryTop: ['Island'],
            },
          },
          script: [P1('Declare attackers', ['P2'])],
          continue: { throughCombat: true },
          expect: [life('P2', 37), zone('P1', 'hand', [], ['Island'])],
        }),
      ).toEqual([]);
    });

    it('iron-monger-connives — Iron Monger, Sadistic Tycoon grows when a creature you control connives', () => {
      expect(
        play('Iron Monger, Sadistic Tycoon', {
          seats: {
            P1: {
              hand: ['Island'],
              battlefield: ['Iron Monger, Sadistic Tycoon', 'Scenario Schemer'],
              libraryTop: ['Forest'],
            },
          },
          script: [P1('/Scenario Schemer/'), P1('/Discard Island/')],
          expect: [stats('Iron Monger, Sadistic Tycoon', 3, 3), stats('Scenario Schemer', 2, 2)],
        }),
      ).toEqual([]);
    });

    it('battle-cry-goblin — Battle Cry Goblin needs 6 power among the attackers', () => {
      const run = (partner: string, expected: number) =>
        play('Compost', {
          seats: { P1: { battlefield: ['Scenario Crier', partner] } },
          script: [
            P1('Declare attackers', ['P2', 'P2']),
            ...(partner === 'Scenario Giant' ? [P1('Attack P2')] : []),
          ],
          continue: { throughCombat: true },
          expect: [life('P2', expected)],
        });
      expect(run('Scenario Giant', 32)).toEqual([]);
      expect(count('Goblin')).toBe(1);
      expect(run('Scenario Ogre', 35)).toEqual([]);
      expect(count('Goblin')).toBe(0);
    });

    it('samut-old-creature — Samut, Vizier of Naktamun ignores a creature from an earlier turn', () => {
      expect(
        play('Samut, Vizier of Naktamun', {
          seats: {
            P1: {
              battlefield: ['Samut, Vizier of Naktamun', 'Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [P1('Declare attackers', ['P2', 'P2'])],
          continue: { throughCombat: true },
          expect: [life('P2', 36), zone('P1', 'hand', [], ['Island'])],
        }),
      ).toEqual([]);
    });
  });

  describe('the defending player', () => {
    it('aerial-surveyor-level — Aerial Surveyor finds nothing when lands are level', () => {
      expect(
        play('Aerial Surveyor', {
          seats: {
            P1: {
              battlefield: ['Aerial Surveyor', 'Scenario Bear', 'Forest'],
              libraryTop: ['Plains'],
            },
            P2: { battlefield: ['Forest'] },
            P3: { battlefield: ['Forest', 'Forest'] },
          },
          script: [P1('/Crew 2/'), P1('Declare attackers', ['P2'])],
          continue: { throughCombat: true },
          expect: [life('P2', 37), zone('P1', 'battlefield', ['Forest'], ['Plains'])],
        }),
      ).toEqual([]);
    });

    it('septic-rats-poisoned — Septic Rats gets +1/+1 only against a poisoned player', () => {
      const run = (hand: string[], script: unknown[], poison: number) =>
        play('Septic Rats', {
          seats: { P1: { hand, battlefield: ['Septic Rats', 'Swamp'] } },
          script: [...script, P1('Declare attackers', ['P2'])],
          continue: { throughCombat: true },
          expect: [life('P2', 40), { poison: { player: 'P2', equals: poison } }],
        });
      expect(run(['Scenario Venom'], [P1('/^Cast Scenario Venom/')], 4)).toEqual([]);
      expect(run([], [], 2)).toEqual([]);
    });

    it('fear-of-the-dark-menace — Fear of the Dark gains menace and deathtouch as it attacks', () => {
      expect(
        play('Fear of the Dark', {
          seats: {
            P1: { battlefield: ['Fear of the Dark'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1('Declare attackers', ['P2']), P2('Declare blockers', ['__no_block__'])],
          continue: { throughCombat: true },
          // One creature can't block it alone.
          expect: [
            life('P2', 35),
            {
              keywords: { card: 'Fear of the Dark', player: 'P1', has: ['menace', 'deathtouch'] },
            },
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('lands, counts and turns', () => {
    it('valakut-fifth-mountain — Valakut, the Molten Pinnacle needs five other Mountains', () => {
      expect(
        play('Valakut, the Molten Pinnacle', {
          seats: {
            P1: {
              hand: ['Mountain'],
              battlefield: ['Valakut, the Molten Pinnacle', ...lands('Mountain', 4)],
            },
          },
          script: [P1('/^Play Mountain/')],
          expect: [life('P2', 40), life('P3', 40), life('P4', 40)],
        }),
      ).toEqual([]);
    });

    it('roiling-canopy-sixth-forest — Roiling Canopy pumps a creature on the sixth Forest', () => {
      expect(
        play('Roiling Canopy', {
          seats: {
            P1: {
              hand: ['Forest'],
              battlefield: ['Roiling Canopy', 'Scenario Bear', ...lands('Forest', 5)],
            },
          },
          script: [P1('/^Play Forest/')],
          expect: [stats('Scenario Bear', 5, 5)],
        }),
      ).toEqual([]);
    });

    it('deathbringer-regent-five-others — Deathbringer Regent needs five other creatures', () => {
      const run = (others: number) => {
        play('Deathbringer Regent', {
          seats: {
            P1: { hand: ['Deathbringer Regent'], battlefield: lands('Swamp', 7) },
            P2: { battlefield: lands('Scenario Bear', others) },
          },
          script: [P1('/^Cast Deathbringer Regent/')],
          expect: [zone('P1', 'battlefield', ['Deathbringer Regent'])],
        });
        return count('Scenario Bear', 'P2');
      };
      expect(run(5)).toBe(0);
      expect(run(4)).toBe(4);
    });

    it('march-of-the-canonized-devotion — March of the Canonized counts white and black devotion', () => {
      const run = (extra: string[]) => {
        expect(
          play('March of the Canonized', {
            continue: { throughUpkeeps: 4 },
            seats: { P1: { battlefield: ['March of the Canonized', ...extra] } },
            script: [],
            expect: [life('P1', 40)],
          }),
        ).toEqual([]);
        return count('Vampire Demon');
      };
      expect(run(['Scenario Totem'])).toBe(1);
      expect(run(['Scenario Lion'])).toBe(0);
    });

    it('thopter-assembly-rebuilds — Thopter Assembly returns to hand and leaves five Thopters', () => {
      expect(
        play('Thopter Assembly', {
          continue: { throughUpkeeps: 4 },
          seats: { P1: { battlefield: ['Thopter Assembly'] } },
          script: [],
          expect: [zone('P1', 'hand', ['Thopter Assembly'])],
        }),
      ).toEqual([]);
      expect(count('Thopter')).toBe(5);
    });

    it('ebony-owl-netsuke-seven-cards — Ebony Owl Netsuke punishes seven cards in hand', () => {
      const run = (cards: number, expected: number) =>
        play('Ebony Owl Netsuke', {
          continue: { throughUpkeeps: 1 },
          seats: {
            P1: { battlefield: ['Ebony Owl Netsuke'] },
            P2: { hand: lands('Island', cards) },
          },
          script: [],
          expect: [life('P2', expected)],
        });
      expect(run(7, 36)).toEqual([]);
      expect(run(6, 40)).toEqual([]);
    });

    it('barrin-bounce-draws — Barrin, Tolarian Archmage draws after returning your permanent', () => {
      const run = (target: string, drawn: boolean) =>
        play('Barrin, Tolarian Archmage', {
          seats: {
            P1: {
              hand: ['Barrin, Tolarian Archmage'],
              battlefield: ['Scenario Bear', ...lands('Island', 3)],
              libraryTop: ['Swamp'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [
            P1('/^Cast Barrin/'),
            P1(`Target ${target}`),
            ...(drawn ? [] : [P1('Declare attackers', ['__no_attack__'])]),
          ],
          ...COMBAT_TO_END,
          expect: [zone('P1', 'hand', drawn ? ['Swamp'] : [], drawn ? [] : ['Swamp'])],
        });
      expect(run('Scenario Bear', true)).toEqual([]);
      expect(run('Scenario Ogre', false)).toEqual([]);
    });

    it('moonstone-harbinger-once — Moonstone Harbinger triggers once, for a gain or a loss', () => {
      expect(
        play('Moonstone Harbinger', {
          seats: {
            P1: {
              hand: ['Scenario Pain', 'Scenario Gain'],
              battlefield: ['Moonstone Harbinger', 'Swamp', 'Swamp'],
            },
          },
          script: [P1('/^Cast Scenario Pain/'), P1('/^Cast Scenario Gain/')],
          expect: [life('P1', 40), stats('Moonstone Harbinger', 2, 3)],
        }),
      ).toEqual([]);
    });

    it('servant-of-the-stinger-no-crime — Servant of the Stinger needs a crime first', () => {
      expect(
        play('Servant of the Stinger', {
          seats: { P1: { battlefield: ['Servant of the Stinger'] } },
          script: [P1('Declare attackers', ['P2'])],
          continue: { throughCombat: true },
          expect: [life('P2', 39), zone('P1', 'battlefield', ['Servant of the Stinger'])],
        }),
      ).toEqual([]);
    });

    it('seize-the-secrets-cheaper — Seize the Secrets costs {1} less after a crime', () => {
      const run = (first: string) =>
        play('Seize the Secrets', {
          seats: {
            P1: {
              hand: ['Seize the Secrets', first],
              battlefield: lands('Island', 3),
              libraryTop: ['Swamp', 'Forest'],
            },
          },
          script: [
            P1(`/^Cast ${first}/`, first === 'Scenario Shock' ? ['P2'] : undefined),
            P1('/^Cast Seize the Secrets/'),
          ],
          expect: [zone('P1', 'hand', ['Swamp', 'Forest'])],
        });
      expect(run('Scenario Shock')).toEqual([]);
      expect(() => run('Scenario Gain')).toThrow(/unused step/);
    });
  });

  describe('graveyards and counters', () => {
    it('compost-other-color — Compost ignores a white card', () => {
      expect(
        play('Compost', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Compost', 'Swamp'],
              libraryTop: ['Island'],
            },
            P2: { battlefield: ['Scenario Lion'] },
          },
          script: [P1('/^Cast Scenario Doom/', ['Scenario Lion'])],
          expect: [zone('P2', 'graveyard', ['Scenario Lion']), zone('P1', 'hand', [], ['Island'])],
        }),
      ).toEqual([]);
    });

    it('dreadhound-milled — Dreadhound counts creature cards milled and creatures that die', () => {
      expect(
        play('Compost', {
          seats: {
            P1: {
              hand: ['Scenario Grind', 'Scenario Doom'],
              battlefield: ['Scenario Hound', 'Swamp', 'Swamp'],
              libraryTop: ['Scenario Bear', 'Island', 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Giant'] },
          },
          script: [
            P1('/^Cast Scenario Grind/'),
            // Two triggers to order, one for each creature card.
            P1('Whenever a creature dies'),
            P1('/^Cast Scenario Doom/', ['Scenario Giant']),
          ],
          expect: [life('P1', 40), life('P2', 37), life('P3', 37)],
        }),
      ).toEqual([]);
    });

    it('legolas-untaps-on-scry — Legolas, Counter of Kills untaps when you scry', () => {
      expect(
        play('Legolas, Counter of Kills', {
          seats: {
            P1: {
              hand: ['Scenario Scry'],
              battlefield: [{ card: 'Legolas, Counter of Kills', tapped: true }, 'Island'],
              libraryTop: ['Forest'],
            },
          },
          script: [P1('/^Cast Scenario Scry/'), P1('/Keep Forest/'), P1('/^(Yes|Use|Accept)/')],
          expect: [{ tapped: { card: 'Legolas, Counter of Kills', equals: false } }],
        }),
      ).toEqual([]);
    });

    it('vindictive-flamestoker-discount — Vindictive Flamestoker costs {1} less for each oil counter', () => {
      expect(
        play('Vindictive Flamestoker', {
          seats: {
            P1: {
              hand: ['Forest'],
              battlefield: [
                { card: 'Vindictive Flamestoker', counters: { oil: 3 } },
                ...lands('Mountain', 4),
              ],
              libraryTop: lands('Island', 4),
            },
          },
          script: [P1('/Vindictive Flamestoker/')],
          expect: [
            zone('P1', 'graveyard', ['Vindictive Flamestoker', 'Forest']),
            zone('P1', 'hand', lands('Island', 4), ['Forest']),
          ],
        }),
      ).toEqual([]);
    });

    it('byway-barterer-fourth-mana — Byway Barterer may discard the hand to draw two', () => {
      expect(
        play('Byway Barterer', {
          seats: {
            P1: {
              hand: ['Scenario Feast', 'Forest'],
              battlefield: ['Byway Barterer', ...lands('Mountain', 4)],
              libraryTop: ['Island', 'Swamp'],
            },
          },
          script: [P1('/^Cast Scenario Feast/'), P1('/^(Yes|Use|Accept)/')],
          expect: [
            zone('P1', 'graveyard', ['Forest']),
            zone('P1', 'hand', ['Island', 'Swamp'], ['Forest']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('cards drawn this turn', () => {
    it("profts-eidetic-memory — Proft's Eidetic Memory counts all but the first draw", () => {
      expect(
        play("Proft's Eidetic Memory", {
          seats: {
            P1: {
              hand: ['Scenario Peek'],
              battlefield: ["Proft's Eidetic Memory", 'Scenario Bear', 'Island'],
            },
          },
          script: [P1('/^Cast Scenario Peek/'), P1('Declare attackers', ['__no_attack__'])],
          continue: { throughCombat: true },
          expect: [stats('Scenario Bear', 3, 3)],
        }),
      ).toEqual([]);
    });

    it('fists-of-flame — Fists of Flame counts its own draw', () => {
      expect(
        play('Fists of Flame', {
          seats: {
            P1: {
              hand: ['Scenario Peek', 'Fists of Flame'],
              battlefield: ['Scenario Bear', ...lands('Mountain', 3)],
            },
          },
          script: [
            P1('/^Cast Scenario Peek/'),
            P1('Pass priority'),
            P1('/^Cast Fists of Flame/', ['Scenario Bear']),
          ],
          expect: [
            stats('Scenario Bear', 5, 2),
            { keywords: { card: 'Scenario Bear', player: 'P1', has: ['trample'] } },
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('one-shot spells', () => {
    it('wisps — Cerulean Wisps untaps and Niveous Wisps taps the creature; Aphotic Wisps grants fear', () => {
      const run = (card: string, tapped: boolean, expected: unknown) =>
        play(card, {
          seats: {
            P1: {
              hand: [card],
              battlefield: [
                tapped ? { card: 'Scenario Bear', tapped } : 'Scenario Bear',
                'Plains',
                'Island',
                'Swamp',
              ],
              libraryTop: ['Forest'],
            },
          },
          script: [P1(`/^Cast ${card}/`, ['Scenario Bear'])],
          expect: [expected, zone('P1', 'hand', ['Forest'])],
        });
      const tapState = (equals: boolean) => ({ tapped: { card: 'Scenario Bear', equals } });
      expect(run('Cerulean Wisps', true, tapState(false))).toEqual([]);
      expect(run('Niveous Wisps', false, tapState(true))).toEqual([]);
      expect(
        run('Aphotic Wisps', false, {
          keywords: { card: 'Scenario Bear', player: 'P1', has: ['fear'] },
        }),
      ).toEqual([]);
    });

    it("pulse-of-murasa — Pulse of Murasa returns an opponent's card to that player's hand", () => {
      expect(
        play('Pulse of Murasa', {
          seats: {
            P1: { hand: ['Pulse of Murasa'], battlefield: lands('Forest', 3) },
            P2: { graveyard: ['Scenario Bear'] },
          },
          script: [P1('/^Cast Pulse of Murasa/', ['Scenario Bear'])],
          expect: [life('P1', 46), zone('P2', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('stern-scolding — Stern Scolding reads the power and toughness of the spell', () => {
      const run = (target: string) =>
        play('Stern Scolding', {
          seats: { P1: { hand: ['Stern Scolding', target], battlefield: lands('Island', 2) } },
          script: [P1(`/^Cast ${target}/`), P1('/^Cast Stern Scolding/', [target])],
          expect: [zone('P1', 'graveyard', [target])],
        });
      expect(run('Scenario Bear')).toEqual([]);
      expect(() => run('Scenario Ogre')).toThrow(/unused step/);
    });

    it('corpse-churn-declines — Corpse Churn may return nothing', () => {
      expect(
        play('Corpse Churn', {
          seats: {
            P1: {
              hand: ['Corpse Churn'],
              battlefield: lands('Swamp', 2),
              graveyard: ['Scenario Bear'],
            },
          },
          script: [P1('/^Cast Corpse Churn/'), P1("Don't return a card")],
          expect: [zone('P1', 'graveyard', ['Scenario Bear', 'Corpse Churn'])],
        }),
      ).toEqual([]);
    });

    it('peer-past-the-veil — Peer Past the Veil counts the cards it just discarded', () => {
      expect(
        play('Peer Past the Veil', {
          seats: {
            P1: {
              hand: ['Peer Past the Veil', 'Scenario Bear', 'Forest'],
              battlefield: ['Mountain', 'Mountain', 'Forest', 'Forest'],
              libraryTop: ['Island', 'Swamp', 'Plains'],
            },
          },
          script: [P1('/^Cast Peer Past the Veil/'), P1('Discard Scenario Bear')],
          // A creature and a land are in the graveyard; the spell itself is still on the stack.
          expect: [zone('P1', 'hand', ['Island', 'Swamp'], ['Plains', 'Forest'])],
        }),
      ).toEqual([]);
    });
  });
});
