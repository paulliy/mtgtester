import { protectedCardType } from '../cards/continuous-types';
import { readScopeToken, withReadScope } from '../effects/layer-cache';
import { playerLifeGainLocked, playerLifeLocked } from './phasing';
import {
  offBattlefieldSubtypes,
  offBattlefieldSupertypes,
  offBattlefieldTypes,
  printedSubtypes,
} from './off-battlefield-types';
import { counterCount } from './counters';
import { assertNever } from '../utils/assert-never';
import { assertManaRiders } from '../cards/mana-riders';
import { activationInvariantProduction } from '../cards/mana-production';
/**
 * Read-only state queries: definitions, effective characteristics (computed through the CR
 * 613 layer engine — see `effects/continuous.ts`), players in the game, and mana sources.
 */

import type { ManaPaymentAid } from '../cards/ability';
import type { GameGen } from '../decisions';
import type { Color, ObjectId, OracleId, PlayerId } from '@mtg/shared';
import type { ManaRestriction, PaymentPurpose, WardCost } from '../cards/ability';
import type {
  Ability,
  AbilityCost,
  ActivatedAbility,
  CardDefinition,
  KeywordAbility,
  ManaAbilitySpec,
} from '../cards/definition';
import { TAP_COST } from '../cards/definition';
import type { GrantedSpellKeyword, RuleStatic } from '../cards/rule-statics';
import type { Characteristics } from '../cards/continuous-types';
import type { TargetingSource } from '../targets/context';
import { evaluateCondition } from '../cards/condition';
import { evaluateValue } from '../cards/value';
import type { Selector, SelectorCandidate, SelectorSource } from '../cards/selector';
import { anyOf, bindChosenOption, ofColor, selectMatches } from '../cards/selector';
import {
  candidateOf,
  computeAllCharacteristics,
  computeCharacteristics,
  matchesSelector,
  selectPermanents,
} from '../effects/continuous';
import { evaluateValueIn } from '../effects/values';
import { UnmodeledCardError } from '../errors';
import type {
  LifeBudget,
  ManaAllowance,
  ManaSource,
  ManaUnit,
  ParsedManaCost,
  ProductionSpec,
  ProductionStep,
} from '../mana/cost';
import {
  addGeneric,
  anyTypeCost,
  describeManaCost,
  emptyCost,
  manaCostComponent,
  manaValueOf,
  manaCostTextOf,
  subtractGeneric,
  subtractManaCost,
  totalPips,
} from '../mana/cost';
import { orderByKeepValue, spentLast } from '../mana/tap-preference';
import type {
  DamageKeyword,
  EngineCardObject,
  EngineObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from './types';
import { spellManaValue } from './objects';
import { selectedPermanentDefinition } from '../cards/spell-faces';
import { countWork } from '../work-counters';

export function getDefByOracleId(
  ctx: GameContext,
  oracleId: OracleId,
  nameForError: string,
): CardDefinition {
  const def = ctx.defs.get(oracleId);
  if (def === undefined) {
    throw new Error(`engine bug: no CardDefinition for ${nameForError} (${oracleId})`);
  }
  return def;
}

/** What a delayed triggered ability is called: the card whose effect made it (CR 603.7d-f). */
export function delayedSourceName(ctx: GameContext, sourceOracleId: OracleId): string {
  return ctx.defs.get(sourceOracleId)?.name ?? 'Delayed Trigger';
}

/**
 * A representative Scryfall printing id for image lookup; null for cards with none (tokens).
 * The one lookup every image-carrying projection (`view/spectator.ts`, `present.ts`) must share
 * — a second copy of this line is how the board and a decision panel would end up disagreeing
 * on what a card looks like.
 */
export function scryfallIdOf(ctx: GameContext, oracleId: OracleId): string | null {
  return ctx.defs.get(oracleId)?.scryfallId ?? null;
}

/** Halt loudly when a card whose behavior is needed is not modeled (brief §6.3). */
export function requireModeled(def: CardDefinition, situation: string): void {
  if (!def.modeled) {
    throw new UnmodeledCardError(def.name, def.unmodeledReasons, situation);
  }
}

export function findPermanent(ctx: GameContext, id: ObjectId): EnginePermanent | undefined {
  return ctx.state.battlefield.find((p) => p.id === id);
}

/**
 * The planeswalker this attacker is attacking, or null when it attacks the player or attacks
 * nothing. CR 506.4: an attacked planeswalker is removed from combat when it leaves the
 * battlefield, changes controller (away from the defending player), or stops being a planeswalker;
 * that is recorded on the attacker (sticky), so a planeswalker that comes back is not attacked
 * again. The creature stays an attacking creature either way (CR 506.4c).
 */
export function attackedPlaneswalker(
  ctx: GameContext,
  perm: EnginePermanent,
): EnginePermanent | null {
  if (perm.attackingPlaneswalker === null || perm.attackedPlaneswalkerRemoved) return null;
  const walker = findPermanent(ctx, perm.attackingPlaneswalker);
  if (
    walker === undefined ||
    walker.controllerId !== perm.attacking ||
    !computeCharacteristics(ctx, walker).types.includes('Planeswalker')
  ) {
    perm.attackedPlaneswalkerRemoved = true;
    return null;
  }
  return walker;
}

/** Is this creature attacking `playerId` itself, not a planeswalker that player controls? */
export function isAttackingPlayer(perm: EnginePermanent, playerId: PlayerId): boolean {
  return perm.attacking === playerId && perm.attackingPlaneswalker === null;
}

/**
 * Is this creature attacking `playerId` or a planeswalker `playerId` controls ("attacking you
 * and/or planeswalkers you control")? One whose planeswalker was removed from combat attacks
 * neither (CR 506.4c).
 */
export function isAttackingPlayerOrTheirPlaneswalker(
  ctx: GameContext,
  perm: EnginePermanent,
  playerId: PlayerId,
): boolean {
  if (perm.attacking !== playerId) return false;
  return perm.attackingPlaneswalker === null || attackedPlaneswalker(ctx, perm) !== null;
}

/** Current card types include Creature after the layer system (Mutavault, etc.). */
/**
 * CR 700.9: a permanent is modified if it has a counter on it, is equipped, or is enchanted by
 * an Aura its controller controls.
 */
export function isModified(ctx: GameContext, perm: EnginePermanent): boolean {
  if (Object.values(perm.counters).some((count) => count > 0)) return true;
  return ctx.state.battlefield.some((attached) => {
    if (attached.attachedTo !== perm.id) return false;
    const subtypes = computeCharacteristics(ctx, attached).subtypes;
    return (
      subtypes.includes('Equipment') ||
      (subtypes.includes('Aura') && attached.controllerId === perm.controllerId)
    );
  });
}

export function isCreaturePermanent(ctx: GameContext, perm: EnginePermanent): boolean {
  return computeCharacteristics(ctx, perm).types.includes('Creature');
}

/** Effective power/toughness through the CR 613 layer engine. */
export function effectivePT(
  ctx: GameContext,
  perm: EnginePermanent,
): { power: number; toughness: number } {
  const c = computeCharacteristics(ctx, perm);
  return { power: c.power, toughness: c.toughness };
}

/**
 * What this creature counts for toward a crew cost (CR 702.122b): its power, unless an ability of
 * its own says otherwise (Pilot tokens, Giant Ox).
 */
export function crewPower(ctx: GameContext, perm: EnginePermanent): number {
  const { power, toughness } = effectivePT(ctx, perm);
  const own = gatherRuleStatics(ctx).flatMap(({ static: rule, sourceCardId }) =>
    rule.kind === 'crewPower' && sourceCardId === perm.cardId ? [rule] : [],
  );
  const base = own.some((rule) => rule.byToughness === true) ? toughness : power;
  return own.reduce((sum, rule) => sum + (rule.plus ?? 0), base);
}

/**
 * Triggered abilities the permanent currently has, through the layer system. Reading these
 * from the `CardDefinition` instead would mean a permanent that lost its abilities still
 * triggered, and a granted trigger could never fire (ADR 0007).
 */
export function triggersOf(ctx: GameContext, perm: EnginePermanent): Ability[] {
  return computeCharacteristics(ctx, perm).triggers;
}

/** Effective keywords through the CR 613 layer engine (grants in layer 6). */
/** The damage keywords a permanent has now, for last known information on the stack. */
/** CR 714.2d: the greatest chapter number among the Saga's chapter abilities, or 0. */
export function sagaFinalChapter(ctx: GameContext, perm: EnginePermanent): number {
  let final = 0;
  for (const ability of triggersOf(ctx, perm)) {
    const head = ability.trigger;
    if (head !== undefined && 'chapter' in head && head.chapter !== undefined)
      final = Math.max(final, head.chapter);
  }
  return final;
}

export function damageKeywordsOf(ctx: GameContext, perm: EnginePermanent): DamageKeyword[] {
  return (['deathtouch', 'lifelink', 'infect', 'wither'] as const).filter((kw) =>
    hasKeyword(ctx, perm, kw),
  );
}

export function hasKeyword(ctx: GameContext, perm: EnginePermanent, kw: KeywordAbility): boolean {
  return computeCharacteristics(ctx, perm).keywords.includes(kw);
}

/** Effective ward cost (CR 702.21), or null. */
export function wardCostOf(ctx: GameContext, perm: EnginePermanent): WardCost | null {
  return computeCharacteristics(ctx, perm).ward;
}

/** What protection reads from a source (CR 702.16a): its colors, card types and subtypes. */
export interface ProtectionSource {
  colors: readonly Color[];
  types: readonly string[];
  subtypes: readonly string[];
}

/**
 * Protection (CR 702.16): does `perm` have protection from `source`?
 *
 * One predicate for all four consequences (DEBT — can't be Damaged, Enchanted/Equipped, Blocked
 * or Targeted), so a new consequence cannot be added on one path and forgotten on another.
 * Multicolored means two or more colors (CR 105.4); "protection from creatures" is from any
 * source that is a creature (CR 702.16a).
 */
export function hasProtectionFrom(
  ctx: GameContext,
  perm: EnginePermanent,
  source: ProtectionSource,
  /** The source is an Aura already attached: "this effect doesn't remove Auras" spares it. */
  attachedAura = false,
): boolean {
  const { protectionFrom: from, protectionSparingAuras: sparing } = computeCharacteristics(
    ctx,
    perm,
  );
  return from.some((quality) => {
    if (attachedAura && sparing?.includes(quality) === true) return false;
    if (quality === 'everything') return true;
    if (quality === 'multicolored') return new Set(source.colors).size >= 2;
    if (quality === 'colorless') return source.colors.length === 0;
    const type = protectedCardType(quality);
    if (type !== undefined) return source.types.includes(type);
    if (quality.startsWith('creature:'))
      return (
        source.types.includes('Creature') &&
        source.subtypes.includes(quality.slice('creature:'.length))
      );
    if (quality.startsWith('subtype:'))
      return source.subtypes.includes(quality.slice('subtype:'.length));
    return source.colors.includes(quality as Color);
  });
}

/** The current colors of a permanent, through the layer engine. */
export function colorsOf(ctx: GameContext, perm: EnginePermanent): Color[] {
  return computeCharacteristics(ctx, perm).colors;
}

/** Selected printed characteristics of a stack spell, including copies. */
/**
 * The prepared permanent whose prepare-spell copy `card` is, while it is still prepared (CR
 * 722.3c). Its controller may cast the copy.
 */
export function preparedCopyHolder(
  ctx: GameContext,
  card: EngineCardObject,
): EnginePermanent | undefined {
  if (card.isCardCopy !== true || card.preparedBy === undefined) return undefined;
  return ctx.state.battlefield.find(
    (perm) => perm.id === card.preparedBy && perm.prepared === true,
  );
}

export function spellDefinitionOf(ctx: GameContext, entry: EngineStackObject): CardDefinition {
  return entry.spellDefinition ?? getDefByOracleId(ctx, entry.sourceOracleId, entry.description);
}

/**
 * The colors and card types of whatever a spell or ability comes from, for protection
 * (CR 702.16): a source still on the battlefield has its current characteristics; anything else
 * (a spell on the stack, a card in hand activating channel/cycling, a source that has since left)
 * uses what it last had (CR 113.7a) or, failing that, its printed characteristics. Emblems and
 * other cardless sources have no definition: colorless, with no card types.
 */
export function sourceTraitsOf(
  ctx: GameContext,
  cardId: string,
  oracleId: string,
  /** Characteristics captured while the source still existed (last known information). */
  lastKnown?: {
    colors?: readonly Color[];
    types?: readonly string[];
    subtypes?: readonly string[];
  },
): ProtectionSource {
  const perm = ctx.state.battlefield.find((p) => p.cardId === cardId);
  if (perm !== undefined) {
    const chars = computeCharacteristics(ctx, perm);
    return {
      colors: [...chars.colors],
      types: [...chars.types],
      subtypes: [...chars.subtypes],
    };
  }
  const def = ctx.defs.get(oracleId as OracleId);
  return {
    colors: [...(lastKnown?.colors ?? def?.colors ?? [])],
    types: [...(lastKnown?.types ?? def?.types ?? [])],
    subtypes: [...(lastKnown?.subtypes ?? (def === undefined ? [] : printedSubtypes(def)))],
  };
}

/**
 * A stack object's source for protection (CR 702.16b): a spell is its selected face's colors and
 * types; an ability's source is read live while it is on the battlefield, else as it last was.
 */
export function stackSourceTraits(ctx: GameContext, top: EngineStackObject): ProtectionSource {
  if (top.kind === 'spell') {
    const def = top.spellDefinition ?? ctx.defs.get(top.sourceOracleId as OracleId);
    return {
      colors: [...(top.sourceColors ?? def?.colors ?? [])],
      types: def === undefined ? [] : [...offBattlefieldTypes(ctx, def.types, top.controllerId)],
      subtypes: def === undefined ? [] : [...offBattlefieldSubtypes(ctx, def, top.controllerId)],
    };
  }
  return sourceTraitsOf(ctx, top.sourceCardId, top.sourceOracleId, {
    ...(top.sourceColors === undefined ? {} : { colors: top.sourceColors }),
    ...(top.sourceFacts === undefined
      ? {}
      : {
          types: top.sourceFacts.candidate.types,
          subtypes: top.sourceFacts.candidate.subtypes,
        }),
  });
}

/** A permanent's ability is targeting: its current colors and card types (CR 702.16b). */
export function abilityOfPermanent(ctx: GameContext, perm: EnginePermanent): TargetingSource {
  const chars = computeCharacteristics(ctx, perm);
  return {
    traits: { colors: [...chars.colors], types: [...chars.types], subtypes: [...chars.subtypes] },
    kind: 'ability',
  };
}

/** A card's spell, or an ability of a card off the battlefield, of `holderId`'s is targeting. */
export function targetingFromDefinition(
  ctx: GameContext,
  def: Pick<CardDefinition, 'colors' | 'types' | 'subtypes' | 'keywords'>,
  holderId: PlayerId,
  kind: TargetingSource['kind'],
): TargetingSource {
  return {
    traits: {
      colors: [...def.colors],
      types: [...offBattlefieldTypes(ctx, def.types, holderId)],
      subtypes: [...offBattlefieldSubtypes(ctx, def, holderId)],
    },
    kind,
  };
}

/** Players still in the game, in turn order starting from the active player (APNAP). */
export function playersInApnapOrder(ctx: GameContext): EnginePlayerState[] {
  const s = ctx.state;
  const order: EnginePlayerState[] = [];
  for (let i = 0; i < s.turnOrder.length; i++) {
    const id = s.turnOrder[(s.activePlayerIndex + i) % s.turnOrder.length] as PlayerId;
    const p = s.players.find((pl) => pl.id === id);
    if (p !== undefined && !p.hasLost) order.push(p);
  }
  return order;
}

/** A direction around the table (CR 101.4: turn order passes to the left). */
export type SeatDirection = 'left' | 'right';

/**
 * The nearest opponent of `playerId` in `direction`, skipping players who have left the game:
 * the next player in turn order to the left, the previous one to the right. With two players it
 * is the other one either way. Undefined when `playerId` has no opponent left.
 */
export function nearestOpponentInDirection(
  ctx: GameContext,
  playerId: PlayerId,
  direction: SeatDirection,
): EnginePlayerState | undefined {
  const order = ctx.state.turnOrder;
  const start = order.indexOf(playerId);
  if (start < 0) return undefined;
  const step = direction === 'left' ? 1 : -1;
  for (let i = 1; i < order.length; i++) {
    const id = order[
      (((start + step * i) % order.length) + order.length) % order.length
    ] as PlayerId;
    const candidate = ctx.state.players.find((p) => p.id === id);
    if (candidate !== undefined && !candidate.hasLost) return candidate;
  }
  return undefined;
}

export function activePlayer(ctx: GameContext): EnginePlayerState {
  const id = ctx.state.turnOrder[ctx.state.activePlayerIndex] as PlayerId;
  const p = ctx.state.players.find((pl) => pl.id === id);
  if (p === undefined) throw new Error('engine bug: active player not found');
  return p;
}

export function opponentsOf(ctx: GameContext, playerId: PlayerId): EnginePlayerState[] {
  return playersInApnapOrder(ctx).filter((p) => p.id !== playerId);
}

export function controlledPermanents(ctx: GameContext, playerId: PlayerId): EnginePermanent[] {
  return ctx.state.battlefield.filter((p) => p.controllerId === playerId);
}

/**
 * The alternative cost a spell was cast for, which its copies keep (CR 707.10): an evoked copy is
 * sacrificed (CR 702.74a), a warped one exiled (702.185a), a dashed one returned (702.109a), an
 * escaped one gets its counters (702.138c), a bestowed one is an Aura (702.103c), and one cast for
 * sneak enters tapped and attacking (702.190b).
 */
export function keptCastChoices(spell: {
  evoked?: boolean;
  impended?: true;
  warped?: true;
  escaped?: boolean;
  dashed?: boolean;
  alternativeCastKind?: EngineStackObject['alternativeCastKind'];
  sneakAttack?: EngineStackObject['sneakAttack'];
}): {
  evoked?: true;
  impended?: true;
  warped?: true;
  escaped?: true;
  dashed?: true;
  alternativeCastKind?: 'bestow';
  sneakAttack?: NonNullable<EngineStackObject['sneakAttack']>;
} {
  return {
    ...(spell.evoked === true ? { evoked: true } : {}),
    ...(spell.impended === true ? { impended: true } : {}),
    ...(spell.warped === true ? { warped: true } : {}),
    ...(spell.escaped === true ? { escaped: true } : {}),
    ...(spell.dashed === true ? { dashed: true } : {}),
    ...(spell.alternativeCastKind === 'bestow' ? { alternativeCastKind: 'bestow' } : {}),
    ...(spell.sneakAttack === undefined ? {} : { sneakAttack: { ...spell.sneakAttack } }),
  };
}

/**
 * The candidate a selector is matched against for a card that is NOT on the battlefield — a
 * library, graveyard, or hand card. Reads the PRINTED definition: nothing continuous applies
 * outside the battlefield, so there is nothing to layer. `self`/`other` are meaningless here.
 *
 * Shared by every zone-qualified target and search (`searchLibrary`, `lookAtTopN`,
 * `graveyardTargets`, `handToBattlefield`) so this projection has exactly one implementation.
 */
export function cardZoneCandidate(
  ctx: GameContext,
  card: EngineCardObject,
  ownerId: PlayerId,
  definition?: CardDefinition,
): SelectorCandidate {
  const def = definition ?? getDefByOracleId(ctx, card.oracleId, card.name);
  return {
    cardId: card.cardId,
    controllerId: ownerId,
    // "Creature cards you own that aren't on the battlefield" (Biotransference).
    types: offBattlefieldTypes(ctx, def.types, card.ownerId),
    supertypes: offBattlefieldSupertypes(ctx, def, card.ownerId, card.zone),
    subtypes: offBattlefieldSubtypes(ctx, def, card.ownerId),
    colors: def.colors,
    power: def.power ?? 0,
    ...(def.power === null ? { powerUnknown: true } : {}),
    // A "*" toughness stays absent, so no toughness comparison matches it.
    ...(def.toughness === null ? {} : { toughness: def.toughness }),
    keywords: def.keywords,
    manaValue: spellManaValue(def, undefined),
    // An unmodeled printed cost is unknown, not absent, so it matches no mana-cost filter.
    ...(def.hasUnsupportedCost ? {} : { manaCostText: manaCostTextOf(def.manaCost) }),
    // A card off the battlefield is never a token: tokens cease to exist on leaving it
    // (CR 704.5d), so nothing this function is handed can be one.
    isToken: false,
    // Not a permanent at all — "entered this turn" is meaningless here.
    enteredThisTurn: false,
    isCommander: card.isCommander,
    ownerId: card.ownerId,
    name: card.name,
    get hasManaAbility() {
      return def.manaAbilities.length > 0;
    },
    ...(card.zone === 'graveyard' && card.discardedTurn === ctx.state.turnNumber
      ? { discardedThisTurn: true }
      : {}),
    ...(card.zone === 'graveyard' && card.enteredGraveyard?.turn === ctx.state.turnNumber
      ? {
          putIntoGraveyardThisTurn: card.enteredGraveyard.fromBattlefield
            ? ('fromBattlefield' as const)
            : ('fromElsewhere' as const),
        }
      : {}),
  };
}

/** Whether a cost contains {X} ("costs that contain {X}", Nexos). */
export function costsContainX(costs: readonly AbilityCost[]): boolean {
  return costs.some((cost) => cost.kind === 'mana' && (cost.cost.x ?? 0) > 0);
}

/** What paying for this activated ability's cost counts as (CR 106.6). */
export function activationPurpose(
  sourceOracleId: string,
  costs: readonly AbilityCost[],
): Extract<PaymentPurpose, { kind: 'activateAbility' }> {
  return {
    kind: 'activateAbility',
    sourceOracleId,
    ...(costsContainX(costs) ? { xInCost: true as const } : {}),
  };
}

/**
 * Does a CR 106.6 restriction permit paying for `purpose`?
 *
 * The engine-state half of restricted mana; the payment solver takes the resulting boolean and
 * never learns what the restriction said (see `mana/cost.ts::ManaAllowance`). A purpose the
 * restriction does not list fails closed, which is what makes `{kind:'other'}` — a ward tax, the
 * companion {3} — unpayable with "spend only to cast a Dragon spell" mana.
 */
export function manaRestrictionAllows(
  ctx: GameContext,
  restriction: ManaRestriction,
  purpose: PaymentPurpose,
  /** Whose "your commander" this is — the player making the payment. */
  playerId: PlayerId,
): boolean {
  if (restriction.limitsSpellsOnly === true && purpose.kind !== 'castSpell') return true;
  if (purpose.kind === 'other') return false;
  if (!restriction.purposes.includes(purpose.kind)) return false;
  if (
    restriction.notFromHand === true &&
    (purpose.kind !== 'castSpell' || (purpose.zone ?? 'hand') === 'hand')
  )
    return false;

  const oracleId = (
    purpose.kind === 'castSpell' ? purpose.oracleId : purpose.sourceOracleId
  ) as OracleId;
  const def =
    purpose.kind === 'castSpell'
      ? (purpose.spellDefinition ?? ctx.defs.get(oracleId))
      : ctx.defs.get(oracleId);
  if (def === undefined) return false;
  if (restriction.withoutXInCost === true && (def.manaCost?.x ?? 0) > 0) return false;
  if (
    restriction.withXInCost === true &&
    (purpose.kind === 'castSpell'
      ? (def.manaCost?.x ?? 0) === 0 && !costsContainX(def.spellAdditionalCosts ?? [])
      : purpose.xInCost !== true)
  )
    return false;

  // Matched on PRINTED characteristics: a spell is on the stack and an ability's source is
  // named by oracle id, so in neither case is there a layered permanent to read.
  const candidate: SelectorCandidate = {
    cardId: '',
    controllerId: '',
    // A spell being paid for is controlled by the payer (Biotransference's creature spells).
    types: purpose.kind === 'castSpell' ? offBattlefieldTypes(ctx, def.types, playerId) : def.types,
    supertypes: def.supertypes,
    subtypes:
      purpose.kind === 'castSpell' ? offBattlefieldSubtypes(ctx, def, playerId) : def.subtypes,
    colors: def.colors,
    power: def.power ?? 0,
    keywords: def.keywords,
    isToken: false,
    isCommander: purpose.kind === 'castSpell' && purpose.isCommander === true,
    enteredThisTurn: false,
  };
  const source: SelectorSource = { cardId: '', controllerId: '' };
  if (restriction.filter !== undefined && !selectMatches(candidate, restriction.filter, source)) {
    return false;
  }
  if (restriction.sharesCreatureTypeWithCommander === true) {
    // Path of Ancestry. Read from the commander's PRINTED subtypes for the same reason: it may
    // be sitting in the command zone, where no continuous effect reaches it.
    const owner = ctx.state.players.find((p) => p.id === playerId);
    if (owner === undefined) return false;
    const commanderTypes = new Set<string>();
    for (const cardId of owner.commanderCardIds) {
      const commander = findObjectByCardId(ctx, cardId);
      if (commander === undefined) continue;
      const commanderDef = ctx.defs.get(commander.oracleId);
      if (commanderDef === undefined) continue;
      for (const t of offBattlefieldSubtypes(ctx, commanderDef, playerId)) commanderTypes.add(t);
    }
    if (!candidate.subtypes.some((t) => commanderTypes.has(t))) return false;
  }
  return true;
}

/**
 * The `ManaAllowance` closure for one payment: binds the deciding context and player so the
 * payment solver can ask about a restriction without knowing what restrictions mean.
 *
 * Used by `computePriorityOptions` to decide affordability and by `payManaCost` to make the
 * payment. Both must use the SAME purpose for the same action, or the engine offers a cast it
 * then cannot pay for — the option-menu contract in `actions/legal.ts`.
 */
export function allowanceFor(
  ctx: GameContext,
  playerId: PlayerId,
  purpose: PaymentPurpose,
): ManaAllowance {
  return (restriction) => manaRestrictionAllows(ctx, restriction, purpose, playerId);
}

/**
 * Cards in `casterId`'s own graveyard matching a `cardInGraveyard` target's filter.
 *
 * Shared by `computeTargetOptions` (`actions/legal.ts`) and `isTargetStillLegal`
 * (`effects/resolve.ts`) so the kind cannot be read by one and not the other — see the
 * `TargetKind` doc for why drift here is exactly the class of bug this guards against.
 */
export function graveyardTargets(
  ctx: GameContext,
  casterId: PlayerId,
  filter: Selector | undefined,
): EngineCardObject[] {
  const owner = ctx.state.players.find((p) => p.id === casterId);
  if (owner === undefined) return [];
  if (filter === undefined) return owner.graveyard;
  const source: SelectorSource = { cardId: '', controllerId: casterId };
  return owner.graveyard.filter((card) =>
    selectMatches(cardZoneCandidate(ctx, card, casterId), filter, source),
  );
}

/** Any object with this stable `cardId`, in whatever zone it currently occupies. */
export function findObjectByCardId(ctx: GameContext, cardId: string): EngineObject | undefined {
  const s = ctx.state;
  const zones: EngineObject[][] = [s.battlefield, s.exile];
  for (const player of s.players) {
    zones.push(player.hand, player.library, player.graveyard, player.commandZone);
  }
  for (const zone of zones) {
    const found = zone.find((o) => o.cardId === cardId);
    if (found !== undefined) return found;
  }
  // A spell being cast (CR 601.2a moves it to the stack before costs are paid) is still this
  // card: a commander mid-cast must still be found, or Command Tower reads an empty identity and
  // the commander can never be paid for.
  for (const entry of s.stack) if (entry.card?.cardId === cardId) return entry.card;
  return undefined;
}

/**
 * The only `EnginePermanent` fields `resolveDynamicUnits`/`resolveConditionalUnits` actually
 * read. Widened from `EnginePermanent` so a card still in hand — which has no permanent yet —
 * can be previewed with a lightweight stub (`previewLandManaSymbols`) instead of needing a
 * fabricated battlefield object. Every real `EnginePermanent` already satisfies this shape, so
 * existing call sites are unaffected.
 */
export type ManaAbilityContext = Pick<EnginePermanent, 'id' | 'cardId' | 'controllerId'> &
  Partial<Pick<EnginePermanent, 'chosenOption' | 'counters' | 'exiledWithIds'>>;

/**
 * Derive the symbols of a state-dependent mana ability (`ManaAbilitySpec.dynamic`).
 *
 * Returned as a spec with concrete `units` so everything downstream — the payment solver's
 * per-unit backtracking most of all — sees an ordinary multi-choice source and needs no
 * knowledge that the symbols were computed.
 */
export function resolveDynamicUnits(
  ctx: GameContext,
  spec: ManaAbilitySpec,
  perm: ManaAbilityContext,
  visited: Set<ObjectId> = new Set(),
): ManaAbilitySpec {
  if (spec.dynamic === undefined) return spec;
  if (visited.has(perm.id)) return { ...spec, units: [] };

  visited.add(perm.id);

  const symbols: (Color | 'C')[] = [];
  const add = (sym: Color | 'C'): void => {
    if (!symbols.includes(sym)) symbols.push(sym);
  };

  if (spec.dynamic === 'commanderIdentity') {
    // CR 903.4 identity of the controller's commander(s), wherever they currently are — the
    // ability reads the commander's identity, not its presence. A colorless identity yields
    // no symbols, which correctly makes the source produce nothing.
    const owner = ctx.state.players.find((p) => p.id === perm.controllerId);
    for (const cardId of owner?.commanderCardIds ?? []) {
      const commander = findObjectByCardId(ctx, cardId);
      if (commander === undefined) continue;
      const def = ctx.defs.get(commander.oracleId);
      for (const color of def?.colorIdentity ?? []) add(color);
    }
  } else if (
    spec.dynamic === 'colorsAmongPermanents' ||
    spec.dynamic === 'oneColorAmongPermanents'
  ) {
    // The source sees current colors, including color-changing continuous effects.
    for (const permanent of controlledPermanents(ctx, perm.controllerId)) {
      for (const color of computeCharacteristics(ctx, permanent).colors) add(color);
    }
  } else if (spec.dynamic === 'exiledWithSourceColors') {
    // Chrome Mox: the imprinted card's printed colors, only while it is still in exile. A
    // colorless or departed card leaves the ability with no mana to make.
    for (const objectId of perm.exiledWithIds ?? []) {
      const exiled = ctx.state.exile.find((card) => card.id === objectId);
      if (exiled === undefined) continue;
      for (const color of getDefByOracleId(ctx, exiled.oracleId, exiled.name).colors) add(color);
    }
  } else if (spec.dynamic === 'legendaryPermanentColors') {
    // Mox Amber. "Among legendary creatures and planeswalkers you control" — read through the
    // layer engine, so a permanent that has BECOME legendary (or lost legendary) counts as it
    // currently is. Mox Amber itself is a legendary artifact, not a creature, so it never
    // feeds its own ability.
    for (const permanent of controlledPermanents(ctx, perm.controllerId)) {
      const chars = computeCharacteristics(ctx, permanent);
      if (!chars.supertypes.includes('Legendary')) continue;
      if (!chars.types.includes('Creature') && !chars.types.includes('Planeswalker')) continue;
      for (const color of chars.colors) add(color);
    }
  } else if (spec.dynamic === 'ownLandTypes') {
    // Reflecting Pool — the mirror of `opponentLandColors` over your own lands, with one real
    // difference: "any TYPE that a land could produce" is broader than "any color", so {C} is
    // included rather than filtered out. `visited` is what stops two Reflecting Pools (or a Pool
    // and an Exotic Orchard) recursing into each other forever.
    for (const land of controlledPermanents(ctx, perm.controllerId)) {
      const chars = computeCharacteristics(ctx, land);
      if (!chars.types.includes('Land')) continue;
      for (const ability of chars.manaAbilities) {
        for (const unit of resolveDynamicUnits(ctx, ability, land, visited).units) {
          for (const sym of unit) add(sym);
        }
      }
    }
  } else if (spec.dynamic === 'chosenColor') {
    // A modal DFC land's ETB face choice (`entersChoosingOption`), stored as the color's letter.
    // Undefined for a card still in hand (previewed before it has entered, so it hasn't chosen
    // yet) — correctly produces nothing rather than guessing.
    const chosen = perm.chosenOption;
    if (chosen === 'W' || chosen === 'U' || chosen === 'B' || chosen === 'R' || chosen === 'G') {
      add(chosen);
    }
  } else if (spec.dynamic === 'opponentLandColors') {
    // "any color that a land an opponent controls could produce" — union over opponents'
    // lands, read through the layer engine so a Blood Moon'd land contributes {R}.
    for (const opponent of opponentsOf(ctx, perm.controllerId)) {
      for (const land of controlledPermanents(ctx, opponent.id)) {
        const chars = computeCharacteristics(ctx, land);
        if (!chars.types.includes('Land')) continue;
        for (const ability of chars.manaAbilities) {
          for (const unit of resolveDynamicUnits(ctx, ability, land, visited).units) {
            for (const sym of unit) if (sym !== 'C') add(sym);
          }
        }
      }
    }
  } else {
    assertNever(spec.dynamic, 'dynamic mana kind');
  }

  return {
    ...spec,
    units:
      symbols.length === 0
        ? []
        : spec.dynamic === 'colorsAmongPermanents'
          ? symbols.map((symbol) => [symbol])
          : [symbols],
  };
}

/** Every type of mana this permanent's own mana abilities could produce, whatever they cost. */
export function producibleTypes(ctx: GameContext, perm: EnginePermanent): Set<string> {
  return new Set(
    computeCharacteristics(ctx, perm).manaAbilities.flatMap((ability) =>
      resolveDynamicUnits(ctx, resolveConditionalUnits(ctx, ability, perm), perm).units.flat(),
    ),
  );
}

/**
 * "Add {G} for each creature you control" (Gaea's Cradle, Itlimoc) - expand a state-derived
 * AMOUNT into concrete units.
 *
 * The symbol is fixed here and the COUNT is computed, which is the mirror of `resolveDynamicUnits`
 * (computed symbols, fixed count). Run after it, so a spec could in principle use both.
 *
 * Zero is a real answer, not a failure: Gaea's Cradle with no creatures produces nothing, and
 * `manaSourcesFor`'s `units.length > 0` filter then correctly declines to offer it as a payment
 * source rather than offering a source that makes no mana.
 */
export function resolveDynamicAmount(
  ctx: GameContext,
  spec: ManaAbilitySpec,
  perm: ManaAbilityContext,
): ManaAbilitySpec {
  if (spec.amount === undefined) return spec;
  const { amount, ...rest } = spec;
  const count = Math.max(
    0,
    evaluateValue(ctx, amount, {
      controllerId: perm.controllerId,
      sourceCounters: perm.counters ?? {},
      sourcePower: () => {
        const source = ctx.state.battlefield.find((candidate) => candidate.cardId === perm.cardId);
        return source === undefined ? 0 : effectivePT(ctx, source).power;
      },
      // Counted through the layer engine, so a permanent that has BECOME a creature (or lost
      // the type) counts as it currently is — the same rule `landPlayLimitFor` uses.
      countPermanents: (selector, scope) =>
        selectPermanents(ctx, selector, {
          cardId: perm.cardId,
          controllerId: perm.controllerId,
          // Three Tree City counts creatures "of the chosen type", which is a `chosenSubtype`
          // clause resolved against the SOURCE's own as-enters choice.
          ...(perm.chosenOption !== undefined ? { chosenOption: perm.chosenOption } : {}),
        }).filter(
          (candidate) =>
            scope === 'all' ||
            (scope === 'you'
              ? candidate.controllerId === perm.controllerId
              : candidate.controllerId !== perm.controllerId),
        ).length,
      // "For each black creature card in your graveyard" (Crypt of Agadeem).
      countCardsInZone: (zone, selector, owner) =>
        evaluateValueIn(
          ctx,
          { kind: 'countCardsInZone', zone, selector, owner },
          { controllerId: perm.controllerId, sourceCardId: perm.cardId },
        ),
    }),
  );
  return { ...rest, units: Array.from({ length: count }, () => spec.units).flat() };
}

/**
 * "If you control a creature with power 4 or greater, add two mana of any one color INSTEAD"
 * (Ilysian Caryatid) — a conditional AMOUNT, distinct from `condition` (which gates whether the
 * ability is offered at all). When the condition holds, `units`/`linked` are REPLACED, not
 * unioned: the base production is not also on offer, matching "instead".
 */
export function resolveConditionalUnits(
  ctx: GameContext,
  spec: ManaAbilitySpec,
  perm: ManaAbilityContext,
): ManaAbilitySpec {
  if (spec.conditionalUnits === undefined) return spec;
  const { condition, units, linked } = spec.conditionalUnits;
  const holds = evaluateCondition(ctx, condition, {
    cardId: perm.cardId,
    controllerId: perm.controllerId,
  });
  if (!holds) return spec;
  const { conditionalUnits, ...rest } = spec;
  void conditionalUnits;
  return { ...rest, units, ...(linked === true ? { linked: true } : {}) };
}

/**
 * Can this permanent pay the NON-mana components of an activation cost right now?
 *
 * The `mana` component is deliberately excluded and always answers true: deciding it needs the
 * pool and the full source list, which is the caller's job (`canPay`). Folding it in here would
 * make mana-source enumeration recursive.
 */
/** The suspended cards a player owns: in exile with suspend and a time counter (CR 702.62b). */
export function suspendedCardsOf(ctx: GameContext, playerId: PlayerId): EngineCardObject[] {
  return ctx.state.exile.filter(
    (card) => card.ownerId === playerId && (card.timeCounters ?? 0) > 0,
  );
}

/** The selector source of a cost `perm`'s own ability pays, with its as-enters choice. */
export function costSource(perm: EnginePermanent): SelectorSource {
  return {
    cardId: perm.cardId,
    controllerId: perm.controllerId,
    ...(perm.chosenOption === undefined ? {} : { chosenOption: perm.chosenOption }),
  };
}

/** Whether a permission to play this exiled card is `player`'s to use now. */
export function mayPlayExiled(
  ctx: GameContext,
  card: EngineCardObject,
  playerId: PlayerId,
): boolean {
  if (card.playableUntilEotBy !== playerId) return false;
  const attackedWith = card.playableIfAttackedWith;
  if (
    attackedWith !== undefined &&
    ctx.state.turnHistory?.attacked?.some(
      (attacker) =>
        attacker.controllerId === playerId &&
        selectMatches(attacker, attackedWith, { cardId: card.cardId, controllerId: playerId }),
    ) !== true
  )
    return false;
  const needed = card.playableIfYouControl;
  if (
    needed !== undefined &&
    !ctx.state.battlefield.some(
      (perm) =>
        perm.controllerId === playerId &&
        matchesSelector(ctx, perm, needed, { cardId: card.cardId, controllerId: playerId }),
    )
  )
    return false;
  const later = card.playableThroughNextTurn;
  return (
    later?.onlyThen !== true ||
    (ctx.state.currentTurnPlayer === later.playerId && ctx.state.turnNumber > later.grantedTurn)
  );
}

/** May `candidate` pay `cost` (a sacrifice) for an ability of `source`? */
export function sacrificeCandidateAllowed(
  ctx: GameContext,
  cost: { allowSelf?: boolean; onlyCardId?: string },
  source: EnginePermanent,
  candidate: EnginePermanent,
): boolean {
  if (!canBeSacrificedAsCost(ctx, candidate)) return false;
  if (cost.onlyCardId !== undefined && candidate.cardId !== cost.onlyCardId) return false;
  return cost.allowSelf === true || candidate.id !== source.id;
}

/**
 * "Can't be the target of abilities your opponents control" (Shanna): a static of the permanent
 * itself, gone with its abilities. Spells may still target it.
 */
export function cantBeTargetedByOpponentAbilities(
  ctx: GameContext,
  permanent: EnginePermanent,
): boolean {
  // Cheap printed pre-check: targeting legality runs often, and almost no card has this static.
  const printed = ctx.defs.get(permanent.oracleId);
  const kind = 'cantBeTargetedByOpponentAbilities';
  if (
    printed === undefined ||
    (!printed.ruleStatics.some((rs) => rs.kind === kind) &&
      !(printed.backFace?.ruleStatics ?? []).some((rs) => rs.kind === kind))
  )
    return false;
  return gatherRuleStatics(ctx).some(
    (entry) => entry.sourceCardId === permanent.cardId && entry.static.kind === kind,
  );
}

/**
 * "Enchanted creature can't be the target of spells or abilities your opponents control"
 * (Shielding Plax): `controllerId` is an opponent of an attached Aura's controller.
 */
export function hostCantBeTargetedBy(
  ctx: GameContext,
  permanent: EnginePermanent,
  controllerId: PlayerId,
): boolean {
  const kind = 'attachedCantBeTargetedByOpponents';
  // Cheap printed pre-check, as above.
  const auras = ctx.state.battlefield.filter(
    (perm) =>
      perm.attachedTo === permanent.id &&
      perm.controllerId !== controllerId &&
      ctx.defs.get(perm.oracleId)?.ruleStatics.some((rs) => rs.kind === kind) === true,
  );
  if (auras.length === 0) return false;
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === kind && auras.some((aura) => aura.cardId === entry.sourceCardId),
  );
}

