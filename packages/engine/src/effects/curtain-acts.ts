/**
 * What the last one-off cards do that nothing else does: collecting an X of evidence (Incinerator of
 * the Guilty), empowering Jace (Overwrite the Multiverse), copying a card as it was drawn
 * (God-Eternal Kefnet), copying a spell or ability for everything it could target (Radiant Performer).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import { queueBecomesTargetedTriggers, queueWardTriggers } from '../actions/apply';
import type { Ability, Effect, TokenSpec } from '../cards/ability';
import { ofType } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import { aimAt, orderCopies } from '../stack/aimed-copies';
import { allStackTargets } from '../stack/retarget';
import {
  createTokenGroups,
  moveObject,
  playerById,
  queueSpellCopyTriggers,
  queueStackPutTriggers,
} from '../state/objects';
import {
  findPermanent,
  getDefByOracleId,
  spellDefinitionOf,
  stackSourceTraits,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { computeCharacteristics } from './continuous';
import { castCopyOfHandCard } from './borrowed-casts';
import { chooseCard } from './choose';
import { searchedLibrary } from './library-search';
import { collectEvidence, evidenceIn } from './lone-acts';
import { revealCard } from './library-reveal';
import { shuffleLibrary, type EffectSource } from './resolve';
import { ask, cardMatches } from './trigger-gambits';

/** Effects this module carries out. */
export type CurtainAct = Extract<
  Effect,
  {
    op:
      | 'backupGrant'
      | 'castCopyOfDrawnCard'
      | 'copyForEveryOther'
      | 'empowerJace'
      | 'mayCollectEvidenceX'
      | 'searchThenOwnerNames'
      | 'takeOpponentsTokensThisTurn';
  }
>;

export interface CurtainActTools {
  /** The object a slot names, if it is still a legal target. */
  target: (slot: number) => ObjectId | null;
  amount: (value: Extract<Effect, { op: 'empowerJace' }>['count']) => number;
  addCounters: (perm: EnginePermanent, counter: string, count: number) => GameGen<number>;
  eventPlayer: PlayerId | undefined;
  /** Put a copy of a spell or ability on the stack, still aimed as the original. */
  queueCopy: (original: EngineStackObject) => EngineStackObject;
}

const loyalty = (delta: number, effect: Effect, description: string) => ({
  costs: [{ kind: 'loyalty' as const, delta }],
  timing: 'sorcery' as const,
  ability: { kind: 'activated' as const, targets: [], effects: [effect], description },
});

/** The token empowering Jace creates (CR 111.10): no loyalty of its own. */
// eslint-disable-next-line no-restricted-syntax -- a planeswalker token: neither builder makes one
const JACE: TokenSpec = {
  name: 'Jace',
  typeLine: 'Planeswalker — Jace',
  types: ['Planeswalker'],
  subtypes: ['Jace'],
  colors: ['U'],
  power: null,
  toughness: null,
  activatedAbilities: [
    loyalty(-1, { op: 'surveil', count: 1 }, '−1: Surveil 1.'),
    loyalty(-3, { op: 'draw', count: { kind: 'const', n: 1 } }, '−3: Draw a card.'),
  ],
};

/** Empower Jace N: a token copy of a Jace counts, a nontoken Jace doesn't (card rulings). */
function* empowerJace(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
  tools: CurtainActTools,
): GameGen<void> {
  const mine = (): EnginePermanent[] =>
    ctx.state.battlefield.filter((perm) => {
      if (!perm.isToken || perm.controllerId !== player.id) return false;
      const chars = computeCharacteristics(ctx, perm);
      return chars.types.includes('Planeswalker') && chars.subtypes.includes('Jace');
    });
  if (mine().length === 0)
    yield* createTokenGroups(ctx, [{ id: player.id, tokens: [{ spec: JACE, count: 1 }] }]);
  const chosen: EnginePermanent | null = yield* chooseCard<EnginePermanent>(ctx, {
    player: player.id,
    prompt: `${source.name}: choose a Jace token to put ${count} loyalty on`,
    cards: mine(),
    type: 'pickPermanent',
    verb: 'Choose',
  });
  if (chosen !== null && count > 0) yield* tools.addCounters(chosen, 'loyalty', count);
}

