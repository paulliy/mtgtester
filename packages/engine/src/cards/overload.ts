import type { Ability, Effect, TargetSpec } from './ability';
import type { CardDefinition } from './definition';
import { allOf, ofType, OPPONENTS, YOURS, type Selector } from './selector';
import { enforceCardDefinition } from './authoring-validation';

type FieldRole = 'copy' | 'lower' | 'unsupported';
const abilityFields = {
  kind: 'copy',
  targets: 'lower',
  effects: 'lower',
  description: 'copy',
  cantBeCountered: 'copy',
  trigger: 'unsupported',
  optional: 'unsupported',
  modes: 'unsupported',
  functionsInGraveyard: 'unsupported',
  triggersOncePerTurn: 'unsupported',
  doOnceEachTurn: 'unsupported',
  targetsX: 'unsupported',
  cantBeCopied: 'copy',
} satisfies Record<keyof Ability, FieldRole>;
const targetFields = {
  random: 'unsupported',
  differentPlayerTargetSlots: 'unsupported',
  kind: 'lower',
  controller: 'lower',
  filter: 'unsupported',
  count: 'unsupported',
  xTargets: 'unsupported',
  atMostControlledBy: 'unsupported',
  manaValueAtMost: 'unsupported',
  atMost: 'unsupported',
  totalManaValueAtMost: 'unsupported',
  totalManaValueAtMostX: 'unsupported',
  totalPowerAtMost: 'unsupported',
  differentNames: 'unsupported',
  equalToughness: 'unsupported',
  differentManaValues: 'unsupported',
  sharePermanentType: 'unsupported',
  shareCreatureType: 'unsupported',
  differentControllers: 'unsupported',
  differentOwners: 'unsupported',
  sameOwner: 'unsupported',
  ownerPoisonAtLeast: 'unsupported',
  orExiledWithFlashback: 'unsupported',
  chosenByEventPlayer: 'unsupported',
  everyController: 'unsupported',
  oneFromEach: 'unsupported',
  graveyardOwnerSlot: 'unsupported',
  graveyardOwnerScope: 'unsupported',
  tapState: 'unsupported',
  dealtCombatDamageBySource: 'unsupported',
  controllerDamagedBy: 'unsupported',
  onlyInYourMainPhase: 'unsupported',
  spellWasntCast: 'unsupported',
  relatedTo: 'unsupported',
  opponentChooses: 'unsupported',
  chosenByControllerOf: 'unsupported',
  notEventPlayer: 'unsupported',
  controlsMoreThanEventPlayer: 'unsupported',
  sharesCardTypeWithTriggerObject: 'unsupported',
  crewedSource: 'unsupported',
  inAttackGroup: 'unsupported',
  permanentIds: 'unsupported',
  notTriggerObject: 'unsupported',
  exceptIds: 'unsupported',
  perPlayer: 'unsupported',
  controllerPlayer: 'unsupported',
  slotGroup: 'unsupported',
  spellTargetsPermanentYouControl: 'unsupported',
  spellHasSingleTarget: 'unsupported',
  targetsOnePermanentOrPlayer: 'unsupported',
  stackTargetsYouOrCreatureYouControl: 'unsupported',
  stackKind: 'unsupported',
  orSpell: 'unsupported',
  stackSource: 'unsupported',
  spellTargets: 'unsupported',
  spellTargetsOnePermanentOrPlayer: 'unsupported',
  differentFromSlots: 'unsupported',
  exiledIds: 'unsupported',
} satisfies Record<keyof TargetSpec, FieldRole>;
const returnFields = {
  op: 'lower',
  target: 'lower',
  ifYouControlled: 'unsupported',
  sameNameAlso: 'unsupported',
} satisfies Record<keyof Extract<Effect, { op: 'returnToHand' }>, FieldRole>;
const destroyFields = {
  op: 'lower',
  target: 'lower',
  cantRegenerate: 'copy',
  sameNameAlso: 'unsupported',
} satisfies Record<keyof Extract<Effect, { op: 'destroy' }>, FieldRole>;
const exileSearchFields = { op: 'lower', target: 'lower' } satisfies Record<
  keyof Extract<Effect, { op: 'exileCreatureAndControllerSearchBasicLand' }>,
  FieldRole
>;
const discardFields = {
  op: 'lower',
  target: 'lower',
  count: 'copy',
  atRandom: 'unsupported',
} satisfies Record<keyof Extract<Effect, { op: 'discardTarget' }>, FieldRole>;
function withinFields(value: object, fields: Record<string, FieldRole>): boolean {
  return Object.entries(value).every(
    ([key, entry]) =>
      Object.hasOwn(fields, key) && (entry === undefined || fields[key] !== 'unsupported'),
  );
}

