import type { Effect, EffectRef, TargetKind } from './ability';
import type { Selector } from './selector';
import { assertNever } from '../utils/assert-never';

export type TargetDomain =
  'permanent' | 'player' | 'spell' | 'stackAbility' | 'graveyard' | 'command';
export interface ReferenceContract {
  domains: readonly TargetDomain[];
  selection: 'ordinary' | 'counted';
  optional?: true;
  /** Specific zone-tracking referents implemented by this operation outside ref(). */
  nonTargetRefs?: readonly Exclude<EffectRef, number>[];
}
type ReferenceField =
  | 'target'
  | 'first'
  | 'second'
  | 'a'
  | 'ref'
  | 'source'
  | 'checkTarget'
  | 'targetSlot'
  | 'bSlot'
  | 'secondSlot'
  | 'cardsSlot'
  | 'playerSlot'
  | 'controlledBy'
  | 'ownedBy'
  | 'relativeToPlayer'
  | 'damageTarget'
  | 'exceptTarget'
  | 'forPlayer';
type EffectContracts = {
  [Op in Effect['op']]: Record<
    Extract<keyof Extract<Effect, { op: Op }>, ReferenceField>,
    ReferenceContract
  >;
};
const permanent: ReferenceContract = {
  domains: ['permanent'],
  selection: 'ordinary',
};
const player: ReferenceContract = {
  domains: ['player'],
  selection: 'ordinary',
};
const graveyard: ReferenceContract = {
  domains: ['graveyard'],
  selection: 'ordinary',
};
const spell: ReferenceContract = { domains: ['spell'], selection: 'ordinary' };
const stack: ReferenceContract = {
  domains: ['spell', 'stackAbility'],
  selection: 'ordinary',
};
const command: ReferenceContract = {
  domains: ['command'],
  selection: 'ordinary',
};
const damage: ReferenceContract = {
  domains: ['permanent', 'player'],
  selection: 'ordinary',
};
const anyReference: ReferenceContract = {
  domains: ['permanent', 'player', 'spell', 'stackAbility', 'graveyard', 'command'],
  selection: 'ordinary',
};
const returnedPermanent: ReferenceContract = {
  domains: ['permanent', 'graveyard', 'command'],
  selection: 'ordinary',
};
const permanentOrCard: ReferenceContract = {
  domains: ['permanent', 'graveyard'],
  selection: 'ordinary',
};
const many = (contract: ReferenceContract): ReferenceContract => ({
  ...contract,
  selection: 'counted',
});
const optionalRef = (contract: ReferenceContract): ReferenceContract => ({
  ...contract,
  optional: true,
});
const spellOrPermanent: ReferenceContract = {
  domains: ['permanent', 'spell'],
  selection: 'ordinary',
};

const massLimits = { controlledBy: optionalRef(player), ownedBy: optionalRef(player) };

