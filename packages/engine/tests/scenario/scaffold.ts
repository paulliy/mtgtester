/**
 * Promotion scaffolds (hill-climb S4): scenario drafts generated from a card's interpreted IR, so
 * an agent promoting a card reviews scenarios instead of writing them.
 *
 * For each ability the generator understands, it arranges a position, plays the ability through
 * the production engine (cast or activate, the stack, resolution), and writes expectations that it
 * derives from the IR alone: "draw 2" expects exactly the top two cards in hand, "destroy target
 * creature" expects the target in its owner's graveyard. It then runs every draft through the real
 * scenario runner and keeps only the ones that pass. A draft that fails is reported with its
 * failure, never written.
 *
 * What a passing draft proves: the engine does what the IR says through the normal cast or
 * activation path. What it does not prove: that the IR says what the Oracle text says. That is the
 * review the agent still owes, which is why each draft's `expectedOutcome` is written in plain
 * English from the IR, to be read against the Oracle line it names in `clauses`.
 *
 * Expectations never come from watching the engine. The engine run only chooses the script (which
 * action and which target were offered) and then confirms the draft.
 */
import type { OracleCard } from '@mtg/shared';
import type {
  Ability,
  ActivatedAbility,
  Effect,
  KeywordAbility,
  TargetSpec,
  TokenSpec,
} from '../../src/cards/ability';
import type { Condition } from '../../src/cards/condition';
import type { CardDefinition } from '../../src/cards/definition';
import { interpretCard } from '../../src/cards/interpret';
import type { Selector } from '../../src/cards/selector';
import type { Value } from '../../src/cards/value';
import type { ParsedManaCost } from '../../src/mana/cost';
import {
  buildCardScenario,
  parseCardScenarioFile,
  scenarioPattern,
  type CardResolver,
  type CardScenario,
  type CardScenarioFile,
  type PlacedSpec,
  type ScenarioExpectation,
  type ScenarioStep,
  type SeatSpec,
  type SupportCardSpec,
} from '../../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './runner';

/** Bumped when the generator's output changes shape, so a reviewer knows which drafts are whose. */
export const SCAFFOLD_VERSION = 1;

/**
 * Every draft's title ends with this until a person or agent has read its expectations against
 * the Oracle line its `clauses` names. Reviewed drafts may satisfy manifest clauses (Paul,
 * 2026-11-16); `bun run card:scaffold "<name>" --approve <id>` rewrites the mark to
 * "(generated scaffold vN, reviewed)" and names the draft in the manifest, and `check:manifest-tests` refuses a
 * manifest reference to a draft that still carries this mark.
 */
export const DRAFT_MARK = `(generated scaffold v${SCAFFOLD_VERSION}, review against the Oracle line)`;
const DRAFT_MARK_PATTERN = /\(generated scaffold v(\d+), review against the Oracle line\)$/;
export const REVIEWED_DRAFT_MARK_PATTERN = /\(generated scaffold v(\d+), reviewed\)$/;

/** Whether a scenario title is a generated draft nobody has reviewed yet. */
export const isUnreviewedDraft = (title: string): boolean => DRAFT_MARK_PATTERN.test(title);

/** The title with its draft mark rewritten as reviewed; any other title is returned unchanged. */
export const markReviewed = (title: string): string =>
  title.replace(DRAFT_MARK_PATTERN, '(generated scaffold v$1, reviewed)');

/** One part of a card the generator looked at, and what became of it. */
export interface ScaffoldUnit {
  /** The definition part, as mutation labels name it: `spellAbility`, `triggers[0]`, `keywords`. */
  part: string;
  /** The 1-based Oracle line it exercises, or null when no single line could be named. */
  clause: number | null;
  /**
   * `scaffolded`: a draft passed and is in the file. `unsupported`: the generator does not draft
   * this shape (the reason says which part). `failed`: a draft was built but did not pass; the
   * reason is the runner's failure. On a reviewed card a failure is a generator gap; on an
   * unreviewed card it may be a card bug, and is worth a look either way.
   */
  status: 'scaffolded' | 'unsupported' | 'failed';
  reason?: string;
  scenarioIds: string[];
}

export interface ScaffoldResult {
  card: string;
  /** The file of passing drafts; `scenarios` is empty when nothing passed. */
  file: CardScenarioFile;
  units: ScaffoldUnit[];
}

const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// ── Support cards ────────────────────────────────────────────────────────────────────────────

const FOE = 'Scaffold Foe';
const ALLY = 'Scaffold Ally';
const RELIC = 'Scaffold Relic';
const CHARM = 'Scaffold Charm';
const PLOT = 'Scaffold Plot';
const PAGE = (n: number) => `Scaffold Page ${n}`;

const creatureSpec = (name: string, toughness: number): SupportCardSpec => ({
  name,
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power: '1',
  toughness: String(toughness),
});

// ── Values and clauses ───────────────────────────────────────────────────────────────────────

/** A constant `Value`, or null for anything that depends on the game. */
function constant(value: Value | number | undefined): number | null {
  if (typeof value === 'number') return value;
  if (value !== undefined && value.kind === 'const') return value.n;
  return null;
}

/** Front-face Oracle lines with reminder text removed, as clause numbers count them. */
function oracleLines(card: OracleCard): string[] {
  return card.oracleText.split('\n').map((line) => line.replace(/\s*\([^)]*\)/g, '').trim());
}

