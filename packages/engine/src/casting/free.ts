import { targetingSourceFields } from '../targets/context';
import { describeTargetForLog } from '../targets/division';
import { castingPreviewContext } from './preview';
import { countTargetsCanComplete } from '../targets/announcement';
import type { ObjectId, PlayerId } from '@mtg/shared';
import {
  computeTargetOptions,
  costReductionFor,
  manaPortionOf,
  maxChoicesFor,
  modalSelections,
  modeAdditionalCosts,
  additionalCostChoiceCosts,
  selectedModeTargetSlots,
  targetLifeTaxFor,
  targetingCostIncreaseFor,
} from '../actions/legal';
import type { AbilityCost } from '../cards/ability';
import type { GameGen } from '../decisions';
import {
  addGeneric,
  anyTypeCost,
  manaCostTextOf,
  subtractColored,
  subtractGeneric,
} from '../mana/cost';
import type { ParsedManaCost } from '../mana/cost';
import { withX } from '../mana/cost';
import { planSpellPayment } from '../mana/spell-payment';
import {
  getDefByOracleId,
  castingSpellsBlockedFor,
  raisedToMinimum,
  exiledCastTax,
  spellCostIncreaseFor,
  targetingFromDefinition,
} from '../state/queries';
import type { EngineCardObject, GameContext } from '../state/types';
import { castSpell } from './cast';
import {
  casualtyCosts,
  casualtyLabel,
  withCountedCosts,
  withGrantedReplicate,
} from './permissions';
import { evaluateCondition } from '../cards/condition';
import { selectedSpellDefinition, transformedSpellDefinition } from '../cards/spell-faces';
import type { CardDefinition } from '../cards/definition';
import { bindSpellX } from '../cards/selector';
import { requireModeled } from '../state/queries';
import { spellManaValue } from '../state/objects';

interface FreeCastSelection {
  definition: CardDefinition;
  alternativeCast?: 'adventure' | 'omen' | 'mdfc' | 'split';
  altIndex?: number;
  modes?: number[];
  optionalCostCount: number;
  /** The "<A> or <B>" additional cost paid (CR 601.2b), when the spell has one. */
  additionalCostChoice?: number;
  /** How many casualty costs are paid (CR 702.153a). */
  casualtyPaid: number;
  targets: Map<number, ObjectId>;
}

/** Mana paid for the spell: a given cost, or the mana cost of the face that's cast (CR 712.11b). */
/** `itsManaCostAnyType`: mana of any type can be spent on it (Quistis Trepe). */
type ManaPaid = ParsedManaCost | 'itsManaCost' | 'itsManaCostAnyType';

const manaPaidFor = (
  paid: ManaPaid | undefined,
  definition: CardDefinition,
): ParsedManaCost | null | undefined => {
  if (paid === 'itsManaCost') return definition.manaCost;
  if (paid !== 'itsManaCostAnyType') return paid;
  return definition.manaCost === null ? null : anyTypeCost(definition.manaCost);
};

