import type { Color, ObjectId, OracleId, PlayerId } from '@mtg/shared';
import type { Ability, CopyAdditions, Effect, StackAbilitySnapshot } from '../cards/ability';
import type { CardDefinition } from '../cards/definition';
import { isPermanentCard } from '../cards/definition';
import type { TriggerScope } from '../cards/value';
import type { DamageKeyword, EngineStackObject, GameContext } from '../state/types';
import { getDefByOracleId, keptCastChoices, spellDefinitionOf } from '../state/queries';

/**
 * What an effect changes about the copy it makes: "except the copy isn't legendary" (The Sixth
 * Doctor), "except that the copy is red" (Fork). It is part of the copy's copiable values
 * (CR 707.9b), so a permanent spell's token is not legendary either.
 */
export function applyCopyException(
  copy: EngineStackObject,
  exception: {
    exceptNonLegendary?: true;
    setColors?: Color[];
    copyAlso?: CopyAdditions;
    fleeting?: 'endStep' | 'yourEndStep';
  },
): void {
  if (exception.fleeting !== undefined) copy.fleeting = exception.fleeting;
  const { spellDefinition: definition } = copy;
  if (definition === undefined) return;
  if (exception.exceptNonLegendary === true)
    copy.spellDefinition = {
      ...definition,
      supertypes: definition.supertypes.filter((supertype) => supertype !== 'Legendary'),
      typeLine: definition.typeLine.replace(/\bLegendary /, ''),
    };
  if (exception.copyAlso !== undefined) {
    const { addTypes = [], addSubtypes = [], power, toughness } = exception.copyAlso;
    const base = copy.spellDefinition ?? definition;
    const types = [...new Set([...base.types, ...addTypes])];
    const subtypes = [...new Set([...base.subtypes, ...addSubtypes])];
    copy.spellDefinition = {
      ...base,
      types,
      subtypes,
      typeLine: `${[...base.supertypes, ...types].join(' ')}${subtypes.length === 0 ? '' : ` — ${subtypes.join(' ')}`}`,
      ...(power === undefined ? {} : { power }),
      ...(toughness === undefined ? {} : { toughness }),
    };
  }
  if (exception.setColors !== undefined) {
    copy.spellDefinition = {
      ...(copy.spellDefinition ?? definition),
      colors: [...exception.setColors],
    };
    copy.sourceColors = [...exception.setColors];
  }
}

/** "Copy of Chain of Smog", also for a copy of a copy, which has the same copiable values (CR 707.3). */
const copyLabel = (label: string): string =>
  label.startsWith('Copy of ') ? label : `Copy of ${label}`;

/**
 * How the original was paid for, as its copy sees it. The copy uses the objects that paid the
 * original's costs, such as the creature sacrificed to it (CR 707.10), but no mana was spent on it.
 */
function copiedPaymentFacts(
  scope: TriggerScope | undefined,
): Pick<EngineStackObject, 'triggerScope'> {
  if (scope === undefined) return {};
  return {
    triggerScope: {
      ...scope,
      manaSpent: 0,
      treasureManaSpent: 0,
      snowManaSpent: 0,
      colorsOfManaSpent: 0,
      ...(scope.manaColorsSpent === undefined ? {} : { manaColorsSpent: [] }),
      blackManaSpent: 0,
      redManaSpent: 0,
      desertManaSpent: 0,
    },
  };
}

