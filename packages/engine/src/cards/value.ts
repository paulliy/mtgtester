import { counterCount } from '../state/counters';
/**
 * `Value` — a number that is either constant or computed from game state (ADR 0005). This is
 * the abstraction X spells, characteristic-defining abilities (Tarmogoyf), and "equal to its
 * power" effects share.
 *
 * Evaluation is deliberately split in two, and the split is structural rather than stylistic:
 *
 * - **`evaluateValue` (here)** answers the values the LAYER ENGINE needs — layer 7a/7b P/T. It
 *   reads printed cards and graveyards only. It must never read a permanent's *current*
 *   characteristics, because the layer pass is what produces those: a Value that called back
 *   into `computeCharacteristics` would re-enter the pass that is asking it.
 * - **`effects/values.ts::evaluateValueIn`** answers everything, including selector counts and
 *   the announced X. It runs at resolution, when the layer pass has already finished, so
 *   reading current characteristics there is safe.
 *
 * `evaluateValue` therefore THROWS on a value it cannot answer rather than returning 0 — a
 * silent zero would make an X-valued effect quietly do nothing (brief §6.3).
 */

import { assertNever } from '../utils/assert-never';
import type { Color, ObjectId, PlayerId } from '@mtg/shared';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';
import { STARTING_LIFE, type Condition } from './condition';
import type { Selector, SelectorCandidate } from './selector';
import { gameStateRead } from './selector';
import type { ObjectFacts, SourceCastState, CostObject } from './source-identity';
import type { EffectRef } from './ability';
import { selectedPermanentDefinition } from './spell-faces';
import { offBattlefieldTypes } from '../state/off-battlefield-types';

/** Specialized numeric consumers must reject referents lacking a proven lifetime path. */
export function assertNumericReference(
  reference: EffectRef,
): asserts reference is number | 'source' | 'triggerObject' {
  if (typeof reference === 'number') return;
  if (typeof reference === 'object')
    throw new Error('numeric controller references have no supported lifetime contract');
  switch (reference) {
    case 'source':
    case 'triggerObject':
      return;
    case 'attachedToSource':
      throw new Error('numeric attachment references have no supported lifetime contract');
    case 'eventPlayer':
      throw new Error('numeric permanent reference cannot refer to an event player');
    default:
      assertNever(reference, 'numeric effect reference');
  }
}

/** What a resolving ability knows that the board alone does not. */
export interface ValueScope {
  giftPromised?: boolean;
  /** Whose "you" this is. */
  controllerId: PlayerId;
  /** The source object's card id, for `self`-relative selectors. */
  sourceCardId?: string;
  /**
   * Permanents a count leaves out because they enter in the same event as the one whose counters
   * are being worked out, so they were not on the battlefield before it (CR 614.12).
   */
  notYetEntered?: ReadonlySet<string>;
  /** Exact source incarnation and its departure facts for CR 608.2h. */
  sourceObjectId?: string;
  sourceFacts?: ObjectFacts;
  /** A resolving spell's selected stack characteristics, including announced X. */
  resolvingSourceManaValue?: number;
  sourceCastState?: SourceCastState;
  /** The creatures that convoked the permanent whose enters ability this is. */
  convokedByIds?: readonly ObjectId[];
  /** The X announced when the spell was cast (CR 601.2b). */
  x?: number;
  /** Damage that caused the trigger — Old Gnawbone's "that many". */
  damageDealt?: number;
  /**
   * How many objects fired an *aggregate* trigger — the "that many" in "whenever one or more
   * Dragons you control attack, draw that many cards" (CR 603.2c). Distinct from `damageDealt`:
   * the same event can carry both a count and a total.
   */
  triggerCount?: number;
  /** Mana value of the spell that fired a `castsSpell` trigger (Lozhan). */
  spellManaValue?: number;
  /** How many colors the spell that fired a `castsSpell` trigger is (Crystal, Inhuman Princess). */
  spellColorCount?: number;
  /** How many targets the cast spell has, each instance counted (CR 115.9a). */
  spellTargetCount?: number;
  spellPower?: number;
  /** Mana actually spent to cast the spell that fired a trigger (Aetherflux Conduit). */
  manaSpent?: number;
  /** Mana produced by Treasure permanents that was spent to cast the entering spell. */
  treasureManaSpent?: number;
  /** Mana from artifact sources spent to cast the entering spell (Coin of Mastery). */
  artifactManaSpent?: number;
  /** Mana from snow permanents that was spent to cast this spell ("for each {S} spent"). */
  snowManaSpent?: number;
  /** How many colors of mana were spent to cast this spell (converge, sunburst). */
  colorsOfManaSpent?: number;
  /** The colors themselves, for "if {G}{W} was spent to cast this spell" (Mythos of Nethroi). */
  manaColorsSpent?: readonly string[];
  blackManaSpent?: number;
  redManaSpent?: number;
  desertManaSpent?: number;
  /** Life paid to activate the ability that fired an `activatesAbility` trigger (Verrak). */
  lifePaid?: number;
  /** Energy paid by a preceding variable-payment effect in this same resolution. */
  energyPaid?: number;
  /** The result of a `rollDie` earlier in this same resolution (CR 706). */
  dieRolled?: number;
  /** Mana value of the card an enclosing `revealTopThen` revealed. */
  revealedManaValue?: number;
  /** Noncombat damage this resolution's source has dealt so far in it ("dealt this way"). */
  damageDealtThisWay?: number;
  /** The excess part of that damage to creatures and planeswalkers (CR 120.10). */
  excessDamageDealtThisWay?: number;
  /** The permanents a `destroyEach` before this branch of the resolution destroyed. */
  destroyedIds?: ObjectId[];
  /** What a `destroyEach` earlier in this same resolution destroyed, as last known. */
  destroyedThisWay?: Array<{
    controllerId: PlayerId;
    token: boolean;
    creature: boolean;
    /** It reached no graveyard: something else replaced its death (CR 614.1a). */
    replaced?: true;
  }>;
  /** What the latest discard of this resolution discarded. */
  discardedThisWay?: Array<{ cardId: string; types: string[]; manaValue: number }>;
  /** What the latest exiling effect of this resolution exiled. */
  exiledThisWay?: Array<{ controllerId: PlayerId; creature: boolean }>;
  stationPower?: number;
  /**
   * The power and toughness the permanent sacrificed to pay this spell's or ability's one
   * sacrifice cost last had on the battlefield (CR 608.2h, 113.7a). A copy keeps them (CR 707.10).
   */
  sacrificedPower?: number;
  sacrificedToughness?: number;
  sacrificedManaValue?: number;
  sacrificedLegendary?: number;
  /** The card a spell's one-creature sacrifice cost took (Rescue from the Underworld). */
  sacrificedCardId?: string;
  /** How many card types the permanents sacrificed to pay the cost had among them. */
  sacrificedCardTypes?: number;
  /** The one object a cost of this ability took, as it last was: see `CostObject`. */
  costObject?: CostObject;
  /** The creature types of each creature a cost of this ability tapped (Cryptic Gateway). */
  tappedTypes?: readonly (readonly string[])[];
  /** Player involved in the firing event (for that-player-controlled targets). */
  eventPlayerId?: PlayerId;
  /**
   * `attackDeclared`: the attackers of the group that fired the trigger, by object, as declared —
   * "those creatures" (Frontier Warmonger). Remembered, not re-derived (CR 603.7c).
   */
  attackGroupIds?: readonly string[];
  /**
   * An aggregate trigger's firing group, by object, for an effect that picks one of them
   * (Twilight Diviner), with the last known facts of any that have left the battlefield.
   */
  eventGroupIds?: readonly string[];
  eventGroupFacts?: Record<string, ObjectFacts>;
  /** `countersPut`: the kinds and numbers of counters put (Captain Marvel). */
  countersPut?: Record<string, number>;
  /** `leavesGraveyard`: the cards that left, as they were there (Spirit of Resilience). */
  cardsThatLeft?: {
    oracleId: string;
    name: string;
    oracleText: string;
    manaCost: string | null;
  }[];
  /** `blocks`: the creature this blocker blocked, by object (Wall of Tears). */
  blockedObjectId?: string;
  /** `attackDeclared` with `perDefender`: the attacked player this firing is about (Breena). */
  attackedPlayerId?: PlayerId;
  /**
   * `attacks` of a watched creature (Hellrider): the player or planeswalker that creature was
   * attacking when the ability triggered, kept even if it leaves combat or the battlefield.
   */
  attackDefender?: { playerId: PlayerId; planeswalkerId?: string };
  /**
   * `attackDeclared`: whether any creature of the declaring player's whole attack was attacking
   * the watcher itself (not its planeswalkers) when declared — a fact about the declaration.
   */
  attackedWatcher?: boolean;
  /** Targets resolved for this ability, indexed by slot. */
  targets?: readonly string[];
  /** Mana values of targeted spells as this resolution began, for one it has since countered. */
  targetSpellManaValues?: Record<number, number>;
  /** Tokens this resolution has created, which "all other creatures" spares (Martial Coup). */
  createdThisWay?: readonly ObjectId[];
  /** Targeted cards and spells as this resolution began, for "if it was a creature card". */
  targetCandidates?: Record<number, SelectorCandidate>;
  /** Card id of the object that fired the trigger. */
  triggerObjectCardId?: string;
  /**
   * The exact permanent a delayed trigger remembers, when it must not follow the card into a
   * new object (CR 400.7): "put counters on it" after it left and returned does nothing.
   */
  triggerObjectId?: string;
  /**
   * The exact object whose event fired this trigger, captured when it fired. A delayed trigger
   * that remembers "it" (Foe-Razer Regent's "the creature that fought") takes this rather than
   * looking the card up at resolution, which would find a new object blinked in response.
   */
  eventObjectId?: string;
  /** A zone-change event may find only the new object in its first public destination. */
  eventObjectDestinationId?: string;
  /** Last known facts of that exact event incarnation, refreshed immediately before it leaves. */
  triggerObjectFacts?: ObjectFacts;
  /** Total counters on an activated ability's source, captured before costs are paid. */
  sourceCountersTotal?: number;
  /**
   * Optional costs paid for the spell now resolving (kicker). It has already left the stack, so
   * `optionalCostCount` cannot find it there (Hunting Wilds' "if this spell was kicked").
   */
  resolvingOptionalCostCounts?: Partial<
    Record<'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback', number>
  >;
  countPermanents?: (selector: Selector, scope: 'you' | 'opponents' | 'all') => number;
}

