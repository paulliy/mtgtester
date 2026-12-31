/**
 * One-off effects that take a spell apart: storms that exile what was cast (Possibility Storm, Eye of
 * the Storm), random targets (Chef's Kiss, Grip of Chaos), hands borrowed for a turn (Apple of Eden)
 * and creatures bound by a counter (Immortal Obligation).
 */
import type { ObjectId, OracleId, PlayerId } from '@mtg/shared';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { Ability, Effect, EffectRef } from '../cards/ability';
import { ofType, selectMatches, type Selector } from '../cards/selector';
import { constant } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { matchesSelector } from './continuous';
import { reselectTargetsAtRandom } from '../stack/retarget';
import { spellTargetOccurrences } from '../stack/target-occurrences';
import {
  attachPermanent,
  canAttach,
  moveObject,
  moveObjects,
  movePermanentsTogether,
} from '../state/objects';
import {
  cardZoneCandidate,
  findPermanent,
  isCreaturePermanent,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EngineObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { castExiledCopies, grantExiledPlay, mayCastFree } from './borrowed-casts';
import { chooseCard } from './choose';
import { shuffleLibrary, type EffectSource } from './resolve';

type FinalAct = Extract<
  Effect,
  {
    op:
      | 'exileCastThenKindred'
      | 'exileCastThenCopyLinked'
      | 'exileTopsThenCastFree'
      | 'shuffleAwayThenCast'
      | 'takeCopyAndScramble'
      | 'reselectAtRandom'
      | 'borrowHandThisTurn'
      | 'returnExiledToHand'
      | 'boundToYouWhileCounter'
      | 'createTokenSizedByCounters'
      | 'blessPaidSpell'
      | 'ifColorsSpent'
      | 'attachSourceToOneOfYours';
  }
>;

interface FinalTools {
  ref: (ref: EffectRef) => string | null;
  chosen: (slot: number) => ObjectId[];
  eventPlayer: () => EnginePlayerState;
  /** The source as it is, or as it last was: what it exiled stays linked to it (CR 607.2a). */
  linkedSource: () => { exiledWithIds?: string[] } | undefined;
  source: () => EnginePermanent | undefined;
  /** The colors of the mana spent to cast this spell. */
  colorsSpent: readonly string[];
  /** A copy of a spell under the controller's control, keeping its targets. */
  copy: (spell: EngineStackObject) => GameGen<EngineStackObject | undefined>;
  exiled: (cards: readonly (EngineObject | null)[]) => void;
  run: (effects: Effect[]) => GameGen<void>;
}

const LAND = ofType('Land');

/** `ability`, a "when you spend this mana to cast …" trigger, with that spell filled in. */
export function bindPaidSpell(ability: Ability, stackObjectId: string): Ability {
  return ability.effects.some((effect) => effect.op === 'blessPaidSpell')
    ? {
        ...ability,
        effects: ability.effects.map((effect) =>
          effect.op === 'blessPaidSpell' ? { ...effect, stackObjectId } : effect,
        ),
      }
    : ability;
}

const nowInExile = (
  ctx: GameContext,
  moved: readonly ({ id: string } | null)[],
): EngineCardObject[] =>
  moved.flatMap((card) => ctx.state.exile.filter((one) => one.id === card?.id));

/** Exile a spell from the stack, which doesn't counter it. A copy just ceases to exist. */
function* exileSpell(
  ctx: GameContext,
  source: EffectSource,
  stackObjectId: string | undefined,
): GameGen<EngineCardObject[]> {
  const index = ctx.state.stack.findIndex(
    (entry) => entry.id === stackObjectId && entry.kind === 'spell',
  );
  const spell = ctx.state.stack[index];
  if (spell === undefined) return [];
  ctx.state.stack.splice(index, 1);
  emit(ctx, 'exileSpell', { name: spell.description, source: source.name });
  return spell.card === null
    ? []
    : nowInExile(ctx, [yield* moveObject(ctx, spell.card, { zone: 'exile' })]);
}

/** Exile cards from the top of a library until one is a hit; `seen` is everything exiled. */
function* exileUntil(
  ctx: GameContext,
  owner: EnginePlayerState,
  isHit: (card: EngineCardObject) => boolean,
): GameGen<{ seen: EngineCardObject[]; hit?: EngineCardObject }> {
  const seen: EngineCardObject[] = [];
  for (;;) {
    const top = owner.library[0];
    if (top === undefined) return { seen };
    const [card] = nowInExile(ctx, [yield* moveObject(ctx, top, { zone: 'exile' })]);
    if (card === undefined) return { seen };
    seen.push(card);
    if (isHit(card)) return { seen, hit: card };
  }
}

/** Put the cards still in exile on the bottom of their owners' libraries in a random order. */
function* bottomInRandomOrder(ctx: GameContext, cards: readonly EngineCardObject[]): GameGen<void> {
  const left = cards.filter((card) => ctx.state.exile.includes(card));
  ctx.rng.shuffle(left);
  yield* moveObjects(ctx, left, { zone: 'library', libraryPosition: 'bottom' });
}

function linkExiled(tools: FinalTools, cards: readonly EngineCardObject[]): void {
  const holder = tools.linkedSource();
  if (holder !== undefined && cards.length > 0)
    holder.exiledWithIds = [...(holder.exiledWithIds ?? []), ...cards.map((card) => card.id)];
}

/** Every card in exile that the source exiled, `also` included when the source is long gone. */
function linkedCards(
  ctx: GameContext,
  tools: FinalTools,
  also: readonly EngineCardObject[],
): EngineCardObject[] {
  const ids = new Set([
    ...(tools.linkedSource()?.exiledWithIds ?? []),
    ...also.map((card) => card.id),
  ]);
  return ctx.state.exile.filter((card) => ids.has(card.id));
}

const matches = (
  ctx: GameContext,
  source: EffectSource,
  card: EngineCardObject,
  filter: Selector,
): boolean =>
  selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
    cardId: source.cardId,
    controllerId: source.controllerId,
  });

