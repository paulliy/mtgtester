/**
 * Engine-internal state types. These EXTEND the shared `GameState` family with fields the
 * engine needs (stable card identity, combat bookkeeping, until-end-of-turn effects) while
 * remaining structurally compatible — `getState()` returns a valid shared `GameState`.
 *
 * Identity model (brief §5.2, CR 400.7): an object changing zones becomes a NEW object
 * with a new `ObjectId`. The engine additionally assigns each physical card a stable
 * `cardId` at game creation that survives zone changes. Commander tax and commander
 * damage are keyed by `cardId` (the brief's `Record<ObjectId, number>` fields hold
 * `cardId` strings — same runtime type), because commander-ness is a property of the
 * physical card (brief §5.7) and must survive re-zoning.
 */

import type { RuleStatic } from '../cards/rule-statics';
import type {
  Color,
  ContinuousEffect,
  GameEvent,
  GameId,
  GameObject,
  GameState,
  ObjectId,
  OracleCard,
  OracleId,
  Phase,
  PermanentState,
  PlayerId,
  PlayerState,
  StackObject,
  Zone,
} from '@mtg/shared';
import type {
  CharacteristicChange,
  Effect,
  ManaAbilitySpec,
  ManaEntry,
  TriggerWhen,
} from '../cards/ability';
import type {
  Ability,
  ActivatedAbility,
  AlternativeCast,
  CardDefinition,
  KeywordAbility,
} from '../cards/definition';
import type { ProtectionQuality, StaticEffect } from '../cards/continuous-types';
import type { ObjectFacts } from '../cards/source-identity';
import type { Selector, SelectorCandidate } from '../cards/selector';
import type { TriggerScope } from '../cards/value';
import type { RoomDoor } from '../cards/spell-faces';
import type { EngineRng } from '../rng/engine-rng';

/** Stable physical-card identity, assigned once at game creation. */
export type CardId = string;

/** One CR 701.15 goad requirement, lasting until the goader's next turn. */
export interface GoadRequirement {
  goaderId: PlayerId;
  /** Global turn number on which this requirement was created. */
  appliedTurn: number;
  /**
   * "Goaded for the rest of the game" (Life of the Party's tokens): never expires at the goader's
   * next turn. It still ends when the creature leaves the battlefield; it outlasts a goader who
   * leaves the game.
   */
  permanent?: true;
  /**
   * Set when the goader leaves the game: the goad lasts until their next turn would have begun
   * (CR 800.4m), which is when the turn of `afterTurnOf`, seated before them, taken on or after
   * turn `fromTurn` ends.
   */
  departed?: { afterTurnOf: PlayerId; fromTurn: number };
}

/**
 * When an attack requirement made by a spell or ability ends. Both kinds count turns of one
 * player from the turn the effect was made, so "your next turn" is the first of that player's
 * turns after `setTurn`.
 */
export type EffectExpiry =
  /** "Until your next turn": ends as that player's next turn begins (the untap step). */
  | { kind: 'untilNextTurn'; playerId: PlayerId; setTurn: number }
  /** "Until the end of your next turn": ends in the cleanup step of that player's next turn. */
  | { kind: 'endOfNextTurn'; playerId: PlayerId; setTurn: number }
  /**
   * "During their next turn": applies only while `playerId` is the active player in their first
   * turn after `setTurn`, and ends in that turn's cleanup step (Willie Lumpkin).
   */
  | { kind: 'theirNextTurn'; playerId: PlayerId; setTurn: number }
  /**
   * "Until [a departed player's] next turn" or a point in it: when that player leaves the game, the
   * effect lasts until that turn would have begun (CR 800.4m), which is when the turn of
   * `afterTurnOf`, the player seated before them, taken on or after turn `fromTurn` ends.
   */
  | { kind: 'departedNextTurn'; afterTurnOf: PlayerId; fromTurn: number }
  /** "This turn": ends in the cleanup step of the turn it was made (Siren's Call). */
  | { kind: 'thisTurn'; turn: number }
  /** "That combat": ends as the named combat phase ends (Illusionist's Gambit). */
  | { kind: 'combat'; combatId: string }
  /** "For as long as this creature remains on the battlefield" (Opportunistic Dragon). */
  | { kind: 'whileInPlay'; objectId: ObjectId };

/** What an attack requirement entry forbids: attacking a player or the planeswalkers they control. */
export type AttackRestrictionRule =
  | { kind: 'cantAttackPlayer'; playerId: PlayerId }
  /** "Only creatures in the chosen pile can attack": nothing outside these objects may attack at all. */
  | { kind: 'cantAttackExcept'; objectIds: ObjectId[] };

/** What attacking must achieve to obey one attack requirement (CR 508.1d). */
export type AttackRequirementRule =
  /** "Attacks each combat if able": attacking anything, a planeswalker included. */
  | { kind: 'anyAttack' }
  /** "Attacks a player other than P if able" (the goad's second half): a player, not a planeswalker. */
  | { kind: 'notPlayer'; playerId: PlayerId }
  /** "Attacks P each combat if able": that player, not one of their planeswalkers. */
  | { kind: 'player'; playerId: PlayerId };

/**
 * A requirement made by a resolving spell or ability that is not a goad or a status of one
 * permanent (Kardur, Silver Surfer). It is a rules modification, not a change to characteristics
 * (CR 611.2c): a fixed set of objects, or, when the text names no fixed set, a selector read live
 * so creatures that come under the affected players' control later are covered too.
 */
export interface AttackRequirementEntry {
  id: string;
  /** "You": the player who made the effect, and the point of view the selector is read from. */
  controllerId: PlayerId;
  sourceCardId?: CardId;
  affects:
    | { kind: 'objects'; objectIds: ObjectId[] }
    /**
     * Read live (CR 611.2c) from `viewpointId`'s point of view when it names a player other than
     * the effect's controller: "creatures the active player controls" (Siren's Call).
     */
    | { kind: 'selector'; selector: Selector; viewpointId?: PlayerId };
  requirements: AttackRequirementRule[];
  /** What the affected creatures can't attack while it lasts; it beats the requirements (CR 508.1c). */
  restrictions?: AttackRestrictionRule[];
  expires: EffectExpiry;
}

/**
 * "Until your next turn, those creatures can't block" (Taunt from the Rampart): a fixed set of
 * objects named when the effect resolved (CR 611.2c) that can't be declared as blockers until the
 * effect ends.
 */
export interface BlockRestrictionEntry {
  id: string;
  controllerId: PlayerId;
  objectIds: ObjectId[];
  /**
   * "Creatures your opponents control can't block this turn" (Hazardous Blast): a rule, not a
   * characteristic, so it covers creatures that arrive later too (CR 611.2c). Read against the
   * entry's controller and source.
   */
  selector?: import('../cards/selector').Selector;
  /**
   * The other side: these creatures can be blocked only by creatures matching `onlyBy`
   * (Gingerbrute). `objectIds` is empty then.
   */
  attackerIds?: ObjectId[];
  onlyBy?: import('../cards/selector').Selector;
  /** Detained (CR 701.29): the activated abilities of `objectIds` can't be activated either. */
  detained?: true;
  sourceCardId?: string;
  expires: EffectExpiry;
}

/**
 * "You choose which creatures attack this turn" and "which creatures block this turn and how"
 * (Master Warcraft): until the end of the turn `casterId` makes the attack and block declarations
 * that the attacking and the defending players would. A newer one overrides an older one.
 */
export interface CombatChoiceEntry {
  id: string;
  casterId: PlayerId;
  sourceCardId: CardId;
  turn: number;
  /** Only the blocks, and only in this combat (Odric, Master Tactician). */
  blocksInCombat?: string;
}

/**
 * "Until your next turn, each player may attack only the nearest opponent in the last chosen
 * direction and planeswalkers controlled by that opponent" (Teyo, Geometric Tactician). A newer
 * effect from the same card replaces the older one, so only the last choice is ever in force.
 */
/**
 * "Until your next turn, creatures can't attack you or planeswalkers you control unless their
 * controller pays 2 life for each of those creatures" (Sivitri, Dragon Master): a life tax on
 * attacks on `controllerId` and their planeswalkers, made by a resolved ability.
 */
export interface AttackLifeTaxEntry {
  id: string;
  controllerId: PlayerId;
  /** Life paid for each creature attacking. */
  amount: number;
  expires: EffectExpiry;
}

export interface AttackDirectionEntry {
  id: string;
  controllerId: PlayerId;
  /** The Teyo object that made it; a newer choice by the same object replaces its older one. */
  sourceObjectId: string;
  direction: 'left' | 'right';
  expires: EffectExpiry;
}

/**
 * "After this phase, there is an additional combat phase" (Lightning Runner, Moraug, Illusionist's
 * Gambit): a combat phase inserted directly after the phase that was current when it was created.
 * No main phase comes with it unless the text says so (`additionalMain`). With `beginning`, the
 * inserted phase is a beginning phase instead (Sphinx of the Second Sun).
 */
export interface ExtraCombat {
  id: string;
  /** The phase it was created in; it runs as that phase ends. */
  after: Phase;
  controllerId: PlayerId;
  sourceCardId: CardId;
  sourceOracleId: OracleId;
  sourceName: string;
  /** "At the beginning of that combat, untap all creatures you control" (Moraug). */
  untapAllAtBeginning?: true;
  /** "At the beginning of that combat, untap all creatures that attacked this turn" (World at War). */
  untapAttackersAtBeginning?: true;
  /** "…followed by an additional main phase" (Seize the Day). */
  additionalMain?: true;
  /** An additional beginning phase, not a combat phase: untap, upkeep and draw steps. */
  beginning?: true;
  /** With `beginning`: only this many upkeep steps (Obeka, Splitter of Seconds). */
  upkeeps?: number;
}

export interface EngineObject extends GameObject {
  cardId: CardId;
  /** Copy of a card created in exile (CR 707.12); ceases outside stack/battlefield at SBAs. */
  isCardCopy?: true;
  /**
   * The exile copy of a prepare spell (CR 722.3c): the prepared permanent it belongs to. It stays
   * in exile, castable by that permanent's controller, while the permanent stays prepared.
   */
  preparedBy?: ObjectId;
  /** The active face while a modal DFC is on the battlefield. Non-battlefield cards use front. */
  face?: 'front' | 'back';
  /** Set only while the engine works out how this card enters with its back face up (CR 712.14a). */
  entersTransformed?: true;
  /**
   * A Room permanent's unlocked designations (CR 709.5c), in printed order. Absent means both
   * doors are locked; never present off the battlefield.
   */
  unlockedDoors?: RoomDoor[];
  /** Tokens cease to exist when they leave the battlefield (CR 704.5d). */
  isToken: boolean;
  /** Commander-ness is a property of the physical card (brief §5.7). */
  isCommander: boolean;
  /** This object entered the stack/battlefield through an Escape alternative cost. */
  escaped?: boolean;
  /** This object entered the stack/battlefield through its Evoke cost (CR 702.74a). */
  evoked?: boolean;
  /** This object entered the stack/battlefield through its Impending cost (CR 702.176a). */
  impended?: true;
}

/**
 * How long one control-changing effect keeps hold of a permanent. `permanent` is the default;
 * `untilEndOfTurn` ends at the cleanup step (CR 514.2); `whileSourceOnBattlefield` tracks the
 * effect's source by its exact `ObjectId` — a blink is a NEW object id, so it never restores
 * an expired one (CR 400.7, 611.2b).
 */
export type ControlChangeDuration =
  | { kind: 'permanent' }
  | { kind: 'untilEndOfTurn' }
  | {
      kind: 'whileSourceOnBattlefield';
      sourceObjectId: ObjectId;
      /** "for as long as you control ~": it also ends once this player no longer controls it. */
      sourceControllerId?: PlayerId;
    }
  /**
   * A static "you control enchanted creature" (RuleStatic `controlsAttached`): lasts while that
   * exact source is on the battlefield attached to this permanent and has the ability. Kept in
   * step by `syncAttachedControl`, which also moves it to the source's current controller.
   */
  | { kind: 'whileAttachedSource'; sourceObjectId: ObjectId }
  /** "Until the end of your next turn": over in that turn's cleanup step (CR 514.2). */
  | { kind: 'untilEndOfNextTurn'; playerId: PlayerId; setTurn: number }
  /** "For as long as it has a shield counter on it" (CR 611.2b). */
  | { kind: 'whileCounter'; counter: string };