/** The resolving instruction supplies the permission; timing is not ordinary priority timing. */
function legalFreeCastSelections(
  ctx: GameContext,
  card: EngineCardObject,
  controllerId: PlayerId,
  manaValueLessThan = Infinity,
  /** Life paid instead of the mana cost (Anrakyr), paid with the other costs (CR 601.2h). */
  lifeCost = 0,
  /** Additional restrictions apply to the chosen spell face, not only the underlying card. */
  spellAllowed: (definition: CardDefinition) => boolean = () => true,
  /**
   * A mana cost paid rather than the mana cost (madness, CR 702.35a), paid with the other costs
   * as part of the total cost (CR 601.2f), so reductions and increases apply to it.
   */
  manaInstead?: ManaPaid,
  /** Other costs paid rather than the mana cost: a discard, {E} equal to its mana value. */
  costsInstead: (definition: CardDefinition) => readonly AbilityCost[] = () => [],
  /** The X announced for an {X} in `manaInstead`, which already holds it as generic mana. */
  announcedX?: number,
): FreeCastSelection[] {
  const player = ctx.state.players.find((candidate) => candidate.id === controllerId);
  const def = withGrantedReplicate(
    ctx,
    card,
    card.castTransformed === true
      ? transformedSpellDefinition(getDefByOracleId(ctx, card.oracleId, card.name))
      : getDefByOracleId(ctx, card.oracleId, card.name),
    controllerId,
  );
  requireModeled(def, 'configuring a free cast');
  if (
    player === undefined ||
    player.hasLost ||
    def.types.includes('Land') ||
    castingSpellsBlockedFor(ctx, controllerId)
  )
    return [];
  // Permissions name a particular zone object, never merely its physical card identity.
  if (
    ![
      ...ctx.state.exile,
      ...ctx.state.players.flatMap((owner) => [
        ...owner.hand,
        ...owner.library,
        ...owner.graveyard,
        ...owner.commandZone,
      ]),
    ].includes(card)
  )
    return [];
  const selections: FreeCastSelection[] = [];
  const variants: {
    definition: CardDefinition;
    alternativeCast?: 'adventure' | 'omen' | 'mdfc' | 'split';
    altIndex?: number;
  }[] = [];
  // A split card is cast as one half, or both fused from hand (CR 709.3, 702.102a).
  if (!def.alternativeCasts?.some((alternative) => alternative.kind === 'split'))
    variants.push({ definition: def });
  const inHand = player.hand.includes(card);
  for (const [altIndex, alternative] of (def.alternativeCasts ?? []).entries()) {
    if (
      alternative.kind === 'adventure' ||
      alternative.kind === 'omen' ||
      (alternative.kind === 'split' && (alternative.fused !== true || inHand)) ||
      (alternative.kind === 'mdfc' && alternative.spellFace !== undefined)
    )
      variants.push({
        definition: selectedSpellDefinition(def, alternative),
        alternativeCast: alternative.kind,
        altIndex,
      });
  }
  for (const { definition: printed, ...variant } of variants) {
    // Cast without paying its mana cost, a spell's X is 0 (CR 107.3b).
    const definition = bindSpellX(printed, 0);
    // … so one whose X can't be 0 can't be cast that way (Mind Grind).
    // Paying a cost with an {X} in it announces that X, so the least one allowed must be payable.
    const paid = manaPaidFor(manaInstead, definition);
    const minX = definition.minX ?? 0;
    if (minX > (announcedX ?? ((paid?.x ?? 0) > 0 ? minX : 0))) continue;
    if (!spellAllowed(definition)) continue;
    const mana = minX > 0 && (paid?.x ?? 0) > 0 ? withX(paid!, minX) : paid;
    // A face with no mana cost can't be cast by paying it (CR 118.6).
    if (mana === null) continue;
    if (castingSpellsBlockedFor(ctx, controllerId, definition, card)) continue;
    // "Cast this spell only during an opponent's turn" holds however it is cast (CR 601.3), so a
    // free cast the restriction forbids is never offered: `castSpell` would refuse it.
    if (
      definition.castRestriction !== undefined &&
      !evaluateCondition(ctx, definition.castRestriction, { cardId: card.cardId, controllerId })
    )
      continue;
    if (spellManaValue(definition, 0) >= manaValueLessThan) continue;
    const preview = castingPreviewContext(ctx, card, controllerId, definition);
    const previewPlayer = preview.state.players.find((candidate) => candidate.id === controllerId)!;
    const reduction = costReductionFor(
      preview,
      controllerId,
      card.oracleId,
      card.cardId,
      definition,
      card.zone,
    );
    for (const modes of modalSelections(
      definition,
      maxChoicesFor(preview, definition, { cardId: card.cardId, controllerId }),
    )) {
      const active = selectedModeTargetSlots(definition, modes);
      let targetAssignments = [new Map<number, ObjectId>()];
      for (const [slot, spec] of (definition.spellAbility?.targets ?? []).entries()) {
        if (active !== undefined && !active.includes(slot)) continue;
        if (spec.count !== undefined) continue;
        targetAssignments = targetAssignments.flatMap((targets) => {
          const earlier: ObjectId[] = [];
          for (const [index, id] of targets) earlier[index] = id;
          return computeTargetOptions(
            preview,
            spec,
            controllerId,
            targetingFromDefinition(preview, definition, controllerId, 'spell'),
            undefined,
            earlier,
            card.cardId,
          ).map((id) => new Map([...targets, [slot, id]]));
        });
      }
      const optional = definition.optionalAdditionalCost;
      // Each "<A> or <B>" additional-cost choice is its own selection, paid with the rest.
      const choiceIndexes: Array<number | undefined> = definition.spellAdditionalCostChoices?.map(
        (_, index) => index,
      ) ?? [undefined];
      const casualties = casualtyCosts(preview, controllerId, {
        def: definition,
        cardId: card.cardId,
      });
      const announcements = choiceIndexes.flatMap((additionalCostChoice) =>
        [0, ...casualties.keys()].map((_, casualtyPaid) => ({
          additionalCostChoice,
          casualtyPaid,
        })),
      );
      for (const { additionalCostChoice, casualtyPaid } of announcements)
        for (
          let optionalCostCount = 0;
          optionalCostCount <=
          (optional === undefined ? 0 : optional.repeatable === true ? 100 : 1);
          optionalCostCount++
        ) {
          const costs: AbilityCost[] = [
            ...(withCountedCosts(ctx, definition, controllerId).spellAdditionalCosts ?? []),
            ...additionalCostChoiceCosts(definition, additionalCostChoice),
            ...modeAdditionalCosts(definition, modes),
            ...(lifeCost > 0 ? [{ kind: 'payLife' as const, amount: lifeCost }] : []),
            ...(mana === undefined ? [] : [{ kind: 'mana' as const, cost: mana }]),
            ...costsInstead(definition),
          ];
          for (let i = 0; i < optionalCostCount; i++)
            costs.push(
              { kind: 'mana', cost: withX(optional!.cost, 0) },
              ...(optional!.costs ?? []),
            );
          costs.push(...casualties.slice(0, casualtyPaid));
          const commanderTax =
            card.zone === 'command' ? 2 * (previewPlayer.commanderCastCount[card.cardId] ?? 0) : 0;
          const manaAt = (chosen: readonly ObjectId[]): ParsedManaCost => {
            const total = addGeneric(
              manaPortionOf(costs),
              commanderTax +
                exiledCastTax(card, controllerId) +
                spellCostIncreaseFor(preview, controllerId, card.zone, {
                  def: definition,
                  cardId: card.cardId,
                }) +
                targetingCostIncreaseFor(preview, controllerId, chosen),
            );
            return raisedToMinimum(
              preview,
              subtractGeneric(
                reduction.colored === undefined ? total : subtractColored(total, reduction.colored),
                reduction.generic,
              ),
            );
          };
          for (const targets of targetAssignments) {
            const ordinary: ObjectId[] = [];
            for (const [slot, id] of targets) ordinary[slot] = id;
            if (
              countTargetsCanComplete(
                preview,
                definition.spellAbility ?? { kind: 'spell', targets: [], effects: [] },
                {
                  controllerId,
                  sourceCardId: card.cardId,
                  ...targetingSourceFields(
                    targetingFromDefinition(preview, definition, controllerId, 'spell'),
                  ),
                  chosenTargets: ordinary,
                  x: 0,
                },
                {},
                active,
                (counted) =>
                  planSpellPayment(preview, previewPlayer, {
                    mana: manaAt([...targets.values(), ...Object.values(counted).flat()]),
                    costs,
                    sourceCardId: card.cardId,
                    sourceOracleId: card.oracleId,
                    sourceIsCommander: card.isCommander,
                    sourceZone: card.zone,
                    spellDefinition: definition,
                    x: 0,
                    targetLifeTax: targetLifeTaxFor(preview, controllerId, [
                      ...targets.values(),
                      ...Object.values(counted).flat(),
                    ]),
                  }) !== null,
              )
            )
              selections.push({
                definition,
                ...variant,
                ...(modes === undefined ? {} : { modes }),
                optionalCostCount,
                casualtyPaid,
                ...(additionalCostChoice === undefined ? {} : { additionalCostChoice }),
                targets,
              });
          }
        }
    }
  }
  return selections;
}