/** Each operation and each explicit reference field must declare a contract. */
export const EFFECT_REFERENCE_CONTRACTS = {
  putCounterOnChosenPerColor: {},
  becomeCopyOfBoundCard: {},
  searchLibraryAnyNumber: {},
  noMaximumHandSizeForRestOfGame: {},
  winGame: {},
  rollDie: {},
  rollDice: {},
  lookAtTopCastOneFree: {},
  exileTopTokenPerChosenColor: { target: player },
  removeUpToCountersPumpSource: { target: permanent },
  amass: {},
  earthbend: { target: permanent },
  returnEarthbentLand: {},
  exchangeControl: {
    first: optionalRef(permanent),
    second: optionalRef(permanent),
    targetSlot: optionalRef(many(permanent)),
  },
  airbend: { target: optionalRef(permanent), targetSlot: optionalRef(many(permanent)) },
  cumulativeUpkeep: {},
  payLifeOrTopDrawnCards: {},
  returnCardFromGraveyardToHand: {},
  pumpUntilEot: { target: permanent },
  grantKeywordUntilEot: { target: permanent },
  addSubtypesUntilEot: { target: permanent },
  cantBeBlockedUntilEot: { target: permanent },
  combatRuleUntilEot: { target: optionalRef(permanent) },
  creaturesCantBeBlockedThisTurn: {},
  damageCantBePreventedThisTurn: {},
  playersCantGainLifeThisTurn: {},
  legendRuleOffThisTurn: {},
  chooseOne: { chooser: optionalRef(player) },
  fight: { first: permanent, second: permanent },
  fightUpToOne: { first: permanent, secondSlot: many(permanent) },
  pumpEachUntilEot: {},
  doublePowerAndToughnessEachUntilEot: {},
  grantKeywordEachUntilEot: {},
  grantAbilityEachUntilEot: {},
  denyKeywordsEachUntilEot: {},
  loseKeywordsEachUntilEot: { target: optionalRef(permanent) },
  rewriteUntilEot: { target: optionalRef(permanent), controlledBy: optionalRef(player) },
  grantKeywordToAttackGroupUntilEot: {},
  putCountersOnCreatureOfChoice: {},
  returnBlockedCreatureAtEndOfCombat: {},
  damageEachOtherOpponent: {},
  grantProtectionUntilEot: { target: permanent },
  grantProtectionEachUntilEot: {},
  grantChosenColorProtectionUntilEot: { target: permanent },
  returnSpellToOwnerHand: { target: spell },
  exileSpellAndPlot: { target: spell },
  prohibitSpellsThisTurn: { player: optionalRef(player) },
  phaseOutAndProtectControllerUntilNextTurn: {},
  controllerProtectionFromEverythingUntilNextTurn: {},
  phaseOutEachChosen: { targetSlot: many(permanent) },
  controllerHexproofUntilEot: {},
  changeSingleTarget: { target: stack },
  changeTargetToSource: { target: stack },
  chooseNewTargets: { target: stack },
  exileGraveyardEventCard: {},
  graveyardEventCardsToBattlefield: {},
  handToLibraryBottomThenDraw: { target: player },
  sacrificeTargetPlayerCreature: { target: player },
  eachPlayerKeepsCreatureWithVow: {},
  separatePermanentsIntoPilesThenSacrifice: { target: player },
  separateIntoPilesLimitAttackers: {},
  dealDamage: { target: damage, source: optionalRef(permanent) },
  dealDamageUnlessSacrifice: { target: player },
  destroy: { target: permanent },
  regenerate: { target: permanent },
  destroyAndCreateTokenForController: { target: permanent },
  exileAndGainLifeTargetController: { target: permanent },
  damageEachCreatureController: {},
  sacrificeAndDrawForPower: {},
  sacrificeGreatestEachOpponent: {},
  transferCountersFromTriggerObject: { target: permanent },
  transferCountersFromTriggerObjectToChosenCreatures: { targetSlot: many(permanent) },
  mayForgoTriggerObjectCombatDamageForRandomDiscard: {},
  gainClassLevel: {},
  drawForOpponentsWithSmallHands: {},
  sacrificeNonlandOrDiscardOrLoseLife: { target: player },
  transferCountersFromSource: { target: permanent },
  moveCounters: { from: permanent, to: permanent },
  moveCounterOfAnyKind: { first: permanent, second: permanent },
  sacrificeAndReturnTogether: { first: permanent, second: graveyard },
  exileUntilThenCastFree: { target: optionalRef(player) },
  grantCastFromGraveyardThisTurn: { target: graveyard },
  chosenPlayersLoseLifeAndSacrifice: { targetSlot: many(player) },
  moveAllCounters: { from: permanent, to: permanent },
  replaceNextDraw: {},
  putSourceFromHandOntoBattlefield: {},
  bolster: {},
  distributeCountersFromSource: {},
  distributeCounters: {},
  mayPayLifeForTriggerPowerAndCounter: {},
  vindictiveLichModes: {},
  returnExiledAttachedCard: {},
  sacrificeOneCreatureEachPlayer: {},
  sacrificeOtherForMana: {},
  livingDeath: {},
  exileGraveyardCreateTokens: { target: player },
  millAndCreateTokensForCreatures: {},
  returnArtifactCreaturesUpToManaValue: {},
  halfLifeDrainTargetOpponent: {},
  loseHalfLifeTarget: { target: player },
  exchangeLifeTotals: { target: player },
  exchangeLifeWithToughness: { target: optionalRef(player) },
  exchangeChosenLifeTotals: { targetSlot: many(player) },
  doubleLifeTotal: { target: player },
  setLifeTotal: { target: optionalRef(player) },
  revealUntil: { target: optionalRef(player), damageTarget: optionalRef(damage) },
  tombBladeHit: { target: player },
  emptyLibraryCreatureOrLose: {},
  exileResolvingSpell: {},
  millTargetPlayer: { target: player },
  millHalfLibraryTargetPlayer: { target: player },
  millAndChooseArtifact: {},
  millThenReturnMilledCard: {},
  millThen: {},
  exileTopThenUse: { library: optionalRef(player) },
  searchOpponentLibraryToBattlefield: { target: player },
  drawHalfLibrary: { target: player },
  exileDiedTriggerObjectThen: {},
  discardOneThen: {},
  dealDamageNonbasicLands: { target: player },
  sacrificeOneEachOpponent: {},
  sacrificeEachPlayer: {},
  shuffleHandIntoLibraryThenDraw: {},
  eachPlayerReanimatesOne: {},
  eachPlayerLosesFraction: {},
  eachPlayerDiscardsHandForTokens: {},
  graveyardCardsUnderYourControl: {},
  returnDestroyedCard: {},
  forageThen: {},
  chosenOpponentReturnsCard: {},
  forEachChosen: { targetSlot: many(permanent) },
  removeCounterOfAnyKind: { target: permanent },
  commandersToCommandZone: { target: player },
  chosenPlayersDiscardHandsThenDraw: { targetSlot: many(player) },
  eventPlayerSacrificesPermanents: {},
  keepChosenSacrificeRest: {},
  playersSearchLibrary: {},
  attackingOpponentUntapsNonland: {},
  reanimateEnchantedCardAndAttach: {},
  sacrificeRememberedPermanent: {},
  putCounterByPermanentType: { target: permanent },
  drawRevealTopLoseManaValue: {},
  mutualRevealTopLoseManaValue: { target: player },
  discover: {},
  revealUntilAura: {},
  exileEachUntilNonlandCast: {},
  revealCreatureOrBottom: {},
  explore: { target: permanent },
  incubate: { player: optionalRef(player) },
  exileLibraryTop: {},
  partitionLibrary: {},
  recruit: {},
  trickery: { target: spell },
  exileAndCastNextUpkeep: { target: graveyard },
  castRememberedExile: {},
  capstoneParadigm: {},
  castParadigmCopy: {},

  goadEachOpponent: {},
  goadEach: { controlledBy: optionalRef(player) },
  createTreasureForDeaths: {},
  preventCombatDamageAll: {},
  createDamageShield: { target: optionalRef(damage) },
  copyTargetSpell: { target: spell },
  replicateCopies: {},
  copyCastSpell: {},
  copyActivatedAbility: {},
  copyStackAbility: {},
  copyTargetAbility: { target: stack },
  createTokenCopyOfEventGroupMember: {},
  createTokenCopyOfCostObject: {},
  mayReturnEventGroupMemberToHand: {},
  nextCastThisTurn: {},
  copyEachTargetedSpell: { targetSlot: many(spell) },
  angelGrace: {},
  castAsThoughFlashThisTurn: {},
  drawForEachOpponent: {},
  drawTargetAndController: { target: player },
  inkshield: {},
  gisela: {},
  humbleDefector: { target: player },
  shadrixModes: {},
  masterOfCeremonies: {},
  drawTargetAndControllerN: { target: player },
  schemingSymmetry: { targetSlot: many(player) },
  kambal: {},
  destroyAndCreateTokensEqualToManaValue: { target: permanent },
  exile: { target: permanent },
  exileCard: { target: graveyard },
  exileWithTimeCounters: { target: { domains: ['permanent', 'graveyard'], selection: 'ordinary' } },
  counter: { target: stack },
  counterAndCreateTokenForController: { target: stack },
  sacrifice: { target: permanent },
  sacrificeOneThen: {},
  pumpSharingCreatureTypeUntilEot: {},
  chooseCreatureTypeThen: {},
  doThen: {},
  mayPayXThen: {},
  lockXThen: {},
  givePlayerCounters: {},
  radiation: {},
  repeatProcess: {},
  sacrificeEachUnlessLifePaid: {},
  flipUntilBothHeads: { target: player },
  mayCopyThisSpell: { target: anyReference },
  drawUpToOpponentsHand: {},
  commanderManaValueThen: {},
  chosenPairByDifference: {},
  tokensFightEach: {},
  castDiscardedFree: {},
  pilesFromTop: {},
  opponentSplitsSearch: { target: optionalRef(player) },
  clash: {},
  parley: {},
  revealTopsMillOrDraw: {},
  mostLifePlayerCantBlockTarget: { target: permanent },
  playerToRightGainsControl: {},
  discardAnyNumberThenDraw: {},
  doubleUnspentMana: {},
  swapHandCardsWithLibraryTop: {},
  revealAnyNumberFromHandThen: {},
  sacrificeAnyNumberThen: {},
  eachPlayerMayDiscardHandThenDraw: {},
  splitTopCards: {},
  skipNextUntapEach: {},
  mayMill: {},
  opponentsMay: {},
  playersMayAvoid: { target: optionalRef(player) },
  anyPlayerMayTakeDamage: {},
  keepTotalPowerSacrificeRest: {},
  discardDownTo: {},
  noMaximumHandSizeUntilYourNextTurn: {},
  reflexiveTrigger: {},
  sacrificeSourceThenReflexive: {},
  maySacrificeThenReflexive: {},
  exileDepartedSourceThen: {},
  exileSelfFromGraveyardThen: {},
  mayPayManaThenReflexive: {},
  mayPayEnergyThenReflexive: {},
  putCountersOnSourceThenReflexive: {},
  gainControlTarget: { target: permanent },
  swapCreatureControlUntilEot: { target: player },
  putCounters: { target: permanent },
  putCountersEach: {},
  putCountersOnCreaturesTargetPlayerControls: { target: player },
  doubleCountersTarget: { target: permanent },
  eachCreatureDamagesItself: {},
  doublePlayerCountersTarget: { target: player },
  doubleCountersEach: {},
  giveTargetPoisonCounters: { target: player },
  removeCounters: { target: permanent },
  removeCountersEach: {},
  removeAllCounters: { target: permanent },
  removeAllCountersEach: {},
  crewVehicle: {},
  becomeArtifactCreature: {},
  exileEach: massLimits,
  exileEachOpponentGraveyard: {},
  exileAllGraveyards: {},
  resolvingSpellToLibraryBottom: {},
  resolvingSpellExile: {},
  resolvingSpellToHand: {},
  shuffleSourceFromGraveyardIntoLibrary: {},
  resolvingSpellShuffleIntoLibrary: {},
  exileTargetPlayerGraveyard: { target: player },
  returnToHandEach: massLimits,
  graveyardToBattlefieldEach: {},
  returnOneFromYourGraveyardToBattlefield: {},
  graveyardToHandEach: {},
  unearth: {},
  ninjutsu: {},
  suspendRemoveTimeCounter: {},
  removeCreatedObjects: {},
  returnExiledThisWayAtNextEndStep: {},
  returnExiledCards: {},
  suspendPlay: {},
  madnessCast: {},
  fabricate: {},
  endure: { target: permanent },
  vanishingRemoveTimeCounter: {},
  miracleCast: {},
  grantUnearthToArtifactCreaturesInGraveyard: {},
  exileSource: {},
  draw: {},
  additionalLandPlaysThisTurn: {},
  discard: {},
  discardUnlessDiscard: { player: optionalRef(player) },
  putFromHandOnLibraryTop: {},
  discardAtRandom: {},
  discardTarget: { target: player },
  discardOrLoseLife: { target: player },
  millEachPlayer: {},
  councilVote: {},
  tallyVote: {},
  villainousChoice: { target: optionalRef(player) },
  maySacrificeElse: {},
  repeatX: {},
  takeExtraTurn: { player: optionalRef(player) },
  skipNext: { player: optionalRef(player) },
  mayPayLifeThen: {},
  loseAtExtraTurnEndStep: {},
  loseGame: { target: optionalRef(player) },
  sacrificeThenOpponentsShareTypeOrPunish: {},
  searchLibraryAndOrGraveyardToBattlefield: {},
  eachPlayerDraws: {},
  eachPlayerLosesLifeAndDraws: {},
  discardChosenPlayers: { targetSlot: many(player) },
  millAndLoseLifeChosenPlayers: { targetSlot: many(player) },
  revealHandAndDiscard: { target: player },
  lookAtHand: { target: player },
  lookAtTopCardOf: { target: player },
  returnRandomFromGraveyard: { target: optionalRef(player) },
  nextSpellHasPaymentAid: {},
  attachFoundTo: {},
  discardEachPlayer: {},
  mill: {},
  gainEnergy: {},
  createEmblem: { forPlayer: optionalRef(player) },
  thisTurnAbility: {},
  gainLife: {},
  loseLife: {},
  loseLifeTarget: { target: player },
  drawTarget: { target: player },
  gainLifeTarget: { target: player },
  cascade: {},
  reboundCastFromExile: {},
  eachOpponentLosesLife: {},
  eachOpponentLosesLifeLostThisTurn: {},
  gainLifeEqualToLifeLostThisWay: {},
  eachOpponentDamage: { source: optionalRef(permanent) },
  damageController: {},
  damageEach: {
    source: optionalRef(permanent),
    controlledBy: optionalRef(player),
    exceptTarget: optionalRef(permanent),
  },
  damageEachPlayer: { source: optionalRef(permanent) },
  searchLibrary: {},
  searchLibraryGroup: {},
  huntingWilds: {},
  searchLibraryCastFree: {},
  shuffle: {},
  scry: {},
  surveil: {},
  proliferate: {},
  counterUnlessPays: {},
  counterTriggeringObject: {},
  counterStackObject: {},
  attachSelfTo: { target: permanent },
  unattachSource: {},
  createToken: {},
  createTokenAttacking: {},
  createAttachedToken: {
    target: optionalRef(permanent),
    targetSlot: optionalRef(many(permanent)),
  },
  createTokenForEachOpponent: {},
  createTokenForPlayer: { target: player },
  createTokensForRemoved: {},
  exileAndOthersCopy: { target: permanent },
  createTokenCopiesOfEach: {
    targetSlot: optionalRef(many(permanent)),
    controlledBy: optionalRef(player),
  },
  revealTopThen: {},
  createTokenForEachPlayerExceptTarget: { target: player },
  eachOpponentCreatesTokens: {},
  playersMoveChosen: { player: optionalRef(player) },
  shareTokensWithChosenOpponent: {},
  shareCreatureLifeWithChosenOpponent: {},
  createTokenCopyOf: { ref: permanentOrCard, forPlayer: optionalRef(player) },
  becomeCopyOf: { ref: permanentOrCard },
  becomeCopyOfTarget: { target: permanent, ref: permanent },
  becomeCopyEach: { ref: permanent },
  untapEach: { controlledBy: optionalRef(player) },
  regenerateEach: {},
  untapBoundIf: {},
  gainControl: { controlledBy: optionalRef(player) },
  graveyardToBattlefield: { target: { ...graveyard, nonTargetRefs: ['triggerObject'] } },
  reanimateAndLoseLife: { target: graveyard },
  graveyardToHand: { target: graveyard },
  graveyardToLibraryTop: { target: graveyard },
  graveyardToLibraryBottom: { target: graveyard },
  castTargetFromGraveyardFree: { target: graveyard },
  grantFlashbackUntilEot: { target: graveyard },
  grantFlashbackUntilEotEach: {},
  returnToHand: { target: spellOrPermanent },
  returnOneToHand: {},
  sacrificeSelfUnless: {},
  handToBattlefield: {},
  lookAtTopN: {},
  destroyEach: massLimits,
  dealDamageEachChosen: { targetSlot: many(damage), source: optionalRef(permanent) },
  returnToHandEachChosen: { targetSlot: many(permanent) },
  transformSelf: {},
  transformEach: {},
  becomePrepared: { target: optionalRef(permanent) },
  mayDiscardThenDraw: {},
  eachPlayerGainsLife: {},
  eachOpponentGainsLife: {},
  eachPlayerLosesLife: {},
  eachPlayerLooksAtTopRevealsToHand: {},
  sourceGainsAbility: {},
  selfToLibraryTop: {},
  putCountersEachChosen: { targetSlot: many(permanent) },
  pumpEachChosenUntilEot: { targetSlot: many(permanent) },
  grantKeywordEachChosenUntilEot: { targetSlot: many(permanent) },
  grantAbilityEachChosenUntilEot: { targetSlot: many(permanent) },
  cantBlockEachChosenThisTurn: { targetSlot: many(permanent) },
  doubleCountersEachChosen: { targetSlot: many(permanent) },
  cantBeBlockedEachChosen: { targetSlot: many(permanent) },
  untapUpTo: {},
  exileEachChosen: { targetSlot: many(permanent) },
  destroyEachChosen: { targetSlot: many(permanent) },
  tapAndGoadEachChosen: { targetSlot: many(permanent) },
  goadEachChosen: { targetSlot: many(permanent) },
  conniveEachChosen: { targetSlot: many(permanent) },
  tapEachChosen: { targetSlot: many(permanent) },
  untapEachChosen: { targetSlot: many(permanent) },
  gainControlEachChosen: { targetSlot: many(permanent) },
  blinkEachChosen: { targetSlot: many(permanent) },
  regainControlOfOwnCreatures: {},
  exileTargetGraveyardAndBuffIfCreature: { targetSlot: graveyard },
  pumpTargetPlayerCreaturesUntilEot: { targetSlot: player },
  untapTargetPlayerCreatures: { targetSlot: player },
  exileUntilSourceLeaves: { targetSlot: permanent },
  exileEachChosenUntilSourceLeaves: {
    targetSlot: { domains: ['permanent'], selection: 'counted' },
  },
  removeTargetAndControllerMaySearchBasicLand: { target: permanent },
  destroyTargetAndControllerMaySearchBasicTypedLand: { target: permanent },
  exileCreatureAndControllerSearchBasicLand: { target: permanent },
  exileEachCreatureAndControllersSearchBasicLands: {},
  populate: {},
  destroyAllButChosen: {},
  exileIfWouldDieThisTurn: { target: permanent },
  exileDamagedIfWouldDieThisTurn: {},
  untapAttackingPlayerNonlandPermanents: {},
  dealDamageDivided: { targetSlot: many(damage) },
  targetToLibraryBottom: { target: permanent },
  targetIntoOwnersLibrary: { target: permanent },
  creaturesDealPowerDamage: {
    target: damage,
    first: optionalRef(permanent),
    targetSlot: optionalRef(many(permanent)),
  },
  eachOpponentExilesTop: {},
  millHalfLibraryEachChosen: { targetSlot: many(player) },
  putCountersDivided: { targetSlot: many(permanent) },
  anyOpponentMaySacrifice: {},
  playersPutFromHand: { player: optionalRef(player) },
  conditionalEffect: { checkTarget: optionalRef(anyReference) },
  byResolutionCountThisTurn: {},
  counterUnlessControllerPays: { target: stack },
  unlessPays: { target: optionalRef(permanent) },
  addMana: {},
  registerDelayedTrigger: {
    target: { ...optionalRef(anyReference), nonTargetRefs: ['triggerObject'] },
  },
  commandZoneToBattlefield: { target: command },
  commandZoneToHand: {},
  returnToCommandZone: { target: permanent },
  grantAbilityUntilEot: { target: permanent },
  grantHasteToResolvingSpell: {},
  grantHasteOnResolution: { target: returnedPermanent },
  overloadBounceAllNonlandOpponents: {},
  goad: { target: permanent },
  chooseAttackersAndBlockers: {},
  addAttackRequirement: { target: optionalRef(permanent), relativeToPlayer: optionalRef(player) },
  targetPlayerMaySearchNamed: { target: player },
  cantBlockEach: {},
  cantBlockThisTurnRule: {},
  cantAttackOrBlockThisTurn: { target: permanent },
  removeTargetFromCombat: { target: permanent },
  cantBeBlockedExceptByThisTurn: { target: optionalRef(permanent) },
  spellCantBeCountered: { target: spell },
  nextSpellCantBeCountered: {},
  phaseOutTarget: { target: permanent },
  limitAttacksToNearestOpponent: {},
  attackLifeTaxUntilYourNextTurn: {},
  chooseOpponentForSource: {},
  removeAttackersFromCombat: {},
  eventPlayerMayDraw: {},
  eachPlayerMayDraw: {},
  exileChosenPlayersGraveyards: { targetSlot: many(player) },
  targetPlayerExilesFromGraveyard: { target: player },
  shuffleTargetIntoLibrary: { target: permanent },
  damageEachPlayerHalfLife: {},
  forceAttack: { target: permanent },
  forceAttackEach: {},
  doublePower: {},
  doublePowerTarget: { target: permanent },
  drawUpTo: {},
  drawUpToN: {},
  mayPayManaAndSacrificeSource: {},
  searchBasicsNamedLikeChosenLand: {},
  mayPayEnergyUpTo: {},
  mayPayEnergy: {},
  doublePlayerCounters: {},
  shuffleHandGraveyardIntoLibrary: {},
  shuffleGraveyardIntoLibrary: { player: optionalRef(player) },
  chaosWarp: { target: permanent },
  manifestFromHand: {},
  manifestTop: {},
  manifestTopForTargetController: { target: permanent },
  manifestDread: {},
  exileFaceDownPlayable: { library: player },
  opponentMayDrawOrMillThenDamage: { target: player },
  lookAtTopNCastOneFree: {},
  castAnyFromHandFree: {},
  castForLifeFromZones: {},
  castOneFromHandFreeUpTo: {},
  castCommanderFree: {},
  setMustBlockThisTurn: { target: permanent },
  setBlocksAnyNumberThisTurn: { target: permanent },
  extraCombatPhase: {},
  becomeMonarch: {},
  endTheTurn: {},
  ringTemptsYou: {},
  ventureIntoDungeon: {},
  takeInitiative: { player: optionalRef(player) },
  drawRevealCastOneFree: {},
  revealTopPutOntoBattlefield: {},
  encore: {},
  druidPurification: {},
  attackingCreaturesToOwnerLibraries: {},
  rotateSourceAtUpkeep: {},
  choosePermanentTypesThenSacrificeOthers: {},
  eachPlayerMayPutCountersAndGoad: {},
  voteAndExileMost: {},
  exileTargetWithSource: { target: permanent },
  exileFromHandWithSource: {},
  exileGraveyardCardWithSource: { target: graveyard },
  flipCoin: {},
  returnRandomExiledWithSourceToHand: {},
  returnExiledWithSource: {},
  exileAndManifestTarget: { target: permanent },
  blinkTarget: { target: permanent },
  blinkOneCreatureYouControl: {},
  untapTarget: { target: permanent },
  skipNextUntapTarget: { target: permanent },
  holdTappedWhileYouControlSource: { target: permanent },
  tapTarget: { target: permanent },
  tapEach: massLimits,
  bounceUpTo6MV: {},
  millAndReturnSpells: {},
  hideawayExileTop4: {},
  hideaway: {},
  playExiledCardFree: {},
  fightUpToOneChosen: { a: permanent, bSlot: many(permanent) },
  becomeCreatureUntilEot: { target: permanent },
  changeCharacteristics: {
    target: optionalRef(permanent),
    targetSlot: optionalRef(many(permanent)),
    controlledBy: optionalRef(player),
  },
  discardHand: {},
  eachPlayerDiscardHandThenDraw: {},
  shuffleChosenGraveyardCardsIntoLibrary: {
    playerSlot: player,
    cardsSlot: many(graveyard),
  },
  destroyEachNonlandMVFromDamagedControllers: {},
  returnSelfFromGraveyardToHand: {},
  returnSelfFromGraveyardToBattlefield: { target: optionalRef(permanent) },
  createTokenCopyOfSourceCard: {},
  returnDiedSourceToBattlefield: {},
  putAnyFromHandOnBottomThenDraw: {},
  putDepartedSourceIntoLibrary: {},
  returnDepartedSourceToHand: {},
  exileTargetReturnAtNextEndStep: { target: permanent },
  exileCreatedTokensAtNextEndStep: {},
  grantCreatedTokensKeywordUntilEot: {},
  putCountersOnCreatedTokens: {},
  returnExiledTriggerObject: {},
  reanimateTargetHasteExileAtYourNextEndStep: { target: graveyard },
  returnDiedTriggerObjectTapped: {},
  returnDiedTriggerObjectAtNextEndStep: {},
  returnDiedTriggerObject: {},
  returnRememberedGraveyardCard: {},
  returnDepartedSourceToBattlefield: {},
  attach: {},
  attachTarget: { first: permanent, second: permanent },
  reflexiveOnCreatedToken: {},
  returnChosenCardsAttachedTo: { targetSlot: many(graveyard) },
  reanimateEachChosenTapped: { targetSlot: many(graveyard) },
  reanimateEachChosen: { targetSlot: many(graveyard) },
  graveyardToHandEachChosen: { targetSlot: many(graveyard) },
  graveyardToLibraryEachChosen: { targetSlot: many(graveyard) },
  dealDamageToAttackedDefender: { source: optionalRef(permanent) },
  connive: { target: optionalRef(permanent) },
  exileTopNPlayableUntilEot: {},
  noOp: {},
} satisfies EffectContracts;