/** "Creature you control" / "creature", as "each" in an overloaded spell's text (CR 702.96b). */
function eachCreature(target: TargetSpec): Selector | null {
  if (
    target.kind !== 'creature' ||
    (target.controller !== undefined && target.controller !== 'you')
  )
    return null;
  return allOf(
    ofType('Creature'),
    ...(target.controller === 'you' ? [YOURS] : []),
    ...(target.filter === undefined ? [] : [target.filter]),
  );
}

/** One instruction about the target, as the same instruction about each such creature. */
function lowerToEach(effect: Effect, selector: Selector): Effect | null {
  const only = (...fields: string[]): boolean =>
    Object.keys(effect).every((field) => field === 'op' || fields.includes(field));
  if (effect.op === 'putCounters' && effect.target === 0 && only('target', 'counter', 'count'))
    return { op: 'putCountersEach', selector, counter: effect.counter, count: effect.count };
  if (effect.op === 'doubleCountersTarget' && effect.target === 0 && only('target', 'counter'))
    return {
      op: 'doubleCountersEach',
      selector,
      ...(effect.counter === undefined ? {} : { counter: effect.counter }),
    };
  if (effect.op === 'goad' && effect.target === 0) return { op: 'goadEach', selector };
  if (
    effect.op === 'createTokenCopyOf' &&
    effect.ref === 0 &&
    only('ref', 'count') &&
    typeof effect.count === 'object' &&
    effect.count.kind === 'const' &&
    effect.count.n === 1
  )
    return { op: 'createTokenCopiesOfEach', selector, creator: 'you' };
  return null;
}

