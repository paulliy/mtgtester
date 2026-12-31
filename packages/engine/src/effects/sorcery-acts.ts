/**
 * What one-off sorceries do as a whole procedure: numbers chosen in secret (Wheel of Misfortune),
 * a friend or a foe made of each player (Pir's Whim), a board sorted, traded or shuffled away
 * (Winnowing, Scrambleverse, Warp World). Searches and games of chance are in `sorcery-games.ts`.
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Effect, EffectRef } from '../cards/ability';
import { allOf, anyOf, ofSubtype, ofSupertype, ofType, type Selector } from '../cards/selector';
import { creatureToken } from '../cards/tokens';
import type { Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { counted, pickOf, plainOption } from '../present';
import {
  changeController,
  copiableDefinition,
  createTokenGroups,
  enchantableHosts,
  moveObject,
  moveObjects,
  movePermanentsToGraveyard,
  movePermanentsTogether,
  playerById,
  queueTriggersForEvent,
  recordEnteredHistory,
  spellManaValue,
  untapPermanent,
} from '../state/objects';
import {
  canBeSacrificed,
  getDefByOracleId,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { playersInTurnOrderFrom } from '../targets/per-player';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { revealCard } from './library-reveal';
import { searchedLibrary } from './library-search';
import {
  creatureTypesOf,
  dealDamageToObject,
  destroySimultaneously,
  discardCards,
  drawCards,
  loseLife,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import {
  ask,
  cardMatches,
  chooseAny,
  creaturesOf,
  livingPlayer,
  manaValueOf,
} from './trigger-gambits';

/** What the resolving spell lends: its referents, and running more of its instructions. */
export interface ActTools {
  /** `as` another player: the instructions' "you". */
  run: (effects: Effect[], more?: { x?: number; as?: PlayerId }) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  /** The ids a slot names that are still legal targets. */
  chosen: (slot: number) => ObjectId[];
  amount: (value: Value) => number;
}

/** Effects this module carries out. */
export type SorceryActEffect = Extract<
  Effect,
  {
    op:
      | 'blinkAnyRepeatedly'
      | 'nameLifeOrPermanents'
      | 'clearThenBasics'
      | 'createEquippedCrew'
      | 'draftThePermanents'
      | 'exchangeChosenCreatures'
      | 'exileOrGrantLands'
      | 'fameOrFortune'
      | 'friendOrFoe'
      | 'horrorOfLifeDifference'
      | 'keepParties'
      | 'mayRenewHandForCommander'
      | 'opponentsPileCreatures'
      | 'payLifeForTokens'
      | 'silenceOrSnitch'
      | 'removeAnyCountersThen'
      | 'returnAurasOntoCreatures'
      | 'sacrificeEachKindOrPay'
      | 'scramblePermanents'
      | 'secretNumbersWheel'
      | 'shuffleAwayThenDraw'
      | 'stealRandomDestroyRest'
      | 'shuffleAwayThenReveal'
      | 'winnowCreatures';
  }
>;

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
export const BASIC_LAND: Selector = allOf(LAND, ofSupertype('Basic'));

const HORROR = creatureToken({
  name: 'Horror',
  subtypes: ['Horror'],
  colors: [],
  power: 0,
  toughness: 0,
  artifact: true,
});

const living = (ctx: GameContext): EnginePlayerState[] =>
  playersInApnapOrder(ctx).filter((player) => !player.hasLost);

export const typesOf = (ctx: GameContext, perm: EnginePermanent): readonly string[] =>
  computeCharacteristics(ctx, perm).types;

const permanentsWith = (ctx: GameContext, ids: readonly ObjectId[]): EnginePermanent[] =>
  ctx.state.battlefield.filter((perm) => ids.includes(perm.id));

/** The most numbers one menu lists. Life totals have no limit, and neither do the numbers named. */
const NUMBERS_LISTED = 200;

/**
 * A number from `least` to `most`. When there are too many to list, the player picks a range first,
 * so every number is still on offer.
 */
export function* chooseNumber(
  player: PlayerId,
  prompt: string,
  most: number,
  least = 0,
  decline?: string,
): GameGen<number | null> {
  const count = Math.max(0, most - least + 1);
  const width = count > NUMBERS_LISTED ? 10 ** Math.ceil(Math.log10(count / 100)) : 1;
  const starts = Array.from({ length: Math.ceil(count / width) }, (_, n) => least + n * width);
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: [
      ...starts.map((n) =>
        width === 1
          ? { type: 'chooseNumber', description: `Choose ${n}` }
          : {
              type: 'chooseNumberRange',
              description: `Choose from ${n} to ${Math.min(most, n + width - 1)}`,
            },
      ),
      ...(decline === undefined
        ? []
        : [plainOption({ type: 'decline', description: decline, verb: decline, role: 'decline' })]),
    ],
  };
  const start = starts[answer.index];
  if (start === undefined) return null;
  if (width === 1) return start;
  return yield* chooseNumber(player, prompt, Math.min(most, start + width - 1), start);
}

