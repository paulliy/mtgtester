import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@mtg/shared';
import { sentenceCase, withSentenceCase } from '../src/cards/grammar/sentence-case';
import { formatSpectatorLog } from '../src/index';

describe('sentenceCase', () => {
  it.each([
    [
      "{1}, {t}: tap target creature. return Trusty Boomerang to its owner's hand",
      "{1}, {T}: Tap target creature. Return Trusty Boomerang to its owner's hand",
    ],
    [
      "{w}, {t}, sacrifice Citizen's Crowbar: destroy target artifact",
      "{W}, {T}, Sacrifice Citizen's Crowbar: Destroy target artifact",
    ],
    [
      'whenever this creature attacks, you may sacrifice Spare Dagger. when you do, draw a card',
      'Whenever this creature attacks, you may sacrifice Spare Dagger. When you do, draw a card',
    ],
  ])('gives "%s" its printed casing', (text, printed) => {
    expect(sentenceCase(text)).toBe(printed);
    expect(sentenceCase(printed)).toBe(printed);
  });

  it('changes abilities and modes only, and shares what it leaves alone', () => {
    const cost = { description: 'pay {G}' };
    const printed = { effects: [], description: 'Draw a card' };
    const value = { cost, printed, granted: [{ effects: [], description: '{t}: draw a card' }] };
    const cased = withSentenceCase(value);
    expect(cased.granted[0]!.description).toBe('{T}: Draw a card');
    expect(cased.cost).toBe(cost);
    expect(cased.printed).toBe(printed);
    expect(withSentenceCase(cased)).toBe(cased);
  });
});

describe('game log', () => {
  const line = (type: string, payload: Record<string, unknown>): string | undefined =>
    formatSpectatorLog([
      { sequence: 1, turn: 1, type, playerId: 'P1', payload } as unknown as GameEvent,
    ])[0]?.text;

  it('names the source of an ability without repeating its text', () => {
    const source = 'Blood Rites — {1}{R}, Sacrifice a creature: Blood Rites deals 2 damage.';
    expect(line('damage', { amount: 2, source, target: 'P2' })).toBe('Blood Rites deals 2 to P2');
    expect(line('exile', { target: 'Lab Ox', source: 'Delayed Trigger — Exile it' })).toBe(
      'Lab Ox is exiled by a delayed trigger',
    );
  });

  it('counts one card in a hand in the singular', () => {
    expect(line('lookAtHand', { target: 'P4', count: 1 })).toBe("looks at P4's hand (1 card)");
    expect(line('lookAtHand', { target: 'P4', count: 3 })).toBe("looks at P4's hand (3 cards)");
  });

  it('names no Ring-bearer when the player has no creature', () => {
    expect(line('ringTempts', { player: 'P1', times: 1 })).toBe('is tempted by the Ring (1 time)');
    expect(line('ringTempts', { player: 'P1', times: 2, ringBearer: 'Frodo' })).toBe(
      'is tempted by the Ring (2 times); Frodo is the Ring-bearer',
    );
  });
});
