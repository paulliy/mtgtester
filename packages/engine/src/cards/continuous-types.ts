/**
 * Continuous-effect data types (ADR 0005) — the CR 613 layer operations a card contributes.
 * Pure types (no engine imports) so `CardDefinition` can hold them without a cycle. The
 * engine that applies them lives in `effects/continuous.ts`.
 */

import type { Color } from '@mtg/shared';
import type {
  Ability,
  ActivatedAbility,
  KeywordAbility,
  ManaAbilitySpec,
  WardCost,
} from './ability';
import type { Condition } from './condition';
import type { RuleStatic } from './rule-statics';
import type { Selector } from './selector';
import type { Value } from './value';

/**
 * What a permanent can have protection from (CR 702.16a): a color, multicolored (two or more
 * colors, CR 105.4), colorless (no color), everything (CR 702.16j), a card type ("protection from creatures" — the source is a creature), a
 * subtype ("protection from Demons") or creatures of one type (Riders of Gavony).
 */
export type ProtectionQuality =
  | Color
  | 'multicolored'
  | 'colorless'
  | 'everything'
  | ProtectedCardType
  | `subtype:${string}`
  | `creature:${string}`;

/** The card types a card gives protection from, as printed, and the type each one names. */
export const PROTECTED_CARD_TYPES = {
  creatures: 'Creature',
  artifacts: 'Artifact',
  enchantments: 'Enchantment',
  planeswalkers: 'Planeswalker',
  instants: 'Instant',
  sorceries: 'Sorcery',
  lands: 'Land',
  battles: 'Battle',
  kindred: 'Kindred',
} as const;
export type ProtectedCardType = keyof typeof PROTECTED_CARD_TYPES;

/** The type a quality names, or undefined for a color, "multicolored" or a subtype. */
export function protectedCardType(quality: string): string | undefined {
  return Object.hasOwn(PROTECTED_CARD_TYPES, quality)
    ? PROTECTED_CARD_TYPES[quality as ProtectedCardType]
    : undefined;
}

