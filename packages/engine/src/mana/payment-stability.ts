import type { ManaAbilitySpec } from '../cards/ability';
import type { Condition } from '../cards/condition';
import type { CardDefinition } from '../cards/definition';
import type { Selector } from '../cards/selector';
import type { PlayerId } from '@mtg/shared';
import { selectedPermanentDefinition } from '../cards/spell-faces';
import type { EnginePermanent, GameContext } from '../state/types';
import type { ParsedManaCost } from './cost';

/**
 * Selector kinds whose answer for one permanent depends only on that permanent's own
 * characteristics and identity, never on whether it is tapped, what is attached to it, or how
 * combat stands. While a payment taps permanents and adds mana, these answers stay fixed for every
 * permanent that stays on the battlefield (the premise `planStatefulManaPayment` already rests
 * on: a fixed-capacity activation changes no characteristic).
 */
const STABLE_SELECTOR_KINDS: ReadonlySet<Selector['kind']> = new Set<Selector['kind']>([
  'self',
  'other',
  'type',
  'subtype',
  'supertype',
  'name',
  'sameNameAsSource',
  'color',
  'chosenColor',
  'chosenType',
  'chosenSubtype',
  'controller',
  'powerAtLeast',
  'powerAtMost',
  'toughnessAtLeast',
  'toughnessAtMost',
  'powerPlusToughnessAtMost',
  'basePowerToughness',
  'manaValueAtMost',
  'manaValueAtLeast',
  'manaCostIs',
  'hasXInCost',
  'hasKeyword',
  'isToken',
  'isCommander',
  'owner',
  'isMonocolored',
  'isMulticolored',
  'isColorless',
]);

export function stableSelector(selector: Selector): boolean {
  if (selector.kind === 'allOf' || selector.kind === 'anyOf')
    return selector.of.every(stableSelector);
  if (selector.kind === 'not') return stableSelector(selector.of);
  return STABLE_SELECTOR_KINDS.has(selector.kind);
}

/**
 * Selector kinds whose match can only stop holding for a permanent as other permanents leave the
 * battlefield, given `leavingPermanentsKeepProduction` with power counted (no ending effect strips
 * a type, color or keyword back, or leaves a power or toughness higher). A type, a keyword or a
 * power floor can only be lost when a granting effect or a pump ends. `powerAtMost`, a monocolor
 * test and any negation can start to match as a pump or an added color ends, so they are left out
 * (found by Codex review: a 1/1 under a sacrificed +1/+1 anthem starts matching `powerAtMost(1)`).
 */
const FALLING_SELECTOR_KINDS: ReadonlySet<Selector['kind']> = new Set<Selector['kind']>([
  'self',
  'other',
  'type',
  'subtype',
  'supertype',
  'name',
  'sameNameAsSource',
  'color',
  'chosenColor',
  'chosenType',
  'chosenSubtype',
  'controller',
  'powerAtLeast',
  'toughnessAtLeast',
  'basePowerToughness',
  'manaValueAtMost',
  'manaValueAtLeast',
  'manaCostIs',
  'hasXInCost',
  'hasKeyword',
  'isToken',
  'isCommander',
  'owner',
]);

/** Whether `selector`'s matches can only shrink as permanents leave (see `FALLING_SELECTOR_KINDS`). */
export function selectorOnlyFallsAsPermanentsLeave(selector: Selector): boolean {
  if (selector.kind === 'allOf' || selector.kind === 'anyOf')
    return selector.of.every(selectorOnlyFallsAsPermanentsLeave);
  return FALLING_SELECTOR_KINDS.has(selector.kind);
}

/**
 * True when a board count stays what it is now through a payment in which no permanent leaves:
 * a count of permanents over a stable selector, which a tap, a mana payment or a life rider cannot
 * change. The caller must know that nothing in the payment sacrifices.
 */
export function countFixedWhileNothingLeaves(condition: Condition): boolean {
  return condition.kind === 'countPermanents' && stableSelector(condition.selector);
}

/**
 * True when an activation gate that is false now stays false through any payment whose
 * activations only tap permanents, pay mana, and gain life or deal damage to their controller
 * (the fixed-capacity shapes). Conservative: anything not proven here may become true, so the
 * capacity bound must not ignore it.
 *
 * "You control a Dragon" (`countPermanents`, `>=`) qualifies: such a payment neither adds a
 * permanent nor changes which permanents match a stable selector, so the count cannot rise. A
 * `<=` count, a count over a tapped-status selector, or any other condition kind does not. "You
 * control three or more lands with the same name" (Sceptre of Eternal Glory) is such a count too: it
 * reads only which lands you control and their names.
 *
 * "An opponent has three or more poison counters" (Glistening Sphere) is no board count, and no mana
 * ability touches another player's counters.
 */
export function gateCannotOpenDuringPayment(condition: Condition): boolean {
  return (
    gateReadsOpponentsPoison(condition) ||
    condition.kind === 'controlsLandsWithSameName' ||
    (condition.kind === 'countPermanents' &&
      condition.cmp === '>=' &&
      stableSelector(condition.selector))
  );
}

/** A gate on an opponent's poison counters, which a payment neither opens nor closes. */
export function gateReadsOpponentsPoison(condition: Condition): boolean {
  return (
    condition.kind === 'playerStat' &&
    condition.who === 'anOpponent' &&
    condition.stat === 'poisonCounters'
  );
}

/**
 * Selector, condition and value kinds that read what a fixed-capacity payment changes: tapped
 * status, life (a damage rider lowers it, a life-gain rider raises it), energy, damage dealt, and
 * mana spent. "Gets -X/-X where X is your life total" (Death's Shadow) reads `lifeTotal` in a
 * value, not a condition, and a damage rider can still raise that creature's power past a gate's
 * `powerAtLeast`.
 */