/** "When …", "At …", or the same after an ability word ("Revolt — At the beginning of …"). */
const TRIGGER_LINE = /^(?:[A-Z][\w' -]* — )?(?:when|whenever|at)\b/i;
/** "{2}, {T}: …", "Equip {1}", "Boast — {1}{R}: …": a cost before a colon outside quotes. */
const ACTIVATED_LINE = /^[^"“]*?:\s/;
const MANA_LINE = /:\s*add\b/i;

/** Lines a spell's own effect could be on: not keywords, costs, triggers or activations. */
function spellLines(lines: string[], keywordLines: Set<number>): number[] {
  return lines.flatMap((line, index) =>
    line === '' ||
    keywordLines.has(index + 1) ||
    TRIGGER_LINE.test(line) ||
    ACTIVATED_LINE.test(line) ||
    /\b(?:costs? \{?\d*\}? ?less|additional cost|can't be countered)\b/i.test(line)
      ? []
      : [index + 1],
  );
}

const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9{}]+/g) ?? [];

/** The line an ability's description is closest to, when one clearly wins. */
function bestLine(description: string | undefined, candidates: number[], lines: string[]) {
  if (candidates.length === 1) return candidates[0]!;
  if (description === undefined || candidates.length === 0) return null;
  const want = new Set(words(description));
  const scored = candidates
    .map((line) => {
      const have = words(lines[line - 1]!);
      const shared = have.filter((word) => want.has(word)).length;
      return { line, score: shared / Math.max(1, Math.max(have.length, want.size)) };
    })
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (first === undefined || first.score < 0.5) return null;
  if (second !== undefined && second.score >= first.score - 0.15) return null;
  return first.line;
}

/** The engine's keyword name as the Oracle text writes it: `firstStrike` is "first strike". */
const keywordText = (keyword: string): string =>
  keyword.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

// ── Effects: arrangement and expectations ─────────────────────────────────────────────────────

type Seat = 'P1' | 'P2' | 'P3' | 'P4';
const OPPONENTS: Seat[] = ['P2', 'P3', 'P4'];

/** What one ability's draft needs and what it must show, built up effect by effect. */
interface Draft {
  seats: Record<Seat, SeatSpec>;
  support: Map<string, SupportCardSpec>;
  /** Preferred choice per target slot: a seat or a support card name. */
  /** Target slots a control change has drafted, with the untap and the keywords after it. */
  stolen?: Set<unknown>;
  slotChoice: Map<number, string>;
  lifeDelta: Record<Seat, number>;
  energyDelta: number;
  expect: ScenarioExpectation[];
  outcome: string[];
  /** Library cards the draft has used, so two library effects do not share them. */
  libraryUsed: boolean;
  /** Pages P1's library top has dealt so far to draw, mill, scry and surveil, in order. */
  pagesTaken: number;
  /** Where the last page-taking effect put its cards (null for the bottom). */
  lastLibrary: 'hand' | 'graveyard' | null;
  /** Exact descriptions of per-card choices to make (a scry's "Put … on the bottom"). */
  choices: string[];
  /** The card's printed power and toughness, for an effect on its own source. */
  sourcePower: string | null;
  sourceToughness: string | null;
  /** Names a later choice may pick by (a search's "Find Island"). */
  prefer: string[];
  /** Basics the draft pays with, which a search must not find. */
  avoid: Set<string>;
  /** Creatures that attack P2 when a combat comes up. */
  attackers: string[];
  /** The damage the trigger's event dealt, for a "that much" amount (`damageDealt`). */
  damageDealt?: number;
  /** The card's own types, so a mass effect the draft arranges never takes the card itself. */
  sourceTypes: readonly string[];
  /** Whether the card does something of its own as it enters, which a copy of it does too. */
  sourceEnters?: boolean;
  /** What a `destroyEach` destroyed: P2's arranged nontoken permanents, by whether a creature. */
  destroyed?: { count: number; creature: boolean };
  /** Tokens created tapped and attacking P2: only an attack trigger's combat has them deal damage. */
  attackingTokens?: boolean;
  /** Token copies of the watched permanent ("a copy of that creature"); the watch start places them. */
  copiesOfWatched?: number;
  /** Whom "that player" names: P1, who plays or casts the support card that fires the trigger. */
  eventPlayer?: Seat;
  /** The one token an earlier effect created, for "put a counter on it". */
  createdToken?: string;
  /** P1 first casts BAIT, the spell this one counters. */
  bait?: boolean;
  /** What the card gives the creature it is attached to, when that is all constant. */
  attachedBonus?: { power: number; toughness: number; keywords: KeywordAbility[] } | undefined;
}

const BASIC_TYPES: Record<string, string> = {
  Plains: 'Plains',
  Island: 'Island',
  Swamp: 'Swamp',
  Mountain: 'Mountain',
  Forest: 'Forest',
};

/** Whether a basic land matches a search filter built from type, subtype and supertype leaves. */
function basicMatches(selector: Record<string, unknown>, basic: string): boolean | null {
  switch (selector['kind']) {
    case 'allOf':
    case 'anyOf': {
      const results = (selector['of'] as Record<string, unknown>[]).map((child) =>
        basicMatches(child, basic),
      );
      if (results.some((result) => result === null)) return null;
      return selector['kind'] === 'allOf' ? results.every(Boolean) : results.some(Boolean);
    }
    case 'type':
      return selector['value'] === 'Land';
    case 'subtype':
      return selector['value'] === basic;
    case 'supertype':
      return selector['value'] === 'Basic';
    default:
      return null;
  }
}

/** "Harmful" target effects aim at P2's permanent or P2; helpful ones at P1's. */
const HARMFUL = new Set([
  'destroy',
  'exile',
  'returnToHand',
  'tapTarget',
  'dealDamage',
  'loseLifeTarget',
]);

/** The permanent a slot of this kind is offered, and whose it is, for a harmful or helpful effect. */
function permanentFor(kind: TargetSpec['kind'], harmful: boolean): string | null {
  switch (kind) {
    case 'creature':
    case 'permanent':
    case 'nonlandPermanent':
    case 'anyTarget':
      return harmful ? FOE : ALLY;
    case 'artifact':
    case 'artifactOrEnchantment':
    case 'artifactEnchantmentOrPlaneswalker':
      return harmful ? RELIC : null;
    case 'enchantment':
      return harmful ? CHARM : null;
    case 'land':
      return harmful ? PLOT : null;
    default:
      return null;
  }
}

const SUPPORT_OF: Record<string, (toughness: number) => SupportCardSpec> = {
  [FOE]: (toughness) => creatureSpec(FOE, toughness),
  [ALLY]: (toughness) => creatureSpec(ALLY, toughness),
  [RELIC]: () => ({ name: RELIC, typeLine: 'Artifact', manaCost: '{1}' }),
  [CHARM]: () => ({ name: CHARM, typeLine: 'Enchantment', manaCost: '{1}' }),
  [PLOT]: () => ({ name: PLOT, typeLine: 'Land' }),
};

/** The permanent that pays a one-permanent "sacrifice another [kind]" cost. */
function sacrificedPermanent(cost: Record<string, unknown>): SupportCardSpec | null {
  const { kind: _kind, selector, allowSelf: _allowSelf, ...rider } = cost;
  if (Object.keys(rider).length > 0) return null;
  const whole = selector as Record<string, unknown> | undefined;
  const parts = whole?.['kind'] === 'allOf' ? (whole['of'] as Record<string, unknown>[]) : [whole];
  const kinds = parts.filter((part) => part !== undefined && part['kind'] !== 'controller');
  const spec = graveyardCard(kinds.length === 0 ? undefined : { kind: 'allOf', of: kinds });
  return spec === null ? null : { ...spec, name: 'Scaffold Offering' };
}

/** A card a graveyard target with this filter accepts, or null for a filter it cannot read. */
function graveyardCard(filter: unknown): SupportCardSpec | null {
  const types = (selector: Record<string, unknown> | undefined): string[] | null => {
    if (selector === undefined) return ['Creature'];
    if (selector['kind'] === 'type') return [selector['value'] as string];
    if (selector['kind'] === 'manaValueAtMost') return (selector['n'] as number) >= 1 ? [] : null;
    if (selector['kind'] !== 'anyOf' && selector['kind'] !== 'allOf') return null;
    const parts = (selector['of'] as Record<string, unknown>[]).map(types);
    if (parts.some((part) => part === null)) return null;
    const named = parts.flat() as string[];
    // Two types at once ("artifact creature card") is a card this does not make.
    return selector['kind'] === 'allOf' && parts.filter((part) => part!.length > 0).length > 1
      ? null
      : named;
  };
  const accepted = types(filter as Record<string, unknown> | undefined);
  if (accepted === null) return null;
  if (accepted.length === 0 || accepted.includes('Creature'))
    return creatureSpec('Scaffold Keepsake', 1);
  const type = accepted.find((name) =>
    ['Artifact', 'Enchantment', 'Instant', 'Sorcery', 'Land'].includes(name),
  );
  if (type === undefined) return null;
  return {
    name: 'Scaffold Keepsake',
    typeLine: type,
    ...(type === 'Land' ? {} : { manaCost: '{1}' }),
    ...(type === 'Instant' || type === 'Sorcery' ? { oracleText: 'You gain 1 life.' } : {}),
  };
}

const FIND = 'Scaffold Find';

/** A card a library search or dig with this filter accepts, or null for one it cannot read. */
function findCard(selector: Selector): SupportCardSpec | null {
  const read = (part: Selector): { types: string[]; subtypes: string[] } | null => {
    switch (part.kind) {
      case 'type':
        return { types: [part.value], subtypes: [] };
      case 'subtype':
        return { types: [], subtypes: [part.value] };
      case 'anyOf':
        return part.of.map(read).find((option) => option !== null) ?? null;
      case 'allOf': {
        const parts = part.of.map(read);
        if (parts.some((option) => option === null)) return null;
        return {
          types: parts.flatMap((option) => option!.types),
          subtypes: parts.flatMap((option) => option!.subtypes),
        };
      }
      default:
        return null;
    }
  };
  const wanted = read(selector);
  if (wanted === null || wanted.types.length > 1 || wanted.subtypes.length > 1) return null;
  const subtype = wanted.subtypes[0];
  const implied =
    subtype === 'Equipment' || subtype === 'Vehicle'
      ? 'Artifact'
      : subtype === 'Aura'
        ? null
        : 'Creature';
  const type = wanted.types[0] ?? implied;
  if (type === null || type === 'Planeswalker' || type === 'Battle') return null;
  if (type === 'Land' && subtype !== undefined) return null;
  const typeLine = subtype === undefined ? type : `${type} — ${subtype}`;
  return {
    name: FIND,
    typeLine,
    ...(type === 'Land' ? {} : { manaCost: '{1}' }),
    ...(type === 'Creature' ? { power: '1', toughness: '1' } : {}),
    ...(type === 'Instant' || type === 'Sorcery' ? { oracleText: 'You gain 1 life.' } : {}),
  };
}

const MASS_TYPES = ['Creature', 'Artifact', 'Enchantment'] as const;

/**
 * Whether a mass removal takes P2's plain one-mana permanent of `type` (a creature is a green
 * 1/1), or null when the selector asks about something the draft doesn't arrange.
 */
function takesFoe(selector: Selector, type: string): boolean | null {
  switch (selector.kind) {
    case 'type':
      return selector.value === type;
    case 'controller':
      return selector.who === 'opponents' ? true : selector.who === 'you' ? false : null;
    case 'hasAnyCounter':
    case 'hasCounter':
      return false;
    case 'manaValueAtMost':
      return selector.n >= 1;
    case 'powerAtLeast':
      return type === 'Creature' ? selector.n <= 1 : false;
    case 'color':
      return type === 'Creature' && selector.value === 'G';
    case 'not': {
      const taken = takesFoe(selector.of, type);
      return taken === null ? null : !taken;
    }
    case 'anyOf':
    case 'allOf': {
      const each = selector.of.map((part) => takesFoe(part, type));
      if (each.includes(null)) return null;
      return selector.kind === 'anyOf' ? each.includes(true) : !each.includes(false);
    }
    default:
      return null;
  }
}

/** "… your opponents control": the card itself is never taken. */
const sparesYours = (selector: Selector): boolean =>
  (selector.kind === 'controller' && selector.who === 'opponents') ||
  (selector.kind === 'allOf' && selector.of.some(sparesYours));

/** Whether a plain sorcery card could match: such a filter would take the draft's other cards. */
const acceptsSorcery = (selector: Selector): boolean => {
  switch (selector.kind) {
    case 'type':
      return selector.value === 'Sorcery';
    case 'subtype':
      return false;
    case 'anyOf':
      return selector.of.some(acceptsSorcery);
    case 'allOf':
      return selector.of.every(acceptsSorcery);
    default:
      return true;
  }
};

/** Places a support permanent for a slot (once) and returns its name. */
function placeTarget(draft: Draft, slot: number, name: string, toughness = 2): string {
  const owner: Seat = name === ALLY ? 'P1' : 'P2';
  if (!draft.support.has(name)) {
    draft.support.set(name, SUPPORT_OF[name]!(toughness));
    (draft.seats[owner].battlefield ??= []).push(name);
  }
  draft.slotChoice.set(slot, name);
  return name;
}

function ownerOf(name: string): Seat {
  return name === ALLY ? 'P1' : 'P2';
}

/** The next `n` pages of P1's arranged library top, in order. */
function takePages(draft: Draft, n: number): string[] {
  const pages = Array.from({ length: n }, (_, index) => PAGE(draft.pagesTaken + index + 1));
  draft.pagesTaken += n;
  return pages;
}

/**
 * Arranges the pages the effects took plus one more, and checks the extra one stayed where it
 * was: not in the zone the last draw or mill put cards into.
 */
function finishLibrary(draft: Draft): void {
  if (draft.pagesTaken === 0) return;
  const pages = Array.from({ length: draft.pagesTaken + 1 }, (_, index) => PAGE(index + 1));
  for (const page of pages) draft.support.set(page, creatureSpec(page, 1));
  draft.seats.P1.libraryTop = pages;
  draft.libraryUsed = true;
  if (draft.lastLibrary !== null)
    draft.expect.push({
      zone: { player: 'P1', zone: draft.lastLibrary, lacks: [pages[draft.pagesTaken]!] },
    });
}

/** What an effect on "any number of" or "up to N" targets does to the one target a draft picks. */
const ONE_TARGET: Partial<Record<Effect['op'], string>> = {
  destroyEachChosen: 'destroy',
  exileEachChosen: 'exile',
  tapEachChosen: 'tapTarget',
  untapEachChosen: 'untapTarget',
  returnToHandEachChosen: 'returnToHand',
  reanimateEachChosen: 'graveyardToBattlefield',
  putCountersEachChosen: 'putCounters',
  pumpEachChosenUntilEot: 'pumpUntilEot',
  grantKeywordEachChosenUntilEot: 'grantKeywordUntilEot',
};
const COPIED_FIELDS = new Set(['op', 'counter', 'count', 'power', 'toughness', 'keyword']);

function asOneTarget(effect: Effect): Effect {
  const op = ONE_TARGET[effect.op];
  // A rider ("those permanents are 4/4 creatures") is not drafted.
  const { targetSlot, ...rest } = effect as Effect & { targetSlot: number };
  if (op === undefined || Object.keys(rest).some((key) => !COPIED_FIELDS.has(key))) return effect;
  return { ...rest, op, target: targetSlot } as Effect;
}

/**
 * Adds one effect to the draft: what to arrange and what to expect. Returns null when the
 * effect is one the generator does not draft, with the reason.
 */
function addEffect(
  draft: Draft,
  given: Effect,
  ability: Ability,
  sourceName: string,
): string | null {
  const effect = asOneTarget(given);
  const targetSlot = (ref: unknown): { slot: number; spec: TargetSpec } | null =>
    typeof ref === 'number' && ability.targets[ref] !== undefined
      ? { slot: ref, spec: ability.targets[ref]! }
      : null;
  // "Up to one target Zombie you control": the drafted creature has no such type to choose it by.
  if (
    effect !== given &&
    ['putCounters', 'grantKeywordUntilEot', 'pumpUntilEot'].includes(effect.op) &&
    (targetSlot((effect as { target?: unknown }).target)?.spec as { filter?: Selector } | undefined)
      ?.filter !== undefined
  )
    return `the ${given.op} effect on a restricted target`;
  const amountOf = (value: Value | number | undefined): number | null => {
    // "For each creature destroyed this way": the arranged permanents an earlier `destroyEach`
    // destroyed, all P2's and nontoken; a count of none would show nothing, so it is refused.
    if (typeof value === 'object' && value !== null && value.kind === 'destroyedThisWay') {
      const destroyed = draft.destroyed;
      if (destroyed === undefined || value.controlledByYou === true) return null;
      if (value.creature === true && !destroyed.creature) return null;
      return destroyed.count;
    }
    // "Equal to that creature's toughness": the printed size of the creature already placed for the
    // slot. An effect that also changed its size makes the draft wrong, and its dry run rejects it.
    if (
      typeof value === 'object' &&
      value !== null &&
      (value.kind === 'toughnessOfTarget' || value.kind === 'powerOfTarget')
    ) {
      const placed = draft.support.get(
        (typeof value.target === 'number' ? draft.slotChoice.get(value.target) : undefined) ?? '',
      );
      const size = Number(value.kind === 'powerOfTarget' ? placed?.power : placed?.toughness);
      return Number.isInteger(size) && size > 0 ? size : null;
    }
    // "That much damage" of the source's own unblocked combat damage: its printed power.
    if (
      typeof value === 'object' &&
      value !== null &&
      value.kind === 'damageDealt' &&
      ability.trigger?.when === 'dealsCombatDamageToPlayer' &&
      ability.trigger.subject.kind === 'self'
    ) {
      const power = Number(draft.sourcePower);
      return Number.isInteger(power) && power > 0 ? power : null;
    }
    const n = constant(value);
    return n === null || n < 0 ? null : n;
  };
  const e = effect as Effect & Record<string, unknown>;
  switch (effect.op) {
    case 'draw':
    case 'mill': {
      if (
        effect.op === 'draw' &&
        (e['player'] ?? 'controller') !== 'controller' &&
        !(e['player'] === 'eventPlayer' && draft.eventPlayer === 'P1')
      )
        return 'draw for another player';
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return `${effect.op} a non-constant count`;
      if (draft.libraryUsed) return 'two library effects in one ability';
      // Pages are dealt from P1's arranged library top in order; the one after the last card an
      // effect takes must stay put, which `finishLibrary` checks.
      const pages = takePages(draft, n);
      const zone = effect.op === 'draw' ? 'hand' : 'graveyard';
      draft.lastLibrary = zone;
      draft.expect.push({ zone: { player: 'P1', zone, has: pages } });
      draft.outcome.push(
        effect.op === 'draw'
          ? `P1 draws exactly ${n} card${n === 1 ? '' : 's'}`
          : `P1 mills exactly ${n} card${n === 1 ? '' : 's'}`,
      );
      return null;
    }
    case 'counterUnlessControllerPays':
    case 'counter': {
      // P1 counters a free creature spell of its own. Its lands pay for the counterspell exactly,
      // so nothing is left for "unless its controller pays".
      const { op, target, exileIfCountered, counteredTo, ...rest } = e;
      const { cost: _cost, ...unpaid } = rest;
      const riders = op === 'counter' ? rest : unpaid;
      if (Object.values(riders).some((rider) => rider !== undefined))
        return 'a counter effect with a rider';
      if (targetSlot(target)?.spec.kind !== 'spell') return 'a counter without a spell target';
      if (counteredTo !== undefined && counteredTo !== 'hand')
        return 'a counter that puts the spell into a library';
      draft.bait = true;
      draft.support.set(BAIT.name, BAIT);
      draft.seats.P1.hand = [...(draft.seats.P1.hand ?? []), BAIT.name];
      draft.slotChoice.set(target as number, BAIT.name);
      const zone = counteredTo ?? (exileIfCountered === true ? 'exile' : 'graveyard');
      draft.expect.push({ zone: { player: 'P1', zone, has: [BAIT.name] } });
      draft.expect.push({ zone: { player: 'P1', zone: 'battlefield', lacks: [BAIT.name] } });
      draft.outcome.push(`${BAIT.name} is countered and goes to P1's ${zone}`);
      return null;
    }
    case 'discardEachPlayer': {
      // Each player who discards holds exactly one card.
      const { op: _op, scope, count, ...riders } = e;
      if (Object.values(riders).some((rider) => rider !== undefined))
        return 'a discard for each player with a rider';
      if (amountOf(count as Value) !== 1) return 'a discard of several cards';
      if (scope !== 'opponents') return 'a discard P1 takes part in';
      for (const seat of ['P2', 'P3', 'P4'] as const) {
        const scrap = `Scaffold Scrap ${seat}`;
        draft.support.set(scrap, creatureSpec(scrap, 1));
        (draft.seats[seat].hand ??= []).push(scrap);
        draft.choices.push(`Discard ${scrap}`);
        draft.expect.push({ zone: { player: seat, zone: 'graveyard', has: [scrap] } });
      }
      draft.outcome.push('each opponent discards its one card');
      return null;
    }
    case 'discard': {
      // P1 holds one more card and chooses it, whatever else is in the hand.
      if (e['count'] !== 1) return 'a discard of several cards';
      if (draft.support.has(FIND)) return 'two uses of the found card';
      draft.support.set(FIND, creatureSpec(FIND, 1));
      (draft.seats.P1.hand ??= []).push(FIND);
      draft.choices.push(`Discard ${FIND}`);
      draft.expect.push({ zone: { player: 'P1', zone: 'graveyard', has: [FIND] } });
      draft.outcome.push(`P1 discards ${FIND}`);
      return null;
    }
    case 'scry':
    case 'surveil': {
      if ((e['player'] ?? 'controller') !== 'controller') return `${effect.op} for another player`;
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return `${effect.op} a non-constant count`;
      if (draft.libraryUsed) return 'two library effects in one ability';
      // Every looked-at card goes away (bottom or graveyard), so a later draw shows the scry
      // happened, and the event counts how many were looked at.
      const pages = takePages(draft, n);
      if (effect.op === 'scry' && n > 1) draft.choices.push('Keep the current bottom order');
      for (const page of pages)
        draft.choices.push(
          effect.op === 'scry' ? `Put ${page} on the bottom` : `Put ${page} into your graveyard`,
        );
      draft.expect.push({
        event: {
          type: effect.op,
          payload: effect.op === 'scry' ? `"looked":${n},"bottomed":${n}` : `"looked":${n}`,
          count: 1,
        },
      });
      if (effect.op === 'surveil') {
        draft.expect.push({ zone: { player: 'P1', zone: 'graveyard', has: pages } });
        draft.lastLibrary = 'graveyard';
      } else draft.lastLibrary = null;
      draft.outcome.push(
        effect.op === 'scry'
          ? `P1 scries ${n} and puts ${pages.join(', ')} on the bottom`
          : `P1 surveils ${n} and puts ${pages.join(', ')} into the graveyard`,
      );
      return null;
    }
    case 'gainLife':
    case 'loseLife': {
      const amount = e['amount'] as Value | undefined;
      const n =
        typeof amount === 'object' &&
        amount !== null &&
        (amount as { kind?: string }).kind === 'damageDealt'
          ? (draft.damageDealt ?? null)
          : amountOf(amount);
      if (n === null) return `${effect.op} a non-constant amount`;
      draft.lifeDelta.P1 += effect.op === 'gainLife' ? n : -n;
      draft.outcome.push(`P1 ${effect.op === 'gainLife' ? 'gains' : 'loses'} ${n} life`);
      return null;
    }
    case 'conditionalEffect': {
      const holds = knownBranch(effect.condition);
      if (holds === null) return 'a conditional effect';
      for (const one of holds ? effect.then : (effect.else ?? [])) {
        const reason = addEffect(draft, one, ability, sourceName);
        if (reason !== null) return reason;
      }
      return null;
    }
    case 'unlessPays': {
      // Nobody has mana to spare: P1's lands pay for the card exactly and P2 has none, so the
      // penalty always comes.
      const { op: _op, payer, target, cost, aid: _aid, then, ...riders } = e;
      if (Object.values(riders).some((rider) => rider !== undefined))
        return 'an unless-pays effect with a rider';
      if (payer !== 'controller' && payer !== 'targetController')
        return 'an unless-pays effect for another payer';
      if (payer === 'targetController' && targetSlot(target as number) === null)
        return 'an unless-pays effect without its target';
      const price = cost as ParsedManaCost | undefined;
      if (price === undefined || price.generic < 1) return 'an unless-pays effect without mana';
      draft.outcome.push(
        `${payer === 'controller' ? 'P1' : "the target's controller"} can't pay the mana`,
      );
      for (const one of then as Effect[]) {
        const reason = addEffect(draft, one, ability, sourceName);
        if (reason !== null) return reason;
      }
      return null;
    }
    case 'doubleLifeTotal': {
      // The target player (P1 unless the slot picked another) at the starting 40 goes to 80; an
      // earlier life change would make the doubled amount depend on the order, so it is left out.
      const target = targetSlot(e['target']);
      if (target === null || target.spec.kind !== 'player')
        return 'doubleLifeTotal without a player slot';
      const seat = (draft.slotChoice.get(target.slot) ?? 'P1') as Seat;
      if (draft.lifeDelta[seat] !== 0) return 'a life change before the doubling';
      draft.slotChoice.set(target.slot, seat);
      draft.lifeDelta[seat] += STARTING_LIFE;
      draft.outcome.push(
        `the target player's (${seat}) life total doubles, from ${STARTING_LIFE} to ${2 * STARTING_LIFE}`,
      );
      return null;
    }
    case 'resolvingSpellShuffleIntoLibrary':
      draft.expect.push(
        { zone: { player: 'P1', zone: 'library', has: [sourceName] } },
        { zone: { player: 'P1', zone: 'graveyard', lacks: [sourceName] } },
      );
      draft.outcome.push(`${sourceName} is shuffled into P1's library, not put into the graveyard`);
      return null;
    case 'eachOpponentLosesLife':
    case 'eachOpponentDamage': {
      if (e['emptyHandOnly'] !== undefined) return 'a condition on the opponents';
      const n = amountOf(e['amount'] as Value);
      if (n === null) return `${effect.op} a non-constant amount`;
      // "Each other opponent" (Hydra Omnivore): all but P2, the player its trigger's event names.
      const spared = e['exceptEventPlayer'] === true ? 'P2' : null;
      for (const seat of OPPONENTS) if (seat !== spared) draft.lifeDelta[seat] -= n;
      draft.outcome.push(
        effect.op === 'eachOpponentLosesLife'
          ? `each opponent loses ${n} life`
          : `${sourceName} deals ${n} damage to each ${spared === null ? '' : 'other '}opponent`,
      );
      return null;
    }
    case 'playersMayAvoid': {
      // The opponents have no cards or permanents to avoid it with (Perforating Artist).
      const n = constant(e['loses'] as Value | undefined);
      if (n === null || Object.keys(e).some((key) => !['op', 'ways', 'loses'].includes(key)))
        return `the ${effect.op} effect`;
      for (const seat of OPPONENTS) draft.lifeDelta[seat] -= n;
      draft.outcome.push(`each opponent, with nothing to give up, loses ${n} life`);
      return null;
    }
    case 'exileTargetPlayerGraveyard': {
      // P2 has one card in the graveyard to lose.
      const target = targetSlot(e['target']);
      if (target === null) return 'a graveyard not targeted';
      draft.slotChoice.set(target.slot, 'P2');
      draft.support.set(FIND, creatureSpec(FIND, 1));
      (draft.seats.P2.graveyard ??= []).push(FIND);
      draft.expect.push({ zone: { player: 'P2', zone: 'exile', has: [FIND] } });
      draft.outcome.push(`the target player (P2) has ${FIND} exiled from the graveyard`);
      return null;
    }
    case 'attachSelfTo': {
      // Equip: the creature it moves to has its power, toughness and keywords.
      const target = targetSlot(e['target']);
      if (target === null) return 'an attachment to a non-target';
      const bonus = draft.attachedBonus;
      if (bonus === undefined) return 'an attachment whose bonus is not constant';
      if (permanentFor(target.spec.kind, false) !== ALLY || draft.support.has(ALLY))
        return `an attachment to a ${target.spec.kind} slot`;
      if (Object.keys(target.spec).some((key) => key !== 'kind' && key !== 'controller'))
        return 'an attachment to a filtered creature';
      placeTarget(draft, target.slot, ALLY);
      const { power, toughness, keywords } = bonus;
      draft.expect.push({
        stats: { card: ALLY, player: 'P1', power: 1 + power, toughness: 2 + toughness },
      });
      if (keywords.length > 0)
        draft.expect.push({ keywords: { card: ALLY, player: 'P1', has: keywords } });
      draft.outcome.push(`${sourceName} is attached to ${ALLY}, a ${1 + power}/${2 + toughness}`);
      return null;
    }
    case 'returnSelfFromGraveyardToBattlefield': {
      const { op: _op, tapped, ...rider } = e;
      if (Object.keys(rider).length > 0) return 'a return to the battlefield with a rider';
      draft.expect.push(
        { zone: { player: 'P1', zone: 'battlefield', has: [sourceName] } },
        { zone: { player: 'P1', zone: 'graveyard', lacks: [sourceName] } },
        { tapped: { card: sourceName, equals: tapped === true, player: 'P1' } },
      );
      draft.outcome.push(
        `${sourceName} returns to the battlefield${tapped === true ? ' tapped' : ''}`,
      );
      return null;
    }
    case 'createTokenCopyOfSourceCard': {
      // Embalm and eternalize (CR 702.128, 702.129): the card is exiled as a cost, and a token
      // that's a copy of it enters, white or black, a Zombie, and for eternalize a 4/4.
      if (draft.sourceEnters === true) return 'a token copy that also acts on arrival';
      const power = e['basePower'] ?? Number(draft.sourcePower);
      const toughness = e['baseToughness'] ?? Number(draft.sourceToughness);
      if (typeof power !== 'number' || typeof toughness !== 'number')
        return 'a token copy with no printed size';
      draft.expect.push(
        { event: { type: 'tokenCreated', payload: escapeRegex(`"${sourceName}`), count: 1 } },
        { zone: { player: 'P1', zone: 'battlefield', has: [sourceName] } },
        { stats: { card: sourceName, player: 'P1', power, toughness } },
      );
      draft.outcome.push(`P1 has a ${power}/${toughness} token copy of ${sourceName}`);
      return null;
    }
    case 'shuffleGraveyardIntoLibrary': {
      // One card waits in the graveyard of P1, or of the targeted P2, and leaves it.
      const player = e['player'];
      const target = player === undefined ? null : targetSlot(player);
      if (player !== undefined && target === null) return 'a graveyard not targeted';
      const seat: Seat = target === null ? 'P1' : 'P2';
      if (target !== null) draft.slotChoice.set(target.slot, seat);
      draft.support.set(FIND, creatureSpec(FIND, 1));
      (draft.seats[seat].graveyard ??= []).push(FIND);
      const gone = e['withSource'] === true ? [FIND, sourceName] : [FIND];
      draft.expect.push({ zone: { player: seat, zone: 'graveyard', lacks: gone } });
      draft.outcome.push(`${gone.join(' and ')} is shuffled into ${seat}'s library`);
      return null;
    }
    case 'ringTemptsYou': {
      // The Ring tempts P1 once (CR 701.54): one event, counting P1's first temptation.
      draft.expect.push({
        event: { type: 'ringTempts', payload: '"player":"P1","times":1', count: 1 },
      });
      draft.outcome.push('the Ring tempts P1 for the first time');
      return null;
    }
    case 'sacrificeSelfUnless': {
      // The draft arranges no permanent the selector accepts, so nothing is offered and the
      // source is sacrificed (Karoo, Quickling); returning or tapping one is a hand-written case.
      draft.expect.push({ zone: { player: 'P1', zone: 'graveyard', has: [sourceName] } });
      draft.outcome.push(
        `nothing qualifies to ${e['action'] === 'tap' ? 'tap' : 'return'}, so ${sourceName} is sacrificed`,
      );
      return null;
    }
    case 'gainEnergy': {
      const n = amountOf(e['amount'] as Value);
      if (n === null) return 'energy of a non-constant amount';
      draft.energyDelta += n;
      draft.outcome.push(`P1 gets ${n} energy`);
      return null;
    }
    case 'eachPlayerDraws': {
      if (e['controlling'] !== undefined || e['exceptEventPlayer'] !== undefined)
        return 'a draw for only some players';
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'draw a non-constant count';
      if (draft.libraryUsed) return 'two library effects in one ability';
      if (e['scope'] === 'all') {
        const reason = addEffect(
          draft,
          { op: 'draw', count: e['count'] } as Effect,
          ability,
          sourceName,
        );
        if (reason !== null) return reason;
      }
      // Each opponent has the cards it draws on top of its own library, and one more that stays.
      const pages = Array.from({ length: n + 1 }, (_, index) => PAGE(index + 1));
      for (const page of pages) draft.support.set(page, creatureSpec(page, 1));
      for (const seat of OPPONENTS) {
        if (draft.seats[seat].libraryTop !== undefined) return 'two library effects in one ability';
        draft.seats[seat].libraryTop = pages;
        draft.expect.push({
          zone: { player: seat, zone: 'hand', has: pages.slice(0, n), lacks: [pages[n]!] },
        });
      }
      draft.outcome.push(`each opponent draws exactly ${n} card${n === 1 ? '' : 's'}`);
      return null;
    }
    case 'gainLifeTarget':
    case 'drawTarget':
    case 'loseLifeTarget': {
      // "That player" of the trigger's event: the draft has P1 cause it.
      if (e['target'] === 'eventPlayer' && draft.eventPlayer === 'P1')
        return addEffect(
          draft,
          (effect.op === 'drawTarget'
            ? { op: 'draw', count: e['count'] }
            : { op: 'loseLife', amount: e['amount'] }) as Effect,
          ability,
          sourceName,
        );
      // "Its controller loses 1 life" (Vapor Snag): the player whose permanent an earlier effect
      // of the draft placed for that slot.
      const controlled = (e['target'] as { controllerOf?: unknown } | undefined)?.controllerOf;
      const placed = typeof controlled === 'number' ? draft.slotChoice.get(controlled) : undefined;
      if (effect.op !== 'drawTarget' && placed !== undefined && draft.support.has(placed)) {
        const life = amountOf(e['amount'] as Value);
        if (life === null || life === 0) return `${effect.op} a non-constant amount`;
        const gains = effect.op === 'gainLifeTarget';
        const seat = ownerOf(placed);
        draft.lifeDelta[seat] += gains ? life : -life;
        draft.outcome.push(`its controller (${seat}) ${gains ? 'gains' : 'loses'} ${life} life`);
        return null;
      }
      if (effect.op === 'gainLifeTarget') return 'gainLifeTarget without a placed permanent';
      const target = targetSlot(e['target']);
      if (target === null || target.spec.kind !== 'player')
        return `${effect.op} without a player slot`;
      const n = amountOf((e['count'] ?? e['amount']) as Value);
      if (n === null) return `${effect.op} a non-constant amount`;
      // One slot may carry several effects ("target player draws two cards and loses 2 life"):
      // the first effect picks the player, the rest follow it.
      const seat = (draft.slotChoice.get(target.slot) ??
        (effect.op === 'drawTarget' ? 'P1' : 'P2')) as Seat;
      draft.slotChoice.set(target.slot, seat);
      if (effect.op === 'loseLifeTarget') {
        draft.lifeDelta[seat] -= n;
        draft.outcome.push(`the target player (${seat}) loses ${n} life`);
        return null;
      }
      if (n === 0 || draft.libraryUsed || draft.pagesTaken > 0)
        return 'drawTarget with a shared library';
      draft.libraryUsed = true;
      const pages = Array.from({ length: n + 1 }, (_, index) => PAGE(index + 1));
      for (const page of pages) draft.support.set(page, creatureSpec(page, 1));
      draft.seats[seat].libraryTop = pages;
      draft.expect.push({
        zone: { player: seat, zone: 'hand', has: pages.slice(0, n), lacks: [pages[n]!] },
      });
      draft.outcome.push(
        `the target player (${seat}) draws exactly ${n} card${n === 1 ? '' : 's'}`,
      );
      return null;
    }
    case 'putCountersOnCreatedTokens': {
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'counters of a non-constant count';
      if (draft.createdToken === undefined) return 'counters on tokens other than one plain token';
      const counter = e['counter'] as string;
      draft.expect.push({
        counters: { card: draft.createdToken, counter, equals: n, player: 'P1' },
      });
      draft.outcome.push(`the ${draft.createdToken} token gets ${n} ${counter} counter(s)`);
      return null;
    }
    case 'lookAtTopN': {
      // P1's library top is one card the pick accepts, then sorceries it does not, then one card
      // past the depth of the look, which must stay where it is.
      const n = amountOf(effect.count);
      const pick = effect.mayPut;
      if (n === null || n === 0) return 'a look at a non-constant number of cards';
      if (pick === undefined) return 'a look with nothing to take';
      if (draft.libraryUsed || draft.pagesTaken > 0) return 'two library effects in one ability';
      const others = Object.keys(e).filter(
        (key) =>
          e[key] !== undefined && !['op', 'count', 'mayPut', 'rest', 'revealAll'].includes(key),
      );
      if (others.length > 0) return `a look with ${others.join(', ')}`;
      if (pick.maxManaValue !== undefined || (pick.pick === undefined && pick.count !== undefined))
        return 'a look with a bounded or fixed pick';
      if (pick.sharesTypeWithEventObject === true)
        return "a look for a card sharing a type with the event's object";
      const { zone } = pick.destination;
      if (zone !== 'hand' && zone !== 'battlefield') return `a look that puts a card into ${zone}`;
      const find = findCard(pick.filter);
      if (find === null) return 'a look whose filter it cannot read';
      if (pick.pick !== undefined && acceptsSorcery(pick.filter))
        return 'a look that could take every card';
      const duds = Array.from({ length: n }, (_, index) => `Scaffold Dud ${index + 1}`);
      draft.support.set(FIND, find);
      for (const dud of duds)
        draft.support.set(dud, {
          name: dud,
          typeLine: 'Sorcery',
          manaCost: '{1}',
          oracleText: 'You gain 1 life.',
        });
      draft.seats.P1.libraryTop = [FIND, ...duds];
      draft.libraryUsed = true;
      draft.prefer.push(FIND);
      if (effect.rest === 'bottomAnyOrder') draft.choices.push('Keep the current bottom order');
      const seen = duds.slice(0, n - 1);
      draft.expect.push({ zone: { player: 'P1', zone, has: [FIND] } });
      draft.expect.push(
        effect.rest === 'graveyard'
          ? {
              zone: {
                player: 'P1',
                zone: 'graveyard',
                ...(seen.length > 0 && { has: seen }),
                lacks: [duds[n - 1]!],
              },
            }
          : { zone: { player: 'P1', zone: 'hand', lacks: duds } },
      );
      draft.outcome.push(
        `P1 looks at the top ${n} card${n === 1 ? '' : 's'} and puts ${FIND} ${zone === 'hand' ? 'into their hand' : 'onto the battlefield'}${effect.rest === 'graveyard' ? ', the rest into the graveyard' : ''}`,
      );
      return null;
    }
    case 'incubate': {
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'incubating a non-constant count';
      draft.expect.push(
        { zone: { player: 'P1', zone: 'battlefield', has: ['Incubator'] } },
        { counters: { card: 'Incubator', counter: '+1/+1', equals: n, player: 'P1' } },
      );
      draft.outcome.push(`P1 creates an Incubator token with ${n} +1/+1 counter(s)`);
      return null;
    }
    case 'amass': {
      // With no Army, one is made first (CR 701.47a). What comes after it is a hand-written case.
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'amassing a non-constant count';
      if (e['then'] !== undefined || e['thenWithArmy'] !== undefined)
        return 'an amass with a follow-up';
      const army = `${String(e['subtype'])} Army`;
      draft.expect.push(
        { stats: { card: army, power: n, toughness: n, player: 'P1' } },
        { counters: { card: army, counter: '+1/+1', equals: n, player: 'P1' } },
      );
      draft.outcome.push(`P1 creates a ${n}/${n} ${army}`);
      return null;
    }
    case 'explore': {
      // The source explores and reveals a nonland page (CR 701.44a): a +1/+1 counter on it, and
      // the page goes to the graveyard by choice.
      if (e['target'] !== 'source' || e['times'] !== undefined) return 'exploring another way';
      if (draft.libraryUsed || draft.pagesTaken > 0) return 'two library effects in one ability';
      const pages = takePages(draft, 1);
      draft.lastLibrary = 'graveyard';
      draft.choices.push(
        'Put into your graveyard',
        'Put into graveyard',
        `Put ${pages[0]!} into your graveyard`,
      );
      draft.expect.push(
        { zone: { player: 'P1', zone: 'graveyard', has: pages } },
        { counters: { card: sourceName, counter: '+1/+1', equals: 1, player: 'P1' } },
      );
      draft.outcome.push(
        `${sourceName} explores, gets a +1/+1 counter, and ${pages[0]!} goes to the graveyard`,
      );
      return null;
    }
    case 'dealDamage': {
      if (e['source'] !== undefined) return 'damage from another source';
      if (e['target'] === 'eventPlayer' && draft.eventPlayer !== undefined) {
        const dealt = amountOf(e['amount'] as Value);
        if (dealt === null || dealt === 0) return 'damage of a non-constant amount';
        draft.lifeDelta[draft.eventPlayer] -= dealt;
        draft.outcome.push(`${sourceName} deals ${dealt} damage to ${draft.eventPlayer}`);
        return null;
      }
      const target = targetSlot(e['target']);
      if (target === null) return 'damage to a non-target';
      const n = amountOf(e['amount'] as Value);
      if (n === null || n === 0) return 'damage of a non-constant amount';
      const kind = target.spec.kind;
      if (kind === 'player' || kind === 'playerOrPlaneswalker' || kind === 'anyTarget') {
        draft.slotChoice.set(target.slot, 'P2');
        draft.lifeDelta.P2 -= n;
        draft.outcome.push(`${sourceName} deals ${n} damage to the target player (P2)`);
        return null;
      }
      if (kind !== 'creature') return `damage to a ${kind} slot`;
      // Exactly lethal: one less damage would leave it alive.
      const name = `${FOE} ${n}`;
      if (!draft.support.has(name)) {
        draft.support.set(name, creatureSpec(name, n));
        (draft.seats.P2.battlefield ??= []).push(name);
      }
      draft.slotChoice.set(target.slot, name);
      draft.expect.push(
        { zone: { player: 'P2', zone: 'graveyard', has: [name] } },
        { event: { type: 'damage', payload: `"amount":${n}`, count: 1 } },
      );
      draft.outcome.push(
        `${sourceName} deals ${n} damage to the target ${n}-toughness creature, which dies`,
      );
      return null;
    }
    case 'grantKeywordEachUntilEot': {
      if (!placeTeamAlly(draft, e['selector'] as Selector | undefined, ability, true))
        return 'a keyword for a selection';
      const keyword = e['keyword'] as string;
      draft.expect.push({ keywords: { card: ALLY, has: [keyword], player: 'P1' } });
      draft.outcome.push(`each creature P1 controls gains ${keywordText(keyword)}`);
      return null;
    }
    case 'pumpEachUntilEot': {
      if (Object.keys(e).some((key) => !['op', 'selector', 'power', 'toughness'].includes(key)))
        return 'a team pump with a rider';
      const amount = (side: unknown): number | null =>
        typeof side === 'number' ? side : amountOf(side as Value);
      const power = amount(e['power']);
      const toughness = amount(e['toughness']);
      if (power === null || toughness === null || toughness < 0)
        return 'a team pump the draft cannot arrange';
      if (!placeTeamAlly(draft, e['selector'] as Selector | undefined, ability))
        return 'a pump for a selection';
      draft.expect.push({
        stats: { card: ALLY, player: 'P1', power: 1 + power, toughness: 1 + toughness },
      });
      draft.outcome.push(`${ALLY} is ${1 + power}/${1 + toughness} until end of turn`);
      return null;
    }
    case 'putCountersEach': {
      // "Put a quest counter on Sierra" (Sierra, Nuka's Biggest Fan): the source alone, the same
      // check `putCounters` on the source makes.
      const own = (e['selector'] as Selector | undefined)?.kind === 'self';
      if (!own && !placeTeamAlly(draft, e['selector'] as Selector | undefined, ability))
        return 'counters on a selection';
      const n = amountOf(e['count'] as Value);
      if (n === null) return 'counters of a non-constant count';
      if (!own) {
        draft.expect.push({
          counters: { card: ALLY, counter: e['counter'] as string, equals: n, player: 'P1' },
        });
        draft.outcome.push(
          `each creature P1 controls gets ${n} ${e['counter'] as string} counter(s)`,
        );
        return null;
      }
      draft.expect.push({
        counters: { card: sourceName, counter: e['counter'] as string, equals: n, player: 'P1' },
      });
      draft.outcome.push(`${sourceName} gets ${n} ${e['counter'] as string} counter(s)`);
      return null;
    }
    case 'destroy':
    case 'exile':
    case 'returnToHand':
    case 'tapTarget':
    case 'untapTarget':
    case 'putCounters':
    case 'pumpUntilEot':
    case 'grantKeywordUntilEot': {
      const ref = e['target'];
      if (draft.stolen?.has(ref) === true) return null;
      if (
        effect.op === 'pumpUntilEot' &&
        (constant(e['power'] as Value) === null || constant(e['toughness'] as Value) === null)
      )
        return 'a pump of a non-constant size';
      if (effect.op === 'pumpUntilEot' && ref === 'source') {
        const p = constant(e['power'] as Value)!;
        const t = constant(e['toughness'] as Value)!;
        const basePower = Number(draft.sourcePower);
        const baseToughness = Number(draft.sourceToughness);
        if (!Number.isInteger(basePower) || !Number.isInteger(baseToughness))
          return 'a pump on a source with no printed power and toughness';
        if (baseToughness + t <= 0) return 'a pump that kills its source';
        draft.expect.push({
          stats: {
            card: sourceName,
            power: basePower + p,
            toughness: baseToughness + t,
            player: 'P1',
          },
        });
        draft.outcome.push(`${sourceName} gets ${p >= 0 ? '+' : ''}${p}/${t >= 0 ? '+' : ''}${t}`);
        return null;
      }
      if (effect.op === 'putCounters' && ref === 'source') {
        const n = amountOf(e['count'] as Value);
        if (n === null) return 'counters of a non-constant count';
        draft.expect.push({
          counters: { card: sourceName, counter: e['counter'] as string, equals: n, player: 'P1' },
        });
        draft.outcome.push(`${sourceName} gets ${n} ${e['counter'] as string} counter(s)`);
        return null;
      }
      const target = targetSlot(ref);
      if (target === null) return `${effect.op} on a non-target`;
      const pump =
        effect.op === 'pumpUntilEot'
          ? {
              power: constant(e['power'] as Value)!,
              toughness: constant(e['toughness'] as Value)!,
            }
          : null;
      const shrinks =
        (effect.op === 'putCounters' && e['counter'] === '-1/-1') ||
        (pump !== null && (pump.power < 0 || pump.toughness < 0));
      // A slot restricted to one side ("target creature you control") gets that side's permanent.
      const side = (target.spec as { controller?: string }).controller;
      const harmful =
        side === 'you' ? false : side === 'opponent' ? true : HARMFUL.has(effect.op) || shrinks;
      const name = permanentFor(target.spec.kind, harmful);
      if (name === null) return `${effect.op} on a ${target.spec.kind} slot`;
      // -1/-1 counters: a target one tougher than the count survives to be counted.
      const shrinkBy =
        pump !== null
          ? Math.max(0, -pump.toughness)
          : shrinks
            ? amountOf(e['count'] as Value)
            : null;
      if (shrinks && shrinkBy === null) return 'counters of a non-constant count';
      // A pump expects exact power and toughness, so its target must be placed for it alone.
      if (pump !== null && draft.support.has(name)) return 'a pump on a target another effect uses';
      const placedToughness = shrinkBy !== null && shrinkBy > 0 ? shrinkBy + 1 : 2;
      placeTarget(draft, target.slot, name, placedToughness);
      const owner = ownerOf(name);
      if (effect.op === 'destroy') {
        draft.expect.push(
          { zone: { player: owner, zone: 'graveyard', has: [name] } },
          { zone: { player: owner, zone: 'battlefield', lacks: [name] } },
        );
        draft.outcome.push(`the target ${name} is destroyed`);
      } else if (effect.op === 'exile') {
        draft.expect.push(
          { zone: { player: owner, zone: 'exile', has: [name] } },
          { zone: { player: owner, zone: 'battlefield', lacks: [name] } },
        );
        draft.outcome.push(`the target ${name} is exiled`);
      } else if (effect.op === 'returnToHand') {
        draft.expect.push({ zone: { player: owner, zone: 'hand', has: [name] } });
        draft.outcome.push(`the target ${name} returns to its owner's hand`);
      } else if (effect.op === 'tapTarget') {
        draft.expect.push({ tapped: { card: name, equals: true, player: owner } });
        draft.outcome.push(`the target ${name} becomes tapped`);
      } else if (effect.op === 'untapTarget') {
        if (name !== ALLY) return 'untap on a non-creature slot';
        const field = draft.seats.P1.battlefield!;
        field[field.indexOf(ALLY)] = { card: ALLY, tapped: true };
        draft.expect.push({ tapped: { card: name, equals: false, player: owner } });
        draft.outcome.push(`the tapped target ${name} untaps`);
      } else if (effect.op === 'putCounters') {
        const n = amountOf(e['count'] as Value);
        if (n === null) return 'counters of a non-constant count';
        draft.expect.push({
          counters: { card: name, counter: e['counter'] as string, equals: n, player: owner },
        });
        draft.outcome.push(`the target ${name} gets ${n} ${e['counter'] as string} counter(s)`);
      } else if (pump !== null) {
        if (name !== ALLY && name !== FOE) return 'a pump on a non-creature slot';
        draft.expect.push({
          stats: {
            card: name,
            power: 1 + pump.power,
            toughness: placedToughness + pump.toughness,
            player: owner,
          },
        });
        draft.outcome.push(
          `the target ${name} gets ${pump.power >= 0 ? '+' : ''}${pump.power}/${pump.toughness >= 0 ? '+' : ''}${pump.toughness} (1/${placedToughness} to ${1 + pump.power}/${placedToughness + pump.toughness})`,
        );
      } else {
        const keyword = e['keyword'] as string;
        draft.expect.push({ keywords: { card: name, has: [keyword], player: owner } });
        draft.outcome.push(`the target ${name} gains ${keywordText(keyword)}`);
      }
      return null;
    }
    case 'gainControlTarget': {
      // An opponent's creature (or planeswalker, …) moves to P1's side of the table.
      if (e['recipient'] !== undefined || e['ifChanged'] !== undefined)
        return 'a control change for another player';
      const target = targetSlot(e['target']);
      if (target === null) return 'gainControlTarget on a non-target';
      if ((target.spec as { controller?: string }).controller === 'you')
        return "control of P1's own permanent";
      // "Untap it. It gains haste until end of turn": both are drafted here, on the permanent P1 took.
      const rest = ability.effects.slice(1) as unknown as Record<string, unknown>[];
      if (
        ability.effects[0] !== effect ||
        rest.some(
          (after) =>
            !['untapTarget', 'grantKeywordUntilEot'].includes(after['op'] as string) ||
            after['target'] !== e['target'],
        )
      )
        return 'a control change with another instruction';
      const name = permanentFor(
        (target.spec.kind as string) === 'permanent' ? 'creature' : target.spec.kind,
        true,
      );
      if (name === null) return `gainControlTarget on a ${target.spec.kind} slot`;
      placeTarget(draft, target.slot, name, 2);
      draft.expect.push(
        { zone: { player: 'P1', zone: 'battlefield', has: [name] } },
        { zone: { player: ownerOf(name), zone: 'battlefield', lacks: [name] } },
      );
      draft.outcome.push(`P1 gains control of the target ${name}`);
      if (rest.length > 0) (draft.stolen ??= new Set()).add(e['target']);
      if (rest.some((after) => after['op'] === 'untapTarget')) {
        const field = draft.seats[ownerOf(name)]?.battlefield ?? [];
        const at = field.indexOf(name);
        if (at < 0) return 'a control change of a permanent placed in another way';
        field[at] = { card: name, tapped: true };
        draft.expect.push({ tapped: { card: name, player: 'P1', equals: false } });
        draft.outcome.push(`${name} untaps`);
      }
      const has = rest.flatMap((after) => (after['keyword'] as string | undefined) ?? []);
      if (has.length > 0) {
        draft.expect.push({ keywords: { card: name, has, player: 'P1' } });
        draft.outcome.push(`${name} gains ${has.map(keywordText).join(', ')}`);
      }
      return null;
    }
    case 'graveyardToLibraryEachChosen': {
      // One card waits in P1's graveyard and is the only one chosen ("up to three target cards").
      const target = targetSlot(e['targetSlot']);
      if (target?.spec.kind !== 'cardInGraveyard') return `the ${effect.op} effect`;
      if (target.spec.atMostControlledBy !== undefined)
        return 'a target count that reads the board';
      const spec = graveyardCard(target.spec.filter);
      if (spec === null) return 'a graveyard card the generator does not make';
      if (draft.support.has(spec.name)) return 'two returned graveyard cards';
      draft.support.set(spec.name, spec);
      (draft.seats.P1.graveyard ??= []).push(spec.name);
      draft.slotChoice.set(target.slot, spec.name);
      draft.expect.push({ zone: { player: 'P1', zone: 'graveyard', lacks: [spec.name] } });
      draft.outcome.push(`${spec.name} leaves P1's graveyard for the library`);
      return null;
    }
    case 'graveyardToHandEachChosen':
    case 'graveyardToHand':
    case 'graveyardToBattlefield': {
      // One card of the kind the target asks for waits in P1's graveyard; the effect returns it.
      // "Up to one target" (True Ancestry) takes it too.
      const target = targetSlot(e['target'] ?? e['targetSlot']);
      if (target?.spec.kind !== 'cardInGraveyard') return `the ${effect.op} effect`;
      const riders = ['tapped', 'withCounter', 'entersWith'];
      if (Object.keys(e).some((key) => !['op', 'target', 'targetSlot', ...riders].includes(key)))
        return `a ${effect.op} effect with a rider`;
      if (target.spec.atMostControlledBy !== undefined)
        return 'a target count that reads the board';
      const spec = graveyardCard(target.spec.filter);
      if (spec === null) return 'a graveyard card the generator does not make';
      if (draft.support.has(spec.name)) return 'two returned graveyard cards';
      draft.support.set(spec.name, spec);
      (draft.seats.P1.graveyard ??= []).push(spec.name);
      draft.slotChoice.set(target.slot, spec.name);
      const zone = effect.op === 'graveyardToBattlefield' ? 'battlefield' : 'hand';
      draft.expect.push(
        { zone: { player: 'P1', zone, has: [spec.name] } },
        { zone: { player: 'P1', zone: 'graveyard', lacks: [spec.name] } },
      );
      if (e['tapped'] === true)
        draft.expect.push({ tapped: { card: spec.name, player: 'P1', equals: true } });
      const counters = [
        ...((e['entersWith'] ?? []) as { counter: string; count: number }[]),
        ...(e['withCounter'] === undefined
          ? []
          : [{ counter: e['withCounter'] as string, count: 1 }]),
      ];
      for (const { counter, count } of counters)
        draft.expect.push({ counters: { card: spec.name, player: 'P1', counter, equals: count } });
      draft.outcome.push(`${spec.name} returns from P1's graveyard to the ${zone}`);
      return null;
    }
    case 'takeExtraTurn': {
      if (e['player'] !== undefined) return 'an extra turn for a chosen player';
      draft.expect.push({ event: { type: 'extraTurn', payload: '"player":"P1"', count: 1 } });
      draft.outcome.push('P1 takes an extra turn after this one');
      return null;
    }
    case 'returnCardFromGraveyardToHand': {
      // The one card of the asked-for kind in P1's graveyard is the only choice, random or not.
      if (Object.keys(e).some((key) => !['op', 'filter', 'random'].includes(key)))
        return `a ${effect.op} effect with a rider`;
      const spec = graveyardCard(e['filter']);
      if (spec === null) return 'a graveyard card the generator does not make';
      if (draft.support.has(spec.name)) return 'two returned graveyard cards';
      draft.support.set(spec.name, spec);
      (draft.seats.P1.graveyard ??= []).push(spec.name);
      draft.expect.push(
        { zone: { player: 'P1', zone: 'hand', has: [spec.name] } },
        { zone: { player: 'P1', zone: 'graveyard', lacks: [spec.name] } },
      );
      draft.outcome.push(`${spec.name} returns from P1's graveyard to their hand`);
      return null;
    }
    case 'damageEach': {
      // One P2 creature whose toughness is the damage dealt, so it dies; the card itself must be
      // a spell or out of the damage's reach.
      const n = amountOf(e['amount'] as Value);
      const allowed = ['op', 'selector', 'amount', 'andEachOpponent'];
      if (n === null || n === 0) return 'mass damage of a non-constant amount';
      if (Object.keys(e).some((key) => !allowed.includes(key))) return 'mass damage with a rider';
      const reach = JSON.stringify(e['selector']);
      const creatures = '{"kind":"type","value":"Creature"}';
      const opposing = [
        `{"kind":"allOf","of":[{"kind":"controller","who":"opponents"},${creatures}]}`,
        `{"kind":"allOf","of":[${creatures},{"kind":"not","of":{"kind":"controller","who":"you"}}]}`,
      ];
      const isSpell = draft.sourceTypes.some((t) => t === 'Instant' || t === 'Sorcery');
      if (!opposing.some((shape) => reach.includes(shape)) && !(reach === creatures && isSpell))
        return 'mass damage the draft cannot arrange';
      const spec = creatureSpec(`${FOE} ${n}`, n);
      if (draft.support.has(spec.name)) return 'two creatures of one name';
      draft.support.set(spec.name, spec);
      (draft.seats.P2.battlefield ??= []).push(spec.name);
      draft.expect.push(
        { zone: { player: 'P2', zone: 'battlefield', lacks: [spec.name] } },
        {
          event: {
            type: 'damage',
            payload: `"amount":${n}`,
            count: e['andEachOpponent'] === true ? 4 : 1,
          },
        },
      );
      draft.outcome.push(`${sourceName} deals ${n} damage to ${spec.name}, which dies`);
      return null;
    }
    case 'doublePowerTarget': {
      // "Double this creature's power" (Tifa Lockhart): the printed size, with twice the power.
      const power = Number(draft.sourcePower);
      const toughness = Number(draft.sourceToughness);
      if (e['target'] !== 'source' || !(power > 0) || !Number.isInteger(toughness))
        return 'doubling the power of another creature';
      draft.expect.push({
        stats: { card: sourceName, power: 2 * power, toughness, player: 'P1' },
      });
      draft.outcome.push(`${sourceName} becomes ${2 * power}/${toughness}`);
      return null;
    }
    case 'changeCharacteristics': {
      // "This land becomes a 2/2 creature …": the base power and toughness it sets, and the
      // keywords it adds, on the source or on one target creature.
      const ref = e['target'];
      const changes = e['changes'] as {
        op: { layer: number; power?: Value; toughness?: Value; addKeyword?: string };
        condition?: unknown;
      }[];
      if (changes.some((change) => change.condition !== undefined))
        return 'a conditional change of characteristics';
      const sets = changes.find((change) => change.op.power !== undefined)?.op;
      const power = sets?.power === undefined ? null : constant(sets.power);
      const toughness = sets?.toughness === undefined ? null : constant(sets.toughness);
      const keywords = changes.flatMap(({ op }) => op.addKeyword ?? []);
      // "It gains flying and vigilance": the keywords alone are a result to check.
      const keywordsOnly = sets === undefined && keywords.length > 0;
      if (!keywordsOnly && (power === null || toughness === null || toughness <= 0))
        return 'a change without a constant power and toughness';
      let name = sourceName;
      let owner: Seat = 'P1';
      if (ref !== 'source') {
        const target = targetSlot(ref);
        if (target?.spec.kind !== 'creature') return 'a change of a non-creature target';
        const side = (target.spec as { controller?: string }).controller;
        const placed = permanentFor('creature', side !== 'you');
        if (placed === null || draft.support.has(placed))
          return 'a change of a target another effect uses';
        placeTarget(draft, target.slot, placed, 2);
        name = placed;
        owner = ownerOf(placed);
      }
      if (power !== null && toughness !== null)
        draft.expect.push({ stats: { card: name, power, toughness, player: owner } });
      if (keywords.length > 0)
        draft.expect.push({ keywords: { card: name, has: keywords, player: owner } });
      draft.outcome.push(
        keywordsOnly
          ? `${name} gains ${keywords.join(', ')}`
          : `${name} becomes ${power}/${toughness}`,
      );
      return null;
    }
    case 'doubleCountersTarget': {
      // Doubles what an earlier effect of the same ability put on the same target (Growth Curve).
      const target = targetSlot(e['target']);
      const name = target === null ? undefined : draft.slotChoice.get(target.slot);
      if (name === undefined) return 'a doubling with no earlier counters on its target';
      const counter = e['counter'] as string | undefined;
      const entries = draft.expect.filter(
        (entry): entry is Extract<typeof entry, { counters: unknown }> =>
          'counters' in entry &&
          entry.counters.card === name &&
          (counter === undefined || entry.counters.counter === counter),
      );
      if (entries.length === 0) return 'a doubling with no earlier counters on its target';
      for (const entry of entries) entry.counters.equals *= 2;
      draft.outcome.push(
        `the counters${counter === undefined ? '' : ` (${counter})`} on ${name} double`,
      );
      return null;
    }
    case 'eachCreatureDamagesItself': {
      // One P2 creature of power 1 and toughness 1 deals 1 damage to itself and dies; the card
      // itself must be a spell, or it would hit itself too.
      if (!draft.sourceTypes.some((t) => t === 'Instant' || t === 'Sorcery'))
        return 'self-damage on a permanent that would take the card itself';
      if ([...draft.support.values()].some((spec) => spec.typeLine.includes('Creature')))
        return 'self-damage with other creatures arranged';
      const spec = creatureSpec(`${FOE} 1`, 1);
      draft.support.set(spec.name, spec);
      (draft.seats.P2.battlefield ??= []).push(spec.name);
      draft.expect.push(
        { zone: { player: 'P2', zone: 'graveyard', has: [spec.name] } },
        { zone: { player: 'P2', zone: 'battlefield', lacks: [spec.name] } },
      );
      draft.outcome.push(`P2's 1/1 ${spec.name} deals 1 damage to itself and dies`);
      return null;
    }
    case 'exileTopNPlayableUntilEot': {
      // Exiles the top N of P1's library; the extra page below them stays put.
      if (e['library'] !== undefined) return "an impulse from another player's library";
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'an impulse of a non-constant count';
      if (draft.libraryUsed) return 'two library effects in one ability';
      const pages = takePages(draft, n);
      draft.lastLibrary = null;
      draft.expect.push({ zone: { player: 'P1', zone: 'exile', has: pages } });
      draft.expect.push({
        zone: { player: 'P1', zone: 'exile', lacks: [PAGE(draft.pagesTaken + 1)] },
      });
      draft.outcome.push(`P1 exiles the top ${n} card(s) of their library, playable for a while`);
      return null;
    }
    case 'handToBattlefield': {
      // A basic the filter takes, in P1's hand, which P1 puts onto the battlefield.
      if (e['maxManaValue'] !== undefined) return 'a put from hand with a mana value bound';
      const found = Object.keys(BASIC_TYPES).find(
        (basic) =>
          !draft.avoid.has(basic) &&
          !draft.prefer.includes(basic) &&
          basicMatches(e['filter'] as Record<string, unknown>, basic) === true,
      );
      if (found === undefined) return 'a put from hand the generator cannot satisfy with a basic';
      (draft.seats.P1.hand ??= []).push(found);
      draft.prefer.push(found);
      draft.expect.push(
        { zone: { player: 'P1', zone: 'battlefield', has: [found] } },
        { zone: { player: 'P1', zone: 'hand', lacks: [found] } },
        { tapped: { card: found, equals: e['tapped'] === true, player: 'P1' } },
      );
      draft.outcome.push(
        `P1 puts ${found} from their hand onto the battlefield${e['tapped'] === true ? ' tapped' : ''}`,
      );
      return null;
    }
    case 'shuffle':
      // Nothing to see in a seeded library; a search before it carries the expectations.
      return ability.effects.some((other) => other.op === 'searchLibrary')
        ? null
        : 'a lone shuffle';
    case 'searchLibrary': {
      const destinations = e['destinations'] as Array<{ zone: string; tapped?: boolean }>;
      const count = e['count'] === undefined ? 1 : constant(e['count'] as Value);
      if (destinations.length !== 1 || count !== 1) return 'a search for several cards';
      const [destination] = destinations;
      if (destination!.zone !== 'battlefield' && destination!.zone !== 'hand')
        return `a search to the ${destination!.zone}`;
      if (draft.libraryUsed || draft.pagesTaken > 0) return 'two library effects in one ability';
      const found = Object.keys(BASIC_TYPES).find(
        (basic) =>
          !draft.avoid.has(basic) &&
          basicMatches(e['filter'] as Record<string, unknown>, basic) === true,
      );
      if (found === undefined) return 'a search filter the generator cannot satisfy with a basic';
      draft.libraryUsed = true;
      draft.seats.P1.libraryTop = [found];
      draft.prefer.push(found);
      draft.expect.push({
        zone: { player: 'P1', zone: destination!.zone as 'hand', has: [found] },
      });
      if (destination!.zone === 'battlefield')
        draft.expect.push({
          tapped: { card: found, equals: destination!.tapped === true, player: 'P1' },
        });
      draft.outcome.push(
        `P1 finds ${found} and puts it ${destination!.zone === 'hand' ? 'into their hand' : `onto the battlefield${destination!.tapped === true ? ' tapped' : ''}`}`,
      );
      return null;
    }
    case 'destroyEach':
    case 'returnToHandEach': {
      // One P2 permanent of each type the selector takes, which all leave together; the card
      // itself must be out of its reach.
      const allowed = ['op', 'selector', 'cantRegenerate'];
      if (Object.keys(e).some((key) => e[key] !== undefined && !allowed.includes(key)))
        return 'a mass removal with a rider';
      const selector = e['selector'] as Selector;
      const isSpell = draft.sourceTypes.some((t) => t === 'Instant' || t === 'Sorcery');
      const taken = MASS_TYPES.filter((type) => takesFoe(selector, type) === true);
      if (taken.length === 0 || MASS_TYPES.some((type) => takesFoe(selector, type) === null))
        return 'a mass destroy the draft cannot arrange';
      if (
        !isSpell &&
        !sparesYours(selector) &&
        draft.sourceTypes.some((t) => takesFoe(selector, t) !== false)
      )
        return 'a mass destroy that would take the card itself';
      if (draft.destroyed !== undefined) return 'two mass destroys';
      const specs = taken.map((type): SupportCardSpec =>
        type === 'Creature'
          ? creatureSpec(`${FOE} 1`, 1)
          : { name: `Scaffold ${type}`, typeLine: type, manaCost: '{1}' },
      );
      for (const spec of specs) {
        draft.support.set(spec.name, spec);
        (draft.seats.P2.battlefield ??= []).push(spec.name);
      }
      const names = specs.map((spec) => spec.name);
      const destroys = effect.op === 'destroyEach';
      if (destroys)
        draft.destroyed = {
          count: names.length,
          creature: taken.every((type) => type === 'Creature'),
        };
      draft.expect.push(
        { zone: { player: 'P2', zone: destroys ? 'graveyard' : 'hand', has: names } },
        { zone: { player: 'P2', zone: 'battlefield', lacks: names } },
      );
      draft.outcome.push(
        `P2's ${names.join(' and ')} ${destroys ? (names.length === 1 ? 'is destroyed' : 'are destroyed') : "go to their owner's hand"}`,
      );
      return null;
    }
    case 'createTokenCopyOf': {
      // "Create a token that's a copy of that creature" (Necroduality): the watched permanent.
      const copied = targetSlot(e['ref']);
      if (copied !== null) {
        // "Create a token that's a copy of target creature": P1 gets a token by that name.
        const exceptions = Object.keys(e).filter(
          (key) => e[key] !== undefined && !['op', 'ref', 'count'].includes(key),
        );
        if (exceptions.includes('attacking')) return 'an attacking token copy';
        const side = (copied.spec as { controller?: string }).controller;
        const original = permanentFor(copied.spec.kind, side !== 'you');
        if (original === null) return `a token copy of a ${copied.spec.kind} slot`;
        const made = amountOf(e['count'] as Value);
        if (made === null || made === 0) return 'token copies of a non-constant count';
        if (draft.support.has(original)) return 'a token copy of a target another effect uses';
        placeTarget(draft, copied.slot, original);
        const own = ownerOf(original) === 'P1' ? 1 : 0;
        draft.expect.push(
          { event: { type: 'tokenCreated', payload: escapeRegex(`"${original}`), count: made } },
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: Array<string>(made + own).fill(original),
            },
          },
        );
        const power = constant(e['powerOverride'] as Value);
        const toughness = constant(e['toughnessOverride'] as Value);
        // The token is the only permanent of that name P1 has, so its own size can be read.
        const sized = own === 0 && made === 1 && power !== null && toughness !== null;
        if (sized && toughness > 0)
          draft.expect.push({ stats: { card: original, power, toughness, player: 'P1' } });
        const unchecked = exceptions.filter(
          (key) => !(sized && (key === 'powerOverride' || key === 'toughnessOverride')),
        );
        draft.outcome.push(
          `P1 creates ${made} token cop${made === 1 ? 'y' : 'ies'} of the target${sized ? `, ${power}/${toughness}` : ''}${unchecked.length > 0 ? ` (not checked here: ${unchecked.join(', ')})` : ''}`,
        );
        return null;
      }
      if (e['ref'] !== 'triggerObject')
        return 'a token copy of something other than the trigger object';
      const extras = ['tapped', 'exceptNonLegendary', 'addTypes', 'addKeywords', 'powerOverride'];
      if (extras.some((key) => e[key] !== undefined)) return 'a token copy with exceptions';
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'token copies of a non-constant count';
      draft.copiesOfWatched = (draft.copiesOfWatched ?? 0) + n;
      draft.expect.push({ event: { type: 'tokenCreated', count: n } });
      draft.outcome.push(`P1 creates ${n} token cop${n === 1 ? 'y' : 'ies'} of it`);
      return null;
    }
    case 'createToken': {
      if (e['powerOverride'] !== undefined || e['toughnessOverride'] !== undefined)
        return 'a token with changed size';
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'tokens of a non-constant count';
      const spec = e['spec'] as { name: string };
      // Tokens the same instruction makes beside these (Wurmcoil Engine's second Wurm).
      const made = new Map([[spec.name, n]]);
      for (const other of (e['together'] ?? []) as { spec: { name: string }; count: Value }[]) {
        const more = amountOf(other.count);
        if (more === null || more === 0) return 'tokens of a non-constant count';
        made.set(other.spec.name, (made.get(other.spec.name) ?? 0) + more);
      }
      for (const [name, total] of made) {
        draft.expect.push({
          event: { type: 'tokenCreated', payload: escapeRegex(`"${name}`), count: total },
        });
        draft.expect.push({
          zone: { player: 'P1', zone: 'battlefield', has: Array<string>(total).fill(name) },
        });
        draft.outcome.push(
          `P1 creates ${total} ${e['tapped'] === true ? 'tapped ' : ''}${name} token${total === 1 ? '' : 's'}`,
        );
      }
      if (n === 1 && made.size === 1 && made.get(spec.name) === 1) draft.createdToken = spec.name;
      return null;
    }
    case 'createTokenForPlayer': {
      // "Its controller creates …" after a removal: the arranged target's side gets the tokens.
      const ref = e['target'] as { controllerOf?: unknown } | number | string;
      const slot = typeof ref === 'object' && ref !== null ? ref.controllerOf : undefined;
      const placed = typeof slot === 'number' ? draft.slotChoice.get(slot) : undefined;
      if (placed === undefined || !draft.support.has(placed))
        return "a token for someone other than an arranged target's controller";
      if (e['optional'] !== undefined) return 'an optional token';
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'tokens of a non-constant count';
      const owner = ownerOf(placed);
      const other: Seat = owner === 'P1' ? 'P2' : 'P1';
      const spec = e['spec'] as TokenSpec;
      draft.expect.push(
        { event: { type: 'tokenCreated', payload: escapeRegex(`"${spec.name}`), count: n } },
        { zone: { player: owner, zone: 'battlefield', has: Array<string>(n).fill(spec.name) } },
        { zone: { player: other, zone: 'battlefield', lacks: [spec.name] } },
      );
      draft.outcome.push(`${owner} creates ${n} ${spec.name} token${n === 1 ? '' : 's'}`);
      return null;
    }
    case 'createTokenAttacking': {
      // Tokens put onto the battlefield attacking (CR 508.4): each asks whom it attacks, P2 here,
      // and deals its combat damage to P2 unblocked.
      if (e['powerOverride'] !== undefined || e['toughnessOverride'] !== undefined)
        return 'a token with changed size';
      if (
        e['player'] !== undefined ||
        e['defender'] !== undefined ||
        e['sacrificeAt'] !== undefined
      )
        return 'an attacking token with a rider';
      const n = amountOf(e['count'] as Value);
      if (n === null || n === 0) return 'tokens of a non-constant count';
      const spec = e['spec'] as TokenSpec;
      if (typeof spec.power !== 'number' || spec.triggers !== undefined)
        return 'an attacking token without a printed power';
      const keywords = (spec.keywords ?? []).map((keyword) =>
        typeof keyword === 'string' ? keyword : (keyword as { kind?: string }).kind,
      );
      if (keywords.some((keyword) => keyword !== 'lifelink'))
        return 'an attacking token with keywords';
      if (draft.attackingTokens === true) return 'two attacking token effects';
      draft.attackingTokens = true;
      for (let i = 0; i < n; i++) draft.choices.push('Attack P2');
      draft.expect.push({
        event: { type: 'tokenCreated', payload: escapeRegex(`"${spec.name}`), count: n },
      });
      draft.lifeDelta.P2 -= spec.power * n;
      if (keywords.includes('lifelink')) draft.lifeDelta.P1 += spec.power * n;
      draft.outcome.push(
        `P1 creates ${n} ${spec.name} token${n === 1 ? '' : 's'} attacking P2, which deal${n === 1 ? 's' : ''} ${spec.power * n} combat damage`,
      );
      return null;
    }
    default:
      return `the ${effect.op} effect`;
  }
}

