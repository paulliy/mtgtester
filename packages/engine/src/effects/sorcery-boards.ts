/**
 * What one-off sorceries do to the board as a whole procedure: cards returned or searched out with a
 * twist (Command the Dreadhorde, Verdant Mastery), energy spent on what it buys (Wrath of the
 * Skies), extra combats (World at War), and a board borrowed, burned, copied or voted on.
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { allOf, anyOf, ofType, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { pickOf, plainOption } from '../present';
import {
  attachPermanent,
  changeController,
  createTokenGroups,
  enchantableHosts,
  moveObject,
  moveObjects,
  movePermanentsToGraveyard,
  movePermanentsTogether,
  playerById,
  tokenSpecCopying,
  noteUnattached,
} from '../state/objects';
import { getDefByOracleId, canBeSacrificed, opponentsOf } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { permanentManaValue } from '../targets/legality';
import { playersInTurnOrderFrom } from '../targets/per-player';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { watchDamage } from './instant-trades';
import { bottomCards, revealCard } from './library-reveal';
import {
  addCounterPlacements,
  creatureTypesOf,
  dealDamageToObject,
  destroySimultaneously,
  drawCards,
  findCardInAnyGraveyard,
  gainLife,
  loseLife,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import {
  BASIC_LAND,
  borrow,
  enterTogether,
  findLands,
  typesOf,
  type ActTools,
} from './sorcery-acts';
import { atNextEndStep, change } from './sorcery-casts';
import { findCard } from './sorcery-games';
import {
  ask,
  cardMatches,
  chooseAny,
  choosePlayerOf,
  creaturesOf,
  inExile,
  livingPlayer,
  manaValueOf,
} from './trigger-gambits';
import { castVotes, finishVoting } from './votes';

/** Effects this module carries out. */
export type SorceryBoardEffect = Extract<
  Effect,
  {
    op:
      | 'returnThenAttach'
      | 'payEnergyToReturn'
      | 'damageYouByManaValues'
      | 'returnWithSharedCounters'
      | 'landAndKindFromTop'
      | 'putCreatureWithBonus'
      | 'searchThenIfCheaper'
      | 'searchBasicToAnimate'
      | 'splitFoundBasics'
      | 'chosenOpponentDoes'
      | 'destroyThenReveal'
      | 'limitSpellsThisTurn'
      | 'payEnergyToSpare'
      | 'payEnergyToDestroy'
      | 'tapThenStunForEnergy'
      | 'sacrificeLandsForCards'
      | 'combatAfterSecondMain'
      | 'combatForChosen'
      | 'borrowAllCreatures'
      | 'burnPlayerAndCreatures'
      | 'damageThenOnDeath'
      | 'burnAndUnmake'
      | 'winOrReturnSeventh'
      | 'lendEquipment'
      | 'detachEquipment'
      | 'redistributeLife'
      | 'banSpellTypes'
      | 'exileAllButConvokedKinds'
      | 'basePtPerSpellCard'
      | 'animateWithCounters'
      | 'destroyThenBorrowCopies'
      | 'manifestDreadTimes'
      | 'humbledOrCopied'
      | 'timeOrMoney';
  }
>;

type Of<Op extends SorceryBoardEffect['op']> = Extract<Effect, { op: Op }>;

const CREATURE = ofType('Creature');
const LAND = ofType('Land');

const permanentsWith = (ctx: GameContext, ids: readonly string[]): EnginePermanent[] =>
  ctx.state.battlefield.filter((perm) => ids.includes(perm.id));

const matching = (ctx: GameContext, source: EffectSource, filter: Selector): EnginePermanent[] =>
  ctx.state.battlefield.filter((perm) => matchesSelector(ctx, perm, filter, source));

/** The chosen cards still in a graveyard. */
const graveyardCards = (ctx: GameContext, ids: readonly ObjectId[]): EngineCardObject[] =>
  ids.flatMap((id) => {
    const card = findCardInAnyGraveyard(ctx, id);
    return card === undefined ? [] : [card];
  });

const onBattlefield = (moved: readonly ({ zone: string } | null)[]): EnginePermanent[] =>
  moved.flatMap((one) => (one?.zone === 'battlefield' ? [one as unknown as EnginePermanent] : []));

function* putCounters(
  ctx: GameContext,
  source: EffectSource,
  perms: readonly EnginePermanent[],
  counter: string,
  count: number,
): GameGen<void> {
  if (count > 0 && perms.length > 0)
    yield* addCounterPlacements(
      ctx,
      source,
      perms.map((perm) => ({ perm, counter, count, placingPlayerId: source.controllerId })),
    );
}