/**
 * The numeric facts an *event* contributes to a trigger's scope, captured when it fires and
 * carried through the stack. Everything else in a `ValueScope` is re-derived at resolution;
 * these cannot be, because the event is over by then.
 */
export type TriggerScope = Pick<
  ValueScope,
  | 'damageDealt'
  | 'energyPaid'
  | 'dieRolled'
  | 'damageDealtThisWay'
  | 'excessDamageDealtThisWay'
  | 'revealedManaValue'
  | 'lifePaid'
  | 'triggerCount'
  | 'spellManaValue'
  | 'spellColorCount'
  | 'spellTargetCount'
  | 'spellPower'
  | 'manaSpent'
  | 'treasureManaSpent'
  | 'artifactManaSpent'
  | 'snowManaSpent'
  | 'colorsOfManaSpent'
  | 'manaColorsSpent'
  | 'blackManaSpent'
  | 'redManaSpent'
  | 'desertManaSpent'
  | 'eventPlayerId'
  | 'attackGroupIds'
  | 'eventGroupIds'
  | 'eventGroupFacts'
  | 'countersPut'
  | 'cardsThatLeft'
  | 'blockedObjectId'
  | 'attackedPlayerId'
  | 'attackDefender'
  | 'attackedWatcher'
  | 'stationPower'
  | 'sacrificedPower'
  | 'sacrificedToughness'
  | 'sacrificedManaValue'
  | 'sacrificedLegendary'
  | 'sacrificedCardTypes'
  | 'costObject'
  | 'sourceCountersTotal'
  | 'discardedThisWay'
  | 'triggerObjectId'
  | 'eventObjectId'
  | 'eventObjectDestinationId'
  | 'triggerObjectFacts'
  | 'resolvingOptionalCostCounts'
  | 'x'
  | 'convokedByIds'
>;

/**
 * `artifactsToGraveyards`: artifacts put into graveyards from the battlefield (Anzrag's Rampage).
 * `cardsToYourGraveyard`: cards put into yours from your hand or library (Welcome the Dead).
 */
export type TurnTally = 'artifactsToGraveyards' | 'cardsToYourGraveyard';

