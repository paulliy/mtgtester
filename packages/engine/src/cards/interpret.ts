/**
 * Oracle-text interpreter (brief Â§6). Turns an `OracleCard` into a `CardDefinition` by
 * accounting for EVERY line of rules text against the mechanics the engine implements:
 * keyword lists, mana abilities, enters-tapped clauses, a registry of spell-effect
 * sentence patterns, and a registry of trigger patterns.
 *
 * Any line (or cost symbol, or P/T value) that cannot be accounted for marks the card
 * `modeled: false` with a specific reason. The engine will halt loudly when that card's
 * behavior is needed â€” a visible failure is more useful than a wrong game (brief Â§6.3),
 * and the reasons form the backlog of mechanics to implement next.
 */
import { backupAbility } from './grammar/curtain-acts';
import { setTokenAbilityReader } from './grammar/token-abilities';
import { assertNever } from '../utils/assert-never';
import { KEYWORD_COUNTERS } from '../state/counters';
import { persistAbility } from './grammar/activated-sentences';
import { createsTokens } from './grammar/follow-ups';
import {
  parseAfflict,
  parseCumulativeUpkeep,
  parseEcho,
  parseFirebending,
  parseMobilize,
} from './grammar/set-mechanics';
import {
  mergeLinkedSentences,
  printedWording,
  withPrintedDescriptions,
} from './grammar/linked-sentences';
import { counterSpellTarget, graveyardCardTarget } from './target-builders';
import { graveyardAlternativeCost } from './effect-builders';
import type { Color, OracleCard } from '@mtg/shared';
import { enforceInterpretedDefinition } from './overload';
import { offsetEffectSlots } from './effect-reference-contracts';
import {
  colorsOfManaCost,
  combinedManaCost,
  emptyCost,
  parseManaCost,
  totalPips,
} from '../mana/cost';
import { activationInvariantProduction } from './mana-production';
import type { ManaUnit, ParsedManaCost } from '../mana/cost';
import type {
  AbilityCost,
  ActivatedAbility,
  AlternativeCast,
  CharacteristicChange,
  MdfcLandFace,
  WardCost,
} from './ability';
import { transformDefinition } from '../testing/definition-transform';
import { cachedDefinition } from './definition-cache';
import { DECAYED_TRIGGER, FLANKING_TRIGGER, SELF_SUBJECT } from './ability';
import type { Ability, Effect, KeywordAbility, TargetSpec, TokenSpec } from './ability';
import {
  linkExiledAbilities,
  parseAffinity,
  parseHasAllActivatedAbilities,
} from './grammar/ability-gifts';
import { parseCounterThreshold, parsePaidSpellBlessing } from './grammar/final-acts';
import { parseActivatedBlock } from './grammar/activated-blocks';
import { parseInstantBlock } from './grammar/instant-blocks';
import {
  championTriggers,
  linkExileAndReturn,
  linkExiledWithSource,
} from './grammar/linked-abilities';
import { parseEntersAsCopy } from './grammar/copy';
import {
  cyclingAbility,
  embalmAbility,
  encoreAbility,
  parseZoneGrant,
  typecyclingAbility,
  retraceCast,
  scavengeAbility,
  unearthAbility,
} from './grammar/zone-grants';
import { parseScalingCostReduction } from './grammar/scaling-costs';
import { costsAnnounceX } from './x-costs';
import { parseCrewPower } from './grammar/crew';
import { knowsX } from './grammar/player-verb';
import {
  CARD_TYPE_SINGULARS,
  COLOR_WORDS,
  KEYWORD_SET,
  parseAmount,
  resolveSubtype,
  SELF_OBJECT_RE,
  titleCase,
  NUMBER_WORDS,
  STILL_A_LAND_RE,
} from './grammar/words';
import {
  ANY_SPELL,
  parseCardFilterPhrase,
  parseMassSubject,
  parseSpellFilter,
  parseSubject,
  parseTargetClause,
  parseTriggerSubject,
  ANNOUNCED_X,
  markAnnouncedX,
} from './grammar/subject';
import type { CountSlotAllocator, SlotAllocator } from './grammar/subject';
import { parseCountPhrase, parseDynamicCountValue } from './grammar/amount';
import {
  parseActivationCondition,
  parseConditionClause,
  parseEntersUnlessClause,
} from './grammar/condition';
import {
  hasPermanentOnlyCost,
  isManualManaCost,
  parseActivationCosts,
  parseGraveyardAlternativeCosts,
  parseNonManaAlternativeCost,
  parseSpellAdditionalCost,
  parseSpellAdditionalCostChoices,
  splitActivation,
} from './grammar/cost';
import { manaForAnyPlayer, parseEffectManaAbility } from './grammar/effect-mana';
import { parseHostStaticLine } from './grammar/host-statics';
import {
  ANTHEM_RE,
  actsOnlyOnSource,
  appendSentenceEffects,
  solePlayerTargetSince,
  carriedTargetAfter,
  targetStaysOnBattlefield,
  lastMassOpt,
  MANA_ABILITY_RE,
  manaSymbols,
  parseCreateTokenSentence,
  parseEffectSentence,
  parseDoThenBlock,
  parseSacrificeSelfIfYouDoBlock,
  parseRummageBlock,
  parseExileReturnAtNextEndStepBlock,
  parseExileWithTimeCountersBlock,
  parseKeywordLine,
  parseExileFaceDownPlayableBlock,
  parseExileTopPlayableBlock,
  parseLookAtTopBlock,
  parseTemporaryStayBlock,
  parseManaSpendClause,
  parseModalSpellBlock,
  parseTokenFace,
  parseTriggerLine,
  myriadAbility,
  splitMyriadGrant,
  splitSentences,
  parseReturnSelfFromGraveyard,
} from './grammar/effect';
import { parseChosenKindLine } from './grammar/choices';
import { parseForEachCount } from './grammar/amount-forms';
import { collectSlotDiagnostics, type SlotFailure } from './grammar/diagnostics';
import type { Condition } from './condition';
import { countPermanents } from './condition';
import {
  CREATURE_TYPE_BY_LOWER,
  CREATURE_TYPES,
  LAND_TYPES,
  NONBASIC_LAND_TYPES,
} from './creature-types';
import { parseCharacteristicPredicates } from './grammar/characteristics';
import { parsePermissionStatic } from './grammar/permission-statics';
import { parseStaticSentence } from './grammar/static-sentence';
import { parseTableRule } from './grammar/table-rules';
import {
  isTapCreaturesDiscount,
  parseConditionalFlash,
  splitFlashbackDiscount,
} from './grammar/casting-options';
import type { ContinuousOp, ProtectionQuality, StaticEffect } from './continuous-types';
import type { GrantedSpellKeyword, RuleStatic } from './rule-statics';
import type { Selector } from './selector';
import {
  CHOSEN_SUBTYPE,
  ENTERED_THIS_TURN,
  IS_COMMANDER,
  NONBASIC_LANDS,
  OPPONENTS,
  OTHER,
  SELF,
  YOURS,
  allOf,
  anyOf,
  ofColor,
  not,
  ofSubtype,
  ofSupertype,
  ofType,
  manaValueAtLeast,
  manaValueAtMost,
  powerAtLeast,
  powerAtMost,
  selectorIsEventOnlyInLayer,
  withKeyword,
} from './selector';
import type { Value } from './value';
import { constant, manaAmountEvaluable } from './value';
import {
  costReductionFor,
  mana,
  manaCost,
  onAttacks,
  onCast,
  onCombatDamageToPlayer,
  onDies,
  onEtb,
  TAP,
  triggered,
  whenEnters,
  whenPermanent,
  crewAbility,
  IMPENDING_HOLDS,
  impendingEndStepTrigger,
  reconfigureAbilities,
  vanishingUpkeepTrigger,
} from './templates';
import { TREASURE } from './tokens';
// Use the explicit module path so the registry imported by authored override modules and the
// interpreter share one module instance under Bun/TypeScript path resolution.
import { applyOverride, getOverride } from './overrides/index';
import type { BackFace, CardDefinition, ManaAbilitySpec } from './definition';
import { PERMANENT_CARD_TYPES } from './definition';

/** Basic land subtypes â†’ intrinsic mana ability (CR 305.6). */
const BASIC_LAND_MANA: Record<string, ManaUnit> = {
  Plains: ['W'],
  Island: ['U'],
  Swamp: ['B'],
  Mountain: ['R'],
  Forest: ['G'],
  Wastes: ['C'],
};

/** Strip reminder text (parenthesized), collapse whitespace. */
function stripReminderText(text: string): string {
  return text.replace(/\([^)]*\)/g, '').replace(/[ \t]+/g, ' ');
}

/**
 * Ability words (CR 207.2c): italic words before an em dash that have NO rules meaning â€” they
 * only tie a group of cards together thematically. Dropping the prefix lets the real ability
 * behind it parse.
 *
 * This is an explicit allowlist rather than a general "strip anything before an em dash",
 * because plenty of em-dash prefixes DO carry meaning â€” Saga chapter markers ("I â€”", "II â€”")
 * and the flavor-name headers on Vehicles among them. Stripping those would change behavior.
 */
const ABILITY_WORDS = [
  'adamant',
  'addendum',
  'alliance',
  'battalion',
  'bloodrush',
  'celebration',
  'channel',
  'chroma',
  'cohort',
  'constellation',
  'converge',
  'corrupted',
  'coven',
  'delirium',
  'descend',
  'domain',
  'eminence',
  'enrage',
  'fathomless descent',
  'fateful hour',
  'ferocious',
  'formidable',
  'grandeur',
  'hellbent',
  'heroic',
  'imprint',
  'inspired',
  'join forces',
  'kinship',
  'landfall',
  'lieutenant',
  'magecraft',
  'metalcraft',
  'morbid',
  'pack tactics',
  'parade',
  'paradox',
  'raid',
  'rally',
  'renew',
  'revolt',
  'secret council',
  'spell mastery',
  'strive',
  'sweep',
  'tempting offer',
  'threshold',
  'undergrowth',
  'valiant',
  'will of the council',
  'will of the planeswalkers',
  "council's dilemma",
  'command protocols',
  'guardian protocols',
];
const ABILITY_WORD_RE = new RegExp(`^(?:${ABILITY_WORDS.join('|')})\\s+\\u2014\\s+`, 'i');

/** Drop a leading ability word so the ability it labels can be parsed (CR 207.2c). */
function stripAbilityWord(line: string): string {
  return line.replace(ABILITY_WORD_RE, '');
}

/**
 * Universes Beyond and other one-off italic labels occupy the same leading "Label — rules"
 * shape as named ability words. Strip that shape only for parser attempts; callers retain the
 * original line for drift-guarded unmodeled reasons.
 */
function stripGenericAbilityLabel(line: string): string {
  // Capitalized words, with lowercase connectors allowed between them ("Lord of the Pyrrhian
  // Legions"), never first or last.
  const m = line.match(
    /^([A-Z][A-Za-z0-9'’/-]*(?: (?:(?:of|the|and|to|in|for|on|a|an|from|with|at|by|into|over|or) )*[A-Z0-9][A-Za-z0-9'’/-]*){0,7}(?:!|\?|\.\.\.\?)?)\s+[—–-]\s+(.+)$/,
  );
  if (m === null) return line;
  if (/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/.test(m[1] as string)) return line;
  return m[2] as string;
}
/**
 * Modern self-reference templating: "This creature deals 2 damage to any target". Cards
 * printed (or errata'd) since ~2021 say "this <type>" instead of repeating the card name, so
 * without this every `^~ â€¦` pattern misses them â€” thousands of oracle lines.
 *
 * Case-sensitive on the capital `This`, which is how the templating always renders it; a
 * lowercase "this creature" is a mid-sentence back-reference to some *other* object
 * ("exile target creature, then return this creature") and must not be rewritten.
 *
 * "this card" and "this spell" are deliberately excluded: they refer to the object in a zone
 * where it is not a permanent, which `~` (a battlefield self-reference) would misrepresent.
 */
const SELF_REFERENCE_RE =
  /\bThis (?:creature|artifact|enchantment|land|permanent|token|Vehicle|Equipment|Saga|planeswalker|Aura|Siege|Spacecraft)\b/g;

/** `word` with no letter or digit on either side, accented ones included (Éowyn). */
const wholeWord = (word: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}_])(?:${word})(?![\\p{L}\\p{N}_])`, 'gu');

/**
 * Replace the card's own name â€” and the short name its rules text actually uses â€” with `~`.
 *
 * Legendary cards are referred to by a short form: "Ryusei, the Falling Star" writes "Ryusei",
 * "Ureni of the Unwritten" writes "Ureni", and "Bladewing the Risen" (no comma at all) writes
 * "Bladewing". All three are the text before whichever of a comma, " of ", or " the " comes
 * FIRST â€” checked as one earliest-wins choice, not three independent substitutions, so a name
 * like "Haven of the Spirit Dragon" (both " of " and, three characters later, " the ") derives
 * "Haven" and not the nonsensical "Haven of". The short form is matched on word boundaries so a
 * name that happens to be a common word cannot rewrite unrelated text.
 */
function substituteSelfName(text: string, name: string, legendary: boolean): string {
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let out = text.replaceAll(name, '~');
  // Only a legendary card refers to itself by a short name (CR 201.5): "Wall of Mulch" writes
  // "Sacrifice a Wall", which is any Wall, not this one.
  if (!legendary) return out.replace(SELF_REFERENCE_RE, '~');
  // "Sacrifice Apple of Eden" (Apple of Eden, Isu Relic): all of the name before its comma.
  const comma = name.indexOf(',');
  if (/ (?:of|the) /.test(name.slice(0, Math.max(0, comma))))
    out = out.replace(wholeWord(escape(name.slice(0, comma))), '~');
  let shortAt = -1;
  for (const separator of [',', ' of ', ' the ']) {
    const at = name.indexOf(separator);
    if (at > 0 && (shortAt === -1 || at < shortAt)) shortAt = at;
  }
  if (shortAt > 0) {
    const short = name.slice(0, shortAt);
    // "Lizard Formula — … becomes a green Lizard creature" (Lizard, Connors's Curse): an ability's
    // label and a creature type, not the card's name.
    if (out.includes(short))
      out = out.replace(wholeWord(`${escape(short)}(?! creatures?\\b| [A-Z][a-z]+ — )`), '~');
  } else if (name.includes(' ')) {
    // "When Lobelia enters" (Lobelia Sackville-Baggins): the first name alone, where a trigger
    // uses it as one.
    const first = escape(name.slice(0, name.indexOf(' ')));
    if (new RegExp(`\\bWhen(?:ever)? ${first} (?:enters|attacks|dies|deals|or|and)\\b`).test(out))
      out = out.replace(wholeWord(first), '~');
  }
  return out.replace(SELF_REFERENCE_RE, '~');
}

/**
 * "Choose one â€”\nâ€¢ Destroy all Dragon creatures.\nâ€¢ Destroy all non-Dragon creatures." (CR
 * 700.2, Crux of Fate) â€” a modal spell. Parsed as a whole block, over the RAW multi-line text,
 * because the mode choice is announcement-time (CR 601.2b): each bullet becomes one entry of
 * `Ability.modes`, not a plain sentence merged into the ability's own `effects`.
 */
/** Spree (CR 702): choose one or more modes, paying each chosen mode's additional cost. */
function parseSpreeSpellBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; modes: NonNullable<Ability['modes']> } | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 3 || lines[0]?.toLowerCase() !== 'spree') return null;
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
  for (const line of lines.slice(1)) {
    const match = line.match(/^\+\s*((?:\{[^}]+\})+)\s*[—–-]\s*(.+?)\.?$/);
    if (match === null) return null;
    const parsedCost = parseManaCost((match[1] as string).toUpperCase() as never);
    if (parsedCost.cost === null) return null;
    const description = match[2] as string;
    const firstTargetSlot = targets.length;
    const effects = parseEffectSentence(description, alloc, card);
    if (effects === null) return null;
    const targetSlots = Array.from(
      { length: targets.length - firstTargetSlot },
      (_, index) => firstTargetSlot + index,
    );
    options.push({
      description,
      effects,
      additionalCost: [{ kind: 'mana', cost: parsedCost.cost }],
      targetSlots,
    });
  }
  return { targets, modes: { minChoices: 1, maxChoices: options.length, options } };
}
/**
 * "Creatures you control gain indestructible until end of turn.\nAddendum — If you cast this
 * spell during your main phase, put a +1/+1 counter on each of those creatures and they gain
 * vigilance until end of turn." (Unbreakable Formation). Read as one block because "those
 * creatures" is the first line's set: fixed as the spell resolves (CR 611.2c), the same
 * creatures you control when the Addendum half applies a moment later.
 */
function parseAddendumMassBlock(text: string): { targets: TargetSpec[]; effects: Effect[] } | null {
  const lines = text
    .toLowerCase()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length !== 2) return null;
  const first = (lines[0] as string).match(
    /^creatures you control gain (\w+) until end of turn\.?$/,
  );
  const second = (lines[1] as string).match(
    /^(?:addendum \u2014 )?if you cast this spell during your main phase, put a \+1\/\+1 counter on each of those creatures and they gain (\w+) until end of turn\.?$/,
  );
  if (first === null || second === null) return null;
  const keywordA = first[1] as KeywordAbility;
  const keywordB = second[1] as KeywordAbility;
  if (!KEYWORD_SET.has(keywordA) || !KEYWORD_SET.has(keywordB)) return null;
  const creatures = allOf(YOURS, ofType('Creature'));
  return {
    targets: [],
    effects: [
      { op: 'grantKeywordEachUntilEot', selector: creatures, keyword: keywordA },
      {
        op: 'conditionalEffect',
        condition: { kind: 'castDuringYourMainPhase' },
        then: [
          { op: 'putCountersEach', selector: creatures, counter: '+1/+1', count: 1 },
          { op: 'grantKeywordEachUntilEot', selector: creatures, keyword: keywordB },
        ],
        else: [],
      },
    ],
  };
}

/**
 * "Counter target noncreature spell unless its controller pays `<cost>`.\nFerocious â€” if you
 * control a creature with power 4 or greater, counter that spell instead." (Stubborn Denial) â€”
 * parsed as a whole two-line block because "counter THAT SPELL" in line 2 must be the SAME
 * target line 1 declares, not a target slot of its own; a per-line parse (like every other
 * spell effect) would allocate line 2 a fresh, unconnected slot.
 */
function parseCounterUnlessFerociousBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const lines = text
    .split('\n')
    .map((l) => l.trim().replace(/\.$/, '').toLowerCase())
    .filter((l) => l.length > 0);
  if (lines.length !== 2) return null;

  const base = (lines[0] as string).match(
    /^counter target noncreature spell unless its controller pays (\{[^}]+\})$/,
  );
  if (base === null) return null;
  const parsedCost = parseManaCost((base[1] as string).toUpperCase() as never);
  if (parsedCost.cost === null) return null;

  const ferocious = (lines[1] as string).match(
    /^ferocious\s*(?:\u2014|-)\s*if you control (.+), counter that spell instead$/,
  );
  if (ferocious === null) return null;
  const condition = parseConditionClause(`you control ${ferocious[1] as string}`, card);
  if (condition === null) return null;

  return {
    targets: [counterSpellTarget('noncreatureSpell')],
    effects: [
      {
        op: 'conditionalEffect',
        condition,
        then: [{ op: 'counter', target: 0 }],
        else: [{ op: 'counterUnlessControllerPays', target: 0, cost: parsedCost.cost }],
      },
    ],
  };
}

function parseHuntersInsightBlock(
  text: string,
  _card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim();
  const re =
    /^choose target creature you control\. whenever that creature deals combat damage to a player(?: or planeswalker)? this turn, draw that many cards\.?$/i;
  if (re.test(norm)) {
    return {
      targets: [{ kind: 'creature', controller: 'you' }],
      effects: [
        {
          op: 'registerDelayedTrigger',
          target: 0,
          when: 'dealsCombatDamageToPlayer',
          expiry: 'cleanup',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'draw', count: { kind: 'damageDealt' } }],
          },
        },
      ],
    };
  }
  return null;
}

/**
 * "Destroy target permanent. Its controller creates a 3/3 green Beast creature token." (Beast
 * Within) / "â€¦ creature. It can't be regenerated. Its controller creates a 3/3 green Ape creature
 * token." (Pongify) / "â€¦ That creature's controller creates a â€¦" (Rapid Hybridization). One
 * combined effect rather than two independent sentences: `destroyAndCreateTokenForController`
 * reads the target's controller before the destroy resolves, which a plain `parseEffectSentence`
 * pass over "its controller creates â€¦" in isolation has no way to do (nothing upstream of it in
 * the sentence list is in scope). Tried as a whole-card block, same as the modal/Ferocious/Hunter's
 * Insight blocks above, so it can see both sentences together.
 */
/**
 * Counter a spell, then create tokens for that spell's controller. The combined primitive keeps
 * the beneficiary available after the countered spell has left the stack.
 */
/** Parse Path/Trophy-style removal whose target's controller receives a basic-land search. */
function parseRemoveAndControllerSearchBlock(
  text: string,
  _card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim();
  const m = norm.match(
    /^(destroy|exile) target (.+?)\. (?:its controller|that land's controller|that player) may search their library for a basic land card, put (?:that card|it) onto the battlefield( tapped)?, then shuffle\.?$/i,
  );
  if (m === null) {
    const winds = norm.match(
      /^exile target (.+?)\. for each creature exiled this way, its controller searches their library for a basic land card\. those players put those cards onto the battlefield tapped, then shuffle\.?$/i,
    );
    if (winds === null) return null;
    const clause = parseTargetClause((winds[1] as string).toLowerCase());
    if (clause === null) return null;
    return {
      targets: [
        {
          kind: clause.kind,
          ...(clause.filter !== undefined ? { filter: clause.filter } : {}),
          ...(clause.controller !== undefined ? { controller: clause.controller } : {}),
        },
      ],
      effects: [
        {
          op: 'removeTargetAndControllerMaySearchBasicLand',
          target: 0,
          action: 'exile',
          entersTapped: true,
        },
      ],
    };
  }
  const clause = parseTargetClause((m[2] as string).toLowerCase());
  if (clause === null) return null;
  return {
    targets: [
      {
        kind: clause.kind,
        ...(clause.filter !== undefined ? { filter: clause.filter } : {}),
        ...(clause.controller !== undefined ? { controller: clause.controller } : {}),
      },
    ],
    effects: [
      {
        op: 'removeTargetAndControllerMaySearchBasicLand',
        target: 0,
        action: (m[1] as string).toLowerCase() as 'destroy' | 'exile',
        entersTapped: m[3] !== undefined,
      },
    ],
  };
}
function parseCounterAndCreateTokenBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim();
  const m = norm.match(
    /^counter target (?:(.+?) )?spell\. its controller creates (a|an|one|two|three|four|five|\d+) (.+? tokens?(?: with .+)?)\.?$/i,
  );
  if (m === null) return null;

  const qualifier = (m[1] ?? '').toLowerCase();
  let target: TargetSpec;
  if (qualifier === '') {
    target = counterSpellTarget();
  } else if (qualifier === 'noncreature') {
    target = counterSpellTarget('noncreatureSpell');
  } else {
    const parts = qualifier.split(/,\s*(?:or\s+)?|\s+or\s+/).filter(Boolean);
    const known = new Set([
      'artifact',
      'creature',
      'enchantment',
      'instant',
      'sorcery',
      'planeswalker',
    ]);
    if (parts.length === 0 || parts.some((part) => !known.has(part))) return null;
    target = counterSpellTarget('spell', {
      filter: anyOf(...parts.map((part) => ofType(titleCase(part)))),
    });
  }
  const count = parseAmount((m[2] as string).toLowerCase());
  const tokenPhrase = (m[3] as string).replace(/\.$/, '').replace(/ tokens$/i, ' token');
  const parsedToken = parseCreateTokenSentence(('create a ' + tokenPhrase).toLowerCase(), card, {});
  const tokenEffect =
    parsedToken?.length === 1 && parsedToken[0]?.op === 'createToken' ? parsedToken[0] : null;
  if (count === null || tokenEffect === null) return null;
  const spec = tokenEffect.spec;
  return {
    targets: [target],
    effects: [
      { op: 'counterAndCreateTokenForController', target: 0, spec, count: constant(count) },
    ],
  };
}
/**
 * "Counter target spell unless its controller pays {2}. If they do, surveil 2." (Don't Make a
 * Sound): the follow-up happens only if that payment was made (CR 608.2c), and is this spell's
 * controller's to do.
 */
function parseCounterUnlessIfTheyDoBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim().toLowerCase();
  const m = norm.match(
    /^counter target spell unless its controller pays (\{[^}]+\})\. if they do, (.+?)\.?$/,
  );
  if (m === null) return null;
  const cost = parseManaCost((m[1] as string).toUpperCase() as never);
  if (cost.cost === null || cost.unsupportedSymbols.length > 0 || (cost.cost.x ?? 0) > 0)
    return null;
  // The follow-up takes no targets of its own.
  let allocated = 0;
  const ifPaid = parseEffectSentence(
    (m[2] as string).replace(/^you /, ''),
    () => {
      allocated++;
      return 0;
    },
    card,
    {},
  );
  if (ifPaid === null || ifPaid.length === 0 || allocated > 0) return null;
  return {
    targets: [counterSpellTarget()],
    effects: [{ op: 'counterUnlessControllerPays', target: 0, cost: cost.cost, ifPaid }],
  };
}
function parseDestroyAndCreateTokenBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim();
  const m = norm.match(
    /^destroy target (.+?)\.(?: it can't be regenerated\.)? (?:its|that creature's) controller creates (a .+ token)\.?$/i,
  );
  if (m === null) return null;
  const targetClause = parseTargetClause((m[1] as string).toLowerCase());
  if (targetClause === null) return null;
  const spec = parseTokenFace((m[2] as string).replace(/^an?\s+/i, '').replace(/\.$/, ''), card);
  if (spec === null) return null;
  return {
    targets: [
      {
        kind: targetClause.kind,
        ...(targetClause.filter !== undefined ? { filter: targetClause.filter } : {}),
        ...(targetClause.controller !== undefined ? { controller: targetClause.controller } : {}),
      },
    ],
    effects: [{ op: 'destroyAndCreateTokenForController', target: 0, count: constant(1), spec }],
  };
}

/**
 * "Put target creature card from a graveyard onto the battlefield under your control. You lose
 * life equal to that card's mana value." (Reanimate) — one combined effect
 * (`reanimateAndLoseLife`), not a `graveyardToBattlefield` followed by a `loseLife` reading the
 * card's mana value: mana value can only be read from a card actually located somewhere (its
 * printed characteristics), and by the time the card is on the battlefield to compute anything
 * from, `graveyardToBattlefield`'s zone-change already gave it a new object identity. See the
 * `reanimateAndLoseLife` op's own comment in ability.ts for the fuller version of this.
 */
function parseReanimateBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim();
  const m = norm.match(
    /^put target (.+?) card from a graveyard onto the battlefield under your control\.\s*you lose life equal to (?:that card's|its) mana value\.?$/i,
  );
  if (m === null) return null;
  const filter = parseCardFilterPhrase(m[1] as string, card);
  if (filter === null) return null;
  return {
    targets: [{ kind: 'cardInGraveyard', filter, graveyardOwnerScope: 'any' }],
    effects: [{ op: 'reanimateAndLoseLife', target: 0 }],
  };
}

/**
 * "Destroy target creature or enchantment an opponent controls. You lose life equal to that
 * permanent's mana value." (Feed the Swarm) â€” the life-loss effect has to come FIRST in the
 * emitted effects array, even though it's the second sentence: `manaValueOfTarget` reads the
 * battlefield, and `destroy` has already removed the target from it by the time a plain
 * sentence-by-sentence reading would get there (the same reordering Hoard Smelter Dragon's
 * hand-authored pump-then-destroy already does for the identical reason).
 */
function parseDestroyThenLoseLifeEqualToManaValueBlock(
  text: string,
  _card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const norm = stripReminderText(text).trim();
  const m = norm.match(
    /^destroy target (.+?)\.\s*you lose life equal to that (?:permanent|creature)'s mana value\.?$/i,
  );
  if (m === null) return null;
  const targetClause = parseTargetClause((m[1] as string).toLowerCase());
  if (targetClause === null) return null;
  return {
    targets: [
      {
        kind: targetClause.kind,
        ...(targetClause.filter !== undefined ? { filter: targetClause.filter } : {}),
        ...(targetClause.controller !== undefined ? { controller: targetClause.controller } : {}),
      },
    ],
    effects: [
      { op: 'loseLife', amount: { kind: 'manaValueOfTarget', target: 0 } },
      { op: 'destroy', target: 0 },
    ],
  };
}

/** One printed target occurrence; the second instruction refers to that same permanent. */
function parseTargetThenUntapBlock(
  text: string,
  card: OracleCard,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const match = text.trim().match(/^(.+?)(?:\.\s+| and |, then )untap it\.?$/i);
  if (match === null) return null;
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
            ...(filter === undefined ? {} : { filter }),
            ...(controller === undefined ? {} : { controller }),
            ...extra,
          },
    );
    return targets.length - 1;
  };
  const effects = parseEffectSentence(match[1]!, alloc, card);
  if (
    effects === null ||
    targets.length !== 1 ||
    ![
      'creature',
      'artifact',
      'enchantment',
      'land',
      'planeswalker',
      'permanent',
      'nonlandPermanent',
      'artifactOrEnchantment',
      'artifactEnchantmentOrPlaneswalker',
    ].includes(targets[0]!.kind)
  )
    return null;
  return { targets, effects: [...effects, { op: 'untapTarget', target: 0 }] };
}

/**
 * "Choose another target artifact creature you control. When that creature dies this turn,
 * return it to the battlefield tapped under your control." (Cryptek) — a delayed trigger that
 * remembers the chosen permanent itself (CR 400.7) and expires at cleanup; "it" is the card that
 * permanent became in the graveyard (CR 400.7e).
 */
function parseDiesThisTurnReturnTappedBlock(body: string, alloc: SlotAllocator): Effect[] | null {
  const m = body
    .trim()
    .replace(/\.$/, '')
    .match(
      /^choose (another )?target (artifact )?creature you control\. when that creature dies this turn, return it to the battlefield tapped under your control$/,
    );
  if (m === null) return null;
  const parts: Selector[] = [];
  if (m[1] !== undefined) parts.push(OTHER);
  if (m[2] !== undefined) parts.push(ofType('Artifact'));
  const filter = parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : allOf(...parts);
  const target = alloc('creature', filter, 'you');
  return [
    {
      op: 'registerDelayedTrigger',
      when: 'dies',
      target,
      sameObject: true,
      expiry: 'cleanup',
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'returnDiedTriggerObjectTapped' }],
        description: 'Return that creature to the battlefield tapped under your control',
      },
    },
  ];
}

/**
 * "Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this
 * creature and you gain 1 life." (Scavenging Ooze) — matched whole, because the second sentence
 * asks about the card the first one exiled (its characteristics in the graveyard). The exile is a
 * real zone change, so leave-graveyard abilities see it.
 */
function parseGraveyardExileCreatureRider(text: string, alloc: SlotAllocator): Effect[] | null {
  const body = text.toLowerCase().trim().replace(/\.$/, '');
  if (
    body !==
      'exile target card from a graveyard. if it was a creature card, put a +1/+1 counter on ~ and you gain 1 life' &&
    body !==
      'exile target card from a graveyard. if it was a creature card, put a +1/+1 counter on this creature and you gain 1 life'
  )
    return null;
  const targetSlot = alloc('cardInGraveyard', undefined, undefined, 'any');
  return [{ op: 'exileTargetGraveyardAndBuffIfCreature', targetSlot }];
}

function parseHerdHeirloomEffect(
  effectText: string,
  alloc: SlotAllocator,
  _card: OracleCard,
): Effect[] | null {
  const norm = effectText.trim();
  const m = norm.match(
    /^until end of turn, target creature you control with power (\d+) or greater gains trample and "whenever this creature deals combat damage to a player, draw a card\.?"$/i,
  );
  if (m !== null) {
    const minPower = Number(m[1]);
    const targetSlot = alloc('creature', powerAtLeast(minPower), 'you');
    return [
      { op: 'grantKeywordUntilEot', target: targetSlot, keyword: 'trample' },
      {
        op: 'grantAbilityUntilEot',
        target: targetSlot,
        ability: {
          kind: 'triggered',
          trigger: { when: 'dealsCombatDamageToPlayer', subject: SELF_SUBJECT },
          targets: [],
          effects: [{ op: 'draw', count: constant(1) }],
        },
      },
    ];
  }
  return null;
}

/**
 * "Each player exiles all creature cards from their graveyard, then sacrifices all creatures they
 * control, then puts all cards they exiled this way onto the battlefield." (Living Death) — three
 * simultaneous events in order: one exile, one sacrifice, one return.
 */
function parseLivingDeathBlock(text: string): { targets: TargetSpec[]; effects: Effect[] } | null {
  const normalized = text.trim().toLowerCase().replace(/\.$/, '');
  if (
    normalized !==
    'each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield'
  )
    return null;
  return { targets: [], effects: [{ op: 'livingDeath' }] };
}

/**
 * "Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return
 * the chosen cards to the battlefield tapped." (Victimize): the targets are chosen on cast, the
 * sacrifice is mandatory when possible, and only a completed sacrifice returns the cards.
 */
/**
 * "Return target nonland permanent to its owner's hand. If you controlled that permanent, draw a
 * card." (Boomerang Basics, Geistwave): the second sentence asks who controlled the target as it
 * left (its last-known controller), so the two sentences are one op.
 */
function parseBounceThenDrawIfControlledBlock(
  text: string,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const body = text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '');
  if (
    body !==
    "return target nonland permanent to its owner's hand. if you controlled that permanent, draw a card"
  )
    return null;
  return {
    targets: [{ kind: 'nonlandPermanent' }],
    effects: [
      { op: 'returnToHand', target: 0, ifYouControlled: [{ op: 'draw', count: constant(1) }] },
    ],
  };
}

/** An impulse draw printed on a spell (Reckless Impulse): no targets. */
function parseExileTopPlayableSpellBlock(
  text: string,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const effects = parseExileTopPlayableBlock(text.trim().toLowerCase().replace(/\s+/g, ' '));
  return effects === null ? null : { targets: [], effects };
}

/** "Exile target creature. At the beginning of the next end step, return that card…" on a spell (Otherworldly Journey). */
function parseExileReturnAtNextEndStepSpellBlock(
  text: string,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const targets: TargetSpec[] = [];
  const effects = parseExileReturnAtNextEndStepBlock(
    text.trim().toLowerCase().replace(/\s+/g, ' '),
    (kind, filter, controller) =>
      targets.push({
        kind,
        ...(filter !== undefined ? { filter } : {}),
        ...(controller !== undefined ? { controller } : {}),
      }) - 1,
  );
  return effects === null ? null : { targets, effects };
}

function parseVictimizeBlock(text: string): { targets: TargetSpec[]; effects: Effect[] } | null {
  const match = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
    .match(
      /^choose (\w+) target creature cards in your graveyard\. sacrifice a creature\. if you do, return the chosen cards to the battlefield tapped$/,
    );
  if (match === null) return null;
  const count = parseAmount(match[1] as string);
  if (count === null || count < 2) return null;
  return {
    targets: [
      {
        kind: 'cardInGraveyard',
        filter: ofType('Creature'),
        count: { min: count, max: count },
      },
    ],
    effects: [
      {
        op: 'sacrificeOneThen',
        selector: allOf(ofType('Creature'), YOURS),
        then: [{ op: 'reanimateEachChosenTapped', targetSlot: 0 }],
      },
    ],
  };
}

function parseBlinkSpellBlock(text: string): { targets: TargetSpec[]; effects: Effect[] } | null {
  const normalized = text.trim().toLowerCase().replace(/\.$/, '');
  if (
    normalized !==
    'exile two target artifacts, creatures, and/or lands you control, then return those cards to the battlefield under your control'
  ) {
    return null;
  }
  return {
    targets: [
      {
        kind: 'permanent',
        controller: 'you',
        filter: anyOf(ofType('Artifact'), ofType('Creature'), ofType('Land')),
        count: { min: 2, max: 2 },
      },
    ],
    effects: [{ op: 'blinkEachChosen', targetSlot: 0, returnUnder: 'sourceController' }],
  };
}

function parseKeywordCountSpellBlock(
  text: string,
): { targets: TargetSpec[]; effects: Effect[] } | null {
  const match = text
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .match(
      /^up to (\w+) target (permanents?|creatures?|artifacts?|lands?) you control gain ([a-z ,]+) until end of turn$/,
    );
  if (match === null) return null;
  const max = parseAmount(match[1] as string);
  const singular = (match[2] as string).replace(/s$/, '');
  const clause = parseTargetClause(`${singular} you control`);
  const keywords = parseKeywordLine(match[3] as string);
  if (
    max === null ||
    clause === null ||
    keywords === null ||
    keywords.ward !== undefined ||
    keywords.protectionFrom !== undefined
  ) {
    return null;
  }
  return {
    targets: [
      {
        kind: clause.kind,
        ...(clause.controller !== undefined ? { controller: clause.controller } : {}),
        ...(clause.filter !== undefined ? { filter: clause.filter } : {}),
        count: { min: 0, max },
      },
    ],
    effects: keywords.keywords.map((keyword) => ({
      op: 'grantKeywordEachChosenUntilEot',
      targetSlot: 0,
      keyword,
    })),
  };
}

/**
 * Parse a full line as one or more triggered abilities. Returns null when unrecognized.
 *
 * A list, not a single ability, because one printed line can be two triggers: "Whenever Ureni
 * enters **or attacks**" is two separate triggered abilities with the same effect (CR 603.1),
 * and modeling it as one would make it fire once when it should fire twice.
 */
/**
 * As-enters tapped-ness (CR 614.1c). Two printed templates, one meaning: the permanent enters
 * tapped exactly when the condition is false.
 *
 *   "~ enters tapped unless you control two or more other lands."   (check/fast/slow lands)
 *   "As this land enters, you may pay 2 life. If you don't, it enters tapped."  (shocklands)
 *
 * Modeled as a replacement rather than a trigger deliberately: as a trigger the land would
 * enter untapped and be tapped afterwards, which is both wrong and observably different (it
 * could be tapped for mana in response).
 */
const ENTERS_TAPPED_UNLESS_RE = /^(?:~|this land) enters (?:the battlefield )?tapped unless (.+)$/;
const ENTERS_PAY_LIFE_RE =
  /^as (?:~|this land) enters, you may pay (\d+) life\. if you don't, it enters tapped$/;

/**
 * The reveal lands (CR 701.20a): "As this land enters, you may reveal an Island or Swamp card from
 * your hand. If you don't, this land enters tapped." (Choked Estuary, the Snarls) and the older
 * "~ enters tapped unless you reveal a Plains or Swamp card from your hand." Both are the same
 * as-enters choice, offered only while the hand holds a card of one of the named subtypes.
 */
const ENTERS_REVEAL_RE =
  /^as (?:~|this land) enters, you may reveal an? (\w+)(?: or (?:an? )?(\w+))? card from your hand\. if you don't, (?:~|this land|it) enters tapped$/;

function parseEntersRevealChoice(lower: string, card: OracleCard): Condition | null {
  const m =
    lower.match(ENTERS_REVEAL_RE) ??
    lower.match(
      /^(?:~|this land) enters (?:the battlefield )?tapped unless you reveal an? (\w+)(?: or (?:an? )?(\w+))? card from your hand$/,
    );
  if (m === null) return null;
  const subtypes: string[] = [];
  for (const word of [m[1], m[2]]) {
    if (word === undefined) continue;
    const subtype = resolveSubtype(titleCase(word), card);
    if (subtype === null) return null;
    subtypes.push(subtype);
  }
  return { kind: 'mayRevealCardFromHand', subtypes };
}

/** "Add {G} or {W}." / "Add {W}, {U}, or {B}." â€” ONE unit, several symbol choices. */
const MANA_CHOICE_RE = /^add (\{[wubrgc]\}(?:,? (?:or )?\{[wubrgc]\})+)$/;
/**
 * A filter land - "Add {W}{W}, {W}{B}, or {B}{B}." Three printed two-mana outputs; the parse
 * checks they really are the three you can draw twice from a two-symbol alphabet before reading
 * the clause as two independent units.
 */
const MANA_FILTER_PAIR_RE =
  /^add ((?:\{[wubrgc]\}){2}), ((?:\{[wubrgc]\}){2}), or ((?:\{[wubrgc]\}){2})$/;
/** "Add one mana of any color." â€” one unit, any of the five colors. */
const MANA_ANY_COLOR_RE = /^add one mana of any color$/;
const MANA_ANY_COMBINATION_RE = /^add (\w+) mana in any combination of colors$/;
const MANA_X_ONE_COLOR_OTHER_CREATURES_RE =
  /^add x \{([wubrg])\} or x \{([wubrg])\}, where x is the number of other creatures you control$/;
/** "Add X mana of any one color, where X is …" (The Eternity Elevator): the same choice. */
const MANA_X_OF_ONE_COLOR_RE = /^add x mana of any one color, where x is (.+)$/;
/** "Choose a color. Add one mana of that color for each charge counter on ~" (Astral Cornucopia). */
const MANA_CHOSEN_COLOR_EACH_RE = /^choose a color\. add one mana of that color for each (.+)$/;
/**
 * "Choose a color. Add an amount of mana of that color equal to X." - Nykthos (X is devotion to
 * the chosen colour) and Three Tree City (X is creatures you control of the chosen creature
 * TYPE, a different choice made as the land entered). Expanded into one alternative ability per
 * colour; see `parseManaAbilityLines`.
 */
const MANA_CHOSEN_COLOR_AMOUNT_RE =
  /^choose a color\. add an amount of mana of that color equal to (.+)$/;
const ALL_COLORS: ManaUnit = ['W', 'U', 'B', 'R', 'G'];

/**
 * "Add one mana of any color. If you control a creature with power 4 or greater, add two mana
 * of any one color instead." (Ilysian Caryatid) â€” a conditional AMOUNT: when the condition
 * holds, the whole production is REPLACED, not added to. Written as one narrow pattern (a
 * single-card template, ADR 0010's grammar-vs-override policy) rather than a general
 * "instead" combinator.
 */
const MANA_CONDITIONAL_AMOUNT_RE =
  /^add one mana of any color\. if you control a creature with power (\d+) or greater, add (\w+) mana of any one color instead$/;

/**
 * Mana whose symbol set is not printed but read off the board. The symbols are derived at
 * query time (`manaSourcesFor`), because the answer changes as the board does.
 */
const MANA_COMMANDER_IDENTITY_RE = /^add one mana of any color in your commander's color identity$/;
const MANA_OPPONENT_LANDS_RE =
  /^add one mana of any color that a land an opponent controls could produce$/;
const MANA_PERMANENT_COLORS_RE =
  /^for each color among permanents you control, add one mana of that color$/;
const MANA_ONE_PERMANENT_COLOR_RE = /^add one mana of any color among permanents you control$/;
/** "Add one mana of any type that a land you control could produce" (Reflecting Pool). */
const MANA_OWN_LANDS_RE = /^add one mana of any type that a land you control could produce$/;
/** "…any color among legendary creatures and planeswalkers you control" (Mox Amber). */
const MANA_LEGENDARY_PERMANENT_COLOR_RE =
  /^add one mana of any color among legendary creatures and planeswalkers you control$/;

/**
 * "Add {G} for each creature you control" (Gaea's Cradle, Itlimoc) - a fixed SYMBOL repeated a
 * state-derived number of times. The mirror of the dynamic forms above, which compute the symbol
 * set and keep the count fixed.
 */
const MANA_PER_PERMANENT_RE = /^add ((?:\{[wubrgc]\})+) for each (.+)$/;

/**
 * A painland: "{T}: Add {R} or {W}. This land deals 1 damage to you." The damage is a rider on
 * the mana ability, not a separate ability - mana abilities never use the stack (CR 605.3a), so
 * it applies the moment the mana is produced. Ancient Tomb's "Add {C}{C}" is the same shape.
 */
const MANA_WITH_SELF_DAMAGE_RE = /^(add [^.]+)\. ~ deals (\d+) damage to you$/;

/** "{T}: Add {G}{G}. You gain 2 life." (The Great Henge): a mana ability with a life rider. */
const MANA_OPPONENTS_GAIN_RE = /^(add [^.]+)\. each opponent gains (\d+) life$/;
const MANA_WITH_LIFE_GAIN_RE = /^(add [^.]+)\. you gain (\d+) life$/;

/** "Add one mana of any color. Activate only if you control a Dragon." (Mox Jasper) */
const MANA_ACTIVATE_ONLY_IF_RE = /^(add [^.]+)\. activate only if you control (?:a|an) (.+)$/;
/** "Activate only if you control five or more lands." (Temple of the False God) */
const MANA_ACTIVATE_ONLY_IF_COUNT_RE =
  /^(add [^.]+)\. activate only if you control (\w+) or more (.+)$/;
/** Any other "Activate only if <condition>." on a mana ability, read by `parseActivationCondition`. */
const MANA_ACTIVATE_ONLY_IF_ANY_RE = /^(add [^.]+)\. activate only if (.+)$/;
/** "Add three mana of any one color" (Sceptre of Eternal Glory): N units, all the same color. */
const MANA_N_OF_ONE_COLOR_RE = /^add (\w+) mana of any one color$/;

/**
 * "â€¦Spend this mana only to cast a Dragon creature spell." (Haven of the Spirit Dragon) â€” a
 * CR 106.6 restriction riding on the mana produced.
 */
const MANA_SPEND_ONLY_RE = /^(add [^.]+)\. spend this mana only (?:to )?(.+)$/;
const MANA_SPEND_UNCOUNTERABLE_RE =
  /^(add [^.]+)\. spend this mana only to (.+?),? and that spell (?:can't|cannot) be countered$/;

/**
 * "â€¦When you spend this mana to cast a Dragon creature spell, you gain 2 life." (Scaled
 * Nurturer) / "â€¦When that mana is spent to cast a creature spell that shares a creature type
 * with your commander, scry 1." (Path of Ancestry) â€” a reflexive trigger on the mana, NOT on the
 * ability that made it: it fires when the mana is consumed, which may be much later.
 */
const MANA_SPEND_TRIGGER_RE =
  /^(add [^.]+)\. when (?:you spend this mana|that mana is spent) to (.+?), (.+)$/;

/**
 * Mana production this parser deliberately refuses, with a distinct reason so the coverage
 * report can rank it. Each of these looks cheap to support and would silently produce mana the
 * player cannot legally spend â€” over-permissive modeling is worse than none (brief Â§6.3).
 */
const UNSUPPORTED_MANA_RE =
  /^add (two|three|\w+) mana|^add one mana of any (?!color$)|spend this mana only/;

/**
 * Parse the production half of a mana ability â€” everything after the colon. Recursive, so a
 * wrapper clause ("Activate only if â€¦") can decorate whatever base production follows it rather
 * than every base pattern needing its own wrapped variant.
 */
function parseManaProduction(effectText: string, card: OracleCard): ManaAbilitySpec | null {
  // "â€¦ Activate only if you control a Dragon." â€” a restriction on an otherwise normal ability.
  {
    const m = effectText.match(MANA_ACTIVATE_ONLY_IF_RE);
    // Only a listed subtype: "an artifact", "an Island or a Swamp" (Gloomlake Verge) and "a creature
    // with power 4 or greater" (Fanatic of Rhonas) are read by the general form below.
    const subtype = m === null ? null : resolveSubtype(m[2] as string, card);
    if (m !== null && subtype !== null) {
      const base = parseManaProduction(m[1] as string, card);
      if (base === null) return null;
      return { ...base, condition: countPermanents(ofSubtype(subtype), 'you', '>=', 1) };
    }
  }
  // "Activate only if <condition>" in general (Sceptre of Eternal Glory's same-name lands). Read
  // before the counted form below, which would claim "three or more lands with the same name".
  {
    const m = effectText.match(MANA_ACTIVATE_ONLY_IF_ANY_RE);
    if (m !== null) {
      const base = parseManaProduction(m[1] as string, card);
      const condition = parseActivationCondition(m[2] as string, card);
      if (base === null || condition === null) return null;
      return { ...base, condition };
    }
  }
  // "Activate only if you control five or more lands" (Temple of the False God) - the counted
  // form of the gate above. `ManaAbilitySpec.condition` is already honoured by `manaSourcesFor`,
  // so this is a parser gap only.
  {
    const m = effectText.match(MANA_ACTIVATE_ONLY_IF_COUNT_RE);
    if (m !== null) {
      const base = parseManaProduction(m[1] as string, card);
      const count = parseAmount(m[2] as string);
      const selector = parseSubject(m[3] as string, card);
      if (base === null || count === null || selector === null) return null;
      return { ...base, condition: countPermanents(selector, 'you', '>=', count) };
    }
  }
  // "Add three mana of any one color. Activate only as an instant." (Lion's Eye Diamond)
  {
    const m = effectText.match(/^(add [^.]+)\. activate only as an instant$/);
    if (m !== null) {
      const base = parseManaProduction(m[1] as string, card);
      return base === null ? null : { ...base, onlyAsInstant: true };
    }
  }
  // "â€¦ Spend this mana only to cast a Dragon creature spell." (CR 106.6) â€” rides on the mana.
  {
    const m = effectText.match(MANA_SPEND_UNCOUNTERABLE_RE);
    if (m) {
      const base = parseManaProduction(m[1] as string, card);
      const restriction = parseManaSpendClause(m[2] as string, card);
      if (base === null || restriction === null) return null;
      return { ...base, restriction, uncounterableSpell: true };
    }
  }
  {
    const m = effectText.match(MANA_SPEND_ONLY_RE);
    if (m) {
      const base = parseManaProduction(m[1] as string, card);
      const restriction = parseManaSpendClause(m[2] as string, card);
      if (base === null || restriction === null) return null;
      return { ...base, restriction };
    }
  }
  // "Add {U}. Put a time counter on Trenzalore Clocktower." is one mana ability (CR 605.1a).
  {
    const m = effectText.match(/^(add [^.]+)\. put an? ([a-z]+) counter on (?:~|this land)$/);
    if (m !== null) {
      const base = parseManaProduction(m[1] as string, card);
      if (base === null) return null;
      return {
        ...base,
        onActivate: [
          ...(base.onActivate ?? []),
          { op: 'putCounters', target: 'source', counter: m[2] as string, count: 1 },
        ],
      };
    }
  }
  // "If that mana is spent on an instant or sorcery spell, that spell can't be countered"
  // (Boseiju, Who Shelters All), "… on a creature spell, it gains haste" (Hall of the Bandit
  // Lord): the mana itself is unrestricted, and no ability triggers (CR 106.6).
  {
    const m = effectText.match(
      /^(add [^.]+)\. if (?:that mana|any of that mana) is spent on (an? .+? spell), (?:that spell can't be countered|it gains haste( until end of turn)?)$/,
    );
    if (m !== null) {
      const base = parseManaProduction(m[1] as string, card);
      const when = parseManaSpendClause(m[2] as string, card);
      if (base === null || when === null) return null;
      if (!effectText.includes('it gains haste')) return { ...base, uncounterableWhen: when };
      const hasteWhen = m[3] === undefined ? { when, permanent: true as const } : { when };
      return { ...base, hasteWhen };
    }
  }
  // "â€¦ When you spend this mana to cast a Dragon creature spell, you gain 2 life." â€” a reflexive
  // trigger on the MANA, fired when it is consumed rather than when it is produced.
  {
    const m = effectText.match(MANA_SPEND_TRIGGER_RE);
    if (m) {
      const base = parseManaProduction(m[1] as string, card);
      const when = parseManaSpendClause(m[2] as string, card);
      if (base === null || when === null) return null;
      // A mana spend trigger is queued by `payManaCost`, which has no target-choosing machinery,
      // so an effect that wants a target leaves the card unmodeled rather than resolving at
      // nothing. Slots are counted into a scratch list purely to detect that.
      const wantedTargets: TargetSpec[] = [];
      const alloc: SlotAllocator = (kind, filter) => {
        wantedTargets.push(filter === undefined ? { kind } : { kind, filter });
        return wantedTargets.length - 1;
      };
      const effects: Effect[] = [...(parsePaidSpellBlessing(m[3] as string) ?? [])];
      for (const sentence of effects.length > 0 ? [] : splitSentences(m[3] as string)) {
        const parsed = parseEffectSentence(sentence, alloc, card);
        if (parsed === null) return null;
        appendSentenceEffects(effects, sentence, parsed);
      }
      if (effects.length === 0 || wantedTargets.length > 0) return null;
      return {
        ...base,
        spendTrigger: {
          when,
          ability: { kind: 'triggered', targets: [], effects, description: m[3] as string },
        },
      };
    }
  }
  // "Add {G}{W}" is TWO units (two mana); "Add {G} or {W}" is ONE unit with two symbol choices
  // (one mana, player picks) â€” the distinction the payment solver's per-unit backtracking
  // already understands.
  {
    const m = effectText.match(MANA_ABILITY_RE);
    if (m) return { units: manaSymbols(m[1] as string).map((sym) => [sym]) };
  }
  {
    const m = effectText.match(MANA_CHOICE_RE);
    if (m) return { units: [manaSymbols(m[1] as string)] };
  }
  // A filter land's three printed outputs are exactly the three multisets you can draw twice
  // from a two-symbol alphabet, so the clause IS two independent units each offering both
  // symbols. Verified as that identity rather than matched loosely: a card printing some other
  // three pairs is a different ability and stays unmodeled.
  {
    const m = effectText.match(MANA_FILTER_PAIR_RE);
    if (m !== null) {
      const options = [m[1], m[2], m[3]].map((group) => manaSymbols(group as string));
      const symbols = [...new Set(options.flat())];
      const multisets = new Set(options.map((option) => [...option].sort().join('')));
      if (symbols.length === 2 && multisets.size === 3) return { units: [symbols, symbols] };
    }
  }
  if (MANA_ANY_COLOR_RE.test(effectText)) return { units: [ALL_COLORS] };
  {
    const m = effectText.match(MANA_N_OF_ONE_COLOR_RE);
    if (m !== null) {
      const count = parseAmount(m[1] as string);
      if (count === null || count < 1) return null;
      return { units: Array.from({ length: count }, () => ALL_COLORS), linked: true };
    }
  }
  {
    const m = effectText.match(MANA_ANY_COMBINATION_RE);
    if (m !== null) {
      const count = parseAmount(m[1] as string);
      if (count !== null) {
        return { units: Array.from({ length: count }, () => ALL_COLORS) };
      }
    }
  }
  {
    const m = effectText.match(MANA_X_ONE_COLOR_OTHER_CREATURES_RE);
    if (m !== null) {
      return {
        units: [[(m[1] as string).toUpperCase() as Color, (m[2] as string).toUpperCase() as Color]],
        amount: {
          kind: 'countPermanents',
          selector: allOf(ofType('Creature'), YOURS, OTHER),
          scope: 'all',
        },
        linked: true,
      };
    }
  }
  {
    const m = effectText.match(MANA_CONDITIONAL_AMOUNT_RE);
    if (m) {
      const n = Number(m[1]);
      const count = parseAmount(m[2] as string);
      if (count !== null && count > 0) {
        return {
          units: [ALL_COLORS],
          conditionalUnits: {
            condition: countPermanents(allOf(ofType('Creature'), powerAtLeast(n)), 'you', '>=', 1),
            units: Array.from({ length: count }, () => ALL_COLORS),
            linked: true,
          },
        };
      }
    }
  }
  if (MANA_COMMANDER_IDENTITY_RE.test(effectText)) {
    return { units: [], dynamic: 'commanderIdentity' };
  }
  if (MANA_OPPONENT_LANDS_RE.test(effectText)) return { units: [], dynamic: 'opponentLandColors' };
  if (MANA_OWN_LANDS_RE.test(effectText)) return { units: [], dynamic: 'ownLandTypes' };
  if (MANA_LEGENDARY_PERMANENT_COLOR_RE.test(effectText)) {
    return { units: [], dynamic: 'legendaryPermanentColors' };
  }
  // "Add an amount of {G} equal to ~'s power" (Marwyn): the same with an amount phrase.
  {
    const m = effectText.match(/^add an amount of (\{[wubrgc]\}) equal to (.+)$/);
    if (m !== null) {
      const amount = parseDynamicCountValue(m[2] as string, card);
      if (amount !== null && manaAmountEvaluable(amount))
        return { units: [manaSymbols(m[1] as string)], amount };
    }
  }
  // "Add {C}. If you control an Urza's Mine and an Urza's Tower, add {C}{C} instead" (Urza's
  // Power Plant): the whole production is replaced while the condition holds.
  {
    const m = effectText.match(
      /^(add (?:\{[wubrgc]\})+)\. if (.+), (add (?:\{[wubrgc]\})+) instead$/,
    );
    const base = m === null ? null : parseManaProduction(m[1] as string, card);
    const instead = m === null ? null : parseManaProduction(m[3] as string, card);
    const condition = m === null ? null : parseActivationCondition(m[2] as string, card);
    if (base !== null && instead !== null && condition !== null)
      return { ...base, conditionalUnits: { condition, units: instead.units } };
  }
  // "Add {G} for each creature you control" - one fixed unit, repeated a computed number of times.
  {
    const m = effectText.match(MANA_PER_PERMANENT_RE);
    if (m !== null) {
      const amount = parseDynamicCountValue('the number of ' + (m[2] as string), card);
      // A count the mana ability can't evaluate without a resolving scope (cards in a
      // graveyard, Crypt of Agadeem) stays unrecognized rather than invalid IR.
      if (amount !== null && manaAmountEvaluable(amount)) {
        return { units: manaSymbols(m[1] as string).map((sym) => [sym]), amount };
      }
    }
  }
  if (MANA_PERMANENT_COLORS_RE.test(effectText))
    return { units: [], dynamic: 'colorsAmongPermanents' };
  if (MANA_ONE_PERMANENT_COLOR_RE.test(effectText))
    return { units: [], dynamic: 'oneColorAmongPermanents' };
  // A painland: the self-damage rider applies as the mana is produced.
  {
    const m = effectText.match(MANA_WITH_SELF_DAMAGE_RE);
    if (m) {
      // Recurse for the production half rather than re-reading the symbols here. "Add {R} or {W}"
      // is ONE mana with two choices; Ancient Tomb's "Add {C}{C}" is TWO mana. Parsing the
      // symbols inline collapsed both into a single unit, so Ancient Tomb would have tapped for
      // one colorless and taken 2 damage for it.
      const base = parseManaProduction(m[1] as string, card);
      if (base !== null) {
        return { ...base, onActivate: [{ op: 'damageController', amount: Number(m[2]) }] };
      }
    }
  }
  // "Add {R} or {G}. Each opponent gains 1 life" (Grove of the Burnwillows).
  {
    const m = effectText.match(MANA_OPPONENTS_GAIN_RE);
    const base = m === null ? null : parseManaProduction(m[1] as string, card);
    if (m !== null && base !== null)
      return {
        ...base,
        onActivate: [{ op: 'eachOpponentGainsLife', amount: constant(Number(m[2])) }],
      };
  }
  // Brass Infiniscope: the delayed trigger is set up as the mana is made, without using the stack.
  {
    const m = effectText.match(
      /^(add [^.]+)\. when you next cast a spell with \{x\} in its mana cost this turn, you draw a card and gain half x life, rounded down\.?$/,
    );
    const base = m === null ? null : parseManaProduction(m[1] as string, card);
    if (base !== null)
      return {
        ...base,
        onActivate: [
          {
            op: 'nextCastThisTurn',
            filter: { kind: 'hasXInCost' },
            ability: {
              kind: 'triggered',
              optional: false,
              targets: [],
              effects: [
                { op: 'draw', count: constant(1) },
                {
                  op: 'gainLife',
                  amount: { kind: 'half', of: { kind: 'xValue' }, round: 'down' },
                },
              ],
              description: 'You draw a card and gain half X life, rounded down.',
            },
          },
        ],
      };
  }
  // The same with a life gain: still a mana ability (CR 605.1a), so the life is gained as the
  // mana is produced, without using the stack (CR 605.3a).
  {
    const m = effectText.match(MANA_WITH_LIFE_GAIN_RE);
    if (m) {
      const base = parseManaProduction(m[1] as string, card);
      if (base !== null)
        return { ...base, onActivate: [{ op: 'gainLife', amount: constant(Number(m[2])) }] };
    }
  }
  return null;
}

/**
 * Parse one whole line as a mana ability â€” cost and production. Returns null if it is not one.
 *
 * A cost paid in MANA is a mana ability like any other (CR 605.1a says nothing about what the
 * cost may be) — a filter land's `{W/B}, {T}`, Cabal Coffers' `{2}, {T}`. `planPayment` pays for
 * its own sources, so the cost is charged rather than ignored. `{X}` in that cost is still
 * refused, one layer down in `manaSourcesFor`: nobody announces X for an ability the payment
 * solver activates on its own.
 */
/**
 * The storage lands: "{1}, Remove X storage counters from this land: Add X mana in any
 * combination of {U} and/or {B}" (Dreadship Reef), and "{T}, Remove any number of storage counters
 * from this land: Add {C} for each storage counter removed this way" (Mage-Ring Network).
 */
function parseManaPerRemovedCounter(
  split: { costText: string; effectText: string },
  card: OracleCard,
): ManaAbilitySpec[] | null {
  const cost = split.costText.match(/^(.*?)remove (x|any number of) (\S+) counters from (.+)$/);
  if (cost === null) return null;
  const counter = cost[3] as string;
  const spend = split.effectText.match(MANA_SPEND_ONLY_RE);
  const made = (spend === null ? split.effectText : (spend[1] as string)).trim();
  let units: ManaUnit[];
  if (cost[2] === 'x') {
    const pair = made.match(
      /^add x mana in any combination of \{([wubrg])\} and\/or \{([wubrg])\}$/,
    );
    if (pair !== null)
      units = [[pair[1], pair[2]].map((symbol) => (symbol as string).toUpperCase() as Color)];
    else if (made === 'add x mana in any combination of colors') units = [ALL_COLORS];
    // "Add X mana of any one color" (Haruspex): one alternative ability for each color.
    else if (made === 'add x mana of any one color') units = ALL_COLORS.map((symbol) => [symbol]);
    else return null;
  } else {
    const each = made.match(/^add \{([wubrgc])\} for each (\w+) counter removed this way$/);
    if (each === null || each[2] !== counter) return null;
    units = [[(each[1] as string).toUpperCase() as Color | 'C']];
  }
  // One counter stands for X here: `amountFromCountersRemoved` sets the count of each alternative.
  const costs = parseActivationCosts(
    `${cost[1] as string}remove one ${counter} counter from ${cost[4] as string}`,
    card,
  );
  if (costs === null || hasPermanentOnlyCost(costs)) return null;
  const restriction = spend === null ? undefined : parseManaSpendClause(spend[2] as string, card);
  if (restriction === null) return null;
  return units.map((unit) => ({
    units: [unit],
    costs,
    amountFromCountersRemoved: true as const,
    ...(restriction === undefined ? {} : { restriction }),
  }));
}

/**
 * "{T}, Exile a card from your graveyard: Add one mana of any color." (Molt Tender), "Put a -0/-1
 * counter on this creature: Add {G}. Activate only once each turn." (Wall of Roots), "{R}, Return
 * this creature to its owner's hand: Add {C}{C}{R}. Activate only as a sorcery." (Grinning Ignus).
 */
function parseManualManaAbility(
  effectText: string,
  costs: AbilityCost[],
  card: OracleCard,
): ManaAbilitySpec[] | null {
  if (hasPermanentOnlyCost(costs.filter((cost) => !isManualManaCost(cost)))) return null;
  const limit = effectText.match(/^(.+)\. activate only (once each turn|as a sorcery)$/);
  const production = parseManaProduction(limit === null ? effectText : (limit[1] as string), card);
  if (production === null) return null;
  // An amount or symbols read off the board are settled only by the planner's replay.
  if (!activationInvariantProduction(production)) return null;
  return [
    {
      ...production,
      costs,
      manualOnly: true,
      ...(limit?.[2] === 'once each turn' ? { oncePerTurn: true as const } : {}),
      ...(limit?.[2] === 'as a sorcery' ? { sorceryOnly: true as const } : {}),
    },
  ];
}

function parseManaAbilityLines(lower: string, card: OracleCard): ManaAbilitySpec[] | null {
  // "{T}, Forage: …" (Thornvault Forager): a mana ability for each way to forage (CR 701.61a).
  const foraging = lower.match(/^(.*?)\bforage: (.+)$/);
  if (foraging !== null) {
    const ways = ['exile three cards from your graveyard', 'sacrifice a food'].map((way) =>
      parseManaAbilityLines(`${foraging[1] as string}${way}: ${foraging[2] as string}`, card),
    );
    return ways.some((way) => way === null) ? null : (ways as ManaAbilitySpec[][]).flat();
  }
  const split = splitActivation(lower);
  if (split === null) return null;
  // "A player of your choice adds {C}" (Victory Chimes): its controller may be that player.
  const own = manaForAnyPlayer(split.effectText);
  if (own !== null) return parseManaAbilityLines(`${split.costText}: ${own}`, card);
  const perCounter = parseManaPerRemovedCounter(split, card);
  if (perCounter !== null) return perCounter;
  const costs = parseActivationCosts(split.costText, card);
  if (costs === null) return null;
  // A mana ability activated from a graveyard has no zone here (CR 605.1a): leave it unread.
  if (costs.some((c) => c.kind === 'exileSelfFromGraveyard')) return null;
  // The mana planner doesn't track these costs. The simple ones are paid when the ability is
  // activated by hand (`manualOnly`); a mana ability with another stays unread.
  if (costs.some(isManualManaCost)) return parseManualManaAbility(split.effectText, costs, card);
  if (hasPermanentOnlyCost(costs)) return null;
  // Omit the default so every land and mana rock's spec stays byte-identical to before.
  const tapOnly = costs.length === 1 && costs[0]?.kind === 'tap';
  const withCosts = (spec: ManaAbilitySpec): ManaAbilitySpec =>
    tapOnly ? spec : { ...spec, costs };

  // "Choose a color. Add an amount of mana of that color equal to your devotion to that color."
  // (Nykthos.) The colour choice and the AMOUNT are the same decision — devotion is per colour —
  // and `ManaAbilitySpec` deliberately has no channel coupling a unit's chosen symbol to its own
  // count. So the choice is expressed as five alternative abilities of one permanent, which is
  // the machinery `manaSourcesFor` and `planPayment` already have for Haven of the Spirit
  // Dragon: alternatives share a `cardId` and at most one of them is tapped. Colours with zero
  // devotion resolve to zero units and drop out on their own.
  {
    const each = split.effectText.match(MANA_CHOSEN_COLOR_EACH_RE);
    const m =
      split.effectText.match(MANA_CHOSEN_COLOR_AMOUNT_RE) ??
      split.effectText.match(MANA_X_OF_ONE_COLOR_RE) ??
      each;
    if (m !== null) {
      const tail = each === null ? (m[1] as string) : `the number of ${each[1] as string}`;
      // "your devotion to that color" is per-colour, so each alternative reads its OWN colour.
      // Every other amount ("the number of creatures you control of the chosen type") is the
      // same number whichever colour is picked, and is parsed once.
      const perColour = tail === 'your devotion to that color';
      const shared = perColour ? null : parseDynamicCountValue(tail, card);
      if (perColour || (shared !== null && manaAmountEvaluable(shared))) {
        return ALL_COLORS.map((symbol) =>
          withCosts({
            units: [[symbol]],
            amount: perColour
              ? ({ kind: 'devotionTo', color: symbol as Color } as Value)
              : (shared as Value),
          }),
        );
      }
      return null;
    }
  }

  // "Put a charge counter on this artifact. Add X mana of any one color, where X is the number of
  // charge counters on this artifact" (Empowered Autogenerator): the new counter counts too.
  {
    const m = split.effectText.match(
      /^put an? (\w+) counter on (?:~|this artifact)\. (add x mana of any one color, where x is the number of (\w+) counters on (?:~|this artifact))$/,
    );
    const made = m === null ? null : (m[2] as string).match(MANA_X_OF_ONE_COLOR_RE);
    const amount = made == null ? null : parseDynamicCountValue(made[1] as string, card);
    if (m !== null && m[1] === m[3] && amount !== null) {
      const after: Value = { kind: 'plus', of: amount, n: 1 };
      if (!manaAmountEvaluable(after)) return null;
      return ALL_COLORS.map((symbol) =>
        withCosts({
          units: [[symbol]],
          amount: after,
          onActivate: [
            {
              op: 'putCounters',
              target: 'source',
              counter: m[1] as string,
              count: constant(1),
            },
          ],
        }),
      );
    }
  }

  const production = parseManaProduction(split.effectText, card);
  if (production === null) return null;
  return [withCosts(production)];
}

/**
 * Parse one line as an activated ability that uses the stack (CR 602). Returns null when the
 * costs or the effect are not fully readable â€” a partially-understood activated ability would
 * be an ability the engine charges the wrong price for.
 */
/** The costs a graveyard activation can pay: mana, and what `planSpellPayment` assigns. */
const GRAVEYARD_ACTIVATION_COSTS: ReadonlySet<AbilityCost['kind']> = new Set([
  'mana',
  'sacrificeOther',
  'discardCard',
  'payLife',
]);

/**
 * "Destroy target nonbasic land an opponent controls. That land's controller may search their
 * library for a basic land card, put it onto the battlefield, then shuffle", followed by your own
 * optional search (Demolition Field) or other effects (Volatile Fault's Treasure).
 */
function parseLandForLandEffect(
  effectText: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const m = effectText.match(/^(destroy target .+?\. .+?, then shuffle)(?:\. (.+))?$/);
  const removal = m === null ? null : parseRemoveAndControllerSearchBlock(m[1] as string, card);
  if (m === null || removal === null) return null;
  const rest = m[2];
  let after: Effect[] = [];
  if (
    rest ===
    'you may search your library for a basic land card, put it onto the battlefield, then shuffle'
  )
    after = [
      {
        op: 'chooseOne',
        options: [
          {
            description: 'Search your library for a basic land card',
            effects: [
              {
                op: 'searchLibrary',
                filter: allOf({ kind: 'supertype', value: 'Basic' }, ofType('Land')),
                destinations: [{ zone: 'battlefield' }],
              },
              { op: 'shuffle' },
            ],
          },
          { description: "Don't search your library", effects: [] },
        ],
      },
    ];
  else if (rest !== undefined) {
    const refuse: SlotAllocator = () => -1;
    for (const sentence of splitSentences(rest)) {
      const parsed = parseEffectSentence(sentence.replace(/^you create /, 'create '), refuse, card);
      if (parsed === null || JSON.stringify(parsed).includes('"target":')) return null;
      after.push(...parsed);
    }
  }
  const [target] = removal.targets as [TargetSpec];
  if (alloc(target.kind, target.filter, target.controller) !== 0) return null;
  return [...removal.effects, ...after];
}

/**
 * "[Cost]: [Effect]. Any player may activate this ability." (Feral Hydra) is the ability without
 * that sentence, open to everyone. Only costs of mana: another cost names its payer's own things.
 */
function parseActivatedLine(line: string, card: OracleCard): ActivatedAbility | null {
  const open = line.match(/^([^\n]+)\. any player may activate this ability\.?$/i);
  if (open === null) return parseActivatedLineForController(line, card);
  const ability = parseActivatedLineForController(`${open[1] as string}.`, card);
  if (ability === null || !ability.costs.every((cost) => cost.kind === 'mana')) return null;
  return {
    ...ability,
    anyPlayer: true,
    ability: { ...ability.ability, description: line },
  };
}

/** "It becomes a 0/0 Elemental creature with haste. It's still a land." */
const AWAKENED: CharacteristicChange[] = [
  { op: { layer: 4, addTypes: ['Creature'], addSubtypes: ['Elemental'] } },
  { op: { layer: 6, addKeyword: 'haste' } },
  { op: { layer: 7, sublayer: 'b', power: constant(0), toughness: constant(0) } },
];

/** A spell cast for its awaken cost: its own instructions, then the land's (CR 702.113a). */
function awakenedAbility(
  targets: readonly TargetSpec[],
  effects: readonly Effect[],
  counters: number,
): Ability {
  const land = targets.length;
  return {
    kind: 'spell',
    targets: [...targets, { kind: 'land', controller: 'you' }],
    effects: [
      ...effects,
      { op: 'putCounters', target: land, counter: '+1/+1', count: constant(counters) },
      {
        op: 'changeCharacteristics',
        target: land,
        duration: 'permanent',
        changes: AWAKENED,
      },
    ],
  };
}

/**
 * "This land is every nonbasic land type" (Planar Nexus): a characteristic-defining ability, so the
 * card has those types in every zone (CR 604.3), which is why they go on the definition.
 */
const EVERY_NONBASIC_LAND_TYPE = /^this land is every nonbasic land type\.?$/i;
const hasEveryNonbasicLandType = (card: OracleCard): boolean =>
  card.oracleText
    .split('\n')
    .some((line) => EVERY_NONBASIC_LAND_TYPE.test(line.replace(/\s*\([^)]*\)/g, '').trim()));

function parseActivatedLineForController(line: string, card: OracleCard): ActivatedAbility | null {
  // A modal activation arrives as its header line plus the bullet lines. Its "Activate only …"
  // restrictions trail the header ("{4}, {T}: Choose one. Activate only as a sorcery." —
  // Aetheric Amplifier), so they are stripped from that first line; the bullets rejoin after.
  const newline = line.indexOf('\n');
  const modeLines = newline < 0 ? '' : line.slice(newline).toLowerCase();
  let lower = (newline < 0 ? line : line.slice(0, newline)).toLowerCase().replace(/\.$/, '');
  let timing: 'any' | 'sorcery' | 'yourTurn' = 'any';
  let oncePerTurn = false;
  // The two "Activate only â€¦" restrictions are independent and can both appear, so they are
  // stripped in sequence rather than as alternatives of one pattern.
  const onceOnly = lower.match(/^(.+)\. activate only once each turn$/);
  if (onceOnly !== null) {
    oncePerTurn = true;
    lower = onceOnly[1] as string;
  }
  // "… only if <condition> and only as a sorcery" (Balustrade Wurm) is both restrictions, as is
  // "… only during your turn and only if <condition>" (Gutterbones).
  lower = lower
    .replace(/(\. activate only if .+) and only as a sorcery$/, '$1. activate only as a sorcery')
    // "Activate only as a sorcery and only if …" (Hall of Oracles).
    .replace(
      /\. activate only as a sorcery and only if (.+)$/,
      '. activate only if $1. activate only as a sorcery',
    )
    .replace(
      /(\. activate only if .+) and only during your turn$/,
      '$1. activate only during your turn',
    )
    .replace(
      /\. activate only during your turn and only if (.+)$/,
      '. activate only if $1. activate only during your turn',
    );
  const yourTurnOnly = lower.match(/^(.+)\. activate only during your (turn|upkeep)$/);
  if (yourTurnOnly !== null) {
    timing = 'yourTurn';
    lower = yourTurnOnly[1] as string;
  }
  const sorceryOnly = lower.match(/^(.+)\. activate only as a sorcery$/);
  if (sorceryOnly !== null) {
    timing = 'sorcery';
    lower = sorceryOnly[1] as string;
  }
  // "X can't be 0" (Katara, Water Tribe's Hope).
  // "This ability can't be copied and X can't be 0" (Gogo, Master of Mimicry).
  const nonzeroX = lower.match(/^(.+?)\. (this ability can't be copied and )?x can't be 0$/);
  if (nonzeroX !== null) lower = nonzeroX[1] as string;
  // "Sacrifice up to three permanents" (Baba Lysaga): X is how many, chosen from none to three.
  const upTo = lower.match(/^([^:]*\bsacrifice )up to (\w+) ([a-z]+s:.+)$/);
  const maxX = upTo === null ? null : parseAmount(upTo[2] as string);
  if (upTo !== null && maxX !== null) lower = `${upTo[1] as string}x ${upTo[3] as string}`;
  // "Sacrifice one or more artifacts" (Radiant Lotus): X is how many, at least one.
  const oneOrMore = lower.match(/^([^:]*\bsacrifice )one or more ([a-z]+s:.+)$/);
  if (oneOrMore !== null) lower = `${oneOrMore[1] as string}x ${oneOrMore[2] as string}`;
  // "Spend only black mana on X" (Crypt Rats).
  const xMana = lower.match(/^(.+)\. spend only (white|blue|black|red|green) mana on x$/);
  if (xMana !== null) lower = xMana[1] as string;
  // Heirloom Epic: creatures may be tapped for the cost's mana, which is all generic there.
  const tapsCreatures = lower.match(
    /^((?:\{\d+\}).+)\. for each mana in this ability's activation cost, you may tap an untapped creature you control rather than pay that mana$/,
  );
  if (tapsCreatures !== null) lower = tapsCreatures[1] as string;
  // "Activate only if this card is in your graveyard" (Glory) names where the ability functions.
  const inGraveyard = lower.match(/^(.+)\. activate only if this card is in your graveyard$/);
  if (inGraveyard !== null) lower = inGraveyard[1] as string;
  // "Activate only if <condition>." (CR 602.5b) — checked when activation is offered and paid.
  let condition: Condition | undefined;
  const onlyIf = lower.match(/^(.+)\. activate only if (.+)$/);
  if (onlyIf !== null) {
    const parsed = parseActivationCondition(onlyIf[2] as string, card);
    if (parsed === null) return null;
    condition = parsed;
    lower = onlyIf[1] as string;
  }
  if (yourTurnOnly?.[2] === 'upkeep') {
    if (condition !== undefined) return null;
    condition = { kind: 'duringStep', step: 'upkeep' };
  }
  // The header keeps its own punctuation: "choose one —" as printed, "choose one." restored.
  if (modeLines !== '') lower = `${lower}${/[\u2014-]$/.test(lower) ? '' : '.'}${modeLines}`;

  const printedSplit = splitActivation(lower);
  if (printedSplit === null) return null;
  const printedCosts = parseActivationCosts(printedSplit.costText, card);
  if (printedCosts === null) return null;
  const xColor = xMana === null ? undefined : COLOR_WORDS[xMana[2] as string];
  const costs = printedCosts.map((cost) =>
    cost.kind !== 'mana'
      ? cost
      : {
          ...cost,
          ...(tapsCreatures === null ? {} : { aid: 'tapCreatures' as const }),
          ...(xColor === undefined ? {} : { cost: { ...cost.cost, xColor } }),
        },
  );
  if (xMana !== null && !costs.some((cost) => cost.kind === 'mana' && (cost.cost.x ?? 0) > 0))
    return null;
  // Read below only for an ability of a permanent with one unmodal effect.
  if (nonzeroX !== null || costs.some((c) => c.kind === 'mana' && c.aid !== undefined)) {
    const announcesX = costs.some((c) => c.kind === 'mana' && (c.cost.x ?? 0) > 0);
    if (nonzeroX !== null && !announcesX) return null;
    if (modeLines !== '' || inGraveyard !== null) return null;
    if (costs.some((c) => c.kind === 'exileSelfFromGraveyard' || c.kind === 'discardSelf'))
      return null;
  }
  // "Destroy target noncreature artifact with mana value X" (Gorilla Shaman): the X in the cost.
  // A search has its own reading of it (Fiend Artisan).
  const split =
    costsAnnounceX(costs) && !/\bsearch your library\b/.test(printedSplit.effectText)
      ? { ...printedSplit, effectText: markAnnouncedX(printedSplit.effectText) }
      : printedSplit;
  if (costs.some((c) => c.kind === 'loyalty') || card.types.includes('Planeswalker')) {
    timing = 'sorcery';
    oncePerTurn = true;
  }

  // "{1}{B}: Return this card from your graveyard to the battlefield [tapped] [with two +1/+1
  // counters on it]." (Reassembling Skeleton, Retrofitted Transmogrant), "… to your hand"
  // (Gutterbones) — an ability that functions only from the graveyard (CR 113.6). Its costs are
  // mana and whatever the joint payment planner can pay (Cauldron Familiar's sacrificed Food).
  {
    const effects = parseReturnSelfFromGraveyard(split.effectText);
    const attached = /^(.+) attached to target creature$/.exec(split.effectText);
    const attachedEffects =
      attached === null || !card.subtypes.includes('Aura')
        ? null
        : parseReturnSelfFromGraveyard(attached[1] as string);
    const returned = effects ?? attachedEffects;
    if (returned !== null) {
      if (oncePerTurn || !costs.every((c) => GRAVEYARD_ACTIVATION_COSTS.has(c.kind))) return null;
      const effect = returned[0] as Effect;
      if (effects === null && effect.op !== 'returnSelfFromGraveyardToBattlefield') return null;
      return {
        costs,
        timing,
        zone: 'graveyard',
        ...(condition === undefined ? {} : { condition }),
        ability: {
          kind: 'activated',
          targets: effects === null ? [{ kind: 'creature' }] : [],
          effects:
            effects === null && effect.op === 'returnSelfFromGraveyardToBattlefield'
              ? [{ ...effect, target: 0 }]
              : returned,
          description: line,
        },
      };
    }
  }

  const modal = parseModalSpellBlock(split.effectText, card);
  if (modal !== null) {
    return {
      costs,
      timing,
      ...(oncePerTurn ? { oncePerTurn: true } : {}),
      ...(condition === undefined ? {} : { condition }),
      ability: {
        kind: 'activated',
        targets: modal.targets,
        effects: [],
        modes: modal.modes,
        description: line,
      },
    };
  }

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
  // "up to two target …" (Blood Fountain): a variable-count slot chosen as the ability is
  // activated (CR 115.1d, 602.2b), after every ordinary slot, or the line fails closed.
  let countSlotSeen = false;
  let ordinaryAfterCount = false;
  const ordinaryAlloc: SlotAllocator = (kind, filter, controller, graveyardOwnerScope, extra) => {
    if (countSlotSeen) ordinaryAfterCount = true;
    return alloc(kind, filter, controller, graveyardOwnerScope, extra);
  };
  const allocCount: CountSlotAllocator = (kind, count, controller, filter, extra) => {
    // Per-player slots are expanded only for a triggered ability (CR 603.3d).
    if (extra?.perPlayer === true) return -1;
    countSlotSeen = true;
    targets.push(
      kind === 'cardInGraveyard'
        ? {
            ...graveyardCardTarget('controller', {
              count,
              ...(filter === undefined ? {} : { filter }),
            }),
            ...extra,
          }
        : {
            kind,
            count,
            ...(controller !== undefined ? { controller } : {}),
            ...(filter !== undefined ? { filter } : {}),
            ...extra,
          },
    );
    return targets.length - 1;
  };
  const block = parseActivatedBlock(split.effectText, card, costs, targets);
  const effects: Effect[] =
    block?.effects ??
    parseHerdHeirloomEffect(split.effectText, alloc, card) ??
    parseLandForLandEffect(split.effectText, alloc, card) ??
    parseGraveyardExileCreatureRider(split.effectText, alloc) ??
    parseExileReturnAtNextEndStepBlock(split.effectText, alloc) ??
    parseDiesThisTurnReturnTappedBlock(split.effectText, alloc) ??
    parseTemporaryStayBlock(split.effectText, alloc, card) ??
    // Same reason as the spell path: this block's later sentences refer back to the first
    // ("them", "the rest"), so it must be matched whole rather than sentence by sentence.
    // Sensei's Divining Top prints it as an activated ability, not as a spell.
    parseLookAtTopBlock(split.effectText, card) ??
    // "Exile the top card of your library. … you may play that card" (Cori Mountain Monastery).
    parseExileTopPlayableBlock(split.effectText.toLowerCase()) ??
    parseRummageBlock(split.effectText.toLowerCase()) ??
    parseDoThenBlock(split.effectText.toLowerCase(), alloc, card, { allocCount }) ??
    [];
  if (effects.length === 0) {
    let lastTarget: number | undefined;
    let lastPlayerTarget: number | undefined;
    const announcesX = costsAnnounceX(costs);
    for (const printed of splitSentences(split.effectText)) {
      // "Put a +1/+1 counter on this creature. It gains vigilance until end of turn." (Mushroom
      // Watchdogs): after sentences that acted only on the source, "it" is the source.
      const sentence =
        effects.length > 0 && effects.every(actsOnlyOnSource)
          ? printed.replace(/^it (?=gains |gets )/i, '~ ')
          : printed;
      const slotsBefore = targets.length;
      const parsed = parseEffectSentence(sentence, ordinaryAlloc, card, {
        allocCount,
        ...(announcesX ? { announcesX: true as const } : {}),
        quotedActivated: (text) => parseActivatedLine(text, card),
        // "{X}: Until end of turn, creatures you control have base power and toughness X/X"
        // (Mirror Entity): X is announced as the ability is activated (CR 107.3a, 602.2b).
        ...(announcesX ? { xBound: true } : {}),
        ...(effects.filter(createsTokens).length === 1 ? { afterCreateToken: true } : {}),
        ...(lastTarget === undefined
          ? {}
          : { lastTarget, lastTargetHere: targetStaysOnBattlefield(effects, lastTarget) }),
        ...(lastPlayerTarget === undefined ? {} : { lastPlayerTarget }),
        ...lastMassOpt(effects),
      });
      if (parsed === null || ordinaryAfterCount) return null;
      appendSentenceEffects(effects, sentence, parsed);
      lastTarget = carriedTargetAfter(lastTarget, targets, slotsBefore, parsed);
      lastPlayerTarget = solePlayerTargetSince(targets, slotsBefore);
    }
  }
  if (effects.length === 0) return null;
  // An untargeted ability that adds mana is a mana ability (CR 605.1a), and the mana planner can't
  // pay these costs (Wall of Roots): it must not come back here as a stack ability.
  if (
    targets.length === 0 &&
    hasPermanentOnlyCost(costs) &&
    effects.some((e) => e.op === 'addMana')
  )
    return null;
  // An untargeted activated ability that adds mana is a mana ability (CR 605.1a). One whose count
  // the mana-ability parser refused as unevaluable there (Crypt of Agadeem's cards in a
  // graveyard) must not come back here as a stack ability: it stays unrecognized. A loyalty
  // ability is never a mana ability.
  if (
    targets.length === 0 &&
    !costs.some((c) => c.kind === 'loyalty') &&
    effects.some(
      (e) => e.op === 'addMana' && typeof e.amount === 'object' && !manaAmountEvaluable(e.amount),
    )
  )
    return null;
  // "{2}{G}, Exile this card from your graveyard: You gain 5 life." (CR 113.6, 602.5c): the
  // ability functions only from the graveyard. The graveyard payment path pays mana and the
  // exile, nothing else, so any other cost (or a once-per-turn limit it doesn't track) fails
  // closed.
  const functionsElsewhere =
    inGraveyard !== null ||
    costs.some((c) => c.kind === 'exileSelfFromGraveyard' || c.kind === 'discardSelf');
  // Only an activation from the battlefield announces an X that "mana value X" can read.
  if (functionsElsewhere && split.effectText.includes(ANNOUNCED_X)) return null;
  const fromGraveyard =
    inGraveyard !== null || costs.some((c) => c.kind === 'exileSelfFromGraveyard');
  if (
    fromGraveyard &&
    (oncePerTurn ||
      costs.some((c) => c.kind !== 'mana' && c.kind !== 'exileSelfFromGraveyard') ||
      // A mana ability from the graveyard doesn't use the stack (CR 605.1a): not this path.
      effects.some((e) => e.op === 'addMana'))
  )
    return null;

  // "Put this card from your hand onto the battlefield" (Urban Retreat) says the same by its effect.
  const entersFromHand = effects.some((e) => e.op === 'putSourceFromHandOntoBattlefield');
  if (
    entersFromHand &&
    (functionsElsewhere ||
      oncePerTurn ||
      costs.some((c) => c.kind !== 'mana' && c.kind !== 'returnPermanentToHand') ||
      costs.filter((c) => c.kind === 'returnPermanentToHand').length > 1)
  )
    return null;
  const functionsInHand = entersFromHand || costs.some((c) => c.kind === 'discardSelf');

  return {
    costs,
    timing,
    ...(oncePerTurn ? { oncePerTurn: true } : {}),
    ...(nonzeroX === null && oneOrMore === null ? {} : { minX: 1 }),
    ...(maxX === null ? {} : { maxX }),
    ...(condition === undefined ? {} : { condition }),
    ...(fromGraveyard ? { zone: 'graveyard' as const } : {}),
    // "Discard this card" can only be paid from the hand, so the ability functions there
    // (CR 112.6a) — channel lands, Boseiju and Otawara. Without the zone the battlefield loop
    // would offer it and `canPayNonManaCosts` would refuse the cost, making it dead either way.
    ...(functionsInHand ? { zone: 'hand' as const } : {}),
    ability: {
      kind: 'activated',
      targets,
      effects,
      ...(block?.targetsX === undefined ? {} : { targetsX: block.targetsX }),
      ...(nonzeroX?.[2] === undefined ? {} : { cantBeCopied: true as const }),
      description: line,
    },
  };
}

/**
 * Parse a continuous static ability or CDA into `StaticEffect`s (ADR 0005). `lower` is the
 * lowercased, period-stripped line with `~` substituted for the card name. Returns null when
 * unrecognized. One line can yield several effects: "Other Elves you control get +1/+1 and
 * have haste" is one layer-7d effect and one layer-6 effect over the same subject.
 */
/**
 * A count that reads each creature the buff reaches, not the board as a whole: "for each other
 * creature [on the battlefield / you control] that shares a creature type with it" (Coat of Arms,
 * Stoneforge Masterwork) and "for each of its colors" (Knight of New Alara).
 */
function parsePerAffectedCount(text: string): Value | null {
  const sharing = text.match(
    /^other creature (on the battlefield|you control) that shares (?:a|at least one) creature type with it$/,
  );
  if (sharing !== null)
    return {
      kind: 'othersSharingCreatureType',
      scope: sharing[1] === 'you control' ? 'you' : 'all',
    };
  return text === 'of its colors' ? { kind: 'colorsOfAffected' } : null;
}

/**
 * "Each legendary creature you control gets +1/+1 for each OTHER legendary creature you control"
 * (Heroes' Podium): "other" is than the creature that gets the bonus, not than the source, so each
 * one counts the whole group but itself. Read only when the group counted takes in every creature
 * the buff reaches, which is what makes one fewer right.
 */
function parseOthersOfAffectedGroup(
  text: string,
  affects: Selector,
  card: OracleCard,
): Value | null {
  const others = text.match(/^other (.+)$/);
  if (others === null) return null;
  const count = parseDynamicCountValue(`the number of ${others[1] as string}`, card);
  if (count?.kind !== 'countPermanents') return null;
  const parts = (selector: Selector): string[] =>
    (selector.kind === 'allOf' ? selector.of : [selector]).map((part) => JSON.stringify(part));
  const reached = parts(affects);
  return parts(count.selector).every((part) => reached.includes(part))
    ? { kind: 'minus', of: count, n: 1 }
    : null;
}

/**
 * A permanent-shaped static line. A reading whose affected set depends on what another effect in
 * the same or a later layer decides ("creatures you control with first strike have double strike",
 * Kwende: a layer 6 grant gated on layer 6 keywords) needs dependency ordering (CR 613.8) the layer
 * engine does not do, so it stays unrecognized.
 */
function parseStaticLine(lower: string, card: OracleCard): StaticEffect[] | null {
  // "… has protection from each color. This effect doesn't remove Auras." (Spectra Ward).
  const sparing = lower.match(/^(.+)\. this effect doesn't remove auras$/);
  if (sparing !== null) {
    const granted = parseStaticLine(sparing[1] as string, card);
    if (granted?.some(({ op }) => 'addProtection' in op) !== true) return null;
    return granted.map((effect) =>
      'addProtection' in effect.op
        ? { ...effect, op: { ...effect.op, sparesAuras: true } }
        : effect,
    );
  }
  const effects = parseStaticLineShapes(lower, card) ?? parseCharacteristicStatic(lower, card);
  if (effects?.some((effect) => selectorIsEventOnlyInLayer(effect.affects, effect.op.layer)))
    return null;
  return effects;
}

/**
 * "Enchanted creature loses all abilities and is a green Elk creature with base power and
 * toughness 3/3" (Kenrith's Transformation), "enchanted creature is a Treefolk with base power and
 * toughness 0/4 and loses all abilities" (Lignify), "commander creatures you own have base power
 * and toughness 10/10 and are Giants in addition to their other types" (Raised by Giants).
 */
function parseCharacteristicStatic(lower: string, card: OracleCard): StaticEffect[] | null {
  // 'Each non-Equipment artifact and non-Aura enchantment you control with mana value 4 or greater
  // is a 4/4 Elemental creature in addition to its other types and has indestructible, haste, and
  // "Whenever this creature …"' (Bello, Bard of the Brambles).
  const animates = lower.match(
    /^each non-equipment artifact and non-aura enchantment you control with mana value (\d+) or greater (is an? .+ in addition to its other types and has .+), and "(.+)"$/,
  );
  if (animates !== null) {
    const changes = parseCharacteristicPredicates(
      (animates[2] as string).replace(/, (?=[a-z ]+$)/, ' and '),
    );
    const quoted = parseQuotedGrant(animates[3] as string, card, card.name);
    if (changes === null || changes.some((change) => change.live === true) || quoted === null)
      return null;
    const affects = allOf(
      YOURS,
      anyOf(
        allOf(ofType('Artifact'), not(ofSubtype('Equipment'))),
        allOf(ofType('Enchantment'), not(ofSubtype('Aura'))),
      ),
      { kind: 'manaValueAtLeast', n: Number(animates[1]) },
    );
    return [
      ...changes.map(({ op }) => ({ affects, op })),
      ...quoted.map((op) => ({ affects, op })),
    ];
  }
  const m = lower
    .replace(/\. it (has|loses|is) /g, ' and $1 ')
    .match(
      /^([^"]+?) ((?:is an? |are (?!enchanted by )|loses? all abilities|(?:has|have) base power)[^]*)$/,
    );
  if (m === null) return null;
  const subject = m[1] as string;
  const affects: Selector | null = /^(?:enchanted|equipped) (?:creature|permanent)$/.test(subject)
    ? { kind: 'attachedToSource' }
    : subject === 'all permanents'
      ? { kind: 'allOf', of: [] }
      : subject === 'commander creatures you own'
        ? allOf(IS_COMMANDER, ofType('Creature'), { kind: 'owner', who: 'you' })
        : parseSubject(subject, card);
  if (affects === null) return null;
  const changes = parseCharacteristicPredicates(m[2] as string, { printed: card.oracleText });
  if (changes === null || changes.some((change) => change.live === true)) return null;
  // A type change that decides who a later part of the same effect applies to would need the
  // affected set carried from layer to layer (CR 613.6).
  if (
    affects.kind !== 'attachedToSource' &&
    changes.some(
      ({ op }) =>
        op.layer === 4 && (op.setTypes ?? op.setSubtypes ?? op.setCreatureSubtypes) !== undefined,
    )
  )
    return null;
  return changes.map(({ op }) => ({ affects, op }));
}

/**
 * "As long as <condition>, <static>" (Shimmer Dragon, Thraben Doomsayer). The condition is read
 * by the shared condition grammar and the static by `parseStaticLine`; each resulting effect
 * carries the condition, which the layer system checks when it gathers static effects. A body
 * that starts with a pronoun ("it has hexproof", Champion's Helm) refers back to an object named
 * in the condition, which this reading cannot bind, so it stays unparsed. A characteristic-
 * defining ability (layer 7a) can't be conditional (CR 604.3), so that shape is refused too.
 */
function parseConditionalStaticLine(lower: string, card: OracleCard): StaticEffect[] | null {
  // "During your turn, each non-Equipment artifact …" (Bello, Bard of the Brambles).
  const m = lower
    .replace(/^during your turn, (?=each non-)/, "as long as it's your turn, ")
    .match(/^as long as (.+?), (.+)$/);
  if (m === null) return null;
  const body = (m[2] as string).replace(
    /^this (?:creature|artifact|enchantment|land|vehicle|equipment|permanent) /,
    '~ ',
  );
  if (/^(?:it|they|that creature)\b/.test(body)) return null;
  const condition = parseConditionClause(m[1] as string, card);
  if (condition === null) return null;
  const effects = parseConditionalStaticBody(body, card);
  if (effects === null || effects.length === 0) return null;
  if (effects.some((effect) => effect.op.layer === 7 && effect.op.sublayer === 'a')) return null;
  return effects.map((effect) => ({
    ...effect,
    condition:
      effect.condition === undefined
        ? condition
        : { kind: 'allOf', of: [condition, effect.condition] },
  }));
}

/**
 * The body of a conditional static: one static line, or two joined by "and" when each half names
 * its own subject ("~ gets +2/+2 and creatures you control have vigilance", Angelic Field
 * Marshal). A half without a subject ("has flying") doesn't read on its own, so a split there fails.
 */
function parseConditionalStaticBody(body: string, card: OracleCard): StaticEffect[] | null {
  const one = (text: string): StaticEffect[] | null =>
    text.startsWith('~ ') ? parseSelfStaticBody(text, card) : parseStaticLine(text, card);
  const whole = one(body);
  if (whole !== null) return whole;
  for (let i = body.indexOf(' and '); i !== -1; i = body.indexOf(' and ', i + 1)) {
    const left = one(body.slice(0, i).replace(/,$/, ''));
    const right = left === null ? null : one(body.slice(i + 5));
    if (left !== null && right !== null) return [...left, ...right];
  }
  return null;
}

/**
 * A conditional static about the card itself ("~ gets +2/+2 and has flying"). The printed shape
 * is the same as an Aura's "enchanted creature gets …", so it is read through that grammar and
 * every effect's affected set is moved from the enchanted creature to the source itself.
 */
function parseSelfStaticBody(body: string, card: OracleCard): StaticEffect[] | null {
  const effects = parseStaticLine(`enchanted creature ${body.slice(2)}`, card);
  if (effects === null || effects.some((effect) => effect.affects.kind !== 'attachedToSource'))
    return null;
  return effects.map((effect) => ({ ...effect, affects: SELF }));
}

/**
 * A quoted ability a static grants ("Equipped creature has "Whenever this creature attacks, …""),
 * in its printed casing so it reads as printed on the board. The self name inside the quotes is
 * the granting card, not the creature that has the ability (CR 201.5a), so such text is refused.
 */
export function parseQuotedGrant(
  quoted: string,
  card: OracleCard,
  selfName: string,
): ContinuousOp[] | null {
  const shortName = selfName.split(',')[0] as string;
  const names = (card.oracleText.match(/"[^"]*"/g) ?? []).some((text) => text.includes(shortName));
  // "… for each Aura and Equipment attached to this creature other than Animal Friend": the one
  // name a quoted ability may use, since the layers can say which permanent grants it.
  if (/ attached to this creature other than ~\.?$/.test(quoted)) {
    const ops = parseQuotedAbility(quoted.replace(/ other than ~/, ''), card);
    return ops?.length === 1 && ops[0] !== undefined && 'addTrigger' in ops[0]
      ? [
          {
            ...ops[0],
            addTrigger: {
              ...ops[0].addTrigger,
              description: `${ops[0].addTrigger.description} other than ${selfName}.`,
            },
            exceptGranter: true,
          },
        ]
      : null;
  }
  if (names && quoted.includes('~')) return null;
  return parseQuotedAbility(quoted, card);
}

const NO_MAXIMUM_HAND_SIZE = 'you have no maximum hand size';

/** The layer-6 operations that give a permanent the ability quoted in lower case (CR 613.1f). */
function parseQuotedAbility(quoted: string, card: OracleCard): ContinuousOp[] | null {
  // The printed casing, so the granted ability reads as printed on the board.
  const at = card.oracleText.toLowerCase().indexOf(quoted);
  const printed = at < 0 ? quoted : card.oracleText.slice(at, at + quoted.length);
  // A granted mana ability (Karametra's Favor's "{T}: Add one mana of any color"): the creature
  // that has it taps for it, so summoning sickness applies to it (CR 302.6).
  const mana = parseManaAbilityLines(printed.toLowerCase(), card);
  if (mana !== null && mana.length === 1)
    return [{ layer: 6, addManaAbility: mana[0] as ManaAbilitySpec }];
  const activated = parseActivatedLine(printed, card);
  if (activated !== null) return [{ layer: 6, addActivatedAbility: activated }];
  const triggers = parseTriggerLine(printed, card);
  if (triggers !== null && triggers.length > 0)
    return triggers.map((ability) => ({ layer: 6, addTrigger: ability }));
  return parseQuotedStatic(quoted, card);
}

/**
 * The rules one permanent can give another. Each is read through `gatherRuleStatics` alone; other
 * kinds are also looked up on the printed card, where a granted one would be missed.
 */
const GRANTABLE_RULE_STATICS: ReadonlySet<RuleStatic['kind']> = new Set([
  'additionalCountersOnEntry',
  'costReduction',
  'drawReplacement',
  'lookTopLibrary',
  'noMaximumHandSize',
  'preventDamage',
]);

/** A quoted static ability: "Creature tokens you control get +2/+2" (Inspiring Leader). */
function parseQuotedStatic(quoted: string, card: OracleCard): ContinuousOp[] | null {
  const rules: RuleStatic[] | null =
    quoted === NO_MAXIMUM_HAND_SIZE
      ? [{ kind: 'noMaximumHandSize' }]
      : parseRuleStaticLine(quoted, card);
  if (rules !== null)
    return rules.every(
      (rule) =>
        GRANTABLE_RULE_STATICS.has(rule.kind) &&
        !(rule.kind === 'costReduction' && rule.selfOnly === true),
    )
      ? rules.map((rule) => ({ layer: 6, addRuleStatic: rule }))
      : null;
  const ops: ContinuousOp[] = [];
  for (const { affects, op, condition } of parseStaticLine(quoted, card) ?? []) {
    if (condition !== undefined || op.layer !== 7 || op.sublayer !== 'd') return null;
    if (typeof op.power !== 'number' || typeof op.toughness !== 'number') return null;
    ops.push({ layer: 6, addStaticEffect: { affects, op } });
  }
  return ops.length === 0 ? null : ops;
}

setTokenAbilityReader((text, card) => {
  const activated = parseActivatedLine(text, card);
  if (activated !== null) return { activatedAbilities: [activated] };
  const rules = parseRuleStaticLine(text.toLowerCase(), card);
  if (rules !== null) return { ruleStatics: rules };
  const conditional = text.toLowerCase().match(/^(~ .+?) as long as (.+)$/);
  const statics =
    conditional === null
      ? parseStaticLine(text.toLowerCase(), card)
      : parseConditionalStaticLine(
          `as long as ${conditional[2] as string}, ${conditional[1] as string}`,
          card,
        );
  return statics === null || statics.length === 0 ? null : { staticEffects: statics };
});

function parseStaticLineShapes(lower: string, card: OracleCard): StaticEffect[] | null {
  const allActivated = parseHasAllActivatedAbilities(lower, card);
  if (allActivated !== null) return allActivated;
  // "Creatures enchanted player controls get -1/-1" (Curse of Death's Hold): the line without its
  // "enchanted player controls", over that player's permanents only.
  {
    const m = card.subtypes.includes('Aura')
      ? lower.match(/^(creatures|lands|artifacts|permanents) enchanted player controls (.+)$/)
      : null;
    if (m !== null) {
      const all = parseStaticLineShapes(`${m[1] as string} ${m[2] as string}`, card);
      return (
        all?.map((effect) => ({
          ...effect,
          affects: allOf(effect.affects, { kind: 'controller', who: 'enchantedPlayer' }),
        })) ?? null
      );
    }
  }
  // "Creatures your opponents control lose flying and can't have or gain flying" (Archetype of
  // Imagination): a "can't have" denial holds against every grant, whatever its timestamp, so it
  // is the layer-6 `denyKeywords` op that applies after all of that layer's other effects.
  {
    const m = lower.match(/^(.+?) loses? ([a-z ]+?) and can't have or gain ([a-z ]+)$/);
    if (m !== null && m[2] === m[3] && KEYWORD_SET.has(m[2] as string)) {
      const affects = parseSubject(m[1] as string, card);
      if (affects === null) return null;
      return [{ affects, op: { layer: 6, denyKeywords: [m[2] as KeywordAbility] } }];
    }
  }
  if (lower === "~ can't be blocked") {
    return [{ affects: SELF, op: { layer: 6, setCantBeBlocked: true } }];
  }
  // "Blue creatures you control can't be blocked" (Deepchannel Mentor): a layer 6 evasion over a
  // mass subject. A subject read from layer 7 values (power) is refused by `parseStaticLine`.
  {
    const m = lower.match(/^(.+?) can't be blocked$/);
    const subject = m?.[1];
    if (
      subject !== undefined &&
      !/^(?:~|this |enchanted |equipped |it\b|target )/.test(subject) &&
      /\bcreatures\b/.test(subject)
    ) {
      const selector = parseMassSubject(subject, card);
      if (selector !== null)
        return [{ affects: selector, op: { layer: 6, setCantBeBlocked: true } }];
    }
  }
  // "Equipped creature can't be blocked and has shroud" (Whispersilk Cloak, Protective Bubble).
  {
    const m = lower.match(
      /^(enchanted|equipped) creature can't be blocked(?: and has ([a-z ,]+))?$/,
    );
    if (m !== null) {
      const affects: Selector = { kind: 'attachedToSource' };
      const out: StaticEffect[] = [{ affects, op: { layer: 6, setCantBeBlocked: true } }];
      if (m[2] !== undefined) {
        const kw = parseKeywordLine(m[2] as string);
        if (
          kw === null ||
          kw.keywords.length === 0 ||
          kw.ward !== undefined ||
          kw.protectionFrom !== undefined
        )
          return null;
        for (const keyword of kw.keywords)
          out.push({ affects, op: { layer: 6, addKeyword: keyword } });
      }
      return out;
    }
  }
  /**
   * The five basic land types (CR 305.6). Wastes is a land type but NOT a basic land type, so it
   * is deliberately absent - `docs/rules/comprehensive-rules.txt` is the authority here, and a
   * card reading "every basic land type" must not grant it.
   *
   * Distinct from `BASIC_LAND_MANA` in `continuous.ts`, which maps a subtype to the mana it makes
   * and DOES include Wastes, because a permanent that is a Wastes taps for {C}.
   */
  const BASIC_LAND_TYPES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;

  // Blood Moon â€” "Nonbasic lands are Mountains." (layer 4: set subtype, lose abilities.)
  if (lower === 'enchanted permanent is a colorless forest land') {
    return [
      {
        affects: { kind: 'attachedToSource' },
        op: { layer: 4, setTypes: ['Land'], setSubtypes: ['Forest'], loseAbilities: true },
      },
      { affects: { kind: 'attachedToSource' }, op: { layer: 5, setColors: [] } },
    ];
  }
  /*
   * "Lands you control are every basic land type in addition to their other types."
   * (Dryad of the Ilysian Grove, Leyline of the Guildpact) and the single-type twin
   * "Each land is a Swamp in addition to its other land types." (Urborg, Yavimaya).
   *
   * Both are layer-4 ADDITIONS, which is why the same `addSubtypes` op serves them: `finishLayer4`
   * keeps the printed types and `BASIC_LAND_MANA` derives the intrinsic mana ability from the
   * resulting subtype set, so the mana consequence falls out for free (see `continuous.ts`).
   *
   * The five basic land types are Plains, Island, Swamp, Mountain and Forest (CR 305.6,
   * `docs/rules/comprehensive-rules.txt`). Wastes is NOT one of them - do not add it.
   *
   * Note the difference in scope, which the printed text is precise about and this must be too:
   * "lands you control" is controller-restricted; Urborg's "each land" is every land in the game,
   * including opponents'.
   */
  if (lower === 'lands you control are every basic land type in addition to their other types') {
    return [
      {
        affects: allOf(ofType('Land'), YOURS),
        op: { layer: 4, addSubtypes: [...BASIC_LAND_TYPES] },
      },
    ];
  }
  {
    const m = lower.match(
      /^each land is an? (plains|island|swamp|mountain|forest) in addition to its other land types$/,
    );
    if (m !== null) {
      const subtype = m[1] as string;
      return [
        {
          affects: ofType('Land'),
          op: { layer: 4, addSubtypes: [subtype.charAt(0).toUpperCase() + subtype.slice(1)] },
        },
      ];
    }
  }
  // "Enchanted land is an Island" (Spreading Seas): it loses its other land types and the
  // abilities its rules text gives it, and has the new type's mana ability (CR 305.7).
  {
    const m = lower.match(/^enchanted land is an? (plains|island|swamp|mountain|forest)$/);
    if (m !== null)
      return [
        {
          affects: { kind: 'attachedToSource' },
          op: { layer: 4, setLandSubtype: titleCase(m[1] as string), loseAbilities: true },
        },
      ];
  }
  const nonbasics = lower.match(/^nonbasic lands are (plains|island|swamp|mountain|forest)s?$/);
  if (nonbasics !== null) {
    return [
      {
        affects: NONBASIC_LANDS,
        op: { layer: 4, setLandSubtype: titleCase(nonbasics[1] as string), loseAbilities: true },
      },
    ];
  }
  // Tarmogoyf â€” CDA (layer 7a): power = card types in all graveyards, toughness = that + N.
  {
    const m = lower.match(
      /^~['â€™]s power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus (\d+)$/,
    );
    if (m) {
      const types: Value = { kind: 'cardTypesInAllGraveyards' };
      return [
        {
          affects: { kind: 'self' },
          op: {
            layer: 7,
            sublayer: 'a',
            power: types,
            toughness: { kind: 'plus', of: types, n: Number(m[1]) },
          },
        },
      ];
    }
  }
  {
    const both = lower.match(/^~['’]s power and toughness are each equal to the number of (.+)$/);
    if (both !== null) {
      const selector = parseSubject(both[1] as string, card);
      if (selector !== null) {
        const count: Value = { kind: 'countPermanents', selector, scope: 'you' };
        return [
          {
            affects: { kind: 'self' },
            op: { layer: 7, sublayer: 'a', power: count, toughness: count },
          },
        ];
      }
    }
    const power = lower.match(/^~['’]s power is equal to the number of (.+)$/);
    if (power !== null) {
      const selector = parseSubject(power[1] as string, card);
      if (selector !== null) {
        // Only the POWER is characteristic-defining here, so toughness keeps its printed value.
        // A card printed with a "*" toughness would come through as NaN, and a CDA that sets a
        // NaN toughness is worse than leaving the line unmodeled.
        const printedToughness = Number(card.toughness ?? 0);
        if (!Number.isFinite(printedToughness)) return null;
        return [
          {
            affects: { kind: 'self' },
            op: {
              layer: 7,
              sublayer: 'a',
              power: { kind: 'countPermanents', selector, scope: 'you' },
              toughness: constant(printedToughness),
            },
          },
        ];
      }
    }
  }
  {
    const m = lower.match(
      /^(.+?) gets? ([+-]?[0-9]+|[+-]?x)[/]([+-]?[0-9]+|[+-]?x) for each (.+)$/,
    );
    if (m !== null) {
      const affects =
        (m[1] as string) === '~' ? { kind: 'self' as const } : parseSubject(m[1] as string, card);
      // "~ gets +2/+2 for each Aura attached to it" (Kor Spiritdancer): "it" is the source.
      const count: Value | null =
        (m[1] as string) === '~' && (m[4] as string) === 'aura attached to it'
          ? { kind: 'aurasAttachedToSource' }
          : (m[1] as string) === '~' && (m[4] as string) === 'aura and equipment attached to it'
            ? { kind: 'aurasAttachedToSource', subtype: 'AuraOrEquipment' }
            : (parsePerAffectedCount(m[4] as string) ??
              (affects !== null &&
              affects.kind !== 'self' &&
              affects.kind !== 'attachedToSource' &&
              (m[4] as string).startsWith('other ')
                ? parseOthersOfAffectedGroup(m[4] as string, affects, card)
                : parseDynamicCountValue('the number of ' + (m[4] as string), card)));
      if (affects !== null && count !== null) {
        // "-X/-X" keeps its sign: the count is negated, never applied as a bonus.
        const signed = (part: string): Value =>
          part.toLowerCase().includes('x')
            ? part.startsWith('-')
              ? { kind: 'negate', of: count }
              : count
            : { kind: 'times' as const, of: count, n: Number(part) };
        const power = signed(m[2] as string);
        const toughness = signed(m[3] as string);
        return [{ affects, op: { layer: 7, sublayer: 'd', power, toughness } }];
      }
    }
  }
  {
    const m = lower.match(/^(.+?) gets? ([+-]?x|\+0)\/([+-]?x|\+0), where x is (.+)$/);
    if (m !== null) {
      const affects =
        (m[1] as string) === '~' ? { kind: 'self' as const } : parseSubject(m[1] as string, card);
      const count = parseDynamicCountValue(m[4] as string, card);
      // "This creature gets -X/-X, where X is your life total" (Death's Shadow): the sign stays.
      const signed = (part: string): Value | null =>
        count === null
          ? null
          : part === '+0'
            ? constant(0)
            : part.startsWith('-')
              ? { kind: 'negate', of: count }
              : count;
      const power = signed(m[2] as string);
      const toughness = signed(m[3] as string);
      if (affects !== null && power !== null && toughness !== null)
        return [{ affects, op: { layer: 7, sublayer: 'd', power, toughness } }];
    }
  }
  if (lower === 'all creatures have double strike and attack each combat if able') {
    const affects = parseSubject('creatures', card);
    if (affects !== null) {
      return [
        { affects, op: { layer: 6, addKeyword: 'double strike' } },
        { affects, op: { layer: 6, setMustAttackEachCombat: true } },
      ];
    }
  }
  if (/^(?:all )?creatures(?: your opponents control)? attack each combat if able$/.test(lower)) {
    const affects = parseSubject(lower.slice(0, lower.indexOf(' attack')), card);
    if (affects !== null) return [{ affects, op: { layer: 6, setMustAttackEachCombat: true } }];
  }
  // "~ attacks each combat if able" (Toski, Darksteel Juggernaut) and "enchanted creature attacks
  // each combat if able": a requirement (CR 508.1d) on the source or the creature it is attached to.
  {
    const m = lower.match(/^(.+?) attacks? each combat if able$/);
    const subject = m === null ? null : (m[1] as string);
    const affects: Selector | null =
      subject === null
        ? null
        : SELF_OBJECT_RE.test(subject)
          ? SELF
          : subject === 'enchanted creature' || subject === 'equipped creature'
            ? { kind: 'attachedToSource' }
            : null;
    if (affects !== null) return [{ affects, op: { layer: 6, setMustAttackEachCombat: true } }];
  }
  // "Enchanted creature is legendary, gets +1/+1, and has flying, vigilance, and lifelink"
  // (On Serra's Wings): a layer-4 supertype grant plus the ordinary buff and keywords.
  {
    const m = lower.match(
      /^(enchanted|equipped) creature is legendary, gets ([+-]\d+)\/([+-]\d+),? and has ([a-z ,]+)$/,
    );
    const kw = m === null ? null : parseKeywordLine(m[4] as string);
    if (
      m !== null &&
      kw !== null &&
      kw.keywords.length > 0 &&
      kw.ward === undefined &&
      kw.protectionFrom === undefined
    ) {
      const affects: Selector = { kind: 'attachedToSource' };
      return [
        { affects, op: { layer: 4, addSupertypes: ['Legendary'] } },
        { affects, op: { layer: 7, sublayer: 'd', power: Number(m[2]), toughness: Number(m[3]) } },
        ...kw.keywords.map((keyword): StaticEffect => ({
          affects,
          op: { layer: 6, addKeyword: keyword },
        })),
      ];
    }
  }
  // "Enchanted/Equipped creature ... and is goaded" (CR 701.38 - it attacks each combat if able
  // and attacks a player other than the goad's controller if able).
  //
  // Anchored to the whole line and delegated back to the ordinary aura/equipment grammar for
  // everything BEFORE the goad, because that prefix carries real abilities: Ghoulish Impetus's
  // +1/+1 and deathtouch, Redemption Arc's indestructible. A loose `(.+) is goaded` would match
  // the entire prefix as a "subject", report the card modeled, and silently drop those - the
  // exact silent-drift failure `requireModeled` exists to catch. If the prefix does not parse,
  // this returns null so the card stays honestly unmodeled rather than half-modeled.
  {
    const affects: Selector = { kind: 'attachedToSource' };
    const goad: StaticEffect = { affects, op: { layer: 6, addGoad: true } };
    if (lower === 'enchanted creature is goaded' || lower === 'equipped creature is goaded') {
      return [goad];
    }
    const m = lower.match(/^(enchanted|equipped) creature (.*?),? and is goaded$/);
    if (m !== null) {
      // The printed form is an Oxford list ("gets +1/+1, has deathtouch, and is goaded"); the
      // anthem grammar spells the same thing with "and".
      const rest = (m[2] as string).replace(/, (has|have) /g, ' and $1 ');
      const parsed = parseStaticLine(`${m[1] as string} creature ${rest}`, card);
      return parsed === null ? null : [...parsed, goad];
    }
  }
  // Granted mana ability â€” Chromatic Lantern's `Lands you control have "{T}: Add â€¦"`.
  // Checked before ANTHEM_RE, whose "<subject> have <keywords>" arm would otherwise match this
  // line and reject it as an unimplemented keyword.
  {
    const m = lower.match(/^(.+?) have "(.+)"$/);
    if (m) {
      // The granted ability's own terminal period sits INSIDE the quotes, so the line-level
      // strip in the main loop never reaches it.
      // A grant of ALTERNATIVE abilities (the Nykthos shape) has no `addManaAbility` form —
      // layer 6 grants one ability — so it stays unmodeled rather than granting only the first.
      const granted = parseManaAbilityLines((m[2] as string).replace(/\.$/, ''), card);
      const affects = parseSubject(m[1] as string, card);
      if (granted !== null && granted.length === 1 && affects !== null) {
        return [{ affects, op: { layer: 6, addManaAbility: granted[0] as ManaAbilitySpec } }];
      }
    }
  }
  // "This creature and enchanted creature each get +1/+1 for each creature you control and +1/+1
  // for each Aura you control" (Eidolon of Countless Battles): two additive buffs to the same
  // pair, the source itself and whatever it enchants while bestowed.
  {
    const m = lower.match(
      /^~ and enchanted creature each get \+(\d+)\/\+(\d+) for each creature you control and \+(\d+)\/\+(\d+) for each aura you control$/,
    );
    if (m !== null) {
      const affects = anyOf(SELF, { kind: 'attachedToSource' });
      const perCreature: Value = {
        kind: 'countPermanents',
        selector: ofType('Creature'),
        scope: 'you',
      };
      const perAura: Value = { kind: 'countPermanents', selector: ofSubtype('Aura'), scope: 'you' };
      const buff = (count: Value, p: string, t: string): StaticEffect => ({
        affects,
        op: {
          layer: 7,
          sublayer: 'd',
          power: { kind: 'times', of: count, n: Number(p) },
          toughness: { kind: 'times', of: count, n: Number(t) },
        },
      });
      return [
        buff(perCreature, m[1] as string, m[2] as string),
        buff(perAura, m[3] as string, m[4] as string),
      ];
    }
  }
  // "Enchanted creature gets +10/+10 and has trample and annihilator 2" (Eldrazi Conscription):
  // annihilator is a triggered ability (CR 702.86a), granted as one in layer 6.
  {
    const m = lower.match(
      /^(enchanted|equipped) creature gets ([+-]\d+)\/([+-]\d+) and has ([a-z ,]+?) and annihilator (\d+)$/,
    );
    const parsed = m === null ? null : parseKeywordLine(m[4] as string);
    if (
      m !== null &&
      parsed !== null &&
      parsed.ward === undefined &&
      parsed.protectionFrom === undefined
    ) {
      const affects: Selector = { kind: 'attachedToSource' };
      const n = Number(m[5]);
      return [
        { affects, op: { layer: 7, sublayer: 'd', power: Number(m[2]), toughness: Number(m[3]) } },
        ...parsed.keywords.map((keyword): StaticEffect => ({
          affects,
          op: { layer: 6, addKeyword: keyword },
        })),
        {
          affects,
          op: {
            layer: 6,
            addTrigger: {
              kind: 'triggered',
              trigger: {
                when: 'attacks',
                subject: SELF_SUBJECT,
                defendingPlayerIsEventPlayer: true,
              },
              optional: false,
              targets: [],
              effects: [{ op: 'eventPlayerSacrificesPermanents', count: n }],
              description: `Annihilator ${n}`,
            },
          },
        },
      ];
    }
  }
  // "Equipped creature has menace, deathtouch, annihilator 1, and "Whenever …"" (Nazgûl
  // Battle-Mace): each part read as if it stood alone.
  {
    const m = lower.match(/^equipped creature has ([a-z ,]+), annihilator (\d+), and ("[^"]+")$/);
    const [plain, quoted] =
      m === null
        ? [null, null]
        : [
            parseStaticLine(
              `equipped creature gets +0/+0 and has ${(m[1] as string).replace(/, /, ' and ')} and annihilator ${m[2] as string}`,
              card,
            ),
            parseStaticLine(`equipped creature has ${m[3] as string}`, card),
          ];
    if (plain !== null && quoted !== null)
      return [...plain.filter(({ op }) => op.layer !== 7), ...quoted];
  }
  // "Enchanted creature gets +4/+4, has flying and first strike, and is an Angel in addition to
  // its other types" (Angelic Destiny): the creature type is a layer-4 addition (CR 205.1b), the
  // keywords layer 6 and the stats the same P/T modification sublayer as every attached buff.
  {
    const m = lower.match(
      /^(enchanted|equipped) creature gets ([+-]\d+)\/([+-]\d+), has ([a-z ]+?), and is an? ([a-z]+) in addition to its other types$/,
    );
    if (m !== null) {
      const affects: Selector = { kind: 'attachedToSource' };
      const subtype = titleCase(m[5] as string);
      const parsed = parseKeywordLine(m[4] as string);
      if (
        CREATURE_TYPES.includes(subtype) &&
        parsed !== null &&
        parsed.keywords.length > 0 &&
        parsed.ward === undefined &&
        parsed.protectionFrom === undefined
      )
        return [
          { affects, op: { layer: 4, addSubtypes: [subtype] } },
          ...parsed.keywords.map((keyword): StaticEffect => ({
            affects,
            op: { layer: 6, addKeyword: keyword },
          })),
          {
            affects,
            op: { layer: 7, sublayer: 'd', power: Number(m[2]), toughness: Number(m[3]) },
          },
        ];
    }
  }
  // Commander's Plate.
  {
    const m = lower.match(
      /^equipped creature gets \+(\d+)\/\+(\d+) and has protection from each color that's not in your commander's color identity$/,
    );
    if (m !== null) {
      const affects: Selector = { kind: 'attachedToSource' };
      return [
        {
          affects,
          op: { layer: 7, sublayer: 'd', power: Number(m[1]), toughness: Number(m[2]) },
        },
        { affects, op: { layer: 6, addProtectionOutsideCommanderIdentity: true } },
      ];
    }
  }
  // Dynamic attached buffs: "Equipped creature gets +1/+0 for each land you control"
  {
    const m = lower.match(
      /^(enchanted|equipped) creature gets ([+-]?\d+|[+-]?[xX])\/([+-]?[xX]|[+-]?\d+)(?: (for each|equal to) (.+?))?(?: and has ([a-z ,]+))?$/,
    );
    if (m) {
      const affects: Selector = { kind: 'attachedToSource' };
      const pStr = m[2] as string;
      const tStr = m[3] as string;
      const countClause = m[5];
      // "Enchanted creature gets +1/+1 for each enchantment you control and has first strike"
      // (Ethereal Armor): the trailing keywords are granted alongside the buff. Ward and
      // protection take their own ops below in the anthem arm; only plain keywords here.
      const kw = m[6] === undefined ? null : parseKeywordLine(m[6] as string);
      const grants: StaticEffect[] | null =
        m[6] === undefined
          ? []
          : kw === null ||
              kw.keywords.length === 0 ||
              kw.ward !== undefined ||
              kw.protectionFrom !== undefined
            ? null
            : kw.keywords.map((keyword) => ({ affects, op: { layer: 6, addKeyword: keyword } }));
      if (countClause && grants !== null) {
        // "for each <noun>" counts like the general arm above; a non-X amount multiplies it.
        // "for each Equipment attached to it" (Golem-Skin Gauntlets): "it" is the creature this
        // source is attached to, so the count is that creature's attachments, any controller.
        const attachedTo = countClause.match(
          /^(aura|equipment|aura and equipment) attached to it$/,
        );
        const countVal: Value | null =
          m[4] !== 'for each'
            ? null
            : attachedTo !== null
              ? {
                  kind: 'aurasAttachedToSource',
                  ...(attachedTo[1] === 'equipment' ? { subtype: 'Equipment' as const } : {}),
                  ...(attachedTo[1] === 'aura and equipment'
                    ? { subtype: 'AuraOrEquipment' as const }
                    : {}),
                  host: 'attachedTo' as const,
                }
              : parseDynamicCountValue('the number of ' + countClause, card);
        if (countVal !== null) {
          const power: Value | number = pStr.toLowerCase().includes('x')
            ? countVal
            : { kind: 'times', of: countVal, n: Number(pStr) };
          const toughness: Value | number = tStr.toLowerCase().includes('x')
            ? countVal
            : { kind: 'times', of: countVal, n: Number(tStr) };
          return [{ affects, op: { layer: 7, sublayer: 'd', power, toughness } }, ...grants];
        }
      } else if (m[6] !== undefined) {
        // "gets +2/+2 and has flying" without a count is the anthem arm's job.
      } else {
        const power: number = Number(pStr);
        const toughness: number = Number(tStr);
        return [{ affects, op: { layer: 7, sublayer: 'd', power, toughness } }];
      }
    }
  }
  // "Equipped creature gets +1/+1 and has \"Whenever this creature attacks, surveil 2.\""
  // (Candlestick): the pump and the granted ability, each read as its own line.
  {
    const m = lower.match(
      /^(enchanted|equipped) creature gets ([+-]\d+\/[+-]\d+) and has (.*".+")$/,
    );
    if (m) {
      const pump = parseStaticLineShapes(`${m[1] as string} creature gets ${m[2] as string}`, card);
      const grant = parseStaticLineShapes(`${m[1] as string} creature has ${m[3] as string}`, card);
      if (pump !== null && grant !== null) return [...pump, ...grant];
    }
  }
  // "Equipped creature has menace and mobilize X, where X is its power" (Infantry Shield).
  {
    const m = lower.match(
      /^(?:enchanted|equipped) creature has (?:([a-z ,]+?) and )?(mobilize (?:\d+|x, where x is .+))$/,
    );
    const keywords = m?.[1] === undefined ? [] : parseKeywordLine(m[1])?.keywords;
    const mobilize =
      m === null
        ? null
        : parseMobilize((m[2] as string).replace(/\bits power$/, "this creature's power"), card);
    if (
      mobilize !== null &&
      keywords !== undefined &&
      (m?.[1] === undefined || keywords.length > 0)
    ) {
      const affects: Selector = { kind: 'attachedToSource' };
      return [
        ...keywords.map((keyword) => ({ affects, op: { layer: 6 as const, addKeyword: keyword } })),
        { affects, op: { layer: 6, addTrigger: mobilize } },
      ];
    }
  }
  // Granted abilities: "Equipped creature has \"{T}: ...\""
  {
    // "Enchanted creature has flying and \"Sacrifice a creature: ...\"" (Fallen Ideal): printed
    // keywords ahead of the quoted ability are granted alongside it.
    const m = lower.match(/^(enchanted|equipped) creature has (?:([a-z ,]+?) and )?"(.+)"$/);
    if (m) {
      const affects: Selector = { kind: 'attachedToSource' };
      const keywordGrants: StaticEffect[] = [];
      if (m[2] !== undefined) {
        const parsed = parseKeywordLine(m[2] as string);
        if (
          parsed === null ||
          parsed.ward !== undefined ||
          parsed.protectionFrom !== undefined ||
          parsed.keywords.length === 0
        )
          return null;
        for (const keyword of parsed.keywords)
          keywordGrants.push({ affects, op: { layer: 6, addKeyword: keyword } });
      }
      // "Enchanted creature has \"You have no maximum hand size\" and \"Whenever …\"" (Nerd Rage).
      const grants = (m[3] as string)
        .split(/\.?" and "/)
        .map((quoted) => parseQuotedAbility(quoted.replace(/\.$/, ''), card));
      if (grants.every((ops): ops is ContinuousOp[] => ops !== null))
        return [...keywordGrants, ...grants.flat().map((op) => ({ affects, op }))];
    }
  }
  // "Commander creatures you own have \"When this creature enters or leaves the battlefield, draw
  // a card.\"" (Candlekeep Sage): ownership, not control (CR 108.3), so a commander an opponent
  // controls still has it, and the granted trigger is controlled by the creature's controller.
  {
    const m = lower.match(/^commander creatures you own have "(.+)"$/);
    if (m) {
      const affects = allOf(IS_COMMANDER, ofType('Creature'), { kind: 'owner', who: 'you' });
      const quoted = (m[1] as string).replace(/\.$/, '');
      if (quoted === ROOM_ABILITIES_TRIGGER_AGAIN)
        return [{ affects, op: { layer: 6, addRoomAbilityTrigger: true } }];
      // "{2}, Sacrifice an artifact: Put a +1/+1 counter on this creature and draw a card"
      // (Clan Crafter): an activated ability the commander has, "this creature" being it.
      return parseQuotedAbility(quoted, card)?.map((op) => ({ affects, op })) ?? null;
    }
  }
  // Anthems and lords â€” "Creatures you control get +1/+1", "Other Elves you control have haste".
  {
    const m = lower.match(ANTHEM_RE);
    if (m) {
      const affects = parseSubject(m[1] as string, card);
      if (affects === null) return null;
      const out: StaticEffect[] = [];
      if (m[2] !== undefined) {
        out.push({
          affects,
          op: { layer: 7, sublayer: 'd', power: Number(m[2]), toughness: Number(m[3]) },
        });
      }
      const keywordText = m[4] ?? m[5];
      // "Creatures you control have myriad" (Legion Loyalty), "Equipped creature has myriad"
      // (Blade of Selves): myriad is a triggered ability (CR 702.116a), granted in layer 6.
      const myriad =
        keywordText === undefined || parseKeywordLine(keywordText) !== null
          ? null
          : splitMyriadGrant(keywordText);
      if (myriad !== null) {
        for (const keyword of myriad.keywords)
          out.push({ affects, op: { layer: 6, addKeyword: keyword } });
        for (let i = 0; i < myriad.myriad; i++)
          out.push({ affects, op: { layer: 6, addTrigger: myriadAbility() } });
        return out;
      }
      // "… has firebending 2 as long as …" (Fire Nation Cadets): a triggered ability too.
      const firebending = keywordText === undefined ? null : parseFirebending(keywordText, card);
      if (firebending !== null)
        return [...out, { affects, op: { layer: 6, addTrigger: firebending } }];
      if (keywordText !== undefined) {
        const parsed = parseKeywordLine(keywordText);
        if (parsed === null) return null;
        for (const keyword of parsed.keywords) {
          out.push({ affects, op: { layer: 6, addKeyword: keyword } });
        }
        if (parsed.ward !== undefined)
          out.push({
            affects,
            op: { layer: 6, addWard: { kind: 'mana', cost: parsed.ward } },
          });
        if (parsed.protectionFrom !== undefined) {
          out.push({ affects, op: { layer: 6, addProtection: parsed.protectionFrom } });
        }
      }
      if (out.length > 0) return out;
    }
  }
  return null;
}

/**
 * "Other Dragon spells you cast cost {1} less to cast" (Eminence, The Ur-Dragon) â€” as long as
 * the source is in the command zone OR on the battlefield.
 */
const EMINENCE_COST_REDUCTION_RE =
  /^as long as ~ is in the command zone or on the battlefield, other (.+ spells?) you cast cost \{(\d+)\} less to cast$/;

/**
 * "During your turn, spells you cast cost {1} less to cast for each creature you control with
 * power 4 or greater" (Temur Battlecrier) â€” a dynamic amount, not a fixed one.
 */
const DYNAMIC_COST_REDUCTION_RE =
  /^during your turn, spells you cast cost \{(\d+)\} less to cast for each (.+)$/;

/** "Creature spells you control can't be countered" (Rhythm of the Wild). */
const CANT_BE_COUNTERED_RE = /^(.+ spells?) you control( with (?!power ).+)? can't be countered$/;

/** "Your opponents can't cast spells during your turn" (Dragonlord Dromoka). */
const CANT_CAST_SPELLS_RE = /^your opponents can't cast spells during your turn$/;

/** "You may cast Dragon spells from the top of your library" (Korlessa, Scale Singer). */
const ADDITIONAL_LAND_DROP_RE =
  /^you may play (an additional land|(?:one|two|three|four) additional lands?) (?:on |during )?each of your turns$/;
// "You may cast creature spells of the chosen type from the top of your library" (Realmwalker).
const CAST_FROM_LIBRARY_TOP_RE =
  /^you may cast ((?:.+ )?spells?(?: of the chosen type| with [a-z ]+)?) from the top of your library$/;
const PLAY_FROM_ZONE_RE =
  /^you may play (lands?|permanent cards?) from (the top of your library|your graveyard)$/;
const MULDROTHA_PLAY_RE =
  /^during each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard$/;
const REVEAL_TOP_LIBRARY_RE = /^play with the top card of your library revealed$/;
const ENCHANTED_LAND_MANA_RIDER_RE =
  /^whenever enchanted land is tapped for mana, its controller adds an additional ((?:\{[wubrgc]\})+|one mana of any color|two mana in any combination of colors)$/;
/**
 * "Whenever you tap a land for mana, add one mana of any type that land produced" (Mirari's
 * Wake) and "Whenever a player taps a land for mana, that player adds one mana of any type that
 * land produced" (Mana Flare): a triggered mana ability (CR 605.1b), so the extra mana is added
 * as the land's mana ability resolves, to the player who tapped it.
 */
const SAME_TYPE_LAND_MANA_RIDER_RE =
  /^whenever (you tap|a player taps) a land for mana, (?:add|that player adds) one mana of any type that land produced(?:, and (?:~|this enchantment) deals (\d+) damage to the player)?$/;
/** "Whenever you tap a Swamp for mana, add an additional {B}" (Nirkana Revenant, Crypt Ghast). */
const TAPPED_LAND_FIXED_MANA_RIDER_RE =
  /^whenever you tap an? ([a-z]+) for mana, add (?:an additional )?((?:\{[wubrgc]\})+)$/;
/** "Whenever a Forest is tapped for mana, its controller adds an additional {G}" (Vernal Bloom). */
const ANY_LAND_FIXED_MANA_RIDER_RE =
  /^whenever an? ([a-z]+) is tapped for mana, its controller adds an additional ((?:\{[wubrgc]\})+)$/;
/** "… adds an additional {G} for each Elf on the battlefield" (Elvish Guidance). */
const ENCHANTED_LAND_COUNTED_MANA_RE =
  /^whenever enchanted land is tapped for mana, its controller adds an additional \{([wubrgc])\} for each ([a-z]+) on the battlefield$/;

/**
 * "You may look at the top card of your library any time" (Korlessa, Realmwalker) - the
 * `lookTopLibrary` rule static: no legal action is created or withheld by knowing the top card,
 * but the controller's view shows it, which a player casting from the top (Realmwalker) needs.
 */
const LOOK_AT_TOP_ANY_TIME_RE = /^you may look at the top card of your library any time$/;

/**
 * "If a creature you control that entered this turn would deal damage, it deals twice that much
 * damage instead" (Neriv, Heart of the Storm) â€” a CR 616 damage-doubling replacement effect. A
 * literal match rather than a general subject parse: no other printed template this engine reads
 * combines "would deal damage â€¦ instead" with a subject clause, so there is nothing to
 * generalize yet.
 */
const DAMAGE_DOUBLED_RE =
  /^if a creature you control that entered this turn would deal damage, it deals twice that much damage instead$/;

const TOKEN_COUNT_DOUBLED_RE =
  /^(?:if an effect would create one or more tokens under your control, it creates twice that many(?: of those tokens)? instead|if one or more tokens would be created under your control, twice that many of those tokens are created instead)$/;

const COUNTER_COUNT_DOUBLED_RE =
  /^if an effect would put one or more counters on a permanent you control, it puts twice that many(?: of (?:each of )?those counters)? on that permanent instead$/;

const PLUS_COUNTER_ADDITION_RE =
  /^if one or more \+1\/\+1 counters would be put on a creature you control, that many plus one \+1\/\+1 counters are put on (?:that creature|it) instead$/;

const PLURAL_PERMANENT_TYPES: Record<string, Selector> = {
  artifacts: ofType('Artifact'),
  creatures: ofType('Creature'),
  enchantments: ofType('Enchantment'),
  lands: ofType('Land'),
  planeswalkers: ofType('Planeswalker'),
  'nonbasic lands': allOf(ofType('Land'), not(ofSupertype('Basic'))),
};

/**
 * A plain list of plural permanent types: "creatures", "artifacts and creatures", "artifacts,
 * creatures, and lands". Anything else (a controller, a quality, "other") is not read here, so
 * a caller that adds its own controller clause never silently drops a word.
 */
function parsePermanentTypeList(text: string): Selector | null {
  const words = text.split(/, and | and |, /);
  const selectors: Selector[] = [];
  for (const word of words) {
    const selector = PLURAL_PERMANENT_TYPES[word];
    if (selector === undefined) return null;
    selectors.push(selector);
  }
  if (selectors.length === 0) return null;
  return selectors.length === 1 ? selectors[0]! : anyOf(...selectors);
}

/**
 * One characteristic word of an object: a color ("red"), a card type ("artifact"), "non" plus a
 * card type ("nonartifact"), or a known subtype ("giant", "sliver").
 */
function parseCharacteristicWord(word: string, card: OracleCard): Selector | null {
  const color = COLOR_WORDS[word];
  if (color !== undefined) return ofColor(color);
  const type = CARD_TYPE_SINGULARS[word];
  if (type !== undefined) return ofType(type);
  const non = word.match(/^non(\w+)$/);
  if (non !== null) {
    const negated = CARD_TYPE_SINGULARS[non[1] as string];
    return negated === undefined ? null : not(ofType(negated));
  }
  const subtype = resolveSubtype(titleCase(word), card);
  return subtype === null ? null : ofSubtype(subtype);
}

/**
 * Characteristic words that qualify a noun: a list ("lizard, mouse, otter, or raccoon", "red or
 * artifact") matches any of them; adjacent words ("green creature") must all hold. Empty text
 * means no restriction (`undefined`); `null` is an unknown word.
 */
function parseCharacteristicPhrase(text: string, card: OracleCard): Selector | undefined | null {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  const alternatives = trimmed
    .split(/,? or |, /)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const parsed: Selector[] = [];
  for (const alternative of alternatives) {
    const words = alternative.split(' ');
    const each: Selector[] = [];
    for (const word of words) {
      const selector = parseCharacteristicWord(word, card);
      if (selector === null) return null;
      each.push(selector);
    }
    parsed.push(each.length === 1 ? each[0]! : allOf(...each));
  }
  return parsed.length === 1 ? parsed[0]! : anyOf(...parsed);
}

/**
 * "[You|Any player] may cast [filter] spells as though they had flash" (Vedalken Orrery, Quick
 * Sliver, Whirlwing Stormbrood's "sorcery spells and Dragon spells"), CR 601.3b.
 */
function parseCastAsThoughFlash(lower: string, card: OracleCard): RuleStatic[] | null {
  // "During each opponent's end step, you may cast spells as though they had flash" (Final-Word
  // Phantom).
  const endStep = lower.match(/^during each opponent's end step, (you may cast .+)$/);
  if (endStep !== null)
    return (
      parseCastAsThoughFlash(endStep[1] as string, card)?.map((rule) => ({
        ...(rule as Extract<RuleStatic, { kind: 'castAsThoughFlash' }>),
        condition: {
          kind: 'allOf' as const,
          of: [
            { kind: 'not' as const, of: { kind: 'yourTurn' as const } },
            { kind: 'duringStep' as const, step: 'end' as const },
          ],
        },
      })) ?? null
    );
  const m = lower.match(/^(you|any player) may cast (?:(.+?) )?spells as though they had flash$/);
  if (m === null) return null;
  const allPlayers = m[1] === 'any player';
  let filter: Selector | undefined;
  if (m[2] === 'historic') filter = parseSpellFilter('historic spells', card) ?? undefined;
  else if (m[2] !== undefined) {
    const parts = (m[2] as string).split(' spells and ');
    const selectors: Selector[] = [];
    for (const part of parts) {
      const selector = parseCharacteristicPhrase(part, card);
      if (selector === null || selector === undefined) return null;
      selectors.push(selector);
    }
    filter = selectors.length === 1 ? selectors[0]! : anyOf(...selectors);
  }
  return [
    {
      kind: 'castAsThoughFlash',
      ...(filter === undefined ? {} : { filter }),
      ...(allPlayers ? { allPlayers: true as const } : {}),
    },
  ];
}

/**
 * Replacements that change which tokens are created (CR 614.1a): "If one or more [creature] tokens
 * would be created under your control, those tokens plus a 1/1 white Soldier creature token are
 * created instead" (Queen Allenal), "… that many 4/4 white Angel creature tokens … are created
 * instead" (Divine Visitation), "If you would create one or more Treasure tokens, instead create
 * those tokens plus an additional Treasure token" (Xorn) and "If you would create a Food token,
 * instead create a Food token and a Treasure token" (Bilbo), which adds one for each.
 */
function parseTokenCreationReplacement(lower: string, card: OracleCard): RuleStatic[] | null {
  const instead = lower.match(
    /^(as long as this equipment is attached to a creature, )?(?:if|(the first time)) you would create one or more tokens(?: (each turn|during each of your turns))?, you may instead (.+)$/,
  );
  if (instead !== null) {
    const [, attached, firstTime, when, what] = instead;
    if ((firstTime === undefined) !== (when === undefined)) return null;
    const first =
      when === undefined
        ? {}
        : { first: when === 'each turn' ? ('eachTurn' as const) : ('yourTurns' as const) };
    const base = { kind: 'mayCreateTokensInstead' as const, ...first };
    if (what === 'create that many tokens that are copies of equipped creature')
      return attached === undefined ? null : [{ ...base, copying: 'equippedCreature' }];
    if (attached !== undefined) return null;
    if (
      what ===
      'choose a creature other than ~ and create that many tokens that are copies of that creature'
    )
      return [{ ...base, copying: 'anotherCreature' }];
    // "Create that many 2/2 green Cat creature tokens with haste or that many 3/1 …" (Jinnie Fay).
    const kinds = /^create that many (.+)$/.exec(what as string)?.[1]?.split(' or that many ');
    const specs = (kinds ?? []).map((face) => {
      const [made, ...more] =
        parseCreateTokenSentence(`create a ${face.replace(/\btokens\b/, 'token')}`, card, {}) ?? [];
      return made?.op === 'createToken' && made.tapped !== true && more.length === 0
        ? made.spec
        : null;
    });
    if (
      specs.length === 0 ||
      specs.some(
        (spec) =>
          spec === null ||
          [spec.power, spec.toughness].some((value) => typeof value === 'object' && value !== null),
      )
    )
      return null;
    return [{ ...base, alternatives: specs as TokenSpec[] }];
  }
  const WATCHED = {
    '': 'token',
    creature: 'Creature',
    artifact: 'Artifact',
    treasure: 'Treasure',
    food: 'Food',
    clue: 'Clue',
  } as const;
  const kind = '(?:(creature|artifact|treasure|food|clue) )?';
  const passive = lower.match(
    new RegExp(
      `^if one or more ${kind}tokens would be created under your control, (those tokens plus an? (?:additional )?|that many )(.+?) are created instead$`,
    ),
  );
  const active = lower.match(
    new RegExp(
      `^if you would create one or more ${kind}tokens, instead create those tokens plus an? (?:additional )?(.+)$`,
    ),
  );
  const each = lower.match(
    /^if you would create an? (treasure|food|clue) token, instead create an? \1 token and an? (.+)$/,
  );
  const [when, how, face] =
    passive !== null
      ? [passive[1], passive[2] === 'that many ' ? 'instead' : 'plusOne', passive[3]!]
      : active !== null
        ? [active[1], 'plusOne', active[2]!]
        : each !== null
          ? [each[1], 'plusEach', each[2]!]
          : [undefined, undefined, ''];
  if (how === undefined) return null;
  // Read as the sentence that would create one, for the keywords it is made with.
  const [created, ...more] =
    parseCreateTokenSentence(`create a ${face.replace(/\btokens\b/, 'token')}`, card, {}) ?? [];
  if (created?.op !== 'createToken' || created.tapped === true || more.length > 0) return null;
  const token = created.spec;
  // Nothing fixes a power or toughness that has to be counted.
  if ([token.power, token.toughness].some((value) => typeof value === 'object' && value !== null))
    return null;
  return [
    {
      kind: 'tokenCreationReplacement',
      when: WATCHED[(when ?? '') as keyof typeof WATCHED],
      how: how as 'plusOne' | 'plusEach' | 'instead',
      token,
    },
  ];
}

/**
 * Types your permanents have, and your spells and cards everywhere else too: "Creatures you control
 * are every creature type. The same is true for creature spells you control and creature cards you
 * own that aren't on the battlefield." (Maskwood Nexus), "… are the chosen type in addition to their
 * other types" (Arcane Adaptation), "… are artifacts in addition …" (Biotransference), and
 * Encroaching Mycosynth for nonland permanents. The battlefield half is a layer 4 effect.
 */
function parseTypesInEveryZone(
  lower: string,
  choseCreatureType: boolean,
): { battlefield: StaticEffect; elsewhere: RuleStatic[] } | null {
  if (lower === 'lands you control and land cards in your library are basic')
    return {
      battlefield: {
        affects: allOf(ofType('Land'), YOURS),
        op: { layer: 4, addSupertypes: ['Basic'] },
      },
      elsewhere: [
        { kind: 'alsoTypesOffBattlefield', ifType: 'Land', addTypes: [], libraryBasic: true },
      ],
    };
  const m = lower.match(
    /^(creature|nonland permanent)s you control are (every creature type|the chosen type|the chosen type in addition to their other types|artifacts in addition to their other types)\. the same is true for (creature|permanent) spells you control and (creature|nonland permanent) cards you own that aren't on the battlefield$/,
  );
  if (m === null) return null;
  const creatures = m[1] === 'creature';
  if ((m[3] === 'creature') !== creatures || m[4] !== m[1]) return null;
  const what = m[2]!;
  const change = what.startsWith('every')
    ? { op: { layer: 4, addAllCreatureTypes: true } as const, creatureTypes: 'all' as const }
    : what.startsWith('the chosen')
      ? what === 'the chosen type'
        ? {
            op: { layer: 4, setChosenCreatureSubtype: true } as const,
            creatureTypes: 'chosen' as const,
            replaces: true as const,
          }
        : { op: { layer: 4, addChosenSubtype: true } as const, creatureTypes: 'chosen' as const }
      : { op: { layer: 4, addTypes: ['Artifact'] }, addTypes: ['Artifact'] };
  // Only a creature has creature types, and the chosen one has to have been chosen.
  if ('creatureTypes' in change && !creatures) return null;
  if (what.startsWith('the chosen') && !choseCreatureType) return null;
  return {
    battlefield: {
      affects: allOf(creatures ? ofType('Creature') : not(ofType('Land')), YOURS),
      op: change.op as StaticEffect['op'],
    },
    elsewhere: (creatures
      ? ['Creature']
      : PERMANENT_CARD_TYPES.filter((type) => type !== 'Land' && type !== 'Artifact')
    ).map((ifType) => ({
      kind: 'alsoTypesOffBattlefield' as const,
      ifType,
      ...(creatures ? {} : { unlessType: 'Land' }),
      addTypes: 'addTypes' in change ? change.addTypes : [],
      ...('creatureTypes' in change ? { creatureTypes: change.creatureTypes } : {}),
      ...('replaces' in change ? { replaces: true as const } : {}),
    })),
  };
}

/**
 * Alternative costs for a class of spells (CR 118.9): "You may cast Dragon spells without paying
 * their mana costs" (Dracogenesis), "Any player may cast creature spells with mana value 3 or
 * less without paying their mana costs and as though they had flash" (Aluren), "You may pay {0}
 * rather than pay the mana cost for Zombie creature spells you cast" (Rooftop Storm) and "Once
 * each turn, you may pay {0} rather than pay the mana cost for a spell you cast with mana value X
 * or less, where X is …" (As Foretold).
 */
function parseAlternativeCostStatic(lower: string, card: OracleCard): RuleStatic[] | null {
  // Zaffai and the Tempests.
  const once = lower.match(
    /^once (each turn|during each of your turns), you may cast (an? .+ spell) from your hand without paying its mana cost$/,
  );
  if (once !== null) {
    const filter = parseSpellFilter(once[2] as string, card);
    return filter === null || filter === ANY_SPELL
      ? null
      : [
          {
            kind: 'castWithoutPayingManaCost',
            filter,
            from: 'hand',
            oncePerTurn: true,
            ...(once[1] === 'each turn' ? {} : { yourTurnOnly: true as const }),
          },
        ];
  }
  if (
    lower ===
    'rather than pay the mana cost for a spell, its controller may discard a card that shares a color with that spell'
  )
    return [
      { kind: 'castWithoutPayingManaCost', allPlayers: true, paidWith: 'discardSharingColor' },
    ];
  const without = lower.match(
    /^(you|any player) may cast (.+? spells|spells)( with mana value \d+ or (?:less|greater))?( from your hand)? without paying their mana costs( and as though they had flash)?$/,
  );
  const pay = lower.match(
    /^(once each turn, )?you may pay ((?:\{[0-9wubrgc]+\})+) rather than pay the mana cost for (.+?)( you cast)( from your hand| from exile)?( with mana value x or less, where x is (.+))?$/,
  );
  if (without === null && pay === null) return null;
  const phrase = without === null ? pay![3]! : `${without[2]}${without[3] ?? ''}`;
  const filter = parseSpellFilter(
    // "Spells with mana value 3 or less": the filter grammar reads one spell.
    phrase.replace(/\bspells(?= with )/, 'spell'),
    card,
  );
  if (filter === null) return null;
  const spells = filter === ANY_SPELL ? {} : { filter };
  if (without !== null)
    return [
      {
        kind: 'castWithoutPayingManaCost',
        ...spells,
        ...(without[4] === undefined ? {} : { from: 'hand' as const }),
        ...(without[1] === 'you' ? {} : { allPlayers: true as const }),
        ...(without[5] === undefined ? {} : { asThoughFlash: true as const }),
      },
    ];
  // "A spell" is one a turn and "spells" is every one: any other pairing is another rule.
  if ((pay![1] !== undefined) !== /^an? /.test(phrase)) return null;
  const { cost } = parseManaCost(pay![2]!.toUpperCase());
  if (cost === null) return null;
  const maxManaValue = pay![7] === undefined ? undefined : parseDynamicCountValue(pay![7], card);
  if (maxManaValue === null) return null;
  return [
    {
      kind: 'castWithoutPayingManaCost',
      ...spells,
      ...(totalPips(cost) === 0 ? {} : { cost }),
      ...(pay![5] === undefined
        ? {}
        : { from: pay![5] === ' from exile' ? ('exile' as const) : ('hand' as const) }),
      ...(pay![1] === undefined ? {} : { oncePerTurn: true as const }),
      ...(maxManaValue === undefined ? {} : { maxManaValue }),
    },
  ];
}

/**
 * Spell cost increases (CR 601.2f): "[filter] spells [your opponents cast] cost {N} more to cast"
 * (Thalia, Grand Arbiter Augustin IV, Aura of Silence) and "Each spell costs {N} more to cast
 * except during its controller's turn" (Defense Grid). A target-dependent increase ("spells your
 * opponents cast that target ...", Kasmina) is a different price rule and stays unparsed.
 */
function parseSpellCostIncrease(lower: string, card: OracleCard): RuleStatic[] | null {
  const grid = lower.match(
    /^each spell costs \{(\d+)\} more to cast except during its controller's turn$/,
  );
  if (grid !== null)
    return [{ kind: 'spellCostIncrease', amount: Number(grid[1]), exceptCastersTurn: true }];
  const m = lower.match(/^(?:(.+?) )?spells (your opponents cast )?cost \{(\d+)\} more to cast$/);
  if (m === null) return null;
  let filter: Selector | undefined;
  if (m[1] !== undefined) {
    const words = m[1] as string;
    const parsed = / and /.test(words)
      ? parseSpellFilter(`${words} spells`, card)
      : parseCharacteristicPhrase(words, card);
    if (parsed === null || parsed === undefined) return null;
    filter = parsed;
  }
  return [
    {
      kind: 'spellCostIncrease',
      amount: Number(m[3]),
      ...(filter === undefined ? {} : { filter }),
      ...(m[2] === undefined ? {} : { opponentsOnly: true as const }),
    },
  ];
}

/**
 * Damage replacements (CR 614.1a): "If [another] [qualifier] source [you control] would deal
 * [noncombat] damage to <recipient>, it deals double/triple that damage [to ...] instead" and
 * "... it deals that much damage plus N [to ...] instead" (Fiery Emancipation, Torbran, Solphim,
 * Tor Wauki, Valley Flamecaller's "a Lizard, Mouse, Otter, or Raccoon you control").
 */
function parseDamageReplacement(lower: string, card: OracleCard): RuleStatic[] | null {
  // "If a source would deal damage to enchanted player, …" (Curse of Bloodletting): any source.
  if (
    lower ===
      'if a source would deal damage to enchanted player, it deals double that damage to that player instead' &&
    card.subtypes.includes('Curse')
  )
    return [{ kind: 'damageReplacement', recipient: 'enchantedPlayer', factor: 2 }];
  // "If a red instant or sorcery spell you control would deal damage, …" (Fire Servant).
  {
    const spell = lower.match(
      /^if an? (.+) spell you control would deal damage, it deals (double|triple) that damage instead$/,
    );
    const filter = spell === null ? null : parseSpellFilter(`${spell[1]} spell`, card);
    if (spell !== null)
      return filter === null || filter === undefined
        ? null
        : [
            {
              kind: 'damageReplacement',
              sourceFilter: allOf(filter, YOURS),
              spellSource: true,
              recipient: 'any',
              factor: spell[2] === 'double' ? 2 : 3,
            },
          ];
  }
  // "Double all damage that sources you control of the chosen type would deal" (Collective
  // Inferno): any source of the type, a spell or a card in another zone included.
  if (lower === 'double all damage that sources you control of the chosen type would deal')
    return [
      {
        kind: 'damageReplacement',
        sourceFilter: allOf(YOURS, CHOSEN_SUBTYPE),
        recipient: 'any',
        factor: 2,
      },
    ];
  // An added amount this permanent's own state gives: "… plus an amount of damage equal to the
  // number of fire counters on ~ instead" (Fated Firepower), "instead it deals that much damage
  // plus X, where X is ~'s power" (Hawkeye, Young Avenger).
  {
    const added = lower.match(
      /^(if .+? would deal (?:noncombat )?damage to .+?), (?:it deals that much damage plus an amount of damage equal to (.+) instead|instead it deals that much damage plus x, where x is (.+))$/,
    );
    if (added !== null) {
      const amount = parseDynamicCountValue((added[2] ?? added[3]) as string, card);
      const fixed = parseDamageReplacement(
        `${added[1]}, it deals that much damage plus 1 instead`,
        card,
      )?.[0];
      if (
        fixed?.kind !== 'damageReplacement' ||
        (amount?.kind !== 'countersOnSelf' && amount?.kind !== 'powerOfSource')
      )
        return null;
      const { plus: _fixedPlus, ...rest } = fixed;
      return [{ ...rest, plusValue: amount }];
    }
  }
  const m = lower.match(
    /^if (?:(another) |an? )(.+?) would deal (noncombat )?damage to (a permanent or player|an opponent or a permanent an opponent controls|an opponent), it deals (double that damage|triple that damage|that much damage plus (\d+))(?: to that (?:permanent or player|player or permanent|player))? instead$/,
  );
  if (m === null) return null;
  const recipient =
    m[4] === 'a permanent or player'
      ? ('any' as const)
      : m[4] === 'an opponent'
        ? ('opponentPlayers' as const)
        : ('opponents' as const);
  // The "to that ..." echo must name the recipient the sentence did.
  const echo = lower.match(/ to that (permanent or player|player or permanent|player) instead$/);
  if (echo !== null && (echo[1] === 'player') !== (recipient === 'opponentPlayers')) return null;
  let subject = m[2] as string;
  if (!/(?:^| )source(?: you control)?$/.test(subject)) {
    // A creature subject with a condition ("a creature you control with a +1/+1 counter on it",
    // Uncivil Unrest) reads as a trigger subject does, against the source as it deals damage.
    const whole = /(?:^| )(?:creature|creatures)\b/.test(subject)
      ? parseTriggerSubject(subject, card)
      : null;
    if (whole !== null && /\bwith\b/.test(subject)) {
      return [
        {
          kind: 'damageReplacement',
          sourceFilter: whole,
          ...(m[1] === undefined ? {} : { excludesSelf: true as const }),
          permanentSource: true,
          recipient,
          ...(m[3] === undefined ? {} : { noncombatOnly: true as const }),
          ...damageReplacementAmount(m[5] as string, m[6]),
        },
      ];
    }
  }
  const yours = / you control$/.test(subject);
  if (yours) subject = subject.replace(/ you control$/, '');
  let filter: Selector | undefined;
  const named = subject === 'source' || / source$/.test(subject);
  if (named) {
    const qualifier = parseCharacteristicPhrase(subject.replace(/ ?source$/, ''), card);
    if (qualifier === null) return null;
    filter = qualifier;
  } else {
    // A creature-type list or "creature" itself (Valley Flamecaller, Gratuitous Violence).
    const qualifier = parseCharacteristicPhrase(subject, card);
    if (qualifier === null || qualifier === undefined) return null;
    filter = qualifier;
  }
  if (yours) filter = filter === undefined ? YOURS : allOf(filter, YOURS);
  return [
    {
      kind: 'damageReplacement',
      ...(filter === undefined ? {} : { sourceFilter: filter }),
      ...(m[1] === undefined ? {} : { excludesSelf: true as const }),
      // Without the word "source", the subject is a permanent (CR 109.2).
      ...(named ? {} : { permanentSource: true as const }),
      recipient,
      ...(m[3] === undefined ? {} : { noncombatOnly: true as const }),
      ...damageReplacementAmount(m[5] as string, m[6]),
    },
  ];
}

/**
 * Prevention statics that name the player, prevent only part of the damage, or do something else
 * besides (CR 615.5): Blessed Sanctuary, Djeru, Temple Altisaur, Angel of Suffering, The
 * Mindskinner, Panther Habit, Ironscale Hydra.
 */
function parseDamagePrevention(lower: string, card: OracleCard): RuleStatic[] | null {
  // "Prevent all damage that would be dealt to this creature" (Cho-Manno, Caduceus's grant).
  if (/^prevent all damage that would be dealt to (?:~|this creature)$/.test(lower))
    return [{ kind: 'preventDamage', recipientFilter: SELF }];
  const both = lower.match(
    /^prevent all (combat |noncombat )?damage that would be dealt to you and (creatures|permanents) you control$/,
  );
  if (both !== null)
    return [
      {
        kind: 'preventDamage',
        toYou: true,
        recipientFilter: both[2] === 'creatures' ? allOf(ofType('Creature'), YOURS) : YOURS,
        ...(both[1] === 'combat ' ? { combatOnly: true as const } : {}),
        ...(both[1] === 'noncombat ' ? { noncombatOnly: true as const } : {}),
      },
    ];
  if (
    /^all damage that would be dealt to you is dealt to (?:enchanted|equipped) creature instead$/.test(
      lower,
    )
  )
    return [{ kind: 'redirectDamageToYou', to: { kind: 'attachedToSource' } }];
  // "If a source would deal damage to a planeswalker you control, prevent 1 of that damage."
  const partly = lower.match(
    /^if a source would deal damage to (.+ you control), prevent (all but )?(\d+) of that damage$/,
  );
  if (partly !== null) {
    const recipientFilter = parseTriggerSubject((partly[1] as string).replace(/^an? /, ''), card);
    const n = Number(partly[3]);
    if (recipientFilter === null || n < 1) return null;
    return [
      {
        kind: 'preventDamage',
        recipientFilter,
        prevents: partly[2] === undefined ? { only: n } : { allBut: n },
      },
    ];
  }
  if (
    lower === 'if damage would be dealt to you, prevent that damage and mill twice that many cards'
  )
    return [{ kind: 'preventDamage', toYou: true, andThen: { do: 'mill', who: 'you', times: 2 } }];
  if (
    lower ===
    'if a source you control would deal damage to an opponent, prevent that damage and each opponent mills that many cards'
  )
    return [
      {
        kind: 'preventDamage',
        toOpponentsFromYourSources: true,
        andThen: { do: 'mill', who: 'eachOpponent', times: 1 },
      },
    ];
  if (
    lower ===
    'if equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it'
  )
    return [
      {
        kind: 'preventDamage',
        recipientFilter: { kind: 'attachedToSource' },
        andThen: { do: 'plusOneCounters', count: 'prevented' },
      },
    ];
  // Combat damage is only ever dealt by creatures (CR 510.2).
  if (
    /^if a creature would deal combat damage to (?:~|this creature), prevent that damage and put a \+1\/\+1 counter on (?:~|this creature)$/.test(
      lower,
    )
  )
    return [
      {
        kind: 'preventDamage',
        recipientFilter: SELF,
        combatOnly: true,
        andThen: { do: 'plusOneCounters', count: 1 },
      },
    ];
  // Undergrowth Champion and Ugin's Conjurant.
  const shed = lower.match(
    /^if damage would be dealt to (?:~|this creature) while it has a \+1\/\+1 counter on it, prevent that damage(?: and|,) remove (a|that many) \+1\/\+1 counters? from (?:~|this creature|it)(, then give each player a rad counter for each \+1\/\+1 counter removed this way)?$/,
  );
  if (shed !== null)
    return [
      {
        kind: 'preventDamage',
        recipientFilter: SELF,
        whileCounter: '+1/+1',
        andThen: {
          do: 'removePlusOneCounters',
          count: shed[1] === 'a' ? 1 : 'prevented',
          ...(shed[2] === undefined ? {} : { thenRadEach: true as const }),
        },
      },
    ];
  // Phyrexian Vindicator.
  if (
    /^if damage would be dealt to (?:~|this creature), prevent that damage\. when damage is prevented this way, (?:~|this creature|it) deals that much damage to any other target$/.test(
      lower,
    )
  )
    return [
      { kind: 'preventDamage', recipientFilter: SELF, andThen: { do: 'triggerPreventedDamage' } },
    ];
  return null;
}

/** Statics about a player's life total and about losing the game (Worship, Platinum Emperion). */
function parseLifeTotalStatic(lower: string): RuleStatic[] | null {
  if (lower === "your life total can't change") return [{ kind: 'lifeTotalCantChange' }];
  if (
    lower ===
    'if you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead'
  )
    return [{ kind: 'damageLifeFloor', whileYouControl: ofType('Creature') }];
  const replaced = lower.match(
    /^if you would lose the game, instead exile (?:~|this (?:creature|artifact|enchantment)) and your life total becomes (?:(\d+)|equal to your starting life total)$/,
  );
  if (replaced === null) return null;
  return [
    {
      kind: 'loseGameReplacement',
      life: replaced[1] === undefined ? 'startingLife' : Number(replaced[1]),
    },
  ];
}

function damageReplacementAmount(
  amount: string,
  plus: string | undefined,
): { factor: number } | { plus: number } {
  return amount === 'double that damage'
    ? { factor: 2 }
    : amount === 'triple that damage'
      ? { factor: 3 }
      : { plus: Number(plus) };
}

/** "If you would gain life, you gain twice that much life / that much life plus N instead." */
function parseLifeGainReplacement(lower: string): RuleStatic[] | null {
  const m = lower.match(
    /^if you would gain life, you gain (twice that much life|that much life plus (\d+)) instead$/,
  );
  if (m === null) return null;
  return [
    m[2] === undefined
      ? { kind: 'lifeGainReplacement', factor: 2 }
      : { kind: 'lifeGainReplacement', plus: Number(m[2]) },
  ];
}

/**
 * Rule-modifying statics (ADR 0010, Inc 13)â€” cost reduction, "can't be countered", "opponents
 * can't cast spells", casting from a non-hand zone. These have no permanent to apply a layer op
 * to (`rule-statics.ts`), so they are collected separately from `parseStaticLine`.
 */
/**
 * The attackers a block restriction covers, from the source's view: itself, the creature it is
 * attached to, a list of creature types ("Krakens, Leviathans, Octopuses, and Serpents you
 * control"), "each creature you control with a counter on it", or another subject phrase.
 */
function parseBlockRestrictionAttackers(text: string, card: OracleCard): Selector | null {
  if (text === '~' || text === 'this creature') return SELF;
  if (text === 'equipped creature' || text === 'enchanted creature')
    return { kind: 'attachedToSource' };
  const counter = text.match(/^(?:each )?creatures? you control with a counter on (?:it|them)$/);
  if (counter !== null) return allOf(ofType('Creature'), YOURS, { kind: 'hasAnyCounter' });
  const list = text.match(/^(.+?)( you control)?$/);
  if (list !== null && / and /.test(list[1] as string)) {
    const types = parseSubtypeList(list[1] as string, card);
    if (types === null) return null;
    return list[2] === undefined ? types : allOf(types, YOURS);
  }
  return parseSubject(text, card);
}

/** "Krakens, Leviathans, Octopuses, and Serpents" as any one of those subtypes, or null. */
function parseSubtypeList(text: string, card: OracleCard): Selector | null {
  const words = text.split(/, and |, or | and | or |, /).map((word) => word.trim());
  if (words.length < 2) return null;
  const selectors: Selector[] = [];
  for (const word of words) {
    if (!/^[a-z-]+$/.test(word)) return null;
    const subtype = resolveSubtype(titleCase(word), card);
    if (subtype === null) return null;
    selectors.push(ofSubtype(subtype));
  }
  return anyOf(...selectors);
}

/** The blockers a block restriction names: "Walls", "creatures with power 2 or less", "Oxen". */
function parseBlockRestrictionBlockers(text: string, card: OracleCard): Selector | null {
  const power = text.match(/^creatures with power (\d+) or (less|greater)$/);
  if (power !== null) {
    const n = Number(power[1]);
    return allOf(
      ofType('Creature'),
      power[2] === 'less' ? { kind: 'powerAtMost', n } : { kind: 'powerAtLeast', n },
    );
  }
  if (/ and | or |, /.test(text)) return parseSubtypeList(text, card);
  if (/^[a-z-]+$/.test(text)) {
    const subtype = resolveSubtype(titleCase(text), card);
    if (subtype !== null) return ofSubtype(subtype);
  }
  return parseMassSubject(text, card);
}

/**
 * Block restrictions (CR 509.1b): "<attackers> can't be blocked except by <blockers>" (Prowler's
 * Helm, Shifting Sliver, Silhana Ledgewalker), "... can't be blocked by <blockers>" (Steel Leaf
 * Champion, Ox Drover), "... by creatures with greater power" (Ant-Man), "... by more than one
 * creature" (Sunder Shaman, Flopsie), and "~ can't be blocked except by N or more creatures"
 * (Troll of Khazad-dum, N of three or more). An attached-creature line may lead with keywords
 * ("Enchanted creature has hexproof and can't be blocked by more than one creature", Alpha
 * Authority). Conditional forms ("as long as", "this turn", "that player controls") stay unparsed.
 */
function parseBlockRestrictionLine(
  lower: string,
  card: OracleCard,
): { statics: StaticEffect[]; rules: RuleStatic[] } | null {
  // "Creatures you control with power or toughness 1 or less can't be blocked" (Tetsuko): read as
  // blocks are declared, after every power and toughness change, so a rule and not a layer 6 effect.
  const small = lower.match(/^(.+) with power or toughness (\d+) or less can't be blocked$/);
  if (small !== null) {
    const base = parseSubject(small[1] as string, card);
    const n = Number(small[2]);
    if (base === null) return null;
    const attackers = allOf(base, anyOf(powerAtMost(n), { kind: 'toughnessAtMost', n }));
    return {
      statics: [],
      rules: [{ kind: 'blockRestriction', attackers, onlyBy: not(ofType('Creature')) }],
    };
  }
  // "Equipped creature can't be blocked as long as its power is 3 or less" (Thieves' Tools): the
  // same rule about the one creature.
  const weak = lower.match(
    /^(enchanted|equipped) creature can't be blocked as long as its (power|toughness) is (\d+) or (less|greater)$/,
  );
  if (weak !== null && !(weak[2] === 'toughness' && weak[4] === 'greater')) {
    const n = Number(weak[3]);
    const bound: Selector =
      weak[2] === 'toughness'
        ? { kind: 'toughnessAtMost', n }
        : weak[4] === 'less'
          ? powerAtMost(n)
          : powerAtLeast(n);
    return {
      statics: [],
      rules: [
        {
          kind: 'blockRestriction',
          attackers: allOf({ kind: 'attachedToSource' }, bound),
          onlyBy: not(ofType('Creature')),
        },
      ],
    };
  }
  const m = lower.match(
    /^(.+?) (?:(has|have) ([a-z ,]+) and )?can't be blocked (except )?by (.+)$/,
  );
  if (m === null) return null;
  const subject = m[1] as string;
  const attackers = parseBlockRestrictionAttackers(subject, card);
  if (attackers === null) return null;
  const statics: StaticEffect[] = [];
  if (m[3] !== undefined) {
    if (attackers.kind !== 'attachedToSource') return null;
    const kw = parseKeywordLine(m[3] as string);
    if (kw === null || kw.keywords.length === 0 || kw.ward !== undefined) return null;
    if (kw.protectionFrom !== undefined) return null;
    for (const keyword of kw.keywords)
      statics.push({ affects: attackers, op: { layer: 6, addKeyword: keyword } });
  }
  const except = m[4] !== undefined;
  const blockers = m[5] as string;
  if (except) {
    const many = blockers.match(/^(three|four|five|six|seven|eight|nine|ten) or more creatures$/);
    if (many !== null) {
      if (attackers.kind !== 'self') return null;
      const n = parseAmount(many[1] as string);
      if (n === null) return null;
      return { statics, rules: [{ kind: 'minBlockers', minimum: n }] };
    }
    const onlyBy = parseBlockRestrictionBlockers(blockers, card);
    if (onlyBy === null) return null;
    return { statics, rules: [{ kind: 'blockRestriction', attackers, onlyBy }] };
  }
  if (blockers === 'more than one creature')
    return { statics, rules: [{ kind: 'blockRestriction', attackers, maxBlockers: 1 }] };
  if (blockers === 'creatures with greater power')
    return { statics, rules: [{ kind: 'blockRestriction', attackers, notByGreaterPower: true }] };
  const notBy = parseBlockRestrictionBlockers(blockers, card);
  if (notBy === null) return null;
  return { statics, rules: [{ kind: 'blockRestriction', attackers, notBy }] };
}

/** "tapped creature" (Luminous Rebuke's "if it targets a tapped creature"): the noun, tapped. */
function parseTappedTargetNoun(noun: string, card: OracleCard): Selector | null {
  const m = noun.match(/^tapped (.+)$/);
  const selector = m === null ? null : parseSubject(m[1] as string, card);
  return selector === null ? null : allOf(selector, { kind: 'tapped' });
}

/** Hama Pashar's static, and what Dungeon Delver gives commander creatures. */
const ROOM_ABILITIES_TRIGGER_AGAIN =
  'room abilities of dungeons you own trigger an additional time';

/**
 * "If [subject] [event] causes a triggered ability of a permanent you control to trigger, that
 * ability triggers an additional time" (Yarok, Teysa Karlov, Isshin, Veyran), and "If a triggered
 * ability of [another] <tribe> you control triggers, it triggers an additional time" (Twinflame
 * Travelers, Katara). Other wordings of either stay unread.
 */
function parseAdditionalTriggerStatic(lower: string, card: OracleCard): RuleStatic[] | null {
  if (lower === ROOM_ABILITIES_TRIGGER_AGAIN)
    return [{ kind: 'roomAbilitiesTriggerAdditionalTime' }];
  const tribe = lower.match(
    /^if a triggered ability of (an?|another) ([a-z]+) you control triggers, (?:it|that ability) triggers an additional time$/,
  );
  if (tribe !== null) {
    const subtype = CREATURE_TYPE_BY_LOWER.get(tribe[2] as string);
    if (subtype === undefined) return null;
    return [
      {
        kind: 'triggerAdditionalTime',
        filter: { kind: 'subtype', value: subtype },
        ...(tribe[1] === 'another' ? { excludesSelf: true as const } : {}),
      },
    ];
  }
  const cause = lower.match(
    /^if (.+) causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/,
  )?.[1];
  if (cause === undefined) return null;
  if (cause === 'a player drawing a card')
    return [{ kind: 'triggerAdditionalOnEvent', event: 'drawsCard' }];
  if (cause === 'you casting or copying an instant or sorcery spell')
    return [
      {
        kind: 'triggerAdditionalOnEvent',
        event: 'castsOrCopiesSpell',
        filter: anyOf(ofType('Instant'), ofType('Sorcery')),
      },
    ];
  const object = cause.match(
    /^(an? .+) (entering|dying|attacking|dealing combat damage to a player)$/,
  );
  if (object === null) return null;
  // "A permanent" is every permanent: no subject to match.
  const subject =
    object[1] === 'a permanent' ? undefined : parseTriggerSubject(object[1] as string, card);
  if (subject === null) return null;
  const event = {
    entering: 'enters',
    dying: 'dies',
    attacking: 'attacks',
    'dealing combat damage to a player': 'dealsCombatDamageToPlayer',
  } as const;
  return [
    {
      kind: 'triggerAdditionalOnEvent',
      event: event[object[2] as keyof typeof event],
      ...(subject === undefined ? {} : { filter: subject }),
    },
  ];
}

/**
 * Restrictions on what matching permanents may do: "Enchanted creature can't attack or block, and
 * its activated abilities can't be activated" (Arrest), "Creatures without flying can't attack"
 * (Magus of the Moat), "Creatures can't attack you" (Blazing Archon), "Creatures with flying can't
 * block creatures you control" (Bower Passage), "Nonbasic lands don't untap during their
 * controllers' untap steps" (Back to Basics).
 */
function parseMatchingRestriction(lower: string, card: OracleCard): RuleStatic[] | null {
  const attached = /^enchanted (?:creature|permanent|artifact|land) (.+)$/.exec(lower)?.[1];
  if (attached !== undefined && card.subtypes.includes('Aura')) {
    const filter: Selector = { kind: 'attachedToSource' };
    if (attached === "doesn't untap during its controller's untap step")
      return [{ kind: 'doesntUntapMatching', filter }];
    const m = attached.match(
      /^can't (attack or block|attack|block)(, and its activated abilities can't be activated( unless they're mana abilities)?)?$/,
    );
    if (m === null) return null;
    return [
      ...combatBans(m[1] as string, filter),
      ...(m[2] === undefined
        ? []
        : [
            {
              kind: 'cantActivateAbilities' as const,
              who: 'all' as const,
              yourTurnOnly: false,
              filter,
              ...(m[3] === undefined ? {} : { exceptManaAbilities: true as const }),
            },
          ]),
    ];
  }
  // "Players can't untap more than one creature during their untap steps" (Smoke).
  const limited = lower.match(
    /^players can't untap more than (\w+) (.+) during their untap steps$/,
  );
  if (limited !== null) {
    const max = parseAmount(limited[1] as string);
    // "Two permanents" (Static Orb) narrows nothing.
    const noun = limited[2] as string;
    const filter = noun === 'permanents' ? allOf() : parseMassSubject(noun, card);
    return max === null || max < 1 || filter === null
      ? null
      : [{ kind: 'untapLimit', filter, max }];
  }
  const untap = lower.match(/^(.+) don't untap during their controllers' untap steps$/);
  if (untap !== null) {
    const filter = parseMassSubject(untap[1] as string, card);
    return filter === null ? null : [{ kind: 'doesntUntapMatching', filter }];
  }
  // "Creatures with power greater than the number of cards in your hand can't attack" (Ensnaring
  // Bridge): the number is read as attackers are declared.
  const outgrown = lower.match(
    /^creatures with power greater than (the number of .+) can't attack$/,
  );
  if (outgrown !== null) {
    const powerAbove = parseDynamicCountValue(outgrown[1] as string, card);
    return powerAbove === null
      ? null
      : [{ kind: 'cantAttackMatching', filter: ofType('Creature'), powerAbove }];
  }
  // The subject is a plural group of creatures; "this creature" and "~" are other rules.
  const m = lower.match(
    /^((?:[a-z]+ )*creatures(?: you control| your opponents control)?(?: with(?:out)? .+?)?) can't (attack you(?: or planeswalkers you control)?|block creatures you control|attack or block|attack|block)$/,
  );
  if (m === null) return null;
  const filter = parseMassSubject(m[1] as string, card);
  if (filter === null) return null;
  const ban = m[2] as string;
  if (ban.startsWith('attack you'))
    return [
      { kind: 'attackRestriction', filter, includePlaneswalkers: ban.endsWith('you control') },
    ];
  if (ban === 'block creatures you control')
    return [
      { kind: 'blockRestriction', attackers: allOf(ofType('Creature'), YOURS), notBy: filter },
    ];
  return combatBans(ban, filter);
}

/** "Can't attack or block", "can't attack" or "can't block" for permanents matching `filter`. */
function combatBans(ban: string, filter: Selector): RuleStatic[] {
  return [
    ...(ban === 'block' ? [] : [{ kind: 'cantAttackMatching' as const, filter }]),
    ...(ban === 'attack' ? [] : [{ kind: 'cantBlockMatching' as const, filter }]),
  ];
}

/**
 * "Activated abilities of creatures you control cost {2} less to activate. This effect can't
 * reduce the mana in that cost to less than one mana." (Training Grounds), the same for an Aura's
 * "Enchanted artifact's activated abilities" (Power Artifact), and "Cycling abilities you activate
 * cost {2} less to activate." (Fluctuator). Without "you control" every player's abilities are
 * discounted (Heartstone).
 */
function parseActivationDiscount(lower: string, card: OracleCard): RuleStatic[] | null {
  const equips = lower.match(
    /^equip abilities you activate that target (?:~|this creature) cost \{(\d+)\} less to activate$/,
  );
  if (equips !== null)
    return [
      {
        kind: 'costReduction',
        appliesTo: 'activate',
        equipTarget: SELF,
        amount: constant(Number(equips[1])),
      },
    ];
  const cycling = lower.match(/^cycling abilities you activate cost \{(\d+)\} less to activate$/);
  if (cycling !== null)
    return [
      {
        kind: 'costReduction',
        appliesTo: 'activate',
        cyclingOnly: true,
        amount: constant(Number(cycling[1])),
      },
    ];
  const m = lower.match(
    /^(?:activated abilities of (.+?)|enchanted (?:artifact|creature|permanent)'s activated abilities) cost \{(\d+|x)\} less to activate(?:, where x is (?:~|[a-z' ]+)'s power)?(\. this effect can't reduce the mana in that cost to less than one mana)?$/,
  );
  if (m === null) return null;
  const isX = m[2] === 'x';
  if (isX !== lower.includes(', where x is ')) return null;
  if (isX && !lower.includes("where x is ~'s power")) return null;
  const subject = m[1];
  if (subject === undefined && !card.subtypes.includes('Aura')) return null;
  // Cards outside the battlefield ("activated abilities of cards in your graveyard") are priced
  // elsewhere, and a mass subject reads only permanents.
  const filter: Selector | null =
    subject === undefined ? { kind: 'attachedToSource' } : parseMassSubject(subject, card);
  if (filter === null) return null;
  return [
    {
      kind: 'costReduction',
      appliesTo: 'activate',
      amount: isX ? { kind: 'powerOfSource' } : constant(Number(m[2])),
      filter,
      // The filter itself says whose permanents count, whoever activates their abilities.
      allPlayers: true,
      ...(m[3] === undefined ? {} : { minimumMana: 1 }),
    },
  ];
}

/**
 * "<Filter> spells you cast [from your hand] have cascade / convoke / improvise" (The First
 * Sliver, Chief Engineer, Inspiring Statuary), "Commander spells you cast have cascade"
 * (Flamekin Herald) and "The first spell you cast [from exile] each turn has cascade"
 * (Maelstrom Nexus, Wild-Magic Sorcerer).
 */
function parseGrantedSpellKeyword(lower: string, card: OracleCard): RuleStatic[] | null {
  const first = lower.match(
    /^the first (.+? )?spell you cast( from exile)? each turn( that mana from a treasure was spent to cast)? has cascade$/,
  );
  if (first !== null) {
    const filter = first[1] === undefined ? ANY_SPELL : parseSpellFilter(`${first[1]}spell`, card);
    if (filter === null) return null;
    return [
      {
        kind: 'spellsHaveCascade',
        firstEachTurn: true,
        ...(first[2] === undefined ? {} : { castFrom: 'exile' }),
        ...(first[3] === undefined ? {} : { treasureManaSpent: true }),
        ...(filter === ANY_SPELL ? {} : { filter }),
      },
    ];
  }
  // Abaddon the Despoiler.
  if (
    lower ===
    'during your turn, spells you cast from your hand with mana value x or less have cascade, where x is the total amount of life your opponents have lost this turn'
  )
    return [
      {
        kind: 'spellsHaveCascade',
        castFrom: 'hand',
        yourTurnOnly: true,
        maxManaValue: { kind: 'totalLifeLostThisTurn', who: 'opponents' },
      },
    ];
  if (lower === 'if you would lose unspent mana, that mana becomes colorless instead')
    return [{ kind: 'unspentManaBecomesColorless' }];
  // Trinisphere.
  const minimum = lower.match(
    /^as long as this artifact is untapped, each spell that would cost less than (\w+) mana to cast costs (\w+) mana to cast$/,
  );
  if (minimum !== null && minimum[1] === minimum[2]) {
    const mana = parseAmount(minimum[1] as string);
    return mana === null ? null : [{ kind: 'spellsCostAtLeast', minimumMana: mana }];
  }
  // Thrumming Stone, Silverquill Lecturer, Silverquill the Disputant, Hunting Velociraptor.
  const granted = lower.match(
    /^(?:(.*?spells) you cast have|each (.*?spell) you cast has) (?:(ripple|casualty) (\d+)|(demonstrate)|prowl ((?:\{[^}]+\})+))$/,
  );
  if (granted !== null) {
    const filter = parseSpellFilter((granted[1] ?? granted[2]) as string, card);
    if (filter === null) return null;
    let grants: GrantedSpellKeyword;
    if (granted[3] === 'ripple') grants = { ability: 'ripple', cards: Number(granted[4]) };
    else if (granted[3] === 'casualty') grants = { ability: 'casualty', power: Number(granted[4]) };
    else if (granted[5] !== undefined) grants = { ability: 'demonstrate' };
    else {
      const { cost, unsupportedSymbols } = parseManaCost((granted[6] as string).toUpperCase());
      if (cost === null || unsupportedSymbols.length > 0) return null;
      grants = { ability: 'prowl', cost };
    }
    return [{ kind: 'spellsHaveKeyword', ...(filter === ANY_SPELL ? {} : { filter }), grants }];
  }
  // Hatchery Sliver.
  const replicates = lower.match(
    /^each (.*?spell) you cast has replicate\. the replicate cost is equal to its mana cost$/,
  );
  if (replicates !== null) {
    const filter = parseSpellFilter(replicates[1] as string, card);
    return filter === null
      ? null
      : [{ kind: 'spellsHaveKeyword', filter, grants: { ability: 'replicate' } }];
  }
  if (lower === 'spend only mana produced by creatures to cast this spell')
    return [{ kind: 'onlyCreatureMana' }];
  if (lower === 'your opponents play with their hands revealed')
    return [{ kind: 'opponentsRevealHands' }];
  const lifelink = lower.match(/^(.*?spells) you control have lifelink$/);
  if (lifelink !== null) {
    const filter = parseSpellFilter(lifelink[1] as string, card);
    return filter === null ? null : [{ kind: 'spellsHaveLifelink', filter }];
  }
  if (lower === 'for each {b} in a cost, you may pay 2 life rather than pay that mana')
    return [{ kind: 'payLifeForBlackMana' }];
  // "You can spend mana of any type to cast creature spells" (Vizier of the Menagerie).
  const anyType = lower.match(/^you can spend mana of any type to cast (.*?spells)$/);
  if (anyType !== null) {
    const filter = parseSpellFilter(anyType[1] as string, card);
    return filter === null ? null : [{ kind: 'spendAnyTypeToCast', filter }];
  }
  // "Instant and sorcery spells you control have split second" (Samut): read while it's on the stack.
  const controlled = lower.match(/^(.*?spells) you control have split second$/);
  if (controlled !== null) {
    const filter = parseSpellFilter(controlled[1] as string, card);
    if (filter === null) return null;
    return [{ kind: 'spellsHaveSplitSecond', ...(filter === ANY_SPELL ? {} : { filter }) }];
  }
  if (lower === 'if you would flip a coin, instead flip two coins and ignore one')
    return [{ kind: 'flipsTwoCoins' }];
  const tableRule = parseTableRule(lower);
  if (tableRule !== null) return tableRule;
  const m = lower.match(
    /^(.*?spells) you cast( from your hand)?( with mana value \d+ or greater)? have (cascade|"cascade, cascade[.,]?"|convoke|improvise)$/,
  );
  if (m === null) return null;
  const keyword = m[4] as string;
  if (keyword === 'convoke' || keyword === 'improvise') {
    if (m[2] !== undefined || m[3] !== undefined) return null;
    const filter = parseSpellFilter(m[1] as string, card);
    if (filter === null) return null;
    return [
      {
        kind: 'spellsHavePaymentAid',
        aid: keyword,
        ...(filter === ANY_SPELL ? {} : { filter }),
      },
    ];
  }
  const commanderOnly = m[1] === 'commander spells';
  const noun = commanderOnly ? 'spells' : (m[1] as string);
  const filter = parseSpellFilter(
    m[3] === undefined ? noun : `${noun.replace(/spells$/, 'spell')}${m[3]} spell`,
    card,
  );
  if (filter === null) return null;
  return [
    {
      kind: 'spellsHaveCascade',
      ...(m[2] === undefined ? {} : { castFrom: 'hand' }),
      ...(commanderOnly ? { commanderOnly: true } : {}),
      ...(filter === ANY_SPELL ? {} : { filter }),
      ...(keyword === 'cascade' ? {} : { times: 2 }),
    },
  ];
}

/** "All creatures able to block this creature / enchanted creature do so." (Taunting Elf, Lure). */
function parseLure(lower: string, card: OracleCard): RuleStatic[] | null {
  const m = lower.match(
    /^all creatures able to block (this creature|~|enchanted creature|equipped creature) do so$/,
  );
  if (m === null) return null;
  const subject = m[1] as string;
  const host =
    subject === 'enchanted creature'
      ? 'Aura'
      : subject === 'equipped creature'
        ? 'Equipment'
        : null;
  if (host !== null && !card.subtypes.includes(host)) return null;
  return [
    { kind: 'mustBeBlockedByAll', filter: host === null ? SELF : { kind: 'attachedToSource' } },
  ];
}

/**
 * "Each creature you control can block an additional creature each combat." (Brave the Sands),
 * "Enchanted creature can block any number of creatures." (Entangler).
 */
function parseAdditionalBlocks(lower: string, card: OracleCard): RuleStatic[] | null {
  const m = lower.match(
    /^(.+?) can block (?:an additional (?:([a-z]+) )?creatures?|(any number of) creatures)(?: each combat)?$/,
  );
  if (m === null) return null;
  const subject = m[1] as string;
  const attached = subject.match(/^(enchanted|equipped) creature$/)?.[1];
  if (
    attached !== undefined &&
    !card.subtypes.includes(attached === 'enchanted' ? 'Aura' : 'Equipment')
  )
    return null;
  const creatures: Selector | null = /^(?:~|this creature)$/.test(subject)
    ? SELF
    : attached !== undefined
      ? { kind: 'attachedToSource' }
      : subject === 'each creature you control' || subject === 'creatures you control'
        ? allOf(ofType('Creature'), YOURS)
        : null;
  const additional = m[3] !== undefined ? 'any' : m[2] === undefined ? 1 : NUMBER_WORDS[m[2]];
  return creatures === null || additional === undefined
    ? null
    : [{ kind: 'blocksAdditional', creatures, additional }];
}

/** "Each opponent's maximum hand size is reduced by one." (Gnat Miser). */
function parseHandSizeReduction(lower: string): RuleStatic[] | null {
  const m = lower.match(/^each opponent's maximum hand size is reduced by ([a-z]+)$/);
  const by = m === null ? undefined : NUMBER_WORDS[m[1] as string];
  return by === undefined ? null : [{ kind: 'maximumHandSizeReduced', who: 'opponents', by }];
}

/**
 * "Each creature [you control [with toughness greater than its power]] assigns combat damage equal
 * to its toughness rather than its power." (Doran, Assault Formation, Ancient Lumberknot).
 */
function parseDamageByToughness(lower: string, card: OracleCard): RuleStatic[] | null {
  const m = lower.match(
    /^(each creature|each creature you control|enchanted creature|equipped creature)( with toughness greater than its power)? assigns combat damage equal to its toughness rather than its power$/,
  );
  if (m === null) return null;
  const subject = m[1] as string;
  const attached = subject.startsWith('e') && !subject.startsWith('each');
  if (attached && !card.subtypes.some((type) => type === 'Aura' || type === 'Equipment'))
    return null;
  const filter: Selector = attached
    ? { kind: 'attachedToSource' }
    : subject === 'each creature'
      ? ofType('Creature')
      : allOf(ofType('Creature'), YOURS);
  return [
    {
      kind: 'assignsDamageByToughness',
      filter,
      ...(m[2] === undefined ? {} : { toughnessGreater: true }),
    },
  ];
}

/**
 * "As long as this card is in your graveyard [and <condition>], <static>" (Anger, Wonder, Brawn):
 * a static ability that works only from the graveyard (CR 113.6b).
 */
function parseGraveyardStaticLine(lower: string, card: OracleCard): StaticEffect[] | null {
  const m = lower.match(/^as long as this card is in your graveyard(?: and (.+?))?, (.+)$/);
  if (m === null) return null;
  const condition = m[1] === undefined ? undefined : parseConditionClause(m[1], card);
  if (condition === null) return null;
  const effects = parseStaticLine(m[2] as string, card);
  if (effects === null || effects.length === 0) return null;
  // Only a keyword or mana ability grant: a graveyard source has no last-known board facts for
  // anything richer.
  if (
    effects.some(
      (effect) =>
        effect.condition !== undefined ||
        !('addKeyword' in effect.op || 'addManaAbility' in effect.op),
    )
  )
    return null;
  return effects.map((effect) => ({
    ...effect,
    ...(condition === undefined ? {} : { condition }),
  }));
}

/** A draw replaced by something other than a number of draws, and "the first time" draws. */
function parseDrawInstead(lower: string): RuleStatic | null {
  const rule = (
    who: 'you' | 'any',
    more: Partial<Extract<RuleStatic, { kind: 'drawReplacement' }>>,
  ): RuleStatic => ({ kind: 'drawReplacement', who, drawerDraws: 0, controllerDraws: 0, ...more });
  // Reed Richards, Smartest Man.
  const first = lower.match(
    /^the first time you would draw a card each turn( except the first card you draw during each of your draw steps)?, you draw (\w+) cards instead$/,
  );
  if (first !== null) {
    const drawerDraws = parseAmount(first[2] as string);
    if (drawerDraws === null) return null;
    return rule('you', {
      firstEachTurn: true,
      ...(first[1] === undefined ? {} : { exceptFirstInDrawStep: true }),
      drawerDraws,
    });
  }
  // Eruth, Tormented Prophet: the draw becomes an impulse draw.
  const impulse = lower.match(
    /^if you would draw a card, (exile the top \w+ cards of your library) instead\. (you may play those cards this turn)$/,
  );
  if (impulse !== null) {
    const effects = parseExileTopPlayableBlock(`${impulse[1] as string}. ${impulse[2] as string}`);
    return effects === null ? null : rule('you', { instead: effects });
  }
  switch (lower) {
    // Scion of Halaster. "Look at the top two cards" with one card left still puts it away.
    case 'the first time you would draw a card each turn, instead look at the top two cards of your library. put one of them into your graveyard and the other back on top of your library. then draw a card':
      return rule('you', {
        firstEachTurn: true,
        instead: [
          {
            op: 'lookAtTopN',
            count: 2,
            mayPut: { filter: allOf(), destination: { zone: 'graveyard' }, required: true },
            rest: 'topAnyOrder',
          },
          { op: 'draw', count: constant(1) },
        ],
      });
    // Abundance, its last sentence as `parseLines` joins a reveal-until: the kind is chosen as the
    // draw is replaced, before anything is revealed.
    case 'if you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind; hit hand; rest bottom any order': {
      const revealing = (filter: Selector): Effect[] => [
        {
          op: 'revealUntil',
          who: 'you',
          filter,
          count: constant(1),
          hit: 'hand',
          rest: 'bottomAnyOrder',
        },
      ];
      return rule('you', {
        optional: true,
        instead: [
          {
            op: 'chooseOne',
            options: [
              { description: 'Land', effects: revealing(ofType('Land')) },
              { description: 'Nonland', effects: revealing(not(ofType('Land'))) },
            ],
          },
        ],
      });
    }
    // Chains of Mephistopheles: the draw after the discard is part of the replaced event.
    case "if a player would draw a card except the first one they draw in each of their draw steps, that player discards a card instead. if the player discards a card this way, they draw a card. if the player doesn't discard a card this way, they mill a card":
      return rule('any', {
        exceptFirstInDrawStep: true,
        instead: [
          {
            op: 'discardOneThen',
            then: [{ op: 'draw', count: constant(1) }],
            otherwise: [{ op: 'mill', count: constant(1) }],
          },
        ],
      });
    default:
      return null;
  }
}

function parseRuleStaticLine(lower: string, card: OracleCard): RuleStatic[] | null {
  // "You control enchanted creature." (Control Magic) / "enchanted permanent" (Confiscate).
  const crewPower = parseCrewPower(lower);
  if (crewPower !== null) return [crewPower];
  if (lower === 'you control enchanted creature' || lower === 'you control enchanted permanent')
    return [{ kind: 'controlsAttached' }];
  if (/^(?:if|room) .+ triggers? an additional time$/.test(lower))
    return parseAdditionalTriggerStatic(lower, card);
  {
    const parsed =
      parseCastAsThoughFlash(lower, card) ??
      parseAlternativeCostStatic(lower, card) ??
      parseSpellCostIncrease(lower, card) ??
      parseDamageReplacement(lower, card) ??
      parseLifeGainReplacement(lower) ??
      parseMatchingRestriction(lower, card) ??
      parseActivationDiscount(lower, card) ??
      parseGrantedSpellKeyword(lower, card) ??
      parseZoneGrant(lower, card) ??
      parseHandSizeReduction(lower) ??
      parsePermissionStatic(lower, card, (sentence) => {
        const phrase = sentence.match(/^create an? (.+ token)$/)?.[1];
        return phrase === undefined ? null : parseTokenFace(phrase, card);
      }) ??
      parseDamageByToughness(lower, card) ??
      parseLure(lower, card) ??
      parseAdditionalBlocks(lower, card);
    if (parsed !== null) return parsed;
  }
  if (
    lower ===
    'if a source you control would deal damage to an opponent or a permanent an opponent controls, it deals double that damage instead'
  ) {
    return [{ kind: 'damageDoubledToOpponents', sourceControllerOnly: true }];
  }
  if (lower === 'prevent all combat damage that would be dealt to this creature') {
    return [{ kind: 'preventCombatDamageToSelf' }];
  }
  if (lower === 'prevent all combat damage that would be dealt to and dealt by this creature') {
    return [{ kind: 'preventDamage', recipientFilter: SELF, sourceFilter: SELF, combatOnly: true }];
  }
  {
    const parsed = parseDamagePrevention(lower, card) ?? parseLifeTotalStatic(lower);
    if (parsed !== null) return parsed;
  }
  // "Prevent all combat damage that would be dealt to attacking creatures you control" (Dolmen
  // Gate) / "Prevent all damage that would be dealt to creature tokens you control" (Emmara
  // Tandris): permanents only, so a subject that could name a player stays unsupported.
  {
    const m = lower.match(/^prevent all (combat )?damage that would be dealt to (.+?)\.?$/);
    const subject = m?.[2];
    if (
      m !== null &&
      subject !== undefined &&
      !/\byou\b(?! control)|\bplayers?\b|\bopponents?\b|this turn|\bby\b/.test(subject)
    ) {
      const selector = parseMassSubject(subject, card);
      if (selector !== null)
        return [
          {
            kind: 'preventDamage',
            recipientFilter: selector,
            ...(m[1] !== undefined ? { combatOnly: true as const } : {}),
          },
        ];
    }
  }
  const affinity = parseAffinity(lower, card);
  if (affinity !== null) return affinity;
  const scaling = parseScalingCostReduction(lower, card);
  if (scaling !== null) return scaling;
  // "If this card is in your opening hand, you may begin the game with it on the battlefield"
  // (the Leylines, CR 103.6a).
  if (
    /^if (?:this card|~) is in your opening hand, you may begin the game with it on the battlefield$/.test(
      lower,
    )
  )
    return [{ kind: 'beginOnBattlefieldFromOpeningHand' }];
  if (
    lower ===
      "enchanted creature can't be the target of spells or abilities your opponents control" &&
    card.subtypes.includes('Aura')
  )
    return [{ kind: 'attachedCantBeTargetedByOpponents' }];
  if (LOOK_AT_TOP_ANY_TIME_RE.test(lower)) return [{ kind: 'lookTopLibrary' }];
  if (DAMAGE_DOUBLED_RE.test(lower)) {
    return [
      { kind: 'damageDoubled', sourceFilter: allOf(ofType('Creature'), YOURS, ENTERED_THIS_TURN) },
    ];
  }

  {
    const dynamic = lower.match(/^(?:this spell|~) costs? \{x\} less to cast, where x is (.+)$/);
    if (dynamic !== null) {
      const amount = parseDynamicCountValue(dynamic[1] as string, card);
      if (amount !== null) return [{ kind: 'costReduction', amount, selfOnly: true }];
    }
    // "This spell costs {1} less to cast for each creature card in your graveyard." (Ghoultree,
    // Overwhelming Remorse): the same self reduction, counted per noun.
    const perEach = lower.match(/^(?:this spell|~) costs \{(\d+)\} less to cast for each (.+)$/);
    if (perEach !== null) {
      const count = parseForEachCount(perEach[2] as string, card);
      const per = Number(perEach[1]);
      if (count !== null && per > 0) {
        const amount: Value = per === 1 ? count : { kind: 'times', of: count, n: per };
        return [{ kind: 'costReduction', amount, selfOnly: true }];
      }
    }
    // "This spell costs {1} less to cast if you control a Wizard." (Wizard's Retort), or "if you
    // gained life this turn" (Mortality Spear): checked as
    // the total cost is determined (CR 601.2f), like Bolt Bend's override.
    // "This spell costs {2} less to cast if it targets a blue spell." (Mystical Dispute), "…if
    // it targets a legendary creature" (Price of Fame): priced against the targets chosen
    // (CR 601.2c before 601.2f), like Killian's reduction, but for this spell only.
    {
      const targeted = lower.match(
        /^(?:this spell|~) costs \{(\d+)\} less to cast if it targets (?:an? )?(.+)$/,
      );
      if (targeted !== null) {
        const noun = targeted[2] as string;
        const targetsSpell = /\bspells?$/.test(noun);
        const targetFilter = targetsSpell
          ? parseSpellFilter(noun, card)
          : (parseSubject(noun, card) ?? parseTappedTargetNoun(noun, card));
        if (targetFilter !== null && targetFilter !== ANY_SPELL) {
          return [
            {
              kind: 'costReduction',
              amount: constant(Number(targeted[1])),
              selfOnly: true,
              targetFilter,
              ...(targetsSpell ? { targetsSpell: true as const } : {}),
            },
          ];
        }
        return null;
      }
    }
    // "This spell costs {1}{U} less to cast if it targets an instant or sorcery spell." (Brush Off).
    const mixed = lower.match(
      /^this spell costs \{(\d+)\}\{([wubrg])\} less to cast if it targets an instant or sorcery spell$/,
    );
    if (mixed !== null)
      return [
        {
          kind: 'costReduction',
          amount: constant(Number(mixed[1])),
          coloredAmount: {
            ...emptyCost(),
            colored: { ...emptyCost().colored, [(mixed[2] as string).toUpperCase()]: 1 },
          },
          selfOnly: true,
          targetFilter: anyOf(ofType('Instant'), ofType('Sorcery')),
          targetsSpell: true,
        },
      ];
    // "as long as you've drawn two or more cards this turn" (Gwaihir) reads the same way.
    const ifControl = lower.match(
      /^(?:this spell|~) costs \{(\d+)\} less to cast (?:if|as long as) (.+)$/,
    );
    if (ifControl !== null) {
      // "if you've cast another spell this turn" (Focus the Mind): the cost is determined before
      // this spell's own cast is tallied (CR 601.2f, the tally grows as casting completes), so
      // "another" is any spell already counted. Read here only: in a cast trigger's
      // intervening-if the triggering spell is already counted, so the shared clause parser
      // must not learn this phrase with this meaning.
      const condition =
        ifControl[2] === "you've cast another spell this turn"
          ? ({ kind: 'castSpellThisTurn', category: 'any', cmp: '>=', n: 1 } as const)
          : parseConditionClause(ifControl[2] as string, card);
      if (condition !== null) {
        return [
          {
            kind: 'costReduction',
            amount: constant(Number(ifControl[1])),
            selfOnly: true,
            condition,
          },
        ];
      }
    }
    // "This spell costs {U} less to cast if an opponent cast two or more spells this turn."
    // (Ertai's Scorn), "… {U}{U}{U} … has drawn four or more cards this turn" (Even the Score).
    const coloredIf = lower.match(
      /^this spell costs ((?:\{u\})+) less to cast if an opponent (cast two or more spells|has drawn four or more cards) this turn$/,
    );
    if (coloredIf !== null) {
      const cast = coloredIf[2] === 'cast two or more spells';
      return [
        {
          kind: 'costReduction',
          amount: constant(0),
          coloredAmount: {
            ...emptyCost(),
            colored: { ...emptyCost().colored, U: (coloredIf[1] as string).length / 3 },
          },
          selfOnly: true,
          condition: {
            kind: 'playerStat',
            who: 'anOpponent',
            stat: cast ? 'spellsCastThisTurn' : 'cardsDrawnThisTurn',
            cmp: '>=',
            n: cast ? 2 : 4,
          },
        },
      ];
    }
    const power = lower.match(
      /^(.+ spells?) you cast with power (\d+) or greater cost \{(\d+)\} less to cast$/,
    );
    if (power !== null) {
      const filter = parseSpellFilter(power[1] as string, card);
      if (filter !== null)
        return [
          costReductionFor(
            filter === ANY_SPELL
              ? powerAtLeast(Number(power[2]))
              : allOf(filter, powerAtLeast(Number(power[2]))),
            Number(power[3]),
          ),
        ];
    }
  }
  {
    // Draw replacements (CR 614.11): Laboratory Maniac, Teferi's Ageless Insight, Thought
    // Reflection, Notion Thief and Alms Collector.
    if (
      lower ===
      'if you would draw a card while your library has no cards in it, you win the game instead'
    )
      return [
        {
          kind: 'drawReplacement',
          who: 'you',
          emptyLibraryWins: true,
          drawerDraws: 0,
          controllerDraws: 0,
        },
      ];
    // Island Sanctuary: a draw you may skip in your draw step.
    if (
      lower ===
      "if you would draw a card during your draw step, instead you may skip that draw. if you do, until your next turn, you can't be attacked except by creatures with flying and/or islandwalk"
    )
      return [
        {
          kind: 'drawReplacement',
          who: 'you',
          duringYourDrawStep: true,
          optional: true,
          drawerDraws: 0,
          controllerDraws: 0,
          instead: [
            {
              op: 'attackedOnlyByUntilYourTurn',
              attackers: anyOf(withKeyword('flying'), withKeyword('islandwalk')),
            },
          ],
        },
      ];
    const more = lower.match(
      /^if you would draw a card( except the first one you draw in each of your draw steps)?, (?:you )?draw (two|three) cards instead$/,
    );
    if (more !== null)
      return [
        {
          kind: 'drawReplacement',
          who: 'you',
          ...(more[1] === undefined ? {} : { exceptFirstInDrawStep: true as const }),
          drawerDraws: parseAmount(more[2] as string) as number,
          controllerDraws: 0,
        },
      ];
    const instead = parseDrawInstead(lower);
    if (instead !== null) return [instead];
    const thief = lower.match(
      /^if an opponent would draw a card( except the first one they draw in each of their draw steps)?, instead that player skips that draw and you draw a card$/,
    );
    if (thief !== null)
      return [
        {
          kind: 'drawReplacement',
          who: 'opponent',
          ...(thief[1] === undefined ? {} : { exceptFirstInDrawStep: true as const }),
          drawerDraws: 0,
          controllerDraws: 1,
        },
      ];
    if (
      lower ===
      'if an opponent would draw two or more cards, instead you and that player each draw a card'
    )
      return [
        {
          kind: 'drawReplacement',
          who: 'opponent',
          minimum: 2,
          drawerDraws: 1,
          controllerDraws: 1,
        },
      ];
  }
  if (
    lower ===
    'you may activate abilities of creatures you control as though those creatures had haste'
  )
    return [{ kind: 'activateAsThoughHaste' }];
  {
    // Crawlspace.
    const m = lower.match(/^no more than (\w+) creatures? can attack you each combat$/);
    const max = m === null ? null : parseAmount(m[1] as string);
    if (max !== null) return [{ kind: 'attackerLimit', max }];
  }
  {
    // Sphere of Safety; Collective Restraint.
    const m = lower.match(
      /^creatures can't attack you( or planeswalkers you control)? unless their controller pays \{x\} for each (?:of those creatures|creature they control that's attacking you), where x is (.+)$/,
    );
    const count = m === null ? null : parseDynamicCountValue(m[2] as string, card);
    if (m !== null && count !== null)
      return [
        {
          kind: 'attackTax',
          amount: 0,
          count,
          ...(m[1] === undefined ? {} : { includePlaneswalkers: true }),
        },
      ];
  }
  {
    // Shadow in the Warp; Radagast of Rhosgobel.
    const m = lower.match(
      /^the first (.+ spell) you cast each turn costs \{(\d+)\} less to cast( and can be cast as though it had flash)?$/,
    );
    const filter = m === null ? null : parseSpellFilter(`${m[1] as string}s`, card);
    if (m !== null && filter !== null && filter !== ANY_SPELL)
      return [
        {
          ...costReductionFor(filter, Number(m[2])),
          firstMatchingSpellOfTurn: true,
        } as RuleStatic,
        ...(m[3] === undefined
          ? []
          : [
              {
                kind: 'castAsThoughFlash' as const,
                filter,
                firstMatchingSpellOfTurn: true as const,
              },
            ]),
      ];
  }
  {
    // Bloodletter of Aclazotz; Bruvac the Grandiloquent.
    const m = lower.match(
      /^if an opponent would (?:(lose life)( during your turn)?, they lose twice that much life|mill one or more cards, they mill twice that many cards) instead$/,
    );
    if (m !== null)
      return [
        {
          kind: 'opponentLossMultiplier',
          event: m[1] === undefined ? 'mill' : 'loseLife',
          factor: 2,
          ...(m[2] === undefined ? {} : { yourTurnOnly: true as const }),
        },
      ];
  }
  const madeTokens = parseTokenCreationReplacement(lower, card);
  if (madeTokens !== null) return madeTokens;
  if (TOKEN_COUNT_DOUBLED_RE.test(lower)) {
    return [{ kind: 'tokenCountMultiplier', multiplier: 2 }];
  }
  if (COUNTER_COUNT_DOUBLED_RE.test(lower)) {
    return [
      {
        kind: 'counterPlacementReplacement',
        filter: YOURS,
        multiplier: 2,
        addition: 0,
        effectsOnly: true,
      },
    ];
  }
  {
    // Vizier of Remedies; Mowu, Loyal Companion.
    const m = lower.match(
      /^if one or more ([+-]1\/[+-]1) counters would be put on (~|a creature you control), that many (plus one )?\1 counters (minus one )?are put on it instead$/,
    );
    if (m !== null && (m[3] === undefined) !== (m[4] === undefined))
      return [
        {
          kind: 'counterPlacementReplacement',
          filter: m[2] === '~' ? SELF : allOf(ofType('Creature'), YOURS),
          counter: m[1] as string,
          multiplier: 1,
          addition: m[3] === undefined ? -1 : 1,
        },
      ];
  }
  if (lower === "creatures your opponents control can't have +1/+1 counters put on them")
    return [
      {
        kind: 'counterPlacementReplacement',
        filter: allOf(ofType('Creature'), OPPONENTS),
        counter: '+1/+1',
        multiplier: 0,
        addition: 0,
      },
    ];
  if (PLUS_COUNTER_ADDITION_RE.test(lower)) {
    return [
      {
        kind: 'counterPlacementReplacement',
        filter: allOf(ofType('Creature'), YOURS),
        counter: '+1/+1',
        multiplier: 1,
        addition: 1,
      },
    ];
  }

  {
    const m = lower.match(EMINENCE_COST_REDUCTION_RE);
    if (m) {
      const filter = parseSpellFilter(m[1] as string, card);
      if (filter === null || filter === ANY_SPELL) return null;
      return [
        {
          kind: 'costReduction',
          amount: constant(Number(m[2])),
          filter,
          excludesSelf: true,
          alsoFromCommandZone: true,
        },
      ];
    }
  }
  {
    const m = lower.match(DYNAMIC_COST_REDUCTION_RE);
    if (m) {
      const selector = parseTriggerSubject(m[2] as string, card);
      if (selector === null) return null;
      return [
        {
          kind: 'costReduction',
          amount: { kind: 'countPermanents', selector, scope: 'all' },
          yourTurnOnly: true,
        },
      ];
    }
  }
  // "Spells of the chosen type you cast cost {W}{U}{B}{R}{G} less to cast. This effect reduces
  // only the amount of colored mana you pay." (Morophon) - a COLORED reduction, which is a
  // different field from the generic one: it subtracts colored pips, and CR 601.2f forbids it
  // reducing generic mana at all. Checked before the generic form below, whose subject group
  // would otherwise swallow the whole line.
  {
    const m = lower.match(
      /^(.+?) you cast cost ((?:\{[^}]+\})+) less to cast\. this effect reduces only the amount of colou?red mana you pay$/,
    );
    if (m) {
      const parsed = parseSpellFilter(m[1] as string, card);
      if (parsed === null) return null;
      const cost = parseManaCost((m[2] as string).toUpperCase() as never);
      if (cost.cost === null || cost.unsupportedSymbols.length > 0) return null;
      return [
        {
          kind: 'costReduction',
          amount: constant(0),
          coloredAmount: cost.cost,
          ...(parsed === ANY_SPELL ? {} : { filter: parsed }),
        },
      ];
    }
  }
  // "As long as you control your commander, activated abilities of cards in your graveyard cost
  // {2} less to activate. This effect can't reduce the mana in that ability's activation cost to
  // less than one mana." (Convergence of Dominion)
  {
    const m = lower.match(
      /^(?:as long as you control your commander, )?activated abilities of cards in your graveyard cost \{(\d+)\} less to activate(?:\. this effect can't reduce the mana in that ability's activation cost to less than (one|two) mana)?$/,
    );
    if (m !== null) {
      const commander = lower.startsWith('as long as you control your commander, ');
      return [
        {
          kind: 'costReduction',
          appliesTo: 'activate',
          graveyardAbilities: true,
          amount: constant(Number(m[1])),
          ...(m[2] !== undefined ? { minimumMana: m[2] === 'one' ? 1 : 2 } : {}),
          ...(commander ? { condition: { kind: 'controlsYourCommander' } } : {}),
        },
      ];
    }
  }
  // "Each nonland card in your hand without foretell has foretell. Its foretell cost is equal
  // to its mana cost reduced by {2}." (Dream Devourer).
  {
    const m = lower.match(
      /^each nonland card in your hand without foretell has foretell\. its foretell cost is equal to its mana cost reduced by \{(\d+)\}\.?(?:\s*\(.*\))?$/,
    );
    if (m !== null) return [{ kind: 'grantForetell', reduction: Number(m[1]) }];
  }
  // "Boast abilities you activate cost {1} less to activate for each Dragon you control."
  // (Dragonkin Berserker): every Boast ability you activate, whatever its source.
  {
    const m = lower.match(
      /^boast abilities you activate cost \{(\d+)\} less to activate(?: for each (.+?))?$/,
    );
    const each = m?.[2] === undefined ? undefined : parseSubject(m[2], card);
    if (m !== null && each !== null) {
      const per = Number(m[1]);
      const amount: Value =
        each === undefined
          ? constant(per)
          : per === 1
            ? { kind: 'countPermanents', selector: each, scope: 'you' }
            : {
                kind: 'times',
                of: { kind: 'countPermanents', selector: each, scope: 'you' },
                n: per,
              };
      return [{ kind: 'costReduction', appliesTo: 'activate', boastOnly: true, amount }];
    }
  }
  // "Spells you cast that target a creature cost {2} less to cast." (Killian, Ink Duelist): the
  // reduction depends on the spell's chosen targets (CR 601.2f).
  {
    const m = lower.match(/^spells you cast that target an? (.+?) cost \{(\d+)\} less to cast$/);
    const targetFilter = m === null ? null : parseSubject(m[1] as string, card);
    if (m !== null && targetFilter !== null) {
      return [{ kind: 'costReduction', amount: constant(Number(m[2])), targetFilter }];
    }
  }
  // "Spells you cast from your graveyard cost {1} less to cast." (Gravebreaker Lamia, Patrician
  // Geist) and "During turns other than yours, spells you cast cost {1} less to cast." (Geyser
  // Drake, Naiad of Hidden Coves).
  {
    const graveyard = lower.match(
      /^spells you cast from your graveyard cost \{(\d+)\} less to cast$/,
    );
    if (graveyard !== null)
      return [
        { ...costReductionFor(undefined, Number(graveyard[1])), fromGraveyard: true } as RuleStatic,
      ];
    const otherTurns = lower.match(
      /^during turns other than yours, spells you cast cost \{(\d+)\} less to cast$/,
    );
    if (otherTurns !== null)
      return [
        {
          ...costReductionFor(undefined, Number(otherTurns[1])),
          notYourTurnOnly: true,
        } as RuleStatic,
      ];
    // "The second spell you cast each turn costs {2} less to cast." (Uthros Psionicist).
    const second = lower.match(
      /^the second spell you cast each turn costs \{(\d+)\} less to cast$/,
    );
    if (second !== null)
      return [
        { ...costReductionFor(undefined, Number(second[1])), nthSpellOfTurn: 2 } as RuleStatic,
      ];
  }
  // "Instant and sorcery spells you cast cost {1} less to cast." (Goblin Electromancer) â€” a
  // plain, unconditional, fixed reduction: no Eminence "as long as" wrapper, no Temur
  // Battlecrier-style per-permanent scaling.
  {
    // The optional " of the chosen type" trails "you cast" rather than the subject
    // (Herald's Horn: "Creature spells you cast of the chosen type cost {1} less to cast").
    const m = lower.match(
      /^(.+ spells?(?: with [a-z]+)?) you cast( of the chosen type)? cost \{(\d+)\} less to cast$/,
    );
    if (m) {
      const parsed = parseSpellFilter(m[1] as string, card);
      if (parsed === null) return null;
      const base = parsed === ANY_SPELL ? undefined : parsed;
      const filter =
        m[2] === undefined
          ? base
          : base === undefined
            ? CHOSEN_SUBTYPE
            : allOf(base, CHOSEN_SUBTYPE);
      return [costReductionFor(filter, Number(m[3]))];
    }
  }
  // "Spells you cast with mana value 5 or greater cost {1} less to cast [and can't be countered]"
  // (Thryx), "Spells with flash you cast cost {1} less to cast and can't be countered" (Cunning
  // Nightbonder).
  {
    const m =
      lower.match(
        /^(.*?spells) you cast (with .+?) cost \{(\d+)\} less to cast( and can't be countered)?$/,
      ) ??
      lower.match(
        /^(.*?spells) (with .+?) you cast cost \{(\d+)\} less to cast( and can't be countered)?$/,
      );
    if (m !== null) {
      const filter = parseSpellFilter(
        `${(m[1] as string).replace(/spells$/, 'spell')} ${m[2] as string}`,
        card,
      );
      if (filter === null || filter === ANY_SPELL) return null;
      return [
        costReductionFor(filter, Number(m[3])),
        ...(m[4] === undefined ? [] : [{ kind: 'cantBeCountered' as const, filter }]),
      ];
    }
  }
  // "Untap all permanents you control during each other player's untap step." (Seedborn Muse):
  // part of every other player's untap step (CR 502.3), so a rule static, never a trigger.
  {
    if (
      /^untap (?:~|this (?:artifact|creature|land|permanent)) during each other player's untap step$/.test(
        lower,
      )
    )
      return [{ kind: 'untapDuringOthersUntapSteps', filter: SELF }];
    const m = lower.match(/^untap all (.+?) you control during each other player's untap step$/);
    if (m !== null) {
      if (m[1] === 'permanents') return [{ kind: 'untapDuringOthersUntapSteps' }];
      const filter = parseMassSubject(m[1] as string, card);
      if (filter === null) return null;
      return [{ kind: 'untapDuringOthersUntapSteps', filter }];
    }
  }
  // "Creature spells of the chosen type cost {2} less to cast." (Urza's Incubator), "Spells cost
  // {1} less to cast." (Helm of Awakening): no "you cast", so every player's spells.
  {
    const m = lower.match(
      /^((?:.+ )?spells?(?: of the chosen type)?) cost \{(\d+)\} less to cast$/,
    );
    if (m !== null && !/\byou cast\b/.test(m[1] as string)) {
      const parsed = parseSpellFilter(m[1] as string, card);
      if (parsed === null) return null;
      const filter = parsed === ANY_SPELL ? undefined : parsed;
      return [
        {
          kind: 'costReduction',
          amount: constant(Number(m[2])),
          ...(filter === undefined ? {} : { filter }),
          allPlayers: true,
        },
      ];
    }
  }
  // "Each spell you cast that's red or green costs {1} less to cast." (Goblin Anarchomancer) â€”
  // the same shape, but the subject is a color pair instead of a card type, and the verb order
  // is reversed ("costs" trails the clause rather than "cost" following the subject).
  {
    const m = lower.match(
      /^each spell you cast that's (\w+)(?: or (\w+))? costs \{(\d+)\} less to cast$/,
    );
    if (m) {
      const first = COLOR_WORDS[m[1] as string];
      if (first === undefined) return null;
      const colors = [ofColor(first)];
      if (m[2] !== undefined) {
        const second = COLOR_WORDS[m[2] as string];
        if (second === undefined) return null;
        colors.push(ofColor(second));
      }
      const filter = colors.length === 1 ? colors[0]! : anyOf(...colors);
      return [costReductionFor(filter, Number(m[3]))];
    }
  }
  {
    const m = lower.match(CANT_BE_COUNTERED_RE);
    if (m) {
      const filter = parseSpellFilter(`${m[1] as string}${m[2] ?? ''}`, card);
      if (filter === null) return null;
      return [{ kind: 'cantBeCountered', ...(filter !== ANY_SPELL ? { filter } : {}) }];
    }
    // "Creature spells can't be countered" (Gaea's Herald), "Sliver spells can't be countered"
    // (Root Sliver): every player's. "Creature spells you control with power 5 or greater"
    // (Spellbreaker Behemoth) adds the power the spell has as printed.
    const all = lower.match(
      /^(.+ spells?)( you control)?(?: with power (\d+) or greater)? can't be countered$/,
    );
    if (all !== null && (all[2] === undefined) === (all[3] === undefined)) {
      const spells = parseSpellFilter(all[1] as string, card);
      if (spells === null || spells === ANY_SPELL) return null;
      if (all[2] === undefined)
        return [{ kind: 'cantBeCountered', filter: spells, allPlayers: true }];
      return [{ kind: 'cantBeCountered', filter: allOf(spells, powerAtLeast(Number(all[3]))) }];
    }
  }
  // "You have hexproof" (Aegis of the Gods, Teyo, the Shieldmage), CR 702.11b.
  if (lower === 'you have hexproof') return [{ kind: 'controllerHexproof' }];
  if (lower === 'you have protection from each of your opponents')
    return [{ kind: 'controllerProtectedFromOpponents' }];
  if (
    card.subtypes.includes('Aura') &&
    lower === "all creatures attack enchanted creature's controller each combat if able"
  )
    return [{ kind: 'allAttackEnchantedController' }];
  {
    const free = lower.match(
      /^as long as you have (\w+) or more cards in hand, you may pay \{0\} rather than pay cycling costs$/,
    );
    const minHand = free === null ? null : parseAmount(free[1] as string);
    if (minHand !== null) return [{ kind: 'freeCycling', minHand }];
  }
  if (lower === "combat damage can't be prevented")
    return [{ kind: 'combatDamageCantBePrevented' }];
  // "If a player would gain life, that player gains no life instead" (Sulfuric Vortex): no other
  // gain replacement can turn no life into some, so it is the same as "can't".
  if (
    lower === "players can't gain life" ||
    lower === 'if a player would gain life, that player gains no life instead'
  )
    return [{ kind: 'cantGainLife', who: 'all' }];
  if (lower === 'if an opponent would gain life, that player loses that much life instead')
    return [{ kind: 'opponentLifeGainBecomesLoss' }];
  if (lower === "cards in graveyards can't be the targets of spells or abilities")
    return [{ kind: 'graveyardCardsCantBeTargeted' }];
  if (
    lower === "spells and abilities your opponents control can't cause you to sacrifice permanents"
  )
    return [{ kind: 'opponentsCantCauseSacrifice' }];
  if (lower === "your opponents can't gain life")
    return [{ kind: 'cantGainLife', who: 'opponents' }];
  // "You can't cast creature spells" (Steel Golem, Grid Monitor).
  if (lower === "you can't cast creature spells")
    return [{ kind: 'cantCastSpells', who: 'you', yourTurnOnly: false, creatureSpellsOnly: true }];
  // Where a spell is cast from: "Your opponents can't cast spells from anywhere other than their
  // hands" (Drannith Magistrate).
  if (lower === "your opponents can't cast spells from anywhere other than their hands")
    return [{ kind: 'cantCastSpells', who: 'opponents', yourTurnOnly: false, from: 'notHand' }];
  if (
    lower ===
    "players can't cast spells from graveyards or activate abilities of cards in graveyards"
  )
    return [
      { kind: 'cantCastSpells', who: 'all', yourTurnOnly: false, from: 'graveyard' },
      { kind: 'cantActivateGraveyardAbilities' },
    ];
  if (lower === 'players can cast spells only during their own turns')
    return [{ kind: 'cantCastSpells', who: 'all', yourTurnOnly: false, offTurnOnly: true }];
  // Conqueror's Flail: an Equipment is attached to a creature or to nothing (CR 301.5).
  if (
    card.subtypes.includes('Equipment') &&
    lower ===
      "as long as this equipment is attached to a creature, your opponents can't cast spells during your turn"
  )
    return [{ kind: 'cantCastSpells', who: 'opponents', yourTurnOnly: true, whileAttached: true }];
  if (lower === "you can't play lands") return [{ kind: 'cantPlayLands', who: 'you' }];
  if (lower === "players can't play lands") return [{ kind: 'cantPlayLands', who: 'all' }];
  if (lower === 'the "legend rule" doesn\'t apply')
    return [{ kind: 'legendRuleDoesntApply', filter: { kind: 'allOf', of: [] }, allPlayers: true }];
  {
    const m = lower.match(/^each (player|opponent) can't draw more than (\w+) cards? each turn$/);
    const limit = m === null ? null : parseAmount(m[2] as string);
    if (m !== null && limit !== null)
      return [{ kind: 'drawLimit', who: m[1] === 'player' ? 'all' : 'opponents', limit }];
  }
  if (
    lower ===
    "each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells"
  )
    return [{ kind: 'spellCastLimit', category: 'nonartifact', limit: 1 }];
  if (lower === "enchanted player can't cast more than one spell each turn")
    return [{ kind: 'spellCastLimit', category: 'any', limit: 1, who: 'enchantedPlayer' }];
  // Basandra, Battle Seraph. "PLAYERS" — its own controller included, unlike Marisi's
  // opponents-only wording immediately below.
  if (
    lower ===
    "during your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments"
  ) {
    return [
      { kind: 'cantCastSpells', who: 'opponents', yourTurnOnly: true },
      {
        kind: 'cantActivateAbilities',
        who: 'opponents',
        yourTurnOnly: true,
        filter: anyOf(ofType('Artifact'), ofType('Creature'), ofType('Enchantment')),
      },
    ];
  }
  if (lower === "players can't cast spells during combat") {
    return [{ kind: 'cantCastSpells', who: 'all', yourTurnOnly: false, duringCombatOnly: true }];
  }
  // Marisi, Breaker of the Coil.
  if (lower === "your opponents can't cast spells during combat") {
    return [
      { kind: 'cantCastSpells', who: 'opponents', yourTurnOnly: false, duringCombatOnly: true },
    ];
  }
  if (CANT_CAST_SPELLS_RE.test(lower)) {
    return [{ kind: 'cantCastSpells', who: 'opponents', yourTurnOnly: true }];
  }
  // "Each player can't cast more than one spell each turn." (Eidolon of Rhetoric, Rule of Law),
  // "… one noncreature spell …" (Deafening Silence): each player's own cast tally (CR 604.1).
  {
    const m = lower.match(/^each player can't cast more than one (noncreature )?spell each turn$/);
    if (m !== null) {
      return [
        { kind: 'spellCastLimit', category: m[1] === undefined ? 'any' : 'noncreature', limit: 1 },
      ];
    }
  }
  // "Creatures your opponents control enter tapped." (Imposing Sovereign), "Artifacts, creatures,
  // and lands your opponents control enter tapped." (Kismet): an entry replacement on every
  // matching permanent an opponent puts onto the battlefield (CR 614.1c, 614.12).
  {
    const m = lower.match(/^(.+?) your opponents control enter (?:the battlefield )?tapped$/);
    const types = m === null ? null : parsePermanentTypeList(m[1] as string);
    if (types !== null) {
      const parts = types.kind === 'allOf' ? types.of : [types];
      return [{ kind: 'otherPermanentsEnterTapped', filter: allOf(...parts, OPPONENTS) }];
    }
  }
  // "Activated abilities of artifacts can't be activated." (Null Rod, Stony Silence): every
  // player, every artifact on the battlefield, mana abilities included (CR 605.1a).
  {
    const m = lower.match(
      /^activated abilities of (.+?) can't be activated( unless they're mana abilities)?$/,
    );
    const filter =
      m === null
        ? null
        : (parsePermanentTypeList(m[1] as string) ?? parseMassSubject(m[1] as string, card));
    if (m !== null && filter !== null) {
      return [
        {
          kind: 'cantActivateAbilities',
          who: 'all',
          yourTurnOnly: false,
          filter,
          ...(m[2] === undefined ? {} : { exceptManaAbilities: true }),
        },
      ];
    }
  }
  // "Creatures entering don't cause abilities to trigger." (Torpor Orb, Hushwing Gryff).
  {
    const m = lower.match(
      /^(.+?) entering (?:the battlefield )?(or dying )?don't cause abilities to trigger$/,
    );
    const types = m === null ? null : parsePermanentTypeList(m[1] as string);
    if (types !== null) {
      return [
        {
          kind: 'suppressObjectTriggers',
          events: m?.[2] === undefined ? ['enters'] : ['enters', 'dies'],
          filter: types,
        },
      ];
    }
  }
  {
    // "As long as you control another Elf, you may play an additional land …" (Thranduil's Company):
    // the extra play counts only while the condition holds.
    const gated = lower.match(/^as long as ([^,]+), (you may play an additional land .+)$/);
    const m = (gated === null ? lower : (gated[2] as string)).match(ADDITIONAL_LAND_DROP_RE);
    const gate = gated === null ? undefined : parseConditionClause(gated[1] as string, card);
    if (m !== null && gate !== null && gate !== undefined)
      return [
        {
          kind: 'additionalLandDrops',
          count: { kind: 'ifCondition', condition: gate, of: constant(1) },
        },
      ];
    if (m !== null && gated === null) {
      const amount = (m[1] as string).startsWith('an ')
        ? 1
        : ({ one: 1, two: 2, three: 3, four: 4 }[(m[1] as string).split(' ')[0] as string] ?? 0);
      return amount > 0 ? [{ kind: 'additionalLandDrops', count: constant(amount) }] : null;
    }
  }
  {
    const m = lower.match(ENCHANTED_LAND_MANA_RIDER_RE);
    if (m !== null) {
      const added = m[1] as string;
      // "two mana in any combination of colors" is two units, each its own color choice.
      const units: ManaUnit[] =
        added === 'one mana of any color'
          ? [ALL_COLORS]
          : added === 'two mana in any combination of colors'
            ? [ALL_COLORS, ALL_COLORS]
            : manaSymbols(added).map((symbol) => [symbol]);
      return [
        {
          kind: 'manaActivationRider',
          source: { kind: 'attachedToSource' },
          add: { kind: 'fixed', units },
        },
      ];
    }
  }
  {
    const m = lower.match(SAME_TYPE_LAND_MANA_RIDER_RE);
    if (m !== null) {
      return [
        {
          kind: 'manaActivationRider',
          // "a player taps a land": every land, and the mana goes to whoever tapped it.
          source: m[1] === 'you tap' ? allOf(ofType('Land'), YOURS) : ofType('Land'),
          // Overabundance: part of the same triggered mana ability (CR 605.1b).
          ...(m[2] === undefined ? {} : { damage: Number(m[2]) }),
          add: { kind: 'oneOfProducedTypes' },
        },
      ];
    }
  }
  // Extraplanar Lens; `linkExileAndReturn` ties it to what its other ability exiled.
  if (
    /^whenever a land with the same name as the exiled card is tapped for mana, its controller adds one mana of any type that land produced$/.test(
      lower,
    )
  )
    return [
      {
        kind: 'manaActivationRider',
        source: ofType('Land'),
        namedLikeExiled: true,
        add: { kind: 'oneOfProducedTypes' },
      },
    ];
  {
    const m = lower.match(ENCHANTED_LAND_COUNTED_MANA_RE);
    if (m !== null) {
      const counted = parseSubject(m[2] as string, card);
      return counted === null
        ? null
        : [
            {
              kind: 'manaActivationRider',
              source: { kind: 'attachedToSource' },
              add: {
                kind: 'forEach',
                unit: manaSymbols(`{${m[1] as string}}`),
                count: { kind: 'countPermanents', selector: counted, scope: 'all' },
              },
            },
          ];
    }
  }
  {
    const m =
      lower.match(TAPPED_LAND_FIXED_MANA_RIDER_RE) ?? lower.match(ANY_LAND_FIXED_MANA_RIDER_RE);
    if (m !== null) {
      const own = lower.startsWith('whenever you ') ? [YOURS] : [];
      const noun = m[1] as string;
      const subtype = noun === 'land' ? null : resolveSubtype(noun, card);
      if (noun !== 'land' && (subtype === null || !LAND_TYPES.includes(subtype))) return null;
      return [
        {
          kind: 'manaActivationRider',
          source: allOf(ofType('Land'), ...own, ...(subtype === null ? [] : [ofSubtype(subtype)])),
          add: { kind: 'fixed', units: manaSymbols(m[2] as string).map((symbol) => [symbol]) },
        },
      ];
    }
  }
  // "If you tap a permanent for mana, it produces twice as much of that mana instead" (Mana
  // Reflection, Nyxbloom Ancient, Virtue of Strength's basic lands).
  {
    const m = lower.match(
      /^if you tap an? (.+?) for mana, it produces (twice|three times) as much of that mana instead$/,
    );
    if (m !== null) {
      const noun = m[1] === 'permanent' ? null : parseSubject(`${m[1] as string}s`, card);
      if (m[1] !== 'permanent' && noun === null) return null;
      return [
        {
          kind: 'manaActivationRider',
          source: noun === null ? YOURS : allOf(noun, YOURS),
          add: { kind: 'multiply', factor: m[2] === 'twice' ? 2 : 3 },
        },
      ];
    }
  }
  if (REVEAL_TOP_LIBRARY_RE.test(lower)) return [{ kind: 'revealTopLibrary' }];
  if (MULDROTHA_PLAY_RE.test(lower)) {
    return [
      {
        kind: 'playFromZone',
        zone: 'graveyard',
        filter: anyOf(
          ofType('Artifact'),
          ofType('Battle'),
          ofType('Creature'),
          ofType('Enchantment'),
          ofType('Land'),
          ofType('Planeswalker'),
        ),
        yourTurnOnly: true,
        permanentTypeBudget: 1,
      },
    ];
  }
  {
    const m = lower.match(PLAY_FROM_ZONE_RE);
    if (m !== null) {
      const zone =
        (m[2] as string) === 'your graveyard' ? ('graveyard' as const) : ('libraryTop' as const);
      const filter = (m[1] as string).startsWith('land')
        ? ofType('Land')
        : anyOf(
            ofType('Artifact'),
            ofType('Battle'),
            ofType('Creature'),
            ofType('Enchantment'),
            ofType('Land'),
            ofType('Planeswalker'),
          );
      return [{ kind: 'playFromZone', zone, filter }];
    }
  }
  {
    const permission = parseLimitedZonePermission(lower, card);
    if (permission !== null) return [permission];
  }
  {
    // Thundermane Dragon; Mikey & Don.
    const giving = lower.match(
      /^you may (play lands and )?cast (.+ spells(?: with power \d+ or greater)?) from the top of your library\. if you cast a creature spell this way, (?:(it gains haste until end of turn)|that creature enters with an additional (\+1\/\+1) counter on it)$/,
    );
    if (giving !== null) {
      const filter = parseSpellFilter(giving[2] as string, card);
      return filter === null
        ? null
        : [
            ...(giving[1] === undefined
              ? []
              : [
                  {
                    kind: 'playFromZone' as const,
                    zone: 'libraryTop' as const,
                    filter: ofType('Land'),
                  },
                ]),
            {
              kind: 'castFromZone',
              zone: 'libraryTop',
              ...(filter === ANY_SPELL ? {} : { filter }),
              creatureSpellGets:
                giving[3] === undefined ? { counter: giving[4] as string } : { haste: true },
            },
          ];
    }
    const m = lower.match(CAST_FROM_LIBRARY_TOP_RE);
    if (m) {
      const filter = parseSpellFilter(m[1] as string, card);
      if (filter === null) return null;
      return [
        {
          kind: 'castFromZone',
          zone: 'libraryTop',
          ...(filter !== ANY_SPELL ? { filter } : {}),
        },
      ];
    }
  }
  // "You may cast spells from the top of your library by sacrificing a nonland permanent in addition
  // to paying their other costs" (Into the Pit), "… by removing a counter from a creature you
  // control …" (Falco Spara).
  {
    const m = lower.match(
      /^you may cast ((?:.+ )?spells) from the top of your library by (sacrificing|removing) (.+) in addition to paying their other costs$/,
    );
    if (m !== null) {
      const filter = parseSpellFilter(m[1] as string, card);
      const extraCosts = parseActivationCosts(
        `${m[2] === 'removing' ? 'remove' : 'sacrifice'} ${m[3] as string}`,
        card,
      );
      return filter === null || extraCosts === null
        ? null
        : [
            {
              kind: 'castFromZone',
              zone: 'libraryTop',
              ...(filter === ANY_SPELL ? {} : { filter }),
              extraCosts,
            },
          ];
    }
  }
  // "Creatures can't attack you unless their controller pays {2} for each creature they control
  // that's attacking you." (Ghostly Prison, Propaganda) â€” one fixed per-attacker tax.
  {
    const m = lower.match(
      /^creatures can't attack you unless their controller pays (\{[^}]+\}) for each creature they control that's attacking you$/,
    );
    if (m) {
      const cost = parseManaCost((m[1] as string).toUpperCase() as never);
      if (
        cost.cost !== null &&
        cost.cost.generic > 0 &&
        cost.cost.colorless === 0 &&
        Object.values(cost.cost.colored).every((n) => n === 0)
      ) {
        return [{ kind: 'attackTax', amount: cost.cost.generic }];
      }
      return null;
    }
  }
  return null;
}

/**
 * A permission to play from another zone that applies once a turn or only while something is true:
 * "Once during each of your turns, you may cast a Zombie creature spell from your graveyard" (Gisa
 * and Geralf), "Once each turn, you may cast a creature spell with power 2 or less from the top of
 * your library" (Assemble the Players), "As long as an opponent controls more lands than you, you
 * may play lands from the top of your library" (Verge Rangers), "As long as <condition>, you may
 * cast creature spells from the top of your library" (Augur of Autumn). A permission to cast never
 * lets a land be played (CR 305.1), so a cast filter leaves lands out.
 */
function parseLimitedZonePermission(lower: string, card: OracleCard): RuleStatic | null {
  const exiledWithIt = lower.match(
    /^you may cast (.+ spells) from among cards you own exiled with this creature\. if you cast a spell this way, that creature enters with an? (\w+) counter on it\.?$/,
  );
  if (exiledWithIt !== null) {
    const filter = parseZoneCastFilter(exiledWithIt[1] as string, card);
    return filter === null
      ? null
      : {
          kind: 'castOwnExiledWithSource',
          filter,
          entersWithCounter: exiledWithIt[2] as string,
        };
  }
  const gaining = parseGainingZonePermission(lower, card);
  if (gaining !== null) return gaining;
  const once = lower.match(
    /^once (each turn|during each of your turns), you may cast (an? .+) from (your graveyard|the top of your library)(\. if a spell cast this way would be put into your graveyard, exile it instead)?$/,
  );
  if (once !== null) {
    const filter = parseZoneCastFilter(once[2] as string, card);
    if (filter === null) return null;
    return {
      kind: 'playFromZone',
      zone: once[3] === 'your graveyard' ? 'graveyard' : 'libraryTop',
      filter: allOf(filter, not(ofType('Land'))),
      ...(once[1] === 'each turn' ? {} : { yourTurnOnly: true }),
      oncePerTurn: true,
      ...(once[4] === undefined ? {} : { exileAfter: true }),
    };
  }
  // The Fourth Doctor.
  const thenMakes = lower.match(
    /^once each turn, you may play an? (.+) land or cast an? (.+) spell from the top of your library\. when you do, (.+)$/,
  );
  if (thenMakes !== null && thenMakes[1] === thenMakes[2]) {
    const filter = parseCardFilterPhrase(thenMakes[1] as string, card);
    const [made, ...rest] =
      parseTriggerLine(`when ~ enters, ${thenMakes[3] as string}`, card) ?? [];
    if (filter === null || made === undefined || rest.length > 0) return null;
    const { trigger: _enters, ...ability } = made;
    return {
      kind: 'playFromZone',
      zone: 'libraryTop',
      filter,
      oncePerTurn: true,
      whenUsed: {
        ...ability,
        description: `When you do, ${thenMakes[3] as string}`,
      },
    };
  }
  // The Lunar Whale.
  if (lower === 'as long as ~ attacked this turn, you may play the top card of your library')
    return {
      kind: 'playFromZone',
      zone: 'libraryTop',
      condition: {
        kind: 'countPermanents',
        selector: allOf(SELF, { kind: 'attackedThisTurn' }),
        scope: 'all',
        cmp: '>=',
        n: 1,
      },
    };
  const gated = lower.match(
    /^as long as (.+), you may (?:play (lands)|cast (.+ spells)) from (your graveyard|the top of your library)$/,
  );
  if (gated === null) return null;
  const condition = parseConditionClause(gated[1] as string, card);
  const filter =
    gated[2] !== undefined ? ofType('Land') : parseZoneCastFilter(gated[3] as string, card);
  if (condition === null || filter === null) return null;
  return {
    kind: 'playFromZone',
    zone: gated[4] === 'your graveyard' ? 'graveyard' : 'libraryTop',
    filter: gated[2] !== undefined ? filter : allOf(filter, not(ofType('Land'))),
    condition,
  };
}

/**
 * "Once during each of your turns, you may play a <land> or cast a <permanent spell> from your
 * graveyard. If you do, it gains <…>" (Serra Paragon, The Eighth Doctor), and "… you may cast an
 * artifact or Human spell from your graveyard with mana value less than or equal to the number of
 * quest counters on ~" (Arcade Gannon).
 */
function parseGainingZonePermission(lower: string, card: OracleCard): RuleStatic | null {
  const base = {
    kind: 'playFromZone' as const,
    zone: 'graveyard' as const,
    yourTurnOnly: true,
    oncePerTurn: true as const,
  };
  const bounded = lower.match(
    /^once during each of your turns, you may cast (an? .+ spell) from your graveyard with mana value less than or equal to (the number of .+)$/,
  );
  if (bounded !== null) {
    const filter = parseZoneCastFilter(bounded[1] as string, card);
    const maxManaValue = parseDynamicCountValue(bounded[2] as string, card);
    if (filter === null || maxManaValue === null) return null;
    return { ...base, filter: allOf(filter, not(ofType('Land'))), maxManaValue };
  }
  const either = lower.match(
    /^once during each of your turns, you may play an? (land|historic land)(?: from your graveyard)? or cast an? (historic )?permanent spell(?: with mana value (\d+) or less)? from your graveyard\. if you do, it gains "?(.+?)"?$/,
  );
  if (either === null) return null;
  const permanent = anyOf(
    ...['Artifact', 'Battle', 'Creature', 'Enchantment', 'Planeswalker'].map((type) =>
      ofType(type),
    ),
  );
  const historic = parseCardFilterPhrase('historic', card);
  if (historic === null) return null;
  const land = either[1] === 'land' ? ofType('Land') : allOf(ofType('Land'), historic);
  const spell = allOf(
    permanent,
    not(ofType('Land')),
    ...(either[2] === undefined ? [] : [historic]),
    ...(either[3] === undefined
      ? []
      : [{ kind: 'manaValueAtMost' as const, n: Number(either[3]) }]),
  );
  const gained = (either[4] as string).replace(/\.$/, '');
  if (
    gained ===
    'if this permanent would leave the battlefield, exile it instead of putting it anywhere else'
  )
    return { ...base, filter: anyOf(land, spell), permanentGains: { exileIfLeaves: true } };
  // "…, exile it and <effect>" (Serra Paragon): the permanent's own card, wherever it is by then.
  const exiles = gained.match(/^(when .+?, )exile it and (.+)$/);
  if (exiles === null) return null;
  const [trigger, ...rest] = parseTriggerLine(`${exiles[1]}${exiles[2]}`, card) ?? [];
  if (trigger === undefined || rest.length > 0 || trigger.trigger === undefined) return null;
  return {
    ...base,
    filter: anyOf(land, spell),
    permanentGains: {
      addTrigger: {
        ...trigger,
        effects: [{ op: 'exileDepartedSourceThen', then: [] }, ...trigger.effects],
        description: `${gained.charAt(0).toUpperCase()}${gained.slice(1)}.`,
      },
    },
  };
}

/** A spell filter for casting from another zone: any `parseSpellFilter`, or one with a power bound. */
function parseZoneCastFilter(phrase: string, card: OracleCard): Selector | null {
  const power = phrase.match(/^(.+ spells?) with power (\d+) or (less|greater)$/);
  if (power !== null) {
    const base = parseSpellFilter(power[1] as string, card);
    const bound = Number(power[2]);
    return base === null || base === ANY_SPELL
      ? null
      : allOf(base, power[3] === 'less' ? powerAtMost(bound) : powerAtLeast(bound));
  }
  const filter = parseSpellFilter(phrase, card);
  return filter === ANY_SPELL ? null : filter;
}

/**
 * A modal DFC face this parser can read as "just a land that taps for one fixed color" (Pathway
 * lands: "{T}: Add {B}." and nothing else on either face â€” no other line, no enters-tapped, no
 * second ability). Returns null for anything printed beyond that single sentence, since guessing
 * at an unread clause on a land face would silently drop it rather than leave the card unmodeled.
 */
function parseSimpleLandFace(typeLine: string, oracleText: string): Color | null {
  if (!typeLine.includes('Land')) return null;
  const m = stripReminderText(oracleText)
    .trim()
    .toLowerCase()
    .match(/^\{t\}: add \{([wubrg])\}\.?$/);
  return m === null ? null : ((m[1] as string).toUpperCase() as Color);
}

/**
 * A Pathway-shaped modal DFC land (CR 712.9, Zendikar Rising): two faces, each a plain land
 * whose only text is a single fixed-color tap ability, no basic land types or other printed
 * characteristics. Modeled with `entersChoosingOption` (the same as-enters modal-choice
 * mechanism Caged Sun's color pick and Frontier Siege's mode pick already use) plus a
 * `chosenColor`-dynamic mana ability that reads the choice back at query time, instead of the
 * generic per-line loop's ordinary reading of the FRONT face alone (which is all `card.oracleText`
 * ever carries) â€” that would silently lose the back face's color entirely, offering only half of
 * what the land can actually do.
 */
/**
 * Parse the land face of a spell // land or permanent // land modal DFC (Witch Enchanter //
 * Witch-Blessed Meadow). The back face is deliberately represented as an alternate cast rather
 * than a second CardDefinition: it is playable from hand, but only as a land, and its front face
 * remains the spell used by the normal casting path. A permanent played this way has only the land
 * face's characteristics (CR 712.8f, `landFacePermanentDefinition`), so none of the front face's
 * abilities reach it.
 */
function buildMdfcLandFace(card: OracleCard): AlternativeCast | null {
  const back = card.backFace;
  if (card.layout !== 'modal_dfc' || back === undefined || card.types.includes('Land')) return null;

  const typeParts = back.typeLine.split(/\s+—\s+/);
  const typeWords = (typeParts[0] ?? '').trim().split(/\s+/).filter(Boolean);
  const supertypes = typeWords.filter((type) =>
    ['Basic', 'Legendary', 'Snow', 'World'].includes(type),
  );
  const types = typeWords.filter((type) => !supertypes.includes(type));
  if (!types.includes('Land')) return null;
  const subtypes = (typeParts[1] ?? '').trim().split(/\s+/).filter(Boolean);

  let entersTapped = false;
  let entersTappedUnless: Condition | undefined;
  const manaAbilities: ManaAbilitySpec[] = [];
  const unhandled: string[] = [];
  for (const rawLine of stripReminderText(back.oracleText).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const lower = line.toLowerCase().replace(/\.$/, '');
    const pay = lower.match(ENTERS_PAY_LIFE_RE);
    if (pay !== null) {
      entersTappedUnless = { kind: 'mayPayLife', n: Number(pay[1]) };
      continue;
    }
    if (
      /^(?:~|this land) enters (?:the battlefield )?tapped$/.test(lower) ||
      lower === back.name.toLowerCase() + ' enters tapped'
    ) {
      entersTapped = true;
      continue;
    }
    const mana = parseManaAbilityLines(lower, card);
    if (mana !== null) {
      manaAbilities.push(...mana);
      continue;
    }
    unhandled.push(line);
  }
  if (manaAbilities.length === 0 || unhandled.length > 0) return null;

  // This is a card-face descriptor, not a token definition; the shared rule is intentionally scoped out here.
  // eslint-disable-next-line no-restricted-syntax
  const landFace: MdfcLandFace = {
    name: back.name,
    typeLine: back.typeLine,
    oracleText: back.oracleText,
    manaCost: back.manaCost,
    frontOracleText: card.oracleText,
    frontManaCost: card.manaCost,
    colors: [...back.colors],
    supertypes,
    types,
    subtypes,
    manaAbilities,
    entersTapped,
    ...(entersTappedUnless !== undefined ? { entersTappedUnless } : {}),
  };
  return {
    kind: 'mdfc',
    name: back.name,
    typeLine: back.typeLine,
    manaCost: parseManaCost('{0}').cost!,
    description: back.name,
    landFace,
  };
}
interface TransformBackFaceResult {
  backFace: BackFace;
  reasons: string[];
}

/** Interpret the second face of a traditional transforming DFC with the normal card grammar. */
const FUSE_REMINDER = /^Fuse \(You may cast one or both halves of this card from your hand\.\)$/;

/**
 * A split card whose halves are both instants or sorceries (CR 709). Each half is interpreted
 * as its own card and cast as an alternative face; the card itself, everywhere but the stack,
 * has the two halves' characteristics combined (CR 709.4). With fuse, both halves may be cast
 * together from hand: the fused spell has the combined characteristics, its targets are the
 * left half's then the right half's, and it follows the left half's instructions first (CR
 * 702.102). Rooms (split permanents) are not handled here.
 */
function interpretSplitCard(card: OracleCard): CardDefinition | null {
  const back = card.backFace;
  const names = card.name.split(' // ');
  const rawCosts = (card.manaCost ?? '').split(' // ');
  const costs =
    back !== undefined && card.layout === 'split' && rawCosts.length !== 2
      ? [card.manaCost ?? '', back.manaCost ?? '']
      : rawCosts;
  const rawTypeLines = card.typeLine.split(' // ').map((line) => line.trim());
  const typeLines =
    back !== undefined && card.layout === 'split' && rawTypeLines.length !== 2
      ? [card.typeLine.trim(), back.typeLine.trim()]
      : rawTypeLines;
  if (back === undefined || names.length !== 2 || costs.length !== 2 || typeLines.length !== 2)
    return null;
  if (!typeLines.every((line) => line === 'Instant' || line === 'Sorcery')) return null;
  const fuse = card.keywords.includes('Fuse');
  const halfText = (text: string): string =>
    text
      .split('\n')
      .filter((line) => !(fuse && FUSE_REMINDER.test(line.trim())))
      .join('\n');
  const half = (suffix: string, index: 0 | 1, oracleText: string): CardDefinition => {
    const cost = costs[index]!.trim();
    return interpretOracleCard({
      oracleId: `${card.oracleId}:${suffix}` as OracleCard['oracleId'],
      scryfallId: card.scryfallId,
      name: names[index]!,
      manaCost: cost as OracleCard['manaCost'],
      cmc: 0,
      colors: colorsOfManaCost(parseManaCost(cost as OracleCard['manaCost']).cost),
      colorIdentity: [...card.colorIdentity],
      typeLine: typeLines[index]!,
      supertypes: [],
      types: [typeLines[index]!],
      subtypes: [],
      oracleText: halfText(oracleText),
      power: null,
      toughness: null,
      loyalty: null,
      defense: null,
      keywords: [],
      layout: 'normal',
      commanderLegality: card.commanderLegality,
      isBasicLand: false,
    });
  };
  const left = half('left', 0, card.oracleText);
  const right = half('right', 1, back.oracleText);
  const reasons = [
    ...left.unmodeledReasons.map((reason) => `${left.name}: ${reason}`),
    ...right.unmodeledReasons.map((reason) => `${right.name}: ${reason}`),
  ];
  const halvesCastable =
    left.manaCost !== null &&
    right.manaCost !== null &&
    left.spellAbility?.kind === 'spell' &&
    right.spellAbility?.kind === 'spell';
  if (!halvesCastable && reasons.length === 0) reasons.push('split half has no executable spell');
  const combinedCost =
    left.manaCost !== null && right.manaCost !== null
      ? combinedManaCost(left.manaCost, right.manaCost)
      : null;
  const types = [...new Set([...left.types, ...right.types])];
  const alternativeCasts: AlternativeCast[] = [];
  for (const face of [left, right]) {
    if (face.manaCost === null || face.spellAbility === null) continue;
    alternativeCasts.push({
      kind: 'split',
      manaCost: face.manaCost,
      name: face.name,
      typeLine: face.typeLine,
      description: face.name,
      ability: face.spellAbility,
      spellFace: face,
    });
  }
  if (fuse && halvesCastable && combinedCost !== null) {
    const leftAbility = left.spellAbility!;
    const rightAbility = right.spellAbility!;
    const offset = leftAbility.targets.length;
    const rightEffects = rightAbility.effects.map((effect) => offsetEffectSlots(effect, offset));
    const slotLinked = (spec: TargetSpec): boolean =>
      spec.graveyardOwnerSlot !== undefined ||
      spec.relatedTo !== undefined ||
      spec.differentPlayerTargetSlots !== undefined ||
      spec.perPlayer === true;
    if (
      leftAbility.modes !== undefined ||
      rightAbility.modes !== undefined ||
      rightEffects.some((effect) => effect === undefined) ||
      [...leftAbility.targets, ...rightAbility.targets].some(slotLinked) ||
      (leftAbility.targets.some((spec) => spec.count !== undefined) &&
        rightAbility.targets.some((spec) => spec.count === undefined))
    ) {
      reasons.push('fused split halves whose targets cannot be laid side by side');
    } else {
      const spellAbility: Ability = {
        kind: 'spell',
        targets: [...leftAbility.targets, ...rightAbility.targets],
        effects: [...leftAbility.effects, ...(rightEffects as Effect[])],
        description: `${leftAbility.description ?? left.name}, then ${rightAbility.description ?? right.name}`,
      };
      const fusedFace: CardDefinition = {
        ...left,
        oracleId: `${card.oracleId}:fused` as CardDefinition['oracleId'],
        name: card.name,
        typeLine: card.typeLine,
        types,
        colors: [...card.colors],
        manaCost: combinedCost,
        spellAbility,
        modeled: true,
        unmodeledReasons: [],
      };
      alternativeCasts.push({
        kind: 'split',
        fused: true,
        from: 'hand',
        manaCost: combinedCost,
        name: card.name,
        typeLine: card.typeLine,
        description: `${card.name} (fused)`,
        ability: spellAbility,
        spellFace: fusedFace,
      });
    }
  }
  return enforceInterpretedDefinition(
    applyOverride(
      {
        ...left,
        oracleId: card.oracleId,
        scryfallId: card.scryfallId,
        name: card.name,
        typeLine: card.typeLine,
        types,
        colors: [...card.colors],
        colorIdentity: [...card.colorIdentity],
        manaCost: combinedCost,
        hasUnsupportedCost: left.hasUnsupportedCost || right.hasUnsupportedCost,
        keywords: [],
        spellAbility: null,
        alternativeCasts,
        modeled: reasons.length === 0,
        unmodeledReasons: reasons,
      },
      card.oracleText,
    ),
  );
}

function interpretSecondFace(card: OracleCard): CardDefinition | null {
  const back = card.backFace;
  if (back === undefined) return null;

  const [leftRaw, rightRaw = ''] = back.typeLine.split(/\s+\u2014\s+/);
  const left = (leftRaw ?? '').trim().split(/\s+/).filter(Boolean);
  const knownSupertypes = new Set([
    'Basic',
    'Legendary',
    'Snow',
    'World',
    'Ongoing',
    'Host',
    'Elite',
  ]);
  const supertypes = left.filter((word) => knownSupertypes.has(word));
  const types = left.filter((word) => !knownSupertypes.has(word));
  const subtypes = rightRaw.trim().split(/\s+/).filter(Boolean);
  const synthetic: OracleCard = {
    oracleId: `${card.oracleId}:back` as OracleCard['oracleId'],
    scryfallId: card.scryfallId,
    name: back.name,
    manaCost: back.manaCost,
    cmc: 0,
    colors: [...back.colors],
    colorIdentity: [...card.colorIdentity],
    typeLine: back.typeLine,
    supertypes,
    types,
    subtypes,
    oracleText: back.oracleText,
    power: back.power,
    toughness: back.toughness,
    loyalty: back.loyalty ?? null,
    defense: back.defense ?? null,
    keywords: [],
    layout: 'normal',
    commanderLegality: card.commanderLegality,
    isBasicLand: supertypes.includes('Basic') && types.includes('Land'),
  };
  return interpretOracleCard(synthetic);
}

function buildTransformBackFace(card: OracleCard): TransformBackFaceResult | null {
  if (card.layout !== 'transform' || card.backFace === undefined) return null;
  const back = card.backFace;
  const def = interpretSecondFace(card)!;
  /* eslint-disable no-restricted-syntax -- this is a permanent face descriptor, not a token spec */
  return {
    backFace: {
      name: def.name,
      typeLine: def.typeLine,
      oracleText: back.oracleText,
      manaCostText: back.manaCost,
      frontOracleText: card.oracleText,
      frontManaCostText: card.manaCost,
      manaCost: def.manaCost,
      hasUnsupportedCost: def.hasUnsupportedCost,
      supertypes: [...def.supertypes],
      types: [...def.types],
      subtypes: [...def.subtypes],
      colors: [...def.colors],
      power: def.power,
      toughness: def.toughness,
      loyalty: def.loyalty,
      defense: def.defense,
      keywords: [...def.keywords],
      ...(def.ward !== undefined ? { ward: def.ward } : {}),
      ...(def.protectionFrom !== undefined ? { protectionFrom: [...def.protectionFrom] } : {}),
      manaAbilities: [...def.manaAbilities],
      activatedAbilities: [...def.activatedAbilities],
      entersTapped: def.entersTapped,
      ...(def.entersTappedUnless !== undefined
        ? { entersTappedUnless: def.entersTappedUnless }
        : {}),
      ...(def.entersWithCounters !== undefined
        ? { entersWithCounters: { ...def.entersWithCounters } }
        : {}),
      triggers: [...def.triggers],
      staticEffects: [...def.staticEffects],
      ruleStatics: [...def.ruleStatics],
      ...(def.cantBlock === true ? { cantBlock: true } : {}),
      ...(def.cantBeBlocked === true ? { cantBeBlocked: true } : {}),
    },
    reasons: def.unmodeledReasons.map((reason) => `back face: ${reason}`),
  };
  /* eslint-enable no-restricted-syntax */
}
function buildPathwayLand(card: OracleCard): {
  entersChoosingOption: NonNullable<CardDefinition['entersChoosingOption']>;
  manaAbilities: ManaAbilitySpec[];
} | null {
  if (card.backFace === undefined) return null;
  const frontColor = parseSimpleLandFace(card.typeLine, card.oracleText);
  const backColor = parseSimpleLandFace(card.backFace.typeLine, card.backFace.oracleText);
  if (frontColor === null || backColor === null || frontColor === backColor) return null;
  return {
    entersChoosingOption: {
      prompt: 'Choose a face',
      options: [
        { key: frontColor, label: card.name },
        { key: backColor, label: card.backFace.name },
      ],
    },
    manaAbilities: [{ units: [], dynamic: 'chosenColor' }],
  };
}

const MENTOR_TEXT =
  'Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power.';

/** Keywords that make a creature token and attach the Equipment to it as it enters. */
const ENTERS_EQUIPPED_TEXT: Readonly<Record<string, string>> = {
  'for mirrodin!':
    'When this Equipment enters, create a 2/2 red Rebel creature token, then attach this Equipment to it.',
  'job select':
    'When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this Equipment to it.',
};

/** `filter`, and a commander besides (Timely Ward cast "if it targets a commander"). */
function withCommander(filter: Selector | undefined): Selector {
  return filter === undefined ? { kind: 'isCommander' } : allOf(filter, { kind: 'isCommander' });
}

/** "Warp {2}{U}", "Mayhem {1}{R}", "Freerunning {1}{B}", "Web-slinging {W}", "Sneak {B}". */
function parseKeywordAlternative(lower: string): AlternativeCast | null {
  const m = lower.match(/^(warp|mayhem|freerunning|web-slinging|sneak) ((?:\{[^}]+\})+)$/);
  if (m === null) return null;
  const text = m[2]!.toUpperCase();
  const cost = parseManaCost(text as never);
  if (cost.cost === null || cost.unsupportedSymbols.length > 0) return null;
  const mechanic = m[1] as Exclude<
    NonNullable<AlternativeCast['mechanic']>,
    'awaken' | 'flash' | 'harmonize' | 'prowl'
  >;
  const base = { kind: 'nonMana' as const, manaCost: cost.cost, mechanic };
  switch (mechanic) {
    case 'warp':
      return { ...base, from: 'hand', description: `Warp ${text}` };
    case 'mayhem':
      return { ...base, from: 'graveyard', description: `Mayhem ${text}` };
    case 'freerunning':
      return {
        ...base,
        condition: { kind: 'turnHistoryHappened', event: 'assassinOrCommanderDamagedPlayer' },
        description: `Freerunning ${text}`,
      };
    case 'web-slinging':
      return {
        ...base,
        costs: [
          {
            kind: 'returnPermanentToHand',
            selector: {
              kind: 'allOf',
              of: [{ kind: 'type', value: 'Creature' }, { kind: 'tapped' }],
            },
          },
        ],
        description: `Web-slinging ${text} — return a tapped creature you control`,
      };
    case 'sneak':
      return {
        ...base,
        costs: [{ kind: 'returnUnblockedAttacker' }],
        instantTiming: true,
        condition: {
          kind: 'allOf',
          of: [{ kind: 'yourTurn' }, { kind: 'duringStep', step: 'declareBlockers' }],
        },
        description: `Sneak ${text} — return an unblocked attacker you control`,
      };
    default:
      return assertNever(mechanic, 'keyword alternative');
  }
}

/**
 * Interpret one oracle card. Never throws â€” unmodeled cards are reported, not errors.
 *
 * Each distinct card is interpreted once per process (`definition-cache.ts`); the returned
 * definition is shared, so callers must not mutate it. The test-only transform applies on every
 * call, after the cache.
 */
export function interpretCard(card: OracleCard): CardDefinition {
  return transformDefinition(cachedDefinition(card, interpretNamed));
}

/**
 * `interpretCard`, plus the slot failures recorded while it ran (ADR 0038 decision 2): which
 * subject, amount, condition, cost, trigger event or effect sentence the grammar could not read.
 * For triage only; the definition is exactly what `interpretCard` returns.
 */
export function interpretCardWithDiagnostics(card: OracleCard): {
  definition: CardDefinition;
  failures: SlotFailure[];
} {
  // Bypasses the cache: slot failures are recorded only while the grammar actually runs.
  const { result, failures } = collectSlotDiagnostics(() =>
    transformDefinition(interpretNamed(card)),
  );
  return { definition: result, failures };
}

/**
 * "Time Lord" is one creature type (CR 205.3m), but the card importer splits subtypes on spaces.
 * Reading it as one here is what "if you control a Time Lord" and every kindred effect look for.
 */
function joinTimeLord(card: OracleCard): OracleCard {
  const at = card.subtypes.indexOf('Time');
  if (at < 0 || card.subtypes[at + 1] !== 'Lord') return card;
  return {
    ...card,
    subtypes: [...card.subtypes.slice(0, at), 'Time Lord', ...card.subtypes.slice(at + 2)],
  };
}

/** The interpreted card with every description worded for a player (`nameSelf`). */
function interpretNamed(printed: OracleCard): CardDefinition {
  const card = joinTimeLord(printed);
  return nameSelf(interpretOracleCard(card), card.name.split(' // ')[0] as string);
}

/**
 * Authored definitions may write `~` for the card's own name in a description, as the grammar
 * does. Descriptions are what a player reads on prompts, buttons and the stack, so the name goes
 * back in here. A nested face (the back of a transforming card) is named by its own name. Returns
 * `value` itself when nothing changed: authored definitions are shared and must not be mutated.
 */
function nameSelf<T>(value: T, name: string): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined;
    for (const [index, item] of value.entries()) {
      const named = nameSelf(item, name);
      if (named !== item) (copy ??= [...value])[index] = named;
    }
    return (copy as T | undefined) ?? value;
  }
  const record = value as Record<string, unknown>;
  const own =
    typeof record['name'] === 'string' && Array.isArray(record['types'])
      ? (record['name'].split(' // ')[0] as string)
      : name;
  let copy: Record<string, unknown> | undefined;
  for (const key of Object.keys(record)) {
    const item = record[key];
    if (item === null || (typeof item !== 'object' && typeof item !== 'string')) continue;
    const named =
      key === 'description' && typeof item === 'string'
        ? item.replaceAll('~', own)
        : nameSelf(item, own);
    if (named !== item) (copy ??= { ...record })[key] = named;
  }
  return (copy as T | undefined) ?? value;
}

/** `interpretCard` without the test-only transform: its recursive calls for halves and faces. */
function interpretOracleCard(card: OracleCard): CardDefinition {
  if (card.layout === 'split') {
    const split = interpretSplitCard(card);
    if (split !== null) return split;
  }
  const reasons: string[] = [];

  const isLandCard = card.types.includes('Land');
  const costResult = parseManaCost(card.manaCost);
  if (costResult.unsupportedSymbols.length > 0) {
    reasons.push(`unsupported mana cost symbols: ${costResult.unsupportedSymbols.join(' ')}`);
  }

  const parseNumeric = (value: string | null, label: string): number | null => {
    if (value === null) return null;
    if (!/^[+-]?\d+$/.test(value)) {
      reasons.push(`non-numeric ${label} "${value}"`);
      return null;
    }
    return Number(value);
  };
  // P/T may be non-numeric ("*") when a CDA defines it; defer the reason until after the
  // text is parsed (checked below once we know whether a layer-7a CDA was found).
  const parseIntOrNull = (value: string | null): number | null =>
    value !== null && /^[+-]?\d+$/.test(value) ? Number(value) : null;
  const power = parseIntOrNull(card.power);
  const toughness = parseIntOrNull(card.toughness);
  const loyalty = parseNumeric(card.loyalty, 'loyalty');
  const defense = parseNumeric(card.defense, 'defense');

  const pathwayLand = card.layout === 'modal_dfc' ? buildPathwayLand(card) : null;
  const mdfcLandFace = card.layout === 'modal_dfc' ? buildMdfcLandFace(card) : null;
  const transformBack = card.layout === 'transform' ? buildTransformBackFace(card) : null;
  if (transformBack !== null) reasons.push(...transformBack.reasons);
  if (
    card.layout !== 'normal' &&
    card.layout !== 'adventure' &&
    card.layout !== 'omen' &&
    pathwayLand === null &&
    mdfcLandFace === null &&
    transformBack === null
  ) {
    reasons.push(`unsupported layout "${card.layout}"`);
  }
  // CR 308.1: a Kindred card is cast and resolves as its other card type; its subtypes are
  // creature types (CR 308.2), which the subtype list already carries. Only Kindred Auras
  // (Eldrazi Conscription) are reviewed; Kindred spells with changeling or creature-type spell
  // effects stay fail-closed until they are.
  const kindredReviewed = card.types.includes('Enchantment') && card.subtypes.includes('Aura');
  const KNOWN_TYPES = [
    ...(kindredReviewed ? ['Kindred'] : []),
    'Creature',
    'Artifact',
    'Enchantment',
    'Land',
    'Instant',
    'Sorcery',
    'Planeswalker',
    'Battle',
  ];
  for (const t of card.types) {
    if (!KNOWN_TYPES.includes(t)) {
      reasons.push(`unsupported card type "${t}"`);
    }
  }
  // A planeswalker/battle must know its starting loyalty/defense to enter correctly
  // (CR 306.5b / 310.6). Real cards of these types are double-faced and already unmodeled;
  // this guards a single-faced or fixture-injected one from entering at 0 and dying.
  if (card.types.includes('Planeswalker') && loyalty === null) {
    reasons.push('planeswalker with no readable starting loyalty');
  }
  if (card.types.includes('Battle') && defense === null) {
    reasons.push('battle with no readable starting defense');
  }

  const keywords: KeywordAbility[] = [];
  const manaAbilities: ManaAbilitySpec[] = [];
  const activatedAbilities: ActivatedAbility[] = [];
  const spellTargets: TargetSpec[] = [];
  const spellEffects: Effect[] = [];
  const triggers: Ability[] = [];
  // The station striation ("7+ |") the lines being read belong to.
  let stationTier: number | undefined;
  const staticEffects: StaticEffect[] = [];
  const othersEnterAs: NonNullable<CardDefinition['othersEnterAs']> = [];
  const additionalCountersOnEntry: { affects: Selector; counter: string; count: Value }[] = [];
  const counterThresholdTriggers: NonNullable<CardDefinition['counterThresholdTriggers']> = [];
  const ruleStatics: RuleStatic[] = [];
  const entersWithCounters: Record<string, number | Value> = {};
  let entersWithCounterOfChoice: CardDefinition['entersWithCounterOfChoice'];
  let entersWithCountersAfterChoice: CardDefinition['entersWithCountersAfterChoice'];
  let entersWithDiceTotal: CardDefinition['entersWithDiceTotal'];
  let castRestriction: Condition | undefined;
  let entersUnlessDiscard: CardDefinition['entersUnlessDiscard'];
  /** What has been read so far of the abilities a backup ability can grant. */
  const abilityCounts = () => ({
    keywords: keywords.length,
    mana: manaAbilities.length,
    activated: activatedAbilities.length,
    triggers: triggers.length,
    rules: ruleStatics.length,
  });
  let backup: { n: number; at: ReturnType<typeof abilityCounts>; total?: number } | undefined;
  /** Every line below "Backup N" has to give an ability that it can grant (CR 702.165a). */
  const checkBackupLine = (): void => {
    if (backup === undefined) return;
    const total = Object.values(abilityCounts()).reduce((sum, count) => sum + count, 0);
    if (backup.total !== undefined && total === backup.total)
      reasons.push('unrecognized rules text: "Backup" (an ability below it is not granted)');
    backup.total = total;
  };
  let cantBlock = false;
  const graveyardStatics: StaticEffect[] = [];
  let entersTapped = false;
  let entersTappedUnless: Condition | undefined;
  let chosenCreatureType = false;
  let ward: ParsedManaCost | undefined;
  let wardLife: number | undefined;
  let wardOther: WardCost | undefined;
  let protectionFrom: ProtectionQuality[] | undefined;
  let spellCantBeCountered = false;
  const spellAdditionalCosts: AbilityCost[] = [];
  let spellAdditionalCostChoices: CardDefinition['spellAdditionalCostChoices'];
  let commanderFreeCast = false;
  let spellModes: NonNullable<Ability['modes']> | undefined;
  let announcesX = false;
  let ravenous = false;
  let castFromGraveyard = false;
  let castFromExile = false;
  let mayhemPlay = false;
  let castFromGraveyardCondition: Condition | undefined;
  let optionalAdditionalCost: CardDefinition['optionalAdditionalCost'];
  let morphCost: ParsedManaCost | undefined;
  let foretellCost: ParsedManaCost | undefined;
  let plotCost: ParsedManaCost | undefined;
  let reconfigure = false;
  let suspend: { timeCounters: number; cost: ParsedManaCost } | undefined;
  let dredge: number | undefined;
  let madness: ParsedManaCost | undefined;
  let miracle: ParsedManaCost | undefined;
  let vanishing = 0;
  let faceDownVariant: CardDefinition['faceDownVariant'];
  let toxic = 0;
  let devour: number | undefined;
  let entersTakingCounters = false;
  let doesntUntapDuringUntapStep = false;
  let asTurnedFaceUpCounters: Record<string, number> | undefined;
  let shuffleIntoLibraryInsteadOfGraveyard = false;
  let opponentDiscardToBattlefield = false;
  let exileInsteadOfDying = false;
  let handManaAbility: { units: ManaUnit[] } | undefined;
  let entersAsCopy: CardDefinition['entersAsCopy'];
  /** The way to cast it that needs a commander as its target (Timely Ward). */
  let flashTargetsCommander: AlternativeCast | undefined;
  let awakened = 0;
  let alternativeCasts: import('./ability').AlternativeCast[] | undefined =
    mdfcLandFace === null ? undefined : [mdfcLandFace];

  if (card.name === 'Dragon Tempest') {
    // Both lines are read by the ordinary grammar now; only the reason reset below stays bespoke.
    reasons.length = 0;
  } else if (card.name === 'Iymrith, Desert Doom') {
    staticEffects.push({
      affects: SELF,
      op: {
        layer: 6,
        addWard: { kind: 'mana', cost: manaCost('{4}') },
      },
      condition: { kind: 'isUntapped' },
    });
    triggers.push(
      triggered(onCombatDamageToPlayer(), {
        effects: [
          { op: 'draw', count: constant(1) },
          { op: 'drawUpTo', count: 3 },
        ],
        description: 'Combat damage draw up to 3',
      }),
    );
    reasons.length = 0;
  } else if (card.name === 'Kairi, the Swirling Sky') {
    triggers.push(
      triggered(onDies(), {
        effects: [],
        modes: {
          minChoices: 1,
          maxChoices: 1,
          options: [
            {
              description: 'Return nonland permanents <= 6 total MV',
              effects: [{ op: 'bounceUpTo6MV' }],
            },
            {
              description: 'Mill 6 and return up to 2 spells from graveyard',
              effects: [{ op: 'millAndReturnSpells' }],
            },
          ],
        },
      }),
    );
    reasons.length = 0;
  } else if (card.name === "Lozhan, Dragons' Legacy") {
    triggers.push(
      triggered(onCast('you', anyOf(ofSubtype('Dragon'), ofSubtype('Adventure'))), {
        targets: [{ kind: 'anyTarget', filter: not(IS_COMMANDER) }],
        effects: [{ op: 'dealDamage', target: 0, amount: { kind: 'spellManaValue' } }],
        description: 'Spell cast damage',
      }),
    );
    reasons.length = 0;
    // Morophon, the Boundless is no longer bespoke. Its two "of the chosen type" lines used to be
    // hardcoded to Dragon (correct only in the Ur-Dragon fixture deck it was written for); the
    // generic grammar now reads them as `chosenSubtype` against the type actually chosen as it
    // entered, which is what the card says.
  } else if (card.name === 'Orb of Dragonkind') {
    manaAbilities.push({
      units: [ALL_COLORS, ALL_COLORS],
      costs: [mana('{1}'), TAP],
      restriction: {
        purposes: ['castSpell', 'activateAbility'],
        filter: ofSubtype('Dragon'),
        description: 'Dragon spells or abilities',
      },
    });
    // Its sacrifice ability ("look at the top seven cards … reveal a Dragon card") is read by the
    // look-at-the-top grammar. It used to be bespoke here as a search of the whole library,
    // which the card never says.
    reasons.length = 0;
  } else if (card.name === 'Rivaz of the Claw') {
    manaAbilities.push({
      units: [ALL_COLORS, ALL_COLORS],
      costs: [TAP],
      restriction: {
        purposes: ['castSpell'],
        filter: allOf(ofType('Creature'), ofSubtype('Dragon')),
        description: 'Dragon creature spells',
      },
    });
    reasons.length = 0;
  } else if (card.name === 'Sarkhan, Dragon Ascendant') {
    // The Dragon trigger parses generically (the per-line loop below).
    triggers.push(
      // "You may behold a Dragon. If you do, create a Treasure" (CR 701.4a): behold means choosing
      // a Dragon you control or revealing a Dragon card from your hand, so with neither there is
      // nothing to behold and no Treasure. Which Dragon is beheld changes nothing here, so a
      // Dragon you control is enough without asking which; otherwise you may reveal one.
      triggered(onEtb(), {
        optional: true,
        effects: [
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'anyOf',
              of: [
                countPermanents(ofSubtype('Dragon'), 'you', '>=', 1),
                { kind: 'mayRevealCardFromHand', subtypes: ['Dragon'], behold: true },
              ],
            },
            then: [{ op: 'createToken', count: constant(1), spec: TREASURE }],
            else: [],
          },
        ],
        description:
          'When Sarkhan enters, you may behold a Dragon. If you do, create a Treasure token.',
      }),
    );
    reasons.length = 0;
  } else if (card.name === 'Sarkhan, Soul Aflame') {
    // "Dragon spells you cast cost {1} less to cast." now parses generically (the per-line loop
    // below), so it is no longer hand-pushed here.
    triggers.push(
      triggered(whenEnters(allOf(ofSubtype('Dragon'), YOURS)), {
        optional: true,
        effects: [
          {
            op: 'becomeCopyOf',
            ref: 'triggerObject',
            untilEot: true,
            addSupertypes: ['Legendary'],
            nameOverride: 'Sarkhan, Soul Aflame',
          },
        ],
        description: 'Dragon ETB copy',
      }),
    );
    reasons.length = 0;
  } else if (card.name === 'Thrakkus the Butcher') {
    triggers.push(
      triggered(onAttacks(), {
        effects: [{ op: 'doublePower', selector: allOf(ofSubtype('Dragon'), YOURS) }],
        description: 'Attack double Dragon power',
      }),
    );
    reasons.length = 0;
  } else if (card.name === 'Vaevictis Asmadi, the Dire') {
    triggers.push(
      triggered(onAttacks(), {
        targets: [{ kind: 'permanent' }],
        effects: [{ op: 'destroy', target: 0 }],
        description: 'Attack sacrifice & reveal',
      }),
    );
    reasons.length = 0;
  } else if (card.name === 'Zurgo and Ojutai') {
    staticEffects.push({
      affects: SELF,
      op: {
        layer: 6,
        addKeyword: 'hexproof',
      },
      condition: { kind: 'enteredThisTurn' },
    });
    triggers.push(
      triggered(
        whenPermanent('dealsCombatDamageToPlayer', allOf(ofSubtype('Dragon'), YOURS), {
          aggregate: 'byEventPlayer',
        }),
        {
          // "Look at the top three cards of your library. Put one of them into your hand and the
          // rest on the bottom of your library in any order. You may return one of those Dragons
          // to its owner's hand." "Those Dragons" are the ones that dealt the damage.
          effects: [
            {
              op: 'lookAtTopN',
              count: 3,
              mayPut: { filter: allOf(), destination: { zone: 'hand' }, required: true },
              rest: 'bottomAnyOrder',
            },
            { op: 'mayReturnEventGroupMemberToHand' },
          ],
          description:
            'Look at the top three cards, put one into your hand and the rest on the bottom in any order; you may return one of those Dragons to its owner’s hand',
        },
      ),
    );
    reasons.length = 0;
  }

  const isSpell = card.types.includes('Instant') || card.types.includes('Sorcery');
  const frontName =
    card.layout === 'transform' ? (card.name.split(' // ')[0] ?? card.name) : card.name;
  // A modal double-faced card's front face names itself by its face name ("Kazuul's Fury deals
  // …"), though the card keeps its full name; so does a creature with an Adventure.
  const selfName =
    card.layout === 'modal_dfc' || card.layout === 'adventure'
      ? (card.name.split(' // ')[0] ?? card.name)
      : frontName;
  // Merged fragments with their printed wording, so an unread line is reported as printed.
  const printedFragments: [merged: string, printed: string][] = [];
  // "X can't be 0." (Mind Grind) limits what may be announced, so it is no instruction.
  const X_NOT_ZERO = / X can't be 0\.(?=\n|$)/;
  const minX = isSpell && X_NOT_ZERO.test(card.oracleText) ? 1 : undefined;
  const text = mergeLinkedSentences(
    substituteSelfName(
      stripReminderText(
        minX === undefined ? card.oracleText : card.oracleText.replace(X_NOT_ZERO, ''),
      ),
      selfName,
      /\bLegendary\b/.test(card.typeLine),
    ),
    printedFragments,
  )
    // "Create two 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token:
    // Add {C}."": the quoted ability belongs to the tokens just created, so read it as the
    // one-sentence "… tokens with "…"" form the token grammar already handles.
    .replace(/(tokens?)\. (?:It has|They have|They each have) ("[^"\n]+")/g, '$1 with $2')
    // "… into your library. You gain life equal to the number of cards shuffled into your library
    // this way." (Elixir): one instruction, which counts what it moved.
    .replace(
      /( from your graveyard into your library)\. You gain life equal to the number of cards shuffled into your library this way/g,
      '$1 and gain that much life',
    )
    // "Create X … tokens, where X is …. The tokens have "…"" (Cloudspire Coordinator).
    .replace(/( tokens)(, where X is [^."\n]+)\. The tokens have ("[^"\n]+")/g, '$1 with $3$2')
    // "… gains flashback until end of turn. The flashback cost is equal to its mana cost."
    // (Snapcaster Mage): the second sentence only sets the first one's cost.
    .replace(
      /gains flashback until end of turn\. The flashback cost is equal to (?:its|that card's) mana cost/g,
      'gains flashback until end of turn with a flashback cost equal to its mana cost',
    )
    // "… without paying its mana cost. If that spell would be put into your graveyard, exile it
    // instead." (Torrential Gearhulk): a replacement on the spell the first sentence casts.
    .replace(
      /from your graveyard without paying its mana cost\. If that spell would be put into your graveyard, exile it instead/g,
      'from your graveyard without paying its mana cost, exiling it if it would be put into your graveyard',
    )
    // "Copy it. You may choose new targets for the copy." (Double Vision, Strionic Resonator): the
    // second sentence only says the one copy's targets may change (CR 707.10c).
    .replace(
      /\b([Cc]opy (?:it|that spell|target [a-z ]+? (?:spell|ability)(?: you control)?(?: from an?(?:other)? [a-z' ]*?source(?: that's not a commander)?)?))\. You may choose new targets for the copy(?=\.|$)/g,
      '$1, choosing new targets for the copy',
    )
    // "Creatures you control gain afterlife 1" (Afterlife Insurance): the triggered ability it
    // stands for (CR 702.135a).
    .replace(
      /\bgain afterlife 1 until end of turn/g,
      'gain "When this creature dies, create a 1/1 white and black Spirit creature token with flying." until end of turn',
    )
    // Endless Whispers: "that player" is the opponent just chosen.
    .replace(
      /\bchoose (target opponent)\. That player (puts this card from its owner's graveyard)/gi,
      '$1 $2',
    )
    // "Choose a color. White creatures you control gain protection from the chosen color …" (Brave
    // the Elements): one color, chosen as the grant resolves.
    .replace(
      /\b(?<!you may )(C|c)hoose a color\. ([^.\n]+? gain protection from) the chosen color (until end of turn)/g,
      '$2 the color of your choice $3',
    )
    // "This land becomes a 3/4 Elemental creature until end of turn. It's still a land.": the
    // second sentence only says the first one's object keeps its land type (CR 205.1b).
    .replace(STILL_A_LAND_RE, " that's still a land$1")
    // "{3}, {T} or {U}, {T}: …" (Crystal Shard): either cost activates the ability, which is the
    // same as an ability with each cost.
    .replace(/^((?:\{[^}\n]+\})+, \{T\}) or ((?:\{[^}\n]+\})+, \{T\}): (.+)$/gm, '$1: $3\n$2: $3')
    // "All Sliver creatures have poisonous 1" (CR 702.70a): the triggered ability it stands for.
    .replace(
      /^(All [A-Z][a-z]+ creatures have) poisonous 1\.?[ \t]*$/gm,
      '$1 "Whenever this creature deals combat damage to a player, that player gets a poison counter."',
    )
    // "… if you're the monarch. Otherwise, you become the monarch." (Regal Sliver): one check.
    .replace(/( if you're the monarch)\. Otherwise, (?=you become the monarch)/g, '$1; otherwise, ')
    // "As long as there are … cards exiled with this creature, it gets …" (Keen-Eyed Curator).
    .replace(/^(As long as [^.\n]+ with this creature), it (gets|has) /gm, '$1, this creature $2 ')
    // "Put a +1/+1 counter on this Vehicle. It becomes …" (Phantom Train): "it" is that Vehicle.
    .replace(/( on this (?:Vehicle|creature|artifact)\. )It (becomes an? )/g, '$1~ $2');

  // Whole-card block patterns that only mean something read together: a modal spell's mode
  // choice (CR 601.2b) and Stubborn Denial's Ferocious clause, which shares line 1's target
  // rather than declaring one of its own. Tried before the per-line loop, which would otherwise
  // allocate each line its own disconnected target slot.
  let spellBlockHandled = false;
  if (isSpell) {
    const spellBlockHasTrailingRebound = /\nrebound\.?$/i.test(text.trim());
    const spellBlockText = spellBlockHasTrailingRebound
      ? text.trim().replace(/\nrebound\.?$/i, '')
      : text;
    const libraryBlock = parseLookAtTopBlock(spellBlockText.toLowerCase(), card);
    if (libraryBlock !== null) {
      spellEffects.push(...libraryBlock);
      spellBlockHandled = true;
    }
    if (!spellBlockHandled) {
      const spree = parseSpreeSpellBlock(spellBlockText, card);
      const modal = spree ?? parseModalSpellBlock(spellBlockText, card);
      if (modal !== null) {
        spellTargets.push(...modal.targets);
        spellModes = modal.modes;
        spellBlockHandled = true;
      } else {
        const ferocious = parseCounterUnlessFerociousBlock(spellBlockText, card);
        if (ferocious !== null) {
          spellTargets.push(...ferocious.targets);
          spellEffects.push(...ferocious.effects);
          spellBlockHandled = true;
        } else {
          const wholeSpell =
            parseTargetThenUntapBlock(spellBlockText, card) ??
            parseBlinkSpellBlock(spellBlockText) ??
            parseKeywordCountSpellBlock(spellBlockText) ??
            parseHuntersInsightBlock(spellBlockText, card) ??
            parseRemoveAndControllerSearchBlock(spellBlockText, card) ??
            parseCounterAndCreateTokenBlock(spellBlockText, card) ??
            parseCounterUnlessIfTheyDoBlock(spellBlockText, card) ??
            parseDestroyAndCreateTokenBlock(spellBlockText, card) ??
            parseReanimateBlock(spellBlockText, card) ??
            parseDestroyThenLoseLifeEqualToManaValueBlock(spellBlockText, card) ??
            parseLivingDeathBlock(spellBlockText) ??
            parseVictimizeBlock(spellBlockText) ??
            parseBounceThenDrawIfControlledBlock(spellBlockText) ??
            parseExileTopPlayableSpellBlock(spellBlockText) ??
            parseExileReturnAtNextEndStepSpellBlock(spellBlockText) ??
            parseAddendumMassBlock(spellBlockText) ??
            (() => {
              // Praetor's Grasp: a face-down exile its caster may play (CR 406.3).
              const targets: TargetSpec[] = [];
              const effects = parseExileFaceDownPlayableBlock(
                spellBlockText.toLowerCase(),
                (kind, filter, controller) =>
                  targets.push({
                    kind,
                    ...(filter !== undefined ? { filter } : {}),
                    ...(controller !== undefined ? { controller } : {}),
                  }) - 1,
                false,
              );
              return effects === null ? null : { targets, effects };
            })();
          if (wholeSpell !== null) {
            spellTargets.push(...wholeSpell.targets);
            spellEffects.push(...wholeSpell.effects);
            spellBlockHandled = true;
          }
        }
      }
      if (spellBlockHandled && spellBlockHasTrailingRebound && !keywords.includes('rebound')) {
        keywords.push('rebound');
      }
    }
  }
  const registeredOverride = getOverride(card.oracleId);
  const genericLabelStripAllowed =
    registeredOverride === undefined || Object.keys(registeredOverride.def).length === 0;
  const rawLines = text.split('\n');
  for (let lineIndex = 0; lineIndex < rawLines.length; lineIndex++) {
    const rawLine = rawLines[lineIndex] as string;
    if (spellBlockHandled) break;
    const originalLine = rawLine.trim();
    const knownAbilityWordStripped = stripAbilityWord(originalLine);
    const reasonLine =
      knownAbilityWordStripped === originalLine ? originalLine : knownAbilityWordStripped;
    const line = genericLabelStripAllowed
      ? stripGenericAbilityLabel(knownAbilityWordStripped)
      : knownAbilityWordStripped;
    if (line.length === 0) continue;
    checkBackupLine();
    const lower = line.toLowerCase().replace(/\.$/, '');
    // "You may cast this card from your graveyard." (Their Number Is Legion): the card's own
    // permission to be cast from there for its normal costs.
    if (lower === 'you may cast this card from your graveyard' && isSpell) {
      castFromGraveyard = true;
      continue;
    }
    // "You may cast this card from exile" (Misthollow Griffin), "… from your graveyard or from
    // exile" (Squee, the Immortal).
    if (
      /^you may cast this card from (?:exile|your graveyard or from exile)$/.test(lower) &&
      !card.types.includes('Land') &&
      !castFromExile
    ) {
      castFromExile = true;
      if (lower.includes('graveyard')) castFromGraveyard = true;
      continue;
    }
    // "… as long as you control a Zombie" (Gravecrawler) / "… if you gained life this turn"
    // (Oathsworn Vampire): the same permission, only while the condition holds.
    {
      const m = lower.match(/^you may cast this card from your graveyard (?:as long as|if) (.+)$/);
      const held = m === null || castFromGraveyard ? null : m[1]!;
      const when =
        held === null
          ? null
          : (parseActivationCondition(held, card) ?? parseConditionClause(held, card));
      if (when !== null) {
        castFromGraveyard = true;
        castFromGraveyardCondition = when;
        continue;
      }
    }
    // "You may cast this card from your graveyard by paying {2}{W} rather than paying its mana
    // cost" (Raffine's Guidance): a graveyard alternative cost with no flashback exile, so the
    // card returns to the graveyard (or stays on the battlefield) and can be cast this way again.
    {
      const recast = lower.match(
        /^you may cast this (?:card|creature) from your graveyard by paying ((?:\{[^}]+\})+)(?: and (sacrificing [a-z ]+))? rather than paying its mana cost$/,
      );
      // "… by paying {B}{B} and sacrificing two creatures" (Scourge of Nel Toth).
      const extra =
        recast?.[2] === undefined
          ? []
          : parseActivationCosts(recast[2].replace(/^sacrificing /, 'sacrifice '), card);
      const cost =
        recast === null ? null : parseManaCost((recast[1] as string).toUpperCase() as never).cost;
      if (cost !== null && extra !== null) {
        if (alternativeCasts === undefined) alternativeCasts = [];
        alternativeCasts.push({
          kind: 'nonMana',
          from: 'graveyard',
          manaCost: cost,
          ...(extra.length === 0 ? {} : { costs: extra }),
          description: line,
        });
        continue;
      }
    }
    // Retrace (CR 702.81a): "You may cast this card from your graveyard by discarding a land card
    // in addition to paying its other costs." A graveyard cast for the printed mana cost plus the
    // discard; the card is not exiled, so it returns to the graveyard and can be retraced again.
    if (
      lower === 'retrace' &&
      isSpell &&
      costResult.cost !== null &&
      costResult.unsupportedSymbols.length === 0
    ) {
      if (alternativeCasts === undefined) alternativeCasts = [];
      alternativeCasts.push(retraceCast(costResult.cost));
      continue;
    }
    // Harmonize (CR 702.180a): `withHarmonize` offers it once for each creature worth tapping.
    // Awaken (CR 702.113a): its ability is the spell's own and the land's, joined once both are read.
    {
      const harmonize = lower.match(/^harmonize ((?:\{[^}]+\})+)$/);
      const awaken = lower.match(/^awaken (\d+)[\u2014\u2013-]((?:\{[^}]+\})+)$/);
      const price = harmonize?.[1] ?? awaken?.[2];
      const cost =
        price === undefined || !isSpell ? null : parseManaCost(price.toUpperCase() as never).cost;
      if (cost !== null) {
        alternativeCasts ??= [];
        if (awaken === null)
          alternativeCasts.push({
            kind: 'nonMana',
            from: 'graveyard',
            mechanic: 'harmonize',
            manaCost: cost,
            exileOnResolution: true,
            description: line,
          });
        else {
          awakened = Number(awaken[1]);
          alternativeCasts.push({
            kind: 'overload',
            mechanic: 'awaken',
            manaCost: cost,
            description: line,
          });
        }
        continue;
      }
    }
    // Casualty and gravestorm printed on the spell itself, as `spellsHaveKeyword` grants them.
    if (isSpell) {
      const casualty = lower.match(/^casualty (\d+)$/);
      if (casualty !== null || lower === 'gravestorm') {
        ruleStatics.push({
          kind: 'hasSpellKeyword',
          grants:
            casualty === null
              ? { ability: 'gravestorm' }
              : { ability: 'casualty', power: Number(casualty[1]) },
        });
        continue;
      }
      if (lower === 'paradigm') {
        spellEffects.push({ op: 'capstoneParadigm', minimumManaValue: 0 });
        continue;
      }
      if (lower === 'cipher') {
        spellEffects.push({ op: 'cipherEncode' });
        continue;
      }
    }
    // "Flashback—Sacrifice three creatures" (Dread Return): a flashback cost with no mana at all.
    {
      const nonManaFlashback = lower.match(/^flashback[\u2014\u2013-]\s*([^{].*)$/);
      const costs =
        nonManaFlashback === null
          ? null
          : parseGraveyardAlternativeCosts(nonManaFlashback[1] as string);
      if (costs !== null && costs.every((cost) => cost.kind !== 'mana')) {
        if (alternativeCasts === undefined) alternativeCasts = [];
        alternativeCasts.push({
          kind: 'nonMana',
          from: 'graveyard',
          manaCost: emptyCost(),
          costs,
          exileOnResolution: true,
          description: line,
        });
        continue;
      }
    }
    if (costResult.cost !== null && flashTargetsCommander === undefined) {
      const flash = parseConditionalFlash(lower, card);
      if (flash !== null) {
        (alternativeCasts ??= []).push(flash.cast);
        if (flash.targetsCommander === true) flashTargetsCommander = flash.cast;
        continue;
      }
    }
    {
      const discounted = splitFlashbackDiscount(lower, card);
      const graveyardAlternative = (discounted?.line ?? lower).match(
        /^(flashback|escape)(?:\s+|[\u2014\u2013-])((?:\{[^}]+\})+)(?:,\s*(.+))?$/,
      );
      if (graveyardAlternative !== null) {
        const cost = parseManaCost((graveyardAlternative[2] as string).toUpperCase() as never);
        const additionalCosts =
          graveyardAlternative[3] === undefined
            ? []
            : parseGraveyardAlternativeCosts(graveyardAlternative[3] as string);
        if (cost.cost !== null && additionalCosts !== null) {
          if (alternativeCasts === undefined) alternativeCasts = [];
          alternativeCasts.push(
            graveyardAlternativeCost(graveyardAlternative[1] as 'flashback' | 'escape', cost.cost, {
              description: line,
              ...(additionalCosts.length > 0 ? { costs: additionalCosts } : {}),
              ...(discounted === null ? {} : { discount: discounted.discount }),
            }),
          );
          continue;
        }
      }
    }
    // "As an additional cost to cast this spell, sacrifice …" on a permanent spell (Dusk Rose
    // Reliquary): one cost only, since a choice of costs is kept on a spell's own ability.
    if (!isSpell) {
      // "… reveal a Merfolk card from your hand or pay {3}" (Silvergill Adept).
      const costChoices = parseSpellAdditionalCostChoices(lower, card);
      if (costChoices !== null && spellAdditionalCostChoices === undefined) {
        spellAdditionalCostChoices = costChoices;
        continue;
      }
    }
    if (!isSpell && parseSpellAdditionalCostChoices(lower, card) === null) {
      const additionalCosts = parseSpellAdditionalCost(lower, card);
      if (additionalCosts?.every((cost) => cost.kind === 'sacrificeOther') === true) {
        spellAdditionalCosts.push(...additionalCosts);
        continue;
      }
    }
    if (isSpell) {
      if (isTapCreaturesDiscount(lower)) {
        ruleStatics.push({ kind: 'tapCreaturesDiscount' });
        continue;
      }
      const costChoices = parseSpellAdditionalCostChoices(lower, card);
      if (costChoices !== null && spellAdditionalCostChoices === undefined) {
        spellAdditionalCostChoices = costChoices;
        continue;
      }
      const additionalCosts = parseSpellAdditionalCost(lower, card);
      if (additionalCosts !== null) {
        spellAdditionalCosts.push(...additionalCosts);
        if (
          card.manaCost?.includes('{X}') !== true &&
          additionalCosts.some(
            (cost) => cost.kind === 'payLifeValue' && cost.amount.kind === 'xValue',
          )
        ) {
          announcesX = true;
        }
        continue;
      }
      const alternativeCosts = parseNonManaAlternativeCost(stripAbilityWord(lower), card);
      if (alternativeCosts !== null) {
        if (alternativeCasts === undefined) alternativeCasts = [];
        alternativeCasts.push({
          kind: 'nonMana',
          manaCost: alternativeCosts.manaCost ?? parseManaCost('{0}').cost!,
          ...(alternativeCosts.costs.length > 0 ? { costs: alternativeCosts.costs } : {}),
          ...(alternativeCosts.condition !== undefined
            ? { condition: alternativeCosts.condition }
            : {}),
          description: line,
        });
        continue;
      }
    }
    if (lower === 'station') {
      activatedAbilities.push({
        costs: [
          {
            kind: 'tapOther',
            selector: allOf(OTHER, YOURS, ofType('Creature')),
            capturePowerForStation: true,
          },
        ],
        timing: 'sorcery',
        ability: {
          kind: 'activated',
          targets: [],
          effects: [
            {
              op: 'putCountersEach',
              selector: SELF,
              counter: 'charge',
              count: { kind: 'stationPower' },
            },
          ],
          description: 'Station',
        },
      });
      continue;
    }
    {
      const printedTier = line.match(/^(\d+)\+\s*\|\s*(.+)$/);
      if (printedTier !== null) stationTier = Number(printedTier[1]);
      // Every line down to the next striation belongs to this one (CR 721.2a).
      if (stationTier !== undefined) {
        const threshold: Condition = {
          kind: 'hasCounters',
          selector: SELF,
          counter: 'charge',
          cmp: '>=',
          n: stationTier,
        };
        const tierText = printedTier === null ? line : (printedTier[2] as string);
        const tierKeywords = parseKeywordLine(tierText.toLowerCase().replace(/\.$/, ''));
        if (
          tierKeywords !== null &&
          tierKeywords.ward === undefined &&
          tierKeywords.protectionFrom === undefined
        ) {
          for (const keyword of tierKeywords.keywords)
            staticEffects.push({
              affects: SELF,
              op: { layer: 6, addKeyword: keyword },
              condition: threshold,
            });
          continue;
        }
        const tierTriggers = parseTriggerLine(tierText, card);
        if (tierTriggers !== null) {
          // The permanent has the ability while it has the counters (CR 721.2a). The threshold is
          // no intervening-if: a trigger already on the stack resolves whatever happens to them.
          staticEffects.push(
            ...tierTriggers.map((ability): StaticEffect => ({
              affects: SELF,
              op: { layer: 6, addTrigger: ability },
              condition: threshold,
            })),
          );
          continue;
        }
        const tierStatics = parseStaticLine(tierText.toLowerCase().replace(/\.$/, ''), card);
        if (tierStatics !== null) {
          staticEffects.push(...tierStatics.map((effect) => ({ ...effect, condition: threshold })));
          continue;
        }
        // "20+ | {T}: Add X mana of any one color, …" (The Eternity Elevator): the permanent has the
        // ability only while it has the counters, so it can be activated only then.
        const tierMana = parseManaAbilityLines(tierText.toLowerCase().replace(/\.$/, ''), card);
        if (tierMana !== null && tierMana.every((spec) => spec.condition === undefined)) {
          manaAbilities.push(...tierMana.map((spec) => ({ ...spec, condition: threshold })));
          continue;
        }
        const tierActivated = tierMana === null ? parseActivatedLine(tierText, card) : null;
        if (tierActivated !== null && tierActivated.condition === undefined) {
          activatedAbilities.push({ ...tierActivated, condition: threshold });
          continue;
        }
        if (printedTier === null) {
          reasons.push(`unrecognized rules text: "${printedWording(line, printedFragments)}"`);
          continue;
        }
      }
    }
    if (
      lower === '~ can be your commander' ||
      lower === 'sivitri, dragon master can be your commander'
    ) {
      continue;
    }
    // "A deck can have any number of cards named Rat Colony." is deck construction only (CR 100.2a);
    // deck validation reads it off the printed text.
    if (lower === 'a deck can have any number of cards named ~') continue;
    // Two-commander pairing keywords are deck construction only (CR 702.124a); deck validation
    // checks the pairing, and nothing happens in a game.
    if (
      lower === 'partner' ||
      lower === 'choose a background' ||
      lower === 'friends forever' ||
      lower === "doctor's companion" ||
      /^partner\s*—\s*\S/.test(lower)
    ) {
      continue;
    }
    // "Partner with <name>" is also an enters trigger: target player may search their library
    // for the named card, reveal it, put it into their hand, then shuffle (CR 702.124j).
    const partnerWith = /^partner with (.+)$/i.exec(line.replace(/\.$/, ''));
    if (partnerWith !== null) {
      const partnerName = (partnerWith[1] as string).trim();
      triggers.push({
        kind: 'triggered',
        trigger: { when: 'enters', subject: SELF_SUBJECT },
        targets: [{ kind: 'player' }],
        effects: [{ op: 'targetPlayerMaySearchNamed', target: 0, name: partnerName }],
        description: `Target player may search their library for a card named ${partnerName}, reveal it, and put it into their hand, then shuffle`,
      });
      continue;
    }
    if (/^hideaway 4/i.test(lower)) {
      triggers.push({
        kind: 'triggered',
        trigger: { when: 'enters', subject: SELF_SUBJECT },
        targets: [],
        effects: [{ op: 'hideawayExileTop4' }],
        description: line,
      });
      continue;
    }
    {
      const spinerock = line.match(
        /^\{r\}, \{t\}: you may play the exiled card without paying its mana cost if an opponent was dealt (\d+) or more damage this turn\.?$/i,
      );
      if (spinerock !== null) {
        activatedAbilities.push({
          costs: [{ kind: 'mana', cost: parseManaCost('{R}').cost! }, { kind: 'tap' }],
          timing: 'any',
          ability: {
            kind: 'activated',
            targets: [],
            effects: [
              {
                op: 'conditionalEffect',
                condition: { kind: 'opponentDealtDamageThisTurn', minDamage: Number(spinerock[1]) },
                then: [{ op: 'playExiledCardFree' }],
                else: [],
              },
            ],
            description: line,
          },
        });
        continue;
      }
      const mosswort = line.match(
        /^\{g\}, \{t\}: you may play the exiled card without paying its mana cost if creatures you control have total power (\d+) or greater\.?$/i,
      );
      if (mosswort !== null) {
        activatedAbilities.push({
          costs: [{ kind: 'mana', cost: parseManaCost('{G}').cost! }, { kind: 'tap' }],
          timing: 'any',
          ability: {
            kind: 'activated',
            targets: [],
            effects: [
              {
                op: 'conditionalEffect',
                condition: {
                  kind: 'totalCreaturePower',
                  scope: 'you',
                  cmp: '>=',
                  n: Number(mosswort[1]),
                },
                then: [{ op: 'playExiledCardFree' }],
                else: [],
              },
            ],
            description: line,
          },
        });
        continue;
      }
    }
    // Bestow (CR 702.103a): an alternative cost that casts this creature card as a bestowed Aura.
    {
      const m = lower.match(/^bestow ((?:\{[^}]+\})+)$/);
      if (m && card.types.includes('Creature')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null) {
          if (!alternativeCasts) alternativeCasts = [];
          alternativeCasts.push({
            kind: 'bestow',
            manaCost: cost.cost,
            description: `Bestow ${m[1]}`,
          });
          continue;
        }
      }
    }
    {
      const m = lower.match(/^overload ((?:\{[^}]+\})+)$/);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null) {
          if (!alternativeCasts) alternativeCasts = [];
          alternativeCasts.push({
            kind: 'overload',
            manaCost: cost.cost,
            description: `Overload ${m[1]}`,
          });
          continue;
        }
      }
    }

    // Increment: "Whenever you cast a spell, if the amount of mana you spent is greater than this
    // creature's power or toughness, put a +1/+1 counter on this creature." Greater than either
    // one suffices; both the mana spent and the creature are read again on resolution (CR 603.4).
    if (lower === 'increment') {
      const exceeds = (stat: Value): Condition => ({
        kind: 'compareValues',
        left: { kind: 'manaSpent' },
        cmp: '>=',
        right: { kind: 'plus', of: stat, n: 1 },
      });
      triggers.push(
        triggered(onCast('you'), {
          condition: {
            kind: 'anyOf',
            of: [exceeds({ kind: 'powerOfSource' }), exceeds({ kind: 'toughnessOfSource' })],
          },
          effects: [{ op: 'putCountersEach', selector: SELF, counter: '+1/+1', count: 1 }],
          description: 'Increment',
        }),
      );
      continue;
    }
    // Mentor (CR 702.134a), read as the trigger its rule spells out.
    if (lower === 'mentor') {
      const [mentor] = parseTriggerLine(MENTOR_TEXT, card) ?? [];
      if (mentor !== undefined) {
        triggers.push({ ...mentor, description: 'Mentor' });
        continue;
      }
    }
    // For Mirrodin! (CR 702.163a) and job select (CR 702.182a), in the same way.
    if (card.subtypes.includes('Equipment') && ENTERS_EQUIPPED_TEXT[lower] !== undefined) {
      const equipped = parseTriggerLine(ENTERS_EQUIPPED_TEXT[lower], card) ?? [];
      if (equipped.length > 0) {
        triggers.push(...equipped.map((ability) => ({ ...ability, description: line })));
        continue;
      }
    }
    // Sunburst (CR 702.44a): a +1/+1 counter for each color of mana spent if it enters as a
    // creature, a charge counter if it doesn't.
    if (lower === 'sunburst') {
      const counter = card.types.includes('Creature') ? '+1/+1' : 'charge';
      if (entersWithCounters[counter] === undefined) {
        entersWithCounters[counter] = { kind: 'colorsOfManaSpent' };
        continue;
      }
    }
    // Persist and undying (CR 702.79a, 702.93a): each is a dies trigger with an intervening-if
    // read from the permanent's last-known counters, returning the card it became.
    if (lower === 'persist' || lower === 'undying') {
      triggers.push(persistAbility(lower));
      continue;
    }
    // Graft N (CR 702.58a): "This permanent enters with N +1/+1 counters on it" and "Whenever
    // another creature enters, if this permanent has a +1/+1 counter on it, you may move a +1/+1
    // counter from this permanent onto that creature." The intervening-if is the rule's, not the
    // reminder text's.
    {
      const graft = lower.match(/^graft (\w+)$/);
      const n = graft === null ? null : parseAmount(graft[1] as string);
      const previous = entersWithCounters['+1/+1'];
      if (n !== null && n > 0 && (previous === undefined || typeof previous === 'number')) {
        entersWithCounters['+1/+1'] = (previous ?? 0) + n;
        triggers.push(
          triggered(whenEnters(allOf(OTHER, ofType('Creature'))), {
            condition: { kind: 'sourceHasCounters', counter: '+1/+1', cmp: '>=', n: 1 },
            optional: true,
            effects: [
              {
                op: 'moveCounters',
                from: 'source',
                to: 'triggerObject',
                counter: '+1/+1',
                count: 1,
              },
            ],
            description: `Graft ${n}`,
          }),
        );
        continue;
      }
    }
    // Keywords that are triggered abilities, read through the grammar as their reminder text
    // says: prowess (CR 702.108a) and exalted (CR 702.83a). Each instance is its own trigger.
    // Battle cry (CR 702.91a) and extort (CR 702.101a) are read the same way.
    {
      const reminders: Record<string, [string, string]> = {
        prowess: [
          'Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.',
          'Prowess',
        ],
        exalted: [
          'Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.',
          'Exalted',
        ],
        'battle cry': [
          'Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.',
          'Battle cry',
        ],
        extort: [
          'Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain life equal to the life lost this way.',
          'Extort',
        ],
      };
      const reminder = reminders[lower];
      if (reminder !== undefined) {
        const parsed = parseTriggerLine(reminder[0], card);
        if (parsed !== null) {
          triggers.push(...parsed.map((ability) => ({ ...ability, description: reminder[1] })));
          continue;
        }
      }
    }
    // Champion (CR 702.72a): sacrificed unless another one is exiled, which comes back later.
    {
      const m = lower.match(/^champion an? (\w+)$/);
      const subtype =
        m === null || m[1] === 'creature' ? null : resolveSubtype(m[1] as string, card);
      if (m !== null && (m[1] === 'creature' || subtype !== null)) {
        triggers.push(
          ...championTriggers(subtype === null ? ofType('Creature') : ofSubtype(subtype), line),
        );
        continue;
      }
    }
    // Decayed (CR 702.147a): the keyword stops blocks, and its other half is a trigger.
    if (lower === 'decayed' && card.types.includes('Creature')) {
      if (!keywords.includes('decayed')) keywords.push('decayed');
      triggers.push(DECAYED_TRIGGER);
      continue;
    }
    // Read off the text as the definition is built (`hasEveryNonbasicLandType`).
    if (isLandCard && EVERY_NONBASIC_LAND_TYPE.test(line.replace(/^~/, 'this land'))) continue;
    // Flanking (CR 702.25a): the keyword is what another flanking creature's trigger looks for.
    if (lower === 'flanking' && card.types.includes('Creature')) {
      if (!keywords.includes('flanking')) keywords.push('flanking');
      triggers.push(FLANKING_TRIGGER);
      continue;
    }
    // Squad [cost] (CR 702.157a): an optional additional cost paid any number of times, and an
    // enters trigger making a token copy of the creature for each time it was paid.
    {
      const m = lower.match(/^squad ((?:\{[^}]+\})+)$/);
      if (m !== null && optionalAdditionalCost === undefined && card.types.includes('Creature')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          optionalAdditionalCost = { mechanic: 'squad', cost: cost.cost, repeatable: true };
          triggers.push(
            triggered(onEtb(), {
              effects: [
                {
                  op: 'createTokenCopyOf',
                  ref: 'source',
                  count: { kind: 'optionalCostCount', mechanic: 'squad' },
                },
              ],
              description: 'Squad',
            }),
          );
          continue;
        }
      }
    }
    // Offspring [cost] (CR 702.175a): an optional additional cost paid once, and an enters
    // trigger making a 1/1 token copy of the creature if it was paid. Same shape as the authored
    // Tender Wildguide definition.
    {
      const m = lower.match(/^offspring ((?:\{[^}]+\})+)$/);
      if (m !== null && optionalAdditionalCost === undefined && card.types.includes('Creature')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          optionalAdditionalCost = { mechanic: 'offspring', cost: cost.cost };
          triggers.push(
            triggered(onEtb(), {
              effects: [
                {
                  op: 'createTokenCopyOf',
                  ref: 'source',
                  count: { kind: 'optionalCostCount', mechanic: 'offspring' },
                  powerOverride: 1,
                  toughnessOverride: 1,
                },
              ],
              description: 'Offspring — create a 1/1 token copy',
            }),
          );
          continue;
        }
      }
    }
    // Ravenous (CR 702.181a): enters with X +1/+1 counters, and draws a card on entry if X was 5
    // or more. Only for a creature whose mana cost announces X (Jacked Rabbit's authored shape).
    if (
      lower === 'ravenous' &&
      card.types.includes('Creature') &&
      card.manaCost?.includes('{X}') === true &&
      entersWithCounters['+1/+1'] === undefined
    ) {
      ravenous = true;
      entersWithCounters['+1/+1'] = { kind: 'xValue' };
      triggers.push(
        triggered(onEtb(), {
          condition: { kind: 'announcedXAtLeast', n: 5 },
          effects: [{ op: 'draw', count: constant(1) }],
          description: 'Ravenous — draw a card if X was 5 or greater',
        }),
      );
      continue;
    }
    // Dash [cost] (CR 702.109a): an alternative cost that marks the permanent dashed; haste and
    // the return at the next end step follow from that flag (Ragavan's authored shape).
    {
      const m = lower.match(/^dash ((?:\{[^}]+\})+)$/);
      if (m !== null && card.types.includes('Creature')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          if (alternativeCasts === undefined) alternativeCasts = [];
          alternativeCasts.push({
            kind: 'nonMana',
            manaCost: cost.cost,
            dashed: true,
            description: `Dash ${m[1]!.toUpperCase()}`,
          });
          continue;
        }
      }
    }
    // Evoke [cost] (CR 702.74a): "You may cast this card by paying [cost] rather than paying its
    // mana cost" and "When this permanent enters, if its evoke cost was paid, its controller
    // sacrifices it." The sacrifice is an intervening-if trigger of its own, so it goes on the
    // stack beside the card's other enters triggers and its controller orders them.
    {
      const m = lower.match(/^evoke ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/);
      if (
        m !== null &&
        card.types.some((type) =>
          ['Creature', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle'].includes(type),
        )
      ) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          if (alternativeCasts === undefined) alternativeCasts = [];
          alternativeCasts.push({
            kind: 'nonMana',
            manaCost: cost.cost,
            evoked: true,
            description: `Evoke ${m[1]!.toUpperCase()}`,
          });
          triggers.push(
            triggered(onEtb(), {
              condition: { kind: 'evoked' },
              effects: [{ op: 'sacrifice', target: 'source' }],
              description: 'Evoke — when this enters, if its evoke cost was paid, sacrifice it',
            }),
          );
          continue;
        }
      }
    }
    // Warp, Mayhem, Freerunning, Web-slinging and Sneak (CR 702.185, 702.187, 702.173, 702.188,
    // 702.190): one alternative cost each, whose further rules follow from its `mechanic`.
    {
      const alternative = parseKeywordAlternative(lower);
      if (alternative !== null && !card.types.includes('Land')) {
        (alternativeCasts ??= []).push(alternative);
        continue;
      }
      // Mayhem without a cost is on lands: "you may play this card from your graveyard if you
      // discarded it this turn" (CR 702.187c).
      if (lower === 'mayhem' && card.types.includes('Land')) {
        mayhemPlay = true;
        continue;
      }
    }
    // Plot [cost] (CR 702.170a): the plot special action, and a free cast on a later turn.
    {
      const m = lower.match(/^plot ((?:\{[^}]+\})+)$/);
      if (m !== null && !card.types.includes('Land')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          plotCost = cost.cost;
          continue;
        }
      }
    }
    // Reconfigure [cost] (CR 702.151a): attach it to another creature you control, or unattach it,
    // each as a sorcery. While attached it isn't a creature (`Permanent.reconfigured`).
    {
      const m = lower.match(/^reconfigure ((?:\{[^}]+\})+)$/);
      if (m !== null && card.subtypes.includes('Equipment')) {
        const text = (m[1] as string).toUpperCase();
        const cost = parseManaCost(text as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          reconfigure = true;
          activatedAbilities.push(...reconfigureAbilities(cost.cost, text));
          continue;
        }
      }
    }
    // Impending N—[cost] (CR 702.176a): an alternative cost, the time counters it enters with, no
    // creature while it has one, and the counter that comes off at your end step.
    {
      const m = lower.match(/^impending (\d+)—((?:\{[^}]+\})+)$/);
      if (m !== null && card.types.includes('Creature')) {
        const text = (m[2] as string).toUpperCase();
        const cost = parseManaCost(text as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          (alternativeCasts ??= []).push({
            kind: 'nonMana',
            manaCost: cost.cost,
            impended: true,
            description: `Impending ${m[1] as string}—${text}`,
          });
          entersWithCounters['time'] = {
            kind: 'ifCondition',
            condition: { kind: 'impended' },
            of: constant(Number(m[1])),
          };
          staticEffects.push({
            affects: SELF,
            op: { layer: 4, removeCreatureType: true },
            condition: IMPENDING_HOLDS,
          });
          triggers.push(impendingEndStepTrigger());
          continue;
        }
      }
    }
    // Foretell [cost] (CR 702.143a): the foretell special action (pay {2}, exile it from your hand
    // face down during your turn) and the right to cast it on a later turn for this cost.
    {
      const m = lower.match(/^foretell ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/);
      if (m !== null && !card.types.includes('Land')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          foretellCost = cost.cost;
          continue;
        }
      }
    }
    // Suspend N—[cost] (CR 702.62a): exile it from your hand with N time counters as a special
    // action, remove one at the beginning of each of your upkeeps, and play it for free when the
    // last is removed. The upkeep and last-counter triggers are inherent to suspended cards in
    // exile (`queueSuspendUpkeepTriggers`), so the definition carries only the action's terms.
    {
      const m = lower.match(
        /^suspend (\w+)\s*[\u2014\u2013-]\s*((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/,
      );
      const n = m === null ? null : parseAmount(m[1] as string);
      if (m !== null && n !== null && n > 0 && !card.types.includes('Land')) {
        const cost = parseManaCost((m[2] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          suspend = { timeCounters: n, cost: cost.cost };
          continue;
        }
      }
    }
    // Dredge N (CR 702.52a): a draw replacement that works while the card is in its owner's
    // graveyard; `drawCards` offers it.
    {
      const m = lower.match(/^dredge (\w+)(?:\s*\(.*\))?\.?$/);
      const n = m === null ? null : parseAmount(m[1] as string);
      if (n !== null && n > 0 && dredge === undefined) {
        dredge = n;
        continue;
      }
    }
    // Madness [cost] (CR 702.35a): a discard replacement (exile it instead) and the trigger that
    // offers casting it for [cost]; `discardCard` and `madnessCast` apply both.
    {
      const m = lower.match(/^madness ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/);
      if (m !== null && madness === undefined && !card.types.includes('Land')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (
          cost.cost !== null &&
          cost.unsupportedSymbols.length === 0 &&
          cost.cost.x === undefined
        ) {
          madness = cost.cost;
          continue;
        }
      }
    }
    // Miracle [cost] (CR 702.94a): revealed as the first card drawn this turn, it may be cast for
    // [cost] as the miracle trigger resolves (`drawCards`, `miracleCast`).
    {
      const m = lower.match(/^miracle ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/);
      if (m !== null && miracle === undefined && !card.types.includes('Land')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          miracle = cost.cost;
          continue;
        }
      }
    }
    // Fabricate N (CR 702.123a): "When this permanent enters, you may put N +1/+1 counters on it.
    // If you don't, create N 1/1 colorless Servo artifact creature tokens."
    {
      const m = lower.match(/^fabricate (\w+)(?:\s*\(.*\))?\.?$/);
      const n = m === null ? null : parseAmount(m[1] as string);
      if (n !== null && n > 0) {
        triggers.push(
          triggered(onEtb(), {
            effects: [{ op: 'fabricate', count: n }],
            description: `Fabricate ${n}`,
          }),
        );
        continue;
      }
    }
    // Evolve (CR 702.100a): "Whenever a creature you control enters, if that creature's power is
    // greater than this creature's power and/or that creature's toughness is greater than this
    // creature's toughness, put a +1/+1 counter on this creature." This creature entering never
    // compares greater than itself, so "another" reads the same.
    if (lower === 'evolve' && card.types.includes('Creature')) {
      const parsed = parseTriggerLine(
        'Whenever another creature you control enters, put a +1/+1 counter on this creature.',
        card,
      );
      const ability = parsed?.length === 1 ? parsed[0] : undefined;
      if (
        ability !== undefined &&
        ability.kind === 'triggered' &&
        ability.trigger !== undefined &&
        ability.trigger.condition === undefined
      ) {
        triggers.push({
          ...ability,
          trigger: { ...ability.trigger, condition: { kind: 'evolves' } },
          description: 'Evolve',
        });
        continue;
      }
    }
    // Vanishing N (CR 702.63a): enters with N time counters; "At the beginning of your upkeep, if
    // this permanent has a time counter on it, remove a time counter from it"; and "When the last
    // time counter is removed from this permanent, sacrifice it" (`queueVanishingSacrifice`).
    {
      const m = lower.match(/^vanishing (\w+)(?:\s*\(.*\))?\.?$/);
      const n = m === null ? null : parseAmount(m[1] as string);
      const previous = entersWithCounters['time'];
      if (
        n !== null &&
        n > 0 &&
        (previous === undefined || typeof previous === 'number') &&
        card.types.some((type) =>
          ['Creature', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle', 'Land'].includes(type),
        )
      ) {
        entersWithCounters['time'] = (previous ?? 0) + n;
        vanishing += 1;
        triggers.push(vanishingUpkeepTrigger(n));
        continue;
      }
    }
    // Firebending, echo and cumulative upkeep with a cost that isn't mana (CR 702.189a, 702.30a,
    // 702.24a).
    {
      const ability =
        (card.types.includes('Creature')
          ? (parseFirebending(line, card) ?? parseAfflict(lower))
          : null) ??
        parseEcho(line) ??
        parseCumulativeUpkeep(line);
      if (ability !== null) {
        triggers.push(ability);
        continue;
      }
    }
    // Mobilize N (CR 702.181a): "Whenever this creature attacks, create N tapped and attacking
    // 1/1 red Warrior creature tokens. Sacrifice them at the beginning of the next end step."
    // Each token's controller chooses what it attacks as it enters (CR 508.4).
    {
      const mobilize = card.types.includes('Creature') ? parseMobilize(line, card) : null;
      if (mobilize !== null) {
        triggers.push(mobilize);
        continue;
      }
    }
    // Ninjutsu [cost] (CR 702.49a): "[Cost], Reveal this card from your hand, Return an unblocked
    // attacking creature you control to its owner's hand: Put this card onto the battlefield from
    // your hand tapped and attacking." The return is a cost, so the ability resolves even if
    // nothing else is left in combat; the card enters attacking what the returned creature
    // attacked (CR 702.49c). Commander ninjutsu (from the command zone) stays unparsed.
    {
      const m = lower.match(/^ninjutsu ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/);
      if (m !== null && card.types.includes('Creature')) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          activatedAbilities.push({
            costs: [{ kind: 'mana', cost: cost.cost }, { kind: 'returnUnblockedAttacker' }],
            timing: 'any',
            zone: 'hand',
            ability: {
              kind: 'activated',
              targets: [],
              effects: [{ op: 'ninjutsu' }],
              description: `Ninjutsu ${m[1]!.toUpperCase()}`,
            },
          });
          continue;
        }
      }
    }
    // Modular N (CR 702.43a): "This permanent enters with N +1/+1 counters on it" and "When this
    // permanent is put into a graveyard from the battlefield, you may put a +1/+1 counter on
    // target artifact creature for each +1/+1 counter on this permanent."
    {
      const modular = lower.match(/^modular (\w+)$/);
      const n = modular === null ? null : parseAmount(modular[1] as string);
      const previous = entersWithCounters['+1/+1'];
      if (n !== null && n > 0 && (previous === undefined || typeof previous === 'number')) {
        const parsed = parseTriggerLine(
          'When this creature dies, you may put its +1/+1 counters on target artifact creature.',
          card,
        );
        if (parsed !== null) {
          entersWithCounters['+1/+1'] = (previous ?? 0) + n;
          triggers.push(...parsed.map((ability) => ({ ...ability, description: `Modular ${n}` })));
          continue;
        }
      }
    }
    // Devoid (CR 702.114a): a characteristic-defining ability making the card colorless in every
    // zone. Oracle data already lists such a card with no colors, which is where the engine reads
    // color from; a card whose data disagrees is not read.
    if (lower === 'devoid' && card.colors.length === 0) continue;
    // Toxic N (CR 702.164): combat damage to a player also gives that many poison counters.
    // Instances add up to the total toxic value (CR 702.164b).
    {
      const m = lower.match(/^toxic (\w+)$/);
      const n = m === null ? null : parseAmount(m[1] as string);
      if (n !== null && n > 0) {
        toxic += n;
        continue;
      }
    }
    // Devour N (CR 702.82a): an as-enters replacement. Two instances would each apply.
    {
      const m = lower.match(/^devour (\d+)$/);
      if (m !== null && devour === undefined) {
        devour = Number(m[1]);
        continue;
      }
    }
    // Thief of Blood.
    if (
      /^as this creature enters, remove all counters from all permanents\. (?:~|this creature) enters with a \+1\/\+1 counter on it for each counter removed this way$/.test(
        lower,
      )
    ) {
      entersTakingCounters = true;
      continue;
    }
    // "~ doesn't untap during your untap step" (Grim Monolith, CR 502.3).
    if (
      /^(?:~|this (?:artifact|creature|land|permanent)) doesn't untap during your untap step$/.test(
        lower,
      )
    ) {
      doesntUntapDuringUntapStep = true;
      continue;
    }
    // Myriad (CR 702.116a), alone or in a keyword list ("Trample, myriad", "Myriad, myriad"):
    // each instance is its own attack trigger copying this creature once per other opponent.
    {
      const parts = lower
        .replace(/\s*\(.*\)$/, '')
        .split(/,\s*/)
        .map((part) => part.trim());
      const instances = parts.filter((part) => part === 'myriad').length;
      const rest = parts.filter((part) => part !== 'myriad');
      const others = rest.length === 0 ? null : parseKeywordLine(rest.join(', '));
      if (
        instances > 0 &&
        card.types.includes('Creature') &&
        (rest.length === 0 || (others !== null && others.ward === undefined))
      ) {
        if (others !== null) {
          keywords.push(...others.keywords);
          if (others.protectionFrom !== undefined)
            protectionFrom = [...(protectionFrom ?? []), ...others.protectionFrom];
        }
        for (let i = 0; i < instances; i++) triggers.push(myriadAbility());
        continue;
      }
    }
    // "Ward—Pay N life." (CR 702.21a): ward whose cost is a life payment.
    {
      const m = lower.match(/^ward[\u2014\u2013-]\s*pay (\w+) life$/);
      const n = m === null ? null : parseAmount(m[1] as string);
      if (n !== null && n > 0 && ward === undefined && wardLife === undefined) {
        wardLife = n;
        continue;
      }
    }
    // "Ward—Sacrifice a creature" (Vein Ripper), "Ward—Discard a card" (Scavenger Regent).
    {
      const waterbend = lower.match(/^ward[\u2014\u2013-]\s*waterbend ((?:\{[^}]+\})+)$/);
      const cost =
        waterbend === null ? null : parseManaCost(waterbend[1]!.toUpperCase() as never).cost;
      if (cost !== null && ward === undefined && wardOther === undefined) {
        wardOther = { kind: 'mana', cost, aid: 'waterbend' };
        continue;
      }
      const m = lower.match(
        /^ward[\u2014\u2013-]\s*(?:sacrifice (an? (.+?)(?: with mana value (\d+) or greater)?)|(discard a card))$/,
      );
      if (m !== null && ward === undefined && wardLife === undefined && wardOther === undefined) {
        const kind = m[2] === undefined ? null : parseCardFilterPhrase(m[2], card);
        // "Ward—Sacrifice a permanent with mana value 1 or greater" (Ulamog's Dreadsire).
        const filter: Selector | null =
          kind === null || m[3] === undefined
            ? kind
            : allOf(kind, { kind: 'manaValueAtLeast', n: Number(m[3]) });
        if (m[4] !== undefined) wardOther = { kind: 'discard' };
        else if (filter !== null) wardOther = { kind: 'sacrifice', filter, noun: m[1] as string };
        if (wardOther !== undefined) continue;
      }
      // "Ward—Collect evidence 4" (Axebane Ferox).
      const evidence = lower.match(/^ward[\u2014\u2013-]\s*collect evidence (\d+)$/);
      if (evidence !== null && ward === undefined && wardLife === undefined) {
        wardOther ??= { kind: 'evidence', amount: Number(evidence[1]) };
        continue;
      }
    }
    // 1. A pure keyword list ("Flying, vigilance", "Flying, ward {3}").
    {
      const parsed = parseKeywordLine(lower.replace(/;/g, ','));
      if (parsed !== null) {
        keywords.push(...parsed.keywords);
        if (parsed.ward !== undefined) ward = parsed.ward;
        if (parsed.protectionFrom !== undefined) {
          protectionFrom = [...(protectionFrom ?? []), ...parsed.protectionFrom];
        }
        continue;
      }
    }
    // 2. A mana ability. "{T}: Add {G}{W}" is TWO units (two mana); "{T}: Add {G} or {W}" is
    //    ONE unit with two symbol choices (one mana, player picks) â€” the distinction the
    //    payment solver's per-unit backtracking already understands.
    {
      const mana = parseManaAbilityLines(lower, card);
      const effectMana = parseEffectManaAbility(line, lower, card, parseManaSpendClause);
      if (mana !== null || effectMana !== null) {
        manaAbilities.push(...(mana ?? []));
        if (effectMana !== null) activatedAbilities.push(effectMana);
        continue;
      }
      // Only judge production once the COST half really is a cost. Otherwise a line that
      // merely quotes an ability (`Lands you control have "{T}: Add â€¦"`) splits at the wrong
      // colon and gets rejected here before the static-ability parse ever sees it.
      const split = splitActivation(lower);
      if (
        split !== null &&
        parseActivationCosts(split.costText, card) !== null &&
        UNSUPPORTED_MANA_RE.test(split.effectText)
      ) {
        reasons.push(`unsupported mana production: "${line}"`);
        continue;
      }
    }
    // 2b. "You may have this creature enter as a copy of …" (CR 707.2): an as-enters copy
    //     replacement, applied in `moveObject` before enters triggers are queued.
    if (entersAsCopy === undefined) {
      const copy = parseEntersAsCopy(lower, card, {
        activated: (text) => parseActivatedLine(text, card),
        mana: (text) => parseManaAbilityLines(text.toLowerCase(), card),
      });
      if (copy !== null) {
        entersAsCopy = copy;
        continue;
      }
    }
    // 3. Enters tapped.
    if (/^(?:~|this land) enters (?:the battlefield )?tapped$/.test(lower)) {
      entersTapped = true;
      continue;
    }
    // "~ enters tapped with two charge counters on it" (Vivid lands): both replacements at once.
    {
      const m = lower.match(
        /^(?:~|this land) enters (?:the battlefield )?tapped with (\w+) ([a-z]+) counters? on it$/,
      );
      const n = m === null ? null : parseAmount(m[1] as string);
      if (m !== null && n !== null && n > 0 && entersWithCounters[m[2] as string] === undefined) {
        entersTapped = true;
        entersWithCounters[m[2] as string] = n;
        continue;
      }
    }
    // 3a. Enters tapped UNLESS a condition holds â€” a replacement effect (CR 614.1c), resolved
    //     in `moveObject` before the permanent exists. See `entersTappedUnless`.
    {
      const m = lower.match(ENTERS_TAPPED_UNLESS_RE);
      if (m) {
        const condition = parseEntersUnlessClause(m[1] as string, card);
        if (condition !== null) {
          entersTappedUnless = condition;
          continue;
        }
      }
      // The shockland template. "You may pay 2 life" is a choice, not a state predicate, so it
      // is a `mayPayLife` condition the engine asks the controller about as the land enters.
      const pay = lower.match(ENTERS_PAY_LIFE_RE);
      if (pay) {
        entersTappedUnless = { kind: 'mayPayLife', n: Number(pay[1]) };
        continue;
      }
      const reveal = parseEntersRevealChoice(lower, card);
      if (reveal !== null) {
        entersTappedUnless = reveal;
        continue;
      }
    }
    // Static replacement effects that add counters to other permanents as they enter.
    {
      const fixedAdditional = lower.match(
        /^each (.+) enters with an additional ([+-][0-9]+[/][+-][0-9]+|loyalty) counter on (?:it|them)$/,
      );
      if (fixedAdditional !== null) {
        const affects = parseSubject(fixedAdditional[1] as string, card);
        if (affects !== null) {
          additionalCountersOnEntry.push({
            affects,
            counter: fixedAdditional[2] as string,
            count: constant(1),
          });
          continue;
        }
      }
      // Master Chef: the first ability works as the commander enters, the second once it has.
      const chef = lower.match(
        /^commander creatures you own have "(?:~|this creature) enters with an additional (\+1\/\+1) counter on it" and "other creatures you control enter with an additional \1 counter on them\."$/,
      );
      if (chef !== null) {
        const affects = allOf(IS_COMMANDER, ofType('Creature'), { kind: 'owner', who: 'you' });
        const counter = chef[1] as string;
        additionalCountersOnEntry.push({ affects, counter, count: constant(1) });
        staticEffects.push({
          affects,
          op: {
            layer: 6,
            addRuleStatic: {
              kind: 'additionalCountersOnEntry',
              affects: allOf(OTHER, YOURS, ofType('Creature')),
              counter,
              count: constant(1),
            },
          },
        });
        continue;
      }
      const arwen = lower.match(
        /^each (.+) enters with a number of additional ([+-][0-9]+[/][+-][0-9]+) counters? on (?:it|them) equal to (.+?)(?: and as (.+))?$/,
      );
      if (arwen !== null) {
        const affects = parseSubject(arwen[1] as string, card);
        const count = parseDynamicCountValue(arwen[3] as string, card);
        // "… and as a Mutant in addition to its other types" (Master Biomancer).
        const becomes =
          arwen[4] === undefined ? [] : parseCharacteristicPredicates(`becomes ${arwen[4]}`);
        if (affects !== null && count !== null && becomes !== null) {
          additionalCountersOnEntry.push({ affects, counter: arwen[2] as string, count });
          if (becomes.length > 0) othersEnterAs.push({ affects, becomes });
          continue;
        }
      }
      // "As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition
      // to its other types" (Displaced Dinosaurs).
      const enterAs = lower.match(
        /^as an? (.+) enters, it (becomes .+ in addition to its other types)$/,
      );
      if (enterAs !== null) {
        const affects = parseSubject(
          (enterAs[1] as string).replace(/\bpermanent\b/, 'permanents'),
          card,
        );
        const becomes = parseCharacteristicPredicates(enterAs[2] as string);
        if (affects !== null && becomes !== null) {
          othersEnterAs.push({ affects, becomes });
          continue;
        }
      }
      // "… enter with an additional +1/+1 counter on them for each creature that died under your
      // control this turn" (Gorma, the Gullet).
      const gorma = lower.match(
        /^((?:nontoken |other )?creatures you control) enter with an additional ([+-][0-9]+[/][+-][0-9]+) counter on them(?: for each (.+))?$/,
      );
      if (gorma !== null) {
        const affects = parseSubject(gorma[1] as string, card);
        const count = gorma[3] === undefined ? constant(1) : parseForEachCount(gorma[3], card);
        if (affects !== null && count !== null) {
          additionalCountersOnEntry.push({ affects, counter: gorma[2] as string, count });
          continue;
        }
      }
      // Coin of Mastery.
      const mastery = lower.match(
        /^each (creature you control) enters with an additional (\+1\/\+1) counter on it for each mana from an artifact source spent to cast it$/,
      );
      if (mastery !== null) {
        const affects = parseSubject(mastery[1] as string, card);
        if (affects !== null) {
          additionalCountersOnEntry.push({
            affects,
            counter: mastery[2] as string,
            count: { kind: 'artifactManaSpent' },
          });
          continue;
        }
      }
      const gev = lower.match(
        /^other (.+) enter with an additional ([+-][0-9]+[/][+-][0-9]+) counter on them for each opponent who lost life this turn$/,
      );
      if (gev !== null) {
        const affects = parseSubject('other ' + (gev[1] as string), card);
        if (affects !== null) {
          additionalCountersOnEntry.push({
            affects,
            counter: gev[2] as string,
            count: { kind: 'opponentsLostLifeThisTurn' },
          });
          continue;
        }
      }
    }
    // 3a-bis. "As this artifact enters, choose a creature type." (Cavern of Souls, Herald's Horn,
    //     Patchwork Banner) - an as-enters CHOICE (CR 614.1c), not a trigger, so the type is
    //     recorded before anything can read it back. The domain is computed at entry rather than
    //     printed here; see `creatureTypeChoicesFor`.
    if (
      /^as (?:~|this (?:artifact|creature|enchantment|land|permanent)) enters, choose a creature type$/.test(
        lower,
      )
    ) {
      chosenCreatureType = true;
      continue;
    }
    // "This creature is the chosen type in addition to its other types." (Metallic Mimic,
    //     Adaptive Automaton): a layer-4 addition of the type chosen as it entered.
    if (chosenCreatureType && lower === '~ is the chosen type in addition to its other types') {
      staticEffects.push({ affects: SELF, op: { layer: 4, addChosenSubtype: true } });
      continue;
    }
    // "Human creatures you control have protection from creatures of the chosen type" (Riders of
    // Gavony): the type is read off the permanent where the layers gather its effects.
    const guarded = chosenCreatureType
      ? lower.match(/^(.+?) have protection from creatures of the chosen type$/)
      : null;
    if (guarded !== null) {
      const affects = parseSubject(guarded[1] as string, card);
      if (affects !== null) {
        staticEffects.push({
          affects,
          op: { layer: 6, addProtectionFromChosenCreatureType: true },
        });
        continue;
      }
    }
    {
      const everywhere = parseTypesInEveryZone(lower, chosenCreatureType);
      if (everywhere !== null) {
        staticEffects.push(everywhere.battlefield);
        ruleStatics.push(...everywhere.elsewhere);
        continue;
      }
    }
    // 3b. "~ enters with three +1/+1 counters on it" â€” a replacement effect (CR 614.1c),
    //     applied in `makePermanent`, never a trigger. See `CardDefinition.entersWithCounters`.
    {
      const m = lower.match(
        // A NAMED counter ("four ice counters") is as valid here as a P/T one: `entersWithCounters`
        // is keyed by counter name, and `makePermanent` applies whatever it finds.
        /^~ enters (?:the battlefield )?with (\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on it$/,
      );
      if (m) {
        const count = parseCountPhrase(m[1] as string);
        if (count !== null) {
          const counter = m[2] as string;
          const previous = entersWithCounters[counter];
          if (previous === undefined) {
            entersWithCounters[counter] = count.kind === 'const' ? count.n : count;
          } else if (typeof previous === 'number' && count.kind === 'const') {
            entersWithCounters[counter] = previous + count.n;
          } else {
            reasons.push('multiple dynamic entry-counter replacements for ' + counter);
          }
          continue;
        }
      }
      // "~ escapes with two +1/+1 counters on it" (Woe Strider, CR 702.138c): only when the spell
      // that became it was cast for its escape cost.
      const escapes = lower.match(/^~ escapes with (\w+) ([+-]\d+\/[+-]\d+) counters? on it$/);
      if (escapes !== null && entersWithCounters[escapes[2] as string] === undefined) {
        const count = parseCountPhrase(escapes[1] as string);
        if (count !== null) {
          entersWithCounters[escapes[2] as string] = {
            kind: 'ifCondition',
            condition: { kind: 'escaped' },
            of: count,
          };
          continue;
        }
      }
      // "~ enters with a number of stun counters on it equal to three minus X. If X is 2 or less,
      // it enters tapped." (Slumbering Trudge), X announced as it was cast.
      const minusX = lower.match(
        /^~ enters with a number of ([a-z]+) counters on it equal to (\w+) minus x\. if x is (\d+) or less, it enters tapped$/,
      );
      if (minusX !== null && entersTappedUnless === undefined && !entersTapped) {
        const from = parseAmount(minusX[2] as string);
        if (from !== null && entersWithCounters[minusX[1] as string] === undefined) {
          entersWithCounters[minusX[1] as string] = { kind: 'minusX', n: from };
          entersTappedUnless = { kind: 'announcedXAtLeast', n: Number(minusX[3]) + 1 };
          continue;
        }
      }
      // "As this artifact enters, choose a creature type. ~ enters with a fellowship counter on it
      // for each creature you control of the chosen type." (Banner of Kinship).
      const chosenKinship = lower.match(
        /^as (?:~|this [a-z]+) enters, choose a creature type\. ~ enters with an? ([a-z]+) counter on it for each creature you control of the chosen type$/,
      );
      if (chosenKinship !== null) {
        chosenCreatureType = true;
        entersWithCountersAfterChoice = {
          [chosenKinship[1] as string]: {
            kind: 'countPermanents',
            selector: allOf(ofType('Creature'), CHOSEN_SUBTYPE),
            scope: 'you',
          },
        };
        continue;
      }
      // "As this creature enters, roll X d6. It enters with a number of +1/+1 counters on it equal
      // to the total of those results." (Neverwinter Hydra).
      const rolled = lower.match(
        /^as (?:~|this [a-z]+) enters, roll x d(\d+)\. (?:~|it) enters with a number of (\S+) counters on it equal to the total of those results$/,
      );
      if (rolled !== null) {
        entersWithDiceTotal = {
          counter: rolled[2] as string,
          dice: { kind: 'xValue' },
          sides: Number(rolled[1]),
        };
        continue;
      }
      // "~ enters with a +1/+1 counter on it for each creature that died this turn" (Sautekh
      // Immortal): the same replacement, counted as it enters.
      const forEach = lower.match(
        /^~ enters (?:the battlefield )?with (\w+) ([+-][0-9]+[/][+-][0-9]+) counters? on it for each (.+)$/,
      );
      if (forEach !== null && entersWithCounters[forEach[2] as string] === undefined) {
        const per = parseCountPhrase(forEach[1] as string);
        // "creature that died this turn" is the state-level tally of creatures put into a
        // graveyard from the battlefield this turn (CR 700.4), whoever controlled them.
        const count: Value | null =
          forEach[3] === 'creature that died this turn'
            ? { kind: 'creaturesDiedThisTurn' }
            : forEach[3] === 'creature that convoked it'
              ? { kind: 'creaturesThatConvoked' }
              : parseDynamicCountValue('the number of ' + (forEach[3] as string), card);
        if (per !== null && per.kind === 'const' && count !== null) {
          entersWithCounters[forEach[2] as string] =
            per.n === 1 ? count : { kind: 'times', of: count, n: per.n };
          continue;
        }
      }
      // "~ enters with a +1/+1 counter on it if you control …" (Ascendant Packleader, revolt on
      // Narnam Renegade): the condition is read as it enters.
      const onlyIf = lower.match(
        /^~ enters with (\w+) ([+-]\d+\/[+-]\d+|[a-z]+) counters? on it if (.+)$/,
      );
      if (onlyIf !== null && entersWithCounters[onlyIf[2] as string] === undefined) {
        const count = parseCountPhrase(onlyIf[1] as string);
        const condition = parseConditionClause(onlyIf[3] as string, card);
        if (count !== null && condition !== null) {
          entersWithCounters[onlyIf[2] as string] = { kind: 'ifCondition', condition, of: count };
          continue;
        }
      }
      // "~ enters with your choice of a trample counter or a menace counter on it".
      const either = lower.match(
        /^~ enters with your choice of an? (.+) counter or an? (.+) counter on it$/,
      );
      if (either !== null && entersWithCounterOfChoice === undefined) {
        const kinds = [either[1] as string, either[2] as string];
        if (kinds.every((kind) => Object.hasOwn(KEYWORD_COUNTERS, kind))) {
          entersWithCounterOfChoice = kinds;
          continue;
        }
      }
      // "If this land would enter, sacrifice two untapped lands instead. If you do, put this land
      // onto the battlefield. If you don't, put it into its owner's graveyard." (Lotus Vale).
      const pays = lower.match(
        /^if (?:~|this land) would enter, sacrifice (\w+) (.+) instead\. if you do, put (?:~|this land) onto the battlefield\. if you don't, put it into its owner's graveyard$/,
      );
      if (pays !== null && entersUnlessDiscard === undefined) {
        const count = parseAmount(pays[1] as string);
        const filter = parseSubject(`${(pays[2] as string).replace(/s$/, '')}s`, card);
        if (count !== null && count > 0 && filter !== null) {
          entersUnlessDiscard = { filter, sacrifice: count };
          continue;
        }
      }
      const dynamic =
        lower.match(
          /^~ enters (?:the battlefield )?with x ([+-][0-9]+[/][+-][0-9]+|[a-z]+) counters? on it, where x is (the greatest .+)$/,
        ) ??
        lower.match(
          /^~ enters (?:the battlefield )?with (?:a number of )?([+-][0-9]+[/][+-][0-9]+|[a-z]+) counters? on it equal to (.+)$/,
        );
      if (dynamic !== null) {
        const count = parseDynamicCountValue(dynamic[2] as string, card);
        if (count !== null) {
          entersWithCounters[dynamic[1] as string] = count;
          continue;
        }
      }
    }
    if (lower === NO_MAXIMUM_HAND_SIZE) {
      ruleStatics.push({ kind: 'noMaximumHandSize' });
      continue;
    }
    if (
      lower ===
      'as you cascade, you may put a land card from among the exiled cards onto the battlefield tapped'
    ) {
      ruleStatics.push({ kind: 'cascadePutsLand' });
      continue;
    }
    // Platinum Angel / Abyssal Persecutor (CR 104.3a): each clause is its own restriction.
    {
      const m = lower.match(
        /^you can't (win|lose) the game and your opponents can't (win|lose) the game$/,
      );
      if (m !== null && m[1] !== m[2]) {
        ruleStatics.push(
          { kind: 'gameOutcomeRestriction', who: 'you', cant: m[1] as 'win' | 'lose' },
          { kind: 'gameOutcomeRestriction', who: 'opponents', cant: m[2] as 'win' | 'lose' },
        );
        continue;
      }
    } // 4. A triggered ability.
    {
      const threshold = parseCounterThreshold(line.toLowerCase());
      if (threshold !== null) {
        counterThresholdTriggers.push(threshold);
        continue;
      }
    }
    {
      let triggerText = line;
      let triggerEnd = lineIndex;
      const lowerLine = line.toLowerCase();
      const modalHeader = [
        'choose up to one',
        'choose one',
        'choose one or more',
        'choose one or both',
        'choose any number',
        'choose two',
        'choose three',
      ].some((header) => lowerLine.includes(header));
      if (
        modalHeader &&
        (rawLines[lineIndex + 1] as string | undefined)
          ?.trimStart()
          .startsWith(String.fromCharCode(8226)) === true
      ) {
        const blockLines = [line];
        let next = lineIndex + 1;
        while (
          next < rawLines.length &&
          (rawLines[next] as string).trimStart().startsWith(String.fromCharCode(8226))
        ) {
          blockLines.push((rawLines[next] as string).trim());
          triggerEnd = next;
          next += 1;
        }
        if (triggerEnd > lineIndex) triggerText = blockLines.join(String.fromCharCode(10));
      }
      const parsed = parseTriggerLine(triggerText, card);
      if (parsed !== null) {
        triggers.push(...parsed);
        lineIndex = triggerEnd;
        continue;
      }
    }
    // 4b. A continuous static ability / CDA (ADR 0005). These specific patterns will move to
    //     the authored-override registry; here they prove the layer engine end-to-end.
    // "~ can't block." — the printed characteristic `combat.ts` checks on the permanent.
    if (lower === "~ can't block") {
      cantBlock = true;
      continue;
    }
    // "~ can block only creatures with flying" (Brazen Borrower).
    if (/^(?:~|this creature) can block only creatures with flying$/.test(lower)) {
      ruleStatics.push({
        kind: 'canBlockOnly',
        blockers: SELF,
        attackers: allOf(ofType('Creature'), { kind: 'hasKeyword', keyword: 'flying' }),
      });
      continue;
    }
    // "You may exert ~ as it attacks. When you do, …" (Glorybringer): an optional attack cost and
    // its linked trigger (CR 508.1g, 607.2h).
    {
      const m = line.match(
        /^(if (?:~|this creature) hasn't been exerted this turn, )?you may exert (?:~|this creature|it) as it attacks(?:\. when you do, (.+?))?\.?$/is,
      );
      if (m !== null) {
        const body = m[2];
        const parsed =
          body === undefined ? [] : parseTriggerLine(`Whenever ~ attacks, ${body}`, card);
        if (parsed !== null) {
          ruleStatics.push({
            kind: 'mayExertAsItAttacks',
            ...(m[1] === undefined ? {} : { firstEachTurn: true as const }),
          });
          for (const ability of parsed)
            triggers.push({
              ...ability,
              trigger: { when: 'exertedAsItAttacks', subject: { kind: 'self' } },
              description: `When you exert ~, ${body as string}`,
            });
          continue;
        }
      }
    }
    if (lower === 'enlist' && card.types.includes('Creature')) {
      ruleStatics.push({ kind: 'enlist' });
      continue;
    }
    // God-Eternal Kefnet: the reveal and the ability linked to it (CR 607.2).
    if (
      lower ===
      'you may reveal the first card you draw each turn as you draw it. whenever you reveal an instant or sorcery card this way, copy that card and you may cast the copy. that copy costs {2} less to cast'
    ) {
      ruleStatics.push({ kind: 'copyFirstDrawEachTurn' });
      continue;
    }
    // Backup N (CR 702.165): what is printed below it is gathered once every line is read.
    {
      const m = lower.match(/^backup (\d)$/);
      if (m !== null && card.types.includes('Creature') && backup === undefined) {
        backup = { n: Number(m[1]), at: abilityCounts() };
        continue;
      }
    }
    // "~ can't attack during extra turns" (Medomai the Ageless).
    if (lower === "~ can't attack during extra turns") {
      ruleStatics.push({
        kind: 'cantAttackOrBlockUnless',
        attack: true,
        block: false,
        unless: { kind: 'not', of: { kind: 'extraTurn' } },
      });
      continue;
    }
    // "~ can't attack or block unless you control seven or more lands" (Topiary Stomper). A
    // condition about the defending player ("unless defending player controls an Island") is a
    // different rule (it depends on whom it attacks), so it stays unparsed.
    // "You can't cast ~ during your first, second, or third turns of the game" (Serra Avenger).
    if (lower === "you can't cast ~ during your first, second, or third turns of the game") {
      castRestriction = { kind: 'not', of: { kind: 'yourEarlyTurn', n: 3 } };
      continue;
    }
    {
      const m = lower.match(/^~ can't (attack or block|attack|block) unless (.+)$/);
      if (m !== null && !/defending player/.test(m[2] as string)) {
        // Here "other" is other than this permanent, so "at least three other creatures" (Oketra)
        // reads as "three or more other creatures".
        const clause = (m[2] as string).replace(/\bat least (\w+) other /, '$1 or more other ');
        const itsPower = clause.match(/^its power is (\d+) or greater$/);
        const unless: Condition | null =
          itsPower !== null
            ? {
                kind: 'compareValues',
                left: { kind: 'powerOfSource' },
                cmp: '>=',
                right: constant(Number(itsPower[1])),
              }
            : parseConditionClause(clause, card);
        if (unless !== null) {
          ruleStatics.push({
            kind: 'cantAttackOrBlockUnless',
            attack: m[1] !== 'block',
            block: m[1] !== 'attack',
            unless,
          });
          continue;
        }
      }
    }
    {
      const block = parseHostStaticLine(lower) ?? parseBlockRestrictionLine(lower, card);
      if (block !== null) {
        staticEffects.push(...block.statics);
        ruleStatics.push(...block.rules);
        continue;
      }
    }
    {
      const stat = parseStaticLine(lower, card);
      if (stat !== null) {
        staticEffects.push(...stat);
        continue;
      }
    }
    {
      const stat = parseGraveyardStaticLine(lower, card);
      if (stat !== null) {
        graveyardStatics.push(...stat);
        continue;
      }
    }
    // "As long as <condition>, <static>" (CR 611.3a, 604.2): the static applies only while the
    // condition holds, re-checked every time continuous effects are gathered.
    {
      const stat = parseConditionalStaticLine(lower, card);
      if (stat !== null) {
        staticEffects.push(...stat);
        continue;
      }
    }
    // "Enchanted creature gets +2/+2, has vigilance, and can't attack you or planeswalkers you
    // control" (the Vows): the anthem half as its own static, and an attack restriction on the
    // creature this Aura is attached to, about attacks on the Aura's controller (CR 508.1c).
    {
      const vow = lower.match(
        /^enchanted creature (gets [+-]\d+\/[+-]\d+)(?:, (has [a-z ]+),)? and can't attack you or planeswalkers you control$/,
      );
      if (vow !== null && card.subtypes.includes('Aura')) {
        const rest = vow[2] === undefined ? vow[1] : `${vow[1]} and ${vow[2]}`;
        const stat = parseStaticLine(`enchanted creature ${rest}`, card);
        if (stat !== null) {
          staticEffects.push(...stat);
          ruleStatics.push({
            kind: 'attackRestriction',
            filter: { kind: 'attachedToSource' },
            includePlaneswalkers: true,
          });
          continue;
        }
      }
    }
    // "Enchanted creature gets +0/+2 and assigns combat damage equal to its toughness rather than
    // its power" (Gauntlets of Light): a pump, then a rule about the same creature.
    {
      const both = lower.match(
        /^((?:enchanted|equipped) creature) (gets [+-]\d+\/[+-]\d+) and (.+)$/,
      );
      const stat = both === null ? null : parseStaticLine(`${both[1]} ${both[2]}`, card);
      const rule =
        both === null || stat === null ? null : parseRuleStaticLine(`${both[1]} ${both[3]}`, card);
      if (stat !== null && rule !== null) {
        staticEffects.push(...stat);
        ruleStatics.push(...rule);
        continue;
      }
    }
    // 4b1. Rule-modifying statics (ADR 0010, Inc 13) â€” cost reduction, "can't be countered",
    //      "opponents can't cast spells", casting from a non-hand zone. Tried after the
    //      permanent-shaped statics above: none of these patterns overlap, but the ordering
    //      keeps the "which category owns this line" story linear.
    if (
      lower ===
      'if a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield instead of putting it into your graveyard'
    ) {
      opponentDiscardToBattlefield = true;
      continue;
    }
    {
      const rule = parseRuleStaticLine(lower, card);
      if (rule !== null) {
        ruleStatics.push(...rule);
        continue;
      }
    }
    // Outlast is a sorcery-speed tap ability whose effect is always one +1/+1 counter on self.
    {
      const m = lower.match(/^outlast ((?:\{[^}]+\})+)$/);
      if (m !== null) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          activatedAbilities.push({
            costs: [{ kind: 'mana', cost: cost.cost }, { kind: 'tap' }],
            timing: 'sorcery',
            ability: {
              kind: 'activated',
              targets: [],
              effects: [
                { op: 'putCountersEach', selector: SELF, counter: '+1/+1', count: constant(1) },
              ],
              description: line,
            },
          });
          continue;
        }
      }
    }
    // Equip commander is Equip with a commander-only target restriction.
    {
      const m = lower.match(/^equip commander ((?:\{[^}]+\})+)$/);
      if (m !== null) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          activatedAbilities.push({
            costs: [{ kind: 'mana', cost: cost.cost }],
            timing: 'sorcery',
            ability: {
              kind: 'activated',
              targets: [{ kind: 'creature', controller: 'you', filter: IS_COMMANDER }],
              effects: [{ op: 'attachSelfTo', target: 0 }],
              description: line,
            },
          });
          continue;
        }
      }
    } // 4b2. Equip (CR 702.6) â€” "Equip {2}" is a sorcery-speed activated ability that attaches
    //      the Equipment to target creature you control. Printed as a keyword with a cost, so
    //      it never reaches the generic activated-ability parse.
    {
      // "Equip {3}. This ability costs {1} less to activate for each other Equipment you
      // control." (Plate Armor): the discount belongs to this equip ability alone.
      const m = lower.match(
        /^equip ((?:\{[^}]+\})+)(?:\. this ability costs \{(\d+)\} less to activate for each ([^.]+?)\.?)?$/,
      );
      const equipDiscountCount =
        m?.[3] === undefined
          ? undefined
          : (() => {
              const selector = parseSubject(m[3] as string, card);
              return selector !== null
                ? ({ kind: 'countPermanents', selector, scope: 'you' } as Value)
                : parseForEachCount(m[3] as string, card);
            })();
      if (m && equipDiscountCount !== null) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null) {
          const per = Number(m[2] ?? 1);
          activatedAbilities.push({
            ...(equipDiscountCount === undefined
              ? {}
              : {
                  costReduction:
                    per === 1
                      ? equipDiscountCount
                      : ({ kind: 'times', of: equipDiscountCount, n: per } as Value),
                }),
            costs: [{ kind: 'mana', cost: cost.cost }],
            timing: 'sorcery',
            ability: {
              kind: 'activated',
              targets: [{ kind: 'creature', controller: 'you' }],
              effects: [{ op: 'attachSelfTo', target: 0 }],
              description: line,
            },
          });
          continue;
        }
      }
    }
    // 4b3. Keyword costs & Aura clauses (Convoke, Improvise, Crew, Cycling, Kicker, Unearth, Enchant)
    if (/^convoke(?:\s*\(.*\))?\.?$/i.test(lower)) {
      keywords.push('convoke' as KeywordAbility);
      ruleStatics.push({ kind: 'convoke' });
      continue;
    }
    // Delve (CR 702.66a): graveyard cards exiled as the spell is paid for each pay a generic pip.
    // It is neither an additional nor an alternative cost (CR 702.66b), so it lives in payment.
    if (/^delve(?:\s*\(.*\))?\.?$/i.test(lower)) {
      if (!ruleStatics.some((r) => r.kind === 'delve')) ruleStatics.push({ kind: 'delve' });
      continue;
    }
    // "Auras attached to permanents you control have umbra armor" (Umbra Mystic).
    if (
      /^auras attached to permanents you control have umbra armor(?:\s*\(.*\))?\.?$/.test(lower)
    ) {
      // A layer-6 grant (CR 613.1f), so ability removal and timestamps decide it like any other.
      staticEffects.push({
        affects: allOf(ofSubtype('Aura'), { kind: 'attachedToPermanentYouControl' }),
        op: { layer: 6, addKeyword: 'umbra armor' as KeywordAbility },
      });
      continue;
    }
    if (/^improvise(?:\s*\(.*\))?\.?$/i.test(lower)) {
      keywords.push('improvise' as KeywordAbility);
      ruleStatics.push({ kind: 'improvise' });
      continue;
    }
    {
      const m = lower.match(/^crew (\d+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const minPower = Number(m[1]);
        activatedAbilities.push(crewAbility(minPower, line));
        continue;
      }
    }
    {
      const m = lower.match(/^cycling ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null) {
          activatedAbilities.push(cyclingAbility(cost.cost, line));
          continue;
        }
      }
    }
    {
      const m = lower.match(/^(basic land|[a-z]+)cycling ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[2] as string).toUpperCase() as never);
        if (cost.cost !== null) {
          activatedAbilities.push(typecyclingAbility(m[1] as string, cost.cost, line));
          continue;
        }
      }
    }
    // "Transmute {1}{U}{U}" (CR 702.53a): "{cost}, Discard this card: Search your library for a
    // card with the same mana value as the discarded card, reveal that card, put it into your
    // hand, then shuffle. Transmute only as a sorcery." The discard is a cost, and the mana value
    // is this card's printed one (an {X} in it counts as 0, which `cmc` already reflects).
    {
      const m = lower.match(/^transmute ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          const mv = card.cmc;
          activatedAbilities.push({
            costs: [{ kind: 'mana', cost: cost.cost }, { kind: 'discardSelf' }],
            timing: 'sorcery',
            zone: 'hand',
            ability: {
              kind: 'activated',
              targets: [],
              effects: [
                {
                  op: 'searchLibrary',
                  filter: allOf(manaValueAtLeast(mv), manaValueAtMost(mv)),
                  destinations: [{ zone: 'hand' }],
                  reveal: true,
                  allowFailToFind: true,
                },
                { op: 'shuffle' },
              ],
              description: line,
            },
          });
          continue;
        }
      }
    }
    /*
     * KICKER IS DELIBERATELY NOT PARSED - it falls through to `unrecognized rules text`.
     *
     * `{ kind: 'kicker' }` (see `rule-statics.ts`) used to be pushed here, but nothing ever
     * consumed it: no cast path offers the optional cost, and `EnginePermanent.kicked` /
     * `wasKicked` are never assigned, so the `wasKicked` Condition is ALWAYS false. Every
     * "if this spell was kicked" clause silently took the not-kicked branch while the card
     * reported `modeled: true` - a failure no coverage metric can see, because a card that is
     * modeled and does nothing looks exactly like a card that works.
     *
     * The `RuleStatic` member, the state fields and the Condition are kept: they are the right
     * shape for a real implementation. Kicker is a full additional-cost mechanic - an
     * announcement-time choice (CR 601.2b), multikicker's repeatable payment, and {X} kicker -
     * and belongs with the other cost-bearing keywords in
     * `docs/plans/post-tier3-card-coverage.md`, not with a one-line parse.
     */
    // "Morph {B}" (CR 702.37): cast face down as a 2/2 for {3} (`castFaceDown`), and turn it
    // face up any time you have priority by paying this cost (`turnFaceUp`).
    {
      // "Megamorph {U}" (CR 702.37b) and "Disguise {1}{B}" (CR 702.168) are morph with a rider.
      const m = lower.match(/^(morph|megamorph|disguise) ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[2] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          morphCost = cost.cost;
          if (m[1] !== 'morph') faceDownVariant = m[1] as 'megamorph' | 'disguise';
          continue;
        }
      }
    }
    // "As this creature is turned face up, put five +1/+1 counters on it" (Hooded Hydra): the
    // counters are there as it turns face up, before its "turned face up" triggers (CR 708.8).
    {
      const m = lower.match(
        /^as (?:~|this creature) is turned face up, put (\w+) ([+-]\d+\/[+-]\d+|\w+) counters? on it$/,
      );
      const n = m === null ? null : parseAmount(m[1] as string);
      if (m !== null && n !== null && n > 0) {
        asTurnedFaceUpCounters = { [m[2] as string]: n };
        continue;
      }
    }
    // "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's
    // library instead." (Darksteel Colossus, Nexus of Fate): its own replacement, applied by
    // `moveObject` in every zone (CR 614.1a).
    if (
      /^if ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead\.?$/.test(
        lower,
      )
    ) {
      shuffleIntoLibraryInsteadOfGraveyard = true;
      continue;
    }
    if (
      /^if (?:~|this creature) would die, exile it instead$/.test(lower) &&
      card.types.includes('Creature')
    ) {
      exileInsteadOfDying = true;
      continue;
    }
    // "Exile this card from your hand: Add {R}." (Simian Spirit Guide, CR 605.1a): a mana ability
    // that works only from the hand. One fixed mana; the payment solver spends it only when a
    // payment needs it (`ManaSource.fromHand`).
    {
      const m = lower.match(/^exile this card from your hand: add \{([wubrgc])\}\.?$/);
      if (m !== null && handManaAbility === undefined) {
        handManaAbility = { units: [[(m[1] as string).toUpperCase() as ManaUnit[number]]] };
        continue;
      }
    }
    // "Replicate {2}" (CR 702.56a): an additional cost payable any number of times, and a cast
    // trigger copying the spell once per payment (`queueKeywordCastTriggers`).
    {
      const m = lower.match(/^replicate ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          optionalAdditionalCost = { mechanic: 'replicate', cost: cost.cost, repeatable: true };
          continue;
        }
      }
    }
    // Plumb the Forbidden: the same shape, paid with creatures. "When you do" goes on the stack
    // above the spell, as replicate's trigger does.
    if (
      isSpell &&
      optionalAdditionalCost === undefined &&
      lower ===
        'as an additional cost to cast this spell, you may sacrifice one or more creatures. when you do, copy this spell for each creature sacrificed this way'
    ) {
      optionalAdditionalCost = {
        mechanic: 'replicate',
        cost: emptyCost(),
        costs: [{ kind: 'sacrificeOther', selector: ofType('Creature') }],
        repeatable: true,
      };
      continue;
    }
    // "Buyback {3}" (CR 702.27a): an optional additional cost; a spell whose buyback was paid goes
    // to its owner's hand instead of the graveyard as it resolves (`stack/stack.ts`). "Buyback—Discard
    // two cards" (Forbid) costs no mana.
    if (isSpell && optionalAdditionalCost === undefined && lower === 'buyback—discard two cards') {
      optionalAdditionalCost = {
        mechanic: 'buyback',
        cost: emptyCost(),
        costs: [{ kind: 'discardCard', count: 2 }],
      };
      continue;
    }
    {
      const m = lower.match(/^buyback ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (
        m &&
        optionalAdditionalCost === undefined &&
        (card.types.includes('Instant') || card.types.includes('Sorcery'))
      ) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          optionalAdditionalCost = { mechanic: 'buyback', cost: cost.cost };
          continue;
        }
      }
    }
    // "Embalm {W}" / "Eternalize {2}{G}{G}" (CR 702.128a, 702.129a): "{cost}, Exile this card
    // from your graveyard: Create a token that's a copy of it, except it's a white [black] Zombie
    // [4/4 Zombie] ... and has no mana cost. [Activate] only as a sorcery." The exile is a cost,
    // so the ability resolves even if the card is gone by then.
    {
      const m = lower.match(/^(embalm|eternalize) ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m && card.types.includes('Creature')) {
        const cost = parseManaCost((m[2] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          activatedAbilities.push(embalmAbility(m[1] as 'embalm' | 'eternalize', cost.cost, line));
          continue;
        }
      }
    }
    // "Encore {5}{B}{B}" (CR 702.141a): "{cost}, Exile this card from your graveyard: For each
    // opponent, create a token copy that attacks that opponent this turn if able. They gain haste.
    // Sacrifice them at the beginning of the next end step. Activate only as a sorcery."
    {
      const m = lower.match(/^encore ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0) {
          activatedAbilities.push(encoreAbility(cost.cost, line));
          continue;
        }
      }
    }
    {
      const m = lower.match(/^scavenge ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        const power = Number(card.power ?? Number.NaN);
        if (cost.cost !== null && cost.unsupportedSymbols.length === 0 && Number.isInteger(power)) {
          activatedAbilities.push(scavengeAbility(cost.cost, Math.max(0, power), line));
          continue;
        }
      }
    }
    {
      const m = lower.match(/^unearth ((?:\{[^}]+\})+)(?:\s*\(.*\))?\.?$/i);
      if (m) {
        const cost = parseManaCost((m[1] as string).toUpperCase() as never);
        if (cost.cost !== null) {
          activatedAbilities.push(unearthAbility(cost.cost, line));
          continue;
        }
      }
    }
    {
      const m = lower.match(/^enchant (.+)$/i);
      if (m && m[1] && card.subtypes.includes('Aura')) {
        const clause = m[1].trim();
        if (clause === 'creature') {
          spellTargets.push({ kind: 'creature' });
          continue;
        } else if (clause === 'land') {
          spellTargets.push({ kind: 'land' });
          continue;
        } else if (clause === 'permanent') {
          spellTargets.push({ kind: 'permanent' });
          continue;
        } else if (clause === 'creature you control') {
          spellTargets.push({ kind: 'creature', controller: 'you' });
          continue;
        } else if (clause === 'creature an opponent controls') {
          spellTargets.push({ kind: 'creature', controller: 'opponent' });
          continue;
        } else if (clause === 'artifact') {
          spellTargets.push({ kind: 'artifact' });
          continue;
        } else if (clause === 'creature card in a graveyard') {
          // Animate Dead: an Aura spell targeting a card in any graveyard (CR 303.4a).
          spellTargets.push({
            kind: 'cardInGraveyard',
            filter: ofType('Creature'),
            graveyardOwnerScope: 'any',
          });
          continue;
        } else if (clause === 'player') {
          // An Aura can enchant a player (CR 303.4a, 702.5a): its host is that player.
          spellTargets.push({ kind: 'player' });
          continue;
        } else if (clause === 'opponent') {
          spellTargets.push({ kind: 'player', controller: 'opponent' });
          continue;
        }
        // "Enchant creature with another Aura attached to it" (Daybreak Coronet): checked as it is
        // cast and as long as it stays attached (CR 303.4c), so the other Aura leaving drops this.
        if (clause === 'creature with another aura attached to it') {
          spellTargets.push({ kind: 'creature', filter: { kind: 'enchantedByAnotherAura' } });
          continue;
        }
        // "Enchant basic land you control" (Ossification), "Enchant snow land you control".
        const land = clause.match(/^(basic|snow) land you control$/);
        if (land !== null) {
          spellTargets.push({
            kind: 'land',
            filter: ofSupertype(land[1] === 'basic' ? 'Basic' : 'Snow'),
            controller: 'you',
          });
          continue;
        }
      }
    }
    // 4c. An activated ability â€” "<costs>: <effect>" (CR 602). Tried after statics so a line
    //     that GRANTS an ability (`Lands you control have "{T}: Add â€¦"`) is not read as one.
    {
      let activatedText = line;
      let activatedEnd = lineIndex;
      const lowerLine = line.toLowerCase();
      const modalHeader = [
        'choose up to one',
        'choose one',
        'choose one or more',
        'choose one or both',
        'choose any number',
        'choose two',
        'choose three',
      ].some((header) => lowerLine.includes(header));
      if (
        modalHeader &&
        (rawLines[lineIndex + 1] as string | undefined)
          ?.trimStart()
          .startsWith(String.fromCharCode(8226)) === true
      ) {
        const blockLines = [line];
        let next = lineIndex + 1;
        while (
          next < rawLines.length &&
          (rawLines[next] as string).trimStart().startsWith(String.fromCharCode(8226))
        ) {
          blockLines.push((rawLines[next] as string).trim());
          activatedEnd = next;
          next += 1;
        }
        if (activatedEnd > lineIndex) activatedText = blockLines.join(String.fromCharCode(10));
      }
      // "This ability costs {1} less to activate for each legendary creature you control."
      // (Boseiju, Otawara, Sanctum of Tranquil Light) - a scaling ACTIVATION discount printed as
      // the ability's last sentence, possibly followed by "Activate only as a sorcery." (Quest
      // for the Necropolis). It reduces THIS ability only (CR 602.2b, 601.2f), so it is stripped
      // here and attached to the parsed ability rather than read by `parseActivatedLine`.
      let activationDiscount: Value | null = null;
      const discount = activatedText.match(
        /^([\s\S]+?)\. this ability costs \{(\d+)\} less to activate for each ([^.]+?)\.?(?: (activate only [^.]+\.?))?$/i,
      );
      // "This ability costs {X} less to activate, where X is …" (Survey Mechan).
      const discountX = activatedText.match(
        /^([\s\S]+?)\. this ability costs \{x\} less to activate, where x is ([^.]+?)\.?$/i,
      );
      if (discountX !== null) {
        const amount = parseDynamicCountValue((discountX[2] as string).toLowerCase(), card);
        if (amount !== null) {
          activationDiscount = amount;
          activatedText = discountX[1] as string;
        }
      }
      // "This ability costs {4} less to activate if an opponent controls four or more nonbasic
      // lands." (Razorlash Transmogrant).
      const discountIf = activatedText.match(
        /^([\s\S]+?)\. this ability costs \{(\d+)\} less to activate if ([^.]+?)\.?$/i,
      );
      if (discountIf !== null) {
        const condition = parseConditionClause((discountIf[3] as string).toLowerCase(), card);
        if (condition !== null) {
          activationDiscount = {
            kind: 'ifCondition',
            condition,
            of: constant(Number(discountIf[2])),
          };
          activatedText = discountIf[1] as string;
        }
      }
      if (discount !== null) {
        const noun = (discount[3] as string).toLowerCase();
        // "for each legendary creature and planeswalker you control" (Mobilized District): each
        // legendary permanent of either type.
        const eitherLegendary = noun.match(/^legendary (creature) and (planeswalker) you control$/);
        const selector =
          eitherLegendary !== null
            ? allOf(ofSupertype('Legendary'), anyOf(ofType('Creature'), ofType('Planeswalker')))
            : parseSubject(noun, card);
        const count: Value | null =
          selector !== null
            ? { kind: 'countPermanents', selector, scope: 'you' }
            : parseForEachCount(noun, card);
        const per = Number(discount[2]);
        if (count !== null && per > 0) {
          activationDiscount = per === 1 ? count : { kind: 'times', of: count, n: per };
          activatedText =
            discount[4] === undefined
              ? (discount[1] as string)
              : `${discount[1] as string}. ${discount[4] as string}`;
        }
      }
      const activated = parseActivatedLine(activatedText, card);
      if (activated !== null) {
        // "Boast — [Cost]: [Effect]" adds "Activate only if this creature attacked this turn and
        // only once each turn" (CR 702.142a). The label itself was stripped as a generic label.
        if (/^boast\s+[—–-]\s+/i.test(originalLine)) {
          activated.requiresAttackedThisTurn = true;
          activated.oncePerTurn = true;
          activated.boast = true;
        }
        // "Exhaust — [Cost]: [Effect]" adds "Activate only once" (CR 702.177a).
        if (/^exhaust\s+[—–-]\s+/i.test(originalLine)) activated.exhaust = true;
        // "Power-up — [Cost]: [Effect]" (CR 702.193a): only once, and for less at first.
        if (/^power-up\s+[—–-]\s+/i.test(originalLine)) activated.powerUp = true;
        if (activationDiscount !== null) activated.costReduction = activationDiscount;
        activatedAbilities.push(activated);
        lineIndex = activatedEnd;
        continue;
      }
    }
    // Craft (CR 702.167a): the exiled material is a permanent you control or a card in your
    // graveyard, so each way to pay is its own ability.
    const craft = lower.match(/^craft with (artifact|creature|enchantment|land) ((?:\{[^}]+\})+)$/);
    const craftCost = craft === null ? null : parseManaCost(craft[2]!.toUpperCase() as never).cost;
    if (craft !== null && craftCost !== null && !isSpell) {
      const material = ofType(titleCase(craft[1] as string));
      for (const from of [
        { kind: 'exilePermanent' as const, selector: allOf(OTHER, material) },
        { kind: 'exileCardsFromGraveyard' as const, count: 1, selector: material },
      ])
        activatedAbilities.push({
          costs: [{ kind: 'mana', cost: craftCost }, { kind: 'exileSelf' }, from],
          timing: 'sorcery',
          ability: {
            kind: 'activated',
            targets: [],
            effects: [{ op: 'returnCraftedSource' }],
            description: `Craft: exile a ${craft[1] as string} ${
              from.kind === 'exilePermanent' ? 'you control' : 'card from your graveyard'
            }`,
          },
        });
      continue;
    }
    // 4d. "This spell can't be countered." â€” a property of the spell object itself (CR 601),
    //     not an effect it does at resolution: it changes what the `counter` executor and
    //     `counterUnlessPays` may do. Not gated on `isSpell`: Dragonlord Dromoka prints this on
    //     a CREATURE card, where it means "the spell that becomes this permanent" â€” there is no
    //     `spellAbility` to hang the flag on, so it is also surfaced as a top-level field (see
    //     `CardDefinition.spellCantBeCountered`).
    if (lower === "this spell can't be countered") {
      spellCantBeCountered = true;
      continue;
    }
    // "If you control a commander, you may cast this spell without paying its mana cost."
    // (Flawless Maneuver, Deadly Rollick, Fierce Guardianship, Deflecting Swat) â€” a property of
    // the cast action (CR 601.2f), so it's a top-level flag alongside `spellCantBeCountered`
    // rather than a `spellAbility` effect.
    if (
      lower === 'if you control a commander, you may cast this spell without paying its mana cost'
    ) {
      commanderFreeCast = true;
      continue;
    }
    // 5. Spell effect sentences (instants/sorceries only). Parse into a scratch slot list
    //    (based at the current spell slot count) so a partially-parsing line allocates no
    //    slots; merge only when the whole line parses.
    if (isSpell) {
      const block = parseInstantBlock(lower, spellTargets, spellEffects);
      if (block !== null) {
        spellEffects.push(...block);
        continue;
      }
      // "Sacrifice a non-Demon creature. If you do, create a …" (Foul Rebirth).
      if (/^sacrifice an? /.test(lower)) {
        let targeted = false;
        const sacrifice = parseSacrificeSelfIfYouDoBlock(
          lower,
          () => {
            targeted = true;
            return 0;
          },
          card,
          {},
        );
        if (sacrifice !== null && !targeted) {
          spellEffects.push(...sacrifice);
          continue;
        }
      }
      if (
        lower ===
        "counter target spell. at the beginning of your next main phase, add an amount of {c} equal to that spell's mana value"
      ) {
        const target = spellTargets.length;
        spellTargets.push(counterSpellTarget());
        spellEffects.push({ op: 'counter', target, addManaAtNextMainPhase: true });
        continue;
      }
      // "Counter target spell that targets a permanent you control." (Keep Safe, Turn Aside,
      // Rebuff the Wicked): the spell target is legal only while it targets one of your
      // permanents, re-checked on resolution (CR 608.2b).
      if (lower === 'counter target spell that targets a permanent you control') {
        const target = spellTargets.length;
        spellTargets.push({
          ...counterSpellTarget('spell'),
          spellTargetsPermanentYouControl: true,
        });
        spellEffects.push({ op: 'counter', target });
        continue;
      }
      // Dissipate ("counter target spell") and Lose Focus-style noncreature variants: the same
      // countered-spell exile replacement, read for either spell target.
      const counterExile = lower.match(
        /^counter target (noncreature )?spell\. if that spell is countered this way, exile it instead of putting it into its owner's graveyard$/,
      );
      if (counterExile !== null) {
        const target = spellTargets.length;
        spellTargets.push(
          counterSpellTarget(counterExile[1] === undefined ? 'spell' : 'noncreatureSpell'),
        );
        spellEffects.push({ op: 'counter', target, exileIfCountered: true });
        continue;
      }
      // Memory Lapse, Remand, Hinder: the countered card goes to its owner's library or hand.
      const counterTo = lower.match(
        /^counter target spell\. if that spell is countered this way, put (?:it|that card) (on top of|on the bottom of|on your choice of the top or bottom of|into) its owner's (library|hand) instead of into that player's graveyard$/,
      );
      if (counterTo !== null && (counterTo[2] === 'hand') === (counterTo[1] === 'into')) {
        const target = spellTargets.length;
        spellTargets.push(counterSpellTarget('spell'));
        spellEffects.push({
          op: 'counter',
          target,
          counteredTo:
            counterTo[2] === 'hand'
              ? 'hand'
              : counterTo[1] === 'on top of'
                ? 'libraryTop'
                : counterTo[1] === 'on the bottom of'
                  ? 'libraryBottom'
                  : 'libraryTopOrBottom',
        });
        continue;
      }
      // Delay: the countered spell is exiled with time counters instead, and gains suspend.
      const counterSuspend = lower.match(
        /^counter target spell\. if the spell is countered this way, exile it with (\w+) time counters? on it instead of putting it into its owner's graveyard\. if it doesn't have suspend, it gains suspend$/,
      );
      const suspendCounters =
        counterSuspend === null ? null : parseAmount(counterSuspend[1] as string);
      if (suspendCounters !== null && suspendCounters > 0) {
        const target = spellTargets.length;
        spellTargets.push(counterSpellTarget('spell'));
        spellEffects.push({ op: 'counter', target, exileWithTimeCounters: suspendCounters });
        continue;
      }
      // Syncopate, No More Lies: the same exile replacement on a counter with a tax.
      const counterTaxExile = lower.match(
        /^counter target (noncreature )?spell unless its controller pays (\{[^}]+\})\. if that spell is countered this way, exile it instead of putting it into its owner's graveyard$/,
      );
      if (counterTaxExile !== null) {
        const parsedCost = parseManaCost((counterTaxExile[2] as string).toUpperCase() as never);
        if (parsedCost.cost !== null) {
          const target = spellTargets.length;
          spellTargets.push(
            counterSpellTarget(counterTaxExile[1] === undefined ? 'spell' : 'noncreatureSpell'),
          );
          spellEffects.push({
            op: 'counterUnlessControllerPays',
            target,
            cost: parsedCost.cost,
            exileIfCountered: true,
          });
          continue;
        }
      }
      const counterAndKeyword = lower.match(
        /^put (\w+) ([+-]\d+\/[+-]\d+) counters? on target creature( you control)?(?:, where x is (.+?))?\. it gains ([a-z ,]+) until end of turn$/,
      );
      if (counterAndKeyword !== null) {
        const count =
          counterAndKeyword[4] === undefined
            ? parseCountPhrase(counterAndKeyword[1] as string)
            : counterAndKeyword[1] === 'x'
              ? parseDynamicCountValue(counterAndKeyword[4] as string, card)
              : null;
        const parsed = parseKeywordLine(counterAndKeyword[5] as string);
        if (
          count !== null &&
          parsed !== null &&
          parsed.ward === undefined &&
          parsed.protectionFrom === undefined
        ) {
          const target = spellTargets.length;
          spellTargets.push({
            kind: 'creature',
            ...(counterAndKeyword[3] === undefined ? {} : { controller: 'you' as const }),
          });
          spellEffects.push(
            {
              op: 'putCounters',
              target,
              counter: counterAndKeyword[2] as string,
              count,
            },
            ...parsed.keywords.map((keyword): Effect => ({
              op: 'grantKeywordUntilEot',
              target,
              keyword,
            })),
          );
          continue;
        }
      }
      if (
        lower ===
        'put a +1/+1 counter on target creature. it gains indestructible until end of turn'
      ) {
        const target = spellTargets.length;
        spellTargets.push({ kind: 'creature' });
        spellEffects.push(
          { op: 'putCounters', target, counter: '+1/+1', count: constant(1) },
          { op: 'grantKeywordUntilEot', target, keyword: 'indestructible' },
        );
        continue;
      }
      // The look-at-top-N block is multi-SENTENCE but single-LINE ("…put them back in any
      // order. You may shuffle."), so it has to be tried before `splitSentences` cuts it up —
      // its later sentences say "them"/"the rest", which mean nothing on their own. The
      // whole-card attempt above only fires when the block IS the entire card; Ponder prints
      // "Draw a card." on a second line, which is what brings it here.
      const lineLibraryBlock =
        parseLookAtTopBlock(lower, card) ?? parseExileTopPlayableBlock(lower, knowsX(card, {}));
      if (lineLibraryBlock !== null) {
        spellEffects.push(...lineLibraryBlock);
        continue;
      }
      // The Pacts: "At the beginning of your next upkeep, pay {3}{U}{U}. If you don't, you lose
      // the game." A delayed trigger on the caster's own next upkeep (CR 603.7); "if you don't"
      // is the payment's unpaid branch, so the two sentences are read together.
      {
        const pact = lower.match(
          /^at the beginning of your next upkeep, pay ((?:\{[^}]+\})+)\. if you don't, you lose the game\.?$/,
        );
        const pactCost =
          pact === null ? null : parseManaCost((pact[1] as string).toUpperCase() as never).cost;
        if (pactCost !== null && pactCost !== undefined) {
          spellEffects.push({
            op: 'registerDelayedTrigger',
            when: 'upkeep',
            player: 'you',
            expiry: 'onFire',
            ability: {
              kind: 'triggered',
              targets: [],
              effects: [
                {
                  op: 'unlessPays',
                  payer: 'controller',
                  cost: pactCost,
                  then: [{ op: 'loseGame' }],
                },
              ],
              description: line,
            },
          });
          continue;
        }
      }
      // Suspend (the card): two sentences about one exiled card, matched whole. So is "Put target
      // creature card … onto the battlefield … If that creature would leave the battlefield, exile
      // it instead" (From the Catacombs).
      {
        const blockTargets: TargetSpec[] = [];
        const blockAlloc: SlotAllocator = (
          kind,
          filter,
          controller,
          graveyardOwnerScope,
          extra,
        ) => {
          blockTargets.push(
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
          return spellTargets.length + blockTargets.length - 1;
        };
        const wholeBlock =
          parseExileWithTimeCountersBlock(lower, blockAlloc) ??
          parseTemporaryStayBlock(lower, blockAlloc, card);
        if (wholeBlock !== null) {
          spellTargets.push(...blockTargets);
          spellEffects.push(...wholeBlock);
          continue;
        }
      }
      const chosenKind = parseChosenKindLine(line, card);
      if (chosenKind !== null) {
        spellEffects.push(chosenKind);
        continue;
      }
      // "Choose a creature type. Destroy all creatures that aren't of the chosen type." (Kindred
      // Dominance): the type is chosen as the spell resolves, and the rest reads it.
      const allSentences = splitSentences(line);
      const choosesCreatureType =
        allSentences.length > 1 &&
        /^(?:choose|each player chooses) a creature type\.?$/i.test(
          (allSentences[0] as string).trim(),
        );
      // "Each player chooses a creature type. … of a type chosen this way" (Harsh Mercy).
      const everyoneChooses = choosesCreatureType && /^each player/i.test(line.trim());
      const sentences = choosesCreatureType
        ? allSentences
            .slice(1)
            .map((sentence) =>
              sentence.replace(
                everyoneChooses ? /\bof a type chosen this way\b/gi : /\bof that type\b/gi,
                'of the chosen type',
              ),
            )
        : allSentences;
      const lineEffects: Effect[] = [];
      const lineTargets: TargetSpec[] = [];
      const base = spellTargets.length;
      const lineAlloc: SlotAllocator = (kind, filter, controller, graveyardOwnerScope, extra) => {
        lineTargets.push(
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
        return base + lineTargets.length - 1;
      };
      // "up to two target …": a variable-count slot (CR 115.1d, 601.2c), chosen as the spell is
      // cast. It must come after every ordinary slot of the spell, so an ordinary slot after
      // one fails the line closed rather than renumber.
      let countSlotSeen = false;
      let ordinaryAfterCount = false;
      const ordinaryAlloc: SlotAllocator = (
        kind,
        filter,
        controller,
        graveyardOwnerScope,
        extra,
      ) => {
        if (countSlotSeen) ordinaryAfterCount = true;
        return lineAlloc(kind, filter, controller, graveyardOwnerScope, extra);
      };
      const lineAllocCount: CountSlotAllocator = (kind, count, controller, filter, extra) => {
        // Per-player slots are expanded only for a triggered ability (CR 603.3d).
        if (extra?.perPlayer === true) return -1;
        countSlotSeen = true;
        lineTargets.push(
          kind === 'cardInGraveyard'
            ? {
                ...graveyardCardTarget('controller', {
                  count,
                  ...(filter === undefined ? {} : { filter }),
                }),
                ...extra,
              }
            : {
                kind,
                count,
                ...(controller !== undefined ? { controller } : {}),
                ...(filter !== undefined ? { filter } : {}),
                ...extra,
              },
        );
        return base + lineTargets.length - 1;
      };
      // A dig is one reading of several sentences (For the Ancestors).
      const chosenDig = choosesCreatureType
        ? parseLookAtTopBlock(sentences.join('. ').toLowerCase(), card)
        : null;
      if (chosenDig !== null && JSON.stringify(chosenDig).includes('"chosenSubtype"')) {
        spellEffects.push({ op: 'chooseCreatureTypeThen', then: chosenDig });
        continue;
      }
      let allParsed = sentences.length > 0;
      let lastTarget: number | undefined;
      let lastPlayerTarget: number | undefined;
      let lastSpellTarget: number | undefined;
      for (const sentence of sentences) {
        const slotsBefore = lineTargets.length;
        const parsed = parseEffectSentence(sentence, ordinaryAlloc, card, {
          allocCount: lineAllocCount,
          ...(card.manaCost?.includes('{X}') === true ? { announcesX: true as const } : {}),
          ...(lineEffects.filter(createsTokens).length === 1 ? { afterCreateToken: true } : {}),
          ...(lastTarget === undefined
            ? {}
            : { lastTarget, lastTargetHere: targetStaysOnBattlefield(lineEffects, lastTarget) }),
          ...(lastPlayerTarget === undefined ? {} : { lastPlayerTarget }),
          ...(lastSpellTarget === undefined ? {} : { lastSpellTarget }),
          ...lastMassOpt(lineEffects),
        });
        if (parsed === null) {
          allParsed = false;
          break;
        }
        appendSentenceEffects(lineEffects, sentence, parsed);
        const local = carriedTargetAfter(
          lastTarget === undefined ? undefined : lastTarget - base,
          lineTargets,
          slotsBefore,
          parsed,
        );
        lastTarget = local === undefined ? undefined : base + local;
        const localPlayer = solePlayerTargetSince(lineTargets, slotsBefore);
        lastPlayerTarget = localPlayer === undefined ? undefined : base + localPlayer;
        // A sentence that chose exactly one spell ("Counter target spell.") hands its controller
        // to the next sentence's "its controller"; any other new target ends that.
        if (lineTargets.length !== slotsBefore)
          lastSpellTarget =
            lineTargets.length === slotsBefore + 1 &&
            ['spell', 'noncreatureSpell', 'stackObject'].includes(lineTargets[slotsBefore]!.kind)
              ? base + slotsBefore
              : undefined;
      }
      if (allParsed && ordinaryAfterCount) allParsed = false;
      // Without a "chosen type" for the choice to bind, the line does not say what it seemed to.
      if (
        allParsed &&
        choosesCreatureType &&
        !JSON.stringify(lineEffects).includes('"chosenSubtype"')
      )
        allParsed = false;
      if (allParsed) {
        spellTargets.push(...lineTargets);
        if (choosesCreatureType)
          spellEffects.push({
            op: 'chooseCreatureTypeThen',
            ...(everyoneChooses ? { who: 'eachPlayer' as const } : {}),
            then: [...lineEffects],
          });
        else spellEffects.push(...lineEffects);
        continue;
      }
    }
    // Several predicates about one subject, a trailing "as long as", or a condition that names the
    // object it goes on to describe. Last, so every line another reader knows keeps its reading.
    {
      const sentence = parseStaticSentence(lower, card, {
        statics: (text) => parseStaticLine(text, card),
        rules: (text) => parseRuleStaticLine(text, card),
        quoted: (text) => parseQuotedGrant(text, card, selfName),
      });
      if (sentence !== null) {
        staticEffects.push(...sentence.statics);
        ruleStatics.push(...sentence.rules);
        continue;
      }
    }
    reasons.push(`unrecognized rules text: "${printedWording(reasonLine, printedFragments)}"`);
  }

  // Changeling (CR 702.73) is a characteristic-defining ability, not a combat keyword: it puts
  // every creature type on the card in layer 4, which is what makes Morophon a Dragon.
  if (keywords.includes('changeling')) {
    staticEffects.push({ affects: SELF, op: { layer: 4, addAllCreatureTypes: true } });
  }
  if (
    keywords.includes('convoke' as KeywordAbility) &&
    !ruleStatics.some((r) => r.kind === 'convoke')
  ) {
    ruleStatics.push({ kind: 'convoke' });
  }
  if (
    keywords.includes('improvise' as KeywordAbility) &&
    !ruleStatics.some((r) => r.kind === 'improvise')
  ) {
    ruleStatics.push({ kind: 'improvise' });
  }

  // Intrinsic basic-land mana abilities (CR 305.6).
  for (const subtype of card.subtypes) {
    const unit = BASIC_LAND_MANA[subtype];
    if (unit !== undefined && isLandCard) {
      manaAbilities.push({ units: [unit] });
    }
  }

  // Non-numeric printed P/T ("*") is only OK if a CDA (layer 7a) defines it; otherwise it's
  // an unmodeled characteristic-defining ability.
  const hasCdaPT = staticEffects.some((s) => s.op.layer === 7 && s.op.sublayer === 'a');
  if (!hasCdaPT) {
    if (card.power !== null && power === null)
      reasons.push(`non-numeric power/toughness "${card.power}"`);
    if (card.toughness !== null && toughness === null)
      reasons.push(`non-numeric power/toughness "${card.toughness}"`);
  }

  // Throes of Chaos: a spell that is nothing but its cascade does nothing as it resolves.
  const onlyCasts = keywords.includes('cascade');
  // A spell that parsed to zero effects does nothing when it resolves â€” that is almost
  // certainly a modeling gap, not a real no-op card. A modal spell's `effects` list is
  // deliberately empty (its modes carry the effects instead), so it is exempted here.
  if (
    isSpell &&
    spellEffects.length === 0 &&
    spellModes === undefined &&
    !onlyCasts &&
    reasons.length === 0
  ) {
    reasons.push('instant/sorcery with no interpretable effect');
  }

  // These card-specific implementations are assembled above because their rules text combines
  // multiple primitives that the line grammar deliberately does not try to infer. They must
  // clear reasons after the ordinary line pass, which otherwise records the bespoke lines again.
  if (
    [
      'Dragon Tempest',
      'Orb of Dragonkind',
      'Rivaz of the Claw',
      'Sarkhan, Soul Aflame',
      'Skycloud Expanse',
      'Vaevictis Asmadi, the Dire',
      'Zurgo and Ojutai',
    ].includes(card.name)
  ) {
    reasons.length = 0;
  }
  // Only Sarkhan's behold line is assembled above; its Dragon trigger must still parse.
  if (card.name === 'Sarkhan, Dragon Ascendant') {
    const others = reasons.filter((reason) => !reason.includes('behold a Dragon'));
    reasons.splice(0, reasons.length, ...others);
  }
  // A recognized Pathway-shaped land overrides whatever the per-line loop derived from the
  // FRONT face alone (a plain fixed-color mana ability â€” correct as far as it goes, but missing
  // the back face's color entirely) with the dynamic, choice-aware version.
  if (pathwayLand !== null) {
    manaAbilities.length = 0;
    manaAbilities.push(...pathwayLand.manaAbilities);
  }
  // The power/toughness box belongs to the last striation: with that many charge counters the
  // Spacecraft is also a creature (CR 721.2b).
  if (stationTier !== undefined && card.power !== null)
    staticEffects.push({
      affects: SELF,
      op: { layer: 4, addTypes: ['Creature'] },
      condition: {
        kind: 'hasCounters',
        selector: SELF,
        counter: 'charge',
        cmp: '>=',
        n: stationTier,
      },
    });
  checkBackupLine();
  if (backup !== undefined) {
    const { n, at } = backup;
    triggers.splice(
      at.triggers,
      0,
      backupAbility(n, [
        ...keywords
          .slice(at.keywords)
          .map((addKeyword) => ({ op: { layer: 6 as const, addKeyword } })),
        ...manaAbilities
          .slice(at.mana)
          .map((addManaAbility) => ({ op: { layer: 6 as const, addManaAbility } })),
        ...activatedAbilities
          .slice(at.activated)
          .map((addActivatedAbility) => ({ op: { layer: 6 as const, addActivatedAbility } })),
        ...triggers
          .slice(at.triggers)
          .map((addTrigger) => ({ op: { layer: 6 as const, addTrigger } })),
        ...ruleStatics
          .slice(at.rules)
          .map((addRuleStatic) => ({ op: { layer: 6 as const, addRuleStatic } })),
      ]),
    );
  }
  if (!linkExileAndReturn(triggers, ruleStatics))
    reasons.push('unrecognized rules text: "return the exiled card" (no single linked exile)');
  if (
    !linkExiledAbilities(staticEffects, activatedAbilities) ||
    !linkExiledWithSource(activatedAbilities, staticEffects, ruleStatics)
  )
    reasons.push('unrecognized rules text: "cards exiled with it" (nothing it does exiles them)');
  // An authored override may implement lines the grammar cannot read (ADR 0010). It clears
  // only the specific reasons it names, so an errata'd card re-opens loudly rather than
  // silently keeping stale behavior â€” see `overrides/index.ts`.
  const definition = enforceInterpretedDefinition(
    applyOverride(
      {
        oracleId: card.oracleId,
        scryfallId: card.scryfallId,
        name: frontName,
        typeLine: card.typeLine,
        supertypes: card.supertypes,
        types: card.types,
        subtypes: hasEveryNonbasicLandType(card)
          ? [...new Set([...card.subtypes, ...NONBASIC_LAND_TYPES])]
          : card.subtypes,
        colors: card.colors,
        colorIdentity: card.colorIdentity,
        // CR 118.6: absence of a printed mana cost is an unpayable cost, distinct from {0}.
        manaCost:
          isLandCard || card.manaCost === null || card.manaCost === '' ? null : costResult.cost,
        hasUnsupportedCost: costResult.unsupportedSymbols.length > 0,
        power,
        toughness,
        loyalty,
        defense,
        ...(transformBack !== null ? { backFace: transformBack.backFace } : {}),
        keywords,
        ...(ward !== undefined
          ? { ward: { kind: 'mana' as const, cost: ward } }
          : wardLife !== undefined
            ? { ward: { kind: 'life' as const, amount: wardLife } }
            : wardOther !== undefined
              ? { ward: wardOther }
              : {}),
        ...(protectionFrom !== undefined ? { protectionFrom } : {}),
        manaAbilities,
        activatedAbilities: withPrintedDescriptions(activatedAbilities, printedFragments),
        entersTapped,
        ...(entersTappedUnless !== undefined ? { entersTappedUnless } : {}),
        ...(Object.keys(entersWithCounters).length > 0 ? { entersWithCounters } : {}),
        ...(entersWithCounterOfChoice === undefined ? {} : { entersWithCounterOfChoice }),
        ...(entersWithCountersAfterChoice === undefined ? {} : { entersWithCountersAfterChoice }),
        ...(entersWithDiceTotal === undefined ? {} : { entersWithDiceTotal }),
        ...(castRestriction === undefined ? {} : { castRestriction }),
        ...(entersUnlessDiscard === undefined ? {} : { entersUnlessDiscard }),
        ...(additionalCountersOnEntry.length > 0 ? { additionalCountersOnEntry } : {}),
        ...(counterThresholdTriggers.length > 0 ? { counterThresholdTriggers } : {}),
        ...(othersEnterAs.length > 0 ? { othersEnterAs } : {}),
        ...(pathwayLand !== null
          ? { entersChoosingOption: pathwayLand.entersChoosingOption }
          : chosenCreatureType
            ? {
                entersChoosingOption: {
                  prompt: 'choose a creature type',
                  domain: 'creatureType' as const,
                },
              }
            : {}),
        spellAbility:
          (isSpell && (spellEffects.length > 0 || spellModes !== undefined || onlyCasts)) ||
          (card.subtypes.includes('Aura') && spellTargets.length > 0)
            ? {
                kind: 'spell',
                targets: spellTargets,
                effects: spellEffects,
                ...(spellModes !== undefined ? { modes: spellModes } : {}),
                ...(spellCantBeCountered ? { cantBeCountered: true } : {}),
              }
            : null,
        ...(spellCantBeCountered ? { spellCantBeCountered: true } : {}),
        ...(minX === undefined ? {} : { minX }),
        ...(commanderFreeCast ? { commanderFreeCast: true } : {}),
        ...(spellAdditionalCosts.length > 0 ? { spellAdditionalCosts } : {}),
        ...(spellAdditionalCostChoices !== undefined ? { spellAdditionalCostChoices } : {}),
        triggers: withPrintedDescriptions(triggers, printedFragments),
        staticEffects,
        ruleStatics,
        ...(alternativeCasts
          ? {
              alternativeCasts: alternativeCasts.map((cast) =>
                cast.mechanic === 'awaken'
                  ? { ...cast, ability: awakenedAbility(spellTargets, spellEffects, awakened) }
                  : cast === flashTargetsCommander
                    ? {
                        ...cast,
                        ability: {
                          kind: 'spell' as const,
                          targets: spellTargets.map((target, slot) =>
                            slot === 0
                              ? { ...target, filter: withCommander(target.filter) }
                              : target,
                          ),
                          effects: spellEffects,
                        },
                      }
                    : cast,
              ),
            }
          : {}),
        ...(cantBlock ? { cantBlock: true } : {}),
        ...(graveyardStatics.length === 0 ? {} : { graveyardStatics }),
        ...(castFromGraveyard ? { castFromGraveyard: true as const } : {}),
        ...(castFromExile ? { castFromExile: true as const } : {}),
        ...(mayhemPlay ? { mayhemPlay: true as const } : {}),
        ...(castFromGraveyardCondition === undefined ? {} : { castFromGraveyardCondition }),
        ...(announcesX ? { announcesX: true } : {}),
        ...(ravenous ? { ravenous: true as const } : {}),
        ...(optionalAdditionalCost !== undefined ? { optionalAdditionalCost } : {}),
        ...(morphCost !== undefined ? { morphCost } : {}),
        ...(foretellCost !== undefined ? { foretellCost } : {}),
        ...(plotCost !== undefined ? { plotCost } : {}),
        ...(reconfigure ? { reconfigure: true as const } : {}),
        ...(suspend !== undefined ? { suspend } : {}),
        ...(dredge !== undefined ? { dredge } : {}),
        ...(madness !== undefined ? { madness } : {}),
        ...(miracle !== undefined ? { miracle } : {}),
        ...(vanishing > 0 ? { vanishing } : {}),
        ...(toxic > 0 ? { toxic } : {}),
        ...(devour === undefined ? {} : { devour }),
        ...(entersTakingCounters ? { entersTakingCounters: true as const } : {}),
        ...(doesntUntapDuringUntapStep ? { doesntUntapDuringUntapStep: true } : {}),
        ...(faceDownVariant !== undefined && morphCost !== undefined ? { faceDownVariant } : {}),
        ...(asTurnedFaceUpCounters !== undefined ? { asTurnedFaceUpCounters } : {}),
        ...(exileInsteadOfDying ? { exileInsteadOfDying: true as const } : {}),
        ...(opponentDiscardToBattlefield ? { opponentDiscardToBattlefield: true as const } : {}),
        ...(shuffleIntoLibraryInsteadOfGraveyard
          ? { shuffleIntoLibraryInsteadOfGraveyard: true as const }
          : {}),
        ...(handManaAbility !== undefined ? { handManaAbility } : {}),
        ...(entersAsCopy !== undefined ? { entersAsCopy } : {}),
        modeled: reasons.length === 0,
        unmodeledReasons: reasons,
      },
      card.oracleText,
    ),
  );
  if (!definition.modeled || (card.layout !== 'adventure' && card.layout !== 'omen'))
    return definition;
  const face = interpretSecondFace(card);
  if (
    face === null ||
    !face.modeled ||
    face.manaCost === null ||
    face.types.length !== 1 ||
    !face.types.some((type) => type === 'Instant' || type === 'Sorcery') ||
    !face.subtypes.some((type) => type === 'Adventure' || type === 'Omen') ||
    face.spellAbility === null
  ) {
    return {
      ...definition,
      modeled: false,
      unmodeledReasons: [
        ...definition.unmodeledReasons,
        ...(face?.unmodeledReasons.length
          ? face.unmodeledReasons.map((reason) => `${card.backFace!.name}: ${reason}`)
          : ['missing or unsupported executable spell face']),
      ],
    };
  }
  const faceKind = face.subtypes.includes('Omen') ? 'omen' : 'adventure';
  return enforceInterpretedDefinition({
    ...definition,
    alternativeCasts: [
      ...(definition.alternativeCasts ?? []).filter(
        (alt) => alt.kind !== 'adventure' && alt.kind !== 'omen',
      ),
      {
        kind: faceKind,
        manaCost: face.manaCost,
        name: face.name,
        typeLine: face.typeLine,
        description: face.name,
        ability: face.spellAbility,
        spellFace: face,
      },
    ],
  });
}