/** Any amount of {E} from `least` up, or 0 when they decline or can't. */
function* mayPayEnergy(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  why: string,
  least = 1,
  most = player.energy,
): GameGen<number> {
  const amounts = Array.from(
    { length: Math.max(0, Math.min(most, player.energy) - least + 1) },
    (_, n) => least + n,
  );
  if (amounts.length === 0) return 0;
  const answer = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: ${why}`,
    options: [
      plainOption({ type: 'decline', description: 'Pay no energy', verb: 'Decline' }),
      ...amounts.map((n) => ({ type: 'payEnergy', description: `Pay ${n} energy` })),
    ],
  };
  const paid = amounts[answer.index - 1] ?? 0;
  if (paid > 0) {
    player.energy -= paid;
    emit(ctx, 'energy', { amount: -paid, total: player.energy }, player.id);
  }
  return paid;
}

/** Unfinished Business: an Aura that can't enchant the creature stays in the graveyard. */
function* returnThenAttach(
  ctx: GameContext,
  player: EnginePlayerState,
  effect: Of<'returnThenAttach'>,
  tools: ActTools,
): GameGen<void> {
  const target = tools.ref(effect.target);
  const attachments = graveyardCards(ctx, tools.chosen(effect.targetSlot));
  const [host] = onBattlefield(
    yield* moveObjects(ctx, graveyardCards(ctx, target === null ? [] : [target as ObjectId]), {
      zone: 'battlefield',
      controllerId: player.id,
    }),
  );
  const isAura = (card: EngineCardObject): boolean =>
    getDefByOracleId(ctx, card.oracleId, card.name).subtypes.includes('Aura');
  const entered = yield* enterTogether(
    ctx,
    attachments.flatMap((card) => {
      if (!isAura(card)) return [{ card, controllerId: player.id }];
      const def = getDefByOracleId(ctx, card.oracleId, card.name);
      return host !== undefined &&
        enchantableHosts(ctx, def, player.id, card.cardId).includes(host.id)
        ? [{ card, controllerId: player.id, attachedTo: host.id }]
        : [];
    }),
  );
  if (host !== undefined)
    for (const perm of entered) if (perm.attachedTo !== host.id) attachPermanent(ctx, perm, host);
}

/** Tune Up's cousin with a price: Jolted Awake. */
function* payEnergyToReturn(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  ids: readonly ObjectId[],
): GameGen<void> {
  const [card] = graveyardCards(ctx, ids);
  if (card === undefined) return;
  const price = manaValueOf(ctx, card);
  if (player.energy < price) return;
  const answer = yield* ask(
    player.id,
    `${source.name}: pay ${price} energy to return ${card.name} to the battlefield?`,
    [`Pay ${price} energy`, "Don't pay"],
  );
  if (answer !== 0) return;
  if (price > 0) {
    player.energy -= price;
    emit(ctx, 'energy', { amount: -price, total: player.energy }, player.id);
  }
  yield* moveObjects(ctx, [card], { zone: 'battlefield', controllerId: player.id });
}

/** Call of the Death-Dweller: each counter goes on one of the creatures returned. */
function* returnWithSharedCounters(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Of<'returnWithSharedCounters'>,
  tools: ActTools,
): GameGen<void> {
  const back = onBattlefield(
    yield* moveObjects(ctx, graveyardCards(ctx, tools.chosen(effect.targetSlot)), {
      zone: 'battlefield',
      controllerId: player.id,
    }),
  );
  for (const counter of effect.counters) {
    const perm = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: put a ${counter} counter on which of them?`,
      cards: back.filter((one) => ctx.state.battlefield.includes(one)),
      type: 'putCounters',
      verb: 'Choose',
    });
    if (perm !== null) yield* putCounters(ctx, source, [perm], counter, 1);
  }
}

/** Bounty of Skemfar. */
function* landAndKindFromTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Of<'landAndKindFromTop'>,
): GameGen<void> {
  const top = player.library.slice(0, effect.count);
  for (const card of top) revealCard(ctx, player.id, card);
  const land = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: put a land card onto the battlefield tapped?`,
    cards: top.filter((card) => cardMatches(ctx, source, card, LAND)),
    type: 'pickCard',
    verb: 'Put onto the battlefield',
    decline: { type: 'decline', description: 'Put no land', verb: 'Decline' },
  });
  const other = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: put a card into your hand?`,
    cards: top.filter(
      (card) => card !== land && cardMatches(ctx, source, card, effect.kinds[0] as Selector),
    ),
    type: 'pickCard',
    verb: 'Put into hand',
    decline: { type: 'decline', description: 'Put none into your hand', verb: 'Decline' },
  });
  if (land !== null)
    yield* enterTogether(ctx, [{ card: land, controllerId: player.id, tapped: true }]);
  if (other !== null) yield* moveObject(ctx, other, { zone: 'hand' });
  yield* bottomCards(
    ctx,
    top.filter((card) => player.library.includes(card)),
  );
}