export type Value =
  | { kind: 'const'; n: number }
  /** Number of card types among cards in all graveyards (Tarmogoyf, CR 208.2b). */
  | { kind: 'cardTypesInAllGraveyards' }
  | { kind: 'cardTypesInYourGraveyard' }
  /** "there are five or more mana values among cards in your graveyard" (Tainted Indulgence). */
  | { kind: 'manaValuesInYourGraveyard' }
  /** "card types among cards in your opponents' graveyards" (Nighthawk Scavenger). */
  | { kind: 'cardTypesInOpponentsGraveyards' }
  /** `of` plus a constant, e.g. Tarmogoyf's toughness = types + 1. */
  | { kind: 'plus'; of: Value; n: number }
  /** "… minus N" (Ivory Tower), never below zero (CR 107.1b). */
  | { kind: 'minus'; of: Value; n: number }
  | { kind: 'negate'; of: Value }
  /** `of` multiplied — Thrakkus's "double the power of each Dragon". */
  | { kind: 'times'; of: Value; n: number }
  /** "The number of creatures you control plus the number of Foods you control" (Hobbit's Sting). */
  /**
   * `how`: "… or …, whichever is greater" (Prophet of the Scarab) and "the difference between … and
   * …" (Jaws of Defeat) instead of the total.
   */
  | { kind: 'sum'; of: Value; addend: Value; how?: 'greater' | 'difference' }
  /** Opponents with more, or less, life than you (Beza, Great Unclean One). */
  | { kind: 'opponentsWithLife'; than: 'more' | 'less' }
  /** Named counters the event's player has, such as rad counters (Vexing Radgull). */
  | { kind: 'eventPlayerCounters'; counter: string }
  /** The card types, or greatest mana value, among cards discarded earlier in this resolution. */
  | {
      kind: 'discardedThisWay';
      /** `ofType`: how many had the card type `type` (Reckless Handling). */
      measure: 'cardTypes' | 'greatestManaValue' | 'ofType';
      type?: string;
    }
  /** "2ˣ" (Mathemagics). */
  | { kind: 'powerOfTwo'; of: Value }
  /** "For each card you've discarded this turn" (Change of Fortune). */
  | { kind: 'cardsDiscardedThisTurn' }
  /** "Each +1/+1 counter you've put on creatures under your control this turn" (Iridescent Hornbeetle). */
  | { kind: 'plusCountersYouPutOnYours' }
  /** A count kept for the turn (see `turnTally`). */
  | { kind: 'turnTally'; tally: TurnTally }
  /** "Half the number of Zombies you control, rounded down" (Endless Ranks of the Dead). */
  | {
      kind: 'half';
      of: Value;
      round: 'up' | 'down';
      /** "A third of their life" (Dire Fleet Ravager): divided by 3 instead of 2. */
      by?: 3;
    }
  /**
   * `of` while the condition holds, else 0: "enters with a +1/+1 counter on it if you control a
   * permanent with mana value 4 or greater" (Ascendant Packleader), read as it enters.
   */
  | { kind: 'ifCondition'; condition: Condition; of: Value }
  /** "the number of Dragons you control" / "the number of lands you control". */
  | { kind: 'countPermanents'; selector: Selector; scope: 'you' | 'opponents' | 'all' }
  /**
   * "the number of tapped creatures you control" (Harvest Season). Tapped-ness is deliberately
   * not a selector leaf (see selector.ts), so the tapped filter lives on the value, which is only
   * ever evaluated at resolution, never inside a continuous effect.
   */
  | { kind: 'countTappedPermanents'; selector: Selector; scope: 'you' | 'opponents' | 'all' }
  /** Number of matching permanents controlled by an announced player target. */
  | { kind: 'countPermanentsControlledByTarget'; target: EffectRef; selector: Selector }
  /** Number of Auras you control that are currently attached to creatures. */
  | { kind: 'aurasYouControlAttachedToCreatures' }
  /** "for each Aura attached to it" (Kor Spiritdancer): every Aura on the source, any controller. */
  | {
      kind: 'aurasAttachedToSource';
      /**
       * "for each Equipment attached to it" (Golem-Skin Gauntlets), "for each Aura and Equipment
       * attached to it" (Champion of the Flame); Auras otherwise.
       */
      subtype?: 'Equipment' | 'AuraOrEquipment';
      /**
       * "it" is the creature this Aura or Equipment is attached to (Auramancer's Guise), not the
       * source itself.
       */
      host?: 'attachedTo';
      /** "Other than Animal Friend": filled in by the engine with the Aura granting the ability. */
      exceptId?: string;
    }
  /**
   * Cards matching printed characteristics in a non-battlefield zone. Unlike
   * `countPermanents`, this deliberately uses card-zone candidates: continuous effects do not
   * change cards in graveyards, hands, or libraries.
   */
  | {
      kind: 'countCardsInZone';
      /** `exileAndGraveyard`: "cards you own in exile and in your graveyard" (Huskburster Swarm). */
      zone: CountedZone;
      selector: Selector;
      /** `eventPlayer`: "that player … the number of cards in their hand" (Viseling). */
      owner: 'you' | 'opponents' | 'all' | 'eventPlayer';
    }
  /** Number of distinct colors among permanents controlled by the resolving player. */
  | { kind: 'colorsAmongPermanents' }
  /**
   * "The number of colors among permanents you control and spells you've cast this turn" (First
   * Family): one set of colors over both, the resolving spell included — it was cast this turn.
   */
  | { kind: 'colorsAmongPermanentsAndSpellsCastThisTurn' }
  /**
   * Domain (CR 207.2c ability word): "the number of basic land types among lands you control" —
   * Plains, Island, Swamp, Mountain and Forest (CR 305.6), each counted once however many lands
   * have it, read from the lands as the layers have them now.
   */
  | { kind: 'basicLandTypesAmongLandsYouControl' }
  /** Colored mana symbols in the mana costs of permanents controlled by the resolving player. */
  /** Devotion (CR 700.5); `and` makes it "devotion to red and green" (CR 700.5a). */
  | { kind: 'devotionTo'; color: import('@mtg/shared').Color; and?: import('@mtg/shared').Color }
  /** Number of opponents of the resolving controller. */
  | { kind: 'countOpponents' }
  /** "the greatest toughness among creatures you control" (Last March of the Ents). */
  | { kind: 'greatestToughnessAmong'; selector: Selector; scope: 'you' | 'opponents' | 'all' }
  /** "the greatest power among creatures you control". */
  /** `ofEvent`: only the permanents of the event itself, "among those creatures". */
  | {
      kind: 'greatestPowerAmong';
      selector: Selector;
      scope: 'you' | 'opponents' | 'all';
      ofEvent?: true;
    }
  /** "The greatest power among creature cards in your graveyard" (Carrion Grub); 0 with none. */
  | { kind: 'greatestPowerInYourGraveyard'; selector: Selector }
  /** How far your life total is below your starting life total, never less than 0 (CR 103.4). */
  | { kind: 'lifeBelowStarting' }
  /**
   * "three or more creatures with different powers" (coven, Redemption Choir) / "seven or more
   * lands with different names" (Field of the Dead): how many distinct powers or names the group
   * has. An object with no name shares none (CR 201.2b), so it adds nothing to the count of names.
   */
  | {
      kind: 'differentAmong';
      by: 'power' | 'name' | 'manaValue' | 'creatureType';
      selector: Selector;
      scope: 'you' | 'opponents' | 'all';
    }
  /** "for each poison counter your opponents have" (Phyrexian Swarmlord). */
  /**
   * "+1/+1 counter on creatures you control" (Deepwood Denizen): the counters of one kind, or of
   * every kind, on matching permanents. `players` adds the counters players have (Lumbering
   * Megasloth, CR 122.1).
   */
  | {
      kind: 'countersAmong';
      counter?: string;
      selector: Selector;
      scope: 'you' | 'opponents' | 'all';
      players?: true;
    }
  | { kind: 'poisonCountersOfOpponents' }
  /** "for each poison counter they have" (Whispering Specter): the event player's. */
  | { kind: 'poisonCountersOfEventPlayer' }
  /**
   * "the number of your opponents with four or more cards in hand" (Wolfcaller's Howl); without
   * `n`, "each opponent who has more cards in hand than you" (Wojek Investigator).
   */
  | { kind: 'opponentsWithCardsInHand'; n?: number }
  /** Greatest mana value among permanents matching a selector. */
  | { kind: 'greatestManaValueAmong'; selector: Selector; scope: 'you' | 'opponents' | 'all' }
  /**
   * "the greatest mana value among noncreature permanents you control and noncreature cards in
   * your graveyard" (Dragon Man, Reformed Robot); 0 when there are none.
   */
  | { kind: 'greatestNoncreatureManaValueYouControlOrInGraveyard' }
  /** "the total power of attacking creatures" (Klauth). */
  | { kind: 'totalPowerOfAttackers' }
  /** `ofEvent`: "their total power" (Vulpine Harvester). */
  | {
      kind: 'totalPowerAmong';
      selector: Selector;
      scope: 'you' | 'opponents' | 'all';
      ofEvent?: true;
    }
  /** The X announced for this spell (CR 601.2b). */
  | { kind: 'xValue' }
  /** "three minus X" (Slumbering Trudge), never less than 0 (CR 107.1b). */
  | { kind: 'minusX'; n: number }
  /** "each creature that convoked it" (Ancient Imperiosaur), as the cast spell enters. */
  | { kind: 'creaturesThatConvoked' }
  /** "the greatest number of creatures a player controls" (Investigator's Journal). */
  | { kind: 'mostOnePlayerControls'; selector: Selector }
  /** "The greatest number of creatures you control that have a creature type in common". */
  | { kind: 'mostSharingCreatureType' }
  /** Number of times an optional additional cost was paid for the resolving/entering spell. */
  | {
      kind: 'optionalCostCount';
      mechanic: 'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback';
    }
  /** "that many" / "equal to that damage" — the damage that caused this trigger. */
  | { kind: 'damageDealt' }
  /** "that many" where the trigger aggregated several objects (CR 603.2c). */
  | { kind: 'triggerCount' }
  /**
   * "for each Aura you controlled that was attached to it" (Hateful Eidolon): the trigger
   * object's last-known attached Auras whose controller was this ability's controller.
   */
  | { kind: 'aurasYouControlledAttachedToTriggerObject' }
  /** "equal to that spell's mana value" — the spell that fired a `castsSpell` trigger. */
  | { kind: 'spellManaValue' }
  /** "X is the number of colors that spell is" — read from the trigger's cast event. */
  | { kind: 'spellColorCount' }
  /** "That many" of "a spell with one or more targets" (Voracious Bibliophile). */
  | { kind: 'spellTargetCount' }
  /** "That spell's power" (Eshki), as it was cast. */
  | { kind: 'spellPower' }
  /** "The damage dealt to target opponent this turn" (Knollspine Dragon). */
  | { kind: 'damageDealtToTargetThisTurn'; target: EffectRef }
  /** "The number of creatures you control that share a creature type with it" (Mana Echoes). */
  | { kind: 'creaturesSharingTypeWithTriggerObject' }
  /** "For each creature blocking it" (General Marhault Elsdragon): the event's object. */
  | { kind: 'blockersOfTriggerObject' }
  /**
   * "The total mana value of other spells you've cast this turn" (Call Forth the Tempest): every
   * spell the controller cast this turn except the resolving one (CR 202.3).
   */
  | { kind: 'manaValueOfOtherSpellsCastThisTurn' }
  | { kind: 'manaSpent' }
  | { kind: 'treasureManaSpent' }
  /** "Each mana from an artifact source spent to cast it" (Coin of Mastery). */
  | { kind: 'artifactManaSpent' }
  /** "The amount of {S} spent to cast this spell" (Graven Lore), CR 107.4h. */
  | { kind: 'snowManaSpent' }
  /** "The number of colors of mana spent to cast this spell" (Painful Truths, Pentad Prism). */
  | { kind: 'colorsOfManaSpent' }
  | { kind: 'blackManaSpent' }
  | { kind: 'redManaSpent' }
  | { kind: 'desertManaSpent' }
  | { kind: 'energyPaid' }
  /** "Equal to the result": the die a `rollDie` earlier in this resolution rolled (CR 706). */
  | { kind: 'dieRolled' }
  /** "the damage dealt this way": damage an earlier instruction of this resolution dealt. */
  | { kind: 'damageDealtThisWay' }
  /**
   * "the amount of excess damage dealt to that creature this way" (Hell to Pay): of the damage
   * this resolution's source dealt so far, what exceeded lethal damage (CR 120.10).
   */
  | { kind: 'excessDamageDealtThisWay' }
  /**
   * "For each creature destroyed this way" (Fumigate): the permanents a `destroyEach` earlier in
   * this resolution put into a graveyard, optionally only those its controller controlled
   * ("creatures you controlled that were destroyed this way", Kaya's Wrath) or nontoken ones
   * (Blood Money), as they last existed on the battlefield (CR 608.2h).
   */
  | {
      kind: 'destroyedThisWay';
      controlledByYou?: true;
      nontoken?: true;
      creature?: true;
      /** "If that creature **dies** this way" (Saw in Half): not one exiled instead. */
      died?: true;
    }
  /**
   * "The number of [creature] cards exiled this way" (Sunfall, Crypt Incursion): what the latest
   * exiling effect of this resolution exiled.
   */
  | { kind: 'exiledThisWay'; creature?: true }
  /**
   * "The number of creatures that died under your control this turn" (Liliana's Standard Bearer),
   * "each nontoken creature put into your graveyard from the battlefield this turn" (Caller of the
   * Claw): the turn's records, as the creatures last existed.
   */
  | {
      kind: 'turnHistoryCount';
      /** `created`: "tokens you created this turn" (Thalisse). */
      event: 'died' | 'entered' | 'created';
      selector: Selector;
      who: 'yourControl' | 'yourGraveyard';
    }
  | { kind: 'energyAvailable' }
  /** Power of the creature tapped to pay a Station activation cost, captured at announcement. */
  | { kind: 'stationPower' }
  /** "the sacrificed creature's power": read from the scope, set when the cost was paid. */
  | { kind: 'sacrificedPower' }
  | { kind: 'sacrificedToughness' }
  | { kind: 'sacrificedManaValue' }
  /** 1 if the permanent sacrificed as a cost was legendary, 0 if not (Nasty End). */
  | { kind: 'sacrificedLegendary' }
  /** "card types among the sacrificed permanents" (Baba Lysaga). */
  | { kind: 'sacrificedCardTypes' }
  | { kind: 'countersOnSelf'; counter: string }
  /** The counters on one permanent, named as a token is made (Gutter Grime's Oozes); 0 once it's gone. */
  | { kind: 'countersOnObject'; objectId: string; counter: string }
  /** Total number of counters of every kind on the source permanent. */
  | { kind: 'allCountersOnSelf' }
  /** "The amount of damage dealt to it this turn" (Tangled Colony), the source as it last was. */
  | { kind: 'damageTakenBySource' }
  | { kind: 'countersOnTarget'; target: EffectRef; counter: string }
  /** "Where X is that artifact's mana value" (Hoard-Smelter Dragon) — the target's mana value. */
  | { kind: 'manaValueOfTarget'; target: EffectRef }
  /** `target`: "each time they've cast a commander" (Commander's Insight), the targeted player. */
  | { kind: 'commanderCastCount'; player?: 'you'; target?: EffectRef }
  /** Number of distinct colors in the controller's commanders' color identity. */
  | { kind: 'commanderIdentityColorCount' }
  /** Among the commanders the player owns on the battlefield or in the command zone (Visions of Glory). */
  /** `anyZone`: "among your commanders" (Cactus Preserve), wherever each one is. */
  | { kind: 'greatestCommanderManaValue'; anyZone?: true }
  | { kind: 'lifeTotal'; scope?: 'you' | 'eventPlayer' }
  | { kind: 'countOpponentsWithFewerCreatures' }
  /** "The number of opponents who control more lands than you" (Priest of the Blessed Graf). */
  /** `atLeast`: "at least two more lands than you" (Surveyor's Scope). */
  | { kind: 'opponentsControllingMore'; selector: Selector; orAsMany?: true; atLeast?: number }
  /**
   * "Each opponent who drew two or more cards this turn", "… who had two or more lands enter the
   * battlefield under their control this turn" (Smuggler's Share): how many of them did.
   */
  | { kind: 'opponentsThisTurn'; event: 'cardsDrawn' | 'landsEntered'; atLeast: number }
  /** "For each of its colors" about a target, as it last was (Breathe Your Last, CR 608.2h). */
  | { kind: 'colorsOfTarget'; target: EffectRef }
  /** "The number of Curses attached to them" (Curse of Thirst): the trigger's player. */
  | { kind: 'cursesOnEventPlayer' }
  /** "Cards put into their graveyard from anywhere this turn" (Fraying Sanity): the event player's. */
  | { kind: 'cardsIntoGraveyardThisTurn' }
  /** "Untapped lands they controlled at the beginning of this turn" (Power Surge): the same. */
  | { kind: 'untappedLandsAtTurnStart' }
  /**
   * "Instant and sorcery spells cast before that spell this turn" (Sentinel Tower), by anyone:
   * fixed as the spell is cast.
   */
  | { kind: 'spellsCastBeforeThisOne'; filter: Selector }
  /** "That card's mana value", about the card a `revealTopThen` just revealed (Baneful Omen). */
  | { kind: 'revealedManaValue' }
  | { kind: 'creaturesDiedThisTurn' }
  | { kind: 'powerOfSource' }
  /**
   * How many times the AFFECTED creature has attacked this turn (Moraug): a layer Value read once
   * per object the static applies to, counting declared attacks only.
   */
  | { kind: 'timesAttackedThisTurn' }
  /**
   * "For each other creature [on the battlefield / you control] that shares a creature type with
   * it" (Coat of Arms, Stoneforge Masterwork): counted afresh for each object the static affects.
   */
  | { kind: 'othersSharingCreatureType'; scope: 'you' | 'all' }
  /** "For each of its colors" (Knight of New Alara): the affected object's own colors. */
  | { kind: 'colorsOfAffected' }
  /** "Base power and toughness each equal to its mana value" (Starfield of Nyx, Opalescence). */
  | { kind: 'manaValueOfAffected' }
  /** "The number of cards you've drawn this turn" (Knowledge Is Power). */
  | { kind: 'cardsDrawnThisTurn' }
  | { kind: 'toughnessOfSource' }
  /** Current power of an announced permanent target at resolution. */
  | { kind: 'powerOfTarget'; target: EffectRef }
  /** "You lose life equal to that creature's toughness" (Vendetta): last known once it has left. */
  | { kind: 'toughnessOfTarget'; target: EffectRef }
  | { kind: 'opponentsLostLifeThisTurn' }
  /**
   * The most life any one of the named players lost this turn, each player's losses summed
   * (CR 119.3): "if an opponent lost 3 or more life this turn".
   */
  | { kind: 'mostLifeLostThisTurn'; who: 'you' | 'opponents' | 'players' }
  /** Total life the controller gained this turn (CR 119.10; The Gaffer, Angelic Accord). */
  | { kind: 'lifeGainedThisTurn' }
  /** 1 if the controller lost life this turn, else 0 (Starlit Soothsayer's "gained or lost"). */
  | { kind: 'youLostLifeThisTurn' }
  | { kind: 'powerOfTriggerObject' }
  /** "that creature's toughness" in a trigger watching another object, as it last existed. */
  | { kind: 'toughnessOfTriggerObject' }
  /** The mana value of the object whose event triggered this, as it last existed ("lesser …"). */
  | { kind: 'manaValueOfTriggerObject' }
  | { kind: 'cardsInTargetHand'; target: EffectRef }
  /** "The number of cards in that player's graveyard" (Keening Stone). */
  | { kind: 'cardsInTargetGraveyard'; target: EffectRef; filter?: Selector }
  /**
   * "Each other attacking creature that shares a creature type with it" (Shared Animosity): with
   * the event's object, as this ability resolves.
   */
  | { kind: 'attackersSharingTypeWithTriggerObject' }
  /** "The total life lost by all players this turn" (Tainted Sigil), or by your opponents (Florian). */
  | { kind: 'totalLifeLostThisTurn'; who?: 'opponents' }
  /** "The number of cards they've drawn this turn" of a targeted player (Cerebral Vortex). */
  | { kind: 'cardsDrawnThisTurnByTarget'; target: EffectRef }
  | { kind: 'tappedCreaturesControlledByTarget'; target: EffectRef }
  | { kind: 'attackingCreatures' }
  /**
   * Spells the controller cast this turn, or the event's player ("each spell they've cast this
   * turn", Rug of Smothering), optionally only those `filter` matches ("noncreature spells",
   * Magebane Lizard), as they were cast. The spell that fired the trigger is one of them.
   */
  | { kind: 'spellsCastThisTurn'; player?: 'eventPlayer'; filter?: Selector }
  /**
   * "the number of creatures in your party" (CR 700.8): the most creatures you control that can
   * fill distinct Cleric, Rogue, Warrior and Wizard slots, one creature to a slot (0 to 4).
   */
  | { kind: 'partySize' }
  | { kind: 'countersOnTriggerObject'; counter: string };

