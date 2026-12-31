/**
 * What a permanent becomes (CR 205.1, 613.1d-g): "becomes a 2/2 Golem artifact creature", "loses
 * all abilities and is a green Elk creature with base power and toughness 3/3", "have base power
 * and toughness X/X and gain all creature types". One predicate grammar serves both a resolving
 * effect (Mutavault, Turn to Frog) and a static ability (Lignify, Kenrith's Transformation); the
 * caller reads the subject and the duration, this module reads everything said about it.
 *
 * Returns null for any word it doesn't know, which leaves the card unmodeled.
 */

import type { Color } from '@mtg/shared';
import type { CharacteristicChange, KeywordAbility } from '../ability';
import type { ContinuousOp } from '../continuous-types';
import { CREATURE_TYPE_BY_LOWER } from '../creature-types';
import type { Value } from '../value';
import { constant } from '../value';
import { COLOR_WORDS, KEYWORD_SET } from './words';

export interface CharacteristicOpts {
  /** "X/X" is readable: the caller binds X or the ability announces it. */
  xAllowed?: boolean;
  /** Reads a quoted ability the object gains. Each change it returns stays live (CR 613.1f). */
  quoted?: (text: string) => CharacteristicChange[] | null;
  /** The card's printed text, which gives a name ("named Vitu-Ghazi") its capital letters. */
  printed?: string;
}

const CARD_TYPE_WORDS: Record<string, string> = {
  artifact: 'Artifact',
  artifacts: 'Artifact',
  creature: 'Creature',
  creatures: 'Creature',
  enchantment: 'Enchantment',
  enchantments: 'Enchantment',
};

const COLOR = '(?:white|blue|black|red|green)';
const COLORS_RE = new RegExp(`^(colorless|${COLOR}(?:(?:, and |, | and )${COLOR})*) `);

function ptValue(text: string, opts: CharacteristicOpts): Value | null {
  if (text === 'x') return opts.xAllowed === true ? { kind: 'xValue' } : null;
  return /^\d+$/.test(text) ? constant(Number(text)) : null;
}

function setPT(power: string, toughness: string, opts: CharacteristicOpts): ContinuousOp | null {
  const p = ptValue(power, opts);
  const t = ptValue(toughness, opts);
  return p === null || t === null ? null : { layer: 7, sublayer: 'b', power: p, toughness: t };
}

/** "Elf", "Elves", "Frog": a creature type in either number, or null. */
function creatureType(word: string): string | null {
  for (const candidate of [
    word,
    word.replace(/s$/, ''),
    word.replace(/ves$/, 'f'),
    word.replace(/ies$/, 'y'),
    word.replace(/es$/, ''),
  ]) {
    const type = CREATURE_TYPE_BY_LOWER.get(candidate);
    if (type !== undefined) return type;
  }
  return null;
}

interface Parsed {
  /** "Loses all abilities": applied before anything the same effect grants. */
  loses: boolean;
  types: ContinuousOp[];
  colors: ContinuousOp[];
  abilities: ContinuousOp[];
  pt: ContinuousOp[];
  quoted: CharacteristicChange[];
}

/** "flying", "trample and haste", "flying, vigilance, and all creature types", '"…"'. */
function parseGains(text: string, out: Parsed, opts: CharacteristicOpts): boolean {
  const quote = text.match(/^(?:(.+?),? and )?"(.+)"$/);
  if (quote !== null) {
    const changes = opts.quoted?.((quote[2] as string).replace(/\.$/, '')) ?? null;
    if (changes === null) return false;
    out.quoted.push(...changes);
    return quote[1] === undefined || parseGains(quote[1], out, opts);
  }
  const words = text.split(/, and |, | and /).map((word) => word.trim());
  for (const word of words) {
    if (word === 'all creature types') out.types.push({ layer: 4, addAllCreatureTypes: true });
    else if (KEYWORD_SET.has(word))
      out.abilities.push({ layer: 6, addKeyword: word as KeywordAbility });
    else return false;
  }
  return words.length > 0;
}