const PAYMENT_STATE_KINDS: ReadonlySet<string> = new Set([
  'tapped',
  'isUntapped',
  'countTappedPermanents',
  'tappedCreaturesControlledByTarget',
  'lifeTotal',
  'lifeBelowStarting',
  'opponentsLostLifeThisTurn',
  'mostLifeLostThisTurn',
  'lifeGainedThisTurn',
  'youLostLifeThisTurn',
  'damageDealt',
  'energyAvailable',
  'manaSpent',
  'artifactManaSpent',
  'treasureManaSpent',
  'snowManaSpent',
  'colorsOfManaSpent',
  'blackManaSpent',
  'desertManaSpent',
]);

/** The `PAYMENT_STATE_KINDS` only a life payment, a life gain or damage changes. */
const LIFE_STATE_KINDS: ReadonlySet<string> = new Set([
  'lifeTotal',
  'lifeBelowStarting',
  'opponentsLostLifeThisTurn',
  'mostLifeLostThisTurn',
  'lifeGainedThisTurn',
  'youLostLifeThisTurn',
]);

/**
 * Condition kinds a payment cannot change: a board count (its selector is checked on its own), the
 * turn and step, a permanent's own entry, cast and kicker history, a choice already made, the
 * monarch, the number of opponents. "Has hexproof as long as it entered this turn" (Zurgo and
 * Ojutai) broke the premise for every payment at the table and halted fuzz-26 and fuzz-169.
 * Combinators pass through, and each child is checked. Counts of what happened this turn are not
 * here: the payment belongs to a cast that may itself be counted.
 */
const PAYMENT_FIXED_CONDITION_KINDS: ReadonlySet<string> = new Set([
  'countPermanents',
  'allOf',
  'anyOf',
  'not',
  'enteredThisTurn',
  'yourTurn',
  'notYourTurn',
  'duringStep',
  'duringYourMainPhase',
  'beforeAttackersDeclared',
  'castDuringYourMainPhase',
  'controlledAsYouCast',
  'castFromGraveyard',
  'wasKicked',
  'sourceWasCast',
  'escaped',
  'evoked',
  'impended',
  'giftPromised',
  'chosenOptionIs',
  'opponentIsMonarch',
  'youAreMonarch',
  'opponentCount',
  // Also fixed by a payment's own activations (a tap, a mana, life or energy payment, a life or
  // damage rider: none adds, removes or changes a permanent): whether its controller controls
  // their own commander; a comparison of constants and devotion, which reads the mana costs of
  // the controller's permanents (CR 700.5, "isn't a creature unless your devotion to red and
  // green is 7 or more", Purphoros-style gods). A comparison of any other value is still caught
  // by its operands (`lifeTotal`, `countTappedPermanents`, `energyAvailable` ... are in
  // `PAYMENT_STATE_KINDS`; an unlisted operand kind is not in this set). A permanent leaving can
  // change these: `leavingKeepsProduction` lets through only the conditions that can only stop
  // holding (`conditionOnlyEnds`).
  'controlsYourCommander',
  'compareValues',
  'devotionTo',
  'const',
  // Counters ("as long as it has eight or more charge counters on it", Station) and what an
  // opponent controls (Black Scarab). A mana ability that adds or removes counters is not one of
  // the payments this set is about: every bound checks its costs and riders on its own.
  'hasCounters',
  'sourceHasCounters',
  'anOpponentControls',
  // What is in a graveyard: delirium (Foul Watcher, random deck 1254) and its relatives. Only a
  // permanent that leaves adds a card there, and `readsBoardMembership` knows these by name.
  'cardTypesInYourGraveyard',
  'cardTypesInOpponentsGraveyards',
  'cardTypesInAllGraveyards',
  'manaValuesInYourGraveyard',
  // Threshold (Metamorphic Wurm, random deck 2979).
  'cardsInYourGraveyard',
]);

/**
 * The same for kinds that read several things: a count of the cards in a graveyard is fixed, one of
 * the cards in a hand or in exile is not (exiling Simian Spirit Guide from the hand makes mana).
 */
function countsGraveyardCards(record: Record<string, unknown>): boolean {
  return (
    (record['kind'] === 'countCardsInZone' && record['zone'] === 'graveyard') ||
    (record['kind'] === 'playerStat' && record['stat'] === 'cardsInGraveyard')
  );
}

/**
 * Whether anything in `value` could read state that a fixed-capacity payment changes: a kind in
 * `PAYMENT_STATE_KINDS`, or any condition other than a board count (a life total, a turn fact, a
 * source's own status). `lifeFixed` says the payment changes no player's life.
 */
function readsPaymentState(value: unknown, lifeFixed: boolean, underCondition = false): boolean {
  if (Array.isArray(value))
    return value.some((item) => readsPaymentState(item, lifeFixed, underCondition));
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const fixedLifeRead = lifeFixed && LIFE_STATE_KINDS.has(String(record['kind']));
  if (
    !fixedLifeRead &&
    typeof record['kind'] === 'string' &&
    PAYMENT_STATE_KINDS.has(record['kind'])
  )
    return true;
  if (
    underCondition &&
    !fixedLifeRead &&
    record['kind'] !== undefined &&
    !PAYMENT_FIXED_CONDITION_KINDS.has(String(record['kind'])) &&
    !countsGraveyardCards(record)
  )
    return true;
  return Object.entries(record).some(([key, child]) =>
    readsPaymentState(
      child,
      lifeFixed,
      key === 'condition' ? true : underCondition && key !== 'selector',
    ),
  );
}

/**
 * The premise behind the stateful planner's capacity bound and its copy-free search: activations
 * that only tap permanents, pay mana, gain life or damage their controller change no permanent's
 * characteristics, so every source keeps its mana abilities, gates and symbols until it is tapped.
 *
 * It fails when a static ability or rule static in play reads tapped status or life ("while this
 * artifact is untapped, lands you control lose all abilities": tapping the artifact gives the lands
 * their mana abilities back), so the caller must then search on copies of the game. Conservative:
 * every condition except a board count is treated as one that could change.
 */
