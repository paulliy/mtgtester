/**
 * Effect sentences for the card grammar (ADR 0038): what an ability does once its cost is paid or
 * its trigger fires. "Draw two cards", "create a 1/1 white Soldier creature token", "destroy
 * target creature", and the modal, reflexive and multi-sentence blocks built from them.
 *
 * Trigger lines live here too, because the recursion runs both ways: an effect can grant a
 * triggered ability ("creatures you control gain 'Whenever this creature attacks, …'"), and a
 * trigger's body is an effect. `parseTriggerHead` (trigger-event.ts) reads the head; this module
 * assembles the ability around it.
 *
 * Every parser returns null for text it does not know, and null leaves the card unmodeled.
 */

import {
  parseFlashThisTurn,
  parseRuleThisTurn,
  parseThisTurnTrigger,
  startsThisTurnTrigger,
} from './this-turn';
import {
  parseCoinFlipSentence,
  parseInsteadSentence,
  parseLifeTotalSentence,
  parseLoseAbilitiesSentence,
  TOP_CARD_IF_RE,
} from './linked-sentences';
import { graveyardCardTarget } from '../target-builders';
import { searchLibraryCards } from '../effect-builders';
import type { Color, OracleCard } from '@mtg/shared';
import { emptyCost, parseManaCost } from '../../mana/cost';
import type { ManaUnit, ParsedManaCost } from '../../mana/cost';
import type { ManaRestriction, SearchDestination } from '../ability';
import { DECAYED_TRIGGER, FLANKING_TRIGGER, IMPLEMENTED_KEYWORDS, SELF_SUBJECT } from '../ability';
import type {
  Ability,
  ActivatedAbility,
  CharacteristicChange,
  Effect,
  EffectRef,
  KeywordAbility,
  TargetKind,
  TargetSpec,
  TemporaryStay,
  TokenCopyFields,
  TokenSpec,
  TriggerHead,
  TriggerSpec,
} from '../ability';
import {
  CARD_TYPE_SINGULARS,
  COLOR_WORDS,
  FIVE_COLORS,
  KEYWORD_SET,
  ORDINAL_TIMES,
  ORDINALS_FROM_TOP,
  parseAmount,
  resolveSubtype,
  SELF_OBJECT_RE,
} from './words';
import {
  ANY_SPELL,
  parseCardFilterPhrase,
  parseMassSubject,
  parseSearchFilter,
  parseSpellFilter,
  parseSubject,
  parseTargetClause,
  parseTriggerSubject,
  splitAnnouncedManaValue,
} from './subject';
import type { CountSlotAllocator, SlotAllocator } from './subject';
import { parseCountPhrase, parseDamageAmount, parseDynamicCountValue } from './amount';
import { INTERVENING_IF_RE, parseConditionClause } from './condition';
import { parseEventCondition } from './event-conditions';
import { parseTriggerHead } from './trigger-event';
import type { Condition } from '../condition';
import type { ProtectedCardType, ProtectionQuality, StaticEffect } from '../continuous-types';
import { protectedCardType } from '../continuous-types';
import { CREATURE_TYPE_BY_LOWER } from '../creature-types';
import type { Selector } from '../selector';
import {
  IS_COLORLESS,
  IS_TOKEN,
  OPPONENTS,
  OTHER,
  SELF,
  YOURS,
  allOf,
  anyOf,
  hasCounter,
  ofColor,
  not,
  ofSubtype,
  ofSupertype,
  manaValueAtLeast,
  manaValueAtMost,
  ofType,
  powerAtMost,
  selectorIsEventOnlyInLayer,
} from '../selector';
import type { Value } from '../value';
import { constant } from '../value';
import {
  BLOOD,
  canonicalizeToken,
  CLUE,
  FOOD,
  GOLD,
  JUNK,
  TARMOGOYF,
  LANDER,
  MAP,
  MUTAGEN,
  POWERSTONE,
  VIBRANIUM,
  TREASURE,
} from '../tokens';
import { noteSlotFailure } from './diagnostics';
import {
  EVERY_OPPONENT,
  otherThanSelf,
  parseBlinkFollowUp,
  parseOnePerPlayer,
  parseEventCardsToBattlefield,
  parsePairedSentence,
} from './paired-forms';
import { parseEventFormSentence, parseMillBlock } from './event-forms';
import { parseCopyForm } from './copy-forms';
import { ASKS_BY_ITSELF_RE, parseRepeatSentence } from './repeat-forms';
import { parseAnswerSentence } from './answer-forms';
import { parseSpellFormSentence } from './spell-forms';
import { parseSorceryAct } from './sorcery-acts';
import { parseTriggerFormBody, parseTriggerFormCondition } from './trigger-forms';
import { readTokenAbility } from './token-abilities';
import { parseBorrowedSentence } from './borrowed-forms';
import { parseEchoSentence } from './echo-forms';
import { CHOICE_IS_DECLINE_RE, parseTotalSentence } from './total-forms';
import { parseGroupTargets, parseMomentSentence, parseTurnabout } from './moment-forms';
import { parseForageBlock, parseSacrificeForPowerBlock, parseShareSentence } from './share-forms';
import { parseGroupSentence } from './group-forms';
import { parseOptionalTargetSentence } from './optional-target-forms';
import { markSpellX, parsePileSentence } from './pile-forms';
import { bindX, parseForEachCount, rewriteEqualTo, scaleByCount } from './amount-forms';
import {
  createsTokens,
  earlierEffects,
  parseFollowUpSentence,
  type EarlierEffects,
} from './follow-ups';
import { parseCounterListSentence } from './counter-lists';
import { parseEachPlayerSentence } from './each-player';
import { parseChoiceSentence, parseTemptingOffer } from './choices';
import {
  bindBoundToX,
  boundedTargetBody,
  joinedTriggerBody,
  parseTriggerBodySentence,
} from './trigger-bodies';
import { parseInstruction } from './instructions';
import { parseGainedAbilitySentence } from './gained-abilities';
import { parseTemporarySentence } from './temporary';
import { parseVillainousChoice } from './villainous-choices';
import { parseVoteSentence } from './votes';
import { parseSharedChoice } from './shared-choices';
import { parseMassEffect } from './mass';
import { knowsX, parsePlayerVerbSentence } from './player-verb';
import { firebendingAbility, prowessAbility, parseSetMechanicSentence } from './set-mechanics';
import { parseActivatedSentence } from './activated-sentences';
import { parseCreatureGiftBody } from './creature-gifts';
import { parseCombatRuleSentence } from './combat-rules';
import { parseOneShotSentence } from './one-shot-sentences';
import { parseStackTargetSentence } from './stack-targets';
import { parseDamageSentence } from './damage';
import { parseDoublePower } from './double-power';
import { parseDig } from './dig';
import { triggered } from '../templates';
import { parseCopyExceptions } from './copy';
import { parseCrewPower } from './crew';
import { parseZoneGrant } from './zone-grants';
import { parseCharacteristicPredicates } from './characteristics';
import { triggerProvidesEventPlayer } from '../trigger-contracts';

/**
 * The slot a sentence allocated, when it allocated exactly one and that one is a permanent: what a
 * following "its controller" refers back to.
 */
/**
 * The permanent target a later sentence's "it" / "that creature" names: the one the sentence
 * just parsed chose, or, when it chose none and made nothing ("Untap that creature."), the one
 * it inherited. A sentence that creates an object hands "it" to that object instead.
 */
export function carriedTargetAfter(
  previous: number | undefined,
  targets: TargetSpec[],
  before: number,
  parsed: readonly Effect[],
): number | undefined {
  if (targets.length !== before) return soleTargetSince(targets, before);
  return parsed.some((effect) => effect.op.startsWith('create')) ? undefined : previous;
}

/**
 * Ops that act on a permanent target and leave it where it is, so a later "it gains …" or
 * "untap it" still finds the same object. Anything else (a blink, a bounce, a destroy) may make
 * it a new object (CR 400.7), which "it" then no longer names on the battlefield.
 */
const TARGET_STAYS_OPS: ReadonlySet<string> = new Set([
  'dealDamage',
  'gainControlTarget',
  'untapTarget',
  'tapTarget',
  'skipNextUntapTarget',
  'putCounters',
  'pumpUntilEot',
  'grantKeywordUntilEot',
  'grantProtectionUntilEot',
  'grantChosenColorProtectionUntilEot',
  'changeCharacteristics',
  'rewriteUntilEot',
]);

/** Whether every effect so far that names `target` left that permanent on the battlefield. */
export function targetStaysOnBattlefield(effects: readonly Effect[], target: number): boolean {
  return effects.every(
    (effect) =>
      // An "up to N" slot's objects are read through `targetSlot`, never as one target.
      !('targetSlot' in effect && effect.targetSlot === target) &&
      (!('target' in effect) || effect.target !== target || TARGET_STAYS_OPS.has(effect.op)),
  );
}

export function soleTargetSince(targets: TargetSpec[], before: number): number | undefined {
  if (targets.length !== before + 1) return undefined;
  // "Up to one target creature" may have chosen nothing, and its slot is a list, not one object.
  if (targets[before]?.count !== undefined) return undefined;
  const kind = targets[before]?.kind;
  const notPermanent: TargetKind[] = [
    'player',
    'spell',
    'noncreatureSpell',
    'anyTarget',
    'playerOrPlaneswalker',
    'cardInGraveyard',
  ];
  return kind === undefined || notPermanent.includes(kind) ? undefined : before;
}

/**
 * The slot a sentence allocated, when it allocated exactly one and that one is a player: what a
 * following "that player" or "they" refers back to (Memory Worm: "… deals 2 damage to target
 * player. That player discards a card, …").
 */
export function solePlayerTargetSince(targets: TargetSpec[], before: number): number | undefined {
  return targets.length === before + 1 && targets[before]?.kind === 'player' ? before : undefined;
}

/** Target kinds that name a permanent, which "gain control of target …" can take. */
const STEALABLE_TARGET_KINDS: ReadonlySet<TargetKind> = new Set<TargetKind>([
  'creature',
  'artifact',
  'enchantment',
  'land',
  'planeswalker',
  'permanent',
  'nonlandPermanent',
  'artifactOrEnchantment',
  'artifactEnchantmentOrPlaneswalker',
]);

/**
 * "trample and haste", "flying, vigilance, and lifelink": plain implemented keywords only. A
 * quoted ability, protection or ward in the list is refused rather than dropped.
 */
export function parseGrantedKeywordList(text: string): KeywordAbility[] | null {
  if (/["{]|protection|ward/.test(text)) return null;
  const words = text
    .split(/,\s*(?:and\s+)?|\s+and\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
  if (words.length === 0 || !words.every((word) => KEYWORD_SET.has(word))) return null;
  return words as KeywordAbility[];
}

/**
 * Myriad (CR 702.116a) as an ability: "Whenever this creature attacks, for each opponent other
 * than defending player, you may create a token that's a copy of this creature that's tapped and
 * attacking that player or a planeswalker they control. Exile the tokens at end of combat." Each
 * instance triggers separately (CR 702.116b).
 */
export function myriadAbility(): Ability {
  return {
    kind: 'triggered',
    trigger: { when: 'attacks', subject: { kind: 'self' } },
    optional: false,
    targets: [],
    effects: [{ op: 'createTokenCopyOf', ref: 'source', count: constant(1), myriad: true }],
    description: 'Myriad',
  };
}

/**
 * A granted keyword list that may name myriad ("haste and myriad"): the other keywords, and how
 * many myriad instances it grants. Null when no myriad is named or the rest isn't a plain list.
 */
export function splitMyriadGrant(
  text: string,
): { keywords: KeywordAbility[]; myriad: number } | null {
  const words = text
    .split(/,\s*(?:and\s+)?|\s+and\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
  const myriad = words.filter((word) => word === 'myriad').length;
  if (myriad === 0) return null;
  const rest = words.filter((word) => word !== 'myriad');
  if (rest.length === 0) return { keywords: [], myriad };
  const keywords = parseGrantedKeywordList(rest.join(', '));
  return keywords === null ? null : { keywords, myriad };
}

/** Split a line into sentences, dropping the terminal period of each. */
export function splitSentences(line: string): string[] {
  const sentences = plainSentences(line);
  const lasting = sentences.findIndex(startsThisTurnTrigger);
  // "Whenever you attack this turn, create two … tokens. Sacrifice them …": the trigger's own text.
  return lasting < 0
    ? sentences
    : [...sentences.slice(0, lasting), sentences.slice(lasting).join('. ')];
}

/**
 * "Return … to the battlefield. That creature is a black Zombie in addition to its other colors and
 * types." (Rise from the Grave), "It gains indestructible." (Fated Return): the second sentence is
 * what it enters as, so the two are one.
 */
const ENTERS_AS_RE =
  /(\bbattlefield\b[^."]*)\. (?=(?:it's|it is|(?:that|the) (?:creature|permanent) is|they're|they are|each of (?:them|those creatures) is|those (?:creatures|permanents) are|it has flying and is) [^."]+ in addition to (?:its|their) other |(?:it|that creature|they) gains? (?!haste\b)[a-z, ]+(?:\.|$))/gi;

function plainSentences(line: string): string[] {
  return (
    line
      // A sentence that ends inside its quotation: `… with "~ can't block." Creatures you control …`.
      .replace(/("(?:~|this token) can't block)\."(?=\s|$)/gi, '$1".')
      // … and `target creature gains "Whenever …." That creature's controller may …`.
      .replace(/( gains? "[^".]+)\."(?=\s+that )/gi, '$1".')
      .replace(ENTERS_AS_RE, '$1; ')
      // "Choose any number of target creatures. Each of those creatures gains persist …" (Cauldron
      // of Souls) is one instruction to the creatures chosen.
      .replace(
        /\bchoose (any number of target creatures)\. each of those creatures (gains?) /i,
        '$1 each gain ',
      )
      .split(/(?<=\.)\s+/)
      .map((s) => s.trim().replace(/\.$/, ''))
      .filter((s) => s.length > 0)
  );
}

export function appendSentenceEffects(effects: Effect[], sentence: string, parsed: Effect[]): void {
  const normalized = sentence.toLowerCase().replace(/\.$/, '');
  if (
    normalized === "they can't be regenerated" ||
    normalized === "it can't be regenerated" ||
    normalized === "that creature can't be regenerated" ||
    normalized === 'they cannot be regenerated' ||
    normalized === "a creature destroyed this way can't be regenerated"
  ) {
    for (let index = effects.length - 1; index >= 0; index--) {
      const previous = effects[index];
      if (previous?.op === 'destroy' || previous?.op === 'destroyEach') {
        effects[index] = { ...previous, cantRegenerate: true };
        return;
      }
    }
  }
  effects.push(...parsed);
}

export const WARD_RE = /^ward ((?:\{[^}]+\})+)$/;

export const PROTECTION_RE = /^protection from (.+)$/;

/**
 * A keyword list as printed — "Flying, ward {3}", "Flying, protection from white and from
 * black", "Other Dragons you control have ward {2}".
 *
 * Ward and protection carry an argument, so they come back as their own fields rather than as
 * members of `keywords`; see `Characteristics.ward`. Returns null if ANY element is a keyword
 * the engine does not implement, so a card is never modeled with a keyword silently dropped.
 */
export interface ParsedKeywordLine {
  keywords: KeywordAbility[];
  ward?: ParsedManaCost;
  protectionFrom?: ProtectionQuality[];
}

/** One thing a "protection from" names: a color, a plural card type or a plural creature type. */
function protectionQuality(word: string): ProtectionQuality | null {
  const color = COLOR_WORDS[word];
  if (color !== undefined) return color;
  if (protectedCardType(word) !== undefined) return word as ProtectedCardType;
  const singular = CREATURE_TYPE_BY_LOWER.get(word.replace(/ves$/, 'f').replace(/s$/, ''));
  return singular === undefined ? null : `subtype:${singular}`;
}

export function parseKeywordLine(text: string): ParsedKeywordLine | null {
  const out: ParsedKeywordLine = { keywords: [] };
  // Split on commas only at the top level: " and " is ambiguous, because it also joins the
  // colors inside "protection from white and from black".
  // "lifelink and ward {2}" (Sheltered by Ghosts): a trailing ward joined by " and " is its own
  // part; its cost is a mana cost, never another keyword, so the split is unambiguous.
  const parts = text.split(',').flatMap((raw) => {
    const trailingWard = raw.match(/^(.+) and (ward (?:\{[^}]+\})+)$/);
    return trailingWard === null ? [raw] : [trailingWard[1] as string, trailingWard[2] as string];
  });
  for (const raw of parts) {
    // An Oxford list ("flying, vigilance, and double strike") leaves a leading "and" on the last
    // part. Stripped here rather than by pre-normalizing the whole string, so the " and " INSIDE
    // "protection from white and from black" — which is a conjunction of arguments, not of
    // keywords — is left alone.
    const part = raw.trim().replace(/^and /, '');
    if (part.length === 0) continue;

    const protection = part.match(PROTECTION_RE);
    if (protection !== null) {
      const argument = (protection[1] as string).trim();
      // "protection from each color" (Akroma's Will) — the five colors of CR 105.1, which is
      // what "each color" means; colorless is not a color and is correctly excluded.
      if (argument === 'each color' || argument === 'all colors') {
        out.protectionFrom = [...(out.protectionFrom ?? []), ...FIVE_COLORS];
        continue;
      }
      // "protection from multicolored" (CR 105.4) and "protection from creatures" (a card
      // type, CR 702.16a) are qualities of their own, never joined with a color.
      if (
        argument === 'multicolored' ||
        argument === 'colorless' ||
        argument === 'everything' ||
        argument === 'creatures'
      ) {
        out.protectionFrom = [...(out.protectionFrom ?? []), argument];
        continue;
      }
      const qualities: ProtectionQuality[] = [];
      for (const word of argument.split(/ and (?:from )?/)) {
        const quality = protectionQuality(word.trim());
        if (quality === null) return null;
        qualities.push(quality);
      }
      out.protectionFrom = [...(out.protectionFrom ?? []), ...qualities];
      continue;
    }

    const ward = part.match(WARD_RE);
    if (ward !== null) {
      const cost = parseManaCost((ward[1] as string).toUpperCase() as never);
      if (cost.cost === null) return null;
      out.ward = cost.cost;
      continue;
    }

    for (const keyword of part.split(' and ').map((k) => k.trim())) {
      if (keyword.length === 0) continue;
      if (!KEYWORD_SET.has(keyword)) return null;
      out.keywords.push(keyword as KeywordAbility);
    }
  }
  const empty =
    out.keywords.length === 0 && out.ward === undefined && out.protectionFrom === undefined;
  return empty ? null : out;
}

/**
 * "<subject> get +X/+X [and have <keywords>]" / "<subject> have <keywords>" — the anthem and
 * lord shape. The same grammar with "gain" instead of "have" and a trailing "until end of
 * turn" is the spell form (Overrun); see `MASS_UNTIL_EOT_RE`.
 */
export const ANTHEM_RE =
  /^(.+?) (?:gets? ([+-]\d+)\/([+-]\d+)(?: and (?:have|has) (.+))?|(?:have|has) (.+))$/;

/**
 * An emblem's own activated ability: it has no {T}, no card to sacrifice and here no target, and
 * is paid with mana and one other cost that names something its owner controls.
 */
function emblemMayHave({ costs, ability, condition, ...rest }: ActivatedAbility): boolean {
  return (
    ability.targets.length === 0 &&
    ability.modes === undefined &&
    condition === undefined &&
    rest.oncePerTurn !== true &&
    costs.every(({ kind }) => kind === 'mana' || kind === 'sacrificeOther')
  );
}

/**
 * An emblem's anthem: "Creatures you control get +2/+2 and have flying" (Elspeth, Sun's
 * Champion), "Artifacts, creatures, enchantments, and lands you control have indestructible"
 * (Elspeth, Knight-Errant).
 */
function parseEmblemStatics(text: string, card: OracleCard): StaticEffect[] | null {
  const m = text.match(ANTHEM_RE);
  if (m === null) return null;
  const subject = m[1] as string;
  const types = subject.match(/^((?:[a-z]+, )+and [a-z]+) you control$/)?.[1];
  const listed = types?.split(/, (?:and )?/).map((word) => parseSubject(word, card));
  if (listed?.some((selector) => selector === null) === true) return null;
  const affects =
    listed === undefined
      ? parseSubject(subject, card)
      : allOf(anyOf(...(listed as Selector[])), YOURS);
  // An emblem is no permanent, so nothing on the battlefield is "it" or "other" to it.
  if (affects === null || !/ you control$/.test(subject) || /^(?:other|another)\b/.test(subject))
    return null;
  const keywordText = m[4] ?? m[5];
  const granted = keywordText === undefined ? undefined : parseKeywordLine(keywordText);
  if (granted === null || granted?.ward !== undefined || granted?.protectionFrom !== undefined)
    return null;
  const out: StaticEffect[] = [
    ...(m[2] === undefined
      ? []
      : [
          {
            affects,
            op: {
              layer: 7 as const,
              sublayer: 'd' as const,
              power: Number(m[2]),
              toughness: Number(m[3]),
            },
          },
        ]),
    ...(granted?.keywords ?? []).map((keyword): StaticEffect => ({
      affects,
      op: { layer: 6, addKeyword: keyword },
    })),
  ];
  return out.some(({ op }) => selectorIsEventOnlyInLayer(affects, op.layer)) ? null : out;
}

/** "Goblins and Orcs you control" (Assault on Osgiliath): creatures of either type, once each. */
function parseTwoTribes(subject: string, card: OracleCard): Selector | null {
  const m = subject.match(/^([a-z]+) and ([a-z]+) you control$/);
  if (m === null) return null;
  const tribes = [m[1], m[2]].map((tribe) => parseSubject(`${tribe as string} you control`, card));
  return tribes.some((tribe) => tribe === null) ? null : anyOf(...(tribes as Selector[]));
}

/** The spell form of `ANTHEM_RE` — "Creatures you control get +3/+3 … until end of turn". */
export const MASS_UNTIL_EOT_RE =
  /^(.+?) (?:gets? ([+-]\d+)\/([+-]\d+)(?: and gains? (.+?))?|gains? (.+?)) until end of turn$/;

/**
 * Predefined token faces that rules text names rather than describes (CR 111.10). "Create a
 * Treasure token" says nothing about what a Treasure *is* — the face is defined by the rules,
 * so it has to be spelled out here or the token would enter as a blank artifact.
 */
export const PREDEFINED_TOKENS: Record<string, TokenSpec> = {
  // Was hand-spelled here with `typeLine: 'Token Artifact — Treasure'` (encoding-corrupted in
  // source to boot) — disagreeing with `tokens.ts`'s `TREASURE` on the type line, though the two
  // mana-ability costs happened to match. One token, one spelling.
  treasure: TREASURE,
  food: FOOD,
  mutagen: MUTAGEN,
  clue: CLUE,
  blood: BLOOD,
  gold: GOLD,
  lander: LANDER,
  map: MAP,
  junk: JUNK,
  powerstone: POWERSTONE,
  tarmogoyf: TARMOGOYF,
  vibranium: VIBRANIUM,
};

/** "1/1 black and green Pest creature token" → a `TokenSpec`, or null if any part is unread. */
const BASIC_LAND_SYMBOL: Record<string, Color> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G',
};

export function parseTokenFace(phrase: string, card: OracleCard): TokenSpec | null {
  const predefined = PREDEFINED_TOKENS[phrase.replace(/ tokens?$/, '').trim()];
  if (predefined !== undefined) return predefined;

  const m = phrase.match(
    /^(legendary\s+)?(\d+|x|\*)\/(\d+|x|\*) (.+?)(?: (artifact creature|creature|artifact))? tokens?$/i,
  );
  if (m === null) return null;

  const legendary = m[1] !== undefined;
  const powerStr = m[2] as string;
  const toughnessStr = m[3] as string;
  let power: number | Value | null;
  let toughness: number | Value | null;
  if (/^\d+$/.test(powerStr)) {
    power = Number(powerStr);
  } else if (powerStr.toUpperCase() === 'X') {
    power = { kind: 'xValue' };
  } else {
    power = null;
  }
  if (/^\d+$/.test(toughnessStr)) {
    toughness = Number(toughnessStr);
  } else if (toughnessStr.toUpperCase() === 'X') {
    toughness = { kind: 'xValue' };
  } else {
    toughness = null;
  }

  let rest = (m[4] as string).trim();
  const colors: Color[] = [];
  if (rest.startsWith('colorless ')) {
    rest = rest.slice('colorless '.length).trim();
  } else {
    for (;;) {
      const colorMatch = rest.match(/^(white|blue|black|red|green)(?:,? and |, )?(.*)$/i);
      if (colorMatch === null || !colorMatch[1]) break;
      const c = COLOR_WORDS[colorMatch[1].toLowerCase()];
      if (c !== undefined) colors.push(c);
      rest = (colorMatch[2] ?? '').trim();
    }
  }

  const kindPhrase = m[5] ?? 'creature';
  const types: string[] = [];
  // "Golem enchantment artifact creature token" (Hammer of Purphoros), "Forest Dryad land creature
  // token" (Staff of Titania): the card types before "[artifact] creature".
  for (;;) {
    const more = kindPhrase.includes('creature') ? rest.match(/^(.+) (enchantment|land)$/i) : null;
    if (more === null) break;
    types.unshift((more[2] as string).toLowerCase() === 'land' ? 'Land' : 'Enchantment');
    rest = more[1] as string;
  }
  if (kindPhrase.includes('artifact')) types.push('Artifact');
  if (kindPhrase.includes('creature') || !types.includes('Artifact')) types.push('Creature');

  const subtypes: string[] = [];
  const unknown: string[] = [];
  const words = rest.split(/\s+/);
  for (const word of words) {
    if (word.length === 0) continue;
    const sub = resolveSubtype(word, card);
    if (sub !== null) {
      subtypes.push(sub);
    } else unknown.push(word);
  }
  if (subtypes.length === 0 && rest.length > 0) {
    const singleSub = resolveSubtype(rest, card);
    if (singleSub !== null) subtypes.push(singleSub);
  }
  if (subtypes.length === 0) return null;
  // A word that is no subtype is something else the sentence said: "… token with haste, then copy
  // that spell; the copy targets that token". Reading past it would drop an instruction.
  if (unknown.length > 0) return null;

  // A land token has its basic land types' mana abilities (CR 305.6).
  const manaAbilities = types.includes('Land')
    ? subtypes.flatMap((subtype) => {
        const symbol = BASIC_LAND_SYMBOL[subtype];
        return symbol === undefined ? [] : [{ units: [[symbol]] }];
      })
    : [];

  const name = subtypes.join(' ');
  const typeLine = `Token ${types.join(' ')} — ${subtypes.join(' ')}`;

  // The one legitimate raw TokenSpec literal in this file: this function IS the constructor for a
  // token read off a card's own printed phrase, so there is no named export to reference instead —
  // `creatureToken`/`artifactToken` also don't fit, since power/toughness here can be an X value or
  // unknown (`*`), which those builders don't accept. `canonicalizeToken` immediately below folds
  // this back onto the shared catalog whenever the parsed shape happens to match one exactly.
  // eslint-disable-next-line no-restricted-syntax
  return canonicalizeToken({
    name,
    typeLine,
    types,
    subtypes,
    colors,
    power,
    toughness,
    ...(legendary ? { legendary: true } : {}),
    ...(manaAbilities.length === 0 ? {} : { manaAbilities }),
  });
}

/**
 * "Create a 1/1 black and green Pest creature token with 'When this token dies, you gain 1
 * life.'" / "create that many Treasure tokens" / "create a token that's a copy of it, except
 * the token isn't legendary".
 */
/**
 * "Create a token that's a copy of target artifact or creature you control, except it's an
 * artifact in addition to its other types" (Molten Duplication), "… of equipped creature, except
 * the token isn't legendary" (Helm of the Host), "… of it, except it's 1/1": the exceptions are part
 * of the token's copiable values (CR 707.9b). `refFor` names the copied object, or null when the
 * caller can't. Exceptions this can't apply (a creature type, a color, a quoted ability) leave the
 * line unparsed.
 */
const TOKEN_COPY_TARGET_KINDS: ReadonlySet<TargetKind> = new Set<TargetKind>([
  'creature',
  'artifact',
  'enchantment',
  'land',
  'planeswalker',
  'permanent',
  'nonlandPermanent',
  'artifactOrEnchantment',
  'artifactEnchantmentOrPlaneswalker',
]);

function parseTokenCopyWithExceptions(
  s: string,
  card: OracleCard,
  refFor: (subject: string) => EffectRef | null,
): Effect[] | null {
  const general = s.match(
    /^create (a|an|x|\w+) (tapped )?(and attacking )?tokens? (?:that's a copy|that are copies) of (it|that creature|equipped creature|enchanted creature|(?:another )?target .+?)(?:,? except (.+))?$/,
  );
  if (general === null) return null;
  // "Tapped and attacking" is one phrase; "create an attacking token" is not printed this way.
  if (general[3] !== undefined && general[2] === undefined) return null;
  const subject = general[4] as string;
  // A plain "copy of it" is the older form above; this one needs an exception or a target.
  if (
    general[5] === undefined &&
    !subject.includes('target ') &&
    subject !== 'enchanted creature' &&
    general[3] === undefined
  )
    return null;
  const count = parseCountPhrase(general[1] as string) ?? (general[1] === 'x' ? X_VALUE : null);
  if (count === null) return null;
  const except = parseTokenCopyExceptions(
    (general[5] ?? '').replace(/^(?:the token|they) /, 'it '),
    card,
  );
  if (except === null) return null;
  const ref = refFor(subject);
  if (ref === null) return null;
  return [
    {
      op: 'createTokenCopyOf',
      ref,
      count,
      ...(general[2] === undefined ? {} : { tapped: true as const }),
      ...(general[3] === undefined ? {} : { attacking: true as const }),
      ...except,
    },
  ];
}

const X_VALUE: Value = { kind: 'xValue' };

/** "it's not legendary and it's a 2/2 black Zombie in addition to its other colors and types". */
export function parseTokenCopyExceptions(text: string, card: OracleCard): TokenCopyFields | null {
  let except = text;
  const out: TokenCopyFields = {};
  // "it's 1/1" / "it's a 1/1 green Frog" / "it's a 3/3 black Zombie creature in addition to …":
  // power and toughness, then a color, then the types it is.
  const sized = except.match(
    /(?:^|,? and |, )it's (?:an? )?(\d+)\/(\d+)(?: (white|blue|black|red|green))?((?: [a-z]+)*?)( in addition to its other (colors and )?types)?(?=$|,? and it |,? and it's|, it )/,
  );
  if (sized !== null) {
    out.powerOverride = Number(sized[1]);
    out.toughnessOverride = Number(sized[2]);
    const color = sized[3] === undefined ? undefined : COLOR_WORDS[sized[3]];
    if (color !== undefined) {
      // "In addition to its other colors": the color joins them; otherwise it is the only one.
      if (sized[6] !== undefined) out.addColors = [color as Color];
      else out.setColors = [color as Color];
    }
    const subtypes: string[] = [];
    for (const word of (sized[4] as string).trim().split(' ')) {
      if (word === '') continue;
      const type = CARD_TYPE_SINGULARS[word];
      const subtype = type === undefined ? CREATURE_TYPE_BY_LOWER.get(word) : undefined;
      if (type !== undefined) (out.addTypes ??= []).push(type);
      else if (subtype !== undefined) subtypes.push(subtype);
      else return null;
    }
    // Without "in addition", a card type would replace the copied ones, which is not read.
    if (sized[5] === undefined && out.addTypes !== undefined) return null;
    if (subtypes.length > 0) {
      if (sized[5] === undefined) out.setCreatureSubtypes = subtypes;
      else out.addSubtypes = subtypes;
    }
    except = except.replace(sized[0], '').replace(/^(?:,? and |, )/, '');
  }
  // "It enters with an additional +1/+1 counter on it" (Littjara Mirrorlake): not a copiable value.
  const counter = except.match(
    /(?:^|,? and )it enters with an additional ([+-]\d+\/[+-]\d+) counter on it$/,
  );
  if (counter !== null) {
    out.withCounters = { [counter[1] as string]: 1 };
    except = except.slice(0, counter.index);
  }
  if (except === '') return out;
  const more = parseCopyExceptions(except.replace(/\bit's not\b/g, "it isn't"), card);
  if (more === null) return null;
  // Only these reach a token's copiable values; any other exception stays unread.
  const carried: ReadonlySet<string> = new Set([
    'removeSupertypes',
    'addSupertypes',
    'addTypes',
    'addSubtypes',
    'addKeywords',
    'addTriggers',
  ]);
  if (Object.keys(more).some((field) => !carried.has(field))) return null;
  if (more.addSupertypes?.some((type) => type !== 'Legendary') === true) return null;
  const addTypes = [...(out.addTypes ?? []), ...(more.addTypes ?? [])];
  const addSubtypes = [...(out.addSubtypes ?? []), ...(more.addSubtypes ?? [])];
  return {
    ...out,
    ...(more.removeSupertypes?.includes('Legendary') === true ? { exceptNonLegendary: true } : {}),
    ...(more.addSupertypes === undefined ? {} : { exceptLegendary: true as const }),
    ...(addTypes.length > 0 ? { addTypes } : {}),
    ...(addSubtypes.length > 0 ? { addSubtypes } : {}),
    ...(more.addKeywords === undefined ? {} : { addKeywords: more.addKeywords }),
    ...(more.addTriggers === undefined ? {} : { addTriggers: more.addTriggers }),
  };
}

/** An effect whose only object is the ability's own source ("put a counter on this creature"). */
export function actsOnlyOnSource(effect: Effect): boolean {
  if (
    (effect.op === 'putCountersEach' ||
      effect.op === 'pumpEachUntilEot' ||
      effect.op === 'grantKeywordEachUntilEot') &&
    effect.selector.kind === 'self'
  )
    return true;
  return false;
}

export function parseCreateTokenSentence(
  s: string,
  card: OracleCard,
  opts: { triggerObject?: boolean; thatMany?: Value; departedSelf?: boolean },
): Effect[] | null {
  // "Create a Treasure token and a 1/1 colorless Pilot creature token with "…"" (Reckoner
  // Bankbuster): two creations, one after the other.
  const both = s.match(/^(create an? [^"]+? token) and (an? (?:[^" ]+ )+token(?: with ".+")?)$/);
  if (both !== null) {
    const made = [both[1] as string, `create ${both[2] as string}`].map((each) =>
      parseCreateTokenSentence(each, card, opts),
    );
    return made.some((each) => each === null) ? null : made.flatMap((each) => each as Effect[]);
  }
  // The copy form first: it shares the "create a token" prefix but nothing else.
  // Per-opponent attacking tokens (Adeline, Ainok Strike Leader, Endless Foot Assault).
  {
    // "For each opponent, create … attacking that opponent" (Veteran Soldier) is the same.
    const attacking =
      s.match(
        /^create (?:a|an) (.+?) token that(?:'s| is) tapped and attacking that player( or a planeswalker they control)?$/,
      ) ??
      s.match(
        /^for each opponent, create (?:a|an) (.+?) token that(?:'s| is) tapped and attacking that (?:player|opponent)( or a planeswalker they control)?$/,
      );
    if (attacking !== null) {
      const spec = parseTokenFace((attacking[1] as string) + ' token', card);
      if (spec !== null) {
        return [
          {
            op: 'createTokenForEachOpponent',
            spec,
            attacking: true,
            ...(attacking[2] !== undefined ? { orPlaneswalker: true } : {}),
          },
        ];
      }
    }
  }
  // "Create two 1/1 white Cat creature tokens with lifelink that are tapped and attacking" /
  // "create a tapped and attacking 1/1 … token": the plain creation, entering attacking (CR 508.4:
  // never declared as attackers, so no attack triggers; their controller chooses what each
  // attacks). Read as the plain sentence, then moved onto `createTokenAttacking`.
  {
    // "…with vigilance that's attacking" (Sigiled Sword of Valeron, Parhelion II): attacking but
    // not tapped.
    const suffix = s.match(
      /^(create .+? tokens?(?: with .+?)?) that(?:'s| is| are) (tapped and )?attacking$/,
    );
    const prefix = s.match(/^create (a|an|two|three|four|five|\d+|x) tapped and attacking (.+)$/);
    const plain =
      suffix !== null
        ? (suffix[1] as string)
        : prefix !== null
          ? `create ${prefix[1] as string} ${prefix[2] as string}`
          : null;
    if (plain !== null && !/"/.test(plain)) {
      const created = parseCreateTokenSentence(plain, card, opts);
      const only = created?.length === 1 ? created[0] : undefined;
      if (only === undefined || only.op !== 'createToken' || only.tapped === true) return null;
      // An X/X token's size is read in the ability's scope, the way an explicit override is.
      const { power, toughness } = only.spec;
      const dynamic = (v: typeof power): v is Value => v !== null && typeof v === 'object';
      return [
        {
          op: 'createTokenAttacking',
          spec: only.spec,
          count: only.count,
          ...(suffix !== null && suffix[2] === undefined ? { untapped: true as const } : {}),
          ...(dynamic(power) ? { powerOverride: power } : {}),
          ...(dynamic(toughness) ? { toughnessOverride: toughness } : {}),
        },
      ];
    }
  }
  // "Create a [tapped] token that's a copy of this creature/Equipment" (Bloodforged Battle-Axe,
  // Compy Swarm): the source itself, or its last known copiable values once it has left (CR
  // 608.2h, 707.2).
  {
    const self = s.match(
      /^create a (tapped )?token that's a copy of (?:~|this (?:creature|equipment|artifact|enchantment|permanent))(?:, except (.+))?$/,
    );
    if (self !== null) {
      // "… a copy of this creature, except it has haste" (Splinter Twin).
      const except = self[2] === undefined ? {} : parseTokenCopyExceptions(self[2], card);
      if (except === null) return null;
      return [
        {
          op: 'createTokenCopyOf',
          ref: 'source',
          count: constant(1),
          ...(self[1] === undefined ? {} : { tapped: true as const }),
          ...except,
        },
      ];
    }
  }
  {
    const copy = parseTokenCopyWithExceptions(s, card, (subject) => {
      if (subject === 'it' && opts.departedSelf === true) return 'source';
      if (subject === 'it' || subject === 'that creature')
        return opts.triggerObject === true ? 'triggerObject' : null;
      if (subject === 'equipped creature')
        return card.subtypes.includes('Equipment') ? 'attachedToSource' : null;
      if (subject === 'enchanted creature')
        return card.subtypes.includes('Aura') ? 'attachedToSource' : null;
      return null;
    });
    if (copy !== null) return copy;
  }

  // "… a copy of that creature" (Necroduality, Mirrorworks's "that artifact") names the same
  // trigger object as "it".
  const copy = s.match(
    /^create (a|that many|\w+) tokens? that's a copy of (?:it|that (?:creature|artifact|enchantment|permanent|land))(, except .+)?$/i,
  );
  if (copy !== null) {
    if (opts.triggerObject !== true) return null;
    const except = copy[2] ?? '';
    if (except !== '' && !/except the token isn't legendary/i.test(except)) return null;
    const count = parseCountPhrase(copy[1] as string, opts.thatMany);
    if (count === null) return null;
    return [
      {
        op: 'createTokenCopyOf',
        ref: 'triggerObject',
        count,
        ...(except === '' ? {} : { exceptNonLegendary: true }),
      },
    ];
  }

  // "Create a Food token or a Treasure token" (Tireless Provisioner) — a resolution-time choice
  // between two whole token creations, which is exactly `chooseOne`. Matched before the general
  // form below, whose trailing group would otherwise read "food token or a treasure" as one
  // token face.
  {
    const either = s.match(/^create (?:a|an) (.+?) token or (?:a|an) (.+?) token$/);
    if (either !== null) {
      const first = parseTokenFace((either[1] as string) + ' token', card);
      const second = parseTokenFace((either[2] as string) + ' token', card);
      if (first !== null && second !== null) {
        return [
          {
            op: 'chooseOne',
            options: [
              {
                effects: [{ op: 'createToken', spec: first, count: constant(1) }],
                description: `Create a ${first.name} token`,
              },
              {
                effects: [{ op: 'createToken', spec: second, count: constant(1) }],
                description: `Create a ${second.name} token`,
              },
            ],
          },
        ];
      }
    }
  }

  // "… token with flying, indestructible, and "…"" (Dragon Egg, The Sentry): keywords beside a
  // quoted ability, read as the token with each.
  {
    const both = s.match(/^(create .+? tokens?) with ([a-z]+(?:[a-z ,]*[a-z])?),? and "(.+)"$/i);
    if (both !== null && !/^toxic /.test(both[2] as string)) {
      const plain = parseCreateTokenSentence(
        `${both[1] as string} with ${(both[2] as string).replace(/, ([a-z ]+)$/, ' and $1')}`,
        card,
        opts,
      );
      const quoted = parseCreateTokenSentence(
        `${both[1] as string} with "${both[3] as string}"`,
        card,
        opts,
      );
      const [first, ...rest] = plain ?? [];
      const [second, ...others] = quoted ?? [];
      if (first?.op !== 'createToken' || second?.op !== 'createToken') return null;
      if (rest.length > 0 || others.length > 0 || first.spec.triggers !== undefined) return null;
      const { keywords } = first.spec;
      return [
        { ...second, spec: { ...second.spec, ...(keywords === undefined ? {} : { keywords }) } },
      ];
    }
  }
  // "Create two 2/2 … creature tokens named Blue Horror with "…"" (Pink Horror).
  {
    const named = s.match(/^(create .+? tokens?)( named [^"]+?)( with ".+")$/i);
    if (named !== null) {
      const plain = parseCreateTokenSentence(`${named[1]}${named[2]}`, card, opts);
      const quoted = parseCreateTokenSentence(`${named[1]}${named[3]}`, card, opts);
      const [first, ...rest] = plain ?? [];
      const [second, ...others] = quoted ?? [];
      if (first?.op !== 'createToken' || second?.op !== 'createToken') return null;
      if (rest.length > 0 || others.length > 0) return null;
      return [{ ...second, spec: { ...second.spec, name: first.spec.name } }];
    }
  }
  // "Create a 0/1 red Kobold creature token named Kobolds of Kher Keep" (Kher Keep): the same token
  // under its own name, read back from the printed text for its casing.
  {
    const named = s.match(/^(create .+? tokens?(?: with [a-z, ]+)?) named ([^."]+)$/i);
    if (named !== null) {
      const made = parseCreateTokenSentence(named[1] as string, card, opts);
      const only = made?.length === 1 ? made[0] : undefined;
      if (only?.op !== 'createToken') return null;
      const lowered = (named[2] as string).toLowerCase().replaceAll('~', card.name.toLowerCase());
      // "Koma's Coil" on Koma, World-Eater: the card goes by its short name in its own text.
      const short = (named[2] as string)
        .toLowerCase()
        .replaceAll('~', (card.name.split(',')[0] as string).toLowerCase());
      const text = card.oracleText.toLowerCase();
      const printed = [lowered, short].find((words) => text.includes(`named ${words}`));
      if (printed === undefined) return null;
      const start = text.indexOf(`named ${printed}`) + 'named '.length;
      const name = card.oracleText.slice(start, start + printed.length);
      return [{ ...only, spec: { ...only.spec, name } }];
    }
  }
  {
    const byValue = s.match(/^create a number of (.+) tokens equal to (.+)$/);
    if (byValue !== null) {
      const count = parseDynamicCountValue(byValue[2] as string, card, opts);
      const spec = parseTokenFace((byValue[1] as string) + ' token', card);
      if (count !== null && spec !== null) return [{ op: 'createToken', spec, count }];
    }
    const forEach = s.match(/^create (?:a|an) (.+?) token for each (.+)$/);
    if (forEach !== null) {
      const count = parseDynamicCountValue('the number of ' + (forEach[2] as string), card, opts);
      const spec = parseTokenFace((forEach[1] as string) + ' token', card);
      if (count !== null && spec !== null) return [{ op: 'createToken', spec, count }];
    }
  }
  // "… Soldier creature tokens with firebending 1" (Fire Nation Attacks): a triggered ability.
  // "… Otter creature token with prowess" (Otterball Antics): the same.
  const firebending = s.match(/^(create .+? tokens?) with (?:firebending (\d+)|prowess)$/);
  if (firebending !== null) {
    const created = parseCreateTokenSentence(firebending[1] as string, card, opts);
    const only = created?.length === 1 ? created[0] : undefined;
    if (only === undefined || only.op !== 'createToken') return null;
    const n = Number(firebending[2]);
    const triggers = [
      firebending[2] === undefined
        ? prowessAbility()
        : firebendingAbility(constant(n), `Firebending ${n}`),
    ];
    return [{ ...only, spec: { ...only.spec, triggers } }];
  }
  // "… Dragon creature token with flying and devour 2" (Dragon Broodmother).
  const devouring = s.match(/^(create .+? tokens?(?: with .+?)?) (?:and|with) devour (\d+)$/);
  if (devouring !== null) {
    const created = parseCreateTokenSentence(devouring[1] as string, card, opts);
    const only = created?.length === 1 ? created[0] : undefined;
    if (only === undefined || only.op !== 'createToken') return null;
    return [{ ...only, spec: { ...only.spec, devour: Number(devouring[2]) } }];
  }
  const m = s.match(
    /^create (an|a|two|three|four|five|six|seven|eight|nine|ten|\d+|x|that many|a number of [^,]+ equal to [^,]+)?\s*(tapped )?(?:([a-z\s]+),\s+(?:a|an)\s+)?(.+?)(?: with (?:(?:toxic (\d+) and )?"(.+)"|([a-z]+(?:,\s*[a-z]+)*(?:\s+and\s+[a-z]+)*)))?$/i,
  );
  if (m === null) return null;

  const countStr = m[1] as string | undefined;
  let count: Value | null;
  if (!countStr) {
    count = constant(1);
  } else if (countStr.toLowerCase().startsWith('a number of')) {
    const equalMatch = countStr.match(/equal to (.+)$/i);
    if (equalMatch && equalMatch[1]) {
      const clause = equalMatch[1].trim();
      if (clause === 'its power' || clause === 'its toughness') {
        count = { kind: 'damageDealt' };
      } else {
        count = parseCountPhrase(clause, opts?.thatMany);
      }
    } else {
      count = parseCountPhrase(countStr, opts?.thatMany);
    }
  } else {
    count =
      parseCountPhrase(countStr, opts?.thatMany) ??
      (countStr.toLowerCase() === 'x' ? { kind: 'xValue' } : null);
  }
  if (count === null) return null;

  const tapped = m[2] !== undefined;
  const customName = m[3];
  const faceStr = m[4] as string;

  const parsedSpec = parseTokenFace(faceStr, card);
  if (parsedSpec === null) return null;

  // `parsedSpec` may be a reference to a shared catalog object (`canonicalizeToken`/
  // `PREDEFINED_TOKENS` can both return one by identity, not a copy — see their docstrings).
  // Naming the token overrides its identity for THIS card only, so it must produce a new object
  // rather than mutate `parsedSpec` in place; mutating it would corrupt the shared catalog const
  // for every other card that references the same token afterward in this process.
  const spec = customName
    ? { ...parsedSpec, name: asPrinted(customName.trim(), card), legendary: true }
    : parsedSpec;

  const bareKeywords = m[7];
  if (bareKeywords !== undefined) {
    const parsed = parseKeywordLine(bareKeywords);
    if (parsed === null || parsed.ward !== undefined || parsed.protectionFrom !== undefined) {
      return null;
    }
    return [
      {
        op: 'createToken',
        spec: canonicalizeToken({
          ...spec,
          keywords: parsed.keywords,
          ...(parsed.keywords.includes('decayed') ? { triggers: [DECAYED_TRIGGER] } : {}),
          ...(parsed.keywords.includes('flanking') ? { triggers: [FLANKING_TRIGGER] } : {}),
        }),
        count,
        ...(tapped ? { tapped: true } : {}),
      },
    ];
  }

  const granted = m[6];
  // "… token with "Sacrifice this token: Add {C}."" (Eldrazi Spawn and Scion): the token's own
  // mana ability (CR 605.1a), not a trigger.
  if (
    m[5] === undefined &&
    granted !== undefined &&
    /^sacrifice this (?:token|creature): add \{c\}\.?$/i.test(granted)
  ) {
    return [
      {
        op: 'createToken',
        spec: canonicalizeToken({
          ...spec,
          manaAbilities: [{ costs: [{ kind: 'sacrificeSelf' }], units: [['C']] }],
        }),
        count,
        ...(tapped ? { tapped: true } : {}),
      },
    ];
  }
  // "… Rat creature token with "This token can't block."" (Voracious Vermin).
  if (granted !== undefined && /^(?:this (?:token|creature)|~) can't block\.?$/.test(granted)) {
    return [
      {
        op: 'createToken',
        spec: {
          ...spec,
          ...(m[5] === undefined ? {} : { toxic: Number(m[5]) }),
          ruleStatics: [{ kind: 'cantBlockMatching', filter: SELF }],
        },
        count,
        ...(tapped ? { tapped: true } : {}),
      },
    ];
  }
  // "… Pilot creature token with "This token crews Vehicles as though its power were 2 greater.""
  const crewing = granted === undefined ? null : parseCrewPower(granted);
  if (crewing !== null)
    return [
      {
        op: 'createToken',
        spec: {
          ...spec,
          ...(m[5] === undefined ? {} : { toxic: Number(m[5]) }),
          ruleStatics: [crewing],
        },
        count,
        ...(tapped ? { tapped: true } : {}),
      },
    ];
  // Toxic beside any other quoted ability (a mana ability above, a trigger here) isn't read.
  if (granted !== undefined && m[5] !== undefined) return null;
  if (granted !== undefined) {
    const triggers = parseTriggerLine(granted.replace(/^this token /i, 'this creature '), card);
    if (triggers === null) {
      const abilities = readTokenAbility(granted, card);
      return abilities === null
        ? null
        : [
            {
              op: 'createToken',
              spec: { ...spec, ...abilities },
              count,
              ...(tapped ? { tapped: true } : {}),
            },
          ];
    }
    // A token with a granted trigger never matches the catalog (no cataloged token carries one),
    // so this is not canonicalized — spelled out for symmetry with the two branches above.
    return [
      {
        op: 'createToken',
        spec: { ...spec, triggers },
        count,
        ...(tapped ? { tapped: true } : {}),
      },
    ];
  }

  return [{ op: 'createToken', spec, count, ...(tapped ? { tapped: true } : {}) }];
}

/**
 * "Search your library for <what>, put <them> <where>, then shuffle" (CR 701.19) — the
 * basic-land tutor template, which recurs on four cards in the coverage fixtures.
 *
 * Returns the search AND the shuffle: they are printed as one sentence, and a search whose
 * shuffle got lost would leave the searcher's library ordered by what they looked at.
 */
export function parseSearchSentence(s: string, card: OracleCard): Effect[] | null {
  const top = s.match(
    /^search your library for (.+?), (?:reveal .+?, )?then shuffle and put (?:that card|the card|it) on top(?: of your library)?$/,
  );
  if (top !== null) {
    const filter = parseSearchFilter(top[1] as string, card);
    if (filter === null) return null;
    // Shuffle BEFORE the placement, which is the printed order ("...then shuffle and put the
    // card on top") and the one that matters: shuffling afterwards would bury the card the
    // whole spell exists to set up. Which card is chosen cannot depend on the shuffle, so
    // asking first and shuffling first are the same decision.
    return [{ op: 'shuffle' }, searchLibraryCards(filter, [{ zone: 'libraryTop' }])];
  }

  const m = s.match(
    /^search your library for (.+?), (reveal (?:it|them|that card|those cards), )?(put .+?), then shuffle$/,
  );
  if (m === null) return null;
  // "…, reveal it, …" (CR 701.16a): the found card is public even when it goes to the hand.
  const reveal = m[2] !== undefined;

  const differentNames = (m[1] as string).endsWith(' with different names');
  let filterText = differentNames
    ? (m[1] as string).slice(0, -' with different names'.length)
    : (m[1] as string);
  // A mana value bound only the resolution can fix (CR 608.2h): "with mana value X or less"
  // (Green Sun's Zenith), "… less than or equal to your devotion to black" (Grim Servant), "…
  // equal to 1 plus the sacrificed creature's mana value" (Birthing Pod).
  const manaValueBound: { maxManaValue?: Value; exactManaValue?: Value } = {};
  {
    const bound = filterText.match(
      /^(.+? cards?) with mana value (x or less|less than or equal to .+|equal to .+)$/,
    );
    if (bound !== null) {
      const phrase = bound[2] as string;
      if (phrase === 'x or less') {
        if (!announcesX(card)) return null;
        manaValueBound.maxManaValue = { kind: 'xValue' };
      } else {
        const exact = phrase.startsWith('equal to ');
        const value = parseDynamicCountValue(
          phrase.replace(/^(?:less than or )?equal to /, ''),
          card,
        );
        if (value === null) return null;
        if (exact) manaValueBound.exactManaValue = value;
        else manaValueBound.maxManaValue = value;
      }
      filterText = bound[1] as string;
    }
  }
  // "an Aura card and/or an Equipment card" (Axgard Armory) finds up to one card of EACH kind,
  // two cards in all. One search filter accepting either branch would find only one, so it stays
  // unsupported rather than under-delivering.
  if (/^an? .+ and\/or an? /.test(filterText)) return null;
  const filter = parseSearchFilter(filterText, card);
  if (filter === null) return null;
  const destinations = parseSearchDestinations(m[3] as string);
  if (destinations === null) return null;
  const countMatch = (m[1] as string).match(/^up to (\w+) /);
  const count = countMatch === null ? null : parseAmount(countMatch[1] as string);
  if (countMatch !== null && count === null) return null;
  const search = searchLibraryCards(filter, destinations, {
    ...(count === null ? {} : { count }),
    ...(differentNames ? { differentNames: true } : {}),
    ...(reveal ? { reveal: true } : {}),
  });
  return [{ ...search, ...manaValueBound } as Effect, { op: 'shuffle' }];
}

/**
 * Does the card announce an X its effects can read: in its mana cost, or in an activation cost
 * ("{X}{B/G}, {T}, …: …")? Without one, "mana value X or less" has no X to read.
 */
function announcesX(card: OracleCard): boolean {
  return /\{x\}/i.test(card.manaCost ?? '') || /\{X\}[^:\n]*:/.test(card.oracleText ?? '');
}

/**
 * "put it onto the battlefield tapped" / "put one onto the battlefield tapped and the other
 * into your hand" → one destination per card the search may find, in the order the player is
 * asked about them.
 */
export function parseSearchDestinations(phrase: string): SearchDestination[] | null {
  const out: SearchDestination[] = [];
  for (const clause of phrase.split(' and ')) {
    const m = clause.match(
      /^(?:put )?(?:it|that card|them|those cards|one|the other) (onto the battlefield( tapped)?|into your hand|into your graveyard|on top of your library)$/,
    );
    if (m === null) return null;
    const where = m[1] as string;
    if (where.startsWith('onto the battlefield')) {
      out.push(
        m[2] === undefined ? { zone: 'battlefield' } : { zone: 'battlefield', tapped: true },
      );
    } else if (where === 'into your hand') {
      out.push({ zone: 'hand' });
    } else if (where === 'on top of your library') {
      out.push({ zone: 'libraryTop' });
    } else {
      out.push({ zone: 'graveyard' });
    }
  }
  return out.length > 0 ? out : null;
}

export const MANA_ABILITY_RE = /^add ((?:\{[wubrgc]\})+)$/;

/** Symbols inside a mana clause, uppercased: "{g} or {w}" → ['G','W']. */
export function manaSymbols(clause: string): ManaUnit {
  return [...clause.matchAll(/\{([wubrgc])\}/g)].map(
    (m) => (m[1] as string).toUpperCase() as ManaUnit[number],
  );
}

/**
 * The object clause of a spend restriction or spend trigger — "cast a Dragon creature spell",
 * "cast spells", "cast a creature spell that shares a creature type with your commander".
 *
 * Returns null for anything unread, which leaves the whole card unmodeled. That is the only safe
 * direction: a restriction the engine drops silently becomes mana spendable on anything.
 */
export function parseManaSpendClause(clause: string, card: OracleCard): ManaRestriction | null {
  const description = clause;
  let rest = clause;

  // "cast Dragon spells or activate abilities of Dragons" (Crucible of the Spirit Dragon): one
  // filter over the spell cast and over the source of the ability activated.
  const either = clause.match(/^cast (\w+) spells or activate abilities of (\w+)$/);
  if (either !== null) {
    const spell = parseCardFilterPhrase(`${either[1] as string} spells`, card);
    const subtype = resolveSubtype(either[2] as string, card);
    if (spell?.kind !== 'subtype' || spell.value !== subtype) return null;
    return { purposes: ['castSpell', 'activateAbility'], filter: spell, description };
  }

  // Sunken Palace.
  if (clause === 'cast a spell or activate an ability')
    return { purposes: ['castSpell', 'activateAbility'], description };

  // "activate abilities" (Cryptic Trilobite): of any source.
  if (clause === 'activate abilities') return { purposes: ['activateAbility'], description };

  if (clause === 'cast a spell from anywhere other than your hand')
    return { purposes: ['castSpell'], notFromHand: true, description };

  // "Spend this mana only on costs that contain {X}" (Nexos).
  if (clause === 'on costs that contain {x}')
    return { purposes: ['castSpell', 'activateAbility'], withXInCost: true, description };

  // "cast a spell that's one or more colors without {X} in its mana cost" (Titans' Nest).
  if (clause === "cast a spell that's one or more colors without {x} in its mana cost")
    return {
      purposes: ['castSpell'],
      filter: not(IS_COLORLESS),
      withoutXInCost: true,
      description,
    };

  // "…that shares a creature type with your commander" (Path of Ancestry) is the outermost
  // clause, so it comes off before the noun phrase it qualifies.
  let sharesWithCommander = false;
  const shares = rest.match(/^(.+) that shares a creature type with your commander$/);
  if (shares !== null) {
    sharesWithCommander = true;
    rest = shares[1] as string;
  }

  const m = rest.match(/^(?:cast )?(?:on )?(.+)$/);
  if (m === null) return null;
  const noun = m[1] as string;

  // "cast spells" with no filter at all — Klauth's blanket restriction.
  const filter =
    noun === 'spells' || noun === 'a spell' || noun === 'spell'
      ? null
      : parseCardFilterPhrase(noun, card);
  if (filter === null && noun !== 'spells' && noun !== 'a spell' && noun !== 'spell') return null;

  return {
    purposes: ['castSpell'],
    ...(filter !== null ? { filter } : {}),
    ...(sharesWithCommander ? { sharesCreatureTypeWithCommander: true } : {}),
    description,
  };
}

/**
 * "Add X mana in any combination of colors, where X is the total power of attacking creatures.
 * Spend this mana only to `<clause>`. Until end of turn, you don't lose this mana as steps and
 * phases end." (Klauth) — three sentences that only mean anything together: the restriction and
 * the persistence both ride on the SAME mana the first sentence produces, not on separate
 * effects. A single-card template (ADR 0010's grammar-vs-override policy), like
 * `parseLookAtTopBlock`.
 */
export const ADD_X_MANA_ANY_COLORS_RE =
  /^add x mana in any combination of colors, where x is the total power of attacking creatures\. spend this mana only to (.+?)\. until end of turn, you don't lose this mana as steps and phases end$/;

export function parseAddManaTriggerBlock(lower: string, card: OracleCard): Effect[] | null {
  const m = lower.replace(/\.$/, '').match(ADD_X_MANA_ANY_COLORS_RE);
  if (m === null) return null;
  const restriction = parseManaSpendClause(m[1] as string, card);
  if (restriction === null) return null;
  return [
    {
      op: 'addMana',
      amount: { kind: 'totalPowerOfAttackers' },
      colors: 'any',
      restriction,
      persistent: true,
    },
  ];
}

/**
 * "Exile the top three cards of your library. You may play them this turn." (Jeska's Will)
 *
 * A whole-block parse for the same reason `parseLookAtTopBlock` is one: "them" in the second
 * sentence only means anything relative to the first, and the IR has no way to carry an exiled
 * set between two independently-parsed ops.
 */
export const EXILE_TOP_PLAYABLE_RE =
  /^exile the top (\w+) cards? of your library\. you may play (?:them|it) this turn$/;

/**
 * "Exile the top two cards of your library. Until the end of your next turn, you may play those
 * cards." (Reckless Impulse, Wrenn's Resolve): the same impulse draw, but the permission lasts
 * through the cleanup of the controller's next turn.
 */
const EXILE_TOP_PLAYABLE_NEXT_TURN_RE =
  /^exile the top (?:(\w+) cards|card) of your library\. until the end of your next turn, you may play (?:those cards|that card|them|it)$/;

export function parseExileTopPlayableBlock(
  lower: string,
  announcedX = false,
  card?: OracleCard,
): Effect[] | null {
  const body = lower.replace(/\.$/, '');
  // "Exile the top X cards of your library, where X is … Until …": bound here.
  const where = body.match(/^(exile the top x cards of your library), where x is ([^.]+)(\. .+)$/);
  if (where !== null) {
    const value = card === undefined ? null : parseDynamicCountValue(where[2] as string, card);
    const block = parseExileTopPlayableBlock(`${where[1] as string}${where[3] as string}`, true);
    if (value === null || block === null) return null;
    const { effects, replaced } = bindX(block, value);
    return replaced > 0 ? effects : null;
  }
  // "Exile the top X cards of your library. Until …" (Commune with Lava): the announced X.
  if (/^exile the top x cards /.test(body)) {
    if (!announcedX) return null;
    const one = parseExileTopPlayableBlock(body.replace('top x cards', 'top one cards'));
    return one === null ? null : bindCount(one);
  }
  const next = body.match(EXILE_TOP_PLAYABLE_NEXT_TURN_RE);
  if (next !== null) {
    const count = next[1] === undefined ? 1 : parseAmount(next[1]);
    if (count === null || count <= 0) return null;
    return [{ op: 'exileTopNPlayableUntilEot', count: constant(count), throughNextTurn: true }];
  }
  // The other orders of the same two sentences (Alania's Pathmaker's kin): "You may play that
  // card this turn", "Until end of turn, you may play that card", "You may play it until the end
  // of your next turn". The permission's span is the only thing that varies.
  const alt = body.match(
    /^exile the top (?:(\w+) cards|card) of your library\. (?:you may play (?:those cards|that card|them|it) (this turn|until the end of your next turn)|until end of turn, you may play (?:those cards|that card|them|it))$/,
  );
  if (alt !== null) {
    const count = alt[1] === undefined ? 1 : parseAmount(alt[1]);
    if (count === null || count <= 0) return null;
    return [
      {
        op: 'exileTopNPlayableUntilEot',
        count: constant(count),
        ...(alt[2] === 'until the end of your next turn' ? { throughNextTurn: true } : {}),
      },
    ];
  }
  const m = body.match(EXILE_TOP_PLAYABLE_RE);
  if (m === null) return null;
  const count = parseAmount(m[1] as string);
  if (count === null || count <= 0) return null;
  return [{ op: 'exileTopNPlayableUntilEot', count: constant(count) }];
}

/**
 * "Look at the top four cards of target opponent's library, exile one of them face down, then
 * put the rest on the bottom of that library in a random order. You may cast that card for as
 * long as it remains exiled, and mana of any type can be spent to cast that spell." (Gonti; Thief
 * of Sanity reads "that player's library … into their graveyard"), and Praetor's Grasp's search.
 * `eventPlayer` says whether "that player" has a referent (a combat-damage head).
 */
export function parseExileFaceDownPlayableBlock(
  lower: string,
  alloc: SlotAllocator,
  eventPlayer: boolean,
): Effect[] | null {
  const text = lower.replace(/\.$/, '');
  const look = text.match(
    /^look at the top (\w+) cards of (target opponent's|that player's) library, exile one of them face down, then put the rest (on the bottom of that library in a random order|into their graveyard)\. you may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell$/,
  );
  if (look !== null) {
    const count = parseAmount(look[1] as string);
    if (count === null || count < 1) return null;
    if (look[2] === "that player's" && !eventPlayer) return null;
    return [
      {
        op: 'exileFaceDownPlayable',
        library:
          look[2] === "that player's" ? 'eventPlayer' : alloc('player', undefined, 'opponent'),
        from: {
          look: count,
          rest: look[3] === 'into their graveyard' ? 'graveyard' : 'bottomRandom',
        },
        castOnly: true,
        anyType: true,
      },
    ];
  }
  if (
    text ===
    "search target opponent's library for a card and exile it face down. then that player shuffles. you may play that card for as long as it remains exiled"
  )
    return [
      {
        op: 'exileFaceDownPlayable',
        library: alloc('player', undefined, 'opponent'),
        from: 'search',
        castOnly: false,
        anyType: false,
      },
    ];
  return null;
}

const bindCount = (effects: Effect[]): Effect[] =>
  effects.map((effect) =>
    effect.op === 'exileTopNPlayableUntilEot' ? { ...effect, count: { kind: 'xValue' } } : effect,
  );

/** "Create a … token if an opponent lost 3 or more life this turn" (Davros). */
function parseTrailingCondition(
  s: string,
  [, alloc, card, opts]: Parameters<typeof parseEffectSentence>,
): Effect[] | null {
  const m = s.match(
    /^(create an? [^."]+ token(?: with [a-z ]+)?) if ((?:an opponent|you) [^,."]+)$/,
  );
  const condition = m === null ? null : parseConditionClause(m[2] as string, card);
  const then = m === null ? null : parseEffectSentence(m[1] as string, alloc, card, opts);
  return condition === null || then === null
    ? null
    : [{ op: 'conditionalEffect', condition, then, else: [] }];
}

/** Thrown when an outcome that is only known later would allocate a target slot. */
class TargetRefused extends Error {}

/** Read a sentence that can't announce targets: one that would is refused. */
function withoutTargets(read: (refuse: SlotAllocator) => Effect[] | null): Effect[] | null {
  try {
    return read(() => {
      throw new TargetRefused();
    });
  } catch (error) {
    if (error instanceof TargetRefused) return null;
    throw error;
  }
}

/**
 * "Look at the top eight cards of your library. You may put a Dragon creature card from among
 * them onto the battlefield. Put the rest on the bottom of your library in a random order."
 *
 * Matched as a whole THREE-sentence block rather than sentence by sentence: the later sentences
 * refer to "them" and "the rest", which only mean anything relative to the first. Parsing them
 * independently would need the IR to carry a revealed set between ops, which it does not.
 */
export function parseLookAtTopBlock(
  lower: string,
  card: OracleCard,
  opts: Parameters<typeof parseDig>[2] = {},
): Effect[] | null {
  const follow = (text: string): Effect[] | null => {
    let targets = false;
    const effects = parseEffectSentence(
      text,
      () => {
        targets = true;
        return -1;
      },
      card,
      {},
    );
    return targets ? null : effects;
  };
  const plain = lower.replace(/\.$/, '');
  const whole =
    parseLookAtTopCore(lower, card) ??
    parseDig(plain, card, opts) ??
    parseMillBlock(plain, card, opts.thatMany, follow);
  if (whole !== null) return whole;
  // A sentence after the dig that stands on its own ("Create a 0/1 … Eldrazi Spawn creature token
  // …", Malevolent Rumble; "You gain 8 life.").
  const sentences = splitSentences(lower);
  const last = sentences.at(-1);
  // "Return that creature to its owner's hand at end of combat" (Arthur, Marigold Knight): the one
  // creature this put onto the battlefield.
  if (/^return that creature to its owner's hand at end of combat\.?$/.test(last ?? '')) {
    const [taken, ...more] = parseDig(sentences.slice(0, -1).join('. '), card, opts) ?? [];
    if (taken?.op !== 'lookAtTopN' || more.length > 0) return null;
    const { mayPut } = taken;
    if (mayPut?.destination.zone !== 'battlefield') return null;
    if (mayPut.pick !== undefined || mayPut.count !== undefined) return null;
    const stay = { ...mayPut.stay, returnAtEndOfCombat: true as const };
    return [{ ...taken, mayPut: { ...mayPut, stay } }];
  }
  // "If you didn't put a card into your hand this way, create a Food token" (Contagious Vorrac).
  const none = last?.match(/^if you didn't put a card into your hand this way, (.+)$/);
  if (none != null) {
    const [taken, ...more] = parseDig(sentences.slice(0, -1).join('. '), card, opts) ?? [];
    const ifNonePut = follow((none[1] as string).replace(/\.$/, ''));
    return taken?.op !== 'lookAtTopN' || more.length > 0 || ifNonePut === null
      ? null
      : [{ ...taken, ifNonePut }];
  }
  if (sentences.length < 2 || last === undefined || !/^(?:create|you gain) /.test(last))
    return null;
  const dig = parseDig(sentences.slice(0, -1).join('. '), card, opts);
  const tail = dig === null ? null : parseEffectSentence(last, () => -1, card, {});
  return dig === null || tail === null ? null : [...dig, ...tail];
}

function parseLookAtTopCore(lower: string, card: OracleCard): Effect[] | null {
  const normalized = lower.replace(/\.$/, '');
  // "Mill four cards. You may put a creature card from among them into your hand." (Eerie
  // Gravestone's kin) and "Mill five cards, then return a creature card milled this way to your
  // hand" (Zoological Study): the pick reads only the cards this mill put into the graveyard.
  {
    // "… If you don't, put a +1/+1 counter on this creature." (Ainok Wayfarer, Blanchwood
    // Prowler): a self counter when no card went to the hand.
    const elseSelf = normalized.match(
      /^(.+?)\. if you don't, put (a|an|one|two|three) \+1\/\+1 counters? on (?:this creature|~)$/,
    );
    const otherwiseCount = elseSelf === null ? null : parseAmount(elseSelf[2] as string);
    const pickText = elseSelf === null ? normalized : (elseSelf[1] as string);
    const millPick =
      pickText.match(
        /^mill (\w+) cards\. (you may )?put (?:a|an) (.+?) from among (?:them|the cards milled this way) (into your hand|onto the battlefield)$/,
      ) ??
      pickText.match(
        /^mill (\w+) cards, then (you may )?return (?:a|an) (.+?) milled this way to your hand$/,
      );
    if (millPick !== null) {
      const count = parseAmount(millPick[1] as string);
      const filter = parseSearchFilter(millPick[3] as string, card);
      if (count === null || filter === null) return null;
      const toBattlefield = millPick[4] === 'onto the battlefield';
      if (elseSelf !== null && toBattlefield) return null;
      if (elseSelf !== null && (otherwiseCount === null || !card.types.includes('Creature')))
        return null;
      return [
        {
          op: 'millThenReturnMilledCard',
          count,
          filter,
          ...(toBattlefield ? { to: 'battlefield' as const } : {}),
          ...(millPick[2] !== undefined ? { optional: true as const } : {}),
          ...(otherwiseCount !== null
            ? {
                otherwise: [
                  { op: 'putCounters', target: 'source', counter: '+1/+1', count: otherwiseCount },
                ],
              }
            : {}),
        },
      ];
    }
  }
  // "Search your library and/or graveyard for a creature card with mana value X or less and put
  // it onto the battlefield. If you search your library this way, shuffle. If X is 10 or more,
  // creatures you control get +X/+X and gain haste until end of turn." (Finale of Devastation):
  // the shuffle is part of the two-zone search, and the rider reads the announced X.
  {
    const finale = normalized.match(
      /^search your library and\/or graveyard for (?:a|an) (.+?) card with mana value x or less and put it onto the battlefield\. if you search your library this way, shuffle(?:\. if x is (\d+) or more, (.+?) get \+x\/\+x and gain ([a-z ,]+?) until end of turn)?$/,
    );
    if (finale !== null) {
      const filter = parseCardFilterPhrase(`${finale[1] as string} card`, card);
      if (filter === null) return null;
      const effects: Effect[] = [
        {
          op: 'searchLibraryAndOrGraveyardToBattlefield',
          filter,
          maxManaValue: { kind: 'xValue' },
        },
      ];
      if (finale[2] !== undefined) {
        const selector = parseSubject(finale[3] as string, card);
        const keywords = parseKeywordLine(finale[4] as string);
        if (selector === null || keywords === null || keywords.ward !== undefined) return null;
        if (keywords.protectionFrom !== undefined) return null;
        effects.push({
          op: 'conditionalEffect',
          condition: {
            kind: 'compareValues',
            left: { kind: 'xValue' },
            cmp: '>=',
            right: constant(Number(finale[2])),
          },
          then: [
            {
              op: 'pumpEachUntilEot',
              selector,
              power: { kind: 'xValue' },
              toughness: { kind: 'xValue' },
            },
            ...keywords.keywords.map((keyword): Effect => ({
              op: 'grantKeywordEachUntilEot',
              selector,
              keyword,
            })),
          ],
          else: [],
        });
      }
      return effects;
    }
  }
  const reorder = normalized.match(
    /^look at the top (\w+) cards of your library, then put them back in any order(?:\. you may shuffle(?: your library)?)?(?:\. draw a card)?$/,
  );
  if (reorder !== null) {
    const count = parseAmount(reorder[1] as string);
    if (count === null) return null;
    const mayShuffle = /\. you may shuffle(?: your library)?(?:\.|$)/.test(normalized);
    const drawAfter = normalized.endsWith('. draw a card');
    return [
      {
        op: 'lookAtTopN',
        count,
        rest: 'topAnyOrder',
        ...(mayShuffle ? { mayShuffle: true as const } : {}),
      },
      ...(drawAfter ? [{ op: 'draw' as const, count: constant(1) }] : []),
    ];
  }

  // "When this creature enters, reveal the top card of your library. If it's a land card, put it
  // onto the battlefield. Otherwise, put that card into your hand." (Coiling Oracle), "Look at
  // the top card of your library. If it's a land card, you may put it onto the battlefield tapped.
  // If you don't put the card onto the battlefield, you may put it into your hand." (Risen Reef).
  const ifTop = normalized.match(TOP_CARD_IF_RE);
  if (ifTop !== null) {
    const filter = parseSearchFilter(ifTop[2] as string, card);
    if (filter === null) return null;
    const into = ifTop[5] as string;
    const destination: SearchDestination = into.startsWith('onto the battlefield')
      ? ifTop[6] === undefined
        ? { zone: 'battlefield' }
        : { zone: 'battlefield', tapped: true }
      : { zone: 'hand' };
    // "If you don't put the card onto the battlefield" names the same place as the first put.
    if (ifTop[7] !== undefined && !into.startsWith(ifTop[7] as string)) return null;
    const elseTo = ifTop[10];
    const elseMay = ifTop[8] !== undefined || ifTop[9] !== undefined;
    // "If you don't put…" only follows an optional put; "otherwise" only a mandatory one.
    if (ifTop[7] !== undefined && ifTop[3] === undefined) return null;
    if (elseTo !== undefined && ifTop[7] === undefined && ifTop[3] !== undefined) return null;
    if (elseTo !== undefined && destination.zone === 'hand' && elseTo === 'into your hand')
      return null;
    const rest =
      elseTo === undefined
        ? ('topAnyOrder' as const)
        : elseTo === 'into your hand'
          ? elseMay
            ? ('mayHand' as const)
            : ('hand' as const)
          : elseTo === 'into your graveyard'
            ? elseMay
              ? ('mayGraveyard' as const)
              : null
            : elseMay
              ? ('mayBottom' as const)
              : ('bottom' as const);
    if (rest === null) return null;
    return [
      {
        op: 'lookAtTopN',
        count: 1,
        mayPut: {
          filter,
          destination,
          ...(ifTop[4] !== undefined ? { reveal: true as const } : {}),
          ...(ifTop[3] === undefined ? { required: true as const } : {}),
        },
        rest,
        ...(ifTop[1] === 'reveal' ? { revealAll: true as const } : {}),
      },
    ];
  }

  // "Look at the top card of your library. If it's a creature card of the chosen type, you may
  // reveal it and put it into your hand." (Herald's Horn) - the SINGULAR form, with the filter
  // in an if-clause instead of on the "you may put" and no "put the rest": a card not taken
  // simply stays where it was, which is what `rest: 'topAnyOrder'` means for one card.
  const single = normalized.match(
    /^look at the top card of your library\. if (?:it's|that card is) (?:an? )?(.+?), you may reveal it and put it into your hand$/,
  );
  if (single !== null) {
    const filter = parseSearchFilter(single[1] as string, card);
    if (filter === null) return null;
    return [
      {
        op: 'lookAtTopN',
        count: 1,
        mayPut: { filter, destination: { zone: 'hand' }, reveal: true },
        rest: 'topAnyOrder',
      },
    ];
  }

  const m = normalized.match(
    /^(look at|reveal) the top (\w+) cards of your library\. you may put (?:a|an) (.+?) from among them (onto the battlefield( tapped)?|into your hand)\. put the rest (on the bottom of your library in a random order|on top of your library in any order|into your graveyard)$/,
  );
  // "You may reveal a creature card from among them and put it into your hand. Put the rest on
  // the bottom of your library in a random order." (Monumental Henge, Growing Rites of Itlimoc).
  const reveal = normalized.match(
    /^look at the top (\w+) cards of your library\. you may reveal (?:a|an) (.+?) from among them and put (?:it|that card) into your hand\. put the rest on the bottom of your library in (a random|any) order$/,
  );
  if (reveal !== null) {
    const count = reveal[1] === 'x' ? X_VALUE : parseAmount(reveal[1] as string);
    const filter = parseSearchFilter(reveal[2] as string, card);
    if (count === null || filter === null) return null;
    return [
      {
        op: 'lookAtTopN',
        count,
        mayPut: { filter, destination: { zone: 'hand' }, reveal: true },
        rest: reveal[3] === 'any' ? 'bottomAnyOrder' : 'bottomRandom',
      },
    ];
  }
  // "Put one of them into your hand and the rest into your graveyard." (Forbidden Alchemy),
  // "Put two of them into your hand and the rest on the bottom of your library in any order."
  // (Stock Up), "… and the other on the bottom of your library." (Sleight of Hand): required picks.
  const picks = normalized.match(
    /^look at the top (\w+) cards of your library\. put (\w+) of (?:them|those cards) into your hand and the (?:rest|other) (into your graveyard|on the bottom of your library(?: in any order)?)$/,
  );
  if (picks !== null) {
    const count = parseAmount(picks[1] as string);
    const take = parseAmount(picks[2] as string);
    if (count === null || take === null || take < 1 || take >= count) return null;
    return [
      {
        op: 'lookAtTopN',
        count,
        mayPut: {
          filter: { kind: 'allOf', of: [] },
          destination: { zone: 'hand' },
          required: true,
          ...(take > 1 ? { count: take } : {}),
        },
        rest: picks[3] === 'into your graveyard' ? 'graveyard' : 'bottomAnyOrder',
      },
    ];
  }
  if (m === null) return null;

  const count = parseAmount(m[2] as string);
  if (count === null) return null;
  const filter = parseSearchFilter(m[3] as string, card);
  if (filter === null) return null;
  const where = m[4] as string;
  const destination: SearchDestination = where.startsWith('onto the battlefield')
    ? m[5] === undefined
      ? { zone: 'battlefield' }
      : { zone: 'battlefield', tapped: true }
    : { zone: 'hand' };
  const restText = m[6] as string;
  // "Reveal the top N cards" shows every card (CR 701.16); "put the rest into your graveyard"
  // (Satyr Wayfinder, Grisly Salvage) mills what isn't taken.
  return [
    {
      op: 'lookAtTopN',
      count,
      mayPut: { filter, destination },
      rest: restText.startsWith('on top')
        ? 'topAnyOrder'
        : restText === 'into your graveyard'
          ? 'graveyard'
          : 'bottomRandom',
      ...(m[1] === 'reveal' ? { revealAll: true as const } : {}),
    },
  ];
}

/**
 * "You may discard a card. If you do, search your library for an enchantment card, reveal it, put
 * it into your hand, then shuffle." (Pia, Aether Ascetic): the follow-up happens only if a card
 * was discarded. A follow-up that reads the discarded card isn't bound here. The plain rummage
 * ("… If you do, draw a card.") keeps its own op.
 */
export function parseDiscardIfYouDoBlock(
  body: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: Parameters<typeof parseEffectSentence>[3],
): Effect[] | null {
  if (RUMMAGE_RE.test(body)) return null;
  const m = body.match(
    /^(you may )?discard (a card|two cards|three cards)\. if you do, ([^.]+?)\.?$/,
  );
  if (m === null) return null;
  const sentence = m[3] as string;
  if (/\b(?:discarded|that card)\b/.test(sentence)) return null;
  const parsed = parseEffectSentence(sentence, alloc, card, opts);
  if (parsed === null) return null;
  const then: Effect[] = [];
  appendSentenceEffects(then, sentence, parsed);
  return [
    {
      op: 'discardOneThen',
      then,
      ...(m[1] !== undefined ? { optional: true as const } : {}),
      ...(m[2] === 'a card' ? {} : { count: m[2] === 'two cards' ? 2 : 3 }),
    },
  ];
}

/**
 * "You may sacrifice ~. If you do, create four 4/4 … tokens" (The Fantasticar): the rest happens
 * only if the source was actually sacrificed — not if it already left the battlefield.
 */
export function parseSacrificeSelfIfYouDoBlock(
  body: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: Parameters<typeof parseEffectSentence>[3],
): Effect[] | null {
  const self = body.match(
    /^sacrifice (~|it|this (?:creature|artifact|enchantment|land))\. if you do, (.+?)\.?$/,
  );
  // "You may sacrifice a Food. If you do, mill three cards" (the "you may" is already the
  // ability's yes/no): one permanent you control matching the noun. A follow-up that reads the
  // sacrificed object ("that creature's power", "the sacrificed creature") isn't bound here.
  const other =
    self === null
      ? body.match(/^sacrifice ((?:another|an?) [a-z -]+)\. if you do, ([^.]+?)\.?$/)
      : null;
  if (self?.[1] === 'it' && opts?.selfSubject !== true) return null;
  let selector: Selector | null = SELF;
  let sentence: string;
  if (self !== null) sentence = self[2] as string;
  else if (other !== null) {
    sentence = other[2] as string;
    // "… where X is the sacrificed creature's toughness" (Feed the Pack) is read from the
    // sacrifice itself; any other mention of the object isn't.
    const unbound = sentence.replace(
      /, where x is the sacrificed creature's (?:power|toughness)$/,
      '',
    );
    if (/\b(?:that creature|that permanent|sacrificed|its|it)\b/.test(unbound)) return null;
    const noun = other[1] as string;
    const base = noun.replace(/^(?:another|an?) /, '');
    const parsed = parseSubject(base, card) ?? parseTriggerSubject(base, card);
    selector =
      parsed === null
        ? null
        : noun.startsWith('another ')
          ? allOf(parsed, OTHER, YOURS)
          : allOf(parsed, YOURS);
  } else return null;
  if (selector === null) return null;
  const parsed = parseEffectSentence(sentence, alloc, card, opts);
  if (parsed === null) return null;
  const then: Effect[] = [];
  appendSentenceEffects(then, sentence, parsed);
  return [{ op: 'sacrificeOneThen', selector, then }];
}

/**
 * "Put a +1/+1 counter on each attacking creature. They gain indestructible until end of turn."
 * (Captain America, Skybound): "they" is the set the first sentence counted, fixed as the
 * ability resolves (CR 608.2c) — the same creatures a moment later.
 */
export function parseCountersThenTheyGainBlock(body: string, card: OracleCard): Effect[] | null {
  const m = body.match(
    /^put a \+1\/\+1 counter on each (.+?)\. they gain (\w+) until end of turn\.?$/,
  );
  const selector = m === null ? null : parseSubject(m[1] as string, card);
  const keyword = m?.[2] as KeywordAbility | undefined;
  if (selector === null || keyword === undefined || !KEYWORD_SET.has(keyword)) return null;
  return [
    { op: 'putCountersEach', selector, counter: '+1/+1', count: 1 },
    { op: 'grantKeywordEachUntilEot', selector, keyword },
  ];
}

/**
 * "You gain 1 life if this is the first time this ability has resolved this turn. If it's the
 * second time, draw a card. If it's the third time, …" (Belladonna Took) and "scry 1. If this is
 * the second time this ability has resolved this turn, draw a card instead." (Rumor Gatherer):
 * branches on how many times this ability has resolved this turn, counting this resolution.
 */
export function parseResolutionCountBlock(
  body: string,
  key: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: Parameters<typeof parseEffectSentence>[3],
): Effect[] | null {
  if (!body.includes(' time this ability has resolved this turn')) return null;
  const sentences = splitSentences(body);
  const cases: { n: number; effects: Effect[] }[] = [];
  let otherwise: Effect[] = [];
  const parse = (text: string): Effect[] | null => {
    const parsed = parseEffectSentence(text, alloc, card, opts);
    if (parsed === null) return null;
    const effects: Effect[] = [];
    appendSentenceEffects(effects, text, parsed);
    return effects;
  };
  const addCase = (ordinal: string, text: string): boolean => {
    const n = ORDINAL_TIMES[ordinal];
    const effects = parse(text);
    if (n === undefined || effects === null || cases.some((entry) => entry.n === n)) return false;
    cases.push({ n, effects });
    return true;
  };
  const [first, ...rest] = sentences.map((sentence) => sentence.replace(/\.$/, ''));
  if (first === undefined) return null;
  const leading = first.match(
    /^(.+) if this is the (\w+) time this ability has resolved this turn$/,
  );
  if (leading !== null) {
    // Belladonna: each sentence is one count's effect; any other count does nothing.
    if (!addCase(leading[2] as string, leading[1] as string)) return null;
    for (const sentence of rest) {
      const m = sentence.match(/^if it's the (\w+) time, (.+)$/);
      if (m === null || !addCase(m[1] as string, m[2] as string)) return null;
    }
  } else {
    // Rumor Gatherer: the first sentence is the usual effect, which the count replaces.
    const instead =
      rest.length === 1
        ? (rest[0] as string).match(
            /^if this is the (\w+) time this ability has resolved this turn, (.+) instead$/,
          )
        : null;
    const usual = parse(first);
    if (usual === null) return null;
    // Nissa, Leyline Tamer: "Then if this is the first time …, …" adds to the usual effect.
    const also =
      rest.length === 1
        ? (rest[0] as string).match(
            /^(?:then )?if this is the (\w+) time this ability has resolved this turn, (.+)$/,
          )
        : null;
    if (instead === null) {
      const extra = also === null ? null : parse(also[2] as string);
      const n = also === null ? undefined : ORDINAL_TIMES[also[1] as string];
      if (extra === null || n === undefined) return null;
      const cases = [{ n, effects: [...usual, ...extra] }];
      return [{ op: 'byResolutionCountThisTurn', key, cases, otherwise: usual }];
    }
    if (!addCase(instead[1] as string, instead[2] as string)) return null;
    otherwise = usual;
  }
  return [{ op: 'byResolutionCountThisTurn', key, cases, otherwise }];
}

/**
 * The ability a "When you do, …" reflexive trigger puts on the stack (CR 603.12). It declares
 * its own targets, chosen as it goes on the stack (CR 603.3d), so it gets its own slot list —
 * ordinary slots first, then variable-count ones, as `pushTriggerOnStack` requires.
 */
/** Sentinel object phrase for "the player or planeswalker that creature is attacking". */
const ATTACKED_DEFENDER = 'zzattackeddefenderzz';

/** Sentinel sentence for a "When you do, …" ability already read (`opts.reflexiveThen`). */
const REFLEXIVE = 'zzreflexivezz';

/** Actions a player always performs when told to, so "when you do" always follows (CR 603.12). */
const ALWAYS_DONE_RE = /^(?:surveil|scry) \w+$|^amass [a-z]+ \w+$/;

/**
 * "[You may] <do one thing>. If you do, …" for the actions of the `doThen` op. "It" is the source
 * only in a trigger about the source itself.
 */
export function parseDoThenBlock(
  body: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: NonNullable<Parameters<typeof parseEffectSentence>[3]>,
): Effect[] | null {
  const m = body.match(/^(you may )?([^.]+)\. if you do, ([^.]+?)\.?$/);
  if (m === null) return null;
  const did = m[2] as string;
  const sentence = m[3] as string;
  const names = (noun: string): boolean => noun !== 'it' || opts.selfSubject === true;
  let action: Pick<
    Extract<Effect, { op: 'doThen' }>,
    'action' | 'selector' | 'counter' | 'count'
  > | null = null;
  const back = did.match(/^return (another|an?) (.+) you control to its owner's hand$/);
  const exile = did.match(/^exile an? (.+) card from your graveyard$/);
  const tap = did.match(/^tap (it|~|this creature|this artifact)$/);
  const remove = did.match(
    /^remove (an?|\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? from (it|~|this creature|this artifact)$/,
  );
  if (back !== null) {
    const noun = back[2] as string;
    const base = parseSubject(noun, card) ?? parseTriggerSubject(noun, card);
    if (base !== null)
      action = {
        action: 'returnToHand',
        selector: back[1] === 'another' ? allOf(base, OTHER, YOURS) : allOf(base, YOURS),
      };
  } else if (exile !== null) {
    const selector = parseCardFilterPhrase(exile[1] as string, card);
    if (selector !== null) action = { action: 'exileFromGraveyard', selector };
  } else if (tap !== null) {
    if (names(tap[1] as string)) action = { action: 'tapSource' };
  } else if (remove !== null) {
    const count = /^an?$/.test(remove[1] as string) ? 1 : parseAmount(remove[1] as string);
    if (count !== null && count > 0 && remove[2] !== 'time' && names(remove[3] as string))
      action = { action: 'removeCounters', counter: remove[2] as string, count };
  }
  // A follow-up about the object just moved ("that creature", "the exiled card") isn't bound.
  if (
    action === null ||
    /\b(?:that creature|that card|that permanent|exiled|returned)\b/.test(sentence)
  )
    return null;
  if ((back !== null || exile !== null) && /\b(?:it|its)\b/.test(sentence)) return null;
  const parsed = parseEffectSentence(sentence.replace(/^this creature /, '~ '), alloc, card, opts);
  if (parsed === null) return null;
  const then: Effect[] = [];
  appendSentenceEffects(then, sentence, parsed);
  return [
    { op: 'doThen', ...action, ...(m[1] === undefined ? {} : { optional: true as const }), then },
  ];
}

export function parseReflexiveAbility(
  body: string,
  card: OracleCard,
  /** The action before it paid an {X} this ability reads. */
  xBound = false,
): Ability | null {
  // "When you do, you may return target …" (Dream Eater): asked as the ability resolves.
  const optional = body.startsWith('you may ') && !/\bif you do\b/.test(body);
  const text = optional ? body.slice('you may '.length) : body;
  const targets: TargetSpec[] = [];
  let countSlotSeen = false;
  let ordinaryAfterCount = false;
  const alloc: SlotAllocator = (kind, filter, controller, graveyardOwnerScope, extra) => {
    if (countSlotSeen) ordinaryAfterCount = true;
    targets.push(
      kind === 'cardInGraveyard'
        ? {
            ...graveyardCardTarget(
              graveyardOwnerScope ?? 'controller',
              filter === undefined ? {} : { filter },
            ),
            ...extra,
          }
        : {
            kind,
            ...(filter !== undefined ? { filter } : {}),
            ...(controller !== undefined ? { controller } : {}),
            ...extra,
          },
    );
    return targets.length - 1;
  };
  const allocCount: CountSlotAllocator = (kind, count, controller, filter, extra) => {
    countSlotSeen = true;
    targets.push({
      kind,
      count,
      ...(controller !== undefined ? { controller } : {}),
      ...(filter !== undefined ? { filter } : {}),
      ...extra,
    });
    return targets.length - 1;
  };
  // One sentence only: where a later sentence stops belonging to the reflexive ability and
  // goes back to the triggering one is not knowable from the text alone, so fail closed.
  const sentences = splitSentences(text);
  if (sentences.length !== 1) return null;
  const sentence = sentences[0] as string;
  // "Target creature with toughness X or less, where X is …" (Go-Shintai of Hidden Cruelty).
  const bounded = xBound
    ? { body: sentence }
    : boundedTargetBody(sentence.replace(/\.$/, ''), card, false);
  const parsed = parseEffectSentence(bounded.body, alloc, card, {
    allocCount,
    ...(xBound ? { xBound } : {}),
  });
  if (parsed === null) return null;
  const effects: Effect[] = [];
  appendSentenceEffects(effects, sentence, parsed);
  if (effects.length === 0 || ordinaryAfterCount) return null;
  const targetsX = 'targetsX' in bounded ? bounded.targetsX : undefined;
  // "Lesser mana value" compares with the event's object, which a reflexive ability has not.
  if (targetsX?.kind === 'plus') return null;
  const boundTargets = targetsX === undefined ? targets : bindBoundToX(targets, effects);
  if (boundTargets === null) return null;
  return {
    kind: 'triggered',
    ...(optional ? { optional: true as const } : {}),
    ...(targetsX === undefined ? {} : { targetsX }),
    targets: boundTargets,
    effects,
    description: `When you do, ${body}`,
  };
}

export function parseModalSpellBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; modes: NonNullable<Ability['modes']> } | null {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  // A header plus at least ONE bullet. One mode under an "up to one"/"one or more" header is a
  // real printing; whether the count is actually satisfiable is checked against `exact` below,
  // once the header has been read.
  if (lines.length < 2) return null;
  const header = (lines[0] as string).match(
    /^choose (up to one|one|one or more|one or both|any number|two|three)(?:\s*(?:\u2014|-)|\.)\s*(.*)$/i,
  );
  if (header === null) return null;

  const conditionalHeader = (header[2] as string).trim().toLowerCase();
  const repeatable = /^you may choose the same mode more than once\.?$/.test(conditionalHeader);
  const maxChoicesIf =
    conditionalHeader ===
    'if you control a commander as you cast this spell, you may choose both instead.'
      ? { condition: { kind: 'controlsACommander' as const }, maxChoices: 2 }
      : repeatable || conditionalHeader.length === 0
        ? undefined
        : null;
  if (maxChoicesIf === null) return null;

  const targets: TargetSpec[] = [];
  const alloc: SlotAllocator = (kind, filter, controller, graveyardOwnerScope, extra) => {
    targets.push(
      kind === 'cardInGraveyard'
        ? {
            ...graveyardCardTarget(
              graveyardOwnerScope ?? 'controller',
              filter === undefined ? {} : { filter },
            ),
            ...extra,
          }
        : {
            kind,
            ...(filter !== undefined ? { filter } : {}),
            ...(controller !== undefined ? { controller } : {}),
            ...extra,
          },
    );
    return targets.length - 1;
  };

  const options: NonNullable<Ability['modes']>['options'] = [];
  for (const bulletLine of lines.slice(1)) {
    const m = bulletLine.match(/^\u2022\s*(.+?)\.?$/);
    if (m === null) return null;
    const raw = m[1] as string;
    const labeled = raw.match(/^(.+?)\s*(?:\u2014|\s-\s)\s*(.+)$/);
    const label = labeled?.[1] as string | undefined;
    const text = (labeled?.[2] ?? raw) as string;
    const firstTargetSlot = targets.length;
    // Whole-bullet blocks first: a bullet whose second sentence refers back to the first
    // ("...you may play THEM this turn") cannot be parsed sentence by sentence.
    // The block parsers match lowercased text, the way `parseEffectSentence` does internally.
    const blockText = text.toLowerCase();
    const block =
      parseLookAtTopBlock(blockText, card) ?? parseExileTopPlayableBlock(blockText, false, card);
    const parsed: Effect[] = [];
    if (block !== null) {
      parsed.push(...block);
    } else {
      const parsedSentences = splitSentences(text);
      if (parsedSentences.length === 0) return null;
      for (const sentence of parsedSentences) {
        const sentenceEffects = parseEffectSentence(sentence, alloc, card);
        if (sentenceEffects === null) return null;
        appendSentenceEffects(parsed, sentence, sentenceEffects);
      }
    }
    const targetSlots = Array.from(
      { length: targets.length - firstTargetSlot },
      (_, index) => firstTargetSlot + index,
    );
    const description = label === undefined ? text : `${label}: ${text}`;
    options.push({ effects: parsed, description, targetSlots });
  }
  if (options.length === 0) return null;
  const choice = (header[1] as string).toLowerCase();
  // "Choose two —" (Austere Command) is an exact count (CR 700.2d), unlike the "at least"/"up
  // to" headers above it: it must pick precisely N different modes, not merely up to N.
  const exact = choice === 'two' ? 2 : choice === 'three' ? 3 : null;
  // An exact-count header needs at least that many DISTINCT modes to be satisfiable — unless
  // the block is repeatable (Mystic Confluence), where one mode can be chosen again. A single
  // bullet under an "up to"/"one or more" header is legal and was previously rejected.
  if (exact !== null && !repeatable && options.length < exact) return null;
  const minChoices = exact ?? (choice === 'any number' || choice === 'up to one' ? 0 : 1);
  const maxChoices =
    exact ??
    (choice === 'up to one'
      ? 1
      : choice === 'one'
        ? 1
        : choice === 'one or both'
          ? Math.min(2, options.length)
          : options.length);
  return {
    targets,
    modes: {
      minChoices,
      maxChoices,
      ...(repeatable ? { repeatable: true } : {}),
      ...(maxChoicesIf !== undefined ? { maxChoicesIf } : {}),
      options,
    },
  };
}

export function parseHellkiteCourserBlock(
  body: string,
  alloc: SlotAllocator,
  _card: OracleCard,
): Effect[] | null {
  const norm = body.trim();
  const re =
    /^put a commander you own from the command zone onto the battlefield\. it gains haste\. return it to the command zone at the beginning of the next end step\.?$/i;
  if (re.test(norm)) {
    const slot = alloc('commanderInCommandZone');
    return [
      { op: 'commandZoneToBattlefield', target: slot, entersHaste: true },
      {
        op: 'registerDelayedTrigger',
        target: slot,
        when: 'endStep',
        expiry: 'endStep',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'returnToCommandZone', target: 'triggerObject' }],
        },
      },
    ];
  }
  return null;
}

/**
 * "Double the power of each other creature you control until end of turn. Those creatures gain
 * vigilance until end of turn." (God-Eternal Rhonas) — matched whole, because "those creatures"
 * is the set the first sentence doubled; nothing between the two changes which creatures match.
 */
export function parseDoublePowerThoseGainBlock(body: string): Effect[] | null {
  const m = body
    .trim()
    .replace(/\.$/, '')
    .match(
      /^double the power of each (other )?creature you control until end of turn\. those creatures gain ([a-z]+) until end of turn$/,
    );
  if (m === null) return null;
  const parsed = parseKeywordLine(m[2] as string);
  const keyword = parsed?.keywords[0];
  if (parsed === null || parsed.keywords.length !== 1 || keyword === undefined) return null;
  if (parsed.ward !== undefined || parsed.protectionFrom !== undefined) return null;
  const selector = allOf(...(m[1] !== undefined ? [OTHER] : []), ofType('Creature'), YOURS);
  return [
    { op: 'doublePower', selector },
    { op: 'grantKeywordEachUntilEot', selector, keyword },
  ];
}

/**
 * "Exile another target permanent. Return that card to the battlefield under its owner's control
 * at the beginning of the next end step." (Flickerwisp) / "Exile target permanent you own. Return
 * it to the battlefield under your control at the beginning of the next end step." (Venser, the
 * Sojourner) — matched whole, because the return is a delayed trigger bound to the exiled card.
 */
export function parseExileReturnAtNextEndStepBlock(
  body: string,
  alloc: SlotAllocator,
): Effect[] | null {
  const m = body
    .trim()
    .replace(/\.$/, '')
    .match(
      /^exile (another )?target (permanent|creature|nonland permanent|attacking creature an opponent controls)( you own| you control)?\. (?:return (?:that card|it) to the battlefield under (its owner's|your) control at the beginning of the next end step|at the beginning of the next end step, return (?:that card|it) to the battlefield( tapped)? under (its owner's|your) control( with a \+1\/\+1 counter on it)?)$/,
    );
  // "Exile ~. Return it to the battlefield tapped under its owner's control at the beginning of the
  // next end step." (Nezahal).
  const self = body
    .trim()
    .match(
      /^exile (?:~|this creature)\. return it to the battlefield( tapped)? under its owner's control at the beginning of the next end step\.?$/,
    );
  if (self !== null)
    return [
      {
        op: 'exileTargetReturnAtNextEndStep',
        target: 'source',
        returnUnder: 'owner',
        ...(self[1] === undefined ? {} : { tapped: true as const }),
      },
    ];
  // "[You may] exile this enchantment. If you do, return it to the battlefield under its owner's
  // control." (Estrid's Invocation): at once, as a new object (CR 400.7).
  if (
    /^exile (?:~|this (?:creature|enchantment|artifact|permanent))(?:\. if you do, |, then )return it to the battlefield under its owner's control\.?$/.test(
      body.trim(),
    )
  )
    return [{ op: 'blinkTarget', target: 'source', returnUnder: 'owner' }];
  // "Return ~ to its owner's hand at the beginning of the next end step." (Sakashima the Impostor):
  // only this object, while it is still on the battlefield.
  if (
    /^return (?:~|this creature) to its owner's hand at the beginning of the next end step\.?$/.test(
      body.trim(),
    )
  )
    return [
      {
        op: 'registerDelayedTrigger',
        when: 'endStep',
        target: 'source',
        sameObject: true,
        expiry: 'onFire',
        ability: triggered(undefined, {
          effects: [{ op: 'returnToHand', target: 'triggerObject' }],
          description: "Return it to its owner's hand",
        }),
      },
    ];
  if (m === null) return null;
  const under = m[4] ?? m[6];
  const parts: Selector[] = [];
  if (m[1] !== undefined) parts.push(OTHER);
  if (m[3] === ' you own') parts.push({ kind: 'owner', who: 'you' });
  // "target attacking creature an opponent controls" (Mystifying Maze).
  if (m[2] === 'attacking creature an opponent controls') {
    if (m[3] !== undefined) return null;
    parts.push({ kind: 'combatRole', role: 'attacking' });
  }
  const kind: TargetKind =
    m[2] === 'creature' || m[2] === 'attacking creature an opponent controls'
      ? 'creature'
      : m[2] === 'nonland permanent'
        ? 'nonlandPermanent'
        : 'permanent';
  const filter = parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : allOf(...parts);
  const controller =
    m[3] === ' you control'
      ? 'you'
      : m[2] === 'attacking creature an opponent controls'
        ? 'opponent'
        : undefined;
  const target = alloc(kind, filter, controller);
  return [
    {
      op: 'exileTargetReturnAtNextEndStep',
      target,
      returnUnder: under === 'your' ? 'sourceController' : 'owner',
      ...(m[5] !== undefined && { tapped: true as const }),
      ...(m[7] !== undefined && { withCounter: '+1/+1' }),
    },
  ];
}

/**
 * "Exile target creature and put two time counters on it. If it doesn't have suspend, it gains
 * suspend." (Suspend) and "exile target nonland card from your graveyard with two time counters on
 * it. If it doesn't have suspend, it gains suspend." (Doom's Time Platform) — matched whole: the
 * second sentence's "it" is the card the first exiled (CR 702.62).
 */
export function parseExileWithTimeCountersBlock(
  body: string,
  alloc: SlotAllocator,
): Effect[] | null {
  const text = body.trim().replace(/\.$/, '');
  const gains = "\\. if it doesn't have suspend, it gains suspend$";
  const creature = text.match(
    new RegExp(`^exile target creature and put (\\w+) time counters? on it${gains}`),
  );
  const graveyard = text.match(
    new RegExp(
      `^exile target nonland card from your graveyard with (\\w+) time counters? on it${gains}`,
    ),
  );
  const m = creature ?? graveyard;
  const count = m === null ? null : parseAmount(m[1] as string);
  if (m === null || count === null || count <= 0) return null;
  const target =
    creature !== null ? alloc('creature') : alloc('cardInGraveyard', not(ofType('Land')));
  return [{ op: 'exileWithTimeCounters', target, count }];
}

/**
 * "Put target creature card from an opponent's graveyard onto the battlefield under your control.
 * It gains haste. At the beginning of your next end step, exile it." (Puppeteer Clique) — matched
 * whole: "it" in the last two sentences is the permanent the first one put onto the battlefield.
 */
export function parseReanimateHasteExileAtEndStepBlock(
  body: string,
  alloc: SlotAllocator,
): Effect[] | null {
  const norm = body.trim().replace(/\.$/, '');
  if (
    norm !==
    "put target creature card from an opponent's graveyard onto the battlefield under your control. it gains haste. at the beginning of your next end step, exile it"
  )
    return null;
  const target = alloc('cardInGraveyard', ofType('Creature'), undefined, 'opponent');
  return [{ op: 'reanimateTargetHasteExileAtYourNextEndStep', target }];
}

/**
 * An ability that puts one creature onto the battlefield for a while: "Return target creature card
 * from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end
 * step. If it would leave the battlefield, exile it instead of putting it anywhere else" (Whip of
 * Erebos), "You may put a creature card from your hand onto the battlefield. That creature gains
 * haste. Sacrifice the creature at the beginning of the next end step" (Sneak Attack). Read whole:
 * "it" in every later sentence is the permanent the first one put there.
 */
export function parseTemporaryStayBlock(
  body: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const [first, ...rest] = splitSentences(body.toLowerCase()).map((part) =>
    part.trim().replace(/\.$/, ''),
  );
  if (first === undefined || rest.length === 0) return null;
  if (
    !/^(?:return|(?:you may )?put) .+ (?:to|onto) the battlefield(?: tapped and attacking| under your control with an? \S+ counter on it)?$/.test(
      first,
    )
  )
    return null;
  const it = '(?:it|(?:the|that) creature)';
  const patterns: [RegExp, (m: RegExpMatchArray) => TemporaryStay][] = [
    [
      new RegExp(`^${it} gains haste( until end of turn)?$`),
      (m) => ({ haste: m[1] === undefined ? 'permanent' : 'untilEndOfTurn' }),
    ],
    [
      new RegExp(`^(exile|sacrifice) ${it} at the beginning of the next end step$`),
      (m) => ({ atNextEndStep: m[1] as 'exile' | 'sacrifice' }),
    ],
    [
      new RegExp(
        `^return ${it} to (?:your|its owner's) hand at the beginning of the next end step$`,
      ),
      () => ({ atNextEndStep: 'returnToHand' }),
    ],
    [
      new RegExp(`^at the beginning of the next end step, (exile|sacrifice) ${it}$`),
      (m) => ({ atNextEndStep: m[1] as 'exile' | 'sacrifice' }),
    ],
    [
      new RegExp(
        `^if ${it} would leave the battlefield, exile it instead of putting it anywhere else$`,
      ),
      () => ({ exileIfLeaves: true }),
    ],
  ];
  const stay: TemporaryStay = {};
  // "You take the initiative" (From the Catacombs) stands alone between the sentences about it.
  const between: Effect[] = [];
  for (const sentence of rest) {
    if (sentence === 'you take the initiative') {
      between.push({ op: 'takeInitiative' });
      continue;
    }
    const read = patterns.flatMap(([pattern, value]) => {
      const m = sentence.match(pattern);
      return m === null ? [] : [value(m)];
    })[0];
    if (read === undefined || Object.keys(read).some((key) => key in stay)) return null;
    Object.assign(stay, read);
  }
  const effects = parseEffectSentence(first, alloc, card, {});
  const only = effects?.length === 1 ? effects[0] : undefined;
  if (Object.keys(stay).length === 0) return null;
  if (only?.op === 'graveyardToBattlefield') return [{ ...only, stay }, ...between];
  if (only?.op === 'handToBattlefield' && only.count === 'one')
    return [{ ...only, stay }, ...between];
  return null;
}

/**
 * "Put it into its owner's library third from the top" (God-Eternal Rhonas), on a trigger for the
 * source itself dying or being exiled: "it" is the card the source became (CR 400.7e).
 */
/**
 * "When this creature dies, you may exile it. If you do, return target card from your graveyard
 * to your hand": the "you may" is the trigger's yes, then the card this creature became is
 * exiled from the graveyard and the rest happens only if it was.
 */
export function parseExileDepartedSelfIfYouDoBlock(
  body: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: Parameters<typeof parseEffectSentence>[3],
  heads: readonly TriggerHead[],
): Effect[] | null {
  const m = body.match(/^exile (it|~|this card from your graveyard)\. if you do, ([^.]+?)\.?$/);
  if (m === null) return null;
  // "Whenever you scry, …, you may exile this card from your graveyard" (Council's Deliberation).
  const fromGraveyard = opts?.sourceInGraveyard === true && m[1]!.startsWith('this card');
  const dies = heads.every(
    (head) => head.when === 'dies' && 'subject' in head && head.subject.kind === 'self',
  );
  if (!fromGraveyard && (!dies || m[1]!.startsWith('this card'))) return null;
  const sentence = m[2] as string;
  // "it" after the exile would name the exiled card, which the follow-up can't bind.
  // A library search's own "put it" names the found card, which the search binds.
  const searchesOwnCard = /^search your library for [^,]+, put it /.test(sentence);
  if (!searchesOwnCard && /\b(?:it|its)\b/.test(sentence)) return null;
  const parsed = parseEffectSentence(sentence, alloc, card, opts);
  if (parsed === null) return null;
  const then: Effect[] = [];
  appendSentenceEffects(then, sentence, parsed);
  return [{ op: fromGraveyard ? 'exileSelfFromGraveyardThen' : 'exileDepartedSourceThen', then }];
}

export function parseDepartedSourceToLibraryBlock(
  body: string,
  heads: readonly TriggerHead[],
): Effect[] | null {
  const text = body
    .trim()
    .replace(/\.$/, '')
    // "Its owner shuffles it into their library" (Lembas).
    .replace(/^its owner shuffles it into their library$/, "shuffle it into its owner's library");
  const m = text.match(
    /^put (?:it|~) into its owner's library (second|third|fourth|fifth) from the top$/,
  );
  // "Put it on the bottom of its owner's library" (Murderous Rider) and "shuffle it into its
  // owner's library".
  const other = text.match(
    /^(put) (?:it|~) on the bottom of its owner's library$|^(shuffle) (?:it|~) into its owner's library$/,
  );
  // "Shuffle it into its owner's library, then scry 2" (Cavalier of Gales).
  const scry = text.match(/^(shuffle (?:it|~) into its owner's library), then scry (\w+)$/);
  if (scry !== null) {
    const count = parseAmount(scry[2] as string);
    const first = parseDepartedSourceToLibraryBlock(scry[1] as string, heads);
    return count === null || first === null ? null : [...first, { op: 'scry', count }];
  }
  if (m === null && other === null) return null;
  const sourceLeaves = heads.every(
    (head) =>
      (head.when === 'dies' || head.when === 'leavesBattlefield') &&
      'subject' in head &&
      head.subject.kind === 'self',
  );
  // "When ~ is put into a graveyard from anywhere, shuffle it into …" (Worldspine Wurm): the card
  // in the graveyard it triggered from.
  if (
    other?.[2] === 'shuffle' &&
    heads.every(
      (head) => head.when === 'putIntoGraveyardFromAnywhere' && head.subject.kind === 'self',
    )
  )
    return [{ op: 'shuffleSourceFromGraveyardIntoLibrary' }];
  if (!sourceLeaves) return null;
  if (m === null)
    return [
      {
        op: 'putDepartedSourceIntoLibrary',
        fromTop: 1,
        to: other?.[1] === 'put' ? 'bottom' : 'shuffle',
      },
    ];
  return [
    { op: 'putDepartedSourceIntoLibrary', fromTop: ORDINALS_FROM_TOP[m[1] as string] as number },
  ];
}

export function parseBlinkChosenBlock(
  body: string,
  allocCount: CountSlotAllocator,
): Effect[] | null {
  const match = body.match(
    /^exile up to one target (.+?) you control, then return (?:it|that card) to the battlefield under its owner's control\.?$/,
  );
  if (match === null) return null;
  const clause = parseTargetClause(`${match[1] as string} you control`);
  if (clause === null) return null;
  const targetSlot = allocCount(clause.kind, { min: 0, max: 1 }, clause.controller, clause.filter);
  return [{ op: 'blinkEachChosen', targetSlot, returnUnder: 'owner' }];
}

/** Animate Dead's enters trigger, as one line (CR 603.4 intervening if, then the swap). */
export const REANIMATE_ATTACH_TRIGGER =
  'when this aura enters, if it\'s on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with this aura." return enchanted creature card to the battlefield under your control and attach this aura to it. when this aura leaves the battlefield, that creature\'s controller sacrifices it';

/**
 * Parse one sentence into effect primitives (ADR 0004). Returns null when unrecognized.
 * Targeted primitives allocate a slot via `alloc` and reference it by index. Sentences are
 * matched lowercased with `~` substituted for the card's name.
 *
 * `opts.triggerObject` enables the bare "it", which is only meaningful inside a trigger whose
 * subject is some object other than the source. Off by default so a spell's mid-sentence "it"
 * — a back-reference to something this grammar has not tracked — can never be misread as the
 * trigger referent.
 */
/**
 * The group the previous sentence put counters on ("Put a +1/+1 counter on each creature you
 * control. Untap those creatures."), when a later "those creatures" / "they" can only name it.
 * The counters themselves never change who is in the group, so the selector is read again; one
 * that reads counters is refused, since the counters just placed could change its members.
 */
export function lastMassCounterSelector(effects: readonly Effect[]): Selector | undefined {
  const last = effects[effects.length - 1];
  if (last === undefined || last.op !== 'putCountersEach') return undefined;
  if (last.selector.kind === 'self') return undefined;
  if (/counter/i.test(JSON.stringify(last.selector))) return undefined;
  return last.selector;
}

/** `lastMassCounterSelector` as an options fragment. */
export function lastMassOpt(
  effects: readonly Effect[],
): { lastMassSelector?: Selector } & EarlierEffects {
  const selector = lastMassCounterSelector(effects);
  return {
    ...(selector === undefined ? {} : { lastMassSelector: selector }),
    ...earlierEffects(effects),
  };
}

function parseEffectSentenceUntraced(
  sentence: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: {
    /** The previous sentence's counter group (`lastMassCounterSelector`). */
    lastMassSelector?: Selector;
    /** What the previous sentence destroyed, exiled or moved (`earlierEffects`). */
    lastRemoval?: { how: 'destroyed' | 'exiled'; chosen: boolean; cards?: true };
    lastCardTarget?: number;
    triggerObject?: boolean;
    /** Every head's subject is the source itself ("Whenever ~ attacks"): a bare "it" is the source. */
    selfSubject?: boolean;
    /** Every head's event names a player, whom "that player" and "they" refer to. */
    eventPlayer?: boolean;
    /** A surrounding "where X is …" defines X for this sentence (`parseAmountForm`). */
    xBound?: boolean;
    /** The sentence opens with "It" right after one that created a token: "it" is that token. */
    afterToken?: boolean;
    /** Exactly one earlier sentence of this ability created tokens, which "it"/"them" may name. */
    afterCreateToken?: boolean;
    /** The previous sentence's one permanent target, which "its controller" names. */
    lastTarget?: number;
    /** `lastTarget` is still the same object on the battlefield ("It gains haste" may name it). */
    lastTargetHere?: boolean;
    /** The previous sentence's one player target, which "that player" and "they" name. */
    lastPlayerTarget?: number;
    /** The previous sentence's one spell target, whose controller "its controller" may name. */
    lastSpellTarget?: number;
    /** Every head is this object leaving the battlefield: its last-known facts are the event's. */
    departedSelf?: boolean;
    departedTriggerObject?: boolean;
    /** Every head is this object going from the battlefield to a graveyard. */
    departedToGraveyard?: boolean;
    /** Every head is the creature this Aura or Equipment is attached to dying. */
    attachedDies?: boolean;
    /** Every head is one other permanent dying ("Whenever a creature you control dies"). */
    diedTriggerObject?: boolean;
    /** The event player is the controller of the permanent that triggered this. */
    subjectController?: boolean;
    /** The ability functions while its source is in the graveyard (CR 113.6k). */
    sourceInGraveyard?: boolean;
    /** Every head is a spell being cast: "it" / "that spell" is the spell (CR 603.2). */
    castSpellTrigger?: boolean;
    /** Every head is a spell or ability targeting something: what "counter that spell or ability" counters. */
    targetedTrigger?: boolean;
    /** Every head is this Aura's enchanted player being attacked; the event player attacks. */
    enchantedPlayerAttacked?: boolean;
    thatMany?: Value;
    allocCount?: CountSlotAllocator;
    /** What the sentinel sentence `REFLEXIVE` stands for ("… When you do, …"). */
    reflexiveThen?: Ability;
    /** This spell or activated ability announces X, so "X target …" has a number (CR 601.2b). */
    announcesX?: true;
    /** Reads an activated ability an object gains in quotes (the activated grammar is above us). */
    quotedActivated?: (text: string) => ActivatedAbility | null;
  } = {},
): Effect[] | null {
  const s = sentence
    .toLowerCase()
    // "Destroy all permanents other than this Equipment" (Worldslayer) is "all other permanents":
    // the ability's own source is the one left out.
    .replace(
      /^destroy all (\w+) other than (?:~|this (?:artifact|creature|enchantment|equipment|permanent))$/,
      'destroy all other $1',
    )
    // "Put target creature card from a graveyard onto the battlefield under your control" (Virtue
    // of Persistence) is the older "return … from a graveyard to the battlefield", which already
    // puts it under the ability's controller.
    .replace(
      /^put target (.+? card) from a graveyard onto the battlefield under your control(?=$| with an? \S+ counter on it$)/,
      'return target $1 from a graveyard to the battlefield',
    );
  // "You may cast spells this turn as though they had flash" (Borne Upon a Wind, Emergence Zone):
  // a timing permission for the controller until the turn ends (CR 601.3b, 514.2).
  if (s === 'you may cast spells this turn as though they had flash')
    return [{ op: 'castAsThoughFlashThisTurn' }];
  const flash = parseFlashThisTurn(s, card);
  if (flash !== null) return flash;
  const rules = parseRuleThisTurn(s, card);
  if (rules !== null) return rules;
  // "transform this creature" is the modern templating; "transform ~" the older printing that
  // `substituteSelfName` produces. Both name the ability's own source (CR 701.28a).
  if (
    /^transform (?:it|~|this (?:artifact|creature|enchantment|equipment|land|permanent|planeswalker))$/.test(
      s,
    )
  ) {
    return [{ op: 'transformSelf' }];
  }
  if (s === 'each creature deals damage to itself equal to its power')
    return [{ op: 'eachCreatureDamagesItself' }];
  // "Put a +1/+1 counter on target creature you control, then double the number of +1/+1
  // counters on that creature." (Invigorating Surge, Growth Curve): the second half acts on the
  // first half's target, counting the counter it just got.
  {
    const m = s.match(
      /^(put .+ counters? on target .+?), then double the number of (\S+) counters on (?:that creature|it)$/,
    );
    if (m !== null) {
      const put = parseEffectSentence(m[1] as string, alloc, card, opts);
      const only = put?.length === 1 ? put[0] : undefined;
      if (only?.op === 'putCounters' && only.counter === m[2])
        return [only, { op: 'doubleCountersTarget', target: only.target, counter: only.counter }];
    }
  }
  // "Draw a card if you control the creature with the greatest toughness or tied for the
  // greatest toughness" (Abzan Beastmaster): a trailing "if" is checked as the ability resolves,
  // not when it triggers (CR 603.4 covers only an "if" right after the trigger condition).
  {
    const trailing = s.match(/^(.+?) if (you control (?:a|an|the) [a-z]+ with the greatest .+)$/);
    if (trailing !== null) {
      const condition = parseConditionClause(trailing[2] as string, card);
      const then =
        condition === null ? null : parseEffectSentence(trailing[1] as string, alloc, card, opts);
      if (condition !== null && then !== null)
        return [{ op: 'conditionalEffect', condition, then, else: [] }];
    }
  }
  // "Then if it has no ice counters on it, transform it." (Thing in the Ice) — a check made on
  // RESOLUTION, after the earlier sentences of the same ability have already run. Not CR 603.4's
  // intervening-if, which is checked when the ability would trigger; this one has to see the
  // counter the sentence before it just removed, which is why it is an effect and not a
  // `trigger.condition`.
  {
    const trailing = s.match(/^then (?:if|when) (.+?), (.+)$/);
    if (trailing !== null) {
      const condition = parseConditionClause(trailing[1] as string, card);
      const then =
        condition === null ? null : parseEffectSentence(trailing[2] as string, alloc, card, opts);
      if (condition !== null && then !== null) {
        return [{ op: 'conditionalEffect', condition, then, else: [] }];
      }
    }
  }
  // "Each opponent sacrifices a creature or planeswalker with the greatest mana value among
  // creatures and planeswalkers they control" (Flare of Malice). Ties are the sacrificer's choice.
  {
    const greatest = s.match(
      /^each opponent sacrifices a (creature|creature or planeswalker) with the greatest (power|mana value) among (creatures|creatures and planeswalkers) they control$/,
    );
    if (greatest !== null && (greatest[1] === 'creature') === (greatest[3] === 'creatures')) {
      return [
        {
          op: 'sacrificeGreatestEachOpponent',
          selector: greatest[1] === 'creature' ? 'creature' : 'creatureOrPlaneswalker',
          metric: greatest[2] === 'power' ? 'power' : 'manaValue',
          action: 'sacrifice',
        },
      ];
    }
  }
  // "each other player" (Rampage of the Valkyries) is every opponent when the ability names no
  // other player.
  if (
    /^each other player\b/.test(s) &&
    opts.eventPlayer !== true &&
    opts.lastPlayerTarget === undefined
  )
    return parseEffectSentence(s.replace('each other player', 'each opponent'), alloc, card, opts);
  // "Target player sacrifices a creature of their choice" (Diabolic Edict), "…target opponent…",
  // and "that player sacrifices a creature of their choice" naming the trigger's event player
  // (Demon of Loathing) or the previous sentence's player target.
  {
    const edict = s.match(
      /^(target player|target opponent|that player) sacrifices a creature(?: of their choice)?$/,
    );
    if (edict !== null) {
      if (edict[1] === 'that player') {
        const ref =
          opts.lastPlayerTarget ?? (opts.eventPlayer === true ? ('eventPlayer' as const) : null);
        return ref === null ? null : [{ op: 'sacrificeTargetPlayerCreature', target: ref }];
      }
      const target =
        edict[1] === 'target opponent' ? alloc('player', undefined, 'opponent') : alloc('player');
      return [{ op: 'sacrificeTargetPlayerCreature', target }];
    }
  }
  // "that player sacrifices a creature of their choice and loses 10 life" (Ob Nixilis, Unshackled).
  {
    const both = s.match(/^(that player sacrifices .+? of their choice) and (loses \w+ life)$/);
    if (both !== null) {
      const first = parseEffectSentence(both[1] as string, alloc, card, opts);
      const second = parseEffectSentence(`that player ${both[2] as string}`, alloc, card, opts);
      return first === null || second === null ? null : [...first, ...second];
    }
  }
  // "that player sacrifices an artifact, creature, or land of their choice" (Braids, Cabal
  // Minion) / "… a non-Elf creature of their choice" (Ruthless Winnower): the trigger's event
  // player chooses one matching permanent they control.
  {
    const m = s.match(/^that player sacrifices an? (.+?) of their choice$/);
    if (m !== null && m[1] !== 'creature' && opts.eventPlayer === true && !opts.lastPlayerTarget) {
      const types = (m[1] as string).split(/, or |, | or /);
      const typeList =
        types.length > 1 &&
        types.every((word) =>
          /^(artifact|creature|enchantment|land|planeswalker|battle)$/.test(word),
        )
          ? anyOf(
              ...types.map((word) =>
                ofType(((word[0] as string).toUpperCase() + word.slice(1)) as 'Creature'),
              ),
            )
          : null;
      const filter = typeList ?? parseMassSubject(m[1] as string, card);
      if (filter !== null)
        return [{ op: 'sacrificeTargetPlayerCreature', target: 'eventPlayer', filter }];
    }
  }
  {
    const sacrifice = s.match(/^each opponent sacrifices an? (.+?)(?: of their choice)?$/);
    // "each opponent sacrifices a nonland permanent of their choice" (Shard of the Void Dragon).
    if (sacrifice !== null && sacrifice[1] === 'nonland permanent') {
      return [{ op: 'sacrificeOneEachOpponent', filter: 'nonland' }];
    }
    if (sacrifice !== null) {
      const filter = parseEdictFilter(sacrifice[1] as string, card);
      if (filter !== null) return [{ op: 'sacrificeOneEachOpponent', filter }];
    }
  }
  // "Exile target creature you control, then return it to the battlefield under its owner's
  // control." (Ephemerate) / "… return that card … under your control" (Cloudshift). The returned
  // card is a new object (CR 400.7).
  {
    const blink = s.match(
      /^exile (another )?target (.+?), then return (?:it|that card) to the battlefield under (its owner's|your) control(?: with an? ([+-]\d+\/[+-]\d+) counter on it)?$/,
    );
    const clause =
      blink === null ? null : parseTargetClause(`${blink[1] ?? ''}${blink[2] as string}`);
    if (blink !== null && clause !== null && clause.kind !== 'player') {
      const slot = alloc(clause.kind, clause.filter, clause.controller);
      if (typeof slot === 'number')
        return [
          {
            op: 'blinkTarget',
            target: slot,
            returnUnder: blink[3] === 'your' ? 'you' : 'owner',
            ...(blink[4] !== undefined ? { withCounter: blink[4] } : {}),
          },
        ];
    }
  }
  if (s === 'exile all graveyards') return [{ op: 'exileAllGraveyards' }];
  // "Exile target nonland permanent an opponent controls until this enchantment leaves the
  // battlefield" (Conclave Tribunal): it returns when the source leaves (CR 610.3).
  {
    const until = s.match(
      /^exile (another )?target (.+) until (?:~|this (?:enchantment|artifact|creature|permanent|aura)) leaves the battlefield$/,
    );
    // "Exile another target creature" (Angel of Condemnation): any but the source.
    const clause =
      until === null
        ? null
        : parseTargetClause(`${until[1] === undefined ? '' : 'another '}${until[2] as string}`);
    if (clause !== null) {
      const slot = alloc(clause.kind, clause.filter, clause.controller);
      if (typeof slot === 'number') return [{ op: 'exileUntilSourceLeaves', targetSlot: slot }];
    }
  }
  // "You may cast an artifact spell from your hand or graveyard by paying life equal to its mana
  // value rather than paying its mana cost" (Anrakyr the Traveller). Inside a trigger the "you
  // may" has already become the trigger's optional flag; the effect also offers to cast nothing.
  {
    const forLife = s.match(
      /^(?:you may )?cast an? (.+?) spell from your (hand|graveyard|hand or graveyard) by paying life equal to its mana value rather than paying its mana cost$/,
    );
    const selector = forLife === null ? null : parseSubject(forLife[1] as string, card);
    if (forLife !== null && selector !== null) {
      const zones: ('hand' | 'graveyard')[] =
        forLife[2] === 'hand'
          ? ['hand']
          : forLife[2] === 'graveyard'
            ? ['graveyard']
            : ['hand', 'graveyard'];
      return [{ op: 'castForLifeFromZones', selector, zones }];
    }
  }
  // "Each player chooses an artifact, a creature, an enchantment, and a planeswalker from among
  // the nonland permanents they control, then sacrifices the rest" (Cataclysmic Gearhulk), "that
  // player chooses up to two creatures they control, then sacrifices the rest" (Archfiend of
  // Depravity), "each player chooses six lands they control, …" (Planetary Annihilation).
  {
    const keep = parseKeepSacrificeRest(s);
    if (keep !== null) return [keep];
  }
  // "Each player searches their library for a basic land card, puts it onto the battlefield, then
  // shuffles" (Field of Ruin), "Target player searches …, puts it onto the battlefield tapped,
  // then shuffles" (Fertilid).
  {
    const searches = s.match(
      /^(each player|target player) searches their library for (an? .+? card), puts it (onto the battlefield( tapped)?|into their hand), then shuffles$/,
    );
    const filter = searches === null ? null : parseSearchFilter(searches[2] as string, card);
    if (searches !== null && filter !== null)
      return [
        {
          op: 'playersSearchLibrary',
          players: searches[1] === 'each player' ? 'each' : alloc('player'),
          filter,
          destination: (searches[3] as string).startsWith('onto')
            ? { zone: 'battlefield', ...(searches[4] !== undefined ? { tapped: true } : {}) }
            : { zone: 'hand' },
        },
      ];
  }
  // "Target player searches their library for a card, then shuffles and puts that card on top"
  // (Varragoth, Bloodsky Sire).
  if (
    s === 'target player searches their library for a card, then shuffles and puts that card on top'
  )
    return [
      {
        op: 'playersSearchLibrary',
        players: alloc('player'),
        filter: { kind: 'allOf', of: [] },
        destination: { zone: 'libraryTop' },
      },
    ];
  // "Each player sacrifices thirteen creatures of their choice" (Blasphemous Edict).
  {
    const many = s.match(/^each player sacrifices (\w+) creatures(?: of their choice)?$/);
    const count = many === null ? null : parseAmount(many[1] as string);
    if (count !== null && count > 1)
      return [{ op: 'sacrificeEachPlayer', count, filter: 'creature' }];
  }
  // Ghost Ark: "each artifact creature card in your graveyard gains unearth {3} until end of
  // turn". The grant ends at cleanup or when that card leaves the graveyard (CR 400.7).
  {
    const unearth = s.match(
      /^each artifact creature card in your graveyard gains unearth ((?:\{[^}]+\})+) until end of turn$/,
    );
    if (unearth !== null) {
      const cost = parseManaCost((unearth[1] as string).toUpperCase() as never);
      if (cost.cost !== null) {
        return [{ op: 'grantUnearthToArtifactCreaturesInGraveyard', cost: cost.cost }];
      }
    }
  }
  if (
    /^return (?:~|this (?:creature|artifact|enchantment|permanent)) to its owner's hand$/.test(s)
  ) {
    // On an instant or sorcery it is the resolving spell (Research the Deep), not a permanent.
    return /\b(?:Instant|Sorcery)\b/.test(card.typeLine)
      ? [{ op: 'resolvingSpellToHand' }]
      : [{ op: 'returnToHand', target: 'source' }];
  }
  // Sensei's Divining Top's second ability. "its owner's library", not "your library" — the
  // distinction matters for a Top someone else has taken control of.
  if (
    /^put (?:~|this (?:creature|artifact|enchantment|permanent|land)) on top of its owner's library$/.test(
      s,
    )
  ) {
    return [{ op: 'selfToLibraryTop' }];
  }
  // "After this phase, there is an additional combat phase" (Aurelia, Genji Glove): from an
  // attack trigger it follows the current combat phase (CR 500.8).
  // Sphinx of the Second Sun; Paradox Haze's player is always the one whose upkeep it is.
  if (s === 'there is an additional beginning phase after this phase')
    return [{ op: 'extraBeginningPhase' }];
  if (/^(?:you get|that player gets) an additional upkeep step after this step$/.test(s))
    return [{ op: 'extraUpkeepStep' }];
  if (s === 'after this phase, there is an additional combat phase')
    return [{ op: 'extraCombatPhase' }];
  if (
    s ===
    'after this main phase, there is an additional combat phase followed by an additional main phase'
  ) {
    return [{ op: 'extraCombatPhase', additionalMain: true }];
  }
  {
    const copy = parseTokenCopyWithExceptions(s, card, (subject) => {
      if (!subject.includes('target ')) return null;
      // "a copy of target creature card in your graveyard" (Feldon of the Third Path).
      const inGraveyard = subject.match(/^target (.+ card) in (your|a) graveyard$/);
      if (inGraveyard !== null) {
        const filter = parseCardFilterPhrase(inGraveyard[1] as string, card);
        return filter === null
          ? null
          : alloc('cardInGraveyard', filter, undefined, inGraveyard[2] === 'a' ? 'any' : undefined);
      }
      const clause = parseTargetClause(subject.replace(/^(another )?target /, '$1'));
      if (clause === null || !TOKEN_COPY_TARGET_KINDS.has(clause.kind)) return null;
      return alloc(clause.kind, clause.filter, clause.controller);
    });
    if (copy !== null) return copy;
  }
  // An explicit two-target clause is not two independent sentences: both targets are announced
  // together, as in Hull Breach's "destroy target artifact and target enchantment" mode.
  {
    // "Destroy up to one target planeswalker and up to one target artifact" (Sword of Sinew and
    // Steel): two variable-count slots, announced together, either of which may be empty.
    const upToPair = s.match(/^destroy up to one target (.+?) and up to one target (.+)$/);
    if (upToPair !== null && opts.allocCount !== undefined) {
      const first = parseTargetClause(upToPair[1] as string);
      const second = parseTargetClause(upToPair[2] as string);
      if (first === null || second === null) return null;
      const firstSlot = opts.allocCount(
        first.kind,
        { min: 0, max: 1 },
        first.controller,
        first.filter,
      );
      const secondSlot = opts.allocCount(
        second.kind,
        { min: 0, max: 1 },
        second.controller,
        second.filter,
      );
      return [
        { op: 'destroyEachChosen', targetSlot: firstSlot },
        { op: 'destroyEachChosen', targetSlot: secondSlot },
      ];
    }
    const pair = s.match(/^destroy target (.+?) and target (.+)$/);
    if (pair !== null) {
      const first = parseTargetClause(pair[1] as string);
      const second = parseTargetClause(pair[2] as string);
      if (first !== null && second !== null) {
        const firstTarget = alloc(first.kind, first.filter, first.controller);
        const secondTarget = alloc(second.kind, second.filter, second.controller);
        return [
          { op: 'destroy', target: firstTarget },
          { op: 'destroy', target: secondTarget },
        ];
      }
    }
  }
  // "You gain 3 life and you may return up to one target creature card from your graveyard to
  // your hand" (Sword of Light and Shadow): the target is chosen as the ability is put on the
  // stack, but whether to return it is still the controller's choice as it resolves (CR 608.2d).
  {
    // "… and you return up to one target …" (Witch of the Moors) leaves no such choice.
    const always = s.match(/^(.+) and you (return up to one target .+)$/);
    if (always !== null) {
      const first = parseEffectSentence(always[1] as string, alloc, card, opts);
      const second =
        first === null ? null : parseEffectSentence(always[2] as string, alloc, card, opts);
      return first === null || second === null ? null : [...first, ...second];
    }
    const m = s.match(/^(.+) and you may (return up to one target .+)$/);
    if (m !== null && opts.allocCount !== undefined) {
      const first = parseEffectSentence(m[1] as string, alloc, card, opts);
      const second = first === null ? null : parseEffectSentence(m[2] as string, alloc, card, opts);
      if (first === null || second === null) return null;
      return [
        ...first,
        {
          op: 'chooseOne',
          options: [
            { effects: second, description: 'Return the chosen card' },
            { effects: [], description: "Don't return it" },
          ],
        },
      ];
    }
  }
  // "<effect> and <effect>" — two independent clauses joined by "and" rather than a comma (a
  // removal spell that also draws a card). This has to run BEFORE the specific handlers, not
  // after: several of them hard-`return null` on a partial match ("destroy target <filter>"
  // rejects the filter "artifact and draw a card"), which would strand the split half of every
  // such sentence.
  //
  // Running first is only safe because both halves are parsed against a throwaway allocator
  // first. The trial run is what bounds it. `alloc` mutates the caller's target list, so a half
  // that allocates a slot and THEN fails would leave a phantom target behind; and a half that
  // acquires a target its own text never announces ("gains trample until end of turn") is
  // reading a "target" that belongs to the other half — "target creature gets +3/+3 and gains
  // trample until end of turn" is ONE effect on ONE target (CR 601.2c), and the whole-sentence
  // handler below is the one that reads it correctly.
  // A trailing "where X is …" defines X for both halves, so it is read around the whole
  // sentence (`parseAmountForm`) rather than split off with the second half alone.
  for (const match of /, where x is /.test(s) ? [] : s.matchAll(/\s+and\s+/g)) {
    const i = match.index ?? -1;
    if (i <= 0) continue;
    const halves = [s.slice(0, i), s.slice(i + match[0].length)] as const;
    let trialSlots = 0;
    const trial: SlotAllocator = () => trialSlots++;
    // The trial must not touch the real count slots either: an "up to one target" half would
    // otherwise leave a phantom slot behind (Sword of Light and Shadow).
    const trialOpts =
      opts.allocCount === undefined ? opts : { ...opts, allocCount: () => trialSlots++ };
    const splittable = halves.every((half) => {
      const before = trialSlots;
      if (parseEffectSentence(half, trial, card, trialOpts) === null) return false;
      return trialSlots === before || half.includes('target');
    });
    if (!splittable) continue;
    // "Tap target creature and put a stun counter on it": "it" is the target, not a self-subject
    // head's source, so only a reader of the whole sentence may take it.
    if (/\btarget\b/.test(halves[0]) && /^put .+ counters? on it$/.test(halves[1])) continue;
    const first = parseEffectSentence(halves[0], alloc, card, opts);
    const second = parseEffectSentence(halves[1], alloc, card, opts);
    if (first !== null && second !== null) return [...first, ...second];
  }
  if (s === "goad all creatures you don't control") return [{ op: 'goadEachOpponent' }];
  // "goad each creature target player controls" (Geode Rager).
  if (/^goad each creature target (?:player|opponent) controls$/.test(s))
    return [
      {
        op: 'goadEach',
        selector: ofType('Creature'),
        controlledBy: alloc('player', undefined, /opponent/.test(s) ? 'opponent' : undefined),
      },
    ];
  // "goad each creature that player controls" (Marisi): the event player's creatures.
  if (s === 'goad each creature that player controls' && opts.eventPlayer === true)
    return [
      {
        op: 'goadEach',
        selector: allOf({ kind: 'controller', who: 'eventPlayer' }, ofType('Creature')),
      },
    ];
  if (s === 'target creature attacks this turn if able') {
    return [{ op: 'forceAttack', target: alloc('creature') }];
  }
  {
    const m = s.match(
      /^put (a|one|two|three|four|five|\d+) cards? from your hand on top of your library(?: in any order)?$/,
    );
    if (m !== null) {
      const count = parseAmount(m[1] as string);
      if (count !== null)
        return [
          {
            op: 'putFromHandOnLibraryTop',
            count: constant(count),
            anyOrder: s.endsWith(' in any order'),
          },
        ];
    }
  }
  if (s === 'discard a card at random') return [{ op: 'discardAtRandom', count: constant(1) }];
  if (s === 'each creature attacks this turn if able') {
    return [{ op: 'forceAttackEach', selector: { kind: 'type', value: 'Creature' } }];
  }
  // "Search your library for a red or white instant card with mana value 4 or less and cast that
  // card without paying its mana cost" (Sunforger): the found card is cast, not moved (CR 608.2g).
  {
    const m = s.match(
      /^search your library for an? ((?:white|blue|black|red|green)(?: or (?:white|blue|black|red|green))*) (instant|sorcery) card with mana value (\d+) or less and cast that card without paying its mana cost$/,
    );
    if (m !== null) {
      const colors = (m[1] as string)
        .split(' or ')
        .map((word) => ofColor(COLOR_WORDS[word] as Color));
      return [
        {
          op: 'searchLibraryCastFree',
          filter: allOf(
            ofType(m[2] === 'instant' ? 'Instant' : 'Sorcery'),
            colors.length === 1 ? (colors[0] as Selector) : anyOf(...colors),
            manaValueAtMost(Number(m[3])),
          ),
        },
      ];
    }
  }
  if (s === 'then shuffle') return [{ op: 'shuffle' }];
  // "Return up to one target Aura or Equipment card from your graveyard to the battlefield
  // attached to that token" (Forum Filibuster's reflexive ability).
  if (
    s ===
      'return up to one target aura or equipment card from your graveyard to the battlefield attached to that token' &&
    opts.allocCount !== undefined
  ) {
    const targetSlot = opts.allocCount(
      'cardInGraveyard',
      { min: 0, max: 1 },
      undefined,
      anyOf(ofSubtype('Aura'), ofSubtype('Equipment')),
    );
    return [{ op: 'returnChosenCardsAttachedTo', targetSlot, to: 'triggerObject' }];
  }
  {
    const m = s.match(
      /^attach (?:this equipment|~) to target creature (you control|an opponent controls)$/,
    );
    if (m !== null)
      return [
        {
          op: 'attachSelfTo',
          target: alloc('creature', undefined, m[1] === 'you control' ? 'you' : 'opponent'),
        },
      ];
  }
  // "Gain control of target creature until end of turn" (Act of Treason and the other threaten
  // effects): a control change ending at cleanup (CR 514.2); without the duration it lasts
  // indefinitely (CR 611.2). Only a permanent can be stolen.
  {
    // "… for as long as you control ~" (Dragonlord Silumgar, Roil Elemental): CR 611.2b.
    const held = s.match(
      /^gain control of (?:target (.+?)|(that creature)) for as long as you control (?:~|this (?:creature|artifact|enchantment|vehicle|permanent))$/,
    );
    if (held !== null) {
      if (held[2] !== undefined)
        // Willbreaker: the creature the trigger watched.
        return opts.triggerObject === true && opts.lastTarget === undefined
          ? [
              {
                op: 'gainControlTarget',
                target: 'triggerObject',
                duration: 'whileYouControlSource',
              },
            ]
          : null;
      const clause = parseTargetClause(held[1] as string);
      if (clause === null || !STEALABLE_TARGET_KINDS.has(clause.kind)) return null;
      return [
        {
          op: 'gainControlTarget',
          target: alloc(clause.kind, clause.filter, clause.controller),
          duration: 'whileYouControlSource',
        },
      ];
    }
    const m = s.match(/^gain control of target (.+?)( until end of turn)?$/);
    if (m !== null) {
      const clause = parseTargetClause(m[1] as string);
      if (clause === null || !STEALABLE_TARGET_KINDS.has(clause.kind)) return null;
      return [
        {
          op: 'gainControlTarget',
          target: alloc(clause.kind, clause.filter, clause.controller),
          duration: m[2] === undefined ? 'permanent' : 'untilEndOfTurn',
        },
      ];
    }
  }
  // "Put a +1/+1 counter on each creature you control. Untap those creatures." (Virtue of
  // Loyalty) / "… They gain vigilance until end of turn." (Now for Wrath, Now for Ruin!).
  if (opts.lastMassSelector !== undefined) {
    const selector = opts.lastMassSelector;
    if (/^untap (?:those creatures|them|those permanents)$/.test(s))
      return [{ op: 'untapEach', selector }];
    const m = s.match(/^(?:they|those creatures) gain (.+) until end of turn$/);
    const keywords = m === null ? null : parseGrantedKeywordList(m[1] as string);
    if (keywords !== null)
      return keywords.map((keyword) => ({
        op: 'grantKeywordEachUntilEot' as const,
        selector,
        keyword,
      }));
  }
  // The previous sentence's one permanent target, named again: "Untap that creature. It gains
  // haste until end of turn." (Act of Treason), "Put two +1/+1 counters on target creature. It
  // gains trample until end of turn." Read before the bare-"it" readings below, because the
  // nearest antecedent is the target the previous sentence just chose.
  // Right after a token was created, "it" is that token (Molten Duplication), read below.
  if (
    opts.lastTarget !== undefined &&
    opts.lastTargetHere === true &&
    !(opts.afterCreateToken === true && /^it |^(?:then )?put .+ on (?:it|them)\b/.test(s))
  ) {
    const target = opts.lastTarget;
    if (/^untap (?:that creature|that permanent|it)$/.test(s))
      return [{ op: 'untapTarget', target }];
    // "Target creature becomes white until end of turn. Tap that creature." (Niveous Wisps)
    if (/^tap (?:that creature|that permanent|it)$/.test(s)) return [{ op: 'tapTarget', target }];
    // "Tap target creature an opponent controls. That creature doesn't untap during its
    // controller's next untap step." (Abominable Treefolk). In a trigger, "that creature" could
    // name the trigger's own object, so only "it" is read there.
    if (
      (opts.triggerObject === true
        ? /^it doesn't untap during its controller's next untap step$/
        : /^(?:it|that creature|that permanent) doesn't untap during its controller's next untap step$/
      ).test(s)
    )
      return [{ op: 'skipNextUntapTarget', target }];
    // "That creature gains haste until end of turn and can't be blocked by Walls this turn" (Kick
    // in the Door). In a trigger, only "it", as above.
    {
      const both = s.match(
        opts.triggerObject === true
          ? /^it gains ([a-z ]+?) until end of turn and can't be blocked(?: by (.+?))? this turn$/
          : /^(?:it|that creature) gains ([a-z ]+?) until end of turn and can't be blocked(?: by (.+?))? this turn$/,
      );
      const by = both?.[2] === undefined ? null : parseSubject(both[2], card);
      if (both !== null && KEYWORD_SET.has(both[1] as string)) {
        if (both[2] !== undefined && by === null) return null;
        return [
          { op: 'grantKeywordUntilEot', target, keyword: both[1] as KeywordAbility },
          by === null
            ? { op: 'cantBeBlockedUntilEot', target }
            : { op: 'cantBeBlockedExceptByThisTurn', target, onlyBy: not(by) },
        ];
      }
    }
    // "Tap target creature. Put twice X stun counters on it." style follow-ups: the counters go on
    // that same object, never on a fresh target.
    {
      // In a trigger, "that creature" could also name the trigger's own object, so only "it"
      // (the nearest antecedent) is read there.
      const put = s.match(
        opts.triggerObject === true
          ? /^put (\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on it$/
          : /^put (\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on (?:it|that creature|that permanent)$/,
      );
      const count = put === null ? null : counterCount(put[1] as string, opts, card);
      if (put !== null && count !== null)
        return [{ op: 'putCounters', target, counter: put[2] as string, count }];
    }
    const m =
      s.match(
        /^(?:it|that creature) gets ([+-]\d+)\/([+-]\d+)(?: and gains (.+))? until end of turn$/,
      ) ??
      s.match(/^(?:it|that creature)()() gains (.+) until end of turn$/) ??
      s.match(/^until end of turn, (?:it|that creature)()() gains (.+)$/);
    if (m !== null) {
      const out: Effect[] = [];
      if (m[1] !== undefined && m[1] !== '')
        out.push({ op: 'pumpUntilEot', target, power: Number(m[1]), toughness: Number(m[2]) });
      if (m[3] !== undefined) {
        // "Untap it. It gains haste and myriad until end of turn." (Firbolg Flutist): myriad is a
        // triggered ability granted to that object.
        const myriad = parseGrantedKeywordList(m[3]) === null ? splitMyriadGrant(m[3]) : null;
        const keywords = myriad?.keywords ?? parseGrantedKeywordList(m[3]);
        if (keywords === null) return null;
        for (const keyword of keywords) out.push({ op: 'grantKeywordUntilEot', target, keyword });
        for (let i = 0; i < (myriad?.myriad ?? 0); i++)
          out.push({ op: 'grantAbilityUntilEot', target, ability: myriadAbility() });
      }
      if (out.length > 0) return out;
    }
  }
  // "Create a 1/1 red Pirate creature token with menace and haste. Exile it at the beginning of
  // the next end step." (Daring Piracy): the tokens this ability created, remembered by object.
  if (
    opts.afterCreateToken === true &&
    /^(?:exile|sacrifice) (?:it|them|that token|those tokens) at the beginning of the next end step$/.test(
      s,
    )
  )
    return [
      s.startsWith('sacrifice ')
        ? { op: 'exileCreatedTokensAtNextEndStep', how: 'sacrifice' }
        : { op: 'exileCreatedTokensAtNextEndStep' },
    ];
  if (opts.afterCreateToken === true) {
    // "Put six +1/+1 counters on it." (Applied Geometry), "… X +1/+1 counters on it, where X is
    // the number of cards in your library" (Body of Research), "… a +1/+1 counter on it for each
    // creature your opponents control" (Match the Odds): the token, not an earlier target.
    const put = s.match(
      /^(?:then )?put (\w+|a number of) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on (?:it|them|each of them|that token|that creature|those tokens)(?:, where x is (.+)| equal to (.+)| for each (.+))?$/,
    );
    if (put !== null) {
      const word = put[1] as string;
      const phrase =
        put[3] ?? put[4] ?? (put[5] === undefined ? undefined : `the number of ${put[5]}`);
      let count: Value | number | null;
      if (phrase === undefined) count = counterCount(word, opts, card);
      else {
        // Each phrasing goes with its own count word; anything else is not this sentence.
        const expected = put[3] !== undefined ? 'x' : put[4] !== undefined ? 'a number of' : 'a';
        count = word === expected ? parseDynamicCountValue(phrase, card, opts) : null;
      }
      return count === null
        ? null
        : [{ op: 'putCountersOnCreatedTokens', counter: put[2] as string, count }];
    }
    const m = s.match(
      /^(?:it gains|they gain|(?:that token|the token created this way) gains|those tokens gain) ([a-z]+)( until end of turn)?$/,
    );
    if (m !== null && KEYWORD_SET.has(m[1] as string))
      return [
        {
          op: 'grantCreatedTokensKeywordUntilEot',
          keyword: m[1] as KeywordAbility,
          ...(m[2] === undefined ? { permanent: true as const } : {}),
        },
      ];
  }
  if (s === 'it gains haste until end of turn') {
    // Right after "create a … token", "it" is the token, which no op here can name. In an ability
    // that didn't trigger on a cast, "it" is something the ability moved, never a spell.
    if (opts.afterToken === true) return null;
    if (opts.triggerObject !== true && opts.castSpellTrigger !== true) return null;
    return opts.triggerObject === true
      ? [{ op: 'grantKeywordUntilEot', target: 'triggerObject', keyword: 'haste' }]
      : [{ op: 'grantHasteToResolvingSpell' }];
  }
  // Kira, Great Glass-Spinner; Jace, Unraveler of Secrets. A trigger on a spell alone could say
  // "that spell"; one on either says "that spell or ability".
  if (
    (s === 'counter that spell' && opts.castSpellTrigger === true) ||
    (s === 'counter that spell or ability' && opts.targetedTrigger === true)
  )
    return [{ op: 'counterTriggeringObject' }];
  if (s === 'that spell gains haste until end of turn') {
    return [{ op: 'grantHasteToResolvingSpell' }];
  }
  if (
    s === 'they gain haste until end of turn' ||
    s === 'those creatures gain haste until end of turn'
  ) {
    return [{ op: 'grantKeywordEachUntilEot', selector: YOURS, keyword: 'haste' }];
  }
  if (
    s === "they can't be regenerated" ||
    s === "it can't be regenerated" ||
    s === "that creature can't be regenerated" ||
    s === 'they cannot be regenerated' ||
    // "Destroy target creature. A creature destroyed this way can't be regenerated." (Damn) —
    // the same no-op rider on the same effect, worded to read naturally after a fresh "destroy"
    // sentence rather than a bare pronoun.
    s === "a creature destroyed this way can't be regenerated"
  ) {
    return [{ op: 'noOp' }];
  }
  // "Exile Their Number Is Legion." on an instant or sorcery: the resolving spell exiles itself.
  if (s === 'exile ~' && /\b(?:Instant|Sorcery)\b/.test(card.typeLine)) {
    return [{ op: 'resolvingSpellExile' }];
  }
  // "You gain life equal to the number of artifacts you control."
  {
    const life = s.match(/^you gain life equal to the number of (.+) you control$/);
    const selector = life === null ? null : parseSubject(life[1] as string, card);
    if (selector !== null) {
      return [{ op: 'gainLife', amount: { kind: 'countPermanents', selector, scope: 'you' } }];
    }
  }
  // "Shuffle Blue Sun's Zenith into its owner's library": the resolving spell itself goes into
  // the library, then it is shuffled. A bare library shuffle would leave the card in the
  // graveyard. On a permanent "~" is not the resolving spell, which this does not read.
  if (s === "shuffle ~ into its owner's library" || s === 'shuffle ~ into your library') {
    return card.types.includes('Instant') || card.types.includes('Sorcery')
      ? [{ op: 'resolvingSpellShuffleIntoLibrary' }]
      : null;
  }

  // "… fights up to one target creature you don't control" (Smell Fear): choosing no second
  // creature is legal, and then nothing fights.
  if (
    s === "target creature you control fights up to one target creature you don't control" &&
    opts.allocCount !== undefined
  ) {
    const first = alloc('creature', undefined, 'you');
    const secondSlot = opts.allocCount('creature', { min: 0, max: 1 }, 'opponent');
    return [{ op: 'fightUpToOne', first, secondSlot }];
  }
  // Gargos, Vicious Watcher: the ability's own source fights.
  if (
    s === "~ fights up to one target creature you don't control" &&
    card.types.includes('Creature') &&
    opts.allocCount !== undefined
  ) {
    const secondSlot = opts.allocCount('creature', { min: 0, max: 1 }, 'opponent');
    return [{ op: 'fightUpToOneChosen', a: 'source', bSlot: secondSlot }];
  }
  if (
    s === "it fights up to one target creature you don't control" &&
    opts.lastTarget !== undefined &&
    opts.allocCount !== undefined
  ) {
    const secondSlot = opts.allocCount('creature', { min: 0, max: 1 }, 'opponent');
    return [{ op: 'fightUpToOne', first: opts.lastTarget, secondSlot }];
  }
  if (s === "target creature you control fights target creature you don't control") {
    return [
      {
        op: 'fight',
        first: alloc('creature', undefined, 'you'),
        second: alloc('creature', undefined, 'opponent'),
      },
    ];
  }
  if (
    s ===
    'target creature you control deals damage equal to its power to target creature an opponent controls'
  ) {
    const damageSource = alloc('creature', undefined, 'you');
    const target = alloc('creature', undefined, 'opponent');
    return [
      {
        op: 'dealDamage',
        target,
        amount: { kind: 'powerOfTarget', target: damageSource },
        source: damageSource,
      },
    ];
  }
  if (s === "it fights target creature you don't control" && opts.triggerObject === true) {
    return [
      { op: 'fight', first: 'triggerObject', second: alloc('creature', undefined, 'opponent') },
    ];
  }
  // "Add {R} for each tapped land your opponents control" (Mana Geyser): a resolving spell's
  // mana, counted as it resolves (CR 608.2h).
  {
    const m = s.match(/^add (\{[wubrgc]\}) for each (.+)$/);
    if (m !== null && !/\btarget\b/.test(m[2] as string)) {
      const symbol = manaSymbols(m[1] as string)[0];
      const amount = parseDynamicCountValue(`the number of ${m[2] as string}`, card);
      if (symbol === undefined || amount === null) return null;
      return [{ op: 'addMana', amount, colors: [symbol] }];
    }
  }
  // "Target creature loses all landwalk abilities until end of turn" (Hammerheim), "… loses first
  // strike or swampwalk …" (Urborg): one of the two, chosen as the ability resolves.
  {
    const m = s.match(
      /^target (creature) loses (?:(all landwalk abilities)|(.+)) until end of turn$/,
    );
    const lost =
      m === null
        ? []
        : m[2] !== undefined
          ? [IMPLEMENTED_KEYWORDS.filter((keyword) => keyword.endsWith('walk'))]
          : (m[3] as string).split(' or ').map((word) => [word as KeywordAbility]);
    if (
      lost.length > 0 &&
      lost.flat().every((word) => (IMPLEMENTED_KEYWORDS as readonly string[]).includes(word))
    ) {
      const target = alloc('creature');
      const lose = (keywords: KeywordAbility[]): Effect => ({
        op: 'loseKeywordsEachUntilEot',
        target,
        keywords,
      });
      return lost.length === 1
        ? [lose(lost[0]!)]
        : [
            {
              op: 'chooseOne',
              options: lost.map((keywords) => ({
                effects: [lose(keywords)],
                description: `It loses ${keywords.join(' and ')}`,
              })),
            },
          ];
    }
  }
  // "Permanents your opponents control lose hexproof and indestructible until end of turn"
  // (Shadowspear): a mass layer-6 removal, the permanents fixed as it resolves (CR 611.2c).
  {
    const m = s.match(/^(.+?) lose ([a-z ]+?)(?: and ([a-z ]+?))? until end of turn$/);
    if (m !== null && !/\btarget\b|^(?:it|~|they)$/.test(m[1] as string)) {
      const keywords = [m[2], m[3]].filter((word): word is string => word !== undefined);
      const selector = parseMassSubject(m[1] as string, card);
      if (
        selector !== null &&
        keywords.every((word) => (IMPLEMENTED_KEYWORDS as readonly string[]).includes(word))
      )
        return [
          {
            op: 'loseKeywordsEachUntilEot',
            selector,
            keywords: keywords as KeywordAbility[],
          },
        ];
    }
  }
  // Phase 4 batch 1: common sentences over existing ops.
  // "you may gain 1 life" reaches here as "gain 1 life" once the optional prefix is stripped.
  {
    const m = s.match(/^gain (\w+) life$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) return [{ op: 'gainLife', amount: constant(n) }];
  }
  // "You win the game" (CR 104.2b).
  if (s === 'you win the game' || s === 'win the game') return [{ op: 'winGame' }];
  // "Investigate" (CR 701.36a): create a Clue token.
  if (s === 'investigate') return [{ op: 'createToken', spec: CLUE, count: constant(1) }];
  // "Each opponent discards a card" / "each player discards two cards": each chooses (CR 701.9).
  {
    const m = s.match(/^each (opponent|player) discards (a card|(\w+) cards)$/);
    const n = m === null ? null : m[3] === undefined ? 1 : parseAmount(m[3] as string);
    if (m !== null && n !== null && n > 0)
      return [
        {
          op: 'discardEachPlayer',
          scope: m[1] === 'opponent' ? 'opponents' : 'all',
          count: constant(n),
        },
      ];
  }
  // "Target player mills half their library, rounded down" (Traumatize).
  {
    const m = s.match(/^(target|that) player mills half their library, rounded (up|down)$/);
    if (m !== null && (m[1] === 'target' || opts?.eventPlayer === true))
      return [
        {
          op: 'millHalfLibraryTargetPlayer',
          target: m[1] === 'target' ? alloc('player') : 'eventPlayer',
          round: m[2] as 'up' | 'down',
        },
      ];
  }
  // "Target player mills three cards" (Hedron Crab, Thought Scour).
  {
    const m = s.match(/^target player mills (a card|(\w+) cards)$/);
    const n = m === null ? null : m[2] === undefined ? 1 : parseAmount(m[2] as string);
    if (m !== null && n !== null && n > 0)
      return [{ op: 'millTargetPlayer', target: alloc('player'), count: n }];
  }
  // Fog: "Prevent all combat damage that would be dealt this turn" (CR 615).
  if (s === 'prevent all combat damage that would be dealt this turn')
    return [{ op: 'preventCombatDamageAll' }];
  // "Sacrifice it unless you return an untapped Plains you control to its owner's hand" (Karoo),
  // "…unless you return a non-Lair land you control…" (the Lairs), "…another creature you
  // control…" (Quickling), "…unless you tap an untapped permanent you control" (Command Bridge).
  {
    const m = s.match(
      /^sacrifice (?:it|~|this (?:land|creature|permanent)) unless you (?:return (an?(?: untapped)?|another) (.+) you control to its owner's hand|tap an untapped (.+) you control)$/,
    );
    if (m !== null) {
      const noun = (m[2] ?? m[3]) as string;
      const kind = unlessNounSelector(noun, card);
      if (kind === null) return null;
      const parts: Selector[] = kind === YOURS ? [YOURS] : [kind, YOURS];
      // "an untapped …" for return, and every tap: a tapped permanent can't be tapped.
      if (m[3] !== undefined || (m[1] as string).endsWith('untapped'))
        parts.push(not({ kind: 'tapped' }));
      if (m[1] === 'another') parts.push(OTHER);
      return [
        {
          op: 'sacrificeSelfUnless',
          action: m[3] !== undefined ? 'tap' : 'returnToHand',
          selector: allOf(...parts),
        },
      ];
    }
  }
  if (s === 'you become the monarch') return [{ op: 'becomeMonarch' }];
  if (s === 'end the turn') return [{ op: 'endTheTurn' }];
  if (s === 'the player whose turn it is may end the turn')
    return [{ op: 'endTheTurn', activePlayerMay: true }];
  // "Slivers you control get +1/+1 until end of turn if you're the monarch. Otherwise, you become
  // the monarch" (Regal Sliver): one check, made as the ability resolves.
  {
    const m = s.match(/^(.+) if you're the monarch; otherwise, (.+)$/);
    const then = m === null ? null : parseEffectSentence(m[1] as string, alloc, card, opts);
    const otherwise = m === null ? null : parseEffectSentence(m[2] as string, alloc, card, opts);
    if (then !== null && otherwise !== null)
      return [
        {
          op: 'conditionalEffect',
          condition: { kind: 'youAreMonarch' },
          then,
          else: otherwise,
        },
      ];
  }
  // "{5}: If this land isn't a creature, it becomes a 2/4 Wizard creature …" (Great Hall of the
  // Biblioplex): checked as the ability resolves.
  {
    const m = s.match(/^if (this land|this artifact) isn't a creature, it (becomes .+)$/);
    const then =
      m === null
        ? null
        : parseEffectSentence(`${m[1] as string} ${m[2] as string}`, alloc, card, opts);
    if (then !== null)
      return [
        {
          op: 'conditionalEffect',
          condition: { kind: 'sourceMatches', selector: not(ofType('Creature')) },
          then,
          else: [],
        },
      ];
  }
  // "That creature's controller may have this artifact deal 1 damage to it" (Requiem Monolith):
  // the choice belongs to whoever controls the targeted creature as the ability resolves.
  {
    const m = s.match(
      /^that creature's controller may have (?:~|this (?:artifact|creature|enchantment)) deal (\d+) damage to it$/,
    );
    const target = opts?.lastTarget;
    if (m !== null && typeof target === 'number')
      return [
        {
          op: 'chooseOne',
          chooser: { controllerOf: target },
          options: [
            {
              description: `Have it deal ${m[1] as string} damage to that creature`,
              effects: [{ op: 'dealDamage', target, amount: constant(Number(m[1])) }],
            },
            { description: "Don't have it deal damage", effects: [] },
          ],
        },
      ];
  }
  // "that creature's controller may draw a card" (Fecundity): their choice as it resolves.
  if (s === "that creature's controller may draw a card" && opts?.triggerObject === true)
    return [
      {
        op: 'drawTarget',
        target: { controllerOf: 'triggerObject' },
        count: constant(1),
        optional: true,
      },
    ];
  // Karoo lands: "return a land you control to its owner's hand", chosen on resolution.
  {
    const m = s.match(/^return an? (.+) you control to its owner's hand$/);
    if (m !== null && !/\btarget\b/.test(m[1] as string)) {
      const kind =
        parseSubject(m[1] as string, card) ?? parseMassSubject(`${m[1] as string}s`, card);
      if (kind !== null) return [{ op: 'returnOneToHand', selector: allOf(kind, YOURS) }];
    }
  }
  // "it deals 1 damage to target opponent" (Abraded Bluffs): with a self head "it" is the source.
  {
    const m = s.match(
      /^(~|it) deals (\w+) damage to target (opponent|player|player or planeswalker)$/,
    );
    const n = m === null ? null : parseAmount(m[2] as string);
    if (m !== null && n !== null && (m[1] === '~' || opts.triggerObject !== true)) {
      const target =
        m[3] === 'opponent'
          ? alloc('player', undefined, 'opponent')
          : alloc(m[3] === 'player' ? 'player' : 'playerOrPlaneswalker');
      return [{ op: 'dealDamage', target, amount: constant(n) }];
    }
  }
  // "Manifest dread" (CR 701.62a, Innocuous Rat).
  if (s === 'manifest a card from your hand') return [{ op: 'manifestFromHand' }];
  if (s === 'manifest dread') return [{ op: 'manifestDread', player: 'you' }];
  // "Take an extra turn after this one" (Plea for Power's time outcome, CR 500.7).
  if (s === 'take an extra turn after this one') return [{ op: 'takeExtraTurn' }];
  // Final Fortune's second sentence: validation requires the extra turn before it.
  if (s === "at the beginning of that turn's end step, you lose the game")
    return [{ op: 'loseAtExtraTurnEndStep' }];
  // Fogs over an area, for this turn (CR 615.1): "Prevent all damage that would be dealt to you
  // and creatures you control this turn [by creatures]" (Safe Passage, Eerie Interference),
  // "... dealt by creatures this turn" (Ethereal Haze), "... to creatures this turn" (Blinding
  // Fog), "... this turn by creatures your opponents control" (Obscuring Haze).
  {
    const m = s.match(
      /^prevent all damage that would be dealt(?: to (you|you and creatures you control|creatures))?( this turn)?(?: by (creatures|creatures your opponents control))?( this turn)?$/,
    );
    // The plain "to you this turn" shield stays with the hand-written cards that claim it.
    if (
      m !== null &&
      (m[2] === undefined) !== (m[4] === undefined) &&
      (m[1] ?? m[3]) !== undefined &&
      !(m[1] === 'you' && m[3] === undefined)
    ) {
      const creature = ofType('Creature');
      return [
        {
          op: 'createDamageShield',
          ...(m[1] === 'you' || m[1] === 'you and creatures you control'
            ? { player: 'you' as const }
            : {}),
          ...(m[1] === 'you and creatures you control'
            ? { recipients: allOf(creature, YOURS) }
            : m[1] === 'creatures'
              ? { recipients: creature }
              : {}),
          ...(m[1] === undefined ? { anyRecipient: true as const } : {}),
          ...(m[3] === 'creatures'
            ? { sourceFilter: creature }
            : m[3] === 'creatures your opponents control'
              ? { sourceFilter: allOf(creature, OPPONENTS) }
              : {}),
        },
      ];
    }
  }
  // "Then discard two cards unless you discard an artifact card" (Thirst for Knowledge).
  {
    const m = s.match(/^(?:then )?discard (\w+) cards unless you discard (?:a|an) (.+ card)$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    const filter = m === null ? null : parseSearchFilter(m[2] as string, card);
    if (n !== null && n > 1 && filter !== null)
      return [{ op: 'discardUnlessDiscard', count: n, filter }];
  }
  // "Each player shuffles their hand and graveyard into their library, then draws seven cards"
  // (Timetwister, Echo of Eons).
  {
    const m = s.match(
      /^(each player|you) shuffles? (?:their|your) hand and graveyard into (?:their|your) library, then draws? (a card|(\w+) cards)$/,
    );
    const n = m === null ? null : m[3] === undefined ? 1 : parseAmount(m[3] as string);
    if (m !== null && n !== null && n > 0)
      return m[1] === 'each player'
        ? [
            { op: 'shuffleHandGraveyardIntoLibrary', players: 'each' },
            { op: 'eachPlayerDraws', scope: 'all', count: constant(n) },
          ]
        : [{ op: 'shuffleHandGraveyardIntoLibrary' }, { op: 'draw', count: constant(n) }];
  }
  // "Target player shuffles their graveyard into their library" (Clear the Mind) and "shuffle your
  // graveyard into your library" (Feldon's Cane).
  if (s === 'target player shuffles their graveyard into their library')
    return [{ op: 'shuffleGraveyardIntoLibrary', player: alloc('player') }];
  if (s === 'shuffle your graveyard into your library')
    return [{ op: 'shuffleGraveyardIntoLibrary' }];
  // "Shuffle all nonland cards from your graveyard into your library" (Elixir), with the sentence
  // that counts them merged in.
  {
    const m = s.match(
      /^shuffle all (.+ )?cards from your graveyard into your library( and gain that much life)?$/,
    );
    const filter = m?.[1] === undefined ? undefined : parseCardFilterPhrase(m[1].trim(), card);
    if (m !== null && filter !== null)
      return [
        {
          op: 'shuffleGraveyardIntoLibrary',
          ...(filter === undefined ? {} : { filter }),
          ...(m[2] === undefined ? {} : { gainLifePerCard: true as const }),
        },
      ];
  }
  // "Shuffle this artifact and your graveyard into their owner's library" (Elixir of Immortality).
  if (
    /^shuffle (?:~|this (?:artifact|creature|enchantment)) and your graveyard into their owner's library$/.test(
      s,
    )
  )
    return [{ op: 'shuffleGraveyardIntoLibrary', withSource: true }];
  if (s === 'target player takes an extra turn after this one')
    return [{ op: 'takeExtraTurn', player: alloc('player') }];
  // "Each player draws a card" (Faerie Mastermind) / "each opponent draws two cards".
  {
    const m = s.match(/^each (player|opponent) draws (a card|(\w+) cards)$/);
    const n = m === null ? null : m[3] === undefined ? 1 : parseAmount(m[3] as string);
    if (m !== null && n !== null && n > 0)
      return [
        {
          op: 'eachPlayerDraws',
          scope: m[1] === 'player' ? 'all' : 'opponents',
          count: constant(n),
        },
      ];
  }
  if (s === "~ fights target creature you don't control") {
    return [{ op: 'fight', first: 'source', second: alloc('creature', undefined, 'opponent') }];
  }
  // "you may move any number of +1/+1 counters from this creature onto other creatures"
  // (Forgotten Ancient): a division chosen on resolution, zero included, so the "may" is part of it.
  {
    const m = s.match(
      /^(?:you may )?move any number of ([+-]\d+\/[+-]\d+) counters from (?:~|this creature) onto other creatures$/,
    );
    if (m !== null)
      return [
        {
          op: 'distributeCountersFromSource',
          counter: m[1] as string,
          selector: allOf(OTHER, ofType('Creature')),
        },
      ];
  }
  // "bolster 2" (CR 701.39a): a choice made on resolution among the least-toughness creatures.
  {
    const m = s.match(/^bolster (\w+)$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null && n > 0) return [{ op: 'bolster', count: n }];
  }
  if (s === 'double the number of each kind of counter on target permanent') {
    return [{ op: 'doubleCountersTarget', target: alloc('permanent') }];
  }
  // CR 122.1: energy and poison are the player counters the engine tracks.
  if (s === 'double the number of each kind of counter you have') {
    return [{ op: 'doublePlayerCounters' }];
  }
  // "double the number of each kind of counter on any number of target permanents you control"
  // (The Thing): a variable-count slot, so only where a trigger can announce one.
  {
    const m = s.match(
      /^double the number of each kind of counter on any number of target (permanents|creatures)( you control)?$/,
    );
    if (m !== null && opts.allocCount !== undefined) {
      const slot = opts.allocCount(
        m[1] === 'permanents' ? 'permanent' : 'creature',
        { min: 0, max: Infinity },
        m[2] === undefined ? undefined : 'you',
      );
      return [{ op: 'doubleCountersEachChosen', targetSlot: slot }];
    }
  }
  if (s === 'double the number of each kind of counter on ~') {
    return [{ op: 'doubleCountersTarget', target: 'source' }];
  }
  // "Double the number of +1/+1 counters on this creature" (Mossborn Hydra), "… on it" from the
  // creature's own trigger (Big Mother Mouser), "… on each creature you control" (Kalonian
  // Hydra): put that many more of that kind (CR 122.1), so counter replacements apply.
  {
    const m = s.match(
      /^double the number of ([+-]\d+\/[+-]\d+|[a-z]+) counters on (~|this (?:creature|permanent|artifact|enchantment)|it|each (.+))$/,
    );
    if (m !== null) {
      const counter = m[1] as string;
      if (m[3] !== undefined) {
        const selector = parseSubject(`each ${m[3]}`, card);
        if (selector === null) return null;
        return [{ op: 'doubleCountersEach', selector, counter }];
      }
      if (m[2] === 'it' && opts.selfSubject !== true) return null;
      if (card.types.includes('Instant') || card.types.includes('Sorcery')) return null;
      return [{ op: 'doubleCountersTarget', target: 'source', counter }];
    }
  }
  if (s === 'target player gets a poison counter') {
    return [{ op: 'giveTargetPoisonCounters', target: alloc('player'), count: 1 }];
  }
  // "that player loses 2 life and you gain 2 life" (Kambal, Consul of Allocation): the player
  // the trigger's event names — the caster of the spell, for a cast trigger.
  {
    const m = s.match(/^that player loses (\w+) life(?: and you gain (\w+) life)?$/);
    if (m) {
      const loss = parseAmount(m[1] as string);
      const gain = m[2] === undefined ? null : parseAmount(m[2]);
      // After "destroy target creature an opponent controls" with no player in the event, "that
      // player" is that creature's controller (Dalek Drone).
      if (
        opts.eventPlayer !== true &&
        opts.lastTarget !== undefined &&
        opts.lastPlayerTarget === undefined &&
        m[2] === undefined
      )
        return parseEffectSentence(
          `Its controller loses ${m[1] as string} life`,
          alloc,
          card,
          opts,
        );
      if (loss !== null && (m[2] === undefined || gain !== null)) {
        return [
          { op: 'loseLifeTarget', target: 'eventPlayer', amount: constant(loss) },
          ...(gain === null ? [] : [{ op: 'gainLife' as const, amount: constant(gain) }]),
        ];
      }
    }
  }
  if (s === 'they get that many poison counters') {
    return [
      {
        op: 'giveTargetPoisonCounters',
        target: 'eventPlayer',
        count: { kind: 'damageDealt' },
      },
    ];
  }
  // "Target player draws two cards." / "Target player draws two cards and loses 2 life." (Sign
  // in Blood) — the target draws, not the caster (contrast the untargeted "you draw N cards and
  // lose N life" sentence above).
  {
    const m = s.match(/^target player draws (\w+) cards?(?: and loses (\w+) life)?$/);
    if (m) {
      const count = parseAmount(m[1] as string);
      if (count === null) return null;
      const target = alloc('player');
      const effects: Effect[] = [{ op: 'drawTarget', target, count: constant(count) }];
      if (m[2] !== undefined) {
        const life = parseAmount(m[2] as string);
        if (life === null) return null;
        effects.push({ op: 'loseLifeTarget', target, amount: constant(life) });
      }
      return effects;
    }
  }
  {
    const m = s.match(
      /^(each opponent|each player|that player|its controller) gets (a|\w+) poison counters?$/,
    );
    const count = m === null ? null : parseAmount(m[2] as string);
    if (m !== null && m[1] === 'that player' && opts.eventPlayer !== true) return null;
    if (m !== null && m[1] === 'its controller') {
      // "Whenever a creature blocks, its controller gets a poison counter" (Noxious Assault).
      if (opts.triggerObject !== true || opts.lastTarget !== undefined || count === null)
        return null;
      return [{ op: 'giveTargetPoisonCounters', target: { controllerOf: 'triggerObject' }, count }];
    }
    if (m !== null && count !== null)
      return [
        {
          op: 'giveTargetPoisonCounters',
          target:
            m[1] === 'each opponent'
              ? 'eachOpponent'
              : m[1] === 'each player'
                ? 'eachPlayer'
                : 'eventPlayer',
          count,
        },
      ];
  }
  // "Discard all the cards in your hand, then draw that many cards [plus one]" (Tolarian Winds).
  {
    const m = s.match(
      /^discard (?:all the cards in )?your hand, then draw that many cards(?: (plus|minus) one)?$/,
    );
    if (m !== null)
      return [
        {
          op: 'discardHand',
          thenDraw: { plus: m[1] === undefined ? 0 : m[1] === 'plus' ? 1 : -1 },
        },
      ];
  }
  // "Incubate 4" (CR 701.53): X is bound by a surrounding "where X is …".
  {
    const m = s.match(/^incubate (x|\d+)$/);
    if (m !== null) {
      if (m[1] === 'x' && opts.xBound !== true) return null;
      return [
        { op: 'incubate', count: m[1] === 'x' ? { kind: 'xValue' } : constant(Number(m[1])) },
      ];
    }
  }
  // "It explores" / "~ explores X times" / "target creature you control explores" (CR 701.44).
  {
    const m = s.match(/^(~|it|target .+?) explores(?: (x) times)?$/);
    if (m !== null) {
      // The X of a creature's own enters trigger is the X it was cast with (CR 107.3m).
      if (m[2] !== undefined && opts.xBound !== true && !announcesX(card)) return null;
      const times = m[2] === undefined ? {} : { times: { kind: 'xValue' as const } };
      if (m[1] === '~') return [{ op: 'explore', target: 'source', ...times }];
      if (m[1] === 'it')
        return opts.selfSubject === true
          ? [{ op: 'explore', target: 'source', ...times }]
          : opts.triggerObject === true
            ? [{ op: 'explore', target: 'triggerObject', ...times }]
            : null;
      const clause = parseTargetClause((m[1] as string).slice('target '.length));
      if (clause === null || clause.kind !== 'creature') return null;
      const target = alloc(clause.kind, clause.filter, clause.controller);
      return [{ op: 'explore', target, ...times }];
    }
  }
  if (s === 'untap two other target legendary creatures') {
    const filter = allOf(OTHER, ofSupertype('Legendary'));
    const first = alloc('creature', filter);
    const second = alloc('creature', filter);
    return [
      { op: 'untapTarget', target: first },
      { op: 'untapTarget', target: second },
    ];
  }
  if (s === 'untap target creature') {
    return [{ op: 'untapTarget', target: alloc('creature') }];
  }
  // Vigean Graftmage: the counter is part of the target's legality, checked again on
  // resolution (CR 608.2b).
  if (s === 'untap target creature with a +1/+1 counter on it') {
    return [{ op: 'untapTarget', target: alloc('creature', hasCounter('+1/+1')) }];
  }
  if (s === 'untap target permanent') {
    return [{ op: 'untapTarget', target: alloc('permanent') }];
  }
  if (s === 'untap another target permanent') {
    return [{ op: 'untapTarget', target: alloc('permanent', OTHER) }];
  }
  if (s === 'untap target artifact') {
    return [{ op: 'untapTarget', target: alloc('artifact') }];
  }
  if (s === 'untap another target artifact') {
    return [{ op: 'untapTarget', target: alloc('artifact', OTHER) }];
  }
  // "…, then untap it" (Westvale Abbey) — the ability's own source, not a target. Reached via
  // `parseEffectSentence`'s ", then " split, so the "it" is whatever the first half acted on,
  // which for every printing of this shape is the source itself.
  if (/^untap (?:it|~|this (?:artifact|creature|enchantment|land|permanent))$/.test(s)) {
    // A bare spell pronoun needs an explicit preceding referent; its source is on the stack.
    if (card.types.includes('Instant') || card.types.includes('Sorcery')) return null;
    if (s === 'untap it' && opts.triggerObject === true)
      return [{ op: 'untapTarget', target: 'triggerObject' }];
    return [{ op: 'untapTarget', target: 'source' }];
  }
  // "Put any number of target creature cards from your graveyard on top of your library"
  // (Gravepurge) / "Shuffle any number of target cards from your graveyard into your library"
  // (Perpetual Timepiece): a 0..any variable-count graveyard slot (CR 115.1d).
  {
    const m =
      s.match(
        /^put any number of target (?:(.+?) )?cards from your graveyard on top of your library$/,
      ) ??
      s.match(
        /^shuffle (?:any number of|up to (?<max>\w+)) target (?:(?<type>.+?) )?cards from your graveyard into your library$/,
      );
    if (m !== null && opts.allocCount !== undefined) {
      // "Shuffle up to five target cards from your graveyard into your library" (Wand of Vertebrae).
      const most = m.groups?.['max'];
      const max = most === undefined ? Infinity : parseAmount(most);
      const typePhrase = m.groups === undefined ? m[1] : m.groups['type'];
      const filter = typePhrase === undefined ? null : parseCardFilterPhrase(typePhrase, card);
      if (max !== null && (typePhrase === undefined || filter !== null)) {
        const targetSlot = opts.allocCount(
          'cardInGraveyard',
          { min: 0, max },
          undefined,
          filter ?? undefined,
        );
        return [
          {
            op: 'graveyardToLibraryEachChosen',
            targetSlot,
            position: s.startsWith('put ') ? 'top' : 'shuffle',
          },
        ];
      }
    }
  }
  if (s === 'put target artifact card from your graveyard on top of your library') {
    return [{ op: 'graveyardToLibraryTop', target: alloc('cardInGraveyard', ofType('Artifact')) }];
  }
  // "Put target card from your graveyard on the bottom of your library" (Mistveil Plains): any
  // card, so the graveyard target carries no filter.
  // "Return any number of artifact creature cards with total mana value 6 or less from your
  // graveyard to the battlefield" (Technomancer): chosen on resolution, not targeted.
  {
    const m = s.match(
      /^return any number of artifact creature cards with total mana value (\d+) or less from your graveyard to the battlefield$/,
    );
    if (m !== null)
      return [{ op: 'returnArtifactCreaturesUpToManaValue', maxManaValue: Number(m[1]) }];
  }
  // "This creature connives" (Body Launderer, CR 701.50).
  if (s === '~ connives') return [{ op: 'connive' }];
  // "~ connives X" / "Target creature you control connives [X]" (Spymaster's Vault, Raffine,
  // Scorpion): CR 701.50e, X draws then X discards, a counter per nonland discard. X is bound by
  // a surrounding "where X is …" (`parseAmountForm`); a bare X with nothing binding it refuses.
  {
    const m = s.match(/^(~|target .+?) connives(?: (x|\d+))?$/);
    if (m !== null) {
      const word = m[2];
      let count: Value | undefined;
      if (word === 'x') {
        if (opts.xBound !== true) return null;
        count = { kind: 'xValue' };
      } else if (word !== undefined) count = { kind: 'const', n: Number(word) };
      const subject = m[1] as string;
      if (subject === '~') return [{ op: 'connive', ...(count ? { count } : {}) }];
      const clause = parseTargetClause(subject.slice('target '.length));
      if (clause === null || clause.kind !== 'creature') return null;
      const target = alloc(clause.kind, clause.filter, clause.controller);
      return [{ op: 'connive', target, ...(count ? { count } : {}) }];
    }
  }
  // "Return another target non-Rogue creature card with equal or lesser power from your
  // graveyard to the battlefield" (Body Launderer): the power bound is the source's, last-known
  // once it has died (CR 608.2h).
  {
    const m = s.match(
      /^return another target (.+?) card with equal or lesser power from your graveyard to the battlefield$/,
    );
    const filter = m === null ? null : parseCardFilterPhrase(m[1] as string, card);
    if (filter !== null) {
      const target = alloc('cardInGraveyard', allOf(OTHER, filter, { kind: 'powerAtMostSource' }));
      return [{ op: 'graveyardToBattlefield', target }];
    }
  }
  if (s === 'put target card from your graveyard on the bottom of your library') {
    return [{ op: 'graveyardToLibraryBottom', target: alloc('cardInGraveyard') }];
  }
  // "Exile target card from a graveyard" (The Ooze): any card in any graveyard, moved through a
  // real zone change so leave-graveyard abilities see it.
  if (s === 'exile target card from a graveyard') {
    return [{ op: 'exileCard', target: alloc('cardInGraveyard', undefined, undefined, 'any') }];
  }
  if (s === "exile target card from an opponent's graveyard") {
    return [
      { op: 'exileCard', target: alloc('cardInGraveyard', undefined, undefined, 'opponent') },
    ];
  }
  // "Exile target player's graveyard" (Angel of Finality, Boggart Trawler): the same op the
  // Bojuka Bog-style overrides compose, any player as the target.
  if (s === "exile target player's graveyard") {
    return [{ op: 'exileTargetPlayerGraveyard', target: alloc('player') }];
  }
  if (s === "exile target opponent's graveyard")
    return [{ op: 'exileTargetPlayerGraveyard', target: alloc('player', undefined, 'opponent') }];
  if (s === 'exile target attacking or blocking creature') {
    return [{ op: 'exile', target: alloc('creature', { kind: 'inCombat' }) }];
  }

  if (s === 'destroy all non-dragon creatures') {
    return [{ op: 'destroyEach', selector: allOf(ofType('Creature'), not(ofSubtype('Dragon'))) }];
  }
  if (s === "return target spell or nonland permanent an opponent controls to its owner's hand") {
    return [
      { op: 'returnToHand', target: alloc('spellOrNonlandPermanent', undefined, 'opponent') },
    ];
  }
  if (s === "return target nonland permanent you don't control to its owner's hand") {
    return [{ op: 'returnToHand', target: alloc('nonlandPermanent', undefined, 'opponent') }];
  }
  // "Return target spell you don't control to its owner's hand" (Hullbreaker Horror). Bouncing a
  // spell off the stack is NOT countering it — the card goes to hand rather than the graveyard,
  // and a "can't be countered" spell is still returned this way. `returnToHand` already handles
  // a stack target; only the phrasing was missing.
  {
    const m = s.match(
      /^return target spell (?:you don't control|an opponent controls) to its owner's hand$/,
    );
    if (m !== null) {
      return [{ op: 'returnToHand', target: alloc('spell', undefined, 'opponent') }];
    }
  }
  {
    // The target noun is read by `parseTargetClause`, not a fixed list: Otawara bounces an
    // "artifact, creature, enchantment, or planeswalker", which is a compound alternation, and
    // the clause parser already composes those (and any "you control" / "an opponent controls"
    // suffix) into a kind plus a filter.
    const m = s.match(
      /^return (?:up to (\w+) )?(other |another )?target (.+?)s?(?: from the battlefield)? to (?:its owner's hand|their owners' hands)$/,
    );
    if (m) {
      // The optional "s" is a plural noun's, but "an opponent controls" ends in one too.
      const noun = m[3] as string;
      const clause = parseTargetClause(noun) ?? parsePluralTargetClause(`${noun}s`);
      if (clause !== null) {
        const kind = clause.kind;
        const filter =
          m[2] !== undefined
            ? clause.filter === undefined
              ? OTHER
              : allOf(OTHER, clause.filter)
            : clause.filter;
        // "up to N" (Marang River Regent) is a variable-count announcement (CR 601.2b/603.3d),
        // not N separate ordinary slots and not one mandatory slot — the count itself used to be
        // silently dropped here, which turned "up to two, never obliges you" into "return
        // exactly one, mandatory."
        if (m[1] !== undefined) {
          const max = parseAmount(m[1] as string);
          if (max === null || opts.allocCount === undefined) return null;
          const slot = opts.allocCount(kind, { min: 0, max }, clause.controller, filter);
          return [{ op: 'returnToHandEachChosen', targetSlot: slot }];
        }
        // `clause.controller` MUST be carried through: dropping it turns "target creature you
        // control" into "target creature", which is a strictly more permissive spell.
        return [{ op: 'returnToHand', target: alloc(kind, filter, clause.controller) }];
      }
    }
  }
  // "Return target commander you own from the battlefield to your hand" (Sanctum of Eternity): a
  // permanent you own can only go to your hand (CR 400.3).
  {
    const m = s.match(/^return target (.+ you own)(?: from the battlefield)? to your hand$/);
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    if (clause !== null && (clause.kind === 'creature' || clause.kind === 'permanent'))
      return [{ op: 'returnToHand', target: alloc(clause.kind, clause.filter, clause.controller) }];
  }
  // "Each player discards their hand, then draws seven cards" (Dragon Mage) and Windfall's
  // "...draws cards equal to the greatest number of cards a player discarded this way."
  {
    const m = s.match(
      /^each player discards their hand, then draws (\w+) cards$|^each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way$/,
    );
    if (m !== null) {
      if (m[1] === undefined)
        return [{ op: 'eachPlayerDiscardHandThenDraw', greatestDiscarded: true }];
      const n = parseAmount(m[1] as string);
      if (n === null) return null;
      return [{ op: 'eachPlayerDiscardHandThenDraw', count: constant(n) }];
    }
    // "Each player discards all the cards in their hand, then draws that many cards minus one"
    // (Dark Deal): each player counts their own discard.
    const own = s.match(
      /^each player discards (?:their hand|all the cards in their hand), then draws that many cards(?: (plus|minus) (\w+))?$/,
    );
    if (own !== null) {
      const n = own[2] === undefined ? 0 : parseAmount(own[2]);
      if (n === null) return null;
      return [
        { op: 'eachPlayerDiscardHandThenDraw', ownDiscard: { plus: own[1] === 'minus' ? -n : n } },
      ];
    }
  }
  if (s === 'put your commander into your hand from the command zone') {
    return [{ op: 'commandZoneToHand' }];
  }
  // Sivitri, Dragon Master's +1: a life tax on attacks on you and your planeswalkers.
  {
    const m = s.match(
      /^until your next turn, creatures can't attack you or planeswalkers you control unless their controller pays (\d+) life for each of those creatures$/,
    );
    if (m !== null) return [{ op: 'attackLifeTaxUntilYourNextTurn', amount: Number(m[1]) }];
  }

  // "When enchanted creature dies, return it to the battlefield under your control" (Changing
  // Loyalty): "it" is the card the trigger's subject became, wherever it was put (CR 400.7).
  if (opts.triggerObject === true && s === 'return it to the battlefield under your control') {
    return [{ op: 'graveyardToBattlefield', target: 'triggerObject' }];
  }
  // "If that enchantment is an Aura, you may attach it to the token" (Ajani's Chosen) and the
  // optional trigger body "attach this Aura to that creature" (Shielded by Faith).
  if (opts.triggerObject === true) {
    if (s === 'if that enchantment is an aura, you may attach it to the token')
      return [
        {
          op: 'attach',
          what: 'triggerObject',
          to: 'createdToken',
          requireAura: true,
          optional: true,
        },
      ];
    if (s === 'attach this aura to that creature')
      return [{ op: 'attach', what: 'source', to: 'triggerObject' }];
  }
  // "When enchanted creature dies, return that card to the battlefield under its owner's control"
  // (Gift of Immortality): only a dies head, so "that card" is in a graveyard, where the op looks.
  if (
    opts.attachedDies === true &&
    s === "return that card to the battlefield under its owner's control"
  ) {
    return [{ op: 'graveyardToBattlefield', target: 'triggerObject', under: 'owner' }];
  }
  // "Return this card [from your graveyard] to the battlefield [attached to that creature] [at the
  // beginning of the next end step]" (Screams from Within, Ghoulish Impetus, Gift of Immortality).
  // "This card" is the card the source became, so the head must be the source leaving or the
  // creature it is attached to dying (which puts an Aura in the graveyard, CR 704.5m).
  {
    const m = s.match(
      /^return this card (from your graveyard )?to the battlefield( attached to that creature| transformed under your control)?( at the beginning of the next end step)?$/,
    );
    if (
      m !== null &&
      (opts.attachedDies === true ||
        (opts.departedSelf === true &&
          m[2] === undefined &&
          // The resolver looks for the card only in a graveyard, so a bare "leaves the
          // battlefield" head (exile, hand, library) must name the graveyard itself.
          (m[1] !== undefined || opts.departedToGraveyard === true)))
    )
      return [
        {
          op: 'returnDepartedSourceToBattlefield',
          ...(m[1] !== undefined ? { fromYourGraveyard: true as const } : {}),
          ...(m[3] !== undefined ? { delay: 'nextEndStep' as const } : {}),
          ...(m[2] === ' attached to that creature' ? { attachTo: 'triggerObject' as const } : {}),
          // "… transformed under your control" (Journey to Eternity).
          ...(m[2]?.startsWith(' transformed') === true ? { transformed: true as const } : {}),
        },
      ];
  }
  // Conqueror's Galleon.
  if (
    opts.selfSubject === true &&
    s ===
      'exile it at end of combat, then return it to the battlefield transformed under your control'
  )
    return [
      {
        op: 'registerDelayedTrigger',
        when: 'endOfCombat',
        expiry: 'onFire',
        target: 'source',
        sameObject: true,
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'blinkTarget',
              target: 'triggerObject',
              returnUnder: 'you',
              transformed: true,
            },
          ],
          description: 'Exile it, then return it to the battlefield transformed',
        },
      },
    ];
  // Endless Whispers: the card the dying creature became, given away at the next end step.
  if (
    opts.departedSelf === true &&
    s ===
      "target opponent puts this card from its owner's graveyard onto the battlefield under their control at the beginning of the next end step"
  )
    return [
      { op: 'giveDepartedSourceAtNextEndStep', target: alloc('player', undefined, 'opponent') },
    ];
  // "... return that card to the battlefield under its owner's control at the beginning of the
  // next end step" (Resurrection Orb). Only the owner's form: Marchesa's "under your control"
  // twin carries a +1/+1-counter subject her reviewed override models.
  if (
    opts.attachedDies === true &&
    s ===
      "return that card to the battlefield under its owner's control at the beginning of the next end step"
  )
    return [{ op: 'returnDiedTriggerObjectAtNextEndStep', returnUnder: 'owner' }];
  // "When enchanted creature dies, return that card to the battlefield under your control"
  // (Minion's Return), "… return it to the battlefield tapped under its owner's control" (Fungal
  // Fortitude), "… with a flying counter on it" (Luminous Broodmoth): the card the dying subject
  // became, right away.
  if (opts.diedTriggerObject === true) {
    const m = s.match(
      /^return (?:it|that card) to the battlefield( tapped)? under (your|its owner's) control(?: with an? (\+1\/\+1|flying|vigilance|reach|trample|lifelink|deathtouch|haste|menace|indestructible|hexproof) counter on it)?$/,
    );
    if (m !== null)
      return [
        {
          op: 'returnDiedTriggerObject',
          returnUnder: m[2] === 'your' ? 'sourceController' : 'owner',
          ...(m[1] !== undefined ? { tapped: true as const } : {}),
          ...(m[3] !== undefined ? { counter: m[3] } : {}),
        },
      ];
  }
  // "that creature gets +1/+1 until end of turn" (exalted, CR 702.83a; "it gets …"): the
  // trigger's subject, a fixed bonus.
  if (opts.triggerObject === true) {
    const m = s.match(/^(?:it|that creature) gets ([+-]\d+)\/([+-]\d+) until end of turn$/);
    if (m !== null)
      return [
        {
          op: 'pumpUntilEot',
          target: 'triggerObject',
          power: Number(m[1]),
          toughness: Number(m[2]),
        },
      ];
  }
  // "Whenever a creature becomes the target of a spell or ability, destroy that creature"
  // (Horobi, Death's Wail): the trigger's subject.
  if (opts.triggerObject === true && /^destroy (?:that (?:creature|land)|it)$/.test(s))
    return [{ op: 'destroy', target: 'triggerObject' }];
  // "Whenever a permanent deals damage to you, return it to its owner's hand" (Dissipation Field).
  if (
    opts.triggerObject === true &&
    opts.departedTriggerObject !== true &&
    /^return (?:that (?:creature|permanent)|it) to its owner's hand$/.test(s)
  )
    return [{ op: 'returnToHand', target: 'triggerObject' }];
  // "it gains double strike until end of turn" — the trigger's subject (Atarka, World Render).
  if (opts.triggerObject === true) {
    const m = s.match(/^it gains ([a-z ]+) until end of turn$/);
    if (m) {
      if (!KEYWORD_SET.has(m[1] as string)) return null;
      return [
        { op: 'grantKeywordUntilEot', target: 'triggerObject', keyword: m[1] as KeywordAbility },
      ];
    }
  }

  // "Whenever this creature attacks, it gains double strike until end of turn" (the ability
  // Flaming Fist grants): with a self subject, "it" is the source itself.
  if (opts.selfSubject === true) {
    // "Whenever this creature becomes the target …, it gets +0/+2 until end of turn" (Nettle
    // Guard): the source itself, as "~ gets" reads it.
    const pump = s.match(/^it gets ([+-](?:\d+|x)\/[+-](?:\d+|x)) until end of turn$/);
    if (pump !== null)
      return parseEffectSentence(`~ gets ${pump[1]} until end of turn`, alloc, card, opts);
    // "When this enchantment becomes the target of a spell or ability, sacrifice it" (Treacherous
    // Blessing): the source itself.
    if (s === 'sacrifice it') return parseEffectSentence('sacrifice ~', alloc, card, opts);
    const m = s.match(/^it gains ([a-z ,]+) until end of turn$/);
    const listed = m === null ? null : parseKeywordLine(m[1] as string);
    if (
      listed !== null &&
      listed.keywords.length > 0 &&
      listed.ward === undefined &&
      listed.protectionFrom === undefined
    )
      return listed.keywords.map((keyword) => ({
        op: 'grantKeywordEachUntilEot' as const,
        selector: SELF,
        keyword,
      }));
  }
  // Aura/Equipment activated effects such as Pemmin's Aura's "{U}: Untap enchanted creature."
  // Their subject is not a target: it is the object currently attached to this source.
  if (s === 'untap enchanted creature' || s === 'untap equipped creature') {
    return [{ op: 'untapTarget', target: 'attachedToSource' }];
  }
  if (s === 'tap enchanted creature' || s === 'tap equipped creature') {
    return [{ op: 'tapTarget', target: 'attachedToSource' }];
  }
  // Redemption Arc's "{1}{W}: Exile enchanted creature." — again the attached object, untargeted.
  if (s === 'exile enchanted creature' || s === 'exile equipped creature') {
    return [{ op: 'exile', target: 'attachedToSource' }];
  }
  if (s === 'tap target creature that player controls') {
    return [{ op: 'tapTarget', target: alloc('creature', undefined, 'eventPlayer') }];
  }
  {
    const m = s.match(/^(enchanted|equipped) creature gains ([a-z ]+) until end of turn$/);
    if (m) {
      if (!KEYWORD_SET.has(m[2] as string)) return null;
      return [
        { op: 'grantKeywordUntilEot', target: 'attachedToSource', keyword: m[2] as KeywordAbility },
      ];
    }
  }
  {
    const m = s.match(
      /^(enchanted|equipped) creature gets ([+-]\d+)\/([+-]\d+) until end of turn$/,
    );
    if (m) {
      return [
        {
          op: 'pumpUntilEot',
          target: 'attachedToSource',
          power: Number(m[2]),
          toughness: Number(m[3]),
        },
      ];
    }
  }
  {
    const m = s.match(
      /^(enchanted|equipped) creature gets ([+-]\d+)\/([+-]\d+) or ([+-]\d+)\/([+-]\d+) until end of turn$/,
    );
    if (m) {
      return [
        {
          op: 'chooseOne',
          options: [
            {
              description: `Enchanted creature gets ${m[2]}/${m[3]} until end of turn`,
              effects: [
                {
                  op: 'pumpUntilEot',
                  target: 'attachedToSource',
                  power: Number(m[2]),
                  toughness: Number(m[3]),
                },
              ],
            },
            {
              description: `Enchanted creature gets ${m[4]}/${m[5]} until end of turn`,
              effects: [
                {
                  op: 'pumpUntilEot',
                  target: 'attachedToSource',
                  power: Number(m[4]),
                  toughness: Number(m[5]),
                },
              ],
            },
          ],
        },
      ];
    }
  }
  // "You get an emblem with \"Whenever you cast a spell, exile target permanent.\"" (Venser, the
  // Sojourner): the quoted ability is parsed as a trigger line, in its printed casing.
  {
    // "Target opponent gets an emblem …" (Ob Nixilis Reignited): "you" is then that player.
    const emblem = s.match(/^(you get|target opponent gets) an emblem with "(.+)"$/);
    if (emblem !== null) {
      const quoted = (emblem[2] as string).replace(/\.$/, '');
      const owner = () =>
        emblem[1] === 'you get' ? {} : { forPlayer: alloc('player', undefined, 'opponent') };
      const at = card.oracleText.toLowerCase().indexOf(quoted);
      const abilities = parseTriggerLine(
        at < 0 ? quoted : card.oracleText.slice(at, at + quoted.length),
        card,
      );
      if (abilities !== null && abilities.length > 0)
        return [{ op: 'createEmblem', name: `${card.name} emblem`, abilities, ...owner() }];
      const ruleStatics = parseZoneGrant(quoted, card);
      const staticEffects = ruleStatics === null ? parseEmblemStatics(quoted, card) : null;
      if (ruleStatics === null && staticEffects === null) {
        const printed = at < 0 ? quoted : card.oracleText.slice(at, at + quoted.length);
        const activated = opts.quotedActivated?.(printed) ?? null;
        return activated !== null && emblemMayHave(activated)
          ? [
              {
                op: 'createEmblem',
                name: `${card.name} emblem`,
                abilities: [],
                activatedAbilities: [activated],
                ...owner(),
              },
            ]
          : null;
      }
      return [
        {
          op: 'createEmblem',
          name: `${card.name} emblem`,
          abilities: [],
          ...(staticEffects === null ? {} : { staticEffects }),
          ...(ruleStatics === null ? {} : { ruleStatics }),
          ...owner(),
        },
      ];
    }
  }
  if (s === "players can't gain life this turn") {
    return [{ op: 'playersCantGainLifeThisTurn' }];
  }
  // 'The "legend rule" doesn't apply to permanents you control this turn.' (Hall of Echoes).
  if (s === 'the "legend rule" doesn\'t apply to permanents you control this turn')
    return [{ op: 'legendRuleOffThisTurn' }];
  if (s === "damage can't be prevented this turn") {
    return [{ op: 'damageCantBePreventedThisTurn' }];
  }
  {
    const m = s.match(/^target (.+) can block any number of creatures this turn$/);
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    if (clause !== null)
      return [
        {
          op: 'setBlocksAnyNumberThisTurn',
          target: alloc(clause.kind, clause.filter, clause.controller),
        },
      ];
  }
  if (s === "creatures can't be blocked this turn") {
    return [{ op: 'creaturesCantBeBlockedThisTurn' }];
  }
  if (s === "creatures you control can't be blocked this turn") {
    return [{ op: 'creaturesCantBeBlockedThisTurn', who: 'you' }];
  }
  // "Two target creatures you control that share a creature type can't be blocked this turn" (Secret
  // Tunnel), "Up to one target creature you control can't be blocked this turn" (Kaito).
  {
    const m = s.match(
      /^(up to )?(\w+) target (creatures? you control)( that share a creature type)? can't be blocked this turn$/,
    );
    const count = m === null ? null : parseAmount(m[2] as string);
    if (m !== null && count !== null && count > 0 && opts.allocCount !== undefined)
      return [
        {
          op: 'cantBeBlockedEachChosen',
          targetSlot: opts.allocCount(
            'creature',
            { min: m[1] === undefined ? count : 0, max: count },
            'you',
            undefined,
            m[4] === undefined ? {} : { shareCreatureType: true },
          ),
        },
      ];
  }
  // "Target creature with power 2 or less gains haste until end of turn and can't be blocked this
  // turn" (Break Through the Line): both for the one target.
  {
    const m = s.match(
      /^target (.+?) gains ([a-z ]+?) until end of turn and can't be blocked this turn$/,
    );
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    if (m !== null && clause?.kind === 'creature' && KEYWORD_SET.has(m[2] as string)) {
      const target = alloc(clause.kind, clause.filter, clause.controller);
      return [
        { op: 'grantKeywordUntilEot', target, keyword: m[2] as KeywordAbility },
        { op: 'cantBeBlockedUntilEot', target },
      ];
    }
  }
  // "~ and up to one other target creature you control can't be blocked this turn" (Lockjaw).
  {
    const m = s.match(/^~ and up to (\w+) other target (.+?) can't be blocked this turn$/);
    const max = m === null ? null : parseAmount(m[1] as string);
    const clause = m === null ? null : parseTargetClause(m[2] as string);
    if (max !== null && max > 0 && clause !== null && opts.allocCount !== undefined) {
      const slot = opts.allocCount(
        clause.kind,
        { min: 0, max },
        clause.controller,
        clause.filter === undefined ? OTHER : allOf(OTHER, clause.filter),
      );
      return [
        { op: 'cantBeBlockedUntilEot', target: 'source' },
        { op: 'cantBeBlockedEachChosen', targetSlot: slot },
      ];
    }
  }
  // "you may have The Fantasticar become an artifact creature until end of turn": a Vehicle,
  // so its printed power and toughness apply (CR 301.7b), as when it is crewed.
  if (
    /^~ becomes? an artifact creature until end of turn$/.test(s) &&
    card.subtypes.includes('Vehicle')
  ) {
    return [{ op: 'becomeArtifactCreature' }];
  }
  // "This creature can't be blocked this turn" from its own ability (Sword Coast Sailor).
  if (/^(?:~|this creature) can't be blocked this turn$/.test(s)) {
    if (card.types.includes('Instant') || card.types.includes('Sorcery')) return null;
    return [{ op: 'cantBeBlockedUntilEot', target: 'source' }];
  }
  if (s === "target spell can't be countered")
    return [{ op: 'spellCantBeCountered', target: alloc('spell') }];
  if (s === "the next spell you cast this turn can't be countered")
    return [{ op: 'nextSpellCantBeCountered' }];
  // "Enchanted creature phases out" (Vanishing), "Equipped creature phases out" (Robe of Stars).
  if (/^(?:enchanted|equipped) (?:creature|permanent) phases out$/.test(s)) {
    if (!card.subtypes.includes('Aura') && !card.subtypes.includes('Equipment')) return null;
    return [{ op: 'phaseOutTarget', target: 'attachedToSource' }];
  }
  // "~ can't be blocked this turn except by creatures with haste" (Gingerbrute).
  {
    const m = s.match(
      /^(~|this creature|target creature) can't be blocked this turn except by (.+)$/,
    );
    const onlyBy = m === null ? null : parseSubject(m[2] as string, card);
    if (m !== null && onlyBy !== null) {
      if (m[1] !== 'target creature' && !card.types.includes('Creature')) return null;
      const target = m[1] === 'target creature' ? alloc('creature') : 'source';
      return [{ op: 'cantBeBlockedExceptByThisTurn', target, onlyBy }];
    }
  }
  if (s === "target creature can't be blocked this turn") {
    return [{ op: 'cantBeBlockedUntilEot', target: alloc('creature') }];
  }
  // "target creature with power 2 or less can't be blocked this turn" (Escape Tunnel).
  {
    const m = s.match(/^(another )?target (.+) can't be blocked this turn$/);
    const clause = m === null ? null : parseTargetClause(`${m[1] ?? ''}${m[2] as string}`);
    if (clause !== null && (clause.kind === 'creature' || clause.kind === 'permanent'))
      return [
        {
          op: 'cantBeBlockedUntilEot',
          target: alloc(clause.kind, clause.filter, clause.controller),
        },
      ];
  }
  // A pump may use the announced X and grant one or more keywords to the same target.
  {
    const m = s.match(
      /^(target creature|~) gets \+x\/\+0 and gains ([a-z]+(?: and [a-z]+)*) until end of turn$/,
    );
    if (m !== null) {
      const parsed = parseKeywordLine(m[2] as string);
      if (parsed === null || parsed.ward !== undefined || parsed.protectionFrom !== undefined) {
        return null;
      }
      const power: Value = { kind: 'xValue' };
      if (m[1] === '~') {
        return [
          { op: 'pumpEachUntilEot', selector: SELF, power, toughness: 0 },
          ...parsed.keywords.map((keyword): Effect => ({
            op: 'grantKeywordEachUntilEot',
            selector: SELF,
            keyword,
          })),
        ];
      }
      const target = alloc('creature');
      return [
        { op: 'pumpUntilEot', target, power, toughness: 0 },
        ...parsed.keywords.map((keyword): Effect => ({
          op: 'grantKeywordUntilEot',
          target,
          keyword,
        })),
      ];
    }
  }
  // A pump may grant a list of implemented keywords to the same target.
  {
    const m = s.match(
      /^(target creature|~) gets ([+-]\d+)\/([+-]\d+) and gains ([a-z]+(?: and [a-z]+)+) until end of turn$/,
    );
    if (m !== null) {
      const parsed = parseKeywordLine(m[4] as string);
      if (parsed === null || parsed.ward !== undefined || parsed.protectionFrom !== undefined) {
        return null;
      }
      const power = Number(m[2]);
      const toughness = Number(m[3]);
      if (m[1] === '~') {
        return [
          { op: 'pumpEachUntilEot', selector: SELF, power, toughness },
          ...parsed.keywords.map((keyword): Effect => ({
            op: 'grantKeywordEachUntilEot',
            selector: SELF,
            keyword,
          })),
        ];
      }
      const target = alloc('creature');
      return [
        { op: 'pumpUntilEot', target, power, toughness },
        ...parsed.keywords.map((keyword): Effect => ({
          op: 'grantKeywordUntilEot',
          target,
          keyword,
        })),
      ];
    }
  } // "target creature gets +3/+3 until end of turn"
  // "~ gets +1/+0 until end of turn" (firebreathing)
  // "target Wolf or Werewolf you control gets +2/+2 until end of turn" / "target Elf you control
  // gets +1/+1": a creature-type target noun. Creature types appear only on creatures (and
  // kindred cards, which a pump can't affect as creatures), so the slot is a creature slot
  // narrowed by the subtype.
  {
    const m = s.match(
      /^target ((?:\d+\/\d+ creature|(?:legendary|attacking|blocking) creature|[a-z]+ creature|[a-z]+(?:, [a-z]+)*,? or [a-z]+|[a-z]+)(?: you control| you don't control| an opponent controls)?) gets ([+-]\d+)\/([+-]\d+)(?: and gains ([a-z ,]+))? until end of turn$/,
    );
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    const filter = clause?.filter;
    const isTribe = (selector: Selector | undefined): boolean =>
      selector !== undefined &&
      (selector.kind === 'subtype' ||
        (selector.kind === 'anyOf' && selector.of.every((part) => part.kind === 'subtype')));
    const sized = clause?.kind === 'creature' && filter !== undefined;
    if (
      m !== null &&
      clause !== null &&
      (sized || (clause.kind === 'permanent' && isTribe(filter)))
    ) {
      const target = alloc('creature', filter, clause.controller);
      const effects: Effect[] = [
        { op: 'pumpUntilEot', target, power: Number(m[2]), toughness: Number(m[3]) },
      ];
      if (m[4] !== undefined) {
        const keywords = pumpKeywords(m[4]);
        if (keywords === null) return null;
        for (const keyword of keywords)
          effects.push({ op: 'grantKeywordUntilEot', target, keyword });
      }
      return effects;
    }
  }
  // "target creature gets +2/+2 and gains flying until end of turn"
  {
    // Also "another target artifact creature you control gets +2/+2 and gains menace until end
    // of turn" (Imotekh the Stormlord): the same single slot, narrowed by the target clause.
    const m = s.match(
      /^(~|(?:another )?target (?:artifact )?creature(?: you control| you don't control| an opponent controls)?) gets ([+-](?:\d+|x))\/([+-](?:\d+|x))(?: and gains ([a-z ,]+))? until end of turn$/,
    );
    if (m) {
      const subject = m[1] as string;
      // "+X/+X" / "-X/-X" (Grim Hireling, Retribution of the Ancients): an X the clause knows,
      // the announced X or a surrounding "where X is" (`knowsX`); otherwise refused.
      const signed = (term: string): Value | number | null => {
        if (!term.endsWith('x')) return Number(term);
        if (!knowsX(card, opts)) return null;
        return term.startsWith('-')
          ? { kind: 'negate', of: { kind: 'xValue' } }
          : { kind: 'xValue' };
      };
      const power = signed(m[2] as string);
      const toughness = signed(m[3] as string);
      if (power === null || toughness === null) return null;
      if (subject === '~') {
        const effects: Effect[] = [{ op: 'pumpEachUntilEot', selector: SELF, power, toughness }];
        if (m[4] !== undefined) {
          const keywords = pumpKeywords(m[4]);
          if (keywords === null) return null;
          for (const keyword of keywords)
            effects.push({ op: 'grantKeywordEachUntilEot', selector: SELF, keyword });
        }
        return effects;
      } else {
        // ONE "target creature", so ONE target slot (CR 601.2c): the pump and the keyword grant
        // both apply to the creature the spell announced. Allocating a second slot here would
        // let the pump and the grant land on different creatures.
        const narrowing = [
          ...(subject.startsWith('another ') ? [OTHER] : []),
          ...(subject.includes('artifact creature') ? [ofType('Artifact')] : []),
        ];
        const controller =
          subject.endsWith("you don't control") || subject.endsWith('an opponent controls')
            ? ('opponent' as const)
            : subject.endsWith('you control')
              ? ('you' as const)
              : undefined;
        const target = alloc(
          'creature',
          narrowing.length === 0
            ? undefined
            : narrowing.length === 1
              ? narrowing[0]
              : allOf(...narrowing),
          controller,
        );
        const effects: Effect[] = [
          {
            op: 'pumpUntilEot',
            target,
            power,
            toughness,
          },
        ];
        if (m[4] !== undefined) {
          const keywords = pumpKeywords(m[4]);
          if (keywords === null) return null;
          for (const keyword of keywords)
            effects.push({ op: 'grantKeywordUntilEot', target, keyword });
        }
        return effects;
      }
    }
  }
  // "Regenerate target creature" (Yavimaya Hollow), "Regenerate enchanted creature" (CR 701.15).
  {
    const m = s.match(/^regenerate (enchanted creature|target (.+))$/);
    if (m !== null && m[2] === undefined) return [{ op: 'regenerate', target: 'attachedToSource' }];
    const clause = m === null ? null : parseTargetClause(m[2] as string);
    if (clause !== null && (clause.kind === 'creature' || clause.kind === 'permanent'))
      return [{ op: 'regenerate', target: alloc(clause.kind, clause.filter, clause.controller) }];
  }
  // "Attach target Equipment you control to target creature you control" (Brass Squire).
  {
    const m = s.match(/^attach target (.+?) to target (.+)$/);
    const what = m === null ? null : parseTargetClause(m[1] as string);
    const host = m === null ? null : parseTargetClause(m[2] as string);
    if (
      what !== null &&
      host !== null &&
      what.kind === 'permanent' &&
      (host.kind === 'creature' || host.kind === 'permanent')
    ) {
      const first = alloc(what.kind, what.filter, what.controller);
      const second = alloc(host.kind, host.filter, host.controller);
      return [{ op: 'attachTarget', first, second }];
    }
  }
  // "Target creature you control gains protection from the color of your choice until end of
  // turn" (Gods Willing, Shelter): the color is chosen on resolution, the same op Mother of Runes
  // uses.
  // "… from colorless or from the color of your choice" (Giver of Runes), "… from the card type of
  // your choice" (Pippin) and "… from artifacts" (Tower of the Magistrate) are the same grant.
  {
    const m = s.match(
      /^(another )?target (.+?) gains protection from (?:(?:(colorless|artifacts) or from )?the (color|card type) of your choice|(artifacts|creatures|enchantments|colorless|multicolored)) until end of turn$/,
    );
    const clause =
      m === null || (m[3] !== undefined && m[4] !== 'color')
        ? null
        : parseTargetClause(`${m[1] ?? ''}${m[2] as string}`);
    if (
      m !== null &&
      clause !== null &&
      (clause.kind === 'creature' || clause.kind === 'permanent')
    ) {
      const target = alloc(clause.kind, clause.filter, clause.controller);
      if (m[5] !== undefined)
        return [{ op: 'grantProtectionUntilEot', target, qualities: [m[5] as ProtectionQuality] }];
      return [
        {
          op: 'grantChosenColorProtectionUntilEot',
          target,
          ...(m[3] === undefined ? {} : { or: [m[3] as ProtectionQuality] }),
          ...(m[4] === 'color' ? {} : { choose: 'cardType' as const }),
        },
      ];
    }
  }
  // "White creatures you control gain protection from the color of your choice until end of turn":
  // Brave the Elements and Glory, whose "Choose a color." sentence is merged into this one.
  {
    const m = s.match(/^(.+?) gain protection from the color of your choice until end of turn$/);
    const selector = m === null ? null : parseMassSubject(m[1] as string, card);
    if (selector !== null)
      return [{ op: 'grantProtectionEachUntilEot', selector, colors: [], chosenColor: true }];
  }
  // "If it's a creature, put a +1/+1 counter on it" (Angelic Intervention): the target of the
  // sentence before, judged as this one resolves.
  {
    const m =
      opts.lastTarget === undefined || opts.triggerObject === true
        ? null
        : s.match(/^if it's an? (artifact|creature|enchantment|land), (put .+ on it)$/);
    const put = m === null ? null : parseEffectSentence(m[2] as string, alloc, card, opts);
    if (m !== null && put?.length === 1 && put[0]?.op === 'putCounters') {
      const word = m[1] as string;
      return [{ ...put[0], onlyIf: ofType(word[0]!.toUpperCase() + word.slice(1)) }];
    }
  }
  // "target creature gains flying until end of turn"
  {
    const m = s.match(/^target creature gains ([a-z ,]+) until end of turn$/);
    if (m) {
      if (KEYWORD_SET.has(m[1] as string)) {
        return [
          {
            op: 'grantKeywordUntilEot',
            target: alloc('creature'),
            keyword: m[1] as KeywordAbility,
          },
        ];
      }
      // "gains deathtouch and indestructible until end of turn" (Offer Immortality): one grant
      // per keyword, all on the same target.
      const listed = parseKeywordLine(m[1] as string);
      if (
        listed === null ||
        listed.keywords.length < 2 ||
        listed.ward !== undefined ||
        listed.protectionFrom !== undefined
      )
        return null;
      const target = alloc('creature');
      return listed.keywords.map((keyword) => ({ op: 'grantKeywordUntilEot', target, keyword }));
    }
  }
  // "Up to two target creatures each get +2/+2 and gain trample until end of turn" (Quickbeam),
  // "up to one target creature gets -1/-1 until end of turn" (Rat Out), "one or two target
  // creatures each gain haste …": a variable-count slot, the same change for each one chosen.
  {
    const m = s.match(
      /^(up to (\w+)|one or two|any number of) target ([^.]*?)(?: each)? (?:gets? ([+-](?:\d+|x))\/([+-](?:\d+|x)))?(?:(?<=\d|x) and )?(?:gains? ([a-z ,]+))? until end of turn$/,
    );
    const max =
      m === null
        ? null
        : m[2] !== undefined
          ? parseAmount(m[2])
          : m[1] === 'one or two'
            ? 2
            : Infinity;
    if (m !== null && opts.allocCount !== undefined && max !== null && max > 0) {
      const usesX = [m[4], m[5]].some((part) => part?.endsWith('x') === true);
      const keywords = m[6] === undefined ? null : parseKeywordLine(m[6]);
      const phrase = m[3] as string;
      const parsed = parseTargetClause(phrase) ?? parseTargetClause(phrase.replace(/s\b/, ''));
      const readable =
        parsed !== null &&
        parsed.kind === 'creature' &&
        (m[4] !== undefined || m[6] !== undefined) &&
        (!usesX || opts.xBound === true || (card.manaCost ?? '').includes('{X}')) &&
        (m[6] === undefined ||
          (keywords !== null &&
            keywords.keywords.length > 0 &&
            keywords.ward === undefined &&
            keywords.protectionFrom === undefined));
      if (readable) {
        const targetSlot = opts.allocCount(
          parsed.kind,
          { min: m[1] === 'one or two' ? 1 : 0, max },
          parsed.controller,
          parsed.filter,
        );
        const signedAmount = (text: string): Value | number =>
          !text.endsWith('x')
            ? Number(text)
            : text.startsWith('-')
              ? { kind: 'negate', of: { kind: 'xValue' } }
              : { kind: 'xValue' };
        return [
          ...(m[4] === undefined
            ? []
            : [
                {
                  op: 'pumpEachChosenUntilEot' as const,
                  targetSlot,
                  power: signedAmount(m[4]),
                  toughness: signedAmount(m[5] as string),
                },
              ]),
          ...(keywords?.keywords ?? []).map((keyword) => ({
            op: 'grantKeywordEachChosenUntilEot' as const,
            targetSlot,
            keyword,
          })),
        ];
      }
    }
  }
  // "Creatures you control get +3/+3 and gain trample until end of turn" (Overrun). Untargeted:
  // the subject is a selector, evaluated once at resolution (CR 611.2c).
  {
    // "All creatures get -X/-X until end of turn" (Toxic Deluge): X is the announced value.
    const x = s.match(/^(.+?) gets? ([+-])x\/([+-])x until end of turn$/);
    // Only a card that announces X ({X} in its cost, or "pay X life") defines it here; any other
    // X is defined elsewhere ("where X is …") and is not this rule's.
    if (
      x !== null &&
      ((card.manaCost ?? '').includes('{X}') ||
        /additional cost to cast this spell, pay x life/i.test(card.oracleText ?? ''))
    ) {
      const subject = x[1] as string;
      const selector =
        subject === 'all creatures' ? ofType('Creature') : parseSubject(subject, card);
      if (selector === null) return null;
      const signed = (sign: string): Value =>
        sign === '-' ? { kind: 'negate', of: { kind: 'xValue' } } : { kind: 'xValue' };
      return [
        {
          op: 'pumpEachUntilEot',
          selector,
          power: signed(x[2] as string),
          toughness: signed(x[3] as string),
        },
      ];
    }
    // "each other creature you control with base power and toughness 1/1 gets +X/+X until end
    // of turn, where X is the number of +1/+1 counters on ~" (Bess): X is fixed on resolution
    // (CR 608.2h) and the affected set with it (CR 611.2c).
    // "creatures you control gain trample and get +X/+X until end of turn, where X is the number
    // of creatures you control" (Craterhoof Behemoth): the keywords ride on the same set.
    // "Until end of turn, other Elves you control gain vigilance and get +1/+1 for each +1/+1
    // counter on ~" (Haldir): the same counted bonus, worded per counter.
    const perEach = s.match(
      /^(.+?) gain ([a-z ,]+?) and get \+1\/\+1 for each (.+) until end of turn$/,
    );
    const where = (
      perEach === null
        ? s
        : `${perEach[1]} gain ${perEach[2]} and get +x/+x until end of turn, where x is the number of ${(perEach[3] as string).replace(/ counter on /, ' counters on ')}`
    ).match(
      /^(.+?) (?:gains? ([a-z ,]+?) and )?gets? \+x\/\+x(?: and gains? ([a-z ,]+?))? until end of turn, where x is (.+)$/,
    );
    if (where !== null) {
      const selector = parseSubject(where[1] as string, card);
      const count = parseDynamicCountValue(where[4] as string, card);
      if (selector === null || count === null) return null;
      const effects: Effect[] = [
        { op: 'pumpEachUntilEot', selector, power: count, toughness: count },
      ];
      for (const text of [where[2], where[3]]) {
        if (text === undefined) continue;
        const parsed = parseKeywordLine(text);
        if (parsed === null || parsed.ward !== undefined || parsed.protectionFrom !== undefined)
          return null;
        for (const keyword of parsed.keywords)
          effects.push({ op: 'grantKeywordEachUntilEot', selector, keyword });
      }
      return effects;
    }
    // "Whenever enchanted creature attacks, each other creature that's attacking one of your
    // opponents gets +1/+1 until end of turn" (Martial Impetus): "other" is beside the attacking
    // creature, and any creature attacking an opponent of this ability's controller counts.
    {
      const m = s.match(
        /^each other creature that's attacking one of your opponents gets \+(\d+)\/\+(\d+) until end of turn$/,
      );
      if (m !== null && opts.triggerObject === true)
        return [
          {
            op: 'pumpEachUntilEot',
            selector: allOf(ofType('Creature'), { kind: 'attackingOpponent' }),
            power: Number(m[1]),
            toughness: Number(m[2]),
            exceptTriggerObject: true,
          },
        ];
    }
    const m = s.match(MASS_UNTIL_EOT_RE);
    // "Amass Orcs X, then Goblins and Orcs you control gain …": the ", then " split reads it.
    if (m && !(m[1] as string).includes(', then ')) {
      // "All creatures get -4/-4 until end of turn" (Languish): "all" adds nothing to the subject.
      const subject = m[1] as string;
      const selector =
        parseSubject(subject, card) ??
        (subject.startsWith('all ') ? parseSubject(subject.slice('all '.length), card) : null) ??
        parseTwoTribes(subject, card);
      if (selector === null) return null;
      const effects: Effect[] = [];
      if (m[2] !== undefined) {
        effects.push({
          op: 'pumpEachUntilEot',
          selector,
          power: Number(m[2]),
          toughness: Number(m[3]),
        });
      }
      const keywordText = m[4] ?? m[5];
      if (keywordText !== undefined) {
        const parsed = parseKeywordLine(keywordText);
        // Ward is still refused: `UntilEotEffect` has no shape for a granted ward cost, and a
        // grant the engine drops silently would leave the card claiming to be modeled.
        // Protection IS supported here (Akroma's Will) via its own effect op — it carries an
        // argument, so it cannot ride on `keyword`.
        if (parsed === null || parsed.ward !== undefined) return null;
        for (const keyword of parsed.keywords) {
          effects.push({ op: 'grantKeywordEachUntilEot', selector, keyword });
        }
        if (parsed.protectionFrom !== undefined) {
          // The granted-protection effect carries colors only; refuse any other quality.
          const colors = parsed.protectionFrom.filter((q): q is Color => q.length === 1);
          if (colors.length !== parsed.protectionFrom.length) return null;
          effects.push({ op: 'grantProtectionEachUntilEot', selector, colors });
        }
      }
      if (effects.length > 0) return effects;
    }
  }
  // "this creature deals 1 damage to the player or planeswalker it's attacking" (Hellrider) /
  // "it deals damage equal to its power to …" (Mage Slayer): the trigger-head rewrite in
  // `parseTriggerBody` turns that object phrase into ATTACKED_DEFENDER only for a watched-creature
  // attack head, whose trigger object is the attacker.
  {
    const m = s.match(
      new RegExp(
        `^(~|this (?:creature|enchantment|artifact)|it) deals (\\w+ damage|damage equal to its power) to ${ATTACKED_DEFENDER}$`,
      ),
    );
    if (m !== null && opts.triggerObject === true) {
      const byAttacker = m[1] === 'it';
      if (m[2] === 'damage equal to its power') {
        if (!byAttacker) return null;
        return [
          {
            op: 'dealDamageToAttackedDefender',
            amount: { kind: 'powerOfTriggerObject' },
            source: 'triggerObject',
          },
        ];
      }
      // "it deals 1 damage" with no power reading names the attacker as source too.
      const n = parseAmount((m[2] as string).replace(/ damage$/, ''));
      if (n === null) return null;
      return [
        {
          op: 'dealDamageToAttackedDefender',
          amount: { kind: 'const', n },
          ...(byAttacker ? { source: 'triggerObject' as const } : {}),
        },
      ];
    }
  }
  // "~ deals 3 damage to any target" / "… to target creature" / "… to each opponent"
  {
    if (
      opts.triggerObject === true &&
      (s === 'it deals damage equal to its power to any target' ||
        s === 'that creature deals damage equal to its power to any target')
    ) {
      return [
        {
          op: 'dealDamage',
          target: alloc('anyTarget'),
          amount: { kind: 'powerOfTriggerObject' },
          source: 'triggerObject',
        },
      ];
    }
    // "it deals X damage to any target, where X is the number of Dragons you control" (Scourge of
    // Valkas): "it" is the creature that triggered this, the damage source with last known
    // information (CR 608.2h), and X is counted as the ability resolves.
    const itDealsX = s.match(/^it deals x damage to any target, where x is (.+)$/);
    if (itDealsX !== null && opts.triggerObject === true) {
      const count = parseDynamicCountValue(itDealsX[1] as string, card, opts);
      if (count === null) return null;
      return [
        {
          op: 'dealDamage',
          target: alloc('anyTarget'),
          amount: count,
          source: 'triggerObject',
        },
      ];
    }
    {
      const targetHandDamage = s.match(
        /^~ deals damage to target player equal to the number of cards in that player's hand$/,
      );
      if (targetHandDamage !== null) {
        const target = alloc('player');
        return [{ op: 'dealDamage', target, amount: { kind: 'cardsInTargetHand', target } }];
      }
      // "this creature deals damage equal to its power to that player" (Gleeful Arsonist): the
      // event's player — the caster, for a cast trigger.
      // "this creature deals damage equal to that spell's mana value to target opponent" (Keeper of
      // Secrets): the triggering spell's mana value, kept on the trigger as it is cast.
      if (s === "~ deals damage equal to that spell's mana value to target opponent") {
        return [
          {
            op: 'dealDamage',
            target: alloc('player', undefined, 'opponent'),
            amount: { kind: 'spellManaValue' },
          },
        ];
      }
      // "Crystal deals X damage to each opponent, where X is the number of colors that spell is"
      // (Crystal, Inhuman Princess): the triggering spell's colors, kept on the trigger as cast.
      if (
        s === '~ deals x damage to each opponent, where x is the number of colors that spell is'
      ) {
        return [{ op: 'eachOpponentDamage', amount: { kind: 'spellColorCount' } }];
      }
      // "this creature deals 3 damage to that player" (Thunderbreak Regent): the event's player,
      // here the controller of the spell or ability that targeted the Dragon.
      // A head whose event names no player (an artifact going to a graveyard, Sardian Avenger)
      // leaves "that player" without a referent here: refused rather than an unscoped reference.
      // "~ deals 2 damage to that permanent or player" (Ghyrson Starn, Kelermorph): whichever the
      // triggering damage was dealt to.
      const toEither = s.match(/^~ deals (\d+) damage to that permanent or player$/);
      if (toEither !== null) {
        if (opts.eventPlayer !== true) return null;
        const amount = constant(Number(toEither[1]));
        return [{ op: 'dealDamageToDamaged', amount }];
      }
      const toThatPlayer = s.match(/^~ deals (\d+) damage to that player$/);
      if (toThatPlayer !== null && opts.eventPlayer !== true && opts.subjectController !== true)
        return null;
      if (toThatPlayer !== null) {
        return [
          { op: 'dealDamage', target: 'eventPlayer', amount: constant(Number(toThatPlayer[1])) },
        ];
      }
      if (s === '~ deals damage equal to its power to that player') {
        return [{ op: 'dealDamage', target: 'eventPlayer', amount: { kind: 'powerOfSource' } }];
      }
      // "Counter target spell. ~ deals 2 damage to that spell's controller." (Ionize): the
      // countered spell's controller, as last known (CR 608.2h).
      {
        const toSpellController = s.match(/^~ deals (\d+) damage to that spell's controller$/);
        if (toSpellController !== null && opts.lastSpellTarget !== undefined)
          return [
            {
              op: 'dealDamage',
              target: { controllerOf: opts.lastSpellTarget },
              amount: constant(Number(toSpellController[1])),
            },
          ];
      }
      // "Whenever a land enters, ~ deals 2 damage to that land's controller" (Zo-Zu the
      // Punisher): the trigger's own permanent. "Destroy target creature. ~ deals 3 damage to that
      // creature's controller" (Unlicensed Disintegration): the target's controller, as last known.
      {
        const m = s.match(
          /^~ deals (\d+) damage to that (?:creature|land|artifact|enchantment|permanent)'s controller$/,
        );
        const target: EffectRef | null =
          opts.lastTarget !== undefined
            ? { controllerOf: opts.lastTarget }
            : opts.subjectController === true
              ? 'eventPlayer'
              : null;
        if (m !== null && target !== null)
          return [{ op: 'dealDamage', target, amount: constant(Number(m[1])) }];
      }
      if (
        s === "~ deals damage equal to the number of spells you've cast this turn to any target" ||
        (opts.triggerObject !== true &&
          s === "it deals damage equal to the number of spells you've cast this turn to any target")
      ) {
        return [
          { op: 'dealDamage', target: alloc('anyTarget'), amount: { kind: 'spellsCastThisTurn' } },
        ];
      }
    }
    {
      // "This land deals 1 damage to you" (City of Brass) - damage from the source to its OWN
      // controller. `it` is the printed pronoun once the trigger head has already named the source.
      const m = s.match(/^(?:~|it) deals (\w+) damage to you$/);
      if (m !== null) {
        const amount = parseAmount(m[1] as string);
        if (amount === null) return null;
        return [{ op: 'damageController', amount }];
      }
    }
    const m = s.match(/^~ deals (\w+) damage to (any target|target creature|each opponent)$/);
    if (m) {
      const amount = parseAmount(m[1] as string);
      if (amount === null) return null;
      if (m[2] === 'any target') {
        return [{ op: 'dealDamage', target: alloc('anyTarget'), amount: constant(amount) }];
      }
      if (m[2] === 'target creature') {
        return [{ op: 'dealDamage', target: alloc('creature'), amount: constant(amount) }];
      }
      return [{ op: 'eachOpponentDamage', amount }];
    }
  }
  if (s === 'counter target spell') {
    return [{ op: 'counter', target: alloc('spell') }];
  }
  if (s === 'counter target noncreature spell') {
    return [{ op: 'counter', target: alloc('noncreatureSpell') }];
  }
  // A tax counted on resolution: "…unless its controller pays {X}, where X is the greatest power
  // among creatures you control" (Spell Rupture), "…pays {1} for each card in your graveyard"
  // (Countervailing Winds), "…pays {2} plus an additional {1} for each Faerie you control"
  // (Spell Stutter).
  {
    const m = s.match(
      /^counter target (noncreature )?spell unless its controller pays (?:(\{\d+\}) plus an additional \{1\} for each (.+)|\{1\} for each (.+)|\{x\}, where x is (.+))$/,
    );
    if (m !== null) {
      const genericValue =
        m[5] !== undefined
          ? parseDynamicCountValue(m[5] as string, card)
          : parseForEachCount((m[3] ?? m[4]) as string, card);
      const base =
        m[2] === undefined
          ? emptyCost()
          : parseManaCost((m[2] as string).toUpperCase() as never).cost;
      if (genericValue === null || base === null) return null;
      const target = alloc(m[1] === undefined ? 'spell' : 'noncreatureSpell');
      return [{ op: 'counterUnlessControllerPays', target, cost: base, genericValue }];
    }
  }
  // "Counter target spell unless its controller pays {3}" (Mystic Confluence's first mode).
  // `counterUnlessControllerPays` already exists for Stubborn Denial, but only inside that
  // card's whole-block parser; this is the same effect as a plain sentence, so it also reaches
  // a modal bullet.
  {
    const m = s.match(
      /^counter target (noncreature )?spell( or ability)? unless its controller pays (\{[^}]+\})$/,
    );
    if (m !== null) {
      const parsedCost = parseManaCost((m[3] as string).toUpperCase() as never);
      if (parsedCost.cost !== null && (m[1] === undefined || m[2] === undefined)) {
        // "Counter target spell or ability" (Mirrorshell Crab): anything on the stack, which a
        // mana ability never is (CR 605.3a).
        const target = alloc(
          m[2] !== undefined ? 'stackObject' : m[1] === undefined ? 'spell' : 'noncreatureSpell',
        );
        return [{ op: 'counterUnlessControllerPays', target, cost: parsedCost.cost }];
      }
    }
  }
  // "Counter target spell with mana value 4 or greater" (Disdainful Stroke, Annul's kin): a spell
  // target bounded by the mana value of the spell on the stack (CR 202.3).
  {
    const m = s.match(/^counter target spell with mana value (\d+) or (less|greater)$/);
    if (m !== null) {
      const filter = parseSpellFilter(`spell with mana value ${m[1]} or ${m[2]}`, card);
      if (filter === null) return null;
      return [{ op: 'counter', target: alloc('spell', filter) }];
    }
  }
  // "Counter target instant or sorcery spell unless its controller pays {1}" (Flusterstorm),
  // "Counter target creature spell" (Essence Scatter): a spell target narrowed by the spell
  // filter slot, read from the spell as it is on the stack.
  {
    const m = s.match(
      /^counter target (.+?) spell(?: unless its controller pays (?:\{x\}, where x is (this creature's|~'s) power|(\{[^}]+\})))?$/,
    );
    if (
      m !== null &&
      m[1] !== 'noncreature' &&
      !/\b(?:or ability|you control|an opponent controls)\b/.test(m[1] as string)
    ) {
      const filter = parseSpellFilter(`${m[1] as string} spell`, card);
      if (filter === null || filter === ANY_SPELL) return null;
      const target = alloc('spell', filter);
      // "… pays {X}, where X is this creature's power" (Mausoleum Wanderer): counted as the
      // ability resolves, from last-known information once the source is gone (CR 608.2h).
      if (m[2] !== undefined)
        return [
          {
            op: 'counterUnlessControllerPays',
            target,
            cost: emptyCost(),
            genericValue: { kind: 'powerOfSource' },
          },
        ];
      if (m[3] === undefined) return [{ op: 'counter', target }];
      const parsedCost = parseManaCost((m[3] as string).toUpperCase() as never);
      if (parsedCost.cost === null) return null;
      return [{ op: 'counterUnlessControllerPays', target, cost: parsedCost.cost }];
    }
  }
  // "Add {B}{B}{B}." (a ritual spell) / "Add {U}{B}." (the effect half of a signet's activated
  // ability, once its `{1}, {T}` cost has already routed it away from `parseManaAbilityLine` —
  // that function refuses any cost paid in mana, so a rock with a mana activation cost falls
  // through to the ordinary stack-based ability path and needs its production line readable as
  // a ordinary effect too). Fixed symbols only: "Add {U} or {B}" is a player choice, a shape
  // `parseManaProduction`'s `MANA_CHOICE_RE` already owns for true mana abilities and which this
  // sentence-level path does not attempt to duplicate.
  // "Add one mana of any color." (Lotus Cobra) / "Add {R} or {G}." as a RESOLVING effect: a
  // trigger or a spell that adds mana uses the stack (CR 605.1b), so it is an effect, not a mana
  // ability. One mana, one color choice. "two mana of any one color" is all one color and is not
  // read here: `addMana` asks per mana.
  {
    if (s === 'add one mana of any color' || s === 'add one mana of any one color') {
      return [{ op: 'addMana', amount: constant(1), colors: 'any' }];
    }
    const choice = s.match(/^add (\{[wubrgc]\}(?:, \{[wubrgc]\})*,? or \{[wubrgc]\})$/);
    if (choice !== null) {
      const symbols = [...new Set(manaSymbols((choice[1] as string).replace(/,? or /g, '')))];
      if (symbols.length >= 2) return [{ op: 'addMana', amount: constant(1), colors: symbols }];
    }
  }
  // "Your opponents can't cast spells this turn" (Silence).
  if (s === "your opponents can't cast spells this turn")
    return [{ op: 'prohibitSpellsThisTurn', who: 'opponents' }];
  // "At the beginning of each player's first main phase, that player adds {G}{G}" (Eladamri's
  // Vineyard): the mana goes to the trigger's event player, not the ability's controller.
  {
    const m = s.match(/^that player adds ((?:\{[wubrgc]\})+)$/);
    if (m !== null && opts.eventPlayer === true && opts.lastPlayerTarget === undefined) {
      const symbols = [...manaSymbols(m[1] as string)];
      return [
        {
          op: 'addMana',
          amount: constant(symbols.length),
          colors: [],
          fixedSymbols: symbols,
          player: 'eventPlayer',
        },
      ];
    }
  }
  {
    const m = s.match(MANA_ABILITY_RE);
    if (m) {
      const symbols = [...manaSymbols(m[1] as string)];
      return [
        { op: 'addMana', amount: constant(symbols.length), colors: [], fixedSymbols: symbols },
      ];
    }
  }
  // "tap up to one target creature and goad it" (Killian, Decisive Mentor): the same
  // variable-count slot; choosing nothing is legal.
  if (s === 'tap up to one target creature and goad it' && opts.allocCount !== undefined) {
    const targetSlot = opts.allocCount('creature', { min: 0, max: 1 });
    return [{ op: 'tapAndGoadEachChosen', targetSlot }];
  }
  // "Tap up to one target creature" (High-Speed Hoverbike, Plunge into Winter): a variable-count
  // slot; choosing nothing is legal (CR 115.1d).
  {
    const m = s.match(/^tap up to (\w+) target (.+)$/);
    const max = m === null ? null : parseAmount(m[1] as string);
    if (m !== null && max !== null && max > 0 && opts.allocCount !== undefined) {
      const plural = m[2] as string;
      const parsed = parseTargetClause(plural) ?? parseTargetClause(plural.replace(/s\b/, ''));
      if (parsed !== null && parsed.kind !== 'player' && parsed.kind !== 'spell') {
        const targetSlot = opts.allocCount(
          parsed.kind,
          { min: 0, max },
          parsed.controller,
          parsed.filter,
        );
        return [{ op: 'tapEachChosen', targetSlot }];
      }
    }
  }
  // "Untap up to two target lands" / "Gain control of up to two target creatures": the same
  // variable-count slot as tapping. Without a duration the control change lasts (CR 611.2a).
  {
    const m = s.match(/^(untap|gain control of) up to (\w+) target (.+)$/);
    const max = m === null ? null : parseAmount(m[2] as string);
    const clause = m === null ? null : parsePluralTargetClause(m[3] as string);
    if (max !== null && max > 0 && clause !== null && opts.allocCount !== undefined) {
      const steal = m![1] !== 'untap';
      if (STEALABLE_TARGET_KINDS.has(clause.kind)) {
        const targetSlot = opts.allocCount(
          clause.kind,
          { min: 0, max },
          clause.controller,
          clause.filter,
        );
        return [{ op: steal ? 'gainControlEachChosen' : 'untapEachChosen', targetSlot }];
      }
    }
  }
  // "Exile up to two target creatures you control, then return those cards to the battlefield
  // under their owner's control" (Displace, Illusionist's Stratagem): a variable-count blink.
  {
    const m = s.match(
      /^exile (?:up to (\w+)|any number of) target (.+?) you control, then return (?:it|that card|them|those cards) to the battlefield under (?:its|their) owners?'s? control$/,
    );
    if (m !== null && opts.allocCount !== undefined) {
      const max = m[1] === undefined ? Infinity : parseAmount(m[1]);
      const singular = (m[2] as string).replace(/s$/, '');
      const clause = parseTargetClause(`${singular} you control`);
      if (max !== null && max > 0 && clause !== null) {
        const targetSlot = opts.allocCount(
          clause.kind,
          { min: 0, max },
          clause.controller,
          clause.filter,
        );
        return [{ op: 'blinkEachChosen', targetSlot, returnUnder: 'owner' }];
      }
    }
  }
  // "Put a +1/+1 counter on up to one target creature" (Scale the Heights) / "Put a shield
  // counter on each of up to three target creatures" (Protection Magic): a variable-count slot,
  // the same counters on each chosen permanent.
  {
    const m = s.match(
      /^put (a|an|\w+) ([+-]?\d+\/[+-]?\d+|[a-z]+) counters? on (?:each of )?up to (\w+) target (.+)$/,
    );
    if (m !== null && opts.allocCount !== undefined) {
      const count = m[1] === 'a' || m[1] === 'an' ? 1 : parseAmount(m[1] as string);
      const max = parseAmount(m[3] as string);
      const plural = m[4] as string;
      const parsed = parseTargetClause(plural) ?? parseTargetClause(plural.replace(/s\b/, ''));
      if (count !== null && count > 0 && max !== null && max > 0 && parsed !== null) {
        const targetSlot = opts.allocCount(
          parsed.kind,
          { min: 0, max },
          parsed.controller,
          parsed.filter,
        );
        return [{ op: 'putCountersEachChosen', targetSlot, counter: m[2] as string, count }];
      }
    }
  }
  // "~ deals 3 damage to up to one target creature" (Tri-Sentinel): each chosen target is dealt
  // the same fixed damage; choosing none is legal (CR 115.1d).
  {
    const m = s.match(
      /^(?:it|~) deals (?:(twice|\w+ times) )?(\w+) damage to (?:each of )?up to (\w+) (targets|target .+)$/,
    );
    if (m && opts.allocCount !== undefined) {
      const amount = scaledAmount(m[1], m[2] as string, card, opts);
      const max = parseAmount(m[3] as string);
      // "up to X targets" (Crackle with Power): any target (CR 115.4).
      const noun = m[4] === 'targets' ? 'any target' : (m[4] as string).slice('target '.length);
      const parsed =
        noun === 'any target'
          ? { kind: 'anyTarget' as const, controller: undefined, filter: undefined }
          : (parseTargetClause(noun) ?? parseTargetClause(noun.replace(/s\b/, '')));
      if (amount !== null && max !== null && max > 0 && parsed !== null) {
        const targetSlot = opts.allocCount(
          parsed.kind,
          { min: 0, max },
          parsed.controller,
          parsed.filter,
        );
        return [{ op: 'dealDamageEachChosen', targetSlot, amount }];
      }
    }
  }
  // "exile up to one target nonland permanent an opponent controls until this enchantment leaves
  // the battlefield" (Grasp of Fate, CR 610.3): each card returns when the source leaves.
  {
    const m = s.match(
      /^exile up to (\w+) target (.+?) until (?:~|this (?:creature|enchantment|artifact|permanent)) leaves the battlefield$/,
    );
    if (m && opts.allocCount !== undefined) {
      const max = parseAmount(m[1] as string);
      const parsed = parseTargetClause(m[2] as string);
      if (max !== null && max > 0 && parsed !== null) {
        const targetSlot = opts.allocCount(
          parsed.kind,
          { min: 0, max },
          parsed.controller,
          parsed.filter,
        );
        return [{ op: 'exileEachChosenUntilSourceLeaves', targetSlot }];
      }
    }
  }
  // "exile up to one target nonland permanent" (Canoptek Tomb Sentinel) — a variable-count slot:
  // choosing no target is legal, and the ability still resolves (CR 115.1d, 601.2c).
  {
    // "up to one other target creature" (Callidus Assassin): other than the permanent whose trigger
    // this is, unless an earlier target could be what it is other than (Phantom Blade).
    const other =
      opts.lastTarget === undefined && card.types.includes('Creature')
        ? s.match(/^(destroy|exile) (up to \w+) other target (.+)$/)
        : null;
    const m = other ?? s.match(/^(destroy|exile) (up to \w+|any number of) target (.+)$/);
    if (m && opts.allocCount !== undefined) {
      const max =
        m[2] === 'any number of' ? Infinity : parseAmount((m[2] as string).slice('up to '.length));
      // "Any number of target creatureS": the noun is plural past one.
      const noun = m[3] as string;
      const parsed = parsePluralTargetClause(noun);
      if (max !== null && parsed !== null) {
        const targetSlot = opts.allocCount(
          parsed.kind,
          { min: 0, max },
          parsed.controller,
          other === null
            ? parsed.filter
            : parsed.filter === undefined
              ? OTHER
              : allOf(OTHER, parsed.filter),
        );
        return [{ op: m[1] === 'destroy' ? 'destroyEachChosen' : 'exileEachChosen', targetSlot }];
      }
    }
  }
  // "destroy target creature" / "exile target monocolored permanent" / "destroy target artifact you don't control" / …
  {
    const m = s.match(/^(destroy|exile) target (.+)$/);
    if (m) {
      const parsed = parseTargetClause(m[2] as string);
      if (parsed === null) return null;
      const targetSlot = alloc(parsed.kind, parsed.filter, parsed.controller);
      return [{ op: m[1] === 'destroy' ? 'destroy' : 'exile', target: targetSlot }];
    }
  }
  // "destroy all Dragon creatures" / "destroy all non-Dragon creatures" (Crux of Fate's two
  // modes) — the untargeted mass form, by tribe.
  {
    const m = s.match(/^destroy all (non-)?(.+?) creatures$/);
    // Not a creature type ("destroy all nontoken creatures"): leave it to the generic mass form.
    const subtype = m === null ? null : resolveSubtype(m[2] as string, card);
    if (m !== null && subtype !== null) {
      const tribe = ofSubtype(subtype);
      const selector = allOf(ofType('Creature'), m[1] !== undefined ? not(tribe) : tribe);
      return [{ op: 'destroyEach', selector }];
    }
  }
  // "it deals 4 damage to any target and 3 damage to each of up to two other targets"
  // (Drakuseth, Maw of Flames) — a fixed hit plus a variable-count group of "other" targets,
  // each dealt the same fixed amount independently.
  {
    const m = s.match(
      /^(?:it|~) deals (\w+) damage to any target and (\w+) damage to each of up to (\w+) other targets$/,
    );
    if (m) {
      const first = parseAmount(m[1] as string);
      const each = parseAmount(m[2] as string);
      const maxOther = parseAmount(m[3] as string);
      if (first === null || each === null || maxOther === null || opts.allocCount === undefined) {
        return null;
      }
      const fixedSlot = alloc('anyTarget');
      const otherSlot = opts.allocCount('anyTarget', { min: 0, max: maxOther });
      return [
        { op: 'dealDamage', target: fixedSlot, amount: constant(first) },
        { op: 'dealDamageEachChosen', targetSlot: otherSlot, amount: constant(each) },
      ];
    }
  }
  // "it deals X damage divided as you choose among any number of target creatures and/or
  // planeswalkers your opponents control, where X is the number of lands you control" (Ureni,
  // the Song Unending), "it deals 5 damage …" (Dragonlord Atarka).
  {
    const m = s.match(
      /^(?:it|~) deals (?:x|(\d+)) damage divided as you choose among any number of target creatures( and\/or planeswalkers)? your opponents control(, where x is the number of lands you control)?$/,
    );
    if (m && opts.allocCount !== undefined && (m[1] === undefined) === (m[3] !== undefined)) {
      const slot =
        m[2] === undefined
          ? opts.allocCount('creature', { min: 0, max: Infinity }, 'opponent')
          : opts.allocCount(
              'permanent',
              { min: 0, max: Infinity },
              'opponent',
              anyOf(ofType('Creature'), ofType('Planeswalker')),
            );
      return [
        {
          op: 'dealDamageDivided',
          targetSlot: slot,
          total:
            m[1] !== undefined
              ? constant(Number(m[1]))
              : { kind: 'countPermanents', selector: ofType('Land'), scope: 'you' },
        },
      ];
    }
  }
  // "return target Dragon permanent card from your graveyard to the battlefield" (Bladewing) /
  // "…to your hand" (Haven of the Spirit Dragon) / "return all artifact cards from your graveyard to the battlefield"
  {
    // "return target card from your graveyard to your hand" (Eternal Witness) has no type word
    // between "target" and "card" at all — the filter group is optional, and its absence means
    // an unrestricted `cardInGraveyard` slot (any card, CR 608.2b), not "any permanent card".
    // "… with mana value less than or equal to ~'s power" (Carmen): the source's power.
    // "… with power 2 or less from your graveyard" (Alesha), "… with toughness …" (Colfenor).
    const sized = s.match(/ (cards?) with (power|toughness) (\d+) or less(?= from )/);
    const unsized = sized === null ? s : s.replace(sized[0], ` ${sized[1] as string}`);
    const underPower = unsized.replace(
      / with mana value less than or equal to (?:~'s|its) power /,
      ' ',
    );
    // "… with mana value less than X" (Scrap Welder), X announced for the ability.
    const announced = splitAnnouncedManaValue(underPower);
    const m = (announced?.text ?? underPower).match(
      /^return (?:up to (\w+) )?(other |another )?target(?: (.+?))? (?:card|cards)(?: with mana value (\d+) or (less|greater))? from (your|a) graveyard to (the battlefield|your hand)( tapped)?(?: with an? ([+-]\d+\/[+-]\d+|[a-z]+) counter on it)?$/,
    );
    // "… to the battlefield tapped" (Undergrowth Recon, Helping Hand).
    if (
      m &&
      // One bound on the card, not two.
      (sized === null || (m[4] === undefined && underPower === unsized && announced === null)) &&
      (m[8] === undefined || m[7] === 'the battlefield') &&
      (m[9] === undefined || m[7] === 'the battlefield')
    ) {
      const tapped = m[8] === undefined ? {} : { tapped: true as const };
      // "… with a finality counter on it" (From the Rubble, CR 122.1h): one target only.
      const withCounter = m[9] === undefined ? {} : { withCounter: m[9] };
      const typePhrase = m[3]?.replace(/ and\/or /g, ' or ');
      const typeFilter = typePhrase === undefined ? null : parseCardFilterPhrase(typePhrase, card);
      // "with mana value 3 or less" (Sun Titan): a bound on the same graveyard card.
      const bound: Selector | undefined =
        sized !== null
          ? sized[2] === 'power'
            ? powerAtMost(Number(sized[3]))
            : { kind: 'toughnessAtMost', n: Number(sized[3]) }
          : m[4] === undefined
            ? underPower === s
              ? announced?.bound
              : { kind: 'manaValueAtMostSourcePower' }
            : m[5] === 'less'
              ? manaValueAtMost(Number(m[4]))
              : manaValueAtLeast(Number(m[4]));
      if (typePhrase === undefined || typeFilter !== null) {
        const typed =
          bound === undefined ? typeFilter : typeFilter === null ? bound : allOf(typeFilter, bound);
        // "another target artifact card" (Myr Retriever): any but the source, which a dies
        // trigger finds in the same graveyard (CR 109.2, the Body Launderer reading below).
        const filter = m[2] === undefined ? typed : typed === null ? OTHER : allOf(OTHER, typed);
        // "up to one target … card" is a variable-count slot: choosing none is legal even with
        // a legal card there (CR 115.1d). Only a trigger can announce one, and only from your
        // own graveyard; elsewhere it fails closed rather than force a target.
        if (m[1] !== undefined) {
          const max = parseAmount(m[1]);
          if (
            max === null ||
            max < 1 ||
            opts.allocCount === undefined ||
            m[6] !== 'your' ||
            m[9] !== undefined
          )
            return null;
          const targetSlot = opts.allocCount(
            'cardInGraveyard',
            { min: 0, max },
            undefined,
            filter ?? undefined,
          );
          return [
            m[7] === 'the battlefield'
              ? { op: 'reanimateEachChosen', targetSlot, ...tapped }
              : { op: 'graveyardToHandEachChosen', targetSlot },
          ];
        }
        const target = alloc(
          'cardInGraveyard',
          filter ?? undefined,
          undefined,
          m[6] === 'a' ? 'any' : undefined,
        );
        return [
          m[7] === 'the battlefield'
            ? { op: 'graveyardToBattlefield', target, ...tapped, ...withCounter }
            : { op: 'graveyardToHand', target },
        ];
      }
    }
    // "Return all artifact and enchantment cards from all graveyards to the battlefield under their
    // owners' control." (Open the Vaults)
    // "Each player returns all black and all red creature cards from their graveyard to the
    // battlefield" (Balthor the Defiled) is the same return.
    const eachReturns = s.match(
      /^each player returns all (.+? cards) from their graveyard to the battlefield$/,
    );
    if (eachReturns !== null) {
      const colors = (eachReturns[1] as string).match(/^(\w+) and all (\w+) (.+)$/);
      const phrases =
        colors === null
          ? [eachReturns[1] as string]
          : [`${colors[1]} ${colors[3]}`, `${colors[2]} ${colors[3]}`];
      const kinds = phrases.map((phrase) =>
        parseCardFilterPhrase(phrase.replace(/ cards$/, ' card'), card),
      );
      if (kinds.some((kind) => kind === null)) return null;
      return [
        {
          op: 'graveyardToBattlefieldEach',
          filter: kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[])),
          scope: 'all',
          under: 'owner',
        },
      ];
    }
    // "Put all creature cards from all graveyards onto the battlefield under your control" (Rise of
    // the Dark Realms, Grimoire of the Dead).
    const rise = s.match(
      /^put all (.+?) cards from all graveyards onto the battlefield under your control$/,
    );
    const risen = rise === null ? null : parseCardFilterPhrase(rise[1] as string, card);
    if (risen !== null) return [{ op: 'graveyardToBattlefieldEach', filter: risen, scope: 'all' }];
    const vaults = s.match(
      /^return all (.+?) cards from all graveyards to the battlefield( tapped)? under their owners' control$/,
    );
    if (vaults !== null) {
      const kinds = (vaults[1] as string)
        .split(/, and |, | and /)
        .map((kind) => parseCardFilterPhrase(kind, card));
      if (kinds.some((kind) => kind === null)) return null;
      return [
        {
          op: 'graveyardToBattlefieldEach',
          filter: kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[])),
          scope: 'all',
          under: 'owner',
          ...(vaults[2] === undefined ? {} : { tapped: true as const }),
        },
      ];
    }
    const mMass = s.match(
      /^return all (.+?) (?:card|cards) from (your|a) graveyard to (the battlefield|your hand)( tapped)?$/,
    );
    if (mMass) {
      // This primitive only identifies the controller's graveyard. An unspecified graveyard
      // needs a separate owner choice rather than silently choosing the caster.
      if (mMass[2] !== 'your') return null;
      if (mMass[4] !== undefined && mMass[3] !== 'the battlefield') return null;
      // "all artifact and enchantment cards" (Brilliant Restoration): each card of either type.
      const pair = (mMass[1] as string).match(/^([a-z]+) and ([a-z]+)$/);
      const pairFilters =
        pair === null
          ? null
          : [
              parseCardFilterPhrase(pair[1] as string, card),
              parseCardFilterPhrase(pair[2] as string, card),
            ];
      const filter =
        pairFilters !== null && pairFilters[0] !== null && pairFilters[1] !== null
          ? anyOf(pairFilters[0] as Selector, pairFilters[1] as Selector)
          : parseCardFilterPhrase(mMass[1] as string, card);
      if (filter !== null) {
        return [
          mMass[3] === 'the battlefield'
            ? {
                op: 'graveyardToBattlefieldEach',
                filter,
                ...(mMass[4] === undefined ? {} : { tapped: true as const }),
              }
            : { op: 'graveyardToHandEach', filter },
        ];
      }
    }
  }
  // Generic mass removal filter ("destroy all creatures that aren't enchanted", "exile all nonland permanents", etc.)
  {
    const m = s.match(
      /^(destroy|exile|return) all (.+?)( to (?:its owner's hand|their owners' hands|their owner's hand))?$/,
    );
    // A return names its destination ("to their owner's hand", Aetherize); one without it is
    // some other zone change this production does not read.
    if (m && (m[1] !== 'return' || m[3] !== undefined)) {
      const action = m[1] as string;
      const phrase = m[2] as string;
      let selector: Selector | null = null;
      if (phrase === 'nonland permanents') {
        selector = not(ofType('Land'));
      } else {
        selector = parseMassSubject(phrase, card);
      }
      if (selector !== null) {
        if (action === 'destroy') return [{ op: 'destroyEach', selector }];
        if (action === 'exile') return [{ op: 'exileEach', selector }];
        if (action === 'return') return [{ op: 'returnToHandEach', selector }];
      }
    }
  }
  // "put a permanent card with mana value less than or equal to that damage from your hand onto
  // the battlefield" (Broodcaller Scourge) — a single, bounded, optional pick.
  {
    const m = s.match(
      /^put (?:a|an) (.+?) with mana value less than or equal to (that damage|that many|\w+) from your hand onto the battlefield$/,
    );
    if (m) {
      const filter = parseCardFilterPhrase(m[1] as string, card);
      const maxManaValue = parseCountPhrase(m[2] as string, opts.thatMany);
      if (filter === null || maxManaValue === null) return null;
      return [{ op: 'handToBattlefield', filter, maxManaValue, count: 'one' }];
    }
  }
  // "put any number of creature cards from your hand onto the battlefield" (Last March of the
  // Ents) — the unbounded sibling of the pattern above.
  {
    const m = s.match(/^put any number of (.+) from your hand onto the battlefield$/);
    if (m) {
      const filter = parseCardFilterPhrase(m[1] as string, card);
      if (filter === null) return null;
      return [{ op: 'handToBattlefield', filter, count: 'any' }];
    }
  }
  // "you may put a permanent card from your hand onto the battlefield" (The Ur-Dragon) — a
  // single optional pick with no mana-value bound. `handToBattlefield`'s own executor already
  // offers a decline option, so the "you may" needs no ability-level `optional` flag; it is
  // read here only so the sentence is not rejected as unrecognized.
  {
    const m = s.match(
      /^(?:you may )?put (?:a|an) (.+) from your hand onto the battlefield( tapped)?$/,
    );
    if (m) {
      const filter = parseCardFilterPhrase(m[1] as string, card);
      if (filter === null) return null;
      return [
        {
          op: 'handToBattlefield',
          filter,
          count: 'one',
          ...(m[2] === undefined ? {} : { tapped: true as const }),
        },
      ];
    }
  }
  // "When this Aura is put into a graveyard from the battlefield, return it to its owner's hand"
  // (Fallen Ideal): "it" is the card the departed source became (CR 400.7e), looked for only in the
  // graveyard when every head puts it there.
  if (opts.sourceInGraveyard === true) {
    // "it" is the card itself while nothing else has been named (Master of Death).
    const named =
      opts.triggerObject !== true && opts.lastTarget === undefined
        ? s.replace(/^return it to /, 'return this card from your graveyard to ')
        : s;
    const returned = parseReturnSelfFromGraveyard(named);
    if (returned !== null) return returned;
    // "… to the battlefield attached to that creature" (Smoke Shroud) / "…, then attach it to that
    // creature" (Sword of the Meek): the creature the trigger watched.
    const attach = named.match(
      /^(return this card from your graveyard to the battlefield)(?: attached|, then attach it) to that creature$/,
    );
    if (attach !== null && opts.triggerObject === true)
      return [{ op: 'returnSelfFromGraveyardToBattlefield', attachTo: 'triggerObject' }];
  }
  if (
    opts.departedSelf === true &&
    opts.departedToGraveyard === true &&
    s === "return it to its owner's hand at the beginning of the next end step"
  )
    return [{ op: 'returnDepartedSourceToHand', fromGraveyard: true, delay: 'nextEndStep' }];
  // "return the exiled card to the battlefield under its owner's control" (Journey to Nowhere):
  // `linkExileAndReturn` ties it to the card's other ability, or leaves the card unread.
  if (
    opts.departedSelf === true &&
    s === "return the exiled card to the battlefield under its owner's control"
  )
    return [{ op: 'returnExiledWithSource' }];
  if (opts.departedSelf === true && s === "return it to its owner's hand")
    return [
      {
        op: 'returnDepartedSourceToHand',
        ...(opts.departedToGraveyard === true ? { fromGraveyard: true as const } : {}),
      },
    ];
  // "Each opponent attacking that player untaps all nonland permanents they control" (Curse of
  // Bounty): the attacking player, when that player is an opponent of this ability's controller.
  if (
    opts.enchantedPlayerAttacked === true &&
    s === 'each opponent attacking that player untaps all nonland permanents they control'
  )
    return [{ op: 'attackingOpponentUntapsNonland' }];
  // "When enchanted creature dies, return this card to its owner's hand" (Angelic Destiny): the
  // Aura card the source became once it followed its creature to the graveyard.
  if (opts.attachedDies === true && s === "return this card to its owner's hand")
    return [{ op: 'returnDepartedSourceToHand', fromGraveyard: true }];
  // "put those counters on ~" (The Ozolith): every counter the departed trigger object last had
  // (CR 603.10a), each kind and number, onto this ability's source, through counter-placement
  // replacements. Only a head that watches another object names "those counters".
  if (
    opts.triggerObject === true &&
    opts.departedTriggerObject === true &&
    s === 'put those counters on ~'
  )
    return [{ op: 'transferCountersFromTriggerObject', target: 'source' }];
  // "move all counters from ~ onto target creature" (The Ozolith): every kind (CR 122.5).
  {
    const m = s.match(/^move all counters from ~ onto target (.+)$/);
    if (m !== null) {
      const parsed = parseTargetClause(m[1] as string);
      if (parsed === null || parsed.kind !== 'creature') return null;
      return [
        {
          op: 'moveAllCounters',
          from: 'source',
          to: alloc(parsed.kind, parsed.filter, parsed.controller),
        },
      ];
    }
  }
  // "put those counters on target creature you control" (Iron Apprentice): every counter the
  // departed source last had (CR 603.10a), each kind and number, through counter-placement
  // replacements.
  {
    const m = s.match(/^put those counters on target (.+)$/);
    if (m !== null) {
      const parsed = parseTargetClause(m[1] as string);
      if (opts.departedSelf !== true || parsed === null || parsed.kind !== 'creature') return null;
      return [
        {
          op: 'transferCountersFromSource',
          target: alloc(parsed.kind, parsed.filter, parsed.controller),
        },
      ];
    }
  }
  // "you may put its +1/+1 counters on target artifact creature" (Modular, CR 702.43a): the
  // departed source's last-known counters of that one kind.
  {
    const m = s.match(/^put its ([+-]\d+\/[+-]\d+) counters on target (.+)$/);
    if (m !== null) {
      if (opts.departedSelf !== true) return null;
      // "target artifact creature": a creature slot narrowed to artifacts.
      const parsed =
        m[2] === 'artifact creature'
          ? { kind: 'creature' as const, filter: ofType('Artifact'), controller: undefined }
          : parseTargetClause(m[2] as string);
      if (parsed === null || parsed.kind !== 'creature') return null;
      return [
        {
          op: 'transferCountersFromSource',
          target: alloc(parsed.kind, parsed.filter, parsed.controller),
          counter: m[1] as string,
        },
      ];
    }
  }
  // "put a +1/+1 counter on enchanted creature" (Forced Adaptation) / "... on equipped creature
  // if it's red" (Ring of Valkas): the object this source is attached to, untargeted; a color
  // condition is checked on that creature as the ability resolves.
  {
    const m = s.match(
      /^put (that many|\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on (?:enchanted|equipped) creature(?: if it's (white|blue|black|red|green))?$/,
    );
    if (m) {
      const count = thatManyOrAmount(m[1] as string, opts?.thatMany);
      if (count === null) return null;
      const put: Effect = {
        op: 'putCounters',
        target: 'attachedToSource',
        counter: m[2] as string,
        count,
      };
      if (m[3] === undefined) return [put];
      const color = COLOR_WORDS[m[3] as string] as Color;
      return [
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'countPermanents',
            selector: allOf({ kind: 'attachedToSource' }, ofColor(color)),
            scope: 'all',
            cmp: '>=',
            n: 1,
          },
          then: [put],
          else: [],
        },
      ];
    }
  }
  // "put a +1/+1 counter on target creature" / "put two -1/-1 counters on ~"
  {
    const m = s.match(
      /^put (that many|\w+) ([+-]\d+\/[+-]\d+) counters? on (target creature|~|this creature|it|that creature)$/,
    );
    if (m) {
      const count = counterCount(m[1] as string, opts, card);
      if (count === null) return null;
      const counter = m[2] as string;
      // "that creature" (Knight of the Ebon Legion's kin): the trigger's own object, read only
      // when no earlier sentence targeted a creature it could name instead.
      if (m[3] === 'that creature') {
        if (opts.triggerObject !== true || opts.lastTarget !== undefined) return null;
        return [{ op: 'putCounters', target: 'triggerObject', counter, count }];
      }
      // "it" names the trigger's object. Anywhere else it refers back to an earlier sentence's
      // object (Match the Odds: "Create a 1/1 … token. Put a +1/+1 counter on it …"), which a
      // fresh target slot would silently retarget.
      if (m[3] === 'it' && opts.triggerObject !== true && opts.selfSubject !== true) return null;
      return m[3] === 'it' && opts.triggerObject === true
        ? [{ op: 'putCounters', target: 'triggerObject', counter, count }]
        : m[3] === '~' || m[3] === 'this creature' || m[3] === 'it'
          ? [{ op: 'putCountersEach', selector: SELF, counter, count }]
          : [{ op: 'putCounters', target: alloc('creature'), counter, count }];
    }
  }
  // "put a gold counter on this artifact" — a named counter on the ability's own source. Not a
  // target: the one-element `Selector` case, which `putCountersEach` already covers.
  // "Put a +0/+1 counter or a +1/+0 counter on target creature" (Dwarven Armorer): one target,
  // and which counter is chosen as the ability resolves (CR 608.2d).
  {
    const m = s.match(
      /^put (a [+-]\d+\/[+-]\d+ counter) or (a [+-]\d+\/[+-]\d+ counter) on (target [^,.]+)$/,
    );
    const first =
      m === null
        ? null
        : parseEffectSentence(`put ${m[1] as string} on ${m[3] as string}`, alloc, card, opts);
    if (m !== null && first?.length === 1 && first[0]?.op === 'putCounters') {
      const put = first[0];
      return [
        {
          op: 'chooseOne',
          options: [m[1] as string, m[2] as string].map((phrase) => ({
            description: `Put ${phrase} on it`,
            effects: [{ ...put, counter: phrase.split(' ')[1] as string }],
          })),
        },
      ];
    }
  }
  // "put a charge counter on target artifact" / "put two oil counters on target permanent".
  // This comes after the +1/+1-specific form so its counter spelling remains canonical.
  {
    const m = s.match(/^put (that many|\w+) ([a-z0-9+-/]+) counters? on (another )?target (.+)$/);
    if (m) {
      const count = counterCount(m[1] as string, opts, card);
      const parsed = parseTargetClause(`${m[3] ?? ''}${m[4] as string}`);
      if (count === null || parsed === null) return null;
      return [
        {
          op: 'putCounters',
          target: alloc(parsed.kind, parsed.filter, parsed.controller),
          counter: m[2] as string,
          count,
        },
      ];
    }
  }
  {
    const m = s.match(/^put (that many|\w+) ([+-]\d+\/[+-]\d+|\w+) counters? on (.+)$/);
    if (m !== null && SELF_OBJECT_RE.test(m[3] as string)) {
      const count = counterCount(m[1] as string, opts, card);
      if (count === null) return null;
      return [{ op: 'putCountersEach', selector: SELF, counter: m[2] as string, count }];
    }
  }
  // "put a +1/+1 counter on each creature you control" / "put a spore counter on each Fungus you
  // control" (Sporesower Thallid) / "… and a loyalty counter on each planeswalker you control"
  // (Brokers Ascendancy): one instruction, so both groups get their counters at once.
  {
    const m = s.match(
      /^put (that many|\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on each (.+?)(?: and (an?|\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on each (.+))?$/,
    );
    if (m) {
      // A hone counter grants +1/+0 to the equipped creature by itself (Dwalin, Weaponmaster's
      // rulings); the engine gives it no meaning, so it stays unread.
      if (m[2] === 'hone' || m[5] === 'hone') return null;
      const count = counterCount(m[1] as string, opts, card);
      const selector = parseSubject(m[3] as string, card) ?? parseMassSubject(m[3] as string, card);
      if (count === null || selector === null) return null;
      const first: Effect = { op: 'putCountersEach', selector, counter: m[2] as string, count };
      if (m[4] === undefined) return [first];
      const secondCount = counterCount(m[4] as string, opts, card);
      const secondSelector = parseSubject(m[6] as string, card);
      if (secondCount === null || secondSelector === null) return null;
      return [
        first,
        {
          op: 'putCountersEach',
          selector: secondSelector,
          counter: m[5] as string,
          count: secondCount,
        },
      ];
    }
  }
  // "remove a +1/+1 counter from target creature" / "remove two counters from ~"
  {
    const m = s.match(/^remove (\w+|x) ([a-z0-9+-/]+) counters? from (target [^.]+|~|this [^.]+)$/);
    if (m) {
      const countVal =
        parseCountPhrase(m[1] as string, opts?.thatMany) ??
        (m[1]?.toLowerCase() === 'x' ? { kind: 'xValue' } : null);
      if (countVal !== null) {
        const counter = m[2] as string;
        const targetStr = m[3] as string;
        if (targetStr === '~' || targetStr.startsWith('this')) {
          return [{ op: 'removeCountersEach', selector: SELF, counter, count: countVal }];
        } else {
          const parsed = parseTargetClause(targetStr.replace(/^target /, ''));
          if (parsed !== null) {
            const target = alloc(parsed.kind, parsed.filter, parsed.controller);
            return [{ op: 'removeCounters', target, counter, count: countVal }];
          }
        }
      }
    }
  }
  // Gitaxian Probe, Peek: a private look, not a reveal (CR 402.3, 701.20a).
  {
    const look = s.match(/^look at target (player|opponent)'s hand$/);
    if (look !== null) {
      const target = alloc('player', undefined, look[1] === 'opponent' ? 'opponent' : undefined);
      return [{ op: 'lookAtHand', target }];
    }
  }
  {
    const targetHand = s.match(
      /^draw cards equal to the number of cards in target opponent's hand$/,
    );
    if (targetHand !== null) {
      const target = alloc('player', undefined, 'opponent');
      return [{ op: 'draw', count: { kind: 'cardsInTargetHand', target } }];
    }
    if (s === 'draw a card for each tapped creature target opponent controls') {
      const target = alloc('player', undefined, 'opponent');
      return [{ op: 'draw', count: { kind: 'tappedCreaturesControlledByTarget', target } }];
    }
    // Hateful Eidolon: the dying creature's last-known Auras whose controller is this ability's.
    if (
      opts.triggerObject === true &&
      s === 'draw a card for each aura you controlled that was attached to it'
    ) {
      return [{ op: 'draw', count: { kind: 'aurasYouControlledAttachedToTriggerObject' } }];
    }
    if (s === 'draw a card for each attacking creature') {
      return [{ op: 'draw', count: { kind: 'attackingCreatures' } }];
    }
    // "Add {R} for each card in target opponent's hand" (Jeska's Will). A SPELL effect, not a
    // mana ability: it is one bullet of a modal sorcery, it targets, and it uses the stack.
    const addPerCard = s.match(/^add (\{[wubrgc]\}) for each card in target opponent's hand$/);
    if (addPerCard !== null) {
      const target = alloc('player', undefined, 'opponent');
      const symbol = manaSymbols(addPerCard[1] as string)[0];
      if (symbol === undefined) return null;
      return [
        {
          op: 'addMana',
          amount: { kind: 'cardsInTargetHand', target },
          colors: [symbol],
        },
      ];
    }
  }
  {
    const freeCast = s.match(
      /^you may cast a spell with mana value (\d+) or less from your hand without paying its mana cost$/,
    );
    if (freeCast !== null) {
      return [{ op: 'castOneFromHandFreeUpTo', maxManaValue: Number(freeCast[1]) }];
    }
    // "You may cast a noncreature spell from your hand …" (Yue, the Moon Spirit).
    const kind = s.match(
      /^you may cast an? ([a-z ]*spell) from your hand without paying its mana cost$/,
    );
    const filter = kind === null ? null : parseSpellFilter(kind[1] as string, card);
    if (filter !== null) {
      return [{ op: 'castOneFromHandFreeUpTo', ...(filter === ANY_SPELL ? {} : { filter }) }];
    }
  }
  // "Discard a card unless you waterbend {2}" (Waterbending Lesson).
  {
    const m = s.match(/^(?:then )?(.+?) unless you waterbend ((?:\{[^}]+\})+)$/);
    if (m !== null) {
      const { cost } = parseManaCost((m[2] as string).toUpperCase() as never);
      const then = parseEffectSentence(m[1] as string, alloc, card, opts);
      if (cost === null || then === null) return null;
      return [{ op: 'unlessPays', payer: 'controller', cost, aid: 'waterbend', then }];
    }
  }
  // "draw a card" / "draw two cards" / "you draw a card" / "draw that many cards"
  // "draw a card unless that player pays {1}" (Rhystic Study). The payment belongs to the
  // player named by the triggering cast event, not to the controller of this ability.
  // "…unless that player pays {X}, where X is this creature's power" (Esper Sentinel). The
  // amount is a Value, so it cannot be folded into the printed-symbol branch below.
  {
    const m = s.match(/^(.+?) unless that player pays \{x\}, where x is (.+)$/);
    if (m !== null) {
      const genericValue = parseDynamicCountValue(m[2] as string, card);
      const then = parseEffectSentence(m[1] as string, alloc, card, opts);
      if (genericValue !== null && then !== null) {
        return [{ op: 'unlessPays', payer: 'eventPlayer', cost: emptyCost(), genericValue, then }];
      }
      return null;
    }
  }
  {
    const m = s.match(/^(.+?) unless that player pays ((?:\{[^}]+\})+)$/);
    if (m !== null) {
      const parsedCost = parseManaCost((m[2] as string).toUpperCase() as never);
      const then = parseEffectSentence(m[1] as string, alloc, card, opts);
      if (parsedCost.cost !== null && then !== null) {
        return [{ op: 'unlessPays', payer: 'eventPlayer', cost: parsedCost.cost, then }];
      }
      return null;
    }
  }
  {
    const m = s.match(/^(?:you )?draw (that many|\w+) cards?$/);
    if (m) {
      const count = parseCountPhrase(m[1] as string, opts.thatMany);
      if (count === null) return null;
      return [{ op: 'draw', count }];
    }
  }
  // "mill three cards" / "you mill four cards".
  {
    const m = s.match(/^(?:you )?mill (that many|x|\w+) cards?$/);
    if (m) {
      const count = parseCountPhrase(m[1] as string, opts.thatMany);
      if (count === null) return null;
      return [{ op: 'mill', count }];
    }
  }
  // "discard a card" / "you discard two cards". The controller chooses each card.
  {
    const m = s.match(/^(?:you )?discard (\w+) cards?$/);
    if (m) {
      const count = parseAmount(m[1] as string);
      if (count === null) return null;
      return [{ op: 'discard', count }];
    }
  }
  // "draw cards equal to the greatest toughness among creatures you control" (Last March) /
  // "… greatest power among non-Human creatures you control" (Return of the Wildspeaker).
  // Bounded to exclude a comma so a trailing ", then …" clause is left for the then-split
  // fallback below, rather than being swallowed into the subject phrase.
  {
    const m = s.match(/^draw cards equal to the greatest (power|toughness) among ([^,]+)$/);
    if (m) {
      const selector = parseSubject(m[2] as string, card);
      if (selector === null) return null;
      const kind = m[1] === 'power' ? 'greatestPowerAmong' : 'greatestToughnessAmong';
      return [{ op: 'draw', count: { kind, selector, scope: 'all' } }];
    }
  }
  // "create a 1/1 black and green Pest creature token with '…'" / "create that many Treasure
  // tokens" / "create a token that's a copy of it, except the token isn't legendary"
  {
    const beneficiary = s.match(/^target (opponent|player) creates? (.+)$/);
    if (beneficiary !== null) {
      const parsed = parseCreateTokenSentence(`create ${beneficiary[2] as string}`, card, opts);
      const token = parsed?.length === 1 && parsed[0]?.op === 'createToken' ? parsed[0] : null;
      if (token !== null) {
        return [
          {
            op: 'createTokenForPlayer',
            target: alloc(
              'player',
              undefined,
              beneficiary[1] === 'opponent' ? 'opponent' : undefined,
            ),
            spec: token.spec,
            count: token.count,
          },
        ];
      }
    }
    const exceptTarget = s.match(/^each player other than target player creates (.+)$/);
    if (exceptTarget !== null) {
      const parsed = parseCreateTokenSentence(`create ${exceptTarget[1] as string}`, card, opts);
      const token = parsed?.length === 1 && parsed[0]?.op === 'createToken' ? parsed[0] : null;
      if (token !== null) {
        return [
          {
            op: 'createTokenForEachPlayerExceptTarget',
            target: alloc('player'),
            spec: token.spec,
            count: token.count,
          },
        ];
      }
    }
    const perToken = s.match(/^for each token you control, create (.+)$/);
    if (perToken !== null) {
      const parsed = parseCreateTokenSentence(`create ${perToken[1] as string}`, card, opts);
      const token = parsed?.length === 1 && parsed[0]?.op === 'createToken' ? parsed[0] : null;
      if (token !== null) {
        return [
          {
            op: 'createToken',
            spec: token.spec,
            count: { kind: 'countPermanents', selector: allOf(IS_TOKEN, YOURS), scope: 'all' },
          },
        ];
      }
    }
    if (s.startsWith('you create ')) {
      const parsed = parseCreateTokenSentence(s.slice('you '.length), card, opts);
      if (parsed !== null) return parsed;
    }
    const parsed = parseCreateTokenSentence(s, card, opts);
    if (parsed !== null) return parsed;
  }
  // "gain control of all Dragons" (Karrthus, Tyrant of Jund). Bounded to exclude a comma so a
  // trailing ", then untap all Dragons" is left for the ", then" fallback split below, rather
  // than being swallowed into the subject phrase (the same hazard Last March's greedy-capture
  // fix already documents).
  {
    const m = s.match(/^gain control of all ([^,]+)$/);
    if (m) {
      const selector = parseSubject(m[1] as string, card);
      if (selector === null) return null;
      return [{ op: 'gainControl', selector }];
    }
  }
  {
    const m = s.match(/^untap up to (\w+) (.+)$/);
    if (m) {
      const max = parseAmount(m[1] as string);
      const selector = parseSubject(m[2] as string, card);
      if (max === null || selector === null) return null;
      return [{ op: 'untapUpTo', selector, max }];
    }
  }
  // "untap all lands you control"
  {
    // "… and you untap all lands you control" (Sword of Feast and Famine) keeps its subject.
    const m = s.match(/^(?:you )?untap all (.+)$/);
    if (m) {
      // "untap all creatures that attacked this turn" (Relentless Assault) is a mass subject.
      const selector = parseSubject(m[1] as string, card) ?? parseMassSubject(m[1] as string, card);
      if (selector === null) return null;
      return [{ op: 'untapEach', selector }];
    }
  }
  // "you gain 3 life"
  {
    const m = s.match(/^you gain (\w+) life$/);
    if (m) {
      const amount = parseAmount(m[1] as string);
      if (amount === null) return null;
      return [{ op: 'gainLife', amount: constant(amount) }];
    }
  }
  // "you lose 2 life" (Infernal Grasp's second sentence; a ritual land's tap ability; etc).
  {
    const m = s.match(/^you lose (\w+) life$/);
    if (m) {
      const amount = parseAmount(m[1] as string);
      if (amount === null) return null;
      return [{ op: 'loseLife', amount: constant(amount) }];
    }
  }
  // "you draw two cards and lose 2 life" (Night's Whisper) / "you draw a card and you lose 1
  // life" (Phyrexian Arena's upkeep trigger repeats "you" before each verb).
  {
    const m = s.match(/^you draw (\w+) cards? and (?:you )?lose (\w+) life$/);
    if (m) {
      const cards = parseAmount(m[1] as string);
      const life = parseAmount(m[2] as string);
      if (cards === null || life === null) return null;
      return [
        { op: 'draw', count: constant(cards) },
        { op: 'loseLife', amount: constant(life) },
      ];
    }
  }
  // "each opponent loses 1 life" / "each opponent loses 1 life and you gain 1 life" (the
  // aristocrats drain template: Zulaport Cutthroat, Cauldron of Essence, Syr Konrad's activated
  // ability). "Target player loses 1 life and you gain 1 life" (Blood Artist) is the same
  // template with a targeted victim instead of every opponent.
  if (s === 'each opponent loses life equal to the life they lost this turn')
    return [{ op: 'eachOpponentLosesLifeLostThisTurn' }];
  // The Gray Merchant / Exsanguinate drain, whose amount is a Value rather than a number.
  // Its "you gain life equal to the life lost this way" half is a separate sentence and is
  // matched on its own below — the two communicate through the resolution-scoped total, not
  // through the IR.
  {
    const m = s.match(/^each opponent loses (?:x life, where x is (.+)|life equal to (.+))$/);
    if (m) {
      const amount = parseDynamicCountValue((m[1] ?? m[2]) as string, card);
      if (amount === null) return null;
      return [{ op: 'eachOpponentLosesLife', amount }];
    }
    // Bare "{X}" with no "where X is" gloss: the value announced for the spell's own {X}.
    if (s === 'each opponent loses x life') {
      return [{ op: 'eachOpponentLosesLife', amount: { kind: 'xValue' } }];
    }
  }
  {
    const m = s.match(/^each opponent who has (\w+) or more poison counters loses (\w+) life$/);
    const minPoison = m === null ? null : parseAmount(m[1] as string);
    const amount = m === null ? null : parseAmount(m[2] as string);
    if (minPoison !== null && amount !== null)
      return [{ op: 'eachOpponentLosesLife', amount, minPoison }];
  }
  // "put the exiled card into its owner's hand" (Watcher for Tomorrow): the card this permanent's
  // Hideaway exiled — a linked ability (CR 607.2a), so only a card with Hideaway can say it.
  if (s === "put the exiled card into its owner's hand" && /^Hideaway \d/m.test(card.oracleText)) {
    return [{ op: 'returnExiledAttachedCard' }];
  }
  if (s === 'target opponent loses half their life, rounded up') {
    return [{ op: 'loseHalfLifeTarget', target: alloc('player', undefined, 'opponent') }];
  }
  // Quietus Spike: the player the trigger's event names.
  if (s === 'that player loses half their life, rounded up' && opts.eventPlayer === true) {
    return [{ op: 'loseHalfLifeTarget', target: 'eventPlayer' }];
  }
  if (s === "double target player's life total") {
    return [{ op: 'doubleLifeTotal', target: alloc('player') }];
  }
  if (s === 'you gain life equal to the life lost this way') {
    return [{ op: 'gainLifeEqualToLifeLostThisWay' }];
  }
  {
    const m = s.match(/^each opponent loses (\w+) life(?: and you gain (\w+) life)?$/);
    if (m) {
      const amount = parseAmount(m[1] as string);
      if (amount === null) return null;
      const effects: Effect[] = [{ op: 'eachOpponentLosesLife', amount }];
      if (m[2] !== undefined) {
        const gain = parseAmount(m[2] as string);
        if (gain === null) return null;
        effects.push({ op: 'gainLife', amount: constant(gain) });
      }
      return effects;
    }
  }
  {
    // "target opponent loses 1 life and you gain 1 life" (Psychomancer) is the same drain with an
    // opponent-only slot.
    const m = s.match(/^target (player|opponent) loses (\w+) life(?: and you gain (\w+) life)?$/);
    if (m) {
      const amount = parseAmount(m[2] as string);
      if (amount === null) return null;
      const target = m[1] === 'opponent' ? alloc('player', undefined, 'opponent') : alloc('player');
      const effects: Effect[] = [{ op: 'loseLifeTarget', target, amount: constant(amount) }];
      if (m[3] !== undefined) {
        const gain = parseAmount(m[3] as string);
        if (gain === null) return null;
        effects.push({ op: 'gainLife', amount: constant(gain) });
      }
      return effects;
    }
  }
  // "Then if creatures you control have total power 10 or greater, draw a card." (Finneas): read
  // as the ability resolves, after the counters before it were put (CR 608.2c).
  {
    const m = s.match(
      /^(?:then )?if creatures you control have total power (\d+) or greater, (.+)$/,
    );
    const rest = m === null ? null : parseEffectSentence(m[2] as string, alloc, card, opts);
    if (m !== null && rest !== null)
      return [
        {
          op: 'conditionalEffect',
          condition: { kind: 'totalCreaturePower', scope: 'you', cmp: '>=', n: Number(m[1]) },
          then: rest,
          else: [],
        },
      ];
  }
  // "You draw X cards and gain X life, where X is …" (First Family).
  {
    const m = s.match(/^you draw x cards and gain x life, where x is (.+)$/);
    const amount = m === null ? null : parseDynamicCountValue(m[1] as string, card);
    if (amount !== null)
      return [
        { op: 'draw', count: amount },
        { op: 'gainLife', amount },
      ];
  }
  // "~ deals damage to each creature your opponents control equal to the total mana value of
  // other spells you've cast this turn" (Call Forth the Tempest).
  {
    const m = s.match(
      /^~ deals damage to each (.+?) equal to the total mana value of other spells you've cast this turn$/,
    );
    const selector = m === null ? null : parseMassSubject(m[1] as string, card);
    if (selector !== null)
      return [
        {
          op: 'damageEach',
          selector,
          amount: { kind: 'manaValueOfOtherSpellsCastThisTurn' },
        },
      ];
  }
  // "~ deals 5 damage to each creature without flying" (Ryusei) / "it deals 3 damage to …"
  // (Thunder Dragon — "it" is the source, both cards' triggers being self-subjected).
  // "~ deals X damage to each creature without flying and each player" (Earthquake).
  {
    const m = s.match(/^(?:~|it) deals (\w+) damage to each (.+?)( and each player)?$/);
    if (m) {
      // "{X}: This creature deals X damage to each creature and each player" (Crypt Rats).
      const amount: Value | null =
        m[1] === 'x' && opts.announcesX === true
          ? { kind: 'xValue' }
          : parseDamageAmount(m[1] as string, card);
      const selector = parseMassSubject(m[2] as string, card);
      if (amount === null || selector === null) return null;
      const effects: Effect[] = [{ op: 'damageEach', selector, amount }];
      if (m[3] !== undefined) effects.push({ op: 'damageEachPlayer', amount });
      return effects;
    }
  }
  // "search your library for a Forest card, put it onto the battlefield, then shuffle"
  {
    const parsed = parseSearchSentence(s, card);
    if (parsed !== null) return parsed;
  }
  // "proliferate" — the resolver asks its controller which eligible permanents and players to affect.
  if (/^proliferate$/i.test(s)) return [{ op: 'proliferate' }];
  // "amass Orcs 2" / "amass Zombies X, where X is …" (CR 701.47a): put that many +1/+1 counters
  // on an Army you control, creating a 0/0 Army token first if you control none; it becomes the
  // named type too.
  {
    const m = s.match(/^amass (orcs|zombies|goblins) (\w+)(?:, where x is (.+))?$/);
    if (m) {
      const subtype = { orcs: 'Orc', zombies: 'Zombie', goblins: 'Goblin' }[m[1] as 'orcs'];
      const word = m[2] as string;
      if (word === 'x') {
        const count =
          m[3] === undefined ? ({ kind: 'xValue' } as const) : parseDynamicCountValue(m[3], card);
        if (count === null) return null;
        return [{ op: 'amass', subtype, count }];
      }
      if (m[3] !== undefined) return null;
      const n = parseAmount(word);
      if (n === null) return null;
      return [{ op: 'amass', subtype, count: constant(n) }];
    }
  }
  // "the Ring tempts you" (CR 701.54) — the resolver asks which creature becomes the Ring-bearer.
  if (/^the ring tempts you$/i.test(s)) return [{ op: 'ringTemptsYou' }];
  // Fractured Powerstone.
  if (/^roll the planar die$/i.test(s)) return [{ op: 'rollPlanarDie' }];
  if (/^(?:you )?venture into the dungeon$/i.test(s)) return [{ op: 'ventureIntoDungeon' }];
  if (/^(?:you )?take the initiative$/i.test(s)) return [{ op: 'takeInitiative' }];
  // "You take the initiative, gain 3 life, draw a card, and create a Treasure token" (Dungeoneer's
  // Pack): the same player does each, in order. Each part must be a whole instruction by itself,
  // so a list inside one of them never splits, and a part that targets or points back is refused.
  {
    const parts = /^(?:you )?((?:take|gain|draw|create|scry|venture) .+)$/
      .exec(s)?.[1]
      ?.split(/, (?:and )?/);
    if (
      parts !== undefined &&
      parts.length > 2 &&
      s.includes(', and ') &&
      parts.every((part) =>
        /^(?:take|gain|draw|create|scry|venture) (?!.*\b(?:target|it|its|that|those|them|x|where)\b)/.test(
          part,
        ),
      )
    ) {
      const read = parts.map((part) => parseEffectSentence(part, alloc, card, {}));
      if (read.every((effects) => effects !== null)) return read.flat();
    }
  }
  // "surveil 1" — choose each looked-at card to keep on top or put into the graveyard.
  {
    const m = s.match(/^surveil (\w+)$/);
    if (m) {
      const count = parseAmount(m[1] as string);
      if (count === null) return null;
      return [{ op: 'surveil', count }];
    }
  }
  // "scry 1"
  {
    const m = s.match(/^scry (\w+)$/);
    if (m) {
      const count = parseAmount(m[1] as string);
      if (count === null) return null;
      return [{ op: 'scry', count }];
    }
  }
  // "Scry X, where X is the amount of {S} spent to cast this spell" (Graven Lore).
  {
    const m = s.match(/^scry x, where x is ([^,.]+)$/);
    const count = m === null ? null : parseDynamicCountValue(m[1] as string, card);
    if (count !== null) return [{ op: 'scry', count }];
  }
  // "<effect>, then <effect>" — two atomic effects sequenced in one printed sentence (Last
  // March: "draw …, then put …"). A fallback tried last, so a whole-sentence pattern above that
  // happens to contain its own ", then " (the search-then-shuffle block) is matched first.
  {
    const i = s.indexOf(', then ');
    if (i > 0) {
      const first = parseEffectSentence(s.slice(0, i), alloc, card, opts);
      const second = parseEffectSentence(s.slice(i + ', then '.length), alloc, card, opts);
      if (first !== null && second !== null) return [...first, ...second];
    }
  }

  return null;
}

/**
 * "Return this card from your graveyard to your hand" / "… to the battlefield [tapped [and
 * attacking]] [with two +1/+1 counters on it]", on an ability that functions in the graveyard.
 */
export function parseReturnSelfFromGraveyard(text: string): Effect[] | null {
  const m = text.match(
    /^return this card from your graveyard to (?:(your hand)|the battlefield( tapped)?( and attacking)?(?: with (\w+) ([+-]\d+\/[+-]\d+|finality) counters? on it)?)$/,
  );
  if (m === null) return null;
  if (m[1] !== undefined) return [{ op: 'returnSelfFromGraveyardToHand' }];
  if (m[3] !== undefined && m[2] === undefined) return null;
  const counterCount = m[4] === undefined ? undefined : parseAmount(m[4]);
  if (counterCount === null) return null;
  return [
    {
      op: 'returnSelfFromGraveyardToBattlefield',
      ...(m[2] === undefined ? {} : { tapped: true as const }),
      ...(m[3] === undefined ? {} : { attacking: true as const }),
      ...(counterCount === undefined ? {} : { counter: m[5] as string, counterCount }),
    },
  ];
}

/** Trigger events a graveyard-functioning ability is scanned for (`graveyardWatchers`). */
const GRAVEYARD_TRIGGER_EVENTS: ReadonlySet<TriggerHead['when']> = new Set([
  'enters',
  'dies',
  'attacks',
  'attackDeclared',
  'castsSpell',
  'upkeep',
  'endStep',
  'precombatMain',
  'drawsCard',
  'gainsLife',
  'losesLife',
  'scries',
  'searchesLibrary',
  'countersSpell',
  'proliferates',
  'surveils',
  'commitsCrime',
  'fullyUnlocksRoom',
  'rollsDice',
]);

/** Whether the graveyard scans honor everything this head asks (they refuse rather than ignore). */
function graveyardHeadSupported(head: TriggerHead): boolean {
  if (!GRAVEYARD_TRIGGER_EVENTS.has(head.when)) return false;
  if ('subject' in head)
    return (
      head.subject.kind === 'permanent' &&
      Object.keys(head).every((key) => key === 'when' || key === 'subject')
    );
  if ('oncePerTurn' in head || 'targetFilter' in head) return false;
  return !('player' in head && head.player === 'enchanted');
}

export function parseTriggerLine(line: string, card: OracleCard): Ability[] | null {
  // "Whenever a nontoken, non-Angel creature you control dies" (Valkyrie's Call): two adjectives.
  let lower = line.toLowerCase().replace(/^(whenever an? nontoken), (?=non)/, '$1 ');
  // An ability that names its own graveyard functions there (CR 113.6k). When its own departure or
  // its host's is the event ("When enchanted creature dies, return this card from your graveyard
  // …", Screams from Within) it triggers from the battlefield instead (CR 603.10a).
  const fromGraveyard =
    /\b(?:return|exile) this card from your graveyard\b|\bthis (?:card|creature) is in your graveyard\b/.test(
      lower,
    ) &&
    !/^when(?:ever)? (?:~|this [a-z]+|(?:enchanted|equipped) [a-z]+) (?:dies|leaves|is put)\b/.test(
      lower,
    );
  // "Whenever a Dragon you control dies while this card is in your graveyard" (Boneyard Scourge):
  // where the ability functions, not a condition checked again as it resolves.
  if (fromGraveyard) lower = lower.replace(' while this card is in your graveyard, ', ', ');
  if (
    lower.replace(/\.$/, '') === REANIMATE_ATTACH_TRIGGER &&
    /^enchant creature card in a graveyard$/im.test(card.oracleText)
  )
    return [
      {
        kind: 'triggered',
        trigger: { when: 'enters', subject: SELF_SUBJECT },
        optional: false,
        targets: [],
        effects: [{ op: 'reanimateEnchantedCardAndAttach' }],
        description: line,
      },
    ];
  // Battalion: "Whenever ~ and at least two other creatures attack" is ~'s own attack trigger
  // with an attacker count on the event; the count is put back on the head below.
  const battalion = lower.match(
    /^whenever (?:~|this creature) and at least (\w+) other creatures? attacks?, /,
  );
  const otherAttackers = battalion === null ? null : parseAmount(battalion[1] as string);
  if (battalion !== null) {
    if (otherAttackers === null || otherAttackers < 1) return null;
    lower = `whenever ~ attacks, ${lower.slice(battalion[0].length)}`;
  }
  const firstLine = lower.split('\n')[0] as string;
  const continuation = lower.split('\n').slice(1).join('\n');

  // The head decides the event; the rest of the line is the effect (after an optional
  // intervening-if and an optional "you may").
  const head = parseTriggerHead(firstLine, card);
  if (head === null) return null;
  let heads = head.heads;
  let body = head.body;
  let triggersOncePerTurn = false;
  let doOnceEachTurn = false;
  const implicitCondition = head.implicitCondition;
  let eventCondition = head.eventCondition;

  if (continuation.length > 0) body += '\n' + continuation;

  // "Whenever a creature you control enters, this enchantment deals 1 damage to each opponent"
  // (Impact Tremors) — a self-reference that is unambiguous here (the trigger head already
  // named a DIFFERENT subject; nothing else in `body` yet could be what "this" refers to) but
  // prints lowercase, since it falls mid-sentence rather than at the start of a new one.
  // `substituteSelfName`'s `SELF_REFERENCE_RE` is deliberately case-sensitive on capital "This"
  // for exactly the opposite reason — mid-EFFECT lowercase "this" is usually a back-reference to
  // an object the effect itself introduced earlier ("exile target creature, then return this
  // creature") — so this only rewrites the leading word of the body, never a later sentence.
  body = body.replace(
    /^this (creature|artifact|enchantment|land|permanent|token|vehicle|equipment|saga|planeswalker|aura|siege|spacecraft)\b/,
    '~',
  );

  // "Whenever Smaug attacks, he deals damage …": the character's own pronoun.
  if (heads.every((head) => 'subject' in head && head.subject.kind === 'self'))
    body = body.replace(/^(?:he|she) (deals|gets|gains)\b/, 'it $1');

  // Intervening-if (CR 603.4) sits between the head and the effect.
  let condition: Condition | undefined = implicitCondition;
  const iff = body.match(INTERVENING_IF_RE);
  if (iff !== null && iff[1] === 'none of them were cast or no mana was spent to cast them') {
    // Satoru: a fact about each entering permanent's cast record, read by the enters dispatcher
    // over the whole firing rather than as a board condition.
    if (heads.some((head) => head.when !== 'enters')) return null;
    heads = heads.map((head) => ({ ...head, entersWithoutManaSpentToCast: true as const }));
    body = iff[2] as string;
  } else if (
    iff !== null &&
    /^it had (?:counters|an? \S+ counter) on it$/.test(iff[1] as string) &&
    heads.every(
      (head) =>
        (head.when === 'dies' || head.when === 'leavesBattlefield') &&
        head.subject.kind === 'permanent' &&
        head.aggregate === undefined,
    )
  ) {
    // "Whenever a creature you control leaves the battlefield, if it had counters on it"
    // (The Ozolith): the departed trigger object's last-known counters (CR 603.10a), of any kind.
    // One departing object per firing, so not for an aggregate head.
    // "if it had a -1/-1 counter on it" (Blowfly Infestation): that kind.
    const kind = /^it had an? (\S+) counter on it$/.exec(iff[1] as string)?.[1];
    condition = {
      kind: 'triggerObjectMatches',
      selector:
        kind === undefined ? { kind: 'hasAnyCounter' } : { kind: 'hasCounter', counter: kind },
    };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === 'no opponent has more life than that player' &&
    heads.every((head) => head.when === 'attacks' && head.attacksPlayer === true)
  ) {
    // "Whenever this creature attacks a player, if no opponent has more life than that player"
    // (Guild Artisan): the attacked player, against every opponent, checked as it triggers and
    // as it resolves (CR 603.4).
    condition = { kind: 'attackedPlayerHasMostLifeAmongOpponents' };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === "it wasn't cast" &&
    heads.every(
      (head) =>
        head.when === 'enters' && head.subject.kind === 'permanent' && head.aggregate === undefined,
    )
  ) {
    // "Whenever another nontoken creature you control enters, if it wasn't cast" (Preston).
    condition = { kind: 'triggerObjectWasNotCast' };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === 'it was cast' &&
    heads.every(
      (head) =>
        head.when === 'enters' && head.subject.kind === 'permanent' && head.aggregate === undefined,
    )
  ) {
    // "Whenever a creature enters, if it was cast" (Mirror of Life Trapping): by any player.
    condition = { kind: 'triggerObjectWasCast', byAnyone: true };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    /^(?:you cast it|you cast it from your hand)$/.test(iff[1] as string) &&
    heads.every(
      (head) =>
        head.when === 'enters' && head.subject.kind === 'permanent' && head.aggregate === undefined,
    )
  ) {
    // "Whenever a creature you control enters, if you cast it" (The Sibsig Ceremony): "it" is the
    // creature that entered. Its own token was not cast, so it does not trigger this again.
    condition = {
      kind: 'triggerObjectWasCast',
      ...(iff[1] === 'you cast it from your hand' ? { fromZone: 'hand' as const } : {}),
    };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    /^(?:it's not|it isn't|it wasn't) a token$/.test(iff[1] as string) &&
    heads.every((head) => 'subject' in head && head.subject.kind === 'self')
  ) {
    // "When this creature dies, if it's not a token" (Vaultborn Tyrant): the source itself.
    condition = { kind: 'sourceMatches', selector: { kind: 'not', of: { kind: 'isToken' } } };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    /^it's not (?:that player's|their) turn$/.test(iff[1] as string) &&
    heads.every(
      (head) =>
        head.when === 'castsSpell' ||
        (head.when === 'becomesTapped' && 'forMana' in head && head.forMana === true),
    )
  ) {
    // "Whenever a player taps a land for mana, if it's not that player's turn" (Price of Glory).
    condition = { kind: 'not', of: { kind: 'eventPlayersTurn' } };
    body = iff[2] as string;
  } else if (iff !== null && /^this (?:card|creature) is in your graveyard$/.test(iff[1]!)) {
    condition = { kind: 'sourceInGraveyard' };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === 'it was a creature' &&
    heads.every((head) => head.when === 'dies' && head.subject.kind === 'self')
  ) {
    // "When ~ dies, if it was a creature" (the Enduring cycle): as it last was on the battlefield.
    condition = { kind: 'sourceMatches', selector: ofType('Creature') };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === 'no mana was spent to cast it' &&
    heads.every((head) => head.when === 'castsSpell')
  ) {
    condition = {
      kind: 'compareValues',
      left: { kind: 'manaSpent' },
      cmp: '<=',
      right: constant(0),
    };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] ===
      "it doesn't have the same name as another creature you control or a creature card in your graveyard" &&
    heads.every(
      (head) =>
        head.when === 'enters' && head.subject.kind === 'permanent' && head.aggregate === undefined,
    )
  ) {
    condition = { kind: 'triggerObjectNameIsNew' };
    body = iff[2] as string;
  } else if (iff !== null && iff[1] === '~ has counters on it') {
    // "if ~ has counters on it" (The Ozolith): any kind of counter on the ability's own source,
    // checked as it triggers and again as it resolves (CR 603.4).
    condition = { kind: 'sourceMatches', selector: { kind: 'hasAnyCounter' } };
    body = iff[2] as string;
  } else if (iff !== null && /^(?:it|~) had counters on it$/.test(iff[1] as string)) {
    // "When this creature dies, if it had counters on it" (Iron Apprentice): the departed
    // creature's last-known counters (CR 603.10a), of any kind. Only a self-departure head names
    // an object whose counters "it had" can mean.
    if (
      !heads.every(
        (head) =>
          (head.when === 'dies' || head.when === 'leavesBattlefield') &&
          head.subject.kind === 'self',
      )
    )
      return null;
    condition = { kind: 'sourceMatches', selector: { kind: 'hasAnyCounter' } };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === 'it had two or more +1/+1 counters on it' &&
    heads.every((head) => head.when === 'dies' && head.subject.kind === 'self')
  ) {
    // Ochre Jelly: the counters it had as it last existed (CR 603.10a).
    condition = {
      kind: 'compareValues',
      left: { kind: 'countersOnSelf', counter: '+1/+1' },
      cmp: '>=',
      right: constant(2),
    };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    heads.every((head) => head.when === 'attacks') &&
    /^you attacked with creatures with total power \d+ or greater this combat$/.test(iff[1]!)
  ) {
    // Pack tactics (Battle Cry Goblin): fixed as attackers are declared, so it is part of the
    // event and what the attackers' power is later doesn't matter (card ruling).
    eventCondition = {
      kind: 'compareValues',
      left: { kind: 'totalPowerOfAttackers' },
      cmp: '>=',
      right: { kind: 'const', n: Number(/\d+/.exec(iff[1]!)![0]) },
    };
    body = iff[2] as string;
  } else if (
    iff !== null &&
    iff[1] === "it's the first time +1/+1 counters have been put on that permanent this turn" &&
    heads.every((head) => head.when === 'countersPut' && head.counter === '+1/+1')
  ) {
    heads = heads.map((head) => ({ ...head, firstTimeThisTurn: true }) as TriggerHead);
    body = iff[2] as string;
  } else if (iff !== null) {
    const event = parseEventCondition(iff[1] as string, heads, card);
    const parsed =
      event?.condition ??
      parseConditionClause(iff[1] as string, card) ??
      parseTriggerFormCondition(iff[1] as string, heads, card);
    if (parsed === null) return null;
    if (event !== null) heads = event.heads;
    condition = parsed;
    body = iff[2] as string;
  }
  // "This ability triggers only once each turn." (Mikey & Leo) — a limit on the object's
  // ability, kept on the head so every dispatcher of that event can honor it.
  {
    const once = body.match(/^([\s\S]+?)\.? this ability triggers only once each turn\.?$/);
    if (once !== null) {
      if (heads.every((head) => 'subject' in head || head.when === 'commitsCrime'))
        heads = heads.map((head) => ({ ...head, oncePerTurn: true as const }));
      // Player and spell events (cast, discard, life): the limit rides on the ability instead.
      else if (heads.some((head) => 'subject' in head || head.when === 'commitsCrime')) return null;
      else triggersOncePerTurn = true;
      body = once[1] as string;
    }
  }
  // "You may … Do this only once each turn." (Ondu Spiritdancer): checked once the rest of the
  // body is known to be one optional ability.
  {
    const doOnce = body.match(/^([\s\S]+?)(?<!;)\.? do this only once each turn\.?$/);
    if (doOnce !== null) {
      doOnceEachTurn = true;
      body = doOnce[1] as string;
    }
  }
  if (otherAttackers !== null) {
    if (!heads.every((head) => head.when === 'attacks')) return null;
    heads = heads.map((head) => ({ ...head, withOtherAttackers: otherAttackers }));
  }
  // "Whenever a creature you control with a +1/+1 counter on it attacks, tap target creature
  // defending player controls" (Elite Scaleguard): for an attacks head the event player is the
  // player that creature is attacking (CR 506.3d), so the target clause reads as "that player".
  // Only the watched-creature head: self heads with this clause (Kogla) are still owned by their
  // reviewed overrides. Not an aggregate head either: "one or more creatures attack" can attack
  // several players at once, so it has no single defending player.
  if (
    / defending player controls\b/.test(body) &&
    heads.every(
      (head) => head.when === 'attacks' && 'subject' in head && head.aggregate === undefined,
    )
  ) {
    heads = heads.map((head) => ({ ...head, defendingPlayerIsEventPlayer: true as const }));
    body = body.replace(/ defending player controls\b/g, ' that player controls');
  }
  // "Whenever this creature attacks, defending player mills half their library" (Terisian
  // Mindbreaker): the player the one attacking creature is attacking.
  if (
    /\bdefending player\b/.test(body) &&
    !/ defending player controls\b/.test(body) &&
    heads.every(
      (head) => head.when === 'attacks' && 'subject' in head && head.aggregate === undefined,
    )
  ) {
    heads = heads.map((head) => ({ ...head, defendingPlayerIsEventPlayer: true as const }));
    body = body.replace(/\bdefending player\b/g, 'that player');
  }
  // "…deals 1 damage to the player or planeswalker that creature is attacking" (Raid
  // Bombardment) / "…it's attacking" (Hellrider, Mage Slayer): the watched attacker's attack.
  // Only a single-creature attack head (not self: its scope carries no trigger-object facts;
  // not aggregate: a group has no single attack).
  if (
    / to the player or planeswalker (?:it's|that creature is) attacking\.?$/.test(body) &&
    heads.every(
      (head) =>
        head.when === 'attacks' &&
        'subject' in head &&
        head.subject.kind === 'permanent' &&
        head.aggregate === undefined,
    )
  ) {
    body = body.replace(
      / to the player or planeswalker (?:it's|that creature is) attacking(\.?)$/,
      ` to ${ATTACKED_DEFENDER}$1`,
    );
  }
  // "Whenever a creature dies, this artifact deals 2 damage to that creature's controller"
  // (Dingus Staff): the event player is the dying creature's controller as it last existed on
  // the battlefield (CR 603.10a). One dying creature per firing, so not for aggregate heads.
  if (
    /(?:^| )that (?:creature|land|artifact|enchantment|permanent)'s controller\b|\btarget player other than its controller\b/.test(
      body,
    ) &&
    heads.every(
      (head) =>
        (head.when === 'dies' || head.when === 'enters' || head.when === 'dealtDamage') &&
        'subject' in head &&
        head.subject.kind === 'permanent' &&
        head.aggregate === undefined,
    )
  )
    heads = heads.map((head) => ({ ...head, subjectControllerIsEventPlayer: true as const }));
  // "Whenever a creature an opponent controls dies, that player loses 2 life" (Massacre Wurm) /
  // "Whenever a land an opponent controls enters, that player loses 1 life" (Nightshade
  // Harvester): "that player" is the opponent who controls the permanent, so the event player is
  // that permanent's controller (as it last existed for a dying one, CR 603.10a). One permanent
  // per firing, so not for aggregate heads.
  const opponentsControl = (selector: Selector): boolean =>
    (selector.kind === 'controller' && selector.who === 'opponents') ||
    (selector.kind === 'allOf' && selector.of.some(opponentsControl));
  if (
    /(?:^| )that player\b|^they return /.test(body) &&
    heads.every(
      (head) =>
        (head.when === 'dies' || head.when === 'enters' || head.when === 'leavesBattlefield') &&
        'subject' in head &&
        head.subject.kind === 'permanent' &&
        opponentsControl(head.subject.selector) &&
        head.aggregate === undefined,
    )
  )
    heads = heads.map((head) => ({ ...head, subjectControllerIsEventPlayer: true as const }));
  // "You may pay {R}{G}{W}{U}. When you do, …" (The Thing) / "Put a +1/+1 counter on ~. When you
  // do, …" (Lockjaw): a reflexive trigger (CR 603.12) whose ability announces its own targets
  // when it goes on the stack, after this one has resolved.
  let reflexive: Effect[] | null = null;
  let reflexiveThen: Ability | undefined;
  const form = fromGraveyard
    ? null
    : parseTriggerFormBody(body, {
        card,
        heads,
        line: lower,
        sentence: (text, alloc, more) => parseEffectSentence(text, alloc, card, more),
        condition: (text) => parseConditionClause(text, card),
        reflexive: (text, xBound) => parseReflexiveAbility(text, card, xBound),
        triggered: (text) => {
          const [only, ...more] = parseTriggerLine(text, card) ?? [];
          return only === undefined || more.length > 0 ? null : only;
        },
      });
  if (form !== null) {
    if (doOnceEachTurn && form.optional !== true) return null;
    return heads.map((head) => ({
      kind: 'triggered' as const,
      trigger: {
        ...head,
        ...(condition === undefined ? {} : { condition }),
        ...(eventCondition === undefined ? {} : { eventCondition }),
      } as TriggerSpec,
      optional: form.optional === true,
      targets: form.targets,
      ...(form.targetsX === undefined ? {} : { targetsX: form.targetsX }),
      effects: form.effects,
      ...(triggersOncePerTurn ? { triggersOncePerTurn: true as const } : {}),
      ...(doOnceEachTurn ? { doOnceEachTurn: true as const } : {}),
      description: line,
    }));
  }
  // "Transform her" (Casal), about the card itself.
  body = body.replace(/\. if you do, transform (?:her|him)(?=\.?$)/, '. if you do, transform ~');
  {
    const m = body
      // "You may sacrifice another creature. When you do, ~ deals damage equal to that creature's
      // power to any target" (Ziatora): the creature sacrificed.
      .replace(
        /^(you may sacrifice (?:another|a) creature\. when you do, .*?)\bthat creature's (power|toughness)\b/,
        "$1the sacrificed creature's $2",
      )
      .match(/^(.+?)\. when you do, (.+?)\.?$/);
    const paysX = m !== null && /^you may pay (?:\{[^}]+\})*\{x\}/.test(m[1] as string);
    const then = m === null ? null : parseReflexiveAbility(m[2] as string, card, paysX);
    if (m !== null && then !== null) {
      const action = m[1] as string;
      const pay = action.match(/^you may pay ((?:\{[^}]+\})+)$/);
      const put = action.match(
        /^put (a|an|one|two|three|four|five) ([+-]\d+\/[+-]\d+) counters? on ~$/,
      );
      if (pay !== null && !paysX) {
        const parsed = parseManaCost((pay[1] as string).toUpperCase() as never);
        if (parsed.cost !== null && parsed.unsupportedSymbols.length === 0)
          reflexive = [{ op: 'mayPayManaThenReflexive', cost: parsed.cost, then }];
      } else if (put !== null) {
        const count = parseAmount(put[1] as string);
        if (count !== null)
          reflexive = [
            { op: 'putCountersOnSourceThenReflexive', counter: put[2] as string, count, then },
          ];
      } else if (/^you may sacrifice (?:another|an?) [a-z ]+$/.test(action)) {
        // "You may sacrifice another creature. When you do, destroy target …": one permanent
        // you control, chosen and sacrificed as this ability resolves.
        const noun = action.slice('you may sacrifice '.length);
        // "another creature or a token" (Old Man Willow): "another" is about the creature alone.
        const selectors = noun.split(/ or (?=an? )/).map((part) => {
          const base = part.replace(/^(?:another|an?) /, '');
          const selector =
            base === 'nonland permanent'
              ? not(ofType('Land'))
              : base === 'token'
                ? IS_TOKEN
                : (parseSubject(base, card) ?? parseTriggerSubject(base, card));
          if (selector === null) return null;
          return part.startsWith('another ')
            ? allOf(selector, OTHER, YOURS)
            : allOf(selector, YOURS);
        });
        if (selectors.every((selector): selector is Selector => selector !== null))
          reflexive = [
            {
              op: 'maySacrificeThenReflexive',
              selector: selectors.length === 1 ? (selectors[0] as Selector) : anyOf(...selectors),
              then,
            },
          ];
      } else if (/^create an? .+ token\b/.test(action)) {
        // "Create a … token. When you do, …" (Forum Filibuster): "that token" is the one created.
        const created = parseEffectSentence(action, () => -1, card, {});
        if (created !== null && created.length === 1 && created[0]?.op === 'createToken')
          reflexive = [created[0], { op: 'reflexiveOnCreatedToken', then }];
      }
      // Any other action the grammar can follow with "If you do, …" (or one that always
      // happens): the reflexive ability triggers where that follow-up would happen.
      if (reflexive === null && (action.startsWith('you may ') || ALWAYS_DONE_RE.test(action))) {
        reflexiveThen = then;
        body = `${action}. ${action.startsWith('you may ') ? 'if you do, ' : ''}${REFLEXIVE}`;
      }
    }
  }
  let paidTransform: Effect[] | null = null;
  const paidTransformMatch = body.match(
    /^you may pay ((?:\{[^}]+\})+)\. if you do, transform ~\.?$/,
  );
  if (paidTransformMatch !== null) {
    const parsed = parseManaCost((paidTransformMatch[1] as string).toUpperCase() as never);
    if (parsed.cost === null || parsed.unsupportedSymbols.length > 0 || (parsed.cost.x ?? 0) > 0)
      return null;
    paidTransform = [
      {
        op: 'conditionalEffect',
        condition: { kind: 'mayPayMana', cost: parsed.cost },
        then: [{ op: 'transformSelf' }],
        else: [],
      },
    ];
  }
  // "you may pay {G}. If you do, draw a card." (Lifecrafter's Bestiary) / "you may pay 2 life. If
  // you do, …": the payment is offered as the ability resolves, and the rest happens only if it
  // was paid (CR 608.2c). Read once the body's own sentences are allocated (below).
  const paidThen =
    paidTransform === null && reflexive === null && !/^you may pay [^.]*\{x\}/.test(body)
      ? body.match(/^you may pay ((?:\{[^}]+\})+|\w+ life)\. if you do, (.+?)\.?$/)
      : null;
  let paidCondition: Condition | null = null;
  // "you may pay {X}. If you do, create X … tokens" (Decree of Justice) / "…, where X is less than
  // or equal to the amount of life you gained" (Well of Lost Dreams): X is chosen as it is paid.
  let paidX: { cost: ParsedManaCost; max?: string } | null = null;
  const paysX = body.match(
    /^you may pay ((?:\{[^}]+\})*\{x\}(?:\{[^}]+\})*)(?:, where x is less than or equal to ([^.]+))?\. if you do, (.+?)\.?$/,
  );
  if (paidTransform === null && reflexive === null && paysX !== null) {
    const parsed = parseManaCost((paysX[1] as string).toUpperCase() as never);
    if (parsed.cost === null || parsed.unsupportedSymbols.length > 0) return null;
    paidX = { cost: parsed.cost, ...(paysX[2] === undefined ? {} : { max: paysX[2] }) };
    body = paysX[3] as string;
  }
  // "You may pay that much life. If you do, …" (Niv-Mizzet, Ghost Counsel), "you may pay X life,
  // where X is its power. If you do, …" (Mask of Griselbrand).
  let paidLife: string | null = null;
  const paysLife = body.match(
    /^you may pay (?:(that much) life|x life, where x is ([^.]+))\. if you do, (.+?)\.?$/,
  );
  if (paidTransform === null && reflexive === null && paysLife !== null) {
    paidLife = (paysLife[1] ?? paysLife[2]) as string;
    body = `${paysLife[3] as string}${paysLife[2] === undefined ? '' : `, where x is ${paysLife[2]}`}`;
  }
  if (paidThen !== null && paidLife === null) {
    const life = (paidThen[1] as string).match(/^(\w+) life$/);
    if (life !== null) {
      const n = parseAmount(life[1] as string);
      if (n !== null && n > 0) paidCondition = { kind: 'mayPayLife', n };
    } else {
      const parsed = parseManaCost((paidThen[1] as string).toUpperCase() as never);
      // "You may pay {X}" (Decree of Justice) needs X chosen as the ability resolves, which
      // mayPayMana does not do: it stays unsupported.
      if (
        parsed.cost !== null &&
        parsed.unsupportedSymbols.length === 0 &&
        (parsed.cost.x ?? 0) === 0
      )
        paidCondition = { kind: 'mayPayMana', cost: parsed.cost };
    }
    if (paidCondition === null) return null;
    body = paidThen[2] as string;
  }
  // "you may move any number of … counters" (Forgotten Ancient) is one choice, zero included: the
  // division is the decline, so it is not also a "use this ability?" prompt.
  let optional =
    paidTransform === null &&
    reflexive === null &&
    paidCondition === null &&
    paidX === null &&
    paidLife === null &&
    body.startsWith('you may ') &&
    // "Do this only once each turn" counts a yes, so there the discard is asked for first.
    (doOnceEachTurn || !RUMMAGE_RE.test(body)) &&
    !CHOICE_IS_DECLINE_RE.test(body) &&
    // Its "if you don't" also answers for a declined cast (Kellan, the Kid).
    !/^you may cast [^;]+; if you don't, /.test(body) &&
    !ASKS_BY_ITSELF_RE.test(body) &&
    !body.startsWith('you may move any number of ');
  if (body.startsWith('you may have ')) {
    optional = true;
    body = body
      .slice('you may have '.length)
      .replace(/^this (creature|artifact|enchantment|land|permanent)\b/, '~')
      .replace(/^(~|it|this [a-z]+) deal\b/, '$1 deals')
      .replace(/^(~|it) become\b/, '$1 becomes')
      .replace(/^(~|it) connive\b/, '$1 connives')
      // "you may have that player lose 1 life" (Suture Priest): the player verb in its
      // third-person form, the same instruction made optional (CR 603.5).
      .replace(
        /^(that player|target player|target opponent|each opponent) (lose|draw|discard|mill|gain|sacrifice|exile|reveal|scry|surveil)\b/,
        '$1 $2s',
      );
  } else if (optional) {
    body = body.slice('you may '.length);
    // "You may draw two cards. If you do, discard a card." (Mask of Memory): accepting the
    // optional draw is what "if you do" asks about, so the follow-up rides on the same yes.
    // Discarding your hand is the same: an empty hand can be discarded too (Byway Barterer).
    const drawThen = body.match(
      /^(draw (?:a card|\w+ cards)(?:, where x is [^.]+)?|discard your hand)\. if you do, (.+)$/,
    );
    if (drawThen !== null) body = `${drawThen[1]}. ${drawThen[2]}`;
    // "You may exile target creature. If you do, create a Gold token." (King Macar): with one
    // target, the ability resolves only while it is legal, so the same yes exiles it.
    const exileThen = body.match(/^(exile target [^.]+)\. if you do, (create [^.]+)\.?$/);
    if (exileThen !== null) body = `${exileThen[1]}. ${exileThen[2]}`;
  }
  // "Whenever ~ deals combat damage to a player, put a chorus counter on it" (Malcolm, Alluring
  // Scoundrel): nothing before "it" could be the creature meant but this one.
  if (
    heads.every((head) => head.when === 'dealsCombatDamageToPlayer' && head.subject.kind === 'self')
  )
    body = body.replace(/^(put (?:an?|\w+) [a-z]+ counters? on )it(?=[.,])/, '$1~');
  body = otherThanSelf(joinedTriggerBody(body));
  const bounded = boundedTargetBody(
    body.replace(/\.$/, ''),
    card,
    heads.every((head) => head.when === 'castsSpell'),
    heads.every((head) => head.when === 'dealsCombatDamageToPlayer'),
  );
  if (bounded.targetsX !== undefined) {
    body = bounded.body;
    // "Whenever this creature dies …, … with lesser mana value" (Scrap Trawler): its own facts are
    // the event object's, so the head names it as one.
    if (bounded.targetsX.kind === 'plus')
      heads = heads.map((head) =>
        'subject' in head && head.subject.kind === 'self'
          ? ({ ...head, subject: { kind: 'permanent', selector: SELF } } as TriggerHead)
          : head,
      );
  }
  const modalBlock = parseModalSpellBlock(body, card);

  // A trigger may declare targets: its controller chooses them as the ability goes on the
  // stack (CR 603.3d), which `placePendingTriggers` surfaces as a decision.
  const targets: TargetSpec[] = [];
  if (modalBlock !== null) targets.push(...modalBlock.targets);
  const alloc: SlotAllocator = (kind, filter, controller, graveyardOwnerScope, extra) => {
    targets.push(
      kind === 'cardInGraveyard'
        ? {
            ...graveyardCardTarget(
              graveyardOwnerScope ?? 'controller',
              filter === undefined ? {} : { filter },
            ),
            ...extra,
          }
        : {
            kind,
            ...(filter !== undefined ? { filter } : {}),
            ...(controller !== undefined ? { controller } : {}),
            ...extra,
          },
    );
    return targets.length - 1;
  };
  // A variable-count slot ("up to two other targets", "any number of target creatures") — see
  // `CountSlotAllocator`. Always allocated after every ordinary slot the same trigger declares,
  // which is what lets `pushTriggerOnStack` keep the ordinary `targets` array dense.
  const allocCount: CountSlotAllocator = (kind, count, controller, filter, extra) => {
    targets.push({
      kind,
      count,
      ...(controller !== undefined ? { controller } : {}),
      ...(filter !== undefined ? { filter } : {}),
      ...extra,
    });
    return targets.length - 1;
  };

  // "it" is only meaningful when the trigger watches an object other than its own source.
  const firstHead = heads[0] as TriggerHead;
  const opts = {
    triggerObject:
      'subject' in firstHead &&
      (firstHead.subject.kind === 'permanent' || namesDamagedCreature(firstHead)),
    selfSubject: heads.every(
      (head) =>
        // A state trigger is about its own source (Dark Depths).
        head.when === 'stateIs' ||
        ('subject' in head && head.subject.kind === 'self' && !namesDamagedCreature(head)),
    ),
    ...(fromGraveyard ? { sourceInGraveyard: true } : {}),
    eventPlayer: heads.every(
      (head) =>
        triggerProvidesEventPlayer(head.when) ||
        ('subjectControllerIsEventPlayer' in head &&
          head.subjectControllerIsEventPlayer === true) ||
        // "Whenever a player taps a land for mana": the player who activated the mana ability.
        (head.when === 'becomesTapped' && 'forMana' in head && head.forMana === true),
    ),
    departedSelf: heads.every(
      (head) =>
        (head.when === 'dies' || head.when === 'leavesBattlefield') &&
        'subject' in head &&
        head.subject.kind === 'self',
    ),
    departedTriggerObject: heads.every(
      (head) =>
        (head.when === 'dies' || head.when === 'leavesBattlefield') &&
        'subject' in head &&
        head.subject.kind === 'permanent' &&
        head.aggregate === undefined,
    ),
    departedToGraveyard: heads.every(
      (head) =>
        'subject' in head &&
        head.subject.kind === 'self' &&
        (head.when === 'dies' ||
          (head.when === 'leavesBattlefield' &&
            'leavesTo' in head &&
            head.leavesTo?.length === 1 &&
            head.leavesTo[0] === 'graveyard')),
    ),
    enchantedPlayerAttacked: heads.every((head) => head.when === 'enchantedPlayerAttacked'),
    castSpellTrigger: heads.every((head) => head.when === 'castsSpell'),
    discardTrigger: heads.every((head) => head.when === 'discardsCard' && head.aggregate !== true),
    targetedTrigger: heads.every((head) => head.when === 'becomesTargeted'),
    subjectController: heads.every(
      (head) =>
        'subjectControllerIsEventPlayer' in head && head.subjectControllerIsEventPlayer === true,
    ),
    diedTriggerObject: heads.every(
      (head) =>
        head.when === 'dies' &&
        'subject' in head &&
        head.subject.kind === 'permanent' &&
        head.aggregate === undefined,
    ),
    attachedDies: heads.every(
      (head) =>
        head.when === 'dies' &&
        'subject' in head &&
        head.subject.kind === 'permanent' &&
        head.subject.selector.kind === 'attachedToSource',
    ),
    allocCount,
    eventGroup: heads.every((head) => 'aggregate' in head && head.aggregate === true),
    ...(heads.every((head) => head.when === 'attackDeclared') ? { attackGroup: true } : {}),
    ...(reflexiveThen === undefined ? {} : { reflexiveThen }),
    ...(paidX === null ? {} : { xBound: true }),
    // Its X counts targets, not an announced number, and nothing else in the body reads it.
    ...(/\bup to x (?:other )?targets?\b/.test(bounded.body) && bounded.targetsX !== undefined
      ? { announcesX: true as const }
      : {}),
    // What "that many" refers back to. A combat-damage head makes it the damage; an aggregate
    // head makes it the number of objects. See `parseCountPhrase`.
    // A life-gain or life-loss head carries its amount the same way ("that much life").
    ...(firstHead.when === 'dealsCombatDamageToPlayer' ||
    firstHead.when === 'dealsCombatDamageToPlayerOrPlaneswalker' ||
    firstHead.when === 'dealsCombatDamageToPlayerOrBattle' ||
    firstHead.when === 'dealsDamage' ||
    firstHead.when === 'dealsCombatDamage' ||
    firstHead.when === 'dealsDamageToOpponent' ||
    firstHead.when === 'dealsDamageToPlayer' ||
    firstHead.when === 'dealtDamage' ||
    firstHead.when === 'dealtDamageBySource' ||
    firstHead.when === 'playerDealtDamage' ||
    firstHead.when === 'gainsLife' ||
    firstHead.when === 'losesLife' ||
    // "Whenever one or more +1/+1 counters are put on a creature you control, ~ deals that much
    // damage": the counters of that kind put on it.
    (firstHead.when === 'countersPut' && 'counter' in firstHead && firstHead.counter !== undefined)
      ? { thatMany: { kind: 'damageDealt' } as Value }
      : 'aggregate' in firstHead && firstHead.aggregate === true
        ? { thatMany: { kind: 'triggerCount' } as Value }
        : {}),
  };

  // A whole-body pattern first: some effects span several sentences that only mean anything
  // together ("look at the top eight … put the rest …", Klauth's mana-then-restriction-then-
  // persistence).
  let effects: Effect[] | null =
    reflexive ??
    paidTransform ??
    (modalBlock === null
      ? (parseBlinkChosenBlock(body, allocCount) ??
        parseExileFaceDownPlayableBlock(
          body,
          alloc,
          heads.every((head) => head.when === 'dealsCombatDamageToPlayer'),
        ) ??
        parseLookAtTopBlock(body, card, opts) ??
        parseExileTopPlayableBlock(
          body,
          knowsX(card, opts) ||
            // The X announced as the permanent was cast (Hugs, Grisly Guardian; CR 107.3m).
            ((card.manaCost ?? '').includes('{X}') &&
              heads.every(
                (head) =>
                  head.when === 'enters' && 'subject' in head && head.subject.kind === 'self',
              )),
          card,
        ) ??
        parseAddManaTriggerBlock(body, card) ??
        parseCreatureGiftBody(body, alloc, card, firstHead.when === 'dealsCombatDamageToPlayer') ??
        parseHellkiteCourserBlock(body, alloc, card) ??
        parseDoublePowerThoseGainBlock(body) ??
        parseDepartedSourceToLibraryBlock(body, heads) ??
        parseResolutionCountBlock(body, line, alloc, card, opts) ??
        parseSacrificeSelfIfYouDoBlock(body, alloc, card, opts) ??
        parseDiscardIfYouDoBlock(body, alloc, card, opts) ??
        parseDoThenBlock(body, alloc, card, opts) ??
        parseForageBlock(body, (text) => parseEffectSentence(text, alloc, card, opts)) ??
        parseSacrificeForPowerBlock(body) ??
        parseExileDepartedSelfIfYouDoBlock(body, alloc, card, opts, heads) ??
        parseCountersThenTheyGainBlock(body, card) ??
        parseExileReturnAtNextEndStepBlock(body, alloc) ??
        parseReanimateHasteExileAtEndStepBlock(body, alloc) ??
        parseTemporaryStayBlock(body, alloc, card) ??
        parseExileWithTimeCountersBlock(body, alloc) ??
        parseRummageBlock(body) ??
        (heads.every(
          (head) => head.when === 'putIntoGraveyardFromAnywhere' && head.aggregate === true,
        )
          ? parseEventCardsToBattlefield(body)
          : null))
      : []);
  if (effects === null) {
    effects = [];
    let lastTarget: number | undefined;
    let lastPlayerTarget: number | undefined;
    for (const [index, sentence] of splitSentences(body).entries()) {
      const slotsBefore = targets.length;
      // A later sentence's "it" may name an object an earlier one made ("create a token. Put a
      // +1/+1 counter on it"), so only the first sentence reads a bare "it" as the source.
      // After a sentence that created a token, "it" is that token (Krenko, Baron of Tin Street:
      // "create a 1/1 … token. It gains haste"), never the trigger's object or the source.
      // A sentence that names its referent first ("If that enchantment is an Aura, … attach it")
      // is left alone; one that opens with a bare "It" right after the token is about the token.
      const afterToken =
        /^it\b/i.test(sentence) && effects.some((effect) => effect.op === 'createToken');
      const sentenceOpts =
        index === 0
          ? opts
          : {
              ...opts,
              // "Put a +1/+1 counter on this creature. It gains deathtouch …" (Agent of the
              // Shadow Thieves): when every earlier sentence acted only on the source, a
              // self-subject head's "it" is still the source.
              selfSubject:
                opts.selfSubject === true &&
                /^it\b/i.test(sentence) &&
                effects.length > 0 &&
                effects.every(actsOnlyOnSource),
              ...(afterToken ? { triggerObject: false, afterToken: true } : {}),
              ...(effects.filter(createsTokens).length === 1 ? { afterCreateToken: true } : {}),
              ...(lastTarget !== undefined
                ? { lastTarget, lastTargetHere: targetStaysOnBattlefield(effects, lastTarget) }
                : {}),
              ...(lastPlayerTarget !== undefined ? { lastPlayerTarget } : {}),
              ...lastMassOpt(effects),
            };
      const parsed = parseEffectSentence(sentence, alloc, card, sentenceOpts);
      if (parsed === null) return null;
      lastTarget = carriedTargetAfter(lastTarget, targets, slotsBefore, parsed);
      lastPlayerTarget = solePlayerTargetSince(targets, slotsBefore);
      appendSentenceEffects(effects, sentence, parsed);
    }
  }
  if (effects.length === 0 && modalBlock === null) return null;
  if (paidCondition !== null) {
    if (modalBlock !== null) return null;
    effects = [{ op: 'conditionalEffect', condition: paidCondition, then: effects, else: [] }];
  }
  if (paidLife !== null) {
    if (modalBlock !== null || targets.length > 0) return null;
    const amount =
      paidLife === 'that much'
        ? (opts.thatMany ?? null)
        : parseDynamicCountValue(paidLife, card, opts);
    if (amount === null) return null;
    effects = [{ op: 'mayPayLifeThen', amount, then: effects }];
  }
  if (paidX !== null) {
    if (modalBlock !== null) return null;
    const max = paidX.max === undefined ? undefined : paidXBound(paidX.max, opts);
    if (max === null) return null;
    effects = [
      { op: 'mayPayXThen', cost: paidX.cost, ...(max === undefined ? {} : { max }), then: effects },
    ];
  }
  // "Do this only once each turn" limits a yes; only a plain optional trigger asks one.
  if (doOnceEachTurn && optional !== true) return null;
  if (fromGraveyard) {
    // The graveyard scans keep no per-turn limit, and offer no modes.
    if (triggersOncePerTurn || doOnceEachTurn || modalBlock !== null) return null;
    if (eventCondition !== undefined || !heads.every(graveyardHeadSupported)) return null;
  }

  // "Target player skips their next untap step. Tap up to five target permanents that player
  // controls." (Yosei): "that player" is another target, which a target can't be limited by here.
  if (
    targets.some((target) => target.controller === 'eventPlayer') &&
    heads.every(
      (head) =>
        !triggerProvidesEventPlayer(head.when) &&
        !('subjectControllerIsEventPlayer' in head) &&
        !('defendingPlayerIsEventPlayer' in head) &&
        !('forMana' in head),
    )
  )
    return null;

  const boundTargets = bounded.targetsX === undefined ? targets : bindBoundToX(targets, effects);
  if (boundTargets === null || (bounded.targetsX !== undefined && modalBlock !== null)) return null;

  return heads.map((head) => ({
    kind: 'triggered' as const,
    trigger: {
      ...head,
      ...(condition !== undefined ? { condition } : {}),
      ...(eventCondition !== undefined ? { eventCondition } : {}),
    } as TriggerSpec,
    optional,
    targets: boundTargets,
    ...(bounded.targetsX === undefined ? {} : { targetsX: bounded.targetsX }),
    effects,
    ...(modalBlock !== null ? { modes: withPrintedModes(modalBlock.modes, line) } : {}),
    ...(triggersOncePerTurn ? { triggersOncePerTurn: true as const } : {}),
    ...(doOnceEachTurn ? { doOnceEachTurn: true as const } : {}),
    ...(fromGraveyard ? { functionsInGraveyard: true as const } : {}),
    description: line,
  }));
}

/** Whether the head's object is the creature dealt the damage, not the card itself. */
const namesDamagedCreature = (head: TriggerHead): boolean =>
  ('objectIsDamaged' in head && head.objectIsDamaged === true) ||
  ('objectIsOpposing' in head && head.objectIsOpposing === true);

/**
 * A trigger's body is read in lower case; the modes a player picks from keep the printed
 * capitals of `line` ("Create a 1/1 white Bird creature token with flying", Aether Channeler).
 */
function withPrintedModes(
  modes: NonNullable<Ability['modes']>,
  line: string,
): NonNullable<Ability['modes']> {
  const lower = line.toLowerCase();
  return {
    ...modes,
    options: modes.options.map((option) => {
      const read = option.description ?? '';
      const at = lower.indexOf(`\u2022 ${read.toLowerCase()}`);
      if (read === '' || at < 0) return option;
      return { ...option, description: line.slice(at + 2, at + 2 + read.length) };
    }),
  };
}

/**
 * "You may discard a card. If you do, draw a card." (Whiskerquill Scribe): the discard is chosen
 * as the ability resolves, and only a card actually discarded draws (CR 608.2c). The choice is
 * the op's own decline, so it is not also a "use this ability?" prompt.
 */
const RUMMAGE_RE = /^you may discard a card\. if you do, draw (a card|two cards|three cards)\.?$/;
export function parseRummageBlock(body: string): Effect[] | null {
  const m = body.match(RUMMAGE_RE);
  if (m === null) return null;
  // "… If you do, draw two cards." (Bitter Reunion): the same op, drawing that many.
  return [
    { op: 'mayDiscardThenDraw', count: m[1] === 'a card' ? 1 : m[1] === 'two cards' ? 2 : 3 },
  ];
}

/** `parseEffectSentenceUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
/**
 * The keywords a pump grants: one ("flying") or a list ("trample, hexproof, and indestructible",
 * Overprotect). Ward and protection carry parameters the grant ops don't, so they refuse.
 */
function pumpKeywords(text: string): KeywordAbility[] | null {
  if (KEYWORD_SET.has(text)) return [text as KeywordAbility];
  const parsed = parseKeywordLine(text);
  if (
    parsed === null ||
    parsed.keywords.length === 0 ||
    parsed.ward !== undefined ||
    parsed.protectionFrom !== undefined
  )
    return null;
  return parsed.keywords;
}

/** "the amount of life you gained" in a life-gain trigger: the amount that fired it. */
function paidXBound(phrase: string, opts: { thatMany?: Value }): Value | null {
  return phrase === 'the amount of life you gained' ? (opts.thatMany ?? null) : null;
}

/** A target phrase as printed after "up to two": its nouns are plural ("nonland permanents"). */
function parsePluralTargetClause(noun: string): ReturnType<typeof parseTargetClause> {
  const singular = noun
    .replace(/\band\/or\b/g, 'or')
    .replace(/\b(creature|artifact|enchantment|land|permanent|planeswalker)s\b/g, '$1');
  return parseTargetClause(noun) ?? parseTargetClause(singular);
}

/** "three", "X" (announced), "twice X" or "five times X" as a value. */
function scaledAmount(
  scale: string | undefined,
  word: string,
  card: OracleCard,
  opts: { xBound?: boolean },
): Value | null {
  const fixed = parseAmount(word);
  const base: Value | null =
    fixed !== null
      ? constant(fixed)
      : word === 'x' && knowsX(card, opts)
        ? { kind: 'xValue' }
        : null;
  if (base === null || scale === undefined) return base;
  const n = scale === 'twice' ? 2 : parseAmount(scale.replace(/ times$/, ''));
  return n === null ? null : { kind: 'times', of: base, n };
}

/** Stands for X while "X target …" is read by the "up to N target …" readings. */
const X_TARGETS = 1_000_000;

/**
 * "Destroy X target artifacts" (By Force), "return up to X target cards from your graveyard"
 * (Divergent Equation): read as "up to N target …", with the slot's bounds set by the X announced
 * with the spell or ability. Undefined when the sentence is not of that form.
 */
function parseXTargetsSentence(
  ...args: Parameters<typeof parseEffectSentenceUntraced>
): Effect[] | null | undefined {
  const [sentence, alloc, card, opts] = args;
  const phrase = /\b(up to )?x (?=(?:other )?targets?\b)/gi;
  const found = [...sentence.matchAll(phrase)];
  if (found.length === 0) return undefined;
  // "… where X is the number of …" is no announced X, and a trigger announces none.
  const allocCount = opts?.allocCount;
  if (found.length > 1 || opts?.announcesX !== true) return null;
  if (allocCount === undefined || /\bwhere x is\b/i.test(sentence)) return null;
  const xTargets = found[0]![1] === undefined ? ('exactly' as const) : ('upTo' as const);
  let marked = false;
  const parsed = parseEffectSentence(sentence.replace(phrase, `up to ${X_TARGETS} `), alloc, card, {
    ...opts,
    allocCount: (kind, count, controller, filter, extra) => {
      if (count.max !== X_TARGETS) return allocCount(kind, count, controller, filter, extra);
      marked = true;
      return allocCount(kind, { min: 0, max: Infinity }, controller, filter, {
        ...extra,
        xTargets,
      });
    },
  });
  return marked ? parsed : null;
}

export function parseEffectSentence(
  ...args: Parameters<typeof parseEffectSentenceUntraced>
): ReturnType<typeof parseEffectSentenceUntraced> {
  if (startsThisTurnTrigger(args[0])) return parseThisTurnTrigger(args[0], args[2]);
  // First: a whole procedure, no part of which means what it says alone.
  const act = parseSorceryAct(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (act !== null) return act;
  // "The next time you would draw a card this turn, … instead" (the Words of enchantments).
  const nextDraw = args[0].match(
    /^the next time you would draw a card this turn, (.+) instead\.?$/i,
  );
  if (nextDraw !== null) {
    let targeted = false;
    const instead = parseEffectSentence(
      nextDraw[1] as string,
      () => {
        targeted = true;
        return 0;
      },
      args[2],
    );
    return instead === null || targeted
      ? null
      : [{ op: 'replaceNextDraw', insteadOfDraw: instead }];
  }
  const repeated = parseRepeatSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (repeated !== null) return repeated;
  const totalled = parseTotalSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (totalled !== null) return totalled;
  const echoed = parseEchoSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (echoed !== null) return echoed;
  const borrowed = parseBorrowedSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (borrowed !== null) return borrowed;
  const oneOff = parseSpellFormSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (oneOff !== null) return oneOff;
  const answered = parseAnswerSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (answered !== null) return answered;
  // A merged "A. If C, B instead." is read as that choice or not at all.
  if (/; if [^,]+, instead /i.test(args[0]))
    return parseInsteadSentence(
      args[0].toLowerCase().replace(/\.$/, ''),
      args[1],
      args[2],
      (clause) => parseConditionClause(clause, args[2]),
      (text, alloc) => parseEffectSentence(text, alloc, args[2], withoutCountSlots(args[3])),
    );
  // "Create twice X 1/1 … tokens" (Pest Infestation), "put twice X stun counters on it"
  // (Procrastinate): the one X in the sentence, doubled.
  const twice = args[0].match(
    /^((?:create|put|you gain|you lose|draw|target player mills)) twice x (.+)$/i,
  );
  if (twice !== null && !/\bx\b/i.test(twice[2] as string) && knowsX(args[2], args[3] ?? {})) {
    const once = parseEffectSentence(
      `${twice[1] as string} X ${twice[2] as string}`,
      args[1],
      args[2],
      args[3],
    );
    if (once === null) return null;
    const { effects, replaced } = bindX(once, { kind: 'times', of: { kind: 'xValue' }, n: 2 });
    return replaced === 1 ? effects : null;
  }
  if (args[0].replace(/\.$/, '').toLowerCase() === REFLEXIVE)
    return args[3]?.reflexiveThen === undefined
      ? null
      : [{ op: 'reflexiveTrigger', then: args[3].reflexiveThen }];
  const grouping = parseGroupTargets(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[3] ?? {},
  );
  if (grouping !== null) return grouping;
  const xTargets = parseXTargetsSentence(...args);
  if (xTargets !== undefined) return xTargets;
  // Read whole and first: a general reading would take part of one of these and leave a slot behind.
  const grouped = parseGroupSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) =>
      parseEffectSentence(text, args[1], args[2], {
        ...args[3],
        ...more,
        ...(more?.lastTarget === undefined ? {} : { lastTargetHere: true }),
      }),
  );
  if (grouped !== null) return grouped;
  const aboutEvent = parseEventFormSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (aboutEvent !== null) return aboutEvent;
  const shared = parseShareSentence(
    args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, ''),
    args[1],
    args[2],
    args[3] ?? {},
    (text, more) => parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
  );
  if (shared !== null) return shared;
  const plain = args[0].toLowerCase().replace(/’/g, "'").replace(/\.$/, '');
  const copied = parseCopyForm(plain, args[1], args[2], args[3] ?? {});
  if (copied !== null) return copied;
  const moment =
    parseTurnabout(plain, args[1]) ??
    parseMomentSentence(plain, args[1], args[2], args[3] ?? {}, (text, more) =>
      parseEffectSentence(text, args[1], args[2], { ...args[3], ...more }),
    );
  if (moment !== null) return moment;
  const optional = parseOptionalTargetSentence(plain, args[3] ?? {});
  if (optional !== null) return optional;
  const lower = args[0].toLowerCase().replace(/’/g, "'");
  // "Its controller investigates" (Fateful Absence): that player creates a Clue (CR 701.16a).
  if (/^its controller investigates\.?$/.test(lower))
    return parseEffectSentence('its controller creates a Clue token', args[1], args[2], args[3]);
  // "If excess damage was dealt to a permanent this way, create that many tapped Treasure
  // tokens" (Bottle-Cap Blast): with no excess, "that many" is zero tokens.
  const excess = lower.match(
    /^if excess damage was dealt to a permanent this way, create that many (.+?)\.?$/,
  );
  if (excess !== null)
    return parseEffectSentence(
      `create a number of ${excess[1] as string} equal to the amount of excess damage dealt this way`,
      args[1],
      args[2],
      args[3],
    );
  // Reveal-until, coin flips, "life total becomes" and "loses all abilities" (linked-sentences.ts).
  const revealUntil = lower.match(
    /^(?:then )?(reveal cards from the top of your library until .+)$/,
  );
  if (revealUntil !== null)
    return parseEffectSentence(`you ${revealUntil[1] as string}`, args[1], args[2], args[3]);
  {
    const bare = lower.replace(/\.$/, '');
    const linked =
      parseCoinFlipSentence(bare, (text) => parseEffectSentence(text, args[1], args[2], args[3])) ??
      parseLifeTotalSentence(bare, args[1], (phrase) =>
        parseDynamicCountValue(phrase, args[2], args[3]),
      ) ??
      parseLoseAbilitiesSentence(bare, args[1], args[2], args[3] ?? {}) ??
      parseFollowUpSentence(bare, args[1], args[2], args[3] ?? {}, (text) =>
        parseEffectSentence(text, args[1], args[2], args[3]),
      );
    if (linked !== null) return linked;
  }
  // "Whenever you cast …, copy it[. You may choose new targets for the copy.]" (Double Vision,
  // Chancellor of Tales): a copy of the spell that was cast, bound to it as the trigger is put on
  // the stack (CR 707.10c). With no new-targets rider the copy keeps the original's targets.
  {
    const castCopy = lower.match(
      /^copy (?:it|that spell)(, choosing new targets for the copy)?\.?$/,
    );
    if (castCopy !== null) {
      if (args[3]?.castSpellTrigger !== true) return null;
      return [
        {
          op: 'copyCastSpell',
          ...(castCopy[1] === undefined ? { keepTargets: true as const } : {}),
        },
      ];
    }
  }
  // "Remove target attacking creature you control from combat and untap it" (Reconnaissance): "it"
  // is that creature, so the whole sentence is read before anything splits it at "and".
  {
    const removal = lower.match(/^remove target (.+?) from combat( and untap it)?\.?$/);
    const clause = removal === null ? null : parseTargetClause(removal[1] as string);
    if (removal !== null && clause?.kind === 'creature')
      return [
        {
          op: 'removeTargetFromCombat',
          target: args[1]('creature', clause.filter, clause.controller),
          ...(removal[2] === undefined ? {} : { untap: true as const }),
        },
      ];
  }
  // "Copy target activated or triggered ability you control. You may choose new targets for the
  // copy." (Strionic Resonator, Kirol): one copy, whose targets may change (CR 707.10c).
  {
    const abilityCopy = lower.match(
      /^copy target (activated or triggered|triggered|activated) ability you control, choosing new targets for the copy\.?$/,
    );
    if (abilityCopy !== null) {
      const stackKind =
        abilityCopy[1] === 'triggered'
          ? 'triggeredAbility'
          : abilityCopy[1] === 'activated'
            ? 'activatedAbility'
            : 'ability';
      const target = args[1]('stackObject', undefined, 'you', undefined, { stackKind });
      return [{ op: 'copyTargetAbility', target, count: 1, newTargets: true }];
    }
  }
  // "Copy target instant or sorcery spell [you control]. [You may choose new targets for the
  // copy.]" (Dual Casting, Drafna): one copy of a spell on the stack (CR 707.10).
  {
    const spellCopy = lower.match(
      /^copy target ([a-z ]+?) spell( you control)?(, choosing new targets for the copy)?\.?$/,
    );
    if (spellCopy !== null) {
      const filter = parseSpellFilter(`${spellCopy[1] as string} spell`, args[2]);
      if (filter === null || filter === ANY_SPELL) return null;
      const target = args[1]('spell', filter, spellCopy[2] === undefined ? undefined : 'you');
      return [
        {
          op: 'copyTargetSpell',
          target,
          ...(spellCopy[3] === undefined ? {} : { newTargets: true as const }),
        },
      ];
    }
  }
  // "You may cast target instant card [with mana value N or less] from your graveyard without
  // paying its mana cost[, exiling it if it would be put into your graveyard]" (Torrential
  // Gearhulk, Goblin Dark-Dwellers; the rider is merged in by the interpreter's text pass).
  const castFromGraveyard = lower.match(
    /^(you may )?cast target (.+?) card(?: with mana value (\d+) or less)? from your graveyard without paying its mana cost(, exiling it if it would be put into your graveyard)?\.?$/,
  );
  if (castFromGraveyard !== null) {
    const typeFilter = parseCardFilterPhrase(castFromGraveyard[2] as string, args[2]);
    // Only spells that are instants or sorceries: a permanent card would need the rider to read
    // "instant or sorcery spell" (Scholar of the Lost Trove), which this doesn't model.
    if (
      typeFilter === null ||
      !/^instant(?: or sorcery)?$|^sorcery$/.test(castFromGraveyard[2] as string)
    ) {
      noteSlotFailure('effect', args[0]);
      return null;
    }
    const filter =
      castFromGraveyard[3] === undefined
        ? typeFilter
        : allOf(typeFilter, manaValueAtMost(Number(castFromGraveyard[3])));
    return [
      {
        op: 'castTargetFromGraveyardFree',
        target: args[1]('cardInGraveyard', filter),
        ...(castFromGraveyard[4] === undefined ? {} : { exileInstead: true as const }),
        // An optional trigger already asked "you may"; a bare sentence asks as it resolves.
        ...(castFromGraveyard[1] === undefined ? {} : { optional: true as const }),
      },
    ];
  }
  // "Target instant or sorcery card in your graveyard gains flashback until end of turn" with
  // its cost equal to its mana cost (Snapcaster Mage) / "Each instant and sorcery card in your
  // graveyard gains flashback …" (Past in Flames).
  const flashback = lower.match(
    /^(target|each) (instant or sorcery|instant and sorcery|instant|sorcery) card in your graveyard gains flashback until end of turn with a flashback cost equal to its mana cost\.?$/,
  );
  if (flashback !== null) {
    const filter = parseCardFilterPhrase(
      (flashback[2] as string).replace(' and ', ' or '),
      args[2],
    );
    if (filter === null) return null;
    return flashback[1] === 'target'
      ? [{ op: 'grantFlashbackUntilEot', target: args[1]('cardInGraveyard', filter) }]
      : [{ op: 'grantFlashbackUntilEotEach', selector: filter }];
  }
  // After a sentence that targeted one player, "that player" / "they" is that player, not the
  // event's: read it only where that referent is honored, and refuse it anywhere else.
  if (args[3]?.lastPlayerTarget !== undefined && /^(?:that player|they)\b/.test(lower)) {
    const bound =
      parsePlayerVerbSentence(lower, args[1], args[2], args[3]) ??
      parseDamageSentence(lower, args[1], args[2], args[3]) ??
      parseInstruction(lower.replace(/\.$/, ''), args[1], args[2], args[3], () => null);
    if (bound === null) noteSlotFailure('effect', args[0]);
    return bound;
  }
  // "For each opponent, destroy up to one target creature that player controls" (Tri-Sentinel,
  // Grasp of Fate): one optional target for each opponent, each limited to that opponent's
  // permanents, chosen as the triggered ability goes on the stack (CR 603.3d). The instruction is
  // read as its one "up to one target … an opponent controls" form, and that slot becomes the
  // `perPlayer` group every `…EachChosen` effect acts on. Validation refuses it outside a
  // triggered ability, the only place it is expanded.
  const perOpponent = lower.match(/^for each opponent, (.+)$/);
  // "For each opponent, create … attacking that opponent" is a token creation, read below.
  const oneEach =
    perOpponent === null
      ? null
      : parseOnePerPlayer(lower.replace(/\.$/, ''), args[2], args[3] ?? {});
  if (oneEach !== null) return oneEach;
  if (perOpponent !== null && !/^create /.test(perOpponent[1] as string)) {
    const opts = args[3];
    const body = perOpponent[1] as string;
    const allocCount = opts?.allocCount;
    if (
      allocCount === undefined ||
      (body.match(/\bthat player controls\b/g) ?? []).length !== 1 ||
      (body.match(/\btarget\b/g) ?? []).length !== 1 ||
      !/\bup to one target\b/.test(body) ||
      /\b(?:that player|they|their|its controller)\b/.test(
        body.replace(/\bthat player controls\b/, ''),
      )
    ) {
      noteSlotFailure('effect', args[0]);
      return null;
    }
    let slots = 0;
    let ok = true;
    const parsed = parseEffectSentence(
      body.replace(/\bthat player controls\b/, 'an opponent controls'),
      () => {
        ok = false;
        return -1;
      },
      args[2],
      {
        ...opts,
        allocCount: (kind, count, controller, filter) => {
          slots++;
          if (count.min !== 0 || count.max !== 1 || controller !== 'opponent') ok = false;
          // A spell's targets are announced together, no two of them one player's (Mass Mutiny).
          const slot =
            args[2].types.includes('Instant') || args[2].types.includes('Sorcery')
              ? allocCount(kind, { min: 0, max: EVERY_OPPONENT }, controller, filter, {
                  differentControllers: true,
                })
              : allocCount(kind, count, controller, filter, { perPlayer: true });
          if (slot < 0) ok = false;
          return slot;
        },
      },
    );
    if (parsed === null || !ok || slots !== 1) {
      noteSlotFailure('effect', args[0]);
      return null;
    }
    return parsed;
  }
  const combatRule = parseCombatRuleSentence(lower.replace(/\.$/, ''), args[1], args[2]);
  if (combatRule !== null) return combatRule;
  // "Until end of turn, target creature gets +1/+0 and gains indestructible" (Armor of Shadows):
  // the fronted duration says the same as the trailing one. Only a plain gets/gains instruction
  // is moved; a granted ability in quotes or a delayed trigger keeps its own reading.
  const frontedDuration = lower.match(/^until end of turn, ([^"]+? (?:gets?|gains?) [^"]+?)\.?$/);
  if (
    frontedDuration !== null &&
    !/\b(?:whenever|until|when)\b/.test(frontedDuration[1] as string)
  ) {
    // "… gets +X/+X, where X is …" (Treeguard Duo) keeps its definition last.
    const [action, defined] = (frontedDuration[1] as string).split(/(?=, where x is )/);
    return parseEffectSentence(
      `${action as string} until end of turn${defined ?? ''}`,
      args[1],
      args[2],
      args[3],
    );
  }
  // "You may have it deal 1 damage to any target" (Goblin Arsonist): the choice is the trigger's.
  const haveIt = lower.match(/^have (?:it|~) deal (.+)$/);
  if (haveIt !== null)
    return parseEffectSentence(`it deals ${haveIt[1] as string}`, args[1], args[2], args[3]);
  // "At the beginning of each player's draw step, that player draws an additional card"
  // (Spiteful Visions): "additional" only sets it apart from the draw step's own draw (CR 504.1);
  // the instruction is an ordinary draw.
  const additional = lower.match(/^(.*\bdraws?) (an|two|three) additional (cards?)\.?$/);
  if (additional !== null) {
    const count = additional[2] === 'an' ? 'a' : (additional[2] as string);
    const rewritten = `${additional[1] as string} ${count} ${additional[3] as string}`;
    return parseEffectSentence(rewritten, args[1], args[2], args[3]);
  }
  // "For each nontoken creature destroyed this way, you create a tapped Treasure token" (Blood
  // Money): the same instruction as "you create … for each …", with the count fronted.
  // "For each spell you've cast this turn, create …" (Murmuration): the same.
  const fronted = lower.match(
    /^for each ([^,]+ destroyed this way|spell you've cast this turn|aura and equipment attached to ~), (.+)$/,
  );
  if (fronted !== null) {
    const rewritten = `${fronted[2] as string} for each ${fronted[1] as string}`;
    return parseEffectSentence(rewritten, args[1], args[2], args[3]);
  }
  // A tempting offer's reward may itself be "you draw a card and you create …" (Tempt with
  // Bunnies): both halves are for each opponent who took it, so read it before any "and" split.
  if (/; for each opponent who does, /.test(lower))
    return parseTemptingOffer(lower.replace(/\.$/, ''), (text) =>
      parseEffectSentence(text, args[1], args[2], args[3]),
    );
  // "Exile target creature you control, then return that card …; it gains …" is one target too.
  const blinked = parseBlinkFollowUp(lower.replace(/\.$/, ''), args[2], (text, more) =>
    parseEffectSentence(text, args[1], args[2], {
      ...args[3],
      ...more,
      ...(more?.lastTarget === undefined ? {} : { lastTargetHere: true }),
    }),
  );
  if (blinked !== null) return blinked;
  // "Target player draws three cards, then discards three cards" (Cephalid Coliseum) has one
  // target. Splitting it at ", then" first would allocate a slot for a half that can't stand alone.
  const oneTarget = /^target (?:player|opponent) .+, then /.test(lower)
    ? parsePlayerVerbSentence(lower, args[1], args[2], args[3] ?? {})
    : null;
  const plainLower = lower.replace(/\.$/, '');
  const result =
    oneTarget ??
    parseEffectSentenceUntraced(...args) ??
    parsePlayerVerbSentence(lower, args[1], args[2], args[3] ?? {}) ??
    parseDamageSentence(lower, args[1], args[2], args[3] ?? {}) ??
    parseBatch4Forms(lower, args[1], args[2], args[3] ?? {}) ??
    parseMassEffect(plainLower, args[1], args[2], args[3] ?? {}) ??
    parseStackTargetSentence(plainLower, args[1], args[2]) ??
    parseActivatedSentence(plainLower, args[1], args[2], args[3] ?? {}, (text) =>
      parseEffectSentence(text, args[1], args[2], args[3]),
    ) ??
    parseOneShotSentence(plainLower, args[1], args[2], args[3] ?? {}) ??
    parseSetMechanicSentence(plainLower, args[1], args[2], args[3] ?? {}, (text) =>
      parseReflexiveAbility(text, args[2]),
    ) ??
    parseCounterListSentence(plainLower, args[1], args[2]) ??
    parseDoublePower(plainLower, args[1], args[2], args[3] ?? {}, (text, alloc, card) =>
      parseEffectSentence(text, alloc, card, args[3]),
    ) ??
    parseSharedChoice(plainLower, args[2], args[3] ?? {}, (text) =>
      parseEffectSentence(text, args[1], args[2], args[3]),
    ) ??
    parseEachPlayerSentence(plainLower, args[2], args[3] ?? {}, (text) =>
      parseEffectSentence(text, args[1], args[2], args[3]),
    ) ??
    parseInstruction(plainLower, args[1], args[2], args[3] ?? {}, (text) =>
      parseEffectSentence(text, args[1], args[2], args[3]),
    ) ??
    parseChoiceSentence(
      plainLower,
      args[1],
      args[2],
      args[3] ?? {},
      (text) => parseEffectSentence(text, args[1], args[2], args[3]),
      (clause) => parseConditionClause(clause, args[2]),
    ) ??
    parseGainedAbilitySentence(plainLower, args[1], args[2], args[3] ?? {}, (text, target) =>
      parseEffectSentence(text, args[1], args[2], {
        ...args[3],
        ...(target === undefined ? {} : { lastTarget: target, lastTargetHere: true }),
      }),
    ) ??
    parseTrailingCondition(plainLower, args) ??
    parseVillainousChoice(plainLower, args[1], args[3] ?? {}, (text, theirs) =>
      withoutTargets((refuse) =>
        parseEffectSentence(text, refuse, args[2], theirs ? {} : { eventPlayer: true }),
      ),
    ) ??
    parseVoteSentence(plainLower, args[0], (text, votes) =>
      withoutTargets((refuse) =>
        parseEffectSentence(text, refuse, args[2], { ...args[3], xBound: votes }),
      ),
    ) ??
    parseTemporarySentence(
      plainLower,
      args[1],
      args[2],
      args[3] ?? {},
      (text, lastTarget) =>
        parseEffectSentence(text, args[1], args[2], {
          ...args[3],
          ...(lastTarget === undefined ? {} : { lastTarget, lastTargetHere: true }),
        }),
      parseGrantedKeywordList,
    ) ??
    parseTriggerBodySentence(plainLower, args[1], args[2], args[3] ?? {}, (text) =>
      parseEffectSentence(text, args[1], args[2], args[3]),
    ) ??
    parsePairedSentence(plainLower, args[1], args[2], args[3] ?? {}, (text, more) =>
      parseEffectSentence(text, args[1], args[2], {
        ...args[3],
        ...more,
        ...(more?.lastTarget === undefined ? {} : { lastTargetHere: true }),
      }),
    ) ??
    parseSpellXSentence(plainLower, args) ??
    parsePileSentence(plainLower, args[1], args[2], args[3] ?? {}, (text, more) =>
      parseEffectSentence(text, args[1], args[2], {
        ...args[3],
        ...more,
        ...(more?.lastTarget === undefined ? {} : { lastTargetHere: true }),
      }),
    ) ??
    parseCharacteristicSentence(...args) ??
    parseBecomesCopySentence(...args) ??
    parseAmountForm(...args);
  if (result === null) noteSlotFailure('effect', args[0]);
  return result;
}

/** A sentence naming "mana value X", read with that X as the one announced for the spell. */
function parseSpellXSentence(
  s: string,
  args: Parameters<typeof parseEffectSentence>,
): Effect[] | null {
  const marked = markSpellX(s, args[2]);
  return marked === null ? null : parseEffectSentence(marked, args[1], args[2], args[3]);
}

/** The same reading context without variable-count target slots. */
function withoutCountSlots<T extends { allocCount?: unknown }>(opts: T | undefined): T | undefined {
  if (opts === undefined) return undefined;
  const { allocCount: _allocCount, ...rest } = opts;
  return rest as T;
}

/**
 * Short sentence shapes over existing ops (EDHREC plan Phase 4 batch 4), tried only once the
 * sentence-level parse fails.
 */
function parseBatch4Forms(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: {
    selfSubject?: boolean;
    departedSelf?: boolean;
    sourceInGraveyard?: boolean;
    allocCount?: CountSlotAllocator;
  },
): Effect[] | null {
  // "Each player sacrifices a creature of their choice" (Fleshbag Marauder): APNAP choices, then
  // every chosen creature is sacrificed at once (CR 101.4).
  if (/^each player sacrifices a creature(?: of their choice)?$/.test(s)) {
    return [{ op: 'sacrificeEachPlayer', count: 1, filter: 'creature' }];
  }
  // "Each player sacrifices a nontoken creature of their choice" (Accursed Marauder), "… a
  // creature or planeswalker of their choice" (Demon's Disciple): the same edict, filtered.
  {
    const m = s.match(/^each player sacrifices an? (.+?) of their choice$/);
    const filter = m === null ? null : parseEdictFilter(m[1] as string, card);
    if (filter !== null) return [{ op: 'sacrificeEachPlayer', count: 1, filter }];
  }
  // "Target creature you control gains shroud until end of turn" (Sylvan Safekeeper) / "another
  // target creature you control gains indestructible until end of turn" (Selfless Savior): any
  // creature target the target grammar reads, one grant per keyword.
  {
    const m = s.match(/^(another )?target (.+?) gains ([a-z ,]+) until end of turn$/);
    const clause = m === null ? null : parseTargetClause(`${m[1] ?? ''}${m[2] as string}`);
    const listed = m === null ? null : parseKeywordLine(m[3] as string);
    if (
      m !== null &&
      clause !== null &&
      // "another target Dinosaur you control" (Wayta's kin): a creature type alone reads as a
      // permanent with that subtype, which is the same object the printed text names.
      (clause.kind === 'creature' ||
        (clause.kind === 'permanent' && namesSubtype(clause.filter))) &&
      listed !== null &&
      listed.keywords.length > 0 &&
      listed.ward === undefined &&
      listed.protectionFrom === undefined
    ) {
      const target = alloc(clause.kind, clause.filter, clause.controller);
      return listed.keywords.map((keyword) => ({ op: 'grantKeywordUntilEot', target, keyword }));
    }
    // "another target creature you control gains haste and myriad until end of turn" (Duke Ulder
    // Ravengard): myriad is a triggered ability, granted to that object until end of turn.
    const myriad = m === null ? null : splitMyriadGrant(m[3] as string);
    if (
      m !== null &&
      clause !== null &&
      myriad !== null &&
      (clause.kind === 'creature' || (clause.kind === 'permanent' && namesSubtype(clause.filter)))
    ) {
      const target = alloc(clause.kind, clause.filter, clause.controller);
      const out: Effect[] = myriad.keywords.map((keyword) => ({
        op: 'grantKeywordUntilEot',
        target,
        keyword,
      }));
      for (let i = 0; i < myriad.myriad; i++)
        out.push({ op: 'grantAbilityUntilEot', target, ability: myriadAbility() });
      return out;
    }
  }
  // "When this land enters, target creature an opponent controls doesn't untap during its
  // controller's next untap step." (Skyline Cascade)
  {
    const m = s.match(/^target (.+?) doesn't untap during its controller's next untap step$/);
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    if (clause !== null && (clause.kind === 'creature' || clause.kind === 'permanent'))
      return [
        { op: 'skipNextUntapTarget', target: alloc(clause.kind, clause.filter, clause.controller) },
      ];
  }
  // "At the beginning of the end step, if no creatures are on the battlefield, sacrifice this
  // enchantment." (Pestilence): the source itself, only while its controller still controls it
  // (CR 701.21a). A spell is never on the battlefield, so it has no such sentence.
  if (
    /^sacrifice (?:~|this (?:artifact|creature|enchantment|land|permanent))$/.test(s) &&
    !card.types.some((type) => type === 'Instant' || type === 'Sorcery')
  )
    return [{ op: 'sacrifice', target: 'source' }];
  // "At the beginning of the end step, exile this creature.": the source while it is still that
  // permanent; an ability of its own departure has nothing left on the battlefield to exile.
  if (
    /^exile (?:~|this (?:artifact|creature|enchantment|land|permanent))$/.test(s) &&
    opts.departedSelf !== true &&
    opts.sourceInGraveyard !== true &&
    !card.types.some((type) => type === 'Instant' || type === 'Sorcery')
  )
    return [{ op: 'exileSource' }];
  // Populate (CR 701.36): copy a creature token you control, chosen on resolution.
  if (s === 'populate') return [{ op: 'populate' }];
  // "At the beginning of your upkeep, sacrifice a creature other than this creature." (Demonic
  // Taskmaster): the controller sacrifices one permanent of theirs matching the noun, chosen on
  // resolution; with none, nothing happens.
  {
    const m = s.match(
      /^sacrifice (another|an?) ([a-z -]+?)( other than (?:~|this (?:artifact|creature|enchantment|permanent)))?$/,
    );
    if (m !== null) {
      const parsed = parseSubject(m[2] as string, card);
      const other = m[1] === 'another' || m[3] !== undefined;
      if (parsed !== null && !(other && card.types.some((t) => t === 'Instant' || t === 'Sorcery')))
        return [
          {
            op: 'sacrificeOneThen',
            selector: other ? allOf(parsed, OTHER, YOURS) : allOf(parsed, YOURS),
            then: [],
          },
        ];
    }
  }
  // "Creatures your opponents control can't block this turn." (Hazardous Blast), "Creatures
  // without flying can't block this turn." (Fire of Orthanc): a rule for the turn (CR 611.2c).
  {
    const m = s.match(/^(creatures(?: .+)?) can't block this turn$/);
    const selector = m === null ? null : parseSubject(m[1] as string, card);
    if (selector !== null) return [{ op: 'cantBlockThisTurnRule', selector }];
  }
  // "Target creature can't attack or block this turn" (Endbringer).
  {
    const m = s.match(/^target (.+?) can't attack or block this turn$/);
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    if (clause?.kind === 'creature')
      return [
        {
          op: 'cantAttackOrBlockThisTurn',
          target: alloc('creature', clause.filter, clause.controller),
        },
      ];
  }
  // "Remove all counters from target permanent" (Vampire Hexmage).
  {
    const m = s.match(/^remove all counters from target (.+)$/);
    const clause = m === null ? null : parseTargetClause(m[1] as string);
    if (clause !== null && (clause.kind === 'creature' || clause.kind === 'permanent'))
      return [
        { op: 'removeAllCounters', target: alloc(clause.kind, clause.filter, clause.controller) },
      ];
  }
  // "Exchange your life total with this creature's toughness" (Tree of Redemption, Perdition).
  {
    const m = s.match(
      /^exchange (?:your|target (opponent|player)'s) life total with (?:this creature|~)'s toughness$/,
    );
    if (m !== null)
      return s.startsWith('exchange your')
        ? [{ op: 'exchangeLifeWithToughness' }]
        : [
            {
              op: 'exchangeLifeWithToughness',
              target: alloc('player', undefined, m[1] === 'opponent' ? 'opponent' : undefined),
            },
          ];
  }
  if (/^exchange your life total with (?:this creature|~)'s power$/.test(s))
    return [{ op: 'exchangeLifeWithToughness', stat: 'power' }];
  // "Exchange life totals with target opponent" (Magus of the Mirror).
  {
    const m = s.match(/^exchange life totals with target (opponent|player)$/);
    if (m !== null)
      return [
        {
          op: 'exchangeLifeTotals',
          target: alloc('player', undefined, m[1] === 'opponent' ? 'opponent' : undefined),
        },
      ];
    if (s === 'two target players exchange life totals' && opts.allocCount !== undefined) {
      const targetSlot = opts.allocCount('player', { min: 2, max: 2 });
      return targetSlot < 0 ? null : [{ op: 'exchangeChosenLifeTotals', targetSlot }];
    }
  }
  // "You may tap or untap target artifact, creature, or land." (Twiddle, Twitch): the choice is
  // made on resolution; "you may" adds leaving it as it is.
  {
    const m = s.match(/^(you may )?tap or untap (another )?target (.+)$/);
    const clause = m === null ? null : parseTargetClause(`${m[2] ?? ''}${m[3] as string}`);
    if (m !== null && clause !== null && clause.kind !== 'player' && clause.kind !== 'spell') {
      const target = alloc(clause.kind, clause.filter, clause.controller);
      return [
        {
          op: 'chooseOne',
          options: [
            { effects: [{ op: 'tapTarget', target }], description: 'Tap it' },
            { effects: [{ op: 'untapTarget', target }], description: 'Untap it' },
            ...(m[1] === undefined ? [] : [{ effects: [], description: 'Leave it as it is' }]),
          ],
        },
      ];
    }
  }
  // "Destroy target nonland permanent and all other permanents with the same name as that
  // permanent" (Maelstrom Pulse), "Return … to their owners' hands" (Echoing Truth), "Target
  // creature and all other creatures with the same name as that creature get +2/+2 until end of
  // turn" (Echoing Courage): the target and the others matching the noun share one event.
  {
    const m =
      s.match(
        /^(destroy|return) target (.+?) and all other (creatures|permanents) with the same name as that (?:creature|permanent)( to their owners' hands)?$/,
      ) ??
      s.match(
        /^()target (.+?) and all other (creatures|permanents) with the same name as that (?:creature|permanent) get ([+-]\d+)\/([+-]\d+) until end of turn$/,
      );
    const clause = m === null ? null : parseTargetClause(m[2] as string);
    const verb = m?.[1];
    if (
      m !== null &&
      clause !== null &&
      clause.kind !== 'player' &&
      clause.kind !== 'spell' &&
      (verb === 'destroy' ? m[4] === undefined : verb === 'return' ? m[4] !== undefined : true)
    ) {
      const target = alloc(clause.kind, clause.filter, clause.controller);
      const sameNameAlso = m[3] as 'creatures' | 'permanents';
      if (verb === 'destroy') return [{ op: 'destroy', target, sameNameAlso }];
      if (verb === 'return') return [{ op: 'returnToHand', target, sameNameAlso }];
      return [
        {
          op: 'pumpUntilEot',
          target,
          power: constant(Number(m[4])),
          toughness: constant(Number(m[5])),
          sameNameAlso,
        },
      ];
    }
  }
  // "Untap target Forest" (Arbor Elf) / "Tap target permanent" / "untap target legendary
  // permanent" (Minamo): any target noun the target grammar reads, never a player.
  {
    // "Tap target creature an opponent controls and put a stun counter on it" (Grappling Kraken):
    // the same object gets the counters right after (CR 122.1d makes a stun counter matter).
    const m = s.match(
      /^(untap|tap) (another )?target (.+?)(?: and put (\w+) ([a-z0-9+/-]+) counters? on it)?$/,
    );
    const clause = m === null ? null : parseTargetClause(`${m[2] ?? ''}${m[3] as string}`);
    if (m !== null && clause !== null && clause.kind !== 'player' && clause.kind !== 'spell') {
      const count = m[4] === undefined ? null : parseAmount(m[4]);
      if (m[4] !== undefined && count === null) return null;
      const target = alloc(clause.kind, clause.filter, clause.controller);
      const tap: Effect = { op: m[1] === 'untap' ? 'untapTarget' : 'tapTarget', target };
      if (count === null) return [tap];
      return [tap, { op: 'putCounters', target, counter: m[5] as string, count }];
    }
  }
  // "When this Equipment enters, attach it to target creature you control" (Maul of the
  // Skyclaves): "it" is the entering Equipment itself (CR 301.5).
  if (
    opts.selfSubject === true &&
    card.subtypes.includes('Equipment') &&
    s === 'attach it to target creature you control'
  ) {
    return [{ op: 'attachSelfTo', target: alloc('creature', undefined, 'you') }];
  }
  return null;
}

/**
 * The amount forms of `amount-forms.ts`, tried only once the sentence itself did not parse:
 * "…, where X is V", "<verb> … equal to V" and "<effect> for each N". The wrapped sentence is
 * parsed with an ordinary amount, which is then replaced by the counted value.
 */
/**
 * A counter count: a number word, or "that many" when the trigger head names what it refers back
 * to (the life gained, the combat damage dealt, how many objects an aggregate event had). Without
 * a referent "that many" is unparsed, never guessed.
 */
/**
 * What an edict lets each player sacrifice: "a nontoken creature", "a creature or planeswalker"
 * (either type, CR 701.21a).
 */
function parseEdictFilter(phrase: string, card: OracleCard): Selector | null {
  const parts = phrase.split(/,? or |, /);
  const selectors = parts.map((part) => parseMassSubject(part, card));
  if (selectors.some((selector) => selector === null)) return null;
  return selectors.length === 1 ? (selectors[0] as Selector) : anyOf(...(selectors as Selector[]));
}

function thatManyOrAmount(word: string, thatMany: Value | undefined): Value | number | null {
  if (word === 'that many') return thatMany ?? null;
  return parseAmount(word);
}

/**
 * A counter count: a number, "that many", or an "X" the clause knows (a surrounding "where X is",
 * or an instant's or sorcery's announced X; `knowsX`).
 */
/** Whether a target filter names a subtype at its top level or inside an `allOf`. */
function namesSubtype(selector: Selector | undefined): boolean {
  if (selector === undefined) return false;
  if (selector.kind === 'subtype' || selector.kind === 'isCommander') return true;
  return selector.kind === 'allOf' && selector.of.some((part) => namesSubtype(part));
}

function counterCount(
  word: string,
  opts: { thatMany?: Value; xBound?: boolean },
  card: OracleCard,
): Value | number | null {
  if (word === 'x') return knowsX(card, opts) ? { kind: 'xValue' } : null;
  return thatManyOrAmount(word, opts.thatMany);
}

/**
 * "You lose life equal to that creature's toughness" (Vendetta), "where X is that spell's mana
 * value" (Access Denied): a number of the previous sentence's one target, last known if that
 * sentence moved it (CR 608.2h). A bare "its" in a sentence whose own subject is an object
 * ("~ deals damage equal to its power") is that object's, so only the other sentences read it.
 */
function lastTargetValue(
  body: string,
  phrase: string,
  opts: { lastTarget?: number; lastSpellTarget?: number },
): Value | null {
  const m = phrase.match(
    /^(its|that (?:creature|artifact|enchantment|land|permanent|spell)'s) (power|toughness|mana value)$/,
  );
  if (m === null) return null;
  if (m[1] === 'its' && !/^(?:you|create|draw|gain|its controller|each)\b/.test(body)) return null;
  const spell = m[1] === "that spell's" || (m[1] === 'its' && opts.lastTarget === undefined);
  const target = spell ? opts.lastSpellTarget : opts.lastTarget;
  if (target === undefined || (spell && m[2] !== 'mana value')) return null;
  return {
    kind:
      m[2] === 'power'
        ? 'powerOfTarget'
        : m[2] === 'toughness'
          ? 'toughnessOfTarget'
          : 'manaValueOfTarget',
    target,
  };
}

function parseAmountForm(
  ...args: Parameters<typeof parseEffectSentenceUntraced>
): ReturnType<typeof parseEffectSentenceUntraced> {
  const [sentence, alloc, card, opts] = args;
  const s = sentence.toLowerCase().replace(/’/g, "'");
  // A card that announces no X still reads "x" in the wrapped sentence: X is defined right here.
  const withX: OracleCard = (card.manaCost ?? '').includes('{X}')
    ? card
    : { ...card, manaCost: `{X}${card.manaCost ?? ''}` };
  const bound = (body: string, valuePhrase: string): Effect[] | null => {
    const value =
      lastTargetValue(body, valuePhrase, opts ?? {}) ??
      // "where X is the number of colors that spell is" (Mana Cannons): the cast spell, kept on
      // the trigger as cast.
      (opts?.castSpellTrigger === true && valuePhrase === 'the number of colors that spell is'
        ? { kind: 'spellColorCount' as const }
        : null) ??
      parseDynamicCountValue(valuePhrase, card, {
        ...opts,
        // "Deals X damage to that player, where X is the number of cards in their hand" (Viseling).
        eventPlayerHand:
          opts?.eventPlayer === true && /\bthat player\b/.test(body) && !/\btarget\b/.test(body),
      });
    if (value === null) return null;
    // This X is the phrase's, not one the spell or ability announces.
    const { announcesX: _announced, ...rest } = opts ?? {};
    const parsed = parseEffectSentence(body, alloc, withX, { ...rest, xBound: true });
    if (parsed === null) return null;
    const { effects, replaced } = bindX(parsed, value);
    return replaced > 0 ? effects : null;
  };
  const where = s.match(/^(.+), where x is (.+)$/);
  if (where !== null) return bound(where[1] as string, where[2] as string);
  // "You get an amount of {E} equal to its mana value" (Electrosiphon).
  const energy = s.match(/^you get an amount of \{e\} equal to (.+)$/);
  if (energy !== null) {
    const amount =
      lastTargetValue('you', energy[1] as string, opts ?? {}) ??
      parseDynamicCountValue(energy[1] as string, card, opts);
    return amount === null ? null : [{ op: 'gainEnergy', amount }];
  }
  // "you may gain life equal to …" (Orchard Warden) arrives without its "you may".
  const equal = rewriteEqualTo(s.replace(/^gain life equal/, 'you gain life equal'));
  if (equal !== null) return bound(equal.body, equal.value);
  // "Target creature gets +1/+1 until end of turn for each creature you control" (Friendly
  // Neighborhood) is a +X/+X pump, X being the count.
  const pump = s.match(/^(target .+?) gets \+1\/\+1 until end of turn for each (.+)$/);
  if (pump !== null)
    return bound(
      `${pump[1] as string} gets +x/+x until end of turn`,
      `the number of ${pump[2] as string}`,
    );
  // "investigate once for each opponent who …" (Wojek Investigator).
  const forEach = s.replace(/^investigate once /, 'investigate ').match(/^(.+?) for each (.+)$/);
  if (forEach !== null && !/\bfor each\b/.test(forEach[2] as string)) {
    // "They lose 1 life for each spell they've cast this turn" (Rug of Smothering): the player
    // whose cast triggered it, whom the subject names again.
    const per: Value | null =
      forEach[2] === "spell they've cast this turn"
        ? opts?.eventPlayer === true && /^(?:they|that player)\b/.test(forEach[1] as string)
          ? { kind: 'spellsCastThisTurn', player: 'eventPlayer' }
          : null
        : parseForEachCount(forEach[2] as string, card);
    if (per === null) return null;
    const parsed = parseEffectSentence(forEach[1] as string, alloc, card, opts);
    return parsed === null ? null : scaleByCount(parsed, per);
  }
  return null;
}

/**
 * "This land becomes a 2/2 creature with all creature types until end of turn that's still a land"
 * (Mutavault), "creatures you control have base power and toughness X/X until end of turn"
 * (Biomass Mutation), "target creature loses all abilities until end of turn": what the subject
 * becomes is read by `parseCharacteristicPredicates`; this reads the subject and the duration.
 */
function parseCharacteristicSentence(
  ...args: Parameters<typeof parseEffectSentenceUntraced>
): ReturnType<typeof parseEffectSentenceUntraced> {
  const [sentence, alloc, card, opts = {}] = args;
  let s = sentence.toLowerCase().replace(/’/g, "'").replace(/\.$/, '');
  let duration: 'untilYourNextTurn' | 'permanent' | undefined = 'permanent';
  const fronted = s.match(/^until (end of turn|your next turn), (.+)$/);
  if (fronted !== null) {
    duration = fronted[1] === 'end of turn' ? undefined : 'untilYourNextTurn';
    s = fronted[2] as string;
  } else {
    // The quoted ability's own "until end of turn" is not this effect's duration.
    const outside = s.replace(/"[^"]*"/g, (quote) => '_'.repeat(quote.length));
    const at = outside.indexOf(' until end of turn');
    if (at >= 0) {
      duration = undefined;
      s = s.slice(0, at) + s.slice(at + ' until end of turn'.length);
    }
  }
  // "Then you may have it become a 0/0 Elemental creature until end of turn" (Crawling Barrens):
  // the choice is made as the ability resolves.
  const may = s.match(/^(?:then )?you may have it become (.+)$/);
  if (may !== null) {
    if (
      duration !== undefined ||
      opts.lastTarget !== undefined ||
      opts.triggerObject === true ||
      card.types.includes('Instant') ||
      card.types.includes('Sorcery')
    )
      return null;
    const become = parseCharacteristicSentence(
      `~ becomes ${may[1] as string} until end of turn`,
      alloc,
      card,
      opts,
    );
    return become === null
      ? null
      : [
          {
            op: 'chooseOne',
            options: [
              { effects: become, description: `Have it become ${may[1] as string}` },
              { effects: [], description: 'Leave it as it is' },
            ],
          },
        ];
  }
  const lastingFor = duration === undefined ? {} : { duration };
  const isSpell = card.types.includes('Instant') || card.types.includes('Sorcery');
  // "Switch target creature's power and toughness until end of turn" (Twisted Image): layer 7e,
  // after every other change to them (CR 613.4d).
  const switched = s.match(
    /^switch (?:(.+)'s power and toughness|the power and toughness of (each of any number of target creatures))$/,
  );
  if (switched !== null) {
    if (duration !== undefined) return null;
    const changes: CharacteristicChange[] = [
      { op: { layer: 7, sublayer: 'e', switchPowerToughness: true } },
    ];
    if (switched[2] !== undefined)
      return opts.allocCount === undefined
        ? null
        : [
            {
              op: 'changeCharacteristics',
              targetSlot: opts.allocCount('creature', { min: 0, max: Infinity }),
              changes,
            },
          ];
    const whose = switched[1] as string;
    if (/^(?:~|this creature)$/.test(whose))
      return isSpell ? null : [{ op: 'changeCharacteristics', target: 'source', changes }];
    const clause = whose.startsWith('target ')
      ? parseTargetClause(whose.slice('target '.length))
      : null;
    return clause?.kind !== 'creature'
      ? null
      : [
          {
            op: 'changeCharacteristics',
            target: alloc(clause.kind, clause.filter, clause.controller),
            changes,
          },
        ];
  }
  // "This creature's base power becomes equal to the number of Towns you control" (PuPu UFO): the
  // count is taken once, as the ability resolves (CR 608.2h).
  const basePower = s.match(/^(?:~|this creature)'s base power becomes equal to (.+)$/);
  if (basePower !== null) {
    const power = isSpell ? null : parseDynamicCountValue(basePower[1] as string, card);
    return power === null
      ? null
      : [
          {
            op: 'changeCharacteristics',
            target: 'source',
            changes: [{ op: { layer: 7, sublayer: 'b', setPower: power } }],
            ...lastingFor,
          },
        ];
  }
  const m = s.match(
    /^(.+?) ((?:becomes?|loses? all abilities|(?:has|have) base power|gains? all creature types)\b.*)$/,
  );
  if (m === null) return null;
  const changes = parseCharacteristicPredicates(m[2] as string, {
    xAllowed: knowsX(card, opts),
    quoted: (text) => parseGainedAbility(text, card, opts),
    printed: card.oracleText,
  });
  if (changes === null) return null;
  const lasting = lastingFor;
  const subject = m[1] as string;
  const on = (target: EffectRef): Effect[] => [
    { op: 'changeCharacteristics', target, changes, ...lasting },
  ];
  if (
    /^(?:~|this (?:land|artifact|creature|enchantment|equipment|vehicle|permanent))$/.test(subject)
  )
    return isSpell ? null : on('source');
  if (subject === 'it' || subject === 'that creature') {
    if (opts.lastTarget === undefined || opts.lastTargetHere !== true) return null;
    return on(opts.lastTarget);
  }
  const target = subject.match(/^(another )?target (.+)$/);
  if (target !== null) {
    const clause = parseTargetClause(`${target[1] ?? ''}${target[2] as string}`);
    if (
      clause === null ||
      clause.kind === 'player' ||
      clause.kind === 'spell' ||
      clause.kind === 'cardInGraveyard'
    )
      return null;
    return on(alloc(clause.kind, clause.filter, clause.controller));
  }
  // "Creatures target player controls lose all abilities" (Sudden Spoiling), "each creature target
  // opponent controls" (Curious Colossus): one player is the target, the creatures are not.
  const theirs = subject.match(/^(?:each )?(creatures?) target (player|opponent) controls$/);
  if (theirs !== null)
    return [
      {
        op: 'changeCharacteristics',
        selector: ofType('Creature'),
        controlledBy: alloc('player', undefined, theirs[2] === 'opponent' ? 'opponent' : undefined),
        changes,
        ...lasting,
      },
    ];
  const mass = subject.replace(/^(?:all|each) /, '');
  const selector = parseMassSubject(subject, card) ?? parseMassSubject(mass, card);
  if (selector === null) return null;
  return [{ op: 'changeCharacteristics', selector, changes, ...lasting }];
}

/**
 * "This land becomes a copy of target land, except it has this ability" (Thespian's Stage), "Each
 * other creature you control becomes a copy of that creature until end of turn" (Naga
 * Fleshcrafter): a copy effect on permanents already on the battlefield (CR 707.2). With no
 * duration printed it lasts for as long as the permanent does.
 */
function parseBecomesCopySentence(
  ...args: Parameters<typeof parseEffectSentenceUntraced>
): ReturnType<typeof parseEffectSentenceUntraced> {
  const [sentence, alloc, card, opts = {}] = args;
  let s = sentence.toLowerCase().replace(/’/g, "'").replace(/\.$/, '');
  // "Choose target creature you control." (Nanogene Conversion): the target a later sentence reads.
  const choose = s.match(/^choose target (.+)$/);
  if (choose !== null && COPIES_THAT_CREATURE_RE.test(card.oracleText)) {
    const clause = parseTargetClause(choose[1] as string);
    if (clause === null || !TOKEN_COPY_TARGET_KINDS.has(clause.kind)) return null;
    alloc(clause.kind, clause.filter, clause.controller);
    return [];
  }
  let untilEot = false;
  if (s.startsWith('until end of turn, ')) {
    untilEot = true;
    s = s.slice('until end of turn, '.length);
  }
  const m = s.match(/^(.+?) becomes a copy of (.+?)(?:, except (.+))?$/);
  if (m === null) return null;
  let object = m[2] as string;
  if (object.endsWith(' until end of turn')) {
    if (untilEot) return null;
    untilEot = true;
    object = object.slice(0, -' until end of turn'.length);
  }
  const untilNextTurn = !untilEot && object.endsWith(' until your next turn');
  if (untilNextTurn) {
    if (!s.startsWith('target ')) return null;
    object = object.slice(0, -' until your next turn'.length);
  }
  const exceptions =
    m[3] === undefined
      ? {}
      : parseCopyExceptions(m[3], card, { activated: opts.quotedActivated ?? null });
  if (exceptions === null) return null;
  const rider = {
    ...(untilEot ? { untilEot: true } : {}),
    ...(untilNextTurn ? { untilNextTurn: true } : {}),
    ...exceptions,
  };
  const subject = m[1] as string;
  const isSpell = card.types.includes('Instant') || card.types.includes('Sorcery');
  const self =
    !isSpell &&
    (/^(?:~|this (?:land|artifact|creature|enchantment|permanent))$/.test(subject) ||
      (subject === 'it' && opts.selfSubject === true));

  /** The slot of a permanent an instruction targets, or null for a phrase that isn't one. */
  const permanentSlot = (phrase: string): number | null => {
    const target = phrase.match(/^(another |a second )?target (.+)$/);
    if (target === null) return null;
    const other = target[1] === 'another ' ? 'another ' : '';
    const clause = parseTargetClause(`${other}${target[2] as string}`);
    if (clause === null || !TOKEN_COPY_TARGET_KINDS.has(clause.kind)) return null;
    return alloc(clause.kind, clause.filter, clause.controller);
  };

  if (self) {
    // "target permanent card in your graveyard" (Shifting Woodland).
    const inGraveyard = object.match(/^target (.+ card) in your graveyard( with mana value .+)?$/);
    if (inGraveyard !== null) {
      const filter = parseCardFilterPhrase(`${inGraveyard[1]}${inGraveyard[2] ?? ''}`, card);
      if (filter === null) return null;
      return [{ op: 'becomeCopyOf', ref: alloc('cardInGraveyard', filter), ...rider }];
    }
    const ref = permanentSlot(object);
    return ref === null ? null : [{ op: 'becomeCopyOf', ref, ...rider }];
  }
  if (subject.startsWith('target ')) {
    // "Target artifact you control becomes a copy of a second target artifact" (Shuri).
    if (!/^(?:a second )?target /.test(object)) return null;
    const target = permanentSlot(subject);
    if (target === null) return null;
    const ref = permanentSlot(object);
    return ref === null ? null : [{ op: 'becomeCopyOfTarget', target, ref, ...rider }];
  }
  const each = subject.match(/^each (other )?(.+?)( other than the chosen creature)?$/);
  if (each === null) return null;
  const selector = parseMassSubject(each[2] as string, card);
  if (selector === null) return null;
  // "Each other creature": other than the one copied.
  if (object === 'that creature') {
    if (each[1] === undefined && each[3] === undefined) return null;
    if (opts.lastTarget === undefined || opts.lastTargetHere !== true) return null;
    return [{ op: 'becomeCopyEach', selector, other: true, ref: opts.lastTarget, ...rider }];
  }
  if (each[1] !== undefined || each[3] !== undefined) return null;
  const ref = permanentSlot(object);
  return ref === null ? null : [{ op: 'becomeCopyEach', selector, ref, ...rider }];
}

/** The later sentence of a "Choose target creature …" that copies the chosen creature. */
const COPIES_THAT_CREATURE_RE = /becomes a copy of that creature/i;

/**
 * An ability an object gains in quotes, as changes that stay live: a triggered or activated
 * ability, "During your turn, this creature has first strike" (Restless Spire), or "This
 * creature's power and toughness are each equal to …" (Svogthos), which is not a
 * characteristic-defining ability once another effect grants it, so it applies in layer 7b
 * (CR 604.3a, 613.4b).
 */
function parseGainedAbility(
  text: string,
  card: OracleCard,
  opts: Parameters<typeof parseEffectSentenceUntraced>[3],
): CharacteristicChange[] | null {
  const during = text.match(/^during your turn, this creature has ([a-z ,]+)$/);
  if (during !== null) {
    const keywords = parseGrantedKeywordList(during[1] as string);
    return keywords === null
      ? null
      : keywords.map((keyword) => ({
          op: { layer: 6, addKeyword: keyword },
          live: true,
          condition: { kind: 'yourTurn' },
        }));
  }
  const size = text.match(/^(?:~|this creature)'s power and toughness are each equal to (.+)$/);
  if (size !== null) {
    const value = parseDynamicCountValue(size[1] as string, card);
    return value === null
      ? null
      : [{ op: { layer: 7, sublayer: 'b', power: value, toughness: value }, live: true }];
  }
  const activated = opts?.quotedActivated?.(text) ?? null;
  if (activated !== null) return [{ op: { layer: 6, addActivatedAbility: activated } }];
  const triggers = parseTriggerLine(text, card);
  if (triggers === null || triggers.length === 0) return null;
  return triggers.map((ability) => ({ op: { layer: 6, addTrigger: ability } }));
}

/**
 * The permanent a "sacrifice it unless you return/tap …" clause names (Karoo, the Lairs,
 * Quickling, Command Bridge, Public Thoroughfare), without its controller or tapped status.
 */
function unlessNounSelector(noun: string, card: OracleCard): Selector | null {
  const basic = ['plains', 'island', 'swamp', 'mountain', 'forest'];
  if (basic.includes(noun)) return ofSubtype(titleCaseWord(noun));
  const nonSub = noun.match(/^non-(\w+) land$/);
  if (nonSub !== null) {
    const sub = resolveSubtype(nonSub[1] as string, card);
    return sub === null ? null : allOf(ofType('Land'), not(ofSubtype(sub)));
  }
  // Any permanent: the battlefield scan already limits it, and the caller adds "you control".
  if (noun === 'permanent') return YOURS;
  const types = noun.split(' or ').map((word) => TYPE_WORDS[word]);
  if (types.some((t) => t === undefined)) return null;
  return types.length === 1
    ? ofType(types[0] as string)
    : anyOf(...types.map((t) => ofType(t as string)));
}

const TYPE_WORDS: Record<string, string> = {
  land: 'Land',
  creature: 'Creature',
  artifact: 'Artifact',
  enchantment: 'Enchantment',
};

/** A name read off a lowercased line, in the card's own capitals ("Marit Lage"). */
function asPrinted(name: string, card: OracleCard): string {
  const text = card.oracleText;
  const at = text.toLowerCase().indexOf(name.toLowerCase());
  return at < 0 ? name : text.slice(at, at + name.length);
}

function titleCaseWord(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

const KEEP_TYPES: Record<string, string> = {
  artifact: 'Artifact',
  creature: 'Creature',
  enchantment: 'Enchantment',
  land: 'Land',
  planeswalker: 'Planeswalker',
  battle: 'Battle',
};

/** "an artifact", "a creature or planeswalker", "six lands": the slot's types and its count. */
function parseKeepItem(item: string): { types: string[]; count: number } | null {
  const match = item.match(/^(a|an|one|two|three|four|five|six|seven) (.+)$/);
  if (match === null) return null;
  const count = parseAmount(match[1] === 'a' || match[1] === 'an' ? 'one' : (match[1] as string));
  if (count === null || count < 1) return null;
  const words = (match[2] as string).split(' or ');
  const types: string[] = [];
  for (const word of words) {
    const singular = count > 1 ? word.replace(/s$/, '') : word;
    const type = KEEP_TYPES[singular];
    if (type === undefined) return null;
    types.push(type);
  }
  return { types, count };
}

/** See the `keepChosenSacrificeRest` op; null for any other shape. */
function parseKeepSacrificeRest(s: string): Effect | null {
  const match = s.match(
    /^(each player|that player) chooses (from among the (nonland )?permanents they control )?(up to )?(.+?)(?: from among the (nonland )?permanents they control| they control)?, then sacrifices the rest$/,
  );
  if (match === null) return null;
  const leadingPool = match[2] !== undefined;
  const trailingPool = /from among the (nonland )?permanents they control, then/.test(s);
  if (leadingPool && trailingPool) return null;
  const nonland = match[3] !== undefined || match[6] !== undefined;
  const items = (match[5] as string).split(/, and |, | and /);
  const keep: Selector[] = [];
  const poolTypes = new Set<string>();
  for (const item of items) {
    const parsed = parseKeepItem(item);
    if (parsed === null) return null;
    const slot =
      parsed.types.length === 1
        ? ofType(parsed.types[0] as string)
        : anyOf(...parsed.types.map(ofType));
    for (let i = 0; i < parsed.count; i++) keep.push(slot);
    for (const type of parsed.types) poolTypes.add(type);
  }
  // "From among the permanents they control": the rest is every permanent; otherwise it is the
  // rest of the kinds named ("six lands" leaves the other lands, not every permanent).
  const pool: Selector =
    leadingPool || trailingPool
      ? nonland
        ? not(ofType('Land'))
        : anyOf(...PERMANENT_TYPES_FOR_KEEP.map(ofType))
      : poolTypes.size === 1
        ? ofType([...poolTypes][0] as string)
        : anyOf(...[...poolTypes].map(ofType));
  return {
    op: 'keepChosenSacrificeRest',
    players: match[1] === 'each player' ? 'each' : 'eventPlayer',
    pool,
    keep,
    ...(match[4] !== undefined ? { upTo: true } : {}),
  };
}

const PERMANENT_TYPES_FOR_KEEP = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Land',
  'Planeswalker',
];