/** Turntimber Symbiosis. */
function* putCreatureWithBonus(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Of<'putCreatureWithBonus'>,
): GameGen<void> {
  const top = player.library.slice(0, effect.count);
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: put a creature card onto the battlefield?`,
    cards: top.filter((one) => cardMatches(ctx, source, one, CREATURE)),
    type: 'pickCard',
    verb: 'Put onto the battlefield',
    decline: { type: 'decline', description: 'Put none of them', verb: 'Decline' },
  });
  if (card !== null)
    yield* moveObjects(ctx, [card], {
      zone: 'battlefield',
      controllerId: player.id,
      ...(manaValueOf(ctx, card) <= effect.bonusUpTo
        ? { withCounters: { '+1/+1': effect.counterCount } }
        : {}),
    });
  yield* bottomCards(
    ctx,
    top.filter((one) => player.library.includes(one)),
  );
}

/** Verdant Mastery. */
function* splitFoundBasics(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Of<'splitFoundBasics'>,
): GameGen<void> {
  const found = yield* findLands(ctx, source, player, BASIC_LAND, effect.count);
  for (const card of found) revealCard(ctx, player.id, card);
  const entering: { card: EngineCardObject; controllerId: PlayerId; tapped: true }[] = [];
  const left = (): EngineCardObject[] =>
    found.filter((card) => !entering.some((one) => one.card === card));
  const place = function* (who: EnginePlayerState, whose: string): GameGen<void> {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: put which land onto the battlefield tapped under ${whose} control?`,
      cards: left(),
      type: 'pickCard',
      verb: 'Put onto the battlefield',
    });
    if (card !== null) entering.push({ card, controllerId: who.id, tapped: true });
  };
  if (effect.oneTheirs === true && found.length > 0) {
    const rival = yield* choosePlayerOf(
      player.id,
      `${source.name}: choose the opponent who gets a land`,
      opponentsOf(ctx, player.id),
    );
    if (rival !== undefined) yield* place(rival, `${rival.id}'s`);
  }
  for (let n = 0; n < effect.yours; n++) if (left().length > 0) yield* place(player, 'your');
  const rest = left();
  yield* enterTogether(ctx, entering);
  yield* moveObjects(ctx, rest, { zone: 'hand' });
  shuffleLibrary(ctx, player);
}

/** Indomitable Creativity: each controller digs once for each permanent of theirs destroyed. */
function* destroyThenReveal(
  ctx: GameContext,
  source: EffectSource,
  effect: Of<'destroyThenReveal'>,
  tools: ActTools,
): GameGen<void> {
  const gone = yield* destroySimultaneously(
    ctx,
    source,
    permanentsWith(ctx, tools.chosen(effect.targetSlot)),
    false,
  );
  const entering: { card: EngineCardObject; controllerId: PlayerId }[] = [];
  const diggers = new Set<EnginePlayerState>();
  for (const { controllerId } of gone) {
    const owner = livingPlayer(ctx, controllerId);
    if (owner === undefined) continue;
    diggers.add(owner);
    for (const card of owner.library) {
      revealCard(ctx, owner.id, card);
      if (!cardMatches(ctx, source, card, effect.until)) continue;
      for (const exiled of inExile(ctx, [yield* moveObject(ctx, card, { zone: 'exile' })]))
        entering.push({ card: exiled, controllerId: owner.id });
      break;
    }
  }
  yield* enterTogether(ctx, entering);
  for (const owner of diggers) shuffleLibrary(ctx, owner);
}