/** Collect evidence X: any X you can reach, 0 included (card ruling). */
function* mayCollectEvidenceX(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  then: Ability,
  eventPlayerId: PlayerId | undefined,
): GameGen<void> {
  const most = evidenceIn(ctx, player.graveyard);
  const outcome = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: collect evidence X? Your graveyard holds ${most}.`,
    options: [
      ...Array.from({ length: most + 1 }, (_, i) =>
        plainOption({
          type: 'chooseX',
          description: `Collect evidence ${most - i}`,
          verb: `X = ${most - i}`,
        }),
      ),
      plainOption({ type: 'decline', description: "Don't collect evidence", verb: 'Decline' }),
    ],
  };
  if (outcome.index > most) return;
  const x = most - outcome.index;
  yield* collectEvidence(ctx, source, player, x);
  ctx.state.pendingTriggers.push({
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
    sourceOracleId: source.oracleId,
    sourceName: source.name,
    ability: then,
    scope: { x, ...(eventPlayerId === undefined ? {} : { eventPlayerId }) },
  });
}

/** Sphinx Ambassador: the card stays unseen in the library unless it's put onto the battlefield. */
function* searchThenOwnerNames(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  owner: EnginePlayerState,
): GameGen<void> {
  const library = searchedLibrary(ctx, player, owner);
  const found: EngineCardObject | null =
    library.length === 0
      ? null
      : yield* chooseCard<EngineCardObject>(ctx, {
          player: player.id,
          prompt: `${source.name}: search ${owner.id}'s library for a card`,
          // What can enter first: a creature card.
          cards: [...library].sort(
            (a, b) =>
              Number(cardMatches(ctx, source, b, ofType('Creature'))) -
              Number(cardMatches(ctx, source, a, ofType('Creature'))),
          ),
          type: 'pickCard',
          verb: 'Find',
          decline: { type: 'decline', description: 'Find nothing', verb: 'Find nothing' },
        });
  // The names of the creature cards they own, wherever those are, so the list tells nothing.
  const names = [
    ...new Set(
      [
        ...owner.library,
        ...owner.hand,
        ...owner.graveyard,
        ...owner.commandZone,
        ...ctx.state.exile.filter((card) => card.ownerId === owner.id),
        ...ctx.state.battlefield.filter((perm) => perm.ownerId === owner.id && !perm.isToken),
      ].flatMap((card) => {
        const def = getDefByOracleId(ctx, card.oracleId, card.name);
        return def.types.includes('Creature') ? [def.name] : [];
      }),
    ),
  ].sort((a, b) => a.localeCompare(b));
  // Any card can be named: one that no creature card of theirs has is as good as every other.
  const named: string | undefined =
    names[
      yield* ask(
        owner.id,
        `${source.name}: ${player.id} searched your library. Choose a card name.`,
        [...names.map((name) => `Name ${name}`), 'Name some other card'],
      )
    ];
  if (named !== undefined)
    emit(ctx, 'cardNamed', { source: source.name, player: owner.id, name: named }, owner.id);
  if (
    found !== null &&
    cardMatches(ctx, source, found, ofType('Creature')) &&
    getDefByOracleId(ctx, found.oracleId, found.name).name !== named &&
    (yield* ask(player.id, `${source.name}: put ${found.name} onto the battlefield?`, [
      `Put ${found.name} onto the battlefield`,
      'Leave it in the library',
    ])) === 0
  )
    yield* moveObject(ctx, found, { zone: 'battlefield', controllerId: player.id });
  shuffleLibrary(ctx, owner);
}

/** Radiant Performer: one copy for each other permanent or player, each aimed at a different one. */
function* copyForEveryOther(
  ctx: GameContext,
  player: EnginePlayerState,
  id: ObjectId | null,
  queueCopy: CurtainActTools['queueCopy'],
): GameGen<void> {
  const original = ctx.state.stack.find((entry) => entry.id === id);
  const ability = original?.ability;
  if (original === undefined || ability === undefined || ability === null) return;
  const spell = original.kind === 'spell';
  if (
    original.castInProgress === true ||
    (spell ? spellDefinitionOf(ctx, original) : ability).cantBeCopied === true
  )
    return;
  const taken = new Set<string>(allStackTargets(original));
  const candidates = [
    ...ctx.state.battlefield.map((perm) => ({ id: perm.id, name: perm.name })),
    ...ctx.state.players
      .filter((one) => !one.hasLost)
      .map((one) => ({ id: one.id as unknown as ObjectId, name: one.id as string })),
  ].filter((one) => !taken.has(one.id));
  const legal = candidates.flatMap((perm) => {
    const targets = aimAt(ctx, perm.id, {
      controllerId: player.id,
      ability,
      source: { traits: stackSourceTraits(ctx, original), kind: spell ? 'spell' : 'ability' },
      originalTargets: original.targets,
      originalCounted: original.countTargets ?? {},
      originalDivision: original.divisionAmounts ?? {},
    });
    return targets === null ? [] : [{ perm, targets }];
  });
  for (const { targets } of yield* orderCopies(player.id, original.description, legal)) {
    const copy = queueCopy(original);
    copy.targets = targets.targets;
    if (Object.keys(targets.countTargets).length > 0) copy.countTargets = targets.countTargets;
    if (Object.keys(targets.divisionAmounts).length > 0)
      copy.divisionAmounts = targets.divisionAmounts;
    const aimed = allStackTargets(copy);
    queueWardTriggers(ctx, player.id, copy.id, aimed);
    queueBecomesTargetedTriggers(
      ctx,
      player.id,
      aimed,
      spell ? 'spell' : 'ability',
      spell ? spellDefinitionOf(ctx, copy).types : [],
      copy.id,
    );
    emit(
      ctx,
      spell ? 'spellCopied' : 'abilityCopied',
      { name: original.description, targets: aimed },
      player.id,
    );
    if (spell) queueSpellCopyTriggers(ctx, copy);
    else queueStackPutTriggers(ctx, copy);
  }
}

