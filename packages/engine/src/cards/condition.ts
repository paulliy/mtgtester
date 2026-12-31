import type { Step } from '@mtg/shared';
import { playerLifeLocked } from '../state/phasing';
import { counterCount } from '../state/counters';
import {
  eventObjectFacts,
  eventObjectState,
  sourceObjectFacts,
  sourceObjectState,
  type ObjectFacts,
} from './source-identity';
import { assertNever } from '../utils/assert-never';
import { controlsGreatestStat, evaluateValueIn } from '../effects/values';
import type { Value, ValueScope } from './value';
/**
 * `Condition` — a predicate over game state, and the counterpart to `Selector` (ADR 0008).
 *
 * A `Selector` answers "which permanents?"; a `Condition` answers "is this true right now?".
 * They compose: most conditions are a *count* over a selector ("you control two or more other
 * lands", "your opponents control eight or more lands"), so the selector grammar is reused
 * verbatim rather than duplicated.
 *
 * Conditions come in two flavors, and the distinction is load-bearing:
 *
 * - **State conditions** are answerable from `GameContext` alone. They must stay pure, because
 *   legal-action generation calls them (an activation restriction like "only if you control a
 *   Dragon" is evaluated while building a decision menu, where yielding is impossible).
 * - **Choice conditions** (`mayPayLife`) ask a player. They can only be evaluated inside a
 *   generator, via `resolveCondition`.
 *
 * `evaluateCondition` therefore throws on a choice condition rather than guessing a default —
 * a silent "no" would make a shockland always enter tapped, which is exactly the kind of quiet
 * misplay the brief forbids (§6.3).
 */

import type { GameGen } from '../decisions';
import { payLife, payManaCost } from '../effects/resolve';
import { emit } from '../log/log';
import {
  allowanceFor,
  attackedPlaneswalker,
  cardZoneCandidate,
  getDefByOracleId,
  manaSourcesFor,
  opponentsOf,
  lifeBudget,
} from '../state/queries';
import { blockedAttackers } from '../state/objects';
import type { GameContext } from '../state/types';
import { canPay, describeManaCost } from '../mana/cost';
import type { ParsedManaCost } from '../mana/cost';
import { computeCharacteristics, selectPermanents } from '../effects/continuous';
import type { Selector, SelectorSource } from './selector';
import { gameStateRead, ofType, selectMatches, tappedState } from './selector';
import { withArticle } from '../present';
import type { PlayerId } from '@mtg/shared';
import type { EnginePermanent, EnginePlayerState } from '../state/types';

/**
 * How a counted condition compares. `'=='` is not decoration: "whenever you draw your **second**
 * card each turn" fires once, on the second draw, and `'>='` would keep firing on the third and
 * fourth. An "or more"/"or greater" phrasing is what asks for `'>='`.
 */
export type Comparison = '>=' | '<=' | '==';