/** Suppression Ray. */
function* tapThenStunForEnergy(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Of<'tapThenStunForEnergy'>,
  tools: ActTools,
): GameGen<void> {
  const untapped = new Set(
    ctx.state.battlefield.filter((perm) => !perm.tapped).map((perm) => perm.id),
  );
  yield* tools.run(effect.tapThem);
  const tapped = ctx.state.battlefield.filter((perm) => perm.tapped && untapped.has(perm.id));
  const paid = yield* mayPayEnergy(
    ctx,
    source,
    player,
    'pay energy to put stun counters on up to that many of them?',
  );
  if (paid === 0) return;
  const stunned = yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: put a stun counter on up to ${paid} of them`,
    cards: tapped,
    type: 'putCounters',
    verb: 'Stun',
    done: 'Stun no more',
    most: paid,
  });
  yield* putCounters(ctx, source, stunned, 'stun', 1);
}

/** Nahiri's Lithoforming. */
function* sacrificeLandsForCards(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const chosen: EnginePermanent[] = [];
  while (chosen.length < count) {
    const land: EnginePermanent | null = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: sacrifice a land${pickOf(chosen.length, count)}`,
      cards: ctx.state.battlefield.filter(
        (perm) =>
          perm.controllerId === player.id &&
          !chosen.includes(perm) &&
          typesOf(ctx, perm).includes('Land') &&
          canBeSacrificed(ctx, perm),
      ),
      type: 'sacrifice',
      verb: 'Sacrifice',
    });
    if (land === null) break;
    chosen.push(land);
  }
  yield* movePermanentsToGraveyard(ctx, chosen, 'sacrifice');
  yield* drawCards(ctx, player, chosen.length);
}

const extraCombat = (ctx: GameContext, source: EffectSource) => ({
  id: `ec-${ctx.state.nextObjectNum++}`,
  controllerId: source.controllerId,
  sourceCardId: source.cardId,
  sourceOracleId: source.oracleId as never,
  sourceName: source.name,
});

/** Last Night Together. */
function combatForChosen(
  ctx: GameContext,
  source: EffectSource,
  objectIds: readonly ObjectId[],
): void {
  // "After this main phase": cast at any other time, no main phase is being run.
  if (ctx.state.phase !== 'precombatMain' && ctx.state.phase !== 'postcombatMain') return;
  const extra = { ...extraCombat(ctx, source), after: ctx.state.phase };
  ctx.state.extraCombats.unshift(extra);
  (ctx.state.attackRequirements ??= []).push({
    id: `ar-${ctx.state.nextObjectNum++}`,
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    affects: { kind: 'selector', selector: CREATURE },
    requirements: [],
    restrictions: [{ kind: 'cantAttackExcept', objectIds: [...objectIds] }],
    expires: { kind: 'combat', combatId: extra.id },
  });
}

/** Call for Aid. */
function borrowAllCreatures(ctx: GameContext, source: EffectSource, lender: PlayerId): void {
  const creatures = creaturesOf(ctx, lender);
  borrow(ctx, source, creatures);
  for (const perm of creatures)
    perm.cantBeSacrificedBy = { playerId: source.controllerId, turn: ctx.state.turnNumber };
  (ctx.state.attackRequirements ??= []).push({
    id: `ar-${ctx.state.nextObjectNum++}`,
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    affects: {
      kind: 'selector',
      selector: allOf(CREATURE, { kind: 'controller', who: 'you' }),
    },
    requirements: [],
    restrictions: [{ kind: 'cantAttackPlayer', playerId: lender }],
    expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
  });
}

/** Lavalanche: a planeswalker's controller's creatures, not the planeswalker's own. */
function* burnPlayerAndCreatures(
  ctx: GameContext,
  source: EffectSource,
  target: string | null,
  amount: number,
): GameGen<void> {
  if (target === null || amount <= 0) return;
  const walker = ctx.state.battlefield.find((perm) => perm.id === target);
  const player = livingPlayer(ctx, walker?.controllerId ?? target);
  const creatures = player === undefined ? [] : creaturesOf(ctx, player.id);
  yield* dealDamageToObject(ctx, source, target as ObjectId, amount);
  for (const perm of creatures)
    if (perm.id !== target) yield* dealDamageToObject(ctx, source, perm.id, amount);
}

/** Ghired's Belligerence, Reckless Blaze: one trigger for each creature that dies (CR 603.7). */
function* damageThenOnDeath(
  ctx: GameContext,
  source: EffectSource,
  effect: Of<'damageThenOnDeath'>,
  tools: ActTools,
): GameGen<void> {
  const watch = watchDamage(ctx);
  yield* tools.run(effect.damageBy);
  const { permanents } = watch();
  for (const perm of permanentsWith(ctx, [...permanents])) {
    if (!typesOf(ctx, perm).includes('Creature')) continue;
    ctx.state.delayedTriggers.push({
      id: `dt-${ctx.state.nextObjectNum++}`,
      sourceCardId: source.cardId,
      sourceOracleId: source.oracleId as never,
      controllerId: source.controllerId,
      targetId: perm.cardId,
      targetObjectId: perm.id,
      when: 'dies',
      ability: {
        kind: 'triggered',
        targets: [],
        effects: effect.then,
        description: `${perm.name} was dealt damage this way and died`,
      },
      ...(effect.onlyYours === true ? { controlledByYou: true as const } : {}),
      expiry: 'cleanup',
    });
  }
}

