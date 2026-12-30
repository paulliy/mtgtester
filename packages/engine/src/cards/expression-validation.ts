import type { Effect } from './ability';
import type { Selector } from './selector';
import type { Value } from './value';
import type { Condition } from './condition';
import type { AuthoringIssue } from './authoring-validation';
import { validateIRGraph } from './ir-graph';

// This mapped shape makes every discriminator and every declared field a compiler obligation.
type Shapes<T extends { kind: string }> = {
  [K in T['kind']]: { [F in Exclude<keyof Extract<T, { kind: K }>, 'kind'>]-?: Check };
};
type Check = (value: unknown, path: string, issues: AuthoringIssue[]) => void;
const issue = (path: string, issues: AuthoringIssue[], message: string): void => {
  issues.push({ path, message });
};
const finite: Check = (value, path, issues) => {
  if (typeof value !== 'number' || !Number.isFinite(value))
    issue(path, issues, 'expected finite number');
};
const nonnegativeInteger: Check = (value, path, issues) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    issue(path, issues, 'expected nonnegative integer');
};
const positiveInteger: Check = (value, path, issues) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    issue(path, issues, 'expected positive integer');
};
const text: Check = (value, path, issues) => {
  if (typeof value !== 'string' || value.length === 0)
    issue(path, issues, 'expected nonempty string');
};
const oneOf =
  (...values: string[]): Check =>
  (value, path, issues) => {
    if (!values.includes(value as string)) issue(path, issues, 'expected ' + values.join(' | '));
  };
const flag: Check = (value, path, issues) => {
  if (value !== true) issue(path, issues, 'expected true');
};
const optional =
  (check: Check): Check =>
  (value, path, issues) => {
    if (value !== undefined) check(value, path, issues);
  };
/** `{ plus: N }`: a count adjusted by a fixed whole number, which may be negative. */
const plusField: Check = (value, path, issues) =>
  finite((value as { plus?: unknown } | null)?.plus, `${path}.plus`, issues);
const arrayOf =
  (check: Check): Check =>
  (value, path, issues) => {
    if (!Array.isArray(value)) {
      issue(path, issues, 'expected array');
      return;
    }
    value.forEach((entry, index) => check(entry, path + '[' + index + ']', issues));
  };
const color = oneOf('W', 'U', 'B', 'R', 'G');
const reference: Check = (value, path, issues) => {
  if (
    !(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) &&
    !['source', 'triggerObject', 'attachedToSource', 'eventPlayer'].includes(value as string)
  )
    issue(path, issues, 'invalid expression reference');
};
const mana: Check = (value, path, issues) => {
  if (value === null || typeof value !== 'object') {
    issue(path, issues, 'invalid mana cost');
    return;
  }
  const cost = value as Record<string, unknown>;
  const nonnegative: Check = (part, at, out) => {
    if (typeof part !== 'number' || !Number.isSafeInteger(part) || part < 0)
      issue(at, out, 'mana components must be nonnegative integers');
  };
  nonnegative(cost['generic'], path + '.generic', issues);
  nonnegative(cost['colorless'], path + '.colorless', issues);
  optional(nonnegative)(cost['x'], path + '.x', issues);
  optional(nonnegative)(cost['snow'], path + '.snow', issues);
  optional(color)(cost['xColor'], path + '.xColor', issues);
  const colored = cost['colored'];
  if (colored === null || typeof colored !== 'object')
    issue(path + '.colored', issues, 'expected colored components');
  else
    for (const symbol of ['W', 'U', 'B', 'R', 'G'])
      nonnegative(
        (colored as Record<string, unknown>)[symbol],
        path + '.colored.' + symbol,
        issues,
      );
  optional(arrayOf(color))(cost['phyrexian'], path + '.phyrexian', issues);
  optional(
    arrayOf((pair, at, out) => {
      if (!Array.isArray(pair) || pair.length !== 2)
        issue(at, out, 'hybrid symbol requires two colors');
      else arrayOf(color)(pair, at, out);
    }),
  )(cost['hybrid'], path + '.hybrid', issues);
};
const selector: Check = (value, path, issues) =>
  validateExpression('selector', value, path, issues);
/** A plain number, or a number the game counts. */
const amountOrValue: Check = (value, path, issues) =>
  (typeof value === 'number' ? finite : numberValue)(value, path, issues);
const numberValue: Check = (value, path, issues) =>
  validateExpression('value', value, path, issues);
const condition: Check = (value, path, issues) =>
  validateExpression('condition', value, path, issues);
/** Gain-control duration union (`GainControlIRDuration`). */
const controlDuration: Check = (value, path, issues) => {
  const durations = [
    'permanent',
    'untilEndOfTurn',
    'whileSourceOnBattlefield',
    'whileYouControlSource',
  ];
  if (!durations.includes(value as string))
    issue(path, issues, `expected ${durations.join(' | ')}`);
};

/** A mass effect's group and the limits printed on it (`MassLimits`). */
const massFields = {
  selector,
  maxManaValue: optional(numberValue),
  minManaValue: optional(numberValue),
  maxToughness: optional(numberValue),
  powerAbove: optional(numberValue),
  powerBelow: optional(numberValue),
};

const selectorShapes = {
  self: {},
  other: {},
  attachedToSource: {},
  type: { value: text },
  subtype: { value: text },
  supertype: { value: text },
  name: { value: text },
  color: { value: color },
  chosenColor: {},
  chosenType: {},
  chosenSubtype: {},
  sameNameAsSource: {},
  controller: { who: oneOf('you', 'opponents', 'eventPlayer', 'enchantedPlayer') },
  powerAtLeast: { n: finite },
  powerAtMost: { n: finite },
  powerAtMostSource: { strict: optional(flag) },
  manaValueAtMostSourcePower: {},
  blockedBySource: {},
  manaValueIsX: { plus: optional(finite) },
  manaValueAtMostX: { plus: optional(finite) },
  powerAtMostX: {},
  toughnessAtMostX: {},
  manaValueParity: { parity: oneOf('odd', 'even') },
  isModified: {},
  powerEqualsToughness: {},
  hasTapAbility: {},
  hasManaAbility: {},
  hasNoAbilities: {},
  sharesNameWithAnother: {},
  hasAdventure: {},
  toughnessAtLeast: { n: finite },
  toughnessAtMost: { n: finite },
  powerPlusToughnessAtMost: { n: finite },
  basePowerToughness: { power: finite, toughness: finite },
  powerGreaterThanBase: {},
  manaValueAtMost: { n: finite },
  manaValueAtLeast: { n: finite },
  manaCostIs: { manaCosts: arrayOf(text) },
  hasAnyCounter: {},
  hasCounter: { counter: text },
  hasKeyword: { keyword: text },
  isToken: {},
  tapped: {},
  enteredThisTurn: {},
  putIntoGraveyardThisTurn: { from: oneOf('battlefield', 'anywhere') },
  isCommander: {},
  owner: { who: oneOf('you') },
  isMonocolored: {},
  isMulticolored: {},
  isColorless: {},
  isEnchanted: {},
  isEquipped: {},
  inCombat: {},
  combatRole: { role: oneOf('attacking', 'blocking', 'blocked', 'unblocked') },
  attackingEventPlayer: {},
  attackingChosenPlayer: {},
  attackedThisTurn: {},
  youPutPlusCounterThisTurn: {},
  dealtDamageThisTurn: {},
  dealtDamageToYouThisTurn: {},
  controlledSinceTurnStart: {},
  attackingOpponent: {},
  attackingYouOrYourPlaneswalker: {},
  attackingYou: {},
  enchantedByAuraYouControl: {},
  enchantedByAnotherAura: {},
  attachedToPermanentYouControl: {},
  allOf: { of: arrayOf(selector) },
  anyOf: { of: arrayOf(selector) },
  not: { of: selector },
} satisfies Shapes<Selector>;