/**
 * "You may reveal the first card you draw each turn as you draw it" (God-Eternal Kefnet): asked once
 * for each permanent that says so, and only for a card that would be copied.
 */
export function* offerFirstDrawReveal(
  ctx: GameContext,
  player: EnginePlayerState,
  drawn: EngineCardObject,
  sources: readonly EnginePermanent[],
): GameGen<void> {
  const def = getDefByOracleId(ctx, drawn.oracleId, drawn.name);
  if (!def.types.includes('Instant') && !def.types.includes('Sorcery')) return;
  for (const from of sources) {
    const outcome = yield {
      decisionType: 'general' as const,
      player: player.id,
      prompt: `${from.name}: reveal ${drawn.name} to copy it?`,
      options: [
        plainOption({ type: 'reveal', description: `Reveal ${drawn.name}`, verb: 'Reveal' }),
        plainOption({ type: 'decline', description: `Don't reveal it`, verb: 'Decline' }),
      ],
    };
    if (outcome.index !== 0) continue;
    revealCard(ctx, player.id, drawn);
    ctx.state.pendingTriggers.push({
      controllerId: player.id,
      sourceCardId: from.cardId,
      sourceObjectId: from.id,
      sourceOracleId: from.oracleId,
      sourceName: from.name,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [
          {
            op: 'castCopyOfDrawnCard',
            costsLess: 2,
            card: {
              oracleId: drawn.oracleId,
              name: drawn.name,
              typeLine: drawn.typeLine,
              oracleText: drawn.oracleText,
              manaCost: drawn.manaCost,
            },
          },
        ],
        description: `Copy ${drawn.name}, and you may cast the copy. It costs {2} less to cast.`,
      },
    });
  }
}

export function* resolveCurtainAct(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: CurtainAct,
  tools: CurtainActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'backupGrant': {
      const id = tools.target(effect.targetSlot);
      const perm = id === null || id === source.id ? undefined : findPermanent(ctx, id);
      if (perm !== undefined)
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} has ${source.name}'s backup abilities`,
          targetCardIds: [perm.cardId],
          targetObjectIds: [perm.id],
          kind: 'changeCharacteristics',
          changes: effect.changes,
          timestamp: ctx.state.nextTimestamp++,
        });
      return;
    }
    case 'castCopyOfDrawnCard':
      yield* castCopyOfHandCard(ctx, source, player, effect.card, effect.costsLess);
      return;
    case 'copyForEveryOther':
      yield* copyForEveryOther(ctx, player, tools.target(effect.target), tools.queueCopy);
      return;
    case 'empowerJace':
      yield* empowerJace(ctx, source, player, tools.amount(effect.count), tools);
      return;
    case 'mayCollectEvidenceX':
      yield* mayCollectEvidenceX(ctx, source, player, effect.then, tools.eventPlayer);
      return;
    case 'searchThenOwnerNames':
      if (tools.eventPlayer !== undefined)
        yield* searchThenOwnerNames(ctx, source, player, playerById(ctx, tools.eventPlayer));
      return;
    case 'takeOpponentsTokensThisTurn':
      ctx.state.tokenTakers = [
        ...(ctx.state.tokenTakers ?? []).filter((one) => one.turn === ctx.state.turnNumber),
        { playerId: player.id, turn: ctx.state.turnNumber },
      ];
  }
}