/**
 * Does hexproof of `target` not stop a spell or ability `controllerId` controls (Nowhere to Run,
 * Detection Tower)? `target` is a creature an opponent of the static's controller controls, or,
 * given only a player, that player themselves.
 */
export function hexproofIgnored(
  ctx: GameContext,
  controllerId: PlayerId,
  target: { player: PlayerId; permanent?: EnginePermanent },
): boolean {
  return gatherRuleStatics(ctx).some(
    ({ static: rule, controllerId: holder }) =>
      rule.kind === 'ignoresHexproof' &&
      holder !== target.player &&
      (rule.by === 'anyone' || holder === controllerId) &&
      (target.permanent === undefined
        ? rule.of === 'opponentsAndCreatures'
        : computeCharacteristics(ctx, target.permanent).types.includes('Creature')),
  );
}

/** "Ward abilities of [creatures your opponents control] don't trigger" (Nowhere to Run). */
export function wardIsSilenced(ctx: GameContext, permanent: EnginePermanent): boolean {
  return (
    gatherRuleStatics(ctx).some(
      (entry) =>
        entry.static.kind === 'opponentsWardDoesntTrigger' &&
        entry.controllerId !== permanent.controllerId,
    ) && computeCharacteristics(ctx, permanent).types.includes('Creature')
  );
}