export type Condition =
  | { kind: 'giftPromised' }
  | { kind: 'sourceClassLevel'; cmp: Comparison; n: number }
  | { kind: 'eventPlayerHandSize'; cmp: Comparison; n: number }
  /**
   * "you control two or more other lands" — count the permanents matching `selector` within
   * `scope`, and compare. `scope` narrows *whose* permanents are counted before the selector
   * runs, so a selector that says nothing about control still means the right thing.
   */
  | {
      kind: 'countPermanents';
      selector: Selector;
      scope: 'you' | 'opponents' | 'all';
      cmp: '>=' | '<=';
      n: number;
      /** Leave out the permanent the trigger is about: "five other Mountains" (Valakut). */
      exceptTriggerObject?: true;
    }
  /**
   * "if an opponent controls more lands than you" (Land Tax, Ghirapur Orrery) — a per-opponent
   * comparison, not a total. `countPermanents` with `scope: 'opponents'` cannot express this:
   * it pools every opponent's permanents into one number, so in a four-player game it answers
   * "do the three of them have more between them", which is true almost immediately and for
   * almost any threshold. The printed line asks whether ANY SINGLE opponent is ahead of you.
   */
  | {
      kind: 'opponentControlsMore';
      selector: Selector;
      /** "At least two more lands than you" (Isolated Watchtower); one more when absent. */
      by?: number;
    }
  /** "If an opponent has at least four more cards in hand than you" (Teachings of the Archaics). */
  | { kind: 'opponentHasMoreCardsInHand'; by: number }
  /**
   * "you control three or more lands with the same name" (Endless Atlas, Sceptre of Eternal
   * Glory): some single name is shared by at least `n` lands you control.
   */
  | { kind: 'controlsLandsWithSameName'; n: number }
  /**
   * "If you control a creature with the greatest power among creatures on the battlefield"
   * (High Score), "the creature with the greatest toughness or tied for the greatest toughness"
   * (Abzan Beastmaster): some permanent you control matching `selector` has the greatest value of
   * `stat` among every permanent on the battlefield matching it, ties included. Compared on the
   * real values, negatives too; with none matching on the battlefield, false.
   */
  | { kind: 'controlsGreatest'; selector: Selector; stat: 'power' | 'toughness' | 'manaValue' }
  /** "you have two or more opponents" — counts players still in the game, not permanents. */
  | { kind: 'opponentCount'; cmp: '>=' | '<='; n: number }
  /**
   * "unless a player has 13 or less life" (Razortrap Gorge): some player still in the game has
   * at most `n` life.
   */
  | { kind: 'anyPlayerLifeAtMost'; n: number }
  /** "you may pay 2 life" — a choice, not a fact. Only `resolveCondition` can answer it. */
  | { kind: 'mayPayLife'; n: number }
  /**
   * "you may pay {R}. If you do, ..." (Spit Flame) — a fixed-cost mana payment offered as a
   * choice, distinct from `mayPayLife`: this pays through the normal mana system (taps sources,
   * spends the pool), not straight from life total.
   */
  | { kind: 'mayPayMana'; cost: ParsedManaCost }
  /**
   * "you may reveal a Mountain or Forest card from your hand" (Game Trail and the other
   * "Snarl"/"slow land" cycles) — a choice, and only legal to offer at all when the hand
   * actually contains a qualifying card (CR 701.15a: revealing requires having the card).
   */
  | {
      kind: 'mayRevealCardFromHand';
      subtypes: string[];
      /**
       * The reveal half of "behold a <subtype>" (CR 701.4a: choose one you control or reveal one
       * from your hand), asked for its own sake rather than to have a land enter untapped.
       */
      behold?: true;
    }
  /**
   * "a creature or planeswalker an opponent controlled was dealt excess damage this turn"
   * (Rith, Liberated Primeval). `ctx.state.excessDamageControllerIds` is turn-scoped and
   * records CONTROLLERS, not permanents, so this only asks whether any of them is an opponent.
   */
  | { kind: 'excessDamageDealtTo'; scope: 'opponents' }
  /** "an opponent was dealt 7 or more damage this turn" (Spinerock Knoll). */
  | { kind: 'opponentDealtDamageThisTurn'; minDamage: number }
  /** "a source you controlled dealt 5 or more damage this turn" (Dragon Cultist): one source. */
  | { kind: 'sourceYouControlledDealtDamageThisTurn'; minDamage: number }
  | { kind: 'opponentDiscardedThisTurn' }
  /** "an opponent was dealt combat damage by a legendary creature this turn" (Blitzball) */
  | { kind: 'opponentCombatDamagedByLegendaryThisTurn' }
  /** "If a player was dealt 6 or more combat damage this turn" (Sidequest: Play Blitzball). */
  | { kind: 'playerDealtCombatDamageThisTurn'; minDamage: number }
  /** "during extra turns" (Medomai the Ageless): the turn was given by an effect (CR 500.7). */
  | { kind: 'extraTurn' }
  /** "creatures you control have total power 10 or greater" (Mosswort Bridge). */
  | {
      kind: 'totalCreaturePower';
      scope: 'you' | 'opponents' | 'all';
      cmp: '>=' | '<=';
      n: number;
      /** "Have total toughness 10 or greater" (Betor, Kin to All). */
      stat?: 'toughness';
    }
  | { kind: 'isUntapped' }
  /** "As long as the top card of your library is black" (Vampire Nocturnus). */
  | { kind: 'libraryTopMatches'; selector: Selector }
  /** "It's your first, second, or third turn of the game" (Starting Town). */
  | { kind: 'yourEarlyTurn'; n: number }
  | { kind: 'wasKicked' }
  /**
   * "if you cast it" (Shard of the Nightbringer): the source permanent is the spell its
   * controller cast (CR 601.2), read from its cast record or, once it has left, its last-known
   * facts. A permanent put onto the battlefield without being cast, or a copy, has no record.
   */
  | { kind: 'sourceWasCast'; /** "if you cast it from your hand" */ fromZone?: 'hand' }
  | { kind: 'announcedXAtLeast'; n: number }
  | { kind: 'escaped' }
  /** Evoke (CR 702.74a): "if its evoke cost was paid" — the permanent's spell was evoked. */
  | { kind: 'evoked' }
  /** Impending (CR 702.176a): "if this permanent's impending cost was paid". */
  | { kind: 'impended' }
  /** "If this permanent is attached to a creature" (reconfigure, CR 702.151a). */
  | { kind: 'sourceAttachedToCreature' }
  /**
   * The creature the source is attached to is blocking, or blocked by, a creature matching
   * `selector` (Sting, the Glinting Dagger).
   */
  | { kind: 'hostInCombatWith'; selector: Selector }
  /**
   * Evolve's intervening-if (CR 702.100a): the creature that entered (last known information if
   * it left) has greater power or toughness than this creature, both being creatures (702.100c).
   */
  | { kind: 'evolves' }
  /** Addendum: "if you cast this spell during your main phase" (Unbreakable Formation). */
  | { kind: 'castDuringYourMainPhase' }
  /** "If you controlled a Faerie as you cast this spell" (Faerie Fencing). A copy was not cast. */
  | { kind: 'controlledAsYouCast'; selector: Selector }
  /** "If this spell was cast from a graveyard" (Increasing Devotion). A copy was not cast. */
  | { kind: 'castFromGraveyard' }
  /** "If this spell was cast from anywhere other than your hand" (Otterball Antics). */
  | { kind: 'castFromElsewhereThanHand' }
  /** Echo: "if this came under your control since the beginning of your last upkeep". */
  | { kind: 'controlledSinceLastUpkeep' }
  | { kind: 'hasCounters'; selector: Selector; counter: string; cmp: '>=' | '<='; n: number }
  | { kind: 'enteredThisTurn' }
  | { kind: 'createdTokenThisTurn' }
  /** "If you put a counter on a creature this turn" (Lasting Tarfire): any counter, any creature. */
  | { kind: 'putCounterOnCreatureThisTurn' }
  /**
   * "Whenever another nontoken creature you control enters, if it wasn't cast" (Preston, the
   * Vanisher): the permanent that entered was not a spell anyone cast (CR 601.2), read from its
   * cast record or, once it has left, its last-known facts.
   */
  | { kind: 'triggerObjectWasNotCast' }
  /**
   * "If it doesn't have the same name as another creature you control or a creature card in your
   * graveyard" (Guardian Project): the creature that entered.
   */
  | { kind: 'triggerObjectNameIsNew' }
  /**
   * "Whenever a creature you control enters, if you cast it" (The Sibsig Ceremony): the permanent
   * that entered, not this ability's source, was a spell this ability's controller cast.
   */
  | {
      kind: 'triggerObjectWasCast';
      /** "if you cast it from your hand" */ fromZone?: 'hand';
      /** "if it was cast", whoever cast it (Mirror of Life Trapping). */ byAnyone?: true;
    }
  /** "if there are four or more creature cards exiled with this artifact" (Negative Zone Portal). */
  | { kind: 'exiledWithSourceAtLeast'; cardType: string; n: number }
  /** "there are four or more card types among cards exiled with this creature" (Keen-Eyed Curator). */
  | { kind: 'cardTypesExiledWithSourceAtLeast'; n: number }
  | { kind: 'hadToAttackThisCombat' }
  /** "if Tolsimir attacked this combat": declared as an attacker, even if removed since. */
  | { kind: 'sourceAttackedThisCombat' }
  /** "If that player has another opponent who isn't being attacked" (Suppressor Skyguard). */
  | { kind: 'eventPlayerSparesAnOpponent' }
  /** The object that fired this trigger had to attack (currently, because it was goaded). */
  | { kind: 'triggerObjectHadToAttackThisCombat' }
  /**
   * "if that land is a Mountain" (Akoum Hellkite), "if a creature is dealt damage this way"
   * (Provoke the Trolls) — CR 603.4's intervening-if, or a resolution-time branch, over
   * whichever object a `TriggerSubject`/`EffectRef` names, checked against an ordinary
   * `Selector`. Reuses the selector grammar rather than a bespoke predicate per shape of check.
   */
  | { kind: 'triggerObjectMatches'; selector: Selector }
  /**
   * "If the discarded card was a creature card" (Moria Scavenger): the one object a cost of this
   * ability took, as it was just before.
   */
  | { kind: 'costObjectMatches'; selector: Selector }
  /**
   * "When this creature dies, if it had counters on it" (Iron Apprentice): the ability's own
   * source against a selector, read from its last-known facts once it has left (CR 603.10a).
   */
  | { kind: 'sourceMatches'; selector: Selector }
  /**
   * "If it was a creature card" (Cling to Dust), "if it was a legendary spell" (Glorious Gale): a
   * target as it was when this began to resolve, before the previous sentence moved it (CR 608.2h).
   */
  | { kind: 'targetWas'; target: number; selector: Selector }
  /** "If that spell targets a commander you control" (Bane's Contingency): the spell in this slot. */
  | { kind: 'targetSpellTargets'; target: number; selector: Selector }
  /** "If its controller has three or more poison counters" (Bring the Ending): that spell's. */
  | { kind: 'targetSpellControllerPoisoned'; target: number; atLeast: number }
  /** "If the {1}{B} cost was paid" (Baleful Mastery): the spell's alternative cost (CR 118.9). */
  | { kind: 'alternativeCostPaid' }
  /** "If an opponent has cast a blue or black spell this turn" (Veil of Summer). */
  | { kind: 'opponentCastThisTurn'; selector: Selector }
  /** "If a player is dealt damage this way" (Play with Fire): the chosen target is a player. */
  | { kind: 'targetIsPlayer'; target: number }
  /**
   * "if the amount of mana you spent is greater than this creature's power or toughness"
   * (Increment): two numeric values compared in the trigger's scope, so a cast trigger's mana
   * spent and the source's current power can be read together.
   */
  | { kind: 'compareValues'; left: Value; cmp: Comparison; right: Value }
  /** "If you control a prime number of lands" (Zimone, All-Questioning). */
  | { kind: 'isPrime'; number: Value }
  /**
   * "Khans — ..." / "Dragons — ..." (Frontier Siege): gates one of two static/triggered
   * clauses by the mode chosen as the permanent entered (`EnginePermanent.chosenOption`),
   * rather than the card needing two mutually-exclusive definitions.
   */
  | { kind: 'chosenOptionIs'; value: string }
  /**
   * "As long as you control your commander" (Tyrant's Familiar, Loyal Apprentice, Thunderfoot
   * Baloth, Convergence of Dominion) — a battlefield permanent that is the checking player's OWN
   * commander (CR 903.7) AND currently controlled by them; a stolen commander doesn't count.
   */
  | { kind: 'controlsYourCommander' }
  /**
   * "If you control a commander" (the Will cycle) — ANY player's commander you control counts,
   * a stolen one included (CR 903.3: a commander is a commander whoever controls it), unlike
   * `controlsYourCommander`'s own-commander lieutenant check.
   */
  | { kind: 'controlsACommander' }
  /** "if an opponent is the monarch" (Queen Marchesa). */
  | { kind: 'opponentIsMonarch' }
  /** "if you're the monarch" (Regal Sliver, CR 725). */
  | { kind: 'youAreMonarch' }
  /** "You attacked with three or more creatures this turn" (Windbrisk Heights). */
  | { kind: 'youAttackedWithThisTurn'; n: number }
  /** A non-your-turn restriction, as on Force of Negation. */
  | { kind: 'notYourTurn' }
  /** "During your turn" — checked against the trigger source's controller. */
  | { kind: 'yourTurn' }
  /** "if it's not that player's turn" (Price of Glory), negated: the event player's own turn. */
  | { kind: 'eventPlayersTurn' }
  /** "That player attacked you during their last turn" (O-Kagachi). */
  /** `thisTurn` (Faramir): during the turn that player is taking instead. */
  | { kind: 'eventPlayerAttackedYouLastTurn'; thisTurn?: true }
  /** This turn's first attack of yours with that much power (Desert Were-Worm). */
  | { kind: 'justAttackedWithTotalPower'; atLeast: number }
  /** "If it's the first combat phase of the turn" (Genji Glove). */
  | { kind: 'firstCombatPhaseThisTurn' }
  /** "Enchanted player's first upkeep each turn" (Paradox Haze): this turn's first upkeep step. */
  | { kind: 'firstUpkeepThisTurn' }
  /** "Each of your postcombat main phases" (CR 505.1a): any main phase after the first. */
  | { kind: 'postcombatMainPhase' }
  /** "If an opponent lost life last turn" (Feast on the Fallen): the turn before this one. */
  | { kind: 'opponentLostLifeLastTurn' }
  /** "If that creature entered this turn" (Samut, Vizier of Naktamun). */
  | { kind: 'triggerObjectEnteredThisTurn' }
  /** "Cast this spell only during the declare blockers step": the game is in that step now. */
  | { kind: 'duringStep'; step: Step }
  /**
   * "Cast this spell only before attackers are declared": this turn has not yet reached the
   * declare attackers step of its first combat phase (Siren's Call, Master Warcraft).
   */
  | { kind: 'beforeAttackersDeclared' }
  /** "If it's your main phase" (Moraug): your turn, during either main phase. */
  | { kind: 'duringYourMainPhase' }
  /** Dethrone: the defending player has the most life, or is tied for the most life. */
  | { kind: 'attackingPlayerHasMoreLife' }
  /** The defending player has more life than the ability's controller. */
  | { kind: 'attackingPlayerHasMoreLifeThanYou' }
  /**
   * "If no opponent has more life than that player" (Guild Artisan, after "attacks a player"):
   * the attacked player's life is at least every opponent's of the ability's controller. You
   * yourself may have more.
   */
  | { kind: 'attackedPlayerHasMostLifeAmongOpponents' }
  /** Breena: the attacked opponent has more life than another of your opponents. */
  | { kind: 'defendingOpponentHasMoreLifeThanAnother' }
  /** The attack-trigger object is attacking an opponent of the ability's controller. */
  | { kind: 'triggerObjectAttackingOpponent' }
  /**
   * `attackDeclared` firing: at least/most `n` creatures of the group are CURRENTLY attacking the
   * ability's controller, or (with `planeswalkers`) a planeswalker they control — a creature
   * removed from combat, or whose planeswalker was, no longer counts (Mangara, Tomik, Ever-Watching
   * Threshold: "attacking you and/or planeswalkers you control").
   */
  | { kind: 'attackGroupAttackingYou'; planeswalkers: boolean; cmp: Comparison; n: number }
  /** `attackDeclared` firing: none of the declared attackers attacked the ability's controller. */
  | { kind: 'attackWasNotAtYou' }
  /**
   * `attackDeclared` firing with `perDefender`: the attacked player has more life than at least
   * one other opponent of the ability's controller (Breena). A player who left the game is no one.
   */
  | { kind: 'attackedPlayerHasMoreLifeThanAnotherOpponent' }
  /**
   * "Whenever a creature an opponent controls attacks, **if you're the defending player**"
   * (Kazuul, Tyrant of the Cliffs): a genuine intervening-if over the trigger's exact original
   * event permanent (CR 603.4), checked when the attack triggers and again as the ability
   * resolves. The defending player is the player attacked, or the controller of the planeswalker
   * attacked (CMM release notes include the planeswalker's controller; battles stay unsupported
   * until PR11). The answer follows CR 508.5's retained information, not the current combat
   * assignment: if the attacker still attacks, its current defending player (`attacking` names
   * that player for a player and a planeswalker attack alike, CR 508.1b); once combat assignment
   * for it ended (removed from combat, controller change, phasing, player departure), the
   * `lastAttackingDefendingPlayerId` retained at that clear, or the captured event. A redirect
   * to another player keeps the recheck honest — the last-id field follows the redirect, never
   * the original event — while `SelectorCandidate.attackingDefendingPlayerId` stays strictly
   * current-combat and the `attackingYouOrYourPlaneswalker` selector keeps its semantics.
   */
  | { kind: 'eventObjectDefendingPlayerIsYou' }
  | { kind: 'allOf'; of: Condition[] }
  | { kind: 'anyOf'; of: Condition[] }
  | { kind: 'eventPlayerDrawCount'; cmp: Comparison; n: number }
  /**
   * "except the first one they draw in each of their draw steps" (Orcish Bowmasters, Notion
   * Thief). NOT a count of draws this turn: the exemption is for exactly one draw, the one the
   * event player takes during their OWN draw step. Every other draw qualifies — including the
   * first one they take during somebody else's turn, which is the common Windfall line.
   */
  | { kind: 'notFirstDrawInOwnDrawStep' }
  /** "if you have seven or more cards in your graveyard" (Search for Azcanta, threshold cards). */
  | { kind: 'cardsInYourGraveyard'; cmp: Comparison; n: number }
  /**
   * "if it has no ice counters on it" (Thing in the Ice) — counters on the ability's OWN source.
   * Distinct from `hasCounters`, which counts permanents matching a selector: this asks about
   * one specific permanent and is false once that permanent has left the battlefield.
   */
  | { kind: 'sourceHasCounters'; counter: string; cmp: Comparison; n: number }
  /**
   * "if you've cast a noncreature spell this turn" — a per-turn, per-player cast tally kept by
   * `queueCastTriggers`, not a board read. `category` is how the printed line narrows it; the
   * counters reset for every player at untap, so "this turn" means the whole game turn.
   */
  | {
      kind: 'castSpellThisTurn';
      category: 'any' | 'noncreature' | 'instantOrSorcery';
      cmp: '>=' | '<=';
      n: number;
    }
  /** "If a modified creature died under your control this turn" (CR 700.9, Intermediate Chirography). */
  | { kind: 'modifiedCreatureDiedUnderYourControlThisTurn' }
  /**
   * "Activate only if you attacked this turn" (Bloodsoaked Champion; raid, CR 207.2c): you
   * declared at least one attacking creature this turn. Creatures put onto the battlefield
   * attacking were never declared and do not count. Reset at the start of each turn.
   */
  | { kind: 'youAttackedThisTurn' }
  /**
   * "If a creature died under your control this turn" (Denethor), "if three or more artifacts
   * entered the battlefield under your control this turn" (Malcator): how many permanents of the
   * turn's history entered (as they entered) or creatures died (by last-known information) under
   * the source's controller, matching `selector`. Ones that since left or changed still count.
   */
  | {
      kind: 'turnHistoryCount';
      /** `attacked`: declared as attackers, as they were then (Avengers Assemble!). */
      event: 'entered' | 'died' | 'attacked';
      /** Records under any player's control, not only the source's controller's. */
      anyPlayer?: true;
      /** "Under their control" (Confounding Conundrum): the event player's records. */
      ofEventPlayer?: true;
      selector: Selector;
      cmp: Comparison;
      n: number;
    }
  /**
   * Revolt ("if a permanent left the battlefield under your control this turn"), descend ("if
   * you descended this turn": a permanent card was put into your graveyard from anywhere this
   * turn, CR 700.11), and "if a card left your graveyard this turn". See `TurnHistory`.
   */
  | {
      kind: 'turnHistoryHappened';
      event:
        | 'permanentLeftBattlefield'
        | 'descended'
        | 'cardLeftGraveyard'
        | 'foodSacrificed'
        | 'enchantmentToGraveyard'
        | 'creatureCardToGraveyard'
        | 'assassinOrCommanderDamagedPlayer'
        | 'permanentToHand'
        | 'committedCrime';
    }
  /** Void: "if a nonland permanent left the battlefield this turn or a spell was warped this turn". */
  | { kind: 'voidThisTurn' }
  /** "If a counter was put on ~ this turn" (Wakka, Devoted Guardian). */
  | { kind: 'counterPutOnSourceThisTurn' }
  /**
   * "If this card is in your graveyard" (Genesis, Master of Death): the very object the ability
   * came from is still in its owner's graveyard (CR 400.7), checked again on resolution.
   */
  | { kind: 'sourceInGraveyard' }
  /** "three or more cards left your graveyard this turn" (Bonecache Overseer). */
  | { kind: 'cardsLeftYourGraveyardThisTurn'; n: number }
  /**
   * "if an opponent controls no basic lands" (Hagra Mauling): SOME single opponent's matching
   * permanents, compared against `n`. Not `countPermanents`' pooled 'opponents' total, which in a
   * multiplayer game would ask about every opponent's permanents together.
   */
  | { kind: 'anOpponentControls'; selector: Selector; cmp: Comparison; n: number }
  /**
   * A per-player tally compared against `n`: "if you've drawn two or more cards this turn"
   * (Gwaihir), "if an opponent has seven or more cards in their graveyard" (Into the Story), "if
   * an opponent has three or more poison counters" (Distorted Curiosity), "if an opponent has
   * drawn four or more cards this turn" (Even the Score). `anOpponent` holds when any single
   * opponent still in the game qualifies.
   */
  | {
      kind: 'playerStat';
      who: 'you' | 'anOpponent' | 'eventPlayer';
      stat:
        | 'cardsInGraveyard'
        | 'poisonCounters'
        | 'cardsDrawnThisTurn'
        | 'spellsCastThisTurn'
        | 'landsPlayedThisTurn'
        | 'cardsInHand';
      cmp: Comparison;
      n: number;
    }
  /**
   * "if a player's life total is less than or equal to half their starting life total" (Game
   * Over): any player still in the game, against the Commander starting life (CR 903.7).
   */
  | { kind: 'anyPlayerLifeAtMostHalfStarting' }
  | { kind: 'not'; of: Condition };