/** The zones `countCardsInZone` counts, one player's cards at a time. */
/** 2 to the `n`th power, capped far above anything a game can count to. */
export const powerOfTwo = (n: number): number => 2 ** Math.min(30, Math.max(0, n));

export type CountedZone = 'graveyard' | 'hand' | 'library' | 'exileAndGraveyard';

/**
 * The cards `player` has in a counted zone. A card exiled face down has no characteristics a
 * player may read (CR 406.3), so it matches nothing and is left out.
 */
export function cardsInCountedZone(
  ctx: GameContext,
  player: EnginePlayerState,
  zone: CountedZone,
): readonly EngineCardObject[] {
  if (zone !== 'exileAndGraveyard') return player[zone];
  const exiled = ctx.state.exile.filter(
    (card) => card.ownerId === player.id && card.exiledFaceDown !== true,
  );
  return [...exiled, ...player.graveyard];
}

/** How far a player's life total is below their starting life total, 0 when it isn't. */
export function lifeBelowStarting(ctx: GameContext, playerId: PlayerId): number {
  const life = ctx.state.players.find((player) => player.id === playerId)?.life ?? STARTING_LIFE;
  return Math.max(0, STARTING_LIFE - life);
}

export const constant = (n: number): Value => ({ kind: 'const', n });