/** Faithful, deliberately bounded lowering; unsupported text never borrows another effect. */
export function deriveOverloadAbility(ability: Ability | null): Ability | null {
  if (
    !ability ||
    ability.kind !== 'spell' ||
    !withinFields(ability, abilityFields) ||
    ability.targets.length !== 1 ||
    ability.effects.length === 0
  )
    return null;
  const target = ability.targets[0]!;
  // "Put a +1/+1 counter on target creature you control, then double …" (Fangs of Kalonia) and
  // "choose target artifact creature you control. For each creature chosen this way, …" (March of
  // Progress): each instruction is about each of those creatures.
  if (withinFields(target, { ...targetFields, filter: 'lower' })) {
    const selector = eachCreature(target);
    const lowered =
      selector === null ? [] : ability.effects.map((effect) => lowerToEach(effect, selector));
    if (lowered.length > 0 && lowered.every((effect) => effect !== null))
      return { ...ability, targets: [], effects: lowered };
  }
  // "Exile each card that's an instant or sorcery from your graveyard. For each card exiled this
  // way, copy it, …" (Mizzix's Mastery), and the spell's own exile after it.
  const [copies, ...after] = ability.effects;
  if (
    copies?.op === 'castCardCopies' &&
    copies.from === 'targets' &&
    copies.target === 0 &&
    copies.secondTarget === undefined &&
    target.kind === 'cardInGraveyard' &&
    target.filter !== undefined &&
    withinFields(target, { ...targetFields, filter: 'lower' }) &&
    after.every((effect) => effect.op === 'resolvingSpellExile')
  ) {
    const { target: _target, ...rest } = copies;
    return {
      ...ability,
      targets: [],
      effects: [{ ...rest, from: 'yourGraveyard', filter: target.filter }, ...after],
    };
  }
  if (ability.effects.length !== 1) return null;
  const effect = ability.effects[0]!;
  if (!withinFields(target, targetFields) && effect.op !== 'animateWithCounters') return null;
  if (
    effect.op === 'exileCreatureAndControllerSearchBasicLand' &&
    withinFields(effect, exileSearchFields) &&
    effect.target === 0 &&
    target.kind === 'creature' &&
    target.controller === 'opponent'
  ) {
    return {
      ...ability,
      targets: [],
      effects: [
        {
          op: 'exileEachCreatureAndControllersSearchBasicLands',
          selector: allOf(ofType('Creature'), OPPONENTS),
        },
      ],
    };
  }
  if (
    effect.op === 'returnToHand' &&
    withinFields(effect, returnFields) &&
    effect.target === 0 &&
    target.controller === 'opponent' &&
    target.kind === 'nonlandPermanent'
  ) {
    return { ...ability, targets: [], effects: [{ op: 'overloadBounceAllNonlandOpponents' }] };
  }
  // "Target creature you control gains myriad until end of turn" overloaded is "Each creature you
  // control gains myriad until end of turn" (Corporeal Projection, CR 702.96b).
  if (
    effect.op === 'grantAbilityUntilEot' &&
    Object.keys(effect).every((key) => key === 'op' || key === 'target' || key === 'ability') &&
    effect.target === 0 &&
    target.kind === 'creature' &&
    target.controller === 'you'
  ) {
    return {
      ...ability,
      targets: [],
      effects: [
        {
          op: 'grantAbilityEachUntilEot',
          selector: allOf(ofType('Creature'), YOURS),
          ability: effect.ability,
        },
      ],
    };
  }
  // "Target noncreature artifact you control becomes a 0/0 artifact creature" (Rise and Shine).
  if (
    effect.op === 'animateWithCounters' &&
    effect.target === 0 &&
    target.kind === 'artifact' &&
    target.controller === 'you' &&
    target.filter !== undefined
  )
    return {
      ...ability,
      targets: [],
      effects: [
        {
          op: 'animateWithCounters',
          selector: allOf(ofType('Artifact'), target.filter, YOURS),
          counterCount: effect.counterCount,
        },
      ],
    };
  // "Until end of turn, target creature you control becomes a green Wurm with base power and
  // toughness 6/4" overloaded changes each of them (Scale Up).
  if (
    effect.op === 'changeCharacteristics' &&
    effect.target === 0 &&
    effect.selector === undefined &&
    target.kind === 'creature' &&
    target.controller === 'you' &&
    target.filter === undefined
  ) {
    const { target: _target, ...rest } = effect;
    return {
      ...ability,
      targets: [],
      effects: [{ ...rest, selector: allOf(ofType('Creature'), YOURS) }],
    };
  }
  // "Tap target creature you don't control" overloaded taps each of them (Blustersquall).
  if (
    effect.op === 'tapTarget' &&
    Object.keys(effect).every((key) => key === 'op' || key === 'target') &&
    effect.target === 0 &&
    target.kind === 'creature' &&
    target.controller === 'opponent'
  ) {
    return {
      ...ability,
      targets: [],
      effects: [{ op: 'tapEach', selector: allOf(ofType('Creature'), OPPONENTS) }],
    };
  }
  // "Target player discards two cards" overloaded is "Each player discards two cards" (Mind
  // Rake, CR 702.96b); "target opponent" becomes each opponent.
  if (
    effect.op === 'discardTarget' &&
    withinFields(effect, discardFields) &&
    effect.target === 0 &&
    target.kind === 'player' &&
    (target.controller === undefined || target.controller === 'opponent')
  ) {
    return {
      ...ability,
      targets: [],
      effects: [
        {
          op: 'discardEachPlayer',
          scope: target.controller === 'opponent' ? 'opponents' : 'all',
          count: effect.count,
        },
      ],
    };
  }
  if (
    effect.op === 'destroy' &&
    withinFields(effect, destroyFields) &&
    effect.target === 0 &&
    ((target.kind === 'artifact' && target.controller === 'opponent') ||
      (target.kind === 'creature' && target.controller === undefined))
  ) {
    return {
      ...ability,
      targets: [],
      effects: [
        {
          op: 'destroyEach',
          selector:
            target.kind === 'artifact' ? allOf(ofType('Artifact'), OPPONENTS) : ofType('Creature'),
          ...(effect.cantRegenerate === undefined ? {} : { cantRegenerate: effect.cantRegenerate }),
        },
      ],
    };
  }
  // "Counter target spell you don't control" overloaded counters each of them (Counterflux).
  if (
    effect.op === 'counter' &&
    Object.keys(effect).every((key) => key === 'op' || key === 'target') &&
    effect.target === 0 &&
    target.kind === 'spell' &&
    target.controller === 'opponent'
  )
    return {
      ...ability,
      targets: [],
      effects: [{ op: 'clearStack', whose: 'opponents', spellsOnly: true }],
    };
  return null;
}

export function enforceInterpretedDefinition(definition: CardDefinition): CardDefinition {
  return enforceCardDefinition(completeOverloadAbilities(definition));
}

/** Lower missing parser output only after overrides have produced the final base ability. */
export function completeOverloadAbilities(definition: CardDefinition): CardDefinition {
  if (
    !definition.alternativeCasts?.some(
      (alternative) => alternative.kind === 'overload' && alternative.ability === undefined,
    )
  )
    return definition;
  const ability = deriveOverloadAbility(definition.spellAbility);
  return {
    ...definition,
    alternativeCasts: definition.alternativeCasts.map((alternative) =>
      alternative.kind === 'overload' && alternative.ability === undefined && ability
        ? { ...alternative, ability }
        : alternative,
    ),
  };
}