/** Does a rule static of this kind apply to `playerId`, its controller? */
export function hasOwnRuleStatic(
  ctx: GameContext,
  playerId: PlayerId,
  kind: 'loyaltyTwiceEachTurn' | 'equipAtInstantSpeed' | 'unspentManaBecomesColorless',
): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) => entry.static.kind === kind && entry.controllerId === playerId,
  );
}

/**
 * Do colors of `source` stop `controllerId` from targeting this player or permanent: "hexproof from
 * blue" (CR 702.11d, only an opponent's) or "can't be the target of blue spells" (Autumn's Veil)?
 */
export function colorsStopTargeting(
  ctx: GameContext,
  target: { player: PlayerId; permanent?: EnginePermanent },
  controllerId: PlayerId,
  source: ProtectionSource | undefined,
  kind: 'spell' | 'ability' | undefined,
): boolean {
  if (source === undefined || source.colors.length === 0) return false;
  const shieldedFrom =
    target.permanent === undefined
      ? (ctx.state.hexproofFromColors ?? [])
          .filter((shield) => shield.playerId === target.player)
          .flatMap((shield) => shield.colors)
      : (computeCharacteristics(ctx, target.permanent).hexproofFrom ?? []);
  if (
    target.player !== controllerId &&
    shieldedFrom.some((color) => source.colors.includes(color)) &&
    !hexproofIgnored(ctx, controllerId, target)
  )
    return true;
  const { permanent } = target;
  if (permanent === undefined || kind !== 'spell') return false;
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'cantBeTargetedBySpells' &&
      entry.static.colors.some((color) => source.colors.includes(color)) &&
      matchesSelector(ctx, permanent, entry.static.affects, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      }),
  );
}

/** "You have hexproof" (Aegis of the Gods): a rule static of a permanent this player controls. */
export function playerHasHexproofStatic(ctx: GameContext, playerId: PlayerId): boolean {
  // Cheap printed pre-check: targeting legality runs often, and almost no card has this static.
  if (
    !ctx.state.battlefield.some(
      (perm) =>
        perm.controllerId === playerId &&
        (ctx.defs.get(perm.oracleId)?.ruleStatics ?? []).some(
          (rs) => rs.kind === 'controllerHexproof',
        ),
    )
  )
    return false;
  return gatherRuleStatics(ctx).some(
    (entry) => entry.static.kind === 'controllerHexproof' && entry.controllerId === playerId,
  );
}

/**
 * "Players can't gain life this turn" (Skullcrack) or a "can't gain life" rule static (Giant
 * Cindermaw, Knight of Dusk's Shadow): life gain for this player doesn't happen (CR 119.7).
 */
export function lifeGainProhibited(ctx: GameContext, playerId: PlayerId): boolean {
  if (ctx.state.lifeGainProhibitedTurn === ctx.state.turnNumber) return true;
  if (ctx.state.lifeGainProhibitedPlayers?.includes(playerId) === true) return true;
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'cantGainLife' &&
      (entry.static.who === 'all' || entry.controllerId !== playerId),
  );
}

/**
 * Rules prohibition applies to both costs and effects, and disappears with the ability. While an
 * opponent's spell or ability is carrying out its instructions, "can't cause you to sacrifice"
 * (Sigarda, Host of Herons) also rules it out.
 */
export function canBeSacrificed(ctx: GameContext, permanent: EnginePermanent): boolean {
  return sacrificeAllowed(ctx, permanent, ctx.resolvingControllerId);
}

/**
 * May `permanent` be sacrificed to pay one of its controller's own costs? Nobody causes a payment
 * its player chooses to make, so the answer is the same while an opponent's effect resolves: a
 * spell cast from that effect, or a mana ability that pays its tax. `payingCosts` runs the payment
 * itself the same way.
 */
export function canBeSacrificedAsCost(ctx: GameContext, permanent: EnginePermanent): boolean {
  return sacrificeAllowed(ctx, permanent, undefined);
}

function sacrificeAllowed(
  ctx: GameContext,
  permanent: EnginePermanent,
  cause: PlayerId | undefined,
): boolean {
  const barred = permanent.cantBeSacrificedBy;
  if (barred?.turn === ctx.state.turnNumber && barred.playerId === permanent.controllerId)
    return false;
  const forced = cause !== undefined && cause !== permanent.controllerId;
  return !gatherRuleStatics(ctx).some(
    (entry) =>
      (entry.static.kind === 'cantBeSacrificed' && entry.sourceCardId === permanent.cardId) ||
      (forced &&
        entry.static.kind === 'opponentsCantCauseSacrifice' &&
        entry.controllerId === permanent.controllerId),
  );
}

/**
 * Run a cost payment made while something resolves (mana for a tax, a spell cast from the effect):
 * the player chooses to pay it, so the resolving object's controller causes none of it.
 */
export function* payingCosts<T>(ctx: GameContext, payment: GameGen<T>): GameGen<T> {
  const cause = ctx.resolvingControllerId;
  delete ctx.resolvingControllerId;
  try {
    return yield* payment;
  } finally {
    if (cause !== undefined) ctx.resolvingControllerId = cause;
  }
}

/**
 * Expand a mana ability whose amount is the sacrificed permanent's mana value into one variant
 * per sacrifice candidate (Illuminor Szeras). Each variant pins its sacrifice (`onlyCardId`) and
 * makes exactly that candidate's mana value of `units[0]`; a 0-mana-value candidate makes nothing
 * and is dropped. Every variant keeps the ability's {T}, so the solver uses at most one.
 */
function expandSacrificedManaValue<T extends ManaAbilitySpec>(
  ctx: GameContext,
  perm: EnginePermanent,
  ability: T,
): T[] {
  if (ability.amountFromSacrificedManaValue !== true) return [ability];
  const costs = ability.costs ?? TAP_COST;
  const sacrifice = costs.find((cost) => cost.kind === 'sacrificeOther');
  const unit = ability.units[0];
  if (sacrifice === undefined || sacrifice.kind !== 'sacrificeOther' || unit === undefined)
    return [];
  const { amountFromSacrificedManaValue: _dropped, ...base } = ability;
  return ctx.state.battlefield
    .filter(
      (candidate) =>
        candidate.controllerId === perm.controllerId &&
        sacrificeCandidateAllowed(ctx, sacrifice, perm, candidate) &&
        matchesSelector(ctx, candidate, sacrifice.selector, costSource(perm)),
    )
    .flatMap((candidate) => {
      const manaValue =
        candidateOf(ctx, candidate, computeCharacteristics(ctx, candidate)).manaValue ?? 0;
      if (manaValue <= 0) return [];
      return [
        {
          ...base,
          units: Array.from({ length: manaValue }, () => unit),
          costs: costs.map((cost) =>
            cost === sacrifice ? { ...sacrifice, onlyCardId: candidate.cardId } : cost,
          ),
        } as T,
      ];
    });
}

/** Mana an ability makes: `base` counts the ability's own units, before any added by a rider. */
interface Production {
  units: ManaUnit[];
  linked?: true;
  base: number;
}

/**
 * Every different set of mana that independent choices can come to. Which unit made which color
 * does not matter, so partial sets are merged as they grow: ten units of any color are 1,001 sets,
 * not the ten million ways to assign them.
 */
function colorOutcomes(units: readonly ManaUnit[]): ManaUnit[][] {
  let outcomes = new Map<string, ManaUnit>([['', []]]);
  for (const unit of units) {
    const next = new Map<string, ManaUnit>();
    for (const chosen of outcomes.values())
      for (const symbol of unit) {
        const sorted = [...chosen, symbol].sort();
        next.set(sorted.join(''), sorted);
      }
    outcomes = next;
  }
  return [...outcomes.values()].map((chosen) => chosen.map((symbol) => [symbol]));
}

/**
 * `made` after one rider. A result that follows the ability's own choice of mana becomes one
 * alternative per outcome (one {T}, so only one is ever used), in an order that depends only on
 * the units, so a payment can find the same alternative again when it replays the activation.
 */
function productionAlternatives(made: Production, step: ProductionStep): Production[] {
  const { units, base } = made;
  // An ability that made no mana gives a rider nothing to multiply or answer (CR 106.12a).
  if (units.length === 0) return [made];
  if (step.kind === 'multiply') {
    // A unit that offers a choice keeps one choice for all its copies: "one mana of any color"
    // becomes two mana of the same color.
    const repeat = (chosen: readonly ManaUnit[], linked: boolean): Production => {
      const next = chosen.flatMap((unit) => Array.from({ length: step.factor }, () => unit));
      return { units: next, base: next.length, ...(linked ? { linked: true as const } : {}) };
    };
    if (units.every((unit) => unit.length === 1)) return [repeat(units, false)];
    if (made.linked === true || units.length === 1) return [repeat(units, true)];
    return colorOutcomes(units).map((outcome) => repeat(outcome, false));
  }
  if (step.kind === 'chosenColor') {
    // The bonus depends on the color actually produced, so a source that can make the chosen
    // color splits into two alternatives: make that color and get one more, or make only other
    // colors and get nothing.
    const { color } = step;
    const first = units.findIndex((unit) => unit.includes(color));
    if (first < 0) return [made];
    const withColor = units.map((unit, index) =>
      made.linked === true || index === first ? [color] : unit,
    );
    const without = units.map((unit) => unit.filter((symbol) => symbol !== color));
    return [
      { ...made, units: [...withColor, [color]] },
      ...(without.every((unit) => unit.length > 0) ? [{ ...made, units: without }] : []),
    ];
  }
  const own = units.slice(0, base);
  const added = units.slice(base);
  if (step.kind === 'fixed') {
    // An independent bonus: its own units, chosen apart from the land's. A land whose own mana is
    // linked ("two mana of any one color") keeps that link to its own units only, so each color
    // it can make becomes a fixed alternative and the bonus stays free.
    if (made.linked === true && units.some((unit) => unit.length > 1))
      return [...new Set(own.flat())]
        .filter((symbol) => own.every((unit) => unit.includes(symbol)))
        .map((symbol) => ({
          units: [...own.map((): ManaUnit => [symbol]), ...added, ...step.units],
          base,
        }));
    return [{ ...made, units: [...units, ...step.units] }];
  }
  // "One mana of any type that land produced". Its own mana may be fixed: the bonus is any one of
  // the types it made. When it is a choice, the bonus follows the choice, so each outcome is an
  // alternative with its mana fixed, and any other bonus keeps its own independent choice.
  if (own.every((unit) => unit.length === 1))
    return [{ ...made, units: [...units, [...new Set(own.flat())]] }];
  const outcomes: ManaUnit[][] =
    made.linked === true || own.length === 1
      ? [...new Set(own.flat())].map((symbol) => own.map(() => [symbol]))
      : colorOutcomes(own);
  return outcomes.map((outcome) => ({
    units: [...outcome, ...added, [...new Set(outcome.flat())]],
    base,
  }));
}

/**
 * What a source with a `productionSpec` makes as its activation resolves: the ability's own amount
 * and symbols read from the board as it is now, then each rider whose permanent is still there.
 * A rider alternative that no longer exists (the amount changed under a free choice of colors)
 * makes nothing, so a payment never relies on it.
 */
export function resolveProduction(
  ctx: GameContext,
  spec: ProductionSpec,
  perm: ManaAbilityContext,
): Pick<ManaAbilitySpec, 'units' | 'linked'> {
  const { riders, ...ability } = spec;
  const own = resolveDynamicAmount(
    ctx,
    resolveDynamicUnits(ctx, resolveConditionalUnits(ctx, ability, perm), perm),
    perm,
  );
  if (riders === undefined) return own;
  let made: Production = {
    units: own.units,
    base: own.units.length,
    ...(own.linked === true ? { linked: true as const } : {}),
  };
  for (const { sourceCardId, step, alternative, of } of riders) {
    if (
      !ctx.state.battlefield.some((candidate) => candidate.cardId === sourceCardId) &&
      // A rule that lasts the turn has no permanent (High Tide).
      !ctx.state.players.some((player) =>
        player.emblems.some((emblem) => emblem.id === sourceCardId),
      )
    )
      continue;
    if (made.units.length === 0) break;
    const alternatives = productionAlternatives(made, step);
    const next = alternatives.length === of ? alternatives[alternative] : undefined;
    if (next === undefined) return { units: [] };
    made = next;
  }
  return { units: made.units, ...(made.linked === true ? { linked: true as const } : {}) };
}

/**
 * "Remove X storage counters from this land: Add X mana …" as one alternative per X the land can
 * pay, one counter up to all of them. X = 0 makes no mana, so it is never worth offering.
 */
function expandRemovedCounters<T extends ManaAbilitySpec>(perm: EnginePermanent, ability: T): T[] {
  if (ability.amountFromCountersRemoved !== true) return [ability];
  const costs = ability.costs ?? TAP_COST;
  const removal = costs.find((cost) => cost.kind === 'removeCounters');
  const unit = ability.units[0];
  if (removal === undefined || removal.kind !== 'removeCounters' || unit === undefined) return [];
  return Array.from(
    { length: counterCount(perm.counters, removal.counter) },
    (_, index) =>
      ({
        ...ability,
        units: Array.from({ length: index + 1 }, () => unit),
        costs: costs.map((cost) => (cost === removal ? { ...removal, count: index + 1 } : cost)),
      }) as T,
  );
}

/**
 * May a "tap an untapped … you control" cost tap the ability's own source? Only when the cost says
 * so (`allowSelf`) and the same ability does not also tap the source with {T}: a permanent tapped
 * for {T} is no longer untapped (CR 601.2h pays the costs in any order, never one object twice).
 */
export function selfMayTap(cost: AbilityCost, costs: readonly AbilityCost[]): boolean {
  return 'allowSelf' in cost && cost.allowSelf === true && !costs.some((c) => c.kind === 'tap');
}

/** Each kind of counter on each permanent a "remove a counter from …" cost may take one from. */
export function removableCounters(
  ctx: GameContext,
  source: EnginePermanent,
  selector: Selector,
): { permanent: EnginePermanent; counter: string }[] {
  return ctx.state.battlefield
    .filter(
      (candidate) =>
        candidate.controllerId === source.controllerId &&
        matchesSelector(ctx, candidate, selector, costSource(source)),
    )
    .flatMap((permanent) =>
      Object.keys(permanent.counters)
        .filter((counter) => counterCount(permanent.counters, counter) > 0)
        .map((counter) => ({ permanent, counter })),
    );
}

/** The cards an "exile … from your graveyard" activation cost of `source` may take. */
export function graveyardCostCards(
  ctx: GameContext,
  source: EnginePermanent,
  cost: Extract<AbilityCost, { kind: 'exileCardsFromGraveyard' }>,
  /** The first card exiled for a "single graveyard" cost: the rest come from its owner's. */
  from?: PlayerId,
): EngineCardObject[] {
  const { selector } = cost;
  const matching = (player: EnginePlayerState): EngineCardObject[] =>
    player.graveyard.filter(
      (card) =>
        selector === undefined ||
        selectMatches(cardZoneCandidate(ctx, card, player.id), selector, {
          cardId: source.cardId,
          controllerId: source.controllerId,
        }),
    );
  return ctx.state.players
    .filter((player) =>
      cost.single === true
        ? from === undefined
          ? !player.hasLost && matching(player).length >= cost.count
          : player.id === from
        : player.id === source.controllerId,
    )
    .flatMap(matching);
}

/** The creatures a player could put the -1/-1 counters of a blight cost on. */
export function blightable(ctx: GameContext, playerId: PlayerId): EnginePermanent[] {
  return ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === playerId &&
      computeCharacteristics(ctx, perm).types.includes('Creature'),
  );
}

/** "You may activate abilities of creatures you control as though those creatures had haste." */
export function activatesAsThoughHaste(ctx: GameContext, playerId: PlayerId): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) => entry.static.kind === 'activateAsThoughHaste' && entry.controllerId === playerId,
  );
}