/** Two amounts taken together as a `sum` value says. */
export const combined = (a: number, b: number, how?: 'greater' | 'difference'): number =>
  how === 'greater' ? Math.max(a, b) : how === 'difference' ? Math.abs(a - b) : a + b;

export const halfOf = (n: number, round: 'up' | 'down', by = 2): number =>
  round === 'up' ? Math.ceil(n / by) : Math.floor(n / by);

/**
 * The card types a card can have, for graveyard-type counting (CR 205.2a). Kindred was named
 * Tribal on older cards; both count as the one type.
 */
const CARD_TYPES = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Instant',
  'Kindred',
  'Land',
  'Planeswalker',
  'Sorcery',
] as const;
const cardType = (type: string): string => (type === 'Tribal' ? 'Kindred' : type);

/**
 * Does evaluating this read game state outside the permanent itself? Used by the layer cache
 * to decide whether graveyard contents belong in its key (ADR 0007).
 */
export function isDynamicValue(value: Value): boolean {
  switch (value.kind) {
    case 'const':
      return false;
    case 'plus':
    case 'minus':
    case 'negate':
    case 'times':
    case 'half':
    case 'powerOfTwo':
      return isDynamicValue(value.of);
    case 'sum':
      return isDynamicValue(value.of) || isDynamicValue(value.addend);
    case 'cardTypesInAllGraveyards':
    case 'cardTypesInYourGraveyard':
    case 'manaValuesInYourGraveyard':
    case 'cardTypesInOpponentsGraveyards':
    case 'greatestPowerInYourGraveyard':
    case 'lifeBelowStarting':
    case 'greatestNoncreatureManaValueYouControlOrInGraveyard':
    case 'countPermanents':
    case 'countTappedPermanents':
    case 'countPermanentsControlledByTarget':
    case 'aurasYouControlAttachedToCreatures':
    case 'aurasAttachedToSource':
    case 'countCardsInZone':
    case 'colorsAmongPermanents':
    case 'colorsAmongPermanentsAndSpellsCastThisTurn':
    case 'basicLandTypesAmongLandsYouControl':
    case 'devotionTo':
    case 'countOpponents':
    case 'greatestToughnessAmong':
    case 'greatestPowerAmong':
    case 'differentAmong':
    case 'countersAmong':
    case 'poisonCountersOfOpponents':
    case 'poisonCountersOfEventPlayer':
    case 'opponentsWithCardsInHand':
    case 'greatestManaValueAmong':
    case 'totalPowerOfAttackers':
    case 'totalPowerAmong':
    case 'xValue':
    case 'minusX':
    case 'creaturesThatConvoked':
    case 'mostOnePlayerControls':
    case 'mostSharingCreatureType':
    case 'optionalCostCount':
    case 'damageDealt':
    case 'triggerCount':
    case 'aurasYouControlledAttachedToTriggerObject':
    case 'creaturesSharingTypeWithTriggerObject':
    case 'blockersOfTriggerObject':
    case 'spellManaValue':
    case 'spellColorCount':
    case 'spellTargetCount':
    case 'spellPower':
    case 'damageDealtToTargetThisTurn':
    case 'manaSpent':
    case 'artifactManaSpent':
    case 'treasureManaSpent':
    case 'snowManaSpent':
    case 'colorsOfManaSpent':
    case 'blackManaSpent':
    case 'redManaSpent':
    case 'desertManaSpent':
    case 'energyPaid':
    case 'dieRolled':
    case 'damageDealtThisWay':
    case 'excessDamageDealtThisWay':
    case 'destroyedThisWay':
    case 'exiledThisWay':
    case 'turnHistoryCount':
    case 'energyAvailable':
    case 'stationPower':
    case 'sacrificedPower':
    case 'sacrificedToughness':
    case 'sacrificedManaValue':
    case 'sacrificedLegendary':
    case 'sacrificedCardTypes':
    case 'countersOnObject':
    case 'countersOnSelf':
    case 'allCountersOnSelf':
    case 'damageTakenBySource':
    case 'countersOnTarget':
    case 'manaValueOfTarget':
    case 'commanderCastCount':
    case 'commanderIdentityColorCount':
    case 'greatestCommanderManaValue':
    case 'lifeTotal':
    case 'countOpponentsWithFewerCreatures':
    case 'creaturesDiedThisTurn':
    case 'timesAttackedThisTurn':
    case 'othersSharingCreatureType':
    case 'colorsOfAffected':
    case 'manaValueOfAffected':
    case 'cardsDrawnThisTurn':
    case 'cardsDiscardedThisTurn':
    case 'plusCountersYouPutOnYours':
    case 'turnTally':
    case 'ifCondition':
    case 'powerOfSource':
    case 'toughnessOfSource':
    case 'powerOfTarget':
    case 'toughnessOfTarget':
    case 'opponentsLostLifeThisTurn':
    case 'mostLifeLostThisTurn':
    case 'lifeGainedThisTurn':
    case 'youLostLifeThisTurn':
    case 'powerOfTriggerObject':
    case 'toughnessOfTriggerObject':
    case 'manaValueOfTriggerObject':
    case 'cardsInTargetHand':
    case 'cardsInTargetGraveyard':
    case 'attackersSharingTypeWithTriggerObject':
    case 'totalLifeLostThisTurn':
    case 'cardsDrawnThisTurnByTarget':
    case 'opponentsControllingMore':
    case 'opponentsThisTurn':
    case 'opponentsWithLife':
    case 'eventPlayerCounters':
    case 'discardedThisWay':
    case 'colorsOfTarget':
    case 'cursesOnEventPlayer':
    case 'cardsIntoGraveyardThisTurn':
    case 'untappedLandsAtTurnStart':
    case 'spellsCastBeforeThisOne':
    case 'revealedManaValue':
    case 'tappedCreaturesControlledByTarget':
    case 'attackingCreatures':
    case 'spellsCastThisTurn':
    case 'partySize':
    case 'manaValueOfOtherSpellsCastThisTurn':
    case 'countersOnTriggerObject':
      return true;
    default:
      return assertNever(value, 'isDynamicValue');
  }
}

