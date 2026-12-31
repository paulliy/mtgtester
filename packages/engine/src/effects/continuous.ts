/**
 * The continuous-effect layer engine (CR 613, ADR 0005 + ADR 0006). `computeCharacteristics`
 * returns a permanent's current types/subtypes/keywords/power/toughness by applying every
 * applicable continuous effect in layer order:
 *
 *   layer 4 (type) → layer 6 (abilities) → 7a CDA → 7b set P/T → 7c counters → 7d modify P/T
 *
 * Sources of continuous effects:
 *   - static abilities / CDAs of battlefield permanents (Blood Moon, Tarmogoyf),
 *   - until-end-of-turn effects (Giant Growth → 7d, keyword grant → 6),
 *   - +1/+1 / -1/-1 counters (7c, applied inline).
 *
 * Within a layer the order is dependency-then-timestamp (CR 613.8, then 613.7):
 *
 *   613.8a  effect X depends on effect Y when applying Y first would change whether X exists,
 *           which objects X applies to, or what X does to them. (The "neither/both are
 *           characteristic-defining" clause is automatic here: CDAs live alone in 7a, and
 *           dependency is only ever computed between effects in the same sublayer.)
 *   613.8b  repeatedly apply the earliest-timestamped effect that depends on nothing still
 *           unapplied, recalculating after each application.
 *   613.8c  if every remaining effect depends on another — a loop — apply them all in plain
 *           timestamp order instead.
 *
 * Dependency is detected empirically rather than by static analysis: apply the candidate to a
 * throwaway copy of the working state and see whether the other effect's behavior changed.
 * That is exactly the question 613.8a asks, and it stays correct as new ops and selectors are
 * added rather than needing a hand-maintained table of which effects can affect which.
 *
 * Because all of this is relative to *current* characteristics, the whole battlefield is
 * computed in one pass: a selector like Blood Moon's "nonbasic lands" must see the types a
 * previous layer produced, not the printed ones.
 */

import { isRingBearer } from '../state/ring';
import { offBattlefieldTypes } from '../state/off-battlefield-types';
import { bindGranter } from './loose-ends';
import type { CardDefinition } from '../cards/definition';
import type { Color, PlayerId } from '@mtg/shared';
import { selectedPermanentDefinition } from '../cards/spell-faces';
import { counterCount, KEYWORD_COUNTERS } from '../state/counters';
import { boardConditionOf, compare, evaluateCondition } from '../cards/condition';
import type { BoardCondition } from '../cards/condition';
import { DECAYED_TRIGGER, FLANKING_TRIGGER } from '../cards/ability';
import type { ActivatedAbility, KeywordAbility, ManaAbilitySpec, WardCost } from '../cards/ability';
import type {
  ActivatedAbilitySource,
  Characteristics,
  ContinuousOp,
  ProtectionQuality,
  StaticEffect,
} from '../cards/continuous-types';
import type { Selector, SelectorCandidate, SelectorSource } from '../cards/selector';
import {
  gameStateReadCount,
  selectMatches,
  selectorIsEventOnlyInLayer,
  tapReadCount,
} from '../cards/selector';
import { CREATURE_TYPES, LAND_TYPES } from '../cards/creature-types';
import { FIVE_COLORS } from '../cards/grammar/words';
import {
  cardsInCountedZone,
  evaluateValue,
  isCountedAttachment,
  isDynamicValue,
  layerEvaluable,
} from '../cards/value';
import { greatestPowerInGraveyard } from './values';
import type { LayerValueScope, Value } from '../cards/value';
import type { ManaUnit } from '../mana/cost';
import { manaValueOf, parseManaCost, type ParsedManaCost } from '../mana/cost';
import { blockedAttackers } from '../state/objects';
import type { EnginePermanent, GameContext } from '../state/types';
import { blockersWereDeclared, cardZoneCandidate } from '../state/queries';
import {
  battlefieldHasCard,
  getCached,
  type LayerCacheEntry,
  sampleCacheHit,
  scopedDigestAfterPass,
  scopedDigestOf,
  setCached,
  sharePass,
  sharedPassFor,
  tappedDigestForChecks,
} from './layer-cache';
import { countWork, uncounted } from '../work-counters';
import { EVERYTHING, readsOf, SUBTYPES, selectorReads, TYPES, writesOf } from './layer-dependency';

/** Basic-land subtype → intrinsic mana ability (CR 305.6), for Blood Moon's mana override. */
const BASIC_LAND_MANA: Record<string, ManaUnit> = {
  Plains: ['W'],
  Island: ['U'],
  Swamp: ['B'],
  Mountain: ['R'],
  Forest: ['G'],
  Wastes: ['C'],
};

/**
 * What an effect applies to. A static ability re-evaluates its selector every pass, against
 * current characteristics. An until-end-of-turn effect from a resolved spell does NOT: CR
 * 611.2c fixes its affected set at resolution, so it carries the resulting card ids instead.
 */
type Applicability =
  | { kind: 'selector'; selector: Selector; source: SelectorSource }
  /** An until-end-of-turn effect, pinned to the objects it resolved against (CR 611.2c). */
  | { kind: 'fixed'; cardIds: readonly string[]; objectIds?: readonly string[] };

interface LayerEffect {
  applies: Applicability;
  op: ContinuousOp;
  timestamp: number;
  /**
   * "As long as you control four or more creature tokens" (Toby), "as long as an opponent controls
   * a black permanent" (Black Scarab): a count of permanents, judged on
   * the characteristics the layers have produced so far (CR 613.8a: it can change whether this
   * effect exists), so it cannot be read before the pass the way other static conditions are.
   */
  condition?: BoardCondition;
  /**
   * The source is a card in a graveyard (Anger) or an emblem (Elspeth), so it is not among the
   * permanents, and nothing that happens to a permanent takes its ability away.
   */
  offBattlefield?: true;
  /**
   * A static ability a resolved effect gave the object (Svogthos): it isn't generated by the
   * object's rules text, so becoming another land type (CR 305.7) doesn't end it. A later effect
   * that removes all abilities does.
   */
  granted?: true;
}

/** Mutable per-permanent state threaded through the layers. */
interface Working {
  perm: EnginePermanent;
  chars: Characteristics;
  /** Timestamp of the latest layer-6 effect that removed every ability this permanent had. */
  allAbilitiesLostAt?: number;
}

type WorkMap = Map<string, Working>;

/** Layer/sublayer bucket an op belongs to, in application order. */
function groupOf(op: ContinuousOp): string {
  return op.layer === 7 ? `7${op.sublayer}` : String(op.layer);
}

/**
 * Duplicant's static ability: the power, toughness and creature types of the last creature card
 * still in exile among those it exiled (CR 607.2a). It sets base P/T (layer 7b) and creature
 * types (layer 4), keeping Shapeshifter. A `*` is read from the card's characteristic-defining
 * ability as it works in exile (CR 604.3), with its owner as "you"; abilities that only modify
 * the card's P/T don't apply there (Death's Shadow is 13/13).
 */
const ZERO_VALUE = { kind: 'const', n: 0 } as const;

function lastExiledCreatureEffects(ctx: GameContext, source: EnginePermanent): LayerEffect[] {
  const linked = source.exiledWithIds ?? [];
  for (let i = linked.length - 1; i >= 0; i--) {
    const card = ctx.state.exile.find((candidate) => candidate.id === linked[i]);
    const def = card === undefined ? undefined : ctx.defs.get(card.oracleId);
    if (card === undefined || def === undefined || !def.types.includes('Creature')) continue;
    const cda = def.staticEffects.find(
      (effect) =>
        effect.affects.kind === 'self' &&
        effect.condition === undefined &&
        effect.op.layer === 7 &&
        effect.op.sublayer === 'a',
    )?.op as Extract<ContinuousOp, { layer: 7; sublayer: 'a' }> | undefined;
    const changeling = def.staticEffects.some(
      (effect) =>
        effect.affects.kind === 'self' &&
        effect.op.layer === 4 &&
        effect.op.addAllCreatureTypes === true,
    );
    const creatureTypes = changeling
      ? [...CREATURE_TYPES]
      : def.subtypes.filter((subtype) => CREATURE_TYPES.includes(subtype));
    const self = {
      kind: 'selector',
      selector: { kind: 'self' },
      // "You" in the exiled card's own ability is its owner (CR 109.5).
      source: { cardId: source.cardId, controllerId: card.ownerId },
    } as const;
    return [
      {
        applies: { kind: 'fixed', cardIds: [source.cardId], objectIds: [source.id] },
        op: {
          layer: 4,
          setSubtypes: creatureTypes.includes('Shapeshifter')
            ? creatureTypes
            : [...creatureTypes, 'Shapeshifter'],
        },
        timestamp: source.timestamp,
      },
      {
        applies: self,
        op: {
          layer: 7,
          sublayer: 'b',
          power: def.power !== null ? { kind: 'const', n: def.power } : (cda?.power ?? ZERO_VALUE),
          toughness:
            def.toughness !== null
              ? { kind: 'const', n: def.toughness }
              : (cda?.toughness ?? ZERO_VALUE),
        },
        timestamp: source.timestamp,
      },
    ];
  }
  return [];
}

/** The card id of whatever `perm` is attached to, for `attachedToSource`. */
function attachedCardId(ctx: GameContext, perm: EnginePermanent): string | null {
  if (perm.attachedTo === null) return null;
  return ctx.state.battlefield.find((p) => p.id === perm.attachedTo)?.cardId ?? null;
}

/** The player an Aura is attached to, for "creatures enchanted player controls". */
function enchantedPlayer(ctx: GameContext, perm: EnginePermanent): { enchantedPlayerId?: string } {
  const host = perm.attachedTo;
  return host !== null && ctx.state.players.some((player) => player.id === host)
    ? { enchantedPlayerId: host }
    : {};
}

/** `KEYWORD_COUNTERS` as pairs, listed once rather than for every permanent in every pass. */
const KEYWORD_COUNTER_ENTRIES = Object.entries(KEYWORD_COUNTERS);

/** Whether any card in this game has a static ability that works from a graveyard (Anger). */
function gameHasGraveyardStatics(ctx: GameContext): boolean {
  const known = GRAVEYARD_STATICS.get(ctx.defs);
  // Definitions are only ever added or replaced, so the count says when to look again.
  if (known !== undefined && known.size === ctx.defs.size) return known.any;
  const any = [...ctx.defs.values()].some((def) => (def.graveyardStatics?.length ?? 0) > 0);
  GRAVEYARD_STATICS.set(ctx.defs, { size: ctx.defs.size, any });
  return any;
}

const GRAVEYARD_STATICS = new WeakMap<object, { size: number; any: boolean }>();

/**
 * The continuous effects of cards whose static abilities work from the graveyard (Anger, CR
 * 113.6b), for each card's owner. Their timestamp is when the card arrived there (CR 613.7d).
 */
function graveyardStaticEffects(ctx: GameContext): LayerEffect[] {
  if (!gameHasGraveyardStatics(ctx)) return [];
  return ctx.state.players.flatMap((player) =>
    player.graveyard.flatMap((card) =>
      (ctx.defs.get(card.oracleId)?.graveyardStatics ?? []).flatMap((effect): LayerEffect[] => {
        const source = { cardId: card.cardId, controllerId: card.ownerId };
        const onBoard = boardConditionOf(effect.condition);
        if (
          effect.condition !== undefined &&
          onBoard === undefined &&
          !evaluateCondition(ctx, effect.condition, source)
        )
          return [];
        return [
          {
            applies: { kind: 'selector', selector: effect.affects, source },
            op: effect.op,
            timestamp: card.graveyardTimestamp ?? 0,
            offBattlefield: true,
            ...(onBoard === undefined ? {} : { condition: onBoard }),
          },
        ];
      }),
    ),
  );
}