// ── Mana ─────────────────────────────────────────────────────────────────────────────────────

const BASIC_OF: Record<string, string> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

/** Colorless mana: no basic in the committed pool makes {C}, so a support land does. */
const COLORLESS_LAND: SupportCardSpec = {
  name: 'Scaffold Barrens',
  typeLine: 'Land',
  oracleText: '{T}: Add {C}.',
};

/** Basics that pay a cost exactly, or null for a cost the generator does not pay. */
function landsFor(cost: ParsedManaCost | null, colors: readonly string[]): string[] | null {
  if (cost === null) return [];
  if ((cost.x ?? 0) > 0 || (cost.hybrid?.length ?? 0) > 0 || (cost.phyrexian?.length ?? 0) > 0)
    return null;
  const extra = cost as ParsedManaCost & Record<string, unknown>;
  for (const key of Object.keys(extra))
    if (!['generic', 'colored', 'colorless', 'x', 'hybrid', 'phyrexian'].includes(key)) return null;
  const filler = BASIC_OF[colors[0] ?? 'G'] ?? 'Forest';
  const lands: string[] = [];
  for (const [color, count] of Object.entries(cost.colored))
    lands.push(...Array<string>(count).fill(BASIC_OF[color]!));
  lands.push(...Array<string>(cost.colorless).fill(COLORLESS_LAND.name));
  lands.push(...Array<string>(cost.generic).fill(filler));
  return lands;
}

