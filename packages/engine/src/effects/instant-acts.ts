/**
 * Instructions of instants that act on what they just did: counters moved between two targets
 * (Bioshift), a card its owner may play from exile (Soul Partition), creatures that come back
 * stronger (Semester's End), mana that waits for a main phase (Plasm Capture), and libraries dug
 * through until a player stops (Tainted Pact, Lim-Dûl's Vault).
 */
import type { PlayerId } from '@mtg/shared';
import type { Effect, EffectRef } from '../cards/ability';
import { selectMatches } from '../cards/selector';
import type { Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import { counterCount } from '../state/counters';
import { moveObject, moveObjects } from '../state/objects';
import { phaseOutPermanents, playerLifeLocked } from '../state/phasing';
import { cardZoneCandidate } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { revealCard } from './library-reveal';
import { searchedLibrary } from './library-search';
import {
  addCounters,
  orderForLibrary,
  payLife,
  removeSomeCounters,
  shuffleLibrary,
  type EffectSource,
} from './resolve';

type InstantAct = Extract<
  Effect,
  {
    op:
      | 'moveAnyNumberOfCounters'
      | 'exileForOwnerToPlay'
      | 'exileEachChosenReturnStronger'
      | 'addManaAtNextMain'
      | 'phaseOutAnyOfChosen'
      | 'searchDifferentNamesAtRandom';
  }
>;

interface Tools {
  amount: (value: Value) => number;
  target: (ref: EffectRef) => EnginePermanent | undefined;
  chosen: (slot: number) => EnginePermanent[];
}

function delayedTrigger(
  ctx: GameContext,
  source: EffectSource,
  when: { when: 'endStep' | 'mainPhase' | 'precombatMain'; player?: 'you' },
  effects: Effect[],
  description: string,
  optional = false,
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    ...when,
    ability: {
      kind: 'triggered',
      targets: [],
      effects,
      description,
      ...(optional ? { optional: true } : {}),
    },
    expiry: 'onFire',
  });
}

/** Ask for any number of these permanents, one at a time, then phase them out together. */
export function* phaseOutAnyOf(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
  permanents: readonly EnginePermanent[],
): GameGen<void> {
  const chosen: EnginePermanent[] = [];
  while (chosen.length < permanents.length) {
    const next = yield* chooseCard(ctx, {
      player: playerId,
      prompt: `${source.name}: choose any number of them to phase out (${chosen.length} chosen).`,
      cards: permanents.filter((perm) => !chosen.includes(perm)),
      type: 'pickPermanent',
      verb: 'Phase out',
      decline: { type: 'done', description: 'Phase out no more', verb: 'Done' },
    });
    if (next === null) break;
    chosen.push(next);
  }
  if (chosen.length > 0)
    phaseOutPermanents(
      ctx,
      chosen.map((perm) => perm.id),
      playerId,
    );
}