/** Cards entering at once, each where its own destination says. */
export function* enterTogether(
  ctx: GameContext,
  entering: readonly {
    card: EngineCardObject;
    controllerId: PlayerId;
    tapped?: boolean;
    attachedTo?: ObjectId;
  }[],
): GameGen<EnginePermanent[]> {
  const entered: EnginePermanent[] = [];
  const outer = ctx.enteringTogether;
  for (const { card, controllerId, tapped, attachedTo } of entering) {
    ctx.enteringTogether = new Set(entered.map((perm) => perm.cardId));
    try {
      const moved = yield* moveObject(ctx, card, {
        zone: 'battlefield',
        controllerId,
        deferEntersTriggers: true,
        ...(tapped === true ? { entersTapped: true } : {}),
        ...(attachedTo === undefined ? {} : { attachedTo }),
      });
      if (moved?.zone === 'battlefield') entered.push(moved as EnginePermanent);
    } finally {
      if (outer === undefined) delete ctx.enteringTogether;
      else ctx.enteringTogether = outer;
    }
  }
  for (const perm of entered) recordEnteredHistory(ctx, perm);
  queueTriggersForEvent(
    ctx,
    'enters',
    entered
      .filter((perm) => ctx.state.battlefield.includes(perm))
      .map((permanent) => ({ permanent })),
  );
  return entered;
}

/** Control of these until end of turn; they untap and gain haste. */
export function borrow(
  ctx: GameContext,
  source: EffectSource,
  creatures: readonly EnginePermanent[],
): void {
  for (const perm of creatures) {
    if (perm.controllerId !== source.controllerId)
      emit(ctx, 'gainControl', {
        source: source.name,
        target: perm.name,
        newController: source.controllerId,
      });
    changeController(ctx, perm, source.controllerId, { kind: 'untilEndOfTurn' });
  }
  for (const perm of creatures) untapPermanent(ctx, perm);
  for (const perm of creatures)
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: source.cardId,
      description: `${perm.name} gains haste until end of turn`,
      targetCardIds: [perm.cardId],
      targetObjectIds: [perm.id],
      kind: 'grantKeyword',
      keyword: 'haste',
      timestamp: ctx.state.nextTimestamp++,
    });
}

/**
 * Wheel of Misfortune. Numbers past every life total all do the same damage in practice, so the
 * highest offered is a little past the highest life total.
 */
function* secretNumbersWheel(ctx: GameContext, source: EffectSource, draw: number): GameGen<void> {
  const players = living(ctx);
  const most = Math.max(0, ...players.map((player) => player.life)) + 5;
  const chosen: { player: EnginePlayerState; n: number }[] = [];
  for (const player of players)
    chosen.push({
      player,
      n:
        (yield* chooseNumber(
          player.id,
          `${source.name}: secretly choose a number. The highest is dealt that much damage; all but the lowest discard their hand and draw ${draw}.`,
          most,
        )) ?? 0,
    });
  for (const { player, n } of chosen)
    emit(ctx, 'chooseNumber', { player: player.id, number: n }, player.id);
  const highest = Math.max(...chosen.map(({ n }) => n));
  const lowest = Math.min(...chosen.map(({ n }) => n));
  for (const { player, n } of chosen)
    if (n === highest && n > 0) yield* dealDamageToObject(ctx, source, player.id as never, highest);
  const wheeling = chosen.filter(({ n }) => n !== lowest).map(({ player }) => player);
  for (const player of wheeling) yield* discardCards(ctx, player, player.hand.length);
  for (const player of wheeling) yield* drawCards(ctx, player, draw);
}