// ── Recording the script ─────────────────────────────────────────────────────────────────────

/** The recorder's answer when no priority action started the ability. */
const NOT_OFFERED = 'the engine never offered the action that starts it';

interface Intent {
  /** Matches the one priority action that starts the ability. */
  match: (description: string, type: string) => boolean;
  /** The starting action's targets by slot, when they are not the ability's own (a removal spell that kills the card). */
  targets?: string[];
  /**
   * No action starts it: the turn structure does (an upkeep or combat trigger, played through the
   * scenario's `continue`). Priority is always passed and the run ends with the game.
   */
  byTurn?: true;
}

/**
 * Plays the arranged draft once to learn its script: the action that starts the ability, and
 * each later choice the engine asks, answered with the draft's preferred targets ("Yes" to a
 * "you may"). Only the script comes from this run, never an expectation.
 */
function recordScript(
  file: CardScenarioFile,
  scenario: CardScenario,
  intent: Intent,
  draft: Draft,
  resolve: CardResolver,
): ScenarioStep[] | string {
  const { engine } = buildCardScenario(file, scenario, resolve, {
    gameId: `scaffold-${scenario.id}`,
    strictInvariants: true,
  });
  const names = (): Map<string, string> => {
    const state = engine.getState();
    const map = new Map<string, string>();
    for (const permanent of state.battlefield) map.set(permanent.id, permanent.name);
    for (const player of state.players) {
      map.set(player.id, player.id);
      // A graveyard card a primer returns ("return target creature card from your graveyard").
      for (const card of player.graveyard) map.set(card.id, card.name);
    }
    if (draft.bait === true)
      for (const item of state.stack)
        if (item.description.startsWith(BAIT.name)) map.set(item.id, BAIT.name);
    return map;
  };
  const steps: ScenarioStep[] = [];
  let started = intent.byTurn === true;
  let baited = draft.bait !== true;
  for (let count = 0; count < 200; count++) {
    const step = engine.advance();
    // A prepared position ends its game once its priority window closes (no `continue`).
    if (step.kind === 'gameOver') {
      if (step.result.halted)
        return `the game halted: ${step.result.haltReason ?? step.result.haltSite ?? 'no reason'}`;
      return started ? steps : NOT_OFFERED;
    }
    if (step.kind === 'continue') continue;
    const request = step.request;
    const stackEmpty = engine.getState().stack.length === 0;
    if (request.decisionType === 'priority') {
      if (started && stackEmpty && intent.byTurn !== true) return steps;
      if (!started && !baited && request.decidingPlayer === 'P1') {
        const cast = request.legalActions.find(
          (action) =>
            action.type === 'castSpell' && action.description.startsWith(`Cast ${BAIT.name}`),
        );
        if (cast === undefined) return NOT_OFFERED;
        steps.push({ player: 'P1', choose: `/^${escapeRegex(cast.description)}$/` });
        engine.submit({ requestId: request.requestId, actionId: cast.id });
        baited = true;
        continue;
      }
      if (!started && request.decidingPlayer === 'P1') {
        const actions = request.legalActions.filter((action) =>
          intent.match(action.description, action.type),
        );
        if (actions.length === 0) return NOT_OFFERED;
        if (actions.length !== 1)
          return `${actions.length} actions start the ability:\n${request.legalActions.map((a) => `  ${a.description}`).join('\n')}`;
        const action = actions[0]!;
        const lookup = names();
        const targets: string[] = [];
        for (const slot of action.targets ?? []) {
          const want = intent.targets?.[slot.slot] ?? draft.slotChoice.get(slot.slot);
          const offered = slot.options.map((option) => lookup.get(option) ?? option);
          if (want === undefined || !offered.includes(want))
            return `target ${slot.slot + 1} offers ${offered.join(', ') || 'nothing'}, not ${want ?? 'a known choice'}`;
          targets.push(want);
        }
        steps.push({
          player: 'P1',
          choose: `/^${escapeRegex(action.description)}$/`,
          ...(targets.length > 0 && { targets }),
        });
        engine.submit({
          requestId: request.requestId,
          actionId: action.id,
          ...(action.targets !== undefined && {
            targets: action.targets.map((slot, index) => ({
              slot: slot.slot,
              choice: slot.options.find(
                (option) => (lookup.get(option) ?? option) === targets[index],
              )!,
            })),
          }),
        });
        started = true;
        continue;
      }
      const pass = request.legalActions.find((action) => action.type === 'pass')!;
      engine.submit({ requestId: request.requestId, actionId: pass.id });
      continue;
    }
    if (!started) return `a ${request.decisionType} decision before the ability started`;
    // Combat: the draft's attackers attack P2 and every other creature stays home; nobody blocks.
    if (request.decisionType === 'declareAttackers' || request.decisionType === 'declareBlockers') {
      const action = request.legalActions.find((candidate) => (candidate.targets ?? []).length > 0);
      if (action === undefined || request.legalActions.length !== 1)
        return `an unexpected ${request.decisionType} menu`;
      const lookup = names();
      const subjects = ((action as { data?: { subjects?: Array<{ subjectId: string }> } }).data
        ?.subjects ?? []) as Array<{ subjectId: string }>;
      const targets: string[] = [];
      for (const slot of action.targets!) {
        const subject = subjects[slot.slot];
        const attacks =
          request.decisionType === 'declareAttackers' &&
          subject !== undefined &&
          draft.attackers.includes(lookup.get(subject.subjectId) ?? '');
        const choice = attacks ? 'P2' : slot.options.find((option) => option.startsWith('__no'));
        if (choice === undefined || !slot.options.includes(choice))
          return `a ${request.decisionType} slot offers ${slot.options.join(', ')}`;
        targets.push(choice);
      }
      steps.push({
        player: request.decidingPlayer as Seat,
        choose: `/^${escapeRegex(action.description)}$/`,
        targets,
      });
      engine.submit({
        requestId: request.requestId,
        actionId: action.id,
        targets: action.targets!.map((slot, index) => ({
          slot: slot.slot,
          choice: targets[index]!,
        })),
      });
      continue;
    }
    // A later choice: a trigger's targets, or "you may".
    const lookup = names();
    const yes = request.legalActions.find((action) => /^yes\b/i.test(action.description));
    const withTargets = request.legalActions.filter((action) => (action.targets ?? []).length > 0);
    if (withTargets.length === 1) {
      const action = withTargets[0]!;
      const targets: string[] = [];
      for (const slot of action.targets!) {
        const want = draft.slotChoice.get(slot.slot);
        const offered = slot.options.map((option) => lookup.get(option) ?? option);
        if (want === undefined || !offered.includes(want))
          return `target ${slot.slot + 1} offers ${offered.join(', ') || 'nothing'}, not ${want ?? 'a known choice'}`;
        targets.push(want);
      }
      steps.push({
        player: request.decidingPlayer as Seat,
        choose: `/^${escapeRegex(action.description)}$/`,
        targets,
      });
      engine.submit({
        requestId: request.requestId,
        actionId: action.id,
        targets: action.targets!.map((slot, index) => ({
          slot: slot.slot,
          choice: slot.options.find((option) => (lookup.get(option) ?? option) === targets[index])!,
        })),
      });
      continue;
    }
    // A target decision offered as one action per candidate.
    const named = [...draft.slotChoice.values(), ...draft.prefer];
    const byName = request.legalActions.filter((action) =>
      named.some((name) =>
        new RegExp(`(?:^|\\s)${escapeRegex(name)}(?:\\s|$)`).test(action.description),
      ),
    );
    // Identical descriptions are one choice to the runner ("Put Plains …" for each Plains).
    const oneChoice =
      byName.length > 0 && byName.every((action) => action.description === byName[0]!.description);
    const listed = request.legalActions.filter((action) =>
      draft.choices.includes(action.description),
    );
    const choice = yes ?? (listed.length === 1 ? listed[0] : oneChoice ? byName[0] : undefined);
    if (choice === undefined)
      return `an unexpected ${request.decisionType} decision: "${request.prompt}" [${request.legalActions
        .slice(0, 6)
        .map((action) => action.description)
        .join(' | ')}]`;
    steps.push({
      player: request.decidingPlayer as Seat,
      choose: `/^${escapeRegex(choice.description)}$/`,
    });
    engine.submit({ requestId: request.requestId, actionId: choice.id });
  }
  return 'the ability did not finish resolving';
}