/**
 * True when the layer engine (`evaluateValue`) can answer this value from the board and the
 * static's controller. A static ability whose value it cannot answer would throw as layers are
 * applied, so the grammar refuses such a static rather than reporting it modeled.
 */
export function layerEvaluable(value: Value): boolean {
  switch (value.kind) {
    case 'plus':
    case 'minus':
    case 'negate':
    case 'times':
    case 'half':
    case 'powerOfTwo':
      return layerEvaluable(value.of);
    case 'sum':
      return layerEvaluable(value.of) && layerEvaluable(value.addend);
    case 'lifeTotal':
      return value.scope !== 'eventPlayer';
    case 'const':
    case 'cardTypesInAllGraveyards':
    case 'cardTypesInYourGraveyard':
    case 'manaValuesInYourGraveyard':
    case 'greatestNoncreatureManaValueYouControlOrInGraveyard':
    case 'cardTypesInOpponentsGraveyards':
    case 'greatestPowerInYourGraveyard':
    case 'lifeBelowStarting':
    case 'timesAttackedThisTurn':
    case 'othersSharingCreatureType':
    case 'colorsOfAffected':
    case 'manaValueOfAffected':
    case 'cardsDrawnThisTurn':
    case 'cardsDiscardedThisTurn':
    case 'countersOnObject':
    case 'plusCountersYouPutOnYours':
    case 'turnTally':
    case 'countersOnSelf':
    case 'allCountersOnSelf':
    case 'damageTakenBySource':
    case 'greatestManaValueAmong':
    case 'countPermanents':
    case 'colorsAmongPermanents':
    case 'countCardsInZone':
    case 'aurasYouControlAttachedToCreatures':
    case 'aurasAttachedToSource':
    case 'devotionTo':
    case 'commanderCastCount':
    case 'commanderIdentityColorCount':
      return true;
    default:
      return false;
  }
}

/** Whether an attachment with these subtypes is one `aurasAttachedToSource` counts. */
export function isCountedAttachment(
  value: Extract<Value, { kind: 'aurasAttachedToSource' }>,
  subtypes: readonly string[],
): boolean {
  return value.subtype === 'AuraOrEquipment'
    ? subtypes.includes('Aura') || subtypes.includes('Equipment')
    : subtypes.includes(value.subtype ?? 'Aura');
}

/**
 * True when a mana ability can use this value as its amount ("Add {G} for each creature you
 * control"). A mana ability has no resolving ability's scope: `resolveDynamicAmount` answers the
 * amount from the board, the source's controller and the source's counters, and nothing else.
 * `powerOfSource` is the source permanent's own power (Marwyn, the Nurturer).
 * Any other value would throw when the engine lists the player's mana sources.
 */
export function manaAmountEvaluable(value: Value): boolean {
  switch (value.kind) {
    case 'plus':
    case 'minus':
    case 'negate':
    case 'times':
    case 'half':
    case 'powerOfTwo':
      return manaAmountEvaluable(value.of);
    case 'sum':
      return manaAmountEvaluable(value.of) && manaAmountEvaluable(value.addend);
    case 'lifeTotal':
      return value.scope !== 'eventPlayer';
    // "Add {B} for each black creature card in your graveyard" (Crypt of Agadeem).
    case 'countCardsInZone':
      return value.owner !== 'eventPlayer';
    case 'const':
    case 'cardTypesInAllGraveyards':
    case 'cardTypesInYourGraveyard':
    case 'manaValuesInYourGraveyard':
    case 'cardTypesInOpponentsGraveyards':
    case 'countersOnSelf':
    case 'countPermanents':
    case 'devotionTo':
    case 'commanderCastCount':
    case 'commanderIdentityColorCount':
    case 'powerOfSource':
      return true;
    default:
      return false;
  }
}

/** True when this value needs a resolving ability's scope, so the layer engine cannot answer it. */
export function needsScope(value: Value): boolean {
  switch (value.kind) {
    case 'const':
    case 'cardTypesInAllGraveyards':
      return false;
    case 'plus':
    case 'minus':
    case 'negate':
    case 'times':
    case 'half':
    case 'powerOfTwo':
      return needsScope(value.of);
    case 'sum':
      return needsScope(value.of) || needsScope(value.addend);
    case 'cardTypesInYourGraveyard':
    case 'manaValuesInYourGraveyard':
    case 'cardTypesInOpponentsGraveyards':
    case 'greatestPowerInYourGraveyard':
    case 'lifeBelowStarting':
    case 'greatestNoncreatureManaValueYouControlOrInGraveyard':
    case 'countPermanents':
    case 'countTappedPermanents':
    case 'countPermanentsControlledByTarget':
    case 'aurasYouControlAttachedToCreatures':
    case 'aurasAttachedToSource':
    case 'countCardsInZone':
    case 'colorsAmongPermanents':
    case 'colorsAmongPermanentsAndSpellsCastThisTurn':
    case 'basicLandTypesAmongLandsYouControl':
    case 'devotionTo':
    case 'countOpponents':
    case 'greatestToughnessAmong':
    case 'greatestPowerAmong':
    case 'differentAmong':
    case 'countersAmong':
    case 'poisonCountersOfOpponents':
    case 'poisonCountersOfEventPlayer':
    case 'opponentsWithCardsInHand':
    case 'greatestManaValueAmong':
    case 'totalPowerOfAttackers':
    case 'totalPowerAmong':
    case 'xValue':
    case 'minusX':
    case 'creaturesThatConvoked':
    case 'mostOnePlayerControls':
    case 'mostSharingCreatureType':
    case 'optionalCostCount':
    case 'damageDealt':
    case 'triggerCount':
    case 'aurasYouControlledAttachedToTriggerObject':
    case 'creaturesSharingTypeWithTriggerObject':
    case 'blockersOfTriggerObject':
    case 'spellManaValue':
    case 'spellColorCount':
    case 'spellTargetCount':
    case 'spellPower':
    case 'damageDealtToTargetThisTurn':
    case 'manaSpent':
    case 'artifactManaSpent':
    case 'treasureManaSpent':
    case 'snowManaSpent':
    case 'colorsOfManaSpent':
    case 'blackManaSpent':
    case 'redManaSpent':
    case 'desertManaSpent':
    case 'energyPaid':
    case 'dieRolled':
    case 'damageDealtThisWay':
    case 'excessDamageDealtThisWay':
    case 'destroyedThisWay':
    case 'exiledThisWay':
    case 'turnHistoryCount':
    case 'energyAvailable':
    case 'stationPower':
    case 'sacrificedPower':
    case 'sacrificedToughness':
    case 'sacrificedManaValue':
    case 'sacrificedLegendary':
    case 'sacrificedCardTypes':
    case 'countersOnObject':
    case 'countersOnSelf':
    case 'allCountersOnSelf':
    case 'damageTakenBySource':
    case 'countersOnTarget':
    case 'manaValueOfTarget':
    case 'commanderCastCount':
    case 'commanderIdentityColorCount':
    case 'greatestCommanderManaValue':
    case 'lifeTotal':
    case 'countOpponentsWithFewerCreatures':
    case 'creaturesDiedThisTurn':
    case 'timesAttackedThisTurn':
    case 'othersSharingCreatureType':
    case 'colorsOfAffected':
    case 'manaValueOfAffected':
    case 'cardsDrawnThisTurn':
    case 'cardsDiscardedThisTurn':
    case 'plusCountersYouPutOnYours':
    case 'turnTally':
    case 'ifCondition':
    case 'powerOfSource':
    case 'toughnessOfSource':
    case 'powerOfTarget':
    case 'toughnessOfTarget':
    case 'opponentsLostLifeThisTurn':
    case 'mostLifeLostThisTurn':
    case 'lifeGainedThisTurn':
    case 'youLostLifeThisTurn':
    case 'powerOfTriggerObject':
    case 'toughnessOfTriggerObject':
    case 'manaValueOfTriggerObject':
    case 'cardsInTargetHand':
    case 'cardsInTargetGraveyard':
    case 'attackersSharingTypeWithTriggerObject':
    case 'totalLifeLostThisTurn':
    case 'cardsDrawnThisTurnByTarget':
    case 'opponentsControllingMore':
    case 'opponentsThisTurn':
    case 'opponentsWithLife':
    case 'eventPlayerCounters':
    case 'discardedThisWay':
    case 'colorsOfTarget':
    case 'cursesOnEventPlayer':
    case 'cardsIntoGraveyardThisTurn':
    case 'untappedLandsAtTurnStart':
    case 'spellsCastBeforeThisOne':
    case 'revealedManaValue':
    case 'tappedCreaturesControlledByTarget':
    case 'attackingCreatures':
    case 'spellsCastThisTurn':
    case 'partySize':
    case 'manaValueOfOtherSpellsCastThisTurn':
    case 'countersOnTriggerObject':
      return true;
    default:
      return assertNever(value, 'needsScope');
  }
}

