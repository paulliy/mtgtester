/**
 * Processes a player repeats until something stops them ("You may repeat this process any number of
 * times", Ad Nauseam), rad counters (CR 122.1i, 728), and choices every affected player makes about
 * their own permanents or spells (Killing Wave, Chain of Vapor).
 */
import type { PlayerId } from '@mtg/shared';
import type { Effect } from '../cards/ability';
import { resolveCondition } from '../cards/condition';
import { isPermanentCard } from '../cards/definition';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption, playerOption } from '../present';
import {
  createTokenGroups,
  moveObject,
  movePermanentsToGraveyard,
  spellManaValue,
  notePutsCounters,
} from '../state/objects';
import { playerLifeLocked } from '../state/phasing';
import {
  effectivePT,
  findPermanent,
  getDefByOracleId,
  isCreaturePermanent,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { permanentManaValue } from '../targets/legality';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import { exileUntilTakenOrNamesakes, payLifeToLookDeeper } from './instant-acts';
import { revealCard } from './library-reveal';
import {
  combatDamageTraits,
  dealDamageToCreature,
  dealDamageToObject,
  drawCards,
  loseLife,
  millBatch,
  payLife,
  permanentSource,
  type EffectSource,
} from './resolve';

function* asks(player: PlayerId, prompt: string, yes: string, no: string): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: [
      plainOption({ type: 'accept', description: yes, verb: yes, role: 'affirm' }),
      plainOption({ type: 'decline', description: no, verb: no, role: 'decline' }),
    ],
  };
  return answer.index === 0;
}

const definitionOf = (ctx: GameContext, card: EngineCardObject) =>
  getDefByOracleId(ctx, card.oracleId, card.name);
const manaValueOf = (ctx: GameContext, card: EngineCardObject): number =>
  spellManaValue(definitionOf(ctx, card), undefined);

/** One loop of library or hand cards, repeated as its card says. */
export function* repeatProcess(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  loop: Extract<Effect, { op: 'repeatProcess' }>['loop'],
): GameGen<void> {
  switch (loop) {
    case 'exileUntilTakenOrNamesakes':
      yield* exileUntilTakenOrNamesakes(ctx, source, player);
      return;
    case 'payLifeToLookDeeper':
      yield* payLifeToLookDeeper(ctx, source, player);
      return;
    // Ad Nauseam: life may go to 0 or less while the process repeats (CR 704.3).
    case 'revealToHandLosingLife':
      do {
        const top = player.library[0];
        if (top === undefined) return;
        revealCard(ctx, player.id, top);
        const manaValue = manaValueOf(ctx, top);
        yield* moveObject(ctx, top, { zone: 'hand' });
        loseLife(ctx, player, manaValue);
      } while (
        player.library.length > 0 &&
        (yield* asks(
          player.id,
          `${source.name}: repeat this process? You have ${player.life} life.`,
          'Repeat',
          'Stop',
        ))
      );
      return;
    // Primal Surge: a card that isn't put onto the battlefield stays exiled and ends the process.
    case 'exilePuttingPermanents':
      for (;;) {
        const top = player.library[0];
        if (top === undefined) return;
        const exiled = yield* moveObject(ctx, top, { zone: 'exile' });
        if (exiled?.zone !== 'exile') return;
        const card = exiled as EngineCardObject;
        if (
          !isPermanentCard(definitionOf(ctx, card)) ||
          !(yield* asks(
            player.id,
            `${source.name}: put ${card.name} onto the battlefield?`,
            'Put it onto the battlefield',
            'Leave it in exile',
          ))
        )
          return;
        const entered = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: player.id,
        });
        if (entered?.zone !== 'battlefield') return;
      }
    // Demonlord Belzenlok: the damage is dealt once, after the last repetition.
    case 'exileNonlandToHand': {
      let taken = 0;
      for (;;) {
        let hit: EngineCardObject | undefined;
        while (hit === undefined) {
          const top = player.library[0];
          if (top === undefined) break;
          const exiled = yield* moveObject(ctx, top, { zone: 'exile' });
          if (exiled?.zone !== 'exile') break;
          const card = exiled as EngineCardObject;
          if (!definitionOf(ctx, card).types.includes('Land')) hit = card;
        }
        if (hit === undefined) break;
        const manaValue = manaValueOf(ctx, hit);
        const moved = yield* moveObject(ctx, hit, { zone: 'hand' });
        if (moved?.zone === 'hand') taken++;
        if (manaValue < 4) break;
      }
      if (taken > 0) yield* dealDamageToObject(ctx, source, player.id, taken);
      return;
    }
    // Cultivator Colossus.
    case 'landThenDraw':
      for (;;) {
        const land = yield* chooseCard<EngineCardObject>(ctx, {
          player: player.id,
          prompt: `${source.name}: you may put a land card from your hand onto the battlefield tapped`,
          cards: player.hand.filter((card) => definitionOf(ctx, card).types.includes('Land')),
          type: 'putOntoBattlefield',
          verb: 'Put onto battlefield',
          decline: { type: 'decline', description: "Don't put a land", verb: 'Decline' },
        });
        if (land === null) return;
        const entered = yield* moveObject(ctx, land, {
          zone: 'battlefield',
          controllerId: player.id,
          entersTapped: true,
        });
        if (entered?.zone !== 'battlefield') return;
        yield* drawCards(ctx, player, 1);
      }
  }
}

