/**
 * Presentation helpers (brief — player-experience overhaul, Workstream 3): the central
 * construction points for `EngineActionOption.presentation` / `PendingDecision.presentationSource`.
 *
 * These are the ergonomic way to satisfy the contract "a decision the player answers carries
 * enough to render a real card, not raw text" — a card override or flow site that builds its
 * options through these helpers gets a correct, image-bearing presentation for free, using the
 * exact same `scryfallIdOf` lookup the spectator board uses (see `state/queries.ts`), so a card
 * can never look different in a decision panel than it does on the board.
 *
 * Purely descriptive: nothing here is consulted for legality, and none of it reaches the AI
 * prompt (`ActionPresentation`/`PresentedCard` are deliberately not part of `LegalAction`).
 */

import type {
  ActionPresentation,
  ActionSubject,
  PresentedCard,
  PresentedSource,
} from '@mtg/shared';
import type { EngineActionOption } from './decisions';
import { scryfallIdOf } from './state/queries';
import { faceDownPermanentVisibleTo } from './view/face-down';
import type { EngineCardObject, EnginePermanent, GameContext } from './state/types';

/** "1 card", "3 cards": a prompt's count with its noun, for a count that may be one. */
export function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** An ability's text with the X it would be activated for: "... on this creature with X=2". */
export function describeX(text: string, x: number | undefined): string {
  return x === undefined ? text : `${text.replace(/\.$/, '')} with X=${x}`;
}

/** " (2 of 3)" after a prompt that repeats, and nothing when one pick is all there is. */
export function pickOf(index: number, count: number): string {
  return count === 1 ? '' : ` (${index + 1} of ${count})`;
}

/** Which pick of a cost this is: "a permanent" when one is all it takes, else "permanent 2 of 3". */
export function costPick(index: number, count: number, noun: string): string {
  return count === 1 ? `a ${noun}` : `${noun} ${index + 1} of ${count}`;
}

/** "an Island", "a Swamp": `phrase` behind its article. */
export function withArticle(phrase: string): string {
  return `${/^[aeiou]/i.test(phrase) ? 'an' : 'a'} ${phrase}`;
}

/** A sentence that follows a colon or "to": "Draw a card" is asked as "choose a player to draw a card". */
export function midSentence(phrase: string): string {
  return phrase.replace(/^[A-Z](?=[a-z]|\s)/, (letter) => letter.toLowerCase());
}

/**
 * A button's verb and the card it acts on, as a sentence: "Put on bottom" and Shock make "Put
 * Shock on the bottom". A verb that doesn't end in a place just goes first ("Discard Shock").
 */
export function describePick(verb: string, name: string): string {
  if (verb === 'Gain control') return `Gain control of ${name}`;
  const placed = /^(Put|Return|Keep) ((?:on|onto|in|into|to) .+)$/.exec(verb);
  if (placed === null) return `${verb} ${name}`;
  const place = placed[2]!.replace(
    /^(\w+) (?=(?:bottom|graveyard|battlefield|face-down|face-up)\b)/,
    '$1 the ',
  );
  return `${placed[1]} ${name} ${place}`;
}

/** Build a `PresentedCard` from any card-shaped engine object (hand/graveyard/exile card or permanent). */
export function presentedCard(
  ctx: GameContext,
  obj: EngineCardObject | EnginePermanent,
  controller?: string,
  viewerId?: string,
): PresentedCard {
  // A choice panel crosses the same visibility boundary as the board. Art IDs and printed
  // types identify a face-down card too; only its current controller may see those details.
  const hidden =
    obj.zone === 'battlefield' &&
    'controllerId' in obj &&
    (obj.faceDown || obj.statuses.includes('faceDown')) &&
    !faceDownPermanentVisibleTo(ctx, { id: obj.id, controller: obj.controllerId }, viewerId);
  return {
    objectId: obj.id,
    name: hidden ? 'Face-down permanent' : obj.name,
    scryfallId: hidden ? null : scryfallIdOf(ctx, obj.oracleId),
    typeLine: hidden ? 'Creature' : obj.typeLine,
    zone: obj.zone,
    ...(controller !== undefined ? { controller } : {}),
  };
}

/** Build a `PresentedSource` — what a whole decision is about (e.g. what triggered it). */
export function presentedSource(
  ctx: GameContext,
  obj: { cardId: string; name: string; oracleId: string },
): PresentedSource {
  return {
    cardId: obj.cardId,
    name: obj.name,
    scryfallId: scryfallIdOf(ctx, obj.oracleId),
  };
}

interface OptionBase {
  type: string;
  description: string;
  payload?: unknown;
  data?: Record<string, unknown>;
  verb: string;
  role?: ActionPresentation['role'];
}

/** An option whose subject is a card — the dominant shape (discard, scry, search, order…). */
export function cardOption(
  ctx: GameContext,
  card: EngineCardObject | EnginePermanent,
  opts: OptionBase & { controller?: string; viewerId?: string },
): EngineActionOption {
  const subject: ActionSubject = {
    kind: 'card',
    card: presentedCard(ctx, card, opts.controller, opts.viewerId),
  };
  return {
    type: opts.type,
    description: opts.description,
    ...(opts.payload !== undefined ? { payload: opts.payload } : {}),
    ...(opts.data !== undefined ? { data: opts.data } : {}),
    presentation: {
      verb: opts.verb,
      subjects: [subject],
      ...(opts.role ? { role: opts.role } : {}),
    },
  };
}

/** An option whose subject is a player (an opponent choice, a divide-among-players effect). */
export function playerOption(
  playerId: string,
  label: string,
  opts: OptionBase,
): EngineActionOption {
  const subject: ActionSubject = { kind: 'player', playerId, label };
  return {
    type: opts.type,
    description: opts.description,
    ...(opts.payload !== undefined ? { payload: opts.payload } : {}),
    ...(opts.data !== undefined ? { data: opts.data } : {}),
    presentation: {
      verb: opts.verb,
      subjects: [subject],
      ...(opts.role ? { role: opts.role } : {}),
    },
  };
}

/** An option whose subject is a bare number (an X choice, a damage-division amount). */
export function valueOption(value: number, label: string, opts: OptionBase): EngineActionOption {
  const subject: ActionSubject = { kind: 'value', label, value };
  return {
    type: opts.type,
    description: opts.description,
    ...(opts.payload !== undefined ? { payload: opts.payload } : {}),
    ...(opts.data !== undefined ? { data: opts.data } : {}),
    presentation: {
      verb: opts.verb,
      subjects: [subject],
      ...(opts.role ? { role: opts.role } : {}),
    },
  };
}

/** An option with no card/player/value subject of its own — e.g. a mode of a modal spell. */
export function plainOption(opts: OptionBase): EngineActionOption {
  return {
    type: opts.type,
    description: opts.description,
    ...(opts.payload !== undefined ? { payload: opts.payload } : {}),
    ...(opts.data !== undefined ? { data: opts.data } : {}),
    presentation: { verb: opts.verb, subjects: [], ...(opts.role ? { role: opts.role } : {}) },
  };
}