/** Burn from Within. */
function* burnAndUnmake(
  ctx: GameContext,
  source: EffectSource,
  target: string | null,
  amount: number,
): GameGen<void> {
  if (target === null || amount <= 0) return;
  const watch = watchDamage(ctx);
  yield* dealDamageToObject(ctx, source, target as ObjectId, amount);
  const burned = permanentsWith(ctx, [...watch().permanents]).filter((perm) =>
    typesOf(ctx, perm).includes('Creature'),
  );
  change(ctx, source, burned, [{ op: { layer: 6, removeKeywords: ['indestructible'] } }]);
  for (const perm of burned) perm.exileIfWouldDieTurn = ctx.state.turnNumber;
}

/** Approach of the Second Sun. A copy of the spell wasn't cast, and has no card to put back. */
function* winOrReturnSeventh(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  life: number,
  tools: ActTools,
): GameGen<void> {
  const spell = source.resolvingStackObject;
  const name = getDefByOracleId(ctx, source.oracleId, source.name).name;
  const times = player.spellsCastThisGame?.[name] ?? 0;
  if (spell?.card?.castFromZone === 'hand' && times > 1) {
    yield* tools.run([{ op: 'winGame' }]);
    return;
  }
  if (spell?.kind === 'spell' && spell.card !== null) {
    const card = spell.card;
    spell.card = null;
    yield* moveObject(ctx, card, { zone: 'library', libraryCardsAbove: 6 });
  }
  yield* gainLife(ctx, player, life);
}

/** Unexpected Request. */
function* lendEquipment(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  target: string | null,
): GameGen<void> {
  const host = ctx.state.battlefield.find((perm) => perm.id === target);
  if (host === undefined) return;
  const equipment = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: attach an Equipment you control to ${host.name}?`,
    cards: ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === player.id &&
        computeCharacteristics(ctx, perm).subtypes.includes('Equipment'),
    ),
    type: 'attachEquipment',
    verb: 'Attach',
    decline: { type: 'decline', description: 'Attach nothing', verb: 'Decline' },
  });
  if (equipment === null || !attachPermanent(ctx, equipment, host)) return;
  atNextEndStep(
    ctx,
    source,
    [{ op: 'detachEquipment', objectId: equipment.id }],
    `Unattach ${equipment.name}`,
  );
}

/** Reverse the Sands: every player ends with one of the old totals, each used once (CR 119.7). */
function* redistributeLife(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const players = playersInTurnOrderFrom(ctx, player.id).map((id) => playerById(ctx, id));
  const totals = players.map((one) => ({ from: one.id, life: one.life }));
  const given: { player: EnginePlayerState; life: number }[] = [];
  for (const one of players) {
    const answer =
      totals.length === 1
        ? 0
        : yield* ask(
            player.id,
            `${source.name}: which life total does ${one.id} get?`,
            totals.map(({ from, life }) => `${one.id} gets ${from}'s ${life} life`),
          );
    const [total] = totals.splice(answer, 1);
    if (total !== undefined) given.push({ player: one, life: total.life });
  }
  for (const { player: one, life } of given) {
    const change = life - one.life;
    if (change < 0) loseLife(ctx, one, -change);
    else if (change > 0) yield* gainLife(ctx, one, change);
  }
}

/** Everything Comes to Dust: the convoking creatures as they are now, or last were (CR 608.2h). */
function* exileAllButConvokedKinds(ctx: GameContext, source: EffectSource): GameGen<void> {
  const spell = source.resolvingStackObject?.card;
  const kinds = new Set([
    ...permanentsWith(ctx, spell?.convokedByIds ?? []).flatMap((perm) =>
      creatureTypesOf(ctx, perm),
    ),
    ...(spell?.departedConvokerSubtypes ?? []),
  ]);
  yield* movePermanentsTogether(
    ctx,
    ctx.state.battlefield.filter((perm) => {
      const types = typesOf(ctx, perm);
      return (
        types.includes('Artifact') ||
        types.includes('Enchantment') ||
        (types.includes('Creature') && !creatureTypesOf(ctx, perm).some((type) => kinds.has(type)))
      );
    }),
    { zone: 'exile' },
  );
}