type StaticHolder = {
  staticEffects: readonly unknown[];
  ruleStatics: readonly unknown[];
  /** Statics that start working once the card is in a graveyard (Anger): leaving can add them. */
  graveyardStatics?: readonly unknown[];
  backFace?: { staticEffects: readonly unknown[]; ruleStatics: readonly unknown[] };
};

/** Counters that change what a permanent is (CR 122.1a, 122.1b): power and toughness, keywords. */
const COUNTERS_THAT_CHANGE_PERMANENTS =
  /^([+-]\d+\/[+-]\d+|flying|first strike|double strike|deathtouch|decayed|exalted|haste|hexproof|indestructible|lifelink|menace|reach|shadow|trample|vigilance)$/;

function readsCounter(value: unknown, counter: string): boolean {
  if (Array.isArray(value)) return value.some((entry) => readsCounter(entry, counter));
  if (value === null || typeof value !== 'object') return false;
  const { kind, counter: named } = value as { kind?: unknown; counter?: unknown };
  if (typeof kind === 'string' && /counter(?!ed)/i.test(kind)) {
    // "For each charge counter on this" does not read nest counters; "with a counter on it" does.
    if (typeof named !== 'string' || named === counter) return true;
  }
  return Object.values(value).some((entry) => readsCounter(entry, counter));
}

/**
 * Nothing a payment looks at changes when a mana ability puts `counter` on its source ("{T}: Add
 * one mana of any color. Put a nest counter on this", Twitching Doll): the counter changes no
 * characteristic by itself, and no static in play and none of the payer's mana abilities reads it.
 */
export function counterIsInert(
  counter: string,
  definitions: readonly StaticHolder[],
  manaAbilities: readonly ManaAbilitySpec[],
): boolean {
  return (
    !COUNTERS_THAT_CHANGE_PERMANENTS.test(counter) &&
    !readsCounter(manaAbilities, counter) &&
    definitions.every(
      ({ staticEffects, ruleStatics, graveyardStatics, backFace }) =>
        !readsCounter([staticEffects, ruleStatics, graveyardStatics, backFace], counter),
    )
  );
}

/**
 * A gate or count that reads power, toughness or a keyword, so a static that moves only those
 * (`changesOnlyPower`, `grantsOnlyCombatKeyword`) can move it.
 */
export function readsPower(value: Condition | Selector | undefined): boolean {
  return value !== undefined && /power|toughness|hasKeyword/i.test(JSON.stringify(value));
}

/** Definitions are replaced whole, never edited (`ctx.defs.set`), so one answer per object. */
const fixedByDefinition = new WeakMap<object, boolean>();
/** The same answer for a payment that changes no player's life. */
const fixedByDefinitionWithoutLife = new WeakMap<object, boolean>();

/**
 * Layer ops that never reach a mana ability, a gate's selector or a source's symbols: "has ward
 * {4} as long as it's untapped" (Iymrith) may switch with a tap and change nothing a payment reads.
 * Keyword, color, type and power changes are left out on purpose: gates and dynamic symbols read
 * them.
 */
const OPS_OUTSIDE_PAYMENT = [
  'addWard',
  'addToxic',
  'addRoomAbilityTrigger',
  // Only the kinds in `GRANTABLE_RULE_STATICS` are granted, and no payment reads one of those.
  'addRuleStatic',
  'addHexproofFrom',
  'addProtection',
  'addProtectionFromChosenColor',
  'addProtectionFromChosenCreatureType',
  'addProtectionOutsideCommanderIdentity',
  'setCantBeBlocked',
  'setMustAttackEachCombat',
  'addGoad',
  'addTrigger',
];

/** Rule statics a payment reads: mana riders, activation bans, convoke and improvise. */
const RULES_IN_PAYMENT: ReadonlySet<string> = new Set([
  'manaActivationRider',
  'cantActivateAbilities',
  'convoke',
  'improvise',
  'tapCreaturesDiscount',
  'spendAnyTypeToCast',
  'payLifeForBlackMana',
  'onlyCreatureMana',
  'spellsHavePaymentAid',
]);

function staticsKeepCharacteristics(
  staticEffects: readonly unknown[],
  ruleStatics: readonly unknown[],
  lifeFixed: boolean,
): boolean {
  const matters = staticEffects.filter((effect) => {
    const op = (effect as { op?: Record<string, unknown> }).op ?? {};
    return !OPS_OUTSIDE_PAYMENT.some((key) => key in op);
  });
  const rules = ruleStatics.filter((rule) =>
    RULES_IN_PAYMENT.has(String((rule as { kind?: unknown }).kind)),
  );
  return !readsPaymentState(matters, lifeFixed) && !readsPaymentState(rules, lifeFixed);
}

function definitionKeepsCharacteristics(definition: StaticHolder, lifeFixed: boolean): boolean {
  const known = lifeFixed ? fixedByDefinitionWithoutLife : fixedByDefinition;
  let answer = known.get(definition);
  if (answer === undefined) {
    answer =
      staticsKeepCharacteristics(definition.staticEffects, definition.ruleStatics, lifeFixed) &&
      (definition.backFace === undefined ||
        staticsKeepCharacteristics(
          definition.backFace.staticEffects,
          definition.backFace.ruleStatics,
          lifeFixed,
        ));
    known.set(definition, answer);
  }
  return answer;
}

export function characteristicsFixedDuringPayment(
  definitions: readonly StaticHolder[],
  /** The payment changes no player's life (see `paymentLeavesLifeAlone`). */
  lifeFixed = false,
): boolean {
  return definitions.every((definition) => definitionKeepsCharacteristics(definition, lifeFixed));
}

/**
 * Whether a payment of `cost` from `abilities` (every mana ability of the payer's permanents)
 * leaves every life total as it is: no pip can be paid with life, no ability's cost pays life, and
 * no rider gains life or deals damage. Then "as long as you have 5 or less life" (Thraben
 * Doomsayer) stays what it is now. Riders and costs not known to leave life alone fail it.
 */