/** One recorded control-changing effect, timestamped so ordering and expiry stay decidable. */
export interface ControlChange {
  controllerId: PlayerId;
  timestamp: number;
  duration: ControlChangeDuration;
}

/** What a copy effect writes on a permanent, saved so an earlier one can be put back. */
export type CopyLayer = Partial<
  Pick<
    EnginePermanent,
    | 'oracleId'
    | 'name'
    | 'typeLine'
    | 'oracleText'
    | 'manaCost'
    | 'power'
    | 'toughness'
    | 'cantBlock'
    | 'cantBeBlocked'
    | 'copyImageFace'
    | 'copyAddTypes'
    | 'copyAddSubtypes'
    | 'copyAddKeywords'
    | 'copyAddTriggers'
    | 'copyRemoveSupertypes'
    | 'copyAddSupertypes'
    | 'copyNameOverride'
    | 'copyUntilNextTurn'
    | 'copyBeneath'
  >
>;

export interface EnginePermanent extends PermanentState, EngineObject, CastRecord {
  /** Departure facts belong to this old object only; reincarnation never copies them. */
  lastKnownFacts?: ObjectFacts;
  /** First public destination of this departing incarnation, for CR 400.7e triggers. */
  firstDestinationObjectId?: ObjectId;
  zone: 'battlefield';
  /** Controller established by entering, distinct from later control-changing effects. */
  defaultControllerId?: PlayerId;
  /** Control-changing effects in resolution order; recipients leave, sources leave, EOT ends. */
  controlChanges?: ControlChange[];
  /** Whether a transforming double-faced permanent currently uses its back face. */
  transformed: boolean;
  /** How many times this object has transformed since it entered (CR 701.27f). */
  transformations?: number;
  /**
   * A bestowed Aura (CR 702.103b): an Aura enchantment with enchant creature, not a creature,
   * until it becomes unattached or attached to an illegal object (CR 702.103f).
   */
  bestowed?: boolean;
  /**
   * The player whose Ring-bearer this is (CR 701.54a). Not copiable (701.54b); it ends when that
   * player chooses another Ring-bearer or another player gains control of it. A designation only
   * counts while that player controls it (701.54e).
   */
  ringBearer?: PlayerId;
  /**
   * Animate Dead's enchant swap: once its enters trigger resolves, it enchants only the creature
   * put onto the battlefield with it (that object's id), or nothing (`null`) if none was.
   */
  reanimatedHostId?: ObjectId | null;
  /**
   * The DEFENDING PLAYER while in combat: the player this creature attacks, or the controller of
   * the planeswalker it attacks (CR 508.1b). Non-null exactly when this is an attacking creature.
   */
  attacking: PlayerId | null;
  /** The planeswalker this attacker attacks (CR 508.1b); null when it attacks the player. */
  attackingPlaneswalker: ObjectId | null;
  /**
   * Sticky: the attacked planeswalker has been removed from combat (CR 506.4) — it left the
   * battlefield, changed controller, or stopped being a planeswalker. The creature stays an
   * attacking creature and can be blocked, but attacks nothing and deals no combat damage
   * (CR 506.4c, 510.1b); the planeswalker returning later does not put it back into combat.
   */
  attackedPlaneswalkerRemoved: boolean;
  /**
   * Private identity of the attack this creature made most recently: the defending player
   * (attacked player, or the controller of the planeswalker it attacked, CR 508.1b) as that
   * attack stood when combat assignment for it ended. Retained at every path that clears
   * `attacking` so a CR 603.4 recheck over the exact original attacker (Kazuul) can still name
   * the last defending player of a removed-from-combat or departed attacker; a new declaration
   * overwrites it through the retain-then-clear order, so only the latest attack survives.
   * Never copied into `SelectorCandidate.attackingDefendingPlayerId`, which stays strictly
   * current-combat. Facts only for the engine; the public projections never see it.
   */
  lastAttackingDefendingPlayerId?: PlayerId;
  /** A chosen assignment prohibition lasts through all combats of this turn. */
  assignsNoCombatDamageTurn?: number;
  /** A resolved effect's fixed attack prohibition, active while the named counter remains. */
  cantAttackPlayerWhileCounter?: Array<{
    playerId: PlayerId;
    counter: string;
    /** Also goaded by that player, and can't block their creatures (Immortal Obligation). */
    bound?: true;
  }>;
  /** The prepared designation (CR 722.3a). */
  prepared?: true;
  /** Attacker this creature is blocking, while in combat. */
  blocking: ObjectId | null;
  /** The further attackers it blocks when it "can block an additional creature" (CR 509.1b). */
  alsoBlocking?: ObjectId[];
  /** For attackers: blockers in damage-assignment order (CR 509.2). */
  blockedByOrdered: ObjectId[];
  /** The turn this object was last dealt damage ("was dealt damage this turn"); a new object has none. */
  dealtDamageTurn?: number;
  /** How much it was dealt during that turn, as damage or as counters (Tangled Colony). */
  damageTaken?: number;
  /** The turn it last blocked, or was blocked by, a legendary creature (You Cannot Pass!). */
  metLegendInCombatTurn?: number;
  /** True once a deathtouch source has damaged this creature this turn (CR 704.5h). */
  damagedByDeathtouch: boolean;
  /** The objects that dealt this permanent damage this turn ("dealt damage by this creature this turn"). */
  damagedByThisTurn?: ObjectId[];
  /** The same permanents as they were when they dealt it (Shelob). Kept only if a card asks. */
  damagedByFactsThisTurn?: SelectorCandidate[];
  /** Suspected (CR 701.60). */
  suspected?: true;
  /** One-shot "next time this would be destroyed this turn" regeneration shields (CR 701.19a). */
  regenerationShields: number;
  /**
   * Set when this permanent had first or double strike as this combat's first combat damage step
   * began; without double strike it then deals no damage in the second step (CR 510.4).
   */
  dealtFirstStrikeDamage: boolean;
  /** Timestamp assigned on entry (CR 613.7 ordering of continuous effects). */
  timestamp: number;
  /** CR 613.7c: all counters of a kind use the most recent placement timestamp. */
  counterTimestamps?: Record<string, number>;
  /** Class levels are object state, not counters or copiable characteristics (CR 716). */
  classLevel?: number;
  /** `state.turnNumber` when this object entered the battlefield — "entered this turn" (Neriv). */
  enteredTurnNumber: number;
  /** How many upkeeps its controller had begun when it came under their control (echo). */
  controlledFromUpkeep?: number;
  /**
   * The zone this object moved from to enter the battlefield ("enters from a graveyard",
   * CR 603.6a): `stack` for a resolving permanent spell. Absent for a token or a permanent-spell
   * copy, which did not come from any zone.
   */
  enteredFromZone?: Zone;
  /** A land that was played, not put onto the battlefield (Deep Gnome Terramancer). */
  enteredByPlaying?: true;
  /** A token: the permanent whose ability created it, for "tokens created with this" (Faerie Artisans). */
  createdBySourceId?: ObjectId;
  /** Independent goad requirements, one for each player that has goaded this permanent. */
  goadedBy?: GoadRequirement[];
  /** Latched during declare attackers for "had to attack this combat" triggers. */
  hadToAttackThisCombat?: boolean;
  /** A temporary requirement for this creature to attack this turn if able. */
  mustAttackThisTurn?: boolean;
  /** A temporary requirement for this creature to block if able. */
  mustBlockThisTurn?: boolean;
  /** Attackers it must block this turn if able, by object id (Grappling Hook). */
  mustBlockAttackersThisTurn?: ObjectId[];
  /** The turn it "can block any number of creatures" (Valor Made Real). */
  blocksAnyNumberTurn?: number;
  /** "Must be blocked this turn if able" (Irresistible Prey), and by how many such effects. */
  mustBeBlocked?: { turn: number; times: number };
  /** "Blocks that Wolf this combat if able" (Tolsimir, Midnight's Light). */
  mustBlockAttackers?: { attackerId: ObjectId; combatId: string }[];
  /**
   * "That creature doesn't untap during its controller's next untap step" (Abominable Treefolk):
   * the next untap step of whoever controls it then skips untapping it, and clears this.
   */
  skipsNextUntap?: true;
  /** The turn its activated abilities can't be activated, whoever controls it (Trickbind). */
  abilitiesOffTurn?: number;
  /** "… during that player's next untap step" (Sleep): whoever controls it, once per player named. */
  skipsUntapStepOf?: PlayerId[];
  /**
   * "If that creature would die this turn, exile it instead" (Anger of the Gods): the turn that
   * replacement lasts for. It is about this object only (CR 400.7).
   */
  exileIfWouldDieTurn?: number;
  /** "You can't sacrifice those creatures this turn" (Call for Aid): only that player can't. */
  cantBeSacrificedBy?: { playerId: PlayerId; turn: number };
  /**
   * The players who exerted it: it won't untap during each one's next untap step, and that step
   * uses the entry up whoever controls it then (CR 701.43a-b).
   */
  exertedBy?: PlayerId[];
  /**
   * An Equipment with reconfigure that became attached to a creature: it isn't a creature until it
   * becomes unattached, even if it loses reconfigure meanwhile (CR 702.151b).
   */
  reconfigured?: true;
  /** It was exerted this turn ("if this creature hasn't been exerted this turn"). */
  exertedThisTurn?: true;
  /**
   * "It doesn't untap during its controller's untap step for as long as you control ~": the sources
   * holding it. An entry is dropped for good once its source leaves or changes controller
   * (CR 611.2b, `expireSourceControlEffects`).
   */
  heldTappedBy?: { sourceObjectId: ObjectId; controllerId: PlayerId }[];
  /** Printed/static restriction: this creature cannot block. */
  cantBlock?: boolean;
  /** Printed/static evasion: this creature cannot be blocked. */
  cantBeBlocked?: boolean;
  /** Boast (CR 702.146): "activate only if this creature attacked this turn". */
  attackedThisTurn?: boolean;
  /** The players who put a +1/+1 counter on it this turn. Cleared as each turn begins. */
  plusCountersPutByThisTurn?: PlayerId[];
  /** The players who paid to ignore its "players can't search libraries" (Leonin Arbiter). */
  searchTaxPaidByThisTurn?: PlayerId[];
  /** How many times it was declared as an attacker this turn; tokens put onto the battlefield attacking never count. */
  timesAttackedThisTurn?: number;
  /** A spell or ability its controller controlled targeted it this turn (Valiant). */
  targetedByControllerThisTurn?: true;
  /** Any spell or ability targeted it this turn (Kira, Great Glass-Spinner). */
  targetedThisTurn?: true;
  /** How many times it became tapped this turn (Tale of Katara and Toph). */
  timesTappedThisTurn?: number;
  /**
   * Indices into this permanent's `activatedAbilities` used this turn, for "activate only once
   * each turn" (CR 602.5f).
   *
   * Per PERMANENT, not per card definition: two copies of the same card each get their own
   * activation, and a permanent that leaves and returns is a new object with a clean slate.
   */
  activationsThisTurn: number[];
  /** Its "activate only once each turn" mana ability was activated this turn (Wall of Roots). */
  onceManaUsedThisTurn?: true;
  /**
   * Indexes (into its triggered abilities) of "This ability triggers only once each turn"
   * abilities that have triggered this turn. Cleared every turn; a new object starts empty.
   */
  triggeredOnceThisTurn?: number[];
  /** Exhaust abilities (by index) this object has already activated (CR 702.177). */
  exhaustedAbilities?: number[];
  /**
   * Returned by unearth: "If it would leave the battlefield, exile it instead of putting it
   * anywhere else" (CR 702.84a). `moveObject` redirects every other destination to exile. A new
   * object after any zone change (CR 400.7), so the flag never outlives this permanent.
   */
  unearthed?: true;
  /** "If it would leave the battlefield, exile it instead of putting it anywhere else" (Whip). */
  exileIfLeavesBattlefield?: true;
  /** 903.9a: set when a commander arrives in graveyard/exile, cleared at the next SBA
   * check after its owner has been offered the command-zone move.
   */
  commanderSbaPending?: boolean;
  /** True if this spell/permanent was cast kicked (CR 702.33). */
  wasKicked?: boolean;
  kicked?: boolean;
  /** Counts of optional additional costs paid while this permanent was cast. */
  optionalCostCounts?: Partial<
    Record<'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback', number>
  >;
  /** X announced for the spell that became this permanent (Ravenous). */
  /** The X paid to turn this permanent face up (Bane of the Living). */
  turnedUpForX?: number;
  announcedX?: number;
  /** The creatures tapped to convoke the spell that became this permanent (Zephyr Singer). */
  convokedByIds?: ObjectId[];
  /** The `key` chosen for `CardDefinition.entersChoosingOption`, e.g. a color or mode. */
  chosenOption?: string;
  /** Printed identity saved while a layer-1 copy effect is active. */
  copyOriginal?: {
    oracleId: OracleId;
    name: string;
    typeLine: string;
    oracleText: string;
    manaCost: string | null;
    power: number | null;
    toughness: number | null;
  };
  /** Cleanup restores temporary copy effects; permanent copies omit this flag. */
  copyUntilEot?: boolean;
  /** "Until your next turn" (Shapesharer): the copy ends as that player's next turn begins. */
  copyUntilNextTurn?: { playerId: PlayerId; setTurn: number };
  /** Printing face inherited by a copy of one exposed face, independently of physical turns. */
  copyImageFace?: 'front' | 'back';
  copyAddTypes?: string[];
  /** Subtypes a copy exception adds ("it's a Shapeshifter Rogue in addition to its other
   * types" — Glasspool Mimic), part of the copiable values (CR 707.9b), applied in layer 1. */
  copyAddSubtypes?: string[];
  /** Keywords granted alongside a copy that the copied object doesn't itself have (Dack's
   * Duplicate's "and it has haste"). */
  copyAddKeywords?: KeywordAbility[];
  /** Triggered abilities granted alongside a copy for mechanics with no generic keyword
   * representation (Dack's Duplicate's "and it has dethrone"). */
  copyAddTriggers?: Ability[];
  /** Supertypes stripped from a copy ("except it isn't legendary" — Spark Double). */
  copyRemoveSupertypes?: string[];
  /** Supertypes granted alongside a copy that the copied object doesn't itself have
   * ("it's legendary in addition to its other types" — Sarkhan, Soul Aflame). */
  copyAddSupertypes?: string[];
  /** Name kept instead of the copied object's ("except its name is Sarkhan, Soul Aflame" —
   * Sarkhan, Soul Aflame). */
  copyNameOverride?: string;
  /**
   * The longer copy effect a temporary one was applied over (a Cryptoplasm already copying
   * something): its values are back when the later effect ends (CR 613.2a, 514.2).
   */
  copyBeneath?: CopyLayer;
  /**
   * Exile-zone object ids of the cards this object exiled with an `exileTargetWithSource` ability,
   * newest last. Linked to this object only (CR 607.2a): a card that leaves exile becomes a new
   * object and is no longer "exiled with" it.
   */
  exiledWithIds?: string[];
  /** A face-down manifested card is a 2/2 colorless creature. */
  faceDown?: boolean;
  /** Face down because it was manifested (CR 701.40), not cast face down. */
  manifested?: true;
  /**
   * The face-down permanent has ward {2}: it was cast face down using disguise (CR 702.168a) or
   * cloaked (CR 701.58a). Cleared as it is turned face up.
   */
  faceDownWard?: true;
}