const valueShapes = {
  const: { n: finite },
  cardTypesInAllGraveyards: {},
  cardTypesInYourGraveyard: {},
  manaValuesInYourGraveyard: {},
  cardTypesInOpponentsGraveyards: {},
  greatestNoncreatureManaValueYouControlOrInGraveyard: {},
  plus: { of: numberValue, n: finite },
  minus: { of: numberValue, n: finite },
  negate: { of: numberValue },
  times: { of: numberValue, n: finite },
  sum: { of: numberValue, addend: numberValue, how: optional(oneOf('greater', 'difference')) },
  cardsDiscardedThisTurn: {},
  half: { of: numberValue, round: oneOf('up', 'down'), by: optional(finite) },
  countPermanents: { selector: selector, scope: oneOf('you', 'opponents', 'all') },
  countTappedPermanents: { selector: selector, scope: oneOf('you', 'opponents', 'all') },
  countPermanentsControlledByTarget: { target: reference, selector: selector },
  aurasYouControlAttachedToCreatures: {},
  aurasAttachedToSource: {
    subtype: optional(oneOf('Equipment', 'AuraOrEquipment')),
    host: optional(oneOf('attachedTo')),
  },
  countCardsInZone: {
    zone: oneOf('graveyard', 'hand', 'library', 'exileAndGraveyard'),
    selector: selector,
    owner: oneOf('you', 'opponents', 'all', 'eventPlayer'),
  },
  colorsAmongPermanents: {},
  colorsAmongPermanentsAndSpellsCastThisTurn: {},
  basicLandTypesAmongLandsYouControl: {},
  devotionTo: { color: color, and: optional(color) },
  countOpponents: {},
  greatestToughnessAmong: { selector: selector, scope: oneOf('you', 'opponents', 'all') },
  greatestPowerInYourGraveyard: { selector: selector },
  lifeBelowStarting: {},
  greatestPowerAmong: { selector: selector, scope: oneOf('you', 'opponents', 'all') },
  differentAmong: {
    by: oneOf('power', 'name', 'manaValue', 'creatureType'),
    selector: selector,
    scope: oneOf('you', 'opponents', 'all'),
  },
  countersAmong: {
    counter: optional(text),
    selector: selector,
    scope: oneOf('you', 'opponents', 'all'),
    players: optional(flag),
  },
  poisonCountersOfOpponents: {},
  poisonCountersOfEventPlayer: {},
  opponentsWithCardsInHand: { n: optional(finite) },
  greatestManaValueAmong: { selector: selector, scope: oneOf('you', 'opponents', 'all') },
  totalPowerOfAttackers: {},
  totalPowerAmong: { selector: selector, scope: oneOf('you', 'opponents', 'all') },
  xValue: {},
  minusX: { n: finite },
  creaturesThatConvoked: {},
  mostOnePlayerControls: { selector: selector },
  optionalCostCount: { mechanic: oneOf('kicker', 'squad', 'offspring') },
  damageDealt: {},
  triggerCount: {},
  aurasYouControlledAttachedToTriggerObject: {},
  spellManaValue: {},
  spellColorCount: {},
  manaSpent: {},
  treasureManaSpent: {},
  snowManaSpent: {},
  colorsOfManaSpent: {},
  energyPaid: {},
  dieRolled: {},
  damageDealtThisWay: {},
  excessDamageDealtThisWay: {},
  destroyedThisWay: {
    died: optional(flag),
    controlledByYou: optional(flag),
    nontoken: optional(flag),
    creature: optional(flag),
  },
  exiledThisWay: { creature: optional(flag) },
  discardedThisWay: {
    measure: oneOf('cardTypes', 'greatestManaValue', 'ofType'),
    type: optional(text),
  },
  powerOfTwo: { of: numberValue },
  turnHistoryCount: {
    event: oneOf('died', 'entered', 'created'),
    selector: selector,
    who: oneOf('yourControl', 'yourGraveyard'),
  },
  energyAvailable: {},
  stationPower: {},
  sacrificedPower: {},
  sacrificedToughness: {},
  sacrificedManaValue: {},
  sacrificedLegendary: {},
  sacrificedCardTypes: {},
  countersOnSelf: { counter: text },
  allCountersOnSelf: {},
  countersOnTarget: { target: reference, counter: text },
  manaValueOfTarget: { target: reference },
  commanderCastCount: { player: optional(oneOf('you')) },
  commanderIdentityColorCount: {},
  greatestCommanderManaValue: { anyZone: optional(flag) },
  lifeTotal: { scope: optional(oneOf('you', 'eventPlayer')) },
  countOpponentsWithFewerCreatures: {},
  creaturesDiedThisTurn: {},
  powerOfSource: {},
  timesAttackedThisTurn: {},
  othersSharingCreatureType: { scope: oneOf('you', 'all') },
  colorsOfAffected: {},
  manaValueOfAffected: {},
  ifCondition: { condition: condition, of: numberValue },
  cardsDrawnThisTurn: {},
  toughnessOfSource: {},
  powerOfTarget: { target: reference },
  toughnessOfTarget: { target: reference },
  opponentsLostLifeThisTurn: {},
  mostLifeLostThisTurn: { who: oneOf('you', 'opponents', 'players') },
  lifeGainedThisTurn: {},
  youLostLifeThisTurn: {},
  powerOfTriggerObject: {},
  toughnessOfTriggerObject: {},
  manaValueOfTriggerObject: {},
  cardsInTargetHand: { target: reference },
  cardsInTargetGraveyard: { target: reference, filter: optional(selector) },
  attackersSharingTypeWithTriggerObject: {},
  totalLifeLostThisTurn: { who: optional(oneOf('opponents')) },
  cardsDrawnThisTurnByTarget: { target: reference },
  opponentsThisTurn: { event: oneOf('cardsDrawn', 'landsEntered'), atLeast: finite },
  opponentsWithLife: { than: oneOf('more', 'less') },
  eventPlayerCounters: { counter: text },
  opponentsControllingMore: {
    selector: selector,
    orAsMany: optional(flag),
    atLeast: optional(nonnegativeInteger),
  },
  colorsOfTarget: { target: reference },
  cursesOnEventPlayer: {},
  revealedManaValue: {},
  tappedCreaturesControlledByTarget: { target: reference },
  attackingCreatures: {},
  spellsCastThisTurn: { player: optional(oneOf('eventPlayer')), filter: optional(selector) },
  partySize: {},
  manaValueOfOtherSpellsCastThisTurn: {},
  countersOnTriggerObject: { counter: text },
} satisfies Shapes<Value>;