export function paymentLeavesLifeAlone(
  cost: ParsedManaCost,
  abilities: readonly ManaAbilitySpec[],
): boolean {
  const noLifePips = (mana: ParsedManaCost): boolean => (mana.phyrexian ?? []).length === 0;
  return (
    noLifePips(cost) &&
    abilities.every(
      (ability) =>
        (ability.onActivate ?? []).length === 0 &&
        (ability.costs ?? []).every(
          (part) =>
            part.kind === 'tap' ||
            part.kind === 'exertSelf' ||
            part.kind === 'tapOther' ||
            part.kind === 'payEnergy' ||
            part.kind === 'sacrificeSelf' ||
            part.kind === 'sacrificeOther' ||
            (part.kind === 'mana' && noLifePips(part.cost)),
        ),
    )
  );
}

/**
 * Every definition whose statics are in play. The capacity bound and the copy-free search rest
 * on activations leaving every characteristic as it is; a static that reads tapped status or life
 * breaks that ("while this is untapped, lands you control lose all abilities": tapping it gives the
 * lands their mana abilities back), and then the search copies the game with no bound at all.
 */
export function definitionsInPlay(ctx: GameContext): CardDefinition[] {
  return ctx.state.battlefield.flatMap((permanent) => definitionsOf(ctx, permanent));
}

function definitionsOf(ctx: GameContext, permanent: EnginePermanent): CardDefinition[] {
  if (permanent.faceDown) return [];
  const printed = ctx.defs.get(permanent.oracleId);
  if (printed === undefined) return [];
  return [printed, selectedPermanentDefinition(printed, permanent.face, permanent.unlockedDoors)];
}

/** "As long as your devotion to red and green is less than seven, this isn't a creature." */
function sleepsOnDevotion(effect: CardDefinition['staticEffects'][number]): boolean {
  const { affects, condition, op } = effect;
  return (
    affects.kind === 'self' &&
    op.layer === 4 &&
    Object.keys(op).every((key) => key === 'layer' || key === 'removeCreatureType') &&
    condition?.kind === 'compareValues' &&
    condition.left.kind === 'devotionTo' &&
    condition.cmp === '<=' &&
    condition.right.kind === 'const'
  );
}

/**
 * "Enchanted creature loses all other abilities" (Darksteel Mutation), with no condition and no
 * computed value: it holds as long as the Aura is on the battlefield, whatever else leaves.
 */
function fixedOnHost(effect: CardDefinition['staticEffects'][number]): boolean {
  const { affects, condition, op } = effect;
  const fixed = (value: unknown): boolean =>
    typeof value === 'number' || (value as { kind?: unknown } | undefined)?.kind === 'const';
  return (
    affects.kind === 'attachedToSource' &&
    condition === undefined &&
    (op.layer !== 7 ||
      ('power' in op && fixed(op.power) && 'toughness' in op && fixed(op.toughness)))
  );
}

/** Selectors over what a permanent is, which only a type- or name-changing effect can move. */
const IDENTITY_SELECTOR_KINDS: ReadonlySet<Selector['kind']> = new Set<Selector['kind']>([
  'self',
  'other',
  'type',
  'subtype',
  'supertype',
  'name',
  'isToken',
]);

function identitySelector(selector: Selector): boolean {
  if (selector.kind === 'allOf' || selector.kind === 'anyOf')
    return selector.of.every(identitySelector);
  if (selector.kind === 'not') return identitySelector(selector.of);
  return IDENTITY_SELECTOR_KINDS.has(selector.kind);
}

/** "All Swamps are ... black creatures" (Kormus Bell): the color it sets, with no condition. */
function fixedColorSetting(effect: CardDefinition['staticEffects'][number]): boolean {
  const { affects, condition, op } = effect;
  return op.layer === 5 && condition === undefined && identitySelector(affects);
}

/** An effect in a layer that settles whose a permanent is, or its name, types or text. */
function changesIdentity(effect: CardDefinition['staticEffects'][number]): boolean {
  return effect.op.layer < 5;
}

/** A definition without the statics `kept` refuses, one object per answer so the caches below hold. */
const withoutStatics = new WeakMap<CardDefinition, Map<string, CardDefinition>>();
function keepStatics(
  definition: CardDefinition,
  kept: (effect: CardDefinition['staticEffects'][number]) => boolean,
): CardDefinition {
  const answers = definition.staticEffects.map(kept);
  if (answers.every(Boolean)) return definition;
  let variants = withoutStatics.get(definition);
  if (variants === undefined) withoutStatics.set(definition, (variants = new Map()));
  const key = answers.map(Number).join('');
  let variant = variants.get(key);
  if (variant === undefined) {
    variant = {
      ...definition,
      staticEffects: definition.staticEffects.filter((_, index) => answers[index]),
    };
    variants.set(key, variant);
  }
  return variant;
}

/**
 * `definitionsInPlay`, without the statics no departure in `payerId`'s payment can move. Every
 * permanent that leaves is one the payer controls and sacrifices, so a permanent stays when another
 * player controls it, or when none of the payer's mana abilities can sacrifice it now
 * (`cannotBeSacrificed`). That answer holds through the payment: only an ability or a type that a
 * departure gives back could change it, and the statics kept here are what the caller checks for that.
 *
 * - A Theros God that isn't a creature now (Xenagos, God of Revels). A permanent leaving only lowers
 *   its controller's devotion, so the God stays asleep, and the static reaches nothing but the God
 *   itself. A God that is a creature keeps its static here: a departure can put it to sleep, and
 *   then it can no longer be sacrificed. (League b21-20: it halted beside Phyrexian Altar.)
 * - What an Aura or Equipment that stays does to its host (another player's Darksteel Mutation). It
 *   goes on taking the host's abilities away; if the host is sacrificed, nothing is left to get them
 *   back. One the payer can sacrifice keeps its static: sacrificing it frees the host.
 *   (League b22-8.)
 * - The color a permanent that stays sets by what a permanent is (Kormus Bell: "all Swamps are 1/1
 *   black creatures"). It goes on reaching the same permanents while no departure changes what any
 *   of them is: no permanent that can leave has a static that does, and nobody has one under a
 *   condition. (Random deck 19; the payer's own Bell beside Phyrexian Altar, which only sacrifices
 *   creatures.)
 */
