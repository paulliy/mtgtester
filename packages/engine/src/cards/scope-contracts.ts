/**
 * Scope contracts (ADR 0034 decision 2). Some `Value` kinds read a fact the resolving ability's
 * scope carries rather than the board: the damage that fired a trigger, the spell that was cast,
 * the mana spent on this spell. The scope is filled by the ability's trigger head, cast path or
 * cost, and nothing else checked the pairing, so an enters trigger drawing `damageDealt` cards
 * validated and drew zero. Each `Value` kind declares the field it needs and each provider the
 * fields it fills; `validateCardDefinition` rejects a kind used where its field is not provided.
 */
import type { TriggerWhen } from './ability';
import type { Value } from './value';

export type ScopeField =
  | 'damageDealt'
  | 'triggerCount'
  | 'spellManaValue'
  | 'spellColorCount'
  | 'spellTargetCount'
  | 'spellPower'
  | 'manaSpent'
  | 'artifactManaSpent'
  | 'treasureManaSpent'
  | 'snowManaSpent'
  | 'colorsOfManaSpent'
  | 'blackManaSpent'
  | 'desertManaSpent'
  | 'energyPaid'
  | 'dieRolled'
  | 'damageDealtThisWay'
  | 'excessDamageDealtThisWay'
  | 'revealedManaValue'
  | 'destroyedThisWay'
  | 'exiledThisWay'
  | 'discardedThisWay'
  | 'stationPower'
  | 'sacrificedPower'
  | 'sacrificedToughness'
  | 'sacrificedManaValue'
  | 'sacrificedLegendary'
  | 'sacrificedCardTypes'
  | 'costObject';

/** The scope field each `Value` kind reads, or null for a kind that reads only the board. */
export const VALUE_SCOPE_NEEDS: Record<Value['kind'], ScopeField | null> = {
  const: null,
  cardTypesInAllGraveyards: null,
  cardTypesInYourGraveyard: null,
  manaValuesInYourGraveyard: null,
  cardTypesInOpponentsGraveyards: null,
  plus: null,
  minus: null,
  negate: null,
  times: null,
  half: null,
  powerOfTwo: null,
  sum: null,
  cardsDiscardedThisTurn: null,
  plusCountersYouPutOnYours: null,
  turnTally: null,
  countPermanents: null,
  countTappedPermanents: null,
  countPermanentsControlledByTarget: null,
  aurasYouControlAttachedToCreatures: null,
  aurasAttachedToSource: null,
  countCardsInZone: null,
  colorsAmongPermanents: null,
  colorsAmongPermanentsAndSpellsCastThisTurn: null,
  basicLandTypesAmongLandsYouControl: null,
  devotionTo: null,
  countOpponents: null,
  greatestToughnessAmong: null,
  greatestPowerAmong: null,
  greatestPowerInYourGraveyard: null,
  lifeBelowStarting: null,
  differentAmong: null,
  countersAmong: null,
  poisonCountersOfOpponents: null,
  poisonCountersOfEventPlayer: null,
  opponentsWithCardsInHand: null,
  greatestManaValueAmong: null,
  greatestNoncreatureManaValueYouControlOrInGraveyard: null,
  totalPowerOfAttackers: null,
  totalPowerAmong: null,
  xValue: null,
  minusX: null,
  creaturesThatConvoked: null,
  mostOnePlayerControls: null,
  mostSharingCreatureType: null,
  optionalCostCount: null,
  damageDealt: 'damageDealt',
  triggerCount: 'triggerCount',
  aurasYouControlledAttachedToTriggerObject: null,
  creaturesSharingTypeWithTriggerObject: null,
  blockersOfTriggerObject: null,
  spellManaValue: 'spellManaValue',
  spellColorCount: 'spellColorCount',
  spellTargetCount: 'spellTargetCount',
  spellPower: 'spellPower',
  damageDealtToTargetThisTurn: null,
  manaValueOfOtherSpellsCastThisTurn: null,
  manaSpent: 'manaSpent',
  artifactManaSpent: 'artifactManaSpent',
  treasureManaSpent: 'treasureManaSpent',
  snowManaSpent: 'snowManaSpent',
  colorsOfManaSpent: 'colorsOfManaSpent',
  blackManaSpent: 'blackManaSpent',
  desertManaSpent: 'desertManaSpent',
  energyPaid: 'energyPaid',
  dieRolled: 'dieRolled',
  damageDealtThisWay: 'damageDealtThisWay',
  excessDamageDealtThisWay: 'excessDamageDealtThisWay',
  destroyedThisWay: 'destroyedThisWay',
  exiledThisWay: 'exiledThisWay',
  discardedThisWay: 'discardedThisWay',
  turnHistoryCount: null,
  energyAvailable: null,
  stationPower: 'stationPower',
  sacrificedPower: 'sacrificedPower',
  sacrificedToughness: 'sacrificedToughness',
  sacrificedManaValue: 'sacrificedManaValue',
  sacrificedLegendary: 'sacrificedLegendary',
  sacrificedCardTypes: 'sacrificedCardTypes',
  countersOnSelf: null,
  countersOnObject: null,
  allCountersOnSelf: null,
  countersOnTarget: null,
  manaValueOfTarget: null,
  commanderCastCount: null,
  commanderIdentityColorCount: null,
  greatestCommanderManaValue: null,
  lifeTotal: null,
  countOpponentsWithFewerCreatures: null,
  creaturesDiedThisTurn: null,
  powerOfSource: null,
  timesAttackedThisTurn: null,
  othersSharingCreatureType: null,
  ifCondition: null,
  colorsOfAffected: null,
  manaValueOfAffected: null,
  cardsDrawnThisTurn: null,
  toughnessOfSource: null,
  powerOfTarget: null,
  toughnessOfTarget: null,
  opponentsLostLifeThisTurn: null,
  mostLifeLostThisTurn: null,
  lifeGainedThisTurn: null,
  youLostLifeThisTurn: null,
  powerOfTriggerObject: null,
  toughnessOfTriggerObject: null,
  manaValueOfTriggerObject: null,
  cardsInTargetHand: null,
  cardsInTargetGraveyard: null,
  attackersSharingTypeWithTriggerObject: null,
  totalLifeLostThisTurn: null,
  cardsDrawnThisTurnByTarget: null,
  opponentsControllingMore: null,
  opponentsThisTurn: null,
  opponentsWithLife: null,
  eventPlayerCounters: null,
  colorsOfTarget: null,
  cursesOnEventPlayer: null,
  cardsIntoGraveyardThisTurn: null,
  untappedLandsAtTurnStart: null,
  spellsCastBeforeThisOne: null,
  revealedManaValue: 'revealedManaValue',
  tappedCreaturesControlledByTarget: null,
  attackingCreatures: null,
  spellsCastThisTurn: null,
  partySize: null,
  countersOnTriggerObject: null,
};