/** Number of card types among cards in all graveyards (CR 208.2b). */
export function cardTypesInAllGraveyards(ctx: GameContext, owner?: PlayerId): number {
  const present = new Set<string>();
  for (const player of ctx.state.players) {
    if (owner !== undefined && player.id !== owner) continue;
    for (const card of player.graveyard) {
      const def = ctx.defs.get(card.oracleId);
      if (def === undefined) continue;
      for (const t of offBattlefieldTypes(ctx, def.types, card.ownerId).map(cardType)) {
        if ((CARD_TYPES as readonly string[]).includes(t)) present.add(t);
      }
    }
  }
  return present.size;
}

/**
 * Card types among cards in the graveyards of `controllerId`'s opponents, counted once across all
 * of them. A player who has left the game is no longer an opponent (CR 800.4a).
 */
export function cardTypesInOpponentsGraveyards(ctx: GameContext, controllerId: PlayerId): number {
  const present = new Set<string>();
  for (const player of ctx.state.players) {
    if (player.id === controllerId || player.hasLost) continue;
    for (const card of player.graveyard) {
      const def = ctx.defs.get(card.oracleId);
      if (def === undefined) continue;
      for (const t of offBattlefieldTypes(ctx, def.types, card.ownerId).map(cardType)) {
        if ((CARD_TYPES as readonly string[]).includes(t)) present.add(t);
      }
    }
  }
  return present.size;
}

/**
 * Devotion to one or two colours (CR 700.5, 700.5a): the mana symbols in the mana costs of
 * permanents you control that are any of those colours. A hybrid or Phyrexian symbol counts once
 * if any of its colours is one of them. Costs are copiable values read off the definitions (a
 * copy's `oracleId` is its copied definition), so this needs no layer pass. A face-down
 * permanent and a transformed permanent's back face have no mana cost.
 */
export function devotionTo(
  ctx: GameContext,
  controllerId: PlayerId,
  colors: Color | readonly Color[],
): number {
  const counted: readonly Color[] = typeof colors === 'string' ? [colors] : colors;
  let total = 0;
  for (const perm of ctx.state.battlefield) {
    if (perm.controllerId !== controllerId || perm.faceDown === true || perm.transformed) continue;
    const def = ctx.defs.get(perm.oracleId);
    const cost =
      def === undefined
        ? null
        : selectedPermanentDefinition(def, perm.face, perm.unlockedDoors).manaCost;
    if (cost == null) continue;
    for (const color of counted) total += cost.colored[color];
    for (const pip of cost.hybrid ?? []) if (pip.some((c) => counted.includes(c))) total += 1;
    for (const pip of cost.phyrexian ?? []) if (counted.includes(pip)) total += 1;
  }
  return total;
}

/**
 * Board-only evaluation, for the layer engine. See the module comment for what it refuses.
 *
 * `scope` is deliberately narrower than a resolving ability's full `ValueScope` — just the
 * static effect's source controller, which the layer engine always has on hand (CR 613's
 * "you" for a static ability is its controller) and which costs nothing to read: unlike `x`,
 * `damageDealt`, or `targets`, it is not tied to one resolution and does not go stale between
 * layer passes.
 */
export type LayerValueScope = Pick<ValueScope, 'controllerId' | 'countPermanents'> & {
  sourceCounters?: Readonly<Record<string, number>>;
  /** For `countersOnObject`: that permanent's counters of one kind, 0 when it's gone. */
  countersOnObject?: (objectId: string, counter: string) => number;
  /** A mana ability's own source's power; the layer engine never offers it (CR 613.8). */
  sourcePower?: () => number;
  /** For `timesAttackedThisTurn`: the count of the one object the effect is being applied to. */
  affectedTimesAttacked?: number;
  /** For `othersSharingCreatureType`: other creatures sharing a type with that one object. */
  affectedSharesCreatureType?: (scope: 'you' | 'all') => number;
  /** For `colorsOfAffected`: how many colors that one object has. */
  affectedColors?: number;
  /** For `manaValueOfAffected`: that one object's mana value. */
  affectedManaValue?: number;
  greatestManaValueAmong?: (selector: Selector, scope: 'you' | 'opponents' | 'all') => number;
  countAurasYouControlAttachedToCreatures?: () => number;
  countCardsInZone?: (
    zone: CountedZone,
    selector: Selector,
    owner: 'you' | 'opponents' | 'all' | 'eventPlayer',
  ) => number;
  countAurasAttachedToSource?: (value: Extract<Value, { kind: 'aurasAttachedToSource' }>) => number;
  /** Carrion Grub: cards in the graveyard, which no layer changes. */
  greatestPowerInYourGraveyard?: (selector: Selector) => number;
  /** Dragon Man: noncreature permanents read as the layers have them so far (CR 613.8a). */
  greatestNoncreatureManaValue?: () => number;
};

