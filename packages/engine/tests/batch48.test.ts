/**
 * Batch 48 readings:
 * - Abilities that function in the graveyard (CR 113.6k): "At the beginning of your upkeep, you
 *   may return this card from your graveyard to your hand" (Squee, Goblin Nabob) and the same on
 *   step, cast, draw, crime, attack, enters and dies events; "if this card is in your graveyard"
 *   (Genesis) and "while this card is in your graveyard" (Boneyard Scourge).
 * - Graveyard activations with costs besides mana (Cauldron Familiar, Grafted Butcher).
 * - "You may cast this card from your graveyard as long as … / if …" (Gravecrawler).
 * - "Whenever you attack with three or more creatures" (Phoenix Chick, Tide Skimmer), and "tapped
 *   and attacking".
 * - Returning attached to a creature (Sword of the Meek, Smoke Shroud, Gryff's Boon).
 * - "Activate only during your turn [and only if …]" / "during your upkeep" (M.O.D.O.K.).
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch48-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Gravecrawler'),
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
  creature('Scenario Drake', 'Dragon', '3'),
  creature('Scenario Ninja', 'Ninja'),
  spell('Scenario Wrath', 'Sorcery', 'Destroy all creatures.'),
  spell('Scenario Murder', 'Instant', 'Destroy target creature.'),
  spell('Scenario Insight', 'Sorcery', 'Target player draws two cards.'),
  spell('Scenario Bolt', 'Instant', 'Scenario Bolt deals 3 damage to any target.'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Glimpse', 'Sorcery', 'Scry 1.'),
  spell('Scenario Purge', 'Instant', 'Exile target card from a graveyard.'),
  spell('Scenario Demystify', 'Instant', 'Destroy target enchantment.'),
  creature('Scenario Hawk', 'Bird', '1', 'Flying'),
  {
    name: 'Scenario Shroud',
    typeLine: 'Enchantment — Aura',
    manaCost: '{1}{U}',
    oracleText: pinned('Smoke Shroud').oracleText,
  },
  { name: 'Scenario Banner', typeLine: 'Enchantment', manaCost: '{1}' },
  spell('Scenario Echo', 'Sorcery', 'Draw a card.\nFlashback {1}'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);
const COMBAT = { throughCombat: true, toPostcombatMain: true };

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
    'batch48.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}
const inZone = (zone: string, card: string) => ({ zone: { player: 'P1', zone, has: [card] } });

describe('batch 48', () => {
  it('batch48-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('squee-graveyard-refusals — Squee, Goblin Nabob: a graveyard ability the scans cannot honor stays unread', () => {
    const body = 'return this card from your graveyard to your hand.';
    expect(probe(`At the beginning of your upkeep, ${body}`).modeled).toBe(true);
    // A per-turn limit is kept on permanents only.
    expect(
      probe(`Whenever you draw a card, ${body} This ability triggers only once each turn.`).modeled,
    ).toBe(false);
    // A card's own dying is seen from the battlefield, where this ability does not function.
    expect(probe(`When this creature dies, ${body}`).modeled).toBe(false);
    // "It" on an ability that functions on the battlefield is not the graveyard card.
    expect(probe('At the beginning of your upkeep, return it to your hand.').modeled).toBe(false);
  });

  it('forsaken-miner-crime — Forsaken Miner: committing a crime from the graveyard offers {B}', () => {
    expect(
      play('Forsaken Miner', {
        seats: {
          P1: {
            graveyard: ['Forsaken Miner'],
            hand: ['Scenario Bolt'],
            battlefield: lands('Swamp', 2),
          },
        },
        script: [P1('/^Cast Scenario Bolt/', ['P2']), P1('Pay {B}')],
        expect: [inZone('battlefield', 'Forsaken Miner')],
      }),
    ).toEqual([]);
  });

  it('dogged-detective-second-draw — Dogged Detective: an opponent drawing their second card returns it', () => {
    const scenario = (target: string) => ({
      seats: {
        P1: {
          graveyard: ['Dogged Detective'],
          hand: ['Scenario Insight'],
          battlefield: ['Island'],
        },
      },
      script: [P1('/^Cast Scenario Insight/', [target]), P1('Yes')],
      expect: [inZone('hand', 'Dogged Detective')],
    });
    expect(play('Dogged Detective', scenario('P2'))).toEqual([]);
    expect(() => play('Dogged Detective', scenario('P1'))).toThrow(/unused step/);
  });

  it('old-one-eye-needs-two-cards — Old One Eye: discards exactly two cards, or nothing', () => {
    const scenario = (hand: string[], steps: unknown[], zone: string) => ({
      turn: { player: 'P4' },
      seats: { P1: { graveyard: ['Old One Eye'], hand } },
      script: steps,
      expect: [inZone(zone, 'Old One Eye')],
      continue: { throughPrecombatMains: 1 },
    });
    const three = ['Scenario Bear', 'Scenario Ninja', 'Scenario Drake'];
    expect(
      play(
        'Old One Eye',
        scenario(three, [P1('Yes'), P1('/Scenario Bear/'), P1('/Scenario Ninja/')], 'hand'),
      ),
    ).toEqual([]);
    // The card drawn for the turn is the only one in hand: one card can't be two, so nothing is
    // discarded and Old One Eye stays.
    expect(play('Old One Eye', scenario([], [P1('Yes')], 'graveyard'))).toEqual([]);
  });

  it('genesis-left-graveyard — Genesis: exiled in response, its trigger does nothing', () => {
    const scenario = (steps: unknown[], zone: string) => ({
      turn: { player: 'P4' },
      seats: {
        P1: {
          graveyard: ['Genesis', 'Scenario Bear'],
          hand: ['Scenario Purge'],
          battlefield: lands('Forest', 4),
        },
      },
      script: [P1('Targets for Genesis', ['Scenario Bear']), ...steps],
      expect: [inZone(zone, 'Scenario Bear')],
      continue: { throughUpkeeps: 1 },
    });
    expect(play('Genesis', scenario([P1('Pay {2}{G}')], 'hand'))).toEqual([]);
    const purge = P1('/^Cast Scenario Purge/', ['Genesis']);
    expect(play('Genesis', scenario([purge], 'graveyard'))).toEqual([]);
    expect(() => play('Genesis', scenario([purge, P1('Pay {2}{G}')], 'graveyard'))).toThrow(
      /unused step/,
    );
  });

  it('boneyard-scourge-simultaneous — Boneyard Scourge: only a Dragon that dies while it is already in the graveyard', () => {
    expect(
      play('Boneyard Scourge', {
        seats: {
          P1: {
            graveyard: ['Boneyard Scourge'],
            hand: ['Scenario Murder'],
            battlefield: ['Scenario Drake', ...lands('Swamp', 3)],
          },
        },
        script: [P1('/^Cast Scenario Murder/', ['Scenario Drake']), P1('Pay {1}{B}')],
        expect: [inZone('battlefield', 'Boneyard Scourge')],
      }),
    ).toEqual([]);
    // Dying together, it was on the battlefield as the other Dragon died (CR 603.10a).
    const together = (steps: unknown[]) => ({
      seats: {
        P1: {
          hand: ['Scenario Wrath'],
          battlefield: ['Boneyard Scourge', 'Scenario Drake', ...lands('Swamp', 3)],
        },
      },
      script: [P1('/^Cast Scenario Wrath/'), ...steps],
      expect: [inZone('graveyard', 'Boneyard Scourge')],
    });
    expect(play('Boneyard Scourge', together([]))).toEqual([]);
    expect(() => play('Boneyard Scourge', together([P1('Pay {1}{B}')]))).toThrow(/unused step/);
  });

  it('skyfire-phoenix-commander-cast — Skyfire Phoenix: casting your commander returns it, another spell does not', () => {
    const scenario = (cast: string, zone: string) => ({
      commanders: { P1: ['Scenario Bear'] },
      seats: {
        P1: {
          graveyard: ['Skyfire Phoenix'],
          hand: ['Scenario Ninja'],
          battlefield: ['Mountain'],
        },
      },
      script: [P1(`/^Cast ${cast}/`)],
      expect: [inZone(zone, 'Skyfire Phoenix'), inZone('battlefield', cast)],
    });
    expect(play('Skyfire Phoenix', scenario('Scenario Bear', 'battlefield'))).toEqual([]);
    expect(play('Skyfire Phoenix', scenario('Scenario Ninja', 'graveyard'))).toEqual([]);
  });

  it('poxwalkers-not-from-hand — Poxwalkers: a flashback cast returns it tapped, a hand cast does not', () => {
    const scenario = (zone: string, result: string, extra: unknown[]) => ({
      seats: {
        P1: {
          graveyard: ['Poxwalkers', ...(zone === 'graveyard' ? ['Scenario Echo'] : [])],
          hand: zone === 'hand' ? ['Scenario Echo'] : [],
          battlefield: ['Swamp'],
        },
      },
      script: [P1('/^Cast Scenario Echo/')],
      expect: [inZone(result, 'Poxwalkers'), ...extra],
    });
    expect(
      play(
        'Poxwalkers',
        scenario('graveyard', 'battlefield', [{ tapped: { card: 'Poxwalkers', equals: true } }]),
      ),
    ).toEqual([]);
    expect(play('Poxwalkers', scenario('hand', 'graveyard', []))).toEqual([]);
  });

  it('smoke-shroud-host-gone — Smoke Shroud (as Sword of the Meek): returns attached to the Ninja, or stays if that Ninja is gone', () => {
    const scenario = (steps: unknown[], expected: unknown[]) => ({
      seats: {
        P1: {
          graveyard: ['Scenario Shroud'],
          hand: ['Scenario Ninja', 'Scenario Murder'],
          battlefield: lands('Island', 2),
        },
      },
      script: [P1('/^Cast Scenario Ninja/'), ...steps],
      expect: expected,
    });
    expect(
      play(
        // Its fixture name has two Oracle objects, so a support card carries its text.
        'Sword of the Meek',
        scenario(
          [P1('Yes')],
          [{ stats: { card: 'Scenario Ninja', power: 3, toughness: 3, player: 'P1' } }],
        ),
      ),
    ).toEqual([]);
    expect(
      play(
        'Sword of the Meek',
        scenario(
          [P1('/^Cast Scenario Murder/', ['Scenario Ninja']), P1('Yes')],
          [inZone('graveyard', 'Scenario Shroud')],
        ),
      ),
    ).toEqual([]);
  });

  it("gryffs-boon-attached-to-target — Gryff's Boon: returns attached to the targeted creature", () => {
    expect(
      play("Gryff's Boon", {
        seats: {
          P1: {
            graveyard: ["Gryff's Boon"],
            battlefield: ['Scenario Bear', 'Scenario Ninja', ...lands('Plains', 4)],
          },
        },
        script: [P1("/^Gryff's Boon \\(graveyard\\)/", ['Scenario Ninja'])],
        expect: [
          { stats: { card: 'Scenario Ninja', power: 3, toughness: 2, player: 'P1' } },
          { stats: { card: 'Scenario Bear', power: 2, toughness: 2, player: 'P1' } },
        ],
      }),
    ).toEqual([]);
  });

  it('cauldron-familiar-needs-food — Cauldron Familiar: not offered without a Food', () => {
    expect(() =>
      play('Cauldron Familiar', {
        seats: { P1: { graveyard: ['Cauldron Familiar'], battlefield: ['Scenario Bear'] } },
        script: [P1('/^Cauldron Familiar \\(graveyard\\)/')],
        expect: [inZone('battlefield', 'Cauldron Familiar')],
      }),
    ).toThrow(/unused step|matches 0/);
  });

  it('grafted-butcher-sacrifice-cost — Grafted Butcher (as Cauldron Familiar): the mana and the sacrifice are paid together', () => {
    expect(
      play('Grafted Butcher', {
        seats: {
          P1: {
            graveyard: ['Grafted Butcher'],
            battlefield: ['Scenario Bear', 'Scenario Ninja', ...lands('Swamp', 4)],
          },
        },
        script: [P1('/^Grafted Butcher \\(graveyard\\)/'), P1('/Scenario Bear/')],
        expect: [
          inZone('graveyard', 'Scenario Bear'),
          inZone('battlefield', 'Grafted Butcher'),
          inZone('battlefield', 'Scenario Ninja'),
        ],
      }),
    ).toEqual([]);
  });

  it('gravecrawler-condition — Gravecrawler, Oathsworn Vampire and Ebondeath, Dracolich: castable from the graveyard only while the condition holds', () => {
    const cast = (card: string, land: string, count: number, setup: string[], board: string[]) => ({
      seats: {
        P1: {
          graveyard: [card],
          hand: setup,
          battlefield: [...board, ...lands(land, count)],
        },
      },
      script: [
        ...setup.map((name) =>
          name === 'Scenario Murder'
            ? P1(`/^Cast ${name}/`, ['Scenario Bear'])
            : P1(`/^Cast ${name}/`),
        ),
        P1(`/^Cast ${card}/`),
      ],
      expect: [inZone('battlefield', card)],
    });
    expect(() => play('Gravecrawler', cast('Gravecrawler', 'Swamp', 1, [], []))).toThrow();
    const vampire = 'Oathsworn Vampire';
    expect(play(vampire, cast(vampire, 'Swamp', 3, ['Scenario Salve'], []))).toEqual([]);
    expect(() => play(vampire, cast(vampire, 'Swamp', 3, [], []))).toThrow();
    const dracolich = 'Ebondeath, Dracolich';
    const bear = ['Scenario Bear'];
    expect(play(dracolich, cast(dracolich, 'Swamp', 5, ['Scenario Murder'], bear))).toEqual([]);
    expect(() => play(dracolich, cast(dracolich, 'Swamp', 5, [], bear))).toThrow();
  });

  it('scourge-of-nel-toth-alternative-cost — Scourge of Nel Toth: {B}{B} and two creatures', () => {
    expect(
      play('Scourge of Nel Toth', {
        seats: {
          P1: {
            graveyard: ['Scourge of Nel Toth'],
            battlefield: ['Scenario Bear', 'Scenario Ninja', ...lands('Swamp', 2)],
          },
        },
        script: [P1('/^Cast Scourge of Nel Toth/')],
        expect: [
          inZone('battlefield', 'Scourge of Nel Toth'),
          inZone('graveyard', 'Scenario Bear'),
          inZone('graveyard', 'Scenario Ninja'),
        ],
      }),
    ).toEqual([]);
  });

  it('gutterbones-your-turn — Gutterbones and M.O.D.O.K.: "activate only during your turn"', () => {
    const gutterbones = (setup: string[]) => ({
      seats: {
        P1: { graveyard: ['Gutterbones'], hand: setup, battlefield: lands('Swamp', 3) },
      },
      script: [
        ...setup.map((name) => P1(`/^Cast ${name}/`, ['P2'])),
        P1('/^Gutterbones \\(graveyard\\)/'),
      ],
      expect: [inZone('hand', 'Gutterbones')],
    });
    expect(play('Gutterbones', gutterbones(['Scenario Bolt']))).toEqual([]);
    expect(() => play('Gutterbones', gutterbones([]))).toThrow();
    expect(interpretCard(pinned('M.O.D.O.K.')).activatedAbilities[0]?.timing).toBe('yourTurn');
    expect(() =>
      play('M.O.D.O.K.', {
        turn: { player: 'P2' },
        seats: { P1: { battlefield: ['M.O.D.O.K.'] } },
        script: [P1('/^M\\.O\\.D\\.O\\.K\\.: /')],
        expect: [{ life: { player: 'P1', equals: 37 } }],
      }),
    ).toThrow();
  });

  it('eternal-dragon-upkeep-only — Eternal Dragon: only during your upkeep', () => {
    const scenario = (extra: Record<string, unknown>) => ({
      seats: { P1: { graveyard: ['Eternal Dragon'], battlefield: lands('Plains', 5) } },
      script: [P1('/^Eternal Dragon \\(graveyard\\)/')],
      expect: [inZone('hand', 'Eternal Dragon')],
      ...extra,
    });
    expect(
      play('Eternal Dragon', scenario({ turn: { player: 'P4' }, continue: { throughUpkeeps: 1 } })),
    ).toEqual([]);
    expect(() => play('Eternal Dragon', scenario({}))).toThrow();
  });

  it('kami-of-transience-enchantment — Kami of Transience: only if an enchantment went to your graveyard from the battlefield', () => {
    const scenario = (steps: unknown[], zone: string) => ({
      seats: {
        P1: {
          graveyard: ['Kami of Transience'],
          hand: ['Scenario Demystify'],
          battlefield: ['Scenario Banner', 'Plains'],
        },
      },
      script: steps,
      expect: [inZone(zone, 'Kami of Transience')],
      continue: { ...COMBAT, toEndStep: true },
    });
    const destroy = P1('/^Cast Scenario Demystify/', ['Scenario Banner']);
    expect(play('Kami of Transience', scenario([destroy, P1('Yes')], 'hand'))).toEqual([]);
    expect(play('Kami of Transience', scenario([], 'graveyard'))).toEqual([]);
  });

  it("councils-deliberation-exile-draw — Council's Deliberation: exiled from the graveyard to draw", () => {
    const scenario = (land: string) => ({
      seats: {
        P1: {
          graveyard: ["Council's Deliberation"],
          hand: ['Scenario Glimpse'],
          battlefield: [land],
          libraryTop: ['Scenario Bear', 'Scenario Ninja'],
        },
      },
      script: [P1('/^Cast Scenario Glimpse/'), P1('Keep Scenario Bear on top'), P1('Yes')],
      expect: [inZone('exile', "Council's Deliberation"), inZone('hand', 'Scenario Bear')],
    });
    expect(play("Council's Deliberation", scenario('Island'))).toEqual([]);
    expect(() => play("Council's Deliberation", scenario('Swamp'))).toThrow(/unused step/);
  });

  it('tide-skimmer-counts-flyers — Tide Skimmer (as Phoenix Chick): counts only attackers with flying', () => {
    const scenario = (board: string[], hand: number) => ({
      seats: { P1: { battlefield: board, libraryTop: ['Scenario Ninja'] } },
      script: [P1('Declare attackers', ['P2', 'P2'])],
      expect: [
        {
          zone: {
            player: 'P1',
            zone: 'hand',
            [hand === 1 ? 'has' : 'lacks']: ['Scenario Ninja'],
          },
        },
      ],
      continue: COMBAT,
    });
    expect(play('Tide Skimmer', scenario(['Tide Skimmer', 'Scenario Hawk'], 1))).toEqual([]);
    expect(play('Tide Skimmer', scenario(['Tide Skimmer', 'Scenario Bear'], 0))).toEqual([]);
  });
});