/** Candlekeep Inspiration. */
function basePtPerSpellCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): void {
  const spell = anyOf(ofType('Instant'), ofType('Sorcery'));
  const n = [
    ...player.graveyard,
    ...ctx.state.exile.filter((card) => card.ownerId === player.id && card.isCardCopy !== true),
  ].filter(
    (card) =>
      card.exiledFaceDown !== true &&
      (cardMatches(ctx, source, card, spell) ||
        getDefByOracleId(ctx, card.oracleId, card.name).alternativeCasts?.some(
          (alt) => alt.kind === 'adventure',
        ) === true),
  ).length;
  const size = { kind: 'const', n } as const;
  change(ctx, source, creaturesOf(ctx, player.id), [
    { op: { layer: 7, sublayer: 'b', power: size, toughness: size } },
  ]);
}

/** Rise and Shine: they stay creatures. */
function* animateWithCounters(
  ctx: GameContext,
  source: EffectSource,
  effect: Of<'animateWithCounters'>,
  tools: ActTools,
): GameGen<void> {
  const target = effect.target === undefined ? null : tools.ref(effect.target);
  const artifacts =
    effect.selector === undefined
      ? permanentsWith(ctx, target === null ? [] : [target])
      : matching(ctx, source, effect.selector);
  const before = artifacts.filter((perm) => !typesOf(ctx, perm).includes('Creature'));
  const zero = { kind: 'const', n: 0 } as const;
  change(
    ctx,
    source,
    artifacts,
    [
      { op: { layer: 4, addTypes: ['Artifact', 'Creature'] } },
      { op: { layer: 7, sublayer: 'b', power: zero, toughness: zero } },
    ],
    true,
  );
  yield* putCounters(ctx, source, before, '+1/+1', effect.counterCount);
}

/** Red Sun's Twilight: each copy is of the artifact as it last was. */
function* destroyThenBorrowCopies(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  ids: readonly ObjectId[],
): GameGen<void> {
  const artifacts = permanentsWith(ctx, ids);
  const specs = new Map(artifacts.map((perm) => [perm.id, tokenSpecCopying(ctx, perm, false)]));
  const gone = yield* destroySimultaneously(ctx, source, artifacts, false);
  const tokens = gone.flatMap(({ id }) => {
    const spec = specs.get(id as ObjectId);
    return spec === undefined ? [] : [{ spec, count: 1 }];
  });
  if (tokens.length === 0) return;
  const made = yield* createTokenGroups(ctx, [{ id: player.id, tokens }]);
  change(ctx, source, made, [{ op: { layer: 6, addKeyword: 'haste' } }], true);
  atNextEndStep(
    ctx,
    source,
    [{ op: 'removeCreatedObjects', objectIds: made.map((perm) => perm.id), how: 'exile' }],
    'Exile those tokens',
  );
}

/** Valgavoth's Onslaught. */
function* manifestDreadTimes(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
  tools: ActTools,
): GameGen<void> {
  const made: ObjectId[] = [];
  for (let n = 0; n < count; n++) {
    const before = new Set(ctx.state.battlefield.map((perm) => perm.id));
    yield* tools.run([{ op: 'manifestDread', player: 'you' }]);
    made.push(
      ...ctx.state.battlefield
        .filter(
          (perm) => !before.has(perm.id) && perm.faceDown === true && perm.ownerId === player.id,
        )
        .map((perm) => perm.id),
    );
  }
  yield* putCounters(ctx, source, permanentsWith(ctx, made), '+1/+1', count);
}

/** Hunted by The Family. */
function* humbledOrCopied(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  ids: readonly ObjectId[],
): GameGen<void> {
  const one = { kind: 'const', n: 1 } as const;
  for (const id of ids) {
    const perm = ctx.state.battlefield.find((candidate) => candidate.id === id);
    if (perm === undefined) continue;
    const answer = yield* ask(
      perm.controllerId,
      `${source.name}: face a villainous choice for ${perm.name}.`,
      [
        `${perm.name} becomes a 1/1 white Human and loses all abilities`,
        `${player.id} creates a token that's a copy of ${perm.name}`,
      ],
    );
    if (answer === 0)
      change(
        ctx,
        source,
        [perm],
        [
          { op: { layer: 4, setTypes: ['Creature'], setSubtypes: ['Human'] } },
          { op: { layer: 5, setColors: ['W'] } },
          { op: { layer: 6, loseAllAbilities: true } },
          { op: { layer: 7, sublayer: 'b', power: one, toughness: one } },
        ],
        true,
      );
    else
      yield* createTokenGroups(ctx, [
        { id: player.id, tokens: [{ spec: tokenSpecCopying(ctx, perm, false), count: 1 }] },
      ]);
  }
}

