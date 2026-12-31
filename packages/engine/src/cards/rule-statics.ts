/**
 * Rule-modifying statics (ADR 0010, Inc 13) — continuous effects that change the RULES of
 * casting or countering, rather than a permanent's characteristics.
 *
 * `StaticEffect`/`ContinuousOp` (`continuous-types.ts`) only express CR 613 layer operations
 * over PERMANENTS. "Your opponents can't cast spells" and "spells you cast cost {1} less" have
 * no permanent to apply an op to — the thing they modify is an action (casting) or an object
 * that is not yet on the battlefield (a spell on the stack) — so they get their own category
 * rather than being squeezed into the layer engine `gatherEffects` already assumes is
 * permanent-shaped.
 */

import type { Color } from '@mtg/shared';
import type { ManaUnit, ParsedManaCost } from '../mana/cost';
import type { Ability, AbilityCost, ActivatedAbility, Effect, TokenSpec } from './ability';
import type { Condition } from './condition';
import type { Selector } from './selector';
import type { Value } from './value';

/** The additional effect of a prevention static (CR 615.5); see `preventDamage`. */
export type PreventionFollowUp =
  | { do: 'mill'; who: 'you' | 'eachOpponent'; times: number }
  | { do: 'plusOneCounters'; count: 1 | 'prevented' }
  /**
   * "… and remove a +1/+1 counter from it" (Undergrowth Champion), or that many (Ugin's Conjurant).
   */
  | {
      do: 'removePlusOneCounters';
      count: 1 | 'prevented';
      /** "… then give each player a rad counter for each +1/+1 counter removed" (Bloatfly Swarm). */
      thenRadEach?: true;
    }
  /** "When damage is prevented this way, this creature deals that much damage to any other target." */
  | { do: 'triggerPreventedDamage' };

/** A keyword ability a static gives to spells as they're cast (`spellsHaveKeyword`). */
export type GrantedSpellKeyword =
  | { ability: 'ripple'; cards: number }
  | { ability: 'demonstrate' }
  | { ability: 'casualty'; power: number }
  | { ability: 'gravestorm' }
  | { ability: 'prowl'; cost: ParsedManaCost }
  /** "The replicate cost is equal to its mana cost" (Hatchery Sliver). */
  | { ability: 'replicate' };

/**
 * An event an extra-trigger static can name. `castsOrCopiesSpell` is its controller casting or
 * copying a spell; `drawsCard` is any player drawing a card, so it has no subject.
 */
export type DoubledTriggerEvent =
  'enters' | 'dies' | 'attacks' | 'dealsCombatDamageToPlayer' | 'castsOrCopiesSpell' | 'drawsCard';
