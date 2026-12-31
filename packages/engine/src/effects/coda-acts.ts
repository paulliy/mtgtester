/**
 * What a few one-off cards do that nothing else does: trading a creature for a spell (Perplexing
 * Chimera), cards cast from the graveyard as Adventures (Mosswood Dreadknight), countering an ability
 * and silencing its permanent (Tishana's Tidebinder), copies of remembered cards (Altaïr).
 */
import type { PlayerId } from '@mtg/shared';

import type { CharacteristicChange, Effect } from '../cards/ability';
import { allOf, ofSubtype, ofType } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import {
  changeController,
  createTokenGroups,
  moveObjects,
  tokenSpecCopying,
} from '../state/objects';
import {
  findPermanent,
  getDefByOracleId,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { computeCharacteristics } from './continuous';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { hide } from './creature-feats';
import { lasting } from './creature-acts';
import {
  counterStackObject,
  enterExtrasAttacking,
  pushGroupRemoval,
  type EffectSource,
} from './resolve';
import { ask, cardMatches, inExile } from './trigger-gambits';
import { castVotes, finishVoting } from './votes';

/** Effects this module carries out. */
export type CodaAct = Extract<
  Effect,
  {
    op:
      | 'castableAsAdventure'
      | 'changeChosenWhileSourceRemains'
      | 'copyChosenTypesLoyaltyThisTurn'
      | 'counterAbilitiesThenSilence'
      | 'exileFromGraveyardThen'
      | 'exileThenCopyRemembered'
      | 'exileTopsHiddenWhileYouControl'
      | 'exileTopsPerAttackedPlayer'
      | 'swapSourceForCastSpell'
      | 'voteFellowshipOrAid';
  }
>;

export interface CodaActTools {
  run: (effects: Effect[]) => GameGen<void>;
  permanents: (slot: number) => EnginePermanent[];
  /** Every object a slot names that is still a legal target. */
  chosen: (slot: number) => string[];
  /** The graveyard cards a slot names that are still legal targets. */
  cards: (slot: number) => EngineCardObject[];
  source: () => EnginePermanent | undefined;
  chooseNewTargets: (spell: EngineStackObject) => GameGen<void>;
}

const CREATURE = ofType('Creature');

/** Change `perm` for as long as the source stays on the battlefield; nothing if it's gone (611.2b). */
function changeWhileSourceRemains(
  ctx: GameContext,
  source: EffectSource,
  here: EnginePermanent | undefined,
  perms: readonly EnginePermanent[],
  changes: CharacteristicChange[],
  what: string,
): void {
  if (here === undefined) return;
  for (const perm of perms)
    lasting(ctx, source, perm, `${perm.name} ${what} while ${source.name} remains`, {
      kind: 'changeCharacteristics',
      changes,
      whileSourceObjectId: here.id,
    });
}

/** Perplexing Chimera: the whole exchange happens, or none of it (CR 701.12a). */
function* swapSourceForCastSpell(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  stackObjectId: string | undefined,
  tools: CodaActTools,
): GameGen<void> {
  const spell = ctx.state.stack.find((entry) => entry.id === stackObjectId);
  const here = tools.source();
  if (spell === undefined || here === undefined || here.controllerId === spell.controllerId) return;
  if (
    (yield* ask(player.id, `${source.name}: exchange control of it and ${spell.description}?`, [
      'Exchange control',
      "Don't exchange",
    ])) !== 0
  )
    return;
  const [spellTo, permanentTo] = [here.controllerId, spell.controllerId];
  spell.controllerId = spellTo;
  changeController(ctx, here, permanentTo);
  for (const [target, newController] of [
    [spell.description, spellTo],
    [here.name, permanentTo],
  ] as const)
    emit(ctx, 'gainControl', { source: source.name, target, newController });
  if (spellTo === player.id) yield* tools.chooseNewTargets(spell);
}

/** Altaïr: the remembered cards are copied as they are in exile, all at once. */
function* exileThenCopyRemembered(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'exileThenCopyRemembered' }>,
  tools: CodaActTools,
): GameGen<void> {
  for (const card of inExile(
    ctx,
    yield* moveObjects(ctx, tools.cards(effect.targetSlot), { zone: 'exile' }),
  ))
    card.exileCounters = {
      ...card.exileCounters,
      [effect.counter]: (card.exileCounters?.[effect.counter] ?? 0) + 1,
    };
  const remembered = ctx.state.exile.filter(
    (card) =>
      card.ownerId === player.id &&
      (card.exileCounters?.[effect.counter] ?? 0) > 0 &&
      cardMatches(ctx, source, card, CREATURE),
  );
  if (remembered.length === 0) return;
  const before = new Set(ctx.state.battlefield.map((perm) => perm.id));
  yield* createTokenGroups(
    ctx,
    [
      {
        id: player.id,
        tokens: remembered.map((card) => ({
          spec: tokenSpecCopying(
            ctx,
            { ...card, transformed: false } as unknown as EnginePermanent,
            false,
          ),
          count: 1,
        })),
      },
    ],
    true,
  );
  // "Those tokens" include a replacement's additions (CR 614.1c).
  const made = ctx.state.battlefield.filter((perm) => perm.isToken && !before.has(perm.id));
  // They attack only during combat, under the attacking player's control (CR 506.3b).
  if (player.id === ctx.state.currentTurnPlayer)
    yield* enterExtrasAttacking(
      ctx,
      player,
      source.name,
      made,
      opponentsOf(ctx, player.id)
        .filter((one) => !one.hasLost)
        .map((one) => one.id),
      true,
    );
  if (made.length > 0) pushGroupRemoval(ctx, source, player.id, made, 'exile', 'endOfCombat');
}

