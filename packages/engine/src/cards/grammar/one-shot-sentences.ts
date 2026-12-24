/**
 * One-shot sentences whose choice is made as they resolve, each printed on only a few cards: a
 * permanent bounced unless its controller pays (Erratic Portal), a card put from hand by its exact
 * mana value (Aether Vial), any number of graveyards exiled (Stonespeaker Crystal), a creature
 * shuffled away by its owner (Ominous Cemetery).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { parseManaCost } from '../../mana/cost';
import { allOf, anyOf, IS_MULTICOLORED, not, ofType, type Selector } from '../selector';
import { constant } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseKeywordLine } from './effect';
import {
  parseCardFilterPhrase,
  parseTargetClause,
  type CountSlotAllocator,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

/** "a creature card", "a multicolored creature card": what a hand or graveyard pick may take. */
function cardNoun(phrase: string, card: OracleCard): Selector | null {
  const multicolored = phrase.match(/^multicolored (.+)$/);
  if (multicolored === null) return parseCardFilterPhrase(phrase, card);
  const rest = parseCardFilterPhrase(multicolored[1] as string, card);
  return rest === null ? null : allOf(IS_MULTICOLORED, rest);
}

export function parseOneShotSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: { allocCount?: CountSlotAllocator; lastPlayerTarget?: number; eventPlayer?: boolean },
): Effect[] | null {
  const bounced = s.match(
    /^return target (.+?) to its owner's hand unless its controller pays ((?:\{[^}]+\})+)$/,
  );
  if (bounced !== null) {
    const clause = parseTargetClause(bounced[1] as string);
    const { cost } = parseManaCost((bounced[2] as string).toUpperCase() as never);
    if (clause === null || cost === null) return null;
    const target = alloc(clause.kind, clause.filter, clause.controller);
    return [
      {
        op: 'unlessPays',
        payer: 'targetController',
        target,
        cost,
        then: [{ op: 'returnToHand', target }],
      },
    ];
  }

  const fromHand = s.match(
    /^you may put an? (.+? card)(?: with mana value equal to (.+?))? from your hand onto the battlefield$/,
  );
  if (fromHand !== null) {
    const filter = cardNoun(fromHand[1] as string, card);
    const exact = fromHand[2] === undefined ? undefined : parseDynamicCountValue(fromHand[2], card);
    if (filter === null || exact === null) return null;
    return [
      {
        op: 'handToBattlefield',
        filter,
        ...(exact === undefined ? {} : { exactManaValue: exact }),
        count: 'one',
      },
    ];
  }

  const onTop = s.match(
    /^(?:then )?(you may )?put an? (.+? card) from your graveyard on top of your library$/,
  );
  if (onTop !== null) {
    const filter = cardNoun(onTop[2] as string, card);
    if (filter === null) return null;
    return [
      {
        op: 'returnCardFromGraveyardToHand',
        filter,
        ...(onTop[1] === undefined ? {} : { optional: true as const }),
        to: 'libraryTop',
      },
    ];
  }

  // Comma-joined "mill four cards, then return a creature card from your graveyard to the
  // battlefield tapped" (Port of Karfell): the pick reads the whole graveyard, not the milled cards.
  const milled = s.match(
    /^mill (\w+) cards?, then return an? (.+? card) from your graveyard to the battlefield( tapped)?$/,
  );
  if (milled !== null) {
    const count = parseAmount(milled[1] as string);
    const filter = cardNoun(milled[2] as string, card);
    if (count === null || filter === null) return null;
    return [
      { op: 'mill', count: constant(count) },
      {
        op: 'returnOneFromYourGraveyardToBattlefield',
        filter,
        ...(milled[3] === undefined ? {} : { tapped: true as const }),
      },
    ];
  }

  if (s === "exile any number of target players' graveyards")
    return opts.allocCount === undefined
      ? null
      : [
          {
            op: 'exileChosenPlayersGraveyards',
            targetSlot: opts.allocCount('player', { min: 0, max: Infinity }),
          },
        ];

  if (s === 'put up to one target card from your graveyard on the bottom of your library')
    return opts.allocCount === undefined
      ? null
      : [
          {
            op: 'graveyardToLibraryEachChosen',
            targetSlot: opts.allocCount('cardInGraveyard', { min: 0, max: 1 }),
            position: 'bottom',
          },
        ];

  if (s === 'target player exiles a card from their graveyard')
    return [{ op: 'targetPlayerExilesFromGraveyard', target: alloc('player') }];

  // Vorpal Sword: the player dealt damage.
  if (s === 'that player loses the game' && opts.eventPlayer === true)
    return [{ op: 'loseGame', target: 'eventPlayer' }];

  if (s === 'target player loses the game') return [{ op: 'loseGame', target: alloc('player') }];

  if (s === "target creature's owner shuffles it into their library")
    return [{ op: 'shuffleTargetIntoLibrary', target: alloc('creature') }];

  if (s === 'target creature becomes prepared')
    return [{ op: 'becomePrepared', target: alloc('creature') }];

  if (
    s === "target player mills x cards, where x is the number of cards in that player's graveyard"
  ) {
    const target = alloc('player');
    return [{ op: 'millTargetPlayer', target, count: { kind: 'cardsInTargetGraveyard', target } }];
  }

  const mayDraw = s.match(
    /^each player may draw a card(?:, then each player who drew a card this way gains (\d+) life)?$/,
  );
  if (mayDraw !== null)
    return [
      {
        op: 'eachPlayerMayDraw',
        ...(mayDraw[1] === undefined ? {} : { drewGainLife: constant(Number(mayDraw[1])) }),
      },
    ];

  if (s === "~ deals damage to each player equal to half that player's life total, rounded down")
    return [{ op: 'damageEachPlayerHalfLife' }];

  if (s === 'you gain life equal to the total life lost by all players this turn')
    return [{ op: 'gainLife', amount: { kind: 'totalLifeLostThisTurn' } }];

  // "Untap target permanent not named Clever Conjurer".
  if (s === 'untap target permanent not named ~')
    return [
      { op: 'untapTarget', target: alloc('permanent', not({ kind: 'name', value: card.name })) },
    ];

  // "Destroy target legendary permanent that's an artifact, creature, or enchantment" (Bounty
  // Agent).
  if (s === "destroy target legendary permanent that's an artifact, creature, or enchantment")
    return [
      {
        op: 'destroy',
        target: alloc(
          'permanent',
          allOf(
            { kind: 'supertype', value: 'Legendary' },
            anyOf(ofType('Artifact'), ofType('Creature'), ofType('Enchantment')),
          ),
        ),
      },
    ];

  // "{1}: ~ gains flying until end of turn" (Spectacular Spider-Man): the source itself.
  const gains = s.match(/^~ gains ([a-z ,]+) until end of turn$/);
  if (gains !== null) {
    const listed = parseKeywordLine(gains[1] as string);
    if (
      listed === null ||
      listed.keywords.length === 0 ||
      listed.ward !== undefined ||
      listed.protectionFrom !== undefined
    )
      return null;
    return listed.keywords.map((keyword) => ({
      op: 'grantKeywordUntilEot' as const,
      target: 'source' as const,
      keyword,
    }));
  }

  const fights = s.match(/^~ fights (another )?target (.+)$/);
  if (fights !== null) {
    const clause = parseTargetClause(`${fights[1] ?? ''}${fights[2] as string}`);
    if (clause === null || clause.kind !== 'creature') return null;
    return [
      {
        op: 'fight',
        first: 'source',
        second: alloc(clause.kind, clause.filter, clause.controller),
      },
    ];
  }
  return null;
}