export function evaluateValue(ctx: GameContext, value: Value, scope?: LayerValueScope): number {
  gameStateRead();
  switch (value.kind) {
    case 'const':
      return value.n;
    case 'plus':
      return evaluateValue(ctx, value.of, scope) + value.n;
    case 'minus':
      return Math.max(0, evaluateValue(ctx, value.of, scope) - value.n);
    case 'negate':
      return -evaluateValue(ctx, value.of, scope);
    case 'times':
      return evaluateValue(ctx, value.of, scope) * value.n;
    case 'half':
      return halfOf(evaluateValue(ctx, value.of, scope), value.round, value.by);
    case 'powerOfTwo':
      return powerOfTwo(evaluateValue(ctx, value.of, scope));
    case 'sum':
      return combined(
        evaluateValue(ctx, value.of, scope),
        evaluateValue(ctx, value.addend, scope),
        value.how,
      );
    case 'turnTally':
      return scope === undefined ? 0 : turnTally(ctx, value.tally, scope.controllerId as PlayerId);
    case 'plusCountersYouPutOnYours':
      return (
        ctx.state.turnHistory?.plusCountersOnOwnCreatures?.[scope?.controllerId as PlayerId] ?? 0
      );
    case 'cardsDiscardedThisTurn':
      return (
        ctx.state.players.find((p) => p.id === scope?.controllerId)?.discardedCardsThisTurn ?? 0
      );
    case 'cardTypesInAllGraveyards':
      return cardTypesInAllGraveyards(ctx);
    case 'cardTypesInYourGraveyard':
      if (scope?.controllerId === undefined)
        throw new Error('your graveyard types require a controller');
      return cardTypesInAllGraveyards(ctx, scope.controllerId);
    case 'greatestNoncreatureManaValueYouControlOrInGraveyard':
      if (scope?.greatestNoncreatureManaValue === undefined)
        throw new Error('engine bug: greatest mana value needs a layer evaluation scope');
      return scope.greatestNoncreatureManaValue();
    case 'cardTypesInOpponentsGraveyards':
      if (scope?.controllerId === undefined)
        throw new Error("opponents' graveyard types require a controller");
      return cardTypesInOpponentsGraveyards(ctx, scope.controllerId);
    case 'timesAttackedThisTurn':
      return scope?.affectedTimesAttacked ?? 0;
    case 'othersSharingCreatureType':
      return scope?.affectedSharesCreatureType?.(value.scope) ?? 0;
    case 'colorsOfAffected':
      return scope?.affectedColors ?? 0;
    case 'manaValueOfAffected':
      return scope?.affectedManaValue ?? 0;
    case 'cardsDrawnThisTurn':
      return ctx.state.players.find((p) => p.id === scope?.controllerId)?.cardsDrawnThisTurn ?? 0;
    case 'allCountersOnSelf':
    case 'damageTakenBySource':
      if (scope?.sourceCounters === undefined)
        throw new Error('engine bug: source counters need a layer evaluation scope');
      return Object.values(scope.sourceCounters).reduce((total, count) => total + count, 0);
    case 'greatestManaValueAmong':
      if (scope?.greatestManaValueAmong === undefined)
        throw new Error('engine bug: greatest mana value needs a layer evaluation scope');
      return scope.greatestManaValueAmong(value.selector, value.scope);
    case 'countersOnObject':
      if (scope?.countersOnObject === undefined)
        throw new Error('engine bug: counters on an object need a layer evaluation scope');
      return scope.countersOnObject(value.objectId, value.counter);
    case 'countersOnSelf':
      if (scope?.sourceCounters === undefined) {
        throw new Error('engine bug: source counters need a layer evaluation scope');
      }
      return counterCount(scope.sourceCounters, value.counter);
    case 'powerOfSource':
      if (scope?.sourcePower === undefined)
        throw new Error('engine bug: value powerOfSource needs a mana ability or resolution scope');
      return scope.sourcePower();
    case 'countPermanents':
      if (!scope?.countPermanents) {
        throw new Error('engine bug: value countPermanents needs a layer evaluation scope');
      }
      return scope.countPermanents(value.selector, value.scope);
    case 'countCardsInZone':
      if (scope?.countCardsInZone === undefined)
        throw new Error('engine bug: value countCardsInZone needs a layer evaluation scope');
      return scope.countCardsInZone(value.zone, value.selector, value.owner);
    case 'aurasYouControlAttachedToCreatures':
      if (scope?.countAurasYouControlAttachedToCreatures === undefined) {
        throw new Error('engine bug: attached Aura count needs a layer evaluation scope');
      }
      return scope.countAurasYouControlAttachedToCreatures();
    case 'aurasAttachedToSource':
      if (scope?.countAurasAttachedToSource === undefined) {
        throw new Error(
          'engine bug: Auras-attached-to-source count needs a layer evaluation scope',
        );
      }
      return scope.countAurasAttachedToSource(value);
    case 'devotionTo':
      if (scope?.controllerId === undefined) {
        throw new Error(`engine bug: value "devotionTo" needs a source controller`);
      }
      return devotionTo(
        ctx,
        scope.controllerId,
        value.and === undefined ? value.color : [value.color, value.and],
      );
    case 'commanderCastCount': {
      if (scope?.controllerId === undefined) {
        throw new Error(
          `engine bug: value "commanderCastCount" needs a static effect's source controller`,
        );
      }
      const player = ctx.state.players.find((p) => p.id === scope.controllerId);
      if (!player) return 0;
      return Object.values(player.commanderCastCount).reduce((sum, n) => sum + n, 0);
    }
    case 'greatestPowerInYourGraveyard':
      if (scope?.greatestPowerInYourGraveyard === undefined)
        throw new Error('engine bug: greatest graveyard power needs a layer evaluation scope');
      return scope.greatestPowerInYourGraveyard(value.selector);
    case 'lifeBelowStarting':
      if (scope?.controllerId === undefined)
        throw new Error("engine bug: a layer life total needs the static effect's controller");
      return lifeBelowStarting(ctx, scope.controllerId);
    case 'lifeTotal': {
      // "where X is your life total" (Death's Shadow): the static's controller's life, read by
      // the layer engine like any other board fact (CR 613's "you" is its controller).
      if (value.scope === 'eventPlayer' || scope?.controllerId === undefined)
        throw new Error("engine bug: a layer life total needs the static effect's controller");
      return ctx.state.players.find((p) => p.id === scope.controllerId)?.life ?? 0;
    }
    case 'commanderIdentityColorCount': {
      if (scope?.controllerId === undefined) {
        throw new Error(
          'engine bug: value "commanderIdentityColorCount" needs a source controller',
        );
      }
      const player = ctx.state.players.find((p) => p.id === scope.controllerId);
      return player?.commanderColorIdentity.length ?? 0;
    }
    // "+1/+1 for each color among permanents you control" (Conqueror's Flail).
    case 'colorsAmongPermanents': {
      const count = scope?.countPermanents;
      if (count === undefined)
        throw new Error('engine bug: counting colors needs a permanent counter');
      return (['W', 'U', 'B', 'R', 'G'] as const).filter(
        (color) => count({ kind: 'color', value: color }, 'you') > 0,
      ).length;
    }
    case 'ifCondition':
    case 'countTappedPermanents':
    case 'countPermanentsControlledByTarget':
    case 'colorsAmongPermanentsAndSpellsCastThisTurn':
    case 'basicLandTypesAmongLandsYouControl':
    case 'countOpponents':
    case 'greatestToughnessAmong':
    case 'greatestPowerAmong':
    case 'differentAmong':
    case 'countersAmong':
    case 'poisonCountersOfOpponents':
    case 'poisonCountersOfEventPlayer':
    case 'opponentsWithCardsInHand':
    case 'totalPowerOfAttackers':
    case 'totalPowerAmong':
    case 'xValue':
    case 'minusX':
    case 'creaturesThatConvoked':
    case 'mostOnePlayerControls':
    case 'mostSharingCreatureType':
    case 'optionalCostCount':
    case 'damageDealt':
    case 'triggerCount':
    case 'aurasYouControlledAttachedToTriggerObject':
    case 'creaturesSharingTypeWithTriggerObject':
    case 'blockersOfTriggerObject':
    case 'spellManaValue':
    case 'spellColorCount':
    case 'spellTargetCount':
    case 'spellPower':
    case 'damageDealtToTargetThisTurn':
    case 'manaSpent':
    case 'artifactManaSpent':
    case 'treasureManaSpent':
    case 'snowManaSpent':
    case 'colorsOfManaSpent':
    case 'blackManaSpent':
    case 'redManaSpent':
    case 'desertManaSpent':
    case 'energyPaid':
    case 'dieRolled':
    case 'damageDealtThisWay':
    case 'excessDamageDealtThisWay':
    case 'destroyedThisWay':
    case 'exiledThisWay':
    case 'turnHistoryCount':
    case 'energyAvailable':
    case 'stationPower':
    case 'sacrificedPower':
    case 'sacrificedToughness':
    case 'manaValuesInYourGraveyard':
    case 'sacrificedManaValue':
    case 'sacrificedLegendary':
    case 'sacrificedCardTypes':
    case 'countersOnTarget':
    case 'manaValueOfTarget':
    case 'countOpponentsWithFewerCreatures':
    case 'creaturesDiedThisTurn':
    case 'toughnessOfSource':
    case 'powerOfTarget':
    case 'toughnessOfTarget':
    case 'opponentsLostLifeThisTurn':
    case 'mostLifeLostThisTurn':
    case 'lifeGainedThisTurn':
    case 'youLostLifeThisTurn':
    case 'powerOfTriggerObject':
    case 'toughnessOfTriggerObject':
    case 'manaValueOfTriggerObject':
    case 'cardsInTargetHand':
    case 'cardsInTargetGraveyard':
    case 'attackersSharingTypeWithTriggerObject':
    case 'totalLifeLostThisTurn':
    case 'cardsDrawnThisTurnByTarget':
    case 'opponentsControllingMore':
    case 'opponentsThisTurn':
    case 'opponentsWithLife':
    case 'eventPlayerCounters':
    case 'discardedThisWay':
    case 'colorsOfTarget':
    case 'cursesOnEventPlayer':
    case 'cardsIntoGraveyardThisTurn':
    case 'untappedLandsAtTurnStart':
    case 'spellsCastBeforeThisOne':
    case 'revealedManaValue':
    case 'tappedCreaturesControlledByTarget':
    case 'attackingCreatures':
    case 'spellsCastThisTurn':
    case 'partySize':
    case 'manaValueOfOtherSpellsCastThisTurn':
    case 'countersOnTriggerObject':
    case 'greatestCommanderManaValue':
      throw new Error(
        `engine bug: value "${value.kind}" needs a resolving ability's scope — use evaluateValueIn`,
      );
    default:
      return assertNever(value, 'layer Value');
  }
}

/** A count kept for the turn, for `playerId` where it's theirs. */
export function turnTally(ctx: GameContext, of: TurnTally, playerId: PlayerId): number {
  return of === 'artifactsToGraveyards'
    ? (ctx.state.turnHistory?.artifactsToGraveyards ?? 0)
    : (ctx.state.turnHistory?.cardsToGraveyardFromHandOrLibrary?.[playerId] ?? 0);
}