/** Every player's starting life total in Commander (CR 903.7, brief §5.7). */
export const STARTING_LIFE = 40;

export const countPermanents = (
  selector: Selector,
  scope: 'you' | 'opponents' | 'all',
  cmp: '>=' | '<=',
  n: number,
): Condition => ({ kind: 'countPermanents', selector, scope, cmp, n });

export const allOfConditions = (...of: Condition[]): Condition => ({ kind: 'allOf', of });
export const anyOfConditions = (...of: Condition[]): Condition => ({ kind: 'anyOf', of });

/**
 * A condition on the board that the layer engine answers itself, from the characteristics its pass
 * has produced so far (CR 613.8a), when it decides whether a continuous effect exists.
 */
export type BoardCondition = Extract<
  Condition,
  { kind: 'countPermanents' | 'anOpponentControls' | 'hostInCombatWith' }
>;

export function boardConditionOf(condition: Condition | undefined): BoardCondition | undefined {
  return condition?.kind === 'countPermanents' ||
    condition?.kind === 'anOpponentControls' ||
    condition?.kind === 'hostInCombatWith'
    ? condition
    : undefined;
}

/**
 * Can a static ability carry this condition? Any other condition that reads permanents' current
 * characteristics would ask for the layer pass that is asking it, without end.
 */
