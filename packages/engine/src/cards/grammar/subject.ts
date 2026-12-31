/**
 * Subject, target and filter phrases for the card grammar (ADR 0038): the noun phrases that pick
 * out objects. "creatures you control", "a Dragon you control", "target nonland permanent",
 * "a basic land card", "an instant or sorcery spell". Each parser returns a `Selector` (or a
 * target slot) or null, and null leaves the card unmodeled.
 */

import { CREATURE_TYPE_BY_LOWER } from '../creature-types';
import type { Color, OracleCard } from '@mtg/shared';
import type { KeywordAbility, TargetKind, TargetSpec } from '../ability';
import {
  CARD_TYPE_PLURALS,
  CARD_TYPE_SINGULARS,
  COLOR_WORDS,
  KEYWORD_SET,
  LAND_SUBTYPES,
  resolveSubtype,
  titleCase,
} from './words';
import type { Selector } from '../selector';
import {
  CHOSEN_SUBTYPE,
  IS_ENCHANTED,
  IS_EQUIPPED,
  IS_MONOCOLORED,
  IS_MULTICOLORED,
  IS_COLORLESS,
  IS_COMMANDER,
  HAS_ANY_COUNTER,
  IS_TOKEN,
  NONLAND,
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
  powerAtLeast,
  powerAtMost,
  toughnessAtLeast,
  withKeyword,
} from '../selector';
import { PERMANENT_CARD_TYPES } from '../definition';
import { noteSlotFailure } from './diagnostics';

/**
 * Allocates a target slot of the given kind and returns its index (ADR 0004). `filter` further
 * restricts a zone-qualified kind (`cardInGraveyard`) — "target Dragon permanent card".
 */
export type SlotAllocator = (
  kind: TargetKind,
  filter?: Selector,
  controller?: TargetSpec['controller'],
  graveyardOwnerScope?: TargetSpec['graveyardOwnerScope'],
  /** What else a stack target must be ("target activated or triggered ability"). */
  extra?: Pick<
    TargetSpec,
    | 'stackKind'
    | 'orSpell'
    | 'spellTargets'
    | 'stackSource'
    | 'differentFromSlots'
    | 'manaValueAtMost'
  >,
) => number;

/**
 * Allocates a variable-COUNT target slot ("up to two other targets", "any number of target
 * creatures") and returns its index. Only offered where a variable count actually means
 * something — inside a triggered ability's own target list (`parseTriggerLine`) — because a
 * cast spell's targets are all chosen in the same option-menu step {X} already uses, which has
 * no room for a decision sequence.
 */
export type CountSlotAllocator = (
  kind: TargetKind,
  count: { min: number; max: number },
  controller?: TargetSpec['controller'],
  filter?: Selector,
  /** "For each opponent, … up to one target … that player controls": a `perPlayer` slot. */
  extra?: Pick<
    TargetSpec,
    | 'perPlayer'
    | 'xTargets'
    | 'shareCreatureType'
    | 'differentControllers'
    | 'differentFromSlots'
    | 'totalPowerAtMost'
    | 'totalManaValueAtMost'
    | 'differentManaValues'
    | 'sharePermanentType'
    | 'differentNames'
    | 'equalToughness'
    | 'graveyardOwnerScope'
  >,
) => number;

/**
 * The noun phrase after "target" → a `TargetKind`. Returns null for anything unlisted so the
 * card stays unmodeled rather than being silently retargeted at the wrong thing.
 */
export const TARGET_NOUNS: Record<string, TargetKind> = {
  creature: 'creature',
  artifact: 'artifact',
  enchantment: 'enchantment',
  land: 'land',
  planeswalker: 'planeswalker',
  permanent: 'permanent',
  'nonland permanent': 'nonlandPermanent',
  'artifact or enchantment': 'artifactOrEnchantment',
  'artifact, enchantment, or planeswalker': 'artifactEnchantmentOrPlaneswalker',
  player: 'player',
  opponent: 'player',
};

/**
 * "Artifact, creature, or planeswalker" / "creature or enchantment" — an arbitrary permanent-type
 * alternation that `TARGET_NOUNS` doesn't special-case. Rather than adding a new `TargetKind`
 * literal (and a new `permanentMatchesKind` branch) for every combination removal spells happen
 * to print — Bedevil, Mortify, Putrefy, Despark's "with mana value N or greater" restriction all
 * want a different subset — this composes the general `permanent` kind (matches everything) with
 * an `anyOf(ofType(...))` filter, which the target-legality code already applies on top of any
 * kind. Two or more comma/"or"-separated single-word type nouns, each a known permanent type;
 * anything else (a card name, a qualifier, a single noun already in `TARGET_NOUNS`) returns null.
 */
export const PERMANENT_TYPE_NOUNS: Record<string, string> = {
  creature: 'Creature',
  artifact: 'Artifact',
  enchantment: 'Enchantment',
  land: 'Land',
  planeswalker: 'Planeswalker',
  battle: 'Battle',
};

/** Sentinel for "whenever you cast **a spell**" — no filter at all, which is not the same as an
 * unparseable one. Compared by identity, never matched against anything. */
export const ANY_SPELL: Selector = { kind: 'type', value: '*any spell*' };

/**
 * Parse the subject of an anthem — "other Elves you control", "creatures your opponents
 * control" — into a `Selector`. Returns null when any part is unrecognized.
 */