// ── Drafting each part ───────────────────────────────────────────────────────────────────────

interface Part {
  part: string;
  clause: number | null;
  /** Every line an instant or sorcery's one ability spans, when no single line says it all. */
  clauses?: number[];
  /** One mode of a modal spell: the cast action that names it, and the target slots it uses. */
  mode?: { index: number; description: string; slots: number[] };
  ability: Ability;
  /** How the ability starts, and where the card is arranged. */
  start: 'cast' | 'activate' | 'die' | 'watch' | 'phase';
  /** A 'die' start whose dying creature is the support creature, not the card. */
  victim?: boolean;
  /** For `phase`: how the turn structure reaches the trigger, and whether the card attacks. */
  phase?: PhaseStart;
  /** For `watch`: the support card P1 plays or casts to fire the trigger. */
  watch?: Watcher;
  activated?: ActivatedAbility;
}

const ALLOWED_COSTS = new Set(['tap', 'sacrificeSelf', 'payLife']);

interface PhaseStart {
  turn?: CardScenario['turn'];
  continue: NonNullable<CardScenario['continue']>;
  /** The card attacks P2 unblocked: its attack and combat damage triggers. */
  attack: boolean;
  /**
   * The card is an Aura or Equipment on a 2/2 support creature, which attacks instead: a trigger
   * of "enchanted/equipped creature".
   */
  bearer?: boolean;
  /**
   * The trigger watches "a creature you control" and the card is not one itself: the support
   * creature attacks beside it, with nothing attached.
   */
  ally?: boolean;
  /** Words the trigger's line has, to pick it among the card's trigger lines. */
  line: RegExp;
  says: string;
  /** An action before the turn gets there that makes the trigger's intervening-if true. */
  primer?: Primer;
  /** The intervening-if already holds, or the attack makes it hold. */
  holds?: boolean;
}

/**
 * P1's action before an end-step trigger whose intervening-if reads the turn's history (revolt,
 * descend, "a card left your graveyard", "a creature died / an artifact entered under your
 * control this turn"): a support card cast in P1's main phase that makes the condition true.
 */
interface Primer {
  /** The support card P1 casts, and the support cards the arrangement needs. */
  cast: SupportCardSpec;
  support: SupportCardSpec[];
  lands: string[];
  battlefield: string[];
  graveyard: string[];
  /** The cast's target, a support card name. */
  target?: string;
  says: string;
  expect: ScenarioExpectation;
}

/** Every seat's life when a scenario starts (Commander). */
const STARTING_LIFE = 40;

/** The creature an Aura or Equipment is attached to for a trigger of its creature. */
const BEARER: SupportCardSpec = {
  name: 'Scaffold Bearer',
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};

/** The support creature as a card, for a selector to be read against. */
const BEARER_CARD = {
  name: BEARER.name,
  types: ['Creature'],
  subtypes: ['Bear'],
  supertypes: [],
  keywords: [],
  power: BEARER.power,
} as unknown as OracleCard;

const PRIMER_RECRUIT: SupportCardSpec = {
  name: 'Scaffold Recruit',
  typeLine: 'Creature — Human Soldier',
  manaCost: '{W}',
  power: '1',
  toughness: '1',
};
const PRIMER_TRINKET: SupportCardSpec = {
  name: 'Scaffold Trinket',
  typeLine: 'Artifact',
  manaCost: '{0}',
};
const PRIMER_DRILL: SupportCardSpec = {
  name: 'Scaffold Drill',
  typeLine: 'Sorcery',
  manaCost: '{G}',
  oracleText: 'Put a +1/+1 counter on target creature.',
};
const PRIMER_EXHUME: SupportCardSpec = {
  name: 'Scaffold Exhume',
  typeLine: 'Sorcery',
  manaCost: '{B}',
  oracleText: 'Return target creature card from your graveyard to your hand.',
};

/** A second Aura for one that can enchant only an already enchanted creature (Daybreak Coronet). */
const RIBBON: SupportCardSpec = {
  name: 'Scaffold Ribbon',
  typeLine: 'Enchantment — Aura',
  manaCost: '{W}',
  oracleText: 'Enchant creature',
};

const PRIMER_SQUIRE: SupportCardSpec = {
  name: 'Scaffold Squire',
  typeLine: 'Sorcery',
  manaCost: '{W}',
  oracleText: 'Create a 1/1 white Soldier creature token.',
};

/** "Each opponent loses N life." for a lost-N-or-more intervening-if, N at least 1. */
const primerDrain = (n: number): SupportCardSpec => ({
  name: 'Scaffold Drain',
  typeLine: 'Sorcery',
  manaCost: '{B}',
  oracleText: `Each opponent loses ${n} life.`,
});

/** The primer for a turn-history intervening-if, or null for any other condition. */
function primerFor(condition: Condition | undefined): Primer | null {
  if (condition === undefined) return null;
  // "if you created a token this turn" (Bennie Bracks): P1 makes a Soldier token first.
  if (condition.kind === 'createdTokenThisTurn')
    return {
      cast: PRIMER_SQUIRE,
      support: [PRIMER_SQUIRE],
      lands: ['Plains'],
      battlefield: [],
      graveyard: [],
      says: `P1 casts ${PRIMER_SQUIRE.name}, creating a Soldier token`,
      expect: { zone: { player: 'P1', zone: 'battlefield', has: ['Soldier'] } },
    };
  // "if an opponent / a player lost N or more life this turn" (Sygg, River Cutthroat): every
  // opponent loses exactly N first.
  if (
    condition.kind === 'compareValues' &&
    condition.cmp === '>=' &&
    condition.left.kind === 'mostLifeLostThisTurn' &&
    condition.left.who !== 'you' &&
    condition.right.kind === 'const' &&
    condition.right.n >= 1 &&
    condition.right.n < STARTING_LIFE
  ) {
    const drain = primerDrain(condition.right.n);
    return {
      cast: drain,
      support: [drain],
      lands: ['Swamp'],
      battlefield: [],
      graveyard: [],
      says: `P1 casts ${drain.name}: each opponent loses ${condition.right.n} life`,
      expect: { life: { player: 'P2', equals: STARTING_LIFE - condition.right.n } },
    };
  }
  // "if you gained 3 or more life this turn" (The Gaffer): P1 gains exactly that much first.
  if (
    condition.kind === 'compareValues' &&
    condition.cmp === '>=' &&
    condition.left.kind === 'lifeGainedThisTurn' &&
    condition.right.kind === 'const' &&
    condition.right.n >= 1
  ) {
    const gained = condition.right.n;
    const balm = { ...GAIN_WATCHER.spec, oracleText: `You gain ${gained} life.` };
    return {
      cast: balm,
      support: [balm],
      lands: ['Plains'],
      battlefield: [],
      graveyard: [],
      says: `P1 casts ${balm.name} and gains ${gained} life`,
      expect: { life: { player: 'P1', equals: STARTING_LIFE + gained } },
    };
  }
  // "if you put a counter on a creature this turn" (Lasting Tarfire).
  if (condition.kind === 'putCounterOnCreatureThisTurn')
    return {
      cast: PRIMER_DRILL,
      support: [PRIMER_DRILL, PRIMER_RECRUIT],
      lands: ['Forest'],
      battlefield: [PRIMER_RECRUIT.name],
      graveyard: [],
      target: PRIMER_RECRUIT.name,
      says: `P1 casts ${PRIMER_DRILL.name}, putting a +1/+1 counter on ${PRIMER_RECRUIT.name}`,
      expect: { counters: { card: PRIMER_RECRUIT.name, counter: '+1/+1', equals: 1 } },
    };
  const kill: Primer = {
    cast: SNUFF,
    support: [SNUFF, PRIMER_RECRUIT],
    lands: ['Swamp'],
    battlefield: [PRIMER_RECRUIT.name],
    graveyard: [],
    target: PRIMER_RECRUIT.name,
    says: `P1 casts ${SNUFF.name} on ${PRIMER_RECRUIT.name}, which dies`,
    expect: { zone: { player: 'P1', zone: 'graveyard', has: [PRIMER_RECRUIT.name] } },
  };
  if (condition.kind === 'turnHistoryHappened') {
    if (condition.event !== 'cardLeftGraveyard') return kill;
    return {
      cast: PRIMER_EXHUME,
      support: [PRIMER_EXHUME, PRIMER_RECRUIT],
      lands: ['Swamp'],
      battlefield: [],
      graveyard: [PRIMER_RECRUIT.name],
      target: PRIMER_RECRUIT.name,
      says: `P1 casts ${PRIMER_EXHUME.name}, returning ${PRIMER_RECRUIT.name} from the graveyard to the hand`,
      expect: { zone: { player: 'P1', zone: 'hand', has: [PRIMER_RECRUIT.name] } },
    };
  }
  if (condition.kind !== 'turnHistoryCount' || condition.cmp !== '>=' || condition.n !== 1)
    return null;
  const type = condition.selector.kind === 'type' ? condition.selector.value : null;
  if (condition.event === 'died') return type === 'Creature' ? kill : null;
  const entering =
    type === 'Artifact' ? PRIMER_TRINKET : type === 'Creature' ? PRIMER_RECRUIT : null;
  if (entering === null) return null;
  return {
    cast: entering,
    support: [entering],
    lands: entering === PRIMER_RECRUIT ? ['Plains'] : [],
    battlefield: [],
    graveyard: [],
    says: `P1 casts ${entering.name}, which enters`,
    expect: { zone: { player: 'P1', zone: 'battlefield', has: [entering.name] } },
  };
}

/**
 * Whether `selector` surely matches `card` itself as a creature P1 controls: only controller-you,
 * creature type, subtype and supertype leaves (or a list of them) its own type line satisfies.
 * Anything else is refused, so the draft never relies on a guess.
 */
function selectorMatchesOwnCreature(selector: Selector | undefined, card: OracleCard): boolean {
  if (selector === undefined || !card.types.includes('Creature')) return false;
  const leaf = (part: Selector): boolean => {
    switch (part.kind) {
      case 'controller':
        return part.who === 'you';
      case 'type':
        return card.types.includes(part.value);
      case 'subtype':
        return card.subtypes.includes(part.value);
      case 'supertype':
        return card.supertypes.includes(part.value);
      case 'powerAtMost':
        return Number.isInteger(Number(card.power)) && Number(card.power) <= part.n;
      case 'other':
        return card === BEARER_CARD;
      case 'not':
        // A printed card is no token, and its types are all known.
        return (
          part.of.kind === 'isToken' ||
          (part.of.kind === 'subtype' && !card.subtypes.includes(part.of.value)) ||
          (part.of.kind === 'type' && !card.types.includes(part.of.value))
        );
      case 'anyOf':
        return part.of.some(leaf);
      case 'allOf':
        return part.of.every(leaf);
      default:
        return false;
    }
  };
  return leaf(selector);
}

/** A selector's leaves, with nested conjunctions opened up. */
function conjuncts(selector: Selector): Selector[] {
  return selector.kind === 'allOf' ? selector.of.flatMap(conjuncts) : [selector];
}

/**
 * Put a 1/1 Ally on P1's battlefield for an effect on "(each) creature(s) you control", once per
 * draft. The Ally takes the creature type the selector names ("Assassins, Mercenaries, ... you
 * control" is met by the first) and, where `counted` allows it, the counter it asks for. False when
 * the selector says anything else, or when the extra creature would change the attack the ability
 * needs.
 */
function placeTeamAlly(
  draft: Draft,
  selector: Selector | undefined,
  ability: Ability,
  counted = false,
): boolean {
  if (selector === undefined) return false;
  if (ability.trigger !== undefined && ability.trigger.when !== 'enters') return false;
  let yours = false;
  let subtype: string | undefined;
  let counter: string | undefined;
  for (const leaf of conjuncts(selector)) {
    if (leaf.kind === 'other' || (leaf.kind === 'type' && leaf.value === 'Creature')) continue;
    if (leaf.kind === 'controller' && leaf.who === 'you') yours = true;
    else if (leaf.kind === 'subtype' && subtype === undefined) subtype = leaf.value;
    else if (leaf.kind === 'anyOf' && leaf.of[0]?.kind === 'subtype' && subtype === undefined)
      subtype = leaf.of[0].value;
    else if (counted && leaf.kind === 'hasAnyCounter') counter ??= 'charge';
    else if (counted && leaf.kind === 'hasCounter') counter = leaf.counter;
    else return false;
  }
  if (!yours) return false;
  const typeLine = `Creature — ${subtype ?? 'Bear'}`;
  const placed = draft.support.get(ALLY);
  if (placed !== undefined)
    return (
      placed.typeLine === typeLine &&
      draft.seats.P1.battlefield?.some((entry) =>
        typeof entry === 'string'
          ? entry === ALLY && counter === undefined
          : entry.card === ALLY && counter !== undefined && entry.counters?.[counter] === 1,
      ) === true
    );
  draft.support.set(ALLY, { ...creatureSpec(ALLY, 1), typeLine });
  (draft.seats.P1.battlefield ??= []).push(
    counter === undefined ? ALLY : { card: ALLY, counters: { [counter]: 1 } },
  );
  return true;
}

/** Whether the support creature attacks for the card. */
const supportAttacks = (phase: PhaseStart): boolean => phase.bearer === true || phase.ally === true;

/** The attacker's combat damage, or null when an attachment changes it by an unknown amount. */
function attackPower(
  phase: PhaseStart,
  card: OracleCard,
  definition: CardDefinition,
): number | null {
  if (!supportAttacks(phase)) return Number(card.power);
  if (phase.ally === true || definition.staticEffects.length === 0) return Number(BEARER.power);
  const bonus = attachedBonus(definition);
  // Double strike would deal the damage twice.
  return bonus === undefined || bonus.keywords.includes('double strike')
    ? null
    : Number(BEARER.power) + bonus.power;
}

const attackerOf = (phase: PhaseStart, card: OracleCard): string =>
  supportAttacks(phase) ? BEARER.name : card.name;

/** Turn-structure triggers the generator drafts, by `trigger.when` and its player or subject. */
function phaseStart(trigger: Record<string, unknown>, card?: OracleCard): PhaseStart | null {
  const keys = Object.keys(trigger).sort().join(',');
  const subject = trigger['subject'] as { kind?: string } | undefined;
  switch (trigger['when']) {
    case 'upkeep': {
      // "if you control no Snakes" (Ophiomancer) already holds.
      const condition = trigger['condition'] as Condition | undefined;
      const holds = condition?.kind === 'countPermanents' && condition.cmp === '<=';
      const plain = holds ? keys.replace(/^condition,/, '') : keys;
      if (plain !== 'player,when' || (trigger['player'] !== 'you' && trigger['player'] !== 'each'))
        return null;
      // From P4's turn the next upkeep is P1's, which "your" and "each" upkeep both see.
      return {
        turn: { player: 'P4' },
        continue: { throughUpkeeps: 1 },
        attack: false,
        line: /\bupkeep\b/i,
        says: "P1's next upkeep begins",
        ...(holds && { holds }),
      };
    }
    case 'endStep': {
      // An intervening-if the draft can make true first ("if a creature died under your control
      // this turn") is primed by a cast in P1's main phase.
      const condition = trigger['condition'] as Condition | undefined;
      const primer = primerFor(condition);
      // Raid ("if you attacked this turn") attacks with the card first. "If you control no
      // creatures with decayed" (Jadar) already holds.
      const raid = condition?.kind === 'youAttackedThisTurn';
      const holds =
        primer !== null ||
        raid ||
        (condition?.kind === 'countPermanents' && condition.cmp === '<=');
      const plain = holds ? keys.replace(/^condition,/, '') : keys;
      if (plain !== 'player,when' || (trigger['player'] !== 'you' && trigger['player'] !== 'each'))
        return null;
      return {
        continue: raid
          ? { throughCombat: true, toPostcombatMain: true, toEndStep: true }
          : { toEndStep: true },
        attack: raid,
        line: /\bend step\b/i,
        says: raid ? "it attacks P2, unblocked, and P1's end step begins" : "P1's end step begins",
        ...(primer !== null && { primer }),
        ...(holds && { holds }),
      };
    }
    case 'beginningOfCombat':
      if (keys !== 'player,when' || trigger['player'] !== 'you') return null;
      return {
        continue: { throughCombat: true },
        attack: false,
        line: /\bbeginning of combat\b/i,
        says: "combat on P1's turn begins",
      };
    case 'attacks': {
      // One creature attacks P2, so "attacks alone", "one or more creatures" and "a player" (the
      // defending player) are all the same event.
      const plain = keys.replace(/^(aggregate,|alone,)?(defendingPlayerIsEventPlayer,)?/, '');
      const selector = (subject as { selector?: Selector } | undefined)?.selector;
      const watched = subject?.kind === 'permanent' ? selector : undefined;
      const bearer = watched?.kind === 'attachedToSource';
      const own = card !== undefined && selectorMatchesOwnCreature(watched, card);
      const ally = !own && selectorMatchesOwnCreature(watched, BEARER_CARD);
      if (plain !== 'subject,when' || (subject?.kind !== 'self' && !bearer && !own && !ally))
        return null;
      return {
        continue: { throughCombat: true },
        attack: true,
        ...(bearer && { bearer }),
        ...(ally && { ally }),
        line: /\battacks?\b/i,
        says: bearer || ally ? `${BEARER.name} attacks P2, unblocked` : 'it attacks P2, unblocked',
      };
    }
    case 'dealsCombatDamageToPlayer':
    case 'dealsCombatDamage':
    case 'dealsDamage':
    case 'dealsDamageToPlayer':
    case 'dealsDamageToOpponent': {
      // Its creature (the card itself, or the one it is attached to) attacks P2 unblocked: the
      // only damage dealt is that combat damage, to an opponent.
      const selector = (subject as { selector?: { kind?: string } } | undefined)?.selector;
      const bearer = subject?.kind === 'permanent' && selector?.kind === 'attachedToSource';
      // "Whenever a Goblin or Orc you control deals combat damage to a player" on a Goblin
      // (Moria Marauder), "one or more creatures you control" on a creature (Sierra): the card is
      // itself one of the subjects, so its own unblocked attack fires the trigger.
      const sourceMatches =
        subject?.kind === 'permanent' &&
        trigger['when'] === 'dealsCombatDamageToPlayer' &&
        card !== undefined &&
        // Double strike deals damage, and triggers, twice: the drafted counts assume once.
        !card.keywords.some((keyword) => keyword.toLowerCase() === 'double strike') &&
        selectorMatchesOwnCreature(selector as Selector | undefined, card);
      const ally =
        subject?.kind === 'permanent' &&
        trigger['when'] === 'dealsCombatDamageToPlayer' &&
        !sourceMatches &&
        selectorMatchesOwnCreature(selector as Selector | undefined, BEARER_CARD);
      const plainKeys =
        keys === 'subject,when' ||
        // P2 is an opponent, so "to an opponent" is the same event.
        (keys === 'subject,toOpponent,when' && subject?.kind === 'self') ||
        ((sourceMatches || ally) &&
          (keys === 'aggregate,subject,when' || keys === 'aggregate,subject,toOpponent,when'));
      if (!plainKeys || (subject?.kind !== 'self' && !bearer && !sourceMatches && !ally))
        return null;
      return {
        continue: { throughCombat: true },
        attack: true,
        ...(bearer && { bearer: true }),
        ...(ally && { ally }),
        line:
          trigger['when'] === 'dealsCombatDamageToPlayer' || trigger['when'] === 'dealsCombatDamage'
            ? /\bcombat damage\b/i
            : /\bdeals damage\b/i,
        says:
          bearer || ally
            ? `${BEARER.name} attacks P2, unblocked, and deals combat damage`
            : 'it attacks P2, unblocked, and deals combat damage',
      };
    }
    default:
      return null;
  }
}

/** A support card P1 plays or casts to fire a trigger on another permanent or spell. */
interface Watcher {
  spec: SupportCardSpec;
  /** The basics it costs. */
  lands: string[];
  play: boolean;
  /** It targets P4 and moves P4's life by this much (0: it has no target). */
  p4Life: number;
  /** P1 gains this much life from it, for a "whenever you gain life" trigger. */
  p1Life?: number;
  /** This many cards are drawn from it, by P4 when `toP4` is set and by P1 otherwise. */
  draws?: number;
  /** It targets P4 without moving P4's life. */
  toP4?: true;
}

/** "You gain 1 life.", for a "whenever you gain life" trigger. */
const GAIN_WATCHER: Watcher = {
  spec: {
    name: 'Scaffold Balm',
    typeLine: 'Sorcery',
    manaCost: '{W}',
    oracleText: 'You gain 1 life.',
  },
  lands: ['Plains'],
  play: false,
  p4Life: 0,
  p1Life: 1,
};

/**
 * A spell that draws as many cards as a "whenever … draws a card" or "draws their second card each
 * turn" trigger counts to, for its player; null when the trigger asks for anything else.
 */