const REFERENCE_FIELDS: ReadonlySet<string> = new Set<ReferenceField>([
  'target',
  'first',
  'second',
  'a',
  'ref',
  'source',
  'checkTarget',
  'targetSlot',
  'bSlot',
  'secondSlot',
  'cardsSlot',
  'playerSlot',
  'controlledBy',
  'ownedBy',
  'relativeToPlayer',
  'damageTarget',
  'exceptTarget',
  'forPlayer',
]);

/**
 * `effect` with each of its target-slot references moved up by `offset`, for the right half of a
 * fused split spell whose slots follow the left half's (CR 702.102d). Undefined, so the caller
 * fails closed, when a slot reference is nested anywhere below the operation's own fields (a
 * nested effect or a target-reading value), where this flat renumbering would miss it.
 */
export function offsetEffectSlots(effect: Effect, offset: number): Effect | undefined {
  const nestedReference = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(nestedReference);
    if (value === null || typeof value !== 'object') return false;
    return Object.entries(value).some(
      ([key, entry]) =>
        key === 'op' ||
        (REFERENCE_FIELDS.has(key) && typeof entry === 'number') ||
        nestedReference(entry),
    );
  };
  const contract = EFFECT_REFERENCE_CONTRACTS[effect.op] as Record<string, ReferenceContract>;
  const out: Record<string, unknown> = { ...effect };
  for (const [key, value] of Object.entries(effect)) {
    if (key === 'op') continue;
    if (key in contract) {
      if (typeof value === 'number') out[key] = value + offset;
      continue;
    }
    if (nestedReference(value)) return undefined;
  }
  return out as unknown as Effect;
}