const conditionShapes = {
  countPermanents: {
    selector: selector,
    scope: oneOf('you', 'opponents', 'all'),
    cmp: oneOf('>=', '<='),
    n: finite,
    exceptTriggerObject: optional(flag),
  },
  opponentControlsMore: { selector: selector, by: optional(positiveInteger) },
  controlsLandsWithSameName: { n: finite },
  controlsGreatest: { selector: selector, stat: oneOf('power', 'toughness', 'manaValue') },
  opponentCount: { cmp: oneOf('>=', '<='), n: finite },
  anyPlayerLifeAtMost: { n: finite },
  anOpponentControls: { selector: selector, cmp: oneOf('>=', '<=', '=='), n: finite },
  playerStat: {
    who: oneOf('you', 'anOpponent', 'eventPlayer'),
    stat: oneOf(
      'cardsInGraveyard',
      'poisonCounters',
      'cardsDrawnThisTurn',
      'spellsCastThisTurn',
      'landsPlayedThisTurn',
      'cardsInHand',
    ),
    cmp: oneOf('>=', '<=', '=='),
    n: finite,
  },
  anyPlayerLifeAtMostHalfStarting: {},
  mayPayLife: { n: finite },
  mayPayMana: { cost: mana },
  mayRevealCardFromHand: {
    subtypes: arrayOf(text),
    behold: optional((value, path, issues) => {
      if (value !== true) issues.push({ path, message: 'expected true' });
    }),
  },
  excessDamageDealtTo: { scope: oneOf('opponents') },
  opponentDealtDamageThisTurn: { minDamage: finite },
  sourceYouControlledDealtDamageThisTurn: { minDamage: finite },
  opponentDiscardedThisTurn: {},
  opponentCombatDamagedByLegendaryThisTurn: {},
  extraTurn: {},
  totalCreaturePower: {
    scope: oneOf('you', 'opponents', 'all'),
    cmp: oneOf('>=', '<='),
    n: finite,
    stat: optional(oneOf('toughness')),
  },
  isUntapped: {},
  libraryTopMatches: { selector: selector },
  yourEarlyTurn: { n: finite },
  wasKicked: {},
  sourceWasCast: { fromZone: optional(oneOf('hand')) },
  announcedXAtLeast: { n: finite },
  escaped: {},
  evoked: {},
  impended: {},
  sourceAttachedToCreature: {},
  hostInCombatWith: { selector: selector },
  evolves: {},
  castDuringYourMainPhase: {},
  castFromGraveyard: {},
  castFromElsewhereThanHand: {},
  controlledSinceLastUpkeep: {},
  hasCounters: { selector: selector, counter: text, cmp: oneOf('>=', '<='), n: finite },
  enteredThisTurn: {},
  createdTokenThisTurn: {},
  putCounterOnCreatureThisTurn: {},
  triggerObjectWasNotCast: {},
  triggerObjectNameIsNew: {},
  triggerObjectWasCast: { fromZone: optional(oneOf('hand')) },
  exiledWithSourceAtLeast: { n: finite, cardType: text },
  cardTypesExiledWithSourceAtLeast: { n: finite },
  hadToAttackThisCombat: {},
  triggerObjectHadToAttackThisCombat: {},
  triggerObjectMatches: { selector: selector },
  costObjectMatches: { selector: selector },
  sourceMatches: { selector: selector },
  targetWas: { target: reference, selector: selector },
  targetIsPlayer: { target: reference },
  compareValues: {
    left: (value, path, issues) => numericExpression(value, path, issues),
    cmp: oneOf('>=', '<=', '=='),
    right: (value, path, issues) => numericExpression(value, path, issues),
  },
  chosenOptionIs: { value: text },
  controlsYourCommander: {},
  controlsACommander: {},
  opponentIsMonarch: {},
  youAreMonarch: {},
  youAttackedWithThisTurn: { n: finite },
  notYourTurn: {},
  duringStep: {
    step: oneOf(
      'untap',
      'upkeep',
      'draw',
      'beginCombat',
      'declareAttackers',
      'declareBlockers',
      'firstStrikeCombatDamage',
      'combatDamage',
      'endCombat',
      'end',
      'cleanup',
    ),
  },
  beforeAttackersDeclared: {},
  duringYourMainPhase: {},
  yourTurn: {},
  eventPlayersTurn: {},
  firstCombatPhaseThisTurn: {},
  opponentLostLifeLastTurn: {},
  triggerObjectEnteredThisTurn: {},
  attackingPlayerHasMoreLife: {},
  attackingPlayerHasMoreLifeThanYou: {},
  attackedPlayerHasMostLifeAmongOpponents: {},
  defendingOpponentHasMoreLifeThanAnother: {},
  triggerObjectAttackingOpponent: {},
  attackGroupAttackingYou: {
    planeswalkers: (value, path, issues) => {
      if (typeof value !== 'boolean') issues.push({ path, message: 'expected a boolean' });
    },
    cmp: oneOf('>=', '<=', '=='),
    n: finite,
  },
  attackWasNotAtYou: {},
  attackedPlayerHasMoreLifeThanAnotherOpponent: {},
  eventObjectDefendingPlayerIsYou: {},
  allOf: { of: arrayOf(condition) },
  anyOf: { of: arrayOf(condition) },
  eventPlayerDrawCount: { cmp: oneOf('>=', '<=', '=='), n: finite },
  notFirstDrawInOwnDrawStep: {},
  cardsInYourGraveyard: { cmp: oneOf('>=', '<=', '=='), n: finite },
  sourceHasCounters: { counter: text, cmp: oneOf('>=', '<=', '=='), n: finite },
  giftPromised: {},
  sourceClassLevel: { cmp: oneOf('>=', '<=', '=='), n: finite },
  eventPlayerHandSize: { cmp: oneOf('>=', '<=', '=='), n: finite },
  castSpellThisTurn: {
    category: oneOf('any', 'noncreature', 'instantOrSorcery'),
    cmp: oneOf('>=', '<='),
    n: finite,
  },
  modifiedCreatureDiedUnderYourControlThisTurn: {},
  youAttackedThisTurn: {},
  turnHistoryCount: {
    event: oneOf('entered', 'died'),
    anyPlayer: optional(flag),
    selector: selector,
    cmp: oneOf('>=', '<=', '=='),
    n: finite,
  },
  turnHistoryHappened: {
    event: oneOf(
      'permanentLeftBattlefield',
      'descended',
      'cardLeftGraveyard',
      'foodSacrificed',
      'enchantmentToGraveyard',
      'creatureCardToGraveyard',
      'assassinOrCommanderDamagedPlayer',
      'permanentToHand',
      'committedCrime',
    ),
  },
  sourceInGraveyard: {},
  cardsLeftYourGraveyardThisTurn: { n: positiveInteger },
  not: { of: condition },
} satisfies Shapes<Condition>;

