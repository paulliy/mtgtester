import type { ValidationIssue } from '@mtg/shared';

/** Most details one line lists before it says how many more there are. */
const MAX_DETAILS = 10;

function firstDetails(details: readonly string[], separator: string): string {
  const more = details.length - MAX_DETAILS;
  const shown = details.slice(0, MAX_DETAILS);
  return (more > 0 ? [...shown, `and ${more} more`] : shown).join(separator);
}

/** Why a deck was refused, with the card names and deck rules behind it, so it can be corrected. */
export function deckProblemText(
  message: string,
  names: readonly string[],
  issues: readonly ValidationIssue[] = [],
): string {
  return [
    message,
    ...(names.length > 0 ? [`${firstDetails(names, ', ')}.`] : []),
    ...(issues.length > 0
      ? [
          firstDetails(
            issues.map((issue) => issue.message),
            ' ',
          ),
        ]
      : []),
  ].join(' ');
}