export function canPayNonManaCosts(
  ctx: GameContext,
  perm: EnginePermanent,
  costs: readonly AbilityCost[],
  announcedX?: number,
): boolean {
  for (const cost of costs) {
    switch (cost.kind) {
      case 'tap':
      case 'untapSelf':
        if (perm.tapped === (cost.kind === 'tap')) return false;
        // CR 302.6 — summoning sickness blocks {T} and {Q} costs on creatures, nothing else.
        if (
          computeCharacteristics(ctx, perm).types.includes('Creature') &&
          perm.summoningSick &&
          !hasKeyword(ctx, perm, 'haste') &&
          !activatesAsThoughHaste(ctx, perm.controllerId)
        ) {
          return false;
        }
        break;
      case 'sacrificeSelf':
        if (!canBeSacrificedAsCost(ctx, perm)) return false;
        break;
      case 'exileSelf':
        break;
      case 'unattachSelf':
        if (perm.attachedTo === null) return false;
        break;
      case 'sacrificeOther': {
        const count = cost.count ?? 1;
        const payable = ctx.state.battlefield.filter(
          (candidate) =>
            sacrificeCandidateAllowed(ctx, cost, perm, candidate) &&
            candidate.controllerId === perm.controllerId &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
        );
        if (payable.length < count) return false;
        break;
      }
      case 'tapOther': {
        const payable = ctx.state.battlefield.some(
          (candidate) =>
            (selfMayTap(cost, costs) || candidate.id !== perm.id) &&
            candidate.controllerId === perm.controllerId &&
            !candidate.tapped &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
        );
        if (!payable) return false;
        break;
      }
      case 'tapOthers': {
        const payable = ctx.state.battlefield.filter(
          (candidate) =>
            (selfMayTap(cost, costs) || candidate.id !== perm.id) &&
            candidate.controllerId === perm.controllerId &&
            !candidate.tapped &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
        );
        if (payable.length < cost.count) return false;
        break;
      }
      case 'tapXOthers': {
        // Without X announced there is nothing to count yet.
        if (announcedX === undefined) break;
        const payable = ctx.state.battlefield.filter(
          (candidate) =>
            candidate.id !== perm.id &&
            candidate.controllerId === perm.controllerId &&
            !candidate.tapped &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
        );
        if (payable.length < announcedX) return false;
        break;
      }
      case 'removeCounters': {
        const count = typeof cost.count === 'number' ? cost.count : evaluateValue(ctx, cost.count);
        if (counterCount(perm.counters, cost.counter) < count) return false;
        break;
      }
      case 'removeCountersFromAmong': {
        if (cost.fromSeveral === true) {
          const left = ctx.state.battlefield
            .filter(
              (candidate) =>
                candidate.controllerId === perm.controllerId &&
                matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
            )
            .reduce((sum, candidate) => sum + (candidate.counters[cost.counter] ?? 0), 0);
          if (left < cost.count) return false;
          break;
        }
        const payable =
          (cost.orSuspended === true && suspendedCardsOf(ctx, perm.controllerId).length > 0) ||
          ctx.state.battlefield.some(
            (candidate) =>
              candidate.controllerId === perm.controllerId &&
              (candidate.counters[cost.counter] ?? 0) >= cost.count &&
              matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
          );
        if (!payable) return false;
        break;
      }
      case 'removeAnyCounterFromAmong':
        if (removableCounters(ctx, perm, cost.selector).length === 0) return false;
        break;
      case 'putCounterOnSelf':
        break;
      case 'exertSelf':
        break;
      case 'exilePermanent':
      case 'returnPermanentToHand': {
        const payable = ctx.state.battlefield.some(
          (candidate) =>
            candidate.controllerId === perm.controllerId &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
        );
        if (!payable) return false;
        break;
      }
      case 'exileCardsFromGraveyard':
        if (graveyardCostCards(ctx, perm, cost).length < cost.count) return false;
        break;
      case 'blight':
        if (cost.count > 0 && blightable(ctx, perm.controllerId).length === 0) return false;
        break;
      case 'handCardToLibraryTop':
        if (ctx.state.players.find((p) => p.id === perm.controllerId)?.hand.length === 0)
          return false;
        break;
      case 'mill': {
        const controller = ctx.state.players.find((p) => p.id === perm.controllerId);
        if (controller === undefined || controller.library.length < cost.count) return false;
        break;
      }
      case 'payLife': {
        // CR 119.4 / 119.4b: positive life payments need enough life; zero is always payable.
        const controller = ctx.state.players.find((p) => p.id === perm.controllerId);
        if (
          controller === undefined ||
          (cost.amount > 0 &&
            (controller.life < cost.amount || playerLifeLocked(ctx, controller.id)))
        )
          return false;
        break;
      }
      case 'payLifeValue': {
        const controller = ctx.state.players.find((p) => p.id === perm.controllerId);
        const amount = evaluateValue(ctx, cost.amount, { controllerId: perm.controllerId });
        if (
          controller === undefined ||
          (amount > 0 && (controller.life < amount || playerLifeLocked(ctx, controller.id)))
        )
          return false;
        break;
      }
      case 'payEnergy': {
        const controller = ctx.state.players.find((p) => p.id === perm.controllerId);
        if (controller === undefined || controller.energy < cost.amount) return false;
        break;
      }
      case 'loyalty':
        if (cost.delta < 0 && (perm.counters['loyalty'] ?? 0) < Math.abs(cost.delta)) return false;
        break;
      case 'tapCreaturesTotalPower': {
        const available = ctx.state.battlefield.filter(
          (candidate) =>
            candidate.id !== perm.id &&
            candidate.controllerId === perm.controllerId &&
            !candidate.tapped &&
            isCreaturePermanent(ctx, candidate),
        );
        const totalPower = available.reduce(
          (sum, candidate) => sum + Math.max(0, crewPower(ctx, candidate)),
          0,
        );
        if (totalPower < cost.minPower) return false;
        break;
      }
      case 'discardCard': {
        const controller = ctx.state.players.find((p) => p.id === perm.controllerId);
        if (controller === undefined) return false;
        // "Discard a creature card" (Survival of the Fittest): only matching hand cards count.
        const selector = cost.selector;
        const discardable =
          selector === undefined
            ? controller.hand.length
            : controller.hand.filter((card) =>
                selectMatches(cardZoneCandidate(ctx, card, controller.id), selector, {
                  cardId: perm.cardId,
                  controllerId: controller.id,
                }),
              ).length;
        if (discardable < (cost.count ?? 1)) return false;
        break;
      }
      case 'discardHand':
        // Discarding the entire hand is payable even when that hand is empty.
        break;
      case 'returnUnblockedAttacker':
      case 'exileOtherCardsFromGraveyard':
        // Supported only by the spell-cost path, not battlefield activations.
        return false;
      case 'exileCardFromHand': {
        const hand = ctx.state.players.find((p) => p.id === perm.controllerId)?.hand ?? [];
        const exilable = hand.filter((card) =>
          selectMatches(
            cardZoneCandidate(ctx, card, perm.controllerId),
            cost.selector,
            costSource(perm),
          ),
        );
        if (exilable.length < (cost.count ?? 1)) return false;
        break;
      }
      case 'opponentGainsLife':
      case 'revealCardFromHand':
        return false;
      case 'discardSelf':
      case 'exileSelfFromGraveyard':
        // Paid by moving the SOURCE CARD out of hand / out of the graveyard. A battlefield
        // permanent is in neither zone, so it can never pay one. This function is only ever
        // asked about battlefield permanents; the hand and graveyard activation paths in
        // `computePriorityOptions`/`applyPriorityAction` pay these directly and never call it.
        // Falling through to the permissive `true` below is what let a battlefield creature
        // claim it could pay for its own cycling.
        return false;
      case 'mana':
        break;

      default:
        assertNever(cost, 'activation affordability');
    }
  }
  return true;
}

/** A mana ability's restriction with "the chosen type" fixed to its permanent's choice. */
function boundRestriction(
  restriction: ManaRestriction,
  chosen: string | undefined,
): ManaRestriction {
  return restriction.filter === undefined || chosen === undefined
    ? restriction
    : { ...restriction, filter: bindChosenOption(restriction.filter, chosen) };
}

/**
 * A stable key grouping mana abilities whose PRODUCTION is interchangeable: same activation
 * cost, same CR 106.6 restriction, same spend trigger, same persistence. Two abilities in one
 * group differ only in which symbols they make.
 */
function interchangeableSignature(ability: ManaAbilitySpec): string {
  return JSON.stringify([
    ability.costs ?? TAP_COST,
    ability.restriction ?? null,
    ability.spendTrigger ?? null,
    ability.uncounterableSpell ?? false,
    ability.uncounterableWhen ?? null,
    ability.hasteWhen ?? null,
    ability.persistent ?? false,
    ability.linked ?? false,
    // Two abilities that differ only in their ON-ACTIVATE rider are NOT interchangeable:
    // collapsing them would let the payment path apply the wrong permanent-side effect (or
    // apply a rider to an ability that has none). See `payManaCost`.
    ability.onActivate ?? null,
  ]);
}

/**
 * Untapped mana sources `playerId` could activate right now. A creature's {T} mana
 * ability is unavailable while summoning-sick without haste (CR 302.6).
 *
 * Two levels of structure, and the distinction between them is load-bearing:
 *
 * - **Collapsed.** Mana abilities that are interchangeable — same cost, same restriction, same
 *   rider, one mana each — become ONE source whose single unit offers every symbol as a choice.
 *   A dual-typed land, or a basic given a second type by Urborg, is exactly this: the permanent
 *   can only be tapped once, so N one-mana abilities are indistinguishable from one mana chosen
 *   among their symbols, and `planPayment`'s per-unit backtracking already solves that.
 * - **Alternatives.** Everything else is emitted as several sources SHARING the permanent's
 *   `cardId`, and `planPayment` taps at most one of them. Haven of the Spirit Dragon's plain
 *   {C} and its Dragons-only any-color are not interchangeable — collapsing them would let the
 *   restricted mana pay for anything — and neither are two abilities with different costs or
 *   different amounts.
 *
 * Alternatives replace what used to be two `UnmodeledCardError` halts here (different costs,
 * different amounts). Those halts were correct while the solver could only see one source per
 * permanent; they were never a statement that the CARD was unmodelable, and Sachi, Daughter of
 * Seshiro granting "{T}: Add {G}{G}" to a Shaman that already taps for any color used to halt a
 * real pool game on exactly that.
 */
export function manaSourcesFor(
  ctx: GameContext,
  playerId: PlayerId,
  includeZeroProduction = false,
  order: 'payment' | 'board' = 'payment',
  /**
   * Mana abilities of cards in hand (Spirit Guides). Payments include them; a description of the
   * board (a view, the manual-mana list in board order) and the stateful planner do not.
   */
  includeHand = true,
): ManaSource[] {
  countWork('manaSourceListings');
  // Reads only: one layer digest serves every source's queries (`withReadScope`).
  return withReadScope(ctx, () =>
    manaSources(ctx, playerId, includeZeroProduction, order, includeHand),
  );
}

function manaSources(
  ctx: GameContext,
  playerId: PlayerId,
  includeZeroProduction: boolean,
  order: 'payment' | 'board',
  includeHand: boolean,
): ManaSource[] {
  const sources: ManaSource[] = [];
  // Preserve creatures for combat whenever a land or noncreature source can do the job.
  // Equal-priority permanents retain battlefield order, preserving determinism.
  const priority = (types: readonly string[]): number =>
    types.includes('Land') ? 0 : types.includes('Creature') ? 2 : 1;
  const permanents = controlledPermanents(ctx, playerId)
    .map((perm, index) => ({ perm, index, chars: computeCharacteristics(ctx, perm) }))
    .sort((a, b) => priority(a.chars.types) - priority(b.chars.types) || a.index - b.index);
  const tierByCard = new Map(
    permanents.map(({ perm, chars }) => [perm.cardId, priority(chars.types)]),
  );
  const statics = gatherRuleStatics(ctx);
  const discountsActivations = statics.some(
    ({ static: rule }) => rule.kind === 'costReduction' && rule.appliesTo === 'activate',
  );
  for (const { perm, chars } of permanents) {
    // Grand Abolisher bars opponents from activating abilities of artifacts, creatures and
    // enchantments during its controller's turn — and a mana ability is an activated ability
    // (CR 605.1a), so the restriction reaches Sol Ring and Birds of Paradise too. Checked here
    // rather than only in `computePriorityOptions`, because a source that cannot be activated
    // is not available to pay for anything either.
    if (activatingAbilitiesBlockedFor(ctx, playerId, perm, statics, true)) continue;
    // Mana abilities are computed, not printed: a layer-4 subtype change replaces them
    // (Blood Moon → a Mountain that taps for R), layer 6 can remove them outright, and layer 6
    // can also GRANT them (Chromatic Lantern).
    for (const ability of chars.manaAbilities) assertManaRiders(perm.name, ability.onActivate);
    let abilities = chars.manaAbilities
      /*
       * A mana ability whose cost includes {X} still cannot be honoured. There is nobody to
       * announce X for a mana ability — it is activated by the payment solver, not by a player
       * at priority — so the cost has no value and would go uncharged. No printed card does
       * this; the guard is here because an override could author one.
       *
       * The rest of the mana-in-cost family IS honoured now: `ManaSource.manaCost` carries it
       * and `planPayment`'s second pass pays for its own sources. See `mana/cost.ts`.
       */
      .filter((a) => !(a.costs ?? []).some((c) => c.kind === 'mana' && (c.cost.x ?? 0) > 0))
      // "Activated abilities of creatures you control cost {2} less" (Training Grounds) prices a
      // mana ability's own mana cost too.
      .map((a) =>
        discountsActivations && (a.costs ?? []).some((c) => c.kind === 'mana')
          ? { ...a, costs: discountedManaCosts(ctx, playerId, perm, a.costs ?? [], statics) }
          : a,
      )
      // "Activate only as an instant" (Lion's Eye Diamond): never while paying for something.
      .filter((a) => order === 'board' || (a.onlyAsInstant !== true && a.manualOnly !== true))
      .filter((a) => a.oncePerTurn !== true || perm.onceManaUsedThisTurn !== true)
      .filter(
        (a) =>
          a.sorceryOnly !== true ||
          (ctx.state.currentTurnPlayer === playerId &&
            ctx.state.stack.length === 0 &&
            (ctx.state.phase === 'precombatMain' || ctx.state.phase === 'postcombatMain')),
      )
      // "Activate only if you control a Dragon" — an unavailable source is not a source.
      .filter(
        (a) =>
          a.condition === undefined ||
          evaluateCondition(ctx, a.condition, {
            cardId: perm.cardId,
            controllerId: perm.controllerId,
          }),
      )
      .map((a) => ({
        ...resolveDynamicAmount(
          ctx,
          resolveDynamicUnits(ctx, resolveConditionalUnits(ctx, a, perm), perm),
          perm,
        ),
        ...(!activationInvariantProduction(a)
          ? { stateDependentProduction: true as const, productionSpec: a as ProductionSpec }
          : {}),
      }))
      .flatMap((a) => expandSacrificedManaValue(ctx, perm, a))
      .flatMap((a) => expandRemovedCounters(perm, a))
      // A dynamic source can resolve to nothing at all — Fellwar Stone with no opposing
      // lands taps for no mana, so it must not be offered as a payment source.
      .filter(
        (a) => a.units.length > 0 || (includeZeroProduction && a.productionSpec !== undefined),
      )
      // Not every mana ability costs {T}: "Sacrifice this creature: Add {R}{R}" is available
      // from a tapped, summoning-sick creature. Availability is per ability, not per permanent.
      .filter((a) => canPayNonManaCosts(ctx, perm, a.costs ?? TAP_COST));

    // Riders that read what the land produced go first, then independent fixed bonuses, so the
    // order of the permanents on the battlefield never changes what a payment may make.
    // A replacement ("it produces twice as much of that mana instead") changes the ability's own
    // mana, so it goes before all of them.
    const riderOrder = [
      ...statics.filter(
        (entry) =>
          entry.static.kind === 'manaActivationRider' && entry.static.add.kind === 'multiply',
      ),
      ...statics.filter(
        (entry) =>
          entry.static.kind === 'manaActivationRider' &&
          entry.static.add.kind !== 'fixed' &&
          entry.static.add.kind !== 'forEach' &&
          entry.static.add.kind !== 'multiply',
      ),
      ...statics.filter(
        (entry) =>
          entry.static.kind === 'manaActivationRider' &&
          (entry.static.add.kind === 'fixed' || entry.static.add.kind === 'forEach'),
      ),
    ];
    // How many units each ability made before any rider added to it: "one mana of any type that
    // land produced" reads the land's own mana, never another trigger's bonus (CR 605.1b, each
    // triggered mana ability resolves on its own).
    const baseUnits = new Map<object, number>();
    const baseOf = (ability: { units: ManaUnit[] }): number =>
      baseUnits.get(ability) ?? ability.units.length;
    for (const entry of riderOrder) {
      const rider = entry.static;
      if (rider.kind !== 'manaActivationRider') continue;
      const riderSource = ctx.state.battlefield.find(
        (candidate) => candidate.cardId === entry.sourceCardId,
      );
      const attachedToCardId =
        riderSource?.attachedTo === undefined
          ? undefined
          : ctx.state.battlefield.find((candidate) => candidate.id === riderSource.attachedTo)
              ?.cardId;
      if (
        !matchesSelector(ctx, perm, rider.source, {
          cardId: entry.sourceCardId,
          controllerId: entry.controllerId,
          ...(attachedToCardId !== undefined ? { attachedToCardId } : {}),
        })
      )
        continue;
      if (
        rider.namedLikeExiled === true &&
        !ctx.state.exile.some(
          (card) =>
            riderSource?.exiledWithIds?.includes(card.id) === true &&
            card.name === (chars.name ?? perm.name),
        )
      )
        continue;
      // "Tapped for mana" is activating a mana ability with {T} in its cost (CR 106.12).
      const riderApplies = (ability: ManaAbilitySpec): boolean =>
        rider.anyManaAbility === true ||
        (ability.costs ?? TAP_COST).some((cost) => cost.kind === 'tap');

      let step: ProductionStep;
      if (rider.add.kind === 'chosenColorIfProduced') {
        const chosen = riderSource?.chosenOption;
        const color = (['W', 'U', 'B', 'R', 'G'] as const).find((symbol) => symbol === chosen);
        if (color === undefined) continue;
        step = { kind: 'chosenColor', color };
      } else if (rider.add.kind === 'forEach') {
        const { unit, count } = rider.add;
        const made = evaluateValueIn(ctx, count, {
          controllerId: entry.controllerId,
          sourceCardId: entry.sourceCardId,
        });
        if (made <= 0) continue;
        step = { kind: 'fixed', units: Array.from({ length: made }, () => unit) };
      } else step = rider.add;
      abilities = abilities.flatMap((ability) => {
        if (!riderApplies(ability)) return [ability];
        const { linked, productionSpec, ...rest } = ability;
        const before: Production = {
          units: ability.units,
          base: baseOf(ability),
          ...(linked === true ? { linked: true as const } : {}),
        };
        const alternatives = productionAlternatives(before, step);
        if (alternatives[0] === before) return [ability];
        // The payment search replays an activation, so it needs the ability itself and what each
        // rider did to it, not only the units they come to now.
        const spec: ProductionSpec = productionSpec ?? ability;
        return alternatives.map((made, alternative) => {
          const next = {
            ...rest,
            ...(rider.damage === undefined
              ? {}
              : {
                  onActivate: [
                    ...(rest.onActivate ?? []),
                    {
                      op: 'damageController' as const,
                      amount: rider.damage,
                      sourceCardId: entry.sourceCardId,
                    },
                  ],
                }),
            units: made.units,
            ...(made.linked === true ? { linked: true as const } : {}),
            stateDependentProduction: true as const,
            productionSpec: {
              ...spec,
              riders: [
                ...(spec.riders ?? []),
                { sourceCardId: entry.sourceCardId, step, alternative, of: alternatives.length },
              ],
            },
          };
          baseUnits.set(next, made.base);
          return next;
        });
      });
    }
    if (abilities.length === 0) continue;

    // Group interchangeable abilities, preserving first-seen order for determinism.
    const groups = new Map<
      string,
      (ManaAbilitySpec & { stateDependentProduction?: true; productionSpec?: ProductionSpec })[]
    >();
    for (const ability of abilities) {
      const key =
        interchangeableSignature(ability) +
        String(ability.stateDependentProduction ?? false) +
        JSON.stringify(ability.productionSpec);
      const group = groups.get(key);
      if (group === undefined) groups.set(key, [ability]);
      else group.push(ability);
    }

    for (const group of groups.values()) {
      const first = group[0]!;
      const rider = {
        costs: first.costs ?? TAP_COST,
        ...(group.some((a) => a.stateDependentProduction)
          ? { stateDependentProduction: true as const }
          : {}),
        ...(first.productionSpec === undefined ? {} : { productionSpec: first.productionSpec }),
        // Lifted out of `costs` so the payment solver can see it without knowing what an
        // `AbilityCost` is — a filter land's `{W/B}`, Cabal Coffers' `{2}`.
        ...(manaCostComponent(first.costs ?? TAP_COST) !== undefined
          ? { manaCost: manaCostComponent(first.costs ?? TAP_COST) as ParsedManaCost }
          : {}),
        // "Spend this mana only to cast a creature spell of the chosen type" reads THIS
        // permanent's choice, and the mana is checked later with no permanent to read it from.
        ...(first.restriction !== undefined
          ? { restriction: boundRestriction(first.restriction, perm.chosenOption) }
          : {}),
        ...(first.spendTrigger !== undefined ? { spendTrigger: first.spendTrigger } : {}),
        ...(first.uncounterableSpell === true ? { uncounterableSpell: true as const } : {}),
        ...(first.uncounterableWhen === undefined
          ? {}
          : { uncounterableWhen: first.uncounterableWhen }),
        ...(first.hasteWhen === undefined ? {} : { hasteWhen: first.hasteWhen }),
        ...(first.persistent === true ? { persistent: true } : {}),
        ...(first.oncePerTurn === true ? { oncePerTurn: true as const } : {}),
        // Mana a rider adds comes from the rider's own permanent, so only plain production counts.
        ...(chars.supertypes.includes('Snow') && (first.productionSpec?.riders ?? []).length === 0
          ? { snow: true as const }
          : {}),
        ...(chars.types.includes('Creature') && (first.productionSpec?.riders ?? []).length === 0
          ? { creature: true as const }
          : {}),
        ...(first.manualOnly === true || first.onlyAsInstant === true
          ? { handOnly: true as const }
          : {}),
        ...(first.linked === true ? { linked: true as const } : {}),
        ...(first.amountFromCountersRemoved === true
          ? { countersRemovedForMana: true as const }
          : {}),
        ...(first.onActivate !== undefined ? { onActivate: first.onActivate } : {}),
      };
      // Collapse only when every member makes exactly one mana; otherwise the members differ in
      // AMOUNT, which is a real choice and belongs to the alternatives path below.
      if (group.length > 1 && group.every((a) => a.units.length === 1)) {
        const symbols: (Color | 'C')[] = [];
        for (const ability of group) {
          for (const symbol of ability.units[0] as ManaUnit) {
            if (!symbols.includes(symbol)) symbols.push(symbol);
          }
        }
        sources.push({ cardId: perm.cardId, units: [symbols], ...rider });
        continue;
      }
      for (const ability of group) {
        sources.push({ cardId: perm.cardId, units: ability.units, ...rider });
      }
    }
  }
  // Within a tier, spend first what the player's other spells and abilities need least, so a
  // payment leaves the colors they still want untapped where it can (`mana/tap-preference.ts`).
  // A list shown to the player (manual mana, ADR 0030) keeps board order instead.
  const preferred =
    order === 'board'
      ? sources
      : spentLast(
          orderByKeepValue(
            sources,
            (cardId) => tierByCard.get(cardId) ?? 0,
            () => otherManaDemand(ctx, playerId),
          ),
          (cardId) => tierByCard.get(cardId) ?? 0,
        );
  const boardSources = preferred.flatMap((source) => {
    if (source.costs.every((cost) => ['tap', 'mana', 'exertSelf'].includes(cost.kind)))
      return [source];
    const perm = ctx.state.battlefield.find((p) => p.cardId === source.cardId)!;
    const player = ctx.state.players.find((p) => p.id === playerId)!;
    const resources: NonNullable<ManaSource['resources']>[number][] = [];
    const sacrifices: string[][] = [];
    const taps: string[][] = [];
    let limit = Infinity;
    for (const cost of source.costs) {
      if (cost.kind === 'tap' || cost.kind === 'sacrificeSelf' || cost.kind === 'exileSelf')
        limit = 1;
      if (cost.kind === 'payLife' || cost.kind === 'payLifeValue') {
        const amount =
          cost.kind === 'payLife'
            ? cost.amount
            : evaluateValue(ctx, cost.amount, { controllerId: playerId });
        resources.push({ key: 'life', amount, available: Math.max(0, player.life) });
        if (amount > 0) limit = Math.min(limit, Math.floor(player.life / amount));
      }
      if (cost.kind === 'mill') {
        // A replacement can mill more than the cost asks for (Bruvac), but the cost itself still
        // needs only its own count (CR 701.17b), so the last activation may run the library out.
        const amount = cost.count * lossFactor(ctx, playerId, 'mill');
        const available = player.library.length + amount - cost.count;
        resources.push({ key: 'library', amount, available });
        limit = Math.min(limit, Math.floor(available / amount));
      }
      if (cost.kind === 'payEnergy') {
        resources.push({ key: 'energy', amount: cost.amount, available: player.energy });
        if (cost.amount > 0) limit = Math.min(limit, Math.floor(player.energy / cost.amount));
      }
      if (cost.kind === 'removeCounters') {
        const amount = typeof cost.count === 'number' ? cost.count : evaluateValue(ctx, cost.count);
        const available = counterCount(perm.counters, cost.counter);
        resources.push({ key: `${perm.cardId}:counter:${cost.counter}`, amount, available });
        if (amount > 0) limit = Math.min(limit, Math.floor(available / amount));
      }
      if (cost.kind === 'sacrificeOther') {
        const candidates = ctx.state.battlefield
          .filter(
            (p) =>
              p.controllerId === playerId &&
              sacrificeCandidateAllowed(ctx, cost, perm, p) &&
              matchesSelector(ctx, p, cost.selector, costSource(perm)),
          )
          .map((p) => p.cardId);
        const count = cost.count ?? 1;
        for (let i = 0; i < count; i++) sacrifices.push(candidates);
        limit = Math.min(limit, Math.floor(candidates.length / count));
      }
      if (cost.kind === 'tapOther' || cost.kind === 'tapOthers') {
        const candidates = ctx.state.battlefield
          .filter(
            (p) =>
              (selfMayTap(cost, source.costs) || p.id !== perm.id) &&
              p.controllerId === playerId &&
              !p.tapped &&
              matchesSelector(ctx, p, cost.selector, {
                cardId: perm.cardId,
                controllerId: playerId,
              }),
          )
          .map((p) => p.cardId);
        const count = cost.kind === 'tapOthers' ? cost.count : 1;
        for (let i = 0; i < count; i++) taps.push(candidates);
        // Without {T} the ability repeats for as long as untapped permanents remain: nine Elves
        // activate Heritage Druid three times.
        limit = Math.min(limit, Math.floor(candidates.length / count));
      }
    }
    const shared = {
      ...(resources.length > 0 ? { resources } : {}),
      ...(sacrifices.length > 0 ? { sacrifices } : {}),
      ...(taps.length > 0 ? { taps } : {}),
    };
    // One activation removing X counters does all that several removing fewer would, so a payment
    // is offered one. Without {T} in its cost it is separate from the permanent's {T} abilities:
    // Dreadship Reef's own {C} may pay the {1}.
    if (source.countersRemovedForMana === true)
      return [
        {
          ...source,
          ...shared,
          ...(source.costs.some((cost) => cost.kind === 'tap') ? {} : { activation: 0 }),
        },
      ];
    if (!Number.isFinite(limit) || limit <= 1) {
      // A repeating tap cost is separate from the permanent's own {T} abilities, even once: Relic of
      // Legends taps for mana and taps your one legendary creature for mana.
      const separate = taps.length > 0 && !source.costs.some((cost) => cost.kind === 'tap');
      return [{ ...source, ...shared, ...(separate ? { activation: 0 } : {}) }];
    }
    return Array.from({ length: limit }, (_, activation) => ({ ...source, ...shared, activation }));
  });
  if (!includeHand || order === 'board') return boardSources;
  return [...boardSources, ...handManaSources(ctx, playerId)];
}

