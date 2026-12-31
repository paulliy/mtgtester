/**
 * More whole instant and sorcery texts, read like the ones in instant-blocks.ts. These lean on their
 * own instructions: a tax on "up to one target spell" (Repulsive Mutation), the creatures that
 * convoked the spell (Lethal Scheme), a combat a blocker is taken out of (Ride Down).
 */

import type { Ability, Effect } from '../ability';
import {
  allOf,
  HAS_ANY_COUNTER,
  anyOf,
  manaValueAtLeast,
  ofSubtype,
  ofType,
  YOURS,
  type Selector,
} from '../selector';
import { counterSpellTarget } from '../target-builders';
import { emptyCost } from '../../mana/cost';
import { constant, type Value } from '../value';

import type { Block } from './instant-blocks';
import { OUTLAW } from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };
const EVERY_CARD: Selector = allOf();
const CREATURE = ofType('Creature');
const YOUR_CREATURES = allOf(YOURS, CREATURE);
const YOUR_EQUIPMENT = allOf(YOURS, ofSubtype('Equipment'));

export const FEAT_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Swallowed by Leviathan.
  [
    /^choose target spell\. surveil (\d+), then counter the chosen spell unless its controller pays \{1\} for each card in your graveyard$/,
    (m, slot) => {
      const target = slot(counterSpellTarget());
      return [
        { op: 'surveil', count: Number(m[1]) },
        {
          op: 'counterUnlessControllerPays',
          target,
          cost: emptyCost(),
          genericValue: {
            kind: 'countCardsInZone',
            zone: 'graveyard',
            selector: EVERY_CARD,
            owner: 'you',
          },
        },
      ];
    },
  ],
  // Aether Spike.
  [
    /^choose target spell\. you get ((?:\{e\})+),? then you may pay any amount of \{e\}\. counter that spell unless its controller pays \{1\} for each \{e\} paid this way$/,
    (m, slot) => {
      const target = slot(counterSpellTarget());
      return [
        { op: 'gainEnergy', amount: constant((m[1] as string).length / 3) },
        { op: 'mayPayEnergyUpTo', min: 1, max: { kind: 'energyAvailable' } },
        {
          op: 'counterUnlessControllerPays',
          target,
          cost: emptyCost(),
          genericValue: { kind: 'energyPaid' },
        },
      ];
    },
  ],
  // Repulsive Mutation.
  [
    /^put x \+1\/\+1 counters on target creature you control\. then counter up to one target spell unless its controller pays mana equal to the greatest power among creatures you control$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', controller: 'you' });
      const targetSlot = slot({ ...counterSpellTarget(), count: { min: 0, max: 1 } });
      return [
        { op: 'putCounters', target, counter: '+1/+1', count: X },
        {
          op: 'taxEachChosenSpell',
          targetSlot,
          amount: { kind: 'greatestPowerAmong', selector: CREATURE, scope: 'you' },
        },
      ];
    },
  ],
  // Ancient Excavation.
  [
    /^draw cards equal to the number of cards in your hand, then discard a card for each card drawn this way$/,
    () => [
      {
        op: 'drawThenDiscardDrawn',
        count: {
          kind: 'countCardsInZone',
          zone: 'hand',
          selector: EVERY_CARD,
          owner: 'you',
        },
      },
    ],
  ],
  // Mutational Advantage.
  [
    /^permanents you control with counters on them gain hexproof and indestructible until end of turn\. prevent all damage that would be dealt to those permanents this turn\. proliferate$/,
    () => {
      const selector = allOf(YOURS, HAS_ANY_COUNTER);
      return [
        { op: 'grantKeywordEachUntilEot', selector, keyword: 'hexproof' },
        { op: 'grantKeywordEachUntilEot', selector, keyword: 'indestructible' },
        { op: 'shieldEachThisTurn', selector },
        { op: 'proliferate' },
      ];
    },
  ],
  // Chance for Glory.
  [
    /^creatures you control gain indestructible\. take an extra turn after this one\. at the beginning of that turn's end step, you lose the game$/,
    () => [
      {
        op: 'changeCharacteristics',
        selector: YOUR_CREATURES,
        changes: [{ op: { layer: 6, addKeyword: 'indestructible' } }],
        duration: 'permanent',
      },
      { op: 'takeExtraTurn' },
      { op: 'loseAtExtraTurnEndStep' },
    ],
  ],
  // Commander's Insight.
  [
    /^target player draws x cards plus an additional card for each time they've cast a commander from the command zone this game$/,
    (_m, slot) => {
      const target = slot({ kind: 'player' });
      return [
        {
          op: 'drawTarget',
          target,
          count: { kind: 'sum', of: X, addend: { kind: 'commanderCastCount', target } },
        },
      ];
    },
  ],
  // Invert Polarity.
  [
    // The coin and reveal riders arrive in interpret.ts's merged wording.
    /^choose target spell, then flip a coin; on a win gain control of that spell and you may choose new targets for it; on a lose counter that spell$/,
    (_m, slot) => {
      const target = slot(counterSpellTarget());
      return [
        {
          op: 'flipCoin',
          onWin: [{ op: 'gainControlOfSpell', target, newTargets: true }],
          onLose: [{ op: 'counter', target }],
        },
      ];
    },
  ],
  // Lethal Scheme.
  [
    /^destroy target creature or planeswalker\. each creature that convoked this spell connives$/,
    (_m, slot) => [
      {
        op: 'destroy',
        target: slot({ kind: 'permanent', filter: anyOf(CREATURE, ofType('Planeswalker')) }),
      },
      { op: 'convokersConnive' },
    ],
  ],
  // Zoyowa's Justice.
  [
    /^the owner of target artifact or creature with mana value (\d+) or greater shuffles it into their library\. then that player discovers x, where x is its mana value$/,
    (m, slot) => [
      {
        op: 'shuffleTargetIntoLibrary',
        target: slot({
          kind: 'permanent',
          filter: allOf(anyOf(ofType('Artifact'), CREATURE), manaValueAtLeast(Number(m[1]))),
        }),
        ownerDiscovers: true,
      },
    ],
  ],
  // Zimone's Hypothesis.
  [
    /^you may put a \+1\/\+1 counter on a creature\. then choose odd or even\. return each creature with power of the chosen quality to its owner's hand$/,
    () => {
      const bounce = (parity: 'odd' | 'even'): Effect[] => [
        {
          op: 'returnToHandEach',
          selector: allOf(CREATURE, { kind: 'powerParity', parity }),
        },
      ];
      return [
        {
          op: 'chooseOne',
          options: [
            {
              description: 'Put a +1/+1 counter on a creature',
              effects: [
                {
                  op: 'putCountersOnCreatureOfChoice',
                  counter: '+1/+1',
                  count: 1,
                  anyPlayers: true,
                },
              ],
            },
            { description: "Don't put a counter", effects: [] },
          ],
        },
        {
          op: 'chooseOne',
          options: [
            { description: 'Odd', effects: bounce('odd') },
            { description: 'Even', effects: bounce('even') },
          ],
        },
      ];
    },
  ],
  // Yuna's Whistle.
  [
    /^reveal cards from the top of your library until you reveal a creature card; hit hand; rest bottom random\. when you reveal a creature card this way, put x \+1\/\+1 counters on target creature you control, where x is the mana value of that card$/,
    () => {
      const reflexive: Ability = {
        kind: 'triggered',
        targets: [{ kind: 'creature', controller: 'you' }],
        effects: [{ op: 'putCounters', target: 0, counter: '+1/+1', count: X }],
        description:
          'Put X +1/+1 counters on target creature you control, where X is the mana value of that card.',
      };
      return [
        {
          op: 'revealUntil',
          who: 'you',
          filter: CREATURE,
          count: constant(1),
          hit: 'hand',
          rest: 'bottomRandom',
          then: [{ op: 'reflexiveTrigger', then: reflexive }],
        },
      ];
    },
  ],
  // Ride Down: the creatures it blocked are looked up while it is still in combat.
  [
    /^destroy target blocking creature\. creatures that were blocked by that creature this combat gain trample until end of turn$/,
    (_m, slot) => {
      const target = slot({
        kind: 'creature',
        filter: { kind: 'combatRole', role: 'blocking' },
      });
      return [
        { op: 'grantKeywordToBlockedBy', target, keyword: 'trample' },
        { op: 'destroy', target },
      ];
    },
  ],
  // You Cannot Pass!
  [
    /^destroy target creature that blocked or was blocked by a legendary creature this turn$/,
    (_m, slot) => [
      {
        op: 'destroy',
        target: slot({ kind: 'creature', filter: { kind: 'metLegendInCombatThisTurn' } }),
      },
    ],
  ],
  // Urge to Feed.
  [
    /^target creature gets (-\d+)\/(-\d+) until end of turn\. you may tap any number of untapped vampire creatures you control(?:;|\.) if you do, put a \+1\/\+1 counter on each of those vampires$/,
    (m, slot) => [
      {
        op: 'pumpUntilEot',
        target: slot({ kind: 'creature' }),
        power: Number(m[1]),
        toughness: Number(m[2]),
      },
      {
        op: 'tapAnyNumberThen',
        selector: allOf(YOUR_CREATURES, ofSubtype('Vampire')),
        counterOnEach: '+1/+1',
        then: [],
      },
    ],
  ],
  // Back for More.
  [
    /^return target creature card from your graveyard to the battlefield\. when you do, it fights up to one target creature you don't control$/,
    (_m, slot) => [
      {
        op: 'graveyardToBattlefield',
        target: slot({ kind: 'cardInGraveyard', filter: CREATURE }),
        then: {
          kind: 'triggered',
          targets: [{ kind: 'creature', controller: 'opponent', count: { min: 0, max: 1 } }],
          effects: [{ op: 'fightUpToOne', first: 'triggerObject', secondSlot: 0 }],
          description: "It fights up to one target creature you don't control.",
        },
      },
    ],
  ],
  // Isildur's Fateful Strike.
  [
    /^destroy target creature(?:;|\.) if its controller has more than (\w+) cards in hand, they exile cards from their hand equal to the difference$/,
    (m, slot) => {
      const keep = parseAmount(m[1] as string);
      return keep === null
        ? null
        : [{ op: 'destroyAndTrimHand', target: slot({ kind: 'creature' }), keep: constant(keep) }];
    },
  ],
  // Shadow of the Grave.
  [
    /^return to your hand all cards in your graveyard that you cycled or discarded this turn$/,
    () => [{ op: 'graveyardToHandEach', filter: { kind: 'discardedThisTurn' } }],
  ],
  // Rush of Inspiration.
  [
    /^draw two cards\. then discard a card at random unless you pay ((?:\{e\})+)$/,
    (m) => [
      { op: 'draw', count: constant(2) },
      {
        op: 'mayPayEnergy',
        amount: constant((m[1] as string).length / 3),
        otherwise: [{ op: 'discardAtRandom', count: constant(1) }],
      },
    ],
  ],
  // Battlefield Improvisation.
  [
    /^target creature gets \+(\d+)\/\+(\d+) until end of turn(?:;|\.) if that creature is attacking, you may attach any number of equipment you control to it$/,
    (m, slot) => {
      const target = slot({ kind: 'creature' });
      return [
        { op: 'pumpUntilEot', target, power: Number(m[1]), toughness: Number(m[2]) },
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'targetWas',
            target,
            selector: { kind: 'combatRole', role: 'attacking' },
          },
          then: [{ op: 'attachAnyNumberTo', selector: YOUR_EQUIPMENT, target }],
          else: [],
        },
      ];
    },
  ],
  // Dead Before Sunrise.
  [
    /^until end of turn, outlaw creatures you control get \+(\d+)\/\+(\d+) and gain "\{t\}: (?:this creature|~) deals damage equal to its power to target creature\."?$/,
    (m) => {
      const selector = allOf(YOUR_CREATURES, OUTLAW);
      return [
        {
          op: 'pumpEachUntilEot',
          selector,
          power: Number(m[1]),
          toughness: Number(m[2]),
        },
        {
          op: 'changeCharacteristics',
          selector,
          changes: [
            {
              op: {
                layer: 6,
                addActivatedAbility: {
                  costs: [{ kind: 'tap' }],
                  timing: 'any',
                  ability: {
                    kind: 'activated',
                    targets: [{ kind: 'creature' }],
                    effects: [{ op: 'dealDamage', target: 0, amount: { kind: 'powerOfSource' } }],
                    description:
                      '{T}: This creature deals damage equal to its power to target creature.',
                  },
                },
              },
            },
          ],
        },
      ];
    },
  ],
];