export function* resolveInstantAct(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: InstantAct,
  tools: Tools,
): GameGen<void> {
  switch (effect.op) {
    case 'moveAnyNumberOfCounters': {
      const from = tools.target(effect.from);
      const to = tools.target(effect.to);
      if (from === undefined || to === undefined) return;
      const present = counterCount(from.counters, effect.counter);
      if (present === 0) return;
      const answer = yield {
        decisionType: 'general',
        player: controller.id,
        prompt: `${source.name}: move how many ${effect.counter} counters from ${from.name} onto ${to.name}?`,
        options: Array.from({ length: present + 1 }, (_, index) => present - index).map((n) =>
          plainOption({
            type: 'moveCounters',
            description: `Move ${n} counter${n === 1 ? '' : 's'}`,
            verb: `Move ${n}`,
          }),
        ),
      };
      const count = present - answer.index;
      if (count === 0) return;
      removeSomeCounters(ctx, from, effect.counter, count);
      yield* addCounters(ctx, source, to, effect.counter, count);
      return;
    }
    case 'exileForOwnerToPlay': {
      const target = tools.target(effect.target);
      if (target === undefined) return;
      emit(ctx, 'exile', { target: target.name, source: source.name });
      const moved = yield* moveObject(ctx, target, { zone: 'exile' });
      // A token ceases to exist (CR 111.7); a commander may have gone to the command zone.
      if (moved?.zone !== 'exile') return;
      const card = moved as EngineCardObject;
      if (effect.free === true) {
        card.airbent = true;
        card.airbentFree = true;
        return;
      }
      card.playableUntilEotBy = card.ownerId;
      card.playableWhileExiled = true;
      if (effect.opponentsPayMore !== undefined)
        card.castTax = { controllerId: controller.id, amount: effect.opponentsPayMore };
      return;
    }
    case 'exileEachChosenReturnStronger': {
      const moved = yield* moveObjects(ctx, tools.chosen(effect.targetSlot), { zone: 'exile' });
      const cards = moved.flatMap((card) => (card?.zone === 'exile' ? [card] : []));
      if (cards.length === 0) return;
      delayedTrigger(
        ctx,
        source,
        { when: 'endStep' },
        [
          {
            op: 'returnExiledCards',
            objectIds: cards.map((card) => card.id),
            counterByType: { Creature: '+1/+1', Planeswalker: 'loyalty' },
          },
        ],
        `${source.name}: return ${cards.map((card) => card.name).join(', ')} to the battlefield`,
      );
      return;
    }
    case 'addManaAtNextMain': {
      // How much is fixed now, while the countered spell's mana value is known (CR 608.2h).
      const n = tools.amount(effect.amount);
      if (n <= 0) return;
      const amount: Value = { kind: 'const', n };
      delayedTrigger(
        ctx,
        source,
        { when: effect.firstMain === true ? 'precombatMain' : 'mainPhase', player: 'you' },
        [
          effect.colors === 'any'
            ? { op: 'addMana', amount, colors: 'any' }
            : {
                op: 'addMana',
                amount,
                colors: ['C'],
                fixedSymbols: Array.from({ length: n }, () => 'C' as const),
              },
        ],
        effect.colors === 'any'
          ? `Add ${n} mana in any combination of colors`
          : `Add ${'{C}'.repeat(n)}`,
        effect.optional === true,
      );
      return;
    }
    case 'phaseOutAnyOfChosen':
      yield* phaseOutAnyOf(ctx, source, controller.id, tools.chosen(effect.targetSlot));
      return;
    case 'searchDifferentNamesAtRandom': {
      const searchable = searchedLibrary(ctx, controller).filter((card) =>
        selectMatches(cardZoneCandidate(ctx, card, controller.id), effect.filter, {
          cardId: source.cardId,
          controllerId: controller.id,
        }),
      );
      const found: EngineCardObject[] = [];
      while (found.length < effect.count) {
        const card = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: find ${effect.count} cards (${found.length} found).`,
          cards: searchable.filter((candidate) => !found.includes(candidate)),
          type: 'searchLibrary',
          verb: 'Find',
          decline: { type: 'findNothing', description: 'Find no more', verb: 'Done' },
        });
        if (card === null) break;
        found.push(card);
      }
      for (const card of found) revealCard(ctx, controller.id, card);
      if (
        found.length === effect.count &&
        new Set(found.map((card) => card.name)).size === effect.count
      ) {
        ctx.rng.shuffle(found);
        yield* moveObject(ctx, found[0]!, { zone: 'hand' });
      }
      shuffleLibrary(ctx, controller);
    }
  }
}

function* asks(player: PlayerId, prompt: string, yes: string, no: string): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general',
    player,
    prompt,
    options: [
      plainOption({ type: 'accept', description: yes, verb: yes, role: 'affirm' }),
      plainOption({ type: 'decline', description: no, verb: no, role: 'decline' }),
    ],
  };
  return answer.index === 0;
}

/**
 * Tainted Pact: exile the top card; it may be taken unless a card exiled this way shares its name,
 * and the process ends once one is taken or two share a name.
 */
export function* exileUntilTakenOrNamesakes(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const names = new Set<string>();
  for (;;) {
    const top = player.library[0];
    if (top === undefined) return;
    const moved = yield* moveObject(ctx, top, { zone: 'exile' });
    if (moved?.zone !== 'exile') return;
    if (names.has(moved.name)) return;
    names.add(moved.name);
    if (
      yield* asks(
        player.id,
        `${source.name}: put ${moved.name} into your hand? (${player.library.length} cards left)`,
        `Take ${moved.name}`,
        'Exile another card',
      )
    ) {
      yield* moveObject(ctx, moved, { zone: 'hand' });
      return;
    }
  }
}

/** Lim-Dûl's Vault: 1 life sends the five cards to the bottom and shows the next five. */
export function* payLifeToLookDeeper(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const five = (): EngineCardObject[] => player.library.slice(0, 5);
  let looked = five();
  while (
    looked.length > 0 &&
    player.life >= 1 &&
    !playerLifeLocked(ctx, player.id) &&
    (yield* asks(
      player.id,
      `${source.name}: the top cards of your library are ${looked.map((card) => card.name).join(', ')}. Pay 1 life to put them on the bottom and look at the next five?`,
      'Pay 1 life',
      'Keep these',
    ))
  ) {
    payLife(ctx, player, 1);
    // zone-mutation: the same cards, moved within the library.
    player.library = player.library.slice(looked.length);
    player.library.push(...(yield* orderForLibrary(ctx, source, player, looked, 'bottom')));
    looked = five();
  }
  const rest = player.library.filter((card) => !looked.includes(card));
  // zone-mutation: the kept cards are set aside for the shuffle, then go back on top.
  player.library = rest;
  shuffleLibrary(ctx, player);
  player.library.unshift(...(yield* orderForLibrary(ctx, source, player, looked, 'top')));
}
