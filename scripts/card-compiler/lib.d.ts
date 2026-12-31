import type { CardDefinition } from '../../packages/engine/src/cards/definition';
import type { DecisionRequest, OracleCard, TargetChoice } from '../../packages/shared/src';
import { Prng } from '../../packages/engine/src/rng/prng';
export declare const SCRATCH_DEFAULT = 'scripts/card-compiler/.work';
export declare const REVIEWS_DIR = 'docs/reviews';
/** Every card any trial has taken and where it ended up (`run.ts ledger`). */
export declare const LEDGER_PATH = 'docs/reviews/compiled-card-ledger.json';
/** The review queue: every checked patch, with the reviewer's verdict once it has one. */
export declare const QUEUE_PATH = 'docs/reviews/compiled-card-queue.json';
export interface PinnedRow {
  rank: number;
  card: OracleCard;
}
/** The frozen EDHREC pool (8,972 cards) with real Oracle data, committed. */
export declare function pinnedPool(): PinnedRow[];
export declare function cardByName(name: string): OracleCard;
/** The body of an interpreter reason that quotes one unparsed rules line, or null. */
export declare function quotedLine(reason: string): string | null;
/** What the compiler is asked to model for a card: its unparsed lines, from the interpreter. */
export interface CompileTarget {
  name: string;
  rank: number;
  oracleId: string;
  card: OracleCard;
  /** Every unmodeled reason, verbatim. */
  reasons: string[];
  /** The rules lines the patch must implement (the quoted bodies of `reasons`). */
  lines: string[];
}
export declare function compileTarget(row: PinnedRow): CompileTarget | null;
/** Identity and printed characteristics: Oracle data owns these, a patch may not set them. */
export declare const IDENTITY_FIELDS: readonly [
  'oracleId',
  'scryfallId',
  'name',
  'typeLine',
  'supertypes',
  'types',
  'subtypes',
  'colors',
  'colorIdentity',
  'manaCost',
  'hasUnsupportedCost',
  'power',
  'toughness',
  'loyalty',
  'defense',
  'modeled',
  'unmodeledReasons',
  'trust',
  'trustSource',
];
/** A definition with identity fields and empty defaults removed: what a patch would add. */
export declare function behaviorOf(definition: CardDefinition): Record<string, unknown>;
/**
 * Behavior of a definition as canonical JSON: descriptions dropped, keys sorted. allOf and anyOf
 * are unordered, so "another Elf" and "an Elf that is another" are the same.
 *
 * With `unorderedAbilities`, the order of the card's ability lists is ignored too. A patch
 * appends its abilities after the parsed ones, while the interpreter emits them in line order,
 * so the same card read two ways differs only in that order.
 */
export declare function canonicalBehavior(
  definition: CardDefinition,
  options?: {
    unorderedAbilities?: boolean;
  },
): string;
/** The model's answer for one card. */
export type CompiledAnswer =
  | {
      status: 'compiled';
      def: Partial<CardDefinition>;
    }
  | {
      status: 'inexpressible';
      reason: string;
    };
export declare function parseAnswer(raw: string): CompiledAnswer;
export interface PatchResult {
  ok: boolean;
  definition: CardDefinition | null;
  /** Validator and merge failures, as the engine reports them. */
  issues: string[];
}
/** Interpret the card with the patch registered, then validate the merged definition. */
export declare function applyPatch(
  target: CompileTarget,
  def: Partial<CardDefinition>,
): PatchResult;
/** Run `body` with the patch registered (for the smoke test, which interprets cards itself). */
export declare function withPatch<T>(
  target: CompileTarget,
  def: Partial<CardDefinition>,
  body: () => T,
): T;
/**
 * Hide every free-text string before back-translation, so the back-translator reads only the
 * behavior. This is an allow-list: short enum-like strings (op names, kinds, keywords, types,
 * counter names, zones) are kept, and any other string, wherever it sits, becomes a placeholder.
 * A compile answer therefore cannot pass the Oracle text through a token name or a new field.
 */
export declare function stripDescriptions(value: unknown): unknown;
export interface SmokeResult {
  /** The scenario played to its end with no halt, throw or invariant failure. */
  ok: boolean;
  scenario: string;
  /** The card's own behavior ran: it resolved, or an ability with it as source resolved. */
  exercised: boolean;
  /** An ability of the card (not the card itself as a spell) resolved. */
  abilityResolved: boolean;
  /** Descriptions of stack objects that resolved and mention the card. */
  resolved: string[];
  /** Why it failed, or what the harness could not do. */
  detail: string;
  decisions: number;
  eventTypes: string[];
  /**
   * Whether the game differed from the same game played with the card's patched lines removed:
   * a different event, legal action, life total, or computed characteristic of any permanent.
   * This is how a static ability, a replacement effect or a keyword shows it did something,
   * since none of them ever resolves. Absent when no baseline could be built for the card.
   */
  changedGame?: boolean;
  /** Hash of everything the game showed, compared with the baseline's and then dropped. */
  digest?: string;
}
/**
 * A smoke run exercised the patch when it visibly changed the game. A run that did not only
 * shows that the card does not crash the engine.
 */
export declare function smokeExercised(runs: readonly SmokeResult[]): boolean;
/**
 * A random legal target for each slot, never the same object in two slots: "fights another target
 * creature" offers the same creatures to both slots, and picking one twice is an illegal
 * announcement, not a defect of the card. Slots with fewer options choose first.
 */
export declare function firstTargets(
  action: Pick<DecisionRequest['legalActions'][number], 'targets'>,
  rng: Prng,
): TargetChoice[];
/**
 * The card with its unparsed lines taken out of the Oracle text, which the interpreter models on
 * its own: the same card minus what the patch adds. Null when no such card can be built (removing
 * the lines one at a time never yields a modeled card).
 */
export declare function baselineCard(target: CompileTarget): OracleCard | null;
/**
 * Every smoke scenario for the card, with the patch registered (or none, for an unpatched run).
 * With a patch, each scenario is also played with the baseline card, and `changedGame` says
 * whether the two games differed.
 */
export declare function smokeTest(
  target: CompileTarget,
  def: Partial<CardDefinition> | null,
): SmokeResult[];
//# sourceMappingURL=lib.d.ts.map