/** Give each of `players` that many counters of a kind that has no rules field of its own. */
export function givePlayerCounters(
  ctx: GameContext,
  source: EffectSource,
  players: readonly EnginePlayerState[],
  counter: string,
  count: number,
): void {
  if (count <= 0) return;
  for (const player of players) {
    const counters = (player.counters ??= {});
    counters[counter] = (counters[counter] ?? 0) + count;
    notePutsCounters(ctx, source.controllerId as PlayerId, player.id, count);
    emit(
      ctx,
      'counters',
      {
        source: source.name,
        target: player.id,
        counter,
        added: count,
        total: counters[counter],
      },
      source.controllerId,
    );
  }
}

/**
 * Rad counters' own triggered ability (CR 728.1): mill that many cards, then lose 1 life and
 * remove one rad counter for each nonland card milled this way.
 */
export function* radiation(ctx: GameContext, player: EnginePlayerState): GameGen<void> {
  let nonland = 0;
  for (const card of millBatch(ctx, player, player.counters?.['rad'] ?? 0)) {
    if (!definitionOf(ctx, card).types.includes('Land')) nonland++;
    yield* moveObject(ctx, card, { zone: 'graveyard' });
    emit(ctx, 'mill', { player: player.id, cardId: card.cardId, name: card.name }, player.id);
  }
  for (let i = 0; i < nonland; i++) {
    loseLife(ctx, player, 1);
    const counters = (player.counters ??= {});
    counters['rad'] = Math.max(0, (counters['rad'] ?? 0) - 1);
  }
}

/**
 * "For each creature, its controller sacrifices it unless they pay X life" (Killing Wave): every
 * player decides about each of their creatures in turn order, then the life is paid and the rest
 * are sacrificed together (CR 101.4).
 */
export function* sacrificeEachUnlessLifePaid(
  ctx: GameContext,
  source: EffectSource,
  amount: number,
): GameGen<void> {
  const given: EnginePermanent[] = [];
  const payments: [EnginePlayerState, number][] = [];
  for (const player of playersInApnapOrder(ctx)) {
    let owed = 0;
    for (const creature of ctx.state.battlefield) {
      if (creature.controllerId !== player.id || !isCreaturePermanent(ctx, creature)) continue;
      const affordable =
        amount === 0 || (player.life >= owed + amount && !playerLifeLocked(ctx, player.id));
      if (
        affordable &&
        (yield* asks(
          player.id,
          `${source.name}: pay ${amount} life, or sacrifice ${creature.name}?`,
          `Pay ${amount} life`,
          `Sacrifice ${creature.name}`,
        ))
      )
        owed += amount;
      else given.push(creature);
    }
    payments.push([player, owed]);
  }
  for (const [player, owed] of payments) payLife(ctx, player, owed);
  yield* movePermanentsToGraveyard(ctx, given, 'sacrifice');
}

/** Mana Clash: both players flip until both coins come up heads on the same flip (CR 705.1). */
export function* flipUntilBothHeads(
  ctx: GameContext,
  source: EffectSource,
  players: readonly EnginePlayerState[],
): GameGen<void> {
  for (;;) {
    const tails = players.filter((player) => {
      const heads = ctx.rng.nextInt(2) === 0;
      emit(ctx, 'coinFlip', { player: player.id, source: source.name, won: heads }, player.id);
      return !heads;
    });
    if (tails.length === 0) return;
    for (const player of tails) yield* dealDamageToObject(ctx, source, player.id, 1);
  }
}