export function staticConditionSupported(condition: Condition): boolean {
  switch (condition.kind) {
    case 'countPermanents':
      return true;
    // Read from the permanents alone: "at most N" would also depend on who is still playing.
    case 'anOpponentControls':
      return condition.cmp === '>=' && condition.n > 0;
    case 'allOf':
    case 'anyOf':
      return condition.of.every(
        (each) => boardConditionOf(each) === undefined && staticConditionSupported(each),
      );
    case 'not':
      return boardConditionOf(condition.of) === undefined && staticConditionSupported(condition.of);
    case 'hasCounters':
      return condition.selector.kind === 'self';
    case 'opponentControlsMore':
    case 'controlsLandsWithSameName':
    case 'controlsGreatest':
    case 'totalCreaturePower':
    case 'sourceMatches':
      return false;
    default:
      return true;
  }
}

/** True when answering `condition` requires asking a player (so it needs `resolveCondition`). */
export function isChoiceCondition(condition: Condition): boolean {
  switch (condition.kind) {
    case 'mayPayLife':
    case 'mayRevealCardFromHand':
    case 'mayPayMana':
      return true;
    case 'allOf':
    case 'anyOf':
      return condition.of.some(isChoiceCondition);
    case 'not':
      return isChoiceCondition(condition.of);
    case 'countPermanents':
    case 'opponentControlsMore':
    case 'opponentHasMoreCardsInHand':
    case 'opponentCount':
    case 'anyPlayerLifeAtMost':
    case 'anOpponentControls':
    case 'playerStat':
    case 'anyPlayerLifeAtMostHalfStarting':
    case 'excessDamageDealtTo':
    case 'opponentDealtDamageThisTurn':
    case 'sourceYouControlledDealtDamageThisTurn':
    case 'opponentDiscardedThisTurn':
    case 'opponentCombatDamagedByLegendaryThisTurn':
    case 'playerDealtCombatDamageThisTurn':
    case 'extraTurn':
    case 'totalCreaturePower':
    case 'isUntapped':
    case 'libraryTopMatches':
    case 'yourEarlyTurn':
    case 'giftPromised':
    case 'sourceClassLevel':
    case 'eventPlayerHandSize':
    case 'wasKicked':
    case 'sourceWasCast':
    case 'announcedXAtLeast':
    case 'escaped':
    case 'evoked':
    case 'impended':
    case 'sourceAttachedToCreature':
    case 'hostInCombatWith':
    case 'evolves':
    case 'castDuringYourMainPhase':
    case 'controlledAsYouCast':
    case 'castFromGraveyard':
    case 'castFromElsewhereThanHand':
    case 'controlledSinceLastUpkeep':
    case 'hasCounters':
    case 'enteredThisTurn':
    case 'putCounterOnCreatureThisTurn':
    case 'triggerObjectWasNotCast':
    case 'triggerObjectNameIsNew':
    case 'triggerObjectWasCast':
    case 'createdTokenThisTurn':
    case 'exiledWithSourceAtLeast':
    case 'cardTypesExiledWithSourceAtLeast':
    case 'hadToAttackThisCombat':
    case 'sourceAttackedThisCombat':
    case 'eventPlayerSparesAnOpponent':
    case 'triggerObjectHadToAttackThisCombat':
    case 'triggerObjectMatches':
    case 'costObjectMatches':
    case 'sourceMatches':
    case 'targetWas':
    case 'targetIsPlayer':
    case 'targetSpellTargets':
    case 'targetSpellControllerPoisoned':
    case 'alternativeCostPaid':
    case 'opponentCastThisTurn':
    case 'compareValues':
    case 'isPrime':
    case 'chosenOptionIs':
    case 'controlsYourCommander':
    case 'controlsACommander':
    case 'opponentIsMonarch':
    case 'youAreMonarch':
    case 'youAttackedWithThisTurn':
    case 'notYourTurn':
    case 'yourTurn':
    case 'eventPlayersTurn':
    case 'eventPlayerAttackedYouLastTurn':
    case 'justAttackedWithTotalPower':
    case 'firstCombatPhaseThisTurn':
    case 'firstUpkeepThisTurn':
    case 'postcombatMainPhase':
    case 'opponentLostLifeLastTurn':
    case 'triggerObjectEnteredThisTurn':
    case 'duringStep':
    case 'beforeAttackersDeclared':
    case 'duringYourMainPhase':
    case 'attackingPlayerHasMoreLife':
    case 'attackingPlayerHasMoreLifeThanYou':
    case 'attackedPlayerHasMostLifeAmongOpponents':
    case 'defendingOpponentHasMoreLifeThanAnother':
    case 'triggerObjectAttackingOpponent':
    case 'attackGroupAttackingYou':
    case 'attackWasNotAtYou':
    case 'attackedPlayerHasMoreLifeThanAnotherOpponent':
    case 'eventObjectDefendingPlayerIsYou':
    case 'eventPlayerDrawCount':
    case 'notFirstDrawInOwnDrawStep':
    case 'cardsInYourGraveyard':
    case 'sourceHasCounters':
    case 'castSpellThisTurn':
    case 'modifiedCreatureDiedUnderYourControlThisTurn':
    case 'youAttackedThisTurn':
    case 'turnHistoryCount':
    case 'turnHistoryHappened':
    case 'voidThisTurn':
    case 'counterPutOnSourceThisTurn':
    case 'cardsLeftYourGraveyardThisTurn':
    case 'sourceInGraveyard':
    case 'controlsLandsWithSameName':
    case 'controlsGreatest':
      return false;
    default:
      assertNever(condition, 'condition classification');
  }
}

export function compare(actual: number, cmp: Comparison, n: number): boolean {
  switch (cmp) {
    case '>=':
      return actual >= n;
    case '<=':
      return actual <= n;
    case '==':
      return actual === n;
    default:
      return assertNever(cmp, 'Comparison');
  }
}

/**
 * Answer a state condition. Throws on a choice condition — see the module comment.
 *
 * `source` supplies the "you" and "self" that relative selectors resolve against, exactly as
 * it does for a continuous effect's affected set.
 */