function parseSubjectUntraced(phrase: string, card: OracleCard): Selector | null {
  const parts: Selector[] = [];
  let noun = phrase;

  // "Equipped creature has haste" / "Enchanted creature gets +2/+2" — the subject is whatever
  // the source is currently attached to, which is a relation, not a characteristic. The whole
  // phrase must be that one noun: a lazy anthem match hands over subjects like "enchanted
  // creature can't be blocked and" or "enchanted creature gets +1/+1 for each plains you control
  // and", and reading those as the attached creature silently dropped everything but the trailing
  // keywords (Whispersilk Cloak, Ethereal Armor, On Serra's Wings).
  if (
    /^(equipped|enchanted|fortified) (creature|permanent|land|artifact|enchantment|planeswalker|battle|plains|island|swamp|mountain|forest)$/.test(
      noun,
    )
  )
    return { kind: 'attachedToSource' };
  // "Equipped creatures you control get +1/+1" (Kemba), "Enchanted creatures you control have
  // shroud" (Greater Auramancy): every creature of yours with an Equipment/Aura attached, not
  // the thing this source is attached to.
  {
    const m = noun.match(/^(equipped|enchanted) (creatures you control)$/);
    if (m !== null) {
      const rest = parseSubjectUntraced(m[2] as string, card);
      return rest === null ? null : allOf(m[1] === 'equipped' ? IS_EQUIPPED : IS_ENCHANTED, rest);
    }
  }
  if (/^(equipped|enchanted|fortified) /.test(noun)) return null;

  // "Each Fungus and Saproling you control" (Brightcap Badger): either tribe.
  {
    const m = noun.match(/^each ([a-z]+) and ([a-z]+) you control$/);
    const tribes = m === null ? [] : [m[1], m[2]].map((tribe) => resolveSubtype(tribe!, card));
    if (m !== null && tribes.every((tribe) => tribe !== null))
      return allOf(anyOf(...tribes.map((tribe) => ofSubtype(tribe as string))), YOURS);
  }
  if (noun.startsWith('each ')) noun = noun.slice('each '.length);
  // "All Sliver creatures get +1/+1" (Muscle Sliver): "all" adds nothing to the subject.
  if (noun.startsWith('all ')) noun = noun.slice('all '.length);

  // "Commander creatures you own have …" (Inspiring Leader and the other Backgrounds, CR 903.3):
  // your commanders that are creatures, wherever control has gone.
  if (noun === 'commander creatures you own')
    return allOf({ kind: 'isCommander' }, ofType('Creature'), { kind: 'owner', who: 'you' });
  // "Commander creatures you control get +2/+2 and have indestructible" (Bastion Protector):
  // control, not ownership, so a commander of yours an opponent took loses it and an opponent's
  // commander you took gains it.
  if (noun === 'commander creatures you control')
    return allOf({ kind: 'isCommander' }, ofType('Creature'), YOURS);
  // "Commanders you control" (Vexilus Praetor): a planeswalker commander counts too.
  if (noun === 'commanders you control') return allOf({ kind: 'isCommander' }, YOURS);
  // "creatures that are enchanted by an Aura you control" (Killian, Decisive Mentor).
  const enchantedByYours = noun.match(/^(.+) that are enchanted by (?:an aura|auras) you control$/);
  if (enchantedByYours !== null) {
    parts.push({ kind: 'enchantedByAuraYouControl' });
    noun = enchantedByYours[1] as string;
  }
  // "Unblocked attacking Ninjas you control" (Throatseeker): an unblocked creature is attacking.
  if (noun.startsWith('unblocked attacking ')) {
    parts.push({ kind: 'combatRole', role: 'unblocked' });
    noun = noun.slice('unblocked attacking '.length);
  }
  const combat = noun.match(/^(attacking|blocking) (.+)$/);
  if (combat !== null) {
    parts.push({ kind: 'combatRole', role: combat[1] as 'attacking' | 'blocking' });
    noun = combat[2] as string;
  }
  if (noun.startsWith('other ')) {
    parts.push(OTHER);
    noun = noun.slice('other '.length);
  }
  // "Other tapped creatures you control have indestructible" (Adept Watershaper).
  const tapStatus = noun.match(/^(un)?tapped (.+)$/);
  if (tapStatus !== null) {
    parts.push(tapStatus[1] === undefined ? { kind: 'tapped' } : not({ kind: 'tapped' }));
    noun = tapStatus[2] as string;
  }
  // "Nontoken creatures you control have riot" (Rhythm of the Wild) — the plural counterpart
  // to `parseTriggerSubject`'s "another nontoken Dragon you control" (Miirym).
  if (noun.startsWith('nontoken ')) {
    parts.push(not(IS_TOKEN));
    noun = noun.slice('nontoken '.length);
  }
  const attackingEventPlayer = noun.match(/^(.+) attacking that player$/);
  if (attackingEventPlayer !== null) {
    parts.push({ kind: 'attackingEventPlayer' });
    noun = attackingEventPlayer[1] as string;
  }
  const powerClause = noun.match(/^(.+) with power (\d+) or (greater|less)$/);
  if (powerClause !== null) {
    const power = Number(powerClause[2]);
    parts.push(powerClause[3] === 'less' ? { kind: 'powerAtMost', n: power } : powerAtLeast(power));
    noun = powerClause[1] as string;
  }

  // "each creature other than Massacre Girl": the same as "each other creature".
  const otherThanSelf = noun.match(/^(.+) other than (?:~|this creature)$/);
  if (otherThanSelf !== null) {
    parts.push(OTHER);
    noun = otherThanSelf[1] as string;
  }

  // "each other creature you control that's a token or a Rabbit" (Finneas, Ace Archer).
  const tokenOrType = noun.match(/^(.+?) that's a token or an? ([a-z]+)$/);
  if (tokenOrType !== null) {
    parts.push(anyOf(IS_TOKEN, ofSubtype(titleCase(tokenOrType[2] as string))));
    noun = tokenOrType[1] as string;
  }

  // "Creatures you control OF THE CHOSEN TYPE get +1/+1" (Patchwork Banner) - the type was named
  // as the source entered (`entersChoosingOption`). Stripped before the "you control" suffix
  // below, because it is printed AFTER it.
  const chosenTypeClause = noun.match(/^(.+) of the chosen type$/);
  // "Destroy all creatures that aren't of the chosen type" (Kindred Dominance).
  const notChosenTypeClause = noun.match(/^(.+) that (?:aren't|are not) of the chosen type$/i);
  if (notChosenTypeClause !== null) {
    parts.push(not(CHOSEN_SUBTYPE));
    noun = notChosenTypeClause[1] as string;
  } else if (chosenTypeClause !== null) {
    parts.push(CHOSEN_SUBTYPE);
    noun = chosenTypeClause[1] as string;
  }

  for (const [suffix, who] of [
    [' you control', YOURS],
    [' your opponents control', OPPONENTS],
  ] as const) {
    if (noun.endsWith(suffix)) {
      parts.push(who);
      noun = noun.slice(0, -suffix.length);
      break;
    }
  }

  // "each Elf on the battlefield" (Wellwisher): every player's, which is what no controller says.
  if (noun.endsWith(' on the battlefield')) noun = noun.slice(0, -' on the battlefield'.length);
  if (noun.startsWith('colorless ')) {
    parts.push({ kind: 'isColorless' });
    noun = noun.slice('colorless '.length);
  }
  if (noun.startsWith('multicolored ')) {
    parts.push(IS_MULTICOLORED);
    noun = noun.slice('multicolored '.length);
  }
  if (noun.startsWith('nonlegendary ')) {
    parts.push(not(ofSupertype('Legendary')));
    noun = noun.slice('nonlegendary '.length);
  }
  if (noun.startsWith('nonbasic ')) {
    parts.push(not(ofSupertype('Basic')));
    noun = noun.slice('nonbasic '.length);
  }

  const colorMatch = noun.match(/^(white|blue|black|red|green) (.+)$/);
  if (colorMatch !== null) {
    parts.push(ofColor(COLOR_WORDS[colorMatch[1] as string] as Color));
    noun = colorMatch[2] as string;
  }

  // "legendary creatures you control" (Boseiju's discount, Kindred Discovery-style anthems) -
  // a SUPERTYPE adjective, read the same way as the color adjective above. CR 205.4a's list;
  // "World" is included for completeness even though nothing in the pool prints it.
  const supertypeMatch = noun.match(/^(basic|legendary|snow|world) (.+)$/);
  if (supertypeMatch !== null) {
    parts.push(ofSupertype(titleCase(supertypeMatch[1] as string)));
    noun = supertypeMatch[2] as string;
  }

  // "other creatures you control with base power and toughness 1/1" (Bess, Soul Nourisher).
  const baseClause = noun.match(/^(.+) with base power and toughness (\d+)\/(\d+)$/);
  if (baseClause !== null) {
    parts.push({
      kind: 'basePowerToughness',
      power: Number(baseClause[2]),
      toughness: Number(baseClause[3]),
    });
    noun = baseClause[1] as string;
    for (const [suffix, who] of [
      [' you control', YOURS],
      [' your opponents control', OPPONENTS],
    ] as const) {
      if (noun.endsWith(suffix)) {
        parts.push(who);
        noun = noun.slice(0, -suffix.length);
        break;
      }
    }
  }

  // "creatures you control each with power greater than its base power" (Kutzil).
  const aboveBase = noun.match(
    /^(.+?) (?:each )?with power greater than (?:its|their) base power$/,
  );
  if (aboveBase !== null) {
    parts.push({ kind: 'powerGreaterThanBase' });
    noun = aboveBase[1] as string;
    for (const [suffix, who] of [
      [' you control', YOURS],
      [' your opponents control', OPPONENTS],
    ] as const) {
      if (noun.endsWith(suffix)) {
        parts.push(who);
        noun = noun.slice(0, -suffix.length);
        break;
      }
    }
  }

  const counterClause = noun.match(/^(.+) with (?:a )?\+1\/\+1 counter on it$/);
  if (counterClause !== null) {
    // The printed subject names the counter KIND. "Any counter" would pull in -1/-1, stun and
    // charge counters, which is a different (and strictly larger) set of creatures.
    parts.push(hasCounter('+1/+1'));
    noun = counterClause[1] as string;
    for (const [suffix, who] of [
      [' you control', YOURS],
      [' your opponents control', OPPONENTS],
    ] as const) {
      if (noun.endsWith(suffix)) {
        parts.push(who);
        noun = noun.slice(0, -suffix.length);
        break;
      }
    }
  }

  // "Other creatures you control with flying get +1/+1" (Empyrean Eagle, Alela): a keyword the
  // creature has. Only an effect in layer 6 or 7 may use it as its affected set
  // (`selectorIsEventOnlyInLayer`).
  const keywordClause = noun.match(/^(.+) with(out)? ([a-z ]+)$/);
  if (keywordClause !== null && KEYWORD_SET.has(keywordClause[3] as string)) {
    const leaf = withKeyword(keywordClause[3] as string);
    parts.push(keywordClause[2] === undefined ? leaf : not(leaf));
    noun = keywordClause[1] as string;
    for (const [suffix, who] of [
      [' you control', YOURS],
      [' your opponents control', OPPONENTS],
    ] as const) {
      if (noun.endsWith(suffix)) {
        parts.push(who);
        noun = noun.slice(0, -suffix.length);
        break;
      }
    }
  }

  // "Creatures with no abilities get +2/+2" (Muraganda Petroglyphs). Like a keyword, only a layer 7
  // effect may use it as its affected set.
  const abilityless = noun.match(/^(creatures) with no abilities$/);
  if (abilityless !== null) {
    parts.push({ kind: 'hasNoAbilities' });
    noun = abilityless[1] as string;
  }

  // "creature tokens" is an intersection too: the token status is not a subtype. Keep it in
  // the shared subject grammar so activated effects such as "Creature tokens you control gain
  // indestructible" compose with the same selector used by anthems and triggers.
  const tokenType = noun.match(/^(?:(creature|artifact|enchantment|land|planeswalker) )?tokens$/);
  if (tokenType !== null) {
    parts.push(IS_TOKEN);
    if (tokenType[1] !== undefined) parts.push(ofType(titleCase(tokenType[1] as string)));
    noun = 'permanents';
  }

  // "artifact creatures" is an intersection of card types, not a creature subtype named
  // Artifact. Treating it as a subtype would either reject the line or silently match nothing.
  const compoundTypes = noun.match(/^(artifact|enchantment) (creatures|artifacts|enchantments)$/);
  // "non-Human creatures you control" (Return of the Wildspeaker) — a negated tribe, the plural
  // counterpart to the mass-destroy grammar's own "non-Dragon creatures" (which reads the tribe
  // out by hand rather than sharing this function; see the "destroy all non-X creatures" rule).
  const negatedTribe = noun.match(
    /^non-(.+?) (creatures|artifacts|enchantments|lands|planeswalkers)$/,
  );
  if (compoundTypes !== null) {
    parts.push(ofType(titleCase(compoundTypes[1] as string)));
    parts.push(ofType(CARD_TYPE_PLURALS[compoundTypes[2] as string] as string));
  } else if (negatedTribe !== null) {
    const subtype = resolveSubtype(negatedTribe[1] as string, card);
    if (subtype === null) return null;
    parts.push(not(ofSubtype(subtype)));
    parts.push(ofType(CARD_TYPE_PLURALS[negatedTribe[2] as string] as string));
  } else if (noun === 'nonland permanents') {
    // "destroy all nonland permanents your opponents control" (Ruinous Ultimatum) — the plural
    // counterpart to `TARGET_NOUNS`'s singular `nonlandPermanent`. Not a tribe or a card type, so
    // it needs its own bare-noun case rather than falling through to `resolveSubtype`.
    parts.push(NONLAND);
  } else {
    const bareType = CARD_TYPE_PLURALS[noun];
    const singularType = Object.entries(CARD_TYPE_PLURALS).find(
      ([, type]) => type.toLowerCase() === noun,
    )?.[1];
    if (bareType !== undefined) {
      parts.push(ofType(bareType));
    } else if (singularType !== undefined) {
      parts.push(ofType(singularType));
    } else if (noun !== 'permanents' && !(noun === 'permanent' && parts.length > 0)) {
      // Either a bare tribe ("elves") or a tribe plus a card type ("elf creatures").
      const m = noun.match(
        /^(.+) (creature|creatures|artifact|artifacts|enchantment|enchantments|land|lands|planeswalker|planeswalkers)$/,
      );
      const subtype = resolveSubtype(m?.[1] ?? noun, card);
      if (subtype === null) return null;
      parts.push(ofSubtype(subtype));
      if (m !== null)
        parts.push(ofType(CARD_TYPE_PLURALS[m[2] as string] ?? titleCase(m[2] as string)));
    }
  }

  if (parts.length === 0) return null;
  return parts.length === 1 ? (parts[0] as Selector) : allOf(...parts);
}

/**
 * The subject of an object trigger — "a Dragon you control", "another creature you control
 * with power 4 or greater" — as a `Selector`. The singular counterpart to `parseSubject`,
 * which reads the plural noun phrases anthems use.
 *
 * Returns null for anything unrecognized, leaving the card unmodeled: a trigger with a subject
 * that silently matches nothing would never fire, which is a misplay every game.
 */
/** Adjectives of a trigger subject that no card type or subtype covers. */
const QUALIFIERS: Record<string, Selector> = {
  historic: anyOf(ofType('Artifact'), ofSupertype('Legendary'), ofSubtype('Saga')),
  modified: { kind: 'isModified' },
  nonbasic: not(ofSupertype('Basic')),
  snow: ofSupertype('Snow'),
};

/** "Outlaw" (CR 700.12): an Assassin, Mercenary, Pirate, Rogue, or Warlock. */
export const OUTLAW: Selector = anyOf(
  ...['Assassin', 'Mercenary', 'Pirate', 'Rogue', 'Warlock'].map((subtype) => ofSubtype(subtype)),
);

function parseTriggerSubjectUntraced(phrase: string, card: OracleCard): Selector | null {
  // "a creature you control with a counter on it" (Yathan Tombguard): a counter of any kind.
  const countered = phrase.match(/^(.+) with a counter on it$/);
  if (countered !== null) {
    const rest = parseTriggerSubject(countered[1] as string, card);
    return rest === null ? null : allOf(rest, HAS_ANY_COUNTER);
  }
  // Aura/Equipment combat triggers refer to the permanent attached to this source.
  if (/^(equipped|enchanted) creature$/.test(phrase)) return { kind: 'attachedToSource' };
  // "Whenever a creature you control of the chosen type enters or attacks" (Kindred Discovery):
  // the type the source chose as it entered (`entersChoosingOption`).
  {
    const chosen =
      phrase.match(/^(.+?)( you control)? of the chosen type$/) ??
      phrase.match(/^(.+?) of the chosen type( you control)$/);
    if (chosen !== null) {
      const rest = parseTriggerSubject(`${chosen[1] as string}${chosen[2] ?? ''}`, card);
      return rest === null ? null : allOf(rest, CHOSEN_SUBTYPE);
    }
  }
  // "This creature or another creature with the same name" (Pirated Copy).
  if (/^(?:~|this creature) or another creature with the same name$/.test(phrase))
    return allOf(ofType('Creature'), { kind: 'sameNameAsSource' });
  const selfOrOther = phrase.match(
    /^(?:~|this (?:creature|artifact|enchantment|land|permanent)) or another (.+)$/,
  );
  if (selfOrOther !== null) {
    const rest = parseTriggerSubject('another ' + selfOrOther[1], card);
    if (rest !== null) {
      return anyOf(SELF, rest);
    }
  }
  // "Whenever your commander enters or attacks" (Tome of Legends): a commander you own, whoever
  // controls it now (CR 903.3: the designation belongs to the owner's card). "A commander you
  // control" (Norn's Choirmaster) is any commander under your control (CR 903.3d).
  if (phrase === 'your commander')
    return allOf({ kind: 'isCommander' }, { kind: 'owner', who: 'you' });
  if (phrase === 'a commander you control') return allOf({ kind: 'isCommander' }, YOURS);
  const parts: Selector[] = [];
  let noun = phrase;

  if (noun.startsWith('another ')) {
    parts.push(OTHER);
    noun = noun.slice('another '.length);
  } else {
    noun = noun.replace(/^an? /, '');
  }

  // "Whenever a Samurai or Warrior you control attacks alone" (Raiyuu): either of two tribes.
  {
    const m = noun.match(/^([a-z-]+) or ([a-z-]+)( you control| an opponent controls)?$/);
    if (m !== null) {
      const first = resolveSubtype(titleCase(m[1] as string), card);
      const second = resolveSubtype(titleCase(m[2] as string), card);
      if (first !== null && second !== null) {
        parts.push(anyOf(ofSubtype(first), ofSubtype(second)));
        if (m[3] === ' you control') parts.push(YOURS);
        else if (m[3] !== undefined) parts.push(OPPONENTS);
        return parts.length === 1 ? (parts[0] as Selector) : allOf(...parts);
      }
    }
  }

  // "a Kraken, Leviathan, Octopus, or Serpent you control" (Spawning Kraken): any of the tribes.
  {
    const m = noun.match(/^((?:[a-z-]+, )+or [a-z-]+)( you control| an opponent controls)?$/);
    const tribes = m === null ? [] : (m[1] as string).split(/, or |, /);
    const subtypes = tribes.map((tribe) => resolveSubtype(titleCase(tribe), card));
    if (m !== null && subtypes.every((subtype) => subtype !== null)) {
      parts.push(anyOf(...subtypes.map((subtype) => ofSubtype(subtype as string))));
      if (m[2] === ' you control') parts.push(YOURS);
      else if (m[2] !== undefined) parts.push(OPPONENTS);
      return parts.length === 1 ? (parts[0] as Selector) : allOf(...parts);
    }
  }

  // "Whenever an equipped creature you control dies" (Stone Haven Outfitter): any of them, unlike
  // "equipped creature" alone, which is the one this Equipment is attached to.
  if (/^(?:an|another) equipped creature you control/.test(phrase)) {
    parts.push(IS_EQUIPPED);
    noun = noun.replace(/^equipped /, '');
  }
  // "an attacking modified creature you control" (Goro-Goro, Disciple of Ryusei).
  if (noun.startsWith('attacking modified ')) {
    parts.push({ kind: 'combatRole', role: 'attacking' });
    noun = noun.slice('attacking '.length);
  }
  // "a **historic** creature you control" (Aya of Alexandria, CR 700.6), "a **modified** creature
  // you control" (SP//dr, CR 700.9), "a **nonbasic** land" (Spectrum Sentinel), "another **snow**
  // permanent" (Iceberg Cancrix).
  {
    const m = noun.match(/^(historic|modified|nonbasic|snow) (.+)$/);
    if (m !== null) {
      parts.push(QUALIFIERS[m[1] as string] as Selector);
      noun = m[2] as string;
    }
  }
  // "a creature you control with power equal to its toughness" (Symmetry Matrix).
  if (noun.endsWith(' with power equal to its toughness')) {
    parts.push({ kind: 'powerEqualsToughness' });
    noun = noun.slice(0, -' with power equal to its toughness'.length);
  }

  // "Whenever an enchanted creature dies" (Hateful Eidolon): any creature with an Aura attached,
  // read off the leaving creature's last-known facts.
  if (noun === 'enchanted creature') {
    parts.push(IS_ENCHANTED);
    noun = 'creature';
  }
  // "another **nontoken** Dragon you control" (Miirym). Sits between "another" and the tribe.
  if (noun.startsWith('nontoken ')) {
    parts.push(not(IS_TOKEN));
    noun = noun.slice('nontoken '.length);
  }
  // "a **nonland** creature you control" (Beifong's Bounty Hunters): one negated card type.
  {
    const m = noun.match(/^non(land|creature|artifact|enchantment) (.+)$/);
    const type = m === null ? undefined : CARD_TYPE_SINGULARS[m[1] as string];
    // "A nonartifact permanent you control" (Cloudstone Curio); nonland permanents are read below.
    const permanent = m !== null && m[1] !== 'land' && /^permanent\b/.test(m[2] as string);
    if (m !== null && type !== undefined && (permanent || !/^permanents?\b/.test(m[2] as string))) {
      parts.push(not(ofType(type)));
      noun = m[2] as string;
    }
  }
  // "another **non-Hydra** creature you control" (Hydra Trainer's kin): a hyphenated negated tribe.
  {
    const m = noun.match(/^non-([a-z]+) (.+)$/);
    if (m !== null) {
      const subtype = resolveSubtype(titleCase(m[1] as string), card);
      if (subtype === null) return null;
      parts.push(not(ofSubtype(subtype)));
      noun = m[2] as string;
    }
  }
  // "another **black** creature you control" (Bastion of Remembrance's kin): one color word the
  // subject has as the event happens (last-known for a leaving creature, CR 603.10a).
  {
    const m = noun.match(/^(white|blue|black|red|green) (.+)$/);
    if (m !== null && COLOR_WORDS[m[1] as string] !== undefined) {
      parts.push(ofColor(COLOR_WORDS[m[1] as string] as Color));
      noun = m[2] as string;
    }
  }

  // "Whenever a 1/1 creature you control enters" (Sword of the Meek): exactly those numbers, as
  // the event sees them.
  const sizeMatch = noun.match(/^(\d+)\/(\d+) (.*creature.*)$/);
  if (sizeMatch !== null) {
    const power = Number(sizeMatch[1]);
    const toughness = Number(sizeMatch[2]);
    parts.push(powerAtLeast(power), powerAtMost(power), toughnessAtLeast(toughness), {
      kind: 'toughnessAtMost',
      n: toughness,
    });
    noun = sizeMatch[3] as string;
  }
  // "…with power 4 or greater" is the outermost clause, so it comes off before the control
  // suffix it wraps. Event-only — see `powerAtLeast` in `cards/selector.ts`.
  // "…with power 2 or less" (Raid Bombardment) is the same event-time check, bounded above.
  const powerMatch = noun.match(/^(.+) with power (\d+) or (greater|less)$/);
  if (powerMatch !== null) {
    parts.push(
      powerMatch[3] === 'less'
        ? powerAtMost(Number(powerMatch[2]))
        : powerAtLeast(Number(powerMatch[2])),
    );
    noun = powerMatch[1] as string;
  }
  // "Whenever a creature you control with power or toughness 1 or less dies" (Arnyn).
  const eitherMatch = noun.match(/^(.+) with power or toughness (\d+) or (greater|less)$/);
  if (eitherMatch !== null) {
    parts.push(powerOrToughness(Number(eitherMatch[2]), eitherMatch[3] as string));
    noun = eitherMatch[1] as string;
  }
  // "Whenever a creature you control with toughness 4 or greater dies" (Ulvenwald Observer): the
  // same event-time check on toughness, last-known for a leaving creature (CR 603.10a).
  const toughnessMatch = noun.match(/^(.+) with toughness (\d+) or (greater|less)$/);
  if (toughnessMatch !== null) {
    const n = Number(toughnessMatch[2]);
    parts.push(toughnessMatch[3] === 'less' ? { kind: 'toughnessAtMost', n } : toughnessAtLeast(n));
    noun = toughnessMatch[1] as string;
  }
  // "Whenever a creature you control with defender blocks" (Perimeter Captain), "… with flying
  // attacks": one keyword the subject has as the event happens.
  // "Whenever a creature you control without flying dies" (Luminous Broodmoth) is the negation.
  const keywordMatch = noun.match(/^(.+) (with|without) ([a-z]+)$/);
  if (keywordMatch !== null && KEYWORD_SET.has(keywordMatch[3] as string)) {
    const has = withKeyword(keywordMatch[3] as string);
    parts.push(keywordMatch[2] === 'with' ? has : { kind: 'not', of: has });
    noun = keywordMatch[1] as string;
  }

  // "a creature you control with a +1/+1 counter on it" (The Ooze): the named counter kind, read
  // off the subject as the event saw it — a leaving creature's last-known counters (CR 603.10a).
  const counterMatch = noun.match(/^(.+) with an? ([+-]\d+\/[+-]\d+) counter on it$/);
  if (counterMatch !== null) {
    parts.push(hasCounter(counterMatch[2] as string));
    noun = counterMatch[1] as string;
  }

  for (const [suffix, who] of [
    [' you control', YOURS],
    [' an opponent controls', OPPONENTS],
    [' your opponents control', OPPONENTS],
  ] as const) {
    if (noun.endsWith(suffix)) {
      parts.push(who);
      noun = noun.slice(0, -suffix.length);
      break;
    }
  }

  const tokenType = noun.match(/^(creature|artifact|enchantment|land|planeswalker)? ?tokens?$/);
  if (tokenType !== null) {
    parts.push(IS_TOKEN);
    if (tokenType[1] !== undefined)
      parts.push(ofType(CARD_TYPE_SINGULARS[tokenType[1] as string] as string));
  } else {
    const bareType = CARD_TYPE_SINGULARS[noun];
    // "Whenever an artifact or creature you control is put into a graveyard" (Agent of the Iron
    // Throne), "a creature or planeswalker": one permanent of either card type, so an artifact
    // creature is one event, not two.
    const typePair = noun.match(/^([a-z]+) or ([a-z]+)$/);
    const pairFirst = typePair === null ? undefined : CARD_TYPE_SINGULARS[typePair[1] as string];
    const pairSecond = typePair === null ? undefined : CARD_TYPE_SINGULARS[typePair[2] as string];
    if (bareType !== undefined) {
      parts.push(ofType(bareType));
    } else if (noun === 'artifact creature' || noun === 'enchantment creature') {
      // Both card types at once: "one or more nontoken artifact creatures" (Virulent Silencer).
      parts.push(ofType(noun === 'artifact creature' ? 'Artifact' : 'Enchantment'));
      parts.push(ofType('Creature'));
    } else if (pairFirst !== undefined && pairSecond !== undefined) {
      parts.push(anyOf(ofType(pairFirst), ofType(pairSecond)));
    } else if (noun !== 'permanent') {
      // Either a bare tribe ("a Dragon") or a tribe plus a card type ("a Dragon creature").
      const m = noun.match(/^(.+) (creature|artifact|enchantment|land|planeswalker)$/);
      const tribe = m?.[1] ?? noun;
      // "An outlaw" (Vial Smasher): any of five creature types (CR 700.12).
      const subtype = tribe === 'outlaw' ? null : resolveSubtype(tribe, card);
      if (tribe === 'outlaw') parts.push(OUTLAW);
      else if (subtype === null) return null;
      else parts.push(ofSubtype(subtype));
      if (m !== null) parts.push(ofType(CARD_TYPE_SINGULARS[m[2] as string] as string));
    }
  }

  if (parts.length === 0) return null;
  return parts.length === 1 ? (parts[0] as Selector) : allOf(...parts);
}

/**
 * The subject of a mass effect — "each creature without flying", "each Dragon you control".
 * Plural `parseSubject` with a singular head, plus the keyword clause only mass effects use.
 */
function parseMassSubjectUntraced(phrase: string, card: OracleCard): Selector | null {
  let noun = phrase;
  const parts: Selector[] = [];

  const enchantedClause = noun.match(/^(.+) that (?:aren't|are not) enchanted$/i);
  if (enchantedClause !== null) {
    parts.push(not(IS_ENCHANTED));
    noun = enchantedClause[1] as string;
  }

  // "exile all nonland permanents that aren't legendary" (Urza's Ruinous Blast).
  const legendaryClause = noun.match(/^(.+) that (?:aren't|are not) legendary$/i);
  if (legendaryClause !== null) {
    parts.push(not(ofSupertype('Legendary')));
    noun = legendaryClause[1] as string;
  }

  const equippedClause = noun.match(/^(.+) that (?:aren't|are not) equipped$/i);
  if (equippedClause !== null) {
    parts.push(not(IS_EQUIPPED));
    noun = equippedClause[1] as string;
  }

  const powerClause = noun.match(/^(.+) with power (\d+) or (greater|less)$/i);
  if (powerClause !== null) {
    const power = Number(powerClause[2]);
    parts.push(powerClause[3] === 'less' ? { kind: 'powerAtMost', n: power } : powerAtLeast(power));
    noun = powerClause[1] as string;
  }

  // "destroy all creatures with no counters on them" (Damning Verdict): counters of any kind.
  const noCounters = noun.match(/^(.+) with no counters on them$/i);
  if (noCounters !== null) {
    parts.push(not(HAS_ANY_COUNTER));
    noun = noCounters[1] as string;
  }

  // "put a +1/+1 counter on each creature that entered this turn" (Novijen).
  const arrived = noun.match(/^(.+) that entered this turn$/i);
  if (arrived !== null) {
    parts.push({ kind: 'enteredThisTurn' });
    noun = arrived[1] as string;
  }

  // "untap all creatures that attacked this turn" (Relentless Assault): declared as an attacker
  // this turn, by any player.
  const attacked = noun.match(/^(.+) that attacked this turn$/i);
  if (attacked !== null) {
    parts.push({ kind: 'attackedThisTurn' });
    noun = attacked[1] as string;
  }

  // "destroy all creatures you don't control" (Plague Wind): everyone else's, in any pod size.
  const notYours = noun.match(/^(.+) you don't control$/i);
  if (notYours !== null) {
    parts.push(not(YOURS));
    noun = notYours[1] as string;
  }

  // "destroy all creatures with mana value 3 or less" / "…4 or greater" (Austere Command).
  const announced = noun.match(ANNOUNCED_MANA_VALUE_RE);
  if (announced !== null) {
    parts.push(announcedManaValue(announced));
    noun = announced[1] as string;
  }
  const manaValueClause = noun.match(/^(.+) with mana value (\d+) or (less|greater)$/i);
  if (manaValueClause !== null) {
    const n = Number(manaValueClause[2]);
    parts.push(
      manaValueClause[3]?.toLowerCase() === 'less' ? manaValueAtMost(n) : manaValueAtLeast(n),
    );
    noun = manaValueClause[1] as string;
  }

  // "…without flying" / "…with flying". Event-only (see `cards/selector.ts`): safe here because
  // a resolving spell reads keywords once, after the layer pass has produced them.
  const keywordClause = noun.match(/^(.+) with(out)? ([a-z ]+)$/i);
  if (keywordClause !== null) {
    const keyword = keywordClause[3] as string;
    if (KEYWORD_SET.has(keyword)) {
      const leaf = withKeyword(keyword);
      parts.push(keywordClause[2] === undefined ? leaf : not(leaf));
      noun = keywordClause[1] as string;
    }
  }

  // "destroy all nontoken creatures" (Hour of Reckoning): tokens are spared.
  const nontoken = noun.match(/^nontoken (.+)$/i);
  if (nontoken !== null) {
    parts.push(not(IS_TOKEN));
    noun = nontoken[1] as string;
  }

  // "destroy all nonartifact, nonblack creatures" (Reiver Demon): leading negated colors, card
  // types, supertypes or tribes, possibly comma-separated, each narrowing the set. A bare
  // "non<x> permanents" is left to `parseSubject`, which reads "permanents" only with it.
  // They are appended after the noun's own selector, so a card that already read this way keeps
  // its selector order.
  const negations: Selector[] = [];
  for (;;) {
    const m = noun.match(/^(non-?[a-z]+|multicolored),? (.+)$/i);
    if (m === null || (m[1] !== 'multicolored' && /^permanents\b/.test(m[2] as string))) break;
    const qualifier = parseTargetQualifier(m[1] as string);
    if (qualifier === null) break;
    negations.push(qualifier);
    noun = m[2] as string;
  }

  // "artifacts and enchantments" is one mass-removal subject, not two independent effects.
  // Keep the alternation inside the selector so modal bullets such as Cleansing Nova remain
  // single modes and the conservative sentence splitter never sees this conjunction.
  // "artifacts, creatures, and enchantments" (Nevinyrral's Disk) is the same list with commas.
  const typeAlternation = noun.split(/,? and |, /);
  // "each artifact, creature, and enchantment" (Pernicious Deed) names them in the singular.
  const typeNames: Record<string, string> = {
    creatures: 'Creature',
    creature: 'Creature',
    artifacts: 'Artifact',
    artifact: 'Artifact',
    enchantments: 'Enchantment',
    enchantment: 'Enchantment',
    lands: 'Land',
    land: 'Land',
    planeswalkers: 'Planeswalker',
    planeswalker: 'Planeswalker',
  };
  // "creatures and Spacecraft" (Beyond the Quiet): an artifact subtype beside a card type.
  const spacecraft = noun.match(/^creatures and (spacecraft|vehicles)$/i);
  if (spacecraft !== null) {
    parts.push(
      anyOf(
        ofType('Creature'),
        ofSubtype(
          (spacecraft[1] as string).toLowerCase() === 'vehicles' ? 'Vehicle' : 'Spacecraft',
        ),
      ),
    );
    noun = 'permanents';
  }
  let compoundTypeSelected = spacecraft !== null;
  if (
    typeAlternation.length > 1 &&
    typeAlternation.every((type) => typeNames[type] !== undefined)
  ) {
    parts.push(anyOf(...typeAlternation.map((type) => ofType(typeNames[type] as string))));
    compoundTypeSelected = true;
    noun = 'permanents';
  }

  const subject = parseSubject(noun, card) ?? parseTriggerSubject(noun, card);
  // "All multicolored permanents" (Ravnica at War): the qualifier is the whole group.
  const anyPermanent = noun === 'permanents' && negations.length > 0;
  if (subject === null && !compoundTypeSelected && !anyPermanent) return null;
  if (subject !== null) parts.push(subject);
  parts.push(...negations);
  return parts.length === 1 ? (parts[0] as Selector) : allOf(...parts);
}

/**
 * "Dragon permanent card" / "creature card" / "permanent card" → a `Selector` matching cards in
 * a non-battlefield zone by their PRINTED characteristics (`state/queries.ts::cardZoneCandidate`).
 *
 * Distinct from `parseTriggerSubject`: "permanent" is not a real card type (CR 110), so a bare
 * "permanent card" means "any of the six permanent card types", not a single `ofType`.
 */
/** CR 700.6: artifacts, legendaries and Sagas. */
export const HISTORIC: Selector = anyOf(
  ofType('Artifact'),
  ofSupertype('Legendary'),
  ofSubtype('Saga'),
);

/**
 * "… with mana value X [or less]", where X is what the ability's own cost announced. The activated
 * ability reader rewrites the printed words to `ANNOUNCED_X` once it has seen {X} in the cost, so a
 * spell's, a trigger's or a "where X is …" X never reads as one.
 */
export const ANNOUNCED_X = 'the announced x';
const ANNOUNCED_MANA_VALUE_RE = new RegExp(
  `^(.+) with mana value ${ANNOUNCED_X}(?: (plus|minus) (\\d+))?( or less)?$`,
);
const announcedManaValue = (m: RegExpMatchArray): Selector => ({
  kind: m[4] === undefined ? 'manaValueIsX' : 'manaValueAtMostX',
  ...(m[3] === undefined ? {} : { plus: m[2] === 'minus' ? -Number(m[3]) : Number(m[3]) }),
});

/** The announced bound on a phrase's " with mana value …" clause, and the phrase without it. */
export function splitAnnouncedManaValue(text: string): { text: string; bound: Selector } | null {
  const clause = text.match(
    new RegExp(` with mana value ${ANNOUNCED_X}(?: (?:plus|minus) \\d+)?(?: or less)?(?= from )`),
  );
  const m = clause === null ? null : `x${clause[0]}`.match(ANNOUNCED_MANA_VALUE_RE);
  if (clause === null || m === null) return null;
  return { text: text.replace(clause[0], ''), bound: announcedManaValue(m) };
}

/**
 * The effect text of an ability whose cost announces X, with the printed "mana value X" and "power
 * X" phrases rewritten so the readers here know which X it is. "Less than X" is X minus 1 or less.
 */
export function markAnnouncedX(text: string): string {
  return text
    .replace(
      /\bwith mana value less than x\b(?!.*\bwhere x\b)/g,
      `with mana value ${ANNOUNCED_X} minus 1 or less`,
    )
    .replace(/\bwith (mana value|power) x\b(?!.*\bwhere x\b)/g, `with $1 ${ANNOUNCED_X}`);
}

/** "… that was put there from the battlefield this turn", after a phrase naming the graveyard. */
const PUT_THERE_RE =
  /^(.+ graveyards?) that (?:was|were) put there (?:from (the battlefield|anywhere) )?this turn$/;

function putThere(from: string | undefined): Selector {
  return {
    kind: 'putIntoGraveyardThisTurn',
    from: from === 'the battlefield' ? 'battlefield' : 'anywhere',
  };
}

/** "creature card in a graveyard that was put there …": the arrival, and the phrase without it. */
export function splitPutThereThisTurn(phrase: string): { phrase: string; arrival?: Selector } {
  const m = phrase.match(PUT_THERE_RE);
  return m === null ? { phrase } : { phrase: m[1] as string, arrival: putThere(m[2]) };
}

function parseCardFilterPhraseUntraced(phrase: string, card: OracleCard): Selector | null {
  const announced = phrase.match(ANNOUNCED_MANA_VALUE_RE);
  if (announced !== null) {
    const base = parseCardFilterPhrase(announced[1] as string, card);
    return base === null ? null : allOf(base, announcedManaValue(announced));
  }
  // "a Dragon creature card or Ugin planeswalker card" / "a Dragon spell or an Omen spell" —
  // alternatives, any of which qualifies. Split before anything else so each side is read whole.
  // "Bat, Lizard, Rat, or Squirrel card" (Mudflat Village): any of the creature types.
  {
    const words = phrase.replace(/ cards?$/, '').split(/, or |, /);
    const types = words.map((word) => CREATURE_TYPE_BY_LOWER.get(word));
    if (words.length > 2 && types.every((type) => type !== undefined))
      return anyOf(...types.map((type) => ofSubtype(type as string)));
  }
  if (/ or /.test(phrase)) {
    const parts: Selector[] = [];
    for (const alternative of phrase.split(/ or /)) {
      const parsed = parseCardFilterPhrase(alternative.replace(/^(?:an?) /, '').trim(), card);
      if (parsed === null) return null;
      parts.push(parsed);
    }
    return parts.length === 1 ? (parts[0] as Selector) : anyOf(...parts);
  }

  // "a creature spell OF THE CHOSEN TYPE" (Cavern of Souls) / "a creature card of the chosen
  // type" (Herald's Horn) - the type named as the source entered. Stripped first, because it
  // trails the noun the rest of this function reads.
  const chosen = phrase.match(/^(.+) of the chosen type$/);
  if (chosen !== null) {
    const rest = parseCardFilterPhrase(chosen[1] as string, card);
    return rest === null ? null : allOf(rest, CHOSEN_SUBTYPE);
  }

  const noun = phrase.replace(/ (?:cards?|spells?)$/, '').replace(/^(?:an?) /, '');
  // "a basic land card" (Elvish Pioneer): the Basic supertype (CR 205.4a) on a land.
  if (noun === 'basic land') return allOf({ kind: 'supertype', value: 'Basic' }, ofType('Land'));
  // "noncreature, nonland cards" (Flame On!) means the intersection of both negative
  // characteristics, not either one. Keep this in the card-zone filter grammar: the same
  // spelling on a battlefield subject is handled by `parseSubject` instead.
  const negativeTypeNames = noun.split(/,\s*/).map((part) => {
    const type = part.match(/^non(.+)$/)?.[1];
    if (type === undefined) return undefined;
    return (
      CARD_TYPE_PLURALS[`${type}s`] ??
      ({ instant: 'Instant', sorcery: 'Sorcery' } as Record<string, string>)[type]
    );
  });
  if (
    negativeTypeNames.length > 0 &&
    negativeTypeNames.every((type): type is string => type !== undefined)
  ) {
    return allOf(...negativeTypeNames.map((type) => not(ofType(type))));
  }
  // "legendary creature card" combines a supertype with the ordinary card filter. Keep this
  // here rather than teaching trigger subjects about card-zone-only wording.
  if (noun === 'legendary') return ofSupertype('Legendary');
  // "Up to two target nonland permanent cards" (Pull Through the Weft).
  const nonkind = noun.match(/^non(land|battle) permanent$/);
  if (nonkind !== null) {
    const rest = parseCardFilterPhrase('permanent card', card);
    return rest === null
      ? null
      : allOf(not(ofType(nonkind[1] === 'land' ? 'Land' : 'Battle')), rest);
  }
  // "Target historic card from your graveyard" (Samwise Gamgee), "a historic permanent card".
  const historic = noun.match(/^historic(?: (.+))?$/);
  if (historic !== null) {
    if (historic[1] === undefined) return HISTORIC;
    const rest = parseCardFilterPhrase(historic[1], card);
    return rest === null ? null : allOf(HISTORIC, rest);
  }
  const nonlegendary = noun.match(/^nonlegendary (.+)$/);
  if (nonlegendary !== null) {
    const rest = parseCardFilterPhrase(nonlegendary[1] as string, card);
    return rest === null ? null : allOf(not(ofSupertype('Legendary')), rest);
  }
  const legendary = noun.match(/^legendary (.+)$/);
  if (legendary !== null) {
    const rest = parseCardFilterPhrase(legendary[1] as string, card);
    return rest === null ? null : allOf(ofSupertype('Legendary'), rest);
  }
  // "non-Rogue creature card" (Body Launderer): a hyphenated negated subtype before the noun.
  const nonSubtype = noun.match(/^non-([a-z]+) (.+)$/);
  if (nonSubtype !== null) {
    const subtype = resolveSubtype(nonSubtype[1] as string, card);
    const rest = parseCardFilterPhrase(nonSubtype[2] as string, card);
    return subtype === null || rest === null ? null : allOf(not(ofSubtype(subtype)), rest);
  }
  const anyPermanentType = (): Selector => anyOf(...PERMANENT_CARD_TYPES.map((t) => ofType(t)));
  if (noun === 'permanent' || noun === 'card' || noun === 'cards') return anyPermanentType();
  const cardType =
    CARD_TYPE_PLURALS[noun] ??
    ((PERMANENT_CARD_TYPES as readonly string[]).includes(titleCase(noun))
      ? titleCase(noun)
      : undefined);
  if (cardType !== undefined) return ofType(cardType);
  const m = noun.match(/^(.+) permanent$/);
  if (m !== null) {
    const subtype = resolveSubtype(m[1] as string, card);
    return subtype === null ? null : allOf(ofSubtype(subtype), anyPermanentType());
  }
  return parseTriggerSubject(noun, card);
}

/** "a Plains, Island, Swamp, or Mountain card" / "up to two basic land cards" → a `Selector`. */
function parseSearchFilterUntraced(phrase: string, card: OracleCard): Selector | null {
  // "a creature card OF THE CHOSEN TYPE" (Herald's Horn) - stripped first, because it trails
  // the noun everything below reads. The chosen type is per-permanent state recorded as the
  // source entered (`entersChoosingOption`), so it is a selector, not a literal subtype.
  const chosen = phrase.match(/^(.+) of the chosen type$/);
  if (chosen !== null) {
    const rest = parseSearchFilter(chosen[1] as string, card);
    return rest === null ? null : allOf(rest, CHOSEN_SUBTYPE);
  }

  // "a land card with a basic land type" (Perilous Forays): any of the five types (CR 305.6).
  if (/^(?:a )?land card with a basic land type$/.test(phrase))
    return allOf(
      ofType('Land'),
      anyOf(...['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].map((type) => ofSubtype(type))),
    );
  // "a creature card with power 2 or less" (Imperial Recruiter), "… with toughness 2 or less"
  // (Recruiter of the Guard), "an artifact card with mana value 6 or greater" (Treasure Mage):
  // the printed number, read off the card in the library.
  const stat = phrase.match(
    /^(.+? cards?) with (power|toughness|mana value) (\d+) or (less|greater)$/,
  );
  if (stat !== null) {
    const base = parseSearchFilter(stat[1] as string, card);
    if (base === null) return null;
    const n = Number(stat[3]);
    const less = stat[4] === 'less';
    const bound: Selector =
      stat[2] === 'power'
        ? less
          ? powerAtMost(n)
          : powerAtLeast(n)
        : stat[2] === 'toughness'
          ? less
            ? { kind: 'toughnessAtMost', n }
            : toughnessAtLeast(n)
          : less
            ? manaValueAtMost(n)
            : manaValueAtLeast(n);
    return allOf(base, bound);
  }
  // "an instant card or a card with flash" (Mystical Teachings): either branch qualifies.
  const orKeyword = phrase.match(/^(an? .+? card) or a card with ([a-z ]+)$/);
  if (orKeyword !== null && KEYWORD_SET.has(orKeyword[2] as string)) {
    const base = parseSearchFilter(orKeyword[1] as string, card);
    return base === null ? null : anyOf(base, withKeyword(orKeyword[2] as string));
  }
  // "a creature card with defender" (Shield-Wall Sentinel).
  const keywordQualified = phrase.match(/^(.+? cards?) with ([a-z ]+)$/);
  if (keywordQualified !== null && KEYWORD_SET.has(keywordQualified[2] as string)) {
    const base = parseSearchFilter(keywordQualified[1] as string, card);
    return base === null ? null : allOf(base, withKeyword(keywordQualified[2] as string));
  }

  const noun = phrase.replace(/^(?:up to \w+|a|an) /, '').replace(/ cards?$/, '');
  // "a legendary card" (Captain Sisay): any card with the legendary supertype.
  if (noun === 'legendary') return ofSupertype('Legendary');
  // "a legendary artifact card" (Acclaimed Contender), "legendary permanent cards".
  if (/^legendary [a-z]+$/.test(noun)) {
    const rest = parseSearchFilter(noun.slice('legendary '.length), card);
    if (rest !== null) return allOf(ofSupertype('Legendary'), rest);
  }
  // "a permanent card" (Wargate): a card of any permanent type (CR 110.4).
  if (noun === 'permanent') return anyOf(...PERMANENT_CARD_TYPES.map((type) => ofType(type)));
  // "a green creature card" (Green Sun's Zenith), "a black card" (Mausoleum Secrets).
  {
    const colored = noun.match(/^(white|blue|black|red|green)(?: (.+))?$/);
    if (colored !== null) {
      const color = ofColor(COLOR_WORDS[colored[1] as string] as Color);
      if (colored[2] === undefined) return color;
      const rest = parseSearchFilter(colored[2] as string, card);
      return rest === null ? null : allOf(color, rest);
    }
  }

  // "basic land cards and/or Gate cards" is one search filter accepting either branch.
  if (noun.includes(' and/or ')) {
    const alternatives: Selector[] = [];
    for (const part of noun.split(' and/or ')) {
      const parsed = parseSearchFilter(part, card);
      if (parsed === null) return null;
      alternatives.push(parsed);
    }
    return anyOf(...alternatives);
  }
  // "a card" (Demonic Tutor) — unrestricted, not narrowed to permanent types the way
  // `parseCardFilterPhrase`'s bare "card"/"permanent" is for its (zone-restricted) callers.
  // `allOf()` with no operands is vacuously true (CR-accurate: every `every()` over an empty
  // list holds), so it matches any card in the library without a dedicated "match anything"
  // selector kind.
  if (noun === 'card' || noun === 'cards') return allOf();
  // "a colorless card" (Ancient Stirrings).
  if (noun === 'colorless' || noun === 'colorless card') return { kind: 'isColorless' };

  // "basic land" — a supertype plus a type, not a subtype.
  if (noun === 'basic land') return allOf(ofSupertype('Basic'), ofType('Land'));
  // "a snow card" (Scrying Sheets).
  if (noun === 'snow') return ofSupertype('Snow');
  if (noun === 'legendary') return ofSupertype('Legendary');
  // "a snow permanent card, a legendary card, or a Saga card" (Search for Glory): whole filters,
  // each with its own article and noun.
  if (/ card, (?:an? .+ card, )*or an? /.test(noun)) {
    const filters = noun
      .split(/, (?:or )?/)
      .map((part) => parseSearchFilter(part.replace(/^an? /, ''), card));
    return filters.some((filter) => filter === null) ? null : anyOf(...(filters as Selector[]));
  }
  // "a snow land card" (Into the North): the supertype beside the rest of the filter.
  if (/^snow [a-z ]+$/.test(noun)) {
    const rest = parseSearchFilter(`${noun.slice('snow '.length)} card`, card);
    if (rest !== null) return allOf(ofSupertype('Snow'), rest);
  }
  // "a basic Plains card" (Loyal Warhound).
  {
    const type = titleCase(noun.replace(/^basic /, ''));
    if (noun.startsWith('basic ') && LAND_SUBTYPES.includes(type))
      return allOf(ofSupertype('Basic'), ofSubtype(type));
  }
  // "a basic Forest, Island, or Mountain card" (the Landscapes, Riveteers Overlook): a basic land
  // of one of the named basic land types (CR 205.3i).
  {
    const basics = noun.match(/^basic ([a-z]+(?:, [a-z]+)*,? or [a-z]+)$/);
    if (basics !== null) {
      const types = (basics[1] as string).split(/,? or |, /).map(titleCase);
      if (types.every((type) => LAND_SUBTYPES.includes(type)))
        return allOf(ofSupertype('Basic'), anyOf(...types.map(ofSubtype)));
    }
  }

  // "Plains, Island, Swamp, or Mountain" — a list of land subtypes, any of which qualifies.
  const alternatives = noun.split(/,? or |, /).map((n) => n.trim());
  const selectors: Selector[] = [];
  for (const alternative of alternatives) {
    const subtype = LAND_SUBTYPES.find((t) => t.toLowerCase() === alternative);
    if (subtype !== undefined) {
      selectors.push(ofSubtype(subtype));
      continue;
    }
    // "a Knight, Aura, Equipment, or legendary artifact card" (Acclaimed Contender).
    const parsed =
      parseTriggerSubject(alternative, card) ??
      (alternatives.length > 1 && alternative.startsWith('legendary ')
        ? parseSearchFilter(alternative, card)
        : null);
    if (parsed === null) return null;
    selectors.push(parsed);
  }
  if (selectors.length === 0) return null;
  return selectors.length === 1 ? (selectors[0] as Selector) : anyOf(...selectors);
}

/**
 * The spell a `castsSpell` trigger watches — "a Dragon spell", "a creature spell", "a Dragon
 * creature spell".
 *
 * A spell is matched on card characteristics, so this reuses `parseTriggerSubject` after
 * stripping the trailing "spell": "a Dragon spell" and "a Dragon" describe the same
 * characteristics, and only the zone differs.
 */
function parseSpellFilterUntraced(phrase: string, card: OracleCard): Selector | null {
  // "Spells OF THE CHOSEN TYPE you cast..." (Morophon) - the qualifier sits on the subject here,
  // where Herald's Horn prints it after "you cast". Same selector either way.
  const chosen = phrase.match(/^(.+) of the chosen type$/);
  if (chosen !== null) {
    const rest = parseSpellFilter(chosen[1] as string, card);
    return rest === null ? null : rest === ANY_SPELL ? CHOSEN_SUBTYPE : allOf(rest, CHOSEN_SUBTYPE);
  }

  // "a spell that's white, blue, black, or red" (Questing Druid).
  const colored = phrase.match(/^an? spell that's ([a-z]+(?:, [a-z]+)*,? or [a-z]+)$/);
  if (colored !== null) {
    const colors = (colored[1] as string).split(/,? or |, /).map((word) => COLOR_WORDS[word]);
    return colors.some((color) => color === undefined)
      ? null
      : anyOf(...colors.map((color) => ofColor(color as never)));
  }
  const noun = phrase.replace(/ spells?$/, '').replace(/^an? /, '');
  // "spells" reaches here bare when a qualifier was stripped off the front of it ("spells of the
  // chosen type" -> "spells"); the ` spells?$` strip above needs a leading space and leaves it.
  if (noun === '' || noun === 'a' || noun === 'an' || noun === 'spell' || noun === 'spells') {
    return ANY_SPELL;
  }
  const manaValue = noun.match(/^(?:(.+?) )?spell with mana value (\d+) or (less|greater)$/);
  if (manaValue !== null) {
    const bound =
      manaValue[3] === 'less'
        ? manaValueAtMost(Number(manaValue[2]))
        : manaValueAtLeast(Number(manaValue[2]));
    if (manaValue[1] === undefined) return bound;
    // "a colorless spell with mana value 7 or greater" (Kozilek's Return's kin): any spell filter.
    const base =
      parseTriggerSubject(manaValue[1] as string, card) ??
      (() => {
        const spellBase = parseSpellFilter(`${manaValue[1] as string} spell`, card);
        return spellBase === ANY_SPELL ? null : spellBase;
      })();
    return base === null ? null : allOf(base, bound);
  }
  if (noun === 'noncreature') return not(ofType('Creature'));
  // "Nonartifact spells you cast have improvise" (Inspiring Statuary).
  if (noun === 'nonartifact') return not(ofType('Artifact'));
  // "a permanent spell" (CR 110.4b): a spell with a permanent card type.
  if (noun === 'permanent') return anyOf(...PERMANENT_CARD_TYPES.map((type) => ofType(type)));
  // "Whenever you cast an outlaw spell" (Double Down, CR 700.12).
  if (noun === 'outlaw') return OUTLAW;
  // "Whenever you cast a multicolored spell" (Mirrodin's Core-era payoffs): a spell's colors
  // come from its mana cost and color indicator (CR 105.2, 105.4).
  if (noun === 'multicolored') return IS_MULTICOLORED;
  if (noun === 'monocolored') return IS_MONOCOLORED;
  if (noun === 'colorless') return IS_COLORLESS;
  // "Whenever you cast a legendary spell" (Jhoira, Weatherlight Captain-style): the supertype.
  if (noun === 'legendary') return ofSupertype('Legendary');
  // "Whenever you cast a historic spell" (Jhoira's Familiar): artifacts, legendaries and Sagas
  // are historic (CR 700.6).
  if (noun === 'historic') return HISTORIC;
  // "Red spells you cast cost {1} less to cast" (Ruby Medallion): the spell's color (CR 105.2).
  if (COLOR_WORDS[noun] !== undefined) return ofColor(COLOR_WORDS[noun] as Color);
  // "Whenever you cast an Aura spell" (Kor Spiritdancer): the spell's subtype (CR 205.3h).
  if (noun === 'aura') return ofSubtype('Aura');
  // "an instant or sorcery spell" (Archmage Emeritus) / "Instant and sorcery spells" (Goblin
  // Electromancer) — each side is its own card type, not a tribe the way `parseTriggerSubject`'s
  // "or" handling elsewhere reads alternatives. "And" reads the same as "or" here: the predicate
  // is "matches either type", not an intersection no single spell could ever satisfy.
  const orTypes = noun.match(
    /^(instant|sorcery|artifact|creature|enchantment|planeswalker|land) (?:and|or) (?:an? )?(instant|sorcery|artifact|creature|enchantment|planeswalker|land)$/,
  );
  if (orTypes !== null) {
    return anyOf(ofType(titleCase(orTypes[1] as string)), ofType(titleCase(orTypes[2] as string)));
  }
  return parseTriggerSubject(noun, card) ?? parseCompoundSpellFilter(phrase, noun, card);
}

/**
 * Spell filters no single noun covers, tried only after every other reading failed so a filter
 * that already parsed keeps its selector: "Goblin spells and Rogue spells" / "green spells and
 * blue spells" (Frogtosser Banneret, Sunscape Familiar) and "Aura and Equipment spells" (Danitha
 * Capashen) are either side; "black creature spells" (Bontu's Monument) is a color on a type;
 * "creature spells with flying" (Warden of Evos Isle) reads the spell's printed keywords.
 */
function parseCompoundSpellFilter(phrase: string, noun: string, card: OracleCard): Selector | null {
  // "spells with flash or flying" (Errant and Giada): either keyword.
  const eitherKeyword = phrase.match(/^(.+ )?(spells?) with ([a-z ]+) or ([a-z ]+)$/);
  if (
    eitherKeyword !== null &&
    KEYWORD_SET.has(eitherKeyword[3] as string) &&
    KEYWORD_SET.has(eitherKeyword[4] as string)
  ) {
    const base = parseSpellFilter(`${eitherKeyword[1] ?? ''}${eitherKeyword[2] as string}`, card);
    const quality = anyOf(
      withKeyword(eitherKeyword[3] as string),
      withKeyword(eitherKeyword[4] as string),
    );
    return base === null ? null : base === ANY_SPELL ? quality : allOf(base, quality);
  }
  // "creature spells with power 4 or greater" (Thundermane Dragon): the spell's own power.
  const power = phrase.match(/^(.*creature spells?) with power (\d+) or (greater|less)$/);
  if (power !== null) {
    const base = parseSpellFilter(power[1] as string, card);
    const n = Number(power[2]);
    if (base === null || base === ANY_SPELL) return null;
    return allOf(base, power[3] === 'greater' ? powerAtLeast(n) : { kind: 'powerAtMost', n });
  }
  // "spells with flash" (Cunning Nightbonder): any spell that has the keyword.
  const keyword = phrase.match(/^((?:.+ )?spells?) with ([a-z ]+)$/);
  if (keyword !== null && KEYWORD_SET.has(keyword[2] as string)) {
    const base = parseSpellFilter(keyword[1] as string, card);
    if (base === null) return null;
    return base === ANY_SPELL
      ? withKeyword(keyword[2] as string)
      : allOf(base, withKeyword(keyword[2] as string));
  }
  // "another spell that has flash" (Slitherwisp) / "a creature spell that has an Adventure"
  // (Edgewall Innkeeper).
  const that = phrase.match(/^(.+ spells?) that ha(?:s|ve) (an adventure|[a-z ]+)$/);
  if (that !== null) {
    const quality: Selector | null =
      that[2] === 'an adventure'
        ? { kind: 'hasAdventure' }
        : KEYWORD_SET.has(that[2] as string)
          ? withKeyword(that[2] as string)
          : null;
    const another = /^another /.test(that[1] as string);
    const base =
      quality === null
        ? null
        : parseSpellFilter((that[1] as string).replace(/^another /, 'a '), card);
    if (quality === null || base === null) return null;
    const parts = [...(another ? [OTHER] : []), ...(base === ANY_SPELL ? [] : [base]), quality];
    return parts.length === 1 ? quality : allOf(...parts);
  }
  // "a noncreature spell or a Dragon spell" (Runescale Stormbrood): either of two whole filters.
  const wholeSides = phrase.match(/^(an? .+ spell) or (an? .+ spell)$/);
  if (wholeSides !== null) {
    const sides = [wholeSides[1], wholeSides[2]].map((side) =>
      parseSpellFilter(side as string, card),
    );
    if (sides.some((side) => side === null || side === ANY_SPELL)) return null;
    return anyOf(...(sides as Selector[]));
  }
  // "and" joins two plural groups ("Aura and Equipment spells"); a singular "a red and green
  // spell" would instead be one spell with both, so only "or" is read there.
  // "an instant, sorcery, or Wizard spell" (Rockslide Sorcerer): any one of three single words.
  const three = noun.match(/^([a-z]+), ([a-z]+),? or ([a-z]+)$/);
  if (three !== null) {
    const sides = [three[1], three[2], three[3]].map((word) =>
      parseSpellFilter(`${word as string} spells`, card),
    );
    if (sides.some((side) => side === null || side === ANY_SPELL)) return null;
    return anyOf(...(sides as Selector[]));
  }
  const joiner = /\bspells$/.test(phrase) ? '(?:and|or)' : 'or';
  const either =
    noun.match(new RegExp(`^(.+?) spells ${joiner} (.+)$`)) ??
    noun.match(new RegExp(`^([a-z]+) ${joiner} ([a-z]+)$`));
  if (either !== null) {
    // "Equipment" is an artifact subtype no tribe-word reading knows (CR 205.3g).
    const side = (word: string): Selector | null =>
      word === 'equipment' ? ofSubtype('Equipment') : parseSpellFilter(`${word} spells`, card);
    const left = side(either[1] as string);
    const right = side(either[2] as string);
    if (left === null || right === null || left === ANY_SPELL || right === ANY_SPELL) return null;
    return anyOf(left, right);
  }
  // "a Faerie or Wizard permanent spell" (Archmage of Echoes), "a Beast or Bird creature spell"
  // (Tawnos): either tribe, on a spell of that kind.
  {
    const tribes = noun.match(/^([a-z-]+) or ([a-z-]+) (creature|permanent)$/);
    if (tribes !== null) {
      const first = resolveSubtype(titleCase(tribes[1] as string), card);
      const second = resolveSubtype(titleCase(tribes[2] as string), card);
      if (first === null || second === null) return null;
      const kind = parseSpellFilter(`${tribes[3] as string} spell`, card);
      if (kind === null || kind === ANY_SPELL) return null;
      return allOf(anyOf(ofSubtype(first), ofSubtype(second)), kind);
    }
  }
  // "an Adventure instant or sorcery spell" (Lucky Clover): a subtype on the spell's types.
  {
    const typed = noun.match(/^([a-z-]+) (instant or sorcery|instant|sorcery|creature|artifact)$/);
    const subtype =
      typed === null || COLOR_WORDS[typed[1] as string] !== undefined
        ? null
        : resolveSubtype(titleCase(typed[1] as string), card);
    if (typed !== null && subtype !== null) {
      const rest = parseSpellFilter(`${typed[2] as string} spell`, card);
      if (rest === null || rest === ANY_SPELL) return null;
      return allOf(ofSubtype(subtype), rest);
    }
  }
  const colored = noun.match(/^([a-z]+) (.+)$/);
  const color = colored === null ? undefined : COLOR_WORDS[colored[1] as string];
  if (colored !== null && color !== undefined) {
    const rest = parseSpellFilter(`${colored[2] as string} spells`, card);
    if (rest === null || rest === ANY_SPELL) return null;
    return allOf(ofColor(color as Color), rest);
  }
  return null;
}

export function parseTargetNoun(noun: string): TargetKind | null {
  return TARGET_NOUNS[noun.trim()] ?? null;
}

export function parseCompoundPermanentTypeNoun(text: string): Selector | null {
  const parts = text
    .split(/,| or /)
    .map((p) => p.replace(/^and\s+/, '').trim())
    .filter((p) => p.length > 0);
  if (parts.length < 2) return null;
  const types: string[] = [];
  for (const part of parts) {
    const type = PERMANENT_TYPE_NOUNS[part];
    if (type === undefined) return null;
    types.push(type);
  }
  return anyOf(...types.map((t) => ofType(t)));
}

function parseTargetClauseUntraced(
  text: string,
): { kind: TargetKind; filter?: Selector; controller?: TargetSpec['controller'] } | null {
  let cleaned = text.trim();
  // "Target nonland historic permanent" (Lost to Legend, CR 700.6).
  if (cleaned === 'nonland historic permanent')
    return { kind: 'nonlandPermanent', filter: HISTORIC };
  // Relative to the ability's source: "creature with the same name as this creature" (Evil Twin),
  // "creature you control of the chosen type" (Mirror of the Forebears).
  const relative = cleaned.match(
    /^(.+?) (?:(with the same name as (?:this creature|~))|of the chosen type)$/,
  );
  if (relative !== null) {
    const rest = parseTargetClauseUntraced(relative[1] as string);
    if (
      rest === null ||
      rest.kind === 'player' ||
      rest.kind === 'spell' ||
      rest.kind === 'cardInGraveyard'
    )
      return null;
    const same: Selector =
      relative[2] === undefined ? CHOSEN_SUBTYPE : { kind: 'sameNameAsSource' };
    return { ...rest, filter: rest.filter === undefined ? same : allOf(rest.filter, same) };
  }
  // "attacking creature with lesser power" (mentor), "creature it's blocking" (Tinder Wall).
  const toSource = cleaned.match(
    /^(.+?) (?:(with lesser power)|(?:it's|~ is|this creature is) blocking)$/,
  );
  if (toSource !== null) {
    const rest = parseTargetClauseUntraced(toSource[1] as string);
    if (rest === null || rest.kind !== 'creature') return null;
    const which: Selector =
      toSource[2] === undefined
        ? { kind: 'blockedBySource' }
        : { kind: 'powerAtMostSource', strict: true };
    return { ...rest, filter: rest.filter === undefined ? which : allOf(rest.filter, which) };
  }
  // "creature you control without flying" (Salvation Swan), "attacking creature without flying"
  // (Goblin Kaboomist).
  const lacking = cleaned.match(/^(.+ you control|attacking creature) without ([a-z ]+)$/);
  if (lacking !== null) {
    const rest = parseTargetClauseUntraced(lacking[1] as string);
    const keyword = lacking[2] as KeywordAbility;
    if (rest === null || rest.kind !== 'creature' || !KEYWORD_SET.has(keyword)) return null;
    const without = not({ kind: 'hasKeyword', keyword });
    return { ...rest, filter: rest.filter === undefined ? without : allOf(rest.filter, without) };
  }
  // "creature that has an activated ability with {T} in its cost" (Magewright's Stone).
  const tapper = cleaned.match(/^(.+?) that has an activated ability with \{t\} in its cost$/);
  if (tapper !== null) {
    const rest = parseTargetClauseUntraced(tapper[1] as string);
    if (rest === null || rest.kind !== 'creature') return null;
    const taps: Selector = { kind: 'hasTapAbility' };
    return { ...rest, filter: rest.filter === undefined ? taps : allOf(rest.filter, taps) };
  }
  // "creature an opponent controls that was dealt damage this turn" (Rooftop Assassin).
  cleaned = cleaned.replace(
    /^(.+?)( you control| you don't control| an opponent controls)( that was dealt damage this turn)$/,
    '$1$3$2',
  );
  // "nontoken artifact you control with mana value 3 or less" (The Mycosynth Gardens): the
  // controller is read off the end.
  cleaned = cleaned.replace(
    /^(.+) (you control|you don't control|an opponent controls) (with mana value .+)$/,
    '$1 $3 $2',
  );
  let controller: TargetSpec['controller'] | undefined = undefined;
  if (cleaned.endsWith("you don't control") || cleaned.endsWith('an opponent controls')) {
    controller = 'opponent';
    cleaned = cleaned.replace(/\s+(you don't control|an opponent controls)$/, '').trim();
  } else if (cleaned.endsWith('you control')) {
    controller = 'you';
    cleaned = cleaned.replace(/\s+you control$/, '').trim();
  } else if (cleaned.endsWith('that player controls')) {
    controller = 'eventPlayer';
    cleaned = cleaned.replace(/\s+that player controls$/, '').trim();
  }

  let filter: Selector | undefined = undefined;
  // "another target creature you control" (Selfless Savior): any but the ability's source.
  if (cleaned.startsWith('another ')) {
    const rest = parseTargetClauseUntraced(cleaned.slice('another '.length));
    if (rest === null || rest.kind === 'player') return null;
    return {
      kind: rest.kind,
      filter: rest.filter === undefined ? OTHER : allOf(OTHER, rest.filter),
      ...(controller !== undefined
        ? { controller }
        : rest.controller !== undefined
          ? { controller: rest.controller }
          : {}),
    };
  }
  if (cleaned.startsWith('monocolored ')) {
    filter = IS_MONOCOLORED;
    cleaned = cleaned.replace(/^monocolored\s+/, '').trim();
  }

  // "target permanent with mana value 4 or greater" (Despark) / "target nonland permanent with
  // mana value 3 or less" (Abrupt Decay) — the targeted counterpart to `parseMassSubject`'s
  // identical clause for the untargeted "destroy all …" form.
  const announced = cleaned.match(ANNOUNCED_MANA_VALUE_RE);
  if (announced !== null) {
    const bound = announcedManaValue(announced);
    filter = filter === undefined ? bound : allOf(filter, bound);
    cleaned = announced[1] as string;
  }
  const manaValueClause = cleaned.match(/^(.+) with mana value (\d+) or (less|greater)$/i);
  if (manaValueClause !== null) {
    const n = Number(manaValueClause[2]);
    const bound =
      manaValueClause[3]?.toLowerCase() === 'less' ? manaValueAtMost(n) : manaValueAtLeast(n);
    filter = filter === undefined ? bound : allOf(filter, bound);
    cleaned = manaValueClause[1] as string;
  }

  // "target creature that was dealt damage this turn" (You Are Already Dead, Mirrodin Avenged).
  const damagedClause = cleaned.match(/^(.+) that was dealt damage this turn$/);
  if (damagedClause !== null) {
    const damaged: Selector = { kind: 'dealtDamageThisTurn' };
    filter = filter === undefined ? damaged : allOf(filter, damaged);
    cleaned = damagedClause[1] as string;
  }

  // "sacrifice a creature that dealt damage this turn" (Treacherous Greed).
  const dealer = cleaned.match(/^(.+) that dealt damage this turn$/);
  if (dealer !== null) {
    const dealt: Selector = { kind: 'didDamageThisTurn' };
    filter = filter === undefined ? dealt : allOf(filter, dealt);
    cleaned = dealer[1] as string;
  }

  // "target creature that dealt damage to you this turn" (Spear of Heliod).
  const hurtYou = cleaned.match(/^(.+) that dealt damage to you this turn$/);
  if (hurtYou !== null) {
    const dealt: Selector = { kind: 'dealtDamageToYouThisTurn' };
    filter = filter === undefined ? dealt : allOf(filter, dealt);
    cleaned = hurtYou[1] as string;
  }

  // "target permanent card in your graveyard that was put there from the battlefield this turn".
  const arrived = splitPutThereThisTurn(cleaned);
  if (arrived.arrival !== undefined) {
    filter = filter === undefined ? arrived.arrival : allOf(filter, arrived.arrival);
    cleaned = arrived.phrase;
  }

  // "target colorless creature that entered this turn" (Ruins of Oran-Rief).
  const enteredClause = cleaned.match(/^(.+) that entered this turn$/);
  if (enteredClause !== null) {
    const entered: Selector = { kind: 'enteredThisTurn' };
    filter = filter === undefined ? entered : allOf(filter, entered);
    cleaned = enteredClause[1] as string;
  }

  // "target creature with a +1/+1 counter on it" (Rishkar's Expertise-style nouns).
  const plusCounter = cleaned.match(/^(.+) with a \+1\/\+1 counter on it$/);
  if (plusCounter !== null) {
    filter = filter === undefined ? hasCounter('+1/+1') : allOf(filter, hasCounter('+1/+1'));
    cleaned = plusCounter[1] as string;
  }

  // "target creature you control with a counter on it" (Hidden Hideout): any kind of counter.
  const counterClause = cleaned.match(/^(.+?)(?: (you control))? with a counter on it$/);
  if (counterClause !== null && (counterClause[2] === undefined || controller === undefined)) {
    const counted: Selector = { kind: 'hasAnyCounter' };
    filter = filter === undefined ? counted : allOf(filter, counted);
    cleaned = counterClause[1] as string;
    if (counterClause[2] !== undefined) controller = 'you';
  }

  // "target opponent": a player slot restricted to the ability controller's opponents, not any
  // player (CR 115.2: an opponent is never yourself).
  if (cleaned === 'opponent' && controller === undefined) controller = 'opponent';
  // "target token you control" (Esika's Chariot): a permanent of any type that is a token.
  if (cleaned === 'token') {
    cleaned = 'permanent';
    filter = filter === undefined ? IS_TOKEN : allOf(IS_TOKEN, filter);
  }
  const kind = parseTargetNoun(cleaned);
  if (kind !== null) {
    return {
      kind,
      ...(filter !== undefined ? { filter } : {}),
      ...(controller !== undefined ? { controller } : {}),
    };
  }

  // Not one of the named single/compound target kinds — try reading it as an arbitrary
  // permanent-type alternation instead (see `parseCompoundPermanentTypeNoun`). `filter` can
  // already hold `IS_MONOCOLORED` from above; combine rather than overwrite.
  // "Target creature or Vehicle" (Bounce Off): a Vehicle whether or not it is a creature now.
  const compound =
    cleaned === 'creature or vehicle'
      ? anyOf(ofType('Creature'), ofSubtype('Vehicle'))
      : parseCompoundPermanentTypeNoun(cleaned);
  if (compound === null) {
    // EDHREC plan Phase 4 batch 5: a target noun with qualifiers ("nonblack creature",
    // "nonbasic land", "attacking or blocking creature", "Forest", "legendary permanent",
    // "creature with power 4 or greater", "artifact, enchantment, or creature with flying").
    const qualified = parseQualifiedTargetNoun(cleaned);
    if (qualified === null) return null;
    const merged =
      qualified.filter === undefined
        ? filter
        : filter === undefined
          ? qualified.filter
          : allOf(filter, qualified.filter);
    return {
      kind: qualified.kind,
      ...(merged !== undefined ? { filter: merged } : {}),
      ...(controller !== undefined ? { controller } : {}),
    };
  }
  return {
    kind: 'permanent',
    filter: filter === undefined ? compound : allOf(filter, compound),
    ...(controller !== undefined ? { controller } : {}),
  };
}

/** "with power or toughness 4 or greater": either number is enough. */
function powerOrToughness(n: number, bound: string): Selector {
  return bound === 'greater'
    ? anyOf(powerAtLeast(n), toughnessAtLeast(n))
    : anyOf(powerAtMost(n), { kind: 'toughnessAtMost', n });
}

const QUALIFIER_SUPERTYPES: Record<string, string> = {
  legendary: 'Legendary',
  basic: 'Basic',
  snow: 'Snow',
};

/** One leading word of a target noun as a selector: "nonblack", "legendary", "tapped", "red". */
function parseTargetQualifier(word: string): Selector | null {
  const negated = word.match(/^non-?(.+)$/);
  if (negated !== null) {
    const inner = negated[1] as string;
    if (inner === 'token') return not(IS_TOKEN);
    if (inner === 'commander') return not(IS_COMMANDER);
    const color = COLOR_WORDS[inner];
    if (color !== undefined) return not(ofColor(color as Color));
    const supertype = QUALIFIER_SUPERTYPES[inner];
    if (supertype !== undefined) return not(ofSupertype(supertype));
    const type = CARD_TYPE_SINGULARS[inner];
    if (type !== undefined) return not(ofType(type));
    const subtype = resolveSubtype(titleCase(inner), NO_CARD);
    return subtype === null ? null : not(ofSubtype(subtype));
  }
  const color = COLOR_WORDS[word];
  if (color !== undefined) return ofColor(color as Color);
  const supertype = QUALIFIER_SUPERTYPES[word];
  if (supertype !== undefined) return ofSupertype(supertype);
  if (word === 'multicolored') return IS_MULTICOLORED;
  if (word === 'tapped') return { kind: 'tapped' };
  if (word === 'untapped') return not({ kind: 'tapped' });
  if (word === 'colorless') return { kind: 'isColorless' };
  if (word === 'attacking') return { kind: 'combatRole', role: 'attacking' };
  if (word === 'blocking') return { kind: 'combatRole', role: 'blocking' };
  return null;
}

const NO_CARD = { subtypes: [] } as unknown as OracleCard;

function parseQualifiedTargetNoun(text: string): { kind: TargetKind; filter?: Selector } | null {
  // "target Wolf or Werewolf you control" (Kessig Wolfrider's kin): a permanent with either
  // creature subtype. Both words must be creature types, not card types.
  {
    const pair = text.match(/^([a-z]+) or ([a-z]+)$/);
    if (pair !== null) {
      const words = [pair[1] as string, pair[2] as string];
      if (words.every((word) => CARD_TYPE_SINGULARS[word] === undefined)) {
        const subtypes = words.map((word) => resolveSubtype(titleCase(word), NO_CARD));
        if (
          subtypes.every(
            (subtype) => subtype !== null && CREATURE_TYPE_BY_LOWER.has(subtype.toLowerCase()),
          )
        )
          return {
            kind: 'permanent',
            filter: anyOf(...subtypes.map((subtype) => ofSubtype(subtype as string))),
          };
      }
    }
  }
  // "target Bird, Cat, Dog, Goat, Ox, or Snake" (Animal Sanctuary): any of three or more creature
  // types.
  {
    const words = text.split(/, or |, /);
    const types = words.map((word) => CREATURE_TYPE_BY_LOWER.get(word));
    if (words.length > 2 && types.every((type) => type !== undefined))
      return {
        kind: 'permanent',
        filter: anyOf(...types.map((type) => ofSubtype(type as string))),
      };
  }
  // "target commander" (Witch's Clinic), "target commander you own" (Sanctum of Eternity).
  if (text === 'commander' || text === 'commander you own')
    return {
      kind: 'permanent',
      filter:
        text === 'commander'
          ? { kind: 'isCommander' }
          : allOf({ kind: 'isCommander' }, { kind: 'owner', who: 'you' }),
    };
  // "artifact, enchantment, or creature with flying" (Broken Wings): a trailing "with …" belongs
  // to the last alternative only, so an artifact without flying is still a legal target.
  {
    const list = text.match(/^((?:[a-z]+, )+(?:or )?|[a-z]+ or )([a-z]+) (with .+)$/);
    if (list !== null) {
      const heads = (list[1] as string)
        .replace(/,? or $|, $/, '')
        .split(/, (?:or )?| or /)
        .filter(Boolean);
      const types = [...heads, list[2] as string].map((word) => CARD_TYPE_SINGULARS[word]);
      if (types.some((type) => type === undefined || type === 'Instant' || type === 'Sorcery'))
        return null;
      const last = parseQualifiedTargetNoun(`${list[2] as string} ${list[3] as string}`);
      if (last === null || last.filter === undefined) return null;
      return {
        kind: 'permanent',
        filter: anyOf(
          ...types.slice(0, -1).map((type) => ofType(type as string)),
          allOf(ofType(types.at(-1) as string), last.filter),
        ),
      };
    }
  }
  let rest = text;
  const filters: Selector[] = [];
  // "target 1/1 creature" (Pendelhaven): its power and toughness, each exactly that.
  const sized = rest.match(/^(\d+)\/(\d+) (creature)$/);
  if (sized !== null) {
    const [n, t] = [Number(sized[1]), Number(sized[2])];
    return {
      kind: 'creature',
      filter: allOf(
        powerAtLeast(n),
        { kind: 'powerAtMost', n },
        { kind: 'toughnessAtLeast', n: t },
        { kind: 'toughnessAtMost', n: t },
      ),
    };
  }
  // "target creature with power X or less" (Aryel), X announced for the ability.
  const announcedPower = ` with power ${ANNOUNCED_X} or less`;
  if (rest.endsWith(announcedPower)) {
    filters.push({ kind: 'powerAtMostX' });
    rest = rest.slice(0, -announcedPower.length);
  }
  // A trailing "with power N or greater/less" or "with <keyword>".
  const power = rest.match(/^(.+) with power (\d+) or (greater|less)$/);
  const toughness = rest.match(/^(.+) with toughness (\d+) or (greater|less)$/);
  const either = rest.match(/^(.+) with power or toughness (\d+) or (greater|less)$/);
  const total = rest.match(/^(.+) with total power and toughness (\d+) or less$/);
  if (either !== null) {
    filters.push(powerOrToughness(Number(either[2]), either[3] as string));
    rest = either[1] as string;
  } else if (total !== null) {
    filters.push({ kind: 'powerPlusToughnessAtMost', n: Number(total[2]) });
    rest = total[1] as string;
  } else if (power !== null) {
    const n = Number(power[2]);
    filters.push(power[3] === 'greater' ? powerAtLeast(n) : { kind: 'powerAtMost', n });
    rest = power[1] as string;
  } else if (toughness !== null) {
    const n = Number(toughness[2]);
    filters.push(toughness[3] === 'greater' ? toughnessAtLeast(n) : { kind: 'toughnessAtMost', n });
    rest = toughness[1] as string;
  } else {
    const keyword = rest.match(/^(.+) with ([a-z ]+)$/);
    if (keyword !== null && KEYWORD_SET.has(keyword[2] as string)) {
      filters.push(withKeyword(keyword[2] as string));
      rest = keyword[1] as string;
    }
  }
  if (rest.startsWith('attacking or blocking ')) {
    filters.push({ kind: 'inCombat' });
    rest = rest.slice('attacking or blocking '.length);
  }
  // Leading qualifiers, possibly comma-separated ("nonartifact, nonblack creature").
  for (;;) {
    const m = rest.match(/^([a-z-]+),? (.+)$/);
    if (m === null) break;
    const qualifier = parseTargetQualifier(m[1] as string);
    if (qualifier === null) break;
    filters.push(qualifier);
    rest = m[2] as string;
  }
  if (filters.length === 0 && !/^[a-z]+(?: creature)?$/.test(rest)) return null;
  let kind = parseTargetNoun(rest);
  if (kind === null) {
    const compound = parseCompoundPermanentTypeNoun(rest);
    if (compound !== null) {
      kind = 'permanent';
      filters.unshift(compound);
    } else {
      // A bare subtype: "target Forest", "target Wizard"; or one with its card type, "target
      // Goblin creature" (Goblin Burrows).
      const typed = rest.match(/^([a-z]+) creature$/);
      const subtype = resolveSubtype(titleCase(typed?.[1] ?? rest), NO_CARD);
      if (subtype === null) return null;
      kind = typed === null ? 'permanent' : 'creature';
      filters.unshift(ofSubtype(subtype));
    }
  }
  if (kind === 'player' || kind === 'spell' || filters.length === 0) return null;
  return { kind, filter: filters.length === 1 ? (filters[0] as Selector) : allOf(...filters) };
}

/**
 * "(each) other attacking creature(s)" (battle cry): "other" in front of a subject the rest
 * reads, tried only after the subject parser failed.
 */
function parseOtherSubject(phrase: string, card: OracleCard): Selector | null {
  // "Nonblack creatures" (Ascendant Evincar): the color is what the rest of the subject lacks.
  const without = phrase.match(/^(?:each )?non(white|blue|black|red|green) (.+)$/);
  if (without !== null) {
    const rest = parseSubjectUntraced(without[2] as string, card);
    const color = COLOR_WORDS[without[1] as string];
    return rest === null || color === undefined ? null : allOf(not(ofColor(color)), rest);
  }
  // "Historic permanents you control" (Displaced Dinosaurs, CR 700.6), "modified creature you
  // control" (Towashi Guide-Bot, CR 700.9).
  const qualified = phrase.match(/^(historic|modified) (.+)$/);
  if (qualified !== null) {
    const rest = parseSubjectUntraced(qualified[2] as string, card);
    return rest === null ? null : allOf(QUALIFIERS[qualified[1] as string] as Selector, rest);
  }
  // "Each other creature you control that's a Fungus or Saproling" (Sporecrown Thallid).
  const tribes = phrase.match(
    /^((?:each )?(?:other )?creatures? you control) that(?:'s| are) (?:an? )?([a-z]+) or (?:an? )?([a-z]+)$/,
  );
  if (tribes !== null) {
    const rest = parseSubject(tribes[1] as string, card);
    const [a, b] = [tribes[2] as string, tribes[3] as string].map((word) =>
      CREATURE_TYPE_BY_LOWER.get(word),
    );
    return rest === null || a === undefined || b === undefined
      ? null
      : allOf(rest, anyOf(ofSubtype(a), ofSubtype(b)));
  }
  const m = phrase.match(/^(?:each )?other (.+)$/);
  if (m === null) return null;
  // "Each other non-Aura enchantment you control" (Starfield of Nyx) in its plural form.
  const rest =
    parseSubjectUntraced(m[1] as string, card) ??
    parseSubjectUntraced(
      (m[1] as string).replace(/\b(artifact|creature|enchantment|land|permanent)\b/, '$1s'),
      card,
    );
  return rest === null ? null : allOf(OTHER, rest);
}

/** "Each creature you control that you've put one or more +1/+1 counters on this turn" (Kid Loki). */
function parseGrownSubject(text: string, card: OracleCard): Selector | null {
  const m = text.match(
    /^each (.+ you control) that you've put one or more \+1\/\+1 counters on this turn$/,
  );
  const subject = m === null ? null : parseSubjectUntraced(m[1] as string, card);
  return subject === null ? null : allOf(subject, { kind: 'youPutPlusCounterThisTurn' });
}

/** `parseSubjectUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseSubject(
  ...args: Parameters<typeof parseSubjectUntraced>
): ReturnType<typeof parseSubjectUntraced> {
  const result =
    parseSubjectUntraced(...args) ?? parseOtherSubject(...args) ?? parseGrownSubject(...args);
  if (result === null) noteSlotFailure('subject', args[0]);
  return result;
}

/** `parseTriggerSubjectUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseTriggerSubject(
  ...args: Parameters<typeof parseTriggerSubjectUntraced>
): ReturnType<typeof parseTriggerSubjectUntraced> {
  let result = parseTriggerSubjectUntraced(...args);
  if (result === null) {
    // "another legendary creature you control" (Ratadrabik of Urborg): the supertype, then the
    // noun it qualifies.
    const m = args[0].match(/^(another |an? )?legendary (.+)$/);
    const rest =
      m === null ? null : parseTriggerSubjectUntraced(`${m[1] ?? ''}${m[2] as string}`, args[1]);
    if (rest !== null) result = allOf(ofSupertype('Legendary'), rest);
  }
  if (result === null) {
    // "a creature you don't control" (Grave Betrayal): an opponent controls it.
    const theirs = args[0].match(/^(.+) you don't control$/);
    if (theirs !== null)
      result = parseTriggerSubjectUntraced(`${theirs[1] as string} an opponent controls`, args[1]);
  }
  if (result === null) {
    // "a creature with a bounty counter on it" (Bounty Board).
    const counted = args[0].match(/^(.+?) with an? ([a-z]+) counter on it$/);
    const held = counted === null ? null : parseTriggerSubjectUntraced(counted[1]!, args[1]);
    if (held !== null) result = allOf(held, hasCounter(counted![2]!));
  }
  if (result === null) {
    // "a creature you control that's enchanted or equipped" (Reyav), "a creature you control with
    // mana value 5 or greater" (Doc Ock's Tentacles).
    const m = args[0].match(
      /^(.+?)(?: (that's enchanted or equipped)| with mana value (\d+) or (greater|less))$/,
    );
    const base = m === null ? null : parseTriggerSubjectUntraced(m[1] as string, args[1]);
    if (m !== null && base !== null) {
      const n = Number(m[3]);
      result = allOf(
        base,
        m[2] !== undefined
          ? anyOf({ kind: 'isEnchanted' }, { kind: 'isEquipped' })
          : m[4] === 'less'
            ? manaValueAtMost(n)
            : manaValueAtLeast(n),
      );
    }
  }
  if (result === null) noteSlotFailure('subject', args[0]);
  return result;
}

/** `parseMassSubjectUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseMassSubject(
  ...args: Parameters<typeof parseMassSubjectUntraced>
): ReturnType<typeof parseMassSubjectUntraced> {
  const result = parseMassSubjectUntraced(...args);
  if (result === null) noteSlotFailure('subject', args[0]);
  return result;
}

/** `parseCardFilterPhraseUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseCardFilterPhrase(
  ...args: Parameters<typeof parseCardFilterPhraseUntraced>
): ReturnType<typeof parseCardFilterPhraseUntraced> {
  const result = parseCardFilterPhraseUntraced(...args);
  if (result === null) noteSlotFailure('card filter', args[0]);
  return result;
}

/** `parseSearchFilterUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseSearchFilter(
  ...args: Parameters<typeof parseSearchFilterUntraced>
): ReturnType<typeof parseSearchFilterUntraced> {
  let result = parseSearchFilterUntraced(...args);
  if (result === null) {
    // "a colorless creature card" (Sanctum of Ugin).
    const m = args[0].match(/^an? colorless (.+)$/);
    const rest = m === null ? null : parseSearchFilterUntraced(`a ${m[1] as string}`, args[1]);
    if (rest !== null) result = allOf(IS_COLORLESS, rest);
  }
  if (result === null) noteSlotFailure('card filter', args[0]);
  return result;
}

/** `parseSpellFilterUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseSpellFilter(
  ...args: Parameters<typeof parseSpellFilterUntraced>
): ReturnType<typeof parseSpellFilterUntraced> {
  const result = parseSpellFilterUntraced(...args);
  if (result === null) noteSlotFailure('spell filter', args[0]);
  return result;
}

/** `parseTargetClauseUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseTargetClause(
  ...args: Parameters<typeof parseTargetClauseUntraced>
): ReturnType<typeof parseTargetClauseUntraced> {
  const result = parseTargetClauseUntraced(...args);
  if (result === null) noteSlotFailure('target', args[0]);
  return result;
}