function* fameOrFortune(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  fortune: Effect[],
  tools: ActTools,
): GameGen<void> {
  const famous: EnginePlayerState[] = [];
  let fortunes = 0;
  for (const opponent of opponentsOf(ctx, player.id)) {
    const answer = yield* ask(opponent.id, `${source.name}: choose fame or fortune`, [
      'Fame: they take one of your creatures this turn',
      'Fortune: they draw a card and create a Treasure',
    ]);
    if (answer === 0) famous.push(opponent);
    else fortunes++;
  }
  const taken: EnginePermanent[] = [];
  for (const opponent of famous) {
    const creature = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: gain control of a creature ${opponent.id} controls until end of turn`,
      cards: creaturesOf(ctx, opponent.id),
      type: 'pickPermanent',
      verb: 'Take',
    });
    if (creature !== null) taken.push(creature);
  }
  borrow(ctx, source, taken);
  for (let n = 0; n < fortunes; n++) yield* tools.run(fortune);
}

function* silenceOrSnitch(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'silenceOrSnitch' }>,
): GameGen<void> {
  const silent: EnginePlayerState[] = [];
  const snitches: EnginePlayerState[] = [];
  for (const opponent of opponentsOf(ctx, player.id)) {
    const answer = yield* ask(opponent.id, `${source.name}: secretly choose silence or snitch`, [
      'Silence',
      'Snitch',
    ]);
    (answer === 0 ? silent : snitches).push(opponent);
  }
  let hit = silent;
  let amount = effect.betrayed;
  if (snitches.length === 0) amount = effect.silence;
  else if (silent.length === 0) {
    hit = snitches;
    amount = effect.snitch;
  }
  for (const opponent of hit) yield* dealDamageToObject(ctx, source, opponent.id as never, amount);
}

/** Retether: every host is chosen before any Aura enters. */
function* returnAurasOntoCreatures(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const creatures = new Map(
    ctx.state.battlefield
      .filter((perm) => typesOf(ctx, perm).includes('Creature'))
      .map((perm) => [perm.id, perm]),
  );
  const entering: { card: EngineCardObject; controllerId: PlayerId; attachedTo: ObjectId }[] = [];
  for (const card of player.graveyard.filter((one) =>
    cardMatches(ctx, source, one, ofSubtype('Aura')),
  )) {
    const hosts = enchantableHosts(
      ctx,
      getDefByOracleId(ctx, card.oracleId, card.name),
      player.id,
      card.cardId,
    ).flatMap((id) => creatures.get(id) ?? []);
    const host = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose a creature for ${card.name} to enchant`,
      cards: hosts,
      type: 'attachAura',
      verb: 'Enchant',
    });
    if (host !== null) entering.push({ card, controllerId: player.id, attachedTo: host.id });
  }
  yield* enterTogether(ctx, entering);
}

function* blinkAny(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  times: number,
): GameGen<void> {
  for (let n = 0; n < times; n++) {
    const chosen = yield* chooseAny(ctx, {
      player: player.id,
      prompt: `${source.name}: exile creatures, then return them${pickOf(n, times)}`,
      cards: creaturesOf(ctx, player.id),
      type: 'pickPermanent',
      verb: 'Exile',
      done: 'Exile no more',
    });
    const exiled = (yield* moveObjects(ctx, chosen, { zone: 'exile' })).flatMap(
      (card) => ctx.state.exile.find((one) => one.id === card?.id) ?? [],
    );
    yield* enterTogether(
      ctx,
      exiled.map((card) => ({ card, controllerId: card.ownerId })),
    );
  }
}

function* opponentsPileCreatures(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const piles: { first: EnginePermanent[]; second: EnginePermanent[]; of: PlayerId }[] = [];
  for (const opponent of opponentsOf(ctx, player.id)) {
    const creatures = creaturesOf(ctx, opponent.id);
    if (creatures.length === 0) continue;
    const first = yield* chooseAny(ctx, {
      player: opponent.id,
      prompt: `${source.name}: separate your creatures into two piles. Choose the first pile; the rest are the second.`,
      cards: creatures,
      type: 'pickPermanent',
      verb: 'Put in the first pile',
      done: 'The rest are the second pile',
    });
    piles.push({
      first,
      second: creatures.filter((one) => !first.includes(one)),
      of: opponent.id,
    });
  }
  const names = (pile: readonly EnginePermanent[]): string =>
    pile.length === 0 ? 'no creatures' : pile.map((one) => one.name).join(', ');
  const doomed: EnginePermanent[] = [];
  for (const { first, second, of } of piles) {
    const answer = yield* ask(
      player.id,
      `${source.name}: which pile does ${of} sacrifice?`,
      [first, second].map((pile, n) => `Pile ${n + 1}: ${names(pile)}`),
    );
    doomed.push(...(answer === 0 ? first : second));
  }
  yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
}