/**
 * The scope fields a trigger head fills when its ability resolves (`state/objects.ts`). An
 * aggregate head (any `aggregate` flag) also fills `triggerCount`.
 */
export const TRIGGER_SCOPE_FIELDS: Record<TriggerWhen, readonly ScopeField[]> = {
  discardsCard: [],
  attacks: [],
  enchantedPlayerAttacked: [],
  attacksUnblocked: [],
  dealsCombatDamageToPlayer: ['damageDealt'],
  dealsCombatDamageToPlayerOrPlaneswalker: ['damageDealt'],
  dealsCombatDamageToPlayerOrBattle: ['damageDealt'],
  becomesTargeted: [],
  dealsDamageToOpponent: ['damageDealt'],
  dealsDamageToPlayer: ['damageDealt'],
  dealsDamage: ['damageDealt'],
  dealsCombatDamage: ['damageDealt'],
  castsSpell: ['spellManaValue', 'spellColorCount', 'spellTargetCount', 'spellPower', 'manaSpent'],
  gainsLife: ['damageDealt'],
  // The cards looked at (Elrond, Master of Healing).
  scries: ['damageDealt'],
  playsLand: [],
  expends: [],
  rollsDice: [],
  commitsCrime: [],
  fullyUnlocksRoom: [],
  putsCounters: ['damageDealt'],
  losesLife: ['damageDealt'],
  paysLife: ['damageDealt'],
  drawsCard: [],
  foretells: [],
  searchesLibrary: [],
  votingFinished: ['damageDealt'],
  putOntoStackWithOneTarget: [],
  countersSpell: [],
  proliferates: [],
  surveils: [],
  discovers: ['damageDealt'],
  manifestsDread: [],
  activatesAbility: [],
  damagePreventedToPlayer: ['damageDealt'],
  playerDealtDamage: ['damageDealt'],
  sourceDealsDamage: ['damageDealt'],
  attackDeclared: ['triggerCount'],
  stateIs: [],
  upkeep: [],
  endStep: [],
  untapStep: [],
  drawStep: [],
  beginningOfCombat: [],
  endOfCombat: [],
  cleanupStep: [],
  mainPhase: [],
  precombatMain: [],
  secondMainPhase: [],
  enters: [],
  dies: [],
  blocks: [],
  becomesBlocked: [],
  blockedByCreature: [],
  connives: [],
  destroyed: [],
  becomesUnattached: [],
  finalChapterTriggers: [],
  dealsDamageToCreature: ['damageDealt'],
  explores: [],
  dealsCombatDamageToCreature: ['damageDealt'],
  finalChapterResolved: [],
  dealtDamageBySource: ['damageDealt'],
  becomesTapped: [],
  becomesCrewed: [],
  exertedAsItAttacks: [],
  turnedFaceUp: [],
  becomesUntapped: [],
  fights: [],
  dealtDamage: ['damageDealt'],
  sacrificed: [],
  tokenCreated: [],
  putIntoGraveyardFromAnywhere: [],
  leavesGraveyard: [],
  leavesBattlefield: [],
  transformsInto: [],
  countersPut: ['damageDealt'],
};