/** CR 707.10: a spell copy is a separate stack object, never a cast or a physical card. */
export function queueSpellCopy(
  ctx: GameContext,
  original: EngineStackObject,
  controllerId: PlayerId,
): EngineStackObject {
  if (original.kind !== 'spell' || original.castInProgress || original.ability?.kind !== 'spell')
    throw new Error('only a completed executable spell can be copied');
  const definition = spellDefinitionOf(ctx, original);
  const modalText =
    original.alternativeCastKind === 'mdfc'
      ? getDefByOracleId(ctx, original.sourceOracleId, original.description).alternativeCasts?.find(
          (alt) => alt.kind === 'mdfc' && alt.spellFace?.name === definition.name,
        )?.spellFaceText
      : undefined;
  const id = `o-${ctx.state.nextObjectNum++}`;
  const copy: EngineStackObject = {
    ...original,
    ...copiedPaymentFacts(original.triggerScope),
    id,
    sourceId: id,
    card: null,
    description: copyLabel(original.description),
    controllerId,
    sourceCardId: id,
    sourceOracleId: original.sourceOracleId,
    spellDefinition: definition,
    ...(isPermanentCard(definition)
      ? {
          permanentSpellCopy: {
            oracleText:
              original.permanentSpellCopy?.oracleText ??
              modalText?.oracleText ??
              original.card?.oracleText ??
              '',
            manaCost:
              original.permanentSpellCopy?.manaCost ??
              modalText?.manaCost ??
              original.card?.manaCost ??
              null,
          },
        }
      : {}),
    sourceColors: [...definition.colors],
    isCommanderCast: false,
    sourceDamageKeywords:
      original.sourceDamageKeywords === undefined
        ? definition.keywords.filter((keyword): keyword is DamageKeyword =>
            ['infect', 'wither', 'lifelink', 'deathtouch'].includes(keyword),
          )
        : [...original.sourceDamageKeywords],
    targets: [...original.targets],
    ...(original.countTargets === undefined
      ? {}
      : {
          countTargets: Object.fromEntries(
            Object.entries(original.countTargets).map(([slot, targets]) => [slot, [...targets]]),
          ),
        }),
    ...(original.divisionAmounts === undefined
      ? {}
      : { divisionAmounts: { ...original.divisionAmounts } }),
    ...(original.optionalCostCounts === undefined
      ? {}
      : { optionalCostCounts: { ...original.optionalCostCounts } }),
  };
  // Addendum asks whether the spell was CAST in a main phase; a copy was never cast.
  delete copy.castDuringOwnMainPhase;
  delete copy.controlledAsCast;
  // An effect made the original uncounterable (Vexing Shusher): that is no copiable value
  // (CR 707.2). A spell that says so itself carries it on its ability, which the copy keeps.
  delete copy.cantBeCountered;
  delete copy.grantHasteOnResolution;
  delete copy.fleeting;
  delete copy.hasteTimestamp;
  ctx.state.stack.push(copy);
  return copy;
}

/**
 * One of Replicate's copies (CR 702.56a): a copy of the cast spell with the targets its
 * controller kept or chose (CR 707.10c). A copy of a permanent spell becomes a token as it
 * resolves (CR 707.10f). If the spell has left the stack, its last known information is copied.
 */