export function freeCardIsCastable(
  ctx: GameContext,
  card: EngineCardObject,
  controllerId: PlayerId,
  manaValueLessThan = Infinity,
  lifeCost = 0,
  spellAllowed?: (definition: CardDefinition) => boolean,
  manaInstead?: ManaPaid,
  costsInstead?: (definition: CardDefinition) => readonly AbilityCost[],
): boolean {
  return (
    legalFreeCastSelections(
      ctx,
      card,
      controllerId,
      manaValueLessThan,
      lifeCost,
      spellAllowed,
      manaInstead,
      costsInstead,
    ).length > 0
  );
}

/**
 * An X in an additional cost ("pay X life", Toxic Deluge) is still announced (CR 601.2b):
 * casting without paying the mana cost fixes only an X in the MANA cost at 0 (CR 107.3b).
 * The values offered are those the whole cost can still be paid with.
 */
function freeCastXChoices(
  ctx: GameContext,
  card: EngineCardObject,
  controllerId: PlayerId,
  selection: FreeCastSelection,
  lifeCost: number,
  manaInstead: ParsedManaCost | undefined,
): number[] {
  const definition = selection.definition;
  // An {X} in the cost paid instead (a miracle cost made from the mana cost) is announced too.
  if ((manaInstead?.x ?? 0) > 0) {
    const least = definition.minX ?? 0;
    const affordable = [least];
    for (let x = least + 1; ; x++) {
      const same = legalFreeCastSelections(
        ctx,
        card,
        controllerId,
        Infinity,
        lifeCost,
        undefined,
        withX(manaInstead!, x),
        undefined,
        x,
      ).some(
        (other) =>
          other.definition.name === definition.name &&
          other.alternativeCast === selection.alternativeCast &&
          other.altIndex === selection.altIndex &&
          other.optionalCostCount === selection.optionalCostCount &&
          other.casualtyPaid === selection.casualtyPaid &&
          other.additionalCostChoice === selection.additionalCostChoice &&
          other.modes?.join() === selection.modes?.join() &&
          [...selection.targets].every(([slot, id]) => other.targets.get(slot) === id),
      );
      if (!same) return affordable;
      affordable.push(x);
    }
  }
  if (definition.announcesX !== true || definition.manaCost?.x !== undefined) return [0];
  const player = ctx.state.players.find((candidate) => candidate.id === controllerId)!;
  const costs: AbilityCost[] = [
    ...(withCountedCosts(ctx, definition, controllerId).spellAdditionalCosts ?? []),
    ...additionalCostChoiceCosts(definition, selection.additionalCostChoice),
    ...modeAdditionalCosts(definition, selection.modes),
    ...(lifeCost > 0 ? [{ kind: 'payLife' as const, amount: lifeCost }] : []),
  ];
  const choices: number[] = [];
  for (let x = 0; x <= player.life; x++) {
    const witness = planSpellPayment(ctx, player, {
      mana: manaPortionOf(costs),
      costs,
      sourceCardId: card.cardId,
      sourceOracleId: card.oracleId,
      sourceIsCommander: card.isCommander,
      sourceZone: card.zone,
      spellDefinition: definition,
      x,
      targetLifeTax: targetLifeTaxFor(ctx, controllerId, [...selection.targets.values()]),
    });
    if (witness === null) break;
    choices.push(x);
  }
  return choices;
}

