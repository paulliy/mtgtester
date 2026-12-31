/**
 * The engine's internal card model (brief §6). An `OracleCard` (raw Scryfall projection)
 * is interpreted once into a `CardDefinition`: parsed cost, implemented keywords, mana
 * abilities, spell effects, and triggered abilities. Anything the interpreter cannot fully
 * account for marks the definition `modeled: false` with a reason — the engine halts
 * loudly when such a card's behavior is actually needed, never guesses (brief §6.3).
 */

import type { Color, OracleId } from '@mtg/shared';
import type { ManaUnit, ParsedManaCost } from '../mana/cost';
import type {
  Ability,
  AbilityCost,
  ActivatedAbility,
  KeywordAbility,
  ManaAbilitySpec,
  WardCost,
} from './ability';
import type { Condition } from './condition';
import type { ProtectionQuality, StaticEffect } from './continuous-types';
import type { RuleStatic } from './rule-statics';
import type { Selector } from './selector';

export type { Condition } from './condition';
export type { StaticEffect, ContinuousOp, Characteristics } from './continuous-types';
export type { Value } from './value';
export type { Selector } from './selector';
export type { RuleStatic } from './rule-statics';

// The card model's behavior lives in the ability IR (ADR 0004); re-export the pieces
// consumers reference so existing imports from `definition` keep working.
export { IMPLEMENTED_KEYWORDS, TAP_COST } from './ability';
export type {
  AlternativeCast,
  MdfcLandFace,
  Ability,
  AbilityCost,
  ActivatedAbility,
  Effect,
  EffectRef,
  KeywordAbility,
  ManaAbilitySpec,
  SearchDestination,
  TargetKind,
  TargetSpec,
  TriggerHead,
  TriggerSpec,
  TriggerSubject,
  TriggerWhen,
} from './ability';