export function evaluateCondition(
  ctx: GameContext,
  condition: Condition,
  source: SelectorSource,
): boolean {
  gameStateRead();
  const scope = {
    ...source,
    sourceCardId: source.cardId,
    ...(source.objectId === undefined ? {} : { sourceObjectId: source.objectId }),
    controllerId: source.controllerId as PlayerId,
  };
  const sourceState = () => sourceObjectState(ctx, scope);
  const defenderIdOf = (attacker: EnginePermanent | ObjectFacts | undefined) =>
    attacker === undefined
      ? undefined
      : 'candidate' in attacker
        ? (attacker.candidate.attackingDefenderId ?? undefined)
        : // The attacked PLAYER; an attack on their planeswalker attacks no player (CR 508.1b).
          attacker.attackingPlaneswalker === null
          ? (attacker.attacking ?? undefined)
          : undefined;
  switch (condition.kind) {
    case 'modifiedCreatureDiedUnderYourControlThisTurn':
      return ctx.state.modifiedCreatureDiedThisTurn?.[source.controllerId] === true;
    case 'youAttackedWithThisTurn':
      return (ctx.state.attackersThisTurn?.[source.controllerId]?.length ?? 0) >= condition.n;
    case 'youAttackedThisTurn':
      return ctx.state.attackedThisTurnPlayers?.[source.controllerId] === true;
    case 'turnHistoryCount': {
      const records = ctx.state.turnHistory?.[condition.event] ?? [];
      const count = records.filter(
        (record) =>
          (condition.anyPlayer === true ||
            record.controllerId ===
              (condition.ofEventPlayer === true ? source.eventPlayerId : source.controllerId)) &&
          selectMatches(record, condition.selector, source),
      ).length;
      return compare(count, condition.cmp, condition.n);
    }
    case 'turnHistoryHappened':
      return ctx.state.turnHistory?.[condition.event]?.[source.controllerId] === true;
    case 'voidThisTurn':
      return ctx.state.turnHistory?.voidHappened === true;
    case 'counterPutOnSourceThisTurn':
      return (
        source.objectId !== undefined &&
        ctx.state.turnHistory?.countersPutOn?.[source.objectId] === true
      );
    case 'cardsLeftYourGraveyardThisTurn':
      return (ctx.state.turnHistory?.cardsLeftGraveyard?.[source.controllerId] ?? 0) >= condition.n;
    case 'sourceInGraveyard':
      return (
        source.objectId !== undefined &&
        ctx.state.players.some((player) =>
          player.graveyard.some((card) => card.id === source.objectId),
        )
      );
    case 'castSpellThisTurn': {
      const player = ctx.state.players.find((candidate) => candidate.id === source.controllerId);
      if (player === undefined) return false;
      const cast =
        condition.category === 'noncreature'
          ? player.noncreatureSpellsCastThisTurn
          : condition.category === 'instantOrSorcery'
            ? (player.spellsCastThisTurnRecords ?? []).filter(({ candidate }) =>
                candidate.types.some((type) => type === 'Instant' || type === 'Sorcery'),
              ).length
            : player.spellsCastThisTurn;
      return compare(cast, condition.cmp, condition.n);
    }
    case 'cardsInYourGraveyard': {
      const player = ctx.state.players.find((candidate) => candidate.id === source.controllerId);
      return player !== undefined && compare(player.graveyard.length, condition.cmp, condition.n);
    }
    case 'sourceHasCounters': {
      const self = sourceState();
      if (self === undefined) return false;
      return compare(counterCount(self.counters, condition.counter), condition.cmp, condition.n);
    }
    case 'notFirstDrawInOwnDrawStep': {
      const eventPlayer = source.eventPlayerId;
      if (eventPlayer === undefined) return false;
      const player = ctx.state.players.find((candidate) => candidate.id === eventPlayer);
      if (player === undefined) return false;
      // The draw has already been counted by the time the trigger is checked, so the draw being
      // exempted is the one that made the step counter 1.
      const isOwnDrawStep =
        ctx.state.step === 'draw' && ctx.state.currentTurnPlayer === eventPlayer;
      return !(isOwnDrawStep && player.cardsDrawnThisDrawStep === 1);
    }
    case 'eventPlayerDrawCount': {
      const eventPlayer =
        source.eventPlayerId === undefined
          ? undefined
          : ctx.state.players.find((player) => player.id === source.eventPlayerId);
      return (
        eventPlayer !== undefined &&
        compare(eventPlayer.cardsDrawnThisTurn, condition.cmp, condition.n)
      );
    }
    case 'countPermanents': {
      // `selectPermanents` judges on CURRENT characteristics (ADR 0007), so a land Blood Moon
      // turned into a Mountain counts as one here for the same reason it taps for {R}.
      const matched = selectPermanents(ctx, condition.selector, source);
      const opponentIds = new Set(opponentsOf(ctx, source.controllerId).map((p) => p.id));
      const inScope = matched.filter((perm) => {
        if (
          condition.exceptTriggerObject === true &&
          perm.id === (scope.triggerObjectId ?? scope.eventObjectId)
        )
          return false;
        if (condition.scope === 'you') return perm.controllerId === source.controllerId;
        if (condition.scope === 'opponents') return opponentIds.has(perm.controllerId);
        return true;
      });
      return compare(inScope.length, condition.cmp, condition.n);
    }
    case 'opponentHasMoreCardsInHand': {
      const mine =
        ctx.state.players.find((player) => player.id === source.controllerId)?.hand.length ?? 0;
      return opponentsOf(ctx, source.controllerId).some(
        (opponent) => opponent.hand.length >= mine + condition.by,
      );
    }
    case 'opponentControlsMore': {
      // Counted per opponent and compared against yours, so "more lands than you" stays a
      // question about one opponent being ahead — see the type's comment for why the pooled
      // `countPermanents(…, 'opponents', …)` shape gets this wrong.
      const matched = selectPermanents(ctx, condition.selector, source);
      const yours = matched.filter((perm) => perm.controllerId === source.controllerId).length;
      return opponentsOf(ctx, source.controllerId).some(
        (opp) =>
          matched.filter((perm) => perm.controllerId === opp.id).length >=
          yours + (condition.by ?? 1),
      );
    }
    case 'controlsLandsWithSameName': {
      const byName = new Map<string, number>();
      for (const land of selectPermanents(ctx, ofType('Land'), source)) {
        if (land.controllerId !== source.controllerId) continue;
        byName.set(land.name, (byName.get(land.name) ?? 0) + 1);
      }
      return [...byName.values()].some((count) => count >= condition.n);
    }
    case 'controlsGreatest':
      return controlsGreatestStat(ctx, scope as ValueScope, condition.selector, condition.stat);
    case 'notYourTurn':
      return ctx.state.currentTurnPlayer !== source.controllerId;
    case 'yourTurn':
      return ctx.state.currentTurnPlayer === source.controllerId;
    case 'eventPlayerAttackedYouLastTurn': {
      const them = source.eventPlayerId;
      const attacks =
        them === undefined ? undefined : ctx.state.attackedOnOwnTurns?.[them as PlayerId];
      // During that player's own turn, their last one is the turn before it.
      const last =
        condition.thisTurn !== true && ctx.state.currentTurnPlayer === them
          ? attacks?.before
          : attacks?.latest;
      return last?.includes(source.controllerId) === true;
    }
    case 'justAttackedWithTotalPower': {
      const attacks = ctx.state.turnHistory?.attackPowers?.[source.controllerId] ?? [];
      const big = attacks.filter((power) => power >= condition.atLeast);
      return big.length === 1 && attacks.at(-1) === big[0];
    }
    case 'eventPlayersTurn':
      return ctx.state.currentTurnPlayer === source.eventPlayerId;
    case 'duringStep':
      return ctx.state.step === condition.step;
    case 'beforeAttackersDeclared':
      return ctx.state.declareAttackersReachedThisTurn !== true;
    case 'duringYourMainPhase':
      return (
        ctx.state.currentTurnPlayer === source.controllerId &&
        (ctx.state.phase === 'precombatMain' || ctx.state.phase === 'postcombatMain')
      );
    case 'triggerObjectAttackingOpponent': {
      if (source.triggerObjectCardId === undefined) return false;
      const defenderId = defenderIdOf(eventObjectState(ctx, scope));
      return opponentsOf(ctx, source.controllerId).some((opponent) => opponent.id === defenderId);
    }
    case 'attackGroupAttackingYou': {
      let count = 0;
      for (const id of source.attackGroupIds ?? []) {
        const attacker = ctx.state.battlefield.find((p) => p.id === id);
        if (attacker === undefined || attacker.attacking !== source.controllerId) continue;
        if (attacker.attackingPlaneswalker === null) count++;
        else if (condition.planeswalkers && attackedPlaneswalker(ctx, attacker) !== null) count++;
      }
      return compare(count, condition.cmp, condition.n);
    }
    case 'attackWasNotAtYou':
      return source.attackedWatcher !== true;
    case 'attackedPlayerHasMoreLifeThanAnotherOpponent': {
      const attacked = ctx.state.players.find((p) => p.id === source.attackedPlayerId);
      if (attacked === undefined) return false;
      return opponentsOf(ctx, source.controllerId).some(
        (other) => other.id !== attacked.id && attacked.life > other.life,
      );
    }
    case 'eventObjectDefendingPlayerIsYou': {
      // Over the trigger's exact original event object only: no `triggerObjectCardId` fallback,
      // which is how a blinked new incarnation could answer for a departed attacker (CR 400.7,
      // 603.7). Unbound scope fails closed — an event it was never authored for is not "you".
      if ((scope.triggerObjectId ?? scope.eventObjectId) === undefined) return false;
      const eventObject = eventObjectState(ctx, scope);
      if (eventObject === undefined) return false;
      const retainedDefender =
        'candidate' in eventObject
          ? eventObject.lastAttackingDefendingPlayerId
          : (eventObject.attacking ?? eventObject.lastAttackingDefendingPlayerId);
      // The last resort IS the captured original event: the facts the trigger scope took at the
      // event (refreshed to departure LKI if the attacker left before the recheck, CR 608.2h).
      const defenderId =
        retainedDefender ?? scope.triggerObjectFacts?.lastAttackingDefendingPlayerId;
      return defenderId === source.controllerId;
    }
    case 'opponentCount':
      return compare(opponentsOf(ctx, source.controllerId).length, condition.cmp, condition.n);
    case 'anyPlayerLifeAtMost':
      return ctx.state.players.some((player) => !player.hasLost && player.life <= condition.n);
    case 'anyPlayerLifeAtMostHalfStarting':
      return ctx.state.players.some(
        (player) => !player.hasLost && player.life * 2 <= STARTING_LIFE,
      );
    case 'anOpponentControls': {
      const matched = selectPermanents(ctx, condition.selector, source);
      return opponentsOf(ctx, source.controllerId).some((opponent) =>
        compare(
          matched.filter((perm) => perm.controllerId === opponent.id).length,
          condition.cmp,
          condition.n,
        ),
      );
    }
    case 'playerStat': {
      const which = condition.stat;
      const stat = (player: EnginePlayerState): number => {
        switch (which) {
          case 'cardsInGraveyard':
            return player.graveyard.length;
          case 'poisonCounters':
            return player.poisonCounters;
          case 'cardsDrawnThisTurn':
            return player.cardsDrawnThisTurn;
          case 'spellsCastThisTurn':
            return player.spellsCastThisTurn;
          case 'landsPlayedThisTurn':
            return player.landsPlayedThisTurn;
          case 'cardsInHand':
            return player.hand.length;
          default:
            return assertNever(which, 'playerStat stat');
        }
      };
      const players =
        condition.who === 'you'
          ? ctx.state.players.filter((player) => player.id === source.controllerId)
          : condition.who === 'eventPlayer'
            ? ctx.state.players.filter((player) => player.id === source.eventPlayerId)
            : opponentsOf(ctx, source.controllerId);
      return players.some((player) => compare(stat(player), condition.cmp, condition.n));
    }
    case 'excessDamageDealtTo': {
      const opponentIds = new Set(opponentsOf(ctx, source.controllerId).map((p) => p.id));
      return ctx.state.excessDamageControllerIds.some((id) => opponentIds.has(id));
    }
    case 'opponentCombatDamagedByLegendaryThisTurn':
      return opponentsOf(ctx, source.controllerId).some(
        (player) => ctx.state.turnHistory?.combatDamagedByLegendaryCreature?.[player.id] === true,
      );
    case 'playerDealtCombatDamageThisTurn':
      return Object.values(ctx.state.turnHistory?.combatDamageToPlayers ?? {}).some(
        (amount) => amount >= condition.minDamage,
      );
    case 'extraTurn':
      return ctx.state.currentExtraTurnId !== undefined;
    case 'opponentDiscardedThisTurn':
      return opponentsOf(ctx, source.controllerId).some(
        (player) => (player.discardedCardsThisTurn ?? 0) > 0,
      );
    case 'sourceYouControlledDealtDamageThisTurn':
      return Object.values(ctx.state.turnHistory?.damageBySource?.[source.controllerId] ?? {}).some(
        (amount) => amount >= condition.minDamage,
      );
    case 'opponentDealtDamageThisTurn': {
      const opponentIds = new Set(opponentsOf(ctx, source.controllerId).map((p) => p.id));
      return Object.entries(ctx.state.damageDealtToPlayersThisTurn).some(
        ([playerId, amount]) =>
          opponentIds.has(playerId as PlayerId) && amount >= condition.minDamage,
      );
    }
    case 'totalCreaturePower': {
      const matched = selectPermanents(ctx, ofType('Creature'), source);
      const opponentIds = new Set(opponentsOf(ctx, source.controllerId).map((p) => p.id));
      const inScope = matched.filter((perm: EnginePermanent) => {
        if (condition.scope === 'you') return perm.controllerId === source.controllerId;
        if (condition.scope === 'opponents') return opponentIds.has(perm.controllerId);
        return true;
      });
      const totalPower = inScope.reduce((sum: number, p: EnginePermanent) => {
        const chars = computeCharacteristics(ctx, p);
        return sum + ((condition.stat === 'toughness' ? chars.toughness : chars.power) ?? 0);
      }, 0);
      return compare(totalPower, condition.cmp, condition.n);
    }
    case 'isUntapped': {
      if (source?.cardId === undefined) return false;
      const perm = sourceState();
      return perm !== undefined && !tappedState(perm);
    }
    case 'libraryTopMatches': {
      const top = ctx.state.players.find((player) => player.id === source.controllerId)?.library[0];
      return (
        top !== undefined &&
        selectMatches(cardZoneCandidate(ctx, top, source.controllerId), condition.selector, source)
      );
    }
    case 'yourEarlyTurn':
      return (
        ctx.state.currentTurnPlayer === source.controllerId &&
        (ctx.state.turnsBegun?.[source.controllerId] ??
          Math.ceil(ctx.state.turnNumber / Math.max(1, ctx.state.turnOrder.length))) <= condition.n
      );
    case 'giftPromised':
      return source.giftPromised === true;
    case 'sourceClassLevel': {
      const state = sourceState();
      return state !== undefined && compare(state.classLevel ?? 1, condition.cmp, condition.n);
    }
    case 'eventPlayerHandSize': {
      if (scope.eventPlayerId === undefined)
        throw new Error('hand-size condition has no bound event player');
      const player = ctx.state.players.find((candidate) => candidate.id === scope.eventPlayerId);
      return (
        player !== undefined &&
        !player.hasLost &&
        compare(player.hand.length, condition.cmp, condition.n)
      );
    }
    case 'enteredThisTurn': {
      if (source?.cardId === undefined) return false;
      const perm = sourceState();
      return perm !== undefined && perm.enteredTurnNumber === ctx.state.turnNumber;
    }
    case 'controlledSinceLastUpkeep': {
      if (source?.cardId === undefined) return false;
      const perm = ctx.state.battlefield.find((candidate) =>
        source.objectId === undefined
          ? candidate.cardId === source.cardId
          : candidate.id === source.objectId,
      );
      if (perm?.controlledFromUpkeep === undefined) return false;
      const begun = ctx.state.players.find((p) => p.id === perm.controllerId)?.upkeepsBegun ?? 0;
      // This upkeep has begun, so the last one is the one before it.
      return perm.controlledFromUpkeep >= begun - 1;
    }
    case 'hadToAttackThisCombat': {
      if (source?.cardId === undefined) return false;
      const perm = sourceState();
      return perm?.hadToAttackThisCombat === true;
    }
    case 'eventPlayerSparesAnOpponent':
      return ctx.state.players.some(
        (player) =>
          !player.hasLost &&
          player.id !== source.controllerId &&
          player.id !== source.eventPlayerId &&
          !ctx.state.battlefield.some(
            // Attacking a planeswalker isn't attacking its controller (CR 506.2).
            (perm) => perm.attacking === player.id && perm.attackingPlaneswalker === null,
          ),
      );
    case 'sourceAttackedThisCombat': {
      const declared = ctx.state.declaredAttackers;
      return (
        declared !== undefined &&
        declared.combatId === ctx.state.currentCombatId &&
        declared.attackerIds.some((id) => id === source.objectId)
      );
    }
    case 'triggerObjectHadToAttackThisCombat': {
      if (source.triggerObjectCardId === undefined) return false;
      const perm = eventObjectState(ctx, scope);
      return perm?.hadToAttackThisCombat === true;
    }
    case 'isPrime': {
      const n = evaluateValueIn(ctx, condition.number, scope as ValueScope);
      if (n < 2) return false;
      for (let factor = 2; factor * factor <= n; factor++) if (n % factor === 0) return false;
      return true;
    }
    case 'compareValues': {
      const valueScope = scope as ValueScope;
      return compare(
        evaluateValueIn(ctx, condition.left, valueScope),
        condition.cmp,
        evaluateValueIn(ctx, condition.right, valueScope),
      );
    }
    case 'triggerObjectMatches': {
      const facts = eventObjectFacts(ctx, {
        ...source,
        controllerId: source.controllerId as PlayerId,
      });
      return facts !== undefined && selectMatches(facts.candidate, condition.selector, source);
    }
    case 'costObjectMatches': {
      const taken = (scope as ValueScope).costObject;
      return taken !== undefined && selectMatches(taken.candidate, condition.selector, source);
    }
    case 'triggerObjectNameIsNew': {
      const entered = eventObjectState(ctx, {
        ...source,
        controllerId: source.controllerId as PlayerId,
      });
      if (entered === undefined) return false;
      const { triggerObjectId, eventObjectId } = scope as ValueScope;
      const enteredId = triggerObjectId ?? eventObjectId;
      const you = source.controllerId;
      const sameName = (name: string): boolean => name === entered.name;
      return !(
        ctx.state.battlefield.some(
          (perm) =>
            perm.id !== enteredId &&
            perm.controllerId === you &&
            sameName(perm.name) &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        ) ||
        ctx.state.players.some(
          (player) =>
            player.id === you &&
            player.graveyard.some(
              (card) =>
                sameName(card.name) &&
                cardZoneCandidate(ctx, card, player.id).types.includes('Creature'),
            ),
        )
      );
    }
    case 'triggerObjectWasNotCast': {
      const entered = eventObjectState(ctx, {
        ...source,
        controllerId: source.controllerId as PlayerId,
      });
      return entered !== undefined && entered.castByPlayerId === undefined;
    }
    case 'triggerObjectWasCast': {
      const entered = eventObjectState(ctx, {
        ...source,
        controllerId: source.controllerId as PlayerId,
      });
      return (
        entered?.castByPlayerId !== undefined &&
        (condition.byAnyone === true || entered.castByPlayerId === source.controllerId) &&
        (condition.fromZone === undefined || entered.castFromZone === condition.fromZone)
      );
    }
    case 'firstUpkeepThisTurn':
      return ctx.state.upkeepsThisTurn === 1;
    case 'postcombatMainPhase':
      return ctx.state.phase === 'postcombatMain';
    case 'firstCombatPhaseThisTurn':
      return ctx.state.combatPhasesThisTurn === 1;
    case 'opponentLostLifeLastTurn':
      return opponentsOf(ctx, source.controllerId).some(
        (opponent) => (ctx.state.lifeLostLastTurn?.[opponent.id] ?? 0) > 0,
      );
    case 'triggerObjectEnteredThisTurn': {
      const entered = eventObjectState(ctx, scope);
      return entered !== undefined && entered.enteredTurnNumber === ctx.state.turnNumber;
    }
    case 'evolves': {
      // CR 702.100a/c: compares the entered creature (last known information once it has left)
      // with this creature as it is now; either one not being a creature never evolves.
      const entered = eventObjectFacts(ctx, {
        ...source,
        controllerId: source.controllerId as PlayerId,
      });
      const self = sourceObjectFacts(ctx, scope);
      if (entered === undefined || self === undefined) return false;
      if (
        !entered.candidate.types.includes('Creature') ||
        !self.candidate.types.includes('Creature')
      )
        return false;
      return entered.power > self.power || entered.toughness > self.toughness;
    }
    case 'sourceMatches': {
      const facts = sourceObjectFacts(ctx, scope);
      return facts !== undefined && selectMatches(facts.candidate, condition.selector, source);
    }
    case 'targetSpellTargets':
    case 'targetSpellControllerPoisoned': {
      const chosen = (scope as ValueScope).targets?.[condition.target];
      const spell = ctx.state.stack.find((entry) => entry.id === chosen);
      if (spell === undefined) return false;
      if (condition.kind === 'targetSpellControllerPoisoned')
        return (
          (ctx.state.players.find((player) => player.id === spell.controllerId)?.poisonCounters ??
            0) >= condition.atLeast
        );
      return [...spell.targets, ...Object.values(spell.countTargets ?? {}).flat()].some((id) => {
        const permanent = ctx.state.battlefield.find((perm) => perm.id === id);
        return (
          permanent !== undefined &&
          selectPermanents(ctx, condition.selector, source).includes(permanent)
        );
      });
    }
    case 'alternativeCostPaid':
      return source.sourceCastState?.alternativeCostPaid === true;
    case 'opponentCastThisTurn':
      return opponentsOf(ctx, source.controllerId).some((opponent) =>
        (opponent.spellsCastThisTurnRecords ?? []).some(({ candidate }) =>
          selectMatches(candidate, condition.selector, source),
        ),
      );
    case 'targetIsPlayer': {
      const chosen = (scope as ValueScope).targets?.[condition.target];
      return ctx.state.players.some((player) => player.id === chosen);
    }
    case 'targetWas': {
      const candidate = (scope as ValueScope).targetCandidates?.[condition.target];
      return candidate !== undefined && selectMatches(candidate, condition.selector, source);
    }
    case 'chosenOptionIs': {
      if (source?.cardId === undefined) return false;
      const perm = sourceState();
      return perm !== undefined && perm.chosenOption === condition.value;
    }
    case 'controlsACommander':
      return ctx.state.battlefield.some(
        (p) => p.isCommander && p.controllerId === source.controllerId,
      );
    case 'controlsYourCommander':
      return ctx.state.battlefield.some(
        (p) =>
          p.isCommander &&
          p.ownerId === source.controllerId &&
          p.controllerId === source.controllerId,
      );
    case 'youAreMonarch':
      return ctx.state.monarchPlayerId === source.controllerId;
    case 'opponentIsMonarch':
      return (
        ctx.state.monarchPlayerId !== null &&
        opponentsOf(ctx, source.controllerId).some((p) => p.id === ctx.state.monarchPlayerId)
      );
    case 'attackingPlayerHasMoreLife': {
      // Printed dethrone: "attacks the player with the most life or tied for most life".
      const attacker =
        source.triggerObjectCardId === undefined ? sourceState() : eventObjectState(ctx, scope);
      const defenderId = defenderIdOf(attacker);
      const defender = ctx.state.players.find((p) => p.id === defenderId && !p.hasLost);
      if (defender === undefined) return false;
      const lives = ctx.state.players
        .filter((player) => !player.hasLost)
        .map((player) => player.life);
      const mostLife = lives.length === 0 ? 0 : Math.max(...lives);
      return defender.life === mostLife;
    }
    case 'defendingOpponentHasMoreLifeThanAnother': {
      // The attacked player is an event fact, not the attacker's current combat assignment.
      const defenderId = scope.triggerObjectFacts?.candidate.attackingDefenderId;
      const opponents = ctx.state.players.filter(
        (player) => !player.hasLost && player.id !== source.controllerId,
      );
      const defender = opponents.find((player) => player.id === defenderId);
      return (
        defender !== undefined &&
        opponents.some((player) => player.id !== defender.id && defender.life > player.life)
      );
    }
    case 'attackedPlayerHasMostLifeAmongOpponents': {
      // The attacked player is the trigger's retained event player, so the recheck on resolution
      // still knows who was attacked after the attacker phased out or left combat (CR 603.4).
      const defenderId =
        source.eventPlayerId ??
        defenderIdOf(
          source.triggerObjectCardId === undefined ? sourceState() : eventObjectState(ctx, scope),
        );
      const defender = ctx.state.players.find((p) => p.id === defenderId && !p.hasLost);
      if (defender === undefined) return false;
      return opponentsOf(ctx, source.controllerId).every((p) => p.life <= defender.life);
    }
    case 'attackingPlayerHasMoreLifeThanYou': {
      const attacker =
        source.triggerObjectCardId === undefined ? sourceState() : eventObjectState(ctx, scope);
      const defenderId = defenderIdOf(attacker);
      const defender = ctx.state.players.find((p) => p.id === defenderId && !p.hasLost);
      const controller = ctx.state.players.find((p) => p.id === source.controllerId);
      return defender !== undefined && controller !== undefined && defender.life > controller.life;
    }
    case 'putCounterOnCreatureThisTurn':
      return ctx.state.putCounterOnCreatureThisTurn?.includes(source.controllerId) === true;
    case 'createdTokenThisTurn':
      return ctx.state.createdTokenThisTurn?.[source.controllerId] === true;
    case 'exiledWithSourceAtLeast':
    case 'cardTypesExiledWithSourceAtLeast': {
      // Only cards still in exile count: one that left is no longer "exiled with" it.
      const self = sourceState();
      const linked =
        self !== undefined && 'exiledWithIds' in self ? (self.exiledWithIds ?? []) : [];
      const types = linked.flatMap((objectId: string) => {
        const card = ctx.state.exile.find((entry) => entry.id === objectId);
        return card === undefined
          ? []
          : [getDefByOracleId(ctx, card.oracleId, card.name).types as readonly string[]];
      });
      return condition.kind === 'exiledWithSourceAtLeast'
        ? types.filter((of) => of.includes(condition.cardType)).length >= condition.n
        : new Set(types.flat()).size >= condition.n;
    }
    case 'sourceWasCast': {
      // A resolving spell knows where it was cast from; a copy of it wasn't cast (CR 707.10).
      if (source.sourceCastState?.spellCastFrom !== undefined) {
        const from = source.sourceCastState.spellCastFrom;
        return from !== 'notCast' && (condition.fromZone ?? from) === from;
      }
      const self = sourceState();
      if (self === undefined) return false;
      if (self.castByPlayerId === undefined || self.castByPlayerId !== source.controllerId)
        return false;
      return condition.fromZone === undefined || self.castFromZone === condition.fromZone;
    }
    case 'wasKicked': {
      if (source?.cardId === undefined) return false;
      const perm = sourceState();
      if (perm !== undefined)
        return perm.wasKicked === true || ('kicked' in perm && perm.kicked === true);
      if (source.sourceCastState !== undefined) return source.sourceCastState.wasKicked;
      const stackObj = ctx.state.stack.find((s) =>
        source.objectId === undefined
          ? s.sourceCardId === source.cardId || s.card?.cardId === source.cardId
          : s.id === source.objectId,
      );
      return stackObj !== undefined && (stackObj.wasKicked === true || stackObj.kicked === true);
    }
    case 'announcedXAtLeast': {
      if (source.cardId === undefined) return false;
      const permanent = sourceState();
      if (permanent !== undefined) return (permanent.announcedX ?? 0) >= condition.n;
      if (source.sourceCastState !== undefined)
        return source.sourceCastState.announcedX >= condition.n;
      const stackObject = ctx.state.stack.find((candidate) =>
        source.objectId === undefined
          ? candidate.sourceCardId === source.cardId || candidate.card?.cardId === source.cardId
          : candidate.id === source.objectId,
      );
      return (stackObject?.announcedX ?? 0) >= condition.n;
    }
    case 'castFromGraveyard':
      if (source.sourceCastState !== undefined)
        return source.sourceCastState.castFromGraveyard === true;
      return ctx.state.stack.some(
        (candidate) =>
          candidate.id === source.objectId && candidate.card?.castFromZone === 'graveyard',
      );
    case 'castFromElsewhereThanHand':
      if (source.sourceCastState !== undefined)
        return source.sourceCastState.castFromElsewhereThanHand === true;
      return ctx.state.stack.some(
        (candidate) =>
          candidate.id === source.objectId &&
          candidate.card?.castFromZone !== undefined &&
          candidate.card.castFromZone !== 'hand',
      );
    case 'controlledAsYouCast':
      return source.sourceCastState?.controlledAsCast === true;
    case 'castDuringYourMainPhase':
      if (source.sourceCastState !== undefined)
        return source.sourceCastState.castDuringOwnMainPhase === true;
      return ctx.state.stack.some(
        (candidate) =>
          candidate.id === source.objectId && candidate.castDuringOwnMainPhase === true,
      );
    case 'hostInCombatWith': {
      const source_ = ctx.state.battlefield.find((perm) => perm.cardId === source.cardId);
      const host = ctx.state.battlefield.find((perm) => perm.id === source_?.attachedTo);
      return (
        host !== undefined &&
        selectPermanents(ctx, condition.selector, source).some(
          (perm) =>
            blockedAttackers(perm).includes(host.id) || blockedAttackers(host).includes(perm.id),
        )
      );
    }
    case 'sourceAttachedToCreature': {
      const attached = ctx.state.battlefield.find((perm) => perm.cardId === source.cardId);
      return ctx.state.battlefield.some(
        (perm) =>
          perm.id === attached?.attachedTo &&
          computeCharacteristics(ctx, perm).types.includes('Creature'),
      );
    }
    case 'escaped':
    case 'impended': {
      if (source.cardId === undefined) return false;
      const { kind } = condition;
      const permanent = sourceState();
      if (permanent !== undefined) return permanent[kind] === true;
      if (source.sourceCastState !== undefined) return source.sourceCastState[kind] === true;
      // As the permanent enters ("escapes with", impending's time counters) its spell is still here.
      return ctx.state.stack.some(
        (candidate) =>
          (source.objectId === undefined
            ? candidate.sourceCardId === source.cardId || candidate.card?.cardId === source.cardId
            : candidate.id === source.objectId) && candidate[kind] === true,
      );
    }
    case 'evoked': {
      if (source.cardId === undefined) return false;
      const permanent = sourceState();
      if (permanent !== undefined) return permanent.evoked === true;
      if (source.sourceCastState !== undefined) return source.sourceCastState.evoked === true;
      return false;
    }
    case 'hasCounters': {
      // SELF is used by Station's continuous threshold. Resolving it through selectPermanents
      // would recursively recompute the very characteristics whose condition is being checked.
      const matched =
        condition.selector.kind === 'self'
          ? (() => {
              const self = sourceState();
              return self === undefined ? [] : [self];
            })()
          : selectPermanents(ctx, condition.selector, source);
      return matched.some((perm) => {
        const count = condition.counter
          ? counterCount(perm.counters, condition.counter)
          : Object.values(perm.counters).reduce((a, b) => a + b, 0);
        return compare(count, condition.cmp, condition.n);
      });
    }
    case 'allOf':
      return condition.of.every((c) => evaluateCondition(ctx, c, source));
    case 'anyOf':
      return condition.of.some((c) => evaluateCondition(ctx, c, source));
    case 'not':
      return !evaluateCondition(ctx, condition.of, source);
    case 'mayPayLife':
      throw new Error(
        'engine bug: mayPayLife is a choice condition — use resolveCondition, not evaluateCondition',
      );
    case 'mayRevealCardFromHand':
      throw new Error(
        'engine bug: mayRevealCardFromHand is a choice condition — use resolveCondition, not evaluateCondition',
      );
    case 'mayPayMana':
      throw new Error(
        'engine bug: mayPayMana is a choice condition — use resolveCondition, not evaluateCondition',
      );

    default:
      assertNever(condition, 'condition');
  }
}