/** Find up to `most` lands, put onto the battlefield tapped, and shuffle. */
export function* findLands(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
  most: number,
): GameGen<EngineCardObject[]> {
  return yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: find land cards`,
    cards: searchedLibrary(ctx, player).filter((card) => cardMatches(ctx, source, card, filter)),
    type: 'findCard',
    verb: 'Find',
    done: 'Find no more',
    most,
  });
}

function* exileOrGrantLands(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  chosen: readonly EnginePermanent[],
): GameGen<void> {
  const exiled: EnginePermanent[] = [];
  for (const { id } of living(ctx))
    for (const perm of chosen.filter((one) => one.controllerId === id))
      if (
        (yield* ask(id, `${source.name}: exile ${perm.name}?`, [
          `Exile ${perm.name}`,
          `Keep ${perm.name}`,
        ])) === 0
      )
        exiled.push(perm);
  yield* moveObjects(ctx, exiled, { zone: 'exile' });
  const kept = chosen.filter((perm) => ctx.state.battlefield.includes(perm)).length;
  if (kept === 0) return;
  const lands = yield* findLands(ctx, source, player, LAND, kept);
  yield* enterTogether(
    ctx,
    lands.map((card) => ({ card, controllerId: player.id, tapped: true })),
  );
  shuffleLibrary(ctx, player);
}

function* friendOrFoe(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'friendOrFoe' }>,
): GameGen<void> {
  const friends: EnginePlayerState[] = [];
  const foes: EnginePlayerState[] = [];
  for (const id of playersInTurnOrderFrom(ctx, player.id)) {
    const who = id === player.id ? 'yourself' : id;
    const answer = yield* ask(player.id, `${source.name}: friend or foe? Choose for ${who}`, [
      `Friend: ${id}`,
      `Foe: ${id}`,
    ]);
    (answer === 0 ? friends : foes).push(playerById(ctx, id));
  }
  const order = (group: EnginePlayerState[]): EnginePlayerState[] =>
    living(ctx).filter((one) => group.includes(one));
  if (effect.friend === 'searchLand') {
    const found: { card: EngineCardObject; controllerId: PlayerId; tapped: true }[] = [];
    for (const friend of order(friends))
      for (const card of yield* findLands(ctx, source, friend, LAND, 1))
        found.push({ card, controllerId: friend.id, tapped: true });
    yield* enterTogether(ctx, found);
    for (const friend of order(friends)) shuffleLibrary(ctx, friend);
  } else if (effect.friend === 'returnCreature') {
    const returned: EngineCardObject[] = [];
    for (const friend of order(friends)) {
      const card = yield* chooseCard(ctx, {
        player: friend.id,
        prompt: `${source.name}: return a creature card from your graveyard to your hand`,
        cards: friend.graveyard.filter((one) => cardMatches(ctx, source, one, CREATURE)),
        type: 'pickCard',
        verb: 'Return',
      });
      if (card !== null) returned.push(card);
    }
    yield* moveObjects(ctx, returned, { zone: 'hand' });
  } else {
    const held = order(friends).map((friend) => ({ friend, cards: friend.hand.length }));
    for (const { friend, cards } of held) yield* discardCards(ctx, friend, cards);
    for (const { friend, cards } of held) yield* drawCards(ctx, friend, cards + 1);
  }
  if (effect.foe === 'damagePerCardInHand') {
    for (const foe of order(foes))
      if (foe.hand.length > 0)
        yield* dealDamageToObject(ctx, source, foe.id as never, foe.hand.length);
    return;
  }
  const filter =
    effect.foe === 'sacrificeCreature'
      ? CREATURE
      : anyOf(ofType('Artifact'), ofType('Enchantment'));
  const doomed: EnginePermanent[] = [];
  for (const foe of order(foes)) {
    const chosen = yield* chooseSacrifice(ctx, source, foe, filter);
    if (chosen !== null) doomed.push(chosen);
  }
  yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
}

function* chooseSacrifice(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<EnginePermanent | null> {
  return yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: choose a permanent to sacrifice`,
    cards: ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === player.id &&
        matchesSelector(ctx, perm, filter, source) &&
        canBeSacrificed(ctx, perm),
    ),
    type: 'sacrifice',
    verb: 'Sacrifice',
  });
}