export function* resolveFinalAct(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: FinalAct,
  tools: FinalTools,
): GameGen<void> {
  const { state } = ctx;
  switch (effect.op) {
    case 'exileCastThenKindred': {
      const caster = tools.eventPlayer();
      const spell = yield* exileSpell(ctx, source, effect.stackObjectId);
      linkExiled(tools, spell);
      if (caster.hasLost) return;
      const types = effect.types ?? [];
      const { seen, hit } = yield* exileUntil(ctx, caster, (card) =>
        cardZoneCandidate(ctx, card, caster.id).types.some((type) => types.includes(type)),
      );
      linkExiled(tools, seen);
      if (hit !== undefined) yield* mayCastFree(ctx, source, caster.id, hit);
      yield* bottomInRandomOrder(ctx, linkedCards(ctx, tools, [...spell, ...seen]));
      return;
    }
    case 'exileCastThenCopyLinked': {
      const caster = tools.eventPlayer();
      const spell = yield* exileSpell(ctx, source, effect.stackObjectId);
      linkExiled(tools, spell);
      if (caster.hasLost) return;
      yield* castExiledCopies(
        ctx,
        source,
        caster,
        linkedCards(ctx, tools, spell).filter((card) => matches(ctx, source, card, effect.filter)),
      );
      return;
    }
    case 'exileTopsThenCastFree': {
      const owner = state.players.find((player) => player.id === tools.ref(effect.target));
      if (owner === undefined || owner.hasLost) return;
      const cards = nowInExile(
        ctx,
        yield* moveObjects(ctx, owner.library.slice(0, effect.count), { zone: 'exile' }),
      );
      for (let cast = 0; cast < effect.casts; cast++) {
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may cast a spell from among the exiled cards without paying its mana cost (${cast} of ${effect.casts} cast).`,
          cards: cards.filter(
            (card) => state.exile.includes(card) && freeCardIsCastable(ctx, card, controller.id),
          ),
          type: 'castFree',
          verb: 'Cast for free',
          describe: (card) => `Cast ${card.name} without paying its mana cost`,
          decline: { type: 'stopCasting', description: 'Cast no more spells', verb: 'Done' },
        });
        if (chosen === null) return;
        yield* resolveFreeCard(ctx, chosen, controller.id);
        // A cast that couldn't be completed leaves its card in exile: don't offer it forever.
        if (state.exile.includes(chosen)) return;
      }
      return;
    }
    case 'shuffleAwayThenCast': {
      const gone = tools.chosen(effect.targetSlot).flatMap((id) => findPermanent(ctx, id) ?? []);
      const affected = new Set(gone.map((perm) => perm.controllerId));
      const owners = new Set(gone.map((perm) => perm.ownerId));
      yield* movePermanentsTogether(ctx, gone, { zone: 'library', libraryPosition: 'bottom' });
      for (const player of playersInApnapOrder(ctx))
        if (owners.has(player.id)) shuffleLibrary(ctx, player);
      const hits: { player: PlayerId; card: EngineCardObject }[] = [];
      for (const player of playersInApnapOrder(ctx)) {
        if (!affected.has(player.id) || player.hasLost) continue;
        const { seen, hit } = yield* exileUntil(
          ctx,
          player,
          (card) => !matches(ctx, source, card, LAND),
        );
        if (hit !== undefined) hits.push({ player: player.id, card: hit });
        yield* bottomInRandomOrder(
          ctx,
          seen.filter((card) => card !== hit),
        );
      }
      for (const { player, card } of hits) yield* mayCastFree(ctx, source, player, card);
      return;
    }
    case 'takeCopyAndScramble': {
      const spell = state.stack.find((entry) => entry.id === tools.ref(effect.target));
      if (spell === undefined) return;
      yield* tools.run([{ op: 'gainControlOfSpell', target: effect.target }]);
      const copy = yield* tools.copy(spell);
      const notYours = (id: ObjectId): boolean =>
        id !== (controller.id as string) && findPermanent(ctx, id)?.controllerId !== controller.id;
      reselectTargetsAtRandom(ctx, spell, controller.id, notYours);
      if (copy !== undefined) reselectTargetsAtRandom(ctx, copy, controller.id, notYours);
      return;
    }
    case 'reselectAtRandom': {
      const entry = state.stack.find((one) => one.id === effect.stackObjectId);
      // "If it has a single target": looked at again as this resolves (CR 603.4).
      if (entry !== undefined && spellTargetOccurrences(entry).length === 1)
        reselectTargetsAtRandom(ctx, entry, controller.id);
      return;
    }
    case 'borrowHandThisTurn': {
      const owner = state.players.find((player) => player.id === tools.ref(effect.target));
      if (owner === undefined || owner.hasLost) return;
      yield* tools.run([{ op: 'lookAtHand', target: effect.target }]);
      const cards = nowInExile(
        ctx,
        yield* moveObjects(ctx, [...owner.hand], { zone: 'exile', faceDown: true }),
      );
      for (const card of cards) {
        grantExiledPlay(ctx, controller.id, card, { until: 'endOfTurn', spend: 'anyType' });
        card.faceDownVisibleTo = [controller.id];
        card.whenCastThisWay = {
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'drawTarget', target: 'eventPlayer', count: constant(1) }],
            description: 'The owner of the card you played this way draws a card.',
          },
          controllerId: controller.id,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as OracleId,
          sourceName: source.name,
        };
      }
      if (cards.length > 0)
        state.delayedTriggers.push({
          id: `dt-${state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as OracleId,
          controllerId: controller.id,
          when: 'endStep',
          expiry: 'onFire',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'returnExiledToHand', objectIds: cards.map((card) => card.id) }],
            description: "Return the exiled cards to their owner's hand.",
          },
        });
      return;
    }
    case 'returnExiledToHand':
      // A card that left exile meanwhile is a new object and stays where it is (CR 400.7).
      yield* moveObjects(
        ctx,
        state.exile.filter((card) => effect.objectIds.includes(card.id)),
        { zone: 'hand' },
      );
      return;
    case 'boundToYouWhileCounter': {
      const perm = findPermanent(ctx, tools.ref(effect.target) as ObjectId);
      if (perm === undefined || (perm.counters[effect.counter] ?? 0) === 0) return;
      (perm.cantAttackPlayerWhileCounter ??= []).push({
        playerId: controller.id,
        counter: effect.counter,
        bound: true,
      });
      return;
    }
    case 'createTokenSizedByCounters': {
      const size = {
        kind: 'countersOnObject' as const,
        objectId: source.id ?? '',
        counter: effect.counter,
      };
      yield* tools.run([
        {
          op: 'createToken',
          count: constant(1),
          spec: {
            ...effect.spec,
            staticEffects: [
              ...(effect.spec.staticEffects ?? []),
              {
                affects: { kind: 'self' },
                op: { layer: 7, sublayer: 'a', power: size, toughness: size },
              },
            ],
          },
        },
      ]);
      return;
    }
    case 'ifColorsSpent': {
      const target =
        effect.target === undefined
          ? undefined
          : findPermanent(ctx, tools.ref(effect.target) as ObjectId);
      const met =
        effect.colors.every((color) => tools.colorsSpent.includes(color)) ||
        (target !== undefined &&
          effect.filter !== undefined &&
          matchesSelector(ctx, target, effect.filter, {
            cardId: source.cardId,
            controllerId: source.controllerId,
          }));
      if (met) yield* tools.run(effect.then);
      return;
    }
    case 'attachSourceToOneOfYours': {
      const equipment = tools.source();
      if (equipment === undefined) return;
      const host = yield* chooseCard(ctx, {
        player: controller.id,
        prompt: `${equipment.name}: attach it to a creature you control`,
        cards: state.battlefield.filter(
          (perm) =>
            perm.controllerId === controller.id &&
            isCreaturePermanent(ctx, perm) &&
            canAttach(ctx, equipment, perm),
        ),
        type: 'attach',
        verb: 'Attach',
      });
      if (host !== null) attachPermanent(ctx, equipment, host);
      return;
    }
    case 'blessPaidSpell': {
      const spell = state.stack.find(
        (entry) => entry.id === effect.stackObjectId && entry.kind === 'spell',
      );
      if (spell === undefined) return;
      spell.entersWithCounters = {
        ...spell.entersWithCounters,
        [effect.counter]: (spell.entersWithCounters?.[effect.counter] ?? 0) + 1,
      };
      spell.gainsUntilNextTurn = [
        ...(spell.gainsUntilNextTurn ?? []),
        { keyword: effect.keyword, playerId: controller.id },
      ];
      return;
    }
  }
}