/** A player a creature was declared as attacking (CR 506.2: not that player's planeswalkers). */
export interface CombatAttack {
  attackerId: ObjectId;
  playerId: PlayerId;
}

/** Non-battlefield engine object living in graveyard/exile with 903.9a bookkeeping. */
/** One spell a player cast this turn (see `EnginePlayerState.spellsCastThisTurnRecords`). */
export interface CastSpellRecord {
  /** The spell's object id on the stack, so "other spells" can leave out exactly this one. */
  objectId: ObjectId;
  candidate: SelectorCandidate;
  manaValue: number;
  /** The zone it was cast from, for "the first spell you cast from exile each turn". */
  castFromZone?: Zone;
  /** Mana from a Treasure was spent to cast it. */
  treasureManaSpent?: true;
}

/**
 * How a spell was cast (CR 601.2): who cast it, the zone it was cast from and the mana spent on
 * it. Carried by the spell's card and by the permanent that spell becomes, and by nothing after
 * (CR 400.7): a card put onto the battlefield any other way, or a copy of a spell, was not cast.
 */
export interface CastRecord {
  castByPlayerId?: PlayerId;
  castFromZone?: Zone;
  manaSpentToCast?: number;
}

export interface EngineCardObject extends EngineObject, CastRecord {
  /** X announced when this card was cast, retained while it resolves into a permanent. */
  announcedX?: number;
  /**
   * The turn this hand card was drawn ("cards in your hand drawn this turn", Sylvan Library). Set
   * on the hand object by a draw, so it is gone once the card leaves the hand (CR 400.7).
   */
  drawnOnTurn?: number;
  optionalCostCounts?: Partial<
    Record<'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback', number>
  >;
  /** Mana from Treasure permanents spent to cast this card, retained until it enters. */
  treasureManaSpentToCast?: number;
  /** Mana from artifact sources spent to cast it (Coin of Mastery). */
  artifactManaSpentToCast?: number;
  /** How many colors of mana were spent to cast it (sunburst, CR 702.44a). */
  colorsOfManaSpentToCast?: number;
  blackManaSpentToCast?: number;
  redManaSpentToCast?: number;
  desertManaSpentToCast?: number;
  /** Creatures tapped for convoke to cast this card, retained until it enters. */
  creaturesConvokedToCast?: number;
  /**
   * "During any turn you attacked with a Rogue, you may cast that card" (Robber of the Rich): the
   * permission counts only in a turn its player attacked with a match.
   */
  playableIfAttackedWith?: Selector;
  /** "You may play them if you control a Wizard" (Flameshape), read as it is played. */
  playableIfYouControl?: Selector;
  /**
   * "You may cast it from your graveyard as an Adventure until the end of your next turn" (Mosswood
   * Dreadknight). Cleared at a cleanup in a later turn of `playerId` than `grantedTurn`.
   */
  castableAsAdventure?: { playerId: PlayerId; grantedTurn: number };
  /** "For as long as you control ~" (Lightning, Security Sergeant): this permanent. */
  playableWhileControlling?: ObjectId;
  /** "For as long as ~ remains on the battlefield" (Intet), under anyone's control. */
  playableWhileInPlay?: ObjectId;
  /** The permanents tapped to convoke it (Lethal Scheme). */
  convokedByIds?: ObjectId[];
  /** The subtypes of those that have left since, as they last were (CR 608.2h). */
  departedConvokerSubtypes?: string[];
  /** When this card arrived in the graveyard, for a static ability that works there (Anger). */
  graveyardTimestamp?: number;
  /** The turn this card was put into the graveyard it is in, and whether from the battlefield. */
  enteredGraveyard?: { turn: number; fromBattlefield: boolean };
  /** Counters last held while this card was a permanent, for death-triggered effects. */
  rememberedCounters?: Record<string, number>;
  /**
   * The battlefield object this card was until it moved here (CR 400.7e): an ability that
   * triggered on that permanent leaving can find this new object, and only this one. A later
   * zone change makes a new object without the link.
   */
  leftBattlefieldObjectId?: ObjectId;
  /** 903.9a flag — see `EnginePermanent.commanderSbaPending`. */
  commanderSbaPending?: boolean;
  /**
   * Exiled face down (CR 406.3): foretold, hideaway and similar. Only its owner may see it, and
   * a later zone change makes a new object without the flag.
   */
  exiledFaceDown?: true;
  /** For cards exiled by Hideaway (Spinerock Knoll, Mosswort Bridge). */
  attachedToCardId?: string;
  /**
   * The permanent object whose Hideaway exiled this card (CR 607.2a): a later incarnation of the
   * same card is a different object, with its own linked card.
   */
  attachedToObjectId?: ObjectId;
  /** For Adventure cards in exile (CR 715.3d). */
  onAdventure?: boolean;
  /**
   * "Until end of turn, you may cast spells from among those exiled cards" (Dream Pillager) —
   * which player may cast this exiled card, and only until the cleanup step clears the grant.
   */
  playableUntilEotBy?: PlayerId;
  /**
   * "Until the end of your next turn" (Reckless Impulse): cleanup keeps the `playableUntilEotBy`
   * grant until a cleanup in a later turn of `playerId` than `grantedTurn`.
   */
  playableThroughNextTurn?: { playerId: PlayerId; grantedTurn: number; onlyThen?: true };
  /** With `playableUntilEotBy`: it is cast without paying its mana cost (Mind's Desire). */
  playableFree?: true;
  /**
   * With `playableFree`: "pay life equal to its mana value rather than pay its mana cost" (Inside
   * Information, CR 118.9).
   */
  playableForLife?: true;
  /**
   * "For each nonland card type, you may cast a spell of that type from among the exiled cards"
   * (Aminatou's Augury): the group whose permissions this card shares (`castsByType`).
   */
  playableOneOfType?: string;
  /** Only a spell of one of these types counts for that group, and only the first (Chiss-Goria). */
  playableOnceAs?: string;
  /** "It has affinity for artifacts" once cast that way (Chiss-Goria). */
  castWithAffinity?: string;
  /** "That copy costs {2} less to cast" (God-Eternal Kefnet). */
  castForLess?: number;
  /** "Each land played this way enters tapped" (Lightstall Inquisitor). */
  playedTapped?: true;
  /** "When you cast a spell this way" (The Ruinous Powers), for the player who may play it. */
  whenCastThisWay?: {
    ability: Ability;
    controllerId: PlayerId;
    sourceCardId: CardId;
    sourceOracleId: OracleId;
    sourceName: string;
  };
  /** "Until your next end step" (Haste Magic): the grant ends as that player's end step begins. */
  playableUntilEndStepOf?: PlayerId;
  /** A temporary cast permission never permits playing a land face. */
  castOnlyUntilEot?: true;
  /** Grenzo: only mana spent casting this exact exiled object receives this permission. */
  spendAsAnyColorUntilEot?: true;
  /**
   * "You may cast that card for as long as it remains exiled" (Gonti, Thief of Sanity, Praetor's
   * Grasp): the `playableUntilEotBy` / `castOnlyUntilEot` grant is not cleared at cleanup; it
   * lasts while this exile object exists (a zone change makes a new object without it).
   */
  playableWhileExiled?: true;
  /** "Mana of any type can be spent to cast that spell" (Gonti): every pip may be paid by any mana. */
  spendAsAnyTypeWhileExiled?: true;
  /**
   * Who may look at this face-down exiled card (CR 406.3): the player allowed to play it. When
   * set, its owner may not look unless named here.
   */
  faceDownVisibleTo?: PlayerId[];
  /** Rebound's one-shot permission to cast this card from exile at the next upkeep. */
  reboundCastBy?: PlayerId;
  /**
   * Time counters on this card in exile. A card with suspend, in exile, with a time counter on it
   * is suspended (CR 702.62b); a new object after a zone change has none (CR 400.7).
   */
  /**
   * "If it doesn't have suspend, it gains suspend" (Delay, Suspend): this exiled object has
   * suspend for as long as it stays this object (CR 702.62b), so its time counters come off at
   * its owner's upkeep and it may be played when the last one is removed.
   */
  gainedSuspend?: true;
  timeCounters?: number;
  /** Other counters on this card in exile: "put a hit counter on that card" (Etrata). */
  exileCounters?: Record<string, number>;
  /** Power Pack replaces only a move from the spell’s stack object to a graveyard. */
  exileIfGraveyardFromStack?: true;
  /**
   * Foretold (CR 702.143a): exiled face down on turn `turn`, castable by its owner on a later
   * turn for `cost`, which it keeps even if the effect that granted foretell is gone (Dream
   * Devourer). Hidden from every other player until it is cast.
   */
  foretold?: { turn: number; cost: import('../mana/cost').ParsedManaCost };
  /** The turn its owner discarded this graveyard card (mayhem, CR 702.187b). */
  discardedTurn?: number;
  /** The turn a warp ability exiled it: castable by its owner on a later turn (CR 702.185a). */
  warpedTurn?: number;
  /** A public exile incarnation plotted by an effect (CR 702.170c–d). */
  plottedTurn?: number;
  /** Airbent: for as long as it stays exiled, its owner may cast it for {2} (CR 701.65a). */
  airbent?: true;
  /** With `airbent`: cast without paying its mana cost instead (Release to the Wind). */
  airbentFree?: true;
  /** A spell cast from here by an opponent of this player costs that much more (Soul Partition). */
  castTax?: { controllerId: PlayerId; amount: number };
}

