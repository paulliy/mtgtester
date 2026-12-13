/**
 * Batch 18 readings:
 * - "As an additional cost to cast this spell, <A> or <B>" (Bone Shards, Bitter Triumph, Eaten
 *   Alive, Lightning Axe, Annihilating Glare, Disruption Protocol): the caster picks one while
 *   announcing the spell (CR 601.2b) and pays it with the other costs (CR 601.2h), so each choice
 *   is its own cast option; "discard a land card" / "discard a creature card" (Magmatic Insight,
 *   Survival of the Fittest) and "tap an untapped artifact you control" (Lodestone Myr) costs;
 * - "for each creature destroyed this way" (Fumigate, Kaya's Wrath, Blood Money, Death Begets
 *   Life, Bane of Progress): what the mass destroy put into a graveyard, as last known;
 * - "Counter target spell. Its controller mills three cards." (Didn't Say Please, Undermine,
 *   Countersquall): the countered spell's controller, as last known (CR 608.2h), and "counter
 *   target spell with mana value 4 or greater" (Disdainful Stroke).
 * The normal cast paths for one card of each are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EngineCardObject, EnginePermanent, GameContext } from '../src/state/types';
import { script } from './script';
import {
  bear,
  conjure,
  copies,
  gameConfig,
  island,
  keywordCreature,
  oracle,
  pumpStrict,
  pump,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch18-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(20, island) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}

const lands = (ctx: GameContext, color: string, n: number, seat = 'P1'): void => {
  for (let i = 0; i < n; i++)
    spawn(
      ctx,
      seat,
      oracle({
        name: `Cost Land ${seat}${color}${i}`,
        typeLine: 'Land',
        oracleText: `{T}: Add {${color}}.`,
      }),
    );
};

const named = (ctx: GameContext, name: string): EnginePermanent[] =>
  ctx.state.battlefield.filter((perm) => perm.name === name);
const life = (ctx: GameContext, seat: string): number => playerById(ctx, seat).life;

type CastPayload = Extract<PriorityActionPayload, { kind: 'castSpell' }>;

/** The cast options a seat has for one card in hand, with their descriptions. */
function castOptions(ctx: GameContext, seat: string, card: EngineCardObject) {
  return computePriorityOptions(ctx, playerById(ctx, seat)).filter(
    (option) => option.type === 'castSpell' && (option.payload as CastPayload).objectId === card.id,
  );
}

/** Cast with the option whose description matches, answering cost choices with `answer`. */
function cast(
  ctx: GameContext,
  seat: string,
  card: EngineCardObject,
  pattern: RegExp,
  targets = new Map<number, string>(),
  answer?: (decision: PendingDecision) => DecisionOutcome,
): void {
  const option = castOptions(ctx, seat, card).find((candidate) =>
    pattern.test(candidate.description),
  );
  expect(option, `${card.name} ${pattern}`).toBeDefined();
  const action = applyPriorityAction(ctx, playerById(ctx, seat), option!.payload as CastPayload, {
    index: 0,
    targets,
  });
  if (answer === undefined) pumpStrict(action);
  else pump(action, answer, { strict: true });
}

function drain(ctx: GameContext): void {
  pumpStrict(priorityCheckpoint(ctx));
  while (ctx.state.stack.length > 0) {
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
  }
}

const flier = () => keywordCreature('Test Flier', 'Flying', '{1}{U}', '1/1');