function drawWatcher(trigger: Record<string, unknown> | undefined): Watcher | null {
  if (trigger?.['when'] !== 'drawsCard') return null;
  if (Object.keys(trigger).some((key) => !['when', 'player', 'ordinalThisTurn'].includes(key)))
    return null;
  const count = (trigger['ordinalThisTurn'] as number | undefined) ?? 1;
  const cards = count === 1 ? 'a card' : `${count === 2 ? 'two' : 'three'} cards`;
  if (count > 3) return null;
  const opponent = trigger['player'] === 'opponent';
  return {
    spec: {
      name: 'Scaffold Lesson',
      typeLine: 'Sorcery',
      manaCost: '{U}',
      oracleText: opponent ? `Target player draws ${cards}.` : `Draw ${cards}.`,
    },
    lands: ['Island'],
    play: false,
    p4Life: 0,
    draws: count,
    ...(opponent && { toP4: true }),
  };
}

/** "During your turn", which the cast in P1's own main phase meets. */
const duringYourTurn = (condition: unknown): boolean =>
  (condition as { kind?: string } | undefined)?.kind === 'yourTurn';

/**
 * Tried in order for a trigger that watches other objects; the first whose draft passes wins.
 * Each one's own effect lands only on P4, which no drafted effect touches.
 */
const WATCHERS: Watcher[] = [
  { spec: { name: 'Scaffold Plot', typeLine: 'Land' }, lands: [], play: true, p4Life: 0 },
  {
    spec: {
      name: 'Scaffold Recruit',
      typeLine: 'Creature — Human Soldier',
      manaCost: '{W}',
      power: '1',
      toughness: '1',
    },
    lands: ['Plains'],
    play: false,
    p4Life: 0,
  },
  {
    spec: {
      name: 'Scaffold Spark',
      typeLine: 'Sorcery',
      manaCost: '{R}',
      oracleText: 'Target player gains 1 life.',
    },
    lands: ['Mountain'],
    play: false,
    p4Life: 1,
  },
  {
    spec: {
      name: 'Scaffold Flicker',
      typeLine: 'Instant',
      manaCost: '{U}',
      oracleText: 'Target player gains 1 life.',
    },
    lands: ['Island'],
    play: false,
    p4Life: 1,
  },
  {
    spec: { name: 'Scaffold Trinket', typeLine: 'Artifact', manaCost: '{1}' },
    lands: ['Plains'],
    play: false,
    p4Life: 0,
  },
  {
    spec: { name: 'Scaffold Wardstone', typeLine: 'Enchantment', manaCost: '{1}' },
    lands: ['Plains'],
    play: false,
    p4Life: 0,
  },
  {
    // A multicolored spell (two colors, CR 105.2b), for "whenever you cast a multicolored spell".
    spec: {
      name: 'Scaffold Gold Spark',
      typeLine: 'Sorcery',
      manaCost: '{R}{W}',
      oracleText: 'Target player gains 1 life.',
    },
    lands: ['Mountain', 'Plains'],
    play: false,
    p4Life: 1,
  },
  {
    // A Zombie creature, for "whenever a nontoken Zombie you control enters" (Necroduality).
    spec: {
      name: 'Scaffold Ghoul',
      typeLine: 'Creature — Zombie',
      manaCost: '{B}',
      power: '2',
      toughness: '2',
    },
    lands: ['Swamp'],
    play: false,
    p4Life: 0,
  },
  {
    spec: { name: 'Scaffold Heirloom', typeLine: 'Legendary Artifact', manaCost: '{1}' },
    lands: ['Plains'],
    play: false,
    p4Life: 0,
  },
  {
    // Eight mana spent on one spell, for "whenever you expend 4" and "8" (CR 700.14).
    spec: {
      name: 'Scaffold Feast',
      typeLine: 'Sorcery',
      manaCost: '{8}',
      oracleText: 'Target player gains 1 life.',
    },
    lands: Array.from({ length: 8 }, () => 'Plains'),
    play: false,
    p4Life: 1,
  },
  {
    // Noncombat damage to one opponent, for "whenever an opponent is dealt noncombat damage".
    spec: {
      name: 'Scaffold Sting',
      typeLine: 'Sorcery',
      manaCost: '{R}',
      oracleText: 'Scaffold Sting deals 1 damage to target player.',
    },
    lands: ['Mountain'],
    play: false,
    p4Life: -1,
  },
  {
    // A spell with flash, for "whenever you cast another spell that has flash" (Slitherwisp).
    spec: {
      name: 'Scaffold Wisp',
      typeLine: 'Creature — Spirit',
      manaCost: '{U}',
      power: '1',
      toughness: '1',
      oracleText: 'Flash',
    },
    lands: ['Island'],
    play: false,
    p4Life: 0,
  },
];

/** The free creature spell a counterspell draft counters. */
const BAIT: SupportCardSpec = {
  name: 'Scaffold Bait',
  typeLine: 'Creature — Fish',
  manaCost: '{0}',
  power: '1',
  toughness: '1',
};

/** The removal spell a dies-trigger draft casts on the card. */
const SNUFF: SupportCardSpec = {
  name: 'Scaffold Snuff',
  typeLine: 'Instant',
  manaCost: '{B}',
  oracleText: 'Destroy target creature.',
};

function emptyDraft(): Draft {
  return {
    seats: { P1: {}, P2: {}, P3: {}, P4: {} },
    support: new Map(),
    slotChoice: new Map(),
    lifeDelta: { P1: 0, P2: 0, P3: 0, P4: 0 },
    energyDelta: 0,
    expect: [],
    outcome: [],
    libraryUsed: false,
    pagesTaken: 0,
    lastLibrary: null,
    choices: [],
    sourcePower: null,
    sourceToughness: null,
    prefer: [],
    avoid: new Set(),
    attackers: [],
    sourceTypes: [],
  };
}

/** What an Equipment or Aura does for the creature it is on, if the generator can say it all. */
function attachedBonus(definition: CardDefinition): Draft['attachedBonus'] {
  // A rule of its own can limit what it attaches to ("only … with power 3 or greater").
  if ((definition.ruleStatics ?? []).length > 0) return undefined;
  const bonus = { power: 0, toughness: 0, keywords: [] as KeywordAbility[] };
  for (const { affects, op, condition } of definition.staticEffects) {
    const change = op as Record<string, unknown>;
    if ((affects as { kind: string }).kind !== 'attachedToSource' || condition !== undefined)
      return undefined;
    if (change['layer'] === 6) {
      if (typeof change['addKeyword'] === 'string')
        bonus.keywords.push(change['addKeyword'] as KeywordAbility);
      continue;
    }
    if (change['layer'] !== 7 || change['sublayer'] !== 'd') return undefined;
    const power = constant(change['power'] as Value | number | undefined);
    const toughness = constant(change['toughness'] as Value | number | undefined);
    if (power === null || toughness === null) return undefined;
    bonus.power += power;
    bonus.toughness += toughness;
  }
  // A creature with neither changed numbers nor a keyword would look the same unequipped.
  const plain = bonus.power === 0 && bonus.toughness === 0 && bonus.keywords.length === 0;
  return plain || 2 + bonus.toughness <= 0 ? undefined : bonus;
}

/** Exactly "target opponent", with no other restriction. */
function isTargetOpponent(target: TargetSpec): boolean {
  return (
    target.kind === 'player' && target.controller === 'opponent' && Object.keys(target).length === 2
  );
}

/**
 * Whether `condition` holds in a fresh draft, where P1 has the card, its lands and what it targets,
 * and nothing happened earlier this turn; or null when that is not certain. The draft then expects
 * only that branch, and its dry run rejects a guess the board disproves.
 */
function knownBranch(condition: Condition): boolean | null {
  switch (condition.kind) {
    case 'castFromGraveyard':
    case 'youAttackedThisTurn':
      return false;
    // The draft casts from hand for the printed cost, before any opponent has cast a spell.
    case 'castFromElsewhereThanHand':
    case 'alternativeCostPaid':
    case 'opponentCastThisTurn':
      return false;
    case 'targetWas': {
      // The action happens in P1's main phase, where nothing attacks or blocks. A drafted card in a
      // graveyard is a creature unless the target says otherwise, and P1 aims at P2's permanents.
      const { selector } = condition;
      if (selector.kind === 'combatRole') return false;
      if (selector.kind === 'type') return selector.value === 'Creature';
      if (selector.kind === 'subtype') return false;
      return selector.kind === 'controller' ? selector.who !== 'you' : null;
    }
    case 'not': {
      const holds = knownBranch(condition.of);
      return holds === null ? null : !holds;
    }
    case 'targetSpellControllerPoisoned':
      return false;
    case 'allOf': {
      const parts = condition.of.map(knownBranch);
      return parts.includes(false) ? false : parts.includes(null) ? null : true;
    }
    case 'anyOf': {
      const parts = condition.of.map(knownBranch);
      return parts.includes(true) ? true : parts.includes(null) ? null : false;
    }
    // Every seat starts with an empty hand, only P1 has lands, and nothing but the card happens.
    case 'opponentControlsMore':
    case 'opponentHasMoreCardsInHand':
    case 'mayPayMana':
    case 'targetSpellTargets':
      return false;
    case 'turnHistoryCount':
      return condition.cmp === '>=' && condition.n >= 1 ? false : null;
    case 'triggerObjectMatches':
      return condition.selector.kind === 'subtype' ? false : null;
    case 'castDuringYourMainPhase':
    case 'yourTurn':
      return true;
    case 'notYourTurn':
      return false;
    // X is small, damage goes to a creature where it can, and what pays a cost is a plain card.
    case 'announcedXAtLeast':
      return condition.n >= 5 ? false : null;
    case 'targetIsPlayer':
      return false;
    case 'controlledAsYouCast':
      return condition.selector.kind === 'subtype' ? false : null;
    case 'costObjectMatches':
      return ['anyOf', 'subtype', 'type'].includes(condition.selector.kind) ? false : null;
    case 'countPermanents':
      if (condition.scope !== 'you' || condition.cmp !== '>=') return null;
      return condition.n >= 3 ||
        (condition.n >= 1 &&
          (condition.selector.kind === 'subtype' ||
            (condition.selector.kind === 'type' &&
              ['Artifact', 'Enchantment'].includes(condition.selector.value))))
        ? false
        : null;
    case 'compareValues': {
      const n = constant(condition.right);
      if (condition.left.kind === 'countCardsInZone' && condition.left.zone === 'library')
        return n === 0 && condition.cmp === '<=' ? false : null;
      if (n === null || n < 1 || condition.cmp !== '>=') return null;
      if (condition.left.kind === 'sacrificedLegendary') return false;
      // Drafted spells are small, and few of anything is around.
      if (['spellManaValue', 'spellPower', 'xValue'].includes(condition.left.kind) && n >= 4)
        return false;
      if (['differentAmong', 'sacrificedCardTypes'].includes(condition.left.kind) && n >= 3)
        return false;
      if (condition.left.kind === 'treasureManaSpent') return false;
      // The effect before it destroyed or discarded the one drafted card, a creature.
      if (condition.left.kind === 'destroyedThisWay') return n === 1;
      if (condition.left.kind === 'discardedThisWay' && condition.left.measure === 'ofType')
        return condition.left.type === 'Creature' && n === 1;
      return condition.left.kind === 'lifeTotal' && condition.left.scope === 'you'
        ? STARTING_LIFE >= n
        : null;
    }
    default:
      return null;
  }
}

/** Why an ability's envelope is out of the generator's reach, or null. */
function envelopeGap(ability: Ability, primed = false): string | null {
  const a = ability as Ability & Record<string, unknown>;
  if (a['modes'] !== undefined) return 'a modal ability';
  if (ability.optional === true && ability.kind !== 'triggered') return 'an optional ability';
  if (a['condition'] !== undefined || a['interveningIf'] !== undefined) return 'a condition';
  const trigger = ability.trigger as Record<string, unknown> | undefined;
  const gains = trigger?.['when'] === 'gainsLife';
  if (
    (trigger?.['condition'] !== undefined &&
      !primed &&
      !(gains && duringYourTurn(trigger['condition']))) ||
    (trigger?.['eventCondition'] !== undefined &&
      !(gains && duringYourTurn(trigger['eventCondition'])))
  )
    return 'a trigger condition';
  if (
    ability.effects.some(
      (effect) =>
        (effect as Record<string, unknown>)['condition'] !== undefined &&
        !(effect.op === 'conditionalEffect' && knownBranch(effect.condition) !== null),
    )
  )
    return 'a conditional effect';
  if (ability.effects.length === 0) return 'an ability with no effects';
  if (
    ability.targets.some(
      (target) =>
        target.kind === 'player' && Object.keys(target).length > 1 && !isTargetOpponent(target),
    )
  )
    return 'a restricted player target';
  return null;
}

