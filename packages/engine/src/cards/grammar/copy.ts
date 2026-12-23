/**
 * "You may have this creature enter as a copy of any artifact or creature on the battlefield,
 * except it's an artifact in addition to its other types." (Phyrexian Metamorph, Clone, Copy
 * Artifact): the as-enters copy replacement (CR 707.2, 614.1c) and its exceptions, which become
 * part of the copy's copiable values (CR 707.9b), so a copy of the copy has them too.
 *
 * Read here: what may be copied (permanents, or cards in graveyards), the bound by mana spent,
 * entering tapped, a copy that ends at end of turn, and the exceptions `parseCopyExceptions`
 * lists. Anything else leaves the line unparsed.
 */
import type { OracleCard } from '@mtg/shared';
import {
  IMPLEMENTED_KEYWORDS,
  type Ability,
  type ActivatedAbility,
  type CopyExceptions,
  type KeywordAbility,
} from '../ability';
import type { CardDefinition } from '../definition';
import type { Selector } from '../selector';
import type { Value } from '../value';
import { OPPONENTS, YOURS, allOf, not, ofSubtype, ofType } from '../selector';
import { noteSlotFailure } from './diagnostics';
import {
  parseCardFilterPhrase,
  parseCompoundPermanentTypeNoun,
  parseTriggerSubject,
} from './subject';
import { parseAmount, resolveSubtype } from './words';
import { myriadAbility, parseTriggerLine } from './effect';

type EntersAsCopy = NonNullable<CardDefinition['entersAsCopy']>;

const SELF_NOUN = '(?:~|this (?:creature|artifact|enchantment|land|equipment|vehicle|permanent))';

const ENTERS_AS_COPY_RE = new RegExp(
  `^you may have ${SELF_NOUN} enter (?:the battlefield )?(tapped )?as a copy of (?:any |an? )(.+?)(?:, except (.+))?$`,
);

/** "As this artifact enters, you may have it become a copy of … until end of turn" (Cursed Mirror). */
const BECOMES_COPY_AS_ENTERS_RE = new RegExp(
  `^as ${SELF_NOUN} enters, you may have it become a copy of (?:any |an? )(.+?) until end of turn(?:, except (.+))?$`,
);

/** Readers for the quoted abilities whose grammar sits above this module. */
export interface QuotedAbilityReaders {
  activated?: ((text: string) => ActivatedAbility | null) | null;
}

const CARD_TYPES: Record<string, string> = {
  artifact: 'Artifact',
  creature: 'Creature',
  enchantment: 'Enchantment',
  land: 'Land',
};

/** The permanents a copy may copy: "artifact or creature", "creature you control", … */
function parseCopyCandidates(phrase: string, card: OracleCard): Selector | null {
  const text = phrase.replace(/ on the battlefield$/, '');
  // A card in a graveyard, a bound by mana spent, an entry this turn: not a permanent selector.
  if (/\b(?:card|graveyard|mana|this turn|named)\b/.test(text)) return null;
  const whole = parseTriggerSubject(text, card);
  if (whole !== null) return whole;
  let rest = text;
  let controller: Selector | undefined;
  const owned = rest.match(/^(.+) (you control|an opponent controls)$/);
  if (owned !== null) {
    rest = owned[1] as string;
    controller = owned[2] === 'you control' ? YOURS : OPPONENTS;
  }
  let kind: Selector | null;
  if (rest === 'nonland permanent') kind = not(ofType('Land'));
  else if (rest === 'equipment') kind = ofSubtype('Equipment');
  else kind = parseCompoundPermanentTypeNoun(rest);
  if (kind === null) return null;
  return controller === undefined ? kind : allOf(controller, kind);
}

/**
 * The exceptions after "except" (CR 707.9): "it's an artifact in addition to its other types", "it
 * isn't legendary", "it has haste", "its name is ~", "it's 1/4", an ability in quotes, "this
 * ability".
 */