/** The keywords that change how a source's damage is dealt (CR 702.2, 702.15, 702.90). */
export type DamageKeyword = 'deathtouch' | 'lifelink' | 'infect' | 'wither';

/** What a ninjutsu cost recorded for its ability to put the card onto the battlefield attacking. */
export interface NinjutsuEntry extends AttackedDefender {
  cardObjectId: ObjectId;
}

/** The player, and the planeswalker if any, a returned attacker was attacking. */
export interface AttackedDefender {
  defenderId: PlayerId;
  planeswalkerId: ObjectId | null;
}

export interface EngineStackObject extends StackObject {
  /** This triggered ability before its targets' X was read (`Ability.targetsX`). */
  unboundAbility?: Ability;
  giftRecipientId?: PlayerId;
  /** Addendum (Unbreakable Formation): cast during a main phase of its caster's own turn. */
  castDuringOwnMainPhase?: true;
  /** Its caster controlled what its `controlledAsYouCast` condition names (Faerie Fencing). */
  controlledAsCast?: true;
  /** Cast for an alternative cost printed on it: "if the {1}{B} cost was paid" (Baleful Mastery). */
  ownAlternativeCostPaid?: true;
  /** Last known rules facts of this ability's source incarnation. */
  sourceFacts?: ObjectFacts;
  /**
   * The source permanent's transform count as this activated or (non-delayed) triggered ability
   * was put on the stack: it transforms its source only if that has not changed (CR 701.27f).
   */
  sourceTransformations?: number;
  /** Internal CR 601 proposal; never triggers a cast until payment finalizes. */
  castInProgress?: true;
  /** Selected characteristics on the stack; copies retain these without changing physical card data. */
  spellDefinition?: CardDefinition;
  /** The card object being cast, for spells (moves to its destination on resolution). */
  card: EngineCardObject | null;
  /** The ability being resolved (spell or triggered) — drives the executor and fizzle. */
  ability: Ability | null;
  /** Oracle id of the source, for definition lookup. */
  sourceOracleId: OracleId;
  /** Stable card id of the source (commander damage / identity tracking). */
  sourceCardId: CardId;
  /** True when the "spell" is a commander cast from the command zone. */
  isCommanderCast: boolean;
  /**
   * The source's colors as this ability was put on the stack — last known information for
   * protection (CR 702.16) once the source has left the battlefield, where its printed colors
   * could be wrong (a red permanent made colorless).
   */
  sourceColors?: Color[];
  /**
   * The source's damage keywords (deathtouch, lifelink, infect) immediately before it left the
   * battlefield, recorded as it leaves and only when it had any — last known information for
   * damage it deals afterwards (Mordant Dragon's trigger, CR 113.7a).
   */
  sourceDamageKeywords?: DamageKeyword[];
  /** Kind of alternative cast used, if any (overload, adventure, omen). */
  alternativeCastKind?:
    | 'overload'
    | 'adventure'
    | 'omen'
    | 'mdfc'
    | 'nonMana'
    | 'energy'
    | 'commanderFree'
    | 'faceDown'
    | 'bestow'
    | 'split'
    | 'libraryTopLife';
  altIndex?: number;
  /** Triggered abilities: the object whose event fired this — the `'triggerObject'` referent. */
  triggerObjectCardId?: CardId;
  /** Numbers the firing event contributed (count, damage, spell mana value). */
  triggerScope?: TriggerScope;
  /** Kicker announcement state retained while the spell is on the stack. */
  wasKicked?: boolean;
  kicked?: boolean;
  optionalCostCounts?: Partial<
    Record<'kicker' | 'squad' | 'offspring' | 'replicate' | 'buyback', number>
  >;
  /** The X announced when this spell was cast (CR 601.2b), for its own effects to read. */
  announcedX?: number;
  /**
   * Chosen ids for a variable-count target slot (`TargetSpec.count`), keyed by slot index —
   * "up to two other targets" (Drakuseth), "any number of … target creatures" (Ureni). A
   * single-target slot's choice lives in the inherited `targets` array at its own index
   * instead; a slot that can hold zero, one, or several objects has nothing sensible to put
   * there.
   */
  countTargets?: Record<number, ObjectId[]>;
  /**
   * The per-target division of a `dealDamageDivided` effect's total, decided at announcement
   * alongside the count-slot's targets (CR 601.2d) and replayed identically at resolution —
   * keyed by object id rather than slot, since one ability carries at most one divided effect
   * in every card this engine reads today.
   */
  divisionAmounts?: Record<ObjectId, number>;
  grantHasteOnResolution?: boolean | 'permanent';
  /** A copy that gains haste and is sacrificed at the end step: whose (Nalfeshnee, Mizzix). */
  fleeting?: 'endStep' | 'yourEndStep';
  /**
   * When that haste began, if before the permanent enters: mana's "it gains haste" (Hall of the
   * Bandit Lord) starts as the mana is spent (CR 613.7), so a later ability loss still beats it.
   */
  hasteTimestamp?: number;
  /**
   * A creature spell cast with suspend (CR 702.62a): the permanent it becomes has haste for as
   * long as it stays that object. (Haste ends at a control change in the rules; this engine
   * keeps it on the object.)
   */
  suspendHaste?: true;
  /**
   * Ninjutsu (CR 702.49): the card object revealed in hand, and the player and planeswalker the
   * returned unblocked attacker was attacking when the cost was paid (CR 702.49c).
   */
  ninjutsu?: NinjutsuEntry;
  /** How many casualty costs were paid (CR 702.153a): each one copies the spell as it's cast. */
  casualtyPaid?: number;
  /** What the permanent this spell becomes has gained (Serra Paragon, The Eighth Doctor). */
  permanentGains?: NonNullable<Extract<RuleStatic, { kind: 'playFromZone' }>['permanentGains']>;
  /** What it gains as it enters, until that player's next turn (Jade Orb of Dragonkind). */
  gainsUntilNextTurn?: { keyword: KeywordAbility; playerId: PlayerId }[];
  /** Counters its creature enters with (`castFromZone.creatureSpellGets`). */
  entersWithCounters?: Record<string, number>;
  /** The original hand-cast carried Rebound and should be exiled after resolving. */
  reboundPending?: boolean;
  /**
   * A copy of a permanent spell (Replicate on an Aura): it has no card, and becomes a token
   * permanent as it resolves (CR 608.3f, 707.10f) whose `cardId` is this object's
   * `sourceCardId` and whose definition is `sourceOracleId`'s.
   */
  permanentSpellCopy?: { oracleText: string; manaCost: string | null };
  /** Flashback/Escape-style casts exile the spell after resolution or fizzle. */
  exileOnResolution?: boolean;
  /** Cipher: the creature its card is encoded on once exiled (CR 702.99a). */
  encodeOn?: ObjectId;
  /** Feather: exiled as it resolves, then returned to hand by this player's delayed trigger. */
  returnsAfterResolving?: { controllerId: PlayerId; cardId: CardId; oracleId: OracleId };
  /** Torgal: counters the permanent also enters with, counted as it enters. */
  entersWithMore?: {
    counter: string;
    count: import('../cards/value').Value;
    controllerId: PlayerId;
    sourceCardId: CardId;
  }[];
  /** An effect made this spell uncounterable (Vexing Shusher, Mistrise Village). */
  cantBeCountered?: true;
  /** This spell was announced for its Escape cost. */
  escaped?: boolean;
  /** This spell was announced for its Dash cost (CR 702.109a). */
  dashed?: boolean;
  /** This spell was announced for its Evoke cost (CR 702.74a). */
  evoked?: boolean;
  /** Cast for its Impending cost (CR 702.176a). */
  impended?: true;
  /** This spell was announced for its Warp cost (CR 702.185a). */
  warped?: true;
  /** What the creature returned for its Sneak cost was attacking (CR 702.190b). */
  sneakAttack?: AttackedDefender;
}

export interface EngineEmblem {
  id: string;
  name: string;
  controllerId: PlayerId;
  abilities: Ability[];
  /** Static abilities that affect the battlefield from the command zone (CR 114.4). */
  staticEffects?: StaticEffect[];
  /** "Instant and sorcery cards in your graveyard have retrace" (Wrenn and Six). */
  ruleStatics?: RuleStatic[];
  /** When the emblem was created (CR 613.7), set with `staticEffects`. */
  timestamp?: number;
  /**
   * "Whenever you gain life this turn, …" (Vizkopa Guildmage): not a real emblem but a delayed
   * triggered ability that can trigger any number of times until the cleanup step (CR 603.7b).
   * Its source is the source of the ability that made it (CR 603.7d-e), kept here. A rule for
   * the turn ("you may cast creature spells this turn as though they had flash") is held the same way.
   */
  thisTurn?: {
    sourceCardId: CardId;
    sourceObjectId?: string;
    sourceOracleId: OracleId;
    /** It ends as its controller's next turn begins instead (Don't Move). */
    untilYourNextTurn?: true;
  };
}
/** What "skips their next …" can name. */
export type SkippedPart = 'untapStep' | 'drawStep' | 'mainPhase' | 'combatPhase' | 'turn';