function* winnowCreatures(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const doomed: EnginePermanent[] = [];
  for (const { id } of living(ctx)) {
    const creatures = creaturesOf(ctx, id);
    const kept = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose a creature ${id} controls. Creatures that share no type with it are sacrificed.`,
      cards: creatures,
      type: 'keep',
      verb: 'Keep',
    });
    if (kept === null) continue;
    const types = creatureTypesOf(ctx, kept);
    doomed.push(
      ...creatures.filter(
        (one) => one !== kept && !creatureTypesOf(ctx, one).some((type) => types.includes(type)),
      ),
    );
  }
  yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
}

const PARTY = ['Cleric', 'Rogue', 'Warrior', 'Wizard'] as const;

function* keepParties(ctx: GameContext, source: EffectSource): GameGen<void> {
  const doomed: EnginePermanent[] = [];
  for (const { id } of living(ctx)) {
    const creatures = creaturesOf(ctx, id);
    const party: EnginePermanent[] = [];
    for (const role of PARTY) {
      const member = yield* chooseCard(ctx, {
        player: id,
        prompt: `${source.name}: choose a ${role} for your party. Creatures outside it are sacrificed.`,
        cards: creatures.filter(
          (one) => !party.includes(one) && creatureTypesOf(ctx, one).includes(role),
        ),
        type: 'keep',
        verb: 'Keep',
        decline: { type: 'decline', description: `No ${role}`, verb: 'Decline' },
      });
      if (member !== null) party.push(member);
    }
    doomed.push(...creatures.filter((one) => !party.includes(one)));
  }
  yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
}

function* mayRenewHandForCommander(ctx: GameContext, source: EffectSource): GameGen<void> {
  const accepted: { player: EnginePlayerState; cards: number }[] = [];
  for (const player of living(ctx)) {
    const cards = Math.max(
      0,
      ...player.commandZone
        .filter((card) => card.isCommander)
        .map((card) => manaValueOf(ctx, card)),
      ...ctx.state.battlefield
        .filter((perm) => perm.isCommander && perm.ownerId === player.id)
        .map((perm) =>
          perm.faceDown === true ? 0 : spellManaValue(copiableDefinition(ctx, perm), undefined),
        ),
    );
    if (
      (yield* ask(player.id, `${source.name}: discard your hand and draw ${cards}?`, [
        `Discard your hand and draw ${cards}`,
        'Keep your hand',
      ])) === 0
    )
      accepted.push({ player, cards });
  }
  for (const { player } of accepted) yield* discardCards(ctx, player, player.hand.length);
  for (const { player, cards } of accepted) yield* drawCards(ctx, player, cards);
}

/** Shuffles everything `ids` name into their owners' libraries, and returns how many each owned. */
function* shuffleAway(
  ctx: GameContext,
  objects: (player: EnginePlayerState) => (EngineCardObject | EnginePermanent)[],
): GameGen<{ player: EnginePlayerState; count: number }[]> {
  const gone = living(ctx).map((player) => ({ player, objects: objects(player) }));
  yield* movePermanentsTogether(
    ctx,
    gone.flatMap(({ objects: all }) =>
      all.filter((one): one is EnginePermanent => one.zone === 'battlefield'),
    ),
    { zone: 'library' },
  );
  for (const { objects: all } of gone)
    yield* moveObjects(
      ctx,
      all.filter((one) => one.zone === 'hand'),
      { zone: 'library' },
    );
  for (const { player } of gone) shuffleLibrary(ctx, player);
  return gone.map(({ player, objects: all }) => ({ player, count: all.length }));
}

const ownedBy = (ctx: GameContext, player: EnginePlayerState): EnginePermanent[] =>
  ctx.state.battlefield.filter((perm) => perm.ownerId === player.id);

function* shuffleAwayThenReveal(ctx: GameContext, source: EffectSource): GameGen<void> {
  const counts = yield* shuffleAway(ctx, (player) => ownedBy(ctx, player));
  const revealed = counts.map(({ player, count }) => ({
    player,
    cards: player.library.slice(0, count),
  }));
  for (const { player, cards } of revealed)
    for (const card of cards) revealCard(ctx, player.id, card);
  const first = anyOf(ofType('Artifact'), CREATURE, LAND);
  for (const wave of [first, ofType('Enchantment')])
    yield* enterTogether(
      ctx,
      revealed.flatMap(({ player, cards }) =>
        cards
          .filter((card) => card.zone === 'library' && player.library.includes(card))
          .filter((card) => cardMatches(ctx, source, card, wave))
          .map((card) => ({ card, controllerId: player.id })),
      ),
    );
  const bottom: { player: EnginePlayerState; cards: EngineCardObject[] }[] = [];
  for (const { player, cards } of revealed) {
    const left = cards.filter((card) => player.library.includes(card));
    bottom.push({ player, cards: yield* orderForBottom(ctx, source, player, left) });
  }
  for (const { player, cards } of bottom)
    // zone-mutation: reorders the library in place: the revealed cards go to its bottom, and nothing changes zone
    player.library = [...player.library.filter((card) => !cards.includes(card)), ...cards];
}

/** Their owner's order for cards going to the bottom, the topmost of them first. */
function* orderForBottom(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
): GameGen<EngineCardObject[]> {
  const left = [...cards];
  const ordered: EngineCardObject[] = [];
  while (left.length > 1) {
    const next = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: order the cards on the bottom of your library, topmost first`,
      cards: left,
      type: 'orderCards',
      verb: 'Place next',
    });
    if (next === null) throw new Error('engine bug: mandatory library ordering declined');
    ordered.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return [...ordered, ...left];
}

function* shuffleAwayThenDraw(ctx: GameContext, source: EffectSource): GameGen<void> {
  const counts = yield* shuffleAway(ctx, (player) => [...player.hand, ...ownedBy(ctx, player)]);
  for (const { player, count } of counts) yield* drawCards(ctx, player, count);
  const entering: { card: EngineCardObject; controllerId: PlayerId }[] = [];
  for (const { player } of counts)
    for (const card of yield* chooseAny(ctx, {
      player: player.id,
      prompt: `${source.name}: put land cards from your hand onto the battlefield`,
      cards: player.hand.filter((one) => cardMatches(ctx, source, one, LAND)),
      type: 'pickCard',
      verb: 'Put onto the battlefield',
      done: 'Put no more',
    }))
      entering.push({ card, controllerId: player.id });
  yield* enterTogether(ctx, entering);
}