export function parseCopyExceptions(
  text: string,
  card: OracleCard,
  readers: QuotedAbilityReaders = {},
): CopyExceptions | null {
  // A quoted ability is held aside so its own commas and "and"s don't split the clause list.
  const quoted: string[] = [];
  const masked = text.replace(/"([^"]+)"/g, (_whole, inner: string) => {
    quoted.push(inner);
    return `"#${quoted.length - 1}"`;
  });
  const clauses = masked
    .split(/,? and (?=(?:its?|is|has|isn't)\b)|, (?=(?:its?|is|has|isn't)\b)/)
    // "it has flying and this ability": two things it has.
    .flatMap((clause) => {
      const both = clause.match(/^((?:it )?has .+) and (this ability|"#\d+")$/);
      return both === null ? [clause] : [both[1] as string, `has ${both[2] as string}`];
    })
    .map((clause) =>
      clause
        .trim()
        .replace(/^it's /, 'is ')
        .replace(/^it (?=is |has |isn't )/, ''),
    );
  const addTypes: string[] = [];
  const addKeywords: KeywordAbility[] = [];
  const removeSupertypes: string[] = [];
  const addSupertypes: string[] = [];
  const addSubtypes: string[] = [];
  const addTriggers: Ability[] = [];
  const addActivatedAbilities: ActivatedAbility[] = [];
  const single: CopyExceptions = {};
  for (const clause of clauses) {
    const quotedAbility = clause.match(/^has "#(\d+)"$/);
    if (quotedAbility !== null) {
      const inner = (quoted[Number(quotedAbility[1])] as string).replace(/\.$/, '');
      // 'it has "This creature can't be blocked."' (Cephalid Facetaker).
      if (/^(?:~|this creature) can't be blocked$/i.test(inner)) {
        single.cantBeBlocked = true;
        continue;
      }
      // "it has \"When this creature becomes the target of a spell or ability, sacrifice it.\""
      // (Phantasmal Image): a triggered ability, read in its printed casing.
      const at = card.oracleText.toLowerCase().indexOf(inner);
      const printed =
        at < 0
          ? inner.replace(/\{[^}]+\}/g, (symbol) => symbol.toUpperCase())
          : card.oracleText.slice(at, at + inner.length);
      if (!/^(?:when|whenever|at) /i.test(printed)) {
        // 'it has "{U}{B}, {T}: Destroy target creature with the same name as this creature."'
        const activated = readers.activated?.(printed) ?? null;
        if (activated === null) return null;
        // An untargeted ability that adds mana is a mana ability (CR 605.1a), which never uses the
        // stack; a copy's added abilities are activated only as stack abilities.
        if (
          activated.ability.targets.length === 0 &&
          activated.ability.effects.some((effect) => effect.op === 'addMana')
        )
          return null;
        addActivatedAbilities.push(activated);
        continue;
      }
      // "At the beginning of the end step, sacrifice this token." (Electroduplicate): the ability
      // is the creature's own, whatever kind of card printed it.
      const holder = { ...card, types: ['Creature'] };
      const abilities =
        parseTriggerLine(printed.replace(/\bthis token\b/g, 'this creature'), holder)?.map(
          (parsed) => ({ ...parsed, description: printed }),
        ) ?? null;
      if (abilities === null || abilities.length !== 1) return null;
      const [ability] = abilities;
      if (ability === undefined || ability.kind !== 'triggered') return null;
      addTriggers.push(ability);
      continue;
    }
    if (clause === 'its name is ~') {
      single.nameOverride = card.name;
      continue;
    }
    if (clause === 'has this ability') {
      single.hasThisAbility = true;
      continue;
    }
    if (clause === 'has myriad') {
      addTriggers.push(myriadAbility());
      continue;
    }
    const size = clause.match(/^is (\d+)\/(\d+)$/);
    if (size !== null) {
      single.power = Number(size[1]);
      single.toughness = Number(size[2]);
      continue;
    }
    const types = clause.match(/^is (?:an? )?(.+) in addition to its other types$/);
    if (types !== null) {
      // "it's a Shapeshifter Rogue in addition to its other types" (Glasspool Mimic), "a Synth
      // artifact creature …" (Synth Infiltrator): card types and creature types alike.
      for (const word of (types[1] as string).split(/ and | /)) {
        const type = CARD_TYPES[word];
        const subtype = type === undefined ? resolveSubtype(word, card) : null;
        if (word === 'legendary') addSupertypes.push('Legendary');
        else if (type !== undefined) addTypes.push(type);
        else if (subtype !== null) addSubtypes.push(subtype);
        else return null;
      }
      continue;
    }
    if (clause === "isn't legendary") {
      removeSupertypes.push('Legendary');
      continue;
    }
    // "it has flying and haste" (The Jolly Balloon Man): one keyword or several.
    const has = clause.match(/^has ([a-z ]+)$/);
    const keywords = has === null ? [] : (has[1] as string).split(' and ');
    if (
      keywords.length > 0 &&
      keywords.every((keyword) => (IMPLEMENTED_KEYWORDS as readonly string[]).includes(keyword))
    ) {
      addKeywords.push(...(keywords as KeywordAbility[]));
      continue;
    }
    return null;
  }
  return {
    ...(addSubtypes.length > 0 ? { addSubtypes } : {}),
    ...(addTypes.length > 0 ? { addTypes } : {}),
    ...(addKeywords.length > 0 ? { addKeywords } : {}),
    ...(removeSupertypes.length > 0 ? { removeSupertypes } : {}),
    ...(addSupertypes.length > 0 ? { addSupertypes } : {}),
    ...(addTriggers.length > 0 ? { addTriggers } : {}),
    ...(addActivatedAbilities.length > 0 ? { addActivatedAbilities } : {}),
    ...single,
  };
}

/** "it enters with X additional +1/+1 counters on it" (Altered Ego), the copy effect's own. */
function parseEntryCounters(text: string, card: OracleCard): Record<string, number | Value> | null {
  const m = text.match(/^it enters with (\w+) additional ([^ ]+) counters? on it$/);
  if (m === null) return null;
  if (m[1] === 'x')
    return /\{X\}/.test(card.manaCost ?? '') ? { [m[2] as string]: { kind: 'xValue' } } : null;
  const count = parseAmount(m[1] as string);
  return count === null ? null : { [m[2] as string]: count };
}

/** The `entersAsCopy` replacement a line describes, or null when it is not one this reads. */
export function parseEntersAsCopy(
  lower: string,
  card: OracleCard,
  readers: QuotedAbilityReaders = {},
): EntersAsCopy | null {
  const text = lower.replace(/^[a-z' ]+ \u2014 (?=you may have )/, '');
  const temporary = text.match(BECOMES_COPY_AS_ENTERS_RE);
  const m = text.match(ENTERS_AS_COPY_RE);
  if (m === null && temporary === null) return null;
  let phrase = (temporary?.[1] ?? m?.[2]) as string;
  const except = temporary === null ? m?.[3] : temporary[2];
  // "with mana value less than or equal to the amount of mana spent to cast this creature".
  const spent = phrase.match(
    /^(.+) with mana value less than or equal to the amount of mana spent to cast (?:~|this creature)$/,
  );
  if (spent !== null) phrase = spent[1] as string;
  const inGraveyard = phrase.match(/^(.+ card) in a graveyard$/);
  const selector =
    inGraveyard === null
      ? parseCopyCandidates(phrase, card)
      : parseCardFilterPhrase(inGraveyard[1] as string, card);
  if (selector === null) return null;
  const counters = except === undefined ? null : parseEntryCounters(except, card);
  const exceptions =
    except === undefined || counters !== null ? {} : parseCopyExceptions(except, card, readers);
  // "this ability" is not one an entering copy can name.
  if (exceptions === null || exceptions.hasThisAbility === true) {
    noteSlotFailure('effect', except as string);
    return null;
  }
  const { hasThisAbility: _none, ...carried } = exceptions;
  return {
    selector,
    ...(inGraveyard === null ? {} : { from: 'graveyards' as const }),
    ...(m?.[1] === undefined ? {} : { tapped: true as const }),
    ...(temporary === null ? {} : { untilEot: true as const }),
    ...(spent === null ? {} : { maxManaValueSpent: true as const }),
    ...(counters === null ? {} : { entersWithCounters: counters }),
    ...carried,
  };
}