/** Expropriate: all votes, then the extra turns, then a permanent for each money vote. */
function* timeOrMoney(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  tools: ActTools,
): GameGen<void> {
  const votes: { voter: PlayerId; choice: string }[] = [];
  const choices = ['time', 'money'];
  for (const voter of playersInTurnOrderFrom(ctx, player.id))
    for (const vote of yield* castVotes(
      ctx,
      voter,
      `${source.name}: vote for time or money.`,
      choices.map((choice) =>
        plainOption({
          type: 'vote',
          description: `Vote for ${choice}`,
          verb: `Vote for ${choice}`,
        }),
      ),
    )) {
      const choice = choices[vote] as string;
      votes.push({ voter, choice });
      emit(ctx, 'vote', { source: source.name, voter, name: choice }, voter);
    }
  finishVoting(ctx, player.id, votes);
  for (const { choice } of votes)
    if (choice === 'time') yield* tools.run([{ op: 'takeExtraTurn' }]);
  const taken: EnginePermanent[] = [];
  for (const { voter, choice } of votes) {
    if (choice !== 'money') continue;
    const perm: EnginePermanent | null = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: gain control of a permanent ${voter} owns`,
      cards: ctx.state.battlefield.filter((one) => one.ownerId === voter && !taken.includes(one)),
      type: 'pickPermanent',
      verb: 'Take',
    });
    if (perm !== null) taken.push(perm);
  }
  for (const perm of taken) {
    if (perm.controllerId !== player.id)
      emit(ctx, 'gainControl', {
        source: source.name,
        target: perm.name,
        newController: player.id,
      });
    changeController(ctx, perm, player.id);
  }
}

export function* resolveSorceryBoard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: SorceryBoardEffect,
  tools: ActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'returnThenAttach':
      yield* returnThenAttach(ctx, player, effect, tools);
      return;
    case 'payEnergyToReturn':
      yield* payEnergyToReturn(ctx, source, player, tools.chosen(effect.targetSlot));
      return;
    case 'damageYouByManaValues': {
      const amount = graveyardCards(ctx, tools.chosen(effect.targetSlot)).reduce(
        (sum, card) => sum + manaValueOf(ctx, card),
        0,
      );
      if (amount > 0) yield* dealDamageToObject(ctx, source, player.id as never, amount);
      return;
    }
    case 'returnWithSharedCounters':
      yield* returnWithSharedCounters(ctx, source, player, effect, tools);
      return;
    case 'landAndKindFromTop':
      yield* landAndKindFromTop(ctx, source, player, effect);
      return;
    case 'putCreatureWithBonus':
      yield* putCreatureWithBonus(ctx, source, player, effect);
      return;
    case 'searchThenIfCheaper': {
      const than = tools.amount(effect.than);
      const card = yield* findCard(ctx, source, player, 'an Equipment or Vehicle card', (one) =>
        cardMatches(ctx, source, one, effect.filter),
      );
      const cheaper = card !== null && manaValueOf(ctx, card) < than;
      if (card !== null) yield* enterTogether(ctx, [{ card, controllerId: player.id }]);
      shuffleLibrary(ctx, player);
      if (cheaper) yield* tools.run(effect.then);
      return;
    }
    case 'searchBasicToAnimate': {
      const card = yield* findCard(ctx, source, player, 'a basic land card', (one) =>
        cardMatches(ctx, source, one, BASIC_LAND),
      );
      const entered =
        card === null
          ? []
          : yield* enterTogether(ctx, [{ card, controllerId: player.id, tapped: true }]);
      shuffleLibrary(ctx, player);
      change(ctx, source, entered, effect.changes, true);
      yield* putCounters(ctx, source, entered, '+1/+1', tools.amount(effect.plusCounters));
      return;
    }
    case 'splitFoundBasics':
      yield* splitFoundBasics(ctx, source, player, effect);
      return;
    case 'chosenOpponentDoes': {
      const rival = yield* choosePlayerOf(
        player.id,
        `${source.name}: choose an opponent`,
        opponentsOf(ctx, player.id),
      );
      if (rival !== undefined) yield* tools.run(effect.then, { as: rival.id });
      return;
    }
    case 'destroyThenReveal':
      yield* destroyThenReveal(ctx, source, effect, tools);
      return;
    case 'limitSpellsThisTurn':
      yield* tools.run([
        {
          op: 'thisTurnAbility',
          abilities: [],
          ruleStatics: [
            {
              kind: 'spellCastLimit',
              category: 'any',
              limit: player.spellsCastThisTurn + effect.moreSpells,
              who: 'you',
            },
          ],
        },
      ]);
      return;
    case 'payEnergyToSpare': {
      const paid = yield* mayPayEnergy(
        ctx,
        source,
        player,
        'pay energy? Your creatures with that much power gain indestructible.',
      );
      if (paid > 0)
        change(
          ctx,
          source,
          creaturesOf(ctx, player.id).filter(
            (perm) => computeCharacteristics(ctx, perm).power === paid,
          ),
          [{ op: { layer: 6, addKeyword: 'indestructible' } }],
        );
      return;
    }
    case 'payEnergyToDestroy': {
      const paid = yield* mayPayEnergy(
        ctx,
        source,
        player,
        'pay any amount of energy? Everything with that mana value or less is destroyed.',
      );
      yield* destroySimultaneously(
        ctx,
        source,
        matching(ctx, source, effect.selector).filter(
          (perm) => permanentManaValue(ctx, perm) <= paid,
        ),
        false,
      );
      return;
    }
    case 'tapThenStunForEnergy':
      yield* tapThenStunForEnergy(ctx, source, player, effect, tools);
      return;
    case 'sacrificeLandsForCards':
      yield* sacrificeLandsForCards(ctx, source, player, tools.amount(effect.count));
      return;
    case 'combatAfterSecondMain':
      ctx.state.extraCombats.unshift({
        ...extraCombat(ctx, source),
        after: 'postcombatMain',
        additionalMain: true,
        untapAttackersAtBeginning: true,
      });
      return;
    case 'combatForChosen':
      combatForChosen(ctx, source, tools.chosen(effect.targetSlot));
      return;
    case 'borrowAllCreatures': {
      const lender = livingPlayer(ctx, tools.ref(effect.target));
      if (lender !== undefined) borrowAllCreatures(ctx, source, lender.id);
      return;
    }
    case 'burnPlayerAndCreatures':
      yield* burnPlayerAndCreatures(
        ctx,
        source,
        tools.ref(effect.target),
        tools.amount(effect.amount),
      );
      return;
    case 'damageThenOnDeath':
      yield* damageThenOnDeath(ctx, source, effect, tools);
      return;
    case 'burnAndUnmake':
      yield* burnAndUnmake(ctx, source, tools.ref(effect.target), tools.amount(effect.amount));
      return;
    case 'winOrReturnSeventh':
      yield* winOrReturnSeventh(ctx, source, player, tools.amount(effect.life), tools);
      return;
    case 'lendEquipment':
      yield* lendEquipment(ctx, source, player, tools.ref(effect.target));
      return;
    case 'detachEquipment': {
      const equipment = ctx.state.battlefield.find((perm) => perm.id === effect.objectId);
      if (equipment === undefined || equipment.attachedTo === null) return;
      const from = ctx.state.battlefield.find((perm) => perm.id === equipment.attachedTo)?.name;
      noteUnattached(ctx, equipment, equipment.attachedTo);
      equipment.attachedTo = null;
      emit(ctx, 'unattach', { equipment: equipment.name, from }, player.id);
      return;
    }
    case 'redistributeLife':
      yield* redistributeLife(ctx, source, player);
      return;
    case 'banSpellTypes':
      (ctx.state.spellTypeBans ??= []).push({
        types: effect.types,
        expires: {
          kind: 'endOfNextTurn',
          playerId: player.id,
          setTurn: ctx.state.turnNumber,
        },
      });
      return;
    case 'exileAllButConvokedKinds':
      yield* exileAllButConvokedKinds(ctx, source);
      return;
    case 'basePtPerSpellCard':
      basePtPerSpellCard(ctx, source, player);
      return;
    case 'animateWithCounters':
      yield* animateWithCounters(ctx, source, effect, tools);
      return;
    case 'destroyThenBorrowCopies':
      yield* destroyThenBorrowCopies(ctx, source, player, tools.chosen(effect.targetSlot));
      return;
    case 'manifestDreadTimes':
      yield* manifestDreadTimes(ctx, source, player, tools.amount(effect.count), tools);
      return;
    case 'humbledOrCopied':
      yield* humbledOrCopied(ctx, source, player, tools.chosen(effect.targetSlot));
      return;
    case 'timeOrMoney':
      yield* timeOrMoney(ctx, source, player, tools);
      return;
  }
}