/** Plague of Vermin: rounds of payments until a whole round goes by without one. */
function* payLifeForTokens(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'payLifeForTokens' }>,
  pay: (player: EnginePlayerState, amount: number) => void,
  most: (player: EnginePlayerState) => number,
): GameGen<void> {
  const paid = new Map<PlayerId, number>();
  for (let someone = true; someone;) {
    someone = false;
    for (const id of playersInTurnOrderFrom(ctx, player.id)) {
      const payer = playerById(ctx, id);
      if (most(payer) <= 0) continue;
      const amount =
        (yield* chooseNumber(
          id,
          `${source.name}: pay any amount of life (${paid.get(id) ?? 0} paid so far)`,
          most(payer),
        )) ?? 0;
      if (amount === 0) continue;
      pay(payer, amount);
      paid.set(id, (paid.get(id) ?? 0) + amount);
      someone = true;
    }
  }
  yield* createTokenGroups(
    ctx,
    [...paid].map(([id, count]) => ({ id, tokens: [{ spec: effect.spec, count }] })),
  );
}

function* removeAnyCounters(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  remove: (perm: EnginePermanent, counter: string, count: number) => void,
): GameGen<number> {
  let total = 0;
  for (;;) {
    const kindsOn = (perm: EnginePermanent): string[] =>
      Object.keys(perm.counters).filter((kind) => (perm.counters[kind] ?? 0) > 0);
    const perm: EnginePermanent | null = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: remove counters from permanents (${total} removed)`,
      cards: ctx.state.battlefield.filter((one) => kindsOn(one).length > 0),
      type: 'pickPermanent',
      verb: 'Choose',
      decline: { type: 'done', description: 'Remove no more', verb: 'Done' },
    });
    if (perm === null) return total;
    const kinds = kindsOn(perm);
    const kind =
      kinds.length === 1
        ? kinds[0]
        : kinds[
            yield* ask(
              player.id,
              `${source.name}: which counters on ${perm.name}?`,
              kinds.map((one) => `${one} counters`),
            )
          ];
    if (kind === undefined) return total;
    const on = perm.counters[kind] ?? 0;
    const count =
      on === 1
        ? 1
        : ((yield* chooseNumber(
            player.id,
            `${source.name}: remove how many ${kind} counters from ${perm.name}?`,
            on,
            1,
          )) ?? 1);
    remove(perm, kind, count);
    total += count;
  }
}

/** Invoke Despair: one kind after another, each a sacrifice or its price. */
function* sacrificeEachKindOrPay(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'sacrificeEachKindOrPay' }>,
  victim: EnginePlayerState,
): GameGen<void> {
  for (const kind of effect.kinds) {
    const chosen = yield* chooseSacrifice(ctx, source, victim, ofType(kind));
    if (chosen !== null) {
      yield* movePermanentsToGraveyard(ctx, [chosen], 'sacrifice');
      continue;
    }
    loseLife(ctx, victim, effect.orLoses);
    yield* drawCards(ctx, player, 1);
  }
}

function* stealRandomDestroyRest(ctx: GameContext, source: EffectSource): GameGen<void> {
  const creatures = ctx.state.battlefield.filter((perm) => typesOf(ctx, perm).includes('Creature'));
  const lucky = creatures[creatures.length === 0 ? 0 : ctx.rng.nextInt(creatures.length)];
  if (lucky === undefined) return;
  borrow(ctx, source, [lucky]);
  yield* destroySimultaneously(
    ctx,
    source,
    ctx.state.battlefield.filter(
      (perm) => perm !== lucky && typesOf(ctx, perm).includes('Creature'),
    ),
    false,
  );
}

function* createEquippedCrew(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'createEquippedCrew' }>,
  count: number,
  attach: (equipment: EnginePermanent, host: EnginePermanent) => boolean,
  canAttach: (equipment: EnginePermanent, host: EnginePermanent) => boolean,
): GameGen<void> {
  const crew = yield* createTokenGroups(ctx, [
    { id: player.id, tokens: [{ spec: effect.spec, count }] },
  ]);
  // One Equipment may go from each token to the next, so none is left out for having been used.
  for (const [n, member] of crew.entries()) {
    const equipment = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: attach an Equipment to ${member.name}${pickOf(n, crew.length)}?`,
      cards: ctx.state.battlefield.filter(
        (perm) =>
          perm.controllerId === player.id &&
          computeCharacteristics(ctx, perm).subtypes.includes('Equipment') &&
          canAttach(perm, member),
      ),
      type: 'attachEquipment',
      verb: 'Attach',
      decline: { type: 'decline', description: 'Attach nothing', verb: 'Decline' },
    });
    if (equipment !== null) attach(equipment, member);
  }
}

