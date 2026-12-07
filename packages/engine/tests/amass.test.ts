/**
 * Amass sentences (CR 701.47a): "Amass Orcs 2" puts two +1/+1 counters on an Army you control,
 * creating a 0/0 black Orc Army token first if you control none, and the Army becomes an Orc too.
 * "Amass Zombies X, where X is …" counts X as the effect resolves (CR 608.2h).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { conjure, copies, forest, gameConfig, pumpStrict } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/amass-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const swarming = pinned('Swarming of Moria');
const rage = pinned('Rage into the Valley');
const endgame = pinned('Commence the Endgame');
const faces = JSON.parse(
  readFileSync(new URL('./fixtures/selected-spell-faces-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const goblin = faces.cards.find(
  (entry) => entry.card.name === 'Great Ugly-Looking Goblin // Clap! Snap!',
)!.card;

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(12, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 3,
    phase: 'precombatMain',
    step: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const armies = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) =>
    computeCharacteristics(ctx, perm).subtypes.includes('Army'),
  );

/** Cast `card` from P1's hand through the normal cast path and resolve it. */
function cast(ctx: GameContext, card: OracleCard, mana: string[]) {
  const inHand = conjure(ctx, 'P1', card, 'hand');
  addMana(
    p(ctx, 'P1'),
    mana.map((symbol) => ({ symbol }) as never),
  );
  const option = computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === inHand.id;
  });
  expect(option, `${card.name} is castable`).toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
  pumpStrict(resolveTopOfStack(ctx));
}

describe('amass sentences', () => {
  it('amass-pinned-interpret — each pinned card is modeled by the interpreter with the amass op', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(JSON.stringify(def), entry.card.name).toContain('"op":"amass"');
    }
    expect(interpretCard(swarming).spellAbility?.effects.at(-1)).toEqual({
      op: 'amass',
      subtype: 'Orc',
      count: { kind: 'const', n: 2 },
    });
    expect(interpretCard(endgame).spellAbility?.effects.at(-1)).toMatchObject({
      op: 'amass',
      subtype: 'Zombie',
    });
  });

  it('amass-creates-army — with no Army, a 0/0 Orc Army is created and gets the counters', () => {
    const ctx = pod('amass-create');
    cast(ctx, swarming, ['C', 'C', 'R']);
    const [army] = armies(ctx);
    expect(armies(ctx)).toHaveLength(1);
    expect(army!.controllerId).toBe('P1');
    expect(army!.counters['+1/+1']).toBe(2);
    expect(computeCharacteristics(ctx, army!).subtypes).toEqual(expect.arrayContaining(['Orc']));
    expect(ctx.state.battlefield.filter((perm) => perm.name === 'Treasure')).toHaveLength(1);
  });

  it('amass-grows-existing-army — a second amass adds to the same Army and adds its type', () => {
    const ctx = pod('amass-grow');
    cast(ctx, swarming, ['C', 'C', 'R']);
    cast(ctx, rage, ['C', 'C', 'B']);
    expect(armies(ctx)).toHaveLength(1);
    const [army] = armies(ctx);
    expect(army!.counters['+1/+1']).toBe(4);
    expect(computeCharacteristics(ctx, army!).subtypes).toEqual(
      expect.arrayContaining(['Orc', 'Goblin', 'Army']),
    );
    expect(p(ctx, 'P1').life).toBe(39);
  });

  it('amass-x-counted-on-resolution — Commence the Endgame counts the hand after its draws', () => {
    const ctx = pod('amass-x');
    // Two cards already in hand, plus the two the spell draws first.
    conjure(ctx, 'P1', swarming, 'hand');
    conjure(ctx, 'P1', rage, 'hand');
    cast(ctx, endgame, ['C', 'C', 'C', 'C', 'U', 'U']);
    expect(p(ctx, 'P1').hand).toHaveLength(4);
    const [army] = armies(ctx);
    expect(army!.counters['+1/+1']).toBe(4);
    expect(computeCharacteristics(ctx, army!).subtypes).toEqual(expect.arrayContaining(['Zombie']));
  });

  it('amass-adventure-face — Clap! Snap! amasses Goblins 2 and goes on an adventure', () => {
    const ctx = pod('amass-adventure');
    expect(interpretCard(goblin).modeled).toBe(true);
    const inHand = conjure(ctx, 'P1', goblin, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'C' }, { symbol: 'B' }] as never);
    const option = computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
      const payload = candidate.payload as PriorityActionPayload;
      return (
        payload.kind === 'castSpell' &&
        payload.objectId === inHand.id &&
        (payload as { alternativeCast?: string }).alternativeCast === 'adventure'
      );
    });
    expect(option, 'Clap! Snap! is castable').toBeDefined();
    pumpStrict(
      applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
    );
    pumpStrict(resolveTopOfStack(ctx));
    const [army] = armies(ctx);
    expect(army!.counters['+1/+1']).toBe(2);
    expect(computeCharacteristics(ctx, army!).subtypes).toEqual(
      expect.arrayContaining(['Goblin', 'Army']),
    );
    expect(ctx.state.exile.some((card) => card.cardId === inHand.cardId)).toBe(true);
  });
});
