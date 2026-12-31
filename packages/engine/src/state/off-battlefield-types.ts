/**
 * Card types and subtypes of an object that is not on the battlefield — a spell, or a card in a
 * hand, library, graveyard, exile or the command zone. Nothing in the layer system reaches these
 * objects (CR 611.3c), so they are printed, except where a static ability says otherwise:
 * Biotransference's "the same is true for creature spells you control and creature cards you own
 * that aren't on the battlefield" (an `alsoTypesOffBattlefield` rule static), and changeling, which
 * works in every zone (CR 702.73a, 604.3).
 */
import type { PlayerId } from '@mtg/shared';
import { CREATURE_TYPES } from '../cards/creature-types';
import type { CardDefinition } from '../cards/definition';
import type { RuleStatic } from '../cards/rule-statics';
import { selectedPermanentDefinition } from '../cards/spell-faces';
import { computeCharacteristics, inLayerPass } from '../effects/continuous';
import type { EnginePermanent, GameContext } from './types';

type OffBattlefieldStatic = Extract<RuleStatic, { kind: 'alsoTypesOffBattlefield' }>;

/**
 * Each `alsoTypesOffBattlefield` static of `holderId` (the spell's controller, or the card's
 * owner) with its permanent.
 *
 * A source that has lost its abilities adds nothing. Inside a layer pass (a graveyard card-type
 * count in layer 7a) that cannot be asked without recursing, so there the printed ability is used.
 */
function* offBattlefieldStatics(
  ctx: GameContext,
  holderId: PlayerId | string,
): Generator<{ rule: OffBattlefieldStatic; source: EnginePermanent }> {
  for (const perm of ctx.state.battlefield) {
    if (perm.controllerId !== holderId || perm.faceDown) continue;
    const printed = ctx.defs.get(perm.oracleId);
    if (printed === undefined) continue;
    const def = selectedPermanentDefinition(printed, perm.face, perm.unlockedDoors);
    const statics =
      perm.transformed && def.backFace !== undefined ? def.backFace.ruleStatics : def.ruleStatics;
    for (const rule of statics) {
      if (rule.kind !== 'alsoTypesOffBattlefield') continue;
      if (!inLayerPass() && computeCharacteristics(ctx, perm).loseAbilities === true) continue;
      yield { rule, source: perm };
    }
  }
}

function appliesTo(rule: OffBattlefieldStatic, types: readonly string[]): boolean {
  return (
    types.includes(rule.ifType) &&
    (rule.unlessType === undefined || !types.includes(rule.unlessType))
  );
}

/** `types` (the object's printed card types) plus what the statics of `holderId` add. */
export function offBattlefieldTypes(
  ctx: GameContext,
  types: readonly string[],
  holderId: PlayerId | string,
): readonly string[] {
  let result: string[] | undefined;
  for (const { rule } of offBattlefieldStatics(ctx, holderId)) {
    if (!appliesTo(rule, result ?? types)) continue;
    result ??= [...types];
    for (const type of rule.addTypes) if (!result.includes(type)) result.push(type);
  }
  return result ?? types;
}

/** A card's own subtypes off the battlefield, changeling's included. */
export function printedSubtypes(
  def: Pick<CardDefinition, 'subtypes' | 'keywords'>,
): readonly string[] {
  return def.keywords.includes('changeling')
    ? [...new Set([...def.subtypes, ...CREATURE_TYPES])]
    : def.subtypes;
}

/** `printedSubtypes` plus the creature types the statics of `holderId` add. */
export function offBattlefieldSubtypes(
  ctx: GameContext,
  def: Pick<CardDefinition, 'types' | 'subtypes' | 'keywords'>,
  holderId: PlayerId | string,
): readonly string[] {
  let result = printedSubtypes(def);
  let types: readonly string[] | undefined;
  for (const { rule, source } of offBattlefieldStatics(ctx, holderId)) {
    if (rule.creatureTypes === undefined) continue;
    types ??= offBattlefieldTypes(ctx, def.types, holderId);
    if (!appliesTo(rule, types)) continue;
    const added =
      rule.creatureTypes === 'all'
        ? CREATURE_TYPES
        : source.chosenOption === undefined
          ? []
          : [source.chosenOption];
    const kept =
      rule.replaces === true && added.length > 0
        ? result.filter((type) => !CREATURE_TYPES.includes(type))
        : result;
    result = [...new Set([...kept, ...added])];
  }
  return result;
}

/** A card's supertypes in `zone`: "land cards in your library are basic" (Rootpath Purifier). */
export function offBattlefieldSupertypes(
  ctx: GameContext,
  def: Pick<CardDefinition, 'types' | 'supertypes'>,
  holderId: PlayerId | string,
  zone: string,
): readonly string[] {
  if (zone !== 'library' || def.supertypes.includes('Basic')) return def.supertypes;
  for (const { rule } of offBattlefieldStatics(ctx, holderId))
    if (rule.libraryBasic === true && appliesTo(rule, def.types))
      return ['Basic', ...def.supertypes];
  return def.supertypes;
}