/**
 * "Exile this card from your hand: Add {R}." (Simian Spirit Guide, CR 605.1a): a mana ability of a
 * card in its owner's hand. Listed after every permanent, and `planPayment` reaches for one only
 * when the payment cannot be made without it, fewest first, so a spare card is never exiled.
 */
function handManaSources(ctx: GameContext, playerId: PlayerId): ManaSource[] {
  const player = ctx.state.players.find((p) => p.id === playerId);
  if (player === undefined) return [];
  const sources: ManaSource[] = [];
  for (const card of player.hand) {
    const ability = ctx.defs.get(card.oracleId)?.handManaAbility;
    if (ability === undefined) continue;
    sources.push({ cardId: card.cardId, units: ability.units, costs: [], fromHand: true });
  }
  return sources;
}

/**
 * The mana costs `playerId` may want to pay next: spells in hand (and their hand-activated
 * abilities, such as ninjutsu), commanders waiting in the command zone, and the activated
 * abilities of their permanents. A spell already on the stack is not here: it is being paid for,
 * not competing with the payment. Read only to rank sources (`orderByKeepValue`), never for
 * legality, so a cost missing here costs a worse tap choice and nothing else.
 */
export function otherManaDemand(ctx: GameContext, playerId: PlayerId): ParsedManaCost[] {
  const player = ctx.state.players.find((p) => p.id === playerId);
  if (player === undefined) return [];
  const costs: ParsedManaCost[] = [];
  const abilityCost = (activated: { costs: readonly AbilityCost[] }): void => {
    const mana = manaCostComponent(activated.costs);
    if (mana !== undefined) costs.push(mana);
  };
  for (const card of player.hand) {
    const def = ctx.defs.get(card.oracleId);
    if (def === undefined) continue;
    if (def.manaCost !== null) costs.push(def.manaCost);
    for (const activated of def.activatedAbilities)
      if (activated.zone === 'hand') abilityCost(activated);
  }
  for (const card of player.commandZone) {
    const cost = card.isCommander ? ctx.defs.get(card.oracleId)?.manaCost : null;
    if (cost !== undefined && cost !== null) costs.push(cost);
  }
  for (const perm of controlledPermanents(ctx, playerId)) {
    const def = ctx.defs.get(perm.oracleId);
    const activated =
      computeCharacteristics(ctx, perm).activatedAbilities ?? def?.activatedAbilities;
    for (const ability of activated ?? [])
      if (ability.zone === undefined || ability.zone === 'battlefield') abilityCost(ability);
  }
  return costs;
}

/** Best-effort preview of mana symbols produced by a set of mana abilities. */
export function previewManaAbilities(
  ctx: GameContext,
  abilities: readonly ManaAbilitySpec[],
  playerId: PlayerId,
  sourceKey = 'preview',
): (Color | 'C')[] {
  const stub: ManaAbilityContext = {
    id: `${sourceKey}-${playerId}` as ObjectId,
    cardId: `${sourceKey}-${playerId}`,
    controllerId: playerId,
  };
  const symbols: (Color | 'C')[] = [];
  const add = (sym: Color | 'C'): void => {
    if (!symbols.includes(sym)) symbols.push(sym);
  };
  for (const ability of abilities) {
    if (
      ability.condition !== undefined &&
      !evaluateCondition(ctx, ability.condition, { cardId: stub.cardId, controllerId: playerId })
    )
      continue;
    const resolved = resolveDynamicUnits(ctx, resolveConditionalUnits(ctx, ability, stub), stub);
    for (const unit of resolved.units) for (const sym of unit) add(sym);
  }
  return symbols;
}

/** Best-effort preview of what a land card WOULD produce if played right now. */
export function previewLandManaSymbols(
  ctx: GameContext,
  def: CardDefinition,
  playerId: PlayerId,
): (Color | 'C')[] {
  return previewManaAbilities(ctx, def.manaAbilities, playerId, `preview-${def.oracleId}`);
}
/** One card's `RuleStatic` plus who contributes it, for `gatherRuleStatics`. */
export interface RuleStaticEntry {
  static: RuleStatic;
  sourceCardId: string;
  sourceOracleId: OracleId;
  controllerId: PlayerId;
}

/**
 * Every active rule-modifying static in the game right now (`RuleStatic` — cost reduction,
 * "can't be countered", "can't cast spells", casting from a non-hand zone; see `rule-statics.ts`).
 *
 * Battlefield permanents always contribute theirs. A card in a COMMAND ZONE contributes only a
 * cost reduction marked `alsoFromCommandZone` (Eminence, CR 702.114) — the one shape any printed
 * Eminence card in this pool uses; a card can never be in both zones at once, so this never
 * double-counts a permanent that is also on the battlefield.
 */
export function gatherRuleStatics(ctx: GameContext): RuleStaticEntry[] {
  // Inside a read scope the battlefield cannot change, so one gathering serves every query in
  // it: a priority menu asks once per card considered and once per mana source listing. The
  // command zones are not a digest input, so the memo also checks they are the same arrays at
  // the same lengths. Callers only read the result.
  const scope = readScopeToken(ctx);
  if (scope !== undefined) {
    const memo = RULE_STATICS.get(scope);
    if (memo !== undefined && memo.defs === ctx.defs && sameCommandZones(ctx, memo.zones))
      return memo.out;
    const out = gatherRuleStaticsNow(ctx);
    RULE_STATICS.set(scope, {
      defs: ctx.defs,
      zones: ctx.state.players.map((player) => [player.commandZone, player.commandZone.length]),
      out,
    });
    return out;
  }
  return gatherRuleStaticsNow(ctx);
}

const RULE_STATICS = new WeakMap<
  object,
  { defs: object; zones: [readonly unknown[], number][]; out: RuleStaticEntry[] }
>();

function sameCommandZones(ctx: GameContext, zones: [readonly unknown[], number][]): boolean {
  const players = ctx.state.players;
  if (players.length !== zones.length) return false;
  for (let i = 0; i < players.length; i++) {
    const zone = players[i]!.commandZone;
    if (zone !== zones[i]![0] || zone.length !== zones[i]![1]) return false;
  }
  return true;
}

/** Does a static of `def` give permanents a rule (`addRuleStatic`)? One answer per definition. */
const GRANTS_RULE_STATIC = new WeakMap<CardDefinition, boolean>();
function grantsRuleStatic(def: CardDefinition): boolean {
  let answer = GRANTS_RULE_STATIC.get(def);
  if (answer === undefined) {
    answer = def.staticEffects.some(({ op }) => op.layer === 6 && 'addRuleStatic' in op);
    GRANTS_RULE_STATIC.set(def, answer);
  }
  return answer;
}

function gatherRuleStaticsNow(ctx: GameContext): RuleStaticEntry[] {
  const out: RuleStaticEntry[] = [];
  let all: Map<string, Characteristics> | undefined;
  const granting =
    ctx.state.battlefield.some((perm) => {
      const def = ctx.defs.get(perm.oracleId);
      return def !== undefined && grantsRuleStatic(def);
    }) ||
    // A resolved ability can give one too (Elrond of the White Council).
    ctx.state.effects.some(
      (effect) =>
        effect.kind === 'changeCharacteristics' &&
        effect.changes?.some(({ op }) => 'addRuleStatic' in op) === true,
    );
  for (const perm of ctx.state.battlefield) {
    if (perm.faceDown && !granting) continue;
    const printed = ctx.defs.get(perm.oracleId);
    if (printed === undefined) continue;
    const def = selectedPermanentDefinition(printed, perm.face, perm.unlockedDoors);
    const printedRuleStatics =
      perm.transformed && def.backFace !== undefined ? def.backFace.ruleStatics : def.ruleStatics;
    if (printedRuleStatics.length === 0 && !granting) continue;
    // One lookup for the whole board: `computeCharacteristics` per permanent digests the whole
    // board each time, which made this quadratic and `manaSourcesFor` cubic on a big board.
    all ??= computeAllCharacteristics(ctx);
    const chars = all.get(perm.cardId);
    if (chars === undefined) throw new Error(`engine bug: no characteristics for ${perm.name}`);
    // A rule another effect gave it outlasts the loss of its own (CR 613.7): layer 6 settled that.
    const printedNow = chars.loseAbilities || perm.faceDown ? [] : printedRuleStatics;
    for (const rs of [...printedNow, ...(chars.grantedRuleStatics ?? [])]) {
      if (rs.kind === 'costReduction' && rs.selfOnly === true) continue;
      out.push({
        static: rs,
        sourceCardId: perm.cardId,
        sourceOracleId: perm.oracleId,
        controllerId: perm.controllerId,
      });
    }
  }
  for (const player of ctx.state.players) {
    for (const obj of player.commandZone) {
      const def = ctx.defs.get(obj.oracleId);
      if (def === undefined) continue;
      for (const rs of def.ruleStatics) {
        if (rs.kind === 'costReduction' && rs.alsoFromCommandZone === true) {
          out.push({
            static: rs,
            sourceCardId: obj.cardId,
            sourceOracleId: obj.oracleId,
            controllerId: obj.ownerId,
          });
        }
      }
    }
    // An emblem's abilities function from the command zone, for its owner (CR 114.4).
    for (const emblem of player.emblems)
      for (const rs of emblem.ruleStatics ?? [])
        out.push({
          static: rs,
          sourceCardId: emblem.id,
          sourceOracleId: emblem.id as OracleId,
          controllerId: emblem.controllerId,
        });
  }
  return out;
}

/**
 * The spell `def` as a selector candidate while `casterId` casts it (CR 601.2a-b): its printed
 * characteristics, with the types an off-battlefield static adds (Biotransference). A spell's
 * filter ("noncreature spells", "green creature spells") reads this.
 */
export function spellCandidate(
  ctx: GameContext,
  casterId: PlayerId,
  def: CardDefinition,
  cardId: string,
): SelectorCandidate {
  return {
    cardId,
    controllerId: casterId,
    types: offBattlefieldTypes(ctx, def.types, casterId),
    supertypes: def.supertypes,
    subtypes: offBattlefieldSubtypes(ctx, def, casterId),
    colors: def.colors,
    power: def.power ?? 0,
    keywords: def.keywords,
    manaValue: spellManaValue(def, 0),
    isToken: false,
    enteredThisTurn: false,
  };
}

/** The keyword abilities statics give `spell` as `casterId` casts it, one for each instance. */
export function grantedSpellKeywords(
  ctx: GameContext,
  casterId: PlayerId,
  spell: SpellBeingCast,
): GrantedSpellKeyword[] {
  let candidate: SelectorCandidate | undefined;
  const printed = spell.def.ruleStatics.flatMap((rule) =>
    rule.kind === 'hasSpellKeyword' ? [rule.grants] : [],
  );
  const granted = gatherRuleStatics(ctx).flatMap(({ static: rule, controllerId, sourceCardId }) => {
    if (rule.kind !== 'spellsHaveKeyword' || controllerId !== casterId) return [];
    candidate ??= spellCandidate(ctx, casterId, spell.def, spell.cardId);
    return rule.filter === undefined ||
      selectMatches(candidate, rule.filter, { cardId: sourceCardId, controllerId })
      ? [rule.grants]
      : [];
  });
  return [...printed, ...granted];
}

/** The spell being priced or timed: the face cast, and the card it is cast from. */
export interface SpellBeingCast {
  def: CardDefinition;
  cardId: string;
}

/**
 * The generic mana every cost increase adds to a spell `casterId` casts from `zone` (CR 601.2f).
 * Increases apply before reductions, including to a zero alternative mana cost and to a spell
 * cast without paying its mana cost (CR 118.9d), and change no mana value.
 *
 * - `opponentNonHandSpellCostIncrease` (Aven Interrupter): opponents' spells from a graveyard or
 *   exile.
 * - `spellCostIncrease` (Thalia, Grand Arbiter, Defense Grid): spells matching its filter.
 */