/** Fully interpreted back face of a transforming double-faced permanent. */
export interface BackFace {
  name: string;
  typeLine: string;
  oracleText: string;
  manaCostText: string | null;
  frontOracleText: string;
  frontManaCostText: string | null;
  manaCost: ParsedManaCost | null;
  hasUnsupportedCost: boolean;
  supertypes: string[];
  types: string[];
  subtypes: string[];
  colors: Color[];
  power: number | null;
  toughness: number | null;
  loyalty: number | null;
  defense: number | null;
  /** Interpreted second face for a transforming double-faced permanent. */
  backFace?: BackFace;
  keywords: KeywordAbility[];
  ward?: WardCost;
  protectionFrom?: ProtectionQuality[];
  manaAbilities: ManaAbilitySpec[];
  activatedAbilities: ActivatedAbility[];
  entersTapped: boolean;
  entersTappedUnless?: Condition;
  entersWithCounters?: Record<string, number | import('./value').Value>;
  triggers: Ability[];
  staticEffects: StaticEffect[];
  ruleStatics: RuleStatic[];
  cantBlock?: boolean;
  cantBeBlocked?: boolean;
}
/** Interpreted card. Immutable; one per oracle id per game. */
export interface CardDefinition {
  oracleId: OracleId;
  /**
   * A representative Scryfall printing id, for image lookup in the UI (Phase 4). Absent for
   * synthetic token definitions (`registerTokenDef`), which have no real printing.
   */
  scryfallId?: string;
  name: string;
  typeLine: string;
  supertypes: string[];
  types: string[];
  subtypes: string[];
  colors: Color[];
  /**
   * Color identity (CR 903.4), verbatim from Scryfall. Distinct from `colors`: it includes mana
   * symbols in rules text, which is why a commander's identity — what "your commander's color
   * identity" mana abilities read — cannot be derived from `colors`.
   */
  colorIdentity: Color[];
  /** Parsed cost; null for lands / cost-less cards (and for unmodeled costs). */
  manaCost: ParsedManaCost | null;
  /** True if the printed cost contains symbols we cannot pay ({2/W}, snow, …). */
  hasUnsupportedCost: boolean;
  /** Parsed printed P/T; null for non-creatures. `*` values are unmodeled. */
  power: number | null;
  toughness: number | null;
  /** Parsed starting loyalty (planeswalkers, CR 306.5b); null otherwise. `*` is unmodeled. */
  loyalty: number | null;
  /** Parsed starting defense (battles, CR 310.6); null otherwise. `*` is unmodeled. */
  defense: number | null;
  /** Interpreted second face for a transforming double-faced permanent. */
  /**
   * The inset prepare spell of a preparation card (CR 722.2): alternative characteristics used
   * only by the copy a prepared permanent lets its controller cast (CR 722.3c).
   */
  prepareSpell?: CardDefinition;
  /**
   * A Room's two doors (CR 709.5), each with the shared type line and its own name, cost and
   * abilities. Off the battlefield the card has both combined (CR 709.4); on it, only the
   * unlocked doors' (`roomDefinition`).
   */
  roomDoors?: [CardDefinition, CardDefinition];
  backFace?: BackFace;
  /** A spell cast transformed (`transformedSpellDefinition`): it enters with its back face up. */
  transformedSpell?: true;
  keywords: KeywordAbility[];
  /** Printed ward cost (CR 702.21), or absent. Parameterized, so not in `keywords`. */
  ward?: WardCost;
  /** Printed "protection from `<quality>`" (CR 702.16). */
  protectionFrom?: ProtectionQuality[];
  manaAbilities: ManaAbilitySpec[];
  /** "`<costs>`: `<effect>`" abilities that use the stack (CR 602). */
  activatedAbilities: ActivatedAbility[];
  entersTapped: boolean;
  /**
   * "enters tapped unless <condition>" / "as this enters, you may pay 2 life; if you don't, it
   * enters tapped" — a replacement effect applied as the permanent enters (CR 614.1c), NOT a
   * trigger. When present it decides tapped-ness and `entersTapped` is ignored: the permanent
   * enters tapped exactly when the condition is FALSE.
   */
  entersTappedUnless?: Condition;
  /**
   * "As this enters, choose a color/type/mode" (CR 614.1c-style replacement, not a trigger) —
   * Caged Sun's color, Cloud Key's card type, Frontier Siege's mode. The chosen `key` is stored
   * on the permanent (`EnginePermanent.chosenOption`) for later statics/triggers to read back
   * via the `chosenColor` selector or a `chosenOptionIs` condition, rather than each card
   * inventing its own memory field.
   */
  /**
   * "If this artifact would enter, you may discard a land card instead. If you do, put this
   * artifact onto the battlefield. If you don't, put it into its owner's graveyard." (Mox Diamond):
   * a replacement (CR 614.1c) whenever it would enter from another zone. Its controller may
   * discard a card matching `filter` from their hand; declining sends it to its owner's graveyard.
   *
   * With `sacrifice`, the payment is that many permanents matching `filter` they control instead:
   * "If this land would enter, sacrifice two untapped lands instead." (Lotus Vale, Scorched Ruins).
   */
  entersUnlessDiscard?: { filter: Selector; sacrifice?: number };
  /**
   * Devour N (CR 702.82a): as this enters, you may sacrifice any number of creatures, and it enters
   * with N +1/+1 counters on it for each.
   */
  devour?: number;
  /**
   * "As this creature enters, remove all counters from all permanents. This creature enters with a
   * +1/+1 counter on it for each counter removed this way." (Thief of Blood)
   */
  entersTakingCounters?: true;
  /** "Enters with your choice of a trample counter or a menace counter on it": the kinds offered. */
  entersWithCounterOfChoice?: string[];
  /**
   * "If this would be put into a graveyard from anywhere, reveal it and shuffle it into its
   * owner's library instead." (Darksteel Colossus, Nexus of Fate): a replacement (CR 614.1a) that
   * functions in every zone, judged on the object as it is about to move. On the battlefield it
   * needs the permanent to still have the ability (not face down, not losing abilities).
   */
  shuffleIntoLibraryInsteadOfGraveyard?: true;
  /**
   * "If a spell or ability an opponent controls causes you to discard this card, put it onto the
   * battlefield instead of putting it into your graveyard" (Wilt-Leaf Liege).
   */
  opponentDiscardToBattlefield?: true;
  /** "If this creature would die, exile it instead." (Gloomshrieker): its own replacement. */
  exileInsteadOfDying?: true;
  /**
   * "Exile this card from your hand: Add {R}." (Simian Spirit Guide): a mana ability that works
   * only from its owner's hand (CR 605.1a), its cost exiling the card. The payment solver offers
   * it as a source (`ManaSource.fromHand`) and spends it only when a payment needs it.
   */
  handManaAbility?: { units: ManaUnit[] };
  entersChoosingOption?: {
    prompt: string;
    /** A printed, closed list — Caged Sun's five colors, Frontier Siege's two modes. */
    options?: { key: string; label: string }[];
    /**
     * "As this enters, choose a creature type" — the domain is not printed and cannot be, so it
     * is computed as the permanent enters (see `moveObject`). Mutually exclusive with `options`.
     */
    domain?: 'creatureType';
  };
  /**
   * Counters the permanent enters the battlefield with (CR 614.1c) — a replacement effect,
   * NOT a triggered ability. The distinction is load-bearing: as a trigger, a 0/0 that
   * "enters with three +1/+1 counters" would briefly exist at 0 toughness and die to a
   * state-based action before its own trigger could resolve.
   */
  entersWithCounters?: Record<string, number | import('./value').Value>;
  /**
   * Counters it enters with that count "the chosen type" (Banner of Kinship), placed once its
   * as-enters choice is made.
   */
  entersWithCountersAfterChoice?: Record<string, import('./value').Value>;
  /** "As this creature enters, roll X d6": it enters with that many counters (Neverwinter Hydra). */
  entersWithDiceTotal?: { counter: string; dice: import('./value').Value; sides: number };
  /** Additional counters applied by static replacement effects as another permanent enters. */
  additionalCountersOnEntry?: {
    affects: import('./selector').Selector;
    counter: string;
    count: import('./value').Value;
  }[];
  /**
   * What other permanents enter as: "each other creature you control enters … as a Mutant in
   * addition to its other types" (Master Biomancer), "as a historic permanent you control enters,
   * it becomes a 7/7 Dinosaur creature in addition to its other types" (Displaced Dinosaurs). It
   * stays that way after this permanent has left.
   */
  othersEnterAs?: {
    affects: import('./selector').Selector;
    becomes: import('./ability').CharacteristicChange[];
  }[];
  /**
   * Duplicant: "As long as a card exiled with this creature is a creature card, this creature
   * has the power, toughness, and creature types of the last creature card exiled with it. It's
   * still a Shapeshifter." A layer 4 and layer 7b effect over `exiledWithIds` (CR 607.2a).
   */
  copyLastExiledCreature?: boolean;
  /** Grants an energy alternative cost to permanent spells while this permanent is controlled. */
  energyAlternativeCost?: number;
  /** Triggered ability fired when a named counter crosses a threshold on this permanent. */
  counterThresholdTriggers?: { counter: string; threshold: number; ability: Ability }[];
  /** For instants/sorceries: the spell's ability (kind 'spell'), or null. */
  spellAbility: Ability | null;
  /**
   * "This spell can't be countered" (CR 601), surfaced independent of `spellAbility` because a
   * PERMANENT card can print it too (Dragonlord Dromoka) — meaning the spell that becomes that
   * permanent, which has no `spellAbility` to carry the flag on. `apply.ts` reads this to give
   * such a cast a minimal (zero-effect) stack `Ability` so `protectedFromCounter` can see it.
   */
  spellCantBeCountered?: boolean;
  /** "X can't be 0" (Mind Grind): the least X that may be announced. */
  minX?: number;
  /** Alternative casting costs/modes (e.g. Overload). */
  alternativeCasts?: import('./ability').AlternativeCast[];
  /**
   * "You may cast this card from your graveyard" (Their Number Is Legion): the card's own
   * permission, paid at its normal cost (X included). Unlike a `playFromZone` static, nothing is
   * consumed when it is used.
   */
  castFromGraveyard?: true;
  /** "You may cast this card from exile" (Misthollow Griffin): while it is face up there. */
  castFromExile?: true;
  /** Mayhem without a cost (CR 702.187c): playable from the graveyard the turn it's discarded. */
  mayhemPlay?: true;
  /**
   * "… as long as you control a Zombie" (Gravecrawler) / "… if you gained life this turn"
   * (Oathsworn Vampire): the `castFromGraveyard` permission exists only while this holds, read as
   * its owner begins to cast it (CR 601.3).
   */
  castFromGraveyardCondition?: Condition;
  /**
   * Costs added when the card is cast from the graveyard under its own `castFromGraveyard`
   * permission ("by discarding a card in addition to paying its other costs" — Dragon Man).
   */
  castFromGraveyardCosts?: AbilityCost[];
  /**
   * "Cast this spell only during an opponent's turn" (Delirium): a condition on the caster that
   * must hold to cast the spell at all, checked when offering the cast and again as it is cast.
   */
  castRestriction?: Condition;
  /** "You may cast this spell without paying its mana cost if you control a commander." */
  commanderFreeCast?: boolean;
  /** "This spell can't be copied" (Display of Power): copy effects create no copy of it. */
  cantBeCopied?: true;
  /** Additional costs paid while announcing a spell (CR 601.2h), apart from its mana cost. */
  spellAdditionalCosts?: AbilityCost[];
  /**
   * "As an additional cost to cast this spell, <A> or <B>" (Bone Shards): the caster chooses one
   * while announcing the spell (CR 601.2b) and pays it with the other costs (CR 601.2h). Each
   * choice is its own cast option, like a mode.
   */
  spellAdditionalCostChoices?: Array<{ description: string; costs: AbilityCost[] }>;
  /** A promise made during announcement, fulfilled before resolving spell effects. */
  gift?: 'treasure' | 'card' | 'extraTurn';
  /** The spell announces an X used by an additional cost even though its mana cost has no X. */
  announcesX?: boolean;
  /** An optional announced additional mana cost such as kicker, squad, or offspring. */
  optionalAdditionalCost?: {
    mechanic: 'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback';
    cost: ParsedManaCost;
    /** What it costs besides mana: "Buyback—Discard two cards" (Forbid). */
    costs?: import('./ability').AbilityCost[];
    repeatable?: true;
  };
  /** Ravenous uses the spell's announced X for entry counters and its X>=5 draw trigger. */
  ravenous?: true;
  /**
   * "You may have this enter the battlefield as a copy of …" (CR 707.2, as-enters
   * replacement — Dack's Duplicate, Spark Double, Sculpting Steel). `selector` is a
   * `Selector`, not a `TargetKind`: this is a replacement-effect choice resolved as the
   * permanent enters, not an announced stack target.
   */
  entersAsCopy?: import('./ability').CopyExceptions & {
    /** Eligible copy candidates, e.g. `ofType('Creature')` or `allOf(YOURS, anyOf(ofType('Creature'), ofType('Planeswalker')))`. */
    selector: import('./selector').Selector;
    /**
     * Where the copied object is: the battlefield unless this says so. "Any creature card in a
     * graveyard" (Body Double) is a card in any graveyard, matched by its printed values.
     */
    from?: 'graveyards';
    /** "enter tapped as a copy" (Vesuva): tapped only when it does copy something. */
    tapped?: true;
    /** "become a copy … until end of turn" as it enters (Cursed Mirror). */
    untilEot?: true;
    /** "with mana value less than or equal to the amount of mana spent to cast" it (Mockingbird). */
    maxManaValueSpent?: true;
    /** "except it enters with X additional +1/+1 counters on it" (Altered Ego). */
    entersWithCounters?: Record<string, number | import('./value').Value>;
    /**
     * Those counters only "if you control that creature" (Undercover Operative), or "if it's a
     * creature" as it enters (Moritte of the Frost).
     */
    countersOnlyIf?: 'youControlCopied' | 'creature';
    /**
     * "When you do, …" (Superior Spider-Man, Wall of Stolen Identity): a reflexive trigger
     * (CR 603.12) whose event object is the copied object.
     */
    whenYouDo?: import('./ability').Ability;
    /** A counter added on entry, chosen by the copy's own resulting type (Spark Double). */
    addCounterByType?: { creatureCounter: string; planeswalkerCounter: string; count: number };
  };
  /** Morph is represented as a face-down cast/activation marker in the authored model. */
  morphCost?: ParsedManaCost;
  /**
   * Printed "Foretell [cost]" (CR 702.143a): during your turn, pay {2} and exile this card from
   * your hand face down; cast it on a later turn for this cost.
   */
  foretellCost?: ParsedManaCost;
  /**
   * Printed "Plot [cost]" (CR 702.170a): during your main phase with an empty stack, pay it and
   * exile this card from your hand; cast it for free on a later turn as a sorcery.
   */
  plotCost?: ParsedManaCost;
  /** It has reconfigure: attached to a creature, it isn't a creature itself (CR 702.151b). */
  reconfigure?: true;
  /**
   * Printed "Suspend N—[cost]" (CR 702.62a): any time you could cast this card, pay `cost` and
   * exile it from your hand with `timeCounters` time counters on it (a special action).
   */
  suspend?: { timeCounters: number; cost: ParsedManaCost };
  /**
   * Printed "Dredge N" (CR 702.52a): while this card is in its owner's graveyard and they have at
   * least N cards in their library, each draw may be replaced by milling N cards and returning
   * this card to their hand. Applied in `drawCards`.
   */
  dredge?: number;
  /**
   * Printed "Madness [cost]" (CR 702.35a): discarded, the card is exiled instead, and its owner may
   * cast it for this cost as the madness trigger resolves; otherwise it goes to the graveyard.
   */
  madness?: ParsedManaCost;
  /**
   * Printed "Miracle [cost]" (CR 702.94a): revealed as the first card its owner draws in a turn,
   * it may be cast for this cost as the miracle trigger resolves. Offered in `drawCards`.
   */
  miracle?: ParsedManaCost;
  /**
   * Instances of vanishing (CR 702.63a): each makes "when the last time counter is removed from
   * this permanent, sacrifice it" (`queueVanishingSacrifice`). The counters it enters with and
   * the upkeep removal are ordinary `entersWithCounters` and a triggered ability.
   */
  vanishing?: number;
  /**
   * Which face-down keyword `morphCost` belongs to: megamorph puts a +1/+1 counter on it as it
   * is turned face up for that cost (CR 702.37b); disguise gives the face-down permanent ward
   * {2} (CR 702.168a). Absent for plain morph.
   */
  faceDownVariant?: 'megamorph' | 'disguise';
  /** "As this creature is turned face up, put five +1/+1 counters on it" (Hooded Hydra). */
  asTurnedFaceUpCounters?: Record<string, number>;
  /** The printed "can't block" characteristic. */
  cantBlock?: boolean;
  /** The printed "can't be blocked" characteristic. */
  cantBeBlocked?: boolean;
  /** Trazyn-style dynamic abilities copied from artifact cards in the controller’s graveyard. */
  artifactGraveyardAbilities?: boolean;
  /** Replaces an empty-library draw with a creature return, as on Out of the Tombs. */
  emptyLibraryCreatureReplacement?: boolean;
  /** "This doesn't untap during your untap step" (Mana Vault, CR 502.3). */
  doesntUntapDuringUntapStep?: boolean;
  /**
   * Total toxic value (CR 702.164b): combat damage this deals to a player also gives that player
   * this many poison counters. Parameterized, so not in `keywords`.
   */
  toxic?: number;
  /** Triggered abilities (kind 'triggered'). */
  triggers: Ability[];
  /** Continuous effects this card contributes while a permanent (static abilities / CDAs). */
  staticEffects: StaticEffect[];
  /**
   * Static abilities that work only while this card is in its owner's graveyard ("As long as this
   * card is in your graveyard and you control a Mountain, creatures you control have haste", Anger;
   * CR 113.6b). "You" is the card's owner, and each keeps its other conditions.
   */
  graveyardStatics?: StaticEffect[];
  /**
   * Rule-modifying statics — cost reduction, "can't be countered", "can't cast spells", casting
   * from a non-hand zone. Distinct from `staticEffects`: those are CR 613 layer ops over
   * permanents, these modify the rules of casting/countering itself (see `rule-statics.ts`).
   */
  ruleStatics: RuleStatic[];
  /**
   * False when any behavior of this card is beyond the Phase 2 engine. The engine halts
   * with `UnmodeledCardError` the moment such a card's behavior is needed (brief §6.3).
   */
  modeled: boolean;
  unmodeledReasons: string[];
  /**
   * The trust tier (H1). Absent means today's default: behavior from the interpreter and the
   * reviewed override registry. `'provisional'` marks a definition built from a machine-checked
   * patch in the review queue that no person has reviewed yet. Such a definition only enters a
   * game whose config sets `allowProvisional`, and it is shown as provisional to every viewer.
   */
  trust?: 'provisional';
  /** Where a provisional definition's patch came from, e.g. `compiler@haiku-worker`. */
  trustSource?: string;
}

export function isCreature(def: CardDefinition): boolean {
  return def.types.includes('Creature');
}

export function isLand(def: CardDefinition): boolean {
  return def.types.includes('Land');
}

export function isInstantOrSorcery(def: CardDefinition): boolean {
  return def.types.includes('Instant') || def.types.includes('Sorcery');
}

export function isLegendary(def: CardDefinition): boolean {
  return def.supertypes.includes('Legendary');
}

/** Card types that resolve/play onto the battlefield as permanents (CR 110.4a). */
export const PERMANENT_CARD_TYPES = [
  'Creature',
  'Artifact',
  'Enchantment',
  'Land',
  'Planeswalker',
  'Battle',
] as const;

/** Permanent card types castable/playable onto the battlefield. */
export function isPermanentCard(def: CardDefinition): boolean {
  return def.types.some((t) => (PERMANENT_CARD_TYPES as readonly string[]).includes(t));
}
