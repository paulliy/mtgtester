/**
 * "Double its power until end of turn" (Two-Handed Axe, Tifa Lockhart, Legion Leadership): +X/+0,
 * where X is the creature's power as the effect resolves (CR 701.10b).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, EffectRef } from '../ability';
import type { SlotAllocator } from './subject';

export interface DoublePowerOptions {
  selfSubject?: boolean;
  triggerObject?: boolean;
}

export function parseDoublePower(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: DoublePowerOptions,
  parse: (sentence: string, alloc: SlotAllocator, card: OracleCard) => Effect[] | null,
): Effect[] | null {
  const double = (target: EffectRef): Effect[] => [{ op: 'doublePowerTarget', target }];
  if (/^double (?:~|this creature)'s power until end of turn$/.test(s)) return double('source');
  if (s === 'double its power until end of turn')
    return opts.selfSubject === true
      ? double('source')
      : opts.triggerObject === true
        ? double('triggerObject')
        : null;
  if (s === "double target creature's power until end of turn") return double(alloc('creature'));
  // "Until end of turn, double target creature's power and it gains first strike", read with the
  // duration at the end: one creature, so both halves use the target the keyword half announces.
  const both = s.match(/^double target creature's power and it gains ([a-z ]+) until end of turn$/);
  if (both === null) return null;
  const slots: number[] = [];
  const gains = parse(
    `target creature gains ${both[1] as string} until end of turn`,
    (...args) => {
      const slot = alloc(...args);
      slots.push(slot);
      return slot;
    },
    card,
  );
  return gains === null || slots.length !== 1 ? null : [...double(slots[0] as number), ...gains];
}