/**
 * Safe mixed-domain filter: players cannot be commanders (CR 903.3), have no subtypes ("any target
 * that isn't a Dragon") and are never the source itself ("any other target").
 */
export function playerFilterAlwaysTrue(selector: Selector): boolean {
  if (selector.kind === 'not') return ['isCommander', 'subtype', 'self'].includes(selector.of.kind);
  if (selector.kind === 'allOf') return selector.of.every(playerFilterAlwaysTrue);
  if (selector.kind === 'anyOf') return selector.of.some(playerFilterAlwaysTrue);
  return false;
}

/** Domain possibilities in the existing target representation; filters cannot change zones. */
export function targetDomains(kind: TargetKind): readonly TargetDomain[] {
  switch (kind) {
    case 'player':
      return ['player'];
    case 'spell':
    case 'noncreatureSpell':
      return ['spell'];
    case 'stackObject':
      return ['spell', 'stackAbility'];
    case 'spellOrNonlandPermanent':
    case 'spellOrCreature':
    case 'spellOrPermanent':
      return ['spell', 'permanent'];
    case 'cardInGraveyard':
      return ['graveyard'];
    case 'commanderInCommandZone':
      return ['command'];
    case 'anyTarget':
    case 'playerOrPlaneswalker':
      return ['player', 'permanent'];
    case 'creature':
    case 'artifact':
    case 'enchantment':
    case 'land':
    case 'planeswalker':
    case 'artifactOrEnchantment':
    case 'artifactEnchantmentOrPlaneswalker':
    case 'nonlandPermanent':
    case 'permanent':
      return ['permanent'];
    default:
      return assertNever(kind, 'target contract domain');
  }
}