/** The static abilities of emblems, which work from the command zone (CR 114.4). */
function emblemStaticEffects(ctx: GameContext): LayerEffect[] {
  return ctx.state.players.flatMap((player) =>
    player.emblems.flatMap((emblem) =>
      (emblem.staticEffects ?? []).map((effect): LayerEffect => ({
        applies: {
          kind: 'selector',
          selector: effect.affects,
          source: { cardId: emblem.id, controllerId: emblem.controllerId },
        },
        op: effect.op,
        timestamp: emblem.timestamp ?? 0,
        offBattlefield: true,
      })),
    ),
  );
}

/** Every continuous effect in play, from static abilities and until-end-of-turn effects. */
function gatherEffects(ctx: GameContext): LayerEffect[] {
  const out: LayerEffect[] = [];

  out.push(...graveyardStaticEffects(ctx), ...emblemStaticEffects(ctx));
  for (const source of ctx.state.battlefield) {
    for (const [counter, keyword] of KEYWORD_COUNTER_ENTRIES) {
      if (counterCount(source.counters, counter) <= 0) continue;
      out.push({
        applies: { kind: 'fixed', cardIds: [source.cardId], objectIds: [source.id] },
        op: { layer: 6, addKeyword: keyword },
        timestamp: source.counterTimestamps?.[counter] ?? source.timestamp,
      });
    }
    if (source.faceDown) continue;
    const printed = ctx.defs.get(source.oracleId);
    if (printed === undefined) continue;
    const def = selectedPermanentDefinition(printed, source.face, source.unlockedDoors);
    // A bestowed Aura "becomes an Aura enchantment" (CR 702.103b): a type-changing effect that
    // replaces its card types and the creature types that went with them (CR 205.1a), in its
    // own timestamp order.
    if (source.bestowed === true)
      out.push({
        applies: { kind: 'fixed', cardIds: [source.cardId], objectIds: [source.id] },
        op: { layer: 4, setTypes: ['Enchantment'], setSubtypes: ['Aura'] },
        timestamp: source.timestamp,
      });
    // An attached Equipment with reconfigure isn't a creature until it is unattached (CR 702.151b).
    if (source.reconfigured === true && source.attachedTo !== null)
      out.push({
        applies: { kind: 'fixed', cardIds: [source.cardId], objectIds: [source.id] },
        op: { layer: 4, removeCreatureType: true },
        timestamp: source.timestamp,
      });
    const printedStatics =
      source.transformed && def.backFace !== undefined
        ? def.backFace.staticEffects
        : def.staticEffects;
    for (const s of printedStatics as StaticEffect[]) {
      // A selector that reads power cannot be a continuous effect's affected set: it would make
      // one 7d effect able to change another's, reinstating the dependency analysis `applyGroup`
      // deliberately skips for 7d. Event-only selectors are legal in triggers and conditions
      // (see `cards/selector.ts`), so this is a modeling error, not an unmodeled card.
      if (selectorIsEventOnlyInLayer(s.affects, s.op.layer)) {
        throw new Error(
          `engine bug: ${def.name} has a static effect whose selector reads power or keywords — event-only selectors cannot be a continuous effect's affected set`,
        );
      }
      const boardCondition = boardConditionOf(s.condition);
      if (
        s.condition !== undefined &&
        boardCondition === undefined &&
        !evaluateCondition(ctx, s.condition, {
          cardId: source.cardId,
          controllerId: source.controllerId,
        })
      ) {
        continue;
      }
      // "Protection from the chosen color" (Flickering Ward): the concrete color lives on the
      // permanent, not the static op, so resolve it here — the one place both are in scope.
      if (
        'addProtectionFromChosenColor' in s.op ||
        'addProtectionFromChosenCreatureType' in s.op ||
        'addProtectionOutsideCommanderIdentity' in s.op
      ) {
        let from: ProtectionQuality[];
        if ('addProtectionFromChosenCreatureType' in s.op) {
          if (source.chosenOption === undefined) continue;
          from = [`creature:${source.chosenOption}`];
        } else if ('addProtectionFromChosenColor' in s.op) {
          if (source.chosenOption === undefined) continue;
          from = [source.chosenOption as Color];
        } else {
          // With no commander there is no color identity to be outside of, so it protects from
          // nothing (Commander's Plate ruling).
          const player = ctx.state.players.find(({ id }) => id === source.controllerId);
          if (player === undefined || player.commanderCardIds.length === 0) continue;
          from = FIVE_COLORS.filter((color) => !player.commanderColorIdentity.includes(color));
        }
        out.push({
          applies: {
            kind: 'selector',
            selector: s.affects,
            source: {
              cardId: source.cardId,
              controllerId: source.controllerId,
              attachedToCardId: attachedCardId(ctx, source),
              ...enchantedPlayer(ctx, source),
            },
          },
          op: { layer: 6, addProtection: from },
          timestamp: source.timestamp,
          ...(boardCondition !== undefined ? { condition: boardCondition } : {}),
        });
        continue;
      }
      // "Is the chosen type in addition to its other types" (Roaming Throne): the concrete type
      // lives on the permanent, so it is resolved here as well.
      if (
        s.op.layer === 4 &&
        (s.op.addChosenSubtype === true || s.op.setChosenCreatureSubtype === true)
      ) {
        if (source.chosenOption === undefined) continue;
        const { addChosenSubtype: adds, setChosenCreatureSubtype: _sets, ...rest } = s.op;
        out.push({
          applies: {
            kind: 'selector',
            selector: s.affects,
            source: { cardId: source.cardId, controllerId: source.controllerId },
          },
          op:
            adds === true
              ? { ...rest, addSubtypes: [...(rest.addSubtypes ?? []), source.chosenOption] }
              : { ...rest, setCreatureSubtypes: [source.chosenOption] },
          timestamp: source.timestamp,
          ...(boardCondition !== undefined ? { condition: boardCondition } : {}),
        });
        continue;
      }
      out.push({
        applies: {
          kind: 'selector',
          selector: s.affects,
          source: {
            cardId: source.cardId,
            controllerId: source.controllerId,
            // Equipment/Auras: `attachedTo` is an ObjectId, and selectors work in card ids.
            attachedToCardId: attachedCardId(ctx, source),
            ...enchantedPlayer(ctx, source),
            ...(source.chosenOption !== undefined ? { chosenOption: source.chosenOption } : {}),
            sourceName: source.name,
          },
        },
        op: bindGranter(s.op, source.id),
        timestamp: source.timestamp,
        ...(boardCondition !== undefined ? { condition: boardCondition } : {}),
      });
    }
    if (def.copyLastExiledCreature === true) out.push(...lastExiledCreatureEffects(ctx, source));
    if (!source.transformed && def.artifactGraveyardAbilities === true) {
      const controller = ctx.state.players.find((p) => p.id === source.controllerId);
      for (const card of controller?.graveyard ?? []) {
        const graveyardDef = ctx.defs.get(card.oracleId);
        if (
          graveyardDef === undefined ||
          !offBattlefieldTypes(ctx, graveyardDef.types, card.ownerId).includes('Artifact')
        )
          continue;
        const applies = {
          kind: 'selector',
          selector: { kind: 'self' },
          source: { cardId: source.cardId, controllerId: source.controllerId },
        } as const;
        for (const ability of graveyardDef.activatedAbilities) {
          out.push({
            applies,
            op: { layer: 6, addActivatedAbility: ability },
            timestamp: source.timestamp,
          });
        }
        // Mana abilities are activated abilities too (CR 605.1a).
        for (const ability of graveyardDef.manaAbilities) {
          out.push({
            applies,
            op: { layer: 6, addManaAbility: ability },
            timestamp: source.timestamp,
          });
        }
      }
    }
  }

  for (const eff of ctx.state.effects) {
    const applies = {
      kind: 'fixed',
      cardIds: eff.targetCardIds,
      ...(eff.targetObjectIds !== undefined ? { objectIds: eff.targetObjectIds } : {}),
    } as const;
    if (eff.kind === 'ptDelta') {
      out.push({
        applies,
        op: { layer: 7, sublayer: 'd', power: eff.power ?? 0, toughness: eff.toughness ?? 0 },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'grantKeyword' && eff.keyword !== undefined) {
      out.push({ applies, op: { layer: 6, addKeyword: eff.keyword }, timestamp: eff.timestamp });
    } else if (eff.kind === 'grantProtection' && eff.protectionFrom !== undefined) {
      out.push({
        applies,
        op: { layer: 6, addProtection: eff.protectionFrom },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'grantHexproofFrom' && eff.hexproofFrom !== undefined) {
      out.push({
        applies,
        op: { layer: 6, addHexproofFrom: eff.hexproofFrom },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'loseKeywords' && eff.lostKeywords !== undefined) {
      out.push({
        applies,
        op: { layer: 6, removeKeywords: eff.lostKeywords },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'rewrite' && eff.rewrite !== undefined) {
      const { creatureTypes, colors, loseAbilities, power, toughness } = eff.rewrite;
      const timestamp = eff.timestamp;
      if (creatureTypes !== undefined)
        out.push({ applies, op: { layer: 4, setCreatureSubtypes: creatureTypes }, timestamp });
      if (colors !== undefined)
        out.push({ applies, op: { layer: 5, setColors: colors }, timestamp });
      if (loseAbilities === true)
        out.push({ applies, op: { layer: 6, loseAllAbilities: true }, timestamp });
      if (power !== undefined && toughness !== undefined)
        out.push({
          applies,
          op: {
            layer: 7,
            sublayer: 'b',
            power: { kind: 'const', n: power },
            toughness: { kind: 'const', n: toughness },
          },
          timestamp,
        });
    } else if (eff.kind === 'denyKeywords' && eff.deniedKeywords !== undefined) {
      out.push({
        applies,
        op: { layer: 6, denyKeywords: eff.deniedKeywords },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'grantAbility' && eff.ability !== undefined) {
      out.push({ applies, op: { layer: 6, addTrigger: eff.ability }, timestamp: eff.timestamp });
    } else if (eff.kind === 'grantActivatedAbility' && eff.activatedAbility !== undefined) {
      out.push({
        applies,
        op: { layer: 6, addActivatedAbility: eff.activatedAbility },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'grantManaAbility' && eff.manaAbility !== undefined) {
      out.push({
        applies,
        op: { layer: 6, addManaAbility: eff.manaAbility },
        timestamp: eff.timestamp,
      });
    } else if (
      eff.kind === 'addTypes' &&
      (eff.addTypes !== undefined || eff.addSubtypes !== undefined)
    ) {
      out.push({
        applies,
        op: {
          layer: 4,
          ...(eff.addTypes === undefined ? {} : { addTypes: eff.addTypes }),
          ...(eff.addSubtypes === undefined ? {} : { addSubtypes: eff.addSubtypes }),
        },
        timestamp: eff.timestamp,
      });
    } else if (eff.kind === 'changeCharacteristics' && eff.changes !== undefined) {
      for (const change of eff.changes) {
        if (change.live !== true) {
          out.push({ applies, op: change.op, timestamp: eff.timestamp });
          continue;
        }
        for (const perm of ctx.state.battlefield) {
          if (eff.targetObjectIds?.includes(perm.id) !== true) continue;
          const source = { cardId: perm.cardId, controllerId: perm.controllerId };
          const onBoard = boardConditionOf(change.condition);
          if (
            change.condition !== undefined &&
            onBoard === undefined &&
            !evaluateCondition(ctx, change.condition, source)
          )
            continue;
          out.push({
            applies: { kind: 'selector', selector: { kind: 'self' }, source },
            op: change.op,
            timestamp: eff.timestamp,
            granted: true,
            ...(onBoard === undefined ? {} : { condition: onBoard }),
          });
        }
      }
    } else if (eff.kind === 'becomeCreature' && eff.becomeCreature !== undefined) {
      const bc = eff.becomeCreature;
      if (bc.setColors !== undefined) {
        out.push({ applies, op: { layer: 5, setColors: bc.setColors }, timestamp: eff.timestamp });
      }
      out.push({
        applies,
        op:
          bc.replaceTypes !== undefined
            ? {
                layer: 4,
                setTypes: bc.replaceTypes,
                setSubtypes: bc.addSubtypes,
                ...(bc.supertypes === undefined ? {} : { setSupertypes: bc.supertypes }),
              }
            : {
                layer: 4,
                addTypes: ['Creature'],
                addSubtypes: bc.addSubtypes,
                ...(bc.supertypes === undefined ? {} : { addSupertypes: bc.supertypes }),
              },
        timestamp: eff.timestamp,
      });
      out.push({
        applies,
        op: {
          layer: 7,
          sublayer: 'b',
          power: { kind: 'const', n: bc.power },
          toughness: { kind: 'const', n: bc.toughness },
        },
        timestamp: eff.timestamp,
      });
      for (const keyword of bc.addKeywords) {
        out.push({ applies, op: { layer: 6, addKeyword: keyword }, timestamp: eff.timestamp });
      }
    }
  }

  return out;
}

/**
 * Does this effect still exist? A static ability stops contributing the moment its source
 * loses the abilities generated from its rules text (CR 305.7) — a nonbasic land under Blood
 * Moon is a Mountain with nothing but "{T}: Add {R}". This is the hinge of CR 613.8: it lets
 * one layer-4 effect delete another's, so the deleted one is *dependent* and must wait.
 */
function effectExists(ctx: GameContext, work: WorkMap, effect: LayerEffect): boolean {
  // CR 611.2c: a resolved spell's effect is independent of its source, which may be long gone.
  if (effect.applies.kind === 'fixed') return true;
  if (effect.offBattlefield !== true && effect.granted !== true) {
    const source = work.get(effect.applies.source.cardId);
    if (source === undefined || source.chars.loseAbilities) return false;
  }
  if (effect.granted === true) {
    const lostAt = work.get(effect.applies.source.cardId)?.allAbilitiesLostAt;
    if (lostAt !== undefined && lostAt > effect.timestamp) return false;
  }
  const { condition } = effect;
  if (condition === undefined) return true;
  if (condition.kind === 'countPermanents') {
    const count = scopeOf(ctx, work, effect)?.countPermanents?.(
      condition.selector,
      condition.scope,
    );
    return count !== undefined && compare(count, condition.cmp, condition.n);
  }
  const { source } = effect.applies;
  if (condition.kind === 'hostInCombatWith') {
    const hostId = source.attachedToCardId;
    const host = hostId == null ? undefined : work.get(hostId)?.perm;
    if (host === undefined) return false;
    const fights = (perm: EnginePermanent): boolean =>
      blockedAttackers(perm).includes(host.id) || blockedAttackers(host).includes(perm.id);
    return countMatching(ctx, work, condition.selector, source, fights) > 0;
  }
  // One opponent alone has to control that many, so the count is kept per player.
  const perOpponent = new Map<PlayerId, number>();
  countMatching(ctx, work, condition.selector, source, ({ controllerId }) => {
    if (controllerId === source.controllerId) return false;
    perOpponent.set(controllerId, (perOpponent.get(controllerId) ?? 0) + 1);
    return true;
  });
  return [...perOpponent.values()].some((count) => compare(count, condition.cmp, condition.n));
}

/**
 * A permanent's mana value (CR 202.3), or `undefined` when its def can't be found. Mana value is
 * a printed characteristic, not a layer's derived output, and reads X as 0 off the stack (202.3e).
 *
 * Two kinds of "back face" must not be confused here:
 * - A modal DFC played as its land face (`face: 'back'`) has only that face's characteristics
 *   (CR 712.8f), and a land face has no mana cost: mana value 0.
 * - A transformed nonmodal DFC (`transformed`) uses its FRONT face's mana cost (CR 202.3b,
 *   712.8e), so transforming never changes its mana value. A copy of a back face has mana
 *   value 0.
 *
 * A face-down permanent has no mana cost, so its mana value is 0 whatever card it is (CR 708.2).
 */
/**
 * The greatest mana value among `controllerId`'s noncreature permanents (by their current types)
 * and the noncreature cards in their graveyard (CR 202.3; a card's {X} is 0). 0 when none.
 */
export function greatestNoncreatureManaValue(
  ctx: GameContext,
  controllerId: string,
  permanents: readonly { perm: EnginePermanent; types: readonly string[] }[],
): number {
  let best = 0;
  for (const { perm, types } of permanents) {
    if (perm.controllerId !== controllerId || types.includes('Creature')) continue;
    best = Math.max(best, printedManaValue(ctx, perm) ?? 0);
  }
  const player = ctx.state.players.find((candidate) => candidate.id === controllerId);
  for (const card of player?.graveyard ?? []) {
    const def = ctx.defs.get(card.oracleId);
    if (def === undefined || def.types.includes('Creature')) continue;
    best = Math.max(best, manaValueOf(def.manaCost));
  }
  return best;
}

export function printedManaValue(ctx: GameContext, perm: EnginePermanent): number | undefined {
  const def = ctx.defs.get(perm.oracleId);
  if (def === undefined) return undefined;
  if (perm.faceDown) return 0;
  if (perm.face === 'back') {
    const landFace = def.alternativeCasts?.find((alt) => alt.kind === 'mdfc')?.landFace;
    if (landFace !== undefined) return 0;
  }
  // A copy takes the copied object's mana cost (CR 707.2), not its def's: `applyCopy` keeps the
  // target's front-face `oracleId` but its CURRENT cost, which for a transformed target is the
  // back face's — so a copy of a back face reads 0 (CR 712.8e).
  if (perm.copyOriginal !== undefined) return manaValueOf(parseManaCost(perm.manaCost).cost);
  return manaValueOf(selectedPermanentDefinition(def, perm.face, perm.unlockedDoors).manaCost);
}

/** What is attached to one object, as `candidateOf` reports it. */
interface Attachments {
  isEnchanted: boolean;
  isEquipped: boolean;
  auraControllerIds: string[];
  auraCardIds: string[];
}

const NO_ATTACHMENTS: Attachments = {
  isEnchanted: false,
  isEquipped: false,
  auraControllerIds: [],
  auraCardIds: [],
};

/** Fold `other`, attached to the object `into` describes, into it. */
function addAttachment(ctx: GameContext, into: Attachments, other: EnginePermanent): void {
  const def = ctx.defs.get(other.oracleId);
  if (def === undefined) return;
  // A bestowed permanent is an Aura while bestowed (CR 702.103b), though printed a creature.
  const isAura = def.subtypes.includes('Aura') || other.bestowed === true;
  if (isAura) {
    into.auraControllerIds.push(other.controllerId);
    into.auraCardIds.push(other.cardId);
  }
  if (isAura || def.types.includes('Enchantment')) into.isEnchanted = true;
  if (def.subtypes.includes('Equipment') || def.types.includes('Artifact')) into.isEquipped = true;
}

/**
 * Attachments by the object they are attached to, built once for a stretch of code that reads
 * many candidates and changes nothing: a layer pass, or `selectPermanents`. Scanning the
 * battlefield in `candidateOf` instead made every layer pass O(effects × permanents²), the
 * largest cost on a big board. Keyed on the context, so a pass over a copy does not read it.
 */
let attachmentIndex: { ctx: GameContext; byTarget: Map<string, Attachments> } | null = null;

function withAttachmentIndex<T>(ctx: GameContext, run: () => T): T {
  const previous = attachmentIndex;
  const byTarget = new Map<string, Attachments>();
  for (const other of ctx.state.battlefield) {
    if (other.attachedTo === null) continue;
    let entry = byTarget.get(other.attachedTo);
    if (entry === undefined) {
      entry = { isEnchanted: false, isEquipped: false, auraControllerIds: [], auraCardIds: [] };
      byTarget.set(other.attachedTo, entry);
    }
    addAttachment(ctx, entry, other);
  }
  attachmentIndex = { ctx, byTarget };
  try {
    return run();
  } finally {
    attachmentIndex = previous;
  }
}

function attachmentsOf(ctx: GameContext, perm: EnginePermanent): Attachments {
  if (attachmentIndex?.ctx === ctx) return attachmentIndex.byTarget.get(perm.id) ?? NO_ATTACHMENTS;
  const found: Attachments = {
    isEnchanted: false,
    isEquipped: false,
    auraControllerIds: [],
    auraCardIds: [],
  };
  for (const other of ctx.state.battlefield)
    if (other.attachedTo === perm.id) addAttachment(ctx, found, other);
  return found;
}

/** The one place a `SelectorCandidate` is built, so every selector reads the same fields. */
export function candidateOf(
  ctx: GameContext,
  perm: EnginePermanent,
  chars: Characteristics,
  includeCombatDefender = false,
): SelectorCandidate {
  countWork('selectorCandidates');
  const { isEnchanted, isEquipped, auraControllerIds, auraCardIds } = attachmentsOf(ctx, perm);
  const attachedToControllerId =
    perm.attachedTo === null
      ? undefined
      : ctx.state.battlefield.find((host) => host.id === perm.attachedTo)?.controllerId;
  // Absent (not 0) when the def can't be found, so `manaValueAtMost`/`manaValueAtLeast`
  // correctly never match rather than matching everything as mana value 0. Off the battlefield,
  // `cardZoneCandidate` applies the same rule via `spellManaValue(def, undefined)`.
  const manaValue = printedManaValue(ctx, perm);
  // The defending player when this attacks the player, or a planeswalker that is still in combat
  // (CR 506.4). Only event-time selector matching asks (`includeCombatDefender`): reading another
  // permanent's characteristics here would recurse while the layers are being computed.
  const attackedWalker =
    perm.attackingPlaneswalker === null
      ? undefined
      : ctx.state.battlefield.find((permanent) => permanent.id === perm.attackingPlaneswalker);
  const defendingPlayer =
    perm.attacking === null
      ? undefined
      : perm.attackingPlaneswalker === null ||
          (includeCombatDefender &&
            !perm.attackedPlaneswalkerRemoved &&
            attackedWalker !== undefined &&
            attackedWalker.controllerId === perm.attacking &&
            computeCharacteristics(ctx, attackedWalker).types.includes('Planeswalker'))
        ? perm.attacking
        : undefined;

  return {
    cardId: perm.cardId,
    controllerId: perm.controllerId,
    types: chars.types,
    supertypes: chars.supertypes,
    subtypes: chars.subtypes,
    colors: chars.colors,
    power: chars.power,
    toughness: chars.toughness,
    ...(chars.basePower === undefined ? {} : { basePower: chars.basePower }),
    ...(chars.baseToughness === undefined ? {} : { baseToughness: chars.baseToughness }),
    keywords: chars.keywords,
    ...(manaValue === undefined ? {} : { manaValue }),
    isToken: perm.isToken,
    tapped: perm.tapped,
    enteredThisTurn: perm.enteredTurnNumber === ctx.state.turnNumber,
    isCommander: perm.isCommander,
    ownerId: perm.ownerId,
    // A face-down permanent has no name (CR 708.2); otherwise this is the current name, which a
    // copy effect has already rewritten (CR 707.2).
    ...(perm.faceDown && chars.name === undefined ? {} : { name: chars.name ?? perm.name }),
    isEnchanted,
    ...(auraControllerIds.length === 0
      ? {}
      : { auraControllerIds: [...auraControllerIds], auraCardIds: [...auraCardIds] }),
    ...(attachedToControllerId === undefined ? {} : { attachedToControllerId }),
    isEquipped,
    inCombat: perm.attacking !== null || perm.blocking !== null,
    blocked: perm.attacking !== null && perm.blockedByOrdered.length > 0,
    unblocked:
      perm.attacking !== null &&
      perm.blockedByOrdered.length === 0 &&
      blockersWereDeclared(ctx.state.step),
    combatRole: perm.attacking !== null ? 'attacking' : perm.blocking !== null ? 'blocking' : null,
    // The player attacked itself: null when it attacks a planeswalker, so "attacking you / an
    // opponent / that player" selectors don't match an attack on their planeswalker.
    attackedThisTurn: perm.attackedThisTurn === true,
    ...(perm.plusCountersPutByThisTurn === undefined
      ? {}
      : { plusCountersPutBy: perm.plusCountersPutByThisTurn }),
    dealtDamageThisTurn: perm.dealtDamageTurn === ctx.state.turnNumber,
    didDamageThisTurn: Object.values(ctx.state.turnHistory?.damageBySource ?? {}).some(
      (dealt) => (dealt[perm.id] ?? 0) > 0,
    ),
    metLegendInCombatThisTurn: perm.metLegendInCombatTurn === ctx.state.turnNumber,
    ...(ctx.state.turnHistory?.damagedPlayers?.[perm.id] === undefined
      ? {}
      : { damagedPlayersThisTurn: ctx.state.turnHistory.damagedPlayers[perm.id] }),
    controlledSinceTurnStart: !perm.summoningSick,
    attackingDefenderId: perm.attackingPlaneswalker === null ? perm.attacking : null,
    ...(defendingPlayer === undefined ? {} : { attackingDefendingPlayerId: defendingPlayer }),
    hasAnyCounter: Object.values(perm.counters).some((c) => c > 0),
    counters: perm.counters,
    // Worked out only when read. A getter, not a function: records of this candidate are kept in the
    // game state (last-known facts, the turn's entered and died records), which must stay plain
    // data, and copying or spreading reads a getter as its value.
    get hasTapAbility() {
      // A mana ability with no costs written out costs {T}.
      return [...(chars.activatedAbilities ?? []), ...chars.manaAbilities].some(
        ({ costs }) => costs === undefined || costs.some((cost) => cost.kind === 'tap'),
      );
    },
    get hasManaAbility() {
      return chars.manaAbilities.length > 0;
    },
    get hasNoAbilities() {
      return lacksAbilities(ctx, perm, chars);
    },
    get sharesNameWithAnother() {
      return (
        perm.faceDown !== true &&
        ctx.state.battlefield.some(
          (other) =>
            other.id !== perm.id &&
            other.controllerId === perm.controllerId &&
            other.faceDown !== true &&
            other.name === perm.name,
        )
      );
    },
  };
}

/** Whether a permanent has no abilities, neither its own nor granted ones (Muraganda Petroglyphs). */
function lacksAbilities(ctx: GameContext, perm: EnginePermanent, chars: Characteristics): boolean {
  const granted =
    chars.keywords.length +
    chars.triggers.length +
    chars.manaAbilities.length +
    chars.protectionFrom.length +
    (chars.hexproofFrom?.length ?? 0) +
    (chars.activatedAbilities?.length ?? 0) +
    (chars.grantedRuleStatics?.length ?? 0) +
    (chars.grantedStaticEffects?.length ?? 0) +
    (chars.toxic ?? 0) +
    (chars.additionalRoomTriggers ?? 0);
  if (granted > 0 || chars.ward !== null) return false;
  if (chars.loseAbilities || perm.faceDown) return true;
  const def = ctx.defs.get(perm.oracleId);
  return def !== undefined && isBlank(def);
}

/** Fields of a definition that aren't abilities. */
const PLAIN_FIELDS: ReadonlySet<string> = new Set([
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
]);
const BLANK_DEFINITIONS = new WeakMap<CardDefinition, boolean>();

/** A definition with no abilities. A field this file doesn't know counts as one. */
function isBlank(def: CardDefinition): boolean {
  let blank = BLANK_DEFINITIONS.get(def);
  if (blank === undefined) {
    blank =
      def.modeled &&
      Object.entries(def).every(
        ([field, value]) =>
          PLAIN_FIELDS.has(field) ||
          value === undefined ||
          value === null ||
          value === false ||
          (Array.isArray(value) && value.length === 0),
      );
    BLANK_DEFINITIONS.set(def, blank);
  }
  return blank;
}

/**
 * Does `perm` match `selector` right now? The event-time counterpart to `selectPermanents`:
 * a trigger asks about one specific object ("whenever a Dragon YOU CONTROL attacks") rather
 * than enumerating the board.
 */
export function matchesSelector(
  ctx: GameContext,
  perm: EnginePermanent,
  selector: Selector,
  source: SelectorSource,
): boolean {
  return selectMatches(
    candidateOf(ctx, perm, computeCharacteristics(ctx, perm), true),
    selector,
    source,
  );
}

/**
 * Selector candidates by card id for one unchanging working set, so the many effects a
 * dependency probe matches against that set build each permanent's candidate once
 * (`dependencyProbe`). A candidate is a pure function of the entry's characteristics and state
 * no layer pass changes, so a cached one is exactly what `candidateOf` would build again.
 */
type CandidateCache = Map<string, SelectorCandidate>;

/**
 * Candidates of a layer pass's working set, shared by every effect the pass applies. An entry's
 * candidate is a pure function of its characteristics and of state the pass never changes (the
 * permanent, the attachment index), so it stays exact until something writes the entry's
 * characteristics: `applyOne` drops an entry's candidate as its op writes that entry, and the
 * pass clears the cache before each step that writes every entry (`finishLayer4`, base power and
 * counters). A trial working set (`cloneWork`) has none. Before this every effect built a fresh
 * candidate for every permanent, the largest part of a pass on a board with several statics.
 */
const PASS_CANDIDATES = new WeakMap<WorkMap, CandidateCache>();

function affects(
  ctx: GameContext,
  effect: LayerEffect,
  entry: Working,
  candidates?: CandidateCache,
): boolean {
  if (effect.applies.kind === 'fixed') {
    return (
      effect.applies.cardIds.includes(entry.perm.cardId) &&
      (effect.applies.objectIds === undefined || effect.applies.objectIds.includes(entry.perm.id))
    );
  }
  let candidate = candidates?.get(entry.perm.cardId);
  if (candidate === undefined) {
    candidate = candidateOf(ctx, entry.perm, entry.chars);
    candidates?.set(entry.perm.cardId, candidate);
  }
  return selectMatches(candidate, effect.applies.selector, effect.applies.source);
}

/** The abilities an "all activated abilities of …" effect gives, as `work` stands now. */
function abilitiesOf(
  ctx: GameContext,
  work: WorkMap,
  effect: LayerEffect,
  from: ActivatedAbilitySource,
): { activated: ActivatedAbility[]; mana: ManaAbilitySpec[] } {
  const activated: ActivatedAbility[] = [];
  const mana: ManaAbilitySpec[] = [];
  if (effect.applies.kind === 'fixed') return { activated, mana };
  const source = effect.applies.source;
  if (from.from === 'battlefield') {
    for (const entry of work.values()) {
      if (!selectMatches(candidateOf(ctx, entry.perm, entry.chars), from.filter, source)) continue;
      activated.push(...(entry.chars.activatedAbilities ?? []));
      mana.push(...entry.chars.manaAbilities);
    }
    return { activated, mana };
  }
  const you = ctx.state.players.find((player) => player.id === source.controllerId);
  const linked =
    ctx.state.battlefield.find((perm) => perm.cardId === source.cardId)?.exiledWithIds ?? [];
  const cards =
    from.from === 'allGraveyards'
      ? ctx.state.players.flatMap((player) => player.graveyard)
      : from.from === 'exiledWithSource'
        ? ctx.state.exile.filter((card) => linked.includes(card.id))
        : (you?.library.slice(0, 1) ?? []);
  for (const card of cards) {
    const def = ctx.defs.get(card.oracleId);
    if (def === undefined) continue;
    if (!selectMatches(cardZoneCandidate(ctx, card, card.ownerId, def), from.filter, source))
      continue;
    activated.push(...def.activatedAbilities);
    mana.push(...def.manaAbilities);
  }
  return { activated, mana };
}

const LANDWALKS: readonly KeywordAbility[] = [
  'plainswalk',
  'islandwalk',
  'swampwalk',
  'mountainwalk',
  'forestwalk',
  'nonbasic landwalk',
];

/** What Cairn Wanderer has while the cards in graveyards have it, as ops of their own. */
function graveyardKeywords(
  ctx: GameContext,
  effect: LayerEffect,
  given: Extract<ContinuousOp, { addKeywordsOfGraveyards: unknown }>['addKeywordsOfGraveyards'],
): ContinuousOp[] {
  if (effect.applies.kind === 'fixed') return [];
  const source = effect.applies.source;
  const wanted = [...given.keywords, ...(given.landwalk === true ? LANDWALKS : [])];
  const keywords = new Set<KeywordAbility>();
  const protection = new Set<ProtectionQuality>();
  for (const player of ctx.state.players)
    for (const card of player.graveyard) {
      const def = ctx.defs.get(card.oracleId);
      if (
        def === undefined ||
        !selectMatches(cardZoneCandidate(ctx, card, card.ownerId, def), given.filter, source)
      )
        continue;
      for (const keyword of wanted) if (def.keywords.includes(keyword)) keywords.add(keyword);
      if (given.protection === true)
        for (const quality of def.protectionFrom ?? []) protection.add(quality);
    }
  return [
    ...wanted
      .filter((keyword) => keywords.has(keyword))
      .map((addKeyword): ContinuousOp => ({ layer: 6, addKeyword })),
    ...(protection.size === 0
      ? []
      : [{ layer: 6 as const, addProtection: [...protection].sort() }]),
  ];
}

/** How many permanents match, as the pass has them now, that `counts` accepts. */
function countMatching(
  ctx: GameContext,
  work: WorkMap,
  selector: Selector,
  source: SelectorSource,
  counts: (perm: EnginePermanent) => boolean,
): number {
  let count = 0;
  const passCandidates = PASS_CANDIDATES.get(work);
  for (const entry of work.values()) {
    let candidate = passCandidates?.get(entry.perm.cardId);
    if (candidate === undefined) {
      candidate = candidateOf(ctx, entry.perm, entry.chars);
      passCandidates?.set(entry.perm.cardId, candidate);
    }
    if (selectMatches(candidate, selector, source) && counts(entry.perm)) count += 1;
  }
  return count;
}

const SCAN_GREATEST_MV = Symbol('greatestNoncreatureManaValue');
const SCAN_AURAS_ON_CREATURES = Symbol('aurasYouControlAttachedToCreatures');
const SCAN_AURAS_ON_SOURCE = Symbol('aurasAttachedToSource');

/** Set `MTG_VERIFY_LAYER_VALUE_CACHE=1` to rescan on every reused board count and assert they agree. */
const VERIFY_VALUE_CACHE =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    'MTG_VERIFY_LAYER_VALUE_CACHE'
  ] === '1';

/** The static effect source's controller — the only scope the layer engine can offer a `Value`. */
/** The static effect scope, including counts over the current layer working set. */
function scopeOf(
  ctx: GameContext,
  work: WorkMap,
  effect: LayerEffect,
  /** Within one `applyOne`: reuse a board count the effect's own op cannot change. */
  memoize = false,
): LayerValueScope | undefined {
  if (effect.applies.kind !== 'selector') return undefined;
  const source = effect.applies.source;
  const writes = memoize ? writesOf(effect.op) : EVERYTHING;
  /**
   * A board scan, answered from the first result while applying the effect to one object cannot
   * change what the scan reads (`reads` shares no characteristic kind with `writesOf(op)`).
   * Otherwise it is scanned afresh, exactly as before. `MTG_VERIFY_LAYER_VALUE_CACHE=1` rescans
   * on every reuse and throws on a difference.
   */
  const memo = new Map<unknown, Map<string, number>>();
  const counted = (key: unknown, variant: string, reads: number, scan: () => number): number => {
    const scanned = (): number => {
      countWork('layerValueCounts');
      return scan();
    };
    if ((writes & reads) !== 0) return scanned();
    let byVariant = memo.get(key);
    if (byVariant === undefined) memo.set(key, (byVariant = new Map()));
    const known = byVariant.get(variant);
    if (known === undefined) {
      const fresh = scanned();
      byVariant.set(variant, fresh);
      return fresh;
    }
    if (VERIFY_VALUE_CACHE && scan() !== known)
      throw new Error(`engine bug: layer value cache disagrees for ${variant}`);
    return known;
  };
  return {
    controllerId: source.controllerId,
    sourceCounters: work.get(source.cardId)?.perm.counters ?? {},
    countersOnObject: (objectId, counter) =>
      ctx.state.battlefield.find((perm) => perm.id === objectId)?.counters[counter] ?? 0,
    countPermanents: (selector, who) =>
      counted(selector, who, selectorReads(selector), () =>
        countMatching(ctx, work, selector, source, (perm) => {
          if (who === 'you') return perm.controllerId === source.controllerId;
          return who === 'all' || perm.controllerId !== source.controllerId;
        }),
      ),
    // "for each creature card in your graveyard" (Wight of the Reliquary): cards in a zone
    // read as they are, no layer dependency (CR 613.1 applies to permanents only).
    countCardsInZone: (zone, selector, owner) => {
      let count = 0;
      for (const player of ctx.state.players) {
        if (player.hasLost) continue;
        if (owner === 'you' && player.id !== source.controllerId) continue;
        if (owner === 'opponents' && player.id === source.controllerId) continue;
        for (const card of cardsInCountedZone(ctx, player, zone))
          if (selectMatches(cardZoneCandidate(ctx, card, player.id), selector, source)) count += 1;
      }
      return count;
    },
    greatestPowerInYourGraveyard: (selector) =>
      greatestPowerInGraveyard(ctx, selector, source, (power, card) =>
        // A graveyard card's own "*" counts what the layers have so far, like this static does.
        layerEvaluable(power)
          ? evaluateValue(
              ctx,
              power,
              scopeOf(ctx, work, {
                ...effect,
                applies: {
                  kind: 'selector',
                  selector: { kind: 'self' },
                  source: { cardId: card.cardId, controllerId: source.controllerId },
                },
              }),
            )
          : 0,
      ),
    // "The greatest mana value among other artifacts you control" (Emissary Escort).
    greatestManaValueAmong: (selector, who) => {
      let greatest = 0;
      countMatching(ctx, work, selector, source, (perm) => {
        const mine = perm.controllerId === source.controllerId;
        if (who === 'you' ? !mine : who === 'opponents' && mine) return false;
        greatest = Math.max(greatest, printedManaValue(ctx, perm) ?? 0);
        return true;
      });
      return greatest;
    },
    greatestNoncreatureManaValue: () =>
      counted(SCAN_GREATEST_MV, '', TYPES, () =>
        greatestNoncreatureManaValue(
          ctx,
          source.controllerId,
          [...work.values()].map((entry) => ({ perm: entry.perm, types: entry.chars.types })),
        ),
      ),
    countAurasYouControlAttachedToCreatures: () =>
      counted(SCAN_AURAS_ON_CREATURES, '', TYPES | SUBTYPES, () => {
        let count = 0;
        for (const entry of work.values()) {
          if (entry.perm.controllerId !== source.controllerId) continue;
          if (!entry.chars.subtypes.includes('Aura')) continue;
          if (entry.perm.attachedTo === null) continue;
          const attached = [...work.values()].find(
            (candidate) => candidate.perm.id === entry.perm.attachedTo,
          );
          if (attached?.chars.types.includes('Creature') === true) count += 1;
        }
        return count;
      }),
    countAurasAttachedToSource: (value) =>
      counted(
        SCAN_AURAS_ON_SOURCE,
        `${value.subtype ?? 'Aura'}|${value.host ?? ''}`,
        SUBTYPES,
        () => {
          const self = work.get(source.cardId)?.perm;
          const hostId = value.host === 'attachedTo' ? self?.attachedTo : self?.id;
          if (hostId === undefined || hostId === null) return 0;
          let count = 0;
          for (const entry of work.values()) {
            if (
              entry.perm.attachedTo === hostId &&
              isCountedAttachment(value, entry.chars.subtypes)
            )
              count += 1;
          }
          return count;
        },
      ),
  };
}
function applyOpTo(
  ctx: GameContext,
  chars: Characteristics,
  op: ContinuousOp,
  scope: LayerValueScope | undefined,
): void {
  switch (op.layer) {
    case 4:
      if (op.setTypes !== undefined) chars.types = [...op.setTypes];
      if (op.setSubtypes !== undefined) chars.subtypes = [...op.setSubtypes];
      if (op.setName !== undefined) chars.name = op.setName;
      if (op.setSupertypes !== undefined) chars.supertypes = [...op.setSupertypes];
      if (op.setCreatureSubtypes !== undefined)
        chars.subtypes = [
          ...chars.subtypes.filter((subtype) => !CREATURE_TYPES.includes(subtype)),
          ...op.setCreatureSubtypes,
        ];
      if (op.removeCreatureType === true) {
        chars.types = chars.types.filter((type) => type !== 'Creature');
        if (!chars.types.includes('Kindred') && !chars.types.includes('Tribal'))
          chars.subtypes = chars.subtypes.filter((subtype) => !CREATURE_TYPES.includes(subtype));
      }
      if (op.removeSupertypes !== undefined)
        chars.supertypes = chars.supertypes.filter((t) => !op.removeSupertypes?.includes(t));
      for (const t of op.addSupertypes ?? [])
        if (!chars.supertypes.includes(t)) chars.supertypes.push(t);
      for (const t of op.addTypes ?? []) if (!chars.types.includes(t)) chars.types.push(t);
      for (const s of op.addSubtypes ?? []) if (!chars.subtypes.includes(s)) chars.subtypes.push(s);
      // Changeling (CR 702.73): every creature type, always — a characteristic-defining ability
      // that lives in layer 4 with the other type changes.
      if (op.addAllCreatureTypes === true) {
        for (const t of CREATURE_TYPES) if (!chars.subtypes.includes(t)) chars.subtypes.push(t);
      }
      // CR 305.7: *setting* a land's subtype replaces its land types, and only those: Dryad Arbor
      // stays a Dryad.
      if (op.setLandSubtype !== undefined)
        chars.subtypes = [
          ...chars.subtypes.filter((subtype) => !LAND_TYPES.includes(subtype.replace("'", '’'))),
          op.setLandSubtype,
        ];
      if (op.loseAbilities === true) chars.loseAbilities = true;
      break;
    case 5:
      chars.colors =
        op.add === true ? [...new Set([...chars.colors, ...op.setColors])] : [...op.setColors];
      break;
    case 6:
      if ('loseAllAbilities' in op) {
        // Strip everything the permanent generates from its own rules text. Anything granted
        // by a later-applied layer-6 effect survives, which is the whole point of the order.
        chars.keywords = [];
        chars.triggers = [];
        chars.manaAbilities = [];
        if (chars.activatedAbilities) chars.activatedAbilities = [];
        chars.ward = null;
        delete chars.toxic;
        delete chars.additionalRoomTriggers;
        delete chars.grantedRuleStatics;
        delete chars.grantedStaticEffects;
        chars.protectionFrom = [];
        delete chars.hexproofFrom;
        delete chars.protectionSparingAuras;
        // Its own printed evasion goes; a restriction something else imposes stays (Aqueous Form).
        chars.cantBeBlocked = chars.imposedCantBeBlocked === true;
        chars.loseAbilities = true;
      } else if ('addManaAbility' in op) {
        chars.manaAbilities.push(op.addManaAbility);
      } else if ('addActivatedAbility' in op) {
        if (!chars.activatedAbilities) chars.activatedAbilities = [];
        chars.activatedAbilities.push(op.addActivatedAbility);
      } else if ('addWard' in op) {
        chars.ward = op.addWard;
      } else if ('addHexproofFrom' in op) {
        chars.hexproofFrom = [...new Set([...(chars.hexproofFrom ?? []), ...op.addHexproofFrom])];
      } else if ('addProtection' in op) {
        for (const c of op.addProtection) {
          const had = chars.protectionFrom.includes(c);
          if (!had) chars.protectionFrom.push(c);
          // Any other effect giving the same protection removes Auras as usual.
          if (op.sparesAuras !== true)
            chars.protectionSparingAuras = (chars.protectionSparingAuras ?? []).filter(
              (quality) => quality !== c,
            );
          else if (!had)
            chars.protectionSparingAuras = [...(chars.protectionSparingAuras ?? []), c];
        }
      } else if ('addTrigger' in op) {
        chars.triggers.push(op.addTrigger);
      } else if ('denyKeywords' in op) {
        chars.keywords = chars.keywords.filter((keyword) => !op.denyKeywords.includes(keyword));
        if (op.denyKeywords.includes('hexproof')) delete chars.hexproofFrom;
      } else if ('removeKeywords' in op) {
        chars.keywords = chars.keywords.filter((keyword) => !op.removeKeywords.includes(keyword));
        if (op.removeKeywords.includes('hexproof')) delete chars.hexproofFrom;
      } else if ('addKeyword' in op) {
        // Each instance of flanking triggers separately (CR 702.25b).
        if (op.addKeyword === 'flanking') chars.triggers.push(FLANKING_TRIGGER);
        if (!chars.keywords.includes(op.addKeyword)) {
          chars.keywords.push(op.addKeyword);
          if (op.addKeyword === 'decayed') chars.triggers.push(DECAYED_TRIGGER);
        }
      } else if ('addToxic' in op) {
        // Instances of toxic add up (CR 702.164b).
        chars.toxic = (chars.toxic ?? 0) + op.addToxic;
      } else if ('addRoomAbilityTrigger' in op) {
        chars.additionalRoomTriggers = (chars.additionalRoomTriggers ?? 0) + 1;
      } else if ('addRuleStatic' in op) {
        chars.grantedRuleStatics = [...(chars.grantedRuleStatics ?? []), op.addRuleStatic];
      } else if ('addStaticEffect' in op) {
        chars.grantedStaticEffects = [...(chars.grantedStaticEffects ?? []), op.addStaticEffect];
      } else if ('setCantBeBlocked' in op) {
        chars.cantBeBlocked = true;
        chars.imposedCantBeBlocked = true;
      } else if ('setMustAttackEachCombat' in op) {
        chars.mustAttackEachCombat = true;
      } else if ('addGoad' in op) {
        const controllerId = scope?.controllerId;
        if (controllerId !== undefined) {
          chars.staticGoadedBy = [...(chars.staticGoadedBy ?? []), controllerId];
        }
      }
      break;
    case 7:
      if ('setToughness' in op) {
        chars.toughness = op.setToughness;
        break;
      }
      if ('setPower' in op) {
        chars.power =
          typeof op.setPower === 'number' ? op.setPower : evaluateValue(ctx, op.setPower, scope);
        break;
      }
      if (op.sublayer === 'e') {
        [chars.power, chars.toughness] = [chars.toughness, chars.power];
        break;
      }
      if (op.sublayer === 'd') {
        const pDelta =
          typeof op.power === 'number' ? op.power : evaluateValue(ctx, op.power, scope);
        const tDelta =
          typeof op.toughness === 'number' ? op.toughness : evaluateValue(ctx, op.toughness, scope);
        chars.power += pDelta;
        chars.toughness += tDelta;
      } else {
        // 7a (characteristic-defining) and 7b (set) both replace the running value.
        chars.power = evaluateValue(ctx, op.power, scope);
        chars.toughness = evaluateValue(ctx, op.toughness, scope);
      }
      break;
  }
}

/** Does this value read the one object the effect is being applied to? */
export function readsAffectedObject(value: number | Value): boolean {
  if (typeof value === 'number') return false;
  switch (value.kind) {
    case 'plus':
    case 'minus':
    case 'negate':
    case 'times':
    case 'half':
      return readsAffectedObject(value.of);
    case 'timesAttackedThisTurn':
    case 'othersSharingCreatureType':
    case 'colorsOfAffected':
    case 'manaValueOfAffected':
      return true;
    default:
      return false;
  }
}

/** Creatures other than `affected` that share at least one creature type with it (CR 205.3m). */
function othersSharingCreatureType(
  work: WorkMap,
  affected: Working,
  controllerId: PlayerId | undefined | null,
): number {
  const own = new Set(
    affected.chars.subtypes.filter((subtype) => CREATURE_TYPES.includes(subtype)),
  );
  if (own.size === 0) return 0;
  let count = 0;
  for (const other of work.values())
    if (
      other !== affected &&
      other.chars.types.includes('Creature') &&
      (controllerId === null || other.perm.controllerId === controllerId) &&
      other.chars.subtypes.some((subtype) => own.has(subtype))
    )
      count += 1;
  return count;
}

/**
 * Apply `effect` to every entry of `work` it affects. `candidates`, when given, must describe
 * `work` as it is on entry: each entry is matched before the op changes it, and the op changes
 * only that entry, so the cache stays exact for every match this call makes (and, by the same
 * argument, for a fresh clone of that `work`). The caller discards it afterwards.
 */
function applyOne(
  ctx: GameContext,
  work: WorkMap,
  effect: LayerEffect,
  candidates?: CandidateCache,
): void {
  if (!effectExists(ctx, work, effect)) return;
  const scope = scopeOf(ctx, work, effect, true);
  // "For each time it has attacked this turn", "for each other creature that shares a creature
  // type with it" and "for each of its colors" read the affected object, not the source.
  const op = effect.op;
  const perObject =
    op.layer === 7 &&
    !('setToughness' in op) &&
    !('setPower' in op) &&
    op.sublayer !== 'e' &&
    (readsAffectedObject(op.power) || readsAffectedObject(op.toughness));
  const passCandidates = PASS_CANDIDATES.get(work);
  if ('addActivatedAbilitiesOf' in op) {
    // Read once, before any affected permanent changes.
    const given = abilitiesOf(ctx, work, effect, op.addActivatedAbilitiesOf);
    for (const entry of work.values()) {
      if (!affects(ctx, effect, entry, candidates ?? passCandidates)) continue;
      entry.chars.activatedAbilities = [
        ...(entry.chars.activatedAbilities ?? []),
        ...given.activated,
      ];
      entry.chars.manaAbilities.push(...given.mana);
    }
    return;
  }
  if ('addKeywordsOfGraveyards' in op) {
    const given = graveyardKeywords(ctx, effect, op.addKeywordsOfGraveyards);
    for (const entry of work.values()) {
      if (!affects(ctx, effect, entry, candidates ?? passCandidates)) continue;
      for (const each of given) applyOpTo(ctx, entry.chars, each, scope);
      passCandidates?.delete(entry.perm.cardId);
    }
    return;
  }
  for (const entry of work.values()) {
    if (!affects(ctx, effect, entry, candidates ?? passCandidates)) continue;
    applyOpTo(
      ctx,
      entry.chars,
      effect.op,
      perObject
        ? {
            // A resolved effect has no selector scope of its own (Zur, Eternal Schemer).
            ...(scope ?? { controllerId: entry.perm.controllerId }),
            affectedTimesAttacked: entry.perm.timesAttackedThisTurn ?? 0,
            affectedColors: entry.chars.colors.length,
            affectedManaValue: printedManaValue(ctx, entry.perm) ?? 0,
            affectedSharesCreatureType: (who) =>
              othersSharingCreatureType(work, entry, who === 'you' ? scope?.controllerId : null),
          }
        : scope,
    );
    if (op.layer === 6 && 'loseAllAbilities' in op)
      entry.allAbilitiesLostAt = Math.max(entry.allAbilitiesLostAt ?? 0, effect.timestamp);
    // The op changed this entry, so a candidate built from it before, or while the op counted
    // the board, no longer describes it.
    passCandidates?.delete(entry.perm.cardId);
  }
}

/**
 * A canonical summary of everything CR 613.8a asks about an effect: whether it exists, which
 * objects it applies to, and what it would do to them. Two fingerprints differing means the
 * effect's behavior changed.
 */
function fingerprint(
  ctx: GameContext,
  work: WorkMap,
  effect: LayerEffect,
  candidates: CandidateCache,
): string {
  if (!effectExists(ctx, work, effect)) return '<nonexistent>';
  const targets: string[] = [];
  for (const entry of work.values()) {
    if (affects(ctx, effect, entry, candidates)) targets.push(entry.perm.cardId);
  }
  const op = effect.op;
  // Resolve any `Value`s, so an effect whose *magnitude* changes counts as changed too.
  const action =
    op.layer === 7 &&
    op.sublayer !== 'd' &&
    op.sublayer !== 'e' &&
    !('setToughness' in op) &&
    !('setPower' in op)
      ? `7${op.sublayer}:${evaluateValue(ctx, op.power, scopeOf(ctx, work, effect))}/${evaluateValue(ctx, op.toughness, scopeOf(ctx, work, effect))}`
      : 'addActivatedAbilitiesOf' in op
        ? JSON.stringify(abilitiesOf(ctx, work, effect, op.addActivatedAbilitiesOf))
        : 'addKeywordsOfGraveyards' in op
          ? JSON.stringify(graveyardKeywords(ctx, effect, op.addKeywordsOfGraveyards))
          : JSON.stringify(op);
  return `${targets.sort().join(',')}|${action}`;
}

function cloneWork(work: WorkMap): WorkMap {
  const out: WorkMap = new Map();
  for (const [cardId, entry] of work) {
    out.set(cardId, {
      ...entry,
      chars: {
        ...(entry.chars.name === undefined ? {} : { name: entry.chars.name }),
        supertypes: [...entry.chars.supertypes],
        types: [...entry.chars.types],
        subtypes: [...entry.chars.subtypes],
        colors: [...entry.chars.colors],
        keywords: [...entry.chars.keywords],
        ward: entry.chars.ward,
        ...(entry.chars.toxic !== undefined ? { toxic: entry.chars.toxic } : {}),
        ...(entry.chars.additionalRoomTriggers !== undefined
          ? { additionalRoomTriggers: entry.chars.additionalRoomTriggers }
          : {}),
        ...(entry.chars.grantedRuleStatics === undefined
          ? {}
          : { grantedRuleStatics: [...entry.chars.grantedRuleStatics] }),
        ...(entry.chars.grantedStaticEffects === undefined
          ? {}
          : { grantedStaticEffects: [...entry.chars.grantedStaticEffects] }),
        protectionFrom: [...entry.chars.protectionFrom],
        ...(entry.chars.hexproofFrom === undefined
          ? {}
          : { hexproofFrom: [...entry.chars.hexproofFrom] }),
        ...(entry.chars.protectionSparingAuras === undefined
          ? {}
          : { protectionSparingAuras: [...entry.chars.protectionSparingAuras] }),
        cantBeBlocked: entry.chars.cantBeBlocked,
        ...(entry.chars.imposedCantBeBlocked === undefined
          ? {}
          : { imposedCantBeBlocked: entry.chars.imposedCantBeBlocked }),
        ...(entry.chars.staticGoadedBy === undefined
          ? {}
          : { staticGoadedBy: [...entry.chars.staticGoadedBy] }),
        ...(entry.chars.mustAttackEachCombat === undefined
          ? {}
          : { mustAttackEachCombat: entry.chars.mustAttackEachCombat }),
        ...(entry.chars.activatedAbilities === undefined
          ? {}
          : { activatedAbilities: [...entry.chars.activatedAbilities] }),
        triggers: [...entry.chars.triggers],
        manaAbilities: [...entry.chars.manaAbilities],
        power: entry.chars.power,
        toughness: entry.chars.toughness,
        loseAbilities: entry.chars.loseAbilities,
      },
    });
  }
  return out;
}

/** Set `MTG_VERIFY_LAYER_DEPENDENCY=1` to also run the full probe and assert the prefilter never skips a real dependency. */
const VERIFY_DEPENDENCY =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    'MTG_VERIFY_LAYER_DEPENDENCY'
  ] === '1';

/**
 * CR 613.8a: would applying `other` first change what `effect` does? One instance answers for
 * one state of `work`: each effect's fingerprint there, and each trial state with one other
 * effect applied, are computed once and shared by every pair that needs them. Both are pure
 * functions of `work`, so this answers exactly as probing each pair afresh did, with k
 * fingerprints and k trial applications per round instead of k² of each.
 */
function dependencyProbe(
  ctx: GameContext,
  work: WorkMap,
  counted = true,
): {
  dependsOn: (effect: LayerEffect, other: LayerEffect) => boolean;
  /** Candidates of `work` as it is now; valid until `work` next changes. */
  candidates: CandidateCache;
} {
  const before = new Map<LayerEffect, string>();
  const trials = new Map<LayerEffect, { work: WorkMap; candidates: CandidateCache }>();
  // `work` and each trial stay unchanged while the probe reads them, so each keeps one cache.
  const candidates: CandidateCache = new Map();
  const dependsOn = (effect: LayerEffect, other: LayerEffect): boolean => {
    let fingerprintBefore = before.get(effect);
    if (fingerprintBefore === undefined) {
      fingerprintBefore = fingerprint(ctx, work, effect, candidates);
      before.set(effect, fingerprintBefore);
    }
    let trial = trials.get(other);
    if (trial === undefined) {
      if (counted) countWork('layerDependencyProbes');
      // The clone matches `work` until `other` changes it, entry by entry after its match, so
      // its matches can read `work`'s candidates. Every one is built from `work` first: a
      // candidate shares its entry's arrays, which the op changes in place, so one built from
      // the clone must never enter this cache.
      for (const entry of work.values())
        if (!candidates.has(entry.perm.cardId))
          candidates.set(entry.perm.cardId, candidateOf(ctx, entry.perm, entry.chars));
      const trialWork = cloneWork(work);
      applyOne(ctx, trialWork, other, candidates);
      trial = { work: trialWork, candidates: new Map() };
      trials.set(other, trial);
    }
    return fingerprint(ctx, trial.work, effect, trial.candidates) !== fingerprintBefore;
  };
  return { dependsOn, candidates };
}

/**
 * Apply one layer/sublayer's effects in CR 613.8 dependency order, then 613.7 timestamp.
 *
 * `dependencyPossible` mirrors Forge's `CONTINUOUS_LAYERS_WITH_DEPENDENCY`: some layers are
 * excluded because no effect in them can change another's existence, affected set, or
 * magnitude. Sublayer 7d (pump) is ours, and it stays excluded now that anthems put many
 * effects in it: 7d ops only change power and toughness, `Selector` cannot read power or
 * toughness (see `cards/selector.ts`), and existence turns on `loseAbilities`, which only
 * layers 4 and 6 set. So no 7d effect can change what another 7d effect does.
 *
 * The justification is that reasoning, not speed: measured on a 40-creature board with eight
 * anthems, turning the probing back on costs less than the run-to-run noise. What the
 * exclusion buys is that the quadratic probe count cannot start mattering as boards grow,
 * in the one sublayer most likely to accumulate effects.
 */
function applyGroup(
  ctx: GameContext,
  work: WorkMap,
  group: LayerEffect[],
  dependencyPossible = true,
): void {
  // One effect cannot depend on anything; skip the analysis entirely (the common case).
  if (group.length === 0) return;
  if (group.length === 1 || !dependencyPossible) {
    for (const effect of [...group].sort((a, b) => a.timestamp - b.timestamp)) {
      applyOne(ctx, work, effect);
    }
    return;
  }

  const remaining = [...group].sort((a, b) => a.timestamp - b.timestamp);
  // CR 613.8a prefilter: `other` can change `effect` only if what `other` writes is something
  // `effect` reads (see layer-dependency.ts). With no such pair the order is plain timestamp.
  const reads = new Map<LayerEffect, number>();
  const writes = new Map<LayerEffect, number>();
  for (const effect of remaining) {
    reads.set(effect, readsOf(effect));
    writes.set(effect, writesOf(effect.op));
  }
  const mayDepend = (effect: LayerEffect, other: LayerEffect): boolean =>
    ((reads.get(effect) as number) & (writes.get(other) as number)) !== 0;
  const verify = VERIFY_DEPENDENCY;
  if (!verify && !remaining.some((e) => remaining.some((o) => o !== e && mayDepend(e, o)))) {
    for (const effect of remaining) applyOne(ctx, work, effect);
    return;
  }
  while (remaining.length > 0) {
    // 613.8b: the earliest-timestamped effect that depends on nothing still unapplied.
    const probe = dependencyProbe(ctx, work);
    const check = verify ? dependencyProbe(ctx, work, false) : probe;
    const { candidates } = probe;
    const dependsOn = (effect: LayerEffect, other: LayerEffect): boolean => {
      const may = mayDepend(effect, other);
      if (verify && !may && uncounted(() => check.dependsOn(effect, other))) {
        throw new Error(
          `engine bug: layer dependency prefilter said independent, probe says dependent.\neffect: ${JSON.stringify(effect.op)}\nother:  ${JSON.stringify(other.op)}`,
        );
      }
      return may && probe.dependsOn(effect, other);
    };
    const next = remaining.findIndex((effect, i) =>
      remaining.every((other, j) => j === i || !dependsOn(effect, other)),
    );
    if (next === -1) {
      // 613.8c: a dependency loop — ignore dependency, use timestamp order.
      for (const effect of remaining) applyOne(ctx, work, effect);
      return;
    }
    // The probe's candidates still describe `work`, which nothing has changed since.
    applyOne(ctx, work, remaining.splice(next, 1)[0] as LayerEffect, candidates);
  }
}

/**
 * After layer 4: rules-text abilities lost to a subtype change disappear, and a land's mana
 * abilities follow its *current* basic land types (CR 305.6/305.7).
 */
function hasBasicLandType(subtypes: readonly string[]): boolean {
  for (const subtype of subtypes) if (BASIC_LAND_MANA[subtype] !== undefined) return true;
  return false;
}

function finishLayer4(ctx: GameContext, work: WorkMap): void {
  for (const entry of work.values()) {
    const chars = entry.chars;
    const def = ctx.defs.get(entry.perm.oracleId);
    if (def === undefined) continue;

    if (chars.loseAbilities) {
      chars.keywords = [];
      chars.triggers = [];
      chars.ward = null;
      delete chars.toxic;
      delete chars.additionalRoomTriggers;
      chars.protectionFrom = [];
      delete chars.hexproofFrom;
      delete chars.protectionSparingAuras;
    }

    // Most permanents have no basic land type, printed or current: nothing changed.
    if (
      !chars.loseAbilities &&
      !hasBasicLandType(def.subtypes) &&
      !hasBasicLandType(chars.subtypes)
    )
      continue;
    const printedBasics = def.subtypes.filter((s) => BASIC_LAND_MANA[s] !== undefined);
    const currentBasics = chars.subtypes.filter((s) => BASIC_LAND_MANA[s] !== undefined);
    // The same types in the same order (a basic land untouched) is unchanged without sorting.
    const subtypesChanged =
      !(
        currentBasics.length === printedBasics.length &&
        currentBasics.every((subtype, i) => subtype === printedBasics[i])
      ) && [...currentBasics].sort().join(',') !== [...printedBasics].sort().join(',');
    if (!chars.loseAbilities && !subtypesChanged) continue;

    const intrinsic = (types: string[]): ManaAbilitySpec[] =>
      types.map((s) => ({ units: [BASIC_LAND_MANA[s] as ManaUnit] }));
    chars.manaAbilities = chars.loseAbilities
      ? // Rules text gone: only the intrinsic ability of each current basic land type.
        intrinsic(currentBasics)
      : // Types added "in addition": printed mana abilities plus the new intrinsic ones.
        [
          ...def.manaAbilities,
          ...intrinsic(currentBasics.filter((s) => !printedBasics.includes(s))),
        ];
  }
}

/**
 * Layer 7c: +1/+1 and -1/-1 counters, and any other +X/+Y counter (CR 122.1a): the -0/-1 counters
 * of Shield Sphere, the +0/+1 and +1/+0 counters of Dwarven Armorer.
 */
function applyCounters(work: WorkMap): void {
  for (const entry of work.values()) {
    for (const name in entry.perm.counters) {
      const change = STAT_COUNTER_RE.exec(name);
      if (change === null) continue;
      const count = entry.perm.counters[name] ?? 0;
      entry.chars.power += Number(change[1]) * count;
      entry.chars.toughness += Number(change[2]) * count;
    }
    // "Each hone counter on an Equipment grants +1/+0 to equipped creature" (Sting, Bilbo's Sword).
    const honed = entry.perm.counters['hone'] ?? 0;
    if (honed > 0 && entry.perm.attachedTo !== null && entry.chars.subtypes.includes('Equipment'))
      for (const host of work.values())
        if (host.perm.id === entry.perm.attachedTo) host.chars.power += honed;
  }
}
const STAT_COUNTER_RE = /^([+-]\d+)\/([+-]\d+)$/;

/** Did any effect in play read state beyond the permanent itself (for the cache key)? */
function readsGameState(effects: LayerEffect[]): boolean {
  return effects.some(
    (e) =>
      // Abilities taken from graveyard, exiled or library cards.
      ('addActivatedAbilitiesOf' in e.op && e.op.addActivatedAbilitiesOf.from !== 'battlefield') ||
      'addKeywordsOfGraveyards' in e.op ||
      (e.op.layer === 7 &&
        e.op.sublayer !== 'd' &&
        e.op.sublayer !== 'e' &&
        !('setToughness' in e.op) &&
        !('setPower' in e.op) &&
        (isDynamicValue(e.op.power) || isDynamicValue(e.op.toughness))),
  );
}

interface LayerPassResult {
  map: Map<string, Characteristics>;
  /** Whether the pass read graveyards or any other game state (`gameStateRead`). */
  usedGameState: boolean;
  /** Whether the pass read any permanent's tapped status (`tappedState`). */
  usedTapped: boolean;
}

/** Run the full layer pass over `perms` as the candidate set. */
/** Nonzero while a layer pass runs, so code it calls can avoid asking for characteristics. */
let layerPassDepth = 0;
export function inLayerPass(): boolean {
  return layerPassDepth > 0;
}

function runLayers(ctx: GameContext, perms: EnginePermanent[]): LayerPassResult {
  layerPassDepth++;
  // Every tapped read the pass can reach goes through `tappedState`, so an unchanged count means
  // the answer cannot depend on what is tapped. A nested pass's reads count too, which only
  // makes the outer pass keep tapped in its key.
  const tapReadsBefore = tapReadCount();
  const gameStateReadsBefore = gameStateReadCount();
  try {
    const result = withAttachmentIndex(ctx, () => runLayerPass(ctx, perms));
    return {
      ...result,
      usedGameState: result.usedGameState || gameStateReadCount() !== gameStateReadsBefore,
      usedTapped: tapReadCount() !== tapReadsBefore,
    };
  } finally {
    layerPassDepth--;
  }
}

/** The layer 7d effects of static abilities that layer 6 gave a permanent (Inspiring Leader). */
function grantedStatics(ctx: GameContext, work: WorkMap): LayerEffect[] {
  const out: LayerEffect[] = [];
  for (const { perm, chars } of work.values())
    for (const { affects: selector, op } of chars.grantedStaticEffects ?? [])
      out.push({
        applies: {
          kind: 'selector',
          selector,
          source: {
            cardId: perm.cardId,
            controllerId: perm.controllerId,
            // "Equipped creature gets +3/+3" (Everflame, Heroes' Legacy).
            attachedToCardId: attachedCardId(ctx, perm),
          },
        },
        op,
        timestamp: perm.timestamp,
        granted: true,
      });
  return out;
}

function runLayerPass(
  ctx: GameContext,
  perms: EnginePermanent[],
): Omit<LayerPassResult, 'usedTapped'> {
  const work: WorkMap = new Map();
  for (const perm of perms) {
    const printed = ctx.defs.get(perm.oracleId);
    if (printed === undefined) throw new Error(`engine bug: no def for ${perm.name}`);
    const def = selectedPermanentDefinition(printed, perm.face, perm.unlockedDoors);
    const landFace =
      perm.face === 'back'
        ? def.alternativeCasts?.find((alt) => alt.kind === 'mdfc')?.landFace
        : undefined;
    const transformFace = perm.transformed ? def.backFace : undefined;
    const activeFace = transformFace ?? landFace;
    let types = [...(activeFace?.types ?? def.types)];
    let subtypes = [...(activeFace?.subtypes ?? def.subtypes)];
    let supertypes = [...(activeFace?.supertypes ?? def.supertypes)];
    let colors = [...(activeFace?.colors ?? def.colors)];
    let power = transformFace?.power ?? perm.power ?? 0;
    let toughness = transformFace?.toughness ?? perm.toughness ?? 0;
    let keywords = landFace === undefined ? [...(transformFace?.keywords ?? def.keywords)] : [];
    let triggers = landFace === undefined ? [...(transformFace?.triggers ?? def.triggers)] : [];
    let manaAbilities = [...(activeFace?.manaAbilities ?? def.manaAbilities)];
    if (perm.faceDown === true) {
      supertypes = [];
      types = ['Creature'];
      subtypes = [];
      colors = [];
      power = 2;
      toughness = 2;
      keywords = [];
      triggers = [];
      manaAbilities = [];
    } else {
      if (perm.copyAddTypes !== undefined)
        for (const type of perm.copyAddTypes) if (!types.includes(type)) types.push(type);
      if (perm.copyAddSubtypes !== undefined)
        for (const sub of perm.copyAddSubtypes) if (!subtypes.includes(sub)) subtypes.push(sub);
      if (perm.copyAddKeywords !== undefined)
        for (const kw of perm.copyAddKeywords) if (!keywords.includes(kw)) keywords.push(kw);
      if (perm.copyRemoveSupertypes !== undefined && perm.copyRemoveSupertypes.length > 0) {
        const removed = perm.copyRemoveSupertypes;
        supertypes = supertypes.filter((st) => !removed.includes(st));
      }
      if (perm.copyAddSupertypes !== undefined)
        for (const st of perm.copyAddSupertypes) if (!supertypes.includes(st)) supertypes.push(st);
      if (perm.copyAddTriggers !== undefined) triggers = [...triggers, ...perm.copyAddTriggers];
    }
    // The Ring emblem: "Your Ring-bearer is legendary" (CR 701.54c), face down or not.
    if (isRingBearer(perm) && !supertypes.includes('Legendary')) supertypes.push('Legendary');
    work.set(perm.cardId, {
      perm,
      chars: {
        supertypes,
        types,
        subtypes,
        // Layer 5 is not implemented — printed color, read from here so it has one home.
        colors,
        keywords,
        ward:
          !perm.faceDown && landFace === undefined
            ? transformFace !== undefined
              ? (transformFace.ward ?? null)
              : (def.ward ?? null)
            : perm.faceDown === true && perm.faceDownWard === true
              ? FACE_DOWN_WARD
              : null,
        ...(!perm.faceDown && landFace === undefined && transformFace === undefined && def.toxic
          ? { toxic: def.toxic }
          : {}),
        protectionFrom:
          !perm.faceDown && landFace === undefined
            ? [
                ...(transformFace !== undefined
                  ? (transformFace.protectionFrom ?? [])
                  : (def.protectionFrom ?? [])),
              ]
            : [],
        cantBeBlocked:
          !perm.faceDown &&
          landFace === undefined &&
          (transformFace !== undefined
            ? transformFace.cantBeBlocked === true
            : def.cantBeBlocked === true),
        activatedAbilities:
          !perm.faceDown && landFace === undefined
            ? [...(transformFace?.activatedAbilities ?? def.activatedAbilities)]
            : [],
        triggers,
        manaAbilities,
        // Base P/T comes from the permanent (a copy effect would set it there — layer 1).
        power,
        toughness,
        loseAbilities: false,
      },
    });
  }

  const effects = gatherEffects(ctx);
  // Trazyn-style abilities are sourced from graveyard contents even though their layer op
  // itself is static. Keep those card identities in the layer-cache digest so an artifact
  // entering or leaving the graveyard immediately changes the computed ability list.
  const usedGameState =
    readsGameState(effects) ||
    gameHasGraveyardStatics(ctx) ||
    ctx.state.battlefield.some(
      (perm) => ctx.defs.get(perm.oracleId)?.artifactGraveyardAbilities === true,
    );
  const group = (key: string): LayerEffect[] => effects.filter((e) => groupOf(e.op) === key);

  const passCandidates: CandidateCache = new Map();
  PASS_CANDIDATES.set(work, passCandidates);
  applyGroup(ctx, work, group('4'));
  finishLayer4(ctx, work);
  passCandidates.clear();
  applyGroup(ctx, work, group('5'));
  applyGroup(ctx, work, group('6'));
  // "Can't have" (Arcane Lighthouse) holds against every grant, whatever its timestamp.
  for (const effect of group('6')) {
    if ('denyKeywords' in effect.op) applyOne(ctx, work, effect);
  }
  applyGroup(ctx, work, group('7a'));
  applyGroup(ctx, work, group('7b'));
  for (const entry of work.values()) {
    entry.chars.basePower = entry.chars.power;
    entry.chars.baseToughness = entry.chars.toughness;
  }
  applyCounters(work); // 7c
  passCandidates.clear();
  applyGroup(ctx, work, [...group('7d'), ...grantedStatics(ctx, work)], false);
  applyGroup(ctx, work, group('7e'), false);

  const out = new Map<string, Characteristics>();
  for (const [cardId, entry] of work) out.set(cardId, entry.chars);
  return { map: out, usedGameState };
}

/** Set `MTG_VERIFY_LAYER_CACHE=1` to recompute on every cache hit and assert they agree. */
const VERIFY_CACHE =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    'MTG_VERIFY_LAYER_CACHE'
  ] === '1';

/**
 * Serialize characteristics for the verification oracle with SET-LIKE fields order-normalized.
 *
 * `subtypes`, `keywords` and friends are sets that layer passes append to; two passes over the
 * same state can legitimately produce the same set in a different order (a land granted Forest
 * and Island by two effects is one example). Comparing raw `JSON.stringify` output reported
 * those as stale-cache bugs, which made the oracle too noisy to run as a gate.
 *
 * Only arrays of primitives are sorted. Arrays of objects — `manaAbilities`, `triggers`,
 * `activatedAbilities` — keep their order, because a genuine reordering there WOULD change
 * which ability an index refers to and is worth failing on.
 */
function canonicalJson(map: ReadonlyMap<string, Characteristics>): string {
  return JSON.stringify([...map.entries()], (_key, value: unknown) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string')
      ? [...(value as string[])].sort()
      : value,
  );
}

/**
 * Compute current characteristics for every permanent on the battlefield in one layered pass,
 * memoized on a digest of the state the pass reads (ADR 0007). `extra` includes a permanent
 * that has left (or not yet joined) the battlefield, so it can still be measured; it is a
 * candidate for continuous effects but contributes none.
 */
export function computeAllCharacteristics(
  ctx: GameContext,
  extra?: EnginePermanent,
): Map<string, Characteristics> {
  const extraCardId = extra?.cardId ?? null;
  let cached = getCached(ctx);
  // On the first pass nothing is known, so include game state; thereafter follow what the
  // last pass actually read.
  const includeGameState = cached?.usedGameState ?? true;
  // Tapped status likewise (ADR 0007, amendment 2): a pass that read none is the answer for
  // every tapped/untapped mix of the same board, so a tap alone is no miss. That is what keeps
  // each state the mana planner searches from costing a full pass.
  const includeTapped = cached?.usedTapped ?? true;
  // With nothing cached the lookup is a miss whatever the digest, so it is computed once, after
  // the pass, with the flags the pass established.
  const digest =
    cached === undefined ? undefined : scopedDigestOf(ctx, extra, includeGameState, includeTapped);
  // A context that misses its own entry may match a recent pass of its game's pool, the live
  // context and its casting previews (`sharedPassFor`), checked against this state's digest.
  if (
    cached !== undefined &&
    digest !== undefined &&
    (cached.digest !== digest || cached.extraCardId !== extraCardId)
  ) {
    const shared = sharedPassFor(ctx, digest, includeGameState, includeTapped, extraCardId);
    if (shared !== undefined) {
      setCached(ctx, shared);
      cached = shared;
    }
  }

  if (cached !== undefined && cached.digest === digest && cached.extraCardId === extraCardId) {
    countWork('layerCacheHits');
    // A verified pass that read no tapped status is verified again once the board's tapped
    // status changes (`sampleCacheHit`). Strict games only: production never samples.
    if (
      cached.verified === true &&
      !cached.usedTapped &&
      ctx.strictInvariants === true &&
      tappedDigestForChecks(ctx, extra, includeGameState) !== cached.verifiedTappedDigest
    )
      delete cached.verified;
    if (!VERIFY_CACHE && !sampleCacheHit(ctx, cached)) return cached.map;
    const fresh = uncounted(() => runLayers(ctx, permsFor(ctx, extra)));
    const a = canonicalJson(cached.map);
    const b = canonicalJson(fresh.map);
    if (a !== b) {
      throw new Error(
        `engine bug: stale layer cache — digest collided or an input is missing from it.\ncached: ${a}\nfresh:  ${b}`,
      );
    }
    cached.verified = true;
    if (!cached.usedTapped)
      cached.verifiedTappedDigest = tappedDigestForChecks(ctx, extra, includeGameState);
    return cached.map;
  }

  countWork('layerPasses');
  const { map, usedGameState, usedTapped } = runLayers(ctx, permsFor(ctx, extra));
  const entry: LayerCacheEntry = {
    // Re-digest with the flags this pass actually established, so the next comparison matches.
    digest:
      digest !== undefined && usedGameState === includeGameState && usedTapped === includeTapped
        ? digest
        : scopedDigestAfterPass(ctx, extra, usedGameState, usedTapped),
    usedGameState,
    usedTapped,
    extraCardId,
    map,
  };
  setCached(ctx, entry);
  sharePass(ctx, entry);
  return map;
}

function permsFor(ctx: GameContext, extra: EnginePermanent | undefined): EnginePermanent[] {
  const perms = [...ctx.state.battlefield];
  if (extra !== undefined && !perms.some((p) => p.cardId === extra.cardId)) perms.push(extra);
  return perms;
}

/**
 * Battlefield permanents matching `selector`, judged on their CURRENT characteristics — an
 * animated Mutavault is a creature here, and a land under Blood Moon is a Mountain.
 *
 * This is the "each" half of `Selector` (ADR 0005): a resolving spell uses it once to fix its
 * affected set (CR 611.2c), where a static ability's set is re-derived every layer pass.
 */
export function selectPermanents(
  ctx: GameContext,
  selector: Selector,
  source: SelectorSource,
): EnginePermanent[] {
  const all = computeAllCharacteristics(ctx);
  return withAttachmentIndex(ctx, () =>
    ctx.state.battlefield.filter((perm) => {
      const chars = all.get(perm.cardId);
      return chars !== undefined && selectMatches(candidateOf(ctx, perm, chars), selector, source);
    }),
  );
}

/** Ward {2} of a face-down permanent cast with disguise or cloaked (CR 702.168a, 701.58a). */
const FACE_DOWN_WARD: WardCost = {
  kind: 'mana',
  cost: parseManaCost('{2}').cost as ParsedManaCost,
};

/**
 * Characteristics of the permanents on the battlefield now, from one layer pass: what
 * `computeCharacteristics` returns for each, without a digest per query. Valid only until the
 * state next changes, so a loop that changes the state must take a fresh one.
 */
export function battlefieldCharacteristics(
  ctx: GameContext,
): (perm: EnginePermanent) => Characteristics {
  const all = computeAllCharacteristics(ctx);
  return (perm) => {
    const chars = all.get(perm.cardId);
    if (chars === undefined) throw new Error(`engine bug: no characteristics for ${perm.name}`);
    return chars;
  };
}

/** Compute one permanent's current characteristics through the layer system. */
export function computeCharacteristics(ctx: GameContext, perm: EnginePermanent): Characteristics {
  // Only pass `extra` when the permanent is genuinely off the battlefield — otherwise every
  // query for a different permanent would be a distinct cache key and never hit.
  const onBattlefield = battlefieldHasCard(ctx, perm.cardId);
  const all = computeAllCharacteristics(ctx, onBattlefield ? undefined : perm);
  const chars = all.get(perm.cardId);
  if (chars === undefined) throw new Error(`engine bug: no characteristics for ${perm.name}`);
  return chars;
}
