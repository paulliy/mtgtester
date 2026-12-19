/**
 * Batch 35 readings:
 * - "Create a [tapped] token that's a copy of this creature/Equipment" (Stormsplitter, Bloodforged
 *   Battle-Axe, Compy Swarm, Biowaste Blob): the source itself, its last known copiable values
 *   once it has left (CR 608.2h, 707.2); "Exile that token at the beginning of the next end step"
 *   follows it.
 * - "If you control a commander" (Biowaste Blob): anyone's commander you control (CR 903.3).
 * - "Whenever a source you control deals noncombat damage to an opponent" (Niv-Mizzet,
 *   Visionary; Chandra's Pyreling): any source, a spell included; combat damage does not count.
 * - "Destroy up to one target X and up to one target Y" (Sword of Sinew and Steel): two
 *   variable-count slots announced together.
 * - "Destroy all permanents other than this Equipment" (Worldslayer) and "transform this
 *   Equipment" (Dowsing Dagger).
 * - "…and you may return up to one target … card" (Sword of Light and Shadow): one slot, and the
 *   return is still a choice as the trigger resolves (CR 608.2d). The "and" splitter's trial
 *   parse no longer leaves a phantom count slot behind.
 * - "Put target … card from a graveyard onto the battlefield under your control" (Virtue of
 *   Persistence, Quest for the Necropolis).
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest; a scenario has no commander seat, so Biowaste Blob's condition is
 * proved here.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { runBeginningAndPrecombatMain } from '../src/turn/turn';
import { copies, forest, gameConfig, oracle, pick, pump, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch35-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...pinned('Biowaste Blob'),
    name: 'Probe',
    oracleId: 'probe',
    manaCost: '{2}',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

const general = oracle({
  name: 'Lab General',
  typeLine: 'Legendary Creature — Human',
  power: '3',
  toughness: '3',
});

function upkeepPod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 5,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const blobs = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) => perm.name === 'Biowaste Blob');

describe('batch 35', () => {
  it('batch35-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch35-refusals', () => {
    // A copy of something other than the source ("a copy of target creature") is not this form.
    expect(
      probe(
        "When this creature enters, create a token that's a copy of target creature you control.",
      ).modeled,
    ).toBe(false);
    // "Deals combat damage" to an opponent is not the noncombat head.
    expect(
      probe(
        'Whenever a source you control deals combat damage to an opponent, you draw that many cards.',
      ).modeled,
    ).toBe(false);
  });

  it('batch35-ir', () => {
    expect(interpretCard(pinned('Compy Swarm')).triggers[0]!.effects).toEqual([
      { op: 'createTokenCopyOf', ref: 'source', count: { kind: 'const', n: 1 }, tapped: true },
    ]);
    expect(interpretCard(pinned('Niv-Mizzet, Visionary')).triggers[0]!.trigger).toEqual({
      when: 'playerDealtDamage',
      player: 'opponent',
      sourceController: 'you',
      noncombat: true,
    });
    const sword = interpretCard(pinned('Sword of Light and Shadow')).triggers[0]!;
    expect(sword.targets).toHaveLength(1);
    // The return stays a choice as the trigger resolves (CR 608.2d), after its target is chosen.
    expect(sword.effects).toEqual([
      { op: 'gainLife', amount: { kind: 'const', n: 3 } },
      {
        op: 'chooseOne',
        options: [
          {
            effects: [{ op: 'graveyardToHandEachChosen', targetSlot: 0 }],
            description: 'Return the chosen card',
          },
          { effects: [], description: "Don't return it" },
        ],
      },
    ]);
    expect(interpretCard(pinned('Worldslayer')).triggers[0]!.effects).toEqual([
      { op: 'destroyEach', selector: { kind: 'other' } },
    ]);
  });

  it('biowaste-blob-copies-with-a-commander — controlling a commander, the upkeep makes a copy', () => {
    const ctx = upkeepPod('blob-commander');
    spawn(ctx, 'P1', pinned('Biowaste Blob'));
    spawn(ctx, 'P1', general, { isCommander: true });
    pump(runBeginningAndPrecombatMain(ctx), (decision) => pick(decision, /^Pass priority$/), {
      strict: true,
    });
    expect(blobs(ctx)).toHaveLength(2);
    expect(blobs(ctx).filter((blob) => blob.isToken)).toHaveLength(1);
  });

  it('biowaste-blob-no-commander-no-copy — without a commander, or with only an opponent’s, no copy', () => {
    const ctx = upkeepPod('blob-none');
    spawn(ctx, 'P1', pinned('Biowaste Blob'));
    spawn(ctx, 'P1', general);
    spawn(ctx, 'P2', general, { isCommander: true });
    pump(runBeginningAndPrecombatMain(ctx), (decision) => pick(decision, /^Pass priority$/), {
      strict: true,
    });
    expect(blobs(ctx)).toHaveLength(1);
  });
});