/** Free spells still announce, pay additional costs, and wait on the normal spell stack. */
export function* resolveFreeCard(
  ctx: GameContext,
  card: EngineCardObject,
  controllerId: PlayerId,
  manaValueLessThan = Infinity,
  /** Life paid instead of the mana cost (Anrakyr). */
  lifeCost = 0,
  spellAllowed?: (definition: CardDefinition) => boolean,
  exileIfGraveyardFromStack?: true,
  /** A mana cost paid rather than the mana cost (madness). */
  manaInstead?: ManaPaid,
  costsInstead?: (definition: CardDefinition) => readonly AbilityCost[],
): GameGen<void> {
  const selections = legalFreeCastSelections(
    ctx,
    card,
    controllerId,
    manaValueLessThan,
    lifeCost,
    spellAllowed,
    manaInstead,
    costsInstead,
  );
  if (selections.length === 0) return;
  const base = (selection: (typeof selections)[number]): string =>
    `Cast ${selection.definition.name}` +
    (selection.modes === undefined
      ? ''
      : ' — ' +
        selection.modes
          .map(
            (mode) =>
              selection.definition.spellAbility?.modes?.options[mode]?.description ??
              `mode ${mode + 1}`,
          )
          .join('; ')) +
    (selection.optionalCostCount === 0
      ? ''
      : ` — ${selection.definition.optionalAdditionalCost?.mechanic} ${selection.optionalCostCount}`) +
    (selection.additionalCostChoice === undefined
      ? ''
      : ` — ${selection.definition.spellAdditionalCostChoices?.[selection.additionalCostChoice]?.description}`) +
    (selection.casualtyPaid === 0 ? '' : ` — ${casualtyLabel(selection.casualtyPaid)}`);
  const shown = selections.map(base);
  /** Two ways to cast it that read the same differ in their targets, so those are named. */
  const describe = (selection: (typeof selections)[number]): string => {
    const text = base(selection);
    return selection.targets.size > 0 && shown.filter((other) => other === text).length > 1
      ? `${text} targeting ${[...selection.targets.values()].map((id) => describeTargetForLog(ctx, id)).join(' and ')}`
      : text;
  };
  const outcome = yield {
    decisionType: 'chooseTargets',
    player: controllerId,
    prompt:
      manaInstead === undefined
        ? `Configure free-cast ${card.name}.`
        : manaInstead === 'itsManaCost' || manaInstead === 'itsManaCostAnyType'
          ? `Configure ${card.name}, cast for its mana cost.`
          : `Configure ${card.name}, cast for ${manaCostTextOf(manaInstead)}.`,
    options: selections.map((selection) => ({
      type: 'castFree',
      description: describe(selection),
      ...(selection.targets.size === 0
        ? {}
        : { targets: [...selection.targets].map(([slot, id]) => ({ slot, options: [id] })) }),
    })),
  };
  const selection = Number.isSafeInteger(outcome.index) ? selections[outcome.index] : undefined;
  if (selection === undefined) throw new Error('invalid free-cast configuration');
  if (
    outcome.targets.size !== selection.targets.size ||
    [...selection.targets].some(([slot, id]) => outcome.targets.get(slot) !== id)
  ) {
    throw new Error('invalid free-cast target response');
  }
  const player = ctx.state.players.find((candidate) => candidate.id === controllerId)!;
  const manaPaid = manaPaidFor(manaInstead, selection.definition) ?? undefined;
  const xChoices = freeCastXChoices(ctx, card, controllerId, selection, lifeCost, manaPaid);
  let x = 0;
  if (xChoices.length > 1 || (xChoices[0] ?? 0) > 0) {
    const choice = yield {
      decisionType: 'general' as const,
      player: controllerId,
      prompt: `Choose X for free-cast ${card.name}.`,
      options: xChoices.map((value) => ({
        type: 'chooseX',
        description: `X = ${value}`,
        payload: value,
      })),
    };
    const picked = Number.isSafeInteger(choice.index) ? xChoices[choice.index] : undefined;
    if (picked === undefined) throw new Error('invalid free-cast X choice');
    x = picked;
  }
  yield* castSpell(
    ctx,
    player,
    {
      kind: 'castSpell',
      objectId: card.id,
      ...(selection.alternativeCast === undefined
        ? {}
        : { alternativeCast: selection.alternativeCast, altIndex: selection.altIndex }),
      fromCommand: card.zone === 'command',
      ...(card.zone === 'exile' ? { fromExile: true } : {}),
      ...(card.zone === 'graveyard' ? { fromGraveyard: true } : {}),
      ...(card.zone === 'library' ? { fromLibraryTop: true } : {}),
      ...(selection.modes === undefined ? {} : { modes: selection.modes }),
      ...(selection.optionalCostCount === 0
        ? {}
        : { optionalCostCount: selection.optionalCostCount }),
      ...(selection.additionalCostChoice === undefined
        ? {}
        : { additionalCostChoice: selection.additionalCostChoice }),
      ...(selection.casualtyPaid === 0 ? {} : { casualtyPaid: selection.casualtyPaid }),
      ...(selection.definition.manaCost?.x !== undefined || selection.definition.announcesX === true
        ? { x }
        : {}),
    },
    { index: 0, targets: selection.targets },
    {
      card,
      withoutManaCost: true,
      ...(lifeCost > 0 ? { lifeCost } : {}),
      ...(manaPaid === undefined
        ? {}
        : {
            manaInstead: withX(manaPaid, x),
            ...((manaPaid.x ?? 0) > 0 ? { paysX: true as const } : {}),
          }),
      ...(costsInstead === undefined ? {} : { costsInstead: costsInstead(selection.definition) }),
      ...(exileIfGraveyardFromStack === true ? { exileIfGraveyardFromStack: true } : {}),
    },
  );
}