function draftPart(
  card: OracleCard,
  definition: CardDefinition,
  part: Part,
  resolve: CardResolver,
): { scenario?: CardScenario; support?: SupportCardSpec[]; gap?: string; failure?: string } {
  const gap = envelopeGap(part.ability, part.phase?.holds === true);
  if (gap !== null) return { gap };
  const draft = emptyDraft();
  // "Target opponent" is P2, whoever an effect would pick by itself.
  for (const slot of part.mode?.slots ?? part.ability.targets.map((_, index) => index))
    if (isTargetOpponent(part.ability.targets[slot]!)) draft.slotChoice.set(slot, 'P2');
  draft.sourcePower = card.power;
  draft.sourceToughness = card.toughness;
  draft.sourceTypes = definition.types;
  draft.sourceEnters = definition.triggers.some((entry) => entry.trigger?.when === 'enters');
  draft.attachedBonus = attachedBonus(definition);
  // A search must not find a basic the draft pays with, or the expectations could not tell them apart.
  const payCost =
    part.start === 'activate'
      ? ((
          part.activated!.costs.find((cost) => cost.kind === 'mana') as
            { cost: ParsedManaCost } | undefined
        )?.cost ?? null)
      : part.start === 'die'
        ? null
        : definition.manaCost;
  for (const land of landsFor(payCost, definition.colors) ?? []) draft.avoid.add(land);
  if (part.start === 'die') draft.avoid.add('Swamp');
  for (const land of part.watch?.lands ?? []) draft.avoid.add(land);
  if (part.phase?.attack === true) {
    const power = attackPower(part.phase, card, definition) ?? 0;
    if (Number.isInteger(power) && power > 0) draft.damageDealt = power;
  }
  const head = part.ability.trigger as Record<string, unknown> | undefined;
  if (
    part.start === 'watch' &&
    (head?.['when'] === 'castsSpell' ||
      head?.['when'] === 'playsLand' ||
      (head?.['when'] === 'drawsCard' && head['player'] !== 'opponent') ||
      head?.['subjectControllerIsEventPlayer'] === true)
  )
    draft.eventPlayer = 'P1';
  for (const effect of part.ability.effects) {
    const reason = addEffect(draft, effect, part.ability, card.name);
    if (reason !== null) return { gap: reason };
  }
  if (draft.attackingTokens === true && part.phase?.attack !== true)
    return { gap: 'attacking tokens outside an attack trigger' };
  finishLibrary(draft);
  // Every target slot needs a choice the draft placed.
  const slots = part.mode?.slots ?? part.ability.targets.map((_, slot) => slot);
  for (const slot of slots)
    if (!draft.slotChoice.has(slot)) return { gap: `target slot ${slot + 1} is used by no effect` };

  if (draft.bait === true && part.start !== 'cast' && part.start !== 'activate')
    return { gap: 'a counter outside a spell or activated ability' };
  if ((draft.copiesOfWatched ?? 0) > 0 && part.start !== 'watch')
    return { gap: 'a token copy of a trigger object no watcher places' };
  const isPermanent = !definition.types.some((type) => type === 'Instant' || type === 'Sorcery');
  const id = `${slugOf(card.name)}-scaffold-${slugOf(part.part)}${
    part.mode === undefined ? '' : `-mode-${part.mode.index + 1}`
  }`;
  const instructions: string[] = [];
  let intent: Intent;
  const p1 = draft.seats.P1;
  if (part.start === 'cast') {
    if (definition.hasUnsupportedCost) return { gap: `the mana cost ${card.manaCost ?? ''}` };
    const lands = landsFor(definition.manaCost, definition.colors);
    if (lands === null) return { gap: `the mana cost ${card.manaCost ?? ''}` };
    const isLand = definition.types.includes('Land');
    p1.hand = [card.name, ...(p1.hand ?? [])];
    p1.battlefield = [...(isLand ? [] : lands), ...(p1.battlefield ?? [])];
    intent = isLand
      ? { match: (description) => description.startsWith(`Play ${card.name}`) }
      : {
          match: (description, type) =>
            type === 'castSpell' &&
            scenarioPattern(`/^Cast ${escapeRegex(card.name)} \\(/`)(description) &&
            (part.mode === undefined || description.endsWith(` — ${part.mode.description}`)),
        };
    if (draft.bait === true) instructions.push(`Cast ${BAIT.name}, and hold priority.`);
    instructions.push(
      `${isLand ? 'Play' : 'Cast'} ${card.name}${draft.slotChoice.size > 0 ? ` targeting ${[...draft.slotChoice.values()].join(' and ')}` : ''}, and let it resolve.`,
    );
    // A permanent stays unless an effect of its own put it in the graveyard (sacrificeSelfUnless).
    const sacrificed = draft.expect.some(
      (entry) =>
        'zone' in entry && entry.zone.zone === 'graveyard' && entry.zone.has?.includes(card.name),
    );
    if (isPermanent && !sacrificed)
      draft.expect.unshift({ zone: { player: 'P1', zone: 'battlefield', has: [card.name] } });
  } else if (part.start === 'watch') {
    const watcher = part.watch!;
    const targetsP4 = watcher.p4Life !== 0 || watcher.toP4 === true;
    p1.battlefield = [card.name, ...watcher.lands, ...(p1.battlefield ?? [])];
    p1.hand = [watcher.spec.name, ...(p1.hand ?? [])];
    draft.support.set(watcher.spec.name, watcher.spec);
    for (const land of watcher.lands) draft.avoid.add(land);
    draft.lifeDelta.P4 += watcher.p4Life;
    draft.lifeDelta.P1 += watcher.p1Life ?? 0;
    intent = watcher.play
      ? { match: (description) => description.startsWith(`Play ${watcher.spec.name}`) }
      : {
          match: (description, type) =>
            type === 'castSpell' && description.startsWith(`Cast ${watcher.spec.name} (`),
          ...(targetsP4 && { targets: ['P4'] }),
        };
    // The watcher's own draw comes first, off the top of whatever the effect needs there.
    if (watcher.draws !== undefined && watcher.toP4 !== true && p1.libraryTop !== undefined)
      p1.libraryTop = [...Array<string>(watcher.draws).fill('Wastes'), ...p1.libraryTop];
    instructions.push(
      `${watcher.play ? 'Play' : 'Cast'} ${watcher.spec.name}${targetsP4 ? ' targeting P4' : ''} with ${card.name} on the battlefield, and let everything resolve.`,
    );
    const copies = draft.copiesOfWatched ?? 0;
    if (copies > 0 && (watcher.play || /Sorcery|Instant/.test(watcher.spec.typeLine)))
      return { gap: NOT_OFFERED };
    if (watcher.spec.typeLine !== 'Sorcery' && watcher.spec.typeLine !== 'Instant')
      draft.expect.unshift({
        zone: {
          player: 'P1',
          zone: 'battlefield',
          has: Array<string>(1 + copies).fill(watcher.spec.name),
        },
      });
  } else if (part.start === 'phase') {
    const phase = part.phase!;
    if (
      phase.bearer === true &&
      !definition.subtypes.some((type) => type === 'Aura' || type === 'Equipment')
    )
      return { gap: 'an attached trigger on neither an Aura nor an Equipment' };
    p1.battlefield =
      phase.bearer === true
        ? [
            { card: card.name, attachedTo: { player: 'P1', card: BEARER.name } },
            BEARER.name,
            ...(p1.battlefield ?? []),
          ]
        : [card.name, ...(phase.ally === true ? [BEARER.name] : []), ...(p1.battlefield ?? [])];
    if (supportAttacks(phase)) draft.support.set(BEARER.name, BEARER);
    intent = { match: () => false, byTurn: true };
    const primer = phase.primer;
    if (primer !== undefined) {
      if ((p1.hand ?? []).length > 0 || (p1.graveyard ?? []).length > 0)
        return { gap: 'a primed condition with cards of its own in hand or graveyard' };
      p1.battlefield = [...p1.battlefield, ...primer.lands, ...primer.battlefield];
      p1.hand = [primer.cast.name];
      if (primer.graveyard.length > 0) p1.graveyard = [...primer.graveyard];
      for (const spec of primer.support) draft.support.set(spec.name, spec);
      for (const land of primer.lands) draft.avoid.add(land);
      intent = {
        match: (description, type) =>
          type === 'castSpell' && description.startsWith(`Cast ${primer.cast.name} (`),
        ...(primer.target !== undefined && { targets: [primer.target] }),
      };
      draft.expect.unshift(primer.expect);
      draft.outcome.unshift(primer.says);
      instructions.push(
        `Cast ${primer.cast.name}${primer.target === undefined ? '' : ` on ${primer.target}`}.`,
      );
    }
    if (phase.attack) {
      const attacker = supportAttacks(phase) ? BEARER.name : card.name;
      const power = attackPower(phase, card, definition);
      if (power === null) return { gap: 'an attachment whose bonus the attack cannot count' };
      if (phase.ally === true && definition.types.includes('Planeswalker'))
        return { gap: 'a support attacker beside a planeswalker' };
      if (
        !supportAttacks(phase) &&
        (!definition.types.includes('Creature') || !Number.isInteger(power) || power <= 0)
      )
        return { gap: 'an attack trigger on a card with no printed power' };
      if (
        draft.expect.some(
          (expectation) => 'event' in expectation && expectation.event.type === 'damage',
        )
      )
        return { gap: 'a damage event the combat damage would also match' };
      draft.attackers.push(attacker);
      draft.lifeDelta.P2 -= power;
      draft.outcome.unshift(`${attacker} deals ${power} combat damage to P2`);
    }
    draft.outcome.unshift(phase.says);
    instructions.push(
      phase.attack
        ? `Go to combat; ${phase.bearer === true ? `${BEARER.name}, with ${card.name} attached,` : attackerOf(phase, card)} attacks P2 and nothing blocks. Let every trigger resolve.`
        : `Pass until ${phase.says}, and let the trigger resolve.`,
    );
  } else if (part.start === 'die') {
    if (part.victim !== true && !definition.types.includes('Creature'))
      return { gap: 'a dies trigger on a noncreature' };
    const victim = part.victim === true ? BEARER.name : card.name;
    if (part.victim === true) draft.support.set(BEARER.name, BEARER);
    p1.battlefield = [
      card.name,
      ...(part.victim === true ? [BEARER.name] : []),
      'Swamp',
      ...(p1.battlefield ?? []),
    ];
    p1.hand = [SNUFF.name, ...(p1.hand ?? [])];
    draft.support.set(SNUFF.name, SNUFF);
    intent = {
      match: (description, type) =>
        type === 'castSpell' && description.startsWith(`Cast ${SNUFF.name} (`),
      targets: [victim],
    };
    instructions.push(`Cast ${SNUFF.name} on ${victim}, and let the dies trigger resolve.`);
    draft.expect.unshift({ zone: { player: 'P1', zone: 'graveyard', has: [victim] } });
    draft.outcome.unshift(`${victim} dies`);
  } else {
    const activated = part.activated!;
    const costs = activated.costs.filter((cost) => cost.kind !== 'mana');
    const zone = activated.zone ?? 'battlefield';
    const allowed =
      zone === 'hand'
        ? new Set(['discardSelf'])
        : zone === 'graveyard'
          ? new Set([...ALLOWED_COSTS, 'exileSelfFromGraveyard'])
          : ALLOWED_COSTS;
    // A loyalty cost (CR 606.4): the planeswalker sits there with enough counters to pay it.
    const loyalty = costs.find((cost) => cost.kind === 'loyalty');
    // "Sacrifice another creature": one permanent of that kind waits to pay for it.
    const offering = costs.find((cost) => cost.kind === 'sacrificeOther');
    if (offering !== undefined) {
      const fodder = sacrificedPermanent(offering as unknown as Record<string, unknown>);
      if (fodder === null) return { gap: 'a sacrifice cost the generator cannot pay' };
      draft.support.set(fodder.name, fodder);
      p1.battlefield = [...(p1.battlefield ?? []), fodder.name];
      draft.prefer.push(fodder.name);
      draft.expect.push({ zone: { player: 'P1', zone: 'graveyard', has: [fodder.name] } });
      draft.outcome.unshift(`${fodder.name} is sacrificed`);
    }
    const extra = costs.find(
      (cost) => cost !== loyalty && cost !== offering && !allowed.has(cost.kind),
    );
    if (extra !== undefined) return { gap: `the ${extra.kind} cost` };
    if (zone !== 'battlefield' && zone !== 'hand' && zone !== 'graveyard')
      return { gap: `an ability activated from the ${zone}` };
    const a = activated as ActivatedAbility & Record<string, unknown>;
    for (const flag of ['condition', 'requiresAttackedThisTurn', 'exhaust', 'loyalty'])
      if (a[flag] !== undefined) return { gap: `an activation with ${flag}` };
    const manaCost = activated.costs.find((cost) => cost.kind === 'mana') as
      { kind: 'mana'; cost: ParsedManaCost } | undefined;
    const lands = landsFor(manaCost?.cost ?? null, definition.colors);
    if (lands === null)
      return { gap: 'an activation mana cost with X, hybrid or Phyrexian symbols' };
    if (zone === 'hand') {
      p1.hand = [card.name, ...(p1.hand ?? [])];
      p1.battlefield = [...lands, ...(p1.battlefield ?? [])];
    } else if (zone === 'graveyard') {
      p1.graveyard = [card.name, ...(p1.graveyard ?? [])];
      p1.battlefield = [...lands, ...(p1.battlefield ?? [])];
    } else if (loyalty !== undefined) {
      const before = Math.max(definition.loyalty ?? 1, 1 - loyalty.delta);
      p1.battlefield = [
        { card: card.name, counters: { loyalty: before } },
        ...lands,
        ...(p1.battlefield ?? []),
      ];
      const after = before + loyalty.delta;
      draft.expect.unshift({ counters: { card: card.name, counter: 'loyalty', equals: after } });
      draft.outcome.unshift(`${card.name} has ${after} loyalty`);
    } else p1.battlefield = [card.name, ...lands, ...(p1.battlefield ?? [])];
    const index = definition.activatedAbilities.indexOf(activated);
    const description = part.ability.description;
    const named = zone === 'graveyard' ? `${card.name} (graveyard)` : card.name;
    intent = {
      match: (text, type) =>
        type === 'activateAbility' &&
        text.startsWith(`${named}: `) &&
        (description === undefined
          ? definition.activatedAbilities.length === 1
          : text === `${named}: ${description}`),
    };
    instructions.push(
      `Activate ${card.name}'s ability${index > 0 ? ` #${index + 1}` : ''}${draft.slotChoice.size > 0 ? ` targeting ${[...draft.slotChoice.values()].join(' and ')}` : ''}, and let it resolve.`,
    );
    for (const cost of costs)
      if (cost.kind === 'payLife') {
        draft.lifeDelta.P1 -= cost.amount;
        draft.outcome.unshift(`P1 pays ${cost.amount} life`);
      }
    if (costs.some((cost) => cost.kind === 'discardSelf')) {
      draft.expect.unshift({ zone: { player: 'P1', zone: 'graveyard', has: [card.name] } });
      draft.outcome.unshift(`${card.name} is discarded`);
    }
    if (costs.some((cost) => cost.kind === 'exileSelfFromGraveyard')) {
      draft.expect.unshift({ zone: { player: 'P1', zone: 'exile', has: [card.name] } });
      draft.outcome.unshift(`${card.name} is exiled from the graveyard`);
    }
    if (costs.some((cost) => cost.kind === 'sacrificeSelf')) {
      draft.expect.unshift({ zone: { player: 'P1', zone: 'graveyard', has: [card.name] } });
      draft.outcome.unshift(`${card.name} is sacrificed`);
    }
  }
  if (part.ability.optional === true) draft.outcome.unshift('P1 chooses to');
  if (part.mode !== undefined) draft.outcome.unshift(`P1 chooses "${part.mode.description}"`);

  const scenario: CardScenario = {
    id,
    title: `${card.name}: ${draft.outcome.join('; ')} ${DRAFT_MARK}`,
    clauses: part.clauses ?? (part.clause === null ? [] : [part.clause]),
    instructions,
    expectedOutcome: `${draft.outcome.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()),
    seats: Object.fromEntries(
      Object.entries(draft.seats).filter(([, spec]) => Object.keys(spec).length > 0),
    ),
    script: [],
    expect: draft.expect,
    ...(part.phase?.turn !== undefined && { turn: part.phase.turn }),
    // Played to the end of the continuation: with `script` the run would stop at the arranged
    // priority window whenever P1 has something to do there.
    ...(part.phase !== undefined && { continue: part.phase.continue, end: 'gameOver' as const }),
  };
  const base = STARTING_LIFE;
  for (const seat of ['P1', 'P2', 'P3', 'P4'] as const)
    if (draft.lifeDelta[seat] !== 0)
      scenario.expect.push({ life: { player: seat, equals: base + draft.lifeDelta[seat] } });
  if (draft.energyDelta !== 0)
    scenario.expect.push({ energy: { player: 'P1', equals: draft.energyDelta } });
  if (scenario.clauses.length === 0) return { gap: 'no single Oracle line names this ability' };

  if (Object.values(draft.seats).some((seat) => seat.battlefield?.includes(COLORLESS_LAND.name)))
    draft.support.set(COLORLESS_LAND.name, COLORLESS_LAND);
  const support = [...draft.support.values()];
  const file: CardScenarioFile = {
    schemaVersion: 1,
    card: card.name,
    supportCards: support,
    scenarios: [scenario],
  };
  const script = recordScript(file, scenario, intent, draft, resolve);
  // The recorder refusing is the generator's limit (a choice it cannot answer, a target it did
  // not arrange); only an expectation that does not hold on the confirming run is a failure.
  if (typeof script === 'string') return { gap: script };
  scenario.script = script;
  // A target the draft arranged must have been asked for; the engine choosing it alone (one
  // legal candidate, perhaps not ours) or finding none means the arrangement missed the filter.
  // Combat declarations carry targets too (defending players), but they are not the ability's.
  const ownTargets = script.filter(
    (step, index) =>
      step.targets !== undefined &&
      !step.choose.startsWith('/^Declare ') &&
      !(index === 0 && intent.targets !== undefined),
  );
  const autoTargeted = part.ability.targets.length > 0 && ownTargets.length === 0;
  // The confirming run: the real runner, a fresh engine, the draft's own expectations.
  const verdict = confirmVerdict(file, resolve);
  if (verdict.thrown !== undefined) return { gap: verdict.thrown };
  if (verdict.failures.length > 0 && autoTargeted)
    return {
      gap: 'the engine chose the only legal target itself, and it was not the arranged one',
    };
  // The card's other triggers can fire in the same run (an attack token entering under an
  // "another creature enters" trigger), which the draft's expectations do not account for.
  if (verdict.failures.length > 0 && definition.triggers.length > 1)
    return {
      gap: `another trigger of the card may have acted too: ${verdict.failures.join('; ')}`,
    };
  if (verdict.failures.length > 0) return { failure: verdict.failures.join('; ') };
  return { scenario, support };
}

/** The keyword draft: the card on P1's battlefield has every printed keyword. */
function draftKeywords(
  card: OracleCard,
  definition: CardDefinition,
  lines: string[],
  resolve: CardResolver,
): ScaffoldUnit & { scenario?: CardScenario } {
  const keywords = definition.keywords;
  const clauses = new Set<number>();
  for (const keyword of keywords) {
    const text = keywordText(keyword);
    const line = lines.findIndex((candidate) =>
      candidate
        .toLowerCase()
        .split(/,\s*|\s+and\s+/)
        .some((piece) => piece.trim() === text),
    );
    if (line === -1)
      return {
        part: 'keywords',
        clause: null,
        status: 'unsupported',
        reason: `no keyword line names ${text}`,
        scenarioIds: [],
      };
    clauses.add(line + 1);
  }
  if (definition.types.includes('Instant') || definition.types.includes('Sorcery'))
    return {
      part: 'keywords',
      clause: null,
      status: 'unsupported',
      reason: 'keywords on a spell',
      scenarioIds: [],
    };
  if (definition.subtypes.includes('Aura'))
    return {
      part: 'keywords',
      clause: null,
      status: 'unsupported',
      reason: 'keywords on an Aura',
      scenarioIds: [],
    };
  if (definition.types.includes('Creature') && !((definition.toughness ?? 0) > 0))
    return {
      part: 'keywords',
      clause: null,
      status: 'unsupported',
      reason: 'a creature with no printed toughness',
      scenarioIds: [],
    };
  const id = `${slugOf(card.name)}-scaffold-keywords`;
  const scenario: CardScenario = {
    id,
    title: `${card.name}: it has ${keywords.map(keywordText).join(', ')} on the battlefield ${DRAFT_MARK}`,
    clauses: [...clauses].sort((a, b) => a - b),
    instructions: [`Look at ${card.name} on P1's battlefield.`],
    expectedOutcome: `${card.name} has ${keywords.map(keywordText).join(', ')}.`,
    seats: { P1: { battlefield: [card.name] } },
    script: [],
    expect: [{ keywords: { card: card.name, has: [...keywords], player: 'P1' } }],
  };
  const file: CardScenarioFile = { schemaVersion: 1, card: card.name, scenarios: [scenario] };
  try {
    const failures = scenarioFailures(runScenario(file, scenario, { resolve }), scenario);
    if (failures.length > 0)
      return {
        part: 'keywords',
        clause: scenario.clauses[0]!,
        status: 'failed',
        reason: failures.join('; '),
        scenarioIds: [],
      };
  } catch (error) {
    return {
      part: 'keywords',
      clause: scenario.clauses[0]!,
      status: 'unsupported',
      reason: (error as Error).message.split('\n')[0]!,
      scenarioIds: [],
    };
  }
  return {
    part: 'keywords',
    clause: scenario.clauses[0]!,
    status: 'scaffolded',
    scenarioIds: [id],
    scenario,
  };
}

// ── Static abilities ──────────────────────────────────────────────────────────────────────────

/** A creature a static draft places, and what a selector can ask of it. */
interface StaticSubject {
  name: string;
  seat: Seat;
  self: boolean;
  types: string[];
  subtypes: string[];
  colors: string[];
  attached: boolean;
  power: number;
  toughness: number;
}

/**
 * Whether a static's `affects` selector covers a subject, for the leaves a draft can arrange; null
 * for any other leaf, which leaves the static to the agent.
 */
function staticCovers(selector: Record<string, unknown>, subject: StaticSubject): boolean | null {
  const of = selector['of'];
  switch (selector['kind']) {
    case 'self':
      return subject.self;
    case 'other':
      return !subject.self;
    case 'attachedToSource':
      return subject.attached;
    case 'isToken':
      return false;
    case 'type':
      return subject.types.includes(selector['value'] as string);
    case 'subtype':
      return subject.subtypes.includes(selector['value'] as string);
    case 'color':
      return subject.colors.includes(selector['value'] as string);
    case 'controller': {
      const who = selector['who'];
      if (who === 'you') return subject.seat === 'P1';
      if (who === 'opponents') return subject.seat !== 'P1';
      return null;
    }
    case 'not': {
      const inner = staticCovers(of as Record<string, unknown>, subject);
      return inner === null ? null : !inner;
    }
    case 'allOf': {
      let all = true;
      for (const part of of as Array<Record<string, unknown>>) {
        const covered = staticCovers(part, subject);
        if (covered === null) return null;
        all &&= covered;
      }
      return all;
    }
    default:
      return null;
  }
}

/** Every `value` of one leaf kind in a selector. */
function selectorValues(selector: unknown, kind: string): string[] {
  if (selector === null || typeof selector !== 'object') return [];
  const record = selector as Record<string, unknown>;
  const own = record['kind'] === kind ? [record['value'] as string] : [];
  return [
    ...own,
    ...Object.values(record).flatMap((value) =>
      Array.isArray(value)
        ? value.flatMap((item) => selectorValues(item, kind))
        : selectorValues(value, kind),
    ),
  ];
}

const COLOR_SYMBOL: Record<string, string> = { W: 'W', U: 'U', B: 'B', R: 'R', G: 'G' };

/**
 * A static ability's draft: the card on P1's battlefield with creatures arranged on both sides of
 * its selector, each expected to have the keyword or the power and toughness the IR gives exactly
 * when the selector covers it. Creatures it does not cover are expected unchanged, so the draft
 * also catches a widened selector. Covers layer 6 keyword grants and layer 7c/7d constant P/T
 * changes; anything else is left to the agent.
 */
function draftStatic(
  card: OracleCard,
  definition: CardDefinition,
  index: number,
  lines: string[],
  candidates: number[],
  resolve: CardResolver,
): ScaffoldUnit & { scenario?: CardScenario; support?: SupportCardSpec[] } {
  const part = `staticEffects[${index}]`;
  const unit = (status: ScaffoldUnit['status'], reason?: string, clause: number | null = null) => ({
    part,
    clause,
    status,
    ...(reason !== undefined && { reason }),
    scenarioIds: [],
  });
  const effect = definition.staticEffects[index]!;
  if (effect.condition !== undefined) return unit('unsupported', 'a static with a condition');
  const op = effect.op as Record<string, unknown>;
  let keyword: string | null = null;
  let delta: { power: number; toughness: number } | null = null;
  if (op['layer'] === 6 && typeof op['addKeyword'] === 'string' && Object.keys(op).length === 2)
    keyword = op['addKeyword'];
  else if (op['layer'] === 7 && (op['sublayer'] === 'c' || op['sublayer'] === 'd')) {
    const power = constant(op['power'] as Value | number | undefined);
    const toughness = constant(op['toughness'] as Value | number | undefined);
    if (power === null || toughness === null || Object.keys(op).length !== 4)
      return unit('unsupported', 'a static power/toughness change that is not constant');
    delta = { power, toughness };
  } else
    return unit(
      'unsupported',
      `the static ${Object.keys(op)
        .filter((key) => key !== 'layer' && key !== 'sublayer')
        .join(', ')} (layer ${String(op['layer'])}${(op['sublayer'] as string | undefined) ?? ''})`,
    );

  // The line: the only candidate, or the one naming the keyword or the +N/+N.
  const signed = (n: number) => (n < 0 ? `-${-n}` : `+${n}`);
  const named = candidates.filter((line) => {
    const text = lines[line - 1]!.toLowerCase();
    return keyword !== null
      ? text.includes(keywordText(keyword))
      : text.includes(`${signed(delta!.power)}/${signed(delta!.toughness)}`);
  });
  const clause = candidates.length === 1 ? candidates[0]! : named.length === 1 ? named[0]! : null;
  if (clause === null) return unit('unsupported', 'no single Oracle line names this static');

  const affects = effect.affects as Record<string, unknown>;
  const attaches = JSON.stringify(affects).includes('"attachedToSource"');
  const isCreature = definition.types.includes('Creature');
  if (attaches && isCreature)
    return unit('unsupported', 'a creature that grants to what it is attached to');
  if (attaches && !definition.subtypes.some((type) => type === 'Equipment' || type === 'Aura'))
    return unit('unsupported', 'an attached static on neither an Aura nor an Equipment');
  const subtypes = [...new Set(selectorValues(affects, 'subtype'))];
  const colors = [...new Set(selectorValues(affects, 'color'))];
  if (colors.some((color) => COLOR_SYMBOL[color] === undefined))
    return unit('unsupported', 'a color the draft cannot give a creature');
  const toughness = 2 + Math.max(0, -(delta?.toughness ?? 0));
  // Support cards are shared by name across a file's drafts, so a non-default creature gets a
  // name of its own.
  const distinct = subtypes.length > 0 || colors.length > 0 || toughness !== 2;
  const nameOf = (base: string) => (distinct ? `${base} ${index + 1}` : base);
  const squire = nameOf('Scaffold Squire');
  const subject = (
    name: string,
    seat: Seat,
    withFilters: boolean,
    attached = false,
  ): StaticSubject & { spec: SupportCardSpec } => {
    const types = withFilters && subtypes.length > 0 ? subtypes : ['Bear'];
    const hue = withFilters && colors.length > 0 ? colors[0]! : 'G';
    return {
      name,
      seat,
      self: false,
      types: ['Creature'],
      subtypes: types,
      colors: [hue],
      attached,
      power: 2,
      toughness,
      spec: {
        name,
        typeLine: `Creature — ${types.join(' ')}`,
        manaCost: `{${COLOR_SYMBOL[hue]!}}`,
        power: '2',
        toughness: String(toughness),
      },
    };
  };
  const subjects = [
    subject(squire, 'P1', true, attaches),
    subject(nameOf('Scaffold Rival'), 'P2', true),
    ...(subtypes.length > 0 || colors.length > 0
      ? [subject(nameOf('Scaffold Stranger'), 'P1', false)]
      : []),
  ];
  const printedPower = Number(card.power);
  const printedToughness = Number(card.toughness);
  const selfSubject: StaticSubject | null =
    isCreature && Number.isInteger(printedPower) && Number.isInteger(printedToughness)
      ? {
          name: card.name,
          seat: 'P1',
          self: true,
          types: definition.types,
          subtypes: definition.subtypes,
          colors: definition.colors,
          attached: false,
          power: printedPower,
          toughness: printedToughness,
        }
      : null;
  if (isCreature && selfSubject === null)
    return unit('unsupported', 'a creature with no printed power and toughness', clause);

  const expect: ScenarioExpectation[] = [];
  const outcome: string[] = [];
  for (const target of [...(selfSubject === null ? [] : [selfSubject]), ...subjects]) {
    // Another static changing the same thing (a second P/T change, or the same keyword) would
    // move the numbers this draft expects; a different keyword or a P/T beside a keyword does not.
    const others = definition.staticEffects.filter((other, at) => {
      if (at === index) return false;
      const otherOp = other.op as Record<string, unknown>;
      return keyword !== null
        ? otherOp['addKeyword'] === keyword
        : otherOp['layer'] === 7 || otherOp['layer'] === 4;
    });
    if (
      others.some(
        (other) => staticCovers(other.affects as Record<string, unknown>, target) !== false,
      )
    )
      return unit(
        'unsupported',
        `another static of the card may also change ${target.name}`,
        clause,
      );
    const covered = staticCovers(affects, target);
    if (covered === null)
      return unit('unsupported', 'a static selector the draft cannot arrange', clause);
    if (target.self && delta !== null && covered && target.toughness + delta.toughness <= 0)
      return unit('unsupported', 'a static that would kill the card itself', clause);
    if (keyword !== null)
      expect.push({
        keywords: {
          card: target.name,
          player: target.seat,
          ...(covered ? { has: [keyword] } : { lacks: [keyword] }),
        },
      });
    else
      expect.push({
        stats: {
          card: target.name,
          player: target.seat,
          power: target.power + (covered ? delta!.power : 0),
          toughness: target.toughness + (covered ? delta!.toughness : 0),
        },
      });
    if (covered)
      outcome.push(
        keyword !== null
          ? `${target.name} (${target.seat}) has ${keywordText(keyword)}`
          : `${target.name} (${target.seat}) is ${target.power + delta!.power}/${target.toughness + delta!.toughness}`,
      );
  }
  if (outcome.length === 0)
    return unit('unsupported', 'no arranged creature falls under the static', clause);
  // A keyword the subject has printed would pass whether or not the static works.
  if (keyword !== null && selfSubject !== null && definition.keywords.includes(keyword as never))
    return unit('unsupported', 'the card already has the keyword it grants', clause);

  // It stays attached only while another Aura is there too (CR 704.5m).
  const needsAura = JSON.stringify(definition.spellAbility?.targets ?? []).includes(
    '"enchantedByAnotherAura"',
  );
  const p1Battlefield: Array<string | PlacedSpec> = [
    ...(attaches && needsAura
      ? [{ card: RIBBON.name, attachedTo: { player: 'P1' as const, card: squire } }]
      : []),
    attaches ? { card: card.name, attachedTo: { player: 'P1', card: squire } } : card.name,
    ...subjects.filter((target) => target.seat === 'P1').map((target) => target.name),
  ];
  const id = `${slugOf(card.name)}-scaffold-${slugOf(part)}`;
  const scenario: CardScenario = {
    id,
    title: `${card.name}: ${outcome.join('; ')} ${DRAFT_MARK}`,
    clauses: [clause],
    instructions: [
      `Look at ${card.name}${attaches ? ` attached to ${squire}` : ''} and the creatures on each side.`,
    ],
    expectedOutcome: `${outcome.join('; ')}; the other arranged creatures are unchanged.`,
    seats: {
      P1: { battlefield: p1Battlefield },
      P2: { battlefield: subjects.filter((target) => target.seat === 'P2').map((t) => t.name) },
    },
    script: [],
    expect,
  };
  const support = [
    ...subjects.map((target) => target.spec),
    ...(attaches && needsAura ? [RIBBON] : []),
  ];
  const file: CardScenarioFile = {
    schemaVersion: 1,
    card: card.name,
    supportCards: support,
    scenarios: [scenario],
  };
  const verdict = confirmVerdict(file, resolve);
  if (verdict.thrown !== undefined) return unit('unsupported', verdict.thrown, clause);
  if (verdict.failures.length > 0) return unit('failed', verdict.failures.join('; '), clause);
  return { ...unit('scaffolded', undefined, clause), scenarioIds: [id], scenario, support };
}