export function definitionsDeparturesCanMove(
  ctx: GameContext,
  payerId: PlayerId,
  isCreature: (permanent: EnginePermanent) => boolean,
  cannotBeSacrificed: (permanent: EnginePermanent) => boolean,
): CardDefinition[] {
  const stays = (permanent: EnginePermanent): boolean =>
    permanent.controllerId !== payerId || cannotBeSacrificed(permanent);
  const identitiesStay = ctx.state.battlefield.every((permanent) =>
    definitionsOf(ctx, permanent).every((definition) =>
      definition.staticEffects.every(
        (effect) =>
          !changesIdentity(effect) || (stays(permanent) && effect.condition === undefined),
      ),
    ),
  );
  return ctx.state.battlefield.flatMap((permanent) =>
    definitionsOf(ctx, permanent).map((definition) =>
      keepStatics(
        definition,
        (effect) =>
          !(sleepsOnDevotion(effect) && !isCreature(permanent)) &&
          !(
            stays(permanent) &&
            (fixedOnHost(effect) || (identitiesStay && fixedColorSetting(effect)))
          ),
      ),
    ),
  );
}

/** Layer-4 keys that replace or strip what a permanent is, so that ending them can give it back. */
const TYPE_STRIPPING_KEYS = [
  'setLandSubtype',
  'setTypes',
  'setSubtypes',
  'setCreatureSubtypes',
  'removeCreatureType',
  'setSupertypes',
  'loseAbilities',
];

/** Ops, in any layer, whose end can restore a mana ability, a color, a keyword or a gate. */
const STRIPPING_OPS = ['setColors', 'denyKeywords', 'removeKeywords', 'loseAllAbilities'];

/**
 * Rule statics that say nothing about mana abilities, activation, sacrifice candidates, life or
 * what a source produces, so that one leaving the battlefield cannot raise what a payment can
 * make. Anything not listed (`cantActivateAbilities`, life and damage replacements, a ruling on
 * which type a source produces) is treated as one that could.
 */
const RULES_IRRELEVANT_TO_PRODUCTION: ReadonlySet<string> = new Set([
  'attackOnlyNearestOpponent',
  'attackRequirement',
  'attackRestriction',
  'attackTax',
  'attackerLimit',
  'cantAttackAlone',
  'cantAttackOrBlockUnless',
  'mayExertAsItAttacks',
  'cantAttackOwner',
  'cantBeCountered',
  'cantBeTargetedBySpells',
  'cantBeSacrificed',
  'opponentsCantCauseSacrifice',
  'cantBeTargetedByOpponentAbilities',
  'graveyardCardsCantBeTargeted',
  'attachedCantBeTargetedByOpponents',
  'cantBlockAlone',
  'crewPower',
  'cantBlockCreatures',
  'cantBlockMatching',
  'canBlockOnly',
  'redirectDamageToYou',
  'cantAttackMatching',
  'doesntUntapMatching',
  'untapLimit',
  'mustBeBlockedByAll',
  'blocksAdditional',
  'cantCastSpells',
  'additionalCountersOnEntry',
  'castAsThoughFlash',
  'castFromZone',
  'convoke',
  'costReduction',
  'delve',
  'grantForetell',
  // Abilities of cards in a hand or graveyard; none of them makes mana.
  'cardsInZoneHave',
  'improvise',
  'kicker',
  'legendRuleDoesntApply',
  // A rider adds mana (or a penalty) when a mana ability fires, so ending one can only take mana
  // away from a source that has it listed among its units now.
  'manaActivationRider',
  'minBlockers',
  'noMaximumHandSize',
  'cascadePutsLand',
  'maximumHandSizeReduced',
  'assignsDamageByToughness',
  'spellsHaveCascade',
  'spellsHaveKeyword',
  'spellsHaveSplitSecond',
  'flipsTwoCoins',
  'playersCantSearch',
  'opponentsSearchTop',
  'additionalVote',
  'rollsExtraDie',
  'rollsExtraPlanarDie',
  'lethalDamageByPower',
  'tapCreaturesDiscount',
  'spendAnyTypeToCast',
  'payLifeForBlackMana',
  'opponentsRevealHands',
  'spellsHaveLifelink',
  'onlyCreatureMana',
  'spellsCostAtLeast',
  'unspentManaBecomesColorless',
  // Convoke or improvise for a matching spell: ending one only takes payment away.
  'spellsHavePaymentAid',
  'gameOutcomeRestriction',
  'damageLifeFloor',
  'loseGameReplacement',
  'opponentNonHandSpellCostIncrease',
  'opponentsAttackWithAll',
  'playFromZone',
  'castOwnExiledWithSource',
  'additionalLandDrops',
  'counterPlacementReplacement',
  // Damage modifiers change only how much damage is dealt. No source's production reads damage,
  // and ending one never raises a life total, so the life checks keep their premise too (Neriv,
  // Heart of the Storm on a Treasure board dropped the bound and halted fuzz-26).
  'damageDoubled',
  'damageDoubledToOpponents',
  // "If a source you control would deal damage to an opponent, it deals double that damage
  // instead" (Fiery Emancipation, Torbran): a replacement of how much damage is dealt, `factor`
  // (at least 2) and `plus` (at least 1) only multiply or add: authoring validation admits no other. The only damage a payment deals is a source's rider to its own
  // controller, and no mana ability, gate, selector or dynamic production reads damage dealt. Ending
  // the replacement can only make that rider hurt less, and life never rises past what it is now
  // under the premise of a payment (`lifeCanRise` is false where a bound uses life), so no
  // pay-life source or life reservation is made easier to meet than the root says.
  'damageReplacement',
  'damageHalvedToYou',
  'preventCombatDamageToSelf',
  'preventDamage',
  // How much life is gained or lost, or whether any is. A payment's bounds use life only where no
  // mana ability can gain it (`lifeCanRise`), so ending one of these never makes a life payment
  // easier than the root says (Boon Reflection beside a Phyrexian Altar halted an unpayable {1}{W},
  // random deck 5247). "Your life total can't change" is not here: ending it lets life be paid.
  'lifeGainReplacement',
  'cantGainLife',
  'opponentLifeGainBecomesLoss',
  'opponentLossMultiplier',
  // Thousand-Year Elixir: it only allows activations, so ending it takes sources away.
  'activateAsThoughHaste',
  // Neither changes a source's production when it ends: a cost the opponents pay to target
  // (Terror of the Peaks, fuzz-26), rules for cards off the battlefield or not yet drawn, how a
  // token's or another permanent's entry is replaced (no fixed-capacity activation makes one), or
  // an untap step.
  'targetLifeTax',
  'alsoTypesOffBattlefield',
  'beginOnBattlefieldFromOpeningHand',
  'createClueFoodAndTreasure',
  'effectDiscardMayGoToLibraryTop',
  'graveyardToExile',
  // Targeting, timing, combat and entry rules of the same sort: none is read by a mana source.
  'opponentDiscardMayGoToLibraryTop',
  'targetingCostIncrease',
  'ignoresHexproof',
  // Which creatures may block (Vorrac Battlehorns: one of these at the table dropped the bound, and
  // an unpayable {6}{U} beside a Lotus Blossom took 23 seconds, random deck 2179), a player's
  // hexproof, combat damage, and land plays and draws, none of which a payment makes.
  'blockRestriction',
  'controllerHexproof',
  'controllerProtectedFromOpponents',
  'allAttackEnchantedController',
  'freeCycling',
  'combatDamageCantBePrevented',
  'cantPlayLands',
  'drawLimit',
  'drawReplacement',
  'opponentsWardDoesntTrigger',
  'loyaltyTwiceEachTurn',
  'equipAtInstantSpeed',
  'unlockCostReduction',
  'uncastCreaturesEnterExiled',
  'attackYourOpponentsAsThoughHaste',
  'mayAssignAsThoughUnblocked',
  'tappedMayBlock',
  'attachesOnlyToPower',
  'lookTopLibrary',
  'revealTopLibrary',
  'otherPermanentsEnterTapped',
  'tokenCountMultiplier',
  'tokenCreationReplacement',
  'mayCreateTokensInstead',
  // Another way to pay for a spell, which no mana source reads.
  'castWithoutPayingManaCost',
  'untapDuringOthersUntapSteps',
  'spellCastLimit',
  'spellCostIncrease',
  // A trigger waits for the stack, so doubling, adding to or suppressing one changes nothing a
  // payment reads (Harmonic Prodigy, Panharmonicon, Torbran-style riders).
  'suppressObjectTriggers',
  'triggerAdditionalForShamanOrOtherWizard',
  'triggerAdditionalTime',
  'triggerAdditionalOnEvent',
  'roomAbilitiesTriggerAdditionalTime',
]);

