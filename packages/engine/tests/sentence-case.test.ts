import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@mtg/shared';
import { sentenceCase, withPrintedCase } from '../src/cards/grammar/sentence-case';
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
    const cased = withPrintedCase(value, '');
    expect(cased.granted[0]!.description).toBe('{T}: Draw a card');
    expect(cased.cost).toBe(cost);
    expect(cased.printed).toBe(printed);
    expect(withPrintedCase(cased, '')).toBe(cased);
  });
});

describe('printed capitals', () => {
  it.each([
    [
      'Create x 1/1 red elemental creature tokens with haste',
      'Tempting offer — Create X 1/1 red Elemental creature tokens with haste.',
      'Create X 1/1 red Elemental creature tokens with haste',
    ],
    // A phrase used inside a sentence keeps its small first letter.
    [
      'reveal a merfolk card from your hand',
      'Reveal a Merfolk card from your hand or pay {3}.',
      'reveal a Merfolk card from your hand',
    ],
    // Not printed word for word: the X and the later sentences are still fixed.
    ['gets +x/+0. sacrifice it', 'Something else.', 'gets +X/+0. Sacrifice it'],
  ])('gives "%s" the capitals of its card', (description, oracleText, printed) => {
    expect(withPrintedCase({ description }, oracleText)).toEqual({ description: printed });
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