export function spellCostIncreaseFor(
  ctx: GameContext,
  casterId: PlayerId,
  zone: string,
  spell: SpellBeingCast,
): number {
  let total = 0;
  let candidate: SelectorCandidate | undefined;
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind === 'opponentNonHandSpellCostIncrease') {
      if (entry.controllerId !== casterId && (zone === 'graveyard' || zone === 'exile'))
        total += rule.amount;
      continue;
    }
    if (rule.kind !== 'spellCostIncrease') continue;
    if (rule.opponentsOnly === true && entry.controllerId === casterId) continue;
    if (rule.yoursOnly === true && entry.controllerId !== casterId) continue;
    if (rule.exceptCastersTurn === true && ctx.state.currentTurnPlayer === casterId) continue;
    if (rule.filter !== undefined) {
      candidate ??= spellCandidate(ctx, casterId, spell.def, spell.cardId);
      const from: SelectorSource = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
      if (!selectMatches(candidate, rule.filter, from)) continue;
    }
    total += rule.amount;
  }
  return total;
}

/** Life paid rather than an exiled card's mana cost (Inside Information): nothing for 0. */
export function exiledLifeCost(
  card: EngineCardObject,
  manaCost: ParsedManaCost | null,
): { kind: 'payLife'; amount: number }[] {
  const life = manaValueOf(manaCost);
  return card.playableForLife === true && life > 0 ? [{ kind: 'payLife', amount: life }] : [];
}

/**
 * "For each nonland card type, you may cast a spell of that type from among the exiled cards"
 * (Aminatou's Augury): whether the spells cast that way and this one can each use up a type of
 * their own. A spell with several types uses only one of them.
 */
export function exiledTypeAllows(
  ctx: GameContext,
  card: EngineCardObject,
  types: readonly string[],
): boolean {
  const group = card.playableOneOfType;
  if (group === undefined) return true;
  const earlier = ctx.state.castsByType?.[group] ?? [];
  if (card.playableOnceAs !== undefined)
    return earlier.length === 0 && types.includes(card.playableOnceAs);
  const spells = [...earlier, types];
  const usedBy = new Map<string, number>();
  const place = (spell: number, seen: Set<string>): boolean =>
    (spells[spell] ?? []).some((type) => {
      if (type === 'Land' || seen.has(type)) return false;
      seen.add(type);
      const holder = usedBy.get(type);
      if (holder !== undefined && !place(holder, seen)) return false;
      usedBy.set(type, spell);
      return true;
    });
  return spells.every((_, index) => place(index, new Set()));
}

/** What an exiled card says its own casting costs more (Soul Partition). */
export function exiledCastTax(card: EngineCardObject, casterId: PlayerId): number {
  return card.zone === 'exile' &&
    card.castTax !== undefined &&
    card.castTax.controllerId !== casterId
    ? card.castTax.amount
    : 0;
}

/** Has `playerId` already cast a spell matching `filter` this turn ("the first … each turn")? */
export function castMatchingSpellThisTurn(
  ctx: GameContext,
  playerId: PlayerId,
  filter: Selector | undefined,
  source: SelectorSource,
  afterSpells = 0,
): boolean {
  return (ctx.state.players.find((p) => p.id === playerId)?.spellsCastThisTurnRecords ?? [])
    .slice(afterSpells)
    .some((record) => filter === undefined || selectMatches(record.candidate, filter, source));
}

export type PermanentGains = NonNullable<
  Extract<RuleStatic, { kind: 'playFromZone' }>['permanentGains']
>;

/**
 * The flash permissions `playerId` has now (CR 601.3b): a turn-long grant (Borne Upon a Wind)
 * makes every spell instant-speed; each `castAsThoughFlash` static adds its filter. `null` when
 * there is none, the common case, so timing checks can skip the per-spell test.
 */
export interface FlashPermissions {
  all: boolean;
  filtered: { filter: Selector; source: SelectorSource }[];
}

export function flashPermissionsFor(ctx: GameContext, playerId: PlayerId): FlashPermissions | null {
  let all = ctx.state.flashPermissionTurn?.[playerId] === ctx.state.turnNumber;
  const filtered: FlashPermissions['filtered'] = [];
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'castAsThoughFlash') continue;
    if (rule.allPlayers !== true && entry.controllerId !== playerId) continue;
    const source = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
    if (
      (rule.firstMatchingSpellOfTurn === true || rule.nextMatchingSpell === true) &&
      castMatchingSpellThisTurn(ctx, playerId, rule.filter, source, rule.afterSpells)
    )
      continue;
    if (rule.condition !== undefined && !evaluateCondition(ctx, rule.condition, source)) continue;
    if (rule.filter === undefined) all = true;
    else filtered.push({ filter: rule.filter, source });
  }
  return all || filtered.length > 0 ? { all, filtered } : null;
}

/** One way a `castWithoutPayingManaCost` rule static lets a player pay for a spell. */
export interface AlternativeCostPermission {
  /** The permanent whose ability this is. */
  sourceCardId: string;
  sourceName: string;
  cost: ParsedManaCost;
  /** What is paid besides or instead of mana (Dream Halls, Marshland Bloodcaster). */
  costs: readonly AbilityCost[];
  asThoughFlash: boolean;
  /** "Once each turn": what `state.onceEachTurnActionsTaken` records when it is used. */
  onceKey?: string;
}

function paidInstead(
  paidWith: Extract<RuleStatic, { kind: 'castWithoutPayingManaCost' }>['paidWith'],
  colors: readonly Color[],
  manaValue: number,
): AbilityCost[] {
  if (paidWith === 'discardSharingColor')
    return [{ kind: 'discardCard', selector: anyOf(...colors.map(ofColor)) }];
  return paidWith === 'lifeEqualToManaValue' && manaValue > 0
    ? [{ kind: 'payLife', amount: manaValue }]
    : [];
}

/**
 * The alternative costs `playerId` may pay for `spell`, cast from `zone`, by a rule static
 * (Dracogenesis, Omniscience, Fist of Suns). The filters read the spell as it would be cast. A
 * permission that another one makes pointless (the same cost, at no fewer times) is left out.
 */
export function alternativeCostPermissions(
  ctx: GameContext,
  playerId: PlayerId,
  spell: SpellBeingCast,
  zone: string,
): AlternativeCostPermission[] {
  if (spell.def.types.includes('Land')) return [];
  let candidate: SelectorCandidate | undefined;
  const found: AlternativeCostPermission[] = [];
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'castWithoutPayingManaCost') continue;
    if (entry.controllerId !== playerId && rule.allPlayers !== true) continue;
    if (rule.from !== undefined && rule.from !== zone) continue;
    if (rule.yourTurnOnly === true && ctx.state.currentTurnPlayer !== playerId) continue;
    if (
      rule.nextMatchingSpell === true &&
      castMatchingSpellThisTurn(
        ctx,
        playerId,
        rule.filter,
        { cardId: entry.sourceCardId, controllerId: entry.controllerId },
        rule.afterSpells,
      )
    )
      continue;
    candidate ??= spellCandidate(ctx, playerId, spell.def, spell.cardId);
    if (rule.paidWith === 'discardSharingColor' && candidate.colors.length === 0) continue;
    if (
      rule.filter !== undefined &&
      !selectMatches(candidate, rule.filter, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      })
    )
      continue;
    if (
      rule.maxManaValue !== undefined &&
      spellManaValue(spell.def, 0) >
        evaluateValueIn(ctx, rule.maxManaValue, {
          controllerId: entry.controllerId,
          sourceCardId: entry.sourceCardId,
        })
    )
      continue;
    const permanent = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
    const onceKey =
      rule.oncePerTurn === true
        ? `alternativeCost:${permanent?.id ?? entry.sourceCardId}`
        : undefined;
    if (onceKey !== undefined && ctx.state.onceEachTurnActionsTaken?.includes(onceKey) === true)
      continue;
    found.push({
      sourceCardId: entry.sourceCardId,
      sourceName: permanent?.name ?? '',
      cost: rule.cost ?? emptyCost(),
      costs: paidInstead(rule.paidWith, candidate.colors, spellManaValue(spell.def, 0)),
      asThoughFlash: rule.asThoughFlash === true,
      ...(onceKey === undefined ? {} : { onceKey }),
    });
  }
  const sameCost = (a: AlternativeCostPermission, b: AlternativeCostPermission): boolean =>
    describeManaCost(a.cost) === describeManaCost(b.cost) &&
    JSON.stringify(a.costs) === JSON.stringify(b.costs);
  return found.filter(
    (permission, index) =>
      !found.some(
        (other, at) =>
          other !== permission &&
          other.onceKey === undefined &&
          sameCost(other, permission) &&
          (other.asThoughFlash || !permission.asThoughFlash) &&
          // Two that do the same: the first stays.
          (at < index ||
            permission.onceKey !== undefined ||
            (other.asThoughFlash && !permission.asThoughFlash)),
      ),
  );
}

/**
 * May `playerId` cast `spell` any time they could cast an instant (CR 307.1, 601.3b)? An instant,
 * a spell with flash, or one a flash permission covers. A land is never cast (CR 305.1), so no
 * permission reaches it. `permissions` may be passed in when one caller asks for many spells.
 */
export function hasInstantTiming(
  ctx: GameContext,
  playerId: PlayerId,
  spell: SpellBeingCast,
  permissions: FlashPermissions | null = flashPermissionsFor(ctx, playerId),
): boolean {
  const { def } = spell;
  if (def.types.includes('Instant') || def.keywords.includes('flash')) return true;
  if (permissions === null || def.types.includes('Land')) return false;
  if (permissions.all) return true;
  const candidate = spellCandidate(ctx, playerId, def, spell.cardId);
  return permissions.filtered.some(({ filter, source }) =>
    selectMatches(candidate, filter, source),
  );
}

/** Number of land plays available to a player this turn, including the normal play. */
export function landPlayLimitFor(ctx: GameContext, playerId: PlayerId): number {
  if (
    gatherRuleStatics(ctx).some(
      (entry) =>
        entry.static.kind === 'cantPlayLands' &&
        (entry.static.who === 'all' || entry.controllerId === playerId),
    )
  )
    return 0;
  const player = ctx.state.players.find((candidate) => candidate.id === playerId);
  const thisTurn =
    player?.additionalLandPlays?.turn === ctx.state.turnNumber
      ? player.additionalLandPlays.count
      : 0;
  return (
    1 +
    thisTurn +
    gatherRuleStatics(ctx).reduce(
      (total, entry) =>
        entry.controllerId === playerId && entry.static.kind === 'additionalLandDrops'
          ? total +
            evaluateValueIn(ctx, entry.static.count, {
              controllerId: entry.controllerId,
              sourceCardId: entry.sourceCardId,
            })
          : total,
      0,
    )
  );
}

/** Does this player currently have no maximum hand size? */
export function hasNoMaximumHandSize(ctx: GameContext, playerId: PlayerId): boolean {
  const player = ctx.state.players.find((entry) => entry.id === playerId);
  if (player?.noMaximumHandSizeForRestOfGame || player?.noMaximumHandSizeUntilNextTurn) return true;
  return gatherRuleStatics(ctx).some(
    (entry) => entry.static.kind === 'noMaximumHandSize' && entry.controllerId === playerId,
  );
}

/** This player's maximum hand size, seven less any reductions (CR 402.2); `null` for none. */
export function maximumHandSizeOf(ctx: GameContext, playerId: PlayerId): number | null {
  if (hasNoMaximumHandSize(ctx, playerId)) return null;
  const reduced = gatherRuleStatics(ctx).reduce(
    (total, { static: rule, controllerId }) =>
      rule.kind === 'maximumHandSizeReduced' && controllerId !== playerId ? total + rule.by : total,
    0,
  );
  return Math.max(0, 7 - reduced);
}

/** Does an active `cantCastSpells` rule static currently forbid `playerId` from casting? */
/**
 * "You can't lose the game" overrides every loss (CR 104.3a, 704.5): Angel's Grace this turn,
 * a "you can't lose the game" static its controller has (Platinum Angel), or an opponent's
 * "your opponents can't lose the game" (Abyssal Persecutor).
 */
export function playerCantLose(ctx: GameContext, playerId: PlayerId): boolean {
  if (ctx.state.cantLoseTurn?.[playerId] === ctx.state.turnNumber) return true;
  return gameOutcomeRestricted(ctx, playerId, 'lose');
}

/**
 * "Can't win the game" (CR 104.3a): an opponent's Angel's Grace this turn ("your opponents can't
 * win the game this turn"), an opponent's "your opponents can't win the game" (Platinum Angel),
 * or the player's own "you can't win the game" (Abyssal Persecutor). Being the last player left
 * still wins (CR 104.2a); this only stops effects that say a player wins.
 */
export function playerCantWin(ctx: GameContext, playerId: PlayerId): boolean {
  if (
    opponentsOf(ctx, playerId).some(
      (opponent) => ctx.state.cantLoseTurn?.[opponent.id] === ctx.state.turnNumber,
    )
  )
    return true;
  return gameOutcomeRestricted(ctx, playerId, 'win');
}

function gameOutcomeRestricted(
  ctx: GameContext,
  playerId: PlayerId,
  cant: 'win' | 'lose',
): boolean {
  if (ctx.state.battlefield.length === 0) return false;
  // State-based actions are simultaneous (CR 704.3): a player who loses in this same check still
  // controls their permanents until they leave the game, so their opponents keep the protection
  // for that check. Only a player who has already left is no one's opponent.
  const opponentIds = new Set(
    ctx.state.players
      .filter(
        (player) => player.id !== playerId && !ctx.state.eliminatedPlayers.includes(player.id),
      )
      .map((player) => player.id),
  );
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'gameOutcomeRestriction' &&
      entry.static.cant === cant &&
      (entry.static.who === 'you'
        ? entry.controllerId === playerId
        : opponentIds.has(entry.controllerId)),
  );
}

/** "Instant and sorcery spells you control have lifelink" (Heartflame Duelist), copies included. */
export function spellHasLifelink(ctx: GameContext, entry: EngineStackObject): boolean {
  if (entry.kind !== 'spell') return false;
  return gatherRuleStatics(ctx).some(
    ({ static: rule, controllerId, sourceCardId }) =>
      rule.kind === 'spellsHaveLifelink' &&
      controllerId === entry.controllerId &&
      selectMatches(
        spellCandidate(ctx, entry.controllerId, spellDefinitionOf(ctx, entry), entry.sourceCardId),
        rule.filter,
        { cardId: sourceCardId, controllerId },
      ),
  );
}

/** "Instant and sorcery spells you control have split second" (Samut, Tyrant of Naktamun). */
function splitSecondGranted(
  ctx: GameContext,
  spell: EngineStackObject,
  def: CardDefinition,
): boolean {
  return gatherRuleStatics(ctx).some(
    ({ static: rule, controllerId, sourceCardId }) =>
      rule.kind === 'spellsHaveSplitSecond' &&
      controllerId === spell.controllerId &&
      (rule.filter === undefined ||
        selectMatches(
          spellCandidate(ctx, spell.controllerId, def, spell.sourceCardId),
          rule.filter,
          { cardId: sourceCardId, controllerId },
        )),
  );
}

/**
 * CR 702.61a: while a spell with split second is on the stack, no player can cast spells or
 * activate abilities that aren't mana abilities. Triggers and special actions are unaffected.
 */
export function splitSecondOnStack(ctx: GameContext): boolean {
  return ctx.state.stack.some((entry) => {
    if (entry.kind !== 'spell') return false;
    const def = entry.spellDefinition ?? ctx.defs.get(entry.sourceOracleId as OracleId);
    if (def === undefined) return false;
    return def.keywords.includes('split second') || splitSecondGranted(ctx, entry, def);
  });
}

/** What a rule static's source is attached to: an object, a player, or nothing. */
function attachedToOf(ctx: GameContext, entry: RuleStaticEntry): string | null {
  const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
  return source?.attachedTo ?? null;
}

/** May nobody activate abilities of cards in graveyards (Ashes of the Abhorrent)? */
export function graveyardAbilitiesBlocked(ctx: GameContext): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) => entry.static.kind === 'cantActivateGraveyardAbilities',
  );
}

/** How many more cards `playerId` may draw this turn (Spirit of the Labyrinth). */
export function drawsLeftThisTurn(ctx: GameContext, playerId: PlayerId): number {
  const drawn = ctx.state.players.find((player) => player.id === playerId)?.cardsDrawnThisTurn ?? 0;
  let left = Infinity;
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.static.kind !== 'drawLimit') continue;
    if (entry.static.who === 'opponents' && entry.controllerId === playerId) continue;
    left = Math.min(left, Math.max(0, entry.static.limit - drawn));
  }
  return left;
}

export function castingSpellsBlockedFor(
  ctx: GameContext,
  playerId: PlayerId,
  definition?: Pick<CardDefinition, 'types'> & Partial<Pick<CardDefinition, 'supertypes' | 'name'>>,
  /** The card being cast, for a rule about where it is cast from (Drannith Magistrate). */
  card?: Pick<EngineCardObject, 'id' | 'zone'>,
): boolean {
  if (ctx.state.spellsProhibitedTurn === ctx.state.turnNumber) return true;
  if (ctx.state.spellsProhibitedPlayers?.[playerId] === ctx.state.turnNumber) return true;
  if (
    definition !== undefined &&
    !definition.types.includes('Creature') &&
    (ctx.state.noncreatureSpellsProhibitedPlayers?.[playerId] === ctx.state.turnNumber ||
      ctx.state.noncreatureSpellBans?.some((ban) => ban.playerId === playerId) === true)
  )
    return true;
  if (
    definition !== undefined &&
    ctx.state.spellTypeBans?.some((ban) =>
      ban.types.some((type) => definition.types.includes(type)),
    ) === true
  )
    return true;
  if (
    definition?.name !== undefined &&
    ctx.state.namedSpellBans?.some(
      (ban) => ban.playerId === playerId && ban.name === definition.name,
    ) === true
  )
    return true;
  // A legendary sorcery can be cast only while its caster controls a legendary creature or
  // planeswalker (CR 205.4d), however it is cast.
  if (
    definition !== undefined &&
    definition.types.includes('Sorcery') &&
    definition.supertypes?.includes('Legendary') === true &&
    !ctx.state.battlefield.some((perm) => {
      if (perm.controllerId !== playerId) return false;
      const chars = computeCharacteristics(ctx, perm);
      return (
        chars.supertypes.includes('Legendary') &&
        (chars.types.includes('Creature') || chars.types.includes('Planeswalker'))
      );
    })
  )
    return true;
  if (splitSecondOnStack(ctx)) return true;
  return gatherRuleStatics(ctx).some((entry) => {
    if (entry.static.kind === 'spellCastLimit') {
      const player = ctx.state.players.find((candidate) => candidate.id === playerId);
      if (player === undefined) return true;
      if (entry.static.who === 'enchantedPlayer' && attachedToOf(ctx, entry) !== playerId)
        return false;
      if (entry.static.who === 'you' && entry.controllerId !== playerId) return false;
      if (entry.static.category === 'nonartifact')
        return (
          definition !== undefined &&
          !definition.types.includes('Artifact') &&
          (player.spellsCastThisTurnRecords ?? []).filter(
            ({ candidate }) => !candidate.types.includes('Artifact'),
          ).length >= entry.static.limit
        );
      if (entry.static.category === 'noncreature')
        return (
          definition !== undefined &&
          !definition.types.includes('Creature') &&
          player.noncreatureSpellsCastThisTurn >= entry.static.limit
        );
      return player.spellsCastThisTurn >= entry.static.limit;
    }
    if (entry.static.kind !== 'cantCastSpells') return false;
    // "Your OPPONENTS can't cast spells" — the source's own controller is never blocked by it.
    // "PLAYERS can't cast spells" (Basandra) binds everyone, its controller included.
    if (entry.static.who === 'opponents' && entry.controllerId === playerId) return false;
    // "YOU can't cast creature spells" (Steel Golem) binds only its controller.
    if (entry.static.who === 'you' && entry.controllerId !== playerId) return false;
    // A creature-only prohibition never blocks casting as a whole, only a creature spell.
    if (
      entry.static.creatureSpellsOnly === true &&
      (definition === undefined || !definition.types.includes('Creature'))
    )
      return false;
    if (entry.static.duringCombatOnly === true && ctx.state.phase !== 'combat') return false;
    if (entry.static.offTurnOnly === true && ctx.state.currentTurnPlayer === playerId) return false;
    if (entry.static.whileAttached === true && attachedToOf(ctx, entry) === null) return false;
    // A rule about the zone a spell is cast from says nothing about casting as a whole.
    if (entry.static.from !== undefined) {
      if (card === undefined) return false;
      if (entry.static.from === 'graveyard' && card.zone !== 'graveyard') return false;
      if (
        entry.static.from === 'notHand' &&
        ctx.state.players.some(
          (player) => player.id === playerId && player.hand.some((held) => held.id === card.id),
        )
      )
        return false;
    }
    return entry.static.yourTurnOnly !== true || ctx.state.currentTurnPlayer === entry.controllerId;
  });
}