/** Choice of Damnations: any number at least as high as both totals means the same. */
function* nameLifeOrPermanents(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  victim: EnginePlayerState,
): GameGen<void> {
  const theirs = (): EnginePermanent[] =>
    ctx.state.battlefield.filter((perm) => perm.controllerId === victim.id);
  const n =
    (yield* chooseNumber(
      victim.id,
      `${source.name}: choose a number. You lose that much life, or keep only that many permanents.`,
      Math.max(victim.life, theirs().length),
    )) ?? 0;
  emit(ctx, 'chooseNumber', { player: victim.id, number: n }, victim.id);
  const answer = yield* ask(player.id, `${source.name}: ${victim.id} chose ${n}`, [
    `${victim.id} loses ${n} life`,
    `${victim.id} sacrifices all but ${n} permanents`,
  ]);
  if (answer === 0) {
    if (n > 0) loseLife(ctx, victim, n);
    return;
  }
  const doomed: EnginePermanent[] = [];
  const able = theirs().filter((perm) => canBeSacrificed(ctx, perm));
  for (let left = theirs().length - n; left > 0 && doomed.length < able.length; left--) {
    const chosen = yield* chooseCard(ctx, {
      player: victim.id,
      prompt: `${source.name}: sacrifice ${left} more`,
      cards: able.filter((perm) => !doomed.includes(perm)),
      type: 'sacrifice',
      verb: 'Sacrifice',
    });
    if (chosen === null) break;
    doomed.push(chosen);
  }
  yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
}

function* clearThenBasics(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'clearThenBasics' }>,
): GameGen<void> {
  const affected = ctx.state.battlefield.filter((perm) =>
    matchesSelector(ctx, perm, effect.selector, source),
  );
  const lands = new Map(
    affected
      .filter((perm) => typesOf(ctx, perm).includes('Land'))
      .map((perm) => [perm.id, perm.controllerId]),
  );
  let gone: string[];
  if (effect.how === 'destroy')
    gone = (yield* destroySimultaneously(ctx, source, affected, false)).map(({ id }) => id);
  else {
    const able = affected.filter((perm) => canBeSacrificed(ctx, perm));
    yield* movePermanentsToGraveyard(ctx, able, 'sacrifice');
    gone = able.map(({ id }) => id);
  }
  const entering: { card: EngineCardObject; controllerId: PlayerId; tapped: boolean }[] = [];
  const searched: EnginePlayerState[] = [];
  for (const player of living(ctx)) {
    const most = gone.filter((id) => lands.get(id as ObjectId) === player.id).length;
    if (most === 0) continue;
    if (
      (yield* ask(
        player.id,
        `${source.name}: search for up to ${counted(most, 'basic land card')}?`,
        ['Search your library', "Don't search"],
      )) !== 0
    )
      continue;
    searched.push(player);
    for (const card of yield* findLands(ctx, source, player, BASIC_LAND, most))
      entering.push({ card, controllerId: player.id, tapped: effect.tapped === true });
  }
  yield* enterTogether(ctx, entering);
  for (const player of searched) shuffleLibrary(ctx, player);
}

/** Cultural Exchange: as many of the second player's creatures as were chosen of the first's. */
function* exchangeChosenCreatures(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  [first, second]: readonly ObjectId[],
): GameGen<void> {
  if (first === undefined || second === undefined) return;
  const [one, other] = [first, second].map((id) => creaturesOf(ctx, id as never));
  if (one === undefined || other === undefined) return;
  const given = yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: choose creatures ${first} controls to exchange`,
    cards: one,
    type: 'pickPermanent',
    verb: 'Choose',
    done: 'Choose no more',
    most: other.length,
  });
  const taken: EnginePermanent[] = [];
  while (taken.length < given.length) {
    const next = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose ${given.length - taken.length} more creatures ${second} controls`,
      cards: other.filter((perm) => !taken.includes(perm)),
      type: 'pickPermanent',
      verb: 'Choose',
    });
    if (next === null) return;
    taken.push(next);
  }
  for (const perm of given) changeController(ctx, perm, second as never);
  for (const perm of taken) changeController(ctx, perm, first as never);
}

function* draftThePermanents(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const moved = yield* movePermanentsTogether(
    ctx,
    ctx.state.battlefield.filter((perm) => !perm.isToken),
    { zone: 'exile' },
  );
  const ids = new Set(moved.map((card) => card?.id));
  let pool = ctx.state.exile.filter((card) => ids.has(card.id));
  while (pool.length > 0) {
    const before = pool.length;
    for (const id of playersInTurnOrderFrom(ctx, player.id)) {
      const card: EngineCardObject | null = yield* chooseCard<EngineCardObject>(ctx, {
        player: id,
        prompt: `${source.name}: choose an exiled card. It enters tapped under your control.`,
        cards: pool,
        type: 'pickCard',
        verb: 'Take',
      });
      if (card === null) continue;
      // An Aura with nothing to enchant was still chosen, and stays exiled.
      pool = pool.filter((one) => one !== card);
      yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: id, entersTapped: true });
    }
    if (pool.length === before) return;
  }
}