/** Validate in a declared expression position, so unknown kinds cannot evade classification. */
export function validateExpression(
  domain: 'selector' | 'value' | 'condition',
  value: unknown,
  path: string,
  issues: AuthoringIssue[],
): void {
  if (!validateIRGraph(value, path, issues)) return;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    issue(path, issues, 'expected ' + domain + ' expression');
    return;
  }
  const record = value as Record<string, unknown>;
  const shapes: Record<string, Record<string, Check>> = domain === 'selector'
    ? selectorShapes
    : domain === 'value'
      ? valueShapes
      : conditionShapes;
  const kind = record['kind'];
  if (typeof kind !== 'string' || !Object.hasOwn(shapes, kind)) {
    issue(path, issues, 'unknown ' + domain + ' expression kind');
    return;
  }
  for (const [field, check] of Object.entries(shapes[kind]!))
    check(record[field], path + '.' + field, issues);
}

export { mana as validateParsedManaCost };

const numericExpression: Check = (value, path, issues) => {
  if (typeof value === 'number') finite(value, path, issues);
  else numberValue(value, path, issues);
};
const selectorOr =
  (...allowed: string[]): Check =>
  (value, path, issues) => {
    if (typeof value === 'string') oneOf(...allowed)(value, path, issues);
    else selector(value, path, issues);
  };