/**
 * Does an active `cantBeCountered` rule static protect a spell (printed as `spellOracleId`, cast
 * by `casterId`) right now? Distinct from `Ability.cantBeCountered`, which is fixed at cast time
 * (Last March of the Ents) — this is re-checked at the moment of countering (CR 611.2), since the
 * source (Rhythm of the Wild) could have left the battlefield since the spell was cast.
 */
/** The selector view of a rule static's source, with the creature it is attached to. */
export function ruleStaticView(ctx: GameContext, entry: RuleStaticEntry): SelectorSource {
  const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
  const attachedToCardId =
    source === undefined || source.attachedTo === null
      ? undefined
      : ctx.state.battlefield.find((perm) => perm.id === source.attachedTo)?.cardId;
  return {
    cardId: entry.sourceCardId,
    controllerId: entry.controllerId,
    ...(attachedToCardId !== undefined ? { attachedToCardId } : {}),
    ...(source?.attachedTo != null &&
    ctx.state.players.some((player) => player.id === source.attachedTo)
      ? { enchantedPlayerId: source.attachedTo }
      : {}),
  };
}

/** An equip ability (CR 702.6a), whichever creatures it may be attached to. */
export function isEquip(ability: Ability): boolean {
  return (
    /(?:^|— )equip\b/i.test(ability.description ?? '') &&
    ability.effects.some((effect) => effect.op === 'attachSelfTo')
  );
}

/**
 * Like `costReductionFor`, but for ACTIVATING an ability of `permanent` — "Boast abilities you
 * activate cost {1} less to activate for each Dragon you control" (Dragonkin Berserker),
 * "activated abilities of creatures you control cost {2} less to activate" (Training Grounds).
 * Filters read the ability's SOURCE permanent as it is now, from the reduction's own point of
 * view. The returned function prices one mana cost, with X already announced (CR 601.2f).
 */
export function activationCostReductionFor(
  ctx: GameContext,
  controllerId: PlayerId,
  permanent: EnginePermanent,
  /** Its facts a reduction may name; a mana ability (CR 605.1a) has neither. */
  ability: Partial<Pick<ActivatedAbility, 'ability' | 'boast' | 'costReduction' | 'powerUp'>>,
  statics: readonly RuleStaticEntry[] = gatherRuleStatics(ctx),
  /** The creature an equip ability targets, for a reduction that reads it (Dwarven Mauler). */
  equipTargetId?: ObjectId,
): (cost: ParsedManaCost) => ParsedManaCost {
  let generic = 0;
  /** "This effect can't reduce the mana in that cost to less than one mana": amount and floor. */
  const floored: { amount: number; floor: number }[] = [];
  for (const entry of statics) {
    const rule = entry.static;
    if (rule.kind !== 'costReduction' || rule.appliesTo !== 'activate') continue;
    if (entry.controllerId !== controllerId && rule.allPlayers !== true) continue;
    // Graveyard-zone and cycling reductions are priced by `graveyardActivationCost` and
    // `handActivationCost`.
    if (rule.graveyardAbilities === true || rule.cyclingOnly === true) continue;
    if (rule.boastOnly === true && ability.boast !== true) continue;
    if (
      rule.ownEquip === true &&
      (entry.sourceCardId !== permanent.cardId ||
        ability.ability === undefined ||
        !isEquip(ability.ability))
    )
      continue;
    if (rule.equipTarget !== undefined) {
      const target =
        equipTargetId === undefined || ability.ability === undefined || !isEquip(ability.ability)
          ? undefined
          : findPermanent(ctx, equipTargetId);
      if (
        target === undefined ||
        !matchesSelector(ctx, target, rule.equipTarget, ruleStaticView(ctx, entry))
      )
        continue;
    }
    if (rule.filter !== undefined) {
      // An "of the chosen type" filter reads the REDUCTION SOURCE's own recorded choice.
      const chosenOption = ctx.state.battlefield.find(
        (perm) => perm.cardId === entry.sourceCardId,
      )?.chosenOption;
      const view: SelectorSource = {
        ...ruleStaticView(ctx, entry),
        ...(chosenOption === undefined ? {} : { chosenOption }),
      };
      if (!matchesSelector(ctx, permanent, rule.filter, view)) continue;
    }
    const amount = Math.max(
      0,
      evaluateValueIn(ctx, rule.amount, {
        controllerId: entry.controllerId,
        sourceCardId: entry.sourceCardId,
      }),
    );
    if (rule.minimumMana === undefined) generic += amount;
    else floored.push({ amount, floor: rule.minimumMana });
  }
  // "This ability costs {1} less to activate for each …" (Sanctum of Tranquil Light): the
  // ability's own discount, counted from its source's point of view (CR 602.2b, 601.2f).
  if (ability.costReduction !== undefined) {
    generic += Math.max(
      0,
      evaluateValueIn(ctx, ability.costReduction, {
        controllerId,
        sourceCardId: permanent.cardId,
      }),
    );
  }
  // Power-up (CR 702.193a): its permanent's mana cost comes off on the turn it entered.
  const ownManaCost =
    ability.powerUp === true && permanent.enteredTurnNumber === ctx.state.turnNumber
      ? getDefByOracleId(ctx, permanent.oracleId, permanent.name).manaCost
      : null;
  // The reductions that stop at one mana go first: the player orders them (CR 601.2f), and that
  // order is never worse.
  return (cost) => {
    const reduced = subtractGeneric(
      floored.reduce(
        (left, { amount, floor }) =>
          subtractGeneric(left, Math.min(amount, Math.max(0, totalPips(left) - floor))),
        cost,
      ),
      generic,
    );
    return ownManaCost === null ? reduced : subtractManaCost(reduced, ownManaCost);
  };
}

/** Abilities a permanent may activate only once, ever: exhaust and power-up. */
export const activatesOnlyOnce = (
  ability: Pick<ActivatedAbility, 'exhaust' | 'powerUp'>,
): boolean => ability.exhaust === true || ability.powerUp === true;

/** A mana ability's costs, with activation discounts taken off its (single) mana cost. */
function discountedManaCosts(
  ctx: GameContext,
  playerId: PlayerId,
  permanent: EnginePermanent,
  costs: readonly AbilityCost[],
  statics: readonly RuleStaticEntry[],
): AbilityCost[] {
  const discount = activationCostReductionFor(ctx, playerId, permanent, {}, statics);
  return costs.map((cost) =>
    cost.kind === 'mana' ? { ...cost, cost: discount(cost.cost) } : cost,
  );
}

/**
 * Does a rule static currently forbid this player from activating this permanent's ability?
 * A caller asking about many permanents in one unchanged state passes `statics`, gathered once;
 * one asking about mana abilities says so (`manaAbility`).
 */
export function activatingAbilitiesBlockedFor(
  ctx: GameContext,
  playerId: PlayerId,
  permanent: EnginePermanent,
  statics: readonly RuleStaticEntry[] = gatherRuleStatics(ctx),
  manaAbility = false,
): boolean {
  // Trickbind: this object's activated abilities, mana abilities among them, for the turn.
  if (permanent.abilitiesOffTurn === ctx.state.turnNumber) return true;
  if (
    ctx.state.blockRestrictions?.some(
      (entry) => entry.detained === true && entry.objectIds.includes(permanent.id),
    ) === true
  )
    return true;
  return statics.some((entry) => {
    if (entry.static.kind !== 'cantActivateAbilities') return false;
    if (manaAbility && entry.static.exceptManaAbilities === true) return false;
    if (entry.static.who !== 'all' && entry.controllerId === playerId) return false;
    if (entry.static.yourTurnOnly && ctx.state.currentTurnPlayer !== entry.controllerId)
      return false;
    return matchesSelector(ctx, permanent, entry.static.filter, ruleStaticView(ctx, entry));
  });
}

/**
 * The power of a creature spell, or of a creature card outside the battlefield: printed, or what
 * its characteristic-defining ability says, which works in every zone (CR 604.3). "You" there is
 * the spell's controller, or the card's owner.
 */
export function spellPower(ctx: GameContext, def: CardDefinition, casterId: PlayerId): number {
  if (def.power !== null) return def.power;
  for (const { affects, condition, op } of def.staticEffects)
    if (affects.kind === 'self' && condition === undefined && op.layer === 7 && op.sublayer === 'a')
      return evaluateValueIn(ctx, op.power, { controllerId: casterId });
  return 0;
}

export function spellProtectedFromCounter(
  ctx: GameContext,
  casterId: PlayerId,
  spellOracleId: OracleId,
  spellDefinition?: CardDefinition,
  /** The X announced for it, part of its mana value (CR 202.3e). */
  x?: number,
  /** The colors of the spell that would counter it; absent when an ability would. */
  counteringSpellColors?: readonly Color[],
): boolean {
  const def = spellDefinition ?? getDefByOracleId(ctx, spellOracleId, spellOracleId);
  const candidate: SelectorCandidate = {
    cardId: '',
    controllerId: casterId,
    types: offBattlefieldTypes(ctx, def.types, casterId),
    supertypes: def.supertypes,
    subtypes: offBattlefieldSubtypes(ctx, def, casterId),
    colors: def.colors,
    power: spellPower(ctx, def, casterId),
    keywords: def.keywords,
    manaValue: spellManaValue(def, x),
    isToken: false,
    enteredThisTurn: false,
  };
  const source: SelectorSource = { cardId: '', controllerId: casterId };
  return gatherRuleStatics(ctx).some((entry) => {
    if (entry.static.kind !== 'cantBeCountered') return false;
    // "Creature spells YOU CONTROL can't be countered" is only its controller's.
    if (entry.static.allPlayers !== true && entry.controllerId !== casterId) return false;
    // "… by blue or black spells" (Autumn's Veil).
    if (
      entry.static.bySpellsOfColors?.some((color) => counteringSpellColors?.includes(color)) ===
      false
    )
      return false;
    return (
      entry.static.filter === undefined || selectMatches(candidate, entry.static.filter, source)
    );
  });
}

/**
 * Cards `playerId` may cast from the top of their library right now (Korlessa, Scale Singer).
 * Always at most one card — the printed template names the top card specifically, never "a card
 * in your library".
 */
const PERMANENT_TYPES = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Land',
  'Planeswalker',
] as const;

/**
 * A card off the battlefield as a cast permission sees it. A permission is checked against the
 * spell the card would become, so a bestowed card is judged as the Aura enchantment spell it is
 * cast as, not as the creature card it is (CR 601.3e, 702.103b).
 */
function spellZoneCandidate(
  ctx: GameContext,
  card: EngineCardObject,
  ownerId: PlayerId,
  spellDefinition: CardDefinition | undefined,
): SelectorCandidate {
  const candidate = cardZoneCandidate(ctx, card, ownerId, spellDefinition);
  return spellDefinition === undefined ? candidate : { ...candidate, name: spellDefinition.name };
}

/** What a zone-permission budget is called in an option: a permanent type, or its source's name. */
export function zoneBudgetLabel(budgetType: string): string {
  return budgetType.split('#')[0] as string;
}

/**
 * The currently available permission for a non-hand play. `budgetTypes` is absent for an
 * unlimited permission; otherwise the action must choose one of those still-unused budgets (a
 * permanent type, or a "once each turn" source) and consume it. `exilesAfter` names the ones
 * whose spell is exiled rather than put into a graveyard. Keeping that choice in the action payload handles multitype cards.
 */
export function playFromZonePermission(
  ctx: GameContext,
  playerId: PlayerId,
  card: EngineCardObject,
  zone: 'libraryTop' | 'graveyard',
  /** The spell the card would be cast as (a bestowed Aura), when that differs (CR 601.3e). */
  spellDefinition?: CardDefinition,
  /** The X announced for it, part of the spell's mana value (CR 202.3e). */
  x = 0,
): {
  budgetTypes?: string[];
  exilesAfter?: string[];
  gains?: Record<string, PermanentGains>;
} | null {
  const player = ctx.state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) return null;
  // Mayhem without a cost (CR 702.187c): the card's own permission, spending no other one.
  if (
    zone === 'graveyard' &&
    card.discardedTurn === ctx.state.turnNumber &&
    getDefByOracleId(ctx, card.oracleId, card.name).mayhemPlay === true
  )
    return {};
  const candidate = {
    ...spellZoneCandidate(ctx, card, playerId, spellDefinition),
    ...(x === 0
      ? {}
      : {
          manaValue: spellManaValue(
            spellDefinition ?? getDefByOracleId(ctx, card.oracleId, card.name),
            x,
          ),
        }),
  };
  const source: SelectorSource = { cardId: '', controllerId: playerId };
  const matching = gatherRuleStatics(ctx).filter((entry) => {
    if (entry.static.kind !== 'playFromZone' || entry.static.zone !== zone) return false;
    if (entry.controllerId !== playerId) return false;
    if (entry.static.yourTurnOnly === true && ctx.state.currentTurnPlayer !== playerId)
      return false;
    if (
      entry.static.condition !== undefined &&
      !evaluateCondition(ctx, entry.static.condition, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      })
    )
      return false;
    if (
      entry.static.maxManaValue !== undefined &&
      (candidate.manaValue ?? 0) >
        evaluateValueIn(ctx, entry.static.maxManaValue, {
          controllerId: entry.controllerId,
          sourceCardId: entry.sourceCardId,
        })
    )
      return false;
    return (
      entry.static.filter === undefined || selectMatches(candidate, entry.static.filter, source)
    );
  });
  if (matching.length === 0) return null;
  if (
    matching.some(
      (entry) =>
        entry.static.kind === 'playFromZone' &&
        entry.static.permanentTypeBudget === undefined &&
        entry.static.oncePerTurn !== true,
    )
  ) {
    return {};
  }

  const budgetTypes: string[] = PERMANENT_TYPES.filter((type) => {
    if (!candidate.types.includes(type)) return false;
    return matching.some(
      (entry) =>
        entry.static.kind === 'playFromZone' &&
        entry.static.permanentTypeBudget !== undefined &&
        (player.playFromZoneTypeUsesThisTurn[type] ?? 0) < entry.static.permanentTypeBudget,
    );
  });
  // A "once each turn" permission is its own budget, one use for each source object: a source that
  // left and came back is a new object with a new use (CR 400.7).
  const exilesAfter: string[] = [];
  const gains: Record<string, PermanentGains> = {};
  for (const { static: rule, sourceCardId } of matching) {
    if (rule.kind !== 'playFromZone' || rule.oncePerTurn !== true) continue;
    const source = ctx.state.battlefield.find((permanent) => permanent.cardId === sourceCardId);
    if (source === undefined) continue;
    const use = `${source.name}#${source.id}`;
    if ((player.playFromZoneTypeUsesThisTurn[use] ?? 0) > 0) continue;
    // Two sources with the same name give the same permission: one of them is enough to offer.
    if (budgetTypes.some((other) => zoneBudgetLabel(other) === source.name)) continue;
    budgetTypes.push(use);
    if (rule.exileAfter === true) exilesAfter.push(use);
    if (rule.permanentGains !== undefined) gains[use] = rule.permanentGains;
  }
  return budgetTypes.length > 0
    ? {
        budgetTypes,
        ...(exilesAfter.length > 0 ? { exilesAfter } : {}),
        ...(Object.keys(gains).length > 0 ? { gains } : {}),
      }
    : null;
}

/**
 * Does this spell let something other than mana help pay for it: convoke (CR 702.51), delve
 * (CR 702.66) or improvise (CR 702.126)?
 */
export function spellHasConvoke(
  ctx: GameContext,
  playerId: PlayerId,
  def: CardDefinition,
): boolean {
  return (
    def.ruleStatics.some(
      (rule) =>
        rule.kind === 'convoke' ||
        rule.kind === 'delve' ||
        rule.kind === 'improvise' ||
        rule.kind === 'tapCreaturesDiscount',
    ) ||
    spellIsGranted(ctx, playerId, def, 'convoke') ||
    spellIsGranted(ctx, playerId, def, 'improvise')
  );
}

/** "Your opponents play with their hands revealed" (Telepathy): everyone sees `playerId`'s hand. */
export function playsWithHandRevealed(ctx: GameContext, playerId: PlayerId): boolean {
  return gatherRuleStatics(ctx).some(
    ({ static: rule, controllerId }) =>
      rule.kind === 'opponentsRevealHands' && controllerId !== playerId,
  );
}

/** The opponents of `playerId` whom an effect could still have gain life. */
export function opponentsWhoCanGainLife(ctx: GameContext, playerId: PlayerId): EnginePlayerState[] {
  return ctx.state.players.filter(
    (player) =>
      player.id !== playerId &&
      !player.hasLost &&
      !playerLifeGainLocked(ctx, player.id) &&
      !lifeGainProhibited(ctx, player.id),
  );
}

/** "You can spend mana of any type to cast creature spells" (Vizier of the Menagerie). */
function spendsAnyTypeToCast(ctx: GameContext, playerId: PlayerId, spell: SpellBeingCast): boolean {
  return gatherRuleStatics(ctx).some(
    ({ static: rule, controllerId, sourceCardId }) =>
      rule.kind === 'spendAnyTypeToCast' &&
      controllerId === playerId &&
      selectMatches(spellCandidate(ctx, playerId, spell.def, spell.cardId), rule.filter, {
        cardId: sourceCardId,
        controllerId,
      }),
  );
}

/** A spell's total cost, brought up to what an untapped Trinisphere asks with generic mana. */
export function raisedToMinimum(ctx: GameContext, cost: ParsedManaCost): ParsedManaCost {
  const minimum = Math.max(
    0,
    ...gatherRuleStatics(ctx).map(({ static: rule, sourceCardId }) =>
      rule.kind === 'spellsCostAtLeast' &&
      ctx.state.battlefield.some((perm) => perm.cardId === sourceCardId && !perm.tapped)
        ? rule.minimumMana
        : 0,
    ),
  );
  // A Phyrexian pip paid with life isn't mana, so how much is missing waits for that choice.
  if ((cost.phyrexian?.length ?? 0) > 0)
    return minimum > 0 ? { ...cost, minimumMana: minimum } : cost;
  const missing = minimum - totalPips(cost);
  return missing > 0 ? addGeneric(cost, missing) : cost;
}

/**
 * `cost` with what the rules say about the mana paying it: any type of mana (Vizier of the
 * Menagerie), or only mana creatures made (Myr Superion).
 */