/** One layer operation. The `layer`/`sublayer` fix its place in the CR 613 order. */
export type ContinuousOp =
  // Layer 4 — type-changing.
  | {
      layer: 4;
      /** Card types to add (Mutavault → Creature; kept alongside existing types). */
      addTypes?: string[];
      /** Subtypes to add, keeping the existing ones (Urborg → "a Swamp in addition"). */
      addSubtypes?: string[];
      /** "Is the chosen type in addition to its other types" (Roaming Throne). */
      addChosenSubtype?: true;
      /** "Are the chosen type" (Conspiracy): it replaces their creature types (CR 205.1a). */
      setChosenCreatureSubtype?: true;
      /** Changeling (CR 702.73): every creature type in CR 205.3m. */
      addAllCreatureTypes?: boolean;
      /** Set the land subtype and drop other land subtypes (Blood Moon → Mountain). */
      setLandSubtype?: string;
      /**
       * Replace the ENTIRE type line, dropping every existing type (Sarkhan, the Dragonspeaker's
       * "becomes a … creature" — no "in addition to its other types", unlike Atarka Monument's
       * plain `addTypes`, so he genuinely stops being a planeswalker while this applies).
       */
      setTypes?: string[];
      setSubtypes?: string[];
      /**
       * Replace the creature types and keep every other subtype ("becomes a blue Frog", CR
       * 205.1b): an artifact creature stays an artifact, and an Equipment stays an Equipment.
       */
      setCreatureSubtypes?: string[];
      /**
       * "Isn't a creature" (Theros Gods): removes the creature card type and, unless it is also
       * Kindred, the creature types that went with it (CR 205.1a).
       */
      removeCreatureType?: true;
      /** Supertypes to add ("becomes a legendary …") or to set alongside `setTypes`. */
      addSupertypes?: string[];
      setSupertypes?: string[];
      /**
       * "… named Legitimate Businessperson" (Witness Protection): the name it has instead of its
       * own (CR 201.2). Nothing in the layers reads a name before layer 4, so it is set here.
       */
      setName?: string;
      /** "Isn't legendary" (Aeve, Progenitor Ooze). */
      removeSupertypes?: string[];
      /**
       * Remove the abilities the affected permanent generates from its rules text (CR 305.7,
       * the consequence of Blood Moon *setting* a land's subtype). This is what lets one
       * continuous effect extinguish another's — the core CR 613.8 dependency.
       */
      loseAbilities?: boolean;
    }
  // Layer 6 — ability adding and removing.
  // Layer 5 — color-changing.
  /** `add`: "in addition to its other colors" (Liliana, Death's Majesty), not instead of them. */
  | { layer: 5; setColors: Color[]; add?: true }
  | { layer: 6; addKeyword: KeywordAbility }
  /**
   * Lose these keywords and can't have them (Arcane Lighthouse): removed where the op applies and
   * again after every other layer-6 effect, so a later grant cannot restore them.
   */
  | { layer: 6; denyKeywords: KeywordAbility[] }
  /**
   * Lose these keywords (Shadowspear): removed in timestamp order with the other layer-6 effects
   * (CR 613.7), so a grant with a later timestamp gives them back, unlike `denyKeywords`.
   */
  | { layer: 6; removeKeywords: KeywordAbility[] }
  /** "Creatures with counters on them can't be blocked" (Herald of Secret Streams). */
  | { layer: 6; setCantBeBlocked: true }
  /** "Creatures your opponents control attack each combat if able." */
  | { layer: 6; setMustAttackEachCombat: true }
  /** A static effect that goads each affected creature. */
  | { layer: 6; addGoad: true }
  /** "Other Dragons you control have ward {2}" — parameterized, so not an `addKeyword`. */
  | { layer: 6; addWard: WardCost }
  /** "Has toxic 1" (Prosthetic Injector): adds to the total toxic value (CR 702.164b). */
  | { layer: 6; addToxic: number }
  /**
   * "Commander creatures you own have 'Room abilities of dungeons you own trigger an additional
   * time'" (Dungeon Delver): read from the creature as its controller ventures.
   */
  | { layer: 6; addRoomAbilityTrigger: true }
  /**
   * "Commander creatures you own have 'The first Dragon spell you cast each turn costs {2} less to
   * cast'" (Acolyte of Bahamut): a rule the creature then has, for its own controller.
   */
  | { layer: 6; addRuleStatic: RuleStatic }
  /**
   * "Commander creatures you own have 'Creature tokens you control get +2/+2'" (Inspiring Leader):
   * a static ability whose own effect applies later, in layer 7d, with the creature as its source.
   */
  | { layer: 6; addStaticEffect: GrantedStaticEffect }
  /** "Hexproof from blue and from black" (Veil of Summer, CR 702.11d). */
  | { layer: 6; addHexproofFrom: Color[] }
  /** "Protection from white and from black" (CR 702.16). */
  | {
      layer: 6;
      addProtection: ProtectionQuality[];
      /** "This effect doesn't remove Auras" (Spectra Ward), CR 702.16n: ones already attached stay. */
      sparesAuras?: true;
    }
  /**
   * "Protection from the chosen color" (Flickering Ward) — the color is per-permanent state
   * (`EnginePermanent.chosenOption`), not fixed, so `gatherEffects` resolves this into a
   * concrete `addProtection` per application rather than `applyOpTo` reading it directly.
   */
  | { layer: 6; addProtectionFromChosenColor: true }
  /** "Protection from creatures of the chosen type" (Riders of Gavony): resolved the same way. */
  | { layer: 6; addProtectionFromChosenCreatureType: true }
  /** "Protection from each color that's not in your commander's color identity" (Commander's Plate). */
  | { layer: 6; addProtectionOutsideCommanderIdentity: true }
  /** Grant a triggered ability — "Equipped creature has 'Whenever …'". */
  /**
   * `exceptGranter`: the ability counts what is attached "other than" the permanent granting it
   * (Animal Friend), which the layer pass names (`bindGranter`).
   */
  | { layer: 6; addTrigger: Ability; exceptGranter?: true }
  /** Grant an activated ability — "Equipped creature has '{T}: Deal 1 damage...'". */
  | { layer: 6; addActivatedAbility: ActivatedAbility }
  /** Grant a mana ability — Chromatic Lantern's "Lands you control have '{T}: Add …'". */
  | { layer: 6; addManaAbility: ManaAbilitySpec }
  /**
   * "Has all activated abilities of …" (CR 613.1f): those of other permanents as layer 6 has them
   * when this applies (Marvin, Murderous Mimic), or of cards in every graveyard (Necrotic Ooze),
   * exiled with the source (Dark Impostor) or on top of your library (Conspicuous Snoop).
   * Mana abilities are activated abilities too (CR 605.1a).
   */
  | { layer: 6; addActivatedAbilitiesOf: ActivatedAbilitySource }
  /**
   * "As long as a creature card with flying is in a graveyard, this creature has flying. The same is
   * true for …, landwalk, …, protection, …" (Cairn Wanderer): each of these a card matching `filter`
   * in any graveyard has, with every landwalk and protection ability as that card has it.
   */
  | {
      layer: 6;
      addKeywordsOfGraveyards: {
        filter: Selector;
        keywords: KeywordAbility[];
        landwalk?: true;
        protection?: true;
      };
    }
  /** "Loses all abilities" as an effect in its own right (Humility), distinct from the
   *  CR 305.7 consequence of a layer-4 subtype change. */
  | { layer: 6; loseAllAbilities: true }
  // Layer 7a — characteristic-defining P/T (Tarmogoyf).
  | { layer: 7; sublayer: 'a'; power: Value; toughness: Value }
  // Layer 7b — set P/T to a specific value (Mutavault becomes 2/2).
  | { layer: 7; sublayer: 'b'; power: Value; toughness: Value }
  /** Set toughness alone (Tree of Redemption's exchange with a life total); power is untouched. */
  | { layer: 7; sublayer: 'b'; setToughness: number }
  /** Set power alone (Evra, Halcyon Witness's exchange with a life total); toughness is untouched. */
  | { layer: 7; sublayer: 'b'; setPower: number | Value }
  // Layer 7d — modify (but not set) P/T (Giant Growth pump). 7c is counters, applied inline.
  | { layer: 7; sublayer: 'd'; power: number | Value; toughness: number | Value }
  /** Layer 7e in this numbering (CR 613.4d): switch power and toughness, after everything else. */
  | { layer: 7; sublayer: 'e'; switchPowerToughness: true };