const present = (op: Record<string, unknown>, key: string): boolean =>
  op[key] !== undefined && op[key] !== false;

/** Could ending this effect make a permanent lose less than it loses now, power aside? */
function endingCanRaise(op: Record<string, unknown>): boolean {
  if (STRIPPING_OPS.some((key) => present(op, key))) return true;
  if (op['layer'] === 4) return TYPE_STRIPPING_KEYS.some((key) => present(op, key));
  return false;
}

/**
 * Could ending this layer-7 effect leave a power or toughness higher than it is now? A pump only
 * adds, but a set value, a characteristic-defining one, or a negative or computed modifier (which
 * may change sign as the payment sacrifices) can end higher.
 */
function endingCanRaisePower(op: Record<string, unknown>): boolean {
  if (op['layer'] !== 7) return false;
  const nonNegative = (value: unknown): boolean => typeof value === 'number' && value >= 0;
  return !(op['sublayer'] === 'd' && nonNegative(op['power']) && nonNegative(op['toughness']));
}

/** Layer-7 keys: a static that only changes power and toughness. */
const PT_ONLY_KEYS: ReadonlySet<string> = new Set(['layer', 'sublayer', 'power', 'toughness']);

function changesOnlyPower(op: Record<string, unknown>): boolean {
  return Object.keys(op).every((key) => PT_ONLY_KEYS.has(key));
}

/** Keywords that only matter in combat. Haste (a source that may tap) and lifelink are not here. */
const COMBAT_KEYWORDS: ReadonlySet<string> = new Set([
  'trample',
  'flying',
  'reach',
  'menace',
  'vigilance',
  'deathtouch',
  'first strike',
  'double strike',
]);

/**
 * A static that only grants a combat keyword ("Delirium — this creature has trample as long as there
 * are four or more card types among cards in your graveyard", Kessig Dire Swine). Whether it starts
 * or ends, it reaches a payment only through a gate or count that reads keywords (`readsPower`).
 * Without this one Swine beside a Treasure dropped the bound, and an unpayable {7}{G}{G} halted the
 * game (random deck 7393).
 */
function grantsOnlyCombatKeyword(op: Record<string, unknown>): boolean {
  return (
    Object.keys(op).every((key) => key === 'layer' || key === 'addKeyword') &&
    COMBAT_KEYWORDS.has(String(op['addKeyword']))
  );
}

/** Whether a definition's statics read which keywords something has, by definition. */
const keywordReaders = new WeakMap<CardDefinition, boolean>();
const KEYWORD_READER = /"kind":"[^"]*keyword/i;

