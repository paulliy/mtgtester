/**
 * Batch 75: cards cast or played from libraries, graveyards, hands and exile. The scenario files
 * play each card's main line; these are the cases next to it.
 */
import { describe, expect, it } from 'vitest';
import type { EnginePlayerState } from '../src/state/types';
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
  spell('Scenario Peek', 'Instant', 'Scry 1.'),
  spell('Scenario Emptying', 'Sorcery', 'Mill thirteen cards. Mill thirteen cards.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rummage', 'Sorcery', 'Discard a card, then draw a card.'),
  spell('Scenario Boon', 'Sorcery', 'You gain 2 life.', '{2}'),
  creature('Scenario Bear', 'Bear'),
  creature('Scenario Elf', 'Elf', '1'),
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
    'batch75.test.ts',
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

const CAST_IT = '/^Cast .* without paying its mana cost$/';
const turn = (player: string) => ({ turn: { player } });

describe('batch 75', () => {
  describe('the top card of a library', () => {
    it('rashmi-not-lesser — a card that is not cheaper goes to hand', () => {
      expect(
        play('Rashmi, Eternities Crafter', {
          seats: {
            P1: {
              hand: ['Scenario Salve'],
              battlefield: ['Rashmi, Eternities Crafter', 'Forest'],
              libraryTop: ['Scenario Bear'],
            },
          },
          script: [cast('Scenario Salve')],
          expect: [life('P1', 43), zone('P1', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('rashmi-second-spell — only the first spell each turn', () => {
      expect(
        play('Rashmi, Eternities Crafter', {
          seats: {
            P1: {
              hand: ['Scenario Salve', 'Scenario Boon'],
              battlefield: ['Rashmi, Eternities Crafter', ...lands('Forest', 3)],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [cast('Scenario Salve'), cast('Scenario Boon')],
          expect: [life('P1', 45), zone('P1', 'hand', ['Island'], ['Plains'])],
        }),
      ).toEqual([]);
    });
    it('counterbalance-different — another mana value counters nothing', () => {
      expect(
        play('Counterbalance', {
          ...turn('P2'),
          seats: {
            P1: { battlefield: ['Counterbalance'], libraryTop: ['Scenario Boon'] },
            P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'] },
          },
          script: [P2('/^Cast Scenario Salve/'), P1('/^Yes|^Reveal|^Use/')],
          expect: [life('P2', 43), zone('P1', 'library', ['Scenario Boon'])],
        }),
      ).toEqual([]);
    });
    it('descendants-path-other-type — a creature sharing no type goes to the bottom', () => {
      expect(
        play("Descendants' Path", {
          turn: { player: 'P4' },
          continue: { throughPrecombatMains: 1 },
          seats: {
            P1: {
              battlefield: ["Descendants' Path", 'Scenario Bear'],
              libraryTop: ['Scenario Elf', 'Island'],
            },
          },
          script: [],
          expect: [
            zone('P1', 'library', ['Scenario Elf']),
            zone('P1', 'hand', ['Island'], ['Scenario Elf']),
          ],
        }),
      ).toEqual([]);
    });
    it('yennett-even — an even mana value is not cast, and you draw it', () => {
      expect(
        play('Yennett, Cryptic Sovereign', {
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['Yennett, Cryptic Sovereign'], libraryTop: ['Scenario Boon'] },
          },
          script: [P1('Declare attackers', ['P2'])],
          expect: [life('P1', 40), zone('P1', 'hand', ['Scenario Boon'])],
        }),
      ).toEqual([]);
    });
    it('yennett-empty-library — with no card to cast you still draw, and lose the game', () => {
      play('Yennett, Cryptic Sovereign', {
        continue: { throughCombat: true },
        seats: {
          P1: {
            hand: ['Scenario Emptying'],
            battlefield: ['Yennett, Cryptic Sovereign', 'Island'],
          },
        },
        script: [P1('/^Cast Scenario Emptying/'), P1('Declare attackers', ['P2'])],
        expect: [life('P1', 40)],
      });
      expect(lastRun!.engine.getState().players[0]!.hasLost).toBe(true);
    });
    it('yennett-odd — an odd mana value is cast', () => {
      expect(
        play('Yennett, Cryptic Sovereign', {
          continue: { throughCombat: true },
          seats: {
            P1: {
              battlefield: ['Yennett, Cryptic Sovereign'],
              libraryTop: ['Scenario Salve', 'Island'],
            },
          },
          script: [P1('Declare attackers', ['P2']), P1(CAST_IT)],
          expect: [life('P1', 43), zone('P1', 'library', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('planetarium-land — the player sees a land it can’t cast', () => {
      expect(
        play('Planetarium of Wan Shi Tong', {
          seats: {
            P1: {
              hand: ['Scenario Peek'],
              battlefield: ['Planetarium of Wan Shi Tong', 'Island'],
              libraryTop: ['Scenario Salve', 'Swamp'],
            },
          },
          script: [cast('Scenario Peek'), P1('/bottom/i')],
          expect: [zone('P1', 'library', ['Scenario Salve', 'Swamp'])],
        }),
      ).toEqual([]);
      const state = lastRun!.engine.getState();
      const player = state.players[0]! as EnginePlayerState;
      expect(player.knownLibraryTops).toEqual([{ owner: 'P1', objectId: player.library[0]!.id }]);
      expect(player.library[0]!.name).toBe('Swamp');
    });
    it('planetarium-once — a scry and then a surveil use it once a turn', () => {
      expect(
        play('Planetarium of Wan Shi Tong', {
          seats: {
            P1: {
              hand: ['Scenario Peek', 'Scenario Peek'],
              battlefield: ['Planetarium of Wan Shi Tong', ...lands('Island', 2)],
              libraryTop: ['Scenario Salve', 'Scenario Boon'],
            },
          },
          script: [
            cast('Scenario Peek'),
            P1('/top/i'),
            P1(CAST_IT),
            cast('Scenario Peek'),
            P1('/top/i'),
          ],
          expect: [life('P1', 43), zone('P1', 'library', ['Scenario Boon'])],
        }),
      ).toEqual([]);
    });
  });

  describe('exiling until a card is found', () => {
    it('solstice-revelations-few — too few Mountains puts the card into hand', () => {
      expect(
        play('Solstice Revelations', {
          seats: {
            P1: {
              hand: ['Solstice Revelations'],
              battlefield: ['Mountain', ...lands('Island', 2)],
              libraryTop: ['Plains', 'Scenario Salve'],
            },
          },
          script: [cast('Solstice Revelations')],
          expect: [
            life('P1', 40),
            zone('P1', 'hand', ['Scenario Salve']),
            zone('P1', 'exile', ['Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('cruelclaw-empty-hand — no card to discard, so no cast', () => {
      expect(
        play('The Infamous Cruelclaw', {
          continue: { throughCombat: true },
          seats: {
            P1: { battlefield: ['The Infamous Cruelclaw'], libraryTop: ['Scenario Salve'] },
          },
          script: [P1('Declare attackers', ['P2'])],
          expect: [life('P1', 40), zone('P1', 'exile', ['Scenario Salve'])],
        }),
      ).toEqual([]);
    });
    it('amped-raptor-energy — it pays the mana value, and not more than it has', () => {
      for (const [name, total, left] of [
        ['Scenario Boon', 42, 0],
        ['Scenario Salve', 43, 1],
      ] as const) {
        expect(
          play('Amped Raptor', {
            seats: {
              P1: {
                hand: ['Amped Raptor'],
                battlefield: lands('Mountain', 2),
                libraryTop: [name],
              },
            },
            script: [cast('Amped Raptor'), P1(`/^Cast ${name} by paying/`)],
            expect: [life('P1', total)],
          }),
        ).toEqual([]);
        expect(lastRun!.engine.getState().players[0]!.energy).toBe(left);
      }
    });
  });

  describe('cards in graveyards', () => {
    it('reenact-the-crime — only a card put there this turn, and the original stays exiled', () => {
      expect(
        play('Reenact the Crime', {
          seats: {
            P1: {
              hand: ['Reenact the Crime', 'Scenario Salve'],
              battlefield: lands('Island', 5),
              graveyard: ['Scenario Boon'],
            },
          },
          script: [
            cast('Scenario Salve'),
            cast('Reenact the Crime', 'Scenario Salve'),
            P1('/^Cast the copy/'),
          ],
          expect: [
            life('P1', 46),
            zone('P1', 'exile', ['Scenario Salve']),
            zone('P1', 'graveyard', ['Scenario Boon', 'Reenact the Crime']),
          ],
        }),
      ).toEqual([]);
    });
    it('retrieve-prey — cast the creature card from exile', () => {
      const name = 'Tlincalli Hunter // Retrieve Prey';
      expect(
        play(name, {
          seats: {
            P1: { hand: [name], battlefield: lands('Forest', 6), graveyard: ['Scenario Bear'] },
          },
          script: [P1('/Retrieve Prey/', ['Scenario Bear']), cast('Scenario Bear')],
          expect: [zone('P1', 'battlefield', ['Scenario Bear']), zone('P1', 'exile', [name])],
        }),
      ).toEqual([]);
    });
  });

  describe('cards you may play from exile', () => {
    it('seek-the-beast — both exiled cards, a land among them', () => {
      const name = 'Questing Druid // Seek the Beast';
      expect(
        play(name, {
          seats: {
            P1: {
              hand: [name],
              battlefield: lands('Mountain', 3),
              libraryTop: ['Scenario Salve', 'Island'],
            },
          },
          script: [P1('/Seek the Beast/'), P1('/^Play Island/'), cast('Scenario Salve')],
          expect: [life('P1', 43), zone('P1', 'battlefield', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('hostage-taker-leaves — the card returns, and can no longer be cast', () => {
      expect(
        play('Hostage Taker', {
          seats: {
            P1: {
              hand: ['Hostage Taker', 'Scenario Doom'],
              battlefield: [...lands('Swamp', 3), ...lands('Island', 3)],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            cast('Hostage Taker'),
            P1('Pass priority'),
            P1('Pass priority'),
            cast('Scenario Doom', 'Hostage Taker'),
          ],
          expect: [zone('P2', 'battlefield', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('ramirez-depietro-pillager-booty — cast the exiled card', () => {
      expect(
        play('Ramirez DePietro, Pillager', {
          continue: { throughCombat: true, toPostcombatMain: true },
          seats: {
            P1: { battlefield: ['Ramirez DePietro, Pillager', 'Swamp'] },
            P2: { libraryTop: ['Scenario Salve'] },
          },
          script: [P1('Declare attackers', ['P2']), cast('Scenario Salve')],
          expect: [life('P1', 43), zone('P2', 'graveyard', ['Scenario Salve'])],
        }),
      ).toEqual([]);
    });
    it('blightwing-bandit-own-turn — your own turn exiles nothing', () => {
      expect(
        play('Blightwing Bandit', {
          seats: {
            P1: {
              hand: ['Scenario Study'],
              battlefield: ['Blightwing Bandit', 'Swamp'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Scenario Study')],
          expect: [zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
      expect(lastRun!.engine.getState().exile).toHaveLength(0);
    });
    it('containment-construct-decline — the card stays in the graveyard', () => {
      expect(
        play('Containment Construct', {
          seats: {
            P1: {
              hand: ['Scenario Rummage', 'Scenario Salve'],
              battlefield: ['Containment Construct', 'Swamp'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Scenario Rummage'), P1("/^(No|Don't|Decline)/")],
          expect: [zone('P1', 'graveyard', ['Scenario Salve', 'Scenario Rummage'])],
        }),
      ).toEqual([]);
    });
    it('haste-magic-expires — not after your next end step', () => {
      expect(
        play('Haste Magic', {
          continue: { throughPrecombatMains: 2 },
          seats: {
            P1: {
              hand: ['Haste Magic'],
              battlefield: ['Mountain', 'Mountain', 'Scenario Bear'],
              libraryTop: ['Scenario Mend'],
            },
          },
          script: [cast('Haste Magic', 'Scenario Bear')],
          expect: [zone('P1', 'exile', ['Scenario Mend']), life('P1', 40)],
        }),
      ).toEqual([]);
      const card = lastRun!.engine.getState().exile.find((one) => one.name === 'Scenario Mend');
      expect(
        (card as { playableUntilEotBy?: string } | undefined)?.playableUntilEotBy,
      ).toBeUndefined();
    });
    it('hugs-next-turn — still playable during your next turn', () => {
      expect(
        play('Hugs, Grisly Guardian', {
          continue: { throughPrecombatMains: 4 },
          seats: {
            P1: {
              hand: ['Hugs, Grisly Guardian'],
              battlefield: [...lands('Mountain', 3), ...lands('Forest', 2)],
              libraryTop: ['Scenario Salve', 'Island'],
            },
          },
          script: [P1('/^Cast Hugs.*X ?= ?1/'), cast('Scenario Salve')],
          expect: [life('P1', 43)],
        }),
      ).toEqual([]);
    });
  });
});
