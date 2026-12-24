/**
 * "Target opponent faces a villainous choice — They discard three cards, or you may cast a spell
 * from your hand without paying its mana cost" (CR 701.55): the player picks one of the two, even
 * an impossible one, and then all of it is done.
 */

import type { Effect, EffectRef, VillainousOption } from '../ability';

import type { SlotAllocator } from './subject';
import { parseAmount } from './words';

/** One option's sentence. `theirs`: written as an instruction that player follows as "you". */
type OptionSentence = (text: string, theirs: boolean) => Effect[] | null;

export function parseVillainousChoice(
  s: string,
  alloc: SlotAllocator,
  opts: { eventPlayer?: boolean },
  sentence: OptionSentence,
): Effect[] | null {
  const m = s.match(
    /^(?:then )?(target opponent|that player|each opponent(?: who lost (\w+) or more life this turn)?) faces a villainous choice — (.+), or ((?:they|you|that player|that opponent|~|this creature) .+)$/,
  );
  if (m === null) return null;
  const lost = m[2] === undefined ? undefined : parseAmount(m[2]);
  if (lost === null || (m[1] === 'that player' && opts.eventPlayer !== true)) return null;
  const first = parseOption(m[3] as string, sentence);
  const second = parseOption(m[4] as string, sentence);
  if (first === null || second === null) return null;
  const target: EffectRef | undefined =
    m[1] === 'target opponent'
      ? alloc('player', undefined, 'opponent')
      : m[1] === 'that player'
        ? 'eventPlayer'
        : undefined;
  return [
    {
      op: 'villainousChoice',
      ...(target === undefined ? {} : { target }),
      ...(lost === undefined ? {} : { lostLifeAtLeast: lost }),
      options: [first, second],
    },
  ];
}

function parseOption(text: string, sentence: OptionSentence): VillainousOption | null {
  const description = text[0]?.toUpperCase() + text.slice(1).replace(/^~/, 'This creature');
  const theirs = text.match(/^(?:they|that player|that opponent) (.+)$/);
  if (theirs === null) {
    const effects = sentence(text.replace(/^you (?!may )/, ''), false);
    return effects === null ? null : { description, effects };
  }
  // The player follows it as their own instruction: "discards …, then draws …" is "discard …".
  const own = (theirs[1] as string)
    .replace(/(^|, then )(discard|draw|lose|sacrifice|mill)s? /g, '$1$2 ')
    .replace(/\btheir\b/g, 'your');
  if (/\bthey\b/.test(own)) return null;
  if (own === 'discard all the cards in your hand, then draw that many cards minus one')
    return { description, by: 'them', effects: [{ op: 'discardHand', thenDraw: { plus: -1 } }] };
  const effects = sentence(own.replace(/^lose /, 'you lose '), true);
  return effects === null ? null : { description, by: 'them', effects };
}