export function spellCostAsSpent(
  ctx: GameContext,
  playerId: PlayerId,
  spell: SpellBeingCast,
  total: ParsedManaCost,
): ParsedManaCost {
  const cost = raisedToMinimum(ctx, total);
  const spent = spendsAnyTypeToCast(ctx, playerId, spell) ? anyTypeCost(cost) : cost;
  return spell.def.ruleStatics.some((rule) => rule.kind === 'onlyCreatureMana')
    ? { ...spent, onlyCreatureMana: true }
    : spent;
}

/** Does "artifact spells you cast have convoke" (Chief Engineer) or its improvise twin apply? */
function spellIsGranted(
  ctx: GameContext,
  playerId: PlayerId,
  def: CardDefinition,
  aid: 'convoke' | 'improvise',
): boolean {
  if (ctx.state.nextSpellPaymentAids?.[playerId]?.includes(aid) === true) return true;
  return gatherRuleStatics(ctx).some(({ static: rule, controllerId, sourceCardId }) => {
    if (rule.kind !== 'spellsHavePaymentAid' || rule.aid !== aid) return false;
    if (controllerId !== playerId) return false;
    if (rule.filter === undefined) return true;
    const candidate: SelectorCandidate = {
      cardId: '',
      controllerId: playerId,
      types: offBattlefieldTypes(ctx, def.types, playerId),
      supertypes: def.supertypes,
      subtypes: offBattlefieldSubtypes(ctx, def, playerId),
      colors: def.colors,
      power: def.power ?? 0,
      keywords: def.keywords,
      isToken: false,
      enteredThisTurn: false,
    };
    return selectMatches(candidate, rule.filter, { cardId: sourceCardId, controllerId });
  });
}

/**
 * The non-mana payment sources a spell's controller may use (CR 601.2h), for `def`'s convoke,
 * improvise and delve. Convoke (CR 702.51a): each untapped creature they control pays for {1} or one mana
 * of one of its colors; a colorless creature pays generic mana only, as its {C} unit does.
 * Delve (CR 702.66a): each card in their graveyard, exiled, pays for {1}; its convoked {C} unit
 * pays a generic pip and never a {C} pip. `excludeCardId` is the spell's own card, which can't
 * delve itself away while it is still being cast from a graveyard.
 */
export function convokeSourcesFor(
  ctx: GameContext,
  playerId: PlayerId,
  def?: CardDefinition,
  excludeCardId?: string,
): ManaSource[] {
  const delve =
    def !== undefined && def.ruleStatics.some((rule) => rule.kind === 'delve')
      ? (ctx.state.players.find((p) => p.id === playerId)?.graveyard ?? [])
          .filter((card) => card.cardId !== excludeCardId)
          .map((card): ManaSource => ({
            cardId: card.cardId,
            units: [['C']],
            costs: [],
            convoke: true,
            delve: true,
          }))
      : [];
  const convoke =
    def === undefined ||
    def.ruleStatics.some((rule) => rule.kind === 'convoke') ||
    spellIsGranted(ctx, playerId, def, 'convoke')
      ? convokeCreatureSources(ctx, playerId)
      : [];
  // Improvise (CR 702.126a): each untapped artifact they control, tapped, pays for {1}. An
  // artifact creature already convoking pays generic mana that way, so it is offered once.
  const improvise =
    def !== undefined &&
    (def.ruleStatics.some((rule) => rule.kind === 'improvise') ||
      spellIsGranted(ctx, playerId, def, 'improvise'))
      ? ctx.state.battlefield.flatMap((perm): ManaSource[] => {
          if (perm.controllerId !== playerId || perm.tapped) return [];
          if (convoke.some((source) => source.cardId === perm.cardId)) return [];
          if (!computeCharacteristics(ctx, perm).types.includes('Artifact')) return [];
          return [{ cardId: perm.cardId, units: [['C']], costs: [{ kind: 'tap' }], convoke: true }];
        })
      : [];
  // Explosive Singularity: each creature tapped takes {1} off, which is generic mana it pays.
  const discount =
    def !== undefined && def.ruleStatics.some((rule) => rule.kind === 'tapCreaturesDiscount')
      ? convokeCreatureSources(ctx, playerId).flatMap((source): ManaSource[] =>
          [...convoke, ...improvise].some((other) => other.cardId === source.cardId)
            ? []
            : [{ ...source, units: [['C']] }],
        )
      : [];
  return [...convoke, ...improvise, ...discount, ...delve];
}

/** The aid a cost's mana component allows, if any. */
export function paymentAidOf(costs: readonly AbilityCost[]): ManaPaymentAid | undefined {
  for (const cost of costs) if (cost.kind === 'mana' && cost.aid !== undefined) return cost.aid;
  return undefined;
}

/**
 * The permanents that may be tapped to help pay a cost with `aid`, each for {1}. Like convoke's
 * creatures they aren't mana sources, so a creature that came under its controller's control this
 * turn may be tapped (CR 302.6).
 */
export function paymentAidSources(
  ctx: GameContext,
  playerId: PlayerId,
  aid: ManaPaymentAid | undefined,
): ManaSource[] {
  if (aid === undefined) return [];
  return ctx.state.battlefield.flatMap((perm): ManaSource[] => {
    if (perm.controllerId !== playerId || perm.tapped) return [];
    const { types } = computeCharacteristics(ctx, perm);
    if (!types.includes('Creature') && !(aid === 'waterbend' && types.includes('Artifact')))
      return [];
    return [{ cardId: perm.cardId, units: [['C']], costs: [{ kind: 'tap' }], convoke: true }];
  });
}

function convokeCreatureSources(ctx: GameContext, playerId: PlayerId): ManaSource[] {
  return ctx.state.battlefield.flatMap((perm) => {
    if (perm.controllerId !== playerId || perm.tapped) return [];
    const chars = computeCharacteristics(ctx, perm);
    if (!chars.types.includes('Creature')) return [];
    const colors = COLOR_ORDER_FOR_CONVOKE.filter((color) => chars.colors.includes(color));
    return [
      {
        cardId: perm.cardId,
        units: [colors.length > 0 ? colors : ['C']],
        costs: [{ kind: 'tap' }],
        convoke: true as const,
      },
    ];
  });
}
const COLOR_ORDER_FOR_CONVOKE = ['W', 'U', 'B', 'R', 'G'] as const;

/** Does `playerId` currently have a static permission to play `card` from `zone`? */
export function canPlayFromZone(
  ctx: GameContext,
  playerId: PlayerId,
  card: EngineCardObject,
  zone: 'libraryTop' | 'graveyard',
): boolean {
  return playFromZonePermission(ctx, playerId, card, zone) !== null;
}
export function castFromLibraryTopCandidates(
  ctx: GameContext,
  playerId: PlayerId,
  /** The spell the top card would be cast as (a bestowed Aura), when that differs (CR 601.3e). */
  spellDefinition?: CardDefinition,
  /** Permissions to pay the mana cost, or those that pay life instead (Bolas's Citadel). */
  payment: 'mana' | 'life' = 'mana',
): EngineCardObject[] {
  const top = ctx.state.players.find((p) => p.id === playerId)?.library[0];
  return top !== undefined &&
    libraryTopPermissions(ctx, playerId, spellDefinition, payment).length > 0
    ? [top]
    : [];
}

/**
 * The additional costs each permission to cast the top card brings (Falco Spara, Into the Pit),
 * by the permanent that gives it. Empty when some permission asks for nothing more.
 */
export function libraryTopCastCosts(
  ctx: GameContext,
  playerId: PlayerId,
  spellDefinition: CardDefinition,
): LibraryTopPermission[] {
  const top = ctx.state.players.find((p) => p.id === playerId)?.library[0];
  if (top === undefined) return [];
  const permissions = libraryTopPermissions(ctx, playerId, spellDefinition, 'mana');
  const free = permissions.filter(({ costs }) => costs.length === 0);
  // Two free permissions that give the creature different things are a choice between them.
  const giving = new Map(
    free.flatMap((entry) =>
      entry.gets === undefined ? [] : [[JSON.stringify(entry.gets), entry]],
    ),
  );
  if (giving.size > 1) return [...giving.values()];
  if (
    free.length > 0 ||
    playFromZonePermission(ctx, playerId, top, 'libraryTop', spellDefinition) !== null
  )
    return [];
  return permissions;
}

/**
 * What a creature spell cast from the top of the library gets from the permission it's cast under:
 * the chosen one (`libraryTopCastCosts`), or the one that gives something among those that ask for
 * nothing.
 */
export function libraryTopCastGets(
  ctx: GameContext,
  playerId: PlayerId,
  spellDefinition: CardDefinition,
  chosen: LibraryTopPermission | undefined,
): LibraryTopPermission['gets'] {
  if (chosen !== undefined) return chosen.gets;
  return libraryTopPermissions(ctx, playerId, spellDefinition, 'mana').find(
    ({ costs, gets }) => costs.length === 0 && gets !== undefined,
  )?.gets;
}

interface LibraryTopPermission {
  sourceCardId: string;
  costs: readonly AbilityCost[];
  gets?: NonNullable<Extract<RuleStatic, { kind: 'castFromZone' }>['creatureSpellGets']>;
}

/** The `castFromZone` statics that let `playerId` cast the top card of their library. */
function libraryTopPermissions(
  ctx: GameContext,
  playerId: PlayerId,
  spellDefinition: CardDefinition | undefined,
  payment: 'mana' | 'life',
): LibraryTopPermission[] {
  const top = ctx.state.players.find((p) => p.id === playerId)?.library[0];
  if (top === undefined) return [];
  const candidate = spellZoneCandidate(ctx, top, playerId, spellDefinition);
  return gatherRuleStatics(ctx).flatMap((entry) => {
    if (entry.static.kind !== 'castFromZone' || entry.static.zone !== 'libraryTop') return [];
    const gets = candidate.types.includes('Creature') ? entry.static.creatureSpellGets : undefined;
    const permission: LibraryTopPermission[] = [
      {
        sourceCardId: entry.sourceCardId,
        costs: entry.static.extraCosts ?? [],
        ...(gets === undefined ? {} : { gets }),
      },
    ];
    if (entry.controllerId !== playerId) return [];
    if ((entry.static.lifeInsteadOfMana === true) !== (payment === 'life')) return [];
    if (entry.static.filter === undefined) return permission;
    // "Creature spells of the chosen type" (Realmwalker) reads the permission's source's
    // as-enters choice.
    const chosen = ctx.state.battlefield.find(
      (perm) => perm.cardId === entry.sourceCardId,
    )?.chosenOption;
    const source: SelectorSource = {
      cardId: entry.sourceCardId,
      controllerId: playerId,
      ...(chosen !== undefined ? { chosenOption: chosen } : {}),
    };
    return selectMatches(candidate, entry.static.filter, source) ? permission : [];
  });
}

/**
 * The damage multiplier in effect for damage about to be dealt BY `sourceCardId` (Neriv, Heart
 * of the Storm — CR 616 replacement, not a layer op). Multiplicative across every matching
 * `damageDoubled` static: two such statics double twice, matching CR 616.1's "apply both" for
 * independent replacement effects.
 *
 * Returns 1 (and does nothing) when the source has already left the battlefield — a replacement
 * effect is a property of the event as it's about to happen, and there is nothing left here to
 * read "entered this turn" from.
 */
export function damageMultiplierFor(ctx: GameContext, sourceCardId: string): number {
  const sourcePerm = ctx.state.battlefield.find((p) => p.cardId === sourceCardId);
  if (sourcePerm === undefined) return 1;
  let multiplier = 1;
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.static.kind !== 'damageDoubled') continue;
    const from: SelectorSource = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
    if (matchesSelector(ctx, sourcePerm, entry.static.sourceFilter, from)) multiplier *= 2;
  }
  return multiplier;
}

/** The multiplicative token replacement effects active for tokens created under `controllerId`. */
export function tokenCreationMultiplierFor(ctx: GameContext, controllerId: PlayerId): number {
  return gatherRuleStatics(ctx).reduce((multiplier, entry) => {
    if (entry.static.kind !== 'tokenCountMultiplier' || entry.controllerId !== controllerId)
      return multiplier;
    return multiplier * entry.static.multiplier;
  }, 1);
}

/** One counter-placement replacement (CR 614.1a) that applies to a placement. */
export interface CounterReplacement {
  /** Unique per rule-static instance: `<sourceCardId>:<n>`. */
  id: string;
  sourceCardId: string;
  multiplier: number;
  addition: number;
}

/**
 * Every counter-placement replacement that applies to putting `counter` counters on whatever
 * `matches` describes. `asCost` drops the replacements that apply only to counters an EFFECT
 * puts (Doubling Season): counters put as a cost, such as a loyalty ability's +N, are not put
 * by an effect (Doubling Season ruling, 2024-11-08).
 */
function counterReplacementsApplying(
  ctx: GameContext,
  counter: string,
  matches: (filter: Selector, source: SelectorSource) => boolean,
  excludedSources?: ReadonlySet<string>,
  asCost = false,
): CounterReplacement[] {
  const replacements: CounterReplacement[] = [];
  const perCard = new Map<string, number>();
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'counterPlacementReplacement') continue;
    if (excludedSources?.has(entry.sourceCardId) === true) continue;
    if (rule.counter !== undefined && rule.counter !== counter) continue;
    if (asCost && rule.effectsOnly === true) continue;
    const source: SelectorSource = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
    if (!matches(rule.filter, source)) continue;
    const n = perCard.get(entry.sourceCardId) ?? 0;
    perCard.set(entry.sourceCardId, n + 1);
    replacements.push({
      id: `${entry.sourceCardId}:${n}`,
      sourceCardId: entry.sourceCardId,
      multiplier: rule.multiplier,
      addition: rule.addition,
    });
  }
  return replacements;
}

/**
 * `amount` after `order`'s replacements apply, first to last. "Can't have +1/+1 counters put on
 * them" (Blightbeetle, `multiplier: 0`) wins over every other (CR 101.2), and once no counters
 * would be put, nothing else has an event to replace.
 */
export function applyCounterReplacementOrder(
  amount: number,
  order: readonly CounterReplacement[],
): number {
  if (order.some((replacement) => replacement.multiplier === 0)) return 0;
  return order.reduce(
    (n, replacement) =>
      n <= 0 ? 0 : Math.max(0, n * replacement.multiplier + replacement.addition),
    amount,
  );
}

/**
 * The order applied where nobody can be asked (a permanent built outside a generator). The
 * affected player chooses the order (CR 616.1); this is the order they would pick in practice:
 * the most counters, except -1/-1 counters, where the fewest. Adding before multiplying gives
 * the most, multiplying first the fewest, and "minus one" (Vizier of Remedies) the other way. Every place that can ask uses
 * `chooseCounterReplacementOrder` instead.
 */
export function defaultCounterReplacementOrder(
  counter: string,
  replacements: readonly CounterReplacement[],
): CounterReplacement[] {
  const adds = replacements.filter(({ multiplier, addition }) => multiplier === 1 && addition >= 0);
  const multiplies = replacements.filter(({ multiplier }) => multiplier !== 1);
  const subtracts = replacements.filter(
    ({ multiplier, addition }) => multiplier === 1 && addition < 0,
  );
  return counter === '-1/-1'
    ? [...subtracts, ...multiplies, ...adds]
    : [...adds, ...multiplies, ...subtracts];
}

/** The replacements that apply to `counter` counters put on an existing permanent. */
export function counterReplacementsFor(
  ctx: GameContext,
  perm: EnginePermanent,
  counter: string,
  asCost = false,
): CounterReplacement[] {
  return counterReplacementsApplying(
    ctx,
    counter,
    (filter, source) => matchesSelector(ctx, perm, filter, source),
    undefined,
    asCost,
  );
}

/**
 * Apply active counter replacements to counters placed on an existing permanent, in the
 * default order. Prefer `chooseCounterReplacementOrder` wherever the caller can ask.
 */
export function counterAmountAfterReplacements(
  ctx: GameContext,
  perm: EnginePermanent,
  counter: string,
  amount: number,
): number {
  if (amount <= 0) return amount;
  return applyCounterReplacementOrder(
    amount,
    defaultCounterReplacementOrder(counter, counterReplacementsFor(ctx, perm, counter)),
  );
}

/**
 * The replacements that apply to counters a permanent enters with once an as-enters copy has set
 * its characteristics. Neither it nor a fellow entrant was on the battlefield before (CR 614.12).
 */
export function counterReplacementsForEntering(
  ctx: GameContext,
  perm: EnginePermanent,
  counter: string,
): CounterReplacement[] {
  return counterReplacementsApplying(
    ctx,
    counter,
    (filter, source) => matchesSelector(ctx, perm, filter, source),
    new Set([...(ctx.enteringTogether ?? []), perm.cardId]),
  );
}

/**
 * The replacements that apply to a permanent while it is still entering. A fellow entrant of
 * the same simultaneous event was not on the battlefield before it (CR 614.12).
 */
export function counterReplacementsForCandidate(
  ctx: GameContext,
  candidate: SelectorCandidate,
  counter: string,
): CounterReplacement[] {
  return counterReplacementsApplying(
    ctx,
    counter,
    (filter, source) => selectMatches(candidate, filter, source),
    ctx.enteringTogether,
  );
}

/** Whether this combat's blockers have been declared, so an attacker is blocked or unblocked. */
export function blockersWereDeclared(step: GameContext['state']['step']): boolean {
  return (
    step === 'declareBlockers' ||
    step === 'firstStrikeCombatDamage' ||
    step === 'combatDamage' ||
    step === 'endCombat'
  );
}

/**
 * The unblocked attacking creatures `playerId` controls (CR 509.1h): only the active player has
 * attackers, and a creature is blocked or unblocked only once blockers have been declared, from
 * the declare blockers step to the end of combat. A creature whose blocker left combat stays
 * blocked (its `blockedByOrdered` keeps the id). Ninjutsu's return cost reads this.
 */
export function unblockedAttackersOf(ctx: GameContext, playerId: PlayerId): EnginePermanent[] {
  if (ctx.state.currentTurnPlayer !== playerId) return [];
  if (!blockersWereDeclared(ctx.state.step)) return [];
  return ctx.state.battlefield.filter(
    (permanent) =>
      permanent.controllerId === playerId &&
      permanent.attacking !== null &&
      permanent.blockedByOrdered.length === 0 &&
      computeCharacteristics(ctx, permanent).types.includes('Creature'),
  );
}

/**
 * How many times over `playerId` loses life or mills (Bloodletter of Aclazotz, Bruvac the
 * Grandiloquent). Every such replacement multiplies, so their order never matters (CR 616.1).
 */
export function lossFactor(
  ctx: GameContext,
  playerId: PlayerId,
  event: 'loseLife' | 'mill',
): number {
  let factor = 1;
  for (const entry of gatherRuleStatics(ctx))
    if (
      entry.static.kind === 'opponentLossMultiplier' &&
      entry.static.event === event &&
      entry.controllerId !== playerId &&
      (entry.static.yourTurnOnly !== true || activePlayer(ctx).id === entry.controllerId)
    )
      factor *= entry.static.factor;
  return factor;
}

/**
 * The life `player` may spend on a mana payment, `reserved` being set aside for the costs paid
 * after it. Each payment can lose more than is paid (Bloodletter of Aclazotz), so the solver gets
 * that factor and weighs the payments it plans one by one.
 */
export function lifeBudget(ctx: GameContext, player: EnginePlayerState, reserved = 0): LifeBudget {
  return {
    life: playerLifeLocked(ctx, player.id) ? 0 : player.life - reserved,
    factor: lossFactor(ctx, player.id, 'loseLife'),
    moreToPay: reserved > 0,
    ...(gatherRuleStatics(ctx).some(
      ({ static: rule, controllerId }) =>
        rule.kind === 'payLifeForBlackMana' && controllerId === player.id,
    )
      ? { blackForLife: true as const }
      : {}),
  };
}