function readsKeywords(definition: CardDefinition): boolean {
  let answer = keywordReaders.get(definition);
  if (answer === undefined) {
    const { staticEffects, ruleStatics, graveyardStatics, backFace } = definition;
    answer = KEYWORD_READER.test(
      JSON.stringify([staticEffects, ruleStatics, graveyardStatics, backFace]),
    );
    keywordReaders.set(definition, answer);
  }
  return answer;
}

/**
 * The definitions without statics that only grant a keyword no payment can notice. "Other tapped
 * creatures you control have indestructible" (Adept Watershaper) switches with every creature
 * tapped for mana, but indestructible and the combat keywords pay for nothing. They matter only
 * where a static in play or one of the payer's mana abilities asks who has a keyword; then every
 * static stays. Without this, seven sources beside a Watershaper searched every order of an
 * unpayable {10} and halted the game (mana deck 8087).
 */
export function withoutIdleKeywordGrants(
  definitions: readonly CardDefinition[],
  manaAbilities: readonly ManaAbilitySpec[],
): readonly CardDefinition[] {
  if (definitions.some(readsKeywords) || KEYWORD_READER.test(JSON.stringify(manaAbilities)))
    return definitions;
  return definitions.map((definition) =>
    keepStatics(definition, ({ op }) => {
      const grant = op as Record<string, unknown>;
      return !(
        grantsOnlyCombatKeyword(grant) ||
        (grant['addKeyword'] === 'indestructible' &&
          Object.keys(grant).every((key) => key === 'layer' || key === 'addKeyword'))
      );
    }),
  );
}

interface LeavingAnswer {
  /** Nothing but a power or toughness effect can give anything back. */
  general: boolean;
  /** No layer-7 effect can end higher. */
  power: boolean;
}

/** Condition kinds a permanent leaving can change: a board or graveyard count, devotion, a commander. */
const BOARD_CONDITION_KINDS: ReadonlySet<string> = new Set([
  'countPermanents',
  'compareValues',
  'isPrime',
  'enteredThisTurn',
  'controlsYourCommander',
  'hasCounters',
  'anOpponentControls',
  'playerStat',
  'cardsInYourGraveyard',
]);

/**
 * Whether a static's condition can only stop holding as permanents leave. "You control a Dragon"
 * (`>=`), "entered this turn", "you control your commander" only turn false; a `<=` or `==` count
 * and a devotion comparison can turn true, which starts the effect: it may take an ability away or
 * give a keyword a gate reads, so its static keeps the sacrifice bounds off. A condition that reads
 * no board fact (the turn, the step, kicker, a choice already made) does not move at all. A
 * negation turns "can only stop holding" into "can only start holding", so it passes only over a
 * condition that does not move.
 */
function conditionOnlyEnds(condition: Condition | undefined): boolean {
  if (condition === undefined) return true;
  switch (condition.kind) {
    case 'allOf':
    case 'anyOf':
      return condition.of.every(conditionOnlyEnds);
    case 'not':
      return conditionNeverMoves(condition.of);
    case 'countPermanents':
    case 'hasCounters':
      return condition.cmp === '>=';
    // A graveyard fills as permanents leave, and one held from an opponent can go back to them.
    case 'compareValues':
    case 'isPrime':
    case 'anOpponentControls':
    case 'playerStat':
    case 'cardsInYourGraveyard':
      return false;
    default:
      return true;
  }
}

/** A condition no permanent leaving changes: it reads no board fact. */
function conditionNeverMoves(condition: Condition): boolean {
  if (condition.kind === 'allOf' || condition.kind === 'anyOf')
    return condition.of.every(conditionNeverMoves);
  if (condition.kind === 'not') return conditionNeverMoves(condition.of);
  return !BOARD_CONDITION_KINDS.has(condition.kind);
}

/**
 * "Your opponents can't activate abilities of artifacts" (Grand Abolisher) never holds back its own
 * controller's sources, and a payment only sacrifices permanents its payer controls. So the payer's
 * own ban restricts nobody the bound counts, and an opponent's ban stays through the payment.
 * "Activated abilities of creatures your opponents control can't be activated" (Linvala, Keeper of
 * Silence) says so in its filter instead (mana deck 8008).
 */
function bansOnlyOpponents(rule: unknown): boolean {
  const { kind, who, filter } = rule as { kind?: unknown; who?: unknown; filter?: Selector };
  return (
    kind === 'cantActivateAbilities' &&
    (who === 'opponents' || (filter !== undefined && onlyOpponentsPermanents(filter)))
  );
}

/** A selector that matches only permanents the source's opponents control. */
function onlyOpponentsPermanents(selector: Selector): boolean {
  if (selector.kind === 'allOf') return selector.of.some(onlyOpponentsPermanents);
  return selector.kind === 'controller' && selector.who === 'opponents';
}

/**
 * A rule that no mana source reads, whatever it counts and whenever it ends. A ban that spares mana
 * abilities ("its activated abilities can't be activated unless they're mana abilities", Faith's
 * Fetters) is one too: without this one Fetters at the table beside a Treasure dropped the bound,
 * and an unpayable {5}{W}{W} from eight sources halted the game (random deck 2972).
 */
function ruleIrrelevantToProduction(rule: unknown): boolean {
  const { kind, exceptManaAbilities } = rule as { kind?: unknown; exceptManaAbilities?: unknown };
  return (
    RULES_IRRELEVANT_TO_PRODUCTION.has(String(kind)) ||
    (kind === 'cantActivateAbilities' && exceptManaAbilities === true)
  );
}

