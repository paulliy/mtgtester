/**
 * Batch 64 readings, mostly triggered abilities:
 * - events counted as one: cards discarded or milled together, permanents entering for a player.
 * - targets bounded by the event ("with lesser mana value", "mana value X or less").
 * - decayed, endure, "this turn" triggers, and creatures put onto the battlefield attacking.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { EngineState } from '../src/state/types';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { pinStore } from './scenario/pin-store';
import { runScenario, scenarioFailures } from './scenario/runner';

const probe = (oracleText: string) =>
  interpretCard({
    ...pinStore.get('Leveler')!,
    name: 'Probe',
    oracleId: 'probe',
    typeLine: 'Creature — Bear',
    types: ['Creature'],
    subtypes: ['Bear'],
    oracleText,
  } as never);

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
  { ...creature('Scenario Elf', 'Elf', '1'), manaCost: '{G}' },
  creature('Scenario Vampire', 'Vampire'),
  creature('Scenario Rogue', 'Rogue'),
  { ...creature('Scenario Hybrid', 'Beast'), manaCost: '{R}{G}' },
  creature('Scenario Seer', 'Wizard', '1', '{0}: Draw a card.'),
  { ...creature('Scenario Mammoth', 'Elephant', '4'), manaCost: '{3}{G}' },
  creature('Scenario Dredger', 'Zombie', '1', 'Dredge 5'),
  spell('Scenario Idol', 'Artifact', ''),
  spell(
    'Scenario Greeter',
    'Enchantment',
    'Whenever one or more creatures enter, you gain 1 life.',
  ),
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rally', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Theft', 'Sorcery', 'Gain control of target creature.'),
  spell(
    'Scenario Muse',
    'Enchantment',
    "Untap all permanents you control during each other player's untap step.",
  ),
  spell(
    'Scenario Frost',
    'Sorcery',
    "Tap target creature. It doesn't untap during its controller's next untap step.",
  ),
  spell('Scenario Crush', 'Instant', 'Destroy target permanent.'),
  { ...spell('Scenario Battle', 'Battle — Siege', '', '{2}'), defense: '3' },
  spell('Scenario Haste', 'Enchantment', 'Creatures you control have haste.'),
  spell('Scenario Purge', 'Sorcery', 'Discard two cards.'),
  spell('Scenario Grind', 'Sorcery', 'Mill three cards.'),
  { ...spell('Scenario Big Study', 'Instant', 'Draw a card.'), manaCost: '{2}' },
  spell('Scenario Altar', 'Artifact', 'Sacrifice a creature: You gain 1 life.'),
  spell('Scenario Feast', 'Instant', 'You gain 3 life.'),
  spell('Scenario Bolt', 'Instant', 'Scenario Bolt deals 3 damage to any target.'),
  { ...spell('Scenario Relic', 'Artifact', ''), manaCost: '{3}' },
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+0.\nEquip {1}'),
  { ...creature('Scenario Guard', 'Human Soldier'), manaCost: '{2}' },
  { ...creature('Scenario Dragon', 'Dragon', '6'), manaCost: '{6}' },
  { ...creature('Scenario Imp', 'Imp', '2', 'Flying'), manaCost: '{3}' },
  creature('Scenario Sprite', 'Faerie', '2', 'Flash'),
  { name: 'Scenario Grove', typeLine: 'Land', oracleText: '{T}: Add {G}.' },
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
    'batch64.test.ts',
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
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);
const PASS = P1('Pass priority');

const YES = P1('/^Yes/');
const attack = (...defenders: string[]) => P1('Declare attackers', defenders);
const graveyard = (player: string) =>
  lastRun!.engine
    .getState()
    .players.find((entry) => entry.id === player)!
    .graveyard.map((card) => card.name);
const COMBAT = { continue: { throughCombat: true } };
const END_STEP = { continue: { toEndStep: true } };

describe('batch 64', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      // "It" is the creature the first part put there, not the one that died.
      'Whenever a creature you control dies, put a creature card from your graveyard onto the battlefield and attach this Equipment to it.',
      // The bound is of something the event does not name.
      'At the beginning of your upkeep, return target creature card with lesser mana value from your graveyard to your hand.',
      // Nobody is enchanted.
      'Whenever a creature enchanted player discards enters, you gain 1 life.',
      // Sorted by an X the trigger does not define.
      'Whenever this creature attacks, it endures X.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  it('decayed — a printed decayed carries its trigger', () => {
    const definition = probe('Decayed');
    expect(definition.unmodeledReasons).toEqual([]);
    expect(definition.keywords).toContain('decayed');
    expect(definition.triggers).toHaveLength(1);
  });

  describe('cards moved together', () => {
    it('sidisi-no-creatures — Sidisi, Brood Tyrant makes nothing for lands', () => {
      expect(
        play('Sidisi, Brood Tyrant', {
          seats: {
            P1: {
              hand: ['Scenario Grind'],
              battlefield: ['Sidisi, Brood Tyrant', 'Swamp'],
              libraryTop: ['Island', 'Swamp', 'Forest'],
            },
          },
          script: [cast('Scenario Grind')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(0);
    });

    it('turntimber-sower-discard — Turntimber Sower makes one Plant for two lands discarded', () => {
      expect(
        play('Turntimber Sower', {
          seats: {
            P1: {
              hand: ['Scenario Purge', 'Island', 'Swamp'],
              battlefield: ['Turntimber Sower', 'Forest'],
            },
          },
          script: [cast('Scenario Purge'), P1('Discard Island')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Plant')).toBe(1);
    });

    it('cryptcaller-chariot — Cryptcaller Chariot makes as many tapped Zombies as cards discarded', () => {
      expect(
        play('Cryptcaller Chariot', {
          seats: {
            P1: {
              hand: ['Scenario Purge', 'Island', 'Swamp'],
              battlefield: ['Cryptcaller Chariot', 'Forest'],
            },
          },
          script: [cast('Scenario Purge'), P1('Discard Island')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(2);
    });
  });

  describe('decayed', () => {
    it('decayed-attacks — a decayed Zombie of Crowded Crypt is sacrificed after attacking', () => {
      expect(
        play('Crowded Crypt', {
          seats: {
            P1: {
              battlefield: [
                { card: 'Crowded Crypt', counters: { corpse: 1 } },
                'Scenario Haste',
                ...lands('Swamp', 6),
              ],
            },
          },
          script: [P1('/Create .*decayed/'), attack('P2')],
          continue: { throughCombat: true, toPostcombatMain: true },
          expect: [life('P2', 38)],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(0);
    });

    it('restless-dead-cannot-block — the Zombie of Curse of the Restless Dead cannot block', () => {
      expect(
        play('Curse of the Restless Dead', {
          seats: {
            P1: { hand: ['Curse of the Restless Dead'], battlefield: lands('Swamp', 3) },
            P2: { hand: ['Forest'], battlefield: ['Scenario Bear'] },
          },
          script: [
            cast('Curse of the Restless Dead', 'P2'),
            P2('/^Play Forest/'),
            { ...attack('P1'), player: 'P2' },
          ],
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          end: 'gameOver',
          expect: [life('P1', 38)],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(1);
    });

    it('jadar-has-one — Jadar, Ghoulcaller of Nephalia waits while a creature with decayed remains', () => {
      expect(
        play('Jadar, Ghoulcaller of Nephalia', {
          seats: { P1: { battlefield: ['Jadar, Ghoulcaller of Nephalia'] } },
          script: [],
          continue: { throughUpkeeps: 4, toEndStep: true },
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(1);
    });

    it('crowded-crypt — Crowded Crypt makes a Zombie for each corpse counter it had', () => {
      expect(
        play('Crowded Crypt', {
          seats: {
            P1: {
              battlefield: [
                { card: 'Crowded Crypt', counters: { corpse: 3 } },
                ...lands('Swamp', 6),
              ],
            },
          },
          script: [P1('/Create .*decayed/')],
          expect: [zone('P1', 'graveyard', ['Crowded Crypt'])],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(3);
    });

    it('ghoulish-procession-once — Ghoulish Procession sees one group a turn', () => {
      expect(
        play('Ghoulish Procession', {
          seats: {
            P1: {
              hand: ['Scenario Doom', 'Scenario Doom'],
              battlefield: ['Ghoulish Procession', 'Swamp', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [
            cast('Scenario Doom', 'Scenario Bear'),
            PASS,
            cast('Scenario Doom', 'Scenario Ogre'),
          ],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(1);
    });
  });

  describe('endure', () => {
    it('warden-no-counters — enduring 0 for Warden of the Grove does nothing', () => {
      expect(
        play('Warden of the Grove', {
          seats: {
            P1: { hand: ['Scenario Bear'], battlefield: ['Warden of the Grove', 'Forest'] },
          },
          script: [cast('Scenario Bear')],
          expect: [stats('Scenario Bear', 2, 2)],
        }),
      ).toEqual([]);
      expect(count('Spirit')).toBe(0);
    });

    it('sinkhole-surveyor — Sinkhole Surveyor grows itself', () => {
      expect(
        play('Sinkhole Surveyor', {
          seats: { P1: { battlefield: ['Sinkhole Surveyor'] } },
          script: [attack('P2'), P1('/counter/')],
          ...COMBAT,
          expect: [life('P1', 39)],
        }),
      ).toEqual([]);
      expect(count('Spirit')).toBe(0);
    });

    it('anafenza-dies-too — Anafenza, Unyielding Lineage endures by itself, not the creature that died', () => {
      expect(
        play('Anafenza, Unyielding Lineage', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Anafenza, Unyielding Lineage', 'Scenario Bear', 'Plains'],
            },
          },
          script: [cast('Scenario Doom', 'Scenario Bear'), P1('/counter/')],
          expect: [stats('Anafenza, Unyielding Lineage', 4, 4)],
        }),
      ).toEqual([]);
    });
  });

  describe('targets bounded by the event', () => {
    it('spellstutter-too-big — Spellstutter Sprite cannot target a spell above its count', () => {
      expect(
        play('Spellstutter Sprite', {
          seats: {
            P1: { hand: ['Spellstutter Sprite'], battlefield: lands('Island', 2) },
            P2: {
              hand: ['Scenario Big Study'],
              battlefield: lands('Island', 2),
              libraryTop: ['Swamp'],
            },
          },
          script: [P2('/^Cast Scenario Big Study/'), cast('Spellstutter Sprite')],
          expect: [zone('P2', 'hand', ['Swamp'])],
        }),
      ).toEqual([]);
    });

    it('spellstutter-shrinks — the count is taken again as Spellstutter Sprite’s ability resolves', () => {
      expect(
        play('Spellstutter Sprite', {
          seats: {
            P1: {
              hand: ['Spellstutter Sprite'],
              battlefield: ['Scenario Sprite', ...lands('Island', 2)],
            },
            P2: {
              hand: ['Scenario Big Study', 'Scenario Doom'],
              battlefield: lands('Island', 3),
              libraryTop: ['Swamp'],
            },
          },
          script: [
            P2('/^Cast Scenario Big Study/'),
            cast('Spellstutter Sprite'),
            P2('Pass priority'),
            P2('/^Cast Scenario Doom/', ['Scenario Sprite']),
          ],
          expect: [zone('P2', 'hand', ['Swamp'])],
        }),
      ).toEqual([]);
    });

    it('hammerhead-tyrant — Hammerhead Tyrant returns a permanent up to the spell’s mana value', () => {
      expect(
        play('Hammerhead Tyrant', {
          seats: {
            P1: { hand: ['Scenario Feast'], battlefield: ['Hammerhead Tyrant', 'Island'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Relic'] },
          },
          script: [cast('Scenario Feast'), P1('/Target Scenario Bear/')],
          expect: [
            zone('P2', 'hand', ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Relic']),
          ],
        }),
      ).toEqual([]);
    });

    it('riveteers-ascendancy — Riveteers Ascendancy returns only a creature card of lesser mana value', () => {
      expect(
        play('Riveteers Ascendancy', {
          seats: {
            P1: {
              battlefield: ['Riveteers Ascendancy', 'Scenario Altar', 'Scenario Guard'],
              graveyard: ['Scenario Bear', 'Scenario Mammoth'],
            },
          },
          script: [P1('/Scenario Altar/'), YES],
          expect: [
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: true } },
            zone('P1', 'graveyard', ['Scenario Guard', 'Scenario Mammoth']),
          ],
        }),
      ).toEqual([]);
    });

    it('jackdaw-savior — Jackdaw Savior returns another creature card of lesser mana value', () => {
      expect(
        play('Jackdaw Savior', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Jackdaw Savior', 'Scenario Imp', 'Plains'],
              graveyard: ['Scenario Bear', 'Scenario Mammoth'],
            },
          },
          script: [cast('Scenario Doom', 'Scenario Imp')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Imp', 'Scenario Mammoth']),
          ],
        }),
      ).toEqual([]);
    });

    it('colfenor — Colfenor, the Last Yew returns a card of lesser toughness', () => {
      expect(
        play('Colfenor, the Last Yew', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Colfenor, the Last Yew', 'Scenario Ogre', 'Plains'],
              graveyard: ['Scenario Bear', 'Scenario Giant'],
            },
          },
          script: [cast('Scenario Doom', 'Scenario Ogre'), P1('/Target Scenario Bear/')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Ogre', 'Scenario Giant']),
          ],
        }),
      ).toEqual([]);
    });

    it('moseo — Moseo, Vein’s New Dean returns up to the life gained this turn', () => {
      expect(
        play("Moseo, Vein's New Dean", {
          seats: {
            P1: {
              hand: ['Scenario Feast'],
              battlefield: ["Moseo, Vein's New Dean", 'Swamp'],
              graveyard: ['Scenario Imp', 'Scenario Mammoth'],
            },
          },
          script: [cast('Scenario Feast'), P1('/Target Scenario Imp/')],
          ...END_STEP,
          expect: [
            zone('P1', 'battlefield', ['Scenario Imp']),
            zone('P1', 'graveyard', ['Scenario Mammoth']),
          ],
        }),
      ).toEqual([]);
    });

    it('celestine-no-life — Celestine, the Living Saint finds nothing without life gained', () => {
      expect(
        play('Celestine, the Living Saint', {
          seats: {
            P1: { battlefield: ['Celestine, the Living Saint'], graveyard: ['Scenario Bear'] },
          },
          script: [],
          ...END_STEP,
          expect: [zone('P1', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('clement — Clement, the Worrywort returns a creature of lesser mana value', () => {
      expect(
        play('Clement, the Worrywort', {
          seats: {
            P1: {
              hand: ['Scenario Guard'],
              battlefield: ['Clement, the Worrywort', 'Scenario Bear', 'Forest', 'Forest'],
            },
          },
          script: [cast('Scenario Guard'), P1('/Target Scenario Bear/')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'battlefield', ['Clement, the Worrywort', 'Scenario Guard']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('triggers for one turn', () => {
    it('glimpse-of-nature-ends — Glimpse of Nature is over after the turn', () => {
      for (const later of [false, true]) {
        expect(
          play('Glimpse of Nature', {
            seats: { P1: { hand: ['Glimpse of Nature'], battlefield: ['Forest'] } },
            script: [cast('Glimpse of Nature')],
            ...(later ? { continue: { throughPrecombatMains: 1 }, end: { turn: 5 } } : {}),
            expect: [],
          }),
        ).toEqual([]);
        const state = lastRun!.engine.getState() as unknown as EngineState;
        expect(state.players[0]!.emblems).toHaveLength(later ? 0 : 1);
      }
    });

    it('theoretical-duplication — Theoretical Duplication copies an opponent’s creature that enters', () => {
      expect(
        play('Theoretical Duplication', {
          seats: {
            P1: { hand: ['Theoretical Duplication'], battlefield: lands('Island', 3) },
            P2: { hand: ['Scenario Sprite'], battlefield: ['Forest'] },
          },
          script: [
            cast('Theoretical Duplication'),
            P2('Pass priority'),
            P2('/^Cast Scenario Sprite/'),
          ],
          expect: [],
        }),
      ).toEqual([]);
      expect([count('Scenario Sprite'), count('Scenario Sprite', 'P2')]).toEqual([1, 1]);
    });

    it('rite-of-harmony-twice — Rite of Harmony and its flashback each draw for one creature', () => {
      expect(
        play('Rite of Harmony', {
          seats: {
            P1: {
              hand: ['Rite of Harmony', 'Scenario Bear'],
              battlefield: [...lands('Forest', 4), ...lands('Plains', 3)],
              libraryTop: ['Island', 'Swamp', 'Mountain'],
            },
          },
          script: [
            cast('Rite of Harmony'),
            P1('/^Cast Rite of Harmony .*from your graveyard/'),
            cast('Scenario Bear'),
            P1('/^Rite of Harmony/'),
          ],
          expect: [zone('P1', 'hand', ['Island', 'Swamp']), zone('P1', 'library', ['Mountain'])],
        }),
      ).toEqual([]);
    });

    it('vizkopa-guildmage — Vizkopa Guildmage drains by the life gained', () => {
      expect(
        play('Vizkopa Guildmage', {
          seats: {
            P1: {
              hand: ['Scenario Feast'],
              battlefield: ['Vizkopa Guildmage', 'Plains', 'Swamp', 'Plains', 'Swamp'],
            },
          },
          script: [P1('/Whenever you gain life this turn/'), PASS, cast('Scenario Feast')],
          expect: [life('P1', 43), life('P2', 37), life('P4', 37)],
        }),
      ).toEqual([]);
    });
  });

  describe('entering attacking', () => {
    it('preeminent-captain — a Soldier from Preeminent Captain attacks without being declared', () => {
      expect(
        play('Preeminent Captain', {
          seats: {
            P1: {
              hand: ['Scenario Guard', 'Scenario Bear'],
              battlefield: ['Preeminent Captain'],
            },
          },
          script: [attack('P2'), YES, P1('/^Put Scenario Guard/'), P1('/P3/')],
          ...COMBAT,
          expect: [life('P2', 38), life('P3', 38), zone('P1', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('kinscaer-sentry-too-big — Kinscaer Sentry counts the attackers as it resolves', () => {
      expect(
        play('Kinscaer Sentry', {
          seats: {
            P1: { hand: ['Scenario Guard'], battlefield: ['Kinscaer Sentry'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [life('P2', 38), zone('P1', 'hand', ['Scenario Guard'])],
        }),
      ).toEqual([]);
    });

    it('minion-of-the-mighty-alone — Minion of the Mighty needs total power 6', () => {
      expect(
        play('Minion of the Mighty', {
          seats: {
            P1: { hand: ['Scenario Dragon'], battlefield: ['Minion of the Mighty'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Scenario Dragon'])],
        }),
      ).toEqual([]);
    });

    it('kessig-cagebreakers — Kessig Cagebreakers makes a Wolf for each creature card', () => {
      expect(
        play('Kessig Cagebreakers', {
          seats: {
            P1: {
              battlefield: ['Kessig Cagebreakers'],
              graveyard: ['Scenario Bear', 'Scenario Ogre', 'Island'],
            },
          },
          script: [attack('P2'), P1('/P2/'), P1('/P2/')],
          ...COMBAT,
          expect: [life('P2', 33)],
        }),
      ).toEqual([]);
      expect(count('Wolf')).toBe(2);
    });
  });

  describe('single cards', () => {
    it('worldspine-wurm-discarded — Worldspine Wurm is shuffled in from the hand too', () => {
      expect(
        play('Worldspine Wurm', {
          seats: {
            P1: {
              hand: ['Scenario Purge', 'Worldspine Wurm', 'Island'],
              battlefield: ['Forest'],
            },
          },
          script: [cast('Scenario Purge'), P1('Discard Island')],
          expect: [zone('P1', 'library', ['Worldspine Wurm'])],
        }),
      ).toEqual([]);
      expect(graveyard('P1')).not.toContain('Worldspine Wurm');
      expect(count('Wurm')).toBe(0);
    });

    it('deathrender-declined — Deathrender stays unattached with no card put there', () => {
      expect(
        play('Deathrender', {
          seats: {
            P1: {
              hand: ['Scenario Doom', 'Scenario Giant'],
              battlefield: [
                'Scenario Bear',
                { card: 'Deathrender', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
                'Swamp',
              ],
            },
          },
          script: [cast('Scenario Doom', 'Scenario Bear'), P1('/^No/')],
          expect: [zone('P1', 'hand', ['Scenario Giant'])],
        }),
      ).toEqual([]);
    });

    it('refurbished-familiar-all — Refurbished Familiar draws nothing when everyone can discard', () => {
      expect(
        play('Refurbished Familiar', {
          seats: {
            P1: {
              hand: ['Refurbished Familiar'],
              battlefield: lands('Swamp', 4),
              libraryTop: ['Plains'],
            },
            P2: { hand: ['Island'] },
            P3: { hand: ['Island'] },
            P4: { hand: ['Island'] },
          },
          script: [cast('Refurbished Familiar')],
          expect: [zone('P1', 'library', ['Plains'])],
        }),
      ).toEqual([]);
    });

    it('eumidian-hatchery — Eumidian Hatchery’s counter ability is a mana ability', () => {
      expect(
        play('Eumidian Hatchery', {
          seats: {
            P1: {
              hand: ['Scenario Crush'],
              battlefield: [{ card: 'Eumidian Hatchery', counters: { hatchling: 2 } }, 'Swamp'],
            },
          },
          script: [cast('Scenario Crush', 'Eumidian Hatchery')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Insect')).toBeGreaterThanOrEqual(2);
    });

    it('warkite-marauder — Warkite Marauder blanks a creature of the defending player', () => {
      expect(
        play('Warkite Marauder', {
          seats: {
            P1: { battlefield: ['Warkite Marauder'] },
            P2: { battlefield: ['Scenario Imp'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [stats('Scenario Imp', 0, 1, 'P2'), stats('Scenario Ogre', 3, 3, 'P3')],
        }),
      ).toEqual([]);
    });

    it('wyleth-soul-of-steel — Wyleth, Soul of Steel draws for each Equipment on it', () => {
      expect(
        play('Wyleth, Soul of Steel', {
          seats: {
            P1: {
              battlefield: [
                'Wyleth, Soul of Steel',
                {
                  card: 'Scenario Blade',
                  attachedTo: { player: 'P1', card: 'Wyleth, Soul of Steel' },
                },
              ],
              libraryTop: ['Island', 'Swamp'],
            },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Island']), zone('P1', 'library', ['Swamp'])],
        }),
      ).toEqual([]);
    });
  });
});