export function queueReplicateCopy(
  ctx: GameContext,
  controllerId: PlayerId,
  spell: Extract<Effect, { op: 'replicateCopies' }>['spell'],
  original: EngineStackObject | undefined,
  def: CardDefinition,
  ability: Ability,
  targets: ObjectId[],
): EngineStackObject {
  const permanent = isPermanentCard(def);
  const copyId = `o-${ctx.state.nextObjectNum++}` as ObjectId;
  const copy: EngineStackObject = {
    id: copyId,
    sourceId: copyId,
    controllerId,
    kind: 'spell',
    description: copyLabel(spell.name),
    targets,
    card: null,
    ability,
    sourceOracleId: spell.oracleId,
    spellDefinition: def,
    sourceColors: [...def.colors],
    // A permanent copy's token takes this id as it resolves; a nonpermanent copy just needs
    // one that is not the original card's.
    sourceCardId: `tok-${ctx.state.nextObjectNum++}`,
    isCommanderCast: false,
    ...((original?.optionalCostCounts ?? spell.optionalCostCounts) === undefined
      ? {}
      : { optionalCostCounts: { ...(original?.optionalCostCounts ?? spell.optionalCostCounts) } }),
    ...((original?.wasKicked ?? spell.wasKicked) === undefined
      ? {}
      : { wasKicked: original?.wasKicked ?? spell.wasKicked }),
    ...((original?.kicked ?? spell.kicked) === undefined
      ? {}
      : { kicked: original?.kicked ?? spell.kicked }),
    ...((original?.announcedX ?? spell.announcedX) !== undefined
      ? { announcedX: original?.announcedX ?? spell.announcedX }
      : {}),
    ...keptCastChoices(original ?? spell),
    ...copiedPaymentFacts(original?.triggerScope ?? spell.triggerScope),
    // The gift promise is a choice made while casting, which a copy keeps (CR 707.10).
    ...((original?.giftRecipientId ?? spell.giftRecipientId) !== undefined
      ? { giftRecipientId: original?.giftRecipientId ?? spell.giftRecipientId }
      : {}),
    // A copy copies every decision made for the spell (CR 707.10), into its own records.
    ...((original?.countTargets ?? spell.countTargets) !== undefined
      ? {
          countTargets: Object.fromEntries(
            Object.entries(original?.countTargets ?? spell.countTargets!).map(([slot, ids]) => [
              slot,
              [...ids],
            ]),
          ),
        }
      : {}),
    ...((original?.divisionAmounts ?? spell.divisionAmounts) !== undefined
      ? { divisionAmounts: { ...(original?.divisionAmounts ?? spell.divisionAmounts) } }
      : {}),
    ...(permanent
      ? {
          permanentSpellCopy: {
            oracleText: original?.card?.oracleText ?? spell.oracleText,
            manaCost: original?.card?.manaCost ?? spell.manaCost,
          },
        }
      : {}),
  };
  ctx.state.stack.push(copy);
  return copy;
}

/**
 * A copy of an activated or triggered ability (CR 707.10): same source, same decisions, a new
 * controller. It is not activated or triggered, so it fires nothing that watches those events.
 * Made from last known information when the original has already left the stack.
 */
export function queueAbilityCopy(
  ctx: GameContext,
  original: StackAbilitySnapshot,
  controllerId: PlayerId,
): EngineStackObject {
  const id = `o-${ctx.state.nextObjectNum++}` as ObjectId;
  const copy: EngineStackObject = {
    id,
    sourceId: original.sourceId as ObjectId,
    controllerId,
    kind: original.kind,
    description: copyLabel(original.description),
    targets: [...original.targets] as ObjectId[],
    ...(original.countTargets === undefined
      ? {}
      : {
          countTargets: Object.fromEntries(
            Object.entries(original.countTargets).map(([slot, ids]) => [slot, [...ids]]),
          ) as Record<number, ObjectId[]>,
        }),
    ...(original.divisionAmounts === undefined
      ? {}
      : { divisionAmounts: { ...original.divisionAmounts } }),
    ...(original.announcedX === undefined ? {} : { announcedX: original.announcedX }),
    card: null,
    ability: original.ability,
    sourceOracleId: original.sourceOracleId as OracleId,
    sourceCardId: original.sourceCardId,
    ...(original.sourceColors === undefined ? {} : { sourceColors: [...original.sourceColors] }),
    ...(original.sourceFacts === undefined ? {} : { sourceFacts: original.sourceFacts }),
    ...(original.sourceDamageKeywords === undefined
      ? {}
      : { sourceDamageKeywords: [...original.sourceDamageKeywords] }),
    ...(original.triggerScope === undefined ? {} : { triggerScope: { ...original.triggerScope } }),
    ...(original.triggerObjectCardId === undefined
      ? {}
      : { triggerObjectCardId: original.triggerObjectCardId }),
    ...(original.ninjutsu === undefined
      ? {}
      : {
          ninjutsu: {
            cardObjectId: original.ninjutsu.cardObjectId as ObjectId,
            defenderId: original.ninjutsu.defenderId as PlayerId,
            planeswalkerId: original.ninjutsu.planeswalkerId as ObjectId | null,
          },
        }),
    isCommanderCast: false,
  };
  ctx.state.stack.push(copy);
  return copy;
}