/**
 * "a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect that's still a land", "a
 * black Dragon with base power and toughness 4/2", "Angels in addition to their other types".
 */
function parseDescription(text: string, out: Parsed, opts: CharacteristicOpts): boolean {
  let rest = text.replace(/^an? /, '');
  let additive = false;
  // Retained types (CR 205.1b): "in addition to its other types", "that's still a land".
  const tail = rest.match(
    /^(.*?),?(?: in addition to (?:its|his|her|their) other (colors and )?(?:creature )?types| that(?:'s| are) still (?:a land|lands))$/,
  );
  if (tail !== null) {
    additive = true;
    rest = tail[1] as string;
  }
  // "… creature with haste named Vitu-Ghazi" (Awakening of Vitu-Ghazi): the name replaces its own.
  let setName: string | undefined;
  const naming = rest.match(/^(.*) named ([a-z' -]+)$/);
  if (naming !== null) {
    const at = opts.printed?.toLowerCase().indexOf(`named ${naming[2] as string}`) ?? -1;
    if (at < 0) return false;
    const from = at + 'named '.length;
    setName = opts.printed?.slice(from, from + (naming[2] as string).length);
    rest = naming[1] as string;
  }
  const withAt = rest.indexOf(' with ');
  const head = withAt < 0 ? rest : rest.slice(0, withAt);
  if (withAt >= 0) {
    let gains = rest.slice(withAt + ' with '.length);
    const base = gains.match(/^base power and (?:base )?toughness (\w+)\/(\w+)(?: and |$)/);
    if (base !== null) {
      const op = setPT(base[1] as string, base[2] as string, opts);
      if (op === null) return false;
      out.pt.push(op);
      gains = gains.slice(base[0].length);
    }
    if (gains !== '' && !parseGains(gains, out, opts)) return false;
  }
  // The named types come first: "a creature with all creature types" adds to what they set.
  const describe = (op: Extract<ContinuousOp, { layer: 4 }>): number =>
    out.types.unshift(setName === undefined ? op : { ...op, setName });

  let noun = head;
  const legendary = noun.match(/^legendary /) !== null;
  if (legendary) noun = noun.slice('legendary '.length);
  const pt = noun.match(/^(\d+|x)\/(\d+|x) /);
  if (pt !== null) {
    const op = setPT(pt[1] as string, pt[2] as string, opts);
    if (op === null || out.pt.length > 0) return false;
    out.pt.push(op);
    noun = noun.slice(pt[0].length);
  }
  const colors = `${noun} `.match(COLORS_RE);
  if (colors !== null) {
    const words = (colors[1] as string).split(/, and |, | and /);
    out.colors.push({
      layer: 5,
      setColors: words[0] === 'colorless' ? [] : words.map((word) => COLOR_WORDS[word] as Color),
      ...(tail?.[2] === undefined ? {} : { add: true as const }),
    });
    noun = noun.slice((colors[0] as string).trimEnd().length).trim();
  }
  const cardTypes: string[] = [];
  const subtypes: string[] = [];
  for (const word of noun.split(' ').filter((w) => w !== '')) {
    const cardType = CARD_TYPE_WORDS[word];
    if (cardType !== undefined) {
      cardTypes.push(cardType);
      continue;
    }
    // Creature types are printed before the card types they go with.
    const subtype = cardTypes.length > 0 ? null : creatureType(word);
    if (subtype === null) return false;
    subtypes.push(subtype);
  }
  if (cardTypes.length === 0 && subtypes.length === 0) return false;
  // "Is an artifact" that replaces the other types is not read; "becomes an artifact in addition to
  // its other types" (Liquimetal Coating) only adds one.
  if (cardTypes.length > 0 && !cardTypes.includes('Creature') && (!additive || pt !== null))
    return false;
  const supertypes = legendary ? { addSupertypes: ['Legendary'] } : {};
  if (additive) {
    describe({
      layer: 4,
      ...(cardTypes.length > 0 ? { addTypes: cardTypes } : {}),
      ...(subtypes.length > 0 ? { addSubtypes: subtypes } : {}),
      ...supertypes,
    });
  } else if (cardTypes.includes('Artifact')) {
    // CR 205.1b: "[creature types] artifact creature" keeps every other card type and subtype,
    // and replaces the creature types only when it names some.
    describe({
      layer: 4,
      addTypes: cardTypes,
      ...(subtypes.length > 0 ? { setCreatureSubtypes: subtypes } : {}),
      ...supertypes,
    });
  } else if (cardTypes.length > 0) {
    // "Is a green Elk creature": the card types and creature types are set (CR 205.1a).
    if (legendary) return false;
    describe({ layer: 4, setTypes: cardTypes, setSubtypes: subtypes });
  } else {
    // "Becomes a Frog": only the creature types are replaced (CR 205.1a).
    describe({ layer: 4, setCreatureSubtypes: subtypes, ...supertypes });
  }
  return true;
}

const VERB = '(?:loses?|has|have|gains?|becomes?|is|are|it has|it gains|it loses|it is|it becomes)';
const NEXT_PREDICATE = new RegExp(`(?:, and |, | and )(?=${VERB} )`, 'g');

/** Split "A, B, and C" into predicates at each verb, ignoring verbs inside a quoted ability. */
function splitPredicates(text: string): string[] {
  const masked = text.replace(/"[^"]*"/g, (quote) => `"${'_'.repeat(quote.length - 2)}"`);
  const out: string[] = [];
  let from = 0;
  for (const match of masked.matchAll(NEXT_PREDICATE)) {
    out.push(text.slice(from, match.index));
    from = match.index + match[0].length;
  }
  out.push(text.slice(from));
  return out;
}

/**
 * Every predicate about one subject, as layer operations in the order they apply. A plain keyword
 * grant alone is refused: "gains flying" has its own readings, and only a sentence that changes
 * types, base power and toughness, or takes abilities away belongs here.
 */
export function parseCharacteristicPredicates(
  text: string,
  opts: CharacteristicOpts = {},
): CharacteristicChange[] | null {
  const out: Parsed = { loses: false, types: [], colors: [], abilities: [], pt: [], quoted: [] };
  let creatureNamed = false;
  for (const raw of splitPredicates(text)) {
    const predicate = raw.replace(/^it /, '');
    if (/^loses? all (?:other )?abilities$/.test(predicate)) {
      out.loses = true;
      continue;
    }
    const base = predicate.match(/^(?:has|have) base power and (?:base )?toughness (\w+)\/(\w+)$/);
    if (base !== null) {
      const op = setPT(base[1] as string, base[2] as string, opts);
      if (op === null || out.pt.length > 0) return null;
      out.pt.push(op);
      continue;
    }
    // "Has base power and base toughness each equal to its mana value" (Starfield of Nyx).
    if (
      /^(?:has|have) base power and base toughness each equal to its mana value$/.test(predicate)
    ) {
      if (out.pt.length > 0) return null;
      const itsManaValue: Value = { kind: 'manaValueOfAffected' };
      out.pt.push({ layer: 7, sublayer: 'b', power: itsManaValue, toughness: itsManaValue });
      continue;
    }
    if (predicate === 'is goaded') {
      out.abilities.push({ layer: 6, addGoad: true });
      continue;
    }
    const gains = predicate.match(/^(?:gains?|has|have) (.+)$/);
    if (gains !== null) {
      if (!parseGains(gains[1] as string, out, opts)) return null;
      continue;
    }
    const becomes = predicate.match(/^(?:becomes?|is|are) (.+)$/);
    if (becomes === null || creatureNamed) return null;
    creatureNamed = true;
    if (!parseDescription(becomes[1] as string, out, opts)) return null;
  }
  if (!out.loses && !creatureNamed && out.pt.length === 0 && out.types.length === 0) return null;
  const ops: ContinuousOp[] = [
    ...out.types,
    ...out.colors,
    ...(out.loses ? [{ layer: 6 as const, loseAllAbilities: true as const }] : []),
    ...out.abilities,
    ...out.pt,
  ];
  return [...ops.map((op) => ({ op })), ...out.quoted];
}