export type RuleStatic =
  | { kind: 'cantBlockMatching'; filter: Selector }
  /** "This creature can block only creatures with flying" (Brazen Borrower), CR 509.1b. */
  | { kind: 'canBlockOnly'; blockers: Selector; attackers: Selector }
  /**
   * "All damage that would be dealt to you is dealt to enchanted creature instead" (Pariah): a
   * redirection (CR 614.9), so the damage keeps its source, and what would apply to damage dealt
   * to that creature then applies to it.
   */
  | { kind: 'redirectDamageToYou'; to: Selector }
  /**
   * "Creatures without flying can't attack" (Magus of the Moat), "Enchanted creature can't attack or
   * block" (Pacifism, with `cantBlockMatching`): a restriction on attacking anyone (CR 508.1c).
   */
  /** `powerAbove`: only creatures with power greater than it, read as attackers are declared. */
  | { kind: 'cantAttackMatching'; filter: Selector; powerAbove?: Value }
  /**
   * "Nonbasic lands don't untap during their controllers' untap steps" (Back to Basics): matching
   * permanents stay tapped through their own controller's untap step (CR 502.3). An effect that
   * untaps them at another time still does.
   */
  | {
      kind: 'doesntUntapMatching';
      filter: Selector;
      /** "As long as you control another snow permanent, …" (Winter's Rest), read as it untaps. */
      condition?: Condition;
    }
  /**
   * "Players can't untap more than one creature during their untap steps" (Smoke, Winter Orb):
   * each player chooses which matching permanents untap in their own untap step, up to `max` of
   * them (CR 502.3). Two of these don't add together: a permanent counts against each that
   * matches it. `condition` is read as the step untaps ("as long as this artifact is untapped").
   */
  | { kind: 'untapLimit'; filter: Selector; max: number; condition?: Condition }
  /** "All creatures able to block enchanted creature do so" (Lure, CR 509.1c). */
  | { kind: 'mustBeBlockedByAll'; filter: Selector }
  /**
   * "Each creature you control can block an additional creature each combat" (Brave the Sands),
   * "can block any number of creatures" (Wall of Glare). Two of these add together (CR 509.1b).
   */
  | { kind: 'blocksAdditional'; creatures: Selector; additional: number | 'any' }
  | { kind: 'cantBeSacrificed' }
  /**
   * "Spells and abilities your opponents control can't cause you to sacrifice permanents"
   * (Sigarda, Host of Herons): the instruction does nothing, and an offer to sacrifice can't be
   * taken. Costs its controller pays are still theirs to pay with a sacrifice.
   */
  | { kind: 'opponentsCantCauseSacrifice' }
  /** "~ can't be the target of abilities your opponents control" (Shanna, CR 115.1). */
  | { kind: 'cantBeTargetedByOpponentAbilities' }
  /** "Cards in graveyards can't be the targets of spells or abilities" (Ground Seal). */
  | { kind: 'graveyardCardsCantBeTargeted' }
  /**
   * "Enchanted creature can't be the target of spells or abilities your opponents control"
   * (Shielding Plax): the Aura's controller's opponents, whoever controls the creature.
   */
  | { kind: 'attachedCantBeTargetedByOpponents' }
  | { kind: 'cantAttackOwner' }
  /**
   * "You control enchanted creature" (Control Magic, Mind Control, Treachery; "enchanted
   * permanent", Confiscate): a layer 2 control-changing effect from a static ability (CR 613.1b,
   * 611.3a). It applies to whatever the source is attached to, for as long as it is, and the
   * source's current controller gets that permanent. Its timestamp is the source's (CR 613.7a),
   * so a later control effect beats it and an earlier one loses to it.
   */
  | { kind: 'controlsAttached' }
  /**
   * "You have hexproof" (Aegis of the Gods, Teyo): its controller can't be the target of spells or
   * abilities their opponents control (CR 702.11b, 702.11d).
   */
  | { kind: 'controllerHexproof' }
  /**
   * "You have protection from each of your opponents" (Absolute Virtue, CR 702.16k): nothing an
   * opponent controls can deal its controller damage, enchant them or target them.
   */
  | { kind: 'controllerProtectedFromOpponents' }
  /**
   * "All creatures attack enchanted creature's controller each combat if able" (Public Enemy): an
   * attack requirement on every creature that could attack that player.
   */
  | { kind: 'allAttackEnchantedController' }
  /**
   * "As long as you have seven or more cards in hand, you may pay {0} rather than pay cycling
   * costs" (New Perspectives).
   */
  | { kind: 'freeCycling'; minHand: number }
  /**
   * "Players can't gain life" (Giant Cindermaw) / "Your opponents can't gain life" (Knight of
   * Dusk's Shadow): a life gain those players would get doesn't happen (CR 119.7).
   */
  | { kind: 'cantGainLife'; who: 'all' | 'opponents' }
  /**
   * "If an opponent would gain life, that player loses that much life instead" (Tainted Remedy): a
   * replacement (CR 614.1a) that competes with that player's own life-gain replacements.
   */
  | { kind: 'opponentLifeGainBecomesLoss' }
  /**
   * "If an opponent would lose life during your turn, they lose twice that much life instead"
   * (Bloodletter of Aclazotz), "If an opponent would mill one or more cards, they mill twice that
   * many cards instead" (Bruvac): a replacement of the event (CR 614.1a), however it comes about.
   */
  | {
      kind: 'opponentLossMultiplier';
      event: 'loseLife' | 'mill';
      factor: number;
      yourTurnOnly?: true;
    }
  /**
   * A replacement of a card draw (CR 614.11). `who` is whose draw, from the source's controller's
   * point of view, and `exceptFirstInDrawStep` leaves alone "the first one they draw in each of
   * their draw steps". The drawing player then draws `drawerDraws` cards instead (0 skips the draw)
   * and the source's controller draws `controllerDraws`.
   * - `minimum`: the event is an instruction to draw that many cards or more (Alms Collector, "if
   *   an opponent would draw two or more cards"), replaced as a whole before any card is drawn.
   * - `emptyLibraryWins`: "while your library has no cards in it, you win the game instead"
   *   (Laboratory Maniac).
   * - `firstEachTurn`: "the first time you would draw a card each turn" (Scion of Halaster).
   * - `optional`: "you may instead" (Abundance).
   * - `instead`: what the drawing player does in place of the draw, as if it were theirs. A draw
   *   among those instructions is part of the replaced event, so this can't replace it again.
   */
  | {
      kind: 'drawReplacement';
      who: 'you' | 'opponent' | 'any';
      exceptFirstInDrawStep?: true;
      firstEachTurn?: true;
      optional?: true;
      instead?: Effect[];
      minimum?: number;
      emptyLibraryWins?: true;
      /** "If you would draw a card during your draw step" (Island Sanctuary). */
      duringYourDrawStep?: true;
      drawerDraws: number;
      controllerDraws: number;
    }
  /** "No more than two creatures can attack you each combat" (Crawlspace). */
  | { kind: 'attackerLimit'; max: number }
  /**
   * "You may activate abilities of creatures you control as though those creatures had haste"
   * (Thousand-Year Elixir): {T} and {Q} costs ignore CR 302.6, and nothing else does.
   */
  | { kind: 'activateAsThoughHaste' }
  /** "Combat damage can't be prevented" (Frenzied Baloth, CR 615.12). */
  | { kind: 'combatDamageCantBePrevented' }
  | { kind: 'opponentNonHandSpellCostIncrease'; amount: number }
  /**
   * "Noncreature spells cost {1} more to cast" (Thalia), "Spells your opponents cast cost {1} more
   * to cast" (Grand Arbiter Augustin IV), "Each spell costs {3} more to cast except during its
   * controller's turn" (Defense Grid). A cost increase (CR 601.2f): it is added to the total cost
   * before any reduction, applies to alternative and "without paying its mana cost" casts alike
   * (CR 118.9d), and never changes the spell's mana value. `filter` is read against the spell as
   * it is being cast; `opponentsOnly` exempts the static's controller; `exceptCastersTurn` turns it
   * off on the caster's own turn.
   */
  | {
      kind: 'spellCostIncrease';
      amount: number;
      filter?: Selector;
      opponentsOnly?: true;
      /** "Spells they cast this turn" (Academy Loremaster): only its controller's own. */
      yoursOnly?: true;
      exceptCastersTurn?: true;
    }
  /**
   * "You may cast [filter] spells as though they had flash" (Vedalken Orrery, Yeva) and "Any
   * player may cast [filter] spells as though they had flash" (Tidal Barracuda): a timing
   * permission only (CR 601.3b, 702.8a). It never lets a card be cast from another zone, changes
   * no cost, and never lets a land be played. `filter` is read against the spell as it would be
   * cast; `allPlayers` extends it to every player.
   */
  | {
      kind: 'castAsThoughFlash';
      filter?: Selector;
      allPlayers?: true;
      /** "The first creature spell you cast each turn" (Radagast): only until one was cast. */
      firstMatchingSpellOfTurn?: true;
      /** "The next sorcery spell you cast this turn" (Quicken): only until one is cast. */
      nextMatchingSpell?: true;
      /** How many spells the player had cast as a `nextMatchingSpell` permission was made. */
      afterSpells?: number;
      /** "During each opponent's end step" (Final-Word Phantom). */
      condition?: Condition;
    }
  /**
   * "You may cast Dragon spells without paying their mana costs" (Dracogenesis), "you may pay
   * {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast" (Fist of Suns): its
   * controller may cast a matching spell for the alternative cost `cost`, nothing by default (CR
   * 118.9). It is a cost permission only: it never lets a card be cast from another zone, it
   * cannot combine with another alternative cost (CR 118.9a), additional costs and commander tax
   * are still paid (CR 118.9d, 903.8), and an {X} in the mana cost is 0 (CR 107.3b). `filter` is
   * read against the spell face as it would be cast (CR 709.3b, 715.3c); without one it covers
   * every spell.
   */
  | {
      kind: 'castWithoutPayingManaCost';
      filter?: Selector;
      cost?: ParsedManaCost;
      /** "from your hand" (Omniscience), "from exile" (Tlincalli Hunter): only from there. */
      from?: 'hand' | 'exile';
      /** "Once each turn" (As Foretold): one spell a turn for each object with this ability. */
      oncePerTurn?: true;
      /** "Once during each of your turns" (Zaffai), with `oncePerTurn`. */
      yourTurnOnly?: true;
      /** "with mana value X or less, where X is …" (As Foretold), read as the spell is cast. */
      maxManaValue?: Value;
      /** "Any player may cast …" (Aluren). */
      allPlayers?: true;
      /** "… and as though they had flash" (Aluren): only when cast for this cost. */
      asThoughFlash?: true;
      /**
       * Something other than mana is paid: "discard a card that shares a color with that spell"
       * (Dream Halls), which a colorless spell can't use, or "pay life equal to that spell's mana
       * value" (Marshland Bloodcaster).
       */
      paidWith?: 'discardSharingColor' | 'lifeEqualToManaValue';
      /** "The next spell you cast this turn": gone once its controller has cast one more. */
      nextMatchingSpell?: true;
      afterSpells?: number;
    }
  /**
   * CR 103.6a: a Leyline begins the game on the battlefield. Gemstone Caverns adds conditions and
   * a cost: only for a player who isn't the starting player, with one counter of `withCounter`,
   * and "if you do, exile a card from your hand".
   */
  | {
      kind: 'beginOnBattlefieldFromOpeningHand';
      notStartingPlayer?: true;
      withCounter?: string;
      exileCardFromHand?: true;
    }
  | { kind: 'effectDiscardMayGoToLibraryTop' }
  /** Redirect a matching graveyard move before any zone-change or dies event. */
  | {
      kind: 'graveyardToExile';
      scope: 'all' | 'opponents';
      basis: 'owner' | 'controller';
      includeTokens: boolean;
      creatureFromBattlefieldOnly?: true;
      /** "When you do, create a … token" (Nemata): a reflexive trigger of the source's controller. */
      thenCreate?: TokenSpec;
    }
  /**
   * "If a spell or ability an opponent controls causes you to discard a card, you may reveal that
   * card and put it on top of your library instead" (Nephalia Academy), CR 614.1a.
   */
  | { kind: 'opponentDiscardMayGoToLibraryTop' }
  /**
   * "Spells your opponents cast that target a creature or planeswalker you control cost {2} more to
   * cast" (Kasmina): a cost increase that depends on the targets (CR 601.2f). It applies once to a
   * spell, or with `perTarget` once for each matching permanent the spell targets, each of which
   * has the ability itself (Jubilant Skybonder). `taxed` is read from this permanent's view.
   */
  | { kind: 'targetingCostIncrease'; amount: number; taxed: Selector; perTarget?: true }
  /**
   * "… can be the targets of spells and abilities as though they didn't have hexproof": hexproof of
   * the controller's opponents' creatures stops nobody (`anyone`, Nowhere to Run), or that and the
   * opponents' own hexproof don't stop the controller (`you`, Detection Tower).
   */
  | {
      kind: 'ignoresHexproof';
      by: 'anyone' | 'you';
      of: 'opponentsCreatures' | 'opponentsAndCreatures';
    }
  /** "Ward abilities of [creatures your opponents control] don't trigger" (Nowhere to Run). */
  | { kind: 'opponentsWardDoesntTrigger' }
  /** "… activate the loyalty abilities of planeswalkers you control twice each turn" (CR 606.3). */
  | { kind: 'loyaltyTwiceEachTurn' }
  /** "You may activate equip abilities any time you could cast an instant" (Leonin Shikari). */
  | { kind: 'equipAtInstantSpeed' }
  /** "Unlock costs you pay cost {1} less" (Inquisitive Glimmer), CR 709.5e. */
  | { kind: 'unlockCostReduction'; amount: number }
  /**
   * "If a nontoken creature would enter and it wasn't cast, exile it instead" (Containment Priest),
   * CR 614.1a. A creature entering at the same time as the source is not affected.
   */
  | { kind: 'uncastCreaturesEnterExiled' }
  /**
   * "All creatures can attack your opponents and planeswalkers your opponents control as though
   * those creatures had haste" (Frenzied Saddlebrute): summoning sickness still stops an attack on
   * the source's controller.
   */
  | { kind: 'attackYourOpponentsAsThoughHaste' }
  /**
   * "You may have that creature assign its combat damage as though it weren't blocked" (Siege
   * Behemoth, Indomitable Might): the creature's controller chooses as damage is assigned (CR
   * 510.1c). `whileAttacking`: only while the source itself is attacking.
   */
  | { kind: 'mayAssignAsThoughUnblocked'; creatures: Selector; whileAttacking?: true }
  /** "Tapped creatures you control can block as though they were untapped" (Masako). */
  | { kind: 'tappedMayBlock'; creatures: Selector }
  /** "~ can be attached only to a creature with power 3 or greater" (O-Naginata), CR 301.5c. */
  | { kind: 'attachesOnlyToPower'; atLeast: number }
  /** "Spells you cast cost {1} less to cast" (Temur Battlecrier) / Eminence (The Ur-Dragon). */
  | {
      kind: 'costReduction';
      /**
       * "Equip abilities you activate that target this creature cost {2} less" (Dwarven Mauler):
       * only an equip ability whose target matches this.
       */
      equipTarget?: Selector;
      /** "This Equipment's equip abilities" (Firion's token): only the source's own. */
      ownEquip?: true;
      /** Generic-mana amount to reduce by. A `Value` so a dynamic count (Temur Battlecrier's
       * "for each creature you control with power 4 or greater") is expressed the same way a
       * fixed {1} (Eminence) is. */
      amount: Value;
      /** Colored-mana reduction (CR 601.2f — Morophon's {W}{U}{B}{R}{G} reduction). */
      coloredAmount?: ParsedManaCost;
      /** Restrict to spells matching this (printed) filter — "Dragon spells". Absent ⇒ any spell. */
      filter?: Selector;
      /** "OTHER Dragon spells" (Ur-Dragon) — excludes the source's own printed card. */
      excludesSelf?: boolean;
      /** "During your turn" (Temur Battlecrier) — inactive on any other player's turn. */
      yourTurnOnly?: boolean;
      /** "During turns other than yours" (Geyser Drake) — inactive on its controller's turn. */
      notYourTurnOnly?: true;
      /** "Spells you cast from your graveyard" (Gravebreaker Lamia): only a cast from a graveyard. */
      fromGraveyard?: true;
      /** "Spells you cast from exile" (Commander Liara Portyr). */
      fromExile?: true;
      /**
       * "The second spell you cast each turn" (Uthros Psionicist): only while the caster has cast
       * exactly `n - 1` spells this turn. The spell being cast is counted once it becomes cast
       * (CR 601.2i), after its total cost was determined (CR 601.2f).
       */
      nthSpellOfTurn?: number;
      /**
       * "The first creature spell you cast each turn" (Shadow in the Warp): only while the caster
       * has cast no spell matching `filter` this turn.
       */
      firstMatchingSpellOfTurn?: true;
      /** "The next instant or sorcery spell you cast this turn" (Kaza), as `castAsThoughFlash`'s. */
      nextMatchingSpell?: true;
      afterSpells?: number;
      /**
       * "… for each card with the same name as that spell in your graveyard" (Locket of
       * Yesterdays): `amount` is multiplied by how many cards in the reduction's controller's
       * graveyard share the spell's name. The spell itself is not one of them.
       */
      perSameNameInGraveyard?: true;
      /** "This effect can't reduce the amount of mana this spell costs by more than {5}". */
      maximum?: number;
      /** Eminence (CR 702.114): active from the command zone too, not just the battlefield. */
      alsoFromCommandZone?: boolean;
      /** Affinity-style reduction printed on the spell itself, not granted from the battlefield. */
      selfOnly?: boolean;
      /**
       * "Boast abilities you activate cost {1} less to activate for each Dragon you control"
       * (Dragonkin Berserker) — this reduction applies to ACTIVATING an ability, not casting a
       * spell. Omitted defaults to `'cast'`, the overwhelmingly common case every other card
       * here uses.
       */
      appliesTo?: 'cast' | 'activate';
      /**
       * "Spells you cast that target a creature cost {2} less to cast" (Killian, Ink Duelist): the
       * reduction applies only when one of the spell's chosen targets matches. Total cost is
       * locked in after targets are chosen (CR 601.2c, 601.2f), so `costReductionFor` leaves these
       * out and `targetedCostReductionFor` prices them against the actual targets.
       */
      targetFilter?: Selector;
      /**
       * `targetFilter` describes a SPELL on the stack ("if it targets a blue spell", Mystical
       * Dispute). Without it the filter matches only permanents: "target a creature" means a
       * creature permanent, never a creature spell (CR 115.1, 109.2).
       */
      targetsSpell?: true;
      /**
       * "Boast abilities you activate cost {1} less" (Dragonkin Berserker): an activation
       * reduction for Boast abilities only (CR 702.142), whatever permanent has them.
       */
      boastOnly?: true;
      /**
       * "Activated abilities of cards in your graveyard cost {2} less to activate" (Convergence of
       * Dominion): an activation reduction for graveyard-zone abilities only.
       */
      graveyardAbilities?: true;
      /**
       * "Cycling abilities you activate cost {2} less" (Fluctuator): an activation reduction for
       * cycling and typecycling abilities only (CR 702.29), which are activated from the hand.
       */
      cyclingOnly?: true;
      /** "This effect can't reduce the mana in that ability's activation cost to less than N". */
      minimumMana?: number;
      /** "As long as you control your commander" — the reduction applies only while true. */
      condition?: import('./condition').Condition;
      /**
       * "Creature spells of the chosen type cost {2} less to cast" (Urza's Incubator): no "you
       * cast", so the reduction applies to every player's spells, not only its controller's.
       */
      allPlayers?: true;
    }
  /**
   * "Creature spells you control can't be countered" (Rhythm of the Wild) — a STATE-DEPENDENT
   * rule, unlike `Ability.cantBeCountered`'s fixed-at-cast property (Last March of the Ents):
   * this one exists only while the source is on the battlefield and can stop applying if it
   * leaves before the spell resolves.
   */
  | {
      kind: 'cantBeCountered';
      filter?: Selector;
      /** "Creature spells can't be countered" (Gaea's Herald): every player's spells. */
      allPlayers?: true;
      /** "… by blue or black spells" (Autumn's Veil): only by a spell of one of these colors. */
      bySpellsOfColors?: Color[];
    }
  /**
   * "Creatures you control can't be the targets of blue or black spells this turn" (Autumn's Veil):
   * anyone's spells, and whichever permanents match at the time (CR 611.2c).
   */
  | { kind: 'cantBeTargetedBySpells'; affects: Selector; colors: Color[] }
  /**
   * "This turn, each creature you control enters with an additional +1/+1 counter on it" (Zameck
   * Guildmage): an entry replacement no permanent has (CR 614.1c). A permanent's own is
   * `CardDefinition.additionalCountersOnEntry`.
   */
  | { kind: 'additionalCountersOnEntry'; affects: Selector; counter: string; count: Value }
  /**
   * "Your opponents can't cast spells during your turn" (Dragonlord Dromoka). `who: 'you'` binds
   * only the source's controller ("You can't cast creature spells", Steel Golem), and
   * `creatureSpellsOnly` limits it to creature spells, read from the spell's own types as it is
   * cast.
   */
  | {
      kind: 'cantCastSpells';
      who: 'opponents' | 'all' | 'you';
      yourTurnOnly: boolean;
      duringCombatOnly?: boolean;
      creatureSpellsOnly?: true;
      /**
       * Only spells cast from some zones: "from anywhere other than their hands" (Drannith
       * Magistrate) or "from graveyards" (Ashes of the Abhorrent).
       */
      from?: 'notHand' | 'graveyard';
      /** "Players can cast spells only during their own turns" (Dosan the Falling Leaf). */
      offTurnOnly?: true;
      /** "As long as this Equipment is attached to a creature" (Conqueror's Flail). */
      whileAttached?: true;
    }
  /** Each player's own cast tally applies, including spells cast before the source entered. */
  | {
      kind: 'spellCastLimit';
      category: 'any' | 'noncreature' | 'nonartifact';
      limit: number;
      /** "Enchanted player can't cast more than one spell each turn" (Curse of Exhaustion). */
      /** `you`: "you can cast only one more spell this turn" (Irencrag Feat). */
      who?: 'enchantedPlayer' | 'you';
    }
  /** "Each player can't draw more than one card each turn" (Spirit of the Labyrinth). */
  | { kind: 'drawLimit'; who: 'all' | 'opponents'; limit: number }
  /** "You can't play lands" (Aggressive Mining). Putting one onto the battlefield is not a play. */
  | { kind: 'cantPlayLands'; who: 'all' | 'you' }
  /** "Players can't … activate abilities of cards in graveyards" (Ashes of the Abhorrent). */
  | { kind: 'cantActivateGraveyardAbilities' }
  | { kind: 'otherPermanentsEnterTapped'; filter: Selector }
  /**
   * "Untap all permanents you control during each other player's untap step" (Seedborn Muse,
   * CR 502.3): part of the untap turn-based action of every player but the source's controller,
   * so it uses no stack. `filter` narrows which of the controller's permanents untap.
   */
  | { kind: 'untapDuringOthersUntapSteps'; filter?: Selector; condition?: Condition }
  | { kind: 'suppressObjectTriggers'; events: ('enters' | 'dies')[]; filter: Selector }
  /**
   * "You may cast Dragon spells from the top of your library" (Korlessa, Scale Singer).
   * `lifeInsteadOfMana`: "If you cast a spell this way, pay life equal to its mana value rather
   * than pay its mana cost" (Bolas's Citadel) — an alternative cost (CR 118.9), so a spell cast
   * under it is never cast for mana, and X is 0 (CR 107.3b).
   */
  | {
      kind: 'castFromZone';
      zone: 'libraryTop';
      filter?: Selector;
      lifeInsteadOfMana?: true;
      /** "… by sacrificing a nonland permanent in addition to paying their other costs" (Into the Pit). */
      extraCosts?: AbilityCost[];
      /**
       * "If you cast a creature spell this way, it gains haste until end of turn" (Thundermane
       * Dragon) or "that creature enters with an additional +1/+1 counter on it" (Mikey & Don).
       */
      creatureSpellGets?: { haste: true } | { counter: string };
    }
  /** Private permission to look, without revealing the library top to other players. */
  | { kind: 'lookTopLibrary' }
  /**
   * "You may cast Dinosaur creature spells from among cards you own exiled with this creature. If
   * you cast a spell this way, that creature enters with a finality counter on it" (Intrepid
   * Paleontologist).
   */
  | { kind: 'castOwnExiledWithSource'; filter: Selector; entersWithCounter: string }
  /** "You may play lands from the top of your library/your graveyard." */
  | {
      kind: 'playFromZone';
      zone: 'libraryTop' | 'graveyard';
      filter?: Selector;
      /** Muldrotha-style permission is active only during its controller's turn. */
      yourTurnOnly?: boolean;
      /** Maximum uses of this permission for each permanent type during a turn. */
      permanentTypeBudget?: number;
      /** "Once each turn" / "once during each of your turns" (Gisa and Geralf): one use a turn. */
      oncePerTurn?: true;
      /**
       * "If a spell cast this way would be put into your graveyard, exile it instead" (Kess): read
       * only with `oncePerTurn`, whose use names the one permission the spell was cast under.
       */
      exileAfter?: true;
      /** "with mana value less than or equal to the number of quest counters on ~" (Arcade Gannon). */
      maxManaValue?: Value;
      /**
       * What the permanent played or cast this way gains: "When this permanent is put into a
       * graveyard from the battlefield, …" (Serra Paragon), or that it's exiled instead of leaving
       * the battlefield (The Eighth Doctor). Read only with `oncePerTurn`, as `exileAfter` is.
       */
      permanentGains?: { addTrigger: Ability } | { exileIfLeaves: true };
      /** "When you do, create a Food token" (The Fourth Doctor, CR 603.12): with `oncePerTurn`. */
      whenUsed?: Ability;
      /** "As long as an opponent controls more lands than you, …" (Verge Rangers). */
      condition?: Condition;
    }
  /**
   * Add mana inline when a matching permanent is tapped for mana: one of its mana abilities with
   * {T} in its cost is activated (CR 106.12). "Sacrifice this land: Add {G}" is not tapping it for
   * mana, so it gets nothing.
   */
  | {
      kind: 'manaActivationRider';
      source: Selector;
      /**
       * Any mana ability of the source, {T} in its cost or not: "whenever a land's ability causes
       * you to add one or more mana" (Caged Sun). Absent, only an ability that taps it.
       */
      anyManaAbility?: true;
      /** "A land with the same name as the exiled card" (Extraplanar Lens, CR 607.2a). */
      namedLikeExiled?: true;
      /** "… and this enchantment deals 1 damage to the player" who tapped it (Overabundance). */
      damage?: number;
      add:
        | { kind: 'fixed'; units: ManaUnit[] }
        /** "An additional {G} for each Elf on the battlefield" (Elvish Guidance). */
        | { kind: 'forEach'; unit: ManaUnit; count: Value }
        | { kind: 'oneOfProducedTypes' }
        /** Caged Sun: one more mana of the source's chosen color, when that color is produced. */
        | { kind: 'chosenColorIfProduced' }
        /**
         * "If you tap a permanent for mana, it produces twice as much of that mana instead"
         * (Mana Reflection): a replacement of the ability's own mana (CR 614.1a), so it never
         * multiplies what a triggered mana ability adds on top.
         */
        | { kind: 'multiply'; factor: number };
    }
  /** "Play with the top card of your library revealed." */
  | { kind: 'revealTopLibrary' }
  /**
   * "The same is true for creature spells you control and creature cards you own that aren't on
   * the battlefield" (Biotransference): an object of `ifType` gains `addTypes` on the stack (if
   * this permanent's controller controls it) and in every other zone but the battlefield (if they
   * own it). The battlefield half is an ordinary layer 4 static. `unlessType` leaves out objects
   * of that type ("nonland permanent cards", Encroaching Mycosynth); `creatureTypes` adds every
   * creature type (Maskwood Nexus) or the one chosen as this permanent entered (Arcane Adaptation).
   */
  | {
      kind: 'alsoTypesOffBattlefield';
      ifType: string;
      unlessType?: string;
      addTypes: string[];
      creatureTypes?: 'all' | 'chosen';
      /** The chosen type replaces their creature types (Conspiracy). */
      replaces?: true;
      /** "Land cards in your library are basic" (Rootpath Purifier): there, and only there. */
      libraryBasic?: true;
    }
  /**
   * "Each nonland card in your hand without foretell has foretell. Its foretell cost is equal to
   * its mana cost reduced by {2}." (Dream Devourer, CR 702.143a): the foretell special action
   * for its controller's hand cards, each keeping that cost once foretold.
   */
  | { kind: 'grantForetell'; reduction: number }
  /**
   * "Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana
   * cost." (Young Deathclaws): cards in the controller's hand or graveyard have an ability that
   * functions there, while the static applies (CR 113.6, 604.3). See `state/zone-grants.ts`.
   */
  | {
      kind: 'cardsInZoneHave';
      zone: 'hand' | 'graveyard';
      filter: Selector;
      yourTurnOnly?: true;
      /** "Each Sliver card in each player's hand" (Homing Sliver), not only its controller's. */
      everyPlayer?: true;
      grant:
        | { kind: 'activated'; activatedAbility: ActivatedAbility }
        // Priced by the card itself: its mana cost, or its mana value for encore {X}.
        | { kind: 'scavenge' }
        | { kind: 'encore' }
        | { kind: 'flashback' }
        | { kind: 'retrace' }
        /** For its mana cost (Falkenrath Gorger). Read as the card is discarded (CR 702.35a). */
        | { kind: 'madness' }
        /** For `cost`, or for its mana cost reduced by `reducedBy` (CR 702.94a). */
        | { kind: 'miracle'; cost: ParsedManaCost }
        | { kind: 'miracle'; reducedBy: number }
        | { kind: 'warp'; cost: ParsedManaCost };
    }
  /** Additional land plays available to the controller each turn. */
  | { kind: 'additionalLandDrops'; count: Value }
  /** Opponents/players cannot activate abilities of matching battlefield sources. */
  | {
      kind: 'cantActivateAbilities';
      who: 'opponents' | 'all';
      yourTurnOnly: boolean;
      filter: Selector;
      /** "… unless they're mana abilities" (Faith's Fetters, CR 605.1a). */
      exceptManaAbilities?: true;
    }
  /** "If a creature you control that entered this turn would deal damage, it deals twice that
   * much damage instead" (Neriv, Heart of the Storm) — a damage REPLACEMENT effect (CR 616). */
  | { kind: 'damageDoubled'; sourceFilter: Selector }
  /** "Sources would deal damage to an opponent or their permanents" (Gisela). */
  | { kind: 'damageDoubledToOpponents'; sourceControllerOnly?: true }
  /**
   * A damage replacement (CR 614.1a, 616.1): "If a source you control would deal damage to a
   * permanent or player, it deals triple that damage instead" (Fiery Emancipation), "If a red
   * source you control would deal damage to an opponent or a permanent an opponent controls, it
   * deals that much damage plus 2 instead" (Torbran). Each damage event (one source to one
   * recipient) is replaced once (`factor` multiplies, `plus` adds); when several apply, the
   * affected player orders them (`damage-modifiers.ts`).
   *
   * - `sourceFilter`: the source as it deals the damage, from this permanent's point of view
   *   (`YOURS` for "you control"). Absent: any source.
   * - `excludesSelf`: "another source" — never this permanent's own damage.
   * - `permanentSource`: the subject names a permanent ("a creature you control", "a Lizard ...
   *   you control") rather than a source (CR 109.2): a card dealing damage from another zone
   *   (channel, a spell) is not matched; a permanent that has left is, as it last existed.
   * - `recipient`: `any` ("a permanent or player"), `opponents` ("an opponent or a permanent an
   *   opponent controls"), or `opponentPlayers` ("an opponent").
   * - `noncombatOnly`: "noncombat damage" (Solphim, Tor Wauki).
   * - `spellSource`: the source is a spell ("a red instant or sorcery spell you control", Fire
   *   Servant), so a card dealing damage any other way is not matched.
   * - `plusValue`: an amount read as the damage would be dealt, from this permanent as it is then:
   *   its counters (Fated Firepower) or its power (Hawkeye, Young Avenger).
   */
  | {
      kind: 'damageReplacement';
      sourceFilter?: Selector;
      excludesSelf?: true;
      permanentSource?: true;
      /** `enchantedPlayer`: only damage to the player this Aura enchants (Curse of Bloodletting). */
      recipient: 'any' | 'opponents' | 'opponentPlayers' | 'enchantedPlayer';
      noncombatOnly?: true;
      spellSource?: true;
      factor?: number;
      plus?: number;
      plusValue?: Extract<Value, { kind: 'countersOnSelf' | 'powerOfSource' }>;
    }
  /**
   * "If you would gain life, you gain twice that much life instead" (Rhox Faithmender), "...
   * that much life plus 1 instead" (Knight of Dawn's Light): a replacement of each life-gain
   * event of this permanent's controller (CR 614.1a, 119.10). Several are ordered by that player
   * (CR 616.1); "whenever you gain life" sees only the final amount.
   */
  | { kind: 'lifeGainReplacement'; factor?: number; plus?: number }
  /** "Sources would deal damage to you or your permanents" (Gisela). */
  | { kind: 'damageHalvedToYou' }
  /**
   * "Prevent all combat damage that would be dealt to this creature" (Guard Gomazoa) — a CR 615
   * prevention effect of the permanent itself, so it stops with the permanent's abilities.
   */
  | { kind: 'preventCombatDamageToSelf' }
  /**
   * "Prevent all combat damage that would be dealt to attacking creatures you control" (Dolmen
   * Gate) / "… to and dealt by this creature" (Fog Bank) / "Prevent all damage that would be dealt
   * to creature tokens you control" (Emmara Tandris): a CR 615 prevention effect of this
   * permanent. Damage to a permanent matching `recipientFilter`, or from a source permanent
   * matching `sourceFilter`, is prevented; `combatOnly` limits it to combat damage.
   *
   * - `toYou`: also damage to this permanent's controller (Blessed Sanctuary, Angel of Suffering).
   * - `toOpponentsFromYourSources`: damage a source you control would deal to an opponent (The
   *   Mindskinner).
   * - `prevents`: how much of it, when not all: "prevent 1 of that damage" (Djeru) or "prevent all
   *   but 1 of that damage" (Temple Altisaur).
   * - `andThen`: what else happens, by the amount that would have been dealt (CR 615.5). It still
   *   happens when the damage can't be prevented (CR 615.12): a mill of `times` that many cards by
   *   you or each opponent, or +1/+1 counters on the permanent, one (`count: 1`) or that many.
   */
  | {
      kind: 'preventDamage';
      recipientFilter?: Selector;
      sourceFilter?: Selector;
      combatOnly?: true;
      noncombatOnly?: true;
      toYou?: true;
      toOpponentsFromYourSources?: true;
      prevents?: { only: number } | { allBut: number };
      /**
       * Only while the permanent has a counter of this kind ("while it has a +1/+1 counter on it").
       * Damage dealt at the same time is one event: it is all prevented if the counter was there.
       */
      whileCounter?: string;
      andThen?: PreventionFollowUp;
    }
  /** "If an effect would create one or more tokens under your control, it creates twice that many instead." */
  | { kind: 'tokenCountMultiplier'; multiplier: number }
  /**
   * "If you would create one or more Treasure tokens, instead create those tokens plus an
   * additional Treasure token" (Xorn), "if one or more creature tokens would be created under your
   * control, that many 4/4 white Angel creature tokens … are created instead" (Divine Visitation),
   * CR 614.1a. `when` is the kind of token watched: a card type, a subtype, or any token. `how`
   * adds one `token` to the event, adds one for each watched token (Bilbo's Food and Treasure), or
   * replaces the characteristics of each watched token.
   */
  | {
      kind: 'tokenCreationReplacement';
      when: 'token' | 'Creature' | 'Artifact' | 'Treasure' | 'Food' | 'Clue';
      how: 'plusOne' | 'plusEach' | 'instead';
      token: TokenSpec;
    }
  /**
   * "If you would create one or more tokens, you may instead create that many <tokens> or that many
   * <tokens>" (Jinnie Fay), or that many copies of a creature you choose other than the source
   * (Esix) or of the equipped creature (Mirrormind Crown), CR 614.1a. `first`: only the first time
   * its controller would create tokens each turn, or during each of their own turns.
   */
  | {
      kind: 'mayCreateTokensInstead';
      alternatives?: TokenSpec[];
      copying?: 'anotherCreature' | 'equippedCreature';
      first?: 'eachTurn' | 'yourTurns';
    }
  /** A CR 616 replacement for counters placed on a matching permanent. */
  | {
      kind: 'counterPlacementReplacement';
      filter: Selector;
      counter?: string;
      /** 0: "can't have +1/+1 counters put on them" (Blightbeetle). */
      multiplier: number;
      /** -1: "that many -1/-1 counters minus one" (Vizier of Remedies). */
      addition: number;
      /**
       * "If an EFFECT would put one or more counters" (Doubling Season): counters put as a cost,
       * such as a loyalty ability's +N, are not put by an effect, so it does not apply to them.
       */
      effectsOnly?: true;
    }
  /**
   * "Creatures can't attack you unless their controller pays {N} per creature" (Ghostly Prison):
   * taxes attacks on this permanent's controller only. `includePlaneswalkers` also taxes attacks
   * on planeswalkers they control ("you or planeswalkers you control", Norn's Annex).
   */
  | {
      kind: 'attackTax';
      amount: number;
      /** "{X} …, where X is the number of enchantments you control" (Sphere of Safety), in addition. */
      count?: Value;
      phyrexianColor?: Color;
      includePlaneswalkers?: boolean;
    }
  /**
   * "Creatures matching `filter` can't attack you or planeswalkers you control" (Combat
   * Calligrapher, Eriette, Rite of the Raging Storm), or, with `cost`, "… unless their controller
   * pays {X}" (Nils, Discipline Enforcer: X is the number of counters of all kinds on that
   * creature). `filter` is read against the creature as it would attack, from this permanent's
   * controller's point of view, and the restriction is about attacks on that controller only. A
   * restriction always wins over an attack requirement (CR 508.1c), and a cost is paid per
   * creature, never forced (CR 508.1d, 508.1g-h).
   */
  | {
      kind: 'attackRestriction';
      filter: Selector;
      /** False for "can't attack you" alone (Blazing Archon): their planeswalkers stay open. */
      includePlaneswalkers: boolean;
      cost?: { perCounterOnCreature: true };
    }
  /**
   * "Each player may attack only the nearest opponent in the chosen direction and planeswalkers
   * controlled by that opponent" (Pramikon, Sky Rampart): the direction is the source's chosen
   * option, `left` or `right`, made as it entered. It applies to every player, the source's
   * controller included, and several such statics intersect.
   */
  | { kind: 'attackOnlyNearestOpponent' }
  /**
   * "If a creature an opponent controls attacks, all creatures that opponent controls attack if
   * able" (War's Toll): a requirement on the whole declaration of each opponent of the source's
   * controller. Either nothing attacks or every creature that can attack without paying a cost
   * does (CR 508.1d); declaring no attack at all stays legal.
   */
  | { kind: 'opponentsAttackWithAll' }
  /**
   * "This creature can't attack alone" / "can't block alone" (Toby's Beast token). The creature
   * is this permanent itself. Attacking alone means being the only creature declared as an
   * attacker; blocking alone means being the only creature its controller declares as a blocker
   * (CR 506.5). Such a creature may be declared only together with another one.
   */
  | { kind: 'cantAttackAlone' }
  | { kind: 'cantBlockAlone' }
  /**
   * "This token crews Vehicles as though its power were 2 greater" (Pilot tokens), "using its
   * toughness rather than its power" (Giant Ox): what it counts for toward a crew cost
   * (`crewPower`). "Saddles Mounts and crews Vehicles" is the same rule; Saddle isn't modeled.
   */
  | { kind: 'crewPower'; plus?: number; byToughness?: true; saddlesToo?: true }
  /**
   * "~ can't attack or block unless you control seven or more lands" (Topiary Stomper, Rhonas,
   * Bontu): a restriction of THIS creature, lost with its abilities. `unless` is checked as
   * attackers (`attack`) or blockers (`block`) are declared (CR 508.1c, 509.1b); a later change
   * never removes it from combat.
   */
  | { kind: 'cantAttackOrBlockUnless'; attack: boolean; block: boolean; unless: Condition }
  /**
   * "You may exert ~ as it attacks" (Glorybringer): an optional cost to attack with THIS creature
   * (CR 508.1g, 701.43d). `firstEachTurn`: "If ~ hasn't been exerted this turn" (Combat Celebrant).
   */
  | { kind: 'mayExertAsItAttacks'; firstEachTurn?: true }
  /** Enlist (CR 702.154): tap a nonattacking creature as this one attacks, and add its power. */
  | { kind: 'enlist' }
  /** "You may reveal the first card you draw each turn as you draw it", to copy it (Kefnet). */
  | { kind: 'copyFirstDrawEachTurn' }
  /**
   * "~ attacks an opponent with the most life among your opponents each combat if able, unless
   * <condition>" (Galactus): a requirement of THIS creature, lost with its abilities. Attacking a
   * player with the most life among its controller's opponents (any of them, on a tie) obeys it;
   * a planeswalker never does. It is read as attackers are declared and does not apply while
   * `unless` holds.
   */
  | { kind: 'attackRequirement'; target: 'opponentWithMostLife'; unless?: Condition }
  /**
   * "This creature can't be blocked except by N or more creatures" (Hexmark Destroyer). The
   * attacker is this permanent itself. Either none block it or at least `minimum` do (CR 509.1b),
   * as menace is the case of two.
   */
  | { kind: 'minBlockers'; minimum: number }
  /**
   * A block restriction on attackers matching `attackers`, read from this permanent's view
   * (`SELF`, `attachedToSource` for "equipped creature", or a group such as "Slivers"), CR 509.1b:
   * - `onlyBy`: "can't be blocked except by Walls" (Prowler's Helm, Shifting Sliver);
   * - `notBy`: "can't be blocked by creatures with power 2 or less" (Steel Leaf Champion, Ox Drover);
   * - `notByGreaterPower`: "can't be blocked by creatures with greater power" (Ant-Man);
   * - `maxBlockers`: "can't be blocked by more than one creature" (Alpha Authority, Flopsie), a
   *   property of the whole declaration, so it is checked beside menace, not per blocker.
   * Every check happens as blockers are declared; a later change never removes a blocker.
   */
  | {
      kind: 'blockRestriction';
      attackers: Selector;
      onlyBy?: Selector;
      notBy?: Selector;
      notByGreaterPower?: true;
      maxBlockers?: number;
    }
  /**
   * "Creatures with power less than this creature's power can't block creatures you control"
   * (Champion of Lambholt): attackers matching `attackerFilter`, read from this permanent's
   * controller's point of view, can't be blocked by a creature whose power is less than this
   * permanent's CURRENT power. Lost with its abilities; copies have it.
   */
  | { kind: 'cantBlockCreatures'; attackerFilter: Selector; blockerPowerLessThanSource: true }
  /** Opposing spells that target this permanent cost life during announcement. */
  | { kind: 'targetLifeTax'; amount: number }
  | { kind: 'convoke' }
  | { kind: 'improvise' }
  /** "You may tap any number of untapped creatures you control. … costs {1} less … for each" (Explosive Singularity). */
  | { kind: 'tapCreaturesDiscount' }
  /** Casualty or gravestorm printed on the spell itself. */
  | { kind: 'hasSpellKeyword'; grants: GrantedSpellKeyword }
  /** "Spend only mana produced by creatures to cast this spell" (Myr Superion). */
  | { kind: 'onlyCreatureMana' }
  /**
   * "As long as this artifact is untapped, each spell that would cost less than three mana to cast
   * costs three mana to cast" (Trinisphere), only while its source is untapped: applied last to
   * the total cost (CR 601.2f), whatever made it cheap, "without paying its mana cost" included.
   */
  | { kind: 'spellsCostAtLeast'; minimumMana: number }
  /** "If you would lose unspent mana, that mana becomes colorless instead" (Horizon Stone). */
  | { kind: 'unspentManaBecomesColorless' }
  /** "Your opponents play with their hands revealed" (Telepathy). */
  | { kind: 'opponentsRevealHands' }
  /** "Instant and sorcery spells you control have lifelink" (Heartflame Duelist). */
  | { kind: 'spellsHaveLifelink'; filter: Selector }
  /** "For each {B} in a cost, you may pay 2 life rather than pay that mana" (K'rrik). */
  | { kind: 'payLifeForBlackMana' }
  /** "You can spend mana of any type to cast creature spells" (Vizier of the Menagerie). */
  | { kind: 'spendAnyTypeToCast'; filter: Selector }
  /**
   * "Artifact spells you cast have convoke" (Chief Engineer), "nonartifact spells you cast have
   * improvise" (Inspiring Statuary): the controller's matching spells may be paid for that way.
   */
  | { kind: 'spellsHavePaymentAid'; aid: 'convoke' | 'improvise'; filter?: Selector }
  /**
   * "Sliver spells you cast have cascade" (The First Sliver): each matching spell its controller
   * casts triggers cascade as it becomes cast (CR 702.85a), once per such static (CR 702.85c).
   */
  | {
      kind: 'spellsHaveCascade';
      filter?: Selector;
      /** Only spells cast from this zone ("from your hand", "from exile"). */
      castFrom?: 'hand' | 'exile';
      /** "Commander spells you cast" (Flamekin Herald): the card is a commander (CR 903.3). */
      commanderOnly?: true;
      /** "The first spell you cast [from exile] each turn" (Maelstrom Nexus). */
      firstEachTurn?: true;
      /** "Cascade, cascade" (Zhulodok): how many times the spell has it. */
      times?: number;
      /** "… that mana from a Treasure was spent to cast" (Rain of Riches). */
      treasureManaSpent?: true;
      /** "During your turn, …" (Abaddon). */
      yourTurnOnly?: true;
      /** "Spells with mana value X or less", X read as the spell is cast (Abaddon). */
      maxManaValue?: Value;
      /** "The next noncreature spell you cast this turn" (Dark Apostle), as `castAsThoughFlash`'s. */
      nextMatchingSpell?: true;
      afterSpells?: number;
    }
  /**
   * "Spells you cast have ripple 4" (Thrumming Stone, CR 702.60a), "creature spells you cast have
   * demonstrate" (Silverquill Lecturer, CR 702.144a), "each instant and sorcery spell you cast has
   * casualty 1" (Silverquill, the Disputant, CR 702.153a), "Dinosaur spells you cast have prowl
   * {2}{R}" (Hunting Velociraptor, CR 702.76a): one instance for each such static.
   */
  | { kind: 'spellsHaveKeyword'; filter?: Selector; grants: GrantedSpellKeyword }
  /** "Instant and sorcery spells you control have split second" (Samut, CR 702.61a). */
  | { kind: 'spellsHaveSplitSecond'; filter?: Selector }
  /** "If you would flip a coin, instead flip two coins and ignore one" (Krark's Thumb). */
  | { kind: 'flipsTwoCoins' }
  /**
   * "Players can't search libraries. Any player may pay {2} for that player to ignore this effect
   * until end of turn." (Leonin Arbiter): paying is a special action (`paySearchTax`), and the
   * permanent remembers who paid (`searchTaxPaidByThisTurn`).
   */
  | { kind: 'playersCantSearch'; ignoreCost: ParsedManaCost }
  /** "If an opponent would search a library, that player searches the top four cards" (Mindcensor). */
  | { kind: 'opponentsSearchTop'; cards: number }
  /** "While voting, you get an additional vote", or may cast one (`optional`, Ballot Broker). */
  | { kind: 'additionalVote'; optional?: true }
  /** "Instead roll that many dice plus one and ignore the lowest roll" (Pixie Guide). */
  | { kind: 'rollsExtraDie' }
  /**
   * "If you would roll one or more planar dice, instead roll that many planar dice plus one and
   * ignore one" (Ichor Elixir). Only a Planechase game has planar dice (CR 901.3), so in the games
   * played here there is never a roll for it to replace.
   */
  | { kind: 'rollsExtraPlanarDie' }
  /** "Lethal damage dealt to creatures you control is determined by their power" (Zilortha). */
  | { kind: 'lethalDamageByPower' }
  /** Delve (CR 702.66a): graveyard cards may be exiled to pay this spell's generic mana. */
  | { kind: 'delve' }
  /**
   * "Auras attached to permanents you control have umbra armor" (Umbra Mystic): read by
   * `umbraArmorAurasOf` for each permanent the source's controller controls.
   */
  | { kind: 'kicker'; cost?: ParsedManaCost }
  | { kind: 'noMaximumHandSize' }
  /**
   * "As you cascade, you may put a land card from among the exiled cards onto the battlefield
   * tapped" (Averna, the Chaos Bloom).
   */
  | { kind: 'cascadePutsLand' }
  /** "Each opponent's maximum hand size is reduced by one" (Gnat Miser, CR 402.2). */
  | { kind: 'maximumHandSizeReduced'; who: 'opponents'; by: number }
  /**
   * "Each creature assigns combat damage equal to its toughness rather than its power" (Doran,
   * CR 510.1a). `toughnessGreater` is "with toughness greater than its power" (Ancient Lumberknot).
   */
  | { kind: 'assignsDamageByToughness'; filter: Selector; toughnessGreater?: true }
  /**
   * "You can't lose the game" / "your opponents can't win the game" (Platinum Angel) and their
   * mirror (Abyssal Persecutor), read by `playerCantLose` and `playerCantWin` (CR 104.3a).
   * `who` is relative to the source's controller.
   */
  /** "Your life total can't change" (Platinum Emperion): no gain, loss or payment (CR 119.7-119.8). */
  | { kind: 'lifeTotalCantChange' }
  /** "Players can't lose life" (Everybody Lives!): they can still gain it. */
  | { kind: 'cantLoseLife' }
  /**
   * "If you control a creature, damage that would reduce your life total to less than 1 reduces it
   * to 1 instead" (Worship): the damage is still dealt; only the life lost to it stops at 1.
   */
  | { kind: 'damageLifeFloor'; whileYouControl: Selector }
  /**
   * "If you would lose the game, instead exile this and your life total becomes N" (Exquisite
   * Archangel, The Golden Throne), CR 614.1a.
   */
  | { kind: 'loseGameReplacement'; life: number | 'startingLife' }
  | { kind: 'gameOutcomeRestriction'; who: 'you' | 'opponents'; cant: 'win' | 'lose' }
  /**
   * Harmonic Prodigy: triggered abilities of Shamans and other Wizards its controller controls
   * trigger one additional time. Multiple permanents with this static each add one copy.
   */
  | { kind: 'triggerAdditionalForShamanOrOtherWizard' }
  /**
   * "If a triggered ability of [another] [filter] you control triggers, it triggers an additional
   * time" (Annie Joins Up, Roaming Throne). `filter` is matched from this permanent's view, so
   * `chosenSubtype` is the type chosen for it; each such permanent adds one more firing.
   */
  | { kind: 'triggerAdditionalTime'; filter: Selector; excludesSelf?: true }
  /**
   * "If [subject] [event] causes a triggered ability of a permanent you control to trigger, that
   * ability triggers an additional time" (Panharmonicon, Teysa Karlov, Isshin). `filter` is matched from
   * this permanent's view against the object the event happened to; the ability that triggers may
   * be any permanent's its controller controls. Each such permanent adds one more firing.
   */
  | { kind: 'triggerAdditionalOnEvent'; event: DoubledTriggerEvent; filter?: Selector }
  /** "Room abilities of dungeons you own trigger an additional time" (Hama Pashar). */
  | { kind: 'roomAbilitiesTriggerAdditionalTime' }
  /**
   * "The 'legend rule' doesn't apply to [filter] you control" (Council of Reeds): CR 704.5j
   * ignores its controller's permanents that match `filter` from this permanent's view.
   */
  | {
      kind: 'legendRuleDoesntApply';
      filter: Selector;
      /** "The 'legend rule' doesn't apply" (Mirror Gallery): to any player's permanents. */
      allPlayers?: true;
    }
  /**
   * "If you would create a Clue, Food, or Treasure token, instead create one of each" (Academy
   * Manufactor): a replacement on its controller's token creation (CR 614.1a). Each one applies
   * to every token the others made, so two turn one Treasure into three of each.
   */
  | { kind: 'createClueFoodAndTreasure' };