export interface EnginePlayerState extends PlayerState {
  /**
   * Land plays added this turn by a one-shot effect ("you may play an additional land this
   * turn", CR 305.2), for the turn numbered `turn`; a later turn ignores it.
   */
  additionalLandPlays?: { turn: number; count: number };
  /** "You have no maximum hand size for the rest of the game" (Ancient Silver Dragon). */
  noMaximumHandSizeForRestOfGame?: true;
  /** "You have no maximum hand size until your next turn" (Enter the Infinite). */
  noMaximumHandSizeUntilNextTurn?: true;
  /** An effect said this player wins the game (CR 104.2b), so nothing can make them lose it. */
  wonGame?: true;
  /** How many times the Ring has tempted this player (CR 701.54c); absent before the first. */
  ringTemptations?: number;
  /**
   * The dungeon card this player owns in the command zone (CR 309): its name, the room their
   * venture marker is on, and the id its room abilities have as their source.
   */
  dungeon?: { id: string; name: string; room: string };
  /** Face-down permanents of others this player looked at (Spy Network); see `knownHandCards`. */
  knownFaceDownIds?: ObjectId[];
  /**
   * Cards this player saw in another player's hand with "look at target player's hand"
   * (CR 402.3). An entry stays true only while that owner's hand still holds that object id:
   * a card that leaves the hand becomes a new object (CR 400.7), so the knowledge is the hand as
   * it was at the look, never later draws. Created on the first look, so it is absent otherwise.
   */
  knownHandCards?: { owner: PlayerId; objectId: ObjectId }[];
  /**
   * Library cards this player looked at with "look at the top card of target player's library":
   * each is known only while it is still that library's top card, and forgotten in a shuffle.
   */
  knownLibraryTops?: { owner: PlayerId; objectId: ObjectId }[];
  hand: EngineCardObject[];
  library: EngineCardObject[];
  graveyard: EngineCardObject[];
  commandZone: EngineCardObject[];
  companion: EngineCardObject | null;
  /** Player-owned emblems are neither permanents nor cards and cannot change zones. */
  emblems: EngineEmblem[];
  /**
   * The authoritative mana pool (CR 106.4) — one entry per mana, because two mana of the same
   * color stop being interchangeable once one carries a CR 106.6 restriction, a spend trigger,
   * or an exemption from the end-of-step drain.
   *
   * The inherited `manaPool` is the per-symbol count SUMMARY of this, which is all the
   * `PlayerView`, the spectator projection and the web app need. `mana/pool.ts` is the only
   * module that writes either, so the two cannot drift.
   */
  manaEntries: ManaEntry[];
  /** How many upkeeps this player has begun, for "since the beginning of your last upkeep". */
  upkeepsBegun?: number;
  /** Energy counters a player has (CR 122.8). */
  energy: number;
  /** Named global counters tracked by cards and exposed to player-facing views. */
  counters: Record<string, number>;
  /** Stable card ids of this player's commander(s). */
  commanderCardIds: CardId[];
  /**
   * Commander names by card id, fixed at game creation. A commander leaves the game with its
   * eliminated owner (CR 800.4a), so it cannot be named by searching the zones.
   */
  commanderNames: Record<CardId, string>;
  /**
   * Union of this player's commanders' color identities, fixed at game creation. Color identity
   * is a characteristic of the card, not of its current zone (CR 903.4), so it must not be read
   * from wherever the commander happens to be now.
   */
  commanderColorIdentity: Color[];
  /** Set when a draw was attempted from an empty library (loss at next SBA check). */
  attemptedDrawFromEmptyLibrary: boolean;
  /** Number of cards this player has drawn during the current turn. */
  cardsDrawnThisTurn: number;
  /**
   * Cards drawn since this player's own draw step began (CR 504.1). Distinct from
   * `cardsDrawnThisTurn`, which spans the whole game turn: "except the first one they draw in
   * each of their draw steps" (Orcish Bowmasters, Notion Thief) exempts exactly one draw, and
   * only the one taken in that player's own draw step.
   */
  cardsDrawnThisDrawStep: number;
  /**
   * Draws this turn that happened or were replaced, for "the first time you would draw a card each
   * turn" (Scion of Halaster), and those of them that weren't the first card of this player's own
   * draw step (Reed Richards). Absent for none.
   */
  drawEventsThisTurn?: { all: number; afterDrawStepFirst: number };
  /** Replacements of this player's next draws this turn, one draw each (Words of Waste). */
  nextDrawsReplaced?: {
    id: string;
    source: { id: ObjectId; cardId: string; name: string; oracleId: OracleId };
    instead: Effect[];
  }[];
  /** Number of spells this player has cast during the current turn. */
  spellsCastThisTurn: number;
  /** Of those, the ones that were not creature spells ("you've cast a noncreature spell"). */
  noncreatureSpellsCastThisTurn: number;
  /** Discard actions this turn, irrespective of a replacement's destination. */
  discardedCardsThisTurn?: number;
  /** The cards this player cycled this turn (Valiant Rescuer's "for the first time"). */
  cycledThisTurn?: CardId[];
  /**
   * Those spells in cast order, by their characteristics as cast: "your fourth noncreature spell
   * each turn" (The Fantasticar), "the total mana value of other spells you've cast this turn"
   * (Call Forth the Tempest), "colors among … spells you've cast this turn" (First Family).
   * Cleared at the start of each turn.
   */
  spellsCastThisTurnRecords?: CastSpellRecord[];
  /** How many spells of each name this player has cast this game (Approach of the Second Sun). */
  spellsCastThisGame?: Record<string, number>;
  /** How many cards of each name this player has cycled this game (Yidaro). */
  cycledThisGame?: Record<string, number>;
  /** Names of spells this player has resolved this game, for Paradigm (CR 702.192). */
  resolvedSpellNames?: string[];
  /** Muldrotha-style graveyard play uses, keyed by the permanent type spent. */
  playFromZoneTypeUsesThisTurn: Record<string, number>;
  mulligansTaken: number;
  /** The player's decklist (oracle ids) — contents only; feeds the PlayerView. */
  decklistOracleIds: OracleId[];
  /** True once the companion has been moved to hand (once per game). */
  companionMovedToHand: boolean;
  /** True when player chose "Pass and yield until end of turn". */
  yieldUntilEndOfTurn?: boolean;
  /** Oracle IDs of triggered abilities the player has chosen to "Yield to this ability". */
  yieldedAbilities?: OracleId[];
  /**
   * Offer this player's mana abilities as priority actions (`mana/manual.ts`, ADR 0030). Set at
   * game creation for human seats; bots leave payment to the engine and never see them.
   */
  manualMana?: boolean;
}

/** An until-end-of-turn continuous effect (the Phase 2 subset of CR 613). */
export interface UntilEotEffect extends ContinuousEffect {
  /** Omitted means cleanup removes it; permanent supports one-shot type-changing effects. */
  duration?: 'permanent' | 'untilNextTurn';
  /** When a `duration: 'untilNextTurn'` effect ends (Sylvan Awakening). */
  expires?: EffectExpiry;
  /** `changeCharacteristics`: its layer operations, amounts already fixed unless `live`. */
  changes?: CharacteristicChange[];
  /**
   * The permanents this effect applies to, fixed when the spell or ability that created it
   * resolved (CR 611.2c) and never recomputed. A single-target pump is the one-element case;
   * "creatures you control get +3/+3" snapshots the set that existed at resolution, so a
   * creature entering afterwards is not pumped and one that leaves and returns is not either.
   */
  targetCardIds: CardId[];
  /**
   * The exact objects, for an effect that outlives the turn (Hunting Wilds' animated Forests):
   * a card that leaves and returns is a new object the effect never applied to (CR 400.7). The
   * departing object keeps the effect, so last-known information still sees it (a dying
   * animated Forest is a creature dying).
   */
  targetObjectIds?: ObjectId[];
  /** It ends once its permanent has none of these counters (Minas Morgul). */
  whileCounter?: string;
  /** It ends once this object isn't on the battlefield (The Wondrous Wasp). */
  whileSourceObjectId?: ObjectId;
  /** With it, "for as long as you control ~" (Aegis Angel): this player must control the source. */
  whileSourceControllerId?: PlayerId;
  kind:
    | 'ptDelta'
    | 'grantKeyword'
    | 'grantProtection'
    | 'grantHexproofFrom'
    | 'denyKeywords'
    | 'loseKeywords'
    | 'rewrite'
    | 'grantAbility'
    | 'cantBeBlocked'
    | 'combatRule'
    | 'becomeCreature'
    | 'changeCharacteristics'
    | 'addTypes'
    | 'grantActivatedAbility'
    | 'grantManaAbility';
  power?: number;
  toughness?: number;
  /** `combatRule`: what combat reads for the affected creatures until end of turn. */
  combatRule?: 'damageByToughness' | 'ignoreDefender';
  /**
   * `combatRule` for a class of creatures. It changes the rules rather than any characteristic, so
   * it also covers creatures that match only later in the turn (CR 611.2c).
   */
  combatRuleFor?: { selector: Selector; sourceCardId: CardId; controllerId: PlayerId };
  keyword?: KeywordAbility;
  /**
   * "…gain protection from each color until end of turn" (Akroma's Will). Protection is not a
   * `KeywordAbility` — it carries an argument — so it needs its own field and its own layer-6
   * op (`addProtection`) rather than riding on `keyword`.
   */
  protectionFrom?: ProtectionQuality[];
  /** "Hexproof from blue and from black until end of turn" (Veil of Summer). */
  hexproofFrom?: Color[];
  /** Keywords the affected permanents lose and can't have (`denyKeywords`, Arcane Lighthouse). */
  deniedKeywords?: KeywordAbility[];
  /** Keywords the affected permanents lose until end of turn (`loseKeywords`, Shadowspear). */
  lostKeywords?: KeywordAbility[];
  /** `rewrite`: "loses all abilities and becomes a blue Frog with base P/T 1/1" (Turn to Frog). */
  rewrite?: {
    loseAbilities?: true;
    creatureTypes?: string[];
    colors?: Color[];
    power?: number;
    toughness?: number;
  };
  ability?: Ability;
  /** `grantActivatedAbility` / `grantManaAbility`: "This Saga gains '{T}: Add {C}.'" */
  activatedAbility?: ActivatedAbility;
  manaAbility?: ManaAbilitySpec;
  /** `addTypes`: "They're artifacts in addition to their other types" (layer 4). */
  addTypes?: string[];
  /** `addTypes` too: "it becomes an Orc in addition to its other types" (amass, layer 4). */
  addSubtypes?: string[];
  /**
   * "Becomes a 4/4 red and green Dragon artifact creature with flying until end of turn"
   * (Atarka Monument, Sarkhan's +1) — a type-changing CDA-shaped grant, distinct from
   * `ptDelta` (always sublayer 7d MODIFY, never a 7b SET) and from a single `grantKeyword`
   * (this can add several at once).
   */
  becomeCreature?: {
    addSubtypes: string[];
    power: number;
    toughness: number;
    addKeywords: KeywordAbility[];
    setColors?: Color[];
    /** See `Effect.becomeCreatureUntilEot.replaceTypes` — full type-line replacement, not add. */
    replaceTypes?: string[];
    /** Set alongside `replaceTypes`, added otherwise. */
    supertypes?: string[];
  };
  /** It ends as the permanent is turned face up (Yedora, Cybership). */
  whileFaceDown?: true;
  /** Timestamp assigned on creation (CR 613.7 within-layer ordering). */
  timestamp: number;
}

/** Per-combat bookkeeping, reset every combat phase. */
export interface CombatState {
  /** The players being attacked this combat (defending players). */
  defendingPlayers: PlayerId[];
}

/** A triggered ability that has triggered but is not yet on the stack (CR 603.3b). */
export interface PendingTrigger {
  /** The instruction whose event fired an aggregate trigger, so the rest of that event joins it. */
  instructionNum?: number;
  /** `putsCounters`: what the counters were put on; more of the same event joins this trigger. */
  countersPutOn?: string;
  sourceFacts?: ObjectFacts;
  /** Battlefield incarnation that generated the trigger, retained after it leaves. */
  sourceObjectId?: ObjectId;
  /** The source's colors as it left before this went on the stack (CR 113.7a). */
  sourceColors?: Color[];
  /** The source's damage keywords as it left before this went on the stack (CR 113.7a). */
  sourceDamageKeywords?: DamageKeyword[];
  controllerId: PlayerId;
  sourceCardId: CardId;
  sourceOracleId: OracleId;
  sourceName: string;
  ability: Ability;
  /**
   * The object whose event fired this trigger — the attacking Dragon, the creature that
   * entered. Absent for `self` and step triggers, where the source IS the object. Effects
   * reference it with `target: 'triggerObject'`.
   *
   * For an aggregate trigger this is the FIRST matching object. That is deliberate: aggregate
   * text ("one or more Dragons … draw that many cards") never says "it", so a single referent is
   * enough, and picking one keeps `EffectRef` from needing a set form.
   */
  triggerObjectCardId?: CardId;
  /**
   * A permanent entering caused this: the abilities that trigger because it triggered (Strict
   * Proctor), put on the stack above it (CR 603.3b).
   */
  watchedBy?: PendingTrigger[];
  /**
   * Numbers only the event knows — how many objects matched, how much damage was dealt, the
   * mana value of the spell cast. Captured here because the event is over by the time the
   * trigger resolves, so these cannot be re-derived from the board.
   */
  scope?: TriggerScope;
}

export interface DelayedTrigger {
  id: string;
  sourceCardId: CardId;
  sourceOracleId: OracleId;
  controllerId: PlayerId;
  targetId?: CardId;
  /** With `sameObject`, the remembered object's id, so a new object of that card never matches. */
  targetObjectId?: ObjectId;
  when: TriggerWhen;
  ability: Ability;
  /**
   * `'endStep'`/`'cleanup'` are step- and turn-scoped: the trigger is swept when that boundary
   * passes, whether or not it fired. `'onFire'` is the opposite — it survives every cleanup and
   * is removed only once it has fired, which is what a delayed trigger waiting for a LATER turn
   * (Rebound's "at the beginning of your next upkeep") needs.
   */
  expiry: 'endStep' | 'cleanup' | 'onFire' | 'permanent';
  /** Only a permanent the trigger's controller owns: "put into your graveyard" (Saffi). */
  ownedByYou?: true;
  /** "Whenever a creature you control dealt damage this way dies" (Reckless Blaze): as it dies. */
  controlledByYou?: true;
  /** A `leavesBattlefield` trigger: only a permanent that went to this zone. */
  leavesTo?: 'exile';
  /** Player affected by/deciding the delayed effect, independent of controller and step owner. */
  affectedPlayerId?: PlayerId;
  /**
   * `'you'` restricts firing to the controller's own step. Without it a `when: 'upkeep'` delayed
   * trigger fires at the next matching step in turn order, whoever's it is — right for "the next
   * turn's upkeep" or "the next end step", wrong for "your next upkeep".
   */
  player?: 'you';
  /** Fires only in this player's step: "at the beginning of their next upkeep" (Phytotitan). */
  stepPlayerId?: PlayerId;
  /** A `castsSpell` delayed trigger: only its controller's spells matching this filter. */
  castFilter?: Selector;
  /** A `castsSpell` delayed trigger that a loyalty ability its controller activates fires too. */
  orLoyaltyAbility?: Ability;
  /** Removed as soon as it fires ("when you NEXT cast"), whatever its expiry. */
  once?: true;
  /** Fires only during the extra turn with this id (`GameState.currentExtraTurnId`). */
  extraTurnId?: string;
}

