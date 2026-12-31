/**
 * A card the interpreter can never read, with a patch that models it, for the tests of the batch
 * card compiler and the provisional tier. Those tests used a real card that was still unread, and
 * had to change every time the engine learned to read it. This is Trenzalore Clocktower with a
 * restriction no card prints, and the patch the compiler wrote for the real one.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pinnedPool, type PinnedRow } from '../../../../scripts/card-compiler/lib';

const REPO = resolve(import.meta.dirname, '../../../..');
const PRINTED = 'Activate only if you control a Time Lord.';
const UNREADABLE = 'Activate only if you control a Time Lord and time itself allows it.';

export const UNREAD_NAME = 'Trenzalore Clocktower';
export const UNREAD_PATCH =
  'docs/reviews/card-compiler-trial-chunk-005/patches/trenzalore-clocktower.json';

const printed = pinnedPool().find(({ card }) => card.name === UNREAD_NAME)!;

export const UNREAD_ROW: PinnedRow = {
  ...printed,
  card: {
    ...printed.card,
    oracleText: printed.card.oracleText.replace(PRINTED, UNREADABLE),
  },
};

const patch = JSON.parse(readFileSync(resolve(REPO, UNREAD_PATCH), 'utf8')) as {
  handledLines: string[];
  [key: string]: unknown;
};
export const UNREAD_LINES = patch.handledLines.map((line) => line.replace(PRINTED, UNREADABLE));

/** The patch file's text, written for the unread card. */
export const UNREAD_PATCH_TEXT = JSON.stringify({ ...patch, handledLines: UNREAD_LINES });