/** Elrond: every vote is cast before any is revealed, then acted on (CR 701.38). */
function* voteFellowshipOrAid(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  tools: CodaActTools,
): GameGen<void> {
  const choices = ['fellowship', 'aid'] as const;
  const order = playersInApnapOrder(ctx).filter((one) => !one.hasLost);
  const start = Math.max(
    0,
    order.findIndex((one) => one.id === player.id),
  );
  const cast: { voter: PlayerId; choice: string }[] = [];
  for (const voter of [...order.slice(start), ...order.slice(0, start)])
    for (const vote of yield* castVotes(
      ctx,
      voter.id,
      `${source.name}: secretly vote for fellowship or aid.`,
      choices.map((choice) =>
        plainOption({
          type: 'vote',
          description: `Vote for ${choice}`,
          verb: `Vote for ${choice}`,
        }),
      ),
    ))
      cast.push({ voter: voter.id, choice: choices[vote] as string });
  for (const { voter, choice } of cast)
    emit(ctx, 'vote', { source: source.name, voter, name: choice }, voter);
  finishVoting(ctx, player.id, cast);
  const taken = new Set<EnginePermanent>();
  for (const { voter, choice } of cast) {
    if (choice !== 'fellowship') continue;
    const perm: EnginePermanent | null = yield* chooseCard<EnginePermanent>(ctx, {
      player: voter,
      prompt: `${source.name}: choose a creature you control; ${player.id} gains control of it`,
      cards: ctx.state.battlefield.filter(
        (one) =>
          one.controllerId === voter && computeCharacteristics(ctx, one).types.includes('Creature'),
      ),
      type: 'pickPermanent',
      verb: 'Choose',
    });
    if (perm !== null) taken.add(perm);
  }
  for (const perm of taken) {
    if (perm.controllerId !== player.id) {
      emit(ctx, 'gainControl', {
        source: source.name,
        target: perm.name,
        newController: player.id,
      });
      changeController(ctx, perm, player.id);
    }
    lasting(ctx, source, perm, `${perm.name} can't attack its owner`, {
      kind: 'changeCharacteristics',
      changes: [{ op: { layer: 6, addRuleStatic: { kind: 'cantAttackOwner' } } }],
    });
  }
  for (const { choice } of cast)
    if (choice === 'aid')
      yield* tools.run([
        {
          op: 'putCountersEach',
          selector: allOf(CREATURE, { kind: 'controller', who: 'you' }),
          counter: '+1/+1',
          count: { kind: 'const', n: 1 },
        },
      ]);
}

/** Tishana's Tidebinder: only an ability this really countered costs its permanent anything. */
function* counterAbilitiesThenSilence(
  ctx: GameContext,
  source: EffectSource,
  ids: readonly string[],
  tools: CodaActTools,
): GameGen<void> {
  for (const id of ids) {
    const entry = ctx.state.stack.find((one) => one.id === id && one.kind !== 'spell');
    if (entry === undefined) continue;
    yield* counterStackObject(ctx, source, id);
    if (ctx.state.stack.includes(entry)) continue;
    const perm = findPermanent(ctx, entry.sourceId);
    if (
      perm === undefined ||
      !computeCharacteristics(ctx, perm).types.some((type) =>
        ['Artifact', 'Creature', 'Planeswalker'].includes(type),
      )
    )
      continue;
    changeWhileSourceRemains(
      ctx,
      source,
      tools.source(),
      [perm],
      [{ op: { layer: 6, loseAllAbilities: true } }],
      'loses all abilities',
    );
  }
}

