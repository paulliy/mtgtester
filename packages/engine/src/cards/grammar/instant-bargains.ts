/**
 * More whole instant texts, read like the ones in instant-blocks.ts: damage sent elsewhere or
 * turned into something, coin flips, bids, votes and tempting offers.
 */
import type { Effect } from '../ability';
import { allOf, anyOf, IS_COMMANDER, ofType, YOURS } from '../selector';
import { counterSpellTarget } from '../target-builders';
import { constant } from '../value';
import type { Block } from './instant-blocks';
import { parseAmount } from './words';

const CREATURE = ofType('Creature');
const YOUR_CREATURES = allOf(YOURS, CREATURE);

export const BARGAIN_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Gideon's Sacrifice.
  [
    /^choose a creature or planeswalker you control\. all damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead$/,
    () => [
      {
        op: 'redirectDamageThisTurn',
        choose: allOf(YOURS, anyOf(CREATURE, ofType('Planeswalker'))),
        covers: YOURS,
      },
    ],
  ],
  // Heroic Sacrifice.
  [
    /^choose target creature you control\. until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead ?\. when that creature dies this turn, put its counters on up to one target creature you control and draw a card$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', controller: 'you' });
      return [
        { op: 'redirectDamageThisTurn', target, covers: YOUR_CREATURES },
        {
          op: 'registerDelayedTrigger',
          when: 'dies',
          expiry: 'cleanup',
          target,
          sameObject: true,
          ability: {
            kind: 'triggered',
            targets: [{ kind: 'creature', controller: 'you', count: { min: 0, max: 1 } }],
            effects: [
              { op: 'transferCountersFromTriggerObjectToChosenCreatures', targetSlot: 0 },
              { op: 'draw', count: constant(1) },
            ],
            description:
              'Put its counters on up to one target creature you control and draw a card',
          },
        },
      ];
    },
  ],
  // Chant of Vitu-Ghazi.
  [
    /^prevent all damage that would be dealt by creatures this turn\. you gain life equal to the damage prevented this way$/,
    () => [
      { op: 'createDamageShield', anyRecipient: true, sourceFilter: CREATURE, gainsLife: true },
    ],
  ],
  // New Way Forward.
  [
    /^the next time a source of your choice would deal damage to you this turn, prevent that damage\. when damage is prevented this way, ~ deals that much damage to that source's controller and you draw that many cards$/,
    () => [
      {
        op: 'createDamageShield',
        player: 'you',
        chosenSource: true,
        oneShot: true,
        thenTrigger: {
          kind: 'triggered',
          targets: [],
          effects: [
            { op: 'dealDamage', target: 'eventPlayer', amount: { kind: 'damageDealt' } },
            { op: 'draw', count: { kind: 'damageDealt' } },
          ],
          description: "Deal that much damage to that source's controller and draw that many cards",
        },
      },
    ],
  ],
  // Judgment of Alexander.
  [
    /^prevent all damage that would be dealt to you this turn by sources your opponents control\. whenever damage from a creature is prevented this way, each commander creature you control deals damage equal to its power to that creature$/,
    () => [
      {
        op: 'createDamageShield',
        player: 'you',
        sources: 'youDontControl',
        onlyFromCreatures: true,
        thenTrigger: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'eachDealsPowerTo',
              selector: allOf(YOUR_CREATURES, IS_COMMANDER),
              target: 'triggerObject',
            },
          ],
          description:
            'Each commander creature you control deals damage equal to its power to that creature',
        },
      },
    ],
  ],
  // Desperate Gambit.
  [
    /^choose a source you control and flip a coin; on a win the next time that source would deal damage this turn, it deals double that damage instead; on a lose the next time it would deal damage this turn, prevent that damage$/,
    () => [{ op: 'gambleNextDamage' }],
  ],
  // Sail into the West.
  [
    /^starting with you, each player votes for return or embark; votes: if return gets more votes, each player returns up to (\w+) cards from their graveyard to their hand, then you exile ~ \/\/ if embark gets more votes or the vote is tied, each player may discard their hand and draw (\w+) cards$/,
    (m) => {
      const most = parseAmount(m[1] as string);
      const count = parseAmount(m[2] as string);
      return most === null || count === null
        ? null
        : [
            {
              op: 'councilVote',
              choices: ['return', 'embark'],
              more: [{ op: 'eachPlayerReturnsFromGraveyard', most }, { op: 'resolvingSpellExile' }],
              otherwise: [{ op: 'eachPlayerMayDiscardHandThenDraw', count }],
            },
          ];
    },
  ],
  // Savage Summoning.
  [
    /^the next creature spell you cast this turn can be cast as though it had flash\. that spell can't be countered\. that creature enters with an additional \+1\/\+1 counter on it$/,
    (): Effect[] => [
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [{ kind: 'castAsThoughFlash', filter: CREATURE, nextMatchingSpell: true }],
      },
      { op: 'nextSpellCantBeCountered', filter: CREATURE, withCounter: '+1/+1' },
    ],
  ],
  // Tempt with Mayhem.
  [
    /^(?:tempting offer — )?choose target instant or sorcery spell\. each opponent may copy that spell and may choose new targets for the copy they control\. you copy that spell once plus an additional time for each opponent who copied the spell this way\. you may choose new targets for the copies you control$/,
    (_m, slot) => [
      {
        op: 'temptWithCopies',
        target: slot({ kind: 'spell', filter: anyOf(ofType('Instant'), ofType('Sorcery')) }),
      },
    ],
  ],
  // Mages' Contest.
  [
    /^you and target spell's controller bid life\. you start the bidding with a bid of 1\. in turn order, each player may top the high bid\. the bidding ends if the high bid stands\. the high bidder loses life equal to the high bid\. if you win the bidding, counter that spell$/,
    (_m, slot) => [{ op: 'bidLifeToCounter', target: slot(counterSpellTarget()) }],
  ],
  // Illusion of Choice.
  [/^you choose how each player votes this turn$/, () => [{ op: 'chooseVotesThisTurn' }]],
  // Lagoon Breach.
  [
    /^the owner of target attacking creature you don't control puts it on their choice of the top or bottom of their library$/,
    (_m, slot) => [
      {
        op: 'targetToOwnersLibraryEnd',
        target: slot({
          kind: 'creature',
          controller: 'opponent',
          filter: { kind: 'combatRole', role: 'attacking' },
        }),
      },
    ],
  ],
  // Endless Detour.
  [
    /^the owner of target spell, nonland permanent, or card in a graveyard puts it on their choice of the top or bottom of their library$/,
    (_m, slot) => [
      {
        op: 'targetToOwnersLibraryEnd',
        target: slot({ kind: 'spellNonlandPermanentOrGraveyardCard' }),
      },
    ],
  ],
  // Pull from Eternity.
  [
    /^put target face-up exiled card into its owner's graveyard$/,
    (_m, slot) => [{ op: 'exiledCardToGraveyard', target: slot({ kind: 'cardInExile' }) }],
  ],
  // Sudden Substitution.
  [
    /^exchange control of target noncreature spell and target creature\. then the spell's controller may choose new targets for it$/,
    (_m, slot) => [
      {
        op: 'exchangeSpellAndPermanent',
        target: slot({ kind: 'noncreatureSpell' }),
        secondTarget: slot({ kind: 'creature' }),
      },
    ],
  ],
  // Espers to Magicite.
  [
    /^exile each opponent's graveyard\. when you do, choose up to one target creature card exiled this way\. create a token that's a copy of that card, except it's an artifact and it loses all other card types$/,
    () => [
      {
        op: 'exileOpponentsGraveyardsThen',
        then: {
          kind: 'triggered',
          targets: [{ kind: 'cardInExile', filter: CREATURE, count: { min: 0, max: 1 } }],
          effects: [
            {
              op: 'copyCardToken',
              from: 'target',
              targetSlot: 0,
              copy: { setTypes: ['Artifact'] },
            },
          ],
          description:
            "Choose up to one target creature card exiled this way. Create a token that's a copy of that card, except it's an artifact and it loses all other card types.",
        },
      },
    ],
  ],
];