// All effect operations participate, including operations with no expression operands.
type ExpressionFields<T> = {
  [F in keyof T as Extract<T[F], Selector | Value | Condition> extends never ? never : F]-?: Check;
};
const effectExpressions = {
  putCounterOnChosenPerColor: { selector },
  becomeCopyOfBoundCard: {},
  searchLibraryAnyNumber: {
    filter: selector,
    max: optional(numberValue),
  },
  noMaximumHandSizeForRestOfGame: {},
  winGame: {},
  rollDie: { sides: positiveInteger },
  rollDice: { count: numberValue },
  lookAtTopCastOneFree: { count: numberValue },
  exileTopTokenPerChosenColor: { count: numberValue },
  removeUpToCountersPumpSource: { count: numberValue },
  amass: { count: numberValue },
  earthbend: { count: numberValue },
  returnEarthbentLand: {},
  airbend: {},
  exchangeControl: {},
  cumulativeUpkeep: {
    pay: oneOf('addRed', 'sacrificeCreature', 'opponentGainsLife', 'counterOnOpposingCreature'),
  },
  payLifeOrTopDrawnCards: { count: numberValue, life: numberValue },
  returnCardFromGraveyardToHand: { filter: selector },
  regenerateEach: { selector: selector },
  pumpUntilEot: { power: numericExpression, toughness: numericExpression },
  grantKeywordUntilEot: {},
  addSubtypesUntilEot: { subtypes: arrayOf(text) },
  cantBeBlockedUntilEot: {},
  combatRuleUntilEot: {
    selector: optional(selector),
  },
  creaturesCantBeBlockedThisTurn: { who: optional(oneOf('you')) },
  damageCantBePreventedThisTurn: {},
  playersCantGainLifeThisTurn: {},
  legendRuleOffThisTurn: {},
  chooseOne: {},
  fight: {},
  fightUpToOne: {},
  pumpEachUntilEot: { selector: selector, power: numericExpression, toughness: numericExpression },
  doublePowerAndToughnessEachUntilEot: { selector: selector },
  grantKeywordEachUntilEot: { selector: selector },
  grantAbilityEachUntilEot: { selector: selector },
  denyKeywordsEachUntilEot: { selector: selector },
  loseKeywordsEachUntilEot: { selector: optional(selector) },
  rewriteUntilEot: { selector: optional(selector) },
  grantKeywordToAttackGroupUntilEot: {},
  putCountersOnCreatureOfChoice: { count: amountOrValue, filter: optional(selector) },
  returnBlockedCreatureAtEndOfCombat: {},
  damageEachOtherOpponent: { amount: numberValue },
  grantProtectionUntilEot: {},
  grantProtectionEachUntilEot: { selector: selector },
  grantChosenColorProtectionUntilEot: {},
  returnSpellToOwnerHand: {},
  exileSpellAndPlot: {},
  prohibitSpellsThisTurn: { who: optional(oneOf('opponents')) },
  phaseOutAndProtectControllerUntilNextTurn: {},
  controllerProtectionFromEverythingUntilNextTurn: {},
  phaseOutEachChosen: {},
  controllerHexproofUntilEot: {},
  changeSingleTarget: {},
  changeTargetToSource: {},
  chooseNewTargets: {},
  exileGraveyardEventCard: {},
  graveyardEventCardsToBattlefield: {},
  handToLibraryBottomThenDraw: {},
  sacrificeTargetPlayerCreature: { filter: optional(selector) },
  eachPlayerKeepsCreatureWithVow: {},
  separatePermanentsIntoPilesThenSacrifice: {},
  separateIntoPilesLimitAttackers: {},
  dealDamage: { amount: numberValue },
  dealDamageUnlessSacrifice: { amount: numberValue },
  destroy: {},
  regenerate: {},
  destroyAndCreateTokenForController: { count: numberValue },
  exileAndGainLifeTargetController: {},
  damageEachCreatureController: { amount: numberValue },
  sacrificeAndDrawForPower: {},
  sacrificeGreatestEachOpponent: { damageIfGraveyardSpellsAtLeast: optional(nonnegativeInteger) },
  transferCountersFromTriggerObject: {},
  transferCountersFromTriggerObjectToChosenCreatures: {},
  mayForgoTriggerObjectCombatDamageForRandomDiscard: {},
  gainClassLevel: { level: positiveInteger },
  drawForOpponentsWithSmallHands: { maximum: nonnegativeInteger },
  sacrificeNonlandOrDiscardOrLoseLife: { amount: numberValue },
  transferCountersFromSource: { counter: optional(text) },
  moveCounters: { counter: text, count: finite },
  moveCounterOfAnyKind: {},
  sacrificeAndReturnTogether: {},
  exileUntilThenCastFree: { until: selector },
  grantCastFromGraveyardThisTurn: {},
  chosenPlayersLoseLifeAndSacrifice: { life: numberValue, filter: selector },
  moveAllCounters: {},
  replaceNextDraw: {},
  putSourceFromHandOntoBattlefield: {},
  bolster: { count: finite },
  distributeCountersFromSource: { selector: selector },
  distributeCounters: { total: numberValue, selector: selector },
  mayPayLifeForTriggerPowerAndCounter: {},
  vindictiveLichModes: {},
  returnExiledAttachedCard: {},
  sacrificeOneCreatureEachPlayer: {},
  sacrificeOtherForMana: {},
  livingDeath: {},
  exileGraveyardCreateTokens: {},
  millAndCreateTokensForCreatures: {},
  returnArtifactCreaturesUpToManaValue: {},
  halfLifeDrainTargetOpponent: {},
  loseHalfLifeTarget: {},
  exchangeLifeTotals: {},
  exchangeLifeWithToughness: { stat: optional(oneOf('power')) },
  exchangeChosenLifeTotals: {},
  doubleLifeTotal: {},
  setLifeTotal: {
    amount: (value, path, issues) => {
      if (typeof value === 'string') oneOf('startingLife', 'lowestLife')(value, path, issues);
      else numberValue(value, path, issues);
    },
  },
  revealUntil: { filter: selector, count: numberValue, damageDoubledIfHit: optional(selector) },
  tombBladeHit: {},
  emptyLibraryCreatureOrLose: {},
  exileResolvingSpell: {},
  millTargetPlayer: { count: numericExpression },
  millHalfLibraryTargetPlayer: {},
  millAndChooseArtifact: {},
  millThenReturnMilledCard: { count: numericExpression, filter: selector },
  millThen: { count: numberValue },
  exileTopThenUse: { count: numberValue, filter: selector, maxManaValue: optional(numberValue) },
  searchOpponentLibraryToBattlefield: { filter: selector },
  drawHalfLibrary: {},
  exileDiedTriggerObjectThen: {},
  dealDamageNonbasicLands: {},
  sacrificeOneEachOpponent: { filter: selectorOr('creature', 'nonland') },
  sacrificeEachPlayer: { count: numericExpression, filter: selectorOr('creature', 'any') },
  shuffleHandIntoLibraryThenDraw: { scope: oneOf('you', 'all') },
  eachPlayerReanimatesOne: { filter: selector },
  eachPlayerLosesFraction: {
    divisor: positiveInteger,
    parts: arrayOf(selectorOr('life', 'hand')),
  },
  eachPlayerDiscardsHandForTokens: {},
  graveyardCardsUnderYourControl: {
    filter: selector,
  },
  returnDestroyedCard: { filter: selector },
  forageThen: {},
  chosenOpponentReturnsCard: {},
  forEachChosen: {},
  removeCounterOfAnyKind: {},
  commandersToCommandZone: {},
  chosenPlayersDiscardHandsThenDraw: { count: numberValue },
  eventPlayerSacrificesPermanents: { count: numericExpression },
  keepChosenSacrificeRest: { pool: selector },
  playersSearchLibrary: { filter: selector, count: optional(numericExpression) },
  attackingOpponentUntapsNonland: {},
  reanimateEnchantedCardAndAttach: {},
  sacrificeRememberedPermanent: {},
  putCounterByPermanentType: { count: numericExpression },
  drawRevealTopLoseManaValue: {},
  mutualRevealTopLoseManaValue: {},
  discover: { count: numberValue },
  revealUntilAura: {},
  exileEachUntilNonlandCast: { opponentsOnly: optional(flag) },
  revealCreatureOrBottom: {},
  explore: { times: optional(numberValue) },
  incubate: { count: numberValue },
  exileLibraryTop: {},
  partitionLibrary: {},
  recruit: {},
  trickery: {},
  exileAndCastNextUpkeep: {},
  castRememberedExile: {},
  capstoneParadigm: {},
  castParadigmCopy: {},

  goadEachOpponent: {},
  goadEach: { selector: selector },
  createTreasureForDeaths: {},
  preventCombatDamageAll: {},
  createDamageShield: {
    recipients: optional(selector),
    sourceFilter: optional(selector),
    next: optional(numberValue),
  },
  copyTargetSpell: { newTargets: optional(flag), exceptNonLegendary: optional(flag) },
  replicateCopies: {
    optional: optional(flag),
    oncePerTurn: optional(flag),
    keepTargets: optional(flag),
    exceptNonLegendary: optional(flag),
    opponentCopiesToo: optional(flag),
  },
  copyCastSpell: {
    times: optional(numberValue),
  },
  nextCastThisTurn: { filter: selector },
  copyActivatedAbility: { mayPayLifeAgain: optional(flag) },
  copyStackAbility: { lifeCost: optional(nonnegativeInteger) },
  createTokenCopyOfEventGroupMember: { count: numberValue },
  createTokenCopyOfCostObject: {
    count: numberValue,
  },
  mayReturnEventGroupMemberToHand: {},
  copyTargetAbility: { count: positiveInteger, newTargets: optional(flag) },
  copyEachTargetedSpell: { newTargets: optional(flag) },
  angelGrace: {},
  castAsThoughFlashThisTurn: {},
  drawForEachOpponent: {},
  drawTargetAndController: {},
  inkshield: {},
  gisela: {},
  humbleDefector: {},
  shadrixModes: {},
  masterOfCeremonies: {},
  drawTargetAndControllerN: {},
  schemingSymmetry: {},
  kambal: {},
  destroyAndCreateTokensEqualToManaValue: {},
  exile: {},
  exileCard: {},
  exileWithTimeCounters: { count: finite },
  counter: {
    ontoBattlefieldIf: optional(selector),
  },
  counterAndCreateTokenForController: { count: numberValue },
  sacrifice: {},
  sacrificeOneThen: { selector: selector },
  pumpSharingCreatureTypeUntilEot: { power: finite, toughness: finite },
  discardOneThen: { count: optional(positiveInteger) },
  chooseCreatureTypeThen: {},
  doThen: {
    selector: optional(selector),
  },
  mayPayXThen: { max: optional(numberValue) },
  lockXThen: { x: numberValue },
  givePlayerCounters: { count: numberValue },
  radiation: {},
  repeatProcess: {
    loop: oneOf(
      'revealToHandLosingLife',
      'exilePuttingPermanents',
      'exileNonlandToHand',
      'landThenDraw',
    ),
  },
  sacrificeEachUnlessLifePaid: { amount: numberValue },
  flipUntilBothHeads: {},
  mayCopyThisSpell: {},
  playerMayLet: { description: text },
  sacrificeLeastPower: {},
  tapAnyNumberThen: { selector: selector },
  attachAnyNumberTo: { selector: selector },
  flipCoinsThen: { count: positiveInteger },
  destroyEachOnTails: { selector: selector },
  opponentsOfDrawAndGain: { life: numberValue },
  chosenPowerThen: {},
  opponentsExileUntilTotal: { total: numberValue },
  exileAllButChosenColors: {},
  returnFromGraveyard: { filter: selector, count: optional(numberValue) },
  keepCardsOnLibrary: { count: positiveInteger },
  joinForces: {},
  revealCreatureForLife: {},
  exileHandThenDraw: {},
  drawUpToOpponentsHand: {},
  commanderManaValueThen: {},
  chosenPairByDifference: {},
  tokensFightEach: {},
  castDiscardedFree: {},
  pilesFromTop: { count: numberValue },
  opponentSplitsSearch: { filter: selector },
  clash: {},
  parley: {},
  discardAnyNumberThenDraw: {},
  doubleUnspentMana: {},
  swapHandCardsWithLibraryTop: {},
  revealAnyNumberFromHandThen: { filter: selector },
  sacrificeAnyNumberThen: { selector: selector },
  eachPlayerMayDiscardHandThenDraw: {
    count: positiveInteger,
    damageToOpponents: optional(positiveInteger),
  },
  splitTopCards: {},
  skipNextUntapEach: { selector: selector },
  mayMill: { count: positiveInteger },
  opponentsMay: { description: text },
  playersMayAvoid: {
    loses: optional(numberValue),
  },
  anyPlayerMayTakeDamage: { amount: finite, controllerOfTarget: optional(finite) },
  revealTopsMillOrDraw: {},
  mostLifePlayerCantBlockTarget: {},
  playerToRightGainsControl: {},
  keepTotalPowerSacrificeRest: { max: finite },
  discardDownTo: { keep: numberValue },
  noMaximumHandSizeUntilYourNextTurn: {},
  reflexiveTrigger: {},
  sacrificeSourceThenReflexive: {},
  maySacrificeThenReflexive: { selector: selector },
  exileDepartedSourceThen: {},
  exileSelfFromGraveyardThen: {},
  mayPayManaThenReflexive: {},
  mayPayEnergyThenReflexive: { min: finite, exact: optional(flag) },
  putCountersOnSourceThenReflexive: { counter: text, count: finite },
  gainControlTarget: {},
  swapCreatureControlUntilEot: {},
  putCounters: { count: numericExpression, onlyIf: optional(selector) },
  putCountersEach: { selector: selector, count: numericExpression },
  putCountersOnCreaturesTargetPlayerControls: { count: numericExpression },
  doubleCountersTarget: {},
  eachCreatureDamagesItself: {},
  doublePlayerCountersTarget: {},
  doubleCountersEach: { selector: selector },
  giveTargetPoisonCounters: { count: numericExpression },
  removeCounters: { count: numericExpression },
  removeCountersEach: {
    selector: selector,
    count: (value, path, issues) => {
      if (value !== 'all') numericExpression(value, path, issues);
    },
  },
  removeAllCounters: {},
  removeAllCountersEach: { selector: selector },
  crewVehicle: {},
  becomeArtifactCreature: {},
  exileEach: massFields,
  exileEachOpponentGraveyard: {},
  exileAllGraveyards: {},
  resolvingSpellToLibraryBottom: {},
  resolvingSpellExile: {},
  resolvingSpellToHand: {},
  shuffleSourceFromGraveyardIntoLibrary: {},
  resolvingSpellShuffleIntoLibrary: {},
  exileTargetPlayerGraveyard: { filter: optional(selector) },
  returnToHandEach: massFields,
  graveyardToBattlefieldEach: {
    filter: selector,
    minManaValue: optional(numberValue),
    maxManaValue: optional(numberValue),
  },
  returnOneFromYourGraveyardToBattlefield: { filter: selector },
  graveyardToHandEach: { filter: selector },
  unearth: {},
  ninjutsu: {},
  suspendRemoveTimeCounter: {},
  removeCreatedObjects: {},
  returnExiledThisWayAtNextEndStep: {},
  returnExiledCards: {},
  suspendPlay: {},
  madnessCast: {},
  fabricate: { count: finite },
  endure: { count: numberValue },
  vanishingRemoveTimeCounter: {},
  miracleCast: {},
  ripple: { cards: nonnegativeInteger },
  grantUnearthToArtifactCreaturesInGraveyard: {},
  exileSource: {},
  draw: { count: numberValue },
  additionalLandPlaysThisTurn: { count: numberValue },
  discard: { count: numericExpression },
  discardUnlessDiscard: { filter: selector },
  putFromHandOnLibraryTop: { count: numberValue },
  discardAtRandom: { count: numberValue },
  discardTarget: { count: numberValue },
  discardOrLoseLife: { amount: numberValue },
  millEachPlayer: { count: numberValue },
  councilVote: {},
  tallyVote: {},
  villainousChoice: {},
  maySacrificeElse: { selector: selector },
  repeatX: {},
  takeExtraTurn: {},
  skipNext: { count: positiveInteger },
  mayPayLifeThen: { amount: numberValue },
  loseAtExtraTurnEndStep: {},
  loseGame: {},
  sacrificeThenOpponentsShareTypeOrPunish: { selector: selector, life: numberValue },
  searchLibraryAndOrGraveyardToBattlefield: {
    filter: selector,
    maxManaValue: optional(numberValue),
  },
  eachPlayerDraws: { count: numberValue, controlling: optional(selector) },
  eachPlayerLosesLifeAndDraws: { amount: numberValue, count: numberValue },
  discardChosenPlayers: { count: numberValue },
  millAndLoseLifeChosenPlayers: { count: numberValue, amount: numberValue },
  revealHandAndDiscard: { filter: selector },
  lookAtHand: { atRandom: optional(flag) },
  lookAtTopCardOf: {},
  returnRandomFromGraveyard: {
    filter: selector,
    battlefieldIf: optional(selector),
  },
  nextSpellHasPaymentAid: { aid: oneOf('convoke', 'improvise') },
  attachFoundTo: { selector },
  discardEachPlayer: { count: numberValue, opponentsUnableLoseLife: optional(numberValue) },
  mill: { count: numberValue },
  gainEnergy: { amount: numberValue },
  createEmblem: {},
  thisTurnAbility: {},
  targetPlayerMaySearchNamed: {},
  gainLife: { amount: numberValue },
  loseLife: { amount: numberValue },
  loseLifeTarget: { amount: numberValue },
  drawTarget: { count: numberValue },
  gainLifeTarget: { amount: numberValue },
  cascade: {},
  reboundCastFromExile: {},
  eachOpponentLosesLife: { amount: numericExpression },
  eachOpponentLosesLifeLostThisTurn: {},
  gainLifeEqualToLifeLostThisWay: {},
  eachOpponentDamage: { amount: numericExpression },
  damageController: { amount: numericExpression },
  damageEach: { selector: selector, amount: numberValue },
  damageEachPlayer: { amount: numberValue },
  searchLibrary: {
    filter: selector,
    count: optional(numberValue),
    maxManaValue: optional(numberValue),
    exactManaValue: optional(numberValue),
  },
  searchLibraryGroup: { filter: selector },
  huntingWilds: {},
  searchLibraryCastFree: { filter: selector },
  shuffle: {},
  scry: { count: numericExpression },
  surveil: {},
  proliferate: { times: optional(numberValue) },
  counterUnlessPays: {},
  counterTriggeringObject: {},
  counterStackObject: {},
  attachSelfTo: {},
  unattachSource: {},
  createToken: {
    count: numberValue,
    powerOverride: optional(numericExpression),
    toughnessOverride: optional(numericExpression),
  },
  createTokenAttacking: {
    count: numberValue,
    powerOverride: optional(numericExpression),
    toughnessOverride: optional(numericExpression),
  },
  createAttachedToken: { each: optional(selector) },
  createTokenForEachOpponent: {},
  createTokenForPlayer: { count: numberValue },
  createTokensForRemoved: {},
  exileAndOthersCopy: {},
  createTokenCopiesOfEach: { selector: selector },
  revealTopThen: {},
  createTokenForEachPlayerExceptTarget: { count: numberValue },
  eachOpponentCreatesTokens: { count: numberValue, whoControls: optional(selector) },
  playersMoveChosen: { filter: optional(selector) },
  shareTokensWithChosenOpponent: { count: numberValue },
  shareCreatureLifeWithChosenOpponent: { amount: numberValue },
  createTokenCopyOf: {
    count: numberValue,
    powerOverride: optional(numericExpression),
    toughnessOverride: optional(numericExpression),
  },
  becomeCopyOf: {},
  becomeCopyOfTarget: {},
  becomeCopyEach: { selector: selector },
  untapEach: { selector: selector },
  untapBoundIf: { condition: condition },
  gainControl: { selector: selector },
  graveyardToBattlefield: {
    entersWith: optional(
      arrayOf((group, path, issues) => {
        const { counter, count } = group as { counter?: unknown; count?: unknown };
        text(counter, `${path}.counter`, issues);
        positiveInteger(count, `${path}.count`, issues);
      }),
    ),
  },
  reanimateAndLoseLife: {},
  graveyardToHand: {},
  graveyardToLibraryTop: {},
  graveyardToLibraryBottom: {},
  castTargetFromGraveyardFree: {},
  grantFlashbackUntilEot: {},
  grantFlashbackUntilEotEach: { selector: selector },
  returnToHand: {},
  returnOneToHand: { selector: selector },
  sacrificeSelfUnless: { selector: selector },
  handToBattlefield: {
    filter: selector,
    maxManaValue: optional(numberValue),
    exactManaValue: optional(numberValue),
  },
  lookAtTopN: { count: numericExpression },
  destroyEach: massFields,
  dealDamageEachChosen: { amount: numberValue },
  returnToHandEachChosen: {},
  transformSelf: {},
  transformEach: { selector: selector },
  becomePrepared: {},
  mayDiscardThenDraw: { count: positiveInteger },
  eachPlayerGainsLife: { amount: numberValue },
  eachOpponentGainsLife: { amount: numberValue },
  eachPlayerLosesLife: { amount: numberValue },
  eachPlayerLooksAtTopRevealsToHand: { count: positiveInteger },
  sourceGainsAbility: {},
  selfToLibraryTop: {},
  putCountersEachChosen: { count: numericExpression },
  pumpEachChosenUntilEot: { power: numericExpression, toughness: numericExpression },
  grantKeywordEachChosenUntilEot: {},
  grantAbilityEachChosenUntilEot: {},
  cantBlockEachChosenThisTurn: {},
  doubleCountersEachChosen: {},
  cantBeBlockedEachChosen: { exceptBy: optional(selector) },
  untapUpTo: { selector: selector },
  exileEachChosen: {},
  destroyEachChosen: {},
  tapAndGoadEachChosen: {},
  goadEachChosen: {},
  conniveEachChosen: {},
  tapEachChosen: {},
  untapEachChosen: {},
  gainControlEachChosen: {},
  blinkEachChosen: {},
  regainControlOfOwnCreatures: {},
  exileTargetGraveyardAndBuffIfCreature: {},
  pumpTargetPlayerCreaturesUntilEot: {},
  untapTargetPlayerCreatures: {},
  exileUntilSourceLeaves: {},
  exileEachChosenUntilSourceLeaves: {},
  removeTargetAndControllerMaySearchBasicLand: {},
  destroyTargetAndControllerMaySearchBasicTypedLand: {},
  exileCreatureAndControllerSearchBasicLand: {},
  exileEachCreatureAndControllersSearchBasicLands: { selector },
  populate: { count: optional(numberValue) },
  destroyAllButChosen: { selector: selector },
  exileIfWouldDieThisTurn: {},
  exileDamagedIfWouldDieThisTurn: {},
  untapAttackingPlayerNonlandPermanents: {},
  dealDamageDivided: { total: numberValue },
  targetToLibraryBottom: {},
  targetIntoOwnersLibrary: {},
  creaturesDealPowerDamage: { selector: optional(selector) },
  eachOpponentExilesTop: {},
  millHalfLibraryEachChosen: {},
  putCountersDivided: { total: numberValue },
  anyOpponentMaySacrifice: { filter: selector },
  playersPutFromHand: { filter: selector },
  conditionalEffect: { condition: condition },
  byResolutionCountThisTurn: { key: text },
  counterUnlessControllerPays: { genericValue: optional(numberValue) },
  unlessPays: { genericValue: optional(numberValue) },
  addMana: { amount: numberValue },
  registerDelayedTrigger: {},
  commandZoneToBattlefield: {},
  commandZoneToHand: {},
  returnToCommandZone: {},
  grantAbilityUntilEot: {},
  grantHasteToResolvingSpell: {},
  grantHasteOnResolution: {},
  overloadBounceAllNonlandOpponents: {},
  goad: {},
  chooseAttackersAndBlockers: {},
  addAttackRequirement: { selector: optional(selector) },
  cantBlockEach: { selector: selector },
  cantBlockThisTurnRule: { selector: selector },
  cantAttackOrBlockThisTurn: {},
  removeTargetFromCombat: {},
  cantBeBlockedExceptByThisTurn: { selector: optional(selector), onlyBy: selector },
  spellCantBeCountered: {},
  nextSpellCantBeCountered: { filter: optional(selector) },
  phaseOutTarget: {},
  limitAttacksToNearestOpponent: {},
  attackLifeTaxUntilYourNextTurn: {},
  chooseOpponentForSource: {},
  removeAttackersFromCombat: {},
  eventPlayerMayDraw: {},
  eachPlayerMayDraw: { drewGainLife: optional(numberValue) },
  exileChosenPlayersGraveyards: {},
  targetPlayerExilesFromGraveyard: {},
  shuffleTargetIntoLibrary: {},
  damageEachPlayerHalfLife: {},
  forceAttack: {},
  forceAttackEach: { selector: selector },
  doublePower: { selector: selector },
  doublePowerTarget: { times: optional(numberValue) },
  drawUpTo: {},
  drawUpToN: {},
  mayPayManaAndSacrificeSource: {},
  searchBasicsNamedLikeChosenLand: {},
  mayPayEnergyUpTo: { max: numberValue },
  mayPayEnergy: { amount: numberValue },
  doublePlayerCounters: {},
  shuffleHandGraveyardIntoLibrary: {},
  shuffleGraveyardIntoLibrary: { filter: optional(selector) },
  chaosWarp: {},
  manifestFromHand: {},
  manifestTop: {},
  manifestTopForTargetController: {},
  manifestDread: {},
  exileFaceDownPlayable: {},
  opponentMayDrawOrMillThenDamage: {},
  lookAtTopNCastOneFree: {
    count: (value, path, issues) =>
      typeof value === 'number' ? finite(value, path, issues) : numberValue(value, path, issues),
    filter: optional(selector),
    maxManaValue: optional(numberValue),
  },
  castAnyFromHandFree: {},
  castForLifeFromZones: { selector: selector },
  castOneFromHandFreeUpTo: {
    filter: optional(selector),
    maxManaValue: optional(numericExpression),
  },
  castCommanderFree: {},
  setMustBlockThisTurn: {},
  setBlocksAnyNumberThisTurn: {},
  extraCombatPhase: {},
  becomeMonarch: {},
  endTheTurn: {},
  ringTemptsYou: {},
  ventureIntoDungeon: {},
  takeInitiative: {},
  drawRevealCastOneFree: {},
  revealTopPutOntoBattlefield: { filter: selector },
  encore: {},
  druidPurification: {},
  attackingCreaturesToOwnerLibraries: {},
  rotateSourceAtUpkeep: {},
  choosePermanentTypesThenSacrificeOthers: {
    types: arrayOf(oneOf('Artifact', 'Creature', 'Enchantment', 'Planeswalker')),
  },
  eachPlayerMayPutCountersAndGoad: { count: numericExpression },
  voteAndExileMost: { selector: selector },
  exileTargetWithSource: {},
  exileFromHandWithSource: {},
  exileGraveyardCardWithSource: { drawIfCardType: optional(text) },
  flipCoin: {},
  returnRandomExiledWithSourceToHand: {},
  returnExiledWithSource: { filter: optional(selector) },
  exileAndManifestTarget: {},
  blinkTarget: { returnUnder: optional(oneOf('owner', 'you')) },
  blinkOneCreatureYouControl: {},
  untapTarget: {},
  skipNextUntapTarget: {},
  holdTappedWhileYouControlSource: {},
  tapTarget: {},
  tapEach: massFields,
  bounceUpTo6MV: {},
  millAndReturnSpells: {},
  hideawayExileTop4: {},
  hideaway: {},
  playExiledCardFree: {},
  fightUpToOneChosen: {},
  becomeCreatureUntilEot: {},
  changeCharacteristics: { selector: optional(selector) },
  discardHand: { thenDraw: optional(plusField) },
  eachPlayerDiscardHandThenDraw: {
    count: optional(numberValue),
  },
  putAnyFromHandOnBottomThenDraw: {
    extra: nonnegativeInteger,
    max: optional(positiveInteger),
  },
  shuffleChosenGraveyardCardsIntoLibrary: {},
  destroyEachNonlandMVFromDamagedControllers: { mv: numberValue },
  returnSelfFromGraveyardToHand: {},
  createTokenCopyOfSourceCard: {
    setColors: arrayOf(color),
    addSubtypes: arrayOf(text),
    basePower: optional(nonnegativeInteger),
    baseToughness: optional(nonnegativeInteger),
  },
  returnSelfFromGraveyardToBattlefield: {
    tapped: optional(flag),
    attacking: optional(flag),
    attachTo: optional(oneOf('triggerObject')),
    counter: optional(text),
    counterCount: optional(positiveInteger),
  },
  returnDiedSourceToBattlefield: { counter: optional(text), tapped: optional(flag) },
  putDepartedSourceIntoLibrary: { fromTop: finite, to: optional(oneOf('bottom', 'shuffle')) },
  returnDepartedSourceToHand: {},
  exileTargetReturnAtNextEndStep: { returnUnder: oneOf('owner', 'sourceController') },
  exileCreatedTokensAtNextEndStep: { how: optional(oneOf('sacrifice')) },
  grantCreatedTokensKeywordUntilEot: { permanent: optional(flag) },
  putCountersOnCreatedTokens: { count: numericExpression },
  returnExiledTriggerObject: { returnUnder: oneOf('owner', 'sourceController') },
  reanimateTargetHasteExileAtYourNextEndStep: { exileAt: optional(oneOf('yourNextUpkeep')) },
  returnDiedTriggerObjectTapped: {},
  returnDiedTriggerObjectAtNextEndStep: {},
  returnDiedTriggerObject: {
    returnUnder: oneOf('owner', 'sourceController'),
    tapped: optional(flag),
    counter: optional(text),
  },
  returnRememberedGraveyardCard: {},
  returnDepartedSourceToBattlefield: {},
  attach: {},
  attachTarget: {},
  reflexiveOnCreatedToken: {},
  returnChosenCardsAttachedTo: {},
  reanimateEachChosenTapped: {},
  reanimateEachChosen: { counter: optional(text), addTypes: optional(arrayOf(text)) },
  graveyardToHandEachChosen: {},
  graveyardToLibraryEachChosen: { position: oneOf('top', 'bottom', 'shuffle') },
  dealDamageToAttackedDefender: { amount: numberValue },
  connive: { count: optional(numberValue) },
  exileTopNPlayableUntilEot: { count: numberValue, playable: optional(selector) },
  noOp: {},
} satisfies { [O in Effect['op']]: ExpressionFields<Extract<Effect, { op: O }>> };