/** Leori: the types any planeswalker card in this game has, on either face, are the ones to name. */
function* copyChosenTypesLoyalty(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  tools: CodaActTools,
): GameGen<void> {
  const types = [
    ...new Set(
      [...ctx.defs.values()].flatMap((def) =>
        [def, ...(def.backFace === undefined ? [] : [def.backFace])].flatMap((face) =>
          face.typeLine.includes('Planeswalker') ? face.subtypes : [],
        ),
      ),
    ),
  ];
  // Those you could activate first: the default is a type that does something.
  const mine = new Set(
    ctx.state.battlefield
      .filter((perm) => perm.controllerId === player.id)
      .flatMap((perm) => {
        const chars = computeCharacteristics(ctx, perm);
        return chars.types.includes('Planeswalker') ? chars.subtypes : [];
      }),
  );
  types.sort((a, b) => Number(mine.has(b)) - Number(mine.has(a)) || a.localeCompare(b));
  if (types.length === 0) return;
  const type =
    types[
      yield* ask(
        player.id,
        `${source.name}: choose a planeswalker type`,
        types.map((one) => `Choose ${one}`),
      )
    ];
  if (type === undefined) return;
  yield* tools.run([
    {
      op: 'thisTurnAbility',
      abilities: [
        {
          kind: 'triggered',
          trigger: {
            when: 'activatesAbility',
            player: 'you',
            sourceFilter: allOf(ofType('Planeswalker'), ofSubtype(type)),
          },
          targets: [],
          effects: [{ op: 'copyActivatedAbility' }],
          description: `Whenever you activate an ability of a ${type} planeswalker, copy that ability.`,
        },
      ],
    },
  ]);
}

export function* resolveCodaAct(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: CodaAct,
  tools: CodaActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'castableAsAdventure': {
      // Only the card this permanent became, and only in its own graveyard (CR 400.7e).
      const card = player.graveyard.find(
        (one) => one.cardId === source.cardId && one.leftBattlefieldObjectId === source.id,
      );
      const def = card && getDefByOracleId(ctx, card.oracleId, card.name);
      if (
        card === undefined ||
        def?.alternativeCasts?.some((alt) => alt.kind === 'adventure') !== true
      )
        return;
      card.castableAsAdventure = { playerId: player.id, grantedTurn: ctx.state.turnNumber };
      return;
    }
    case 'changeChosenWhileSourceRemains':
      changeWhileSourceRemains(
        ctx,
        source,
        tools.source(),
        tools.permanents(effect.targetSlot),
        effect.changes,
        'is changed',
      );
      return;
    case 'copyChosenTypesLoyaltyThisTurn':
      yield* copyChosenTypesLoyalty(ctx, source, player, tools);
      return;
    case 'counterAbilitiesThenSilence':
      yield* counterAbilitiesThenSilence(ctx, source, tools.chosen(effect.targetSlot), tools);
      return;
    case 'exileFromGraveyardThen': {
      // Exactly that many in the graveyard leaves nothing to choose.
      const chosen: EngineCardObject[] =
        player.graveyard.length === effect.count ? [...player.graveyard] : [];
      while (chosen.length < effect.count) {
        const card: EngineCardObject | null = yield* chooseCard<EngineCardObject>(ctx, {
          player: player.id,
          prompt: `${source.name}: exile ${effect.count - chosen.length} more from your graveyard`,
          cards: player.graveyard.filter((one) => !chosen.includes(one)),
          type: 'pickCard',
          verb: 'Exile',
        });
        if (card === null) return;
        chosen.push(card);
      }
      yield* moveObjects(ctx, chosen, { zone: 'exile' });
      yield* tools.run(effect.then);
      return;
    }
    case 'exileThenCopyRemembered':
      yield* exileThenCopyRemembered(ctx, source, player, effect, tools);
      return;
    case 'exileTopsHiddenWhileYouControl':
      for (const card of yield* hide(ctx, player, player.library.slice(0, effect.count))) {
        grantExiledPlay(ctx, player.id, card, { until: 'whileExiled' });
        card.playableIfYouControl = effect.selector;
      }
      return;
    case 'exileTopsPerAttackedPlayer': {
      const attacked = new Set(
        ctx.state.battlefield.flatMap((perm) =>
          perm.attacking === null || perm.attackingPlaneswalker !== null ? [] : [perm.attacking],
        ),
      ).size;
      if (attacked === 0) return;
      yield* tools.run([
        {
          op: 'thisTurnAbility',
          abilities: [],
          ruleStatics: [
            { kind: 'costReduction', amount: { kind: 'const', n: attacked }, fromExile: true },
          ],
        },
      ]);
      for (const card of inExile(
        ctx,
        yield* moveObjects(ctx, player.library.slice(0, attacked), { zone: 'exile' }),
      ))
        grantExiledPlay(ctx, player.id, card, { until: 'endOfTurn', castOnly: true });
      return;
    }
    case 'swapSourceForCastSpell':
      yield* swapSourceForCastSpell(ctx, source, player, effect.stackObjectId, tools);
      return;
    case 'voteFellowshipOrAid':
      yield* voteFellowshipOrAid(ctx, source, player, tools);
  }
}
