import type { SpectatorSeat } from '@mtg/shared';

/** Why a seat is out of the game, for its panel. */
export function outNote(
  seat: Pick<SpectatorSeat, 'life' | 'poisonCounters' | 'lossReason'>,
): string {
  switch (seat.lossReason) {
    case 'lifeZeroOrLess':
      // A minus sign, not a hyphen, for numbers below zero.
      return `Lost at ${seat.life < 0 ? `−${Math.abs(seat.life)}` : seat.life} life.`;
    case 'emptyLibraryDraw':
      return 'Lost drawing from an empty library.';
    case 'poisonCounters':
      return `Lost to ${seat.poisonCounters} poison counters.`;
    case 'commanderDamage':
      return 'Lost to 21 commander damage.';
    default:
      return 'Out of the game.';
  }
}