/**
 * Runs one draft through the real runner on a fresh engine. `failures` are expectations that did
 * not hold, the only outcome reported as a failed draft; `thrown` is a run that did not fit its
 * arrangement (an unanswered choice), which is the generator's limit.
 */
function confirmVerdict(
  file: CardScenarioFile,
  resolve: CardResolver,
): { failures: string[]; thrown?: string } {
  try {
    const parsed = parseCardScenarioFile(JSON.parse(JSON.stringify(file)));
    return {
      failures: scenarioFailures(
        runScenario(parsed, parsed.scenarios[0]!, { resolve }),
        parsed.scenarios[0]!,
      ),
    };
  } catch (error) {
    return { failures: [], thrown: (error as Error).message.split('\n')[0]! };
  }
}

const SIMPLE_MANA_KEYS = new Set(['units', 'costs']);
const SYMBOL_TEXT: Record<string, string> = { W: 'W', U: 'U', B: 'B', R: 'R', G: 'G', C: 'C' };

/**
 * Mana ability drafts, one per symbol a choice offers: the card alone pays a support creature
 * whose cost is exactly what the ability makes, and ends up tapped. Only `{T}`-cost abilities with
 * fixed output; riders, restrictions and dynamic amounts are left to the agent.
 */
function draftMana(
  card: OracleCard,
  definition: CardDefinition,
  index: number,
  clause: number | null,
  resolve: CardResolver,
): { unit: ScaffoldUnit; scenarios: CardScenario[]; support: SupportCardSpec[] } {
  const part = `manaAbilities[${index}]`;
  const ability = definition.manaAbilities[index]!;
  const unit = (
    status: ScaffoldUnit['status'],
    reason?: string,
    ids: string[] = [],
  ): ScaffoldUnit => ({
    part,
    clause,
    status,
    ...(reason !== undefined && { reason }),
    scenarioIds: ids,
  });
  const extra = Object.keys(ability).find(
    (key) =>
      !SIMPLE_MANA_KEYS.has(key) &&
      (ability as unknown as Record<string, unknown>)[key] !== undefined,
  );
  if (extra !== undefined)
    return {
      unit: unit('unsupported', `a mana ability with ${extra}`),
      scenarios: [],
      support: [],
    };
  if (
    ability.costs !== undefined &&
    !(ability.costs.length === 1 && ability.costs[0]!.kind === 'tap')
  )
    return {
      unit: unit('unsupported', 'a mana ability with a cost other than {T}'),
      scenarios: [],
      support: [],
    };
  if (clause === null)
    return {
      unit: unit('unsupported', 'no single Oracle line names this ability'),
      scenarios: [],
      support: [],
    };
  if (definition.types.includes('Creature') && !((definition.toughness ?? 0) > 0))
    return {
      unit: unit('unsupported', 'a creature with no printed toughness'),
      scenarios: [],
      support: [],
    };
  const widest = Math.max(...ability.units.map((choice) => choice.length));
  const scenarios: CardScenario[] = [];
  const support: SupportCardSpec[] = [];
  for (let pick = 0; pick < widest; pick++) {
    const symbols = ability.units.map((choice) => choice[Math.min(pick, choice.length - 1)]!);
    if (symbols.some((symbol) => SYMBOL_TEXT[symbol] === undefined))
      return {
        unit: unit('unsupported', 'a mana symbol the generator cannot spend'),
        scenarios: [],
        support: [],
      };
    const cost = symbols.map((symbol) => `{${symbol}}`).join('');
    const sink: SupportCardSpec = {
      name: `Scaffold Sink ${symbols.join('')}`,
      typeLine: 'Creature — Construct',
      manaCost: cost,
      power: '1',
      toughness: '1',
    };
    const scenario: CardScenario = {
      id: `${slugOf(card.name)}-scaffold-${slugOf(part)}-${symbols.join('').toLowerCase()}`,
      title: `${card.name}: its mana ability pays ${cost} ${DRAFT_MARK}`,
      clauses: [clause],
      instructions: [`Cast ${sink.name} (${cost}) with only ${card.name}'s mana.`],
      expectedOutcome: `${sink.name} is on the battlefield and ${card.name} is tapped.`,
      seats: { P1: { hand: [sink.name], battlefield: [card.name] } },
      script: [{ player: 'P1', choose: `/^Cast ${escapeRegex(sink.name)} \\(/` }],
      expect: [
        { zone: { player: 'P1', zone: 'battlefield', has: [sink.name] } },
        { tapped: { card: card.name, equals: true, player: 'P1' } },
      ],
    };
    const verdict = confirmVerdict(
      { schemaVersion: 1, card: card.name, supportCards: [sink], scenarios: [scenario] },
      resolve,
    );
    if (verdict.thrown !== undefined)
      return { unit: unit('unsupported', verdict.thrown), scenarios: [], support: [] };
    if (verdict.failures.length > 0)
      return { unit: unit('failed', verdict.failures.join('; ')), scenarios: [], support: [] };
    scenarios.push(scenario);
    support.push(sink);
  }
  return {
    unit: unit(
      'scaffolded',
      undefined,
      scenarios.map((scenario) => scenario.id),
    ),
    scenarios,
    support,
  };
}

/**
 * The arrival draft for replacement fields: play or cast the card and check it enters tapped
 * (`entersTapped`) or with its counters (`entersWithCounters`, constant counts only).
 */
function draftArrival(
  card: OracleCard,
  definition: CardDefinition,
  lines: string[],
  resolve: CardResolver,
): { units: ScaffoldUnit[]; scenario?: CardScenario } {
  const parts: string[] = [];
  const expect: ScenarioExpectation[] = [
    { zone: { player: 'P1', zone: 'battlefield', has: [card.name] } },
  ];
  const outcome: string[] = [];
  const clauses = new Set<number>();
  const units: ScaffoldUnit[] = [];
  if (definition.entersTapped) {
    const line = lines.findIndex((text) => /\benters(?: the battlefield)? tapped\b/i.test(text));
    if (definition.entersTappedUnless !== undefined || line === -1)
      units.push({
        part: 'entersTapped',
        clause: null,
        status: 'unsupported',
        reason: 'a conditional or unnamed enters-tapped line',
        scenarioIds: [],
      });
    else {
      parts.push('entersTapped');
      clauses.add(line + 1);
      expect.push({ tapped: { card: card.name, equals: true, player: 'P1' } });
      outcome.push('it enters tapped');
    }
  }
  if (definition.entersWithCounters !== undefined) {
    const line = lines.findIndex((text) => /\benters(?: the battlefield)? with\b/i.test(text));
    const counts = Object.entries(definition.entersWithCounters).map(
      ([counter, value]) => [counter, constant(value as Value | number)] as const,
    );
    if (line === -1 || counts.some(([, n]) => n === null))
      units.push({
        part: 'entersWithCounters',
        clause: null,
        status: 'unsupported',
        reason: 'counters of a non-constant count',
        scenarioIds: [],
      });
    else {
      parts.push('entersWithCounters');
      clauses.add(line + 1);
      for (const [counter, n] of counts) {
        expect.push({ counters: { card: card.name, counter, equals: n!, player: 'P1' } });
        outcome.push(`it enters with ${n} ${counter} counter(s)`);
      }
    }
  }
  if (parts.length === 0) return { units };
  const isLand = definition.types.includes('Land');
  const lands = isLand ? [] : landsFor(definition.manaCost, definition.colors);
  const failAll = (status: ScaffoldUnit['status'], reason: string) => ({
    units: [
      ...units,
      ...parts.map((part) => ({ part, clause: null, status, reason, scenarioIds: [] })),
    ],
  });
  // An enters trigger acts on arrival too (a bounce land returns a land); its own draft covers it.
  if (
    definition.triggers.some((ability) => {
      const trigger = ability.trigger as { when?: string; subject?: { kind: string } } | undefined;
      return trigger?.when === 'enters' && trigger.subject?.kind === 'self';
    })
  )
    return failAll('unsupported', 'an enters trigger also acts on arrival');
  if (lands === null || definition.hasUnsupportedCost)
    return failAll('unsupported', `the mana cost ${card.manaCost ?? ''}`);
  const scenario: CardScenario = {
    id: `${slugOf(card.name)}-scaffold-arrival`,
    title: `${card.name}: ${outcome.join('; ')} ${DRAFT_MARK}`,
    clauses: [...clauses].sort((a, b) => a - b),
    instructions: [`${isLand ? 'Play' : 'Cast'} ${card.name}.`],
    expectedOutcome: `${card.name} is on the battlefield; ${outcome.join('; ')}.`,
    seats: { P1: { hand: [card.name], ...(lands.length > 0 && { battlefield: lands }) } },
    script: [],
    expect,
  };
  const file: CardScenarioFile = { schemaVersion: 1, card: card.name, scenarios: [scenario] };
  const draft = emptyDraft();
  const script = recordScript(
    file,
    scenario,
    isLand
      ? { match: (description) => description.startsWith(`Play ${card.name}`) }
      : {
          match: (description, type) =>
            type === 'castSpell' && description.startsWith(`Cast ${card.name} (`),
        },
    draft,
    resolve,
  );
  if (typeof script === 'string') return failAll('unsupported', script);
  scenario.script = script;
  const verdict = confirmVerdict(file, resolve);
  if (verdict.thrown !== undefined) return failAll('unsupported', verdict.thrown);
  if (verdict.failures.length > 0) return failAll('failed', verdict.failures.join('; '));
  return {
    units: [
      ...units,
      ...parts.map((part) => ({
        part,
        clause: scenario.clauses[0]!,
        status: 'scaffolded' as const,
        scenarioIds: [scenario.id],
      })),
    ],
    scenario,
  };
}

/**
 * Drafts promotion scenarios for one card. Reads only the card's interpreted definition (the
 * override registry included) and the engine; every returned scenario has passed the runner.
 */
export function scaffoldCard(card: OracleCard, resolve: CardResolver): ScaffoldResult {
  const definition = interpretCard(card);
  const units: ScaffoldUnit[] = [];
  const scenarios: CardScenario[] = [];
  const support = new Map<string, SupportCardSpec>();
  const empty = (): ScaffoldResult => ({
    card: card.name,
    file: { schemaVersion: 1, card: card.name, scenarios: [] },
    units,
  });
  if (!definition.modeled) {
    units.push({
      part: 'card',
      clause: null,
      status: 'unsupported',
      reason: 'the card is not modeled',
      scenarioIds: [],
    });
    return empty();
  }
  // The creature or enchantment of a card with an Adventure drafts as any other does; its
  // Adventure is a part of its own.
  const adventure = card.layout === 'adventure';
  if (adventure || card.layout !== 'normal' || card.backFace !== undefined) {
    units.push({
      part: adventure ? 'adventure' : 'card',
      clause: null,
      status: 'unsupported',
      reason: `the ${card.layout} layout`,
      scenarioIds: [],
    });
    if (!adventure) return empty();
  }
  const lines = oracleLines(card);
  const keywordLines = new Set<number>();
  if (definition.keywords.length > 0) {
    const unit = draftKeywords(card, definition, lines, resolve);
    if (unit.scenario !== undefined) {
      scenarios.push(unit.scenario);
      for (const clause of unit.scenario.clauses) keywordLines.add(clause);
    }
    delete unit.scenario;
    units.push(unit);
  }

  const parts: Part[] = [];
  const triggerLines = lines.flatMap((line, index) => (TRIGGER_LINE.test(line) ? [index + 1] : []));
  const activatedLines = lines.flatMap((line, index) =>
    ACTIVATED_LINE.test(line) && !MANA_LINE.test(line) ? [index + 1] : [],
  );
  if (definition.spellAbility !== undefined && definition.spellAbility !== null) {
    const candidates = spellLines(lines, keywordLines);
    const clause = bestLine(definition.spellAbility.description, candidates, lines);
    // An instant or sorcery is one ability however many lines it takes ("Scry 1." then "Draw a
    // card."), so the draft names them all.
    const spell = definition.types.some((type) => type === 'Instant' || type === 'Sorcery');
    const modes = (
      definition.spellAbility as {
        modes?: {
          maxChoices: number;
          maxChoicesIf?: unknown;
          options: Array<{ effects: Effect[]; description?: string; targetSlots?: number[] }>;
        };
      }
    ).modes;
    if (modes !== undefined && modes.maxChoices === 1 && modes.maxChoicesIf === undefined) {
      // One draft per mode, each cast through the action that names its mode.
      const bullets = lines.flatMap((line, index) => (/^•/.test(line) ? [index + 1] : []));
      modes.options.forEach((option, index) => {
        if (option.description === undefined) return;
        const { modes: _modes, ...rest } = definition.spellAbility as Ability & { modes?: unknown };
        parts.push({
          part: 'spellAbility',
          clause: bestLine(option.description, bullets, lines),
          ability: { ...rest, effects: option.effects },
          start: 'cast',
          mode: { index, description: option.description, slots: option.targetSlots ?? [] },
        });
      });
    } else
      parts.push({
        part: 'spellAbility',
        clause: clause ?? (spell && candidates.length > 1 ? candidates[0]! : null),
        ...(clause === null && spell && candidates.length > 1 && { clauses: candidates }),
        ability: definition.spellAbility,
        start: 'cast',
      });
  }
  definition.triggers.forEach((ability, index) => {
    const part = `triggers[${index}]`;
    const trigger = ability.trigger as
      | {
          when?: string;
          subject?: { kind: string; selector?: Selector };
          entersFrom?: { zone?: string };
        }
      | undefined;
    // "Whenever a creature dies" (Vein Ripper) on a creature: its own death is one of the events.
    const ownDeath =
      trigger?.when === 'dies' &&
      (trigger.subject?.kind === 'self' ||
        (trigger.subject?.kind === 'permanent' &&
          Object.keys(trigger).length === 2 &&
          selectorMatchesOwnCreature(trigger.subject.selector, card)));
    // "Whenever another creature you control dies", or any such trigger on a noncreature card.
    const victim =
      !ownDeath &&
      trigger?.when === 'dies' &&
      trigger.subject?.kind === 'permanent' &&
      Object.keys(trigger).length === 2 &&
      selectorMatchesOwnCreature(trigger.subject.selector, BEARER_CARD);
    if (ownDeath || victim) {
      const dies = triggerLines.filter((line) => /\bdies\b/i.test(lines[line - 1]!));
      parts.push({
        part,
        clause: bestLine(ability.description, dies, lines),
        ability,
        start: 'die',
        ...(victim && { victim }),
      });
      return;
    }
    const caster = (trigger as { caster?: string } | undefined)?.caster;
    const lander = (trigger as { player?: string } | undefined)?.player;
    const watches =
      (trigger?.when === 'enters' && trigger.subject?.kind === 'permanent') ||
      (trigger?.when === 'castsSpell' && (caster === 'you' || caster === 'each')) ||
      (trigger?.when === 'playsLand' && (lander === 'you' || lander === 'each')) ||
      (trigger?.when === 'expends' && lander === 'you') ||
      (trigger?.when === 'gainsLife' && lander === 'you') ||
      (trigger?.when === 'drawsCard' && drawWatcher(trigger) !== null) ||
      (trigger?.when === 'playerDealtDamage' && lander === 'opponent');
    if (watches) {
      const candidates = triggerLines.filter((line) =>
        trigger.when === 'enters'
          ? /\benters\b/i.test(lines[line - 1]!)
          : trigger.when === 'playsLand'
            ? /\bplays?\b/i.test(lines[line - 1]!)
            : trigger.when === 'expends'
              ? /\bexpend\b/i.test(lines[line - 1]!)
              : trigger.when === 'gainsLife'
                ? /\bgains?\b.*\blife\b/i.test(lines[line - 1]!)
                : trigger.when === 'drawsCard'
                  ? /\bdraws?\b/i.test(lines[line - 1]!)
                  : trigger.when === 'playerDealtDamage'
                    ? /\bdamage\b/i.test(lines[line - 1]!)
                    : /\bcasts?\b/i.test(lines[line - 1]!),
      );
      parts.push({
        part,
        clause: bestLine(ability.description, candidates, lines),
        ability,
        start: 'watch',
      });
      return;
    }
    const phase =
      trigger === undefined ? null : phaseStart(trigger as Record<string, unknown>, card);
    if (phase !== null) {
      const candidates = triggerLines.filter((line) => phase.line.test(lines[line - 1]!));
      parts.push({
        part,
        clause: bestLine(ability.description, candidates, lines),
        ability,
        start: 'phase',
        phase,
      });
      return;
    }
    // The draft plays the card from hand, which is no entry from a graveyard (Oscorp Industries).
    if (
      trigger?.when !== 'enters' ||
      trigger.subject?.kind !== 'self' ||
      trigger.entersFrom?.zone === 'graveyard'
    ) {
      units.push({
        part,
        clause: null,
        status: 'unsupported',
        reason: `the ${trigger?.when ?? 'unknown'} trigger`,
        scenarioIds: [],
      });
      return;
    }
    const enters = triggerLines.filter((line) => /\benters\b/i.test(lines[line - 1]!));
    parts.push({
      part,
      clause: bestLine(ability.description, enters, lines),
      ability,
      start: 'cast',
    });
  });
  // "Embalm {3}{W}" and "Eternalize {2}{W}{W}" have no colon either (CR 702.128a, 702.129a).
  const embalmLines = lines.flatMap((line, index) =>
    /^(?:embalm|eternalize)\b/i.test(line) ? [index + 1] : [],
  );
  // "Equip {2}" is an ability with no colon (CR 702.6a).
  const equipLines = lines.flatMap((line, index) => (/^equip\b/i.test(line) ? [index + 1] : []));
  definition.activatedAbilities.forEach((activated, index) => {
    const equips = /^equip\b/i.test(activated.ability.description ?? '');
    parts.push({
      part: `activatedAbilities[${index}]`,
      clause: bestLine(
        activated.ability.description,
        equips
          ? equipLines
          : /^(?:embalm|eternalize)\b/i.test(activated.ability.description ?? '')
            ? embalmLines
            : activatedLines,
        lines,
      ),
      ability: activated.ability,
      start: 'activate',
      activated,
    });
  });

  // Statics: each on its own, against creatures arranged on both sides of its selector.
  const staticLines = spellLines(lines, keywordLines);
  definition.staticEffects.forEach((_, index) => {
    const unit = draftStatic(card, definition, index, lines, staticLines, resolve);
    if (unit.scenario !== undefined) {
      scenarios.push(unit.scenario);
      for (const spec of unit.support ?? []) support.set(spec.name, spec);
    }
    delete unit.scenario;
    delete unit.support;
    units.push(unit);
  });

  const attempt = (part: Part): ReturnType<typeof draftPart> => {
    try {
      return draftPart(card, definition, part, resolve);
    } catch (error) {
      return { failure: (error as Error).message.split('\n')[0]! };
    }
  };
  for (const part of parts) {
    let result: ReturnType<typeof draftPart>;
    if (part.start === 'watch') {
      // The first support card whose draft passes; an effect gap stops the search at once.
      result = { gap: 'no support card fires this trigger' };
      const gains = (part.ability.trigger as { when?: string } | undefined)?.when === 'gainsLife';
      const draws = drawWatcher(part.ability.trigger as Record<string, unknown> | undefined);
      for (const watch of gains ? [GAIN_WATCHER] : draws !== null ? [draws] : WATCHERS) {
        const tried = attempt({ ...part, watch });
        if (
          tried.scenario !== undefined ||
          (tried.gap !== undefined && tried.gap !== NOT_OFFERED)
        ) {
          result = tried;
          break;
        }
      }
    } else result = attempt(part);
    if (result.scenario !== undefined) {
      scenarios.push(result.scenario);
      for (const spec of result.support ?? []) support.set(spec.name, spec);
      units.push({
        part: part.part,
        clause: part.clause,
        status: 'scaffolded',
        scenarioIds: [result.scenario.id],
      });
    } else if (result.failure !== undefined)
      units.push({
        part: part.part,
        clause: part.clause,
        status: 'failed',
        reason: result.failure,
        scenarioIds: [],
      });
    else
      units.push({
        part: part.part,
        clause: part.clause,
        status: 'unsupported',
        reason: result.gap!,
        scenarioIds: [],
      });
  }
  // Reminder text counts here: a basic land type's mana ability is only reminder text.
  const rawLines = card.oracleText.split('\n');
  const manaLines = rawLines.flatMap((line, index) =>
    /\{T\}: Add\b/.test(line) ? [index + 1] : [],
  );
  definition.manaAbilities.forEach((_, index) => {
    // Lines and abilities pair up in order when there are as many of each; a single line
    // ("{T}: Add {U} or {B}.") can hold several abilities.
    const clause =
      manaLines.length === definition.manaAbilities.length
        ? manaLines[index]!
        : manaLines.length === 1
          ? manaLines[0]!
          : null;
    const result = draftMana(card, definition, index, clause, resolve);
    units.push(result.unit);
    scenarios.push(...result.scenarios);
    for (const spec of result.support) support.set(spec.name, spec);
  });
  const arrival = draftArrival(card, definition, lines, resolve);
  units.push(...arrival.units);
  if (arrival.scenario !== undefined) scenarios.push(arrival.scenario);
  return {
    card: card.name,
    file: {
      schemaVersion: 1,
      card: card.name,
      ...(support.size > 0 && { supportCards: [...support.values()] }),
      scenarios,
    },
    units,
  };
}
