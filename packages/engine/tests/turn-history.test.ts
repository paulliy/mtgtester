/**
 * "This turn" history conditions:
 * - revolt, "if a permanent left the battlefield under your control this turn" (Hidden Stockpile);
 * - descend, "if you descended this turn": a permanent card was put into your graveyard from
 *   anywhere this turn (CR 700.11, Enterprising Scallywag);
 * - "if a card left your graveyard this turn" (Relic Retriever);
 * - "if <a | N or more> <subject> entered the battlefield / died under your control this turn"
 *   (Malcator, Oath of Liliana, Denethor), read from records written as each event happens, so a
 *   permanent that since left still counts.
 * The full cast and activation paths are in the Hidden Stockpile, Enterprising Scallywag,
 * Malcator, Relic Retriever and Denethor scenario files.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import type { Condition } from '../src/cards/condition';
import { evaluateCondition } from '../src/cards/condition';
import { interpretCard } from '../src/cards/interpret';
import { TREASURE } from '../src/cards/tokens';
import { executeAbility } from '../src/effects/resolve';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { createGame } from '../src/state/game';
import { createToken, moveObject, moveObjects, playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { pinStore } from './scenario/pin-store';
import { conjure, copies, forest, gameConfig, oracle, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/turn-history-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(8, forest) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  // A card that counts the entered and died records: a game with none skips them.
  spawn(ctx, 'P2', pinned('Oath of Liliana'));
  return ctx;
}

const holds = (ctx: GameContext, condition: Condition, controllerId: 'P1' | 'P2'): boolean =>
  evaluateCondition(ctx, condition, {
    cardId: `watcher-${controllerId}`,
    controllerId,
  });

const bear = () =>
  oracle({ name: 'History Bear', typeLine: 'Creature — Bear', power: '2', toughness: '2' });
const relic = () => oracle({ name: 'History Relic', typeLine: 'Artifact', manaCost: '{1}' });
const ritual = () =>
  oracle({ name: 'History Ritual', typeLine: 'Sorcery', manaCost: '{B}', oracleText: '' });

const LEFT: Condition = { kind: 'turnHistoryHappened', event: 'permanentLeftBattlefield' };
const DESCENDED: Condition = { kind: 'turnHistoryHappened', event: 'descended' };
const LEFT_GRAVEYARD: Condition = { kind: 'turnHistoryHappened', event: 'cardLeftGraveyard' };
const CREATURE_DIED: Condition = {
  kind: 'turnHistoryCount',
  event: 'died',
  selector: { kind: 'type', value: 'Creature' },
  cmp: '>=',
  n: 1,
};
const artifactsEntered = (n: number): Condition => ({
  kind: 'turnHistoryCount',
  event: 'entered',
  selector: { kind: 'type', value: 'Artifact' },
  cmp: '>=',
  n,
});

function destroyAll(ctx: GameContext): void {
  pumpStrict(
    executeAbility(
      ctx,
      { cardId: 'history-wrath', oracleId: 'history-wrath', name: 'Wrath', controllerId: 'P2' },
      {
        kind: 'spell',
        targets: [],
        effects: [{ op: 'destroyEach', selector: { kind: 'type', value: 'Creature' } }],
      },
      [],
    ),
  );
}

describe('turn history conditions', () => {
  it('turn-history-conditions-parse — the pinned cards read revolt, descend, graveyard and entered/died records', () => {
    const conditionOf = (name: string, index = 0) =>
      interpretCard(pinned(name)).triggers.filter((trigger) => trigger.trigger?.condition)[index]
        ?.trigger?.condition;
    for (const name of [
      'Enterprising Scallywag',
      'Denethor, Ruling Steward',
      'Hidden Stockpile',
      'Call for Unity',
      'Ruin-Lurker Bat',
      'Essenceknit Scholar',
      'Relic Retriever',
      'Malcator, Purity Overseer',
      'Oath of Liliana',
      'Pegasus Guardian // Rescue the Foal',
      'Iron Man, Master of Machines',
      'Corpses of the Lost',
      'Akal Pakal, First Among Equals',
    ])
      expect(interpretCard(pinned(name)).modeled, name).toBe(true);
    expect(conditionOf('Hidden Stockpile')).toEqual(LEFT);
    expect(conditionOf('Pegasus Guardian // Rescue the Foal')).toEqual(LEFT);
    expect(conditionOf('Enterprising Scallywag')).toEqual(DESCENDED);
    expect(conditionOf('Relic Retriever')).toEqual(LEFT_GRAVEYARD);
    expect(conditionOf('Denethor, Ruling Steward')).toEqual(CREATURE_DIED);
    expect(conditionOf('Malcator, Purity Overseer')).toEqual(artifactsEntered(3));
    expect(conditionOf('Iron Man, Master of Machines')).toEqual(artifactsEntered(1));
    expect(conditionOf('Oath of Liliana')).toMatchObject({
      kind: 'turnHistoryCount',
      event: 'entered',
      selector: { kind: 'type', value: 'Planeswalker' },
      n: 1,
    });
    // "another Human entered" leaves out the source's own entry.
    expect(conditionOf('Éowyn, Shieldmaiden')).toMatchObject({
      kind: 'turnHistoryCount',
      event: 'entered',
      n: 1,
    });
  });

  it('turn-history-entered — tokens and moved cards count for their controller, and leaving later does not erase them', () => {
    const ctx = pod('history-entered');
    expect(holds(ctx, artifactsEntered(1), 'P1')).toBe(false);
    const treasure = createToken(ctx, TREASURE, 'P1');
    expect(holds(ctx, artifactsEntered(1), 'P1')).toBe(true);
    expect(holds(ctx, artifactsEntered(1), 'P2')).toBe(false);
    // The Treasure leaving does not undo that it entered.
    pumpStrict(moveObject(ctx, treasure, { zone: 'graveyard' }));
    expect(holds(ctx, artifactsEntered(1), 'P1')).toBe(true);
    expect(holds(ctx, artifactsEntered(2), 'P1')).toBe(false);
    // A card put onto the battlefield from a hand counts too, as the type it entered as.
    const card = spawn(ctx, 'P1', relic());
    pumpStrict(moveObject(ctx, card, { zone: 'hand' }));
    const inHand = playerById(ctx, 'P1').hand.find((entry) => entry.name === 'History Relic')!;
    pumpStrict(moveObject(ctx, inHand, { zone: 'battlefield', controllerId: 'P1' }));
    expect(holds(ctx, artifactsEntered(2), 'P1')).toBe(true);
  });

  it('turn-history-unread-records-skipped — a game whose cards count no records does not keep them', () => {
    const ctx = createGame(
      gameConfig(
        [0, 1].map(() => ({ cards: copies(8, forest) })),
        { seed: 'history-unread' },
      ),
    );
    createToken(ctx, TREASURE, 'P1');
    expect(ctx.state.turnHistory?.entered).toBeUndefined();
    // Once a card that reads them is in the game, they are kept.
    spawn(ctx, 'P2', pinned('Malcator, Purity Overseer'));
    createToken(ctx, TREASURE, 'P1');
    expect(holds(ctx, artifactsEntered(1), 'P1')).toBe(true);
    expect(holds(ctx, artifactsEntered(2), 'P1')).toBe(false);
  });

  it('turn-history-entered-together — a batch is recorded as it is once every entrant is on the battlefield', () => {
    const ctx = pod('history-entered-together');
    // "Creatures you control are artifacts in addition to their other types."
    const fabricate = pinStore.get('Biotransference');
    expect(interpretCard(fabricate).modeled).toBe(true);
    for (const card of [bear(), bear(), fabricate]) {
      const permanent = spawn(ctx, 'P1', card);
      pumpStrict(moveObject(ctx, permanent, { zone: 'graveyard' }));
    }
    // The enchantment is last, so each Bear is moved before it is on the battlefield.
    const cards = playerById(ctx, 'P1').graveyard.filter((card) =>
      ['History Bear', 'Biotransference'].includes(card.name),
    );
    expect(cards.map((card) => card.name)).toEqual([
      'History Bear',
      'History Bear',
      'Biotransference',
    ]);
    pumpStrict(moveObjects(ctx, cards, { zone: 'battlefield', controllerId: 'P1' }));
    expect(
      (ctx.state.turnHistory?.entered ?? []).map((record) => [
        record.name,
        record.types.includes('Artifact'),
      ]),
    ).toEqual([
      ['History Bear', true],
      ['History Bear', true],
      ['Biotransference', false],
    ]);
    expect(holds(ctx, artifactsEntered(2), 'P1')).toBe(true);
    expect(holds(ctx, artifactsEntered(3), 'P1')).toBe(false);
  });

  it('turn-history-died-and-revolt — a mass destruction records each creature for its own controller', () => {
    const ctx = pod('history-died');
    spawn(ctx, 'P1', bear());
    for (const player of ['P1', 'P2'] as const) {
      expect(holds(ctx, CREATURE_DIED, player)).toBe(false);
      expect(holds(ctx, LEFT, player)).toBe(false);
    }
    destroyAll(ctx);
    expect(holds(ctx, CREATURE_DIED, 'P1')).toBe(true);
    expect(holds(ctx, LEFT, 'P1')).toBe(true);
    // Only P1's creature died: P2 cast the spell but lost nothing.
    expect(holds(ctx, CREATURE_DIED, 'P2')).toBe(false);
    expect(holds(ctx, LEFT, 'P2')).toBe(false);
  });

  it('turn-history-descend — a permanent card descends; a dying token and a sorcery card do not', () => {
    const ctx = pod('history-descend');
    spawn(ctx, 'P1', bear(), { isToken: true });
    destroyAll(ctx);
    // The token died (a creature died, a permanent left) but no card reached a graveyard.
    expect(holds(ctx, CREATURE_DIED, 'P1')).toBe(true);
    expect(holds(ctx, DESCENDED, 'P1')).toBe(false);
    const sorcery = spawn(ctx, 'P1', ritual());
    pumpStrict(moveObject(ctx, sorcery, { zone: 'hand' }));
    const card = playerById(ctx, 'P1').hand.find((entry) => entry.name === 'History Ritual')!;
    pumpStrict(moveObject(ctx, card, { zone: 'graveyard' }));
    expect(holds(ctx, DESCENDED, 'P1')).toBe(false);
    // A permanent card discarded from a hand descends: "from anywhere" (CR 700.11).
    const relicCard = spawn(ctx, 'P2', relic());
    pumpStrict(moveObject(ctx, relicCard, { zone: 'hand' }));
    const inHand = playerById(ctx, 'P2').hand.find((entry) => entry.name === 'History Relic')!;
    pumpStrict(moveObject(ctx, inHand, { zone: 'graveyard' }));
    expect(holds(ctx, DESCENDED, 'P2')).toBe(true);
    expect(holds(ctx, DESCENDED, 'P1')).toBe(false);
  });

  it('turn-history-left-graveyard — a card leaving counts for its owner only', () => {
    const ctx = pod('history-graveyard');
    const creature = spawn(ctx, 'P2', bear());
    pumpStrict(moveObject(ctx, creature, { zone: 'graveyard' }));
    expect(holds(ctx, LEFT_GRAVEYARD, 'P2')).toBe(false);
    const card = playerById(ctx, 'P2').graveyard.find((entry) => entry.name === 'History Bear')!;
    pumpStrict(moveObject(ctx, card, { zone: 'exile' }));
    expect(holds(ctx, LEFT_GRAVEYARD, 'P2')).toBe(true);
    expect(holds(ctx, LEFT_GRAVEYARD, 'P1')).toBe(false);
  });

  it('turn-history-cast-from-graveyard — casting a card from your graveyard is a card leaving it', () => {
    const ctx = pod('history-flashback');
    const spell = conjure(
      ctx,
      'P1',
      oracle({
        name: 'History Flashback',
        typeLine: 'Sorcery',
        manaCost: '{W}',
        oracleText: 'You gain 1 life.\nFlashback {W}',
      }),
      'graveyard',
    );
    spawn(
      ctx,
      'P1',
      oracle({ name: 'History Plains', typeLine: 'Land', oracleText: '{T}: Add {W}.' }),
    );
    const player = playerById(ctx, 'P1');
    const option = computePriorityOptions(ctx, player).find((candidate) => {
      const payload = candidate.payload as PriorityActionPayload;
      return payload.kind === 'castSpell' && payload.objectId === spell.id;
    });
    expect(option).toBeDefined();
    expect(holds(ctx, LEFT_GRAVEYARD, 'P1')).toBe(false);
    pumpStrict(
      applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
    );
    expect(ctx.state.stack.map((entry) => entry.description)).toEqual([
      expect.stringContaining('History Flashback'),
    ]);
    expect(holds(ctx, LEFT_GRAVEYARD, 'P1')).toBe(true);
    expect(holds(ctx, LEFT_GRAVEYARD, 'P2')).toBe(false);
  });
});
