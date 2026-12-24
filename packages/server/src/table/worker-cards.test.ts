import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { workerCardsFor, type WorkerCardDeps } from './worker-cards';
import type { TableSessionConfig } from './session-port';

/** A worker sees only the cards it is sent, so it must be sent every card its deck resolves. */
describe('workerCardsFor', () => {
  const deps = {
    index: { size: 0, resolve: (name: string) => ({ oracleId: name }) as OracleCard },
    pool: { cards: [] },
    banned: { names: [] },
  } as unknown as WorkerCardDeps;
  const cardsOf = (decklist: string): string[] =>
    workerCardsFor(deps)({
      seats: [{ controller: 'human', decklist }],
    } as unknown as TableSessionConfig).deckCards.map((card) => card.oracleId);

  it('sends the commander of an MTGO list, which is its sideboard', () => {
    expect(cardsOf('99 Forest\n\nSIDEBOARD:\n1 Test General')).toEqual(['Forest', 'Test General']);
  });

  it('leaves out the sideboard of a list that names its commander', () => {
    expect(cardsOf('Commander: Test General\n99 Forest\nSB: 1 Duress')).toEqual([
      'Test General',
      'Forest',
    ]);
  });
});
