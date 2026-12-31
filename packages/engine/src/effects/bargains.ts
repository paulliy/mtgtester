/**
 * Instructions that set terms for the table: damage sent to one permanent (Gideon's Sacrifice), a
 * flip on the next damage (Desperate Gambit), bids of life (Mages' Contest), tempting copies, votes
 * someone else casts (Illusion of Choice), and who may attack until a turn (Island Sanctuary).
 */
import type { ObjectId, OracleId, PlayerId } from '@mtg/shared';
import type { Effect, EffectRef } from '../cards/ability';
import type { Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption, presentedSource } from '../present';
import {
  moveObject,
  moveObjects,
  movePermanentsTogether,
  playerById,
  queueTriggersForObject,
} from '../state/objects';
import { effectivePT, findPermanent } from '../state/queries';
import { playersInTurnOrderFrom } from '../targets/per-player';
import type {
  CardId,
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import { spellOrCardToLibraryEnd } from './closing-acts';
import { pickAnyNumber } from './crowd';
import { chooseDamageSource } from './damage-modifiers';
import { flipCoin } from './library-splits';
import { returnToOwnerLibraryChoices } from './owner-library-choices';
import { dealDamageToObject, loseLife, permanentSource, type EffectSource } from './resolve';

type Bargain = Extract<
  Effect,
  {
    op:
      | 'redirectDamageThisTurn'
      | 'gambleNextDamage'
      | 'eachPlayerReturnsFromGraveyard'
      | 'temptWithCopies'
      | 'bidLifeToCounter'
      | 'chooseVotesThisTurn'
      | 'packStrike'
      | 'flickerHostWithAuras'
      | 'returnHostWithAuras'
      | 'targetToOwnersLibraryEnd'
      | 'attackedOnlyByUntilYourTurn'
      | 'eachDealsPowerTo';
  }
>;

interface Tools {
  target: (ref: EffectRef) => ObjectId | null;
  matching: (selector: Selector) => EnginePermanent[];
  counter: (id: ObjectId) => GameGen<unknown>;
  copy: (spell: EngineStackObject, playerId: PlayerId) => GameGen<unknown>;
  /** What the source is attached to, or was as it last existed (CR 113.7a). */
  hostId: () => string | null | undefined;
}

const powerOf = (ctx: GameContext, perm: EnginePermanent): number =>
  Math.max(0, effectivePT(ctx, perm).power);

/** Each other player still in the game, in turn order after `playerId`. */
const othersInTurnOrder = (ctx: GameContext, playerId: PlayerId): PlayerId[] =>
  playersInTurnOrderFrom(ctx, playerId).filter(
    (id) => id !== playerId && !playerById(ctx, id).hasLost,
  );

function* yesOrNo(
  ctx: GameContext,
  source: EffectSource,
  player: PlayerId,
  prompt: string,
  yes: string,
  no: string,
): GameGen<boolean> {
  const outcome = yield {
    decisionType: 'general',
    player,
    prompt: `${source.name}: ${prompt}`,
    presentationSource: presentedSource(ctx, source),
    options: [
      plainOption({ type: 'accept', description: yes, verb: yes, role: 'affirm' }),
      plainOption({ type: 'decline', description: no, verb: no, role: 'decline' }),
    ],
  };
  return outcome.index === 0;
}

/** The two players bid life in turn order until the high bid stands (Mages' Contest). */
function* bidLife(
  ctx: GameContext,
  source: EffectSource,
  bidder: PlayerId,
  other: PlayerId,
): GameGen<{ winner: PlayerId; bid: number }> {
  let high = { winner: bidder, bid: 1 };
  emit(ctx, 'lifeBid', { source: source.name, player: bidder, amount: 1 }, bidder);
  if (bidder === other) return high;
  // Far past both life totals, as the ceiling in sorcery-games.ts: it only keeps the auction finite.
  const lives = [bidder, other].map((id) => playerById(ctx, id).life);
  const ceiling = Math.max(0, ...lives) + 100;
  while (high.bid < ceiling) {
    const next = high.winner === bidder ? other : bidder;
    // A bid may be more life than its player has. One more than either player's life is as high as a
    // single raise needs to go, and a higher one is there again on the next turn to bid.
    const least = high.bid + 1;
    const most = Math.max(least, ...lives.map((life) => life + 1));
    const bids = Array.from({ length: most - least + 1 }, (_, i) => least + i);
    const outcome = yield {
      decisionType: 'general',
      player: next,
      prompt: `${source.name}: ${high.winner} bid ${high.bid} life. Top it?`,
      presentationSource: presentedSource(ctx, source),
      options: [
        plainOption({
          type: 'decline',
          description: `Let the bid of ${high.bid} stand`,
          verb: 'Pass',
          role: 'decline',
        }),
        ...bids.map((bid) =>
          plainOption({ type: 'bidLife', description: `Bid ${bid} life`, verb: `Bid ${bid}` }),
        ),
      ],
    };
    const bid = bids[outcome.index - 1];
    if (bid === undefined) return high;
    high = { winner: next, bid };
    emit(ctx, 'lifeBid', { source: source.name, player: next, amount: bid }, next);
  }
  return high;
}

/** Deal `striker`'s power back, divided as its controller chooses among any number of `among`. */
function* strikeBack(
  ctx: GameContext,
  source: EffectSource,
  striker: EnginePermanent,
  among: EnginePermanent[],
): GameGen<void> {
  const total = powerOf(ctx, striker);
  const shares = new Map<EnginePermanent, number>();
  let left = total;
  for (const [index, perm] of among.entries()) {
    if (left === 0) break;
    const last = index === among.length - 1;
    // Everything is dealt once a creature is chosen, so the last one takes what is left.
    const amounts =
      last && left < total
        ? [left]
        : last
          ? [left, 0]
          : Array.from({ length: left + 1 }, (_, i) => i);
    let share = amounts[0] as number;
    if (amounts.length > 1) {
      const outcome = yield {
        decisionType: 'general',
        player: striker.controllerId,
        prompt: `${source.name}: ${left} damage from ${striker.name} left. How much to ${perm.name}?`,
        presentationSource: presentedSource(ctx, striker),
        options: amounts.map((amount) =>
          plainOption({
            type: 'divideDamage',
            description: `Deal ${amount} to ${perm.name}`,
            verb: `Deal ${amount}`,
          }),
        ),
      };
      share = amounts[outcome.index] ?? 0;
    }
    if (share > 0) shares.set(perm, share);
    left -= share;
  }
  const from = permanentSource(striker);
  for (const [perm, share] of shares) yield* dealDamageToObject(ctx, from, perm.id, share);
}

export function* resolveBargain(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: Bargain,
  tools: Tools,
): GameGen<void> {
  const permanentAt = (ref: EffectRef): EnginePermanent | undefined => {
    const id = tools.target(ref);
    return id === null ? undefined : findPermanent(ctx, id);
  };
  switch (effect.op) {
    case 'redirectDamageThisTurn': {
      const chosen =
        effect.target !== undefined
          ? permanentAt(effect.target)
          : effect.choose === undefined
            ? undefined
            : yield* chooseCard<EnginePermanent>(ctx, {
                player: controller.id,
                prompt: `${source.name}: choose a permanent to be dealt the damage`,
                cards: tools.matching(effect.choose),
                type: 'choosePermanent',
                verb: 'Choose',
              });
      if (chosen === undefined || chosen === null) return;
      (ctx.state.damageRedirections ??= []).push({
        id: `redirect-${ctx.state.nextObjectNum++}`,
        source: source.name,
        sourceCardId: source.cardId as CardId,
        playerId: controller.id,
        covers: effect.covers,
        toId: chosen.id,
      });
      emit(ctx, 'damageWillBeRedirected', {
        source: source.name,
        target: chosen.name,
        targetCardId: chosen.cardId,
      });
      return;
    }
    case 'gambleNextDamage': {
      const sourceObjectId = yield* chooseDamageSource(ctx, controller.id, source, undefined, true);
      const won = yield* flipCoin(ctx, source, controller);
      emit(ctx, 'coinFlip', { player: controller.id, source: source.name, won }, controller.id);
      if (sourceObjectId === null) return;
      (ctx.state.gambledDamage ??= []).push({
        id: `gamble-${ctx.state.nextObjectNum++}`,
        source: source.name,
        sourceObjectId,
        won,
      });
      return;
    }
    case 'eachPlayerReturnsFromGraveyard': {
      const returning: EngineCardObject[] = [];
      for (const id of playersInTurnOrderFrom(ctx, controller.id)) {
        const player = playerById(ctx, id);
        if (player.hasLost) continue;
        returning.push(
          ...(yield* pickAnyNumber<EngineCardObject>(
            ctx,
            id,
            (chosen) =>
              chosen.length >= effect.most
                ? []
                : player.graveyard.filter((card) => !chosen.includes(card)),
            {
              prompt: `${source.name}: return up to ${effect.most} cards from your graveyard to your hand`,
              type: 'returnToHand',
              verb: 'Return',
              done: 'Return no more',
            },
          )),
        );
      }
      yield* moveObjects(ctx, returning, { zone: 'hand' });
      return;
    }
    case 'temptWithCopies': {
      const id = tools.target(effect.target);
      const spell = ctx.state.stack.find((entry) => entry.id === id);
      if (spell === undefined) return;
      let copies = 1;
      for (const opponent of othersInTurnOrder(ctx, controller.id)) {
        const accepts = yield* yesOrNo(
          ctx,
          source,
          opponent,
          `copy ${spell.description}? ${controller.id} gets another copy if you do.`,
          'Copy it',
          "Don't copy it",
        );
        if (!accepts) continue;
        copies += 1;
        yield* tools.copy(spell, opponent);
      }
      for (let i = 0; i < copies; i++) yield* tools.copy(spell, controller.id);
      return;
    }
    case 'bidLifeToCounter': {
      const id = tools.target(effect.target);
      const spell = ctx.state.stack.find((entry) => entry.id === id);
      if (spell === undefined) return;
      const { winner, bid } = yield* bidLife(ctx, source, controller.id, spell.controllerId);
      loseLife(ctx, playerById(ctx, winner), bid);
      if (winner === controller.id) yield* tools.counter(spell.id);
      return;
    }
    case 'chooseVotesThisTurn':
      ctx.state.voteChooser = controller.id;
      emit(ctx, 'choosesVotes', { source: source.name, player: controller.id }, controller.id);
      return;
    case 'packStrike': {
      const pack = tools.matching(effect.selector).filter((perm) => !perm.tapped);
      for (const perm of pack) {
        perm.tapped = true;
        queueTriggersForObject(ctx, 'becomesTapped', perm);
      }
      const target = permanentAt(effect.target);
      if (target === undefined) return;
      for (const perm of pack)
        yield* dealDamageToObject(ctx, permanentSource(perm), target.id, powerOf(ctx, perm));
      yield* strikeBack(
        ctx,
        source,
        target,
        pack.filter((perm) => findPermanent(ctx, perm.id) !== undefined),
      );
      return;
    }
    case 'eachDealsPowerTo': {
      const target = permanentAt(effect.target);
      if (target === undefined) return;
      for (const perm of tools.matching(effect.selector))
        yield* dealDamageToObject(ctx, permanentSource(perm), target.id, powerOf(ctx, perm));
      return;
    }
    case 'flickerHostWithAuras': {
      const hostId = tools.hostId();
      const host = ctx.state.battlefield.find((perm) => perm.id === hostId);
      if (host === undefined) return;
      const auras = ctx.state.battlefield.filter(
        (perm) =>
          perm.attachedTo === host.id &&
          computeCharacteristics(ctx, perm).subtypes.includes('Aura'),
      );
      for (const perm of [host, ...auras])
        emit(ctx, 'exile', { target: perm.name, source: source.name });
      const [exiledHost, ...exiledAuras] = yield* movePermanentsTogether(ctx, [host, ...auras], {
        zone: 'exile',
      });
      if (exiledHost?.zone !== 'exile') return;
      ctx.state.delayedTriggers.push({
        id: `dt-${ctx.state.nextObjectNum++}`,
        sourceCardId: source.cardId as CardId,
        sourceOracleId: source.oracleId as OracleId,
        controllerId: source.controllerId,
        when: 'endStep',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'returnHostWithAuras',
              hostId: exiledHost.id,
              auraIds: exiledAuras.flatMap((card) => (card?.zone === 'exile' ? [card.id] : [])),
            },
          ],
          description: `Return ${host.name} and the Auras exiled with it`,
        },
        expiry: 'onFire',
      });
      return;
    }
    case 'returnHostWithAuras': {
      const card = ctx.state.exile.find((entry) => entry.id === effect.hostId);
      if (card === undefined) return;
      const host = yield* moveObject(ctx, card, {
        zone: 'battlefield',
        controllerId: card.ownerId,
      });
      if (host?.zone !== 'battlefield') return;
      for (const auraId of effect.auraIds) {
        const aura = ctx.state.exile.find((entry) => entry.id === auraId);
        // An Aura that can't enchant the creature stays in exile (CR 303.4i): moveObject sees to it.
        if (aura !== undefined)
          yield* moveObject(ctx, aura, {
            zone: 'battlefield',
            controllerId: aura.ownerId,
            attachedTo: host.id,
          });
      }
      return;
    }
    case 'targetToOwnersLibraryEnd': {
      const target = permanentAt(effect.target);
      const id = tools.target(effect.target);
      if (target !== undefined) yield* returnToOwnerLibraryChoices(ctx, source.name, [target]);
      else if (id !== null) yield* spellOrCardToLibraryEnd(ctx, source, id);
      return;
    }
    case 'attackedOnlyByUntilYourTurn':
      (ctx.state.attackedOnlyBy ??= []).push({
        playerId: controller.id,
        sourceCardId: source.cardId as CardId,
        attackers: effect.attackers,
        expires: {
          kind: 'untilNextTurn',
          playerId: controller.id,
          setTurn: ctx.state.turnNumber,
        },
      });
      emit(ctx, 'attackersLimited', { source: source.name, player: controller.id }, controller.id);
      return;
  }
}