/**
 * Answer any condition, asking the controller when it is a choice. CR 119.4 permits
 * paying exactly the current life total, but never more than the player has.
 */
export function* resolveCondition(
  ctx: GameContext,
  condition: Condition,
  source: SelectorSource,
  sourceName: string,
): GameGen<boolean> {
  switch (condition.kind) {
    case 'mayPayLife': {
      // Looked up inline rather than via `state/objects.playerById`: `moveObject` calls into
      // this module, and importing back would close a runtime import cycle.
      const player = ctx.state.players.find((p) => p.id === source.controllerId);
      if (player === undefined) throw new Error(`unknown player ${source.controllerId}`);
      if (condition.n > player.life || (condition.n > 0 && playerLifeLocked(ctx, player.id)))
        return false;
      const outcome = yield {
        decisionType: 'general',
        player: player.id,
        prompt: `${sourceName} is entering. Pay ${condition.n} life to have it enter untapped?`,
        options: [
          {
            type: 'payLife',
            description: `Pay ${condition.n} life (enters untapped)`,
            data: { life: condition.n },
          },
          { type: 'decline', description: `Don't pay ${condition.n} life (enters tapped)` },
        ],
      };
      if (outcome.index !== 0) return false;
      payLife(ctx, player, condition.n);
      emit(ctx, 'costPaid', { player: player.id, source: sourceName, life: condition.n });
      return true;
    }
    case 'mayRevealCardFromHand': {
      const player = ctx.state.players.find((p) => p.id === source.controllerId);
      if (player === undefined) throw new Error(`unknown player ${source.controllerId}`);
      const label = condition.subtypes.join(' or ');
      const hasQualifying = player.hand.some((c) => {
        const def = ctx.defs.get(c.oracleId);
        return def !== undefined && condition.subtypes.some((st) => def.subtypes.includes(st));
      });
      // CR 701.15a: revealing requires actually having a qualifying card — an empty hand (or
      // one with no Mountain/Forest) simply cannot take this option, not "declines" it.
      if (!hasQualifying) return false;
      const outcome = yield condition.behold === true
        ? {
            decisionType: 'general',
            player: player.id,
            prompt: `${sourceName}: behold ${withArticle(label)} by revealing ${withArticle(label)} card from your hand?`,
            options: [
              { type: 'revealCard', description: `Reveal ${withArticle(label)} card` },
              { type: 'decline', description: "Don't reveal" },
            ],
          }
        : {
            decisionType: 'general',
            player: player.id,
            prompt: `${sourceName} is entering. Reveal ${withArticle(label)} card from your hand to have it enter untapped?`,
            options: [
              {
                type: 'revealCard',
                description: `Reveal ${withArticle(label)} card (enters untapped)`,
              },
              { type: 'decline', description: "Don't reveal (enters tapped)" },
            ],
          };
      if (outcome.index !== 0) return false;
      emit(ctx, 'revealCard', { player: player.id, source: sourceName, reason: label });
      return true;
    }
    case 'mayPayMana': {
      const player = ctx.state.players.find((p) => p.id === source.controllerId);
      if (player === undefined) throw new Error(`unknown player ${source.controllerId}`);
      const sources = manaSourcesFor(ctx, player.id);
      const allows = allowanceFor(ctx, player.id, { kind: 'other' });
      if (!canPay(condition.cost, player.manaEntries, sources, allows, lifeBudget(ctx, player)))
        return false;
      const outcome = yield {
        decisionType: 'general',
        player: player.id,
        prompt: `${sourceName}: pay ${describeManaCost(condition.cost)}?`,
        options: [
          { type: 'payMana', description: `Pay ${describeManaCost(condition.cost)}` },
          { type: 'decline', description: "Don't pay" },
        ],
      };
      if (outcome.index !== 0) return false;
      yield* payManaCost(ctx, player, condition.cost);
      return true;
    }
    case 'allOf': {
      for (const c of condition.of) {
        if (!(yield* resolveCondition(ctx, c, source, sourceName))) return false;
      }
      return true;
    }
    case 'anyOf': {
      for (const c of condition.of) {
        if (yield* resolveCondition(ctx, c, source, sourceName)) return true;
      }
      return false;
    }
    case 'not':
      return !(yield* resolveCondition(ctx, condition.of, source, sourceName));
    default:
      return evaluateCondition(ctx, condition, source);
  }
}