describe('batch 18: either-or additional costs, destroyed this way, countered spell controllers', () => {
  it('batch18-parse — every pinned card reads with no unmodeled line', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.modeled, `${card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
    expect(interpretCard(pinned('Bone Shards')).spellAdditionalCostChoices).toEqual([
      {
        description: 'sacrifice a creature',
        costs: [
          {
            kind: 'sacrificeOther',
            selector: {
              kind: 'allOf',
              of: [
                { kind: 'controller', who: 'you' },
                { kind: 'type', value: 'Creature' },
              ],
            },
            allowSelf: true,
          },
        ],
      },
      { description: 'discard a card', costs: [{ kind: 'discardCard' }] },
    ]);
    // "Sacrifice an artifact or creature" is one cost, not a choice.
    expect(
      interpretCard(pinned('Annihilating Glare')).spellAdditionalCostChoices?.map(
        (choice) => choice.description,
      ),
    ).toEqual(['pay {4}', 'sacrifice an artifact or creature']);
    expect(interpretCard(pinned("Kaya's Wrath")).spellAbility?.effects[1]).toEqual({
      op: 'gainLife',
      amount: { kind: 'destroyedThisWay', creature: true, controlledByYou: true },
    });
    expect(interpretCard(pinned("Didn't Say Please")).spellAbility?.effects).toEqual([
      { op: 'counter', target: 0 },
      { op: 'millTargetPlayer', target: { controllerOf: 0 }, count: 3 },
    ]);
    // The adventure face of Hypnotic Sprite reads the same mana value bound.
    const sprite = (
      JSON.parse(
        readFileSync(
          new URL('./fixtures/selected-spell-faces-oracle.json', import.meta.url),
          'utf8',
        ),
      ) as { cards: { card: OracleCard }[] }
    ).cards.find(({ card }) => card.name === 'Hypnotic Sprite // Mesmeric Glare')!.card;
    const glare = interpretCard(sprite);
    expect(glare.modeled).toBe(true);
    expect(JSON.stringify(glare.alternativeCasts)).toContain(
      '"filter":{"kind":"manaValueAtMost","n":3}',
    );
    // Without a mass destroy before it, "destroyed this way" counts nothing the card did.
    const orphan = interpretCard(
      oracle({
        name: 'Test Orphan Count',
        typeLine: 'Sorcery',
        oracleText: 'You gain 1 life for each creature destroyed this way.',
      }),
    );
    expect(orphan.modeled).toBe(false);
  });

  it('batch18-bone-shards — Bone Shards: one cast option per cost, and the chosen one is the one paid', () => {
    for (const choice of ['sacrifice', 'discard'] as const) {
      const ctx = pod(`bone-shards-${choice}`);
      lands(ctx, 'B', 1);
      const fodder = spawn(ctx, 'P1', bear());
      const victim = spawn(ctx, 'P2', bear());
      conjure(
        ctx,
        'P1',
        oracle({ name: 'Test Spare Card', typeLine: 'Instant', oracleText: 'Draw a card.' }),
        'hand',
      );
      const shards = conjure(ctx, 'P1', pinned('Bone Shards'), 'hand');
      expect(castOptions(ctx, 'P1', shards).map((option) => option.description)).toEqual([
        'Cast Bone Shards ({B}) — sacrifice a creature',
        'Cast Bone Shards ({B}) — discard a card',
      ]);
      cast(ctx, 'P1', shards, new RegExp(choice), new Map([[0, victim.id]]));
      drain(ctx);
      expect(ctx.state.battlefield.includes(victim)).toBe(false);
      const hand = playerById(ctx, 'P1').hand.map((card) => card.name);
      if (choice === 'sacrifice') {
        expect(ctx.state.battlefield.includes(fodder)).toBe(false);
        expect(hand).toEqual(['Test Spare Card']);
      } else {
        expect(ctx.state.battlefield.includes(fodder)).toBe(true);
        expect(hand).toEqual([]);
      }
    }
  });

  it('batch18-choice-unpayable — Bone Shards and Eaten Alive: only the choices you can pay are offered', () => {
    const ctx = pod('choice-unpayable');
    lands(ctx, 'B', 4);
    const target = spawn(ctx, 'P2', bear());
    const shards = conjure(ctx, 'P1', pinned('Bone Shards'), 'hand');
    // No creature to sacrifice and no other card to discard.
    expect(castOptions(ctx, 'P1', shards)).toHaveLength(0);
    const eaten = conjure(ctx, 'P1', pinned('Eaten Alive'), 'hand');
    // Bone Shards is now the other card in hand: discarding it is Bone Shards' only option.
    expect(castOptions(ctx, 'P1', shards).map((option) => option.description)).toEqual([
      'Cast Bone Shards ({B}) — discard a card',
    ]);
    // Eaten Alive: {B} plus {3}{B} is five mana; four lands pay neither choice.
    expect(castOptions(ctx, 'P1', eaten)).toHaveLength(0);
    lands(ctx, 'B', 1, 'P1');
    expect(castOptions(ctx, 'P1', eaten).map((option) => option.description)).toEqual([
      'Cast Eaten Alive ({3}{B}{B}) — pay {3}{B}',
    ]);
    cast(ctx, 'P1', eaten, /pay/, new Map([[0, target.id]]));
    drain(ctx);
    expect(ctx.state.battlefield.includes(target)).toBe(false);
    expect(ctx.state.exile.some((card) => card.name === 'Test Bear')).toBe(true);
    // A cast that names no choice is refused.
    const again = conjure(ctx, 'P1', pinned('Bone Shards'), 'hand');
    expect(() =>
      pumpStrict(
        applyPriorityAction(
          ctx,
          playerById(ctx, 'P1'),
          { kind: 'castSpell', objectId: again.id, fromCommand: false },
          { index: 0, targets: new Map([[0, target.id]]) },
        ),
      ),
    ).toThrow();
  });

  it('batch18-bitter-triumph-life — Bitter Triumph: paying 3 life instead of discarding', () => {
    const ctx = pod('bitter-triumph');
    lands(ctx, 'B', 2);
    const target = spawn(ctx, 'P2', bear());
    const triumph = conjure(ctx, 'P1', pinned('Bitter Triumph'), 'hand');
    // No other card in hand: only the life payment.
    expect(castOptions(ctx, 'P1', triumph).map((option) => option.description)).toEqual([
      'Cast Bitter Triumph ({1}{B}) — pay 3 life',
    ]);
    const before = life(ctx, 'P1');
    cast(ctx, 'P1', triumph, /life/, new Map([[0, target.id]]));
    expect(life(ctx, 'P1')).toBe(before - 3);
    drain(ctx);
    expect(ctx.state.battlefield.includes(target)).toBe(false);
  });

  it('batch18-survival-typed-discard — Survival of the Fittest: the discard must be a creature card', () => {
    const ctx = pod('survival');
    lands(ctx, 'G', 2);
    spawn(ctx, 'P1', pinned('Survival of the Fittest'));
    conjure(ctx, 'P1', bear(), 'library');
    const spare = conjure(
      ctx,
      'P1',
      oracle({ name: 'Test Spare Card', typeLine: 'Instant', oracleText: 'Draw a card.' }),
      'hand',
    );
    const activations = () =>
      computePriorityOptions(ctx, playerById(ctx, 'P1')).filter(
        (option) => option.type === 'activateAbility' && option.description.includes('Survival'),
      );
    expect(activations()).toHaveLength(0);
    const fodder = conjure(ctx, 'P1', keywordCreature('Test Fodder', '', '{1}', '1/1'), 'hand');
    expect(activations()).toHaveLength(1);
    pump(
      applyPriorityAction(
        ctx,
        playerById(ctx, 'P1'),
        activations()[0]!.payload as PriorityActionPayload,
        { index: 0, targets: new Map() },
      ),
      (decision) => {
        const index = decision.options.findIndex((option) => /Test Bear/.test(option.description));
        return { index: Math.max(index, 0), targets: new Map() };
      },
      { strict: true },
    );
    pump(resolveTopOfStack(ctx), script([{ prompt: /search|find|choose/i, choose: /Test Bear/ }]));
    const p1 = playerById(ctx, 'P1');
    // The creature card was the cost; the instant could not be.
    expect(p1.graveyard.map((card) => card.name)).toEqual([fodder.name]);
    expect(p1.hand.map((card) => card.name).sort()).toEqual([spare.name, 'Test Bear'].sort());
  });

  it('batch18-fumigate — Fumigate and Kaya’s Wrath: count what was destroyed, not what survived', () => {
    for (const card of ['Fumigate', "Kaya's Wrath"]) {
      const ctx = pod(`wrath-${card}`);
      lands(ctx, card === 'Fumigate' ? 'W' : 'B', 5);
      if (card !== 'Fumigate') lands(ctx, 'W', 2);
      spawn(ctx, 'P1', bear());
      spawn(ctx, 'P1', bear(), { isToken: true });
      spawn(ctx, 'P2', bear());
      spawn(ctx, 'P2', keywordCreature('Test Wall', 'Indestructible', '{1}', '0/4'));
      const spell = conjure(ctx, 'P1', pinned(card), 'hand');
      const before = life(ctx, 'P1');
      cast(ctx, 'P1', spell, /^Cast/);
      drain(ctx);
      expect(named(ctx, 'Test Bear')).toHaveLength(0);
      expect(named(ctx, 'Test Wall')).toHaveLength(1);
      // Fumigate: all three destroyed, the token too; Kaya's Wrath: only the two P1 controlled.
      expect(life(ctx, 'P1') - before).toBe(card === 'Fumigate' ? 3 : 2);
    }
  });

  it('batch18-blood-money — Blood Money: a tapped Treasure for each nontoken creature destroyed', () => {
    const ctx = pod('blood-money');
    lands(ctx, 'B', 7);
    spawn(ctx, 'P1', bear());
    spawn(ctx, 'P2', bear());
    spawn(ctx, 'P2', bear(), { isToken: true });
    const spell = conjure(ctx, 'P1', pinned('Blood Money'), 'hand');
    cast(ctx, 'P1', spell, /^Cast/);
    drain(ctx);
    const treasures = named(ctx, 'Treasure');
    expect(treasures).toHaveLength(2);
    expect(treasures.every((perm) => perm.tapped && perm.controllerId === 'P1')).toBe(true);
  });

  it('batch18-bane-of-progress — Bane of Progress: its enters trigger counts permanents destroyed this way', () => {
    const ctx = pod('bane');
    lands(ctx, 'G', 6);
    spawn(ctx, 'P1', oracle({ name: 'Test Relic', typeLine: 'Artifact', manaCost: '{1}' }));
    spawn(ctx, 'P2', oracle({ name: 'Test Relic', typeLine: 'Artifact', manaCost: '{1}' }));
    spawn(ctx, 'P2', oracle({ name: 'Test Charm', typeLine: 'Enchantment', manaCost: '{1}' }));
    spawn(
      ctx,
      'P2',
      oracle({
        name: 'Test Darksteel Relic',
        typeLine: 'Artifact',
        manaCost: '{0}',
        oracleText: 'Indestructible',
      }),
    );
    const bane = conjure(ctx, 'P1', pinned('Bane of Progress'), 'hand');
    cast(ctx, 'P1', bane, /^Cast/);
    drain(ctx);
    const body = named(ctx, 'Bane of Progress')[0]!;
    expect(named(ctx, 'Test Relic')).toHaveLength(0);
    expect(named(ctx, 'Test Darksteel Relic')).toHaveLength(1);
    expect(body.counters['+1/+1']).toBe(3);
  });

  it('batch18-didnt-say-please — Didn’t Say Please: the countered spell’s controller mills, not you', () => {
    const ctx = pod('didnt-say-please');
    lands(ctx, 'U', 3);
    lands(ctx, 'R', 1, 'P2');
    const bolt = conjure(
      ctx,
      'P2',
      oracle({
        name: 'Test Spark',
        typeLine: 'Instant',
        manaCost: '{R}',
        oracleText: 'Test Spark deals 1 damage to any target.',
      }),
      'hand',
    );
    cast(ctx, 'P2', bolt, /^Cast/, new Map([[0, 'P1']]));
    const spell = ctx.state.stack[0]!;
    const please = conjure(ctx, 'P1', pinned("Didn't Say Please"), 'hand');
    const libraries = () => ['P1', 'P2'].map((seat) => playerById(ctx, seat).library.length);
    const [p1Before, p2Before] = libraries();
    cast(ctx, 'P1', please, /^Cast/, new Map([[0, spell.id]]));
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.stack).toHaveLength(0);
    expect(playerById(ctx, 'P2').graveyard.map((card) => card.name)).toContain('Test Spark');
    expect(libraries()).toEqual([p1Before, p2Before! - 3]);
    expect(life(ctx, 'P1')).toBe(40);
  });

  it('batch18-undermine — Undermine and Countersquall: the countered spell’s controller loses life', () => {
    for (const card of ['Undermine', 'Countersquall']) {
      const ctx = pod(`counter-${card}`);
      lands(ctx, 'U', 2);
      lands(ctx, 'B', 1);
      lands(ctx, 'R', 1, 'P2');
      const bolt = conjure(
        ctx,
        'P2',
        oracle({
          name: 'Test Spark',
          typeLine: 'Instant',
          manaCost: '{R}',
          oracleText: 'Test Spark deals 1 damage to any target.',
        }),
        'hand',
      );
      cast(ctx, 'P2', bolt, /^Cast/, new Map([[0, 'P1']]));
      const spell = ctx.state.stack[0]!;
      const counter = conjure(ctx, 'P1', pinned(card), 'hand');
      cast(ctx, 'P1', counter, /^Cast/, new Map([[0, spell.id]]));
      pumpStrict(resolveTopOfStack(ctx));
      expect(life(ctx, 'P2')).toBe(card === 'Undermine' ? 37 : 38);
      expect(life(ctx, 'P1')).toBe(40);
    }
  });

  it('batch18-disdainful-stroke — Disdainful Stroke: a spell of mana value 4 or more, never 3', () => {
    const ctx = pod('disdainful');
    lands(ctx, 'U', 2);
    lands(ctx, 'G', 7, 'P2');
    const big = conjure(
      ctx,
      'P2',
      oracle({
        name: 'Test Big Instant',
        typeLine: 'Instant',
        manaCost: '{3}{G}',
        oracleText: 'Draw a card.',
      }),
      'hand',
    );
    const small = conjure(
      ctx,
      'P2',
      oracle({
        name: 'Test Small Instant',
        typeLine: 'Instant',
        manaCost: '{2}{G}',
        oracleText: 'Draw a card.',
      }),
      'hand',
    );
    cast(ctx, 'P2', small, /^Cast/);
    cast(ctx, 'P2', big, /^Cast/);
    const stroke = conjure(ctx, 'P1', pinned('Disdainful Stroke'), 'hand');
    const targets = castOptions(ctx, 'P1', stroke)[0]!.targets![0]!.options;
    const bigSpell = ctx.state.stack.find((entry) => entry.sourceCardId === big.cardId)!;
    const smallSpell = ctx.state.stack.find((entry) => entry.sourceCardId === small.cardId)!;
    expect(targets).toContain(bigSpell.id);
    expect(targets).not.toContain(smallSpell.id);
  });

  it('batch18-whiptongue — Whiptongue Hydra: only fliers die, and it grows by that many', () => {
    const ctx = pod('whiptongue');
    lands(ctx, 'G', 6);
    spawn(ctx, 'P2', flier());
    spawn(ctx, 'P2', flier());
    spawn(ctx, 'P2', bear());
    const hydra = conjure(ctx, 'P1', pinned('Whiptongue Hydra'), 'hand');
    cast(ctx, 'P1', hydra, /^Cast/);
    drain(ctx);
    expect(named(ctx, 'Test Flier')).toHaveLength(0);
    expect(named(ctx, 'Test Bear')).toHaveLength(1);
    expect(named(ctx, 'Whiptongue Hydra')[0]!.counters['+1/+1']).toBe(2);
  });
});