/** Whether `player` takes the "may copy this spell" offer of a Chain, its price paid. */
export function* acceptsChain(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  price: Pick<Extract<Effect, { op: 'mayCopyThisSpell' }>, 'cost' | 'sacrificeLand'>,
): GameGen<boolean> {
  if (price.sacrificeLand === true) {
    const land = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: you may sacrifice a land to copy this spell`,
      cards: ctx.state.battlefield.filter(
        (perm) =>
          perm.controllerId === player.id &&
          computeCharacteristics(ctx, perm).types.includes('Land'),
      ),
      type: 'sacrifice',
      verb: 'Sacrifice',
      decline: { type: 'decline', description: "Don't sacrifice a land", verb: 'Decline' },
    });
    if (land === null) return false;
    yield* movePermanentsToGraveyard(ctx, [land], 'sacrifice');
  }
  if (
    price.cost !== undefined &&
    !(yield* resolveCondition(
      ctx,
      { kind: 'mayPayMana', cost: price.cost },
      { cardId: source.cardId, controllerId: player.id },
      source.name,
    ))
  )
    return false;
  return yield* asks(
    player.id,
    `${source.name}: copy this spell?`,
    'Copy this spell',
    "Don't copy it",
  );
}

/** "Choose an opponent. If that player has more cards in hand than you, draw …" (Sandstone Oracle). */
export function* drawUpToOpponentsHand(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const opponents = opponentsOf(ctx, player.id);
  let opponent = opponents[0];
  if (opponents.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: choose an opponent`,
      options: opponents.map(({ id }) =>
        playerOption(id, id, {
          type: 'choosePlayer',
          description: id,
          payload: id,
          verb: 'Choose',
        }),
      ),
    };
    opponent = opponents[outcome.index];
  }
  if (opponent !== undefined)
    yield* drawCards(ctx, player, Math.max(0, opponent.hand.length - player.hand.length));
}

/** The mana value of a commander `player` owns on the battlefield or in the command zone. */
export function* commanderManaValue(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  greatest: boolean,
): GameGen<number> {
  const commanders = [
    ...ctx.state.battlefield.filter((perm) => perm.isCommander && perm.ownerId === player.id),
    ...player.commandZone.filter((card) => card.isCommander),
  ];
  const valueOf = (card: EngineCardObject | EnginePermanent): number =>
    'controllerId' in card && card.zone === 'battlefield'
      ? permanentManaValue(ctx, card as EnginePermanent)
      : manaValueOf(ctx, card as EngineCardObject);
  if (greatest || commanders.length < 2) return Math.max(0, ...commanders.map(valueOf));
  const chosen = yield* chooseCard<EngineCardObject | EnginePermanent>(ctx, {
    player: player.id,
    prompt: `${source.name}: choose a commander you own`,
    cards: commanders,
    type: 'chooseCard',
    verb: 'Choose',
  });
  return chosen === null ? 0 : valueOf(chosen);
}

/** Two creatures you control, and the difference between their powers (Spry and Mighty). */
export function* choosePair(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<{ pair: EnginePermanent[]; difference: number }> {
  const creatures = ctx.state.battlefield.filter(
    (perm) => perm.controllerId === player.id && isCreaturePermanent(ctx, perm),
  );
  const pair: EnginePermanent[] = [];
  if (creatures.length < 2) return { pair, difference: 0 };
  while (pair.length < 2) {
    const chosen = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: choose two creatures you control (${pair.length + 1} of 2)`,
      cards: creatures.filter((perm) => !pair.includes(perm)),
      type: 'chooseCard',
      verb: 'Choose',
    });
    if (chosen === null) return { pair: [], difference: 0 };
    pair.push(chosen);
  }
  const [a, b] = pair.map((perm) => effectivePT(ctx, perm).power) as [number, number];
  return { pair, difference: Math.abs(a - b) };
}

/**
 * "For each creature your opponents control, create a … token. Each of those tokens fights a
 * different one of those creatures." (Ezuri's Predation): any extra tokens fight nothing.
 */
export function* tokensFightEach(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'tokensFightEach' }>,
): GameGen<EnginePermanent[]> {
  const foes = ctx.state.battlefield.filter(
    (perm) => perm.controllerId !== source.controllerId && isCreaturePermanent(ctx, perm),
  );
  const tokens = yield* createTokenGroups(ctx, [
    { id: source.controllerId, tokens: [{ spec: effect.spec, count: foes.length }] },
  ]);
  const left = [...tokens];
  const fights: [EnginePermanent, EnginePermanent][] = [];
  for (const foe of foes) {
    const token = left.shift();
    if (token === undefined || findPermanent(ctx, foe.id) === undefined) continue;
    fights.push([token, foe]);
  }
  // Every fight's damage is dealt at once: powers and traits are read before any (CR 701.14d).
  const hits = fights.flatMap(([a, b]) =>
    (
      [
        [a, b],
        [b, a],
      ] as const
    ).map(([from, to]) => ({
      from: permanentSource(from),
      to,
      power: effectivePT(ctx, from).power,
      traits: combatDamageTraits(ctx, from),
    })),
  );
  for (const { from, to, power, traits } of hits)
    yield* dealDamageToCreature(ctx, from, to, power, {
      combat: false,
      sourceHasDeathtouch: traits.deathtouch,
      sourceHasLifelink: traits.lifelink,
      sourceHasInfect: traits.infect,
      sourceTraits: traits,
    });
  return tokens;
}
