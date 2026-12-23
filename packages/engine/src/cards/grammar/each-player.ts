/**
 * Instructions every player follows with their own cards and permanents: "Each player loses X
 * life, discards X cards, sacrifices X creatures of their choice, then sacrifices X lands of their
 * choice." (Death Cloud), "Each player puts a creature card from their graveyard onto the
 * battlefield." (Exhume), "Each player shuffles the cards from their hand into their library, then
 * draws that many cards." (Winds of Change).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { constant } from '../value';

import { knowsX, type PlayerVerbOptions } from './player-verb';
import { parseCardFilterPhrase, parseMassSubject } from './subject';
import { parseAmount } from './words';

export function parseEachPlayerSentence(
  s: string,
  card: OracleCard,
  opts: PlayerVerbOptions,
  sentence: (text: string) => Effect[] | null,
): Effect[] | null {
  if (
    s ===
    'each player shuffles the cards from their hand into their library, then draws that many cards'
  )
    return [{ op: 'shuffleHandIntoLibraryThenDraw', scope: 'all' }];
  if (s === 'shuffle the cards from your hand into your library, then draw that many cards')
    return [{ op: 'shuffleHandIntoLibraryThenDraw', scope: 'you' }];
  if (s === 'each player discards their hand')
    return [{ op: 'eachPlayerDiscardHandThenDraw', count: constant(0) }];

  const reanimate = s.match(
    /^each player puts an? (.+?) card from their graveyard onto the battlefield$/,
  );
  if (reanimate !== null) {
    const filter = parseCardFilterPhrase(`${reanimate[1] as string} card`, card);
    return filter === null ? null : [{ op: 'eachPlayerReanimatesOne', filter }];
  }

  // "Sacrifice two lands." (Lotus Field): your own choices, all sacrificed together.
  const yours = s.match(/^sacrifice (two|three|four|five) ([a-z ]+)$/);
  if (yours !== null) {
    const count = parseAmount(yours[1] as string);
    const filter = parseMassSubject(yours[2] as string, card);
    return count === null || filter === null
      ? null
      : [{ op: 'sacrificeEachPlayer', scope: 'you', count, filter }];
  }

  const sacrifice = s.match(/^each player sacrifices (\w+) ([a-z ]+?) of their choice$/);
  if (sacrifice !== null) {
    const word = sacrifice[1] as string;
    const count =
      word === 'x' ? (knowsX(card, opts) ? { kind: 'xValue' as const } : null) : parseAmount(word);
    const filter = parseMassSubject(sacrifice[2] as string, card);
    return count === null || filter === null
      ? null
      : [{ op: 'sacrificeEachPlayer', count, filter }];
  }

  // A list of verbs shares its subject. Each is finished by every player before the next begins.
  const list = s.match(/^each player ([^.]+)$/);
  const verbs = (list?.[1] ?? '').split(/, (?:then |and )?/);
  if (verbs.length < 3) return null;
  const effects: Effect[] = [];
  for (const verb of verbs) {
    const one = sentence(`each player ${verb}`);
    if (one === null) return null;
    effects.push(...one);
  }
  return effects;
}
