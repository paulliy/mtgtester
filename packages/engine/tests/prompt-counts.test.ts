import { describe, expect, it } from 'vitest';
import {
  costPick,
  counted,
  describePick,
  midSentence,
  pickOf,
  withArticle,
  describeX,
} from '../src/present';

describe('counts in prompts', () => {
  it('uses the singular for one and the plural otherwise', () => {
    expect(counted(1, 'card')).toBe('1 card');
    expect(counted(0, 'card')).toBe('0 cards');
    expect(counted(3, 'counter')).toBe('3 counters');
  });

  it('numbers the picks of a cost only when it takes more than one', () => {
    expect(costPick(0, 1, 'permanent')).toBe('a permanent');
    expect(costPick(1, 3, 'permanent')).toBe('permanent 2 of 3');
    expect(pickOf(0, 1)).toBe('');
    expect(pickOf(1, 3)).toBe(' (2 of 3)');
  });
});

describe('phrases inside a sentence', () => {
  it('puts the right article before a card type', () => {
    expect(withArticle('Island or Swamp')).toBe('an Island or Swamp');
    expect(withArticle('Dragon')).toBe('a Dragon');
  });

  it('drops the capital of a sentence that follows "to"', () => {
    expect(midSentence('Draw a card')).toBe('draw a card');
    expect(midSentence('P2 draws a card')).toBe('P2 draws a card');
  });
});

describe('describePick', () => {
  it.each([
    ['Put on bottom', 'Put Shock on the bottom'],
    ['Put on the bottom', 'Put Shock on the bottom'],
    ['Put on top', 'Put Shock on top'],
    ['Put in face-down pile', 'Put Shock in the face-down pile'],
    ['Put into your hand', 'Put Shock into your hand'],
    ['Put onto battlefield tapped', 'Put Shock onto the battlefield tapped'],
    ['Return to hand', 'Return Shock to hand'],
    ['Discard', 'Discard Shock'],
    ['Gain control', 'Gain control of Shock'],
    ['Put a counter on', 'Put a counter on Shock'],
  ])('%s reads as "%s"', (verb, sentence) => {
    expect(describePick(verb, 'Shock')).toBe(sentence);
  });
});

describe('describeX', () => {
  it('names the X inside the sentence, not after its period', () => {
    expect(describeX('{X}, {T}: Draw X cards.', 2)).toBe('{X}, {T}: Draw X cards with X=2');
    expect(describeX('Tap X target creatures', 0)).toBe('Tap X target creatures with X=0');
    expect(describeX('Draw a card.', undefined)).toBe('Draw a card.');
  });
});