/** "Prevent all damage that would be dealt to you this turn" and its relatives (CR 615). */
export interface DamageShield {
  id: string;
  /** Its player gains life equal to the damage it prevents (Chant of Vitu-Ghazi). */
  gainsLife?: true;
  /** The permanent it covers gets that many of these counters instead (Gatta and Luzzu). */
  intoCounters?: string;
  /** "When damage is prevented this way" (New Way Forward), only from creatures if so noted. */
  thenTrigger?: { ability: Ability; onlyFromCreatures: boolean };
  /** The spell or ability that created it, as last known information. */
  effectSource: import('../effects/resolve').EffectSource;
  /** The player whose damage it prevents; absent for a shield on one permanent (`object`). */
  playerId?: PlayerId;
  /**
   * A shield on one permanent, by object id (Delirium): damage dealt to it, by it, or both. It
   * stops covering the permanent when it leaves, since a new object is not the same one (CR 400.7).
   */
  object?: { id: ObjectId; dealtTo: boolean; dealtBy: boolean };
  /** Only combat damage is prevented. */
  combatOnly?: true;
  /**
   * Only damage from this one object: a permanent or a spell on the stack, by its object id. A
   * source that changes zones is a new object and no longer matches (CR 400.7).
   */
  sourceObjectId?: ObjectId;
  /** "The next time ... would deal damage": removed as soon as it prevents damage. */
  oneShot?: true;
  /** "Prevent the next N damage": how much of it this shield can still prevent. */
  remaining?: number;
  /** "Prevent half that damage, rounded down" (Dark Sphere). */
  half?: true;
  /** Only damage from a source of one of these colors as the damage would be dealt. */
  sourceColors?: Color[];
  /** Also covers damage to planeswalkers its player controls, checked as the damage would be dealt. */
  andPlaneswalkersTheyControl?: true;
  /** Only damage from sources that this player does not control, checked as it would be dealt. */
  sourceNotControlledBy?: PlayerId;
  /**
   * "If damage is prevented this way, <the effect source> deals that much damage to ...": to that
   * source's controller, or (Comeuppance) to the source itself when it is a creature as the damage
   * would be dealt and otherwise to its controller.
   */
  reflect?: 'toSourceController' | 'toSourceCreatureElseController';
  /**
   * An area shield (Safe Passage, Ethereal Haze): also covers damage to every permanent this
   * selector matches as the damage would be dealt, read with `controllerId` as "you".
   */
  recipientFilter?: import('../cards/selector').Selector;
  /** Covers damage to every player and permanent ("prevent all damage that would be dealt by"). */
  anyRecipient?: true;
  /** Only damage from a source this selector matches as the damage would be dealt. */
  sourceFilter?: import('../cards/selector').Selector;
  /** "… other than target creature": damage from this object is not prevented. */
  exceptSourceObjectId?: ObjectId;
  /** Whose "you" the selectors read: the controller of the spell that made the shield. */
  controllerId?: PlayerId;
}

/** Damage an effect owes because it prevented damage, dealt right after the prevented event. */
export interface DamageReflection {
  effectSource: import('../effects/resolve').EffectSource;
  /** A player or a permanent (object id) to deal the damage to. */
  toId: string;
  amount: number;
  /**
   * The (shield, recipient, amount) steps that led here from the original damage event. A step
   * that repeats is a mandatory loop with no choice in it (CR 104.4b).
   */
  chain: string[];
}