function scramblePermanents(ctx: GameContext, source: EffectSource): void {
  const players = living(ctx);
  const assigned = ctx.state.battlefield
    .filter((perm) => !typesOf(ctx, perm).includes('Land'))
    .map((perm) => ({ perm, to: players[ctx.rng.nextInt(players.length)]!.id }));
  for (const { perm, to } of assigned) {
    if (perm.controllerId !== to)
      emit(ctx, 'gainControl', { source: source.name, target: perm.name, newController: to });
    changeController(ctx, perm, to);
  }
  for (const { perm } of assigned) untapPermanent(ctx, perm);
}

export interface ActHands {
  pay: (player: EnginePlayerState, amount: number) => void;
  payable: (player: EnginePlayerState) => number;
  removeCounters: (perm: EnginePermanent, counter: string, count: number) => void;
  attach: (equipment: EnginePermanent, host: EnginePermanent) => boolean;
  canAttach: (equipment: EnginePermanent, host: EnginePermanent) => boolean;
}

export function* resolveSorceryAct(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: SorceryActEffect,
  tools: ActTools,
  hands: ActHands,
): GameGen<void> {
  switch (effect.op) {
    case 'blinkAnyRepeatedly':
      yield* blinkAny(ctx, source, player, 1 + tools.amount(effect.moreTimes));
      break;
    case 'nameLifeOrPermanents': {
      const victim = livingPlayer(ctx, tools.ref(effect.target));
      if (victim !== undefined) yield* nameLifeOrPermanents(ctx, source, player, victim);
      break;
    }
    case 'clearThenBasics':
      yield* clearThenBasics(ctx, source, effect);
      break;
    case 'createEquippedCrew':
      yield* createEquippedCrew(
        ctx,
        source,
        player,
        effect,
        tools.amount(effect.count) + tools.amount(effect.plus),
        hands.attach,
        hands.canAttach,
      );
      break;
    case 'draftThePermanents':
      yield* draftThePermanents(ctx, source, player);
      break;
    case 'exchangeChosenCreatures':
      yield* exchangeChosenCreatures(ctx, source, player, tools.chosen(effect.targetSlot));
      break;
    case 'exileOrGrantLands':
      yield* exileOrGrantLands(
        ctx,
        source,
        player,
        permanentsWith(ctx, tools.chosen(effect.targetSlot)),
      );
      break;
    case 'fameOrFortune':
      yield* fameOrFortune(ctx, source, player, effect.fortune, tools);
      break;
    case 'friendOrFoe':
      yield* friendOrFoe(ctx, source, player, effect);
      break;
    case 'horrorOfLifeDifference': {
      const [one, other] = tools
        .chosen(effect.targetSlot)
        .map((id) => ctx.state.players.find((p) => p.id === (id as unknown)));
      const x = one === undefined || other === undefined ? 0 : Math.abs(one.life - other.life);
      yield* tools.run(
        [
          {
            op: 'createToken',
            spec: HORROR,
            count: { kind: 'const', n: 1 },
            powerOverride: { kind: 'xValue' },
            toughnessOverride: { kind: 'xValue' },
          },
        ],
        { x },
      );
      break;
    }
    case 'keepParties':
      yield* keepParties(ctx, source);
      break;
    case 'mayRenewHandForCommander':
      yield* mayRenewHandForCommander(ctx, source);
      break;
    case 'opponentsPileCreatures':
      yield* opponentsPileCreatures(ctx, source, player);
      break;
    case 'payLifeForTokens':
      yield* payLifeForTokens(ctx, source, player, effect, hands.pay, hands.payable);
      break;
    case 'silenceOrSnitch':
      yield* silenceOrSnitch(ctx, source, player, effect);
      break;
    case 'removeAnyCountersThen': {
      const x = yield* removeAnyCounters(ctx, source, player, hands.removeCounters);
      if (x > 0) yield* tools.run(effect.then, { x });
      break;
    }
    case 'returnAurasOntoCreatures':
      yield* returnAurasOntoCreatures(ctx, source, player);
      break;
    case 'sacrificeEachKindOrPay': {
      const victim = livingPlayer(ctx, tools.ref(effect.target));
      if (victim !== undefined) yield* sacrificeEachKindOrPay(ctx, source, player, effect, victim);
      break;
    }
    case 'scramblePermanents':
      scramblePermanents(ctx, source);
      break;
    case 'secretNumbersWheel':
      yield* secretNumbersWheel(ctx, source, effect.draw);
      break;
    case 'shuffleAwayThenDraw':
      yield* shuffleAwayThenDraw(ctx, source);
      break;
    case 'stealRandomDestroyRest':
      yield* stealRandomDestroyRest(ctx, source);
      break;
    case 'shuffleAwayThenReveal':
      yield* shuffleAwayThenReveal(ctx, source);
      break;
    case 'winnowCreatures':
      yield* winnowCreatures(ctx, source, player);
      break;
  }
}