function leavingKeepsProduction(
  staticEffects: readonly unknown[],
  ruleStatics: readonly unknown[],
): LeavingAnswer {
  const opOf = (effect: unknown) => (effect as { op?: Record<string, unknown> }).op ?? {};
  const ops = staticEffects.map(opOf);
  const onlyEnds = (effects: readonly unknown[]): boolean =>
    effects.every((effect) => conditionOnlyEnds((effect as { condition?: Condition }).condition));
  return {
    general:
      ops.every((op) => !endingCanRaise(op)) &&
      // A pump that starts ("+1/+0 as long as there are four or more card types among cards in your
      // graveyard") moves only power and toughness, so it counts below.
      onlyEnds(
        staticEffects.filter(
          (effect) => !changesOnlyPower(opOf(effect)) && !grantsOnlyCombatKeyword(opOf(effect)),
        ),
      ) &&
      ruleStatics.every((rule) => ruleIrrelevantToProduction(rule) || bansOnlyOpponents(rule)),
    power: ops.every((op) => !endingCanRaisePower(op)) && onlyEnds(staticEffects),
  };
}

const leavingByDefinition = new WeakMap<object, LeavingAnswer>();

/**
 * True when no permanent in play can, by leaving the battlefield, give another one back an ability,
 * a color, a type or a mana-affecting rule it holds back now. Sacrificing a permanent to pay for
 * mana changes the board in a way a tap or a life rider does not: every source then keeps only what
 * it makes now or less, so the capacity bound may count each source at its present units. A static
 * that suppresses (Blood Moon, "loses all abilities", a ban on activating abilities) breaks that,
 * and so does any rule static not listed as irrelevant; the caller must then search without the
 * bound. Power and toughness count only when a mana ability is gated (`powerGated`): nothing else
 * reads them. Conservative: it is a bound's premise, never a rule.
 */
export function leavingPermanentsKeepProduction(
  definitions: readonly StaticHolder[],
  powerGated: boolean,
): boolean {
  return definitions.every((definition) => {
    let answer = leavingByDefinition.get(definition);
    if (answer === undefined) {
      const front = leavingKeepsProduction(definition.staticEffects, definition.ruleStatics);
      const back =
        definition.backFace === undefined
          ? { general: true, power: true }
          : leavingKeepsProduction(
              definition.backFace.staticEffects,
              definition.backFace.ruleStatics,
            );
      answer = { general: front.general && back.general, power: front.power && back.power };
      leavingByDefinition.set(definition, answer);
    }
    if ((definition.graveyardStatics?.length ?? 0) > 0) return false;
    return answer.general && (!powerGated || answer.power);
  });
}

/**
 * A self-sacrificing source (a Treasure: "{T}, Sacrifice this artifact: Add one mana of any
 * color") changes the board by more than a tap: it leaves the battlefield, and a card goes to its
 * owner's graveyard. Under `characteristicsFixedDuringPayment` no static reads tapped status,
 * life or any condition but a board count, so a departure can add capacity only through a static
 * that reads a count, a zone or a graveyard ("as long as you control no artifacts, lands lose all
 * abilities", "for each artifact", threshold); a gate that counts up ("activate only if you control
 * three or more artifacts", `gateCannotOpenDuringPayment`) can only close. So the capacity bound
 * may count such a source when no static in play reads any of these. Conservative: one that does
 * keeps the copying search, whichever way it would move.
 */
function readsBoardMembership(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(readsBoardMembership);
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const kind = record['kind'];
  // Devotion (the mana costs of the permanents you control) and whether you control your
  // commander are board membership too: a departure moves them (`PAYMENT_FIXED_CONDITION_KINDS`
  // admits them only because a tap or a mana payment does not).
  // So are what an opponent controls and a player's tally (cards in a graveyard).
  // "Commander creatures you own" (every Background) asks what a permanent is, which no departure
  // changes for the ones that stay. Without this one Background at the table beside a Treasure
  // dropped the bound, and an unpayable {11} from nine sources halted the game (random deck 2784).
  if (kind === 'isCommander') return false;
  if (
    typeof kind === 'string' &&
    /count|zone|graveyard|devotion|commander|opponentControls|playerStat/i.test(kind)
  )
    return true;
  return Object.values(record).some(readsBoardMembership);
}

function membershipStatics(
  staticEffects: readonly unknown[],
  ruleStatics: readonly unknown[],
  gated: boolean,
) {
  const matters = staticEffects.filter((effect) => {
    const op = (effect as { op?: Record<string, unknown> }).op ?? {};
    if (OPS_OUTSIDE_PAYMENT.some((key) => key in op)) return false;
    // Power and toughness reach a payment only through a gate's selector ("activate only if you
    // control a creature with power 4 or greater"); with no gate, a P/T static cannot add capacity.
    // The same goes for a combat keyword.
    return gated || !(changesOnlyPower(op) || grantsOnlyCombatKeyword(op));
  });
  // A rule no source's production reads (an attack tax, a cost increase) cannot add capacity
  // whatever it counts: Nils, Discipline Enforcer's tax counts counters, and kept every Treasure
  // board at the table off the bound (fuzz-131).
  const rules = ruleStatics.filter((rule) => !ruleIrrelevantToProduction(rule));
  return !readsBoardMembership(matters) && !readsBoardMembership(rules);
}

const departureSafeByDefinition = new WeakMap<object, boolean>();

const departureSafeGated = new WeakMap<object, boolean>();

/**
 * `gated`: some mana ability of the payer has an activation condition, so statics that only
 * change power and toughness count too.
 */
export function departuresCannotAddCapacity(
  definitions: readonly StaticHolder[],
  gated: boolean,
): boolean {
  const cache = gated ? departureSafeGated : departureSafeByDefinition;
  return definitions.every((definition) => {
    let answer = cache.get(definition);
    if (answer === undefined) {
      answer =
        (definition.graveyardStatics?.length ?? 0) === 0 &&
        membershipStatics(definition.staticEffects, definition.ruleStatics, gated) &&
        (definition.backFace === undefined ||
          membershipStatics(
            definition.backFace.staticEffects,
            definition.backFace.ruleStatics,
            gated,
          ));
      cache.set(definition, answer);
    }
    return answer;
  });
}