/** Whose activated abilities `addActivatedAbilitiesOf` gives. */
export interface ActivatedAbilitySource {
  from: 'battlefield' | 'allGraveyards' | 'exiledWithSource' | 'yourLibraryTop';
  filter: Selector;
}

/** A static ability another effect gives a permanent: it changes power and toughness (7d). */
export interface GrantedStaticEffect {
  affects: Selector;
  op: Extract<ContinuousOp, { layer: 7; sublayer: 'd' }>;
}

/** A continuous effect a card contributes while it is a permanent (static ability or CDA). */
export interface StaticEffect {
  /** Which permanents it affects (its own permanent for a CDA / self-buff). */
  affects: Selector;
  op: ContinuousOp;
  /** Optional condition evaluated when gathering static effects (e.g. ward while untapped). */
  condition?: Condition;
}

/**
 * A permanent's characteristics after the layer system has been applied. This is the single
 * source of truth: nothing outside the interpreter should read a permanent's types, keywords,
 * abilities or mana production off its `CardDefinition` (ADR 0007).
 *
 * `triggers` and `manaAbilities` live here, not just `keywords`, because layer 6 adds and
 * removes *abilities* — Forge's equivalent layer covers "keywords, spellabilities, triggers,
 * replacements". Keeping them printed-only made "loses all abilities" unrepresentable and
 * forced mana production to be special-cased.
 */
export interface Characteristics {
  /** A name an effect gave it instead of its own (Witness Protection). */
  name?: string;
  supertypes: string[];
  types: string[];
  subtypes: string[];
  /**
   * Colors (CR 105). Layer 5 (color-changing) is NOT implemented, so this is always the
   * printed color — but selectors read it from here, so layer 5 lands in exactly one place
   * when it arrives instead of chasing down printed-color reads (the ADR 0007 problem).
   */
  colors: Color[];
  keywords: KeywordAbility[];
  /**
   * Ward cost (CR 702.21), or null. Parameterized, so it is a field rather than a keyword: a
   * permanent has at most one ward here — the cheapest is not merged, because no card in the
   * pool grants a second one, and silently combining them would be a guess.
   */
  ward: WardCost | null;
  /** Total toxic value (CR 702.164b); absent or 0 for none. */
  toxic?: number;
  /** How many times this has "Room abilities of dungeons you own trigger an additional time". */
  additionalRoomTriggers?: number;
  /** Rules other effects gave this permanent, for its controller (`addRuleStatic`). */
  grantedRuleStatics?: RuleStatic[];
  /** Static abilities other effects gave this permanent, applied in layer 7d. */
  grantedStaticEffects?: GrantedStaticEffect[];
  /** Qualities this permanent has protection from (CR 702.16). */
  protectionFrom: ProtectionQuality[];
  /** The colors this permanent has hexproof from; losing hexproof loses these (CR 702.11). */
  hexproofFrom?: Color[];
  /** The qualities in `protectionFrom` that only effects sparing Auras gave (CR 702.16n). */
  protectionSparingAuras?: ProtectionQuality[];
  /** Computed evasion from a layer-6 effect, separate from printed characteristics. */
  cantBeBlocked: boolean;
  /** `cantBeBlocked` came from a continuous effect, so losing its own abilities keeps it. */
  imposedCantBeBlocked?: true;
  /** Static goad requirements, stored as the controlling player id. */
  staticGoadedBy?: string[];
  /** Static attack requirement checked by combat. */
  mustAttackEachCombat?: boolean;
  /** Triggered abilities the permanent currently has (CR 603). */
  triggers: Ability[];
  /** Mana abilities the permanent currently has — printed, or replaced by a subtype change. */
  manaAbilities: ManaAbilitySpec[];
  /** Activated abilities granted to the permanent. */
  activatedAbilities?: ActivatedAbility[];
  power: number;
  toughness: number;
  /** Power and toughness after layer 7b, before counters and 7d modifications (CR 613.4). */
  basePower?: number;
  baseToughness?: number;
  /**
   * True once this permanent's rules-text abilities have been stripped — by a layer-4 subtype
   * change (CR 305.7) or by a layer-6 "loses all abilities". Continuous effects sourced from
   * it stop existing from that layer onward.
   */
  loseAbilities: boolean;
}