export interface EngineState extends GameState {
  players: EnginePlayerState[];
  battlefield: EnginePermanent[];
  exile: EngineCardObject[];
  stack: EngineStackObject[];
  effects: UntilEotEffect[];
  gameId: GameId;
  /** Monotonic counters for deterministic id assignment. */
  nextObjectNum: number;
  nextEventSequence: number;
  nextDecisionNum: number;
  /** Monotonic timestamp for continuous-effect ordering (CR 613.7). */
  nextTimestamp: number;
  /** Which instruction is being followed: what one of them does happens at once (`coalesceTrigger`). */
  instructionNum?: number;
  /** Ordinal main phase begun this turn, including extra main phases. */
  mainPhasesStartedThisTurn?: number;
  combat: CombatState | null;
  /**
   * Board states for action-by-action replay, keyed by the `GameEvent.sequence` they are the
   * *result* of. Populated only for events the spectator log renders, and drained by the
   * server (`Engine.drainSpectatorSnapshots`) so a long game does not retain every board.
   */
  sequenceSnapshots?: Map<number, import('@mtg/shared').SpectatorState>;
  /** The loggable event still owed a snapshot — see `settleSpectatorSnapshot`. */
  pendingSnapshotSequence?: number | null;
  /** Fixed seating (never mutated) — `turnOrder` shrinks as players are eliminated. */
  seating: PlayerId[];
  /** The player whose turn it is, tracked by id (survives turnOrder mutation). */
  currentTurnPlayer: PlayerId;
  /** Triggers waiting to be put on the stack at the next priority checkpoint (CR 603.3b). */
  pendingTriggers: PendingTrigger[];
  /** An effect is ending the turn (CR 724.1): set as it resolves, cleared before the cleanup step. */
  turnEnding?: true;
  delayedTriggers: DelayedTrigger[];
  /**
   * Controllers of a permanent dealt excess damage THIS TURN (Rith, Liberated Primeval) — the
   * amount by which a single hit exceeded what was needed to reduce it to 0 toughness. Reset at
   * the next untap step (CR 514.2 doesn't clear this; it is turn-scoped, not step-scoped).
   */
  excessDamageControllerIds: PlayerId[];
  /** Total damage dealt to each player THIS TURN (Spinerock Knoll). Reset at untap step. */
  damageDealtToPlayersThisTurn: Record<PlayerId, number>;
  /**
   * Life each player lost THIS TURN, summed over every loss (CR 119.3), damage included
   * (CR 120.3). A player with no entry lost none. Reset at the untap step.
   */
  lifeLostThisTurn: Record<PlayerId, number>;
  /** What `lifeLostThisTurn` held as the previous turn ended ("lost life last turn"). */
  lifeLostLastTurn?: Record<PlayerId, number>;
  /** How many combat phases have begun this turn. */
  combatPhasesThisTurn?: number;
  /** Upkeep steps begun this turn: "enchanted player's first upkeep each turn" (Paradox Haze). */
  upkeepsThisTurn?: number;
  /** Upkeep steps still to come right after this one, or after the untap step (CR 500.8). */
  additionalUpkeeps?: number;
  /** The players each player attacked on their latest turn, and on the one before (O-Kagachi). */
  attackedOnOwnTurns?: Record<PlayerId, { latest: PlayerId[]; before: PlayerId[] }>;
  /** The creatures declared as attackers in a combat, still there or not (Tolsimir). */
  declaredAttackers?: { combatId: string | undefined; attackerIds: ObjectId[] };
  /** Which creature attacked whom in each player's latest combat, and the one before (Territorial Hellkite). */
  combatAttacks?: Record<PlayerId, { latest: CombatAttack[]; before: CombatAttack[] }>;
  /** End steps begun this turn: "the first end step of the turn" (Y'shtola Rhul). */
  endStepsThisTurn?: number;
  /** End steps still to come right after this one (CR 500.8). */
  additionalEndSteps?: number;
  /** Life each player gained this turn, summed over every gain event (CR 119.10). */
  lifeGainedThisTurn: Record<PlayerId, number>;
  /** Whether each player has created a token THIS TURN (Idol of Oblivion). Reset at untap step. */
  createdTokenThisTurn: Record<PlayerId, boolean>;
  /** Players who put a counter on a creature this turn (Lasting Tarfire). Reset at untap step. */
  putCounterOnCreatureThisTurn?: PlayerId[];
  /** Number of creatures put into graveyards this turn. */
  creaturesDiedThisTurn: number;
  /**
   * Players under whose control a modified creature (CR 700.9) died this turn (Intermediate
   * Chirography), judged by last-known information as it died. Reset at the start of each turn.
   */
  modifiedCreatureDiedThisTurn?: Record<PlayerId, true>;
  /**
   * Players who declared at least one attacking creature this turn ("if you attacked this
   * turn", Bloodsoaked Champion). Read only by activation restrictions, never by a continuous
   * effect, so the layer cache does not digest it. Reset at the start of each turn.
   */
  attackedThisTurnPlayers?: Record<PlayerId, true>;
  /** The creatures each player declared as attackers this turn, one entry per object. */
  attackersThisTurn?: Record<PlayerId, ObjectId[]>;
  /** What happened this turn for the "this turn" conditions (`turnHistory*`). Cleared at the start of each turn. */
  turnHistory?: TurnHistory;
  /** Each vote finished this turn, for "whenever players finish voting" (Grudge Keeper). */
  finishedVotes?: { voter: PlayerId; choice: string }[][];
  /**
   * "If this is the second time this ability has resolved this turn" (Rumor Gatherer): how many
   * times each counted ability has resolved this turn, keyed by the source's battlefield object
   * id and the ability's key. A source that changes zones is a new object with a fresh count
   * (CR 400.7). Cleared at the start of each turn.
   */
  abilityResolutionsThisTurn?: Record<string, number>;
  /**
   * "Do this only once each turn" (Cosmic Crucible): keys (source object id and action) of
   * once-each-turn actions already taken this turn. Cleared at the start of each turn.
   */
  onceEachTurnActionsTaken?: string[];
  /** Combat-damage replacement shields used by Darkness-style effects this turn. */
  combatDamagePrevention: {
    all: boolean;
    /** "That other creatures would deal" (Haze Frog): all of it but what this object deals. */
    exceptSources?: ObjectId[];
    /** "To you this combat" (Suppressor Skyguard): the combat it covers, by player. */
    duringCombat?: Record<PlayerId, string>;
    players: Record<PlayerId, boolean>;
    tokenSpecs?: Record<PlayerId, import('../cards/ability').TokenSpec>;
  };
  /**
   * Damage prevention shields created by resolving spells and abilities, oldest first, cleared as
   * the turn's "until end of turn" effects end (CR 514.2). Each is collected by the damage modifier
   * pipeline (`effects/damage-modifiers.ts`) for the damage it covers.
   */
  damageShields: DamageShield[];
  /** Reflections queued by prevention, drained by `flushDamageReflections` (transient). */
  damageReflections: DamageReflection[];
  /** Damage to this player and what `covers` matches is dealt to `toId` instead, this turn. */
  damageRedirections?: {
    id: string;
    source: string;
    sourceCardId: CardId;
    playerId: PlayerId;
    covers: Selector;
    toId: ObjectId;
  }[];
  /**
   * "The next time that source would deal damage this turn", doubled after a won flip and prevented
   * after a lost one (Desperate Gambit). `usedBy` names the damage event it applied to, so all the
   * damage dealt at that time is covered and nothing after it is.
   */
  gambledDamage?: {
    id: string;
    source: string;
    sourceObjectId: ObjectId;
    won: boolean;
    /** "Would deal combat damage" (Impulsive Maneuvers). */
    combatOnly?: true;
    usedBy?: string;
  }[];
  /** Life owed to players whose shield prevented damage, gained right after that event. */
  preventedLifeGain?: { playerId: PlayerId; amount: number }[];
  /** Counters owed to permanents whose shield prevented damage, put on them right after it too. */
  preventedCounters?: {
    objectId: ObjectId;
    counter: string;
    amount: number;
    source: import('../effects/resolve').EffectSource;
  }[];
  /** Who chooses how each player votes this turn: the last such effect (Illusion of Choice). */
  voteChooser?: PlayerId;
  /** "Until your next turn, you can't be attacked except by …" (Island Sanctuary). */
  attackedOnlyBy?: {
    playerId: PlayerId;
    sourceCardId: CardId;
    attackers: Selector;
    expires: EffectExpiry;
  }[];
  /** Damage to this player or a permanent they control is doubled (Lightning, Army of One). */
  doubledDamageTo?: { id: string; source: string; playerId: PlayerId; expires: EffectExpiry }[];
  /** The chain of the reflection being dealt right now, empty for an original damage event. */
  damageChain: string[];
  /** Players protected from dropping below 1 life until the end of the turn (Angel's Grace). */
  lifeFloorPlayers: Record<PlayerId, boolean>;
  /** The turn number during which each player can't lose the game (Angel's Grace, CR 104.3a). */
  cantLoseTurn?: Record<PlayerId, number>;
  spellsProhibitedTurn?: number;
  /** "Damage can't be prevented this turn" (Skullcrack): the turn it applies to (CR 615.12). */
  damageCantBePreventedTurn?: number;
  /** "Players can't gain life this turn" (Skullcrack): the turn it applies to (CR 119.7). */
  lifeGainProhibitedTurn?: number;
  /** Players who can't gain life for the rest of the game (Screaming Nemesis). */
  lifeGainProhibitedPlayers?: PlayerId[];
  /** The "legend rule" doesn't apply to this player's permanents until the turn ends. */
  legendRuleOffTurn?: Record<PlayerId, number>;
  /** Crafty Cutpurse: who takes the tokens their opponents would create, on that turn. */
  tokenTakers?: { playerId: PlayerId; turn: number }[];
  /** Players who can't cast spells this turn, by the turn it applies to (Silence). */
  spellsProhibitedPlayers?: Record<PlayerId, number>;
  /** The same for noncreature spells only (Permission Denied). */
  noncreatureSpellsProhibitedPlayers?: Record<PlayerId, number>;
  /** Players who can't cast noncreature spells until a player's next turn (Hope of Ghirapur). */
  noncreatureSpellBans?: { playerId: PlayerId; expires: EffectExpiry }[];
  /** "Players can't cast creature or planeswalker spells until the end of your next turn". */
  spellTypeBans?: { types: string[]; expires: EffectExpiry }[];
  /** "Can't cast spells with the same name as that creature until your next turn". */
  namedSpellBans?: { playerId: PlayerId; name: string; expires: EffectExpiry }[];
  /** Players whose next spell this turn can't be countered, by the turn it applies to. */
  nextSpellUncounterable?: Record<PlayerId, number>;
  /** "The next instant or sorcery spell you cast this turn can't be countered" (Overmaster). */
  nextMatchingSpellUncounterable?: {
    playerId: PlayerId;
    filter: import('../cards/selector').Selector;
    /** The permanent that spell becomes also enters with one of these (Savage Summoning). */
    withCounter?: string;
  }[];
  /**
   * "The next spell you cast this turn has convoke" (Wand of the Worldsoul): what each player's
   * next spell has. Used up as that spell becomes cast, and cleared at cleanup.
   */
  nextSpellPaymentAids?: Record<PlayerId, ('convoke' | 'improvise')[]>;
  playerHexproofTurn?: Record<PlayerId, number>;
  /**
   * The turn in which creatures each player controls can't be the targets of their opponents'
   * spells and abilities (Veilstone Amulet).
   */
  creaturesUntargetableTurn?: Record<PlayerId, number>;
  /** "Can't attack or block for as long as you control ~" (Possession Engine). */
  heldBack?: { objectId: ObjectId; sourceObjectId: ObjectId; playerId: PlayerId }[];
  /** How many untapped lands each player controlled as this turn began (Power Surge). */
  untappedLandsAtTurnStart?: Record<PlayerId, number>;
  /** "The next time you would lose the game this turn, instead …" (Stunning Reversal), oldest first. */
  gameLossReplacements?: { playerId: PlayerId; source: string; draw: number; life: number }[];
  /** "Hexproof from blue and from black until end of turn" (Veil of Summer), for these objects. */
  hexproofFromColors?: { playerId: PlayerId; colors: Color[] }[];
  /**
   * The turn number during which each player may cast spells as though they had flash (Borne
   * Upon a Wind, CR 601.3b). Ends with the turn's until-end-of-turn effects (CR 514.2).
   */
  flashPermissionTurn?: Record<PlayerId, number>;
  extraTurns?: PlayerId[];
  /**
   * How many of their next untap steps, combat phases and turns each player skips (CR 614.10).
   * Several effects add up (Brine Elemental's ruling), and one is used up only by a step, phase or
   * turn that would otherwise have begun.
   */
  skips?: Record<PlayerId, Partial<Record<SkippedPart, number>>>;
  /**
   * An id per queued extra turn, aligned with `extraTurns` (same order), so an effect can name
   * "that turn" (Final Fortune). Entries queued without an id leave the arrays unaligned, and
   * then no id is read.
   */
  extraTurnIds?: string[];
  /** Ids of extra turns whose untap step is skipped (Savor the Moment). */
  extraTurnsWithoutUntap?: string[];
  /** The id of the extra turn being taken now, if it was queued with one. */
  currentExtraTurnId?: string;
  phasedOut?: {
    permanent: EnginePermanent;
    phaseInPlayerId: PlayerId;
    /** "Until this enchantment leaves the battlefield" (Oubliette), not at an untap step. */
    untilSourceLeaves?: { sourceId: ObjectId; tap: boolean };
  }[];
  /** Fatespinner: each instance of that step or phase of the turn is skipped. */
  skippedThisTurn?: { playerId: PlayerId; part: SkippedPart; turn: number }[];
  playerProtectionUntilNextTurn?: Record<PlayerId, number>;
  /** Protection from everything without the life lock (The One Ring), keyed like the above. */
  playerProtectionFromEverythingUntilNextTurn?: Record<PlayerId, number>;
  /** Attack requirements made by resolved spells and abilities, until they expire (CR 508.1d). */
  attackRequirements?: AttackRequirementEntry[];
  /** Creatures that can't block because of a resolved spell or ability, until it expires. */
  blockRestrictions?: BlockRestrictionEntry[];
  /**
   * Day or night (CR 731): neither until an effect makes it one. As each turn's untap step begins,
   * what the last turn's player cast decides whether it changes (CR 731.2).
   */
  dayNight?: { now: 'day' | 'night'; turnPlayerId: PlayerId };
  /** The types of the spells cast from each group of `playableOneOfType` cards. */
  castsByType?: Record<string, string[][]>;
  /** Whoever chooses this turn's attackers and blockers in place of the usual players (Master Warcraft). */
  combatChoices?: CombatChoiceEntry[];
  /** Seat-direction limits on whom players may attack, until they expire (Teyo). */
  attackDirections?: AttackDirectionEntry[];
  attackLifeTaxes?: AttackLifeTaxEntry[];
  normalTurnResumeAfter?: PlayerId;
  /**
   * "Creatures can't be blocked this turn" (Venser, the Sojourner). A rule, not a characteristic,
   * so it covers creatures that arrive after it resolved too (CR 611.2c). Reset each turn.
   */
  creaturesCantBeBlockedThisTurn: boolean;
  /** Players whose creatures can't be blocked this turn (Jace, Arcane Strategist). */
  playersCreaturesCantBeBlockedThisTurn?: PlayerId[];
  /**
   * Cards exiled "until SOURCE leaves the battlefield" (Conclave Tribunal), keyed by the
   * source's card id, so `moveObject` can find and return them all when the source itself
   * leaves (CR 610.3c — they return under their owners' control). The exiled
   * object itself lives in `exile`; this only records which one to look for and who gets it.
   */
  exiledUntilLeaves: Record<
    CardId,
    {
      cardId: CardId;
      controllerId: PlayerId;
      objectId?: ObjectId;
      /** Exiled from a hand, so it returns there (Deep-Cavern Bat); otherwise the battlefield. */
      returnTo?: 'hand';
    }[]
  >;
  /**
   * Which players were dealt COMBAT damage by each source THIS TURN, keyed by source card id
   * (Steel Hellkite's "whose controller was dealt combat damage by this creature this turn") —
   * by SOURCE, unlike `damageDealtToPlayersThisTurn`, and combat damage only. Reset at untap.
   */
  combatDamagePlayersBySource: Record<CardId, PlayerId[]>;
  /** Safety cap: exceeding this halts the game as a probable bug (brief §4). */
  turnCap: number;
  /**
   * Provisional cards (H1) already announced in the log by `provisionalCardUsed`, by oracle id.
   * Absent in a game with no provisional card, so such a game's state is unchanged.
   */
  provisionalAnnounced?: string[];
  /**
   * Names of the provisional cards the decks held when the game began (H1), sorted. Fixed at
   * creation, so tokens and copies of a provisional card, which keep its trust marking, never
   * add to it. Absent in a game with no provisional card.
   */
  provisionalDeckCards?: string[];
  /**
   * Additional combat phases waiting to run, most recently inserted first (CR 500.8): each runs
   * directly after the phase it was created in, ahead of anything scheduled after that phase
   * earlier. Emptied at the end of the turn.
   */
  extraCombats: ExtraCombat[];
  /** Has this turn reached the declare attackers step of a combat phase yet? Reset each turn. */
  declareAttackersReachedThisTurn?: boolean;
  /** The combat phase being run: `regular`, or the id of the `ExtraCombat` it is. */
  currentCombatId?: string;
  /** The player who is currently the monarch, or null before the mechanic appears. */
  monarchPlayerId: PlayerId | null;
  /** The player who has the initiative (CR 726); absent before anyone takes it. */
  initiativePlayerId?: PlayerId;
  /** How many turns each player has begun, for "your first, second, or third turn". */
  turnsBegun?: Partial<Record<PlayerId, number>>;
  /** Until-end-of-turn activated abilities temporarily granted to cards in graveyards. */
  temporaryGraveyardAbilities: Record<CardId, ActivatedAbility[]>;
  /**
   * Graveyard cards that have flashback until end of turn, its cost equal to their mana cost
   * (Snapcaster Mage). Cleared at cleanup and when the card leaves the graveyard (CR 400.7).
   */
  temporaryFlashback?: Record<CardId, true>;
  /** Graveyard cards their owner may cast this turn (Emry). Cleared as `temporaryFlashback` is. */
  graveyardCastThisTurn?: Record<CardId, true | 'exileAfter'>;
  /** Ways to cast graveyard cards that they have until end of turn (The Grim Captain's Locker). */
  temporaryGraveyardCasts?: Record<CardId, AlternativeCast[]>;
  /** "You may cast creature spells from your graveyard by foraging" (Osteomancer Adept), this turn. */
  forageCastsThisTurn?: { playerId: PlayerId; filter: Selector; entersWithCounter: string }[];
}

