/**
 * The card ability IR — the data-driven DSL the engine executes (ADR 0004). A card's
 * behavior is structured data: `Ability`s made of atomic `Effect` primitives that reference
 * declared target slots by index. The interpreter (text → IR) and an authored-override
 * registry both produce these; one executor (`effects/resolve.ts::executeAbility`) runs them.
 *
 * This module is self-contained (no imports from `definition.ts`) so the card model can
 * depend on it without a cycle.
 */

import type { Color, ManaCostString, PlayerId, ObjectId } from '@mtg/shared';
import type { ManaUnit, ParsedManaCost } from '../mana/cost';
import type { Condition } from './condition';
import type { Selector } from './selector';
import type { Value } from './value';
import type { ContinuousOp, ProtectionQuality, StaticEffect } from './continuous-types';
import type { RuleStatic } from './rule-statics';
import type { ObjectFacts } from './source-identity';
import type { DamageKeyword } from '../state/types';

/**
 * What besides mana may pay generic mana of a cost that isn't a spell's: "while paying a waterbend
 * cost, you can tap your artifacts and creatures to help", or untapped creatures alone (Heirloom
 * Epic). Each one tapped pays for {1}.
 */
export type ManaPaymentAid = 'waterbend' | 'tapCreatures';

/** A ward payment (CR 702.21b). Target legality never depends on ability to pay it. */
export type WardCost =
  /** `aid`: "Ward—Waterbend {4}" (The Unagi of Kyoshi Island), see `ManaPaymentAid`. */
  | { kind: 'mana'; cost: ParsedManaCost; aid?: ManaPaymentAid }
  | { kind: 'life'; amount: number }
  /** "Ward—Sacrifice a creature" (Vein Ripper): a permanent the payer controls. */
  | { kind: 'sacrifice'; filter: Selector; noun: string }
  /** "Ward—Discard a card" (Scavenger Regent). */
  | { kind: 'discard' }
  /** "Ward—Collect evidence 4" (Axebane Ferox, CR 701.59a). */
  | { kind: 'evidence'; amount: number };

/**
 * One component of an activation cost (CR 602.1b). A cost is a *list* of these, all paid
 * together as one indivisible act at announcement (CR 601.2h) — before the ability goes on the
 * stack, and irrespective of whether it ever resolves.
 *
 * `sacrificeSelf` is the reason this cannot be folded into `ParsedManaCost`: paying it removes
 * the ability's own source from the battlefield, and the ability still resolves.
 */
export type AbilityCost =
  /** Sneak's exact additional cost; only an unblocked attacker you control can be returned. */
  | { kind: 'returnUnblockedAttacker' }
  /** `{T}` — requires untapped, and (for creatures) not summoning-sick without haste. */
  | { kind: 'tap' }
  /** `{Q}` — requires tapped, and the same freedom from summoning sickness (CR 107.6, 302.6). */
  | { kind: 'untapSelf' }
  /**
   * Tap an untapped controlled permanent, selected while paying the cost. `allowSelf`: the
   * source itself may be the one tapped ("Tap an untapped creature you control" on a creature);
   * that is not the {T} symbol, so summoning sickness does not apply (CR 302.6).
   */
  | {
      kind: 'tapOther';
      selector: Selector;
      capturePowerForStation?: boolean;
      allowSelf?: boolean;
    }
  /** Tap several distinct untapped controlled permanents selected while paying the cost. */
  | { kind: 'tapOthers'; selector: Selector; count: number; allowSelf?: boolean }
  /** Tap X distinct untapped controlled permanents, where X is the announced activation value. */
  | { kind: 'tapXOthers'; selector: Selector }
  /** "Sacrifice this creature" — available even while tapped or summoning-sick. */
  | { kind: 'sacrificeSelf' }
  /** "Exile this permanent" — a battlefield-only activation cost. */
  | { kind: 'exileSelf' }
  /**
   * Sacrifice one or more other controlled permanents matching the filter. `onlyCardId` is set
   * only by the engine, never by a card: it pins the sacrifice to one permanent when a mana
   * source's output depends on which permanent is sacrificed (Illuminor Szeras).
   */
  | {
      kind: 'sacrificeOther';
      selector: Selector;
      count?: number;
      /** "Sacrifice X Treasures" (Grim Hireling): X announced as the ability is activated. */
      countIsX?: true;
      /**
       * "Sacrifice half the lands you control, rounded up" (Tectonic Split): a spell's cost, whose
       * `count` is worked out as the cast begins (`withCountedCosts`).
       */
      halfRoundedUp?: true;
      allowSelf?: boolean;
      onlyCardId?: string;
    }
  /** "Discard this card". */
  | { kind: 'discardSelf' }
  /**
   * "Discard a card" from the controller's hand as a spell or activation cost. `selector` ("discard
   * a land card", retrace) is supported for spell costs only; an activation refuses it.
   */
  | { kind: 'discardCard'; count?: number; selector?: Selector }
  | { kind: 'discardHand' }
  /** "Tap any number of untapped creatures you control with total power N or greater". */
  | { kind: 'tapCreaturesTotalPower'; minPower: number }
  /** "Remove a gold counter from this artifact". */
  | { kind: 'removeCounters'; counter: string; count: Value | number }
  /**
   * "Remove a +1/+1 counter from a creature you control" (Sage of Fables): the counters come off
   * one controlled permanent matching `selector`, chosen while paying, which may be the source.
   */
  | {
      kind: 'removeCountersFromAmong';
      counter: string;
      count: number;
      selector: Selector;
      /** "… or suspended card you own" (Rift Elemental): a time counter from one in exile. */
      orSuspended?: true;
      /**
       * "Remove X +1/+1 counters from among creatures you control" (Retribution of the Ancients):
       * X announced, and the counters may come off several of them.
       */
      countIsX?: true;
      fromSeveral?: true;
    }
  /**
   * "Remove a counter from a permanent you control" (O'aka, Fain, Soul Diviner): one counter of
   * any kind, off one controlled permanent matching `selector`, both chosen while paying.
   */
  | { kind: 'removeAnyCounterFromAmong'; selector: Selector }
  /** "Put a -1/-1 counter on this creature" (Devoted Druid): one counter, on the source. */
  | { kind: 'putCounterOnSelf'; counter: string }
  /** "Blight 1" (Gristle Glutton): put that many -1/-1 counters on a creature you control. */
  | { kind: 'blight'; count: number }
  /** "Put a card from your hand on top of your library" (Penance). */
  | { kind: 'handCardToLibraryTop' }
  /**
   * "Exert this creature" (Pride Sovereign, Arena of Glory): it won't untap during its exerter's
   * next untap step (CR 701.43a). A battlefield activation cost only.
   */
  | { kind: 'exertSelf' }
  /**
   * "Return a land you control to its owner's hand" (Meloku): one controlled permanent matching
   * `selector`, the source included when it matches. A battlefield activation cost only.
   */
  | { kind: 'returnPermanentToHand'; selector: Selector }
  /**
   * "Exile a creature you control" (Food Chain): one controlled permanent matching `selector`, the
   * source included when it matches. A battlefield activation cost only.
   */
  | { kind: 'exilePermanent'; selector: Selector }
  /**
   * "Exile two cards from your graveyard" (Bearscape), "Exile a creature card from your
   * graveyard" (Moorland Haunt). A battlefield activation cost only; the Escape and Flashback
   * casting cost is `exileOtherCardsFromGraveyard`.
   */
  | {
      kind: 'exileCardsFromGraveyard';
      count: number;
      selector?: Selector;
      /** "From a single graveyard" (Night Soil): all of them from one graveyard, anyone's. */
      single?: true;
    }
  /** "Mill a card" (Millikin): payable only with that many cards in the library (CR 118.3). */
  | { kind: 'mill'; count: number }
  /** "Pay 10 life" (CR 118.8) — payable only if the controller's life is at least this much. */
  | { kind: 'payLife'; amount: number }
  /** "You may have an opponent gain 3 life" (Invigorate), paid only as a spell's cost. */
  | { kind: 'opponentGainsLife'; amount: number }
  /** "Reveal a Dinosaur card from your hand" (Thunderherd Migration), only as a spell's cost. */
  | { kind: 'revealCardFromHand'; selector: Selector }
  /** Pay a state-derived amount of life, evaluated when the cost is checked and paid. */
  | { kind: 'payLifeValue'; amount: Value }
  /** Pay energy counters (CR 122.8). */
  | { kind: 'payEnergy'; amount: number }
  | { kind: 'loyalty'; delta: number }
  | { kind: 'mana'; cost: ParsedManaCost; aid?: ManaPaymentAid }
  /** "Exile this card from your graveyard" (Runehorn Hellkite) — a graveyard-only cost. */
  | { kind: 'exileSelfFromGraveyard' }
  /** Exile other cards from the controller's graveyard as an Escape-style casting cost. */
  | { kind: 'exileOtherCardsFromGraveyard'; count: number }
  /** Exile a matching card from the controller's hand as a casting cost (Force of Will). */
  | { kind: 'exileCardFromHand'; selector: Selector; count?: number }
  /** "Unattach this Equipment" (Sunforger) — payable only while attached; unattaches as the
   * cost is paid. Distinct from `attachSelfTo`, which is an EFFECT (equipping), not a cost. */
  | { kind: 'unattachSelf' };

export interface AlternativeCast {
  kind: 'overload' | 'adventure' | 'omen' | 'mdfc' | 'nonMana' | 'bestow' | 'split';
  /**
   * `split`: both halves cast fused (CR 702.102), from hand only. The face then has the combined
   * characteristics and resolves the left half's instructions, then the right's.
   */
  fused?: true;
  /** Explicit zone restriction/permission. Omitted alternatives use normal casting permissions. */
  from?: 'hand' | 'graveyard' | 'exile';
  manaCost: ParsedManaCost;
  /** Non-mana components of a cost that replaces the spell's printed mana cost. */
  costs?: AbilityCost[];
  /** State condition required to choose this alternative cost at announcement. */
  condition?: Condition;
  /** Explicit instant timing for a conditionally permitted alternative such as Sneak. */
  instantTiming?: true;
  description: string;
  name?: string;
  typeLine?: string;
  ability?: Ability;
  /** Back-face characteristics for a modal DFC that may be played as a land. */
  landFace?: MdfcLandFace;
  /** Fully interpreted Adventure/Omen spell or modal permanent face, independent of the front. */
  spellFace?: import('./definition').CardDefinition;
  /** Printed face text needed to restore the front when a modal permanent leaves. */
  spellFaceText?: Pick<
    MdfcLandFace,
    'oracleText' | 'manaCost' | 'frontOracleText' | 'frontManaCost'
  >;
  /** Flashback/escape-style replacement: exile the card after it leaves the stack. */
  exileOnResolution?: boolean;
  /** The alternative is Escape and marks the resulting stack/permanent object as escaped. */
  escaped?: true;
  /**
   * Dash (CR 702.109a): the permanent this spell becomes gains haste, and it's returned from the
   * battlefield to its owner's hand at the beginning of the next end step.
   */
  dashed?: true;
  /**
   * Evoke (CR 702.74a): the spell was cast for its evoke cost, so the permanent it becomes is
   * sacrificed by its own "when this enters, if its evoke cost was paid" trigger.
   */
  evoked?: true;
  /**
   * Impending (CR 702.176a): the spell was cast for its impending cost, so the permanent it becomes
   * enters with its time counters and isn't a creature while it has one.
   */
  impended?: true;
  /**
   * The keyword this alternative comes from, where the keyword does more than set a price.
   * `warp` (CR 702.185a): the permanent is exiled at the next end step, and its owner may cast it
   * from exile on a later turn. `mayhem` (CR 702.187b): only a card its owner discarded this turn.
   * `sneak` (CR 702.190b): a permanent spell enters tapped and attacking what the returned creature
   * attacked. `freerunning` (CR 702.173a) and `web-slinging` (CR 702.188a) are wholly their
   * condition and their cost, and are named so the player sees which way to cast it is offered.
   * `prowl` (CR 702.76a) is only ever given by another card (Hunting Velociraptor).
   * `harmonize` (CR 702.180a) is turned into one choice per power among the creatures that could be
   * tapped for it, and `awaken` (CR 702.113a) is an `overload` alternative with its own ability.
   * `flash` is the spell's own "as though it had flash" for a price or under a condition (Rout),
   * offered only when it couldn't be cast at this time otherwise.
   */
  mechanic?:
    | 'awaken'
    | 'harmonize'
    | 'warp'
    | 'mayhem'
    | 'freerunning'
    | 'web-slinging'
    | 'sneak'
    | 'flash'
    | 'prowl';
  /** "If you cast a spell this way, that creature enters with a finality counter on it." */
  entersWithCounter?: string;
  /** The spell can be cast this way only with X this high or lower (Silver Scrutiny). */
  maxX?: number;
  /** "This spell costs {X} less to cast this way" (Visions of Glory): generic mana taken off. */
  discount?: Value;
}

export interface MdfcLandFace {
  name: string;
  typeLine: string;
  oracleText: string;
  manaCost: string | null;
  frontOracleText: string;
  frontManaCost: string | null;
  colors: Color[];
  supertypes: string[];
  types: string[];
  subtypes: string[];
  manaAbilities: ManaAbilitySpec[];
  entersTapped: boolean;
  entersTappedUnless?: Condition;
}

/** The `{T}` cost every mana ability has unless it says otherwise. */
/**
 * "And all other creatures/permanents with the same name as that one": the others on the
 * battlefield sharing the target's name as the effect resolves, the face-down excluded (a
 * face-down permanent has no name, CR 708.2a), all affected together with the target.
 */
export type SameNameAlso = 'creatures' | 'permanents';

export const TAP_COST: readonly AbilityCost[] = [{ kind: 'tap' }];

/**
 * An activated ability: "`<costs>`: `<effect>`" (CR 602). Unlike a mana ability it uses the
 * stack, so it takes targets, can be responded to, and can be countered.
 */
export interface ActivatedAbility {
  costs: AbilityCost[];
  ability: Ability;
  /** An activation restriction checked while legal options are generated and applied. */
  condition?: Condition;
  /** Sorcery requires main/empty stack/your turn; yourTurn only requires the active player. */
  timing: 'any' | 'sorcery' | 'yourTurn';
  /**
   * "Activate only once each turn" (CR 602.5f). Tracked per *permanent*, not per card: two
   * copies of Beledros each get their own activation.
   */
  oncePerTurn?: boolean;
  /** "Any player may activate this ability" (Feral Hydra), CR 602.2. Its activator controls it. */
  anyPlayer?: true;
  /** "X can't be 0" (Katara, Water Tribe's Hope): the least X that may be announced. */
  minX?: number;
  /** "Sacrifice up to three permanents" (Baba Lysaga): X is how many, at most this. */
  maxX?: number;
  /** Zone from which the ability is activated (default: battlefield). */
  zone?: 'hand' | 'battlefield' | 'graveyard';
  /** Boast (CR 702.146): "Activate only if this creature attacked this turn." */
  requiresAttackedThisTurn?: true;
  /**
   * A Boast ability (CR 702.142), for effects that name Boast abilities (Dragonkin Berserker's
   * reduction). Other "activate only if this attacked" abilities are not Boast abilities.
   */
  boast?: true;
  /**
   * Exhaust (CR 702.177): "Activate each exhaust ability only once." Tracked per permanent and
   * never reset, so a permanent that leaves and returns is a new object that may exhaust again.
   */
  exhaust?: true;
  /**
   * Power-up (CR 702.193): activated only once, like exhaust, and for less by the permanent's mana
   * cost if it entered this turn (`activationCostReductionFor`).
   */
  powerUp?: true;
  /**
   * "This ability costs {1} less to activate for each Shrine you control" (Sanctum of Tranquil
   * Light, Boseiju's channel): a generic-mana reduction of THIS ability's cost only, evaluated as
   * the total cost is determined (CR 602.2b, 601.2f). It never reduces another ability of the
   * same permanent, and never below zero generic mana.
   */
  costReduction?: Value;
  /**
   * A mana ability whose effect the payment planner can't reckon with (Doubling Cube, Selvala): it
   * resolves at once, without the stack (CR 605.3b), and is offered only to a player who makes mana
   * by hand (`EnginePlayerState.manualMana`). Its mana waits in the pool for the next payment.
   */
  manaAbility?: true;
}

/**
 * Production whose symbol set is not printed on the card but derived from game state. Resolved
 * at query time (`manaSourcesFor`), because the answer changes as the board does — Fellwar
 * Stone taps for nothing at all until an opponent has a land.
 */
export type DynamicManaKind =
  /** "one mana of any color in your commander's color identity" (Command Tower). */
  | 'commanderIdentity'
  /** "one mana of any color that a land an opponent controls could produce" (Fellwar Stone). */
  | 'opponentLandColors'
  /**
   * A modal DFC land (Pathway lands): produces whichever single color this specific permanent
   * chose as it entered (`EnginePermanent.chosenOption`, via `CardDefinition.entersChoosingOption`
   * — the same field Caged Sun's color pick and Frontier Siege's mode pick already use). Empty
   * (no mana at all) if the permanent hasn't recorded a choice, which should never actually
   * happen for a card this ability is put on — `entersChoosingOption` resolves before anything
   * else can observe the permanent.
   */
  | 'chosenColor'
  | 'colorsAmongPermanents'
  | 'oneColorAmongPermanents'
  /**
   * "one mana of any type that a land YOU control could produce" (Reflecting Pool) - the same
   * union as `opponentLandColors` over the other side of the table, and it keeps {C}: "any TYPE"
   * is broader than "any color", so a Wastes contributes colorless.
   */
  | 'ownLandTypes'
  /** "…any color among legendary creatures and planeswalkers you control" (Mox Amber). */
  | 'legendaryPermanentColors'
  /** "one mana of any of the exiled card's colors" (Chrome Mox): cards still exiled with it. */
  | 'exiledWithSourceColors';

/**
 * What a payment is *for*, so restricted mana can decide whether it may pay (CR 106.6).
 *
 * A restriction is a property of the **payment as a whole**, never of an individual pip: "spend
 * this mana only to cast a Dragon creature spell" is answered once, before any mana moves. That
 * is what lets `planPayment` treat restricted mana as a plain filter — see `ManaRestriction`.
 */
export type PaymentPurpose =
  /** Casting a spell. `card` is the spell's *printed* candidate — it is not on the battlefield. */
  | {
      kind: 'castSpell';
      oracleId: string;
      isCommander?: boolean;
      /** The zone it's cast from. Left out where a caller doesn't know, which reads as the hand. */
      zone?: string;
      spellDefinition?: import('./definition').CardDefinition;
      /** The spell on the stack this pays for, once it's really being paid. */
      stackObjectId?: string;
    }
  /** Activating an ability of a permanent. */
  | {
      kind: 'activateAbility';
      sourceOracleId: string;
      aid?: ManaPaymentAid;
      /** The activation cost contains {X} (Nexos). */
      xInCost?: true;
    }
  /**
   * Anything else that charges mana — a ward tax, the companion {3}, an equip cost paid as part
   * of an activation the engine did not model as one. NO restricted mana may pay for this: an
   * unrecognized purpose must fail closed, or "spend only on X" silently becomes "spend on
   * anything" (brief §6.3).
   */
  | { kind: 'other'; aid?: ManaPaymentAid };

/**
 * "Spend this mana only to cast a Dragon creature spell" (CR 106.6).
 *
 * Deliberately a predicate over the *purpose*, not over individual pips. Because a purpose is
 * fixed for the whole payment, resolving a restriction yields one boolean per payment, and
 * restricted mana is then either fully usable or entirely unusable. That is what keeps the
 * payment solver's exactness argument intact: restrictions filter its inputs rather than adding
 * a dimension to its search.
 */
export interface ManaRestriction {
  /** Which kinds of payment this mana may be spent on. */
  purposes: ('castSpell' | 'activateAbility')[];
  /**
   * A filter over the spell's / ability source's printed characteristics — "a Dragon creature
   * spell". Absent means any object of the listed purposes ("spend this mana only to cast
   * spells", Klauth).
   */
  filter?: Selector;
  /** "…that shares a creature type with your commander" (Path of Ancestry). */
  sharesCreatureTypeWithCommander?: boolean;
  /**
   * "This mana can't be spent to cast a nonartifact spell" (Powerstone, CR 111.10h): `filter` is
   * about spells alone, and any other payment (an ability, a ward tax) may use the mana.
   */
  limitsSpellsOnly?: true;
  /** "Cast a spell from anywhere other than your hand" (Mm'menon, the Right Hand). */
  notFromHand?: true;
  /** "… without {X} in its mana cost" (Titans' Nest). */
  withoutXInCost?: true;
  /** "Only on costs that contain {X}" (Nexos), a spell's or an activated ability's. */
  withXInCost?: true;
  /** Printed text, for prompts and the event log. */
  description: string;
}

/**
 * Haste for the spell this mana pays for, given as the cost is paid and so to that very spell
 * (CR 106.6). `permanent`: no "until end of turn".
 */
export interface ManaHasteGrant {
  when: ManaRestriction;
  permanent?: true;
}

/**
 * "When you spend this mana to cast a Dragon creature spell, you gain 2 life" (Scaled Nurturer)
 * — a *reflexive* trigger that fires as the mana is consumed, not as it is produced.
 *
 * `when` reuses `ManaRestriction` rather than defining a parallel predicate type: "spend only
 * on X" and "when spent on X" ask exactly the same question, and the only difference is whether
 * a false answer forbids the payment or merely declines to fire.
 */
export interface ManaSpendTrigger {
  when: ManaRestriction;
  ability: Ability;
}

/** Executable immediate mana riders; scope-free operands are validated before activation. */
export type ManaRider =
  | {
      op: 'damageController';
      amount: number;
      /** Set by the engine: another permanent's rider deals it (Overabundance), not the source. */
      sourceCardId?: string;
    }
  | Extract<Effect, { op: 'gainLife' }>
  | Extract<Effect, { op: 'eachOpponentGainsLife' }>
  /** Brass Infiniscope. */
  | Extract<Effect, { op: 'nextCastThisTurn' }>
  | (Omit<Extract<Effect, { op: 'putCounters' }>, 'target'> & { target: 'source' });

/** A mana ability: "{T}: Add …". Never uses the stack (CR 605). */
export interface ManaAbilitySpec {
  /** Fixed symbol units. Each unit is one mana; several symbols in a unit are a choice. */
  units: ManaUnit[];
  /**
   * Activation cost. Absent means the overwhelmingly common `{T}` (see `TAP_COST`), which is
   * what every land and mana rock the interpreter produced before non-tap costs existed.
   * A `mana` component is supported: the planner orders earlier production so it can pay
   * this activation's mana cost before this source produces anything.
   */
  costs?: AbilityCost[];
  /** When set, `units` is ignored and the symbols are derived from state at query time. */
  dynamic?: DynamicManaKind;
  /** "Activate only if you control a Dragon." Evaluated when listing available sources. */
  condition?: Condition;
  /**
   * A rider applied when this ability is activated — "This land deals 1 damage to you"
   * (painlands). Mana abilities never use the stack (CR 605.3a), so the rider applies
   * immediately as the mana is produced, which is exactly the printed behavior.
   */
  onActivate?: ManaRider[];
  /** "Spend this mana only to cast a Dragon creature spell" — rides on the mana produced. */
  restriction?: ManaRestriction;
  /** "When you spend this mana to cast a Dragon creature spell, you gain 2 life." */
  spendTrigger?: ManaSpendTrigger;
  /** Mana spent on a spell makes that spell uncounterable. */
  uncounterableSpell?: true;
  /**
   * "If that mana is spent on an instant or sorcery spell, that spell can't be countered" (Boseiju,
   * Who Shelters All): the mana may be spent on anything, and only such a spell is protected.
   */
  uncounterableWhen?: ManaRestriction;
  /** "If that mana is spent on a creature spell, it gains haste" (Hall of the Bandit Lord). */
  hasteWhen?: ManaHasteGrant;
  /** "Until end of turn, you don't lose this mana as steps and phases end" (Klauth). */
  persistent?: boolean;
  /**
   * "Activate only as an instant" (Lion's Eye Diamond): only while its controller has priority, so
   * never in the middle of paying for a spell or ability. The payment planner leaves it out, and
   * the manual mana list, which is only offered with priority, still has it.
   */
  onlyAsInstant?: true;
  /**
   * The payment planner doesn't reckon with this ability's cost (a graveyard card, {Q}, a counter on
   * the source, returning the source), so it never activates it while paying. The manual mana list
   * does (`mana/manual.ts`), and the mana then waits in the pool for the next payment.
   */
  manualOnly?: true;
  /** "Activate only once each turn" (Wall of Roots). Read for a `manualOnly` ability. */
  oncePerTurn?: true;
  /** "Activate only as a sorcery" (Grinning Ignus). Read for a `manualOnly` ability. */
  sorceryOnly?: true;
  /**
   * "…add two mana of any ONE color" — several units of `units` that must all resolve to the
   * SAME symbol, unlike an ordinary multi-unit production where each unit is an independent
   * choice. A separate flag rather than a new `ManaUnit` shape: it changes how the payment
   * solver assigns symbols across units of one source, not what any single unit can produce.
   */
  linked?: true;
  /**
   * "If you control a creature with power 4 or greater, add two mana of any one color instead"
   * (Ilysian Caryatid) — a conditional AMOUNT, not an activation gate like `condition`. When
   * `condition` holds, `units` (and `linked`) are REPLACED by this, not added to it: the base
   * production is not also on offer, matching "instead".
   */
  conditionalUnits?: { condition: Condition; units: ManaUnit[]; linked?: true };
  /**
   * "Add {G} for each creature you control" (Gaea's Cradle, Itlimoc) - a state-derived AMOUNT
   * with a fixed symbol, which is the opposite of `dynamic` (a state-derived symbol set with a
   * fixed amount).
   *
   * `units` describes ONE repetition and the whole of it is repeated this many times, resolved
   * at query time by `resolveDynamicAmount`. Zero repetitions produces no units at all, which
   * correctly stops the source being offered - Gaea's Cradle with no creatures taps for nothing.
   *
   * There is no other amount channel: `units.length` IS the mana count everywhere else, and
   * that is what this expands into, so nothing downstream needs to know the count was computed.
   */
  amount?: Value;
  /**
   * "Add an amount of {B} equal to the sacrificed creature's mana value" (Illuminor Szeras): the
   * ability makes one `units[0]` per point of mana value of the permanent its `sacrificeOther`
   * cost sacrifices. `manaSourcesFor` offers one source per sacrifice candidate, each pinned to
   * that permanent, so the payment solver sees exactly what each choice produces.
   */
  amountFromSacrificedManaValue?: true;
  /**
   * "{1}, Remove X storage counters from this land: Add X mana in any combination of {U} and/or
   * {B}" (Dreadship Reef): the ability makes one `units[0]` per counter its `removeCounters` cost
   * takes. `manaSourcesFor` offers one alternative per payable X, each with its count fixed, so
   * paying for a spell chooses X (CR 107.3a).
   */
  amountFromCountersRemoved?: true;
}

/**
 * One mana in a player's pool (CR 106.4). The engine-side pool is a LIST of these rather than
 * the shared `ManaPool`'s per-symbol counts, because two mana of the same color are no longer
 * interchangeable once one of them is restricted, carries a spend trigger, or survives the step.
 *
 * `PlayerState.manaPool` remains the flat count summary, derived from this — see `mana/pool.ts`.
 */
export interface ManaEntry {
  symbol: Color | 'C';
  /** CR 106.6 spending restriction, if any. */
  restriction?: ManaRestriction;
  /** Fires when this specific mana is consumed (Scaled Nurturer, Path of Ancestry). */
  spendTrigger?: ManaSpendTrigger;
  /** If consumed to cast a spell, that spell becomes uncounterable. */
  uncounterableSpell?: true;
  /**
   * "If that mana is spent on an instant or sorcery spell, that spell can't be countered" (Boseiju,
   * Who Shelters All): the mana may be spent on anything, and only such a spell is protected.
   */
  uncounterableWhen?: ManaRestriction;
  /** "If that mana is spent on a creature spell, it gains haste" (Hall of the Bandit Lord). */
  hasteWhen?: ManaHasteGrant;
  /** This mana was produced by a permanent with the Treasure subtype. */
  fromTreasure?: true;
  /** A Desert made it (Cataclysmic Prospecting). */
  fromDesert?: true;
  /** An artifact made this mana (Coin of Mastery). */
  fromArtifact?: true;
  /** A snow permanent made this mana (CR 107.4h): it can pay {S}. */
  snow?: true;
  /** A creature on the battlefield made this mana (Myr Superion). */
  creature?: true;
  /** Survives `emptyManaPools` at the end of a step/phase (CR 500.4 exception — Klauth). */
  persistent?: boolean | 'combat';
  /**
   * Stands for a creature tapped for convoke, not real mana (CR 702.51b): it pays the spell's
   * cost like mana but is never counted as mana spent.
   */
  convoked?: true;
}

/**
 * CR 702 keywords with real engine implementations (brief §6.1).
 *
 * Only the *unparameterized* ones live here. Ward and protection take an argument, so they are
 * separate `Characteristics` fields rather than members of this list — squeezing them in would
 * mean either stringly-typed keywords ("ward {2}") or a union that every `includes()` call site
 * has to destructure.
 */
export const IMPLEMENTED_KEYWORDS = [
  'flying',
  'reach',
  'trample',
  'deathtouch',
  'lifelink',
  'first strike',
  'double strike',
  'vigilance',
  'haste',
  'defender',
  'indestructible',
  'hexproof',
  'shroud',
  'menace',
  'flash',
  'changeling',
  'riot',
  'convoke',
  'improvise',
  'infect',
  'wither',
  'cascade',
  'storm',
  'rebound',
  'split second',
  // Evasion (CR 509.1b): checked in `canBlock` as blockers are declared.
  'fear',
  'intimidate',
  'skulk',
  'shadow',
  'plainswalk',
  'islandwalk',
  'swampwalk',
  'mountainwalk',
  'forestwalk',
  'nonbasic landwalk',
  // Horsemanship (CR 702.31b).
  'horsemanship',
  // Umbra armor (CR 702.89a): an Aura's destruction replacement for the permanent it enchants,
  // applied in `replaceDestruction` and the state-based lethal-damage check.
  'umbra armor',
  // Decayed (CR 702.147a): it can't block (`canBlock`), and when it attacks it is sacrificed at end
  // of combat (`DECAYED_TRIGGER`, which comes with the keyword wherever it is granted).
  'decayed',
  // Flanking (CR 702.25a): `FLANKING_TRIGGER` comes with the keyword wherever it is granted.
  'flanking',
] as const;
export type KeywordAbility = (typeof IMPLEMENTED_KEYWORDS)[number];

/**
 * An activated or triggered ability on the stack as a copy effect needs it: everything decided
 * for it, so it can be copied from last known information after it has left the stack.
 */
export interface StackAbilitySnapshot {
  stackObjectId: string;
  kind: 'activatedAbility' | 'triggeredAbility';
  description: string;
  ability: Ability;
  targets: string[];
  countTargets?: Record<number, string[]>;
  divisionAmounts?: Record<string, number>;
  announcedX?: number;
  sourceId: string;
  sourceOracleId: string;
  sourceCardId: string;
  sourceColors?: Color[];
  /** The source's last known facts and damage keywords, if it had left (CR 707.10, 113.7a). */
  sourceFacts?: ObjectFacts;
  sourceDamageKeywords?: DamageKeyword[];
  /** The original's event facts, carried unchanged (CR 707.10). */
  triggerScope?: import('./value').TriggerScope;
  triggerObjectCardId?: string;
  /** A ninjutsu ability's revealed card and defender, which a copy resolves with too (CR 707.10). */
  ninjutsu?: { cardObjectId: string; defenderId: string; planeswalkerId: string | null };
}

/** What a target slot may point at. Slot options are computed at cast/announcement time. */
export type TargetKind =
  | 'creature'
  | 'artifact'
  | 'enchantment'
  | 'land'
  | 'planeswalker'
  | 'permanent'
  | 'nonlandPermanent'
  | 'artifactOrEnchantment'
  /** "target artifact, enchantment, or planeswalker" (Fracture). */
  | 'artifactEnchantmentOrPlaneswalker'
  | 'player'
  | 'anyTarget' // creature, player, planeswalker, or battle (CR 115.4)
  | 'playerOrPlaneswalker' // "target player or planeswalker" (Clan Defiance)
  | 'spell'
  /** A spell on the stack or a nonland permanent. */
  | 'spellOrNonlandPermanent'
  /** "Target spell or creature" (Unsubstantiate) / "target spell or permanent" (Venser). */
  | 'spellOrCreature'
  | 'spellOrPermanent'
  /** Any object currently on the stack: spells, activated abilities, or triggered abilities. */
  | 'stackObject'
  /**
   * A card in a graveyard, not a permanent (CR 111.2). Defaults to the ability controller's
   * graveyard; TargetSpec can specify another player slot or controller/opponent/any scope.
   */
  | 'cardInGraveyard'
  /** "Target creature on the battlefield or creature card in a graveyard" (Taskmaster), anyone's. */
  | 'creatureOrCreatureCard'
  /** "Target spell, nonland permanent, or card in a graveyard" (Endless Detour), anyone's. */
  | 'spellNonlandPermanentOrGraveyardCard'
  /** "Target face-up exiled card" (Pull from Eternity), anyone's. */
  | 'cardInExile'
  /**
   * "Counter target noncreature spell" (Stubborn Denial) — a spell on the stack whose card is
   * NOT a creature. This common adjective retains its existing kind. General stack-spell
   * filters use the selected spell frame through shared target legality; a stack spell is
   * not a battlefield permanent and may have different characteristics from its physical card.
   */
  | 'noncreatureSpell'
  | 'commanderInCommandZone';

/** One declared target slot of an ability. Effects reference it by its index. */
export interface TargetSpec {
  kind: TargetKind;
  /**
   * "Exiled this way" (Espers to Magicite): the only exiled cards a `cardInExile` slot may take.
   * Filled in as the reflexive ability triggers.
   */
  exiledIds?: ObjectId[];
  /** Select a uniformly random legal target as the trigger is put on the stack (Power Pack). */
  random?: true;
  /**
   * "Another target" (Saheeli, Sublime Artificer): an object or player chosen for one of these
   * earlier ordinary slots is not a legal choice here (CR 115.3).
   */
  differentFromSlots?: number[];
  /** These ordinary target slots must name different players. Inactive mode slots are absent. */
  differentPlayerTargetSlots?: number[];
  /** A stack spell must currently target a permanent controlled by you. */
  spellTargetsPermanentYouControl?: true;
  /** A stack spell or ability has exactly one targeting occurrence (CR 115.9a, Bolt Bend). */
  spellHasSingleTarget?: true;
  /** "Targets only a single permanent or player", however often (Radiant Performer). */
  targetsOnePermanentOrPlayer?: true;
  /**
   * A stack spell or ability that targets the ability's controller or a creature they control
   * (Siren Stormtamer). Checked as it is chosen and again on resolution (CR 608.2b).
   */
  stackTargetsYouOrCreatureYouControl?: true;
  /**
   * Only this kind of stack object: "target triggered ability" (Mister Fantastic). `ability` is
   * "target activated or triggered ability" (Strionic Resonator's kin): either, never a spell.
   */
  stackKind?: 'spell' | 'activatedAbility' | 'triggeredAbility' | 'ability';
  /**
   * Beside an ability `stackKind`: spells matching this are legal too ("target activated ability,
   * triggered ability, or legendary spell", Tale's End).
   */
  orSpell?: Selector;
  /**
   * An ability's source must match: "target activated or triggered ability you control from an
   * enchantment source" (Weaver of Harmony). Read from its last known information once it left.
   */
  stackSource?: Selector;
  /**
   * "Target spell that targets a creature" (Confound) / "… that targets you or a permanent you
   * control" (Hindering Light): read as it is chosen and again on resolution (CR 608.2b).
   */
  spellTargets?: 'creature' | 'youOrYourPermanent';
  /**
   * "Target spell that targets only a single permanent or player" (Chef's Kiss, CR 115.9b): every
   * target the spell announced is that one permanent or player.
   */
  spellTargetsOnePermanentOrPlayer?: true;
  /**
   * "target creature you control" / "target creature an opponent controls". Omitted for an
   * unrestricted slot. Kept as a field rather than more `TargetKind` literals, which would
   * multiply combinatorially with every kind above.
   */
  controller?: 'you' | 'opponent' | 'eventPlayer' | 'activePlayer';
  /**
   * Additional characteristics after the target domain/kind check. Supports battlefield
   * permanents, stack spells, and graveyard cards (for example "Dragon permanent card").
   */
  filter?: Selector;
  /**
   * "up to two other targets" (Drakuseth) / "any number of target creatures" (Ureni) — a
   * VARIABLE number of objects chosen together at announcement (CR 601.2b/603.3d), instead of
   * the ordinary case of exactly one. Absent means the ordinary case, unchanged.
   *
   * A count slot's chosen ids live on `EngineStackObject.countTargets`, keyed by this slot's
   * index — the flat `targets` array a single-target slot uses has nothing sensible to hold
   * when a slot may end up with zero, one, or several objects. By convention every count slot
   * is allocated AFTER all of an ability's ordinary slots, so `targets` stays a dense array
   * covering exactly the ordinary slots and never needs a placeholder for the rest.
   */
  count?: { min: number; max: number };
  /**
   * "Destroy X target artifacts" (By Force) / "return up to X target cards" (Divergent Equation):
   * the X announced with the spell or activated ability sets this `count` slot's bounds, so the
   * slot declares `count` 0 to Infinity. Read through `countBounds`. A triggered ability
   * announces no X and never carries it.
   */
  xTargets?: 'exactly' | 'upTo';
  /**
   * "Up to X target creatures you control …, where X is the number of Bobbleheads you control as
   * you activate this ability" (Agility Bobblehead): the most this `count` slot takes, worked out
   * once as the activated ability is announced (`bindActivationTargets`).
   */
  atMost?: Value;
  /**
   * "Up to X target cards …, where X is the number of black permanents target opponent controls as
   * you cast this spell" (Reap): the most this `count` slot takes, from the player in an earlier
   * slot.
   */
  atMostControlledBy?: { slot: number; selector: Selector };
  /**
   * "Any number of target nonland permanents with total mana value 6 or less" (Kairi) — a
   * budget on a `count` slot: each further choice must fit what the earlier ones left.
   */
  totalManaValueAtMost?: number;
  /** The same budget as the ability's X, fixed as its targets are chosen (Rampaging Yao Guai). */
  totalManaValueAtMostX?: true;
  /**
   * "Target creature with mana value less than or equal to the number of Plains you control" (Lay
   * Down Arms): read as the target is chosen and again on resolution (CR 608.2b).
   */
  manaValueAtMost?: Value;
  /** "Any number of target creature cards with total power 10 or less" (Reunion of the House). */
  totalPowerAtMost?: number;
  /** "Up to six target creature cards with different names" (Behold the Sinister Six!). */
  differentNames?: true;
  /** "Any number of target creatures with equal toughness" (V.A.T.S.), a `count` slot. */
  equalToughness?: true;
  /** "… creature cards that each have a different mana value" (Agadeem's Awakening), a `count` slot. */
  differentManaValues?: true;
  /** "Two target permanents that share a permanent type" (Role Reversal), a `count` slot. */
  sharePermanentType?: true;
  /** "Two target creatures you control that share a creature type" (Secret Tunnel), a `count` slot. */
  shareCreatureType?: true;
  /**
   * "Two target creatures controlled by different players" (Run Away Together), "for each opponent,
   * up to one target creature that player controls" (Mass Mutiny): no two of this `count` slot's
   * permanents share a controller.
   */
  differentControllers?: true;
  /**
   * "For each player, choose target … that player controls" (Guff Rewrites History): with
   * `differentControllers`, one for every player who controls a legal target, not fewer.
   */
  everyController?: true;
  /**
   * "For each opponent, … target permanent that player controls" (Blatant Thievery): under
   * `differentControllers`, every opponent needs a target, or the choice can't be made at all.
   */
  oneFromEach?: true;
  /**
   * "Target cards from THEIR graveyard" (Loaming Shaman) — for a `cardInGraveyard` slot, the
   * index of an EARLIER ordinary slot holding the player whose graveyard this searches, instead
   * of the ability's own controller. By the same "count slots are allocated after ordinary
   * slots" convention `count` relies on, that earlier slot is always already chosen by the time
   * this one is computed. That slot may hold an artifact instead: "target artifact card in that
   * player's graveyard" (Goblin Welder) is in its controller's.
   */
  graveyardOwnerSlot?: number;
  /** `eventPlayer`: "from that player's graveyard" (Scion of Darkness). */
  graveyardOwnerScope?: 'controller' | 'opponent' | 'any' | 'eventPlayer';
  /**
   * "For each player, … up to one target creature that player controls" (Nils, Discipline
   * Enforcer): when the triggered ability is put on the stack this one spec becomes one optional
   * slot (`count` 0 to 1, which it must declare itself) for each player still in the game, in
   * turn order starting with the ability's controller (CR 603.3d), each limited to that
   * player's permanents. It must be the LAST target spec of a triggered ability; an effect that
   * names its slot (`…EachChosen`) acts on every slot of the group.
   */
  perPlayer?: true;
  /** Set when a `perPlayer` spec is expanded: only permanents this player controls may be chosen. */
  controllerPlayer?: PlayerId;
  /** Set when a `perPlayer` spec is expanded: the index of the spec this slot was expanded from. */
  slotGroup?: number;
  /**
   * "Target untapped creature" (Backlash) — the tapped state a battlefield permanent must have
   * when chosen and again as the spell or ability resolves (CR 608.2b). Selectors deliberately
   * cannot read tapped-ness (see selector.ts), so it lives on the target spec.
   */
  tapState?: 'untapped' | 'tapped';
  /** "Target player who was dealt combat damage by ~ this turn" (Hope of Ghirapur). */
  dealtCombatDamageBySource?: true;
  /**
   * "Controlled by a player who was dealt combat damage by three or more Pirates this turn"
   * (Admiral Beckett Brass): `by` is read as each one dealt the damage.
   */
  controllerDamagedBy?: { by: Selector; atLeast: number };
  /**
   * "If you cast this spell during your main phase, you may exile up to one other target …" (Return
   * to Dust): the slot takes nothing at any other time. The phase can't end with the spell on the
   * stack, so it holds on resolution whenever it held at announcement.
   */
  onlyInYourMainPhase?: true;
  /**
   * How this permanent stands to the one chosen for an earlier ordinary slot: "another target
   * creature with the same controller" (Bioshift), "target Equipment attached to that creature"
   * (Fiery Annihilation).
   */
  relatedTo?: {
    slot: number;
    how: 'sameController' | 'attached' | 'manaValueAtMost' | 'controlledByPlayer';
  };
  /** "Target spell you control that wasn't cast" (Errant, Street Artist): a copy (CR 707.10). */
  spellWasntCast?: true;
  /**
   * "Target creature of an opponent's choice they control" (Arena): the ability's controller picks
   * an opponent, who picks the target among their own permanents. On a `count` slot of exactly one.
   */
  opponentChooses?: true;
  /** "Target player other than its controller" (Lucy MacLean): not the event player. */
  notEventPlayer?: true;
  /** "Target … of that player's choice" (Bladegriff Prototype), a `count` slot: the event's player. */
  chosenByEventPlayer?: true;
  /**
   * "For each graveyard …, target card from that graveyard" (Mysterious Stranger), a graveyard
   * `count` slot: one from each graveyard that has one.
   */
  differentOwners?: true;
  /** "From a single graveyard" (Dusk Sight). */
  sameOwner?: true;
  /** "For each opponent who has three or more poison counters …" (Geth's Summons). */
  ownerPoisonAtLeast?: number;
  /** "… from your graveyard or exiled card with flashback you own" (Sorceress's Schemes). */
  orExiledWithFlashback?: true;
  /** "Target player who controls more lands than they do" (Oath of Lieges): than the event player. */
  controlsMoreThanEventPlayer?: Selector;
  /** "Another player controls that shares a card type with it": bound as the trigger goes on. */
  sharesCardTypeWithTriggerObject?: true;
  /** "Target creature that crewed it this turn" (Subterranean Schooner): bound the same way. */
  crewedSource?: true;
  /** "Target creature that's attacking that player" (Echoing Assault): one of this attack. */
  inAttackGroup?: true;
  /** "Another target … card" beside the creature that died (Puca's Covenant): bound the same way. */
  notTriggerObject?: true;
  /** Never these objects: what `notTriggerObject` becomes. Engine-built only. */
  exceptIds?: ObjectId[];
  /** Only these permanents: what `crewedSource` and `inAttackGroup` become. Engine-built only. */
  permanentIds?: ObjectId[];
  /** "That opponent chooses target creature" (Mogg Assassin): the controller of this slot's target. */
  chosenByControllerOf?: number;
}

/**
 * Limits on a mass effect's group beside its selector, all read once as it resolves (CR 611.2c):
 * "all creatures target opponent controls" (Overwhelming Forces), "all artifacts target player
 * owns" (Hurkyl's Recall), "with mana value X or less" (Meltdown), "with toughness less than or
 * equal to the number of Islands you control" (Engulf the Shore).
 */
export interface MassLimits {
  controlledBy?: EffectRef;
  ownedBy?: EffectRef;
  maxManaValue?: Value;
  /** With `maxManaValue`, "with the same mana value as that permanent" (Mists of Lórien). */
  minManaValue?: Value;
  maxToughness?: Value;
  /** "With power greater than target creature's power" (Fell the Mighty). */
  powerAbove?: Value;
  /** "With power less than that creature's power" (Mandate of Abaddon). */
  powerBelow?: Value;
}

/** One requirement an `addAttackRequirement` effect makes, with the players it names as references. */
export type AttackRequirementSpec =
  | { kind: 'anyAttack' }
  /** "a player other than you" */
  | { kind: 'notPlayer'; player: 'you' }
  /** "that player" */
  | { kind: 'player'; player: 'eventPlayer' };

/**
 * The declarative duration on `gainControl`/`gainControlTarget` IR. `'whileSourceOnBattlefield'`
 * stays a bare enum here (IR carries no object ids); the runtime resolves it to the source's
 * exact ObjectId when the effect resolves (CR 611.2b).
 */
export type GainControlIRDuration =
  | 'permanent'
  | 'untilEndOfTurn'
  | 'whileSourceOnBattlefield'
  /** "for as long as you control ~" (Dragonlord Silumgar): also over once its control changes. */
  | 'whileYouControlSource'
  /** "until the end of your next turn" (Treasure Nabber). */
  | 'untilEndOfYourNextTurn'
  /** "for as long as it has a shield counter on it" (Shield Broker). */
  | 'whileItHasShieldCounter';

/**
 * What a "targeted" primitive acts on.
 *
 * A number is the index into the owning `Ability.targets` whose chosen object is used — a real
 * target, announced and rechecked for legality (CR 608.2b).
 *
 * `'triggerObject'` is the object whose event fired the trigger: the "it" in "whenever a Dragon
 * you control attacks, IT gains double strike". That is explicitly NOT a target (CR 115.10a) —
 * it is never chosen, hexproof does not stop it, and the ability cannot fizzle on it. It simply
 * does nothing if that object has left the battlefield by resolution.
 *
 * A card's reference to its own source ("put a counter on this artifact") does not need a
 * referent at all: it is the one-element case of a `Selector`, and the `…Each` primitives
 * already express it as `{kind:'self'}`.
 */
export type EffectRef =
  | number
  | 'triggerObject'
  | 'attachedToSource'
  | 'source'
  /**
   * "deals 3 damage to THAT PLAYER" (Thunderbreak Regent) — the player involved in the firing
   * event (`ValueScope.eventPlayerId`), referenced directly rather than through a target slot
   * (CR text never says "target player" here — it is a reference, like `'triggerObject'`).
   */
  | 'eventPlayer'
  /**
   * "its controller" / "that creature's controller" (Backlash) — the player who controls the
   * permanent in the named target slot as the ability resolves, referenced directly rather than
   * through a player target slot. With `'triggerObject'`, the controller of the event's object
   * ("Whenever a creature deals combat damage to one of your opponents, its controller may draw a
   * card."), as last known if it has left (CR 608.2h).
   */
  | { controllerOf: number | 'triggerObject' };

export interface CharacteristicChange {
  op: ContinuousOp;
  /**
   * A static ability the object gains ("This creature's power and toughness are each equal to the
   * number of lands you control."): its amounts and `condition` are read continuously, with the
   * object's controller as "you", rather than fixed on resolution.
   */
  live?: true;
  condition?: Condition;
}

/**
 * "… except …": what a copy has, lacks or replaces beyond the copied values. All of it becomes
 * part of the copy's copiable values (CR 707.9b), so a copy of the copy has it too.
 */
export interface CopyExceptions {
  /** "it's an artifact in addition to its other types" (Phyrexian Metamorph). */
  addTypes?: string[];
  /** "it's a Shapeshifter Rogue in addition to its other types" (Glasspool Mimic). */
  addSubtypes?: string[];
  /** "it's legendary in addition to its other types" (Sarkhan, Soul Aflame). */
  addSupertypes?: string[];
  /** "it isn't legendary" (Spark Double). */
  removeSupertypes?: string[];
  /** Keywords it has beyond the copied object's (Dack's Duplicate's "and has haste"). */
  addKeywords?: KeywordAbility[];
  /** Triggered abilities it has, quoted or behind a keyword with no representation (dethrone). */
  addTriggers?: Ability[];
  /** Static abilities it has (Mocking Doppelganger's goad). */
  addStaticEffects?: StaticEffect[];
  /** 'it has "{U}{B}, {T}: Destroy target creature with the same name as this creature."' */
  addActivatedAbilities?: ActivatedAbility[];
  /** 'it has "{T}: Add {U}."' (Machine God's Effigy). */
  addManaAbilities?: ManaAbilitySpec[];
  /** 'it has "This creature can't be blocked."' (Cephalid Facetaker). */
  cantBeBlocked?: true;
  /** "it's 1/4": the size replaces the copied one (CR 707.9b). */
  power?: number;
  toughness?: number;
  /** "its name is Sarkhan, Soul Aflame". */
  nameOverride?: string;
  /** "it has this ability" (Thespian's Stage, Cryptoplasm): the ability that made the copy. */
  hasThisAbility?: true;
  /**
   * "it's an artifact" (Machine God's Effigy), "it's a Vehicle artifact … and it loses all other
   * card types" (Imposter Mech): these replace the copied card types, and the subtypes of a type it
   * no longer has go with it (CR 205.1a). Supertypes stay.
   */
  setTypes?: string[];
  /** With `setTypes`: "he's a … Human Mercenary Villain creature" (Taskmaster), its only subtypes. */
  setSubtypes?: string[];
  /** "it has vanishing 3 if that creature doesn't have vanishing" (Flesh Duplicate). */
  vanishingIfNone?: number;
  /** "if it's a creature, it … has changeling" (Moritte of the Frost). */
  changelingIfCreature?: true;
}

/** Where an effect puts the card it just revealed from the top of a library. */
export interface RevealedCardMove {
  to: 'battlefield' | 'hand' | 'graveyard' | 'libraryBottom';
  tapped?: true;
  /** "You may put it onto the battlefield": its player chooses. */
  may?: true;
  /**
   * A "no" is followed by the else branch: "Otherwise, put that card into your hand" (Matter
   * Reshaper), "Otherwise, you may put that card on the bottom of your library" (Aid from the
   * Cowl). Both cards' rulings say it covers a permanent card kept off the battlefield.
   * `nothing`: the branch's effects are an "if you do" (Sorin the Mirthless).
   */
  declined?: 'else' | 'nothing';
  /** "You may reveal that card and put it …", after only looking at it. */
  reveal?: true;
}

/**
 * What follows "put it onto the battlefield" about that same permanent (Whip of Erebos, Sneak
 * Attack, Apprentice Necromancer). It is remembered by object: once it leaves, whatever its card
 * becomes is a new object none of this applies to (CR 400.7).
 */
export interface TemporaryStay {
  /** "It gains haste", with no duration, or "until end of turn". */
  haste?: 'permanent' | 'untilEndOfTurn';
  /**
   * "Exile it" / "Sacrifice it at the beginning of the next end step": a delayed trigger
   * (CR 603.7), for the first end step to begin after this resolves, whoever's turn it is.
   */
  atNextEndStep?: 'exile' | 'sacrifice' | 'returnToHand';
  /** "If it would leave the battlefield, exile it instead of putting it anywhere else." */
  exileIfLeaves?: true;
  /** "It gains indestructible until end of turn" (Winota). */
  keyword?: KeywordAbility;
  /** "Return that creature to its owner's hand at end of combat" (Arthur, Marigold Knight). */
  returnAtEndOfCombat?: true;
}

/** One way out of a `playersMayAvoid` penalty. */
export type AvoidWay =
  | {
      how: 'sacrifice';
      filter: Selector;
      /** "Sacrifice two … permanents" (Rakdos, Patron of Chaos): all of them, or none. */
      count?: number;
    }
  | { how: 'discard' }
  | { how: 'payLife'; amount: number }
  /** "They may tap that permanent" (Charismatic Conqueror): the one that entered. */
  | { how: 'tapEventObject' };

/** Where the two halves of an `opponentSplitsSearch` go; `library`: they stay for the shuffle. */
export type SplitSearchPlace = 'hand' | 'graveyard' | 'battlefieldTapped' | 'library';

/**
 * One atomic mechanical primitive. Targeted primitives carry `target`: an `EffectRef` naming
 * the object they act on. Untargeted primitives affect the ability's controller / each
 * opponent.
 *
 * The `…EachUntilEot` primitives take a `Selector` instead of a target slot — "creatures you
 * control", not "target creature". They choose no targets and so are never announced; the
 * selector is evaluated once, when the spell resolves, and the resulting set is then fixed
 * (CR 611.2c).
 */
/** How a created token copy differs from what it copies, and how it enters. */
export interface TokenCopyFields {
  /** Who creates it, when not you: "that creature's controller creates …" (Bramble Sovereign). */
  forPlayer?: EffectRef;
  exceptNonLegendary?: boolean;
  /** "Except it's legendary" (Adagia, Windswept Bastion). */
  exceptLegendary?: true;
  /**
   * "It's an artifact and it loses all other card types" (Espers to Magicite): its only card types.
   * Creature types go with the creature type (CR 205.1a); supertypes stay.
   */
  setTypes?: string[];
  addTypes?: string[];
  /** "it's a Spirit in addition to its other types". */
  addSubtypes?: string[];
  /** "it's a 1/1 green Frog" (Croaking Counterpart): its only creature types (CR 707.9b). */
  setCreatureSubtypes?: string[];
  /** "… a 1/1 green Frog" sets its colors; "… to its other colors and types" adds one. */
  setColors?: Color[];
  addColors?: Color[];
  /** `except it has "At the beginning of the end step, sacrifice this token."` */
  addTriggers?: Ability[];
  /** `except it's a Food artifact with "{2}, {T}, Sacrifice this token: …"` (Shelob). */
  addAbilities?: ActivatedAbility[];
  /** "… and has "This token gets +1/+1 for each artifact you control"" (Dollhouse of Horrors). */
  addStaticEffects?: StaticEffect[];
  powerOverride?: number | Value;
  toughnessOverride?: number | Value;
  addKeywords?: KeywordAbility[];
  /** "Create a tapped and attacking token that's a copy of …": never declared (CR 508.4). */
  attacking?: true;
  /** `nextUpkeep`: whoever's it is (Firion). */
  sacrificeAt?: 'endStep' | 'nextUpkeep';
  /** 'It has "This Equipment's equip abilities cost {2} less to activate"' (Firion). */
  equipDiscount?: number;
  /** "… and attacking that player" (Echoing Assault): the player the trigger was about. */
  attackedPlayer?: true;
  /** "Except it enters with an additional +1/+1 counter on it" (Littjara Mirrorlake). */
  withCounters?: Record<string, number>;
  /** "Create a tapped token that's a copy of …" (Compy Swarm). */
  tapped?: true;
  /**
   * Myriad (CR 702.116a): instead of `count` copies for the controller, for each opponent
   * other than the source's defending player, the controller may create a copy that's tapped
   * and attacking that player or a planeswalker they control; the tokens are exiled at end of
   * combat.
   */
  myriad?: true;
  /**
   * "Each opponent creates a token that's a copy of it" (Life of the Party): each opponent of
   * the ability's controller is the creator and controls their own copies, and any
   * replacement of THEIR token creation applies.
   */
  eachOpponent?: true;
  /**
   * "The tokens are goaded for the rest of the game": the ability's controller goads each copy
   * and the goad never expires on its own (CR 701.15, 800.4a).
   */
  goadedForRestOfGame?: true;
}

/** What a copy of a cast spell is besides: "except the copy is a 1/1 Spirit in addition …" (Donal). */
export interface CopyAdditions {
  addTypes?: string[];
  addSubtypes?: string[];
  power?: number;
  toughness?: number;
}

/** How long, and with what mana, an exiled card may be played by the player who exiled it. */
export interface ExilePlayTerms {
  /** `yourNextTurn`: during that turn only, not before it (Galvanic Relay). */
  until: 'endOfTurn' | 'endOfYourNextTurn' | 'yourNextTurn' | 'yourNextEndStep' | 'whileExiled';
  /** "Without paying its mana cost." */
  free?: true;
  /** "Pay life equal to its mana value rather than pay its mana cost" (Inside Information). */
  forLife?: true;
  /** "You may cast that card": a land can't be played. */
  castOnly?: true;
  spend?: 'anyColor' | 'anyType';
  /** "If that spell would be put into a graveyard, exile it instead." */
  exileAfter?: true;
}

/**
 * Effects that say it all in their name. They are one member of `Effect`, not one each, because
 * TypeScript stops resolving a union of about 1,000 object types (TS2590). Give a new effect with no
 * fields its line here, unless a module takes it with `Extract<Effect, { op: … }>`.
 */
export type PlainOp =
  /**
   * "You have no maximum hand size for the rest of the game" (Ancient Silver Dragon, CR 402.2,
   * 514.1): a one-shot effect that changes a rule for its controller for good. It is not an
   * emblem and lives on no permanent, so it survives its source leaving the battlefield.
   */
  | 'noMaximumHandSizeForRestOfGame'
  /** "You win the game" (CR 104.2b): the controller wins unless an effect says they can't. */
  | 'winGame'
  /** Earthbend's delayed return of the exact land that left, from the zone it went to. */
  | 'returnEarthbentLand'
  /**
   * "Damage can't be prevented this turn" (Skullcrack, Stomp): no prevention effect applies to
   * any damage for the rest of the turn (CR 615.12).
   */
  | 'damageCantBePreventedThisTurn'
  /** "Players can't gain life this turn" (Skullcrack): every player, for the turn (CR 119.7). */
  | 'playersCantGainLifeThisTurn'
  /** 'The "legend rule" doesn't apply to permanents you control this turn' (Hall of Echoes). */
  | 'legendRuleOffThisTurn'
  /**
   * "Return that creature to its owner's hand at end of combat" for a `blocks` trigger (Wall of
   * Tears): creates a delayed trigger for the end of combat step (CR 511) that returns the
   * creature this blocker blocked, remembered by object, so one that left and came back as a new
   * object is not returned (CR 400.7). The delayed trigger does not depend on the blocker.
   */
  | 'returnBlockedCreatureAtEndOfCombat'
  /** "Each creature that convoked this spell connives" (Lethal Scheme). */
  | 'convokersConnive'
  /** Exile the exact graveyard incarnation that fired this card-zone trigger. */
  | 'exileGraveyardEventCard'
  | 'eachPlayerKeepsCreatureWithVow'
  /**
   * "Separate all creatures that player controls into two piles. Only creatures in the pile of
   * their choice can attack this turn" (Fight or Flight): the effect's controller separates the
   * event player's creatures, that player chooses a pile, and a restriction until the end of the
   * turn lets only the creatures in it attack. It is a rules modification (CR 611.2c), so a
   * creature that arrives later is in neither pile and can't attack.
   */
  | 'separateIntoPilesLimitAttackers'
  | 'sacrificeAndDrawForPower'
  | 'mayForgoTriggerObjectCombatDamageForRandomDiscard'
  | 'phaseOutAndProtectControllerUntilNextTurn'
  /** The One Ring: protection from everything until your next turn, without the life lock. */
  | 'controllerProtectionFromEverythingUntilNextTurn'
  | 'mayPayLifeForTriggerPowerAndCounter'
  | 'vindictiveLichModes'
  | 'returnExiledAttachedCard'
  | 'sacrificeOneCreatureEachPlayer'
  | 'sacrificeOtherForMana'
  | 'halfLifeDrainTargetOpponent'
  | 'emptyLibraryCreatureOrLose'
  | 'exileResolvingSpell'
  | 'millAndChooseArtifact'
  /**
   * "Each opponent attacking that player untaps all nonland permanents they control" (Curse of
   * Bounty): the attacking player (the event player), only if they are an opponent of this
   * ability's controller.
   */
  | 'attackingOpponentUntapsNonland'
  /**
   * Animate Dead's enters trigger, "if it's on the battlefield": it now enchants only the creature
   * put onto the battlefield with it; the creature card it enchants, if still in a graveyard,
   * returns under this ability's controller and this Aura attaches to it with a new timestamp
   * (CR 613.7e); and "when this Aura leaves the battlefield, that creature's controller
   * sacrifices it" is set up as a delayed trigger on this Aura object (CR 603.7).
   */
  | 'reanimateEnchantedCardAndAttach'
  | 'drawRevealTopLoseManaValue'
  | 'revealUntilAura'
  | 'revealCreatureOrBottom'
  | 'recruit'
  | 'goadEachOpponent'
  | 'createTreasureForDeaths'
  /**
   * "You may return one of those Dragons to its owner's hand" (Zurgo and Ojutai): the controller
   * may choose one permanent of the aggregate group that fired this trigger. Only a member still on
   * the battlefield as the same object can be returned (CR 400.7).
   */
  | 'mayReturnEventGroupMemberToHand'
  | 'angelGrace'
  /** "You may cast spells this turn as though they had flash" (Borne Upon a Wind, CR 601.3b):
   * the controller's timing permission until the turn ends (CR 514.2). */
  | 'castAsThoughFlashThisTurn'
  | 'drawForEachOpponent'
  | 'inkshield'
  | 'gisela'
  | 'shadrixModes'
  | 'masterOfCeremonies'
  | 'kambal'
  /** "Return any number of cards with different mana values from your graveyard" (Seasons Past). */
  | 'returnDifferentManaValues'
  /** "Exile all cards from all hands and graveyards" (Worldfire). */
  | 'exileHandsAndGraveyards'
  /**
   * "Exile any number of cards from your hand face down. Put that many cards from the top of your
   * library into your hand. Then look at the exiled cards and put them on top of your library in
   * any order" (Scroll Rack).
   */
  | 'swapHandCardsWithLibraryTop'
  /** Craft (CR 702.167a): return the card its cost exiled transformed under its owner's control. */
  | 'returnCraftedSource'
  /** "Return this land to its owner's hand at the beginning of the next cleanup step" (Thawing Glaciers). */
  | 'returnSourceAtNextCleanup'
  /** "Double the amount of each type of unspent mana you have" (Doubling Cube, CR 701.10f). */
  | 'doubleUnspentMana'
  /**
   * "Each player reveals the top card of their library. You may put the revealed cards into their
   * owners' graveyards. If you don't, each player draws a card." (Dakra Mystic).
   */
  | 'revealTopsMillOrDraw'
  /** "The player to your right gains control of ~" (Bucknard's Everfull Purse). */
  | 'playerToRightGainsControl'
  /** "You have no maximum hand size until your next turn" (Enter the Infinite, CR 402.2). */
  | 'noMaximumHandSizeUntilYourNextTurn'
  /** Brudiclad: each other token you control becomes a copy of the one you chose. */
  | 'tokensCopyChosenToken'
  /** Each opponent may pay life for the top card. */
  | 'opponentsPayLifeOrYouTake'
  /** Sin Prodder: any opponent may have the revealed card binned and take its mana value. */
  | 'revealTopOpponentsMayBin'
  /**
   * "This Vehicle becomes an artifact creature until end of turn" from an ability other than
   * crew (Bespoke Battlewagon's energy ability). Same layer-4 effect as `crewVehicle`, but the
   * Vehicle does not become crewed (CR 702.122e), so "becomes crewed" triggers do not fire.
   */
  | 'becomeArtifactCreature'
  | 'exileEachOpponentGraveyard'
  | 'exileAllGraveyards'
  /** Put the currently resolving spell card on the bottom of its owner's library. */
  | 'resolvingSpellToLibraryBottom'
  /**
   * "Exile Their Number Is Legion" as an instruction of the resolving spell itself: the card
   * goes from the stack to exile instead of its owner's graveyard. A spell that fizzles never
   * reaches this instruction (CR 608.2b) and goes to the graveyard as usual.
   */
  | 'resolvingSpellExile'
  /** "Return Research the Deep to its owner's hand": the resolving spell, as it finishes. */
  | 'resolvingSpellToHand'
  /**
   * "Shuffle this card into your library from your graveyard" (Kogla and Yidaro): the ability's
   * source card, if it is still in its owner's graveyard, goes into that library, which is then
   * shuffled. If the card has left the graveyard, nothing happens.
   */
  | 'shuffleSourceFromGraveyardIntoLibrary'
  /**
   * "Shuffle ~ into its owner's library" on a resolving spell (Beacon of Unrest): the card goes
   * from the stack into its owner's library, which that player then shuffles. A spell that
   * fizzles never reaches this instruction and goes to its owner's graveyard as usual.
   */
  | 'resolvingSpellShuffleIntoLibrary'
  | 'unearth'
  /**
   * Ninjutsu's effect (CR 702.49a): "Put this card onto the battlefield from your hand tapped and
   * attacking", attacking what the returned creature attacked (CR 702.49c). Reads the hand object
   * and defender the cost recorded on the stack entry (`EngineStackObject.ninjutsu`).
   */
  | 'ninjutsu'
  /**
   * Suspend's upkeep trigger (CR 702.62a): "if this card is suspended, remove a time counter
   * from it", on the exiled card named by the trigger's `triggerObjectId`. Removing the last one
   * triggers `suspendPlay`.
   */
  | 'suspendRemoveTimeCounter'
  /**
   * Vanishing's upkeep trigger (CR 702.63a): remove a time counter from this permanent. Removing
   * the last one triggers its "sacrifice it" ability (`queueVanishingSacrifice`).
   */
  | 'vanishingRemoveTimeCounter'
  /**
   * Suspend's last-counter trigger (CR 702.62a): "if it's exiled, you may play it without paying
   * its mana cost if able"; a creature spell cast this way gains haste.
   */
  | 'suspendPlay'
  | 'exileSource'
  /** Cascade — reveal until a lower-mana-value nonland, then optionally cast it for free. */
  | 'cascade'
  /** Rebound's optional next-upkeep cast from exile. */
  | 'reboundCastFromExile'
  /** "Each opponent loses life equal to the life they lost this turn" (Wound Reflection). */
  | 'eachOpponentLosesLifeLostThisTurn'
  /**
   * "You gain life equal to the life lost this way" (Gray Merchant of Asphodel, Exsanguinate).
   * Reads back the life ACTUALLY lost by earlier life-loss effects of the SAME resolution —
   * which a life-loss floor can make smaller than the amount asked for — so it is scoped to one
   * `executeAbility` call and is 0 if nothing in this ability lost anyone life.
   */
  | 'gainLifeEqualToLifeLostThisWay'
  /**
   * "~ deals damage to each player equal to half that player's life total, rounded down" (Heartless
   * Hidetsugu): each amount is read before any of the damage is dealt.
   */
  | 'damageEachPlayerHalfLife'
  /**
   * "At the beginning of that turn's end step, you lose the game" (Final Fortune): a delayed
   * trigger bound to the extra turn the preceding `takeExtraTurn` in the same list created, not
   * to whichever turn comes next.
   */
  | 'loseAtExtraTurnEndStep'
  /** Hunting Wilds: search two Forests and permanently animate only those found this way. */
  | 'huntingWilds'
  | 'shuffle'
  /** "Counter Dash Hopes" in the spell's own cast trigger: the spell it is an ability of. */
  | 'counterSourceSpell'
  /** "Unattach this permanent" (reconfigure, CR 702.151a). */
  | 'unattachSource'
  /** Toggle this transforming permanent between its front and back faces. */
  | 'transformSelf'
  /**
   * "Put this artifact on top of its owner's library" (Sensei's Divining Top). Distinct from a
   * bounce: the destination is the LIBRARY of the OWNER, not the controller's hand, so a stolen
   * Top goes back to the library of the player who owns it (CR 400.3).
   */
  | 'selfToLibraryTop'
  | 'regainControlOfOwnCreatures'
  | 'untapAttackingPlayerNonlandPermanents'
  | 'grantHasteToResolvingSpell'
  | 'overloadBounceAllNonlandOpponents'
  /**
   * "Choose an opponent" as this resolves (Triarch Stalker's Targeting Relay): the controller
   * picks one, stored on the source permanent as its chosen option so a later choice replaces it
   * ("the last chosen player") and its statics can read it back.
   */
  | 'chooseOpponentForSource'
  | 'doublePlayerCounters'
  /** "Manifest a card from your hand" (Scroll of Fate). */
  | 'manifestFromHand'
  | 'castAnyFromHandFree'
  /** "You may cast your commander from the command zone without paying its mana cost" (Geode Golem). */
  | 'castCommanderFree'
  /** "There is an additional beginning phase after this phase" (Sphinx of the Second Sun). */
  | 'extraBeginningPhase'
  /** "You get an additional upkeep step after this step" (Paradox Haze): the active player's. */
  | 'extraUpkeepStep'
  /** Make the ability's controller the monarch (CR  monarch). */
  | 'becomeMonarch'
  /**
   * "The Ring tempts you" (CR 701.54): the controller gets The Ring emblem if they have none, the
   * Ring's temptation count goes up, and they choose a creature they control as their Ring-bearer.
   */
  | 'ringTemptsYou'
  /**
   * Encore's effect (CR 702.141a): "For each opponent, create a token copy of this card that
   * attacks that opponent this turn if able. They gain haste. Sacrifice them at the beginning of
   * the next end step." The card was exiled as the cost, so the copy reads the printed card.
   */
  | 'encore'
  | 'druidPurification'
  | 'attackingCreaturesToOwnerLibraries'
  /** The active player gains this exact source, untaps it, puts a counter and grants haste. */
  | 'rotateSourceAtUpkeep'
  | 'returnRandomExiledWithSourceToHand'
  | 'blinkOneCreatureYouControl'
  | 'bounceUpTo6MV'
  | 'millAndReturnSpells'
  | 'hideawayExileTop4'
  /** "Then choose an opponent. That player returns a card from their graveyard to their hand." */
  | 'chosenOpponentReturnsCard'
  /**
   * "Return this card from your graveyard to your hand" (Spit Flame) — acts on the ability's
   * OWN source, already in the graveyard (`functionsInGraveyard`).
   */
  | 'returnSelfFromGraveyardToHand'
  /**
   * The delayed return of "When that creature dies this turn, return it to the battlefield tapped
   * under your control" (Cryptek): the card the remembered permanent became in a graveyard
   * (CR 400.7e), if it is still there.
   */
  | 'returnDiedTriggerObjectTapped'
  /** What rad counters do at the beginning of their player's precombat main phase (CR 728.1). */
  | 'radiation'
  /** Sandstone Oracle: draw up to a chosen opponent's hand size. */
  | 'drawUpToOpponentsHand'
  /** Spry and Mighty: two creatures you control, and the difference between their powers. */
  | 'chosenPairByDifference'
  /**
   * "Each player chooses a color. Then exile each permanent unless it's colorless or it's only the
   * color its controller chose" (Selective Obliteration).
   */
  | 'exileAllButChosenColors'
  /**
   * "Reveal the top card of your library. If it's a creature card, you gain life equal to that
   * card's toughness, lose life equal to its power, then put it into your hand" (Sapling of
   * Colfenor).
   */
  | 'revealCreatureForLife'
  /** "Exile all the cards from your hand, then draw that many cards", playable (Hex Magic). */
  | 'exileHandThenDraw'
  /** "You may cast the discarded card without paying its mana cost" (Malcolm, Alluring Scoundrel). */
  | 'castDiscardedFree'
  /**
   * "Each creature deals damage to itself equal to its power." (Wave of Reckoning, Solar Blaze):
   * every creature is the source of the damage it deals to itself (lifelink, deathtouch and infect
   * are its own), with powers read before any is dealt (CR 120.3, 608.2h).
   */
  | 'eachCreatureDamagesItself'
  | 'noOp';

/** The effect with this op; `Extract` finds none for a `PlainOp`. */
export type EffectWith<Op extends Effect['op']> = Op extends PlainOp
  ? { op: Op }
  : Extract<Effect, { op: Op }>;

export type Effect =
  /**
   * "For each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1
   * counters on five Dragons this way, you win the game" (Call the Spirit Dragons). For each of
   * W, U, B, R and G in turn, its controller chooses one permanent matching `selector` of that
   * color (not targeted, CR 115.10); a color with none is skipped, and one permanent may be
   * chosen for several colors. The counters are then put as one batch, so a permanent chosen
   * for two colors gets both in one placement. With `winIfDistinctAtLeast`, the controller wins
   * the game (CR 104.2b) if at least that many different permanents actually received counters.
   */
  | { op: PlainOp }
  | {
      op: 'putCounterOnChosenPerColor';
      selector: Selector;
      counter: string;
      winIfDistinctAtLeast?: number;
    }
  /**
   * "If you do, ~ becomes a copy of that card until end of turn" (Scion of the Ur-Dragon): the
   * source permanent becomes a copy (CR 707.2) of the card an earlier effect of the same list
   * bound with `bind` (a search that put it into a graveyard). The card's copiable values are
   * its printed front face, read when the effect applies and locked in, so the copy stays if the
   * card later leaves that zone. "If you do": nothing happens when the binding is empty or the
   * source is no longer on the battlefield.
   */
  | { op: 'becomeCopyOfBoundCard'; binding: string; untilEot?: true }
  /**
   * "Search your library for any number of Dragon creature cards, put them onto the battlefield,
   * then shuffle" (Sarkhan Unbroken, CR 701.19). The player picks matching cards one at a time and
   * stops whenever they like, finding none if they want (CR 701.19b: "any number" includes zero).
   * Every found card then moves to `destination` together, as one event (CR 603.6a, so each one's
   * entry sees the others). Does not shuffle: pair it with a `shuffle` op, as the card does.
   */
  | {
      op: 'searchLibraryAnyNumber';
      filter: Selector;
      /** "With total mana value 6 or less" (Protean Hulk). */
      maxTotalManaValue?: number;
      destination: SearchDestination;
      /** "with the same name as that card" (Secret Salvage). */
      sameNameAs?: EffectRef;
      /** "for up to three creature cards" (Congregation at Dawn): read as the search begins. */
      max?: Value;
      /** Each found card is shown to every player (CR 701.16a). */
      reveal?: true;
      /** "for a card, then shuffle and put that card third from the top" (Long-Term Plans). */
      onePutAt?: number;
    }
  /**
   * "Roll a d20" (CR 706). Its controller rolls a die with `sides` faces; the result is public and
   * is recorded in the resolution's scope as `dieRolled`, which later effects of the same ability
   * read as the `dieRolled` Value ("create a number of Treasure tokens equal to the result").
   */
  | { op: 'rollDie'; sides: number }
  /**
   * "Roll X six-sided dice. Create a tapped Treasure token for each even result. If you rolled 6
   * exactly seven times, you win the game." (Luck Bobblehead): the dice are rolled together
   * (CR 706.4), then the tokens for the even results are made at once.
   */
  | {
      op: 'rollDice';
      count: Value;
      sides: number;
      tokenPerEven: TokenSpec;
      winIfRolled: { result: number; times: number };
    }
  /**
   * "Look at the top X cards of your library. You may cast a spell with mana value 3 or less from
   * among them without paying its mana cost. Put the rest on the bottom … in a random order"
   * (Perception Bobblehead).
   */
  | { op: 'lookAtTopCastOneFree'; count: Value; manaValueAtMost: number }
  /**
   * "Choose a color. Target opponent exiles the top X cards of their library. For each card of the
   * chosen color exiled this way, create a … token" (Oona, Queen of the Fae).
   */
  | { op: 'exileTopTokenPerChosenColor'; target: EffectRef; count: Value; token: TokenSpec }
  /**
   * "Remove up to X counters from target permanent. For each counter removed this way, ~ gets
   * +1/+0 until end of turn" (Hex Parasite), counters of any kinds.
   */
  | { op: 'removeUpToCountersPumpSource'; target: EffectRef; count: Value }
  /**
   * "Amass Orcs 1" (CR 701.47a): if the controller controls no Army creature, they create a 0/0
   * black `subtype` Army creature token; then they choose an Army creature they control, put
   * `count` +1/+1 counters on it, and it becomes a `subtype` in addition to its other types if it
   * isn't one. The token is created before the counters, so state-based actions never see it
   * as 0/0.
   */
  | {
      op: 'amass';
      subtype: string;
      count: Value;
      /** "When you do, …": a reflexive trigger (CR 603.12) whose trigger object is that Army. */
      then?: Ability;
      /** Later instructions of the same ability about "the amassed Army", their trigger object. */
      thenWithArmy?: Effect[];
    }
  /**
   * Earthbend N (CR 701.66a): the target land you control becomes a 0/0 land creature with haste
   * in addition to its other types and gets N +1/+1 counters. When that land dies or is put into
   * exile, it returns to the battlefield tapped under your control.
   */
  | { op: 'earthbend'; target: EffectRef; count: Value }
  /**
   * Airbend (CR 701.65a): exile the permanent. For as long as the card remains exiled, its owner
   * may cast it by paying {2} rather than its mana cost. `targetSlot`: "up to one target …".
   */
  | { op: 'airbend'; target?: EffectRef; targetSlot?: number }
  /**
   * Exchange control of two permanents (CR 701.12b): all or nothing, so nothing happens unless
   * both are still there under different controllers. It lasts indefinitely.
   */
  | {
      op: 'exchangeControl';
      first?: EffectRef;
      second?: EffectRef;
      /** The two are one count slot's targets instead (Modify Memory). */
      targetSlot?: number;
      /** "If you control neither creature, …", asked once they have changed hands. */
      ifNeitherYours?: Effect[];
    }
  /**
   * Cumulative upkeep with a cost other than mana (CR 702.24a): put an age counter on the source,
   * then its controller may pay the cost once for each age counter, all or nothing, or sacrifices
   * it.
   */
  | { op: 'cumulativeUpkeep'; pay: CumulativeUpkeepCost }
  /**
   * "Choose two cards in your hand drawn this turn. For each of those cards, pay 4 life or put the
   * card on top of your library." (Sylvan Library): the controller chooses `count` cards in hand
   * that were drawn this turn (as many as there are, if fewer), then for each, in the order
   * chosen, pays `life` or puts it on top. Life can be paid only with at least that much life
   * (CR 119.4); a card that has left the hand meanwhile is skipped.
   */
  | { op: 'payLifeOrTopDrawnCards'; count: Value; life: Value }
  /**
   * "Return a creature or planeswalker card from your graveyard to your hand" (Takenuma): the
   * controller chooses one card matching `filter` in their graveyard as the effect resolves and
   * puts it into their hand. Not a target (CR 115.10), so it may be a card an earlier effect of the
   * same ability just put there; mandatory whenever one exists.
   */
  | {
      op: 'returnCardFromGraveyardToHand';
      filter: Selector;
      /** "You may return …" (Grapple with the Past): asked as it resolves. */
      optional?: true;
      /** "Put an artifact card from your graveyard on top of your library" (Sequestered Stash). */
      to?: 'libraryTop';
      /** "Return an instant or sorcery card at random …" (Charmbreaker Devils). */
      random?: true;
      /** "Return up to two creature cards …" (Unseal the Necropolis): chosen, then moved together. */
      upTo?: number;
    }
  | {
      op: 'pumpUntilEot';
      target: EffectRef;
      power: Value | number;
      toughness: Value | number;
      /** "Target creature and all other creatures with the same name as that creature get …". */
      sameNameAlso?: SameNameAlso;
    }
  | { op: 'grantKeywordUntilEot'; target: EffectRef; keyword: KeywordAbility }
  /**
   * "Until end of turn, Sarkhan becomes a Dragon in addition to its other types" (Sarkhan, Dragon
   * Ascendant): a layer-4 subtype grant on one permanent, tied to that object (CR 400.7), with
   * its power, toughness and other types untouched.
   */
  | { op: 'addSubtypesUntilEot'; target: EffectRef; subtypes: string[] }
  /** Target creature cannot be blocked this turn. */
  | {
      op: 'cantBeBlockedUntilEot';
      target: EffectRef;
      /** "Until your next turn, target creature … can't be blocked" (Sly Instigator). */
      duration?: 'untilYourNextTurn';
    }
  /**
   * A combat rule for one permanent, or for each permanent matching `selector` as this resolves
   * (CR 611.2c), until end of turn: "assigns combat damage equal to its toughness rather than its
   * power" (Bill the Pony) or "can attack as though it didn't have defender" (Walking Bulwark).
   */
  | {
      op: 'combatRuleUntilEot';
      rule: 'damageByToughness' | 'ignoreDefender';
      target?: EffectRef;
      selector?: Selector;
    }
  /** "Creatures can't be blocked this turn" — every creature, including later arrivals. */
  | {
      op: 'creaturesCantBeBlockedThisTurn';
      /**
       * "Creatures YOU control can't be blocked this turn" (Jace, Arcane Strategist): a rule for the
       * turn, not a change to those creatures, so it covers ones that arrive later (CR 611.2c).
       */
      who?: 'you';
    }
  /** A resolution-time choice between effects (for example Pemmin's Aura's two stat modes). */
  | {
      op: 'chooseOne';
      options: { effects: Effect[]; description: string }[];
      /** "That creature's controller may …" (Requiem Monolith): who chooses; your choice if absent. */
      chooser?: { controllerOf: number };
    }
  /** Two creatures deal damage equal to their power to each other simultaneously (CR 701.12). */
  | { op: 'fight'; first: EffectRef; second: EffectRef }
  /**
   * "Target creature you control fights up to one target creature you don't control" (Smell
   * Fear): `secondSlot` is a 0..1 count slot; with nothing chosen there, no fight happens.
   */
  | { op: 'fightUpToOne'; first: EffectRef; secondSlot: number }
  | {
      op: 'pumpEachUntilEot';
      selector: Selector;
      power: Value | number;
      toughness: Value | number;
      /** "each other creature" beside a trigger's subject (Martial Impetus): not that object. */
      exceptTriggerObject?: true;
      /** "… for each poison counter its controller has" (Phyresis Outbreak). */
      timesControllerPoison?: true;
    }
  /** Snapshot each matching creature's current P/T and add that much again until end of turn. */
  | { op: 'doublePowerAndToughnessEachUntilEot'; selector: Selector }
  | { op: 'grantKeywordEachUntilEot'; selector: Selector; keyword: KeywordAbility }
  /** Each permanent the selector names at resolution gains `ability` until end of turn (CR 611.2c). */
  | { op: 'grantAbilityEachUntilEot'; selector: Selector; ability: Ability }
  /**
   * "Until end of turn, creatures your opponents control lose hexproof and shroud and can't have
   * hexproof or shroud" (Arcane Lighthouse). The affected set is fixed at resolution (CR 611.2c);
   * "can't have" beats any grant of those keywords, whatever its timestamp.
   */
  | { op: 'denyKeywordsEachUntilEot'; selector: Selector; keywords: KeywordAbility[] }
  /**
   * "Permanents your opponents control lose hexproof and indestructible until end of turn"
   * (Shadowspear): the permanents are fixed as it resolves (CR 611.2c) and lose the keywords in
   * layer 6 at this effect's timestamp, so a later grant restores them (CR 613.7).
   */
  | {
      op: 'loseKeywordsEachUntilEot';
      /** Exactly one of `selector` and `target` (Hammerheim). */
      selector?: Selector;
      target?: EffectRef;
      keywords: KeywordAbility[];
    }
  /**
   * "Until end of turn, target creature loses all abilities and becomes a blue Frog with base
   * power and toughness 1/1" (Turn to Frog): one permanent (`target`), or every permanent the
   * selector names as this resolves (CR 611.2c), limited to `controlledBy`'s with that field.
   * `creatureTypes` replaces the creature types only and keeps the other card types and their
   * subtypes (CR 205.1b); `colors` replaces the colors; the P/T is set in layer 7b.
   */
  | {
      op: 'rewriteUntilEot';
      target?: EffectRef;
      selector?: Selector;
      controlledBy?: EffectRef;
      loseAbilities?: true;
      creatureTypes?: string[];
      colors?: Color[];
      power?: number;
      toughness?: number;
    }
  /**
   * "Those creatures gain `keyword` until end of turn" for an `attackDeclared` trigger (Frontier
   * Warmonger): exactly the creatures of the firing's attack group, bound when it fired and still
   * on the battlefield as the same objects (CR 400.7); the set is fixed at resolution (CR 611.2c).
   */
  | { op: 'grantKeywordToAttackGroupUntilEot'; keyword: KeywordAbility }
  /**
   * "You put `count` `counter` counters on a creature you control" (Breena): chosen as it
   * resolves, not targeted; nothing happens if you control no creature.
   */
  | {
      op: 'putCountersOnCreatureOfChoice';
      counter: string;
      count: number | Value;
      /** "A commander creature you control" (Astarion's Thirst). */
      filter?: Selector;
      /** "On a creature" (Zimone's Hypothesis): whoever controls it. */
      anyPlayers?: true;
    }
  /**
   * "Creatures you control gain protection from each color until end of turn" (Akroma's Will).
   * Separate from `grantKeywordEachUntilEot` because protection carries an ARGUMENT: it is not a
   * `KeywordAbility` name, and layer 6 applies it through `addProtection`, not `addKeyword`.
   */
  /** "Target creature gains protection from artifacts until end of turn" (Tower of the Magistrate). */
  | { op: 'grantProtectionUntilEot'; target: EffectRef; qualities: ProtectionQuality[] }
  /**
   * `chosenColor`: "Choose a color. White creatures you control gain protection from the chosen
   * color until end of turn" (Brave the Elements), a color chosen as this resolves.
   */
  | {
      op: 'grantProtectionEachUntilEot';
      selector: Selector;
      colors: Color[];
      /** "From each of that creature's colors" (Éowyn, Fearless Knight). */
      colorsOf?: EffectRef;
      chosenColor?: true;
    }
  /**
   * `or` lists what else may be chosen: "from colorless or from the color of your choice" (Giver of
   * Runes). `choose: 'cardType'` is "from the card type of your choice" (Pippin) instead.
   */
  | {
      op: 'grantChosenColorProtectionUntilEot';
      target: EffectRef;
      or?: ProtectionQuality[];
      choose?: 'cardType';
    }
  | { op: 'returnSpellToOwnerHand'; target: EffectRef }
  /** "Change the target of target spell or ability with a single target" (CR 115.7a). */
  | { op: 'changeSingleTarget'; target: EffectRef }
  /** "Change a target of target spell or ability to this creature" (Spellskite, CR 115.7b). */
  | { op: 'changeTargetToSource'; target: EffectRef }
  /** "Gain control of that spell and you may choose new targets for it" (Invert Polarity). */
  | { op: 'gainControlOfSpell'; target: EffectRef; newTargets?: true }
  /** "Counter up to one target spell unless its controller pays …" (Repulsive Mutation). */
  | { op: 'taxEachChosenSpell'; targetSlot: number; amount: Value }
  /** "Draw cards …, then discard a card for each card drawn this way" (Ancient Excavation). */
  | { op: 'drawThenDiscardDrawn'; count: Value }
  /** "Draw X cards. For each card drawn this way, …" (Read the Runes): `then` that many times. */
  | { op: 'drawThenEach'; count: Value; then: Effect[] }
  /** "Move any number of +1/+1 counters from target creature onto another" (Bioshift). */
  | { op: 'moveAnyNumberOfCounters'; from: EffectRef; to: EffectRef; counter: string }
  /**
   * "Exile target nonland permanent. For as long as that card remains exiled, its owner may play
   * it" (Soul Partition, where a spell an opponent casts this way costs `opponentsPayMore` more),
   * or "may cast it without paying its mana cost" (Release to the Wind).
   */
  | { op: 'exileForOwnerToPlay'; target: EffectRef; free?: true; opponentsPayMore?: number }
  /**
   * "At the beginning of the next end step, return each of them …. Each of them enters with an
   * additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if
   * it's a planeswalker" (Semester's End).
   */
  | { op: 'exileEachChosenReturnStronger'; targetSlot: number }
  /**
   * "At the beginning of your next first main phase, add X mana in any combination of colors"
   * (Plasm Capture); "of your next main phase, you may add an amount of {C}" (Scattering Stroke).
   */
  | {
      op: 'addManaAtNextMain';
      amount: Value;
      colors: 'any' | 'colorless';
      firstMain?: true;
      optional?: true;
    }
  /** "You may have any number of them phase out" (Change of Plans). */
  | { op: 'phaseOutAnyOfChosen'; targetSlot: number }
  /** Damage to each chosen creature, then `then` for each one dealt damage (Shellshock). */
  | { op: 'damageEachChosenThen'; targetSlot: number; amount: Value; then: Effect[] }
  /**
   * "Search your library for three creature cards and reveal them. If you reveal three cards with
   * different names, choose one of them at random and put that card into your hand. Shuffle the
   * rest into your library" (Signal the Clans).
   */
  | { op: 'searchDifferentNamesAtRandom'; filter: Selector; count: number }
  /**
   * "Destroy target permanent an opponent controls. Its controller reveals cards from the top of
   * their library until they reveal a permanent card that shares a card type with that permanent"
   * (Wild Magic Surge), or "exile any number of target creatures …. For each creature exiled this
   * way, …" (Chaos Mutation): the card found enters, the rest go to the bottom at random.
   */
  | {
      op: 'swapForRevealed';
      target?: EffectRef;
      targetSlot?: number;
      how: 'destroy' | 'exile';
      find: Selector;
      sharesCardType?: true;
    }
  /**
   * "Exile all creatures you control. At the beginning of the next end step, reveal cards from the
   * top of your library until you reveal that many creature cards, …" (Synthetic Destiny).
   */
  | { op: 'exileEachRevealLater'; selector: Selector; find: Selector }
  /**
   * "The next time you would lose the game this turn, instead draw seven cards and your life total
   * becomes 1" (Stunning Reversal).
   */
  | { op: 'replaceNextGameLoss'; draw: number; becomesLife: number }
  /**
   * "Roll two six-sided dice. Return any number of cards with total mana value X or less from your
   * graveyard to your hand, where X is the total of those results" (Pair o' Dice Lost).
   */
  | { op: 'rollToReturnCards'; dice: number; sides: number }
  /** "Turn it face up if it's face down" (Showstopping Surprise). */
  | { op: 'turnTargetFaceUp'; target: EffectRef }
  /**
   * "Return that card and the sacrificed card to the battlefield under your control at the
   * beginning of your next upkeep" (Rescue from the Underworld).
   */
  | { op: 'returnWithCostCardAtUpkeep'; target: EffectRef }
  /**
   * "Return target creature to its owner's hand. Gain control of all Auras and Equipment that were
   * attached to it, and attach them to another creature" (Fumble).
   */
  | { op: 'bounceKeepingAttachments'; target: EffectRef }
  /**
   * Two face-down piles of `count` cards from your library, one turned face up; an opponent
   * chooses the pile for your hand (Hostile Negotiations).
   */
  | { op: 'twoFaceDownPiles'; count: number }
  /** "Each player secretly votes for a creature you don't control" (Trap the Trespassers). */
  | { op: 'secretVoteToStun'; selector: Selector }
  /** "For each Aura and Equipment you control, you may attach it to …" (Inventory Management). */
  | { op: 'mayAttachEach'; selector: Selector; hosts: Selector }
  /**
   * "You may cast up to two instant and/or sorcery spells with total mana value 6 or less from
   * your graveyard and/or hand without paying their mana costs", exiled if they would be put into
   * your graveyard (Invoke Calamity).
   */
  | { op: 'castSeveralFree'; most: number; totalManaValue: number; filter: Selector }
  /** "For each permanent exiled this way, its controller cloaks …" (Unexplained Absence). */
  | { op: 'exileEachChosenCloakTops'; targetSlot: number }
  /** The target and the top cards, shuffled and cloaked tapped (Become Anonymous). */
  | { op: 'cloakTargetAmongTops'; target: EffectRef; count: number }
  /** "They shuffle another creature they own into their library" (This Is How It Ends). */
  | { op: 'eventPlayerShufflesOwnCreature' }
  /** "Prevent all damage that would be dealt to those permanents this turn" (Mutational Advantage). */
  | { op: 'shieldEachThisTurn'; selector: Selector }
  /** "Creatures that were blocked by that creature this combat gain trample" (Ride Down). */
  | { op: 'grantKeywordToBlockedBy'; target: EffectRef; keyword: KeywordAbility }
  /**
   * "Destroy target creature. If its controller has more than four cards in hand, they exile cards
   * from their hand equal to the difference" (Isildur's Fateful Strike).
   */
  | { op: 'destroyAndTrimHand'; target: EffectRef; keep: Value }
  /** "You may choose new targets for target spell or ability" (CR 115.7d); not a copy. */
  | { op: 'chooseNewTargets'; target: EffectRef }
  /**
   * "Whenever one or more creature cards are put into your graveyard from your library, put one of
   * them onto the battlefield" (Colossal Grave-Reaver) / "… put them onto the battlefield tapped"
   * (Hedge Shredder): the event's cards still in the graveyard, under the controller's control.
   */
  | { op: 'graveyardEventCardsToBattlefield'; pick: 'one' | 'all'; tapped?: true }
  /**
   * "That player puts the cards in their hand on the bottom of their library in any order, then
   * draws that many cards" (Teferi's Puzzle Box).
   */
  | { op: 'handToLibraryBottomThenDraw'; target: EffectRef }
  /**
   * "Target player sacrifices a creature of their choice"; `filter` replaces "creature" ("that
   * player sacrifices an artifact, creature, or land of their choice", Braids, Cabal Minion).
   */
  | {
      op: 'sacrificeTargetPlayerCreature';
      target: EffectRef;
      filter?: Selector;
      /** "If the player can't, they lose 5 life" (Cruel Reality). */
      unableLosesLife?: number;
      /** "You gain life equal to that creature's toughness" (Consuming Vapors), if one was. */
      then?: Effect[];
    }
  | { op: 'separatePermanentsIntoPilesThenSacrifice'; target: EffectRef }
  | {
      op: 'dealDamage';
      target: EffectRef; // the slot's creature or player
      amount: Value;
      source?: EffectRef;
      /**
       * "Excess damage is dealt to that creature's controller instead" (Gandalf's Sanction), or only
       * "if the creature you control has trample" (Ram Through, CR 120.4a).
       */
      excessToController?: 'always' | 'ifTrample';
      /** "If a player is dealt damage this way, they can't gain life for the rest of the game." */
      noLifeGainForRestOfGame?: true;
    }
  /**
   * "deals N damage to target opponent unless that player sacrifices a creature of their
   * choice" (Demanding Dragon, Tomb Blade) — the choice belongs to the TARGET, not the
   * controller, unlike every other "unless" effect in this file (`counterUnlessPays` etc.),
   * which is why it needs its own op rather than composing with an existing one.
   */
  | { op: 'dealDamageUnlessSacrifice'; target: EffectRef; amount: Value }
  /**
   * "…deals 1 damage to the player or planeswalker that creature is attacking" (Hellrider, Raid
   * Bombardment): the trigger object's attack as it stood when the ability triggered, so a
   * creature that left still names it (Raid Bombardment ruling). `source` defaults to the
   * ability's source; `triggerObject` makes the attacker itself deal it (Mage Slayer).
   */
  | { op: 'dealDamageToAttackedDefender'; amount: Value; source?: EffectRef }
  | {
      op: 'destroy';
      target: EffectRef;
      cantRegenerate?: boolean;
      /** "…and all other permanents with the same name as that permanent" (Maelstrom Pulse). */
      sameNameAlso?: SameNameAlso;
    }
  /** Create one "next destruction this turn" replacement shield (CR 701.19a). */
  | { op: 'regenerate'; target: EffectRef }
  /** "Regenerate each creature you control" (Wrap in Vigor): fixed as it resolves (CR 611.2c). */
  | { op: 'regenerateEach'; selector: Selector }
  | { op: 'destroyAndCreateTokenForController'; target: EffectRef; spec: TokenSpec; count: Value }
  | { op: 'exileAndGainLifeTargetController'; target: EffectRef }
  | { op: 'damageEachCreatureController'; amount: Value }
  | {
      op: 'sacrificeGreatestEachOpponent';
      selector: 'creature' | 'creatureOrPlaneswalker';
      metric: 'power' | 'manaValue';
      action: 'sacrifice' | 'exile';
      /** "Each opponent who lost life this turn" (Papalymo Totolymo). */
      lostLifeThisTurn?: true;
      /** After exile, deal each player its creature's last-known power if spell mastery holds. */
      damageIfGraveyardSpellsAtLeast?: number;
    }
  | { op: 'transferCountersFromTriggerObject'; target: EffectRef }
  | { op: 'transferCountersFromTriggerObjectToChosenCreatures'; targetSlot: number }
  | { op: 'gainClassLevel'; level: number }
  | { op: 'drawForOpponentsWithSmallHands'; maximum: number }
  /** Clever Concealment: each chosen permanent phases out until its controller's next turn. */
  | { op: 'phaseOutEachChosen'; targetSlot: number }
  /**
   * No player can cast spells this turn; with `who: 'opponents'`, only the controller's opponents
   * as the effect resolves ("Your opponents can't cast spells this turn", Silence); with
   * `player`, only that player ("Its controller can't cast spells this turn", Render Silent).
   */
  | {
      op: 'prohibitSpellsThisTurn';
      who?: 'opponents';
      player?: EffectRef;
      /** "… can't cast noncreature spells this turn" (Permission Denied). */
      noncreature?: true;
      /** "Until your next turn, …" (Hope of Ghirapur). Read only with `noncreature`. */
      untilYourNextTurn?: true;
    }
  /** `everyone`: "Players gain hexproof until end of turn" (Everybody Lives!). */
  | { op: 'controllerHexproofUntilEot'; everyone?: true }
  /**
   * "You and permanents you control gain hexproof from blue and from black until end of turn" (Veil
   * of Summer, CR 702.11d): the permanents matching `selector` as this resolves (CR 611.2c), and
   * the controller, can't be the targets of opponents' spells of those colors or abilities from
   * sources of those colors.
   */
  | { op: 'hexproofFromColorsUntilEot'; colors: Color[]; selector: Selector; you: boolean }
  /** "An opponent draws a card" (Baleful Mastery): the controller chooses which. */
  | { op: 'chosenOpponentDraws'; count: number }
  | { op: 'exileSpellAndPlot'; target: EffectRef }
  | { op: 'sacrificeNonlandOrDiscardOrLoseLife'; target: EffectRef; amount: Value }
  /**
   * "When this creature dies, ... put those counters on target creature you control" (Iron
   * Apprentice): every counter the ability's own source last had (CR 603.10a), each kind and
   * number, through counter-placement replacements.
   */
  | {
      op: 'transferCountersFromSource';
      target: EffectRef;
      /**
       * Only this kind (Modular, CR 702.43a: "a +1/+1 counter … for each +1/+1 counter on this
       * permanent"); absent, every kind moves.
       */
      counter?: string;
    }
  /**
   * "Move a +1/+1 counter from this creature onto it" (Graft, CR 702.58a): remove up to `count`
   * counters of the kind from `from` and put that many on `to` (CR 122.5), so counter-placement
   * replacements apply to the second half. If either object is gone, nothing moves.
   */
  | { op: 'moveCounters'; from: EffectRef; to: EffectRef; counter: string; count: number }
  /**
   * "Move a counter from target permanent you control onto a second target permanent" (Nesting
   * Grounds): one counter, of a kind the controller chooses among those on `first` (CR 122.5).
   */
  | { op: 'moveCounterOfAnyKind'; first: EffectRef; second: EffectRef }
  /**
   * "Move all counters from ~ onto target creature" (The Ozolith): every counter of every kind on
   * `from` is removed and that many of each kind put on `to` (CR 122.5), so counter-placement
   * replacements apply to the second half. If either object is gone, or they are the same object,
   * nothing moves.
   */
  | {
      op: 'moveAllCounters';
      from: EffectRef;
      to: EffectRef;
      /** Only counters of this kind (Black Panther, Wakandan King). */
      counter?: string;
      /** "If one or more counters are moved this way": X is how many were. */
      ifMoved?: Effect[];
    }
  /**
   * "The next time you would draw a card this turn, … instead" (Words of Waste): each resolution
   * replaces one draw (CR 614.11), and the drawing player follows `insteadOfDraw`.
   */
  | { op: 'replaceNextDraw'; insteadOfDraw: Effect[] }
  /**
   * "Put this card from your hand onto the battlefield" (Urban Retreat). `objectId` is the card as
   * it was when the ability was activated: one that left the hand since is a new object (CR 400.7).
   */
  | { op: 'putSourceFromHandOntoBattlefield'; objectId?: string }
  /**
   * "Bolster N" (CR 701.39a): as it resolves, the controller chooses a creature with the least
   * toughness among creatures they control and puts N +1/+1 counters on it. Not a target.
   */
  | { op: 'bolster'; count: number }
  /**
   * "Move any number of +1/+1 counters from this creature onto other creatures" (Forgotten
   * Ancient): the controller divides as many of the source's counters as they like among
   * permanents matching `selector`, then they all move at once — one placement per recipient, so
   * a counter-placement replacement applies once to each creature, not once per counter.
   */
  | { op: 'distributeCountersFromSource'; counter: string; selector: Selector }
  /**
   * "Distribute X +1/+1 counters among any number of creatures you control" (Blessing of Frost):
   * new counters divided on resolution among permanents its controller controls. Every permanent
   * chosen gets at least one, so choosing none is the only way to place fewer than `total`.
   */
  | {
      op: 'distributeCounters';
      counter: string;
      total: Value;
      selector: Selector;
      /** "Among … creatures and/or Vehicles target player controls" (Invoke Justice). */
      controlledBy?: EffectRef;
    }
  /** `type`: artifact cards and artifacts instead (Scrap Mastery). */
  | { op: 'livingDeath'; type?: 'Artifact' }
  /**
   * "Starting with the next opponent in turn order, each player chooses a creature you don't
   * control. Destroy the chosen creatures." (Sadistic Shell Game). Not targets.
   */
  | { op: 'eachPlayerChoosesThenDestroy'; selector: Selector }
  /**
   * "Exile all creatures. Each player creates a … token and puts a number of +1/+1 counters on it
   * equal to the total power of creatures they controlled that were exiled this way" (Oversimplify).
   */
  | { op: 'exileCreaturesForTokens'; spec: TokenSpec }
  | { op: 'exileGraveyardCreateTokens'; target: EffectRef; spec: TokenSpec }
  | { op: 'millAndCreateTokensForCreatures'; spec: TokenSpec }
  | { op: 'returnArtifactCreaturesUpToManaValue'; maxManaValue: number }
  /**
   * "target opponent loses half their life, rounded up" (Shard of the Nightbringer): the half is
   * computed from the target's life as it resolves; the loss is banked for a following "life
   * lost this way".
   */
  | { op: 'loseHalfLifeTarget'; target: EffectRef }
  /**
   * "Two target players exchange life totals" (Soul Conduit), "Exchange life totals with target
   * opponent" (Magus of the Mirror), CR 701.12c.
   */
  | { op: 'exchangeLifeTotals'; target: EffectRef }
  /**
   * "Exchange your life total with this creature's toughness" (Tree of Redemption), or a target
   * opponent's (Tree of Perdition). The player gains or loses the difference (CR 119.5) and the
   * creature's toughness is set to the player's former life total (CR 701.12, layer 7b) for as long
   * as it stays on the battlefield. Both happen or neither does (CR 701.12a).
   */
  /** `stat: 'power'`: the exchange is with its power (Evra, Halcyon Witness). */
  | { op: 'exchangeLifeWithToughness'; target?: EffectRef; stat?: 'power' }
  | { op: 'exchangeChosenLifeTotals'; targetSlot: number }
  /**
   * "Double target player's life total" (Beacon of Immortality): the player gains or loses the
   * life that makes the new total twice the current one (CR 701.10d).
   */
  | { op: 'doubleLifeTotal'; target: EffectRef }
  /**
   * "Target player's life total becomes 10" (Magister Sphinx), "each player's life total becomes
   * the number of creatures they control" (Biorhythm): each player gains or loses the difference
   * (CR 119.5). The amount is read for each player with that player as "you"; every amount is
   * read before any total changes.
   */
  | {
      op: 'setLifeTotal';
      who: 'you' | 'target' | 'each';
      target?: EffectRef;
      amount: Value | 'startingLife' | 'lowestLife';
    }
  /**
   * "Reveal cards from the top of your library until you reveal a creature card. Put that card
   * into your hand and the rest on the bottom of your library in a random order" (Spinner of
   * Souls): each player named reveals from their own library until `count` matching cards are
   * found or it runs out. With `hit: 'rest'` the matching cards go where the rest go ("then puts
   * those cards into their graveyard", Balustrade Spy).
   */
  | {
      op: 'revealUntil';
      who: 'you' | 'target' | 'each' | 'opponents';
      target?: EffectRef;
      filter: Selector;
      count: Value;
      /** Done with X as the found card's mana value (Yuna's Whistle), when one is found. */
      then?: Effect[];
      /** `suspended`: exiled with `timeCounters` time counters, gaining suspend (Sibylline Soothsayer). */
      hit: 'hand' | 'battlefield' | 'rest' | 'suspended';
      timeCounters?: number;
      tapped?: true;
      /** "tapped and attacking" (Raph & Mikey): each picks a player its controller attacks. */
      attacking?: true;
      /** "onto the battlefield under your control" (Curse of Unbinding). */
      underYourControl?: true;
      rest: 'bottomRandom' | 'bottomAnyOrder' | 'graveyard' | 'shuffle';
      /** "~ deals damage to you equal to the number of cards revealed this way" (Audacious Reshapers). */
      damageYouPerCard?: true;
      /** "A … card with lesser mana value" (Kethek): only cards below this. */
      lesserThan?: Value;
      /** "The creature gets +1/+0 for each card revealed this way" (Trepanation Blade). */
      pumpPerCard?: EffectRef;
      /**
       * "~ deals damage equal to the number of nonland cards revealed this way to any target. If the
       * revealed land card was a Mountain, … double that damage instead" (Goblin Charbelcher).
       */
      damageTarget?: EffectRef;
      damageDoubledIfHit?: Selector;
      /** "… that shares a creature type with it" (Heirloom Blade): with the event's object. */
      sharesTypeWithEventObject?: true;
    }
  /**
   * "Exile cards from the top of your library until you exile a nonland card. You may cast that card
   * without paying its mana cost." (Nico Minoru), or from `target`'s (Chaos Wand), whose other
   * cards may then go to the bottom in a random order.
   */
  | {
      op: 'exileUntilThenCastFree';
      target?: EffectRef;
      until: Selector;
      /** "A legendary nonland card with lesser mana value" (Jodah, the Unifier): below this. */
      foundBelow?: Value;
      /** "If that spell's mana value is 8 or less" (Breaching Dragonstorm): below this. */
      castBelow?: Value;
      /** "By discarding a card" (The Infamous Cruelclaw) or its mana value in {E} (Amped Raptor). */
      payInstead?: 'discard' | 'energy';
      /** "Reveal cards from the top …": they stay in the library (Treasure Keeper). */
      reveal?: true;
      /** "If you don't, put that card into your hand". */
      otherwiseHand?: true;
      restToBottom?: true;
    }
  /**
   * "Reveal the top card of your library. You may cast it without paying its mana cost if it's a
   * spell with lesser mana value. If you don't cast it, put it into your hand" (Rashmi, Powerbalance,
   * Descendants' Path, Yennett), or "look at the top card" (Planetarium of Wan Shi Tong).
   */
  | {
      op: 'castTopCard';
      see: 'reveal' | 'look';
      /** "You may reveal the top card of your library." */
      optional?: true;
      filter?: Selector;
      sharesTypeWithYourCreature?: true;
      castBelow?: Value;
      /** "If the two spells have the same mana value" (Powerbalance). */
      castEqual?: Value;
      /** "If you don't cast it, put it …". */
      putIfNotCast?: 'hand' | 'libraryBottom';
      /** "If you don't cast it, draw a card" (Yennett). */
      ifNotCast?: Effect[];
      /** "Do this only once each turn": the cast, not the look (Planetarium). */
      oncePerTurn?: true;
    }
  /**
   * "You may reveal the top card of your library. If you do, counter that spell if it has the same
   * mana value as the revealed card" (Counterbalance). Bound to the cast spell as the trigger is
   * queued.
   */
  | { op: 'counterCastSpellMatchingTop'; optional?: true }
  | { op: 'counterStackObjectMatchingTop'; stackObjectId: string; optional?: true }
  /**
   * "Exile target instant or sorcery card from a graveyard. Copy that card three times. You may cast
   * the copies without paying their mana costs" (Mnemonic Deluge, Spelltwine, Mizzix's Mastery), or
   * a card chosen as this resolves (Wondrous Crucible, Wildfire Devils). CR 707.12.
   */
  | {
      op: 'castCardCopies';
      from:
        | 'targets'
        | 'yourGraveyard'
        | 'randomFromYourGraveyard'
        /** "Choose a player at random. That player exiles …": that player picks the card. */
        | 'randomPlayersGraveyard';
      target?: EffectRef;
      secondTarget?: EffectRef;
      /** "Up to one target black card" (Kaervek). */
      targetSlot?: number;
      /** Which cards, when they aren't targets. */
      filter?: Selector;
      /** "Copy that card three times" (Mnemonic Deluge); one copy when omitted. */
      copiesEach?: number;
      /** "Cast the copies if able" (Spelltwine). */
      mandatory?: true;
      /** "You may cast the copy" (Kaervek): its mana cost is paid. */
      payingMana?: true;
      /** "If you do, …": once a copy was cast. */
      ifCast?: Effect[];
    }
  /**
   * "Exile target creature. Until the end of your next turn, you may cast that card" (Hurl Through
   * Hell), a graveyard card (Dire Fleet Daredevil), every match (Heartless Conscription), or the
   * card just discarded (Containment Construct).
   */
  | ({
      op: 'exileToPlay';
      what: 'target' | 'each' | 'discarded';
      target?: EffectRef;
      selector?: Selector;
    } & ExilePlayTerms)
  /** Florian: look at the top `count`, exile one to play this turn, and bottom the rest. */
  /** `exileAll`: every one of them is exiled first (Fireglass Mentor), and the rest stay there. */
  | { op: 'exileOneOfTopToPlay'; count: Value; exileAll?: true }
  /** "You may cast an instant or sorcery spell … from your graveyard" (Sword of Once and Future). */
  | {
      op: 'castOneFree';
      from: 'yourGraveyard' | 'anyGraveyard' | 'eventPlayersHand' | 'yourHand';
      filter?: Selector;
      castBelow?: Value;
      exileInstead?: true;
    }
  /** "You may cast up to one target … card from that player's graveyard" (Diluvian Primordial). */
  | { op: 'castChosenFree'; targetSlot: number; exileInstead?: true }
  /** Mission Briefing: choose a card in your graveyard; you may cast it this turn, then exile it. */
  | { op: 'chooseGraveyardCast'; filter: Selector }
  /**
   * Goblin Welder: the player who controls `first` sacrifices it and returns the card `second` from
   * their graveyard to the battlefield at the same time. Nothing happens unless both are still legal.
   */
  | { op: 'sacrificeAndReturnTogether'; first: EffectRef; second: EffectRef }
  /** "You may cast that card this turn" about a card in your graveyard (Emry), for its costs. */
  | { op: 'grantCastFromGraveyardThisTurn'; target: EffectRef }
  /**
   * "Any number of target players each lose 2 life and sacrifice a creature of their choice"
   * (Priest of Forgotten Gods): choices in APNAP order, then the sacrifices together (CR 101.4).
   */
  | { op: 'chosenPlayersLoseLifeAndSacrifice'; targetSlot: number; life: Value; filter: Selector }
  | { op: 'tombBladeHit'; target: EffectRef }
  | {
      op: 'millTargetPlayer';
      target: EffectRef;
      /** What follows, with X the matching cards put into a graveyard this way. */
      milledX?: { filter: Selector; then: Effect[] };
      count: number | Value;
      /** "If two cards that share a color were milled this way, repeat this process" (Grindstone). */
      repeatIfShareColor?: true;
      /** "If two **nonland** cards that share a color …" (Sphinx's Tutelage). */
      sharedColorNonland?: true;
    }
  /**
   * "Target player mills half their library, rounded down" (Traumatize) / "…rounded up" (Fleet
   * Swallower): the count is that player's library size as the effect resolves.
   */
  | { op: 'millHalfLibraryTargetPlayer'; target: EffectRef; round: 'up' | 'down' }
  | { op: 'dealDamageNonbasicLands'; target: EffectRef }
  | {
      op: 'sacrificeOneEachOpponent';
      filter: 'creature' | 'nonland' | Selector;
      /** "… for each creature sacrificed this way" (Syphon Flesh): X is how many there were. */
      thenX?: Effect[];
    }
  | {
      op: 'sacrificeEachPlayer';
      /** `you`: "sacrifice two lands" (Lotus Field). `opponents`: Capital Punishment. */
      scope?: 'you' | 'opponents';
      count: Value | number;
      filter: 'creature' | 'any' | Selector;
      /**
       * "If you sacrificed a creature this way, you may return another permanent card from your
       * graveyard to the battlefield" (Rise of the Witch-king).
       */
      youMayReturn?: { zone: 'hand' | 'battlefield'; filter: Selector };
      /** "Each player who can't discards a card" (Plaguecrafter), once every sacrifice is made. */
      unableDiscard?: true;
    }
  /**
   * Annihilator N (CR 702.86a): "defending player sacrifices N permanents" of their choice — the
   * attack trigger's event player, all at once.
   */
  /** Smokestack: "that player sacrifices a permanent … for each soot counter". */
  | { op: 'eventPlayerSacrificesPermanents'; count: Value | number }
  /** "That player sacrifices a creature of their choice. If the player can't, …" (Wasitora). */
  | { op: 'eventPlayerSacrificesCreatureOrElse'; otherwise: Effect[] }
  /** "Sacrifice this enchantment. If you do, …" (Standstill): only when it was sacrificed. */
  | { op: 'sacrificeSourceThen'; then: Effect[] }
  /** "… to that player or a planeswalker that player controls", the controller's choice (CR 608.2d). */
  | { op: 'damageEventPlayerOrPlaneswalker'; amount: Value }
  /** "Deals damage to each of those creatures" about the attackers declared (Lightmine Field). */
  | { op: 'damageAttackGroup'; amount: Value }
  /**
   * "Each player searches their library for a basic land card, puts it onto the battlefield, then
   * shuffles" (Field of Ruin), "Target player searches …" (Fertilid): each searcher, in APNAP
   * order, may find one card matching `filter` (a stated quality, so failing to find is allowed,
   * CR 701.19b); every found card then moves at once, and each searcher shuffles.
   */
  | {
      op: 'playersSearchLibrary';
      /** `'removedControllers'`: those of the permanents an earlier effect targeted to remove. */
      players: 'each' | 'eachOpponent' | 'removedControllers' | EffectRef;
      filter: Selector;
      destination: SearchDestination;
      /** "May search": a player who declines neither searches nor shuffles. */
      optional?: true;
      /** "Up to two basic land cards" (Veteran Explorer); one when absent. A `Value` for "that
       * many" (Settle the Wreckage). */
      count?: number | Value;
      /** "… onto the battlefield tapped with a stun counter on it" (Magmatic Hellkite). */
      withCounter?: string;
    }
  /**
   * "Each player chooses an artifact, a creature, an enchantment, and a planeswalker from among
   * the nonland permanents they control, then sacrifices the rest" (Cataclysmic Gearhulk). Each
   * player (or the event player) fills each `keep` slot with a different permanent from `pool`
   * in APNAP order, then every unchosen `pool` permanent is sacrificed at once (CR 101.4).
   * `upTo`: the player may stop choosing early ("up to two creatures").
   */
  | {
      op: 'keepChosenSacrificeRest';
      players: 'each' | 'opponents' | 'eventPlayer';
      pool: Selector;
      keep: Selector[];
      /** "You choose the permanents for each player instead" (Mythos of Snapdax). */
      youChoose?: true;
      upTo?: boolean;
    }
  /** The delayed half: that exact object, if it is still on the battlefield, is sacrificed. */
  | { op: 'sacrificeRememberedPermanent'; objectId: string }
  | {
      op: 'putCounterByPermanentType';
      target: EffectRef;
      creatureCounter: string;
      planeswalkerCounter: string;
      count: Value | number;
    }
  /** Reveal both players' top cards, lose the other's mana value, then put each into hand. */
  | { op: 'mutualRevealTopLoseManaValue'; target: EffectRef }
  /** CR 701.57: exile to a bounded hit, cast it or put it into hand, randomly bottom the rest. */
  /** `treasuresForDifference`: tapped Treasures if the card's mana value is less (Hit the Mother Lode). */
  | { op: 'discover'; count: Value; treasuresForDifference?: true }
  /** `opponentsOnly`: "each opponent exiles cards …" (Fevered Suspicion). */
  | { op: 'exileEachUntilNonlandCast'; opponentsOnly?: true }
  /** CR 701.44: the permanent's current (or last) controller performs the exploration. */
  /** `times`: "it explores X times" (Jadelight Spelunker), one after another. */
  | { op: 'explore'; target: EffectRef; times?: Value }
  /**
   * "Incubate N" (CR 701.53a): create an Incubator token that enters with N +1/+1 counters on it. It
   * is a transforming double-faced token (CR 111.10i): "{2}: Transform this token" turns it into a
   * 0/0 colorless Phyrexian artifact creature.
   */
  /** `player`: "its controller incubates X" (Excise the Imperfect) instead of you. */
  | { op: 'incubate'; count: Value; player?: EffectRef }
  /**
   * Exile the top card of a library. `player: 'each'` exiles the top card of each player's library;
   * with `castFree`, "then you may cast any number of spells from among those cards without paying
   * their mana costs" (Etali, Primal Storm), chosen one at a time.
   */
  | {
      op: 'exileLibraryTop';
      player: 'you' | 'eventPlayer' | 'each';
      /** "Exile all cards from your library" (Leveler): with `you`, nothing cast. */
      all?: true;
      castFree?: true;
      grantCastUntilEot?: true;
      spendAsAnyColor?: true;
    }
  | { op: 'partitionLibrary'; count: number; mode: 'handBottomExile' | 'permanentsAndHand' }
  | { op: 'trickery'; target: EffectRef }
  | { op: 'exileAndCastNextUpkeep'; target: EffectRef }
  | { op: 'castRememberedExile'; objectId: ObjectId; exileSpell: true }
  | { op: 'capstoneParadigm'; minimumManaValue: number }
  | {
      op: 'castParadigmCopy';
      template: {
        definition: import('./definition').CardDefinition;
        oracleText: string;
        manaCost: ManaCostString | null;
      };
    }
  /**
   * "Goad each creature that player controls" (Marisi, Breaker of the Coil): every creature the
   * selector matches as the effect resolves is goaded by this effect's controller (CR 701.15).
   */
  | {
      op: 'goadEach';
      selector: Selector;
      /** "each creature target player controls" (Geode Rager): only that player's. */
      controlledBy?: number;
    }
  /** `exceptSource`: "that other creatures would deal" (Haze Frog). */
  | { op: 'preventCombatDamageAll'; exceptSource?: true }
  /**
   * "Prevent all damage that would be dealt to you this turn" (Selfless Squire): a shield that
   * lasts until the turn's cleanup step. It applies to damage that would be dealt after it is
   * created, combat or not, from any source.
   */
  | {
      op: 'createDamageShield';
      /** Whose damage the shield prevents. Omitted for a shield on the creature `target` names. */
      player?: 'you';
      /**
       * "Prevent all combat damage that would be dealt to and dealt by that creature this turn"
       * (Delirium): the shield is on this one permanent, by object, not on a player.
       */
      target?: EffectRef;
      /** Object shield: the damage it prevents is damage dealt to the permanent. */
      dealtTo?: true;
      /** Object shield: the damage it prevents is damage dealt by the permanent. */
      dealtBy?: true;
      /** Only combat damage is prevented. */
      combatOnly?: true;
      /**
       * "A source of your choice" (Deflecting Palm, CR 609.7a): as it resolves its controller
       * chooses any permanent on the battlefield or spell on the stack, and only damage from that
       * object is prevented.
       */
      chosenSource?: true;
      /** "The next time ... would deal damage": the shield ends when it first prevents damage. */
      oneShot?: true;
      /** "Prevent the next N damage that would be dealt to target …" (Eiganjo Castle). */
      next?: Value;
      /** "Prevent half that damage, rounded down" (Dark Sphere). */
      half?: true;
      /** "A black or red source of your choice" (Penance), checked again as the damage would be dealt. */
      sourceColors?: Color[];
      /** "... deals that much damage to that source's controller": dealt as the damage is prevented. */
      reflect?: 'toSourceController' | 'toSourceCreatureElseController';
      /** "... dealt to you and planeswalkers you control": the shield covers those too. */
      andPlaneswalkersYouControl?: true;
      /** "You gain life equal to the damage prevented this way." */
      gainsLife?: true;
      /**
       * "When(ever) damage is prevented this way, …": a trigger that reads the prevented amount as
       * the damage dealt, the source's controller as the event player and, when the source is a
       * creature, that creature as the trigger object. `onlyFromCreatures`: "damage from a creature".
       */
      thenTrigger?: Ability;
      onlyFromCreatures?: true;
      /** "... by sources you don't control", checked as the damage would be dealt. */
      sources?: 'youDontControl';
      /** "... to you and creatures you control" (Safe Passage): also these permanents. */
      recipients?: Selector;
      /** "Prevent all damage that would be dealt by creatures" (Ethereal Haze): to anything. */
      anyRecipient?: true;
      /** "... by creatures [your opponents control]": only from matching sources. */
      sourceFilter?: Selector;
      /** "… by creatures other than target creature" (Terrifying Presence): never from this one. */
      exceptSource?: EffectRef;
    }
  /** "Copy target … spell" (CR 707.10); `newTargets`: "you may choose new targets for the copy". */
  | {
      op: 'copyTargetSpell';
      target: number;
      newTargets?: true;
      /** "Except it isn't legendary if the spell is legendary" (Double Major). */
      exceptNonLegendary?: true;
      /** "Except that the copy is red" (Fork). */
      setColors?: Color[];
    }
  /**
   * Replicate's cast trigger (CR 702.56a): copy the spell `count` times, each copy's controller
   * choosing to keep or change its targets (CR 707.10c). `spell` is the cast spell as it was put
   * on the stack — the last known information the copies use if it has left (CR 707.10).
   */
  /**
   * "Copy that spell" / "you may copy it" in a cast trigger (Cosmic Crucible, Galvanic
   * Iteration), with "you may choose new targets for the copy" (CR 707.10c). Bound to the cast
   * spell when the trigger is put on the stack: it becomes a one-copy `replicateCopies`, which
   * copies the spell's last known information if it has left the stack (CR 707.10).
   */
  /** `keepTargets`: "copy that spell" with no "you may choose new targets" (CR 707.10c). */
  | {
      op: 'copyCastSpell';
      optional?: true;
      oncePerTurn?: true;
      keepTargets?: true;
      /** "Copy that spell X times" (Storm King's Thunder): fixed as `nextCastThisTurn` resolves. */
      times?: Value;
      /**
       * "Copy it for each other instant and sorcery spell you've cast before it this turn"
       * (Thousand-Year Storm): counted as the ability triggers.
       */
      perEarlierInstantOrSorcery?: true;
      /** Storm (CR 702.40a): for each spell cast before it this turn, by anyone. */
      perEarlierSpell?: true;
      /**
       * "If it's a permanent spell, the copy gains haste and 'At the beginning of the end step,
       * sacrifice this permanent'" (Nalfeshnee), or "of your end step" (Mizzix).
       */
      fleeting?: 'endStep' | 'yourEndStep';
      /** Who copies it: its caster (Bonus Round), or each other player (Hive Mind). */
      by?: 'caster' | 'otherPlayers';
      /**
       * "For each other creature you control that the spell could target" (Zada, CR 707.10d): one
       * copy per matching permanent it did not target, aimed at that permanent. "You" is whoever
       * copies it.
       */
      forEachOther?: Selector;
      /** "The copy targets ~" / "that token" (Ivy, Frontline Heroism, CR 707.10e). */
      copyTargets?: 'source' | 'createdToken';
      /** "Except the copy isn't legendary" (The Sixth Doctor). */
      exceptNonLegendary?: true;
      copyAlso?: CopyAdditions;
      /**
       * "Copy it for each time you've cast your commander from the command zone this game"
       * (Thunderclap Drake): counted as the ability resolves.
       */
      perCommanderCast?: true;
    }
  /**
   * "When you next cast a [filter] spell this turn, [ability]" (Galvanic Iteration): a delayed
   * cast trigger that fires once, for its controller's next matching cast, and lapses at cleanup.
   */
  | {
      op: 'nextCastThisTurn';
      filter: Selector;
      ability: Ability;
      /** "… or activate a loyalty ability" (Repeated Reverberation): whichever comes first. */
      orLoyaltyAbility?: true;
    }
  /**
   * "Copy that ability" in an activation trigger (Verrak, Rowan Kenrith's emblem), with "you may
   * choose new targets for the copy" (CR 707.10c). Bound to the activated ability when the
   * trigger is put on the stack: it becomes a `copyStackAbility` of that ability's last known
   * information. `mayPayLifeAgain`: "you may pay that much life again. If you do, copy it."
   */
  | {
      op: 'copyActivatedAbility';
      mayPayLifeAgain?: true;
      /** "Copy that ability twice" (Repeated Reverberation); once by default. */
      copies?: number;
    }
  /**
   * A bound `copyActivatedAbility`: copy `stackAbility`, even if it has left the stack (CR
   * 707.10), with new targets chosen by the copy's controller. `lifeCost` is paid first, and
   * nothing is copied unless the controller chooses to and can pay it.
   */
  | {
      op: 'copyStackAbility';
      stackAbility: StackAbilitySnapshot;
      lifeCost?: number;
      copies?: number;
    }
  /**
   * "Copy target triggered ability you control twice. You may choose new targets for the
   * copies." (Mister Fantastic, CR 707.10).
   */
  | { op: 'copyTargetAbility'; target: EffectRef; count: Value | number; newTargets?: true }
  /**
   * "Create a token that's a copy of one of them" (Twilight Diviner): the controller chooses one
   * permanent of the aggregate group that fired this trigger. One that has left the battlefield
   * is copied from its last known information (CR 707.2, 608.2h).
   */
  | { op: 'createTokenCopyOfEventGroupMember'; count: Value }
  /**
   * "Create two tokens that are copies of the sacrificed creature" (Cleaver Skaab), "… of the
   * exiled card" (Osgir): of the one object this ability's cost took, as it last was (CR 608.2h).
   */
  | ({ op: 'createTokenCopyOfCostObject'; count: Value } & TokenCopyFields)
  /**
   * "Exile a creature card from your graveyard. If you do, create a token that's a copy of that
   * card, except …" (God-Pharaoh's Gift), "exile up to one target …" (Ardyn), or a copy of the card
   * whose discard fired this trigger (Hashaton). The copy has the card's own copiable values (CR
   * 707.2), and `then` can speak of the token ("it gains haste until end of turn").
   */
  | {
      op: 'copyCardToken';
      from: 'hand' | 'graveyard' | 'target' | 'discarded';
      /** With `hand` and `graveyard`: which cards of yours may be exiled. */
      selector?: Selector;
      optional?: true;
      /** With `target`: the graveyard card, or the slot of "up to one". */
      target?: EffectRef;
      targetSlot?: number;
      copy: TokenCopyFields;
      then?: Effect[];
    }
  | {
      op: 'replicateCopies';
      /** A `Value` is counted as the copies are made (Show of Confidence). */
      count: number | Value;
      /** That many for each time the controller has cast a commander from the command zone. */
      perCommanderCast?: true;
      /** Who makes the copies, when it isn't the ability's controller (Hive Mind, Bonus Round). */
      copiers?: PlayerId[];
      /** "Except the copy isn't legendary" (The Sixth Doctor). */
      exceptNonLegendary?: true;
      copyAlso?: CopyAdditions;
      fleeting?: 'endStep' | 'yourEndStep';
      /** "You may copy it": the controller decides on resolution. */
      optional?: true;
      /**
       * Demonstrate (CR 702.144a): "If you do, choose an opponent to also copy it." Read only with
       * `optional`.
       */
      opponentCopiesToo?: true;
      /** "Do this only once each turn": at most one resolution per source object per turn. */
      oncePerTurn?: true;
      /** The copies keep the original's targets: no "you may choose new targets" (CR 707.10c). */
      keepTargets?: true;
      /** One copy per matching permanent the spell did not target (CR 707.10d). */
      forEachOther?: Selector;
      /** The permanent the copy targets, instead of a choice (CR 707.10e). */
      copyTargets?: 'source' | 'createdToken';
      spell: {
        stackObjectId: string;
        oracleId: string;
        name: string;
        targets: string[];
        oracleText: string;
        manaCost: string | null;
        /** Complete cast decisions used if the original has left the stack. */
        definition?: import('./definition').CardDefinition;
        ability?: Ability;
        announcedX?: number;
        /** The opponent promised a gift as it was cast (CR 702.174); a copy keeps the promise. */
        giftRecipientId?: PlayerId;
        countTargets?: Record<number, string[]>;
        divisionAmounts?: Record<string, number>;
        optionalCostCounts?: Partial<
          Record<'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback', number>
        >;
        wasKicked?: boolean;
        kicked?: boolean;
        /** The alternative cost it was cast for, which a copy keeps (`keptCastChoices`). */
        evoked?: true;
        warped?: true;
        escaped?: true;
        dashed?: true;
        impended?: true;
        alternativeCastKind?: 'bestow';
        sneakAttack?: { defenderId: PlayerId; planeswalkerId: ObjectId | null };
        targetNames?: Record<string, string>;
        /** How it was paid for: a copy uses the objects that paid its costs (CR 707.10). */
        triggerScope?: import('./value').TriggerScope;
      };
    }
  | { op: 'copyEachTargetedSpell'; targetSlot: number; newTargets?: true }
  /**
   * "All damage that would be dealt this turn to you and [covers] is dealt to the chosen permanent
   * instead" (CR 614.9): `target`, or one of `choose` picked as the spell resolves (Gideon's
   * Sacrifice). It lasts while that object is on the battlefield.
   */
  | { op: 'redirectDamageThisTurn'; target?: EffectRef; choose?: Selector; covers: Selector }
  /**
   * "Choose a source you control and flip a coin": the next time it would deal damage this turn
   * the damage is doubled on a win and prevented on a loss (Desperate Gambit).
   */
  | { op: 'gambleNextDamage' }
  /**
   * Possibility Storm: the event player exiles the spell, then cards from the top of their library
   * until one shares a card type with it, which they may cast for free. Everything exiled with the
   * source then goes to the bottom of their library. `types` and `stackObjectId` are filled in as
   * the ability triggers.
   */
  | { op: 'exileCastThenKindred'; stackObjectId?: string; types?: string[] }
  /**
   * Eye of the Storm: the spell joins the cards exiled with the source, and the event player may
   * cast a copy of each of those that matches `filter`.
   */
  | { op: 'exileCastThenCopyLinked'; stackObjectId?: string; filter: Selector }
  /** "Target opponent exiles the top five cards … cast up to two spells …" (Doom Reigns Supreme). */
  | { op: 'exileTopsThenCastFree'; target: EffectRef; count: number; casts: number }
  /**
   * Guff Rewrites History: the chosen permanents are shuffled into their owners' libraries, and each
   * player who controlled one exiles cards until a nonland card, which they may cast for free.
   */
  | { op: 'shuffleAwayThenCast'; targetSlot: number }
  /** Chef's Kiss: control, copy, then a random target for both that isn't you or yours. */
  | { op: 'takeCopyAndScramble'; target: EffectRef }
  /** Grip of Chaos: `stackObjectId` is filled in as the ability triggers. */
  | { op: 'reselectAtRandom'; stackObjectId?: string }
  /** Apple of Eden: that player's hand, face down, yours to play this turn, then given back. */
  | { op: 'borrowHandThisTurn'; target: EffectRef }
  /** "Put that card into its owner's hand" for these exiled cards. Engine-built only. */
  | { op: 'returnExiledToHand'; objectIds: string[] }
  /**
   * Immortal Obligation: for as long as the permanent has the counter, it is goaded by you, can't
   * attack you or a permanent you control, and can't block creatures you control.
   */
  | { op: 'boundToYouWhileCounter'; target: EffectRef; counter: string }
  /** Gutter Grime: a token as large as the number of these counters on the source. */
  | { op: 'createTokenSizedByCounters'; spec: TokenSpec; counter: string }
  /**
   * "It enters with an additional +1/+1 counter on it and gains hexproof until your next turn"
   * (Jade Orb of Dragonkind): the spell this mana was spent on, filled in as it is paid.
   */
  /**
   * "Destroy target nonland permanent if it's a creature or if {G}{W} was spent to cast this spell"
   * (Mythos of Nethroi), "Prevent all combat damage … if {W} was spent" (Batwing Brume): `then`
   * happens when mana of every one of `colors` was spent, or when `target` matches `filter`.
   */
  | {
      op: 'ifColorsSpent';
      colors: string[];
      target?: EffectRef;
      filter?: Selector;
      then: Effect[];
    }
  /** "Then attach it to a creature you control", this Equipment to one chosen as it resolves. */
  | { op: 'attachSourceToOneOfYours' }
  | { op: 'blessPaidSpell'; counter: string; keyword: KeywordAbility; stackObjectId?: string }
  /** "The next time that creature would deal combat damage this turn", the same (Impulsive Maneuvers). */
  | { op: 'gambleTriggerObject'; won: boolean }
  /** "When you next attack this turn, …" (All-Out Assault): fires once and lapses at cleanup. */
  | { op: 'nextAttackThisTurn'; ability: Ability }
  /**
   * "Choose an opponent at random. Exile the top card of that player's library. Until end of turn,
   * you may play that card … When you cast a spell this way, …" (The Ruinous Powers). `whenCast`'s
   * event player is the card's owner.
   */
  | { op: 'exileRandomOpponentsTop'; whenCast: Ability }
  /**
   * "Tap all lands that player controls that could produce any type of mana that land could
   * produce" (Mana Web): the trigger object is that land.
   */
  | { op: 'tapLandsSharingMana' }
  /** War Cadence: this turn, blocking costs {amount} for each creature that blocks. */
  | { op: 'taxBlocksThisTurn'; amount: Value }
  /** Spy Network: the controller looks at that player's face-down creatures. */
  | { op: 'lookAtFaceDownCreatures'; target: EffectRef }
  /**
   * "Until end of turn, permanents your opponents control gain "When this permanent deals damage to
   * the player who cast ~, …"" (Hellish Rebuke): `ability`'s head watches only this player.
   */
  | { op: 'opposingPermanentsGainAgainstYou'; ability: Ability }
  /**
   * "Creatures you control gain flying until end of turn if a creature you control has flying. The
   * same is true for …" (Concerted Effort): every keyword of the list, each kind of landwalk and
   * protection they have included, read as this resolves.
   */
  | { op: 'creaturesShareKeywords'; keywords: KeywordAbility[]; landwalk: true; protection: true }
  /** "Each player returns up to two cards from their graveyard to their hand", in turn order. */
  | { op: 'eachPlayerReturnsFromGraveyard'; most: number }
  /**
   * "Each opponent may copy that spell … You copy that spell once plus an additional time for each
   * opponent who copied" it (Tempt with Mayhem). Everyone may choose new targets.
   */
  | { op: 'temptWithCopies'; target: EffectRef }
  /** Mages' Contest: you and the spell's controller bid life; if you win, counter it. */
  | { op: 'bidLifeToCounter'; target: EffectRef }
  /** "You choose how each player votes this turn." (CR 701.38) */
  | { op: 'chooseVotesThisTurn' }
  /**
   * Master of the Wild Hunt: tap your untapped creatures that match; each deals damage equal to its
   * power to the target, which deals its own power back, divided as its controller chooses.
   */
  | { op: 'packStrike'; selector: Selector; target: EffectRef }
  /**
   * "Exile enchanted creature and all Auras attached to it", returned at the next end step with the
   * Auras attached to it again (Flickerform).
   */
  | { op: 'flickerHostWithAuras' }
  /** Built by `flickerHostWithAuras`: the creature first, then, if it came back, its Auras. */
  | { op: 'returnHostWithAuras'; hostId: string; auraIds: string[] }
  /** "The owner of target creature puts it on their choice of the top or bottom of their library." */
  | { op: 'targetToOwnersLibraryEnd'; target: EffectRef }
  /** "Put target face-up exiled card into its owner's graveyard" (Pull from Eternity). */
  | { op: 'exiledCardToGraveyard'; target: EffectRef }
  /**
   * "~ deals 2 damage to that permanent or player" (Ghyrson Starn, Kelermorph): the one the damage
   * of a `sourceDealsDamage` trigger was dealt to.
   */
  | { op: 'dealDamageToDamaged'; amount: Value }
  /**
   * "Exchange control of target noncreature spell and target creature. Then the spell's controller
   * may choose new targets for it" (Sudden Substitution). Nothing is exchanged unless both are
   * still legal under different controllers (CR 701.12b); the new targets are offered either way.
   */
  | { op: 'exchangeSpellAndPermanent'; target: EffectRef; secondTarget: EffectRef }
  /**
   * "Exile each opponent's graveyard. When you do, …" (Espers to Magicite, CR 603.12): `then` may
   * target only the cards exiled this way.
   */
  | { op: 'exileOpponentsGraveyardsThen'; then: Ability }
  /**
   * "Roll the planar die" (Fractured Powerstone). Only a Planechase game has one (CR 901.3), and
   * games here aren't, so nothing is rolled and nothing triggers (CR 706.7).
   */
  | { op: 'rollPlanarDie' }
  /**
   * "That creature's controller may have it deal damage …" (Pandemonium), "that player may exile a
   * card from their graveyard. If the player doesn't, …" (Web of Inertia): the event player, or
   * `player`, chooses, and `then` or `otherwise` follows.
   */
  | {
      op: 'eventPlayerMay';
      player?: EffectRef;
      description: string;
      /** `then` exiles a card from their graveyard, so an empty one is a "no". */
      needsGraveyardCard?: true;
      /** Saying yes pays this much life (Nazgûl Battle-Mace, CR 119.4). */
      paysLife?: number;
      then: Effect[];
      otherwise?: Effect[];
    }
  /** "Exchange control of those permanents" (Confusion in the Ranks), if they still share a type. */
  | { op: 'exchangeSharingCardType'; target: EffectRef }
  /** "Exile each creature that crewed it this turn" (Golden Argosy). */
  | { op: 'exileCrewOfSource' }
  /** "Creatures they control can't attack you this turn" (Web of Inertia). */
  | { op: 'cantBeAttackedThisTurn' }
  /** "Target creature blocks it this turn if able" (Grappling Hook): the trigger's creature. */
  | { op: 'mustBlockTriggerObject'; target: EffectRef }
  /**
   * "Creatures you control can't be the targets of spells or abilities your opponents control this
   * turn" (Veilstone Amulet): a rule for the turn, so it covers creatures that come later too.
   */
  | { op: 'creaturesCantBeTargetedThisTurn' }
  /** "That creature can't attack or block for as long as you control ~" (Possession Engine). */
  | { op: 'holdBackWhileYouControlSource'; target: EffectRef }
  /** "Any number of target players each draw …" (Curse of Surveillance). */
  | { op: 'chosenPlayersDraw'; targetSlot: number; count: Value }
  /** "Exiles that many cards from the top of their library. They may play those cards until the end
   * of their next turn" (Expedited Inheritance). */
  | { op: 'playerExilesTopToPlay'; player: EffectRef; count: Value }
  /** "Sacrifice that permanent" (Grafted Wargear), if its controller is this ability's. */
  | { op: 'sacrificeIfYours' }
  /** "Until your next turn, you can't be attacked except by [creatures]" (Island Sanctuary). */
  | { op: 'attackedOnlyByUntilYourTurn'; attackers: Selector }
  /** "Each commander creature you control deals damage equal to its power to that creature." */
  | { op: 'eachDealsPowerTo'; selector: Selector; target: EffectRef }
  | { op: 'drawTargetAndController'; target: EffectRef }
  | { op: 'humbleDefector'; target: EffectRef }
  | { op: 'drawTargetAndControllerN'; target: EffectRef; count: number }
  /** Each chosen player searches, shuffles, then puts the found card on top without a zone change. */
  | { op: 'schemingSymmetry'; targetSlot: number }
  | { op: 'destroyAndCreateTokensEqualToManaValue'; target: EffectRef; spec: TokenSpec }
  /** `warp`: exiled by its warp ability, so its owner may cast it on a later turn (CR 702.185a). */
  | {
      op: 'exile';
      target: EffectRef;
      warp?: true;
      /** "And all tokens that player controls with the same name" (Legions to Ashes). */
      sameNameTokens?: true;
    }
  | { op: 'exileCard'; target: EffectRef }
  /**
   * "Exile target creature and put N time counters on it. If it doesn't have suspend, it gains
   * suspend." (Suspend, Doom's Time Platform): a permanent or a graveyard card, exiled with N time
   * counters and suspend (CR 702.62).
   */
  | { op: 'exileWithTimeCounters'; target: EffectRef; count: number }
  | {
      op: 'counter';
      target: number;
      exileIfCountered?: boolean;
      /**
       * "If that spell is countered this way, put it on top of / on the bottom of / into its
       * owner's library / hand instead" (Memory Lapse, Remand); `libraryTopOrBottom` is the
       * countering spell's controller's choice (Hinder).
       */
      counteredTo?: 'libraryTop' | 'libraryBottom' | 'libraryTopOrBottom' | 'hand';
      /**
       * "If an artifact or creature spell is countered this way, put that card onto the battlefield
       * under your control instead of into its owner's graveyard" (Desertion).
       */
      ontoBattlefieldIf?: Selector;
      /**
       * Delay: "exile it with N time counters on it instead of putting it into its owner's
       * graveyard. If it doesn't have suspend, it gains suspend."
       */
      exileWithTimeCounters?: number;
      addManaAtNextMainPhase?: boolean;
      /**
       * "If a permanent's ability is countered this way, activated abilities of that permanent
       * can't be activated this turn" (Trickbind).
       */
      silencesPermanent?: true;
      /**
       * "If [condition], add an amount of {C} equal to the amount of mana spent to cast that
       * spell at the beginning of your next main phase" (Mana Sculpt). Checked once as this
       * resolves; the delayed trigger is created whether or not the spell could be countered.
       */
      manaSpentAtNextMainPhase?: { condition: Condition };
    }
  /** Counter a spell, then create tokens for that spell's controller (Offer/Swan Song). */
  | { op: 'counterAndCreateTokenForController'; target: number; spec: TokenSpec; count: Value } // target spell — always a real target
  | { op: 'sacrifice'; target: EffectRef }
  /** Sacrifice one matching controlled permanent, then perform linked effects only if it happened. */
  | {
      op: 'sacrificeOneThen';
      selector: Selector;
      then: Effect[];
      /** "… unless you sacrifice a land" (Custody Battle): the controller may decline. */
      optional?: true;
      /** What happens when nothing was sacrificed. */
      otherwise?: Effect[];
      /** "One of them": of the permanents of the event (Descendants' Fury). */
      ofEvent?: true;
      /** "… that shares a creature type with the sacrificed creature": narrows `then`'s reveal. */
      revealsKin?: true;
    }
  /**
   * "It and other creatures you control that share a creature type with it each get +2/+0 and gain
   * undying until end of turn" (Haunted One). The source's types are its last known ones if it
   * has left, and the creatures are fixed as this resolves (CR 611.2c).
   */
  | {
      op: 'pumpSharingCreatureTypeUntilEot';
      power: number;
      toughness: number;
      ability: Ability;
    }
  /**
   * "[You may] discard a card. If you do, …" (Pia, Aether Ascetic): the controller discards one
   * card of their choice, and `then` happens only if a card was discarded (CR 608.2c).
   * `optional`: the op offers its own decline ("you may" left in the body).
   */
  /**
   * `count` (default one): "discard two cards. If you do, …" needs that many cards to discard;
   * with fewer the instruction can't be followed, so nothing is discarded and `then` is skipped.
   */
  | {
      op: 'discardOneThen';
      then: Effect[];
      /** "If the player doesn't discard a card this way, …" (Chains of Mephistopheles). */
      otherwise?: Effect[];
      optional?: true;
      count?: number;
    }
  /**
   * "[You may] <do one thing>. If you do, …", where `then` runs only if it was actually done:
   * return one permanent you control matching `selector` to its owner's hand (Temur Sabertooth),
   * tap the source (The Fire Nation Drill), exile one card matching `selector` from your
   * graveyard (Masked Vandal), or remove `count` `counter` counters from the source (Atraxa's
   * Skitterfang). `optional` asks as it resolves; a trigger's own "you may" asks before it.
   */
  | {
      op: 'doThen';
      /** With `returnToHand`: another permanent sharing a permanent type with the event's object. */
      sharesTypeWithEventObject?: true;
      /** "Otherwise, …" (Mistbreath Elder): when it wasn't done. */
      otherwise?: Effect[];
      action: 'returnToHand' | 'tapSource' | 'exileFromGraveyard' | 'removeCounters';
      selector?: Selector;
      counter?: string;
      count?: number;
      optional?: true;
      then: Effect[];
    }
  /**
   * "You may pay {X}. If you do, …" (Decree of Justice, Wildborn Preserver): X is chosen as the
   * ability resolves, up to `max` when given (Well of Lost Dreams), and `then` reads it as the
   * announced X. Declining does nothing; paying {0} for X = 0 is a payment (CR 118.5).
   */
  | { op: 'mayPayXThen'; cost: ParsedManaCost; max?: Value; then: Effect[] }
  /**
   * "Target player draws X cards and loses X life, where X is …" (Eldritch Pact): X is worked out
   * once, before `then` begins, so an effect in `then` can't change it (CR 608.2h).
   */
  | { op: 'lockXThen'; x: Value; then: Effect[] }
  /**
   * "Roll two d6 and choose one result" (Valiant Endeavor): in `then`, `dieRolled` is the chosen
   * result and X is the other.
   */
  | { op: 'rollTwoChooseOne'; sides: number; then: Effect[] }
  /**
   * "Exile all other spells and counter all abilities" (Summary Dismissal), "counter all spells
   * your opponents control …" (Glen Elendra's Answer), "for each spell and ability your opponents
   * control, counter it unless its controller pays {4}" (Whirlwind Denial).
   */
  | {
      op: 'clearStack';
      whose: 'all' | 'opponents';
      exileSpells?: true;
      /** "Each spell you don't control" (Counterflux): abilities are left alone. */
      spellsOnly?: true;
      unlessPays?: ParsedManaCost;
      /** "Create a … token for each spell and ability countered this way." */
      tokenEach?: TokenSpec;
    }
  /** "Return the top creature card of your graveyard to the battlefield" (Shallow Grave). */
  | { op: 'returnTopCreatureCard'; stay: TemporaryStay }
  /** "Put two cards from your hand both on top of your library or both on the bottom" (Dream Cache). */
  | { op: 'handCardsTopOrBottom'; count: number }
  /**
   * "If it has mana value 3 or less, you may put it onto the battlefield. If you don't, put it into
   * your hand" (Cosmic Rebirth), about a target card in a graveyard.
   */
  | { op: 'battlefieldOrHand'; target: EffectRef; maxManaValue: number }
  /** "Exile the top card of each player's library. Until …, you may play those cards" (Lidless Gaze). */
  | ({ op: 'exileTopsToPlay' } & ExilePlayTerms)
  /**
   * The top `count` cards in two piles, one for your hand and the other for your graveyard (Fact or
   * Fiction, CR 700.3): `separator` makes the piles and the other player chooses. `faceDown`: the
   * cards aren't revealed, and the chooser sees only one pile (Riddles in the Dark).
   */
  | { op: 'pilesFromTop'; count: Value; separator: 'you' | 'opponent'; faceDown?: true }
  /**
   * "Search your library for up to four cards with different names and reveal them. Target opponent
   * chooses two of those cards. Put the chosen cards into your graveyard and the rest into your
   * hand." (Gifts Ungiven). Without `target` you choose the opponent. The shuffle is separate.
   */
  | {
      op: 'opponentSplitsSearch';
      filter: Selector;
      max: number;
      /** "for three cards" (Intuition): all of them must be found (CR 701.23d). */
      exact?: true;
      different?: 'names' | 'powers';
      target?: EffectRef;
      /** How many of the found cards the opponent chooses. */
      opponentChooses: number;
      chosen: SplitSearchPlace;
      others: SplitSearchPlace;
    }
  /**
   * "Clash with an opponent. If you win, …" (CR 701.30). `process` comes before the clash, and the
   * two repeat for as long as you win: "If you win, repeat this process" (Hoarder's Greed).
   */
  /** `lose`: what happens when you don't win (Whirlpool Whelm). */
  | { op: 'clash'; win: Effect[]; lose?: Effect[]; process?: Effect[] }
  /**
   * Parley: "each player reveals the top card of their library. For each nonland card revealed this
   * way, …" (Cutthroat Negotiator). Each list reads the number of such cards as X.
   */
  | { op: 'parley'; perLand?: Effect[]; perNonland?: Effect[] }
  /** "Discard any number of cards, then draw that many cards" (Flux: `each` player at once). */
  /** `then` (Neheb) runs with X the number discarded. */
  /** `extra`: "then draw that many cards plus one" (Into the Night). */
  | { op: 'discardAnyNumberThenDraw'; who: 'you' | 'each'; then?: Effect[]; extra?: number }
  /**
   * "Each player exiles all cards from their hand face down and draws seven cards. At the beginning
   * of the next end step, each player discards their hand and returns to their hand each card they
   * exiled this way" (Memory Jar).
   */
  | { op: 'setHandsAside'; draw: number }
  /** Its delayed half, naming the exiled objects. Engine-built only. */
  | { op: 'takeHandsBack'; objectIds: string[] }
  /**
   * "Target opponent mills a card, then repeats this process until a creature card or [atMost] cards
   * have been put into their graveyard this way …. sacrifice this artifact and put one of them onto
   * the battlefield under your control" (Helm of Obedience).
   */
  | { op: 'millForCreature'; target: number; atMost: Value }
  /** "Lock or unlock a door of target Room you control" (Keys to the House). */
  | { op: 'turnRoomDoor'; target: EffectRef }
  /**
   * "Put target … into its owner's library just beneath the top X cards of that library" (Underdark
   * Rift).
   */
  | { op: 'putBeneathLibraryTop'; target: EffectRef; above: Value }
  /**
   * "Put ~'s counters on that creature and attach an Equipment that was attached to ~ to that
   * creature" (Zack Fair): what the departed source last had.
   */
  | { op: 'passOnCountersAndEquipment'; target: EffectRef }
  /**
   * "Exile … You may return that card to the battlefield under its owner's control. If you don't, at
   * the beginning of the next end step, return that card … with a vigilance counter and a lifelink
   * counter on it" (Gilraen).
   */
  | { op: 'exileThenReturnNowOrLater'; target: EffectRef; laterCounters: string[] }
  /**
   * "Reveal a card from your hand or the top card of your library. If you reveal a creature card
   * this way, put it onto the battlefield" (Eladamri).
   */
  | { op: 'revealOneToBattlefield'; cardType: string }
  /**
   * "If you haven't cast a spell this turn, you may cast that card. If you do, you can't cast
   * additional spells this turn" (Conduit of Worlds): the target card, for its mana cost.
   */
  | { op: 'castFromGraveyardAsOnlySpell'; target: EffectRef }
  /**
   * "For as long as that creature has a shadow counter on it, it's a Wraith in addition to its other
   * types" (Minas Morgul): the effect ends for good once the counter is gone (CR 611.2b).
   */
  | { op: 'addSubtypeWhileCounter'; target: EffectRef; counter: string; subtype: string }
  /**
   * "That player puts this card from its owner's graveyard onto the battlefield under their control
   * at the beginning of the next end step" (Endless Whispers).
   */
  | { op: 'giveDepartedSourceAtNextEndStep'; target: EffectRef }
  /**
   * "Put four time counters on the exiled card. If it doesn't have suspend, it gains suspend"
   * (Jhoira of the Ghitu): the card its cost exiled, while it's still that object.
   */
  | { op: 'suspendCostObject'; timeCounters: number }
  /**
   * "Reveal any number of artifact cards in your hand", then `then` with X as how many
   * (Metalworker).
   */
  | { op: 'revealAnyNumberFromHandThen'; filter: Selector; then: Effect[] }
  /** "Sacrifice any number of lands. Search … for up to that many …" (Scapeshift): X in `then`. */
  | { op: 'sacrificeAnyNumberThen'; selector: Selector; then: Effect[] }
  /**
   * "Each player may discard their hand and draw five cards. Then Snort deals 5 damage to each
   * opponent who discarded their hand this way." An empty hand can be discarded too.
   */
  | { op: 'eachPlayerMayDiscardHandThenDraw'; count: number; damageToOpponents?: number }
  /** "Put one of those cards into your hand, one on top …, and one on the bottom" (Telling Time). */
  | { op: 'splitTopCards'; places: ('hand' | 'graveyard' | 'libraryTop' | 'libraryBottom')[] }
  /** "Lands you control don't untap during your next untap step" (Bontu's Last Reckoning). */
  | { op: 'skipNextUntapEach'; selector: Selector }
  /** "You may mill two cards" (Another Chance), asked as the spell resolves. */
  | { op: 'mayMill'; count: number }
  /**
   * A tempting offer: "Each opponent may [offer]. For each opponent who does, [reward]." (Tempt
   * with Vengeance, Tempting Contract). Opponents answer in turn order (CR 101.4), those who
   * accepted follow `offer` as its "you", then the controller follows `reward` once with its
   * count multiplied by how many did.
   */
  | { op: 'opponentsMay'; offer: Effect[]; description: string; reward: Effect[] }
  /**
   * "[Player] loses 3 life unless they sacrifice a nonland permanent of their choice or discard a
   * card" (Perforating Artist), "draw a card unless target opponent sacrifices a creature of their
   * choice or pays 3 life" (Indulgent Tormentor). Each player picks one of `ways` or accepts
   * what follows: `loses` life themselves, and `otherwise` for the ability's controller.
   */
  | {
      op: 'playersMayAvoid';
      /** The player asked; each opponent, in turn order, when absent. */
      target?: EffectRef;
      /** "Each player loses 2 life unless they …" (Tomb of Annihilation), the controller included. */
      everyone?: true;
      ways: AvoidWay[];
      loses?: Value;
      /** "~ deals 3 damage to each opponent who didn't" (Zoyowa Lava-Tongue). */
      damagesRest?: Value;
      otherwise?: Effect[];
    }
  /**
   * "Any player may pay 5 life. If a player does, …" (Dash Hopes), "any opponent may have it deal 4
   * damage to them …" (Vexing Devil): each is asked in turn order, and `then` runs once.
   */
  | {
      op: 'playersMayPayThen';
      who: 'any' | 'opponents';
      pays: { life: number } | 'halfLife' | { damage: number };
      then: Effect[];
    }
  /** "Any player may have ~ deal 5 damage to them. If no one does, …" (Browbeat). */
  | {
      op: 'anyPlayerMayTakeDamage';
      amount: number;
      otherwise: Effect[];
      /** Only this target's controller may (Dwarven Scorcher). */
      controllerOfTarget?: number;
    }
  /**
   * "Choose a player with the most life or tied for most life. Target creature can't be blocked by
   * creatures that player controls this turn." (The Black Gate).
   */
  | { op: 'mostLifePlayerCantBlockTarget'; target: EffectRef }
  /**
   * "Each player chooses any number of creatures they control with total power 4 or less, then
   * sacrifices all other creatures they control" (Slaughter the Strong).
   */
  | { op: 'keepTotalPowerSacrificeRest'; max: number }
  /** "Choose X cards in your hand and discard the rest" (Breakthrough). */
  | { op: 'discardDownTo'; keep: Value }
  /**
   * "… When you do, …" after an action that was just done: `then` triggers now and goes on the
   * stack as its own ability, announcing its own targets (CR 603.12). It keeps an X paid by the
   * action.
   */
  | { op: 'reflexiveTrigger'; then: Ability }
  /**
   * "Sacrifice it. When you do, …" (Brokers Hideout) — a reflexive trigger (CR 603.12). If the
   * source is sacrificed, `then` triggers and goes on the stack as its own ability, with a
   * priority window in between; if it could not be sacrificed, nothing triggers.
   */
  | { op: 'sacrificeSourceThenReflexive'; then: Ability }
  /**
   * "You may sacrifice another creature. When you do, …" (Bloodthirsty Conqueror-style reflexive
   * triggers, CR 603.12): the controller may choose one permanent they control matching
   * `selector` and sacrifice it; only an actual sacrifice fires `then`, which goes on the stack
   * as its own ability and announces its own targets then. Declining fires nothing.
   */
  | { op: 'maySacrificeThenReflexive'; selector: Selector; then: Ability }
  /**
   * "You may sacrifice one or more Treasures. When you do, up to that many …" (Swashbuckler
   * Extraordinaire), "discard a card. When you discard a card this way, …" (Talion's Messenger):
   * `then` triggers once with X as how many were given up. `required`: exactly one, if possible.
   */
  | {
      op: 'giveUpThenReflexive';
      what: 'sacrifice' | 'discard';
      selector: Selector;
      max?: number;
      required?: true;
      then: Ability;
    }
  /** "… unless target opponent has ~ deal 3 damage to them" (Pia's Revolution). */
  /** "Put a +1/+1 counter on each of those creatures" (Heroes in a Half Shell): the event's. */
  | { op: 'putCountersEventGroup'; counter: string }
  /** Sword of Hearth and Home: the exiled creature and the found land come in together. */
  | { op: 'exileThenSearchBoth'; targetSlot: number; filter: Selector }
  /** Fishing Gear: the top card of the event player's library; `otherwise` when it isn't put. */
  | { op: 'exileTopMayPut'; otherwise: Effect[] }
  /** Maddening Hex: this Aura moves to another of your opponents, at random. */
  | { op: 'attachSourceToRandomOpponent' }
  /** Reflector Mage: its owner can't cast spells with its name until your next turn. */
  | { op: 'banNameOfTargetUntilYourNextTurn'; target: EffectRef }
  /** Zara: a creature card from the attacked player's hand, attacking them until end step. */
  | { op: 'borrowAttackerFromHand' }
  /** "If the token isn't a creature, it becomes …" (Ultron): the tokens made so far. */
  | { op: 'changeCreatedTokens'; filter: Selector; changes: CharacteristicChange[] }
  /** Choose one matching permanent; it is `then`'s trigger object (Calix, Guided by Fate). */
  | { op: 'chooseThen'; selector: Selector; then: Effect[] }
  /** Gilded Drake: resolves whatever became of its target. */
  | { op: 'exchangeSourceOrSacrifice'; targetSlot: number }
  /** Nahiri's Resolve: they return together at your next upkeep. */
  | { op: 'exileAnyNumberUntilUpkeep'; selector: Selector }
  /** Froghemoth: `then` with X the exiled cards that match, `otherwise` with X the others. */
  | {
      op: 'exileChosenCardsTally';
      targetSlot: number;
      filter: Selector;
      then: Effect[];
      otherwise: Effect[];
    }
  /** The Key to the Vault: exile one of the top cards and maybe cast it, the rest bottomed. */
  | { op: 'exileOneOfTopThenMayCast'; count: Value; filter: Selector }
  /** Oblivion Sower: any matching cards in exile that the target player owns, yours to put. */
  | { op: 'exileTopThenTakeOwned'; target: EffectRef; count: number; filter: Selector }
  /** Mirror March: `then` with X the flips won before the first loss. */
  | { op: 'flipUntilLoseThen'; then: Effect[] }
  /** Gluntch: a different player for each gift, which that player carries out. */
  | { op: 'giftThreePlayers'; cases: { n: number; description: string; effects: Effect[] }[] }
  /** Birthing Ritual: X is 1 plus the mana value of the creature sacrificed. */
  | { op: 'lookThenSacrificeToPut'; count: number; filter: Selector }
  /**
   * Garnet: one counter from each of any number; `then` with X how many. `perCounter`: any number
   * from each (Galloping Lizrog).
   */
  | {
      op: 'removeFromAnyNumberThen';
      selector: Selector;
      counter: string;
      perCounter?: true;
      then: Effect[];
    }
  /** Clown Car: `then` with X the odd results, `otherwise` with X the even ones. */
  | { op: 'rollEachDie'; count: Value; sides: number; then: Effect[]; otherwise: Effect[] }
  /** Breath of Fury: `then` once the host is sacrificed and this Aura has moved. */
  | { op: 'sacrificeHostThenReattach'; then: Effect[] }
  /** Bringer of the Last Gift: older creature cards return in place of every other creature. */
  | { op: 'sacrificeOthersReturnEarlier' }
  /** Gilgamesh: one of these Equipment, if any is still here, onto a creature that matches. */
  | { op: 'attachOneOf'; objectIds: string[]; selector: Selector }
  /** Sigarda's Vanguard. */
  | { op: 'chooseDifferentPowers'; keyword: KeywordAbility }
  /** Aven Courier. */
  | { op: 'copyCounterKindOnto'; target: EffectRef }
  /** Enchanter's Bane. */
  | { op: 'damageControllerUnlessSacrificed'; target: EffectRef }
  /** Mr. Foxglove. */
  | { op: 'drawHandDifferenceElse'; otherwise: Effect[] }
  /** Mog, Moogle Warrior. */
  | { op: 'eachMayDiscardThenDraw'; ifCreature: Effect[]; ifOther: Effect[] }
  /** Wild Evocation. */
  | { op: 'eventPlayerUsesRandomCard' }
  /** Mister Negative. */
  | { op: 'exchangeLifeThenDrawLost'; target: EffectRef }
  /** Hidetsugu and Kairi. */
  | { op: 'exileTopDrainThenCast'; target: EffectRef; filter: Selector }
  /** Furious Rise. */
  | { op: 'exileTopPlayableUntilNext' }
  /** Dead Man's Chest. */
  | { op: 'exileTopsOfOwnerToCast'; count: Value }
  /** Master of Predicaments. */
  /** The Seventh Doctor: `ifNotCast` when no spell was cast this way. */
  | { op: 'guessHandManaValueThenCast'; over: number | Value; ifNotCast?: Effect[] }
  /** Gollum, Scheming Guide. */
  | { op: 'guessTopKind' }
  /** Leaf-Crowned Elder. */
  | { op: 'kinshipPlayTop' }
  /** Radagast the Brown. */
  | { op: 'lookForKinless'; count: Value }
  /** Call to the Kindred. */
  | { op: 'lookTopPutKindred'; count: number }
  /** Shadow Kin. */
  | { op: 'millEachThenCopySource'; count: number; hasThisAbility: true }
  /** Scrounging Bandar. */
  | { op: 'moveSourceCountersOnto'; target: EffectRef; counter: string }
  /** The Cyber-Controller. */
  | { op: 'opponentsMillThenTake'; count: Value; changes: CharacteristicChange[] }
  /** Starlight Spectacular. */
  | { op: 'paradePump' }
  /** Grave Sifter. */
  | { op: 'playersReturnChosenType' }
  /** Sensational Spider-Man. */
  | { op: 'removeCountersThenDraw'; counter: string; max: number }
  /** Portal Mage; every attacker without a target (Windshaper Planetar). */
  | { op: 'reselectAttacked'; target?: EffectRef }
  /** Stillness in Motion. */
  | { op: 'restockEmptyLibrary'; count: number }
  /** Aspiring Champion. */
  | { op: 'revealCreatureThenDamage'; damageIf: Selector }
  /** Atemsis, All-Seeing. */
  | { op: 'revealHandThenLose'; different: number }
  /** Rip, Spawn Hunter. */
  | { op: 'revealTopDifferentPowers'; count: Value; filter: Selector }
  /** Deceiver of Form; the source itself, with flying, without `becomers` (Vesuvan Drifter). */
  | { op: 'revealTopThenCopy'; becomers?: Selector }
  /** Aurora Awakener. */
  | { op: 'revealUntilManyMayPut'; count: Value }
  /** Argentum Masticore. */
  | { op: 'sacrificeUnlessDiscardThenDestroy' }
  /** Phyrexian Dreadnought. */
  | { op: 'sacrificeUnlessTotalPower'; atLeast: number }
  /** Curse of Misfortunes. */
  | {
      op: 'searchCurseOntoEnchantedPlayer';
      /** "Attached to target player" (Bitterheart Witch): anyone, and any Curse. */
      player?: EffectRef;
    }
  /** Y'shtola Rhul: after the turn's first end step only. */
  | { op: 'additionalEndStep' }
  /** Thorin: when one or more become attached this way, `then`, whose trigger object is the host. */
  | { op: 'attachChosenThenReflexive'; targetSlot: number; target: EffectRef; then: Ability }
  /** Azog: the chosen creature's controller amasses X, its power; `ifYours` when that was you. */
  | { op: 'destroyThenAmass'; targetSlot: number; subtype: string; ifYours: Effect[] }
  /** Detain each (CR 701.29), until your next turn. */
  | { op: 'detainEach'; selector: Selector }
  /** Rendmaw: goaded by the controller. */
  | { op: 'eachPlayerGetsGoadedToken'; spec: TokenSpec }
  /** Mysterio: the tokens this resolution created. */
  | { op: 'exileCreatedWhenSourceLeaves' }
  /** Lightning, Security Sergeant: for as long as you control the source. */
  | { op: 'exileTopPlayableWhileControlled' }
  /** Mathas. */
  | { op: 'grantAbilityWhileCounter'; target: EffectRef; counter: string; ability: Ability }
  /** Aegis Angel. */
  | { op: 'grantKeywordWhileYouControl'; target: EffectRef; keyword: KeywordAbility }
  /** Torgal: counted as the creature enters. `stackObjectId` is bound as it triggers. */
  | {
      op: 'moreCountersOnCastSpell';
      counter: string;
      count: Value;
      stackObjectId?: string;
    }
  /** Feather. `stackObjectId` is bound as it triggers. */
  | { op: 'returnAfterResolving'; stackObjectId?: string }
  /** The card it exiled, once the next end step comes. */
  | { op: 'returnCardToHand'; objectId: string }
  /** Whiskervale Forerunner: onto the battlefield on your turn, otherwise into your hand. */
  | { op: 'revealToHandOrBattlefield'; count: number; filter: Selector }
  /** Satya: at the next end step, unless you pay energy equal to its mana value. */
  | { op: 'sacrificeCreatedUnlessEnergy' }
  | { op: 'sacrificeUnlessEnergy'; objectIds: string[] }
  /** Riftsweeper. */
  | { op: 'shuffleExiledIntoLibrary'; target: EffectRef }
  /** Paranormal Analyst. */
  | { op: 'takeManifestLeftover' }
  /**
   * Ursine Monstrosity: the source attacks an opponent chosen at random this combat if able.
   * `notTwice` (Territorial Hellkite): never one it attacked during its controller's last combat,
   * and it's tapped when that leaves nobody.
   */
  | { op: 'attackRandomOpponent'; notTwice?: true }
  /** Liege of the Tangle: a counter on each chosen permanent, changed for as long as it has one. */
  | {
      op: 'changeChosenWhileCounter';
      targetSlot: number;
      counter: string;
      changes: CharacteristicChange[];
    }
  /** Mysterious Stranger: a copy of one of them at random, if at least this many were exiled. */
  | { op: 'exileChosenThenCastRandomCopy'; targetSlot: number; atLeast: number }
  /** Ethereal Valkyrie: foretold for its mana cost less this much generic mana. */
  | { op: 'exileFromHandForetold'; reduction: number }
  /** Intet: free to play for as long as the source remains on the battlefield. */
  | { op: 'exileTopHiddenFreeWhileHere' }
  /** Scarlet Witch: then one spell from among the cards exiled with the source. */
  | { op: 'exileTopsHiddenThenCastOne'; count: number; filter: Selector }
  /** Dragonhawk: `burnPerExiled` at your next end step for the cards not played by then. */
  | { op: 'exileTopsPlayOrBurn'; count: Value; damageEach: number }
  | { op: 'burnPerExiled'; objectIds: string[]; damageEach: number }
  /** Iroh, Tea Master: `then` triggers when that player gained control of it. */
  | { op: 'giveAwayThenReflexive'; newController: EffectRef; target: EffectRef; then: Ability }
  /** Songcrafter Mage: harmonize (CR 702.180a) for its mana cost. */
  | { op: 'grantHarmonizeUntilEot'; target: EffectRef }
  /** Zimone, Mystery Unraveler. */
  | { op: 'mayTurnOneFaceUp' }
  /**
   * Gluttonous Hellkite: each player sacrifices `count` creatures, and the spell enters with this
   * many counters for each. `stackObjectId` is bound as it triggers.
   */
  | {
      op: 'sacrificesFeedCastSpell';
      count: Value;
      counter: string;
      perSacrifice: number;
      stackObjectId?: string;
    }
  /** Gatta and Luzzu: this turn, damage to it is prevented and becomes that many counters. */
  | { op: 'shieldIntoCounters'; target: EffectRef; counter: string }
  /** Yidaro: the cycled card, onto the battlefield once cards of its name were cycled this often. */
  | { op: 'shuffleCycledOrEnter'; cycledTimes: number }
  /** Sinister Concierge: the card the source became, then the chosen creature, each suspended. */
  | { op: 'suspendSourceThenChosen'; targetSlot: number; timeCounters: number }
  /** Faramir: at the chosen opponent's next end step, by whether they attacked you that turn. */
  | { op: 'watchOpponentsNextTurn'; ifAttacked: Effect[]; ifSpared: Effect[] }
  /** Boreas Charger. */
  | { op: 'searchDifferenceInLands'; filter: Selector }
  /** Wild Pair. */
  | { op: 'searchSameTotal'; total: Value }
  /** Unlucky Cabbage Merchant. */
  | { op: 'searchThenTuckSource'; filter: Selector }
  /** Círdan the Shipwright. */
  | { op: 'secretVoteForPlayers' }
  /** Neera, Wild Mage. */
  | { op: 'tuckSpellThenRevealFree'; stackObjectId?: string }
  /** Kemba, Kha Enduring; onto the source itself (Amy Rose). */
  | { op: 'attachChosenToEventObject'; targetSlot: number; onto?: 'source' }
  /** Scholarship Sponsor. */
  | { op: 'catchUpOnBasics'; filter: Selector }
  /** Zephyr Singer. */
  | { op: 'convokersGetCounter'; counter: string }
  /** Zaffai, Thunder Conductor. */
  | { op: 'damageRandomOpponent'; amount: Value }
  /** Krenko's Buzzcrusher. */
  | { op: 'destroyOneLandEach'; filter: Selector }
  /** Tuktuk Scrapper. */
  | { op: 'destroyThenBurnController'; target: EffectRef; amount: Value }
  /** Augusta, Order Returned. */
  | { op: 'eachExilesFromGraveyardThen'; counted: Selector; then: Ability }
  /** Triple Triad. */
  | { op: 'eachExilesTopYouPlayLesser' }
  /** Goblin Assassin. */
  | { op: 'eachFlipsOrSacrifices'; selector: Selector }
  /** Cheering Crowd. */
  | { op: 'eventPlayerMayCheer'; counter: string }
  /** Academy Loremaster. */
  | { op: 'eventPlayerMayDrawForTax'; tax: number }
  /** Resplendent Marshal. */
  | { op: 'exileKinThenCounters'; counter: string }
  /** Reno and Rude. */
  | { op: 'exileTopThenSacrificeToPlay'; selector: Selector }
  /** Neyali, Suns' Vanguard; Robber of the Rich. */
  | {
      op: 'exileTopsForAttackTurns';
      count: Value;
      /** "During any turn you attacked with" one of these. */
      attackedWith: Selector;
      library?: 'eventPlayer';
      castOnly?: true;
      spend?: 'anyColor';
    }
  /** Obeka, Splitter of Seconds. */
  | { op: 'extraUpkeepsAfterPhase'; count: Value }
  /** Yusri, Fortune's Flame. */
  | { op: 'flipUpTo'; most: number; damagePerLoss: number; ifAllWon: Effect[] }
  /** Izoni, Center of the Web. */
  | { op: 'mayCollectEvidenceThen'; amount: number; then: Effect[] }
  /** Deepfathom Echo. */
  | { op: 'mayCopyAnother'; selector: Selector }
  /** Sidequest: Catch a Fish. */
  | { op: 'mayTakeTopThen'; filter: Selector; then: Effect[] }
  /** Rent Is Due; Caparocti Sunborn. */
  | { op: 'mayTapThen'; count: number; selector: Selector; then: Effect[]; otherwise: Effect[] }
  /** Martyr's Bond. */
  | { op: 'opponentsSacrificeSharingType' }
  /** Manabond. */
  | { op: 'revealHandLandsEnter' }
  /** Arbiter of the Ideal. */
  | {
      op: 'revealTopMayPutChanged';
      filter: Selector;
      counter: string;
      changes: CharacteristicChange[];
    }
  /** Tyrant of Discord. */
  | { op: 'sacrificeAtRandomUntilLand'; target: EffectRef }
  /** What voters get for how they voted (Grudge Keeper, Erestor, Model of Unity). */
  | {
      op: 'settleVotes';
      verdict: 'allMayScry' | 'othersLoseLife' | 'treasuresAndScry';
      amount?: number;
    }
  /** Sarulf, Realm Eater. */
  | { op: 'spendCountersToExile'; counter: string }
  /** Enlightened Confidant. */
  | { op: 'surveilThenTake'; maxManaValue: Value }
  /** Jhoira, Weatherlight Corsair. */
  | { op: 'takeUntilFromLibrary'; target: EffectRef; filter: Selector }
  /** Dawnbreak Reclaimer. */
  | { op: 'tradeGraveyardChoices'; filter: Selector }
  /** Kamiz, Obscura Oculus. */
  | { op: 'weakerAttackerGains'; target: EffectRef; keyword: KeywordAbility }
  /** Taskmaster: the source becomes a copy of the permanent or graveyard card chosen for a slot. */
  | ({ op: 'becomeCopyOfChosen'; targetSlot: number; untilNextTurn: true } & CopyExceptions)
  /** Midnight Crusader Shuttle: a creature the event player controls, yours until end of turn. */
  | { op: 'borrowCreatureToAttack' }
  /** Quistis Trepe: for its mana cost, with mana of any type, exiled instead of a graveyard. */
  | {
      op: 'castTargetFromGraveyardPaying';
      target: EffectRef;
      /** Nothing exiles it afterwards (Tinybones, the Pickpocket). */
      notExiled?: true;
    }
  /** Craig Boone: the creature's controller may take it instead. */
  | { op: 'damageChosenUnlessController'; targetSlot: number; amount: Value }
  /** Lightning: dealt to the event player or a permanent they control, until your next turn. */
  | { op: 'doubleDamageToEventPlayerUntilYourTurn' }
  /** Cait Sith: the card exiled may be played this turn, and `then`'s X is its mana value. */
  | { op: 'exileTopToPlayThenReflexive'; then: Ability }
  /** The Wondrous Wasp: they lose all abilities for as long as the source is on the battlefield. */
  | { op: 'silenceWhileSourceRemains'; targetSlot: number }
  /** Taigam: exile the spell whose casting triggered this, with time counters (CR 702.62). */
  | { op: 'suspendCastSpell'; timeCounters: number; stackObjectId?: string }
  /** Lucy MacLean: that player creates a copy of the event's token; `ifOpponent` if one did. */
  | { op: 'targetPlayerCopiesTriggerObject'; target: EffectRef; ifOpponent: Effect[] }
  /** Another Round. */
  | { op: 'blinkAnyRepeatedly'; moreTimes: Value }
  /** Choice of Damnations. */
  | { op: 'nameLifeOrPermanents'; target: EffectRef }
  /** From the Ashes, Wave of Vitriol. */
  | { op: 'clearThenBasics'; how: 'destroy' | 'sacrifice'; selector: Selector; tapped?: true }
  /** Reckless Crew. */
  | { op: 'createEquippedCrew'; spec: TokenSpec; count: Value; plus: Value }
  /** Thieves' Auction. */
  | { op: 'draftThePermanents' }
  /** Cultural Exchange. */
  | { op: 'exchangeChosenCreatures'; targetSlot: number }
  /** Disorienting Choice. */
  | { op: 'exileOrGrantLands'; targetSlot: number }
  /** Seize the Spotlight. */
  | { op: 'fameOrFortune'; fortune: Effect[] }
  /** Pir's Whim, Virtus's Maneuver, Khorvath's Fury. */
  | {
      op: 'friendOrFoe';
      friend: 'searchLand' | 'returnCreature' | 'renewHand';
      foe: 'sacrificeArtifactOrEnchantment' | 'sacrificeCreature' | 'damagePerCardInHand';
    }
  /** Profane Transfusion. */
  | { op: 'horrorOfLifeDifference'; targetSlot: number }
  /** Stick Together. */
  | { op: 'keepParties' }
  /** Imposing Grandeur. */
  | { op: 'mayRenewHandForCommander' }
  /** Make an Example. */
  | { op: 'opponentsPileCreatures' }
  /** Plague of Vermin. */
  | { op: 'payLifeForTokens'; spec: TokenSpec }
  /** Prisoner's Dilemma. */
  | { op: 'silenceOrSnitch'; silence: number; snitch: number; betrayed: number }
  /** Eventide's Shadow; X is how many. */
  | { op: 'removeAnyCountersThen'; then: Effect[] }
  /** Retether. */
  | { op: 'returnAurasOntoCreatures' }
  /** Invoke Despair. */
  | { op: 'sacrificeEachKindOrPay'; target: EffectRef; kinds: string[]; orLoses: number }
  /** Scrambleverse. */
  | { op: 'scramblePermanents' }
  /** Wheel of Misfortune. */
  | { op: 'secretNumbersWheel'; draw: number }
  /** The Great Aurora. */
  | { op: 'shuffleAwayThenDraw' }
  /** The Nipton Lottery. */
  | { op: 'stealRandomDestroyRest' }
  /** Warp World. */
  | { op: 'shuffleAwayThenReveal' }
  /** Winnowing. */
  | { op: 'winnowCreatures' }
  /** Glimpse the Impossible, Mind's Desire, Dream Harvest, Stolen Goods, Galvanic Relay. */
  | {
      op: 'exileTopsForPlay';
      /** Whose library; yours by default. */
      target?: EffectRef;
      fromEachOpponent?: true;
      /** Exactly one of these three says when to stop. */
      count?: Value;
      totalReaches?: number;
      untilNonland?: true;
      playUntil: ExilePlayTerms['until'];
      /** "You may cast noncreature spells from among those cards" (Narset): only matching cards. */
      filter?: Selector;
      free?: true;
      forLife?: true;
      castOnly?: true;
      /** "If any remain exiled at the next end step, put them into your graveyard, then create …" */
      leftoverToken?: TokenSpec;
    }
  /** Mnemonic Betrayal; Shadow of the Enemy's `stays` exiled. */
  | { op: 'exileGraveyardsToCast'; target?: EffectRef; filter?: Selector; stays?: true }
  /** What is left of those cards at the end step. Engine-built only. */
  | { op: 'buryExiled'; objectIds: string[]; tokenEach?: TokenSpec }
  /** Ensnared by the Mara. */
  | { op: 'castOrBurnChoice'; count: number }
  /** Abstract Performance. */
  | { op: 'castFromUnchosenPile'; count: number }
  /** Brilliant Ultimatum. */
  | { op: 'playFromOnePile'; count: number }
  /** Soulfire Eruption. */
  | { op: 'exileTopPerTarget'; targetSlot: number }
  /** Make Your Own Luck. */
  | { op: 'plotOneOfTop'; count: number }
  /** Surge to Victory. */
  | { op: 'copyExiledOnDamage'; target: EffectRef; whenDamage: Ability }
  /** Cipher (CR 702.99a): exile this spell's card encoded on a creature you control. */
  | { op: 'cipherEncode' }
  /** Hide in Plain Sight. */
  | { op: 'cloakChosenFromTop'; look: number; count: number }
  /** March from Velis Vel: a nonbasic land type is chosen, and your lands with it are the copies. */
  | { op: 'copyOntoLandsOfType'; target: EffectRef }
  /** Chaotic Transformation: this slot and the ones right after it, `slotsInARow` in all. */
  | { op: 'exileForLibraryKin'; targetSlot: number; slotsInARow: number }
  /** "When excess damage is dealt to the creature an opponent controls this way, …" (`second`). */
  | { op: 'fightForExcess'; first: EffectRef; second: EffectRef; then: Ability }
  /** Ghastly Conscription. */
  | { op: 'manifestGraveyardPile'; target: EffectRef }
  /** Time travel (CR 701.56a). */
  | { op: 'timeTravel' }
  /** "Target creature must be blocked this turn if able" (Irresistible Prey). */
  | { op: 'mustBeBlockedThisTurn'; target: EffectRef }
  /** "… blocks that Wolf this combat if able" (Tolsimir): the trigger object. */
  | { op: 'mustBlockTriggerObjectThisCombat'; target: EffectRef }
  /** "It becomes night" (CR 731.1). */
  | { op: 'becomeNight' }
  /** Aminatou's Augury. */
  | { op: 'exileTopsOnePerType'; count: number }
  /** Chiss-Goria: one artifact spell from among them, this turn, with affinity for artifacts. */
  | { op: 'exileTopsForArtifact'; count: number }
  /** Finale of Promise: each slot's card is cast free, then copied `copies` times at X or more. */
  | {
      op: 'castChosenCardsThenCopy';
      targetSlots: number[];
      copies: number;
      copiesAtX: number;
    }
  /** Lightstall Inquisitor. */
  | { op: 'opponentsExileToPlay'; spellsCostMore: number; landsTapped: true }
  /** "It can't attack or block" for as long as the source stays (Opportunistic Dragon). */
  | { op: 'pacifyWhileSourceRemains'; targetSlot: number }
  /** "If it's suspected, exile it. Otherwise, suspect it" (Agrus Kos, CR 701.60). */
  | { op: 'suspectOrExile'; targetSlot: number }
  /** Mosswood Dreadknight: the card this creature became, until the end of your next turn. */
  | { op: 'castableAsAdventure' }
  /** Kitesail Larcenist: for as long as the source remains on the battlefield. */
  | {
      op: 'changeChosenWhileSourceRemains';
      targetSlot: number;
      changes: CharacteristicChange[];
    }
  /** Leori. */
  | { op: 'copyChosenTypesLoyaltyThisTurn' }
  /** Tishana's Tidebinder. */
  | { op: 'counterAbilitiesThenSilence'; targetSlot: number }
  /** Ultimecia: exactly that many, of your choice, and `then` only if they were exiled. */
  | { op: 'exileFromGraveyardThen'; count: number; then: Effect[] }
  /** Altaïr: every creature card you own in exile with that counter, the chosen one included. */
  | { op: 'exileThenCopyRemembered'; targetSlot: number; counter: string }
  /** Flameshape: face down, playable while you control a permanent this matches. */
  | { op: 'exileTopsHiddenWhileYouControl'; count: number; selector: Selector }
  /** Commander Liara Portyr. */
  | { op: 'exileTopsPerAttackedPlayer' }
  /** Perplexing Chimera. `stackObjectId` is bound as it triggers. */
  | { op: 'swapSourceForCastSpell'; stackObjectId?: string }
  /** Elrond of the White Council. */
  | { op: 'voteFellowshipOrAid' }
  /** Backup (CR 702.165a): the abilities printed below it, if the target is another creature. */
  | { op: 'backupGrant'; targetSlot: number; changes: CharacteristicChange[] }
  /** God-Eternal Kefnet: the card as it was when it was revealed (CR 608.2h). */
  | {
      op: 'castCopyOfDrawnCard';
      card: {
        oracleId: string;
        name: string;
        typeLine: string;
        oracleText: string;
        manaCost: ManaCostString | null;
      };
      costsLess: number;
    }
  /** Radiant Performer: a copy for each other permanent or player it could target. */
  | { op: 'copyForEveryOther'; target: number }
  /** "Empower Jace N" (Overwrite the Multiverse). */
  | { op: 'empowerJace'; count: Value }
  /** Incinerator of the Guilty: `then` triggers with that X once the evidence is collected. */
  | { op: 'mayCollectEvidenceX'; then: Ability }
  /** Sphinx Ambassador: in the event player's library. */
  | { op: 'searchThenOwnerNames' }
  /** Crafty Cutpurse. */
  | { op: 'takeOpponentsTokensThisTurn' }
  /** "Put the same number and kind of counters on" the source (Captain Marvel). */
  | { op: 'putSameCountersOnSource' }
  /** "Put a +1/+1 counter on your Ring-bearer" (Galadriel). */
  | { op: 'putCounterOnRingBearer' }
  /** "Exile up to two target cards from a single graveyard" (Feral Deathgorger). */
  | { op: 'exileChosenCards'; targetSlot: number }
  /** "Prevent all combat damage that would be dealt to you this combat" (Suppressor Skyguard). */
  | { op: 'preventCombatDamageToYouThisCombat' }
  /** "You may have this become a copy of a … card from among those cards until end of turn". */
  | { op: 'becomeCopyOfEventCard'; filter: Selector }
  /** "Planeswalk" and "chaos ensues": without a planar deck, neither does anything (CR 901). */
  | { op: 'planarEvent'; event: 'planeswalk' | 'chaos' }
  /** Anzrag's Rampage. */
  | { op: 'topCreatureForTheTurn'; count: Value }
  /** Its trigger. Engine-built only. */
  | { op: 'castCopyOfExiled'; objectId: string }
  /** Unfinished Business. */
  | { op: 'returnThenAttach'; target: EffectRef; targetSlot: number }
  /** Jolted Awake. */
  | { op: 'payEnergyToReturn'; targetSlot: number }
  /** Command the Dreadhorde. */
  | { op: 'damageYouByManaValues'; targetSlot: number }
  /** Call of the Death-Dweller. */
  | { op: 'returnWithSharedCounters'; targetSlot: number; counters: string[] }
  /** Bounty of Skemfar. */
  | { op: 'landAndKindFromTop'; count: number; kinds: [Selector] }
  /** Turntimber Symbiosis. */
  | { op: 'putCreatureWithBonus'; count: number; bonusUpTo: number; counterCount: number }
  /** Anchor to Reality. */
  | { op: 'searchThenIfCheaper'; filter: Selector; than: Value; then: Effect[] }
  /** Emergent Sequence. */
  | { op: 'searchBasicToAnimate'; changes: CharacteristicChange[]; plusCounters: Value }
  /** Verdant Mastery. */
  | { op: 'splitFoundBasics'; count: number; yours: number; oneTheirs?: true }
  /** Ingenious Mastery: the chosen opponent is the "you" of `then`. */
  | { op: 'chosenOpponentDoes'; then: Effect[] }
  /** Indomitable Creativity. */
  | { op: 'destroyThenReveal'; targetSlot: number; until: Selector }
  /** Irencrag Feat. */
  | { op: 'limitSpellsThisTurn'; moreSpells: number }
  /** Localized Destruction. */
  | { op: 'payEnergyToSpare' }
  /** Wrath of the Skies. */
  | { op: 'payEnergyToDestroy'; selector: Selector }
  /** Suppression Ray. */
  | { op: 'tapThenStunForEnergy'; tapThem: Effect[] }
  /** Nahiri's Lithoforming. */
  | { op: 'sacrificeLandsForCards'; count: Value }
  /** World at War. */
  | { op: 'combatAfterSecondMain' }
  /** Last Night Together. */
  | { op: 'combatForChosen'; targetSlot: number }
  /** Call for Aid. */
  | { op: 'borrowAllCreatures'; target: EffectRef }
  /** Lavalanche. */
  | { op: 'burnPlayerAndCreatures'; target: EffectRef; amount: Value }
  /** Ghired's Belligerence, Reckless Blaze. */
  | { op: 'damageThenOnDeath'; damageBy: Effect[]; then: Effect[]; onlyYours?: true }
  /** Burn from Within. */
  | { op: 'burnAndUnmake'; target: EffectRef; amount: Value }
  /** Approach of the Second Sun. */
  | { op: 'winOrReturnSeventh'; life: Value }
  /** Unexpected Request. */
  | { op: 'lendEquipment'; target: EffectRef }
  /** Its end step half. Engine-built only. */
  | { op: 'detachEquipment'; objectId: string }
  /** Reverse the Sands. */
  | { op: 'redistributeLife' }
  /** Single Combat: until the end of your next turn. */
  | { op: 'banSpellTypes'; types: string[] }
  /** Everything Comes to Dust. */
  | { op: 'exileAllButConvokedKinds' }
  /** Candlekeep Inspiration. */
  | { op: 'basePtPerSpellCard' }
  /** Rise and Shine: one of `target` and `selector`. */
  | { op: 'animateWithCounters'; target?: EffectRef; selector?: Selector; counterCount: number }
  /** Red Sun's Twilight. */
  | { op: 'destroyThenBorrowCopies'; targetSlot: number }
  /** Valgavoth's Onslaught. */
  | { op: 'manifestDreadTimes'; count: Value }
  /** Hunted by The Family. */
  | { op: 'humbledOrCopied'; targetSlot: number }
  /** Expropriate. */
  | { op: 'timeOrMoney' }
  /** Memories Returning. */
  | { op: 'alternatePicks'; count: number }
  /** Pain's Reward, Illicit Auction; the high bidder is the "you" of `then`. */
  | { op: 'bidLife'; opening: 'any' | 'zero'; then: Effect[] }
  /** Spark of Creativity. */
  | { op: 'burnOrPlayTop'; target: EffectRef }
  /** Extract Brain. */
  | { op: 'castOneTheyOffer'; target: EffectRef; count: Value }
  /** Dire-Strain Rampage. */
  | { op: 'destroyThenBasics'; target: EffectRef }
  /** Game of Chaos. */
  | { op: 'doublingCoinDuel'; target: EffectRef }
  /** Portent of Calamity. */
  | { op: 'exileOneOfEachType'; count: Value }
  /** Squee's Revenge. */
  | { op: 'flipChosenTimes'; drawPerFlip: number }
  /** Fiery Gambit: what one, two and three wins add. */
  | { op: 'flipUntilStopped'; one: Effect[]; two: Effect[]; three: Effect[] }
  /** Guided Passage. */
  | { op: 'opponentPicksFromLibrary'; kinds: Selector[] }
  /** Rejoin the Fight. */
  | { op: 'opponentsPickReturns'; filter: Selector }
  /** Dance with Calamity. */
  | { op: 'pressLuckThenCast'; totalAtMost: number }
  /** Worldsoul's Rage. */
  | { op: 'putLandsFromHandAndGraveyard'; count: Value }
  /** Sinister Waltz. */
  | { op: 'returnSomeAtRandom'; targetSlot: number; count: number }
  /** Green Sun's Twilight. */
  | { op: 'revealForCreatureAndLand'; x: Value; fieldFrom: number }
  /** Retraced Image. */
  | { op: 'revealNamesakeOntoBattlefield' }
  /** Ignite Memories. */
  | { op: 'revealRandomThenDamage'; target: EffectRef }
  /** Clowning Around. */
  | { op: 'rollAtMost'; sides: number; rollLimit: Value; then: Effect[] }
  /** Circuits Act: `then` once for each. */
  | { op: 'rollDifferentResults'; count: number; sides: number; then: Effect[] }
  /** Attempted Murder. */
  | { op: 'rollEvensAndOdds'; count: Value; sides: number; even: Effect[]; odd: Effect[] }
  /** Celebrate the Harvest. */
  | { op: 'searchBasicsPerPower' }
  /** Ecological Appreciation. */
  | { op: 'searchBothOpponentSplits'; maxManaValue: Value }
  /** Life's Finale, Quiet Speculation. */
  | {
      op: 'searchLibraryIntoGraveyard';
      target: EffectRef;
      count: number;
      what: 'creature' | 'flashback';
    }
  /** Ringsight. */
  | { op: 'searchSharingLegendColor' }
  /** Bring to Light. */
  | { op: 'searchThenCastFree'; filter: Selector; maxManaValue: Value }
  /** Mob Verdict. */
  | { op: 'secretVerdict'; damage: number }
  /** Unexpected Results. */
  | { op: 'shuffleThenPlayTop'; ifLand: Effect[] }
  /** Tempt with Discovery. */
  | { op: 'temptingLandSearch' }
  /** Empty the Laboratory. */
  | { op: 'tradeForRevealed'; selector: Selector; count: Value }
  /** Transmute Artifact. */
  | { op: 'tradeForCostlierArtifact' }
  /** Truth or Consequences. */
  | { op: 'votesDrawOrDamage'; damage: number }
  /** Emergent Ultimatum. */
  | { op: 'ultimatumSearch' }
  /** Selvala's Stampede. */
  | { op: 'wildOrFree' }
  /**
   * Baral and Kari Zev: a spell of mana value below `below` from your hand that shares a card type
   * with the spell that was cast (`types`, filled in as the ability triggers), or else `otherwise`.
   */
  | { op: 'castSharingTypeElse'; below: Value; types?: string[]; otherwise: Effect[] }
  /** Hofri Ghostforge: the copy's own ability returns the exiled card to the graveyard. */
  | { op: 'copyDiedAndExileIt'; copy: TokenCopyFields }
  | { op: 'returnExiledToGraveyard'; objectIds: string[] }
  /** Faerie Artisans: a copy of the event's creature, then every earlier token this made is exiled. */
  | { op: 'copyThenExileEarlierCopies'; copy: TokenCopyFields }
  /**
   * "Create a token that's a copy of it at the beginning of the next end step" (Esoteric
   * Duplicator), as it last existed. `halfCounters`: "with half that many counters" (Ochre Jelly).
   */
  | { op: 'copyTokenAtNextEndStep'; halfCounters?: string }
  | { op: 'createCopiedToken'; spec: TokenSpec }
  /** Transcendent Dragon. */
  /** `whileExiled`: cast it at any time while it stays exiled (Kheru Spellsnatcher). */
  | { op: 'counterExileThenMayCast'; target: number; whileExiled?: true }
  /** Plargg and Nassari. */
  | { op: 'eachExilesNonlandThenCastOthers'; casts: number }
  /** Fatespinner: the draw step, the main phases or the combat phases of this turn. */
  | { op: 'eventPlayerSkipsChosenPart' }
  /** Sauron, the Necromancer: at the beginning of the next end step. */
  | { op: 'exileCreatedUnlessRingBearer' }
  | { op: 'exileUnlessRingBearer'; objectIds: string[]; bearerId?: string }
  /** Elder Brain: the event player's hand, which they draw back while you play it. */
  | { op: 'exileHandThenPlay' }
  /** Arcane Bombardment: a random card joins those exiled with this, and each is copied. */
  | { op: 'exileRandomThenCastLinkedCopies'; filter: Selector }
  /** Etrata: the event player loses once they own `atLeast` exiled cards with such counters. */
  | { op: 'exileWithCounterThenLose'; target: EffectRef; counter: string; atLeast: number }
  /** Doors of Durin. */
  | {
      op: 'mayRevealTopAttacking';
      filter: Selector;
      /** Until your next turn. */
      gains: { keyword: KeywordAbility; ifYouControl: Selector }[];
    }
  /** Slippery Bogbonder. */
  | { op: 'moveAnyCountersOnto'; target: EffectRef }
  /** Rootweaver Druid: one of each opponent's cards for you, the rest for them, all tapped. */
  | { op: 'opponentsSearchForBoth'; filter: Selector; count: number }
  /** Oubliette: it phases in tapped once this has left the battlefield. */
  | { op: 'phaseOutUntilSourceLeaves'; target: EffectRef }
  /** Orzhov Advokist: those who do can't attack you until your next turn. */
  | { op: 'playersMayPutCountersThenHoldOff'; counter: string; count: number }
  /** Cybership: the top cards of the event player's library, under your control. */
  | { op: 'putTopFaceDownAs'; count: number; changes: CharacteristicChange[] }
  /** Gilgamesh: any number from the top, then one of them attached to such a creature. */
  | { op: 'putTopThenAttachOne'; count: number; filter: Selector; host: Selector }
  /** "You may remove a counter from … you control. If you do, …" (Sanctuary Warden). */
  | { op: 'removeAnyCounterThen'; selector: Selector; then: Effect[] }
  /** Light-Paws, Emperor's Voice. */
  | { op: 'searchAuraOntoSource'; maxManaValue: Value }
  /** Doomsday Excruciator: each player keeps only the bottom of their library, face down exile. */
  | { op: 'exileLibrariesDownTo'; keep: Value }
  /** "You may …" partway through an ability (Claim Jumper): `description` is what is offered. */
  | { op: 'youMay'; description: string; then: Effect[] }
  /** Parker Luck: two players each lose life for the other's top card, then take their own. */
  | { op: 'tradeRevealedTops'; targetSlot: number }
  /** Guidelight Pathmaker: onto the battlefield if it matches `battlefieldIf`, else to hand. */
  | { op: 'searchBattlefieldOrHand'; filter: Selector; battlefieldIf: Selector }
  /** Lotuslight Dancers: one card for each filter, all put into the graveyard. */
  | { op: 'searchOneEachToGraveyard'; filters: Selector[] }
  /** "Defending player sacrifices a creature … If they do, …" (Gisa's Favorite Shovel). */
  | { op: 'eventPlayerSacrificesThen'; selector: Selector; then: Effect[] }
  | { op: 'takesDamageOr'; target: EffectRef; amount: Value; otherwise: Effect[] }
  /** "Choose a kind of counter at random that this creature doesn't have" (Crystalline Giant). */
  | { op: 'putRandomMissingCounter'; counters: string[] }
  /** "Flip a coin for each opponent you have" (Mutalith Vortex Beast): each is `eventPlayer`. */
  | { op: 'flipCoinEachOpponent'; onWin: Effect[]; onLose: Effect[] }
  /** "For each opponent, choose a permanent. Destroy one of them at random" (Chaos Defiler). */
  | { op: 'destroyRandomOfChosen'; filter: Selector }
  /** "Any opponent may tap an untapped creature they control. If they do, …" (Reservoir Kraken). */
  | { op: 'opponentsMayTapThen'; then: Effect[] }
  /** "Defending player chooses a creature card in your graveyard. You return that card" (Drana). */
  | {
      op: 'eventPlayerChoosesReturn';
      filter: Selector;
      counter: string;
      becomes: CharacteristicChange[];
    }
  /**
   * "You may pay {R}{G}{W}{U}. When you do, …" (The Thing) — a reflexive trigger (CR 603.12) on a
   * payment made while this ability resolves. Paying fires `then`, which goes on the stack as its
   * own ability and announces its own targets then (CR 603.3d); declining fires nothing.
   */
  | {
      op: 'mayPayManaThenReflexive';
      cost: ParsedManaCost;
      /** "Any number of times" (Primal Adversary): `then` reads how many as X. */
      anyNumber?: true;
      then: Ability;
    }
  /**
   * "You may pay one or more {E}. When you do, …" (Territorial Aetherkite) — a reflexive trigger
   * (CR 603.12) on an energy payment of any amount from `min` up to all the energy you have,
   * made while this ability resolves. Paying fires `then`, which goes on the stack as its own
   * ability and reads the amount paid as `energyPaid`; declining fires nothing.
   */
  | {
      op: 'mayPayEnergyThenReflexive';
      min: number;
      then: Ability;
      /** "You may pay {E}{E}{E}" (Saheeli, Radiant Creator): exactly `min`, not more. */
      exact?: true;
    }
  /**
   * "Put a +1/+1 counter on Lockjaw. When you do, …" (CR 603.12): `then` triggers only if the
   * counters were actually put on the source — not if it left the battlefield first.
   */
  | { op: 'putCountersOnSourceThenReflexive'; counter: string; count: number; then: Ability }
  /**
   * "Gain control of target creature" — optionally until end of turn or for as long as a
   * source-bound grant lasts (`duration: 'whileSourceOnBattlefield'`, resolved to the exact
   * source ObjectId at runtime; a source off the battlefield at that moment gives no effect,
   * CR 611.2b). Omitted, the steal is permanent.
   */
  | {
      op: 'gainControlTarget';
      target: EffectRef;
      duration?: GainControlIRDuration;
      /**
       * Who ends up controlling the permanent. Omitted: the ability's controller.
       *
       * `{ targetPlayer: n }` names an ORDINARY player target slot chosen when the ability was
       * announced (Humble Defector). `{ chooseOpponent: true }` instead makes the recipient
       * itself a choice made as the effect resolves (CR 608.2d — the ability's controller chooses,
       * the player who cast the spell), among the living opponents of that controller at that
       * moment. The choice is NOT a target, so nothing about it is a targeting restriction: a
       * player with hexproof or shroud is still eligible, and there is no target slot to announce.
       * It is asked in instruction order, so it happens after any earlier instruction of the same
       * resolution (Wishclaw Talisman searches and shuffles before the gift).
       */
      recipient?: { targetPlayer: number } | { chooseOpponent: true } | { eventPlayer: true };
      /** "Then another player of your choice may gain control" (Stardew Valley): that player is asked. */
      recipientMay?: true;
      /** "If they do, you draw a card" (Stiltzkin): only if the permanent changed hands. */
      ifChanged?: Effect[];
    }
  | {
      op: 'putCounters';
      target: EffectRef;
      counter: string;
      count: Value | number;
      /** "If it's a creature, put a +1/+1 counter on it" (Angelic Intervention). */
      onlyIf?: Selector;
    }
  | {
      op: 'putCountersEach';
      selector: Selector;
      counter: string;
      count: Value | number;
      /** "… equal to that creature's toughness" (Canopy Gargantuan): `count` times its own. */
      /** `powerOverBase`: "… equal to the difference" with its base power (Okinec Ahau). */
      timesOwn?: 'power' | 'toughness' | 'powerOverBase';
    }
  | {
      op: 'putCountersOnCreaturesTargetPlayerControls';
      target: EffectRef;
      counter: string;
      count: Value | number;
    }
  /** Double each kind of counter on the target, or only `counter` ("double the number of +1/+1 counters"). */
  | { op: 'doubleCountersTarget'; target: EffectRef; counter?: string }
  | { op: 'doublePlayerCountersTarget'; target: EffectRef }
  | { op: 'doubleCountersEach'; selector: Selector; counter?: string }
  | {
      op: 'giveTargetPoisonCounters';
      target: EffectRef | 'eachOpponent' | 'eachPlayer';
      count: Value | number;
    }
  | { op: 'removeCounters'; target: EffectRef; counter: string; count: Value | number }
  /** "Remove all counters from target permanent" (Vampire Hexmage): every kind of counter. */
  | { op: 'removeAllCounters'; target: EffectRef }
  /** "Remove all counters from all permanents" (Aether Snap). */
  | { op: 'removeAllCountersEach'; selector: Selector }
  /** `count: 'all'`: "remove all fate counters from all permanents" (Oblivion Stone). */
  | {
      op: 'removeCountersEach';
      selector: Selector;
      counter: string;
      count: Value | number | 'all';
    }
  | { op: 'crewVehicle'; minPower: number }
  | ({
      op: 'exileEach';
      selector: Selector;
      /** "Exile all other Nightmare tokens" after creating one (Abyssal Harvester). */
      /** "The exiled cards" of a linked ability (Worldgorger Dragon, CR 607.2a). */
      linked?: true;
      exceptCreatedThisWay?: true;
    } & MassLimits)
  /** "Put target creature on the bottom of its owner's library" (Condemn). */
  | { op: 'targetToLibraryBottom'; target: EffectRef }
  /**
   * "The owner of target nonland permanent puts it into their library second from the top or on the
   * bottom" (Temporal Cleansing), "put target … into its owner's library fourth from the top" (Lost
   * to Legend). With two places its owner chooses.
   */
  | {
      op: 'targetIntoOwnersLibrary';
      target: EffectRef;
      places: ('top' | 'second' | 'fourth' | 'bottom')[];
    }
  /**
   * "Up to two target creatures you control each deal damage equal to their power to another target
   * creature" (Band Together), "each modified creature you control deals damage …" (Signature Slam):
   * every power is read before any of the damage is dealt.
   */
  | {
      op: 'creaturesDealPowerDamage';
      target: EffectRef;
      /** One creature among them in an ordinary slot. */
      first?: EffectRef;
      targetSlot?: number;
      selector?: Selector;
    }
  /** "Each opponent exiles the top three cards of their library" (Malboro). */
  | { op: 'eachOpponentExilesTop'; count: number }
  /** "Any number of target players each mill half their library, rounded down". */
  | { op: 'millHalfLibraryEachChosen'; targetSlot: number; round: 'up' | 'down' }
  /** With `filter`, only those cards ("exile all creature cards from target player's graveyard"). */
  | { op: 'exileTargetPlayerGraveyard'; target: EffectRef; filter?: Selector }
  | ({
      op: 'returnToHandEach';
      selector: Selector;
      /** "If you return four or more nontoken permanents you control this way, …" (Flood of Tears). */
      ifYoursReturned?: { atLeast: number; then: Effect[] };
    } & MassLimits)
  /**
   * "Return all <filter> cards from your graveyard to the battlefield". `scope: 'all'` reads every
   * player's graveyard and still puts the cards onto the battlefield under the source's controller
   * (Rise of the Dark Realms) unless `under` says otherwise.
   */
  | {
      op: 'graveyardToBattlefieldEach';
      filter: Selector;
      scope?: 'you' | 'all';
      /** "… under their owners' control" (Open the Vaults); the source's controller otherwise. */
      under?: 'owner';
      /** "… to the battlefield tapped" (Splendid Reclamation). */
      tapped?: true;
      /** What each becomes as it enters: "It's a black Zombie in addition to its other … types". */
      becomes?: CharacteristicChange[];
      /** "Exile those creatures at the beginning of your next upkeep" (Rally the Ancestors). */
      exileAtYourNextUpkeep?: true;
      /** "… with mana value X [or less]" (Immortal Servitude, Ascend from Avernus). */
      minManaValue?: Value;
      maxManaValue?: Value;
    }
  /**
   * "Return a creature card from your graveyard to the battlefield" with no target (Tomb
   * Fortress): the card is chosen as the effect resolves, after any earlier mill in the same
   * ability, from the cards then in your graveyard. Mandatory when one matches.
   */
  | {
      op: 'returnOneFromYourGraveyardToBattlefield';
      filter: Selector;
      tapped?: true;
      /** "… with a number of +1/+1 counters on it equal to that result" (Grave Endeavor). */
      arrivesWith?: { counter: string; count: Value };
    }
  /** As above, into hands: `scope: 'all'` returns each card to its owner's hand. */
  | { op: 'graveyardToHandEach'; filter: Selector; scope?: 'you' | 'all' }
  /**
   * Madness's trigger (CR 702.35a): "When this card is exiled this way, its owner may cast it by
   * paying [cost] rather than paying its mana cost. If that player doesn't, they put this card
   * into their graveyard." Acts on the exiled card named by the trigger's `triggerObjectId`.
   */
  | { op: 'madnessCast'; cost: ParsedManaCost }
  /**
   * Fabricate N (CR 702.123a): "When this permanent enters, you may put N +1/+1 counters on it. If
   * you don't, create N 1/1 colorless Servo artifact creature tokens." Counters are offered only
   * while the source is still on the battlefield as the object that entered.
   */
  | { op: 'fabricate'; count: number }
  /**
   * "It endures N" (CR 701.63a): the permanent's controller puts N +1/+1 counters on it or creates
   * an N/N white Spirit creature token. Enduring 0 does nothing (CR 701.63b).
   */
  | { op: 'endure'; target: EffectRef; count: Value }
  /**
   * Miracle's trigger (CR 702.94a): "When you reveal this card this way, you may cast it by paying
   * [cost] rather than its mana cost." Acts on the revealed card named by `triggerObjectId`, only
   * while it is still in its owner's hand.
   */
  | { op: 'miracleCast'; cost: ParsedManaCost }
  /**
   * Ripple's trigger (CR 702.60a): "you may reveal the top N cards of your library. If you do, you
   * may cast any of those cards with the same name as this spell without paying their mana costs,
   * then put all revealed cards not cast this way on the bottom of your library in any order."
   */
  | { op: 'ripple'; cards: number; name: string }
  /**
   * A delayed "sacrifice them" / "exile the tokens" for a group of tokens one effect created
   * (mobilize, myriad): one trigger for the whole group, acting on the members still on the
   * battlefield as the same objects, all at once. A sacrifice skips any member its controller no
   * longer controls (CR 701.21a). Engine-built only.
   */
  | {
      op: 'removeCreatedObjects';
      objectIds: string[];
      how: 'sacrifice' | 'exile' | 'returnToHand';
    }
  /**
   * "[Exile any number of target creatures you control.] Return those cards to the battlefield under
   * their owner's control at the beginning of the next end step" (Eerie Interlude, Ghostway): one
   * delayed trigger (CR 603.7) for every card the previous effect of this resolution exiled.
   */
  /** `at`/`haste`: "at the beginning of the next combat, … gain haste" (Legion's Initiative). */
  | {
      op: 'returnExiledThisWayAtNextEndStep';
      tapped?: true;
      withCounter?: string;
      at?: 'beginningOfCombat';
      haste?: true;
      /** "If it entered under your control, …" (Phelia). */
      thenIfYours?: Effect[];
    }
  /** Its delayed half: those same cards still in exile return together. Engine-built only. */
  | {
      op: 'returnExiledCards';
      objectIds: string[];
      /** They wait in a graveyard, and return under your control (Rescue from the Underworld). */
      fromGraveyard?: true;
      tapped?: true;
      withCounter?: string;
      /** "With a vigilance counter and a lifelink counter on it" (Gilraen). */
      withCounters?: string[];
      /** A further counter by the card type each enters as (Semester's End). */
      counterByType?: Record<string, string>;
      /** "Those creatures gain haste until end of turn" (Legion's Initiative). */
      haste?: true;
      thenIfYours?: Effect[];
    }
  | { op: 'grantUnearthToArtifactCreaturesInGraveyard'; cost: ParsedManaCost }
  | { op: 'draw'; count: Value; player?: 'controller' | 'eventPlayer' }
  /**
   * "You may play an additional land this turn" (Explore): the controller may play `count` more
   * lands this turn than the rules otherwise allow (CR 305.2). It grants the permission and
   * plays nothing; the extra plays lapse at end of turn.
   */
  | { op: 'additionalLandPlaysThisTurn'; count: Value }
  | { op: 'discard'; count: number | Value } // controller chooses cards to discard
  /**
   * "Discard two cards unless you discard an artifact card" (Thirst for Knowledge): the
   * controller either discards one card matching `filter` or discards `count` cards. `player`:
   * "that player discards two cards unless they discard a land card" (Compulsive Research).
   */
  | { op: 'discardUnlessDiscard'; count: number; filter: Selector; player?: EffectRef }
  /**
   * "You may discard a card. If you do, draw a card. If a creature card was discarded this way,
   * draw two cards instead" (Lukka, Wayward Bonder): `instead` replaces the draw count when the
   * discarded card matched its filter as it was discarded.
   */
  | {
      op: 'mayDiscardThenDraw';
      count: number;
      instead?: { filter: Selector; count: number };
    }
  /**
   * "This creature connives" (CR 701.50): draw a card, then discard a card; a nonland discard
   * puts a +1/+1 counter on the source, if it is still the same object on the battlefield.
   * `target` names another conniving permanent ("target creature you control connives",
   * Scorpion, Seething Striker), whose controller draws and discards; `count` is connive N
   * (CR 701.50d: draw N, discard N, one counter per nonland card discarded; N of 0 does nothing,
   * CR 701.50e).
   */
  | { op: 'connive'; target?: EffectRef; count?: Value }
  /** "Up to one target creature you control connives" (Unstable Experiment): a `count` slot. */
  | { op: 'conniveEachChosen'; targetSlot: number }
  /** Put a chosen number of cards from hand on top of the library, optionally ordering them. */
  | { op: 'putFromHandOnLibraryTop'; count: Value; anyOrder: boolean }
  /**
   * "Put any number of cards from your hand on the bottom of your library, then draw that many
   * cards plus one" (Valakut Awakening): the controller picks any subset of their hand, orders it
   * on the bottom (CR 401.4), then draws the number actually put there plus `extra`.
   */
  | {
      op: 'putAnyFromHandOnBottomThenDraw';
      extra: number;
      /** "You may put a card from your hand on the bottom … If you do, draw a card": at most one. */
      max?: number;
    }
  /** Discard cards using the game PRNG rather than a player choice. */
  | { op: 'discardAtRandom'; count: Value }
  /** A specified player discards; random selection uses only the seeded game PRNG. */
  | { op: 'discardTarget'; target: EffectRef; count: Value; atRandom?: true }
  /** The affected player may discard a card; otherwise they lose the specified life. */
  | { op: 'discardOrLoseLife'; target: EffectRef; amount: Value }
  | {
      op: 'millEachPlayer';
      scope: 'all' | 'opponents';
      count: Value;
      /** What follows, with X the matching cards put into a graveyard this way (Dread Summons). */
      milledX?: { filter: Selector; then: Effect[] };
    }
  /**
   * "Each player draws a card" (Faerie Mastermind), "Each opponent draws two cards": every
   * player in scope who has not lost draws, in APNAP order (CR 101.4).
   */
  | {
      op: 'eachPlayerDraws';
      scope: 'all' | 'opponents';
      count: Value;
      /** "Each player who controls a multicolored creature draws a card" (Depopulate). */
      controlling?: Selector;
      /** "Each other player draws a card" (Zenith Chronicler): all but the event player. */
      exceptEventPlayer?: true;
    }
  | { op: 'eachPlayerLosesLifeAndDraws'; amount: Value; count: Value }
  | { op: 'discardChosenPlayers'; targetSlot: number; count: Value }
  | { op: 'millAndLoseLifeChosenPlayers'; targetSlot: number; count: Value; amount: Value }
  /** Reveal a player's hand, then the resolving ability's controller chooses a matching discard. */
  | { op: 'revealHandAndDiscard'; target: EffectRef; filter: Selector }
  /**
   * "Look at target player's hand" (CR 402.3): only the controller learns the cards, as they are
   * now. Nothing is revealed, so no other player learns anything (CR 701.20a).
   */
  /** `atRandom`: "look at a card at random in target player's hand" (Urza's Bauble). */
  | { op: 'lookAtHand'; target: EffectRef; atRandom?: true }
  /**
   * "You may choose a nonland card from it. If you do, …" (Vendilion Clique, Oildeep Gearhulk),
   * "you may exile a nonland card from it until ~ leaves the battlefield" (Deep-Cavern Bat), or
   * "reveals their hand. You may cast …" (Mindclaw Shaman, `reveal`).
   */
  | {
      op: 'takeFromHand';
      target: EffectRef;
      reveal?: true;
      filter?: Selector;
      take: 'exileUntilSourceLeaves' | 'discardThenDraw' | 'bottomThenDraw' | 'castFree';
    }
  /**
   * "Look at the top card of target player's library" (Mishra's Bauble): the controller keeps
   * knowing it while it stays on top and nothing shuffles that library.
   */
  | { op: 'lookAtTopCardOf'; target: EffectRef }
  /**
   * "Return a creature card at random from your graveyard to your hand" (Haunted Fengraf): `count`
   * different matching cards, or as many as there are, picked by the game's seeded PRNG.
   */
  | {
      op: 'returnRandomFromGraveyard';
      filter: Selector;
      count: number | Value;
      to: 'hand' | 'battlefield';
      /** "If it's a creature card, put it onto the battlefield. Otherwise, …" (Deadbridge Chant). */
      battlefieldIf?: Selector;
      /** "At random from target opponent's graveyard … under your control" (Tariel). */
      target?: EffectRef;
    }
  /** "The next spell you cast this turn has convoke" (Wand of the Worldsoul). */
  | { op: 'nextSpellHasPaymentAid'; aid: 'convoke' | 'improvise' }
  /**
   * "…, attach it to a creature you control" about a card `searchLibrary` just bound (Stonehewer
   * Giant): the controller chooses among the matching permanents it can be attached to.
   */
  | { op: 'attachFoundTo'; bind: string; selector: Selector }
  /** Players choose hidden cards in APNAP order before any chosen cards are discarded. */
  | {
      op: 'discardEachPlayer';
      scope: 'all' | 'opponents';
      count: Value;
      atRandom?: true;
      drawForDiscarded?: true;
      opponentsUnableLoseLife?: Value;
      /** "For each opponent who can't, you draw a card" (Refurbished Familiar). */
      opponentsUnableDraw?: true;
      nonlandMaySatisfyCount?: true;
    }
  | { op: 'mill'; count: Value } // controller mills
  /**
   * "Mill a card. If a land card is milled this way, …" (Old Rutstein): mill `count`, then follow
   * each branch that a milled card matches.
   */
  | { op: 'millThen'; count: Value; branches: { filter: Selector; effects: Effect[] }[] }
  /**
   * "Exile the top X cards of their library. You may cast any number of spells with mana value X or
   * less from among them without paying their mana costs" (Kotis), "… then put a creature card from
   * among them onto the battlefield under your control" (Lord of the Void).
   */
  | {
      op: 'exileTopThenUse';
      /** Omitted: your library. */
      library?: EffectRef;
      count: Value;
      use: 'castFree' | 'battlefield';
      filter: Selector;
      maxManaValue?: Value;
      /** "Then put all cards exiled this way that weren't cast into your graveyard" (Epic Experiment). */
      restToGraveyard?: true;
    }
  /** "Search target opponent's library for a creature card and put that card onto the battlefield
   * under your control. Then that player shuffles." (Bribery) */
  | { op: 'searchOpponentLibraryToBattlefield'; target: EffectRef; filter: Selector }
  /** "Target player draws cards equal to half the number of cards in their library", rounded up. */
  | { op: 'drawHalfLibrary'; target: EffectRef }
  /**
   * "Whenever another nontoken creature you control dies, you may exile it. If you do, …"
   * (Nightmare Shepherd): `then` runs only if the card that creature became was exiled.
   */
  | { op: 'exileDiedTriggerObjectThen'; then: Effect[] }
  | { op: 'gainEnergy'; amount: Value }
  /** Create a player-owned emblem containing abilities but no targetable characteristics. */
  | {
      op: 'createEmblem';
      name: string;
      abilities: Ability[];
      /** "Creatures you control get +2/+2 and have flying": "you" is the emblem's owner (CR 114.2). */
      staticEffects?: StaticEffect[];
      /** "Instant and sorcery cards in your graveyard have retrace" (Wrenn and Six). */
      ruleStatics?: RuleStatic[];
      /** "Target player gets an emblem" (Rowan Kenrith): that player owns it, not the controller. */
      forPlayer?: EffectRef;
    }
  /**
   * "Whenever you gain life this turn, each opponent loses that much life" (Vizkopa Guildmage): a
   * delayed triggered ability that triggers on every such event until the turn ends (CR 603.7b).
   * `ruleStatics` is the same for a rule: "You may cast creature spells this turn as though they
   * had flash" (Winding Canyons).
   */
  | {
      op: 'thisTurnAbility';
      abilities: Ability[];
      ruleStatics?: RuleStatic[];
      /** It lasts until your next turn instead (Don't Move). */
      untilYourNextTurn?: true;
    }
  | { op: 'gainLife'; amount: Value } // controller gains
  /** "Each player gains N life", in APNAP order (CR 101.4). */
  | { op: 'eachPlayerGainsLife'; amount: Value }
  /** "Each opponent gains 1 life" (Grove of the Burnwillows), also as a mana ability's rider. */
  | { op: 'eachOpponentGainsLife'; amount: Value }
  /** "Each player loses N life", in APNAP order (CR 101.4). */
  | {
      op: 'eachPlayerLosesLife';
      amount: Value;
      /** The amount is counted for each player ("creatures they controlled", Deadly Tempest). */
      perPlayer?: true;
    }
  /**
   * "Each player looks at the top N cards of their library and may reveal a land card and/or an
   * instant or sorcery card from among them. Each player puts the cards they revealed this way
   * into their hand and the rest on the bottom of their library in a random order" (Explore the
   * Vastlands): up to one card for each of `picks`, chosen in APNAP order (CR 101.4).
   */
  | { op: 'eachPlayerLooksAtTopRevealsToHand'; count: number; picks: Selector[] }
  | { op: 'loseLife'; amount: Value } // controller loses life (not damage)
  | { op: 'loseLifeTarget'; target: EffectRef; amount: Value }
  /** "Target player draws two cards." (Sign in Blood) — the target draws, not the controller
   * (contrast `drawTargetAndController`, where both do). */
  | {
      op: 'drawTarget';
      target: EffectRef;
      count: Value;
      /** "Its controller may draw a card" (Edric): that player chooses as this resolves. */
      optional?: true;
    }
  /**
   * "Target player gains 3 life" / "Its controller gains 4 life" (Nature's Claim): a player other
   * than the ability's controller gains life (CR 119.10).
   */
  /** `onlyOpponent`: "each opponent attacking that player does the same" (Curse of Vitality). */
  | { op: 'gainLifeTarget'; target: EffectRef; amount: Value; onlyOpponent?: true }
  | {
      op: 'eachOpponentLosesLife';
      amount: Value | number;
      emptyHandOnly?: true;
      /** The amount is worked out for each opponent as `eventPlayer` (Within Range). */
      perOpponent?: true;
      /** "each opponent who has three or more poison counters" (Phyrexian Atlas). */
      minPoison?: number;
    }
  /** Damage from the source (or the `source` object, "target creature deals …") to each opponent. */
  | {
      op: 'eachOpponentDamage';
      amount: number | Value;
      source?: EffectRef;
      /** "each OTHER opponent" (Hydra Omnivore): not the player the trigger's event names. */
      exceptEventPlayer?: true;
    }
  /** "This land deals 1 damage to you" — damage from the source to its own controller. */
  | { op: 'damageController'; amount: Value | number }
  /** "It deals 5 damage to each creature without flying" — the untargeted mass form. */
  | {
      op: 'damageEach';
      selector: Selector;
      amount: Value;
      source?: EffectRef;
      exceptSource?: true;
      /** "Each other creature with the same controller" as a target dealt its own damage. */
      exceptTarget?: EffectRef;
      /**
       * "… to each other creature and each opponent" (Chandra's Ignition): the same damage, at
       * the amount read once, is also dealt to each opponent of the controller.
       */
      andEachOpponent?: true;
      /** "each tapped creature target player controls" (Rowan Kenrith): only that player's. */
      controlledBy?: EffectRef;
    }
  /** "~ deals X damage to each creature without flying AND EACH PLAYER" (Earthquake). */
  | {
      op: 'damageEachPlayer';
      amount: Value;
      source?: EffectRef;
      /** The amount is counted for each player ("the number of lands they control", Acidic Soil). */
      perPlayer?: true;
    }
  /**
   * "It deals that much damage to each other opponent" (Human Torch): the source deals `amount`
   * to each opponent of the ability's controller except the event player, the opponent it just
   * dealt combat damage to.
   */
  | { op: 'damageEachOtherOpponent'; amount: Value }
  /**
   * "Search your library for a Forest card, put it onto the battlefield" (CR 701.19). One
   * `destinations` entry per card. A stated quality permits finding nothing; an unrestricted
   * quantity must find as many as possible. `count` (Harvest Season's "up to X, where X is...") repeats
   * `destinations[0]` that many times instead of a fixed-length array, since the number of
   * cards that may be found isn't known until resolution.
   */
  | {
      op: 'searchLibrary';
      filter: Selector;
      destinations: SearchDestination[];
      count?: Value;
      differentNames?: boolean;
      /** Preserve the found cards' stable identities for later effects in this resolution. */
      bind?: string;
      /** An explicitly optional unrestricted search; stated-quality searches may always fail to find. */
      allowFailToFind?: boolean;
      /**
       * "…, reveal it, …" (CR 701.16a): each found card is shown to every player, even when its
       * destination is a hidden zone such as the hand.
       */
      reveal?: boolean;
      /**
       * "with mana value X or less" (Green Sun's Zenith): a bound read as the spell resolves
       * (CR 608.2h), added to `filter` then.
       */
      maxManaValue?: Value;
      /**
       * "with mana value equal to 1 plus the sacrificed creature's mana value" (Birthing Pod):
       * an exact mana value read as the ability resolves.
       */
      exactManaValue?: Value;
      /** "put that card onto the battlefield with an additional +1/+1 counter on it" (Neoform). */
      withCounter?: string;
      /** "That shares a creature type with the sacrificed creature" (Pyre of Heroes, CR 205.3m). */
      sharesCreatureTypeWithCostObject?: true;
      /**
       * "If that card is legendary, …" (Instrument of the Bards): what happens once a card that
       * matches was found and moved.
       */
      ifFound?: { filter: Selector; then: Effect[] };
    }
  /**
   * "You may sacrifice an artifact, creature, enchantment, land, or planeswalker. If you do, each
   * opponent may sacrifice a permanent of their choice that shares a card type with it. For each
   * opponent who doesn't, that player loses 2 life and you draw a card." (Braids, Arisen
   * Nightmare): the controller's optional sacrifice of a permanent matching `selector`; then each
   * opponent, in APNAP order (CR 101.4), chooses a permanent sharing a card type with the
   * sacrificed one as it last existed, or none. The chosen ones are sacrificed together, and each
   * opponent who did not sacrifice loses `life` and the controller draws a card.
   */
  | { op: 'sacrificeThenOpponentsShareTypeOrPunish'; selector: Selector; life: Value }
  /**
   * "Take an extra turn after this one" (Plea for Power, CR 500.7): the controller's extra turn
   * comes directly after this one, ahead of extra turns created earlier.
   */
  /** `player`: "target player takes an extra turn" (Time Warp); absent, the controller. */
  | {
      op: 'takeExtraTurn';
      player?: EffectRef;
      /** "Skip the untap step of that turn" (Savor the Moment). */
      skipsUntapStep?: true;
    }
  /**
   * "Target player skips their next untap step" (Yosei), "you skip your next two turns" (Eater of
   * Days): `player` when one is named, otherwise `scope`. Skips add up (CR 614.10).
   */
  | {
      op: 'skipNext';
      part: 'untapStep' | 'combatPhase' | 'turn';
      count: number;
      player?: EffectRef;
      scope?: 'you' | 'all' | 'opponents';
    }
  /**
   * "You may pay that much life. If you do, …" (Niv-Mizzet, Ghost Counsel): all of it or none, so
   * a player with less life can't (CR 119.4).
   */
  | {
      op: 'mayPayLifeThen';
      amount: Value;
      then: Effect[];
      /** Choosing to use the ability already was the "may" (G'raha Tia). */
      required?: true;
    }
  /** "You lose the game" (CR 104.3e), unless an effect says the player can't (Platinum Angel). */
  /** `target`: "target player loses the game" (Door to Nothingness). */
  | { op: 'loseGame'; target?: EffectRef }
  /**
   * Will of the council: "Starting with you, each player votes for A or B. If A gets more votes,
   * …. If B gets more votes or the vote is tied, …." (Plea for Power, CR 701.38). Each player
   * who has not lost votes once, in turn order starting with the controller (CR 701.38a); the
   * votes are public. `more` runs when `choices[0]` has strictly more votes, `otherwise` on any
   * other result. No extra-vote effects exist in the engine, so each player votes once.
   */
  | {
      op: 'councilVote';
      choices: [string, string];
      more: Effect[];
      otherwise: Effect[];
    }
  /**
   * Council's dilemma: the same vote, but every vote counts (Capital Punishment). Once all players
   * have voted, `perVote[0]` and then `perVote[1]` runs with X as the number of votes for that
   * choice; a choice without votes does nothing.
   */
  | { op: 'tallyVote'; choices: [string, string]; perVote: [Effect[], Effect[]] }
  /**
   * "[Player] faces a villainous choice — [A], or [B]" (CR 701.55): each opponent in turn order
   * when `target` is absent, one at a time, only those who lost at least `lostLifeAtLeast` life
   * this turn when given. That player picks an option, possible or not, and it is all done.
   */
  | {
      op: 'villainousChoice';
      target?: EffectRef;
      lostLifeAtLeast?: number;
      /** Only an opponent with the most life, your choice among several (The Master). */
      mostLife?: true;
      options: [VillainousOption, VillainousOption];
    }
  /**
   * "You may sacrifice two Foods. If you do, …. Otherwise, …" (Giant Opportunity): the controller
   * sacrifices `count` of the matching permanents they control, all at once, or none.
   */
  | {
      op: 'maySacrificeElse';
      selector: Selector;
      count: number;
      then: Effect[];
      otherwise: Effect[];
    }
  /** Follow `then` X times, each finished before the next begins (Travel Through Caradhras). */
  | { op: 'repeatX'; then: Effect[] }
  /**
   * "Search your library and/or graveyard for a creature card with mana value X or less and put
   * it onto the battlefield. If you search your library this way, shuffle." (Finale of
   * Devastation): the controller chooses which of the two zones to search, may find nothing
   * (CR 701.19b), and shuffles only when the library was searched. `maxManaValue` is read as it
   * resolves.
   */
  | {
      op: 'searchLibraryAndOrGraveyardToBattlefield';
      filter: Selector;
      /** Omitted: no bound. */
      maxManaValue?: Value;
      /** "… reveal it, and put it into your hand" (Tower Winder). */
      to?: 'hand';
    }
  /**
   * Choose a set of cards in one private-library decision, then validate the set as a whole.
   * This is distinct from repeated `searchLibrary` destinations: relations such as “share a
   * land type” constrain the final group, not each card independently.
   */
  | {
      op: 'searchLibraryGroup';
      filter: Selector;
      min: number;
      max: number;
      relation?: 'shareLandType';
      destination: SearchDestination;
      bind?: string;
    }
  /** Etali's linked per-player exile and optional free-cast sequence. */
  /**
   * "Search your library for a `<filter>` card and cast that card without paying its mana
   * cost" (Sunforger) — like `searchLibrary`, but the found card is cast for free instead of
   * moved to a zone. Does not shuffle; pair with a `shuffle` op, as every printed search does.
   */
  | { op: 'searchLibraryCastFree'; filter: Selector }
  | { op: 'scry'; count: Value | number }
  | { op: 'surveil'; count: number | Value }
  /** Choose any number of eligible players and permanents, then add one of each counter they have. */
  /** `times`: "Proliferate twice" / "Proliferate X times": that many keyword actions in a row. */
  /** `mayPhaseOut`: any of your permanents given a counter this way (Ripples of Potential). */
  | { op: 'proliferate'; times?: Value; mayPhaseOut?: true }
  /**
   * Ward's payoff (CR 702.21b): counter the spell or ability that triggered this, unless its
   * controller pays. Not `counter`, which targets — this acts on the object below it on the
   * stack, which ward's own trigger recorded.
   */
  | { op: 'counterUnlessPays'; cost: WardCost; stackObjectId: string }
  /**
   * "Counter that spell [or ability]" (Kira, Jace, Unraveler of Secrets): the object whose cast or
   * targeting caused the trigger. Bound to `counterStackObject` as the trigger is queued.
   */
  /** `unlessPays`: "… unless its controller pays {2}" (Diffusion Sliver). */
  /** `unlessDiscards`: "… unless its controller discards a card" (Reality Smasher). */
  | { op: 'counterTriggeringObject'; unlessPays?: ParsedManaCost; unlessDiscards?: true }
  | { op: 'counterStackObject'; stackObjectId: string }
  /** Equip (CR 702.6): attach the ability's source to the target permanent. */
  | { op: 'attachSelfTo'; target: EffectRef }
  /** "Attach ~ to up to one target creature you control" (Sting, Bilbo's Sword). */
  | { op: 'attachSelfToChosen'; targetSlot: number }
  /**
   * "Create a … token. When you do, …" (Forum Filibuster): the reflexive trigger (CR 603.12)
   * fires only if a token was created, and "that token" is the one this ability just created
   * (its controller picks one if a replacement made several).
   */
  | { op: 'reflexiveOnCreatedToken'; then: Ability }
  /**
   * "Return up to one target Aura or Equipment card from your graveyard to the battlefield
   * attached to that token" (Forum Filibuster): each chosen card still in the graveyard enters
   * under the ability's controller attached to the trigger object. An Aura that can't enchant it,
   * or finds it gone, stays in the graveyard (CR 303.4i); an Equipment that can't equip it enters
   * unattached (CR 301.5e).
   */
  | { op: 'returnChosenCardsAttachedTo'; targetSlot: number; to: 'triggerObject' }
  /**
   * "You may attach it to the token" (Ajani's Chosen, `requireAura` for "if that enchantment is
   * an Aura") / "attach this Aura to that creature" (Shielded by Faith): move an Aura or
   * Equipment on the battlefield onto a permanent (CR 701.3). It doesn't move where it can't be
   * attached (CR 701.3b). `createdToken` is a token this ability created; if a replacement made
   * several, the controller picks one. `optional` asks first, offering only legal hosts.
   */
  | {
      op: 'attach';
      /** `matching`: "attach those Equipment to it" (Helm of Kaldra), each one its owner's pick. */
      what: 'source' | 'triggerObject' | { matching: Selector };
      to: 'triggerObject' | 'createdToken';
      requireAura?: true;
      optional?: true;
    }
  /**
   * "Attach target Equipment you control to target creature you control" (Brass Squire): `first` is
   * attached to `second` (CR 701.3). Nothing happens if either is illegal (CR 608.2b).
   */
  | { op: 'attachTarget'; first: EffectRef; second: EffectRef }
  /** "Create a 1/1 black and green Pest creature token …" (CR 111.1). */
  | {
      op: 'createToken';
      spec: TokenSpec;
      count: Value;
      powerOverride?: number | Value;
      toughnessOverride?: number | Value;
      /** "Create N tapped … tokens" — they enter tapped, not enter then tap. */
      tapped?: boolean;
      /**
       * "Create a Clue token, a Food token, and a Treasure token" (Fae Offering): the rest of one
       * creation event, so a replacement of "one or more tokens" applies once (CR 616.1).
       */
      together?: { spec: TokenSpec; count: Value }[];
      /** "Investigate" (CR 701.16a), which "whenever you investigate" sees `count` times. */
      investigates?: true;
    }
  /**
   * Create tokens that are attacking. They were never declared as attackers (CR 506.3, 508.4): no
   * attack trigger, no attack restriction or cost applies to them. Each token's controller chooses,
   * as it enters, which opponent or planeswalker of theirs it attacks; every opponent is a
   * defending player (CR 802.2), whether or not anything attacked them yet. Outside combat, or
   * when the controller is not the attacking player, the tokens enter but never attack.
   *
   * They enter tapped ("a tapped … token that's attacking", "tapped and attacking") unless
   * `untapped` is set ("a token that's attacking", Inquisitorial Rosette).
   *
   * `player: 'eventPlayer'` makes the event player (the attacking player) the tokens' controller
   * instead of the ability's controller (Combat Calligrapher: "that attacking player creates …"),
   * and `defender: 'attackedPlayer'` names the player they attack, the one an `attackDeclared`
   * `perDefender` firing is about, instead of letting their controller choose.
   */
  | {
      op: 'createTokenAttacking';
      spec: TokenSpec;
      count: Value;
      powerOverride?: number | Value;
      toughnessOverride?: number | Value;
      player?: 'eventPlayer';
      defender?: 'attackedPlayer';
      untapped?: true;
      /** "Sacrifice them at the beginning of the next end step" (mobilize, CR 702.181a). */
      /** "Exile that token at end of combat" (Kari Zev). */
      exileAt?: 'endOfCombat';
      sacrificeAt?: 'endStep';
    }
  /**
   * Create one token already attached to an announced permanent target, to each one chosen for
   * `targetSlot`, or to `each` permanent ("for each Rat you control, create a Wicked Role token
   * attached to that Rat", Twisted Sewer-Witch): all at once.
   */
  | {
      op: 'createAttachedToken';
      spec: TokenSpec;
      target?: EffectRef;
      targetSlot?: number;
      each?: Selector;
    }
  /** Create one token for each opponent, optionally attacking that opponent. */
  | {
      op: 'createTokenForEachOpponent';
      spec: TokenSpec;
      attacking?: boolean;
      /** "...attacking that player or a planeswalker they control" (Adeline). */
      orPlaneswalker?: boolean;
    }
  | {
      op: 'createTokenForPlayer';
      target: EffectRef;
      spec: TokenSpec;
      count: Value;
      opponentsOnly?: true;
      /** "Its controller investigates" (Fateful Absence). */
      investigates?: true;
      /** "Its controller may create …" (Brood Sliver): that player chooses as this resolves. */
      optional?: true;
      tapped?: true;
      /** "The token is goaded for the rest of the game" (Nettling Nuisance), by the controller. */
      goadedForRestOfGame?: true;
    }
  /**
   * "For each creature destroyed this way, its controller creates a 4/4 … token" (Descent of the
   * Dragons, Curse of the Swine): one token for each permanent an earlier effect of this ability
   * destroyed or exiled, made by whoever controlled it then (CR 608.2h), all at once.
   */
  | {
      op: 'createTokensForRemoved';
      /**
       * `targets`: "Destroy up to one target nonland permanent. Its controller creates …" (Cavalier
       * of Dawn): one for each chosen target, whether or not it was destroyed.
       */
      how: 'destroyed' | 'exiled' | 'returned' | 'targets';
      /** "For each permanent put into a graveyard this way" (Terastodon). */
      buried?: true;
      /** "For each opponent who controlled a creature returned this way, …": this many each. */
      perOpponent?: number;
      /** "For each creature …": only those that were creatures as they left. */
      creature?: true;
      /** "… creates two 1/1 red Goblin creature tokens" for each (Mogg Infestation). */
      tokensPerObject?: number;
      spec: TokenSpec;
      creator: 'you' | 'controller';
    }
  /**
   * "For each token you control, create a token that's a copy of that permanent" (Second Harvest),
   * "for each creature token on the battlefield, its controller creates …" (Parallel Evolution).
   * The matching permanents are fixed as this resolves, and every copy enters at once.
   */
  /**
   * "Exile target nonland permanent. Each player other than its controller creates a token that's a
   * copy of it" (Fractured Identity): the copies are of the permanent as it last existed.
   */
  | { op: 'exileAndOthersCopy'; target: EffectRef }
  | {
      op: 'createTokenCopiesOfEach';
      selector: Selector;
      /** "For each of those creatures" (Hate Mirage): the chosen ones that also match. */
      targetSlot?: number;
      creator: 'you' | 'controller';
      /** "For each creature target player controls" (Clone Legion). */
      controlledBy?: EffectRef;
      exceptNonLegendary?: true;
      /** Only the permanents of the event that fired this trigger (Kambal, Profiteering Mayor). */
      eventGroup?: true;
      tapped?: true;
      /** "Tapped and attacking" (Redoubled Stormsinger). */
      attacking?: true;
      sacrificeAt?: 'endStep';
      addTypes?: string[];
      addKeywords?: KeywordAbility[];
    }
  /**
   * "Reveal the top card of your library. If it's a creature card, …. Otherwise, …." (Druidic
   * Satchel). Every branch the card matches applies in order; `elseBranch` applies when none does.
   * `put` moves the revealed card itself, and `may` asks first.
   */
  | {
      op: 'revealTopThen';
      /** "You may reveal the top card of your library." */
      optional?: true;
      /** "Look at the top card": no other player sees it (N'Yami-Class Mother Ship). */
      look?: true;
      who: 'you' | 'eventPlayer';
      branches: { filter: Selector; put?: RevealedCardMove; effects: Effect[] }[];
      elseBranch: { put?: RevealedCardMove; effects: Effect[] };
    }
  | { op: 'createTokenForEachPlayerExceptTarget'; target: EffectRef; spec: TokenSpec; count: Value }
  /** Each living opponent creates these tokens under their own control. */
  /** With `includeYou`, "each player creates a Treasure token" (Marching Duodrone). */
  | {
      op: 'eachOpponentCreatesTokens';
      spec: TokenSpec;
      count: Value;
      includeYou?: true;
      /** "Each player who controls an artifact or enchantment" (Fade from History). */
      whoControls?: Selector;
    }
  /**
   * "That player returns a land they control to its owner's hand" (Mana Breach), "each opponent
   * exiles a card from their hand" (Yarok's Fenlurker): each named player chooses `count` of their
   * own, in APNAP order, then everything chosen moves together (CR 101.4).
   */
  | {
      op: 'playersMoveChosen';
      player?: EffectRef;
      scope?: 'you' | 'all' | 'opponents';
      from: 'battlefield' | 'hand';
      filter?: Selector;
      count: number;
      to: 'hand' | 'exile';
    }
  /** Resolution-time non-target opponent choice, followed by both players creating tokens. */
  | { op: 'shareTokensWithChosenOpponent'; spec: TokenSpec; count: Value }
  /** A fresh opponent choice; both players gain life based on their own current creatures. */
  | { op: 'shareCreatureLifeWithChosenOpponent'; amount: Value }
  /**
   * "Create a token that's a copy of it, except the token isn't legendary" (Miirym).
   *
   * Copies the referent's **printed** characteristics (CR 707.2), not its current ones: a copy
   * of a pumped Dragon is not pumped, and a copy of one wearing an Equipment is unequipped.
   */
  | ({ op: 'createTokenCopyOf'; ref: EffectRef; count: Value } & TokenCopyFields)
  /**
   * Embalm and eternalize (CR 702.128a, 702.129a): "Create a token that's a copy of it, except
   * it's a white Zombie [with base power and toughness 4/4] and has no mana cost." "It" is the
   * ability's source CARD, already exiled as the cost, so the copy takes the card's printed values
   * whatever happened to the exiled card since. `setColors` replaces its colors, `addSubtypes`
   * joins its creature types, and the token has no mana cost (mana value 0).
   */
  | {
      op: 'createTokenCopyOfSourceCard';
      setColors: Color[];
      addSubtypes: string[];
      basePower?: number;
      baseToughness?: number;
    }
  /**
   * Source permanent becomes a copy of the referent's copiable values (CR 707.2): a permanent, or
   * a targeted card in a graveyard ("target permanent card in your graveyard", Shifting Woodland).
   */
  | ({ op: 'becomeCopyOf'; ref: EffectRef; untilEot?: boolean } & CopyExceptions)
  | ({
      op: 'becomeCopyOfTarget';
      target: EffectRef;
      ref: EffectRef;
      untilEot?: boolean;
      /** "… until your next turn" (Shapesharer). */
      untilNextTurn?: boolean;
    } & CopyExceptions)
  /**
   * "Each other creature you control becomes a copy of that creature" (Naga Fleshcrafter,
   * Nanogene Conversion): the permanents `selector` matches, fixed as it resolves (CR 611.2c), all
   * copying the values it had before any of them changed. `other` leaves out the copied one, which
   * otherwise becomes a copy of itself (Mirrorform), and so keeps a temporary copy's values.
   */
  | ({
      op: 'becomeCopyEach';
      selector: Selector;
      other?: boolean;
      ref: EffectRef;
      untilEot?: boolean;
    } & CopyExceptions)
  /** "Untap all lands you control" (Beledros). */
  | {
      op: 'untapEach';
      selector: Selector;
      /** "Target player untaps all basic lands they control" (Early Harvest). */
      controlledBy?: EffectRef;
    }
  /** Untap the exact permanents stored by an earlier bound effect if the condition is true. */
  | { op: 'untapBoundIf'; binding: string; condition: Condition }
  /**
   * "Gain control of all Dragons" (Karrthus, Tyrant of Jund). Every touched permanent records a
   * control-change entry, even one already answering to the same controller: an effect expiring
   * later falls back to the surviving record underneath it (`refreshControlEffects`). Each
   * entry takes a fresh effect timestamp; the permanent's own layer timestamp is untouched.
   *
   * `duration` follows `gainControlTarget` (omitted = permanent). `untap`/`grantHaste` are the
   * generic “gain control, untap them, give them haste until end of turn” riders (Mob Rule,
   * Reins of Power style): the FROZEN CR 611.2c set is captured before any control changes and
   * all three clauses apply to that same set.
   */
  | {
      op: 'gainControl';
      selector: Selector;
      /** "All lands target player controls" (Gilt-Leaf Archdruid): limits `selector` to that player. */
      controlledBy?: EffectRef;
      duration?: GainControlIRDuration;
      untap?: true;
      grantHaste?: true;
    }
  /** "Return target Dragon permanent card from your graveyard to the battlefield" (Bladewing). */
  | {
      op: 'graveyardToBattlefield';
      target: EffectRef;
      /** "under its owner's control" (Gift of Immortality); the ability's controller otherwise. */
      under?: 'owner';
      /** "When you do, …" (Back for More): reflexive, with the returned permanent as its object. */
      then?: Ability;
      gainsHaste?: true;
      /** What the rest of the ability says about the permanent it put there (Whip of Erebos). */
      stay?: TemporaryStay;
      /** "… to the battlefield tapped" (Undergrowth Recon). */
      tapped?: true;
      /** "… tapped and attacking" (Alesha), whoever its controller chooses (CR 508.4). */
      attacking?: true;
      /** "… with a finality counter on it" (From the Rubble): it enters with that counter. */
      withCounter?: string;
      /** "… with a hexproof counter and an indestructible counter on it" (Perennation). */
      entersWith?: { counter: string; count: number }[];
      /** "If a creature enters this way, it enters with an additional +1/+1 counter" (Recommission). */
      counterIfCreature?: true;
      /** "If a Hero enters this way, it enters with an additional +1/+1 counter" (Living Laser). */
      counterIfMatching?: Selector;
      /** "If it's an Angel, put two +1/+1 counters on it" (Defy Death), once it is there. */
      thenCounters?: { counter: string; count: number; matching?: Selector };
      /** What each becomes as it enters: "It's a black Zombie in addition to its other … types". */
      becomes?: CharacteristicChange[];
    }
  /**
   * "Put target creature card from a graveyard onto the battlefield under your control. You
   * lose life equal to its mana value." (Reanimate) — combined into one effect rather than a
   * `graveyardToBattlefield` followed by a `loseLife` reading `manaValueOfTarget`, because
   * `manaValueOfTarget` only ever searches the BATTLEFIELD: the card has no mana value the
   * engine can read once it's already been moved, and it isn't on the battlefield yet before
   * the move. Reading it while the card is still located, then moving it, is the only order
   * that works — the same reason `destroyAndCreateTokenForController` is one effect instead of
   * two (Beast Within).
   */
  | { op: 'reanimateAndLoseLife'; target: EffectRef }
  /** "Return target Dragon creature card from your graveyard to your hand" (Haven). */
  | {
      op: 'graveyardToHand';
      target: EffectRef;
      /** "And all other cards with the same name as that card" (Echoing Return). */
      sameNameCards?: true;
    }
  /** Put target card from your graveyard on top of your library. */
  | { op: 'graveyardToLibraryTop'; target: EffectRef }
  /**
   * "You may cast target instant card from your graveyard without paying its mana cost. If that
   * spell would be put into your graveyard, exile it instead." (Torrential Gearhulk): cast during
   * resolution (CR 608.2g); `exileInstead` is the replacement on the spell it makes.
   */
  /** `'instantOrSorcery'`: only such a spell is exiled instead (Scholar of the Lost Trove). */
  | {
      op: 'castTargetFromGraveyardFree';
      target: EffectRef;
      exileInstead?: true | 'instantOrSorcery';
      optional?: true;
    }
  /**
   * "Target instant or sorcery card in your graveyard gains flashback until end of turn. The
   * flashback cost is equal to its mana cost." (Snapcaster Mage, CR 702.34).
   */
  | { op: 'grantFlashbackUntilEot'; target: EffectRef }
  /**
   * "Target creature card in your graveyard gains embalm until end of turn. The embalm cost is
   * equal to its mana cost" (Cursecloth Wrappings, CR 702.128a).
   */
  | { op: 'grantEmbalmUntilEot'; target: EffectRef }
  /**
   * "Until end of turn, each creature card in your graveyard gains "Escape—{3}{B}, Exile four
   * other cards from your graveyard"" (The Grim Captain's Locker): the cards there now (CR 611.2c).
   */
  | {
      op: 'grantEscapeUntilEotEach';
      selector: Selector;
      cost: ParsedManaCost;
      exileOthers: number;
    }
  /**
   * "Until end of turn, you may cast creature spells from your graveyard by foraging in addition
   * to paying their other costs. If you cast a spell this way, that creature enters with a
   * finality counter on it" (Osteomancer Adept).
   */
  | { op: 'castFromGraveyardByForagingUntilEot'; filter: Selector; entersWithCounter: string }
  /** "Each instant and sorcery card in your graveyard gains flashback …" (Past in Flames). */
  | { op: 'grantFlashbackUntilEotEach'; selector: Selector }
  /** "Put target card from your graveyard on the bottom of your library" (Mistveil Plains). */
  | { op: 'graveyardToLibraryBottom'; target: EffectRef }
  /** "Return target creature to its owner's hand" — the general permanent-to-hand bounce. */
  | {
      op: 'returnToHand';
      target: EffectRef;
      /**
       * "If you controlled that permanent, draw a card" (Boomerang Basics): run when the returned
       * permanent was controlled by this ability's controller as it left.
       */
      ifYouControlled?: Effect[];
      /** "…and all other permanents with the same name as that permanent" (Echoing Truth). */
      sameNameAlso?: SameNameAlso;
    }
  /** Return one permanent matching a selector; used by bounce lands' mandatory ETB. */
  | {
      op: 'returnOneToHand';
      selector: Selector;
      /** "If another Desert was returned this way, …" (Arid Archway): as it last was. */
      ifReturned?: { filter: Selector; then: Effect[] };
    }
  /**
   * "Sacrifice it unless you return an untapped Plains you control to its owner's hand" (Karoo),
   * "…unless you tap an untapped permanent you control" (Command Bridge). The controller chooses
   * on resolution: return (or tap) one matching permanent, or let the source be sacrificed. Doing
   * it is optional even when possible, and with no matching permanent the source is sacrificed.
   * `exileWithSource` is champion's "unless you exile another Elf you control" (CR 702.72a), the
   * card linked to the source for `returnExiledWithSource`.
   */
  | {
      op: 'sacrificeSelfUnless';
      action: 'returnToHand' | 'tap' | 'exileWithSource';
      selector: Selector;
    }
  /**
   * "Put a/any number of `<filter>` cards from your hand onto the battlefield" — Broodcaller
   * Scourge's single bounded pick and Last March of the Ents' unbounded "any number" share one
   * op because both are the same decision loop, asked once or repeated to a decline.
   */
  /**
   * "Mill five cards, then return a creature card milled this way to your hand" (Zoological
   * Study): mill `count`, then return one card matching `filter` from among the milled cards still
   * in the graveyard they went to. Mandatory when one exists (CR 701.17c follows a milled card).
   */
  | {
      op: 'millThenReturnMilledCard';
      count: number | Value;
      filter: Selector;
      /** "… from among them onto the battlefield" (Mole Module) rather than into your hand. */
      to?: 'battlefield';
      /** "You may put … from among them": the pick may be declined. */
      optional?: true;
      /** "You may pay {1} and 3 life. If you do, …" (Ripples of Undeath): asked after the mill. */
      mayPay?: { cost: ParsedManaCost; life: number };
      /**
       * "If you don't, put a +1/+1 counter on this creature" (Ainok Wayfarer): run when no card
       * was put into the hand, declined or with none to pick.
       */
      otherwise?: Effect[];
      /** "Any number of … cards from among them" (Nashi), or every one of them (Gleam of Death). */
      pick?: 'any' | 'all';
      /** "A Saga card and/or a land card" (Eivor): at most one card for each. */
      oneEach?: Selector[];
      /** "If you put a Town card into your hand this way, …" (Town Greeter); `else` when not. */
      ifPut?: { filter: Selector; then: Effect[]; else?: Effect[] };
    }
  | {
      op: 'handToBattlefield';
      filter: Selector;
      /** "with mana value less than or equal to that damage" (Broodcaller). Omitted ⇒ unbounded. */
      maxManaValue?: Value;
      /** "with mana value equal to the number of charge counters on this artifact" (Aether Vial). */
      exactManaValue?: Value;
      count: 'one' | 'any';
      /** "…onto the battlefield tapped" (Lessons from Life). */
      tapped?: true;
      /** "… tapped and attacking" (Preeminent Captain), whoever its controller chooses. */
      attacking?: true;
      /** "… and attach this Equipment to it" (Deathrender): the source to the card put there. */
      attachSource?: true;
      /** "… that shares a creature type with each creature tapped this way" (Cryptic Gateway). */
      sharesTypeWithEachTapped?: true;
      /** "A land card from your hand or graveyard" (Dread Tiller). */
      orGraveyard?: true;
      /** "… attached to ~" (Danitha, New Benalia's Light). */
      attachedToSource?: true;
      /** "… attached to it" (Holy Avenger): the trigger's creature. */
      attachedToTriggerObject?: true;
      /** What the rest of the ability says about each card it put there (Sneak Attack). */
      stay?: TemporaryStay;
    }
  /**
   * "Look at the top eight cards of your library. You may put a Dragon creature card from among
   * them onto the battlefield. Put the rest on the bottom of your library in a random order."
   *
   * One op rather than three, because the three sentences are not independent: the second and
   * third both act on the set the first revealed, which nothing in the IR carries between ops.
   */
  | {
      op: 'lookAtTopN';
      count: number | Value;
      /** What may be taken from among them, and where it goes. Optional — "you may". */
      mayPut?: {
        filter: Selector;
        destination: SearchDestination;
        /** Publicly reveal only the chosen card before moving it (CR 701.16). */
        reveal?: true;
        /** After putting Equipment onto the battlefield, optionally attach it to your creature. */
        attachEquipment?: true;
        /** "Put one of them into your hand": a matching card must be taken, with no decline. */
        required?: true;
        /**
         * "Put two of them into your hand" (Stock Up): that many picks, hand destination only. With
         * `pick: 'any'`, the most that may be taken ("up to two land cards", Expand the Sphere).
         */
        count?: number | Value;
        /**
         * `any`: any number of matching cards, chosen and then moved together (Genesis Wave).
         * `all`: every matching card, with no choice (Mulch, Goblin Ringleader).
         */
        pick?: 'any' | 'all' | 'oneEach';
        /** "with mana value X or less": an upper bound read as the effect resolves. */
        /** "… tapped and attacking" (Jet, Rebel Leader), whoever its controller chooses. */
        attacking?: true | 'eventPlayer';
        /** What else is said about a card put onto the battlefield (Winota, Arthur). */
        stay?: TemporaryStay;
        /** "An Angel card, a Demon card, and/or a Dragon card" (Kaalia): at most one for each. */
        oneEach?: Selector[];
        /** "That shares a creature type with that creature" (Conjurer's Mantle). */
        sharesTypeWithEventObject?: true;
        maxManaValue?: Value;
      };
      /**
       * Where everything not taken ends up; `graveyard`: "and the rest into your graveyard".
       * The single-card forms: `hand` / `bottom` ("otherwise, put that card into your hand",
       * Coiling Oracle), and `mayHand` / `mayGraveyard` / `mayBottom` ("if you don't put the card
       * onto the battlefield, you may put it into your graveyard", Risen Reef), where a card the
       * player keeps stays on top.
       */
      rest:
        | 'bottomRandom'
        | 'topAnyOrder'
        | 'bottomAnyOrder'
        | 'graveyard'
        | 'hand'
        | 'bottom'
        | 'mayHand'
        | 'mayGraveyard'
        | 'mayBottom'
        /** "Then shuffle the rest into your library" (Genesis Hydra). */
        | 'shuffle';
      /** "Reveal the top card" rather than look: every looked-at card is shown (CR 701.16). */
      revealAll?: true;
      /** "If you don't, put a card from among them into your hand" (Planar Genesis). */
      elseOneToHand?: true;
      /** "If you didn't put a card into your hand this way, …" (Contagious Vorrac). */
      /** "If you put fewer than two lands …" (Expand the Sphere): `then` with X as the difference. */
      shortfall?: { of: number; then: Effect[] };
      ifNonePut?: Effect[];
      /** After replacing the looked-at cards, offer to shuffle the whole library. */
      mayShuffle?: true;
    }
  /** "Destroy all Dragon creatures" (Crux of Fate) — the untargeted mass form of `destroy`. */
  | ({
      op: 'destroyEach';
      selector: Selector;
      /** `creatures`: only the creatures among them can't be (Catastrophe's lands). */
      cantRegenerate?: boolean | 'creatures';
      /** "Create X … tokens. … destroy all other creatures" (Martial Coup): spares those tokens. */
      exceptCreatedThisWay?: true;
    } & MassLimits)
  /**
   * "3 damage to each of up to two other targets" (Drakuseth, Maw of Flames) — a FIXED amount
   * dealt independently to every object chosen in a variable-count slot (`TargetSpec.count`).
   * Distinct from `dealDamageDivided`: here each chosen target gets the full `amount`, not a
   * share of a total.
   */
  | {
      op: 'dealDamageEachChosen';
      targetSlot: number;
      amount: Value;
      /** The creature that deals it, when that isn't this source (Spinning Wheel Kick). */
      source?: EffectRef;
    }
  /**
   * "Return up to two other target nonland permanents to their owners' hands" (Marang River
   * Regent) — the return-to-hand analog of `dealDamageEachChosen`: every object chosen in a
   * variable-count slot is returned independently, no shared total to divide.
   */
  | {
      op: 'returnToHandEachChosen';
      targetSlot: number;
      /** "Draw a card for each card returned to your hand this way" (Paradoxical Outcome). */
      drawForYours?: true;
      /** "If it was a token, draw a card" (Sunpearl Kirin). */
      ifToken?: Effect[];
    }
  /** "Transform all Humans" (Moonmist): the ones that can, at the same time. */
  | { op: 'transformEach'; selector: Selector }
  /** "This creature becomes prepared" (CR 722.3a, 722.3c). */
  /** `target`: "target creature becomes prepared" (Skycoach Waypoint). */
  | { op: 'becomePrepared'; target?: EffectRef }
  /**
   * "This Saga gains '{T}: Add {C}.'" (Urza's Saga): the source permanent gains the ability for
   * as long as it remains that object (CR 611.2c, 400.7). Exactly one of the two is set.
   */
  | { op: 'sourceGainsAbility'; manaAbility?: ManaAbilitySpec; activatedAbility?: ActivatedAbility }
  | { op: 'putCountersEachChosen'; targetSlot: number; counter: string; count: Value | number }
  | { op: 'grantKeywordEachChosenUntilEot'; targetSlot: number; keyword: KeywordAbility }
  /** "Each of those creatures gains persist until end of turn" (Cauldron of Souls). */
  | { op: 'grantAbilityEachChosenUntilEot'; targetSlot: number; ability: Ability }
  /** "Up to two target creatures each get +2/+2 until end of turn" (Quickbeam). */
  | {
      op: 'pumpEachChosenUntilEot';
      targetSlot: number;
      power: Value | number;
      toughness: Value | number;
    }
  /**
   * "One or two target creatures can't block this turn" (Untimely Malfunction): every creature
   * chosen in the count slot that is still a legal target can't block until the turn ends.
   */
  | { op: 'cantBlockEachChosenThisTurn'; targetSlot: number }
  /** "Double the number of each kind of counter on any number of target permanents" (The Thing). */
  | { op: 'doubleCountersEachChosen'; targetSlot: number }
  /** "… and up to one other target creature you control can't be blocked this turn" (Lockjaw). */
  /** `exceptBy`: "… except by creatures with haste" (Agility Bobblehead). */
  | { op: 'cantBeBlockedEachChosen'; targetSlot: number; exceptBy?: Selector }
  | { op: 'untapUpTo'; selector: Selector; max: number | Value }
  | {
      op: 'exileEachChosen';
      targetSlot: number;
      /** "And that player gains life equal to its power" (Luminate Primordial). */
      controllersGainPower?: true;
    }
  /**
   * "Destroy up to N target …" — destroy each object chosen for a variable-count target slot
   * (possibly none), skipping any that became illegal (CR 608.2b).
   */
  | { op: 'destroyEachChosen'; targetSlot: number }
  /**
   * "Tap up to one target creature and goad it" (Killian, Decisive Mentor): each legal chosen
   * creature becomes tapped and is goaded by this ability's controller (CR 701.15a).
   */
  | { op: 'tapAndGoadEachChosen'; targetSlot: number }
  /** "Tap up to one target creature" (High-Speed Hoverbike): each legal chosen permanent taps. */
  | { op: 'tapEachChosen'; targetSlot: number }
  /** "Untap X target lands" (Candelabra of Tawnos). */
  | { op: 'untapEachChosen'; targetSlot: number }
  /** "Gain control of X target creatures and/or planeswalkers" (Mass Manipulation), for good. */
  | {
      op: 'gainControlEachChosen';
      targetSlot: number;
      /** "… until end of turn. Untap those creatures. They gain haste …" (Mass Mutiny). */
      duration?: GainControlIRDuration;
      untap?: true;
      grantHaste?: true;
      /** "Target player gains control of …" (Domineering Will): that player rather than you. */
      newController?: EffectRef;
      /** "They block this turn if able." */
      mustBlock?: true;
    }
  | {
      op: 'blinkEachChosen';
      targetSlot: number;
      returnUnder: 'owner' | 'sourceController';
    }
  /** Untap both groups, then freeze both current creature sets and swap control with haste. */
  | { op: 'swapCreatureControlUntilEot'; target: number }
  | { op: 'exileTargetGraveyardAndBuffIfCreature'; targetSlot: number }
  /**
   * "Exile [up to one] target card from a graveyard. If a creature card is exiled this way, …"
   * (Raven Eagle, Deathgorge Scavenger): `target`, or `targetSlot` for "up to one".
   */
  | {
      op: 'exileCardThenByType';
      target?: EffectRef;
      targetSlot?: number;
      branches: { filter: Selector; effects: Effect[] }[];
    }
  | {
      op: 'pumpTargetPlayerCreaturesUntilEot';
      targetSlot: number;
      power: number;
      toughness: number;
    }
  | { op: 'untapTargetPlayerCreatures'; targetSlot: number }
  /** `mayCast`: you may cast it while it stays exiled, with mana of any type (Hostage Taker). */
  | { op: 'exileUntilSourceLeaves'; targetSlot: number; mayCast?: true }
  | { op: 'exileEachChosenUntilSourceLeaves'; targetSlot: number }
  | { op: 'destroyTargetAndControllerMaySearchBasicTypedLand'; target: EffectRef }
  | { op: 'exileCreatureAndControllerSearchBasicLand'; target: EffectRef }
  | { op: 'exileEachCreatureAndControllersSearchBasicLands'; selector: Selector }
  /** Remove a target, then let its controller search for a basic land (Path/Trophy). */
  | {
      op: 'removeTargetAndControllerMaySearchBasicLand';
      target: EffectRef;
      action: 'destroy' | 'exile';
      entersTapped: boolean;
    }
  /** `count`: "Populate X times" (Full Flowering), each one after the last. */
  | { op: 'populate'; count?: Value }
  /**
   * "Choose up to one creature. Destroy the rest." (Duneblast), "Each player chooses a creature
   * they control. Destroy the rest." (Divine Reckoning), "Choose a creature at random, then
   * destroy the rest" (Last One Standing). `selector` is the group; the choices are made in turn
   * order (CR 101.4) and target nothing.
   */
  | {
      op: 'destroyAllButChosen';
      selector: Selector;
      chooser: 'you' | 'eachPlayer' | 'random';
      /** "Choose up to two creatures" (Mount Doom); one per chooser when absent. */
      upTo?: number;
      /** "Return all … not chosen this way to their owners' hands" (Consuming Tide). */
      how?: 'returnToHand';
    }
  /**
   * "If that creature would die this turn, exile it instead" (Bleed Dry): a replacement effect on
   * that object for the rest of the turn (CR 614.1a).
   */
  | { op: 'exileIfWouldDieThisTurn'; target: EffectRef }
  /**
   * "If a creature dealt damage this way would die this turn, exile it instead" (Anger of the
   * Gods): the creatures, or permanents, this ability's damage was dealt to.
   */
  | { op: 'exileDamagedIfWouldDieThisTurn'; what: 'creature' | 'permanent' }
  /**
   * "Choose a creature type. <effects>" (Kindred Dominance): the controller names a creature type
   * as the spell resolves, then `then` runs with every "of the chosen type" bound to it.
   */
  | {
      op: 'chooseCreatureTypeThen';
      /** "Each player chooses a creature type" (Harsh Mercy): `then` reads any type chosen. */
      who?: 'eachPlayer';
      then: Effect[];
    }
  /**
   * "X damage divided as you choose among any number of target creatures…" (Ureni, the Song
   * Unending) — CR 601.2d: the division is chosen at announcement, alongside the targets
   * themselves (every target must receive at least 1), and replayed unchanged at resolution —
   * the same "announce once, replay identically" shape `announcedX` already uses. The chosen
   * split rides on `EngineStackObject.divisionAmounts`.
   */
  | {
      op: 'dealDamageDivided';
      targetSlot: number;
      total: Value;
      /**
       * "Tap each creature dealt damage this way. Players dealt damage this way can't cast
       * noncreature spells this turn" (Aurelia's Fury).
       */
      stunsDamaged?: true;
    }
  /**
   * "Distribute four +1/+1 counters among any number of target creatures you control" (Verdurous
   * Gearhulk): divided at announcement like divided damage (CR 601.2d); an illegal target's share
   * is lost.
   */
  /** `upTo`: "distribute up to that many" (Lathiel). */
  | { op: 'putCountersDivided'; targetSlot: number; counter: string; total: Value; upTo?: true }
  /**
   * "Any opponent may sacrifice a creature of their choice. If a player does, …" (Desecration
   * Demon): each opponent in turn order may, even after another did; `then` runs once.
   */
  | { op: 'anyOpponentMaySacrifice'; filter: Selector; then: Effect[] }
  /**
   * "Each player may put an artifact, creature, enchantment, or land card from their hand onto the
   * battlefield" (Show and Tell): chosen in turn order, then all put there together under their
   * owners' control. `player` is one named player instead of a group; `any` is any number of cards.
   */
  | {
      op: 'playersPutFromHand';
      scope?: 'all' | 'opponents';
      player?: EffectRef;
      filter: Selector;
      count: 'one' | 'any';
    }
  /**
   * "Ferocious — if you control a creature with power 4 or greater, `<do this>` instead"
   * (Stubborn Denial) — the smallest general shape that composes two already-tested effect
   * lists, rather than a card-specific op. `condition` is read at RESOLUTION (its board state
   * must be current then, not at announcement).
   */
  | {
      /**
       * "You gain 1 life if this is the first time this ability has resolved this turn. If it's
       * the second time, draw a card." (Belladonna Took) / "scry 1. If this is the second time
       * …, draw a card instead." (Rumor Gatherer): counts this resolution, then runs the case
       * for that count, or `otherwise`. `key` names the ability within its card.
       */
      op: 'byResolutionCountThisTurn';
      key: string;
      cases: { n: number; effects: Effect[]; description?: string }[];
      otherwise: Effect[];
    }
  | {
      op: 'conditionalEffect';
      condition: Condition;
      then: Effect[];
      else: Effect[];
      /**
       * "If a creature is dealt damage this way" (Provoke the Trolls) — check `condition`
       * (typically `triggerObjectMatches`) against this resolved target instead of the ambient
       * trigger object, for a spell/ability whose own announced target is what needs checking.
       */
      checkTarget?: EffectRef;
    }
  /**
   * "Counter target spell unless its controller pays `<cost>`" (Stubborn Denial's base mode).
   * Unlike ward's `counterUnlessPays`, which acts on the object below it on the stack (recorded
   * by id because ward's trigger is never targeted), this reads its OWN ability's `target`
   * slot — an ordinary, announced target.
   */
  | {
      op: 'counterUnlessControllerPays';
      target: number;
      cost: ParsedManaCost;
      /**
       * Generic mana known only on resolution, added to `cost`: "pays {X}, where X is the
       * greatest power among creatures you control" (Spell Rupture), "pays {1} for each card in
       * your graveyard" (Countervailing Winds), "{2} plus an additional {1} for each Faerie you
       * control" (Spell Stutter).
       */
      genericValue?: Value;
      /** "If that spell is countered this way, exile it instead…" (Syncopate, No More Lies). */
      exileIfCountered?: true;
      /**
       * "If they do, surveil 2" (Don't Make a Sound): done by this spell's controller only when
       * the countered spell's controller paid (an uncounterable spell's controller pays nothing).
       */
      ifPaid?: Effect[];
      /**
       * "If that player doesn't, they tap all lands with mana abilities they control and lose all
       * unspent mana" (Power Sink).
       */
      elseTapsLands?: true;
    }
  /**
   * Execute `then` unless the designated player pays the cost (for example, Rhystic Study).
   *
   * `genericValue` is Esper Sentinel's "pays {X}, where X is this creature's power" — generic
   * mana whose amount is only known at resolution, ADDED to whatever `cost` prints. It is a
   * separate field rather than a `Value`-typed `cost` because every other user of this op pays
   * a printed cost, and `ParsedManaCost` is the shape `canPay` and `payManaCost` both take.
   *
   * `payer: 'eventObjectController'` asks the CURRENT controller of the exact original event
   * permanent — once it has departed, the controller it last had (departure LKI, CR 608.2h),
   * never the ability's `eventPlayer` and never a blinked new incarnation. It is only valid
   * with an owning permanent event-object scope (a non-self trigger subject); a payer who has
   * left the game cannot pay, so the unpaid branch runs with no prompt (CR 800.4).
   */
  | {
      op: 'unlessPays';
      payer: 'eventPlayer' | 'controller' | 'eventObjectController' | 'targetController';
      /** The permanent whose controller may pay, for `targetController` (Erratic Portal). */
      target?: EffectRef;
      cost: ParsedManaCost;
      /** "Discard a card unless you waterbend {2}" (Waterbending Lesson). */
      aid?: ManaPaymentAid;
      genericValue?: Value;
      then: Effect[];
    }
  /**
   * "Add X mana in any combination of colors" (Klauth) — mana entering the pool from a
   * RESOLVING ability rather than an activation (CR 605 vs the stack). One color decision per
   * mana produced: a player choosing red, red, then blue for three mana ends up with exactly
   * the pool a single "distribute" choice would give, so asking per-mana is not a rules
   * deviation, only a different (and much simpler) decision shape.
   */
  | {
      op: 'addMana';
      amount: Value;
      colors: 'any' | (Color | 'C')[];
      /** Fixed symbols, e.g. Savage Ventmaw's {R}{R}{R}{G}{G}{G}; no color choice. */
      fixedSymbols?: (Color | 'C')[];
      /** "Spend this mana only to cast spells" — rides on the mana produced (CR 106.6). */
      restriction?: ManaRestriction;
      /**
       * "Until end of turn, you don't lose this mana as steps and phases end." `'combat'`: only
       * until end of combat (firebending, CR 702.189a).
       */
      persistent?: boolean | 'combat';
      /** "Add X mana of any one color" (Food Chain): one choice for all of it. */
      oneColor?: true;
      /**
       * "that player adds {G}{G}" (Eladamri's Vineyard): the trigger's event player gets it.
       * `chosenOpponent`: an opponent chosen as the ability resolves (Victory Chimes).
       */
      player?: 'eventPlayer' | 'chosenOpponent';
      /** "Target player adds …" (Radiant Lotus), the color chosen by this ability's controller. */
      targetPlayer?: EffectRef;
    }
  | {
      op: 'registerDelayedTrigger';
      when: TriggerWhen;
      ability: Ability;
      expiry: 'endStep' | 'cleanup' | 'onFire';
      target?: EffectRef;
      controller?: 'source' | 'targetController';
      /** Player referenced as `eventPlayer` when the delayed ability resolves. */
      affectedPlayer?: 'sourceController' | 'targetController' | 'activePlayer';
      /**
       * Remember the permanent itself rather than its card: if it leaves the battlefield before
       * the delayed ability resolves, it is a new object and the effect does nothing (CR 400.7).
       */
      sameObject?: true;
      /** "When … is put into your graveyard" (Saffi): only if the controller owns it. */
      ownedByYou?: true;
      /** "your next upkeep": only the controller's own step fires it (`DelayedTrigger.player`). */
      player?: 'you';
    }
  | { op: 'commandZoneToBattlefield'; target: EffectRef; entersHaste?: boolean }
  /**
   * "Put your commander into your hand from the command zone" (Command Beacon) — a way OUT of
   * the command zone, and the reason the card exists: it dodges the CR 903.8 commander tax by
   * letting the commander be cast from hand instead.
   */
  /** `andGraveyard`: "from the command zone and from your graveyard" (Campfire). */
  | { op: 'commandZoneToHand'; andGraveyard?: true }
  | { op: 'returnToCommandZone'; target: EffectRef }
  | { op: 'grantAbilityUntilEot'; target: EffectRef; ability: Ability }
  | { op: 'grantHasteOnResolution'; target: EffectRef }
  | { op: 'goad'; target: EffectRef }
  /** "Up to three target creatures … Goad them." (Coronation of Chaos): a `count` slot. */
  | { op: 'goadEachChosen'; targetSlot: number }
  /**
   * "You choose which creatures attack this turn. You choose which creatures block this turn and
   * how those creatures block" (Master Warcraft): until the end of the turn the effect's
   * controller chooses the set of attackers and every defending player's blocks, though the
   * attacking player still chooses what each attacker attacks and pays its costs.
   */
  /** `blocksOnly`: "you choose which creatures block this combat and how" (Odric). */
  | { op: 'chooseAttackersAndBlockers'; blocksOnly?: true }
  /**
   * "Until your next turn, creatures your opponents control attack each combat if able and attack
   * a player other than you if able" (Kardur), "target creature attacks that player each combat if
   * able until the end of your next turn" (Silver Surfer). A rules modification, not a goad
   * status (CR 611.2c): `target` names a fixed object; `selector` is read live relative to the
   * ability's controller, so creatures that arrive later are covered too.
   */
  | {
      op: 'addAttackRequirement';
      target?: EffectRef;
      selector?: Selector;
      requirements: AttackRequirementSpec[];
      duration: 'untilYourNextTurn' | 'endOfYourNextTurn' | 'thisTurn' | 'duringTheirNextTurn';
      /**
       * "you" in the selector is the player whose turn it is as this resolves (`activePlayer`), or
       * the player involved in the firing event (`eventPlayer`), not the controller. For
       * `duringTheirNextTurn` it is also the player whose next turn it lasts through.
       */
      relativeTo?: 'activePlayer' | 'eventPlayer';
      /** "each creature target player controls" during that player's next turn (Rowan Kenrith). */
      relativeToPlayer?: EffectRef;
      /**
       * `you`: "can't attack you or planeswalkers you control", the controller and what they
       * control. `anyone`: "can't attack" at all (Twisted Caverns).
       */
      cantAttack?: 'you' | 'anyone';
    }
  /**
   * "That player may draw a card. If they do, …" (Willie Lumpkin): the event player chooses, and
   * `then` resolves only if they chose to draw.
   */
  | { op: 'eventPlayerMayDraw'; then: Effect[] }
  /**
   * "Each player may draw a card, then each player who drew a card this way gains 1 life" (Kwain):
   * every player chooses in APNAP order, then those cards are drawn, then the life is gained.
   */
  | {
      op: 'eachPlayerMayDraw';
      drewGainLife?: Value;
      /** "Each of that player's opponents may draw a card" (Heartwood Storyteller). */
      exceptEventPlayer?: true;
    }
  /** "Exile any number of target players' graveyards" (Stonespeaker Crystal). */
  | { op: 'exileChosenPlayersGraveyards'; targetSlot: number }
  /** "Target player exiles a card from their graveyard" (Scrabbling Claws): that player chooses. */
  | { op: 'targetPlayerExilesFromGraveyard'; target: EffectRef }
  /** "Target creature's owner shuffles it into their library" (Ominous Cemetery). */
  | {
      op: 'shuffleTargetIntoLibrary';
      target: EffectRef;
      /** "Then that player discovers X, where X is its mana value" (Zoyowa's Justice). */
      ownerDiscovers?: true;
      /** "Then draws two cards" (Oblation): the permanent's owner. */
      ownerDraws?: number;
      /** "Then faces a villainous choice" (This Is How It Ends): with the owner as `eventPlayer`. */
      ownerThen?: Effect[];
    }
  /**
   * Partner with (CR 702.124j): "target player may search their library for a card named
   * [name], reveal it, put it into their hand, then shuffle."
   */
  | { op: 'targetPlayerMaySearchNamed'; target: EffectRef; name: string }
  /**
   * "Until your next turn, those creatures can't block" (Taunt from the Rampart): the creatures
   * matching `selector` as this resolves, a fixed set (CR 611.2c).
   */
  | { op: 'cantBlockEach'; selector: Selector; duration: 'untilYourNextTurn' }
  /**
   * "Creatures your opponents control can't block this turn" (Hazardous Blast), "Creatures
   * without flying can't block this turn" (Fire of Orthanc): a rule for the rest of the turn that
   * also covers creatures arriving later (CR 611.2c), unlike a locked set.
   */
  | { op: 'cantBlockThisTurnRule'; selector: Selector }
  /** "Target creature can't attack or block this turn" (Endbringer). */
  | { op: 'cantAttackOrBlockThisTurn'; target: EffectRef }
  /**
   * "Remove target attacking creature you control from combat and untap it" (Reconnaissance,
   * CR 506.4).
   */
  | { op: 'removeTargetFromCombat'; target: EffectRef; untap?: true }
  /** "Target creature can't be blocked this turn except by creatures with haste" (Gingerbrute). */
  /** `selector`: each permanent it names as this resolves (Legion Loyalist, CR 611.2c). */
  | {
      op: 'cantBeBlockedExceptByThisTurn';
      target?: EffectRef;
      selector?: Selector;
      onlyBy: Selector;
    }
  /** "Target spell can't be countered" (Vexing Shusher). */
  | { op: 'spellCantBeCountered'; target: EffectRef }
  /** "The next spell you cast this turn can't be countered" (Mistrise Village). */
  /** `filter`: "the next instant or sorcery spell" (Overmaster). */
  /** `withCounter`: "that creature enters with an additional +1/+1 counter" (Savage Summoning). */
  | { op: 'nextSpellCantBeCountered'; filter?: Selector; withCounter?: string }
  /** "Enchanted creature phases out" (Vanishing). */
  | { op: 'phaseOutTarget'; target: EffectRef }
  /**
   * "Until your next turn, each player may attack only the nearest opponent in the last chosen
   * direction and planeswalkers controlled by that opponent" (Teyo's −2, after its left/right
   * choice). It replaces any earlier effect of the same card.
   */
  | {
      op: 'limitAttacksToNearestOpponent';
      direction: 'left' | 'right';
      duration: 'untilYourNextTurn';
    }
  /**
   * "Until your next turn, creatures can't attack you or planeswalkers you control unless their
   * controller pays 2 life for each of those creatures" (Sivitri, Dragon Master's +1): a tax in
   * life, paid by the attacking player for each creature attacking this ability's controller or a
   * planeswalker they control (CR 508.1g-h). It outlasts its source and ends as the controller's
   * next turn begins.
   */
  | { op: 'attackLifeTaxUntilYourNextTurn'; amount: number }
  /**
   * "Remove all attacking creatures from combat and untap them" (Illusionist's Gambit), and, with
   * `thenCombat` (those creatures must attack if able and can't attack the controller or their
   * planeswalkers), "after this phase, there is an additional combat phase. Each of those creatures
   * attacks that combat if able. They can't attack you or planeswalkers you control that combat":
   * the removed creatures are a fixed set (CR 611.2c) bound to that one combat.
   */
  | {
      op: 'removeAttackersFromCombat';
      untap?: true;
      thenCombat?: true;
    }
  | { op: 'forceAttack'; target: EffectRef }
  | { op: 'forceAttackEach'; selector: Selector }
  | { op: 'doublePower'; selector: Selector }
  /** `times`: "double target creature's power X times" (Exponential Growth). */
  | {
      op: 'doublePowerTarget';
      target: EffectRef;
      times?: Value;
      /** "Double target creature's power and toughness" (Nylea's Colossus). */
      toughness?: true;
    }
  | { op: 'drawUpTo'; count: number }
  /** The routed player chooses an integer from zero through count, then draws that many cards. */
  | { op: 'drawUpToN'; count: number; player?: 'controller' | 'eventPlayer' }
  /**
   * "You may pay {N} and sacrifice it. If you do, …" on a resolving ability of a permanent
   * (Canoptek Wraith). Offered only while the source is still on the battlefield under the
   * ability's controller and the mana is payable: a cost that can't be paid can't be chosen.
   */
  | { op: 'mayPayManaAndSacrificeSource'; cost: ParsedManaCost; then: Effect[] }
  /**
   * "Choose a land you control. Then search your library for up to N basic land cards which
   * have the same name as the chosen land" (Canoptek Wraith). The land is chosen on resolution,
   * not targeted; only its name matters, so one option is offered per distinct land name.
   */
  | { op: 'searchBasicsNamedLikeChosenLand'; count: number; destination: SearchDestination }
  | { op: 'mayPayEnergyUpTo'; min: number; max: Value; then?: Effect[] }
  /** `otherwise`: "… unless you pay {E}{E}" (Rush of Inspiration). */
  | { op: 'mayPayEnergy'; amount: Value; then?: Effect[]; otherwise?: Effect[] }
  /** `players: 'each'`: every player at once (Timetwister); absent, the controller. */
  | { op: 'shuffleHandGraveyardIntoLibrary'; players?: 'each' }
  /**
   * "Target player shuffles their graveyard into their library" (Clear the Mind, Learn from the
   * Past); absent `player`, the controller ("shuffle your graveyard into your library"). The
   * cards go to the library, then it is shuffled (CR 701.20a), even when the graveyard is empty.
   * `withSource`: "shuffle this artifact and your graveyard into their owner's library" (Elixir of
   * Immortality): the source goes too if it is still on the battlefield, to its owner's library.
   */
  | {
      op: 'shuffleGraveyardIntoLibrary';
      player?: EffectRef;
      withSource?: true;
      /**
       * "Shuffle all nonland cards from your graveyard into your library. You gain life equal to
       * the number of cards shuffled into your library this way." (Elixir)
       */
      filter?: Selector;
      gainLifePerCard?: true;
    }
  | { op: 'chaosWarp'; target: EffectRef }
  | { op: 'manifestTop'; player: 'you' | 'eventPlayer' }
  | { op: 'manifestTopForTargetController'; target: EffectRef }
  /**
   * "Look at the top four cards of target opponent's library, exile one of them face down, then
   * put the rest on the bottom of that library in a random order. You may cast that card for as
   * long as it remains exiled, and mana of any type can be spent to cast that spell." (Gonti,
   * Thief of Sanity), and "Search target opponent's library for a card and exile it face down.
   * Then that player shuffles. You may play that card for as long as it remains exiled."
   * (Praetor's Grasp). The exiled card is face down (CR 406.3), and only this ability's controller
   * may look at it; the permission lasts while it stays exiled.
   */
  | {
      op: 'exileFaceDownPlayable';
      /** Whose library: an announced player target, or the trigger's event player. */
      library: EffectRef | 'eventPlayer';
      from: { look: number; rest: 'bottomRandom' | 'graveyard' } | 'search';
      castOnly: boolean;
      anyType: boolean;
      /** "As though it were mana of any color" (Siphon Insight): {C} still needs colorless mana. */
      anyColor?: true;
      /** "Exile two of them face down" (Black Cat); one when omitted. */
      count?: number;
    }
  /**
   * "Manifest dread" (CR 701.62a): the player looks at the top two cards of their library, puts
   * one onto the battlefield face down as a manifested 2/2 creature and the other into their
   * graveyard. With one card left it is the one manifested.
   */
  /** "Its controller manifests dread" (Unwanted Remake): `{ controllerOf }`. */
  | { op: 'manifestDread'; player: 'you' | 'eventPlayer' | { controllerOf: number } }
  | {
      op: 'opponentMayDrawOrMillThenDamage';
      target: EffectRef;
      drawCount: number;
      millCount: number | Value;
      /** "That player loses life equal to …" (Palantír of Orthanc), not damage. */
      loseLife?: true;
    }
  | {
      op: 'lookAtTopNCastOneFree';
      count: number | Value;
      filter?: Selector;
      maxManaValue?: Value;
      visibility?: 'look' | 'reveal' | 'exile';
    }
  /**
   * "You may cast an artifact spell from your hand or graveyard by paying life equal to its mana
   * value rather than paying its mana cost" (Anrakyr the Traveller). Cast during resolution, so
   * timing permissions are ignored (CR 608.2g); the life is a cost, payable only by a player
   * with at least that much life (CR 119.4).
   */
  | { op: 'castForLifeFromZones'; selector: Selector; zones: ('hand' | 'graveyard')[] }
  | {
      op: 'castOneFromHandFreeUpTo';
      maxManaValue?: number | Value;
      /** "If you don't, …" (Kellan, the Kid): what happens when no spell is cast. */
      otherwise?: Effect[];
      /** "A noncreature spell" (Yue, the Moon Spirit): judged for the face being cast. */
      filter?: Selector;
      /** "With mana value equal to 1 plus …" (In Search of Greatness): exactly this. */
      castEqual?: Value;
    }
  | { op: 'setMustBlockThisTurn'; target: EffectRef }
  /** "Target creature can block any number of creatures this turn" (Valor Made Real). */
  | { op: 'setBlocksAnyNumberThisTurn'; target: EffectRef }
  /**
   * "After this phase, there is an additional combat phase": inserted directly after the phase
   * that is current as this resolves (CR 500.8). `additionalMain` adds the main phase some cards
   * put after it; `untapYourCreatures` untaps all creatures the controller controls as that combat
   * begins, as a triggered ability.
   */
  | { op: 'extraCombatPhase'; additionalMain?: true; untapYourCreatures?: true }
  /**
   * "End the turn" (CR 724.1): Sundial of the Infinite, Time Stop. `activePlayerMay` lets the player
   * whose turn it is decide ("the player whose turn it is may end the turn", Obeka).
   */
  | { op: 'endTheTurn'; activePlayerMay?: true }
  /**
   * "Venture into the dungeon" (CR 701.49): the controller moves to the next room of their
   * dungeon, or enters one. `dungeon`: "venture into Undercity".
   */
  | { op: 'ventureIntoDungeon'; dungeon?: 'Undercity' }
  /** "You take the initiative" (CR 726); `player`: whoever else takes it. */
  | { op: 'takeInitiative'; player?: EffectRef }
  /**
   * "Draw three cards and reveal them. You may cast one of them without paying its mana cost"
   * (Dungeon of the Mad Mage): only cards this instruction really drew count.
   */
  | { op: 'drawRevealCastOneFree'; count: number }
  /**
   * "Reveal the top ten cards of your library. Put a creature card from among them onto the
   * battlefield with three +1/+1 counters on it. It gains hexproof until your next turn"
   * (Undercity). A matching card must be put there; the rest stay where they are.
   */
  | {
      op: 'revealTopPutOntoBattlefield';
      count: number;
      filter: Selector;
      withCounters?: Record<string, number>;
      keywordUntilYourNextTurn?: KeywordAbility;
    }
  /** The controller chooses one permanent of each type for each player, then all other
   * nonlands are sacrificed together. A multitype permanent can satisfy several choices. */
  | { op: 'choosePermanentTypesThenSacrificeOthers'; types: string[] }
  /**
   * "At the beginning of your end step, each player may put N `<counter>` counters on a creature
   * they control. Goad each creature that had counters put on it this way." (Agitator Ant) — one
   * op rather than `putCounters` plus `goad`, because the two sentences are not independent: the
   * goaders are exactly the creatures the counters were placed on (CR 701.15a — goading is done
   * by this ability's controller, not by each chooser).
   *
   * The choices are not targets (CR 115.10a — each player picks their own creature as the
   * ability resolves): hexproof and shroud do not matter, and "a creature they control" cannot
   * be a target slot, because every player in the game chooses, not one announced player. All
   * choices are collected before any counters move (CR 608.2d — "each player may" is one
   * instruction in one resolution), so no player's choice can see the counters another player's
   * earlier choice received. A placement whose amount survives counter-placement replacements
   * as zero is not "counters put on it this way" (a creature had counters put on it this way
   * only when it received at least one), so it is not goaded (CR 107.1f mirrors this distinction).
   */
  | { op: 'eachPlayerMayPutCountersAndGoad'; counter: string; count: Value }
  /**
   * "Starting with you, each player votes for a … permanent you don't control. Exile each
   * permanent with the most votes or tied for most votes." (Council's Judgment)
   *
   * A public, untargeted vote, not a target spec: hexproof, shroud and protection never remove a
   * candidate, and nobody may decline. The candidate set is the ability's `selector`, measured
   * against the ability's original controller; the rotation starts at that controller's own turn
   * slot and covers every living player, whoever holds priority. Every vote is recorded before
   * anything leaves, and the winners are counted by permanent object, never by card name.
   */
  | { op: 'voteAndExileMost'; selector: Selector }
  | { op: 'exileTargetWithSource'; target: EffectRef }
  /**
   * Imprint (Chrome Mox): "you may exile a nonartifact, nonland card from your hand", linked to
   * the source through `EnginePermanent.exiledWithIds` (CR 702.33, 607.2a).
   */
  | { op: 'exileFromHandWithSource'; excludeTypes: string[] }
  /**
   * "Exile target card from an opponent's graveyard. If it's a creature card, draw a card."
   * (Negative Zone Portal), linked to the source. `drawIfCardType` reads the exiled card.
   */
  | { op: 'exileGraveyardCardWithSource'; target: EffectRef; drawIfCardType?: string }
  /** CR 705: flip a coin; the controller calls it, so the result is a win or a loss. */
  | { op: 'flipCoin'; onWin: Effect[]; onLose: Effect[] }
  /** "return a card exiled with it at random to its owner's hand" (Negative Zone Portal). */
  /**
   * "Return the exiled card to the battlefield under its owner's control" (Journey to Nowhere):
   * every card the source's linked ability exiled that is still in exile (CR 607.2a).
   */
  | {
      op: 'returnExiledWithSource';
      /** "All other … cards exiled with ~" (Mirror of Life Trapping): not the one just exiled. */
      exceptTriggerObject?: true;
      /** "Return each creature card exiled with this land" (Endless Sands). */
      filter?: Selector;
      /** "… onto the battlefield under your control" (Ghost Vacuum); otherwise its owner's. */
      under?: 'you';
      withCounter?: string;
      becomes?: CharacteristicChange[];
    }
  | { op: 'exileAndManifestTarget'; target: EffectRef }
  /**
   * Exile the target, then return that card to the battlefield (CR 400.7: a new object). Without
   * `returnUnder` it returns under the controller it had; "under its owner's control" (Ephemerate)
   * is `owner`, "under your control" (Cloudshift) is `you`, the ability's controller.
   */
  | {
      op: 'blinkTarget';
      target: EffectRef;
      returnUnder?: 'owner' | 'you';
      /** "Return it to the battlefield transformed" (Conqueror's Galleon). */
      transformed?: true;
      /** "…with a +1/+1 counter on it" (Daydream): on it as it enters (CR 614.1c). */
      withCounter?: string;
    }
  | { op: 'untapTarget'; target: EffectRef }
  /** "It doesn't untap during its controller's next untap step" (`Permanent.skipsNextUntap`). */
  | { op: 'skipNextUntapTarget'; target: EffectRef }
  /**
   * "It doesn't untap during its controller's untap step for as long as you control ~" (Wall of
   * Stolen Identity, Merchant Raiders): `Permanent.heldTappedBy`.
   */
  | { op: 'holdTappedWhileYouControlSource'; target: EffectRef }
  | { op: 'tapTarget'; target: EffectRef }
  | ({
      op: 'tapEach';
      selector: Selector;
      /**
       * "Those creatures don't untap during that player's next untap step" (Sleep): the whole
       * group, already tapped or not, in the next untap step of the `controlledBy` player.
       */
      skipNextUntap?: true;
    } & MassLimits)
  | { op: 'hideaway'; count: number }
  | {
      op: 'playExiledCardFree';
      /** "You may cast the exiled card" (Smuggler's Buggy): a land can't be played. */
      castOnly?: true;
      /** "If you do, …". */
      then?: Effect[];
    }
  /**
   * "Then it fights UP TO ONE target creature you don't control" (Primal Might) — the second
   * fighter is a variable-count slot (0 or 1, `TargetSpec.count`), not an ordinary target: an
   * unchosen "up to one" is legal to announce with nothing selected, which a plain `EffectRef`
   * (always exactly one slot) cannot express.
   */
  | { op: 'fightUpToOneChosen'; a: EffectRef; bSlot: number }
  /**
   * "Becomes a 4/4 red and green Dragon artifact creature with flying until end of turn"
   * (Atarka Monument) / "becomes a legendary 4/4 red Dragon creature with flying,
   * indestructible, and haste" (Sarkhan) — a type-changing + P/T-setting + keyword-granting
   * until-end-of-turn effect (CR 613's "becomes a creature" CDA shape).
   */
  | {
      op: 'becomeCreatureUntilEot';
      target: EffectRef;
      subtypes: string[];
      power: number;
      toughness: number;
      keywords: KeywordAbility[];
      /**
       * "Becomes a ... creature" with no "in addition to its other types" (Sarkhan) REPLACES
       * the whole type line, unlike Atarka Monument's plain additive grant — Sarkhan genuinely
       * stops being a planeswalker while this applies. Omitted keeps the additive behavior.
       */
      replaceTypes?: string[];
      /** "Red and green" (Atarka Monument): its colors become exactly these (CR 105.3). */
      colors?: Color[];
      /**
       * "Becomes a legendary …" (Sarkhan): with `replaceTypes` these are its supertypes; without,
       * they are added.
       */
      supertypes?: string[];
    }
  /**
   * "This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until
   * end of turn", "creatures you control have base power and toughness X/X until end of turn",
   * "target creature loses all abilities and becomes a blue Frog …": one continuous effect whose
   * parts apply in their own layers (CR 613.6). The affected objects are fixed as it resolves
   * (CR 611.2c), and so is every amount it reads (CR 608.2h) except in a `live` change.
   */
  | {
      op: 'changeCharacteristics';
      /** Exactly one of `target`, `targetSlot` and `selector`. */
      target?: EffectRef;
      /** "Each of any number of target creatures" (Inversion Behemoth): a count slot. */
      targetSlot?: number;
      selector?: Selector;
      /** "Creatures target player controls" (Sudden Spoiling): limits `selector` to that player. */
      controlledBy?: EffectRef;
      changes: CharacteristicChange[];
      /** Omitted: until end of turn. */
      duration?: 'untilYourNextTurn' | 'permanent';
    }
  /** "Discard your hand" (Sarkhan's emblem) — the controller only, no draw follows. */
  /**
   * Discard your hand. `thenDraw`: "then draw that many cards" (Tolarian Winds), `plus` one more or
   * fewer (Heartwarming Redemption, Dark Deal), counting the cards actually discarded.
   */
  /**
   * "Shuffle the cards from your hand into your library, then draw that many cards" (Whirlpool
   * Rider), or each player does (Winds of Change): everyone shuffles before anyone draws, and a
   * library is shuffled even when no card went into it (CR 701.24d).
   */
  | { op: 'shuffleHandIntoLibraryThenDraw'; scope: 'you' | 'all' }
  /**
   * "Each player puts a creature card from their graveyard onto the battlefield" (Exhume): chosen
   * in turn order, then all of them enter at once (CR 101.4). Not a target; mandatory for a player
   * who has one.
   */
  | { op: 'eachPlayerReanimatesOne'; filter: Selector }
  /**
   * "Each player loses a third of their life, then discards a third of the cards in their hand,
   * then sacrifices a third of the creatures they control …" (Pox): every player follows one part
   * before the next begins, and each share is read as its part begins. A `Selector` part is
   * sacrificed.
   */
  | {
      op: 'eachPlayerLosesFraction';
      /** 10: "a tenth of the creatures they control" (Legate Lanius). */
      divisor: 2 | 3 | 10;
      round: 'up' | 'down';
      /** "Each opponent loses half their life" (Betor); every player otherwise. */
      scope?: 'opponents' | 'you';
      parts: ('life' | 'hand' | Selector)[];
    }
  /** "Each player discards all the cards in their hand, then creates that many …" (Awaken the Erstwhile). */
  | { op: 'eachPlayerDiscardsHandForTokens'; spec: TokenSpec }
  /**
   * "For each player, choose a creature card in that player's graveyard. Put those cards onto the
   * battlefield under your control" (Ghouls' Night Out): one card from each graveyard `whose`
   * names, picked by you or by its owner (Dredge the Mire); one among them all for `any`.
   */
  | {
      op: 'graveyardCardsUnderYourControl';
      whose: 'each' | 'opponents' | 'any';
      chooser: 'you' | 'owner';
      filter: Selector;
      becomes?: CharacteristicChange[];
    }
  /**
   * "Return a creature card put into a graveyard this way to the battlefield under your control"
   * (Necromantic Selection): one of the cards an earlier `destroyEach` of this ability destroyed.
   */
  | {
      op: 'returnDestroyedCard';
      filter: Selector;
      becomes?: CharacteristicChange[];
      /** "Sacrifice it at the beginning of your next end step" (Come Back Wrong). */
      sacrificeAtYourNextEndStep?: true;
    }
  /** "Forage" (CR 701.61a): exile three cards from your graveyard or sacrifice a Food. */
  | { op: 'forageThen'; then: Effect[] }
  /**
   * Run `then` for each legal permanent chosen in a count slot, as its trigger object: "tap up to
   * one target creature. You gain life equal to that creature's power" (Brightmare). With nothing
   * chosen, nothing in it happens.
   */
  | { op: 'forEachChosen'; targetSlot: number; then: Effect[] }
  /** "Remove a counter from target permanent" (Ferropede): the controller picks the kind. */
  | { op: 'removeCounterOfAnyKind'; target: EffectRef }
  /** "Target player returns each commander they control from the battlefield to the command zone." */
  | { op: 'commandersToCommandZone'; target: EffectRef }
  /** "Any number of target opponents each discard their hands, then draw seven cards." */
  | { op: 'chosenPlayersDiscardHandsThenDraw'; targetSlot: number; count: Value }
  | { op: 'discardHand'; thenDraw?: { plus: number } }
  /** "Each player discards their hand, then draws seven cards" (Dragon Mage, Runehorn Hellkite). */
  | {
      op: 'eachPlayerDiscardHandThenDraw';
      /** Fixed draw count. Omitted when `greatestDiscarded` supplies it instead. */
      count?: Value;
      /**
       * Windfall: "...draws cards equal to the greatest number of cards a player discarded this
       * way." The number is not knowable until every discard has happened, which is why the
       * executor runs in two phases rather than discarding and drawing player by player.
       */
      greatestDiscarded?: true;
      /** Dark Deal: each player draws as many cards as they discarded, `plus` one more or fewer. */
      ownDiscard?: { plus: number };
    }
  /**
   * "Target player shuffles any number of target cards from their graveyard into their
   * library" (Loaming Shaman) — always shuffles, even if zero cards were chosen.
   */
  | { op: 'shuffleChosenGraveyardCardsIntoLibrary'; playerSlot: number; cardsSlot: number }
  /**
   * "Destroy each nonland permanent with mana value X whose controller was dealt combat damage
   * by this creature this turn" (Steel Hellkite). Untargeted: "whose controller was dealt
   * combat damage by THIS" is a fact about `combatDamagePlayersBySource` keyed on the ability's
   * own source, not a `Selector`.
   */
  | { op: 'destroyEachNonlandMVFromDamagedControllers'; mv: Value }
  /**
   * "Return this card from your graveyard to the battlefield [tapped] [with two +1/+1 counters on
   * it]" (Reassembling Skeleton, Retrofitted Transmogrant): acts on the ability's OWN source, and
   * only while it is the same graveyard object that the ability was activated from (CR 400.7).
   * It enters under the control of the ability's controller, who owns that graveyard.
   */
  | {
      op: 'returnSelfFromGraveyardToBattlefield';
      tapped?: true;
      /**
       * "tapped and attacking" (Phoenix Chick): its controller chooses the defending player or
       * planeswalker it attacks (CR 508.4). Outside a combat they attack in, it just enters.
       */
      attacking?: true;
      /**
       * "attached to that creature" (Smoke Shroud) / "attached to target creature" (Gryff's Boon):
       * an Aura that can't be attached there stays in the graveyard (CR 303.4g); an Equipment
       * enters anyway, unattached (CR 301.5c).
       */
      attachTo?: 'triggerObject';
      target?: EffectRef;
      /** A counter kind put on it as it enters, `counterCount` of them (default 1). */
      counter?: string;
      counterCount?: number;
    }
  /**
   * Persist and undying (CR 702.79a, 702.93a): "return it to the battlefield under its owner's
   * control with a `counter` counter on it". "It" is the card the dying source became in the
   * graveyard (CR 400.7e); if that card has left the graveyard, nothing returns. The counter is
   * on it as it enters.
   */
  | {
      op: 'returnDiedSourceToBattlefield';
      counter?: string;
      /** "Return it to the battlefield **tapped** under its owner's control" (Malakir Rebirth). */
      tapped?: true;
      /** "It's an enchantment. (It's not a creature.)" (Enduring Vitality): as it enters. */
      becomes?: CharacteristicChange[];
      /** "… then create a Wicked Role token attached to it" (Not Dead After All). */
      attachToken?: TokenSpec;
    }
  /**
   * "Put it into its owner's library third from the top" (God-Eternal Rhonas), after the source
   * died or was exiled: "it" is the card the source became in the graveyard or exile (CR
   * 400.7e); if that card has left that zone, nothing moves. `fromTop` is 1-based, and a library
   * too short for that position takes it on the bottom (CR 401.7).
   */
  | {
      op: 'putDepartedSourceIntoLibrary';
      fromTop: number;
      /**
       * "Put it on the bottom of its owner's library" (Murderous Rider), or "shuffle it into its
       * owner's library" (Cavalier of Gales): `fromTop` is unused then.
       */
      to?: 'bottom' | 'shuffle';
    }
  /**
   * "Return it to its owner's hand" after the source left the battlefield (Fallen Ideal): "it" is
   * the card the source became in a graveyard or exile (CR 400.7e); if that card has left that
   * zone, nothing moves. `fromGraveyard` looks only in graveyards, for a trigger whose event puts
   * the source there (Fallen Ideal) or an Aura that follows its creature there as a state-based
   * action (Angelic Destiny, CR 704.5m).
   */
  | {
      op: 'returnDepartedSourceToHand';
      fromGraveyard?: true;
      /** "… at the beginning of the next end step" (The Locust God): the card is fixed now. */
      delay?: 'nextEndStep';
    }
  /**
   * "When this creature dies, you may exile it. If you do, …" (Myth Realized-era recursion): exile
   * the card this very permanent became in a graveyard (CR 400.7e), and only if that card was
   * exiled, do `then`. A card that already left the graveyard can't be exiled, so nothing follows.
   */
  | { op: 'exileDepartedSourceThen'; then: Effect[] }
  /**
   * "You may exile this card from your graveyard. If you do, …" on an ability that functions in
   * the graveyard (Council's Deliberation): only the object the ability came from (CR 400.7).
   */
  | { op: 'exileSelfFromGraveyardThen'; then: Effect[] }
  /**
   * "Exile <target>. Return that card to the battlefield under its owner's control at the
   * beginning of the next end step" (Flickerwisp; Venser, the Sojourner returns it under "your"
   * control). The delayed return remembers the exact card in exile (CR 400.7): a token ceases to
   * exist and nothing returns, and a card that left exile first stays where it is. "The next end
   * step" is the first one to begin after this resolves, whoever's turn it is (CR 603.7).
   */
  | {
      op: 'exileTargetReturnAtNextEndStep';
      /** "At the beginning of your next upkeep" (Obzedat) instead. */
      atYourUpkeep?: true;
      /** "It gains haste", from the moment it returns and for good. */
      becomes?: CharacteristicChange[];
      target: EffectRef;
      returnUnder: 'owner' | 'sourceController';
      /** "Return it to the battlefield tapped" (Mystifying Maze). */
      tapped?: true;
      /** "…with a +1/+1 counter on it" (Otherworldly Journey): on it as it enters (CR 614.1c). */
      withCounter?: string;
      /** "If it enters as a creature": the counter only then (Teferi's Time Twist). */
      counterIfCreature?: true;
    }
  /** The delayed half of `exileTargetReturnAtNextEndStep`: the remembered card, if still exiled. */
  | {
      op: 'returnExiledTriggerObject';
      becomes?: CharacteristicChange[];
      returnUnder: 'owner' | 'sourceController';
      tapped?: true;
      withCounter?: string;
      counterIfCreature?: true;
    }
  /**
   * "Put target creature card from an opponent's graveyard onto the battlefield under your
   * control. It gains haste. At the beginning of your next end step, exile it." (Puppeteer
   * Clique). The haste has no duration, so it lasts as long as that object stays on the
   * battlefield; the delayed exile remembers that object and skips a new one (CR 400.7).
   */
  | {
      op: 'reanimateTargetHasteExileAtYourNextEndStep';
      target: EffectRef;
      /** "Exile it at the beginning of your next upkeep" (Lukka, Wayward Bonder) instead. */
      exileAt?: 'yourNextUpkeep';
      /** "It gains menace, deathtouch, and haste" (Coalstoke Gearhulk); haste alone otherwise. */
      keywords?: KeywordAbility[];
      withCounter?: string;
    }
  /**
   * "Whenever equipped creature dies, return that card to the battlefield under its owner's
   * control at the beginning of the next end step" (Resurrection Orb). "That card" is the card
   * the trigger's subject became in a graveyard (CR 400.7e). The delayed trigger remembers that
   * exact card, so a card that has left the graveyard by then stays where it is. "The next end
   * step" is the first to begin after this resolves, whoever's turn it is (CR 603.7).
   */
  | {
      op: 'returnDiedTriggerObjectAtNextEndStep';
      /** "To its owner's hand" (Tiana, Ship's Caretaker) instead. */
      toHand?: true;
      /** "You may return that card … at the beginning of the next end step": chosen then. */
      optional?: true;
      returnUnder: 'owner' | 'sourceController';
      /** "With an additional +1/+1 counter on it" (Grave Betrayal): on it as it enters. */
      counter?: string;
      /** "That creature is a black Zombie in addition to its other colors and types". */
      becomes?: CharacteristicChange[];
    }
  /**
   * "When enchanted creature dies, return that card to the battlefield under your control"
   * (Minion's Return, Fungal Fortitude, Luminous Broodmoth): the card the trigger's dying subject
   * became in a graveyard (CR 400.7e), right away. A card that has left the graveyard, or a token
   * that ceased to exist, returns nothing. `counter` is on it as it enters.
   */
  | {
      op: 'returnDiedTriggerObject';
      /** "Return it face down. It's a Forest land" (Yedora): what `becomes` makes it, and no more. */
      faceDown?: true;
      /** "If it's a Samurai card" (Oathkeeper). */
      onlyIf?: Selector;
      toHand?: true;
      returnUnder: 'owner' | 'sourceController';
      /** "Return it to the battlefield transformed" (Golden Guardian). */
      transformed?: true;
      tapped?: true;
      counter?: string;
      /** "It has flying and is an Angel in addition to its other types" (Valkyrie's Call). */
      becomes?: CharacteristicChange[];
    }
  /**
   * "Exile it at the beginning of the next end step" right after "create a … token" (Daring
   * Piracy): each token this resolution created and still on the battlefield gets a delayed
   * trigger that remembers it (CR 603.7, 400.7). "The next end step" is the first to begin after
   * this resolves, whoever's turn it is.
   */
  | {
      op: 'exileCreatedTokensAtNextEndStep';
      /** "Sacrifice it at the beginning of the next end step" (Molten Duplication). */
      how?: 'sacrifice';
    }
  /**
   * "Create two 1/1 red Goblin creature tokens. Those tokens gain haste until end of turn."
   * (Siege-Gang Lieutenant): the tokens this resolution created, by object (CR 611.2c).
   */
  | {
      op: 'grantCreatedTokensKeywordUntilEot';
      keyword: KeywordAbility;
      /** "It gains haste." with no duration (Saheeli, the Sun's Brilliance): for good. */
      permanent?: true;
    }
  /**
   * "Create a 0/0 … Fractal creature token. Put X +1/+1 counters on it" (Body of Research, Applied
   * Geometry): counters on every token this resolution created and still on the battlefield. The
   * count is read once.
   */
  | { op: 'putCountersOnCreatedTokens'; counter: string; count: Value | number }
  /**
   * "Return this card [from your graveyard] to the battlefield [attached to that creature] [at the
   * beginning of the next end step]" once the source has left the battlefield (Screams from
   * Within, Ghoulish Impetus, Gift of Immortality). "This card" is only the card this very
   * permanent became in a graveyard (CR 400.7e); `fromYourGraveyard` also requires that to be
   * the controller's graveyard. It enters under the ability's controller (CR 110.2a). An Aura
   * with no named host chooses one as it enters (CR 303.4f); with `attachTo: 'triggerObject'`
   * the host is the trigger object's card as it is on the battlefield when this resolves, and an
   * Aura that cannot be attached to it stays where it is (CR 303.4i).
   */
  | {
      op: 'returnDepartedSourceToBattlefield';
      fromYourGraveyard?: true;
      /** `ownersNextUpkeep`: "at the beginning of their next upkeep" (Phytotitan). */
      delay?: 'nextEndStep' | 'ownersNextUpkeep';
      /** "Under its owner's control"; the ability's controller otherwise. */
      under?: 'owner';
      tapped?: true;
      attachTo?: 'triggerObject';
      /** "Return this card to the battlefield transformed" (Journey to Eternity). */
      transformed?: true;
    }
  /** The delayed half of the next-end-step returns: the remembered graveyard card. */
  | {
      op: 'returnRememberedGraveyardCard';
      /** Into its owner's hand instead (The Locust God). */
      toHand?: true;
      counter?: string;
      becomes?: CharacteristicChange[];
      returnUnder: 'owner' | 'sourceController';
      tapped?: true;
      /** The permanent it must enter attached to; gone or illegal, it stays put (CR 303.4i). */
      attachToObjectId?: string;
      /** The player who puts it onto the battlefield under their control (Endless Whispers). */
      underPlayerId?: string;
    }
  /**
   * "Return the chosen cards to the battlefield tapped" (Victimize): every graveyard card chosen
   * in a variable-count slot that is still a legal target enters together, tapped, under the
   * ability's controller (CR 603.6a).
   */
  | { op: 'reanimateEachChosenTapped'; targetSlot: number }
  /**
   * Return each chosen graveyard card to the battlefield under your control, together (CR
   * 603.6a), each with one `counter` on it as it enters (CR 122.6) and, from then on, with
   * `addTypes` in addition to its other types (The War in Heaven).
   */
  | {
      op: 'reanimateEachChosen';
      targetSlot: number;
      /** What each becomes as it enters: "It's a black Zombie in addition to its other … types". */
      becomes?: CharacteristicChange[];
      counter?: string;
      addTypes?: string[];
      /** "… to the battlefield tapped". */
      tapped?: true;
      /** "Create that many 4/2 … tokens" (Vengeful Regrowth): one for each card returned. */
      tokenEach?: TokenSpec;
    }
  /** "Return up to N target … cards from your graveyard to your hand": each chosen card still there. */
  | { op: 'graveyardToHandEachChosen'; targetSlot: number }
  /**
   * "Put any number of target … cards from your graveyard on top of your library" (Gravepurge) /
   * "Shuffle any number of target cards from your graveyard into your library" (Perpetual
   * Timepiece): each chosen card still there. On top, its owner orders them (CR 401.4).
   */
  | {
      op: 'graveyardToLibraryEachChosen';
      targetSlot: number;
      position: 'top' | 'bottom' | 'shuffle';
      /** "The owners of those cards shuffle them into their libraries" (Turn the Earth): only they do. */
      ownersOnly?: true;
    }
  /**
   * "Exile that many cards from the top of your library. Until end of turn, you may cast
   * spells from among those exiled cards" (Dream Pillager) — an impulse-draw of a DYNAMIC
   * count. `legal.ts` offers each exiled card back as a cast option for the rest of the turn.
   */
  | {
      op: 'exileTopNPlayableUntilEot';
      count: Value;
      castOnly?: true;
      /**
       * "Until the end of your next turn, you may play those cards" (Reckless Impulse): the grant
       * survives cleanup until the controller's next turn ends.
       */
      /** "If it's a Goblin creature card, you may cast that card" (Rundvelt Hordemaster). */
      playable?: Selector;
      throughNextTurn?: true;
      /** "This creature gets +X/+0 …, where X is that card's mana value" (Tavern Brawler). */
      pumpSourceByManaValue?: true;
      /** "You may play them", with no end: for as long as they remain exiled (Runestone Caverns). */
      whileExiled?: true;
      /** "You may spend mana as though it were mana of any color to cast it" (Cunning Rhetoric). */
      spendAsAnyColor?: true;
      /**
       * "Exile the top card of that player's library" (Ragavan): the event player's library, not
       * the controller's. The controller may still cast the card; its owner keeps it.
       */
      library?: 'eventPlayer' | 'activePlayer' | 'eachOpponent' | EffectRef;
      /** "Exile the top X cards of their library face down. You may look at …" (Outrageous Robbery). */
      faceDown?: true;
      /** "Mana of any type can be spent to cast it" (Blightwing Bandit). */
      spendAsAnyType?: true;
      /** "You may play it until your next end step" (Haste Magic): it ends as that step begins. */
      untilYourNextEndStep?: true;
      /** "If you exiled a land card this way, …" (Bonehoard Dracosaur); `land: false`: a nonland. */
      ifExiled?: { land: boolean; then: Effect[] }[];
    }
  /** Counters on players with no field of their own, such as rad counters (CR 122.1i). */
  | {
      op: 'givePlayerCounters';
      who: 'you' | 'eachPlayer' | 'eachOpponent' | EffectRef;
      counter: string;
      count: Value;
    }
  /**
   * A process its controller repeats: Ad Nauseam, Primal Surge, Demonlord Belzenlok and Cultivator
   * Colossus, Tainted Pact and Lim-Dûl's Vault, in that order.
   */
  | {
      op: 'repeatProcess';
      loop:
        | 'revealToHandLosingLife'
        | 'exilePuttingPermanents'
        | 'exileNonlandToHand'
        | 'landThenDraw'
        | 'exileUntilTakenOrNamesakes'
        | 'payLifeToLookDeeper';
    }
  /** "For each creature, its controller sacrifices it unless they pay X life" (Killing Wave). */
  | { op: 'sacrificeEachUnlessLifePaid'; amount: Value }
  /** Mana Clash: you and the target flip coins, tails taking 1 damage, until both are heads. */
  | { op: 'flipUntilBothHeads'; target: EffectRef }
  /**
   * "That player [or that permanent's controller] may [pay …]. If they do, they may copy this spell
   * and may choose a new target for that copy" (Chain of Vapor, Chain Lightning).
   */
  | {
      op: 'mayCopyThisSpell';
      target: number;
      cost?: ParsedManaCost;
      sacrificeLand?: true;
      /** "You may copy this spell" (Sevinne's Reclamation), whoever its target belongs to. */
      by?: 'you';
    }
  /**
   * `then` with X the mana value of a commander you own on the battlefield or in the command zone:
   * one you choose, or the `greatest` (Stinging Study, Majestic Genesis).
   */
  | { op: 'commanderManaValueThen'; greatest?: true; then: Effect[] }
  /**
   * "Defending player may have you draw a card. If they do, …" (Shakedown Heavy): that player
   * decides, and `then` is followed for the ability's controller.
   */
  | { op: 'playerMayLet'; player: EffectRef; description: string; then: Effect[] }
  /** "Defending player sacrifices a creature with the least power among creatures they control". */
  | { op: 'sacrificeLeastPower'; player: EffectRef }
  /** "Tap any number of untapped Gates you control", then `then` with X as how many (Guild Summit). */
  /** `counterOnEach`: "put a +1/+1 counter on each of those Vampires" (Urge to Feed). */
  | { op: 'tapAnyNumberThen'; selector: Selector; then: Effect[]; counterOnEach?: string }
  /** "Attach any number of Equipment you control to target creature you control" (Beatrix). */
  | { op: 'attachAnyNumberTo'; selector: Selector; target: EffectRef }
  /** "Flip three coins", then `then` with X as the flips won (Goblin Traprunner, CR 705). */
  | { op: 'flipCoinsThen'; count: number; then: Effect[] }
  /** "Flip a coin for each creature …. Destroy each creature whose coin comes up tails" (Rakdos). */
  | { op: 'destroyEachOnTails'; selector: Selector }
  /** "Each of its controller's opponents draws a card and gains 2 life" (Bounty Board). */
  | { op: 'opponentsOfDrawAndGain'; player: EffectRef; cards: number; life: Value }
  /** Follow `then` with X as the total power of the permanents chosen for the slot (Havoc Eater). */
  | { op: 'chosenPowerThen'; targetSlot: number; then: Effect[] }
  /**
   * "Each opponent exiles cards from the top of their library until that player has exiled cards
   * with total mana value 20 or greater" (Tasha's Hideous Laughter).
   */
  | { op: 'opponentsExileUntilTotal'; total: Value }
  /**
   * Cards of your graveyard chosen as this resolves and put onto the battlefield together: exactly
   * `count`, or as many as there are (Lich-Knights' Conquest), or any number without one (Eerie
   * Ultimatum, `differentNames`).
   */
  | { op: 'returnFromGraveyard'; filter: Selector; count?: Value; differentNames?: true }
  /**
   * "Search your library and graveyard for five cards and exile the rest. Put the chosen cards on
   * top of your library in any order" (Doomsday).
   */
  | { op: 'keepCardsOnLibrary'; count: number }
  /**
   * Join forces: "Starting with you, each player may pay any amount of mana", then `then` with X as
   * the total paid (Minds Aglow).
   */
  | { op: 'joinForces'; then: Effect[] }
  /** Ezuri's Predation. */
  | { op: 'tokensFightEach'; spec: TokenSpec };

/**
 * A token's printed face (CR 111.2) — everything a `CardDefinition` needs that a token has.
 *
 * Tokens carry their own abilities, which is why this is not just a name and a P/T: Beledros's
 * Pest has a dies trigger and Old Gnawbone's Treasure has a mana ability. Modeling those as
 * properties of the *creating* card instead would put the trigger on the wrong object.
 */
/** What cumulative upkeep asks for each age counter, when it is not mana. */
export type CumulativeUpkeepCost =
  /** "Add {R}" (Braid of Fire). */
  | 'addRed'
  /** "Sacrifice a creature" (Phyrexian Soulgorger). */
  | 'sacrificeCreature'
  /** "An opponent gains 1 life" (Wall of Shards). */
  | 'opponentGainsLife'
  /** "Put a +1/+1 counter on a creature an opponent controls" (Sheltering Ancient). */
  | 'counterOnOpposingCreature';

export interface TokenSpec {
  name: string;
  typeLine: string;
  supertypes?: string[];
  types: string[];
  subtypes: string[];
  colors: Color[];
  power: number | Value | null;
  toughness: number | Value | null;
  keywords?: KeywordAbility[];
  triggers?: Ability[];
  manaAbilities?: ManaAbilitySpec[];
  activatedAbilities?: ActivatedAbility[];
  /** Total toxic value (CR 702.164b): "… Phyrexian Mite … with toxic 1". */
  toxic?: number;
  /** Devour N (CR 702.82): "… Dragon creature token with flying and devour 2". */
  devour?: number;
  /**
   * The token's own static abilities ("Creatures you control attack each combat if able."). A
   * selector in them is relative to the token's controller; they end when the token leaves.
   */
  staticEffects?: StaticEffect[];
  /** The token's own rule-modifying statics ("This token can't attack or block alone."). */
  ruleStatics?: RuleStatic[];
  legendary?: boolean;
  /** Apply haste to each token created from this spec until the current end step. */
  grantHasteUntilEot?: boolean;
  /**
   * A token copy's copied mana cost (CR 707.2), so its mana value is the original's. Ordinary
   * tokens have none and a mana value of 0.
   */
  manaCost?: ParsedManaCost | null;
  /** The copied mana cost as printed, so the board shows the copy's cost too. */
  manaCostText?: ManaCostString | null;
}

/**
 * Where one card found by a library search goes. A search has one destination per card it may
 * find, and the player picks a card for each in turn — which is also how they decide which
 * found card goes where ("put one onto the battlefield tapped and the other into your hand").
 */
export interface SearchDestination {
  zone: 'battlefield' | 'hand' | 'graveyard' | 'libraryTop';
  /** Battlefield only: "put it onto the battlefield **tapped**". */
  tapped?: boolean;
  /**
   * "An Aura card and/or an Equipment card" (Axgard Armory): what this one card must be, when each
   * card the search may find has its own kind.
   */
  filter?: Selector;
  /**
   * Hand only: "If an opponent controls more lands than you, you may put that card onto the
   * battlefield tapped" (Scholar of New Horizons), decided once the card is found.
   */
  battlefieldTappedIf?: Condition;
  /** Hand only: "put it into your hand or graveyard" (Dina's Guidance), decided once it is found. */
  orGraveyard?: true;
}

/**
 * Which object's event a trigger listens for.
 *
 * The split is the whole point of `TriggerSpec`: "When ~ enters" and "Whenever a Dragon you
 * control enters" are the *same* event watched from two vantage points, so they must be one
 * mechanism rather than two enum values. `selector` is resolved against the source permanent,
 * which is what makes "you control" mean the ability's controller.
 */
export type TriggerSubject =
  /** The ability's own source — "When ~ enters", "When ~ dies". */
  | { kind: 'self' }
  /** Any permanent matching the selector — "Whenever a Dragon you control attacks". */
  | { kind: 'permanent'; selector: Selector };

/**
 * The event a triggered ability listens for.
 *
 * Three shapes, not one enum: object events have a subject permanent, step events have a player
 * whose step counts, and `castsSpell` watches an object on the stack that is not a permanent at
 * all. Collapsing them would give every consumer a subject field that is meaningless two-thirds
 * of the time.
 */
export type TriggerWhen = TriggerHead['when'];

/** The object-event half of `TriggerHead`. */
export type ObjectTriggerWhen =
  | 'enters'
  | 'dies'
  | 'attacks'
  | 'blocks'
  | 'becomesBlocked'
  /** "Becomes blocked by a creature": once for each creature that blocks it (CR 509.3d). */
  | 'blockedByCreature'
  /** "A spell or ability destroys" it (Karmic Justice); the event player controls that source. */
  | 'destroyed'
  /** "Becomes unattached from a permanent" (Grafted Wargear); the event object is that permanent. */
  | 'becomesUnattached'
  /** "Deals damage to a creature", combat or not (Sword of Kaldra): once for each hit. */
  | 'dealsDamageToCreature'
  /** "The final chapter ability of a Saga triggers" (Historian's Boon). */
  | 'finalChapterTriggers'
  /** "Connives" (CR 701.50f): once the whole process is complete; conniving 0 is no event. */
  | 'connives'
  /** Narci: a Saga's final chapter ability has resolved (CR 714.2d). */
  | 'finalChapterResolved'
  /** "Whenever a creature you control explores" (CR 701.44). */
  | 'explores'
  /** "Deals combat damage to a creature": once for each creature it damages in a damage step. */
  | 'dealsCombatDamageToCreature'
  /**
   * "Whenever a source deals damage to this creature" (Phyrexian Obliterator): once for each source
   * in a damage event, combat or not. The event player is that source's controller.
   */
  | 'dealtDamageBySource'
  | 'dealsCombatDamageToPlayer'
  /**
   * "Whenever this creature deals combat damage to a player or planeswalker" (Grateful
   * Apparition): one event per source per combat damage step, carrying the total it dealt to
   * players and planeswalkers together (CR 510.2). Damage to a planeswalker is not damage to a
   * player (CR 120.3c), so this is its own event rather than a widening of the player event.
   */
  | 'dealsCombatDamageToPlayerOrPlaneswalker'
  /**
   * Combat or noncombat damage the subject dealt to a player who is an opponent of the
   * ABILITY's controller (Curiosity: "an opponent" is the Aura controller's opponent). One event
   * per player dealt damage.
   */
  | 'dealsDamageToOpponent'
  /** "Whenever this creature deals damage to a player" (Goblin Lackey): any player, you included. */
  | 'dealsDamageToPlayer'
  /**
   * "Whenever enchanted creature deals damage" (Spirit Link): any damage to any recipient, one
   * event per damage event (CR 603.2c) carrying the total that source dealt in it: a combat
   * damage step's simultaneous damage (CR 510.2), or one run of simultaneous noncombat damage
   * (CR 120.3f).
   */
  | 'dealsDamage'
  /** "Whenever equipped creature deals combat damage" (Umezawa's Jitte): `dealsDamage`, combat only. */
  | 'dealsCombatDamage'
  /** "Whenever a creature you control attacks or enters attacking" (Arni Metalbrow): the second half. */
  | 'entersAttacking'
  | 'becomesTapped'
  /** "Whenever this creature becomes untapped" (King Macar): a tapped permanent untapped (CR 701.21b). */
  | 'becomesUntapped'
  /** "Whenever this Vehicle becomes crewed": a crew ability of it resolves (CR 702.122e). */
  | 'becomesCrewed'
  /** "You may exert this creature as it attacks. When you do, …" (Glorybringer; CR 607.2h). */
  | 'exertedAsItAttacks'
  /** "Whenever a permanent entering causes a triggered ability to trigger" (Strict Proctor). */
  | 'enteringCausesTrigger'
  | 'fights'
  | 'becomesTargeted'
  | 'enchantedPlayerAttacked'
  | 'attacksUnblocked'
  | 'dealtDamage'
  | 'sacrificed'
  | 'tokenCreated'
  | 'putIntoGraveyardFromAnywhere'
  | 'leavesGraveyard'
  /**
   * "When this creature leaves the battlefield" (CR 603.6c, 603.10a): a permanent left for any
   * zone. `leavesTo` narrows it to destinations ("is put into exile from the battlefield").
   */
  | 'leavesBattlefield'
  | 'transformsInto'
  /** "When this creature is turned face up" (CR 708.8): the special action, not an entry. */
  | 'turnedFaceUp'
  /**
   * "Whenever one or more +1/+1 counters are put on this creature" (Pensive Professor): one
   * event per placement, including a permanent entering with counters (CR 122.6). `counter`
   * narrows it to one kind.
   */
  | 'countersPut';

/** The event half of a `TriggerSpec`, without the intervening-if clause. */
export type TriggerHead =
  | {
      when: 'discardsCard';
      player: 'you' | 'each' | 'opponent';
      filter?: Selector;
      /**
       * Only a discard that pays a cycling cost ("whenever you cycle a card", CR 702.29c). With a
       * `self` filter the card's own trigger fires from the zone it was discarded to.
       */
      cycled?: true;
      /** "Whenever you cycle another card for the first time each turn" (Valiant Rescuer). */
      firstCycleThisTurn?: true;
      /** "Whenever you discard a card, if it has madness" (Anje Falkenrath). */
      hasMadness?: true;
      /**
       * "Whenever you discard one or more cards" (Marauding Mako): one trigger for all the cards one
       * instruction makes a player discard, counting them as `triggerCount` (CR 603.2c).
       */
      aggregate?: true;
    }
  | {
      when: ObjectTriggerWhen;
      subject: TriggerSubject;
      /**
       * "Whenever **one or more** Dragons you control attack, draw **that many** cards" — ONE
       * trigger carrying a count (CR 603.2c), not one trigger per matching object. Without this
       * distinction the ability fires N times and each firing draws N, so a three-Dragon attack
       * draws nine cards instead of three.
       *
       * The count reaches the effects as the `triggerCount` `Value`.
       */
      aggregate?: boolean | 'byEventPlayer';
      /** This graveyard-entry watcher includes battlefield origins, rather than Konrad's separate dies head. */
      fromAnyOrigin?: true;
      /**
       * "When this land enters **untapped**" (Mystic Sanctuary) — part of the trigger event, read
       * once as the permanent enters. Not an intervening-if (CR 603.4): tapping it in response
       * does not remove the ability.
       */
      entersUntapped?: true;
      /** "Whenever a permanent you control enters **tapped**" (Amulet of Vigor): the same reading. */
      entersTapped?: true;
      /**
       * "Whenever this creature becomes the target of **a spell**" (Goldspan Dragon): any
       * player's spell, and only a spell — not "a spell or ability an opponent controls", which
       * is what a `becomesTargeted` head without this field means (CR 115.10, 603.2).
       * `yoursFirstTimeEachTurn` (Valiant: "becomes the target of a spell or ability you control
       * for the first time each turn"): only the first such targeting of this object each turn.
       * `anyFirstTimeEachTurn` (Kira): the same for any player's spell or ability.
       * `anySpellOrAbility` (Horobi: "a spell or ability"), `yourSpellOrAbility` ("a spell or
       * ability you control"), `yourSpell` (Stormchaser Drake: "a spell you control") and
       * `opponentSpell` (Reality Smasher: "a spell an opponent controls") name the targeting
       * object's kind and controller directly. `instantOrSorcerySpell` (Wild Defiance) is any
       * player's spell of either type.
       */
      targetedBy?:
        | 'anySpell'
        | 'instantOrSorcerySpell'
        | 'yoursFirstTimeEachTurn'
        | 'anyFirstTimeEachTurn'
        | 'anySpellOrAbility'
        | 'yourSpellOrAbility'
        | 'yourSpell'
        /** "… of an ability you control" (Loki). */
        | 'yourAbility'
        | 'opponentSpell';
      /** `becomesTargeted`: "or you become the target" (Unsettled Mariner): the controller too. */
      orYouTargeted?: true;
      /** "Whenever a player or permanent becomes the target …" (Loki). */
      orAnyPlayerTargeted?: true;
      /** `becomesTargeted`: "or a creature spell you control" (Surrak): matching stack spells too. */
      orYourSpellTargeted?: Selector;
      /**
       * "When this creature enters **from a graveyard**" (Triarch Praetorian) / "enters **from
       * your graveyard**" (Flayer of the Hatebound) — part of the enters event: the zone the
       * permanent moved from (CR 603.6a, 603.10). `graveyardOwner: 'you'` requires the card to
       * have been in the ability controller's graveyard, which a card only ever is when its owner
       * is that player.
       */
      entersFrom?: {
        zone: 'graveyard';
        graveyardOwner?: 'you';
        /** "…entered or were cast from a graveyard" (Twilight Diviner): its cast record counts too. */
        orCastFrom?: true;
      };
      /**
       * "…enter, if none of them were cast or no mana was spent to cast them" (Satoru, the
       * Infiltrator): every permanent in the firing (the whole group for an aggregate head) was
       * either not cast or cast with no mana spent, read from its cast record. A fact about the
       * event, so the resolution recheck (CR 603.4) cannot change it.
       */
      entersWithoutManaSpentToCast?: true;
      /** "Enters from anywhere other than your hand" (The Lost and the Damned). */
      entersNotFromYourHand?: true;
      /** "Whenever one or more lands enter … without being played" (Deep Gnome Terramancer). */
      entersWithoutBeingPlayed?: true;
      /** `putIntoGraveyardFromAnywhere`: the turn's first land cards into your graveyard. */
      firstLandsThisTurn?: true;
      /** `dealtDamage`: more than was lethal (CR 120.10); the amount is that excess. */
      excess?: true;
      /**
       * "is put into a graveyard from the battlefield or is put into exile from the battlefield"
       * (Psychomancer), "dies or is put into exile from the battlefield" (God-Eternal Rhonas): the
       * zones a `leavesBattlefield` event must have gone to.
       */
      leavesTo?: ('graveyard' | 'exile' | 'hand' | 'library' | 'command')[];
      /**
       * "Whenever ~ attacks, destroy target artifact or enchantment **defending player** controls"
       * (Kogla) — for an `attacks` trigger, `eventPlayer` is the player the creature is attacking
       * instead of the attacker's controller.
       */
      defendingPlayerIsEventPlayer?: true;
      /** Keep the attacking player as eventPlayer while grouping attacks per defender. */
      attackingPlayerIsEventPlayer?: true;
      /**
       * "Whenever a creature dies, ~ deals 2 damage to that creature's controller" (Dingus Staff):
       * for a `dies` trigger, `eventPlayer` is the dying permanent's controller as it last existed
       * on the battlefield (CR 603.10a). For an `enters` trigger ("whenever a land an opponent
       * controls enters, that player loses 1 life") it is the entering permanent's controller.
       */
      subjectControllerIsEventPlayer?: true;
      /**
       * `dealsCombatDamageToCreature`: "that creature" is the one that was dealt the damage (Toxin
       * Sliver), so the event object is it rather than the creature that dealt it.
       */
      objectIsDamaged?: true;
      /** `blockedByCreature`: "by a creature without flanking" (CR 702.25a). */
      blockerWithoutKeyword?: KeywordAbility;
      /** `blocks`, `blockedByCreature`: the other creature has this keyword (Mirror Shield). */
      opposingKeyword?: KeywordAbility;
      /** `dealsCombatDamageToPlayer`: only damage to the player this Aura enchants (a Curse). */
      toEnchantedPlayer?: true;
      /**
       * Battalion: "whenever ~ and at least two other creatures attack" — part of the attack
       * event, counted among the attackers declared with it, not an intervening-if (CR 603.4).
       */
      withOtherAttackers?: number;
      /**
       * "attacks alone" (exalted, CR 702.83a): the subject is the only creature declared as an
       * attacker this combat (CR 506.5). Part of the event, read from the declared set.
       */
      alone?: true;
      /**
       * "Whenever ~ attacks for the first time each turn" (Aurelia, the Warleader): only the
       * subject's first declaration as an attacker this turn, read as part of the event.
       */
      firstAttackThisTurn?: true;
      /**
       * `becomesTapped` only: "for the first time during each of your turns" (Tale of Katara and
       * Toph), "your" being the ability's controller. Taps from before it had the ability count.
       */
      firstTapOnYourTurn?: true;
      /** "Becomes crewed for the first time each turn" (Mindlink Mech). */
      firstCrewThisTurn?: true;
      /**
       * `countersPut` with a +1/+1 `counter`: "if it's the first time +1/+1 counters have been put
       * on that permanent this turn" (Botanical Brawler), part of the event.
       */
      firstTimeThisTurn?: true;
      /**
       * `blocks`: "whenever this creature blocks **a creature**" (Wall of Frost): once for each
       * creature it blocks (CR 509.3b), and "that creature" is the blocked one. `blockedByCreature`:
       * "that creature" is the blocker (Barrow-Blade).
       */
      objectIsOpposing?: true;
      /** `destroyed`: "a spell or ability an opponent controls" did it. */
      byOpponent?: true;
      /** `dealsDamageToCreature`: "to a blocking creature" (Kusari-Gama). */
      damagedIsBlocking?: true;
      /** "Whenever ~ attacks a player" (Guild Artisan): not a planeswalker or battle. */
      attacksPlayer?: true;
      /**
       * "Whenever a creature deals combat damage to one of your opponents" (Edric, Spymaster of
       * Trest): for `dealsCombatDamageToPlayer`, only damage to an opponent of the controller.
       */
      toOpponent?: true;
      /**
       * "Whenever a creature deals [combat] damage to you" (Teysa, No Mercy): for
       * `dealsCombatDamageToPlayer` and `dealsDamageToPlayer`, only damage to the controller.
       */
      toYou?: true;
      /** The same for one player, named as the ability was granted (Hellish Rebuke). */
      toPlayerId?: PlayerId;
      /** `countersPut`: once for each counter (Flourishing Defenses), not once a permanent. */
      perCounter?: true;
      /** `countersPut`: only a placement that includes this counter kind. */
      counter?: string;
      /**
       * A chapter ability (CR 714.2b): "When one or more lore counters are put onto this Saga, if
       * the number of lore counters on it was less than N and became at least N". The crossing is
       * read from the placement itself, so it is part of the event.
       */
      chapter?: number;
      /** `countersPut`: "Whenever **you** put a counter on …" — the placing player is the controller. */
      byYou?: true;
      /**
       * `becomesTapped` only: the permanent was tapped to activate a mana ability ("taps a land for
       * mana", War's Toll), not by a tap effect or another cost. The player who tapped it is the
       * event player.
       */
      forMana?: true;
      /** `dealtDamage`: noncombat damage only (Smaug the Impenetrable). */
      noncombat?: true;
      /** `dealtDamage`: combat damage only (Wall of Essence). */
      combat?: true;
      /** `dies`: it was dealt damage this turn by the watching permanent (Predator Ooze). */
      damagedBySourceThisTurn?: true;
      /** `dies`: it was dealt damage this turn by a permanent this matched as it did (Shelob). */
      damagedBy?: Selector;
      /** Aggregate: `triggerCount` is how many players were dealt the damage (Hordewing Skaab). */
      countPlayers?: true;
      /** `putIntoGraveyardFromAnywhere`: only cards that came from this zone (Dreadhound). */
      cardFrom?: 'library';
      /** "This ability triggers only once each turn." */
      oncePerTurn?: true;
    }
  /**
   * "Whenever you cast a Dragon spell" — the subject is a spell on the stack, so it is matched
   * by its *card* characteristics rather than as a permanent.
   */
  | {
      when: 'castsSpell';
      /** `enchanted`: "enchanted player" (Maddening Hex). */
      caster: 'you' | 'opponent' | 'each' | 'enchanted';
      filter?: Selector;
      /** At least one announced permanent target must match this selector. */
      targetFilter?: Selector;
      /**
       * "Targets only this creature" (Zada), "only a single creature" (Ivy): every target the spell
       * announced is the one permanent `targetFilter` matched, and there is no other.
       */
      onlyTarget?: true;
      /** Fire only for this numbered spell by that caster during the current turn. */
      ordinal?: number;
      /**
       * Where the spell was cast from, read from its cast record (CR 601.2a): "casts a spell
       * from a graveyard" (River Kelpie) or "from anywhere other than your hand" (Keeper of
       * Secrets — the command zone, exile and the library all count). `exile` is "from exile"
       * (Nalfeshnee); `yourGraveyard` / `yourLibrary` are the caster's own zone (Melek).
       */
      castFrom?: 'graveyard' | 'notHand' | 'hand' | 'exile' | 'yourGraveyard' | 'yourLibrary';
      /** "Casts an instant or sorcery card" (Eye of the Storm): not a copy of one (CR 707.12). */
      cardOnly?: true;
      /** Magecraft's "cast or copy": also fires once for each copy put on the stack (CR 707.10). */
      orCopies?: true;
      /** "A spell other than the first spell they cast each turn" (Curse of Shaken Faith): 2. */
      fromOrdinal?: number;
      /**
       * "With mana value equal to the number of charge counters on ~" (Chalice of the Void): the
       * counters as the spell is cast, never rechecked.
       */
      manaValueIsCounters?: string;
      /** "With the same name as a card in their graveyard" (Dragonlord Kolaghan). */
      sameNameInGraveyard?: true;
      /** "a spell that shares a creature type with this creature" (Folk Hero): both as they are now. */
      sharesCreatureType?: true;
      /**
       * "If it's the first instant spell, the first sorcery spell, or the first Otter spell … you've
       * cast this turn" (Alania): the first of its caster's spells to match any one of these.
       */
      firstOfKinds?: Selector[];
    }
  /**
   * "At the beginning of your/each upkeep|end step" — `player` says whose step counts.
   * `beginningOfCombat` is CR 507.1's begin combat step, queued the same way.
   */
  | {
      when:
        | 'upkeep'
        | 'endStep'
        | 'untapStep'
        | 'drawStep'
        | 'beginningOfCombat'
        | 'endOfCombat'
        /** CR 514: only delayed triggers use it (Thawing Glaciers). */
        | 'cleanupStep';
      /**
       * `'enchanted'`: only the step of the player this Aura enchants ("at the beginning of enchanted
       * opponent's end step", Tenuous Truce); the event player is that player.
       * `'enchantedController'`: "the upkeep of enchanted creature's controller" (Stab Wound).
       */
      player: 'you' | 'each' | 'enchanted' | 'enchantedController' | 'opponent';
      /** "At the beginning of each end step, enchanted player mills …": the event player is them. */
      aboutEnchantedPlayer?: true;
    }
  /**
   * "At the beginning of each of your main phases" (Frontier Siege's Khans mode) — fires at
   * BOTH precombat and postcombat main, unlike the single-step triggers above.
   */
  | { when: 'mainPhase'; player: 'you' | 'each' | 'enchanted' }
  /**
   * A state trigger (CR 603.8): "When ~ has no ice counters on it" (Dark Depths). It triggers as
   * soon as `state` is true, and not again while that ability is waiting or on the stack.
   */
  | { when: 'stateIs'; state: Condition }
  /**
   * "At the beginning of your first main phase" (Black Market Connections) — the PRECOMBAT main
   * only, so it is a separate event from `mainPhase`, which deliberately fires at both.
   */
  | { when: 'precombatMain'; player: 'you' | 'each' }
  | { when: 'secondMainPhase'; player: 'you' | 'each' }
  /** "Whenever you gain life" (Dawn of Hope) — player-scoped, like the step triggers above. */
  /** `firstTimeEachTurn`: "for the first time each turn" (Vanguard Seraph): the player's first gain this turn. */
  | { when: 'gainsLife'; player: 'you' | 'each' | 'opponent'; firstTimeEachTurn?: true }
  /**
   * "Whenever you commit a crime" (CR 700.13): you cast a spell, activate an ability, or put a
   * triggered ability on the stack that targets an opponent, anything an opponent controls, or a
   * card in an opponent's graveyard. `oncePerTurn`: "This ability triggers only once each turn."
   */
  | { when: 'commitsCrime'; player: 'you' | 'opponent'; oncePerTurn?: true }
  /** "Whenever an opponent plays a land" (Burgeoning): the special action, not an entry (CR 305.4). */
  | {
      when: 'playsLand';
      player: 'you' | 'each' | 'opponent';
      /** "plays a legendary land" (Shanid), "plays another land" (City of Traitors). */
      filter?: Selector;
      /** "plays a land from exile" (Pia Nalaar, Consul of Revival). */
      playedFrom?: 'exile';
    }
  /**
   * "Whenever you expend N" (CR 700.14): you spend your Nth total mana this turn, on anything.
   * One payment can reach several thresholds; each is reached once a turn.
   */
  | { when: 'expends'; player: 'you'; threshold: number }
  /** "Whenever you roll one or more dice" (CR 706): once per instruction to roll. */
  /** `natural`: "when you roll a natural 20", one kept die that shows that number (Critical Hit). */
  | { when: 'rollsDice'; player: 'you'; natural?: number }
  /** "Whenever you fully unlock a Room" (CR 709.5i): a Room you control gains its second door. */
  | { when: 'fullyUnlocksRoom'; player: 'you' }
  /** "Whenever you put one or more counters on a permanent or player" (All Will Be One). */
  | { when: 'putsCounters'; player: 'you' }
  /**
   * "Whenever you lose life" (CR 119.3): queued once per life-loss event, damage included, with
   * the amount actually lost. `firstTimeEachTurn`: "for the first time each turn" (Intermediate
   * Chirography), part of the event — only the turn's first loss by that player fires it.
   */
  /** "Whenever you pay life" (Font of Agonies): the amount paid, not what a doubler made of it. */
  | { when: 'paysLife'; player: 'you' }
  | { when: 'losesLife'; player: 'you' | 'each' | 'opponent'; firstTimeEachTurn?: true }
  /** "Whenever you investigate for the first time each turn" (Erdwal Illuminator). */
  | { when: 'investigates'; player: 'you'; firstTimeEachTurn?: true }
  /**
   * "Whenever a player loses the game" (Ramses). `attackedBy`: "if they were attacked this turn by
   * an Assassin you controlled", read as each attacker was declared.
   */
  | { when: 'losesGame'; player: 'each' | 'opponent'; attackedBy?: Selector }
  | {
      when: 'drawsCard';
      player: 'you' | 'each' | 'opponent';
      /**
       * "draws their second card each turn": only the draw that makes the player's count this turn
       * exactly N. Part of the event, so the trigger is not rechecked on resolution.
       */
      ordinalThisTurn?: number;
    }
  | { when: 'foretells'; player: 'you' }
  /** "Whenever you scry" / "Whenever you surveil" (CR 701.22, 701.25): one event per keyword action. */
  | { when: 'scries'; player: 'you' }
  /**
   * "Whenever an opponent searches their library" (Archivist of Oghma, CR 701.23): once per
   * search, whether or not a card is found. Someone else searching that library is not this event.
   */
  | { when: 'searchesLibrary'; player: 'you' | 'each' | 'opponent' }
  /** "Whenever players finish voting" (Grudge Keeper): once for a whole vote. */
  | { when: 'votingFinished'; player: 'each' }
  /**
   * "Whenever a spell or ability is put onto the stack, if it has a single target" (Grip of Chaos):
   * every player's, copies and triggered abilities included. The condition is part of the event and
   * is looked at again on resolution.
   */
  | { when: 'putOntoStackWithOneTarget'; player: 'each' }
  /** "Whenever a spell or ability you control counters a spell" (Baral): once per spell countered. */
  | { when: 'countersSpell'; player: 'you' }
  /** "Whenever you proliferate" (CR 701.34): once per action, even with nothing chosen. */
  | { when: 'proliferates'; player: 'you' }
  | { when: 'surveils'; player: 'you' }
  /** "Whenever you discover" (Curator of Sun's Creation, CR 701.57): the amount is the value. */
  | { when: 'discovers'; player: 'you' }
  /** "Whenever you manifest dread" (Paranormal Analyst). */
  | { when: 'manifestsDread'; player: 'you' }
  /**
   * "Whenever you activate an ability that isn't a mana ability" (Verrak, Rowan Kenrith's emblem):
   * queued as the ability is put on the stack (CR 602.2), after its costs are paid. Mana abilities
   * never get here. `lifePaid`: "if life was paid to activate it", a fact of that activation, so
   * the CR 603.4 resolution recheck cannot change it. The amount is the `lifePaid` value.
   */
  | {
      when: 'activatesAbility';
      /** `'each'`: "an ability of equipped creature is activated", by any player. */
      player: 'you' | 'opponent' | 'each';
      lifePaid?: true;
      /** "an ability of a creature or land": the permanent whose ability it is (Runic Armasaur). */
      sourceFilter?: Selector;
    }
  /**
   * "Whenever a source you control deals damage" to one or more permanents or players (The Red
   * Terror), spells included: once for each source in a damage event. With `eachHit`, once for each
   * permanent or player it damages (Ghyrson Starn, Kelermorph).
   */
  | {
      when: 'sourceDealsDamage';
      player: 'you';
      eachHit?: true;
      /** An instant or sorcery spell that targets only the creature it damages (Imodane). */
      spellTargetsOnlyIt?: true;
      /** "Exactly 1 damage". */
      exactly?: number;
      /** "Another source". */
      other?: true;
      /** "A red source". */
      color?: Color;
    }
  /**
   * "Whenever damage that would be dealt to you is prevented" (Selfless Squire): queued once per
   * prevention applied to one damage event to the player, carrying the amount it prevented
   * (`damageDealt` in the ability's value scope).
   */
  | { when: 'damagePreventedToPlayer'; player: 'you' | 'each' }
  /**
   * "Whenever a source an opponent controls deals damage to you" (Michiko Konda): queued once per
   * source's damage event to a player, only if damage was actually dealt (infect counts, CR
   * 702.90b). `player` is the damaged player. The event player is the SOURCE's controller, and
   * `sourceController: 'opponent'` limits it to sources the watcher's controller's opponents control.
   */
  | {
      when: 'playerDealtDamage';
      /** `'opponent'`: an opponent of the watcher's controller was dealt it. */
      player: 'you' | 'each' | 'opponent';
      /** `'you'`: a source the watcher's controller controls (Niv-Mizzet, Visionary). */
      sourceController?: 'opponent' | 'you';
      /** "deals noncombat damage" (CR 120.2b): combat damage does not trigger it. */
      noncombat?: true;
      /** "deals 5 or more damage" (Dragonborn Champion): what that source dealt in this event. */
      minAmount?: number;
    }
  /**
   * "Whenever a player attacks ..." (Firemane Commando, Breena, Mangara, Ever-Watching Threshold,
   * Frontier Warmonger, Tenuous Truce): queued once as an attack declaration is made (CR 508.2a),
   * for each player who declared attackers that `attacker` names, relative to the watcher's
   * controller. The event player is the attacking player.
   *
   * The attackers form a group whose size is checked when the event happens (`minAttackers`,
   * default 1 — a trigger condition, not an intervening-if) and which the ability's value scope
   * remembers by object. `attacking` narrows the group to creatures attacking a given player (and
   * optionally that player's planeswalkers); `perDefender` makes one group, and one firing, per
   * attacked player instead of one per attacking player, with `attackedPlayerId` bound to it.
   * An attack on a planeswalker is never an attack on its controller (CR 506.2).
   */
  | {
      when: 'attackDeclared';
      attacker: 'you' | 'opponent' | 'otherPlayer' | 'any' | 'enchantedPlayer';
      /**
       * Whom the attackers attack. `planeswalkers` also counts their planeswalkers;
       * `planeswalkersOnly` counts only those ("attacks one or more planeswalkers you control").
       */
      attacking?: {
        who: 'you' | 'opponent' | 'enchantedPlayer';
        planeswalkers: boolean;
        planeswalkersOnly?: true;
      };
      perDefender?: boolean;
      minAttackers?: number;
      /** Only attackers this matches form the group ("one or more non-Toy creatures"). */
      attackerFilter?: Selector;
    };

/**
 * When a triggered ability fires.
 *
 * `condition` is the *intervening-if* clause (CR 603.4) — "When ~ enters, **if you control a
 * creature with power 4 or greater**, draw a card". It is checked twice: when the ability would
 * trigger, and again as it resolves. Both checks are required, and skipping the second is a
 * classic engine bug (the board can change while the trigger sits on the stack).
 */
export type TriggerSpec = TriggerHead & {
  condition?: Condition;
  /** Attack-event qualification, checked only when attackers are declared, not on resolution. */
  eventCondition?: Condition;
};

export const SELF_SUBJECT: TriggerSubject = { kind: 'self' };

/**
 * A single ability — the unit the DSL executes. A spell is one `spell` ability; each
 * triggered line is a `triggered` ability. Mana abilities are represented separately
 * (`ManaAbilitySpec`) because they never use the stack.
 */
/**
 * One option of a villainous choice. `by: 'them'`: the player facing the choice follows it as
 * their own instruction; otherwise the ability's controller does, with that player as "that player".
 */
export interface VillainousOption {
  description: string;
  by?: 'them';
  effects: Effect[];
}

export interface Ability {
  kind: 'spell' | 'triggered' | 'activated';
  /** Triggered abilities only: the event that puts this on the stack. */
  trigger?: TriggerSpec;
  /** Triggered "you may …": a yes/no decision on resolution (brief §5.6). */
  optional?: boolean;
  /** Declared target slots, in order; `Effect.target` indexes into this. */
  targets: TargetSpec[];
  effects: Effect[];
  description?: string;
  /**
   * "This spell can't be countered" (Last March of the Ents, CR 601). A property of the spell
   * object itself, not something it does at resolution — checked by the `counter` executor and
   * `counterUnlessPays` before either actually removes it from the stack, the same DEBT-style
   * "still a legal target, but the consequence is prevented" pattern as `indestructible`/`destroy`.
   */
  cantBeCountered?: boolean;
  /**
   * "Choose one — •… •…" (CR 700.2, Crux of Fate). The mode is chosen at announcement
   * (CR 601.2b), before targets — so `computePriorityOptions`/`applyPriorityAction` enumerate
   * one CAST OPTION per mode (the same "the option menu is the contract" treatment `{X}`
   * already gets) rather than asking a resolution-time decision; the chosen mode's `effects`
   * are substituted for `effects` at cast time, and the executor never sees `modes` at all.
   * minChoices and maxChoices capture fixed modal counts; maxChoicesIf can raise the maximum
   * when a state condition is true at announcement.
   */
  modes?: {
    minChoices: number;
    maxChoices: number;
    /** Whether a modal choice may select the same mode more than once. */
    repeatable?: boolean;
    /** Trigger announcement may decline the entire fixed modal selection, choosing no modes. */
    optional?: true;
    /** A state-dependent maximum announced at cast time (for example, two while controlling a commander). */
    maxChoicesIf?: { condition: import('./condition').Condition; maxChoices: number };
    /** Escalate-style cost paid once for every chosen mode beyond the first. */
    additionalCostPerChoiceBeyondFirst?: AbilityCost[];
    options: {
      effects: Effect[];
      description?: string;
      additionalCost?: AbilityCost[];
      /** Global target-slot indexes announced only when this mode is chosen. */
      targetSlots?: number[];
    }[];
  };
  /**
   * "Whenever a Dragon you control enters, you may pay {R}. If you do, return this card from
   * your graveyard to your hand" (Spit Flame, CR 603.6d) — a triggered ability that functions
   * while its source sits in the graveyard rather than the battlefield.
   */
  functionsInGraveyard?: true;
  /**
   * "This ability triggers only once each turn" on a head with no per-object dispatcher limit
   * (cast, discard, life and other player events): after this source's first trigger in a turn,
   * later ones are removed before they go on the stack. Extra-trigger effects cannot raise it
   * above one (CR 603.2d). Object heads keep the limit on `TriggerSpec.oncePerTurn`.
   */
  triggersOncePerTurn?: true;
  /**
   * "You may … Do this only once each turn" (Ondu Spiritdancer): an optional trigger still
   * triggers every time, but once its controller has said yes this turn, later resolutions do
   * nothing.
   */
  doOnceEachTurn?: true;
  /**
   * What X is in a target's "mana value X or less": "counter target spell with mana value X or
   * less, where X is the number of Faeries you control" (Spellstutter Sprite), or a stat below the
   * trigger object's ("target creature card with lesser mana value"). Read as the target is chosen
   * and again as the ability resolves (`bindTargetsX`).
   */
  targetsX?: Value;
  /** "This ability can't be copied" (Gogo, Master of Mimicry). */
  cantBeCopied?: true;
}

/**
 * Flanking (CR 702.25a): "Whenever this creature becomes blocked by a creature without flanking,
 * the blocking creature gets -1/-1 until end of turn."
 */
export const FLANKING_TRIGGER: Ability = {
  kind: 'triggered',
  trigger: {
    when: 'blockedByCreature',
    subject: { kind: 'self' },
    objectIsOpposing: true,
    blockerWithoutKeyword: 'flanking',
  },
  optional: false,
  targets: [],
  effects: [{ op: 'pumpUntilEot', target: 'triggerObject', power: -1, toughness: -1 }],
  description: 'Flanking',
};

/** The triggered half of decayed (CR 702.147a). */
export const DECAYED_TRIGGER: Ability = {
  kind: 'triggered',
  trigger: { when: 'attacks', subject: { kind: 'self' } },
  optional: false,
  targets: [],
  effects: [
    {
      op: 'registerDelayedTrigger',
      when: 'endOfCombat',
      expiry: 'onFire',
      target: 'source',
      sameObject: true,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'sacrifice', target: 'triggerObject' }],
        description: 'Sacrifice it (decayed)',
      },
    },
  ],
  description: 'Decayed',
};