/**
 * Ops with optional NON-expression fields (durations, rider flags) — the expression registry
 * above can only carry Selector/Value/Condition operands, so anything else is checked here.
 * Malformed payloads surface as authoring issues, never silently pass.
 */
const effectExtraFields: Partial<Record<Effect['op'], Record<string, Check>>> = {
  counter: {
    manaSpentAtNextMainPhase: optional((value, path, issues) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        issue(path, issues, 'expected object');
        return;
      }
      condition((value as { condition?: unknown }).condition, path + '.condition', issues);
    }),
  },
  createDamageShield: {
    player: optional(oneOf('you')),
    target: optional(reference),
    dealtTo: optional(flag),
    dealtBy: optional(flag),
    combatOnly: optional(flag),
    chosenSource: optional(flag),
    oneShot: optional(flag),
    reflect: optional(oneOf('toSourceController', 'toSourceCreatureElseController')),
    andPlaneswalkersYouControl: optional(flag),
    sources: optional(oneOf('youDontControl')),
    anyRecipient: optional(flag),
  },
  eachPlayerMayPutCountersAndGoad: { counter: text },
  // The executor reads only 'all'; anything else would silently mean "your graveyard".
  graveyardToBattlefieldEach: { scope: optional(oneOf('you', 'all')), tapped: optional(flag) },
  graveyardToHandEach: { scope: optional(oneOf('you', 'all')) },
  gainControlTarget: { duration: optional(controlDuration) },
  gainControlEachChosen: {
    duration: optional(oneOf('untilEndOfTurn')),
    untap: optional(flag),
    grantHaste: optional(flag),
  },
  playersSearchLibrary: {
    optional: optional(flag),
    withCounter: optional(text),
  },
  eachPlayerDraws: { exceptEventPlayer: optional(flag) },
  eachPlayerMayDraw: { exceptEventPlayer: optional(flag) },
  graveyardEventCardsToBattlefield: { pick: oneOf('one', 'all'), tapped: optional(flag) },
  gainControl: {
    duration: optional(controlDuration),
    untap: optional(flag),
    grantHaste: optional(flag),
  },
};

export function validateEffectExpressions(
  effect: Effect,
  path: string,
  issues: AuthoringIssue[],
): void {
  const fields: Record<string, Check> | undefined = effectExpressions[effect.op];
  const extra: Record<string, Check> | undefined = effectExtraFields[effect.op];
  if (fields === undefined && extra === undefined) return; // Unknown operations are rejected by the effect-reference registry.
  for (const [field, check] of [...Object.entries(fields ?? {}), ...Object.entries(extra ?? {})])
    check((effect as unknown as Record<string, unknown>)[field], path + '.' + field, issues);
}