/** Everything the engine's flow code operates on. `defs` is immutable per game. */
export interface GameContext {
  state: EngineState;
  defs: Map<OracleId, CardDefinition>;
  rng: EngineRng;
  debugLog: DebugEntry[];
  /**
   * Resolution-local CR 400.7j transitions. Only the context executing this effect carries
   * this map; unrelated moves while a decision is suspended cannot rebind its referents.
   * A hidden-zone destination ends tracking, represented by null.
   */
  resolutionObjectMoves?: Map<ObjectId, ObjectId | null>;
  /** While a draw is being replaced: the replacements already applied to it (CR 614.5). */
  drawReplacementsApplied?: ReadonlySet<string>;
  /**
   * Name of the spell, ability or permanent being resolved right now, so an event it causes (a
   * draw) can say where it came from. Set by `resolveTop` for the length of one resolution; a
   * log aid only, never read for rules.
   */
  resolvingSource?: string;
  /**
   * Who controls the spell or ability resolving right now, while its instructions rather than a
   * cost are being carried out: the player who would cause a sacrifice (Sigarda, Host of Herons).
   */
  resolvingControllerId?: PlayerId;
  /** CR 608.2h departure information for objects moved by the resolving effect. */
  resolutionObjectFacts?: Map<ObjectId, ObjectFacts>;
  /**
   * Card ids of permanents already placed by the simultaneous entry being built. They were not
   * on the battlefield before that event, so their entry replacements do not apply to fellow
   * entrants (CR 614.12).
   */
  enteringTogether?: ReadonlySet<CardId>;
  /**
   * Open while an ability deals simultaneous damage across several instructions ("deals 3 damage
   * to each creature and each player"): lifelink's gain is summed per source here and gained as
   * one life-gain event when the damage is done (CR 120.3f, 119.9). Absent ⇒ gained per hit.
   */
  lifelinkBatch?: Map<string, { controllerId: PlayerId; amount: number }>;
  /**
   * Open with `lifelinkBatch`: the noncombat damage each permanent source dealt in the run, queued
   * as one `dealsDamage` event per source when it closes (CR 603.2c).
   */
  damageDealtBatch?: Map<ObjectId, { permanent: EnginePermanent; amount: number }>;
  /** Open with it: the instruction the run began with, which names this one damage event. */
  damageRun?: number;
  /** Open while an effect asks how much excess damage each creature is dealt by it. */
  excessDealt?: Map<ObjectId, number>;
  /** Open while a combat damage step deals its damage, all of it at once (CR 510.2). */
  combatDamageEvent?: object;
  /**
   * Running total of noncombat damage actually dealt, per source card (after prevention and
   * replacement). A resolving ability reads the change across its own instructions as "the damage
   * dealt this way" (`damageDealtThisWay`, CR 608.2h).
   */
  noncombatDamageBySourceCard?: Map<string, number>;
  /**
   * Running total of the excess part of noncombat damage to creatures, planeswalkers and battles
   * (CR 120.10), from any source. A resolving ability reads the change across its own
   * instructions as "the excess damage dealt this way" (`excessDamageDealtThisWay`).
   */
  noncombatExcessDamageTotal?: number;
  /**
   * Open while an ability with "dealt damage this way would die" resolves: the permanents its
   * noncombat damage was dealt to so far.
   */
  damagedThisWay?: Set<ObjectId>;
  /** Set while an activation's costs are paid: the life paid as part of them (Verrak). */
  costLifePaid?: { amount: number };
  /** Copied from `GameConfig.strictInvariants`: rethrow invariant failures instead of halting. */
  strictInvariants?: boolean;
  /** Set by `EngineOptions.spectatorSnapshots: false`: `emit` records no per-line boards. */
  skipSpectatorSnapshots?: true;
  /** The test-only diagnostics sink (ADR 0034 decision 4); absent in production. */
  diagnostics?: import('../testing/diagnostics').DiagnosticsSink;
  /**
   * Work limits from `EngineOptions` (ADR 0031 decision 9), absent when unlimited. One shared
   * object, because effect resolution copies the context by spreading it and a plain number
   * would be copied by value; payment probes build their own context without it.
   */
  budget?: EngineBudget;
}

export interface EngineBudget {
  /** Events one `advance()` may emit; `engineHalt` is exempt. */
  maxStepWork?: number;
  /** Objects the whole game may create, counted from when the engine was built. */
  maxObjects?: number;
  /** Events emitted in the current `advance()`, reset at its start. */
  stepWork: { count: number };
  /** `nextObjectNum` when the engine was built: a game's starting cards are not counted. */
  objectsAtStart: number;
  /** Objects one turn may create; see `EngineOptions.maxTurnObjects`. */
  maxTurnObjects?: number;
  /** The turn being counted and `nextObjectNum` when its first object was created. */
  turnObjects?: { turn: number; atStart: number };
  /** How deep a token chain may run in one turn; see `EngineOptions.maxTokenChainDepth`. */
  maxTokenChainDepth?: number;
  /**
   * This turn's token chain: each token created this turn by its depth, and the depth of the
   * stack object resolving now (0 between resolutions).
   */
  tokenChain?: { turn: number; depths: Map<string, number>; resolving: number };
}

/** Internal debug log entry (brief §13) — separate from the replayable `GameEvent` log. */
export interface DebugEntry {
  turn: number;
  category:
    | 'sba'
    | 'priority'
    | 'stack'
    | 'legalActions'
    | 'zoneChange'
    | 'effect'
    | 'decision'
    | 'combat'
    | 'turn'
    | 'engine';
  message: string;
  data?: Record<string, unknown>;
}

/** Configuration for one seat. Cards are pre-expanded (quantities applied). */
export interface EnginePlayerConfig {
  id: PlayerId;
  deckId: string;
  /** One or two commanders (Partner — brief §5.7). */
  commanders: OracleCard[];
  /** The rest of the deck (excluding commanders and companion). */
  cards: OracleCard[];
  companion?: OracleCard | null;
  /** Offer this seat's mana abilities as priority actions (ADR 0030). Human seats only. */
  manualMana?: boolean;
}

export interface GameConfig {
  gameId: GameId;
  seed: string;
  /** Four seats in v1; the count is a parameter, but only four is tested (brief §15). */
  players: EnginePlayerConfig[];
  /** Halt-as-probable-bug turn cap (brief §4). Default 500. */
  turnCap?: number;
  /**
   * Test hook: override/augment interpreted definitions by oracle id. Lets fixture tests
   * exercise mechanics (auras, custom triggers) the oracle-text interpreter doesn't
   * produce yet. Not used in production paths.
   */
  customDefinitions?: CardDefinition[];
  /**
   * Opt in to provisional cards (H1): definitions built from machine-checked patches no person
   * has reviewed yet. Off by default, and must stay off in every benchmark, fingerprint and
   * coverage run. `createGame` refuses `provisionalDefinitions` unless this is true.
   */
  allowProvisional?: boolean;
  /**
   * Definitions with `trust: 'provisional'` (from `interpretProvisional`), by oracle id. Each one
   * replaces the interpreted definition of a card in a deck only where the interpreter cannot
   * model that card itself; entries for cards in no deck are ignored.
   */
  provisionalDefinitions?: CardDefinition[];
  /**
   * Test hook (ADR 0034 decision 2): rethrow `EngineInvariantError` instead of halting, so a
   * failing test points at the line responsible. Never set in production paths.
   */
  strictInvariants?: boolean;
  /**
   * Test hook (ADR 0034 decision 4): the sink `noop` records early exits in. Without it, a game
   * gets the default installed by `installDefaultDiagnostics`, if any. Never set in production.
   */
  diagnostics?: import('../testing/diagnostics').DiagnosticsSink;
  /**
   * The random source (ADR 0031 decision 4). `legacy` (the default) seeds `Prng` from `seed`, so
   * fixed-seed games, benchmarks and stored replays are unchanged. `chacha20` keys a ChaCha20
   * stream with `rngKey`, 32 bytes as 64 hex digits, and `seed` is only a public label. The key
   * stays in the RNG and the stored config; it never enters `EngineState`, events or snapshots.
   */
  rng?: 'legacy' | 'chacha20';
  rngKey?: string;
}

export type { GameEvent };

/**
 * The turn's record for "if a creature died under your control this turn", "if an artifact
 * entered the battlefield under your control this turn", revolt, descend (CR 700.11) and "if a
 * card left your graveyard this turn". Each record is written as the event happens, so a
 * permanent that later leaves, or a card that later leaves the graveyard, still counts.
 */
export interface TurnHistory {
  /** Each permanent that entered the battlefield, as it entered; `controllerId` is its controller then. */
  entered?: SelectorCandidate[];
  /**
   * Each token created, as it entered; `controllerId` created it. The token a copy of a permanent
   * spell becomes was never created (CR 608.3f), so it is in `entered` only.
   */
  created?: SelectorCandidate[];
  /** Each creature that died, by last-known information (CR 603.10a); `controllerId` is its controller as it died. */
  died?: SelectorCandidate[];
  /** Each creature declared as an attacker, as it was then; `controllerId` attacked with it. */
  attacked?: SelectorCandidate[];
  /** Each creature declared attacking a player, not a planeswalker (Ramses). */
  attackedPlayers?: { playerId: PlayerId; attacker: SelectorCandidate }[];
  /** Each permanent that dealt a player combat damage, as it did (Admiral Beckett Brass). */
  combatDamagers?: { playerId: PlayerId; objectId: ObjectId; dealer: SelectorCandidate }[];
  /** How many times each player investigated. */
  investigated?: Record<PlayerId, number>;
  /** Players under whose control a permanent left the battlefield (revolt). */
  permanentLeftBattlefield?: Record<PlayerId, true>;
  /** Players who descended: a permanent card was put into their graveyard from anywhere (CR 700.11). */
  descended?: Record<PlayerId, true>;
  /** Players a card left the graveyard of. */
  cardLeftGraveyard?: Record<PlayerId, true>;
  /** How many cards left each player's graveyard (Bonecache Overseer). */
  cardsLeftGraveyard?: Record<PlayerId, number>;
  /** Players who sacrificed a Food. */
  foodSacrificed?: Record<PlayerId, true>;
  /** Players an enchantment was put into the graveyard of from the battlefield (by owner). */
  enchantmentToGraveyard?: Record<PlayerId, true>;
  /** Players whose graveyard a creature card was put into from anywhere (Cloakwood Hermit). */
  creatureCardToGraveyard?: Record<PlayerId, true>;
  /** How many cards were put into each player's graveyard from anywhere (Fraying Sanity). */
  cardsToGraveyard?: Record<PlayerId, number>;
  /** The creatures tapped to crew each Vehicle, by object ids (CR 702.122c). */
  crewedBy?: Record<ObjectId, ObjectId[]>;
  /** How many times each Vehicle became crewed this turn (Mindlink Mech). */
  timesCrewed?: Record<ObjectId, number>;
  /** What each blocking creature costs its controller this turn (War Cadence); effects add up. */
  blockTax?: number;
  /** The instruction that first put a land card into this player's graveyard this turn. */
  landCardToGraveyardAt?: Record<PlayerId, number>;
  /**
   * Players who controlled an Assassin creature or a commander as it dealt combat damage to a
   * player (freerunning, CR 702.173a).
   */
  assassinOrCommanderDamagedPlayer?: Record<PlayerId, true>;
  /**
   * The creature types of everything a player controlled as it dealt combat damage to a player
   * (prowl, CR 702.76a), under that player.
   */
  combatDamageCreatureTypes?: Record<PlayerId, string[]>;
  /** The players each permanent has dealt damage to, by the permanent's object id. */
  damagedPlayers?: Record<ObjectId, PlayerId[]>;
  /** The damage each source has dealt, under the player who controlled it then (Dragon Cultist). */
  damageBySource?: Record<PlayerId, Record<string, number>>;
  /** The combat damage each player was dealt this turn (Sidequest: Play Blitzball). */
  combatDamageToPlayers?: Record<PlayerId, number>;
  /** Players dealt combat damage by a legendary creature (Blitzball). */
  combatDamagedByLegendaryCreature?: Record<PlayerId, true>;
  /** Players a permanent was put into the hand of from the battlefield (by owner). */
  permanentToHand?: Record<PlayerId, true>;
  /** Each permanent a counter was put on, one it entered with included (Wakka). */
  countersPutOn?: Record<ObjectId, true>;
  /** A nonland permanent left the battlefield, or a spell was warped (void). */
  voidHappened?: true;
  /** Artifacts put into graveyards from the battlefield. */
  artifactsToGraveyards?: number;
  /** Permanents, tokens too, put into graveyards from the battlefield (gravestorm). */
  permanentsToGraveyards?: number;
  /** Cards put into each player's graveyard from their hand or library. */
  cardsToGraveyardFromHandOrLibrary?: Record<PlayerId, number>;
  /** The total power of each attack a player declared, in order (Desert Were-Worm). */
  attackPowers?: Record<PlayerId, number[]>;
  /** The +1/+1 counters each player put on creatures they controlled (Iridescent Hornbeetle). */
  plusCountersOnOwnCreatures?: Record<PlayerId, number>;
  /** Players who committed a crime (CR 700.13). */
  committedCrime?: Record<PlayerId, true>;
}
