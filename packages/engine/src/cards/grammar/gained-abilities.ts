/**
 * Abilities in quotes that last until end of turn: "Until end of turn, target creature gets +1/+0
 * and gains trample and "Whenever this creature deals combat damage to a player, draw a card.""
 * (Unnatural Moonrise). The part outside the quotes is an ordinary "gets/gains … until end of
 * turn" sentence about the same permanents.
 */

import type { OracleCard } from '@mtg/shared';
import type { CharacteristicChange, Effect, EffectRef } from '../ability';
import { parseQuotedGrant } from '../interpret';
import type { Selector } from '../selector';

import {
  parseMassSubject,
  parseTargetClause,
  type CountSlotAllocator,
  type SlotAllocator,
} from './subject';

export interface GainedAbilityOptions {
  allocCount?: CountSlotAllocator;
  /** The one object an earlier sentence targeted, still on the battlefield. */
  lastTarget?: number;
  lastTargetHere?: boolean;
}

type Sentence = (text: string, target?: number) => Effect[] | null;

export function parseGainedAbilitySentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: GainedAbilityOptions,
  sentence: Sentence,
): Effect[] | null {
  const m =
    s.match(/^until end of turn, ([^"]+?) (?:each )?((?:gets? |gains? )[^"]*)"([^"]+)"$/) ??
    s.match(/^([^"]+?) (?:each )?((?:gets? |gains? )[^"]*)"([^"]+)" until end of turn$/);
  if (m === null) return null;
  const [, subject, before, quoted] = m as unknown as [string, string, string, string];
  // "gets +1/+0 and gains trample and", "gains reach, hexproof, and", or just "gains".
  if (!/^gains? $|(?:^|and )gains? | and gains? $/.test(before)) return null;
  const plain = before
    .replace(/,? and gains? $/, '')
    .replace(/^gains? $/, '')
    .replace(/,? and $/, '')
    .replace(/^(gains? )(.+), ([^,]+)$/, '$1$2 and $3');
  const changes = gainedChanges(quoted, card);
  if (changes === null) return null;
  const rest = (who: string, target?: number): Effect[] | null =>
    plain === '' ? [] : sentence(`${who} ${plain} until end of turn`, target);

  const one = (target: number | 'source', who: string): Effect[] | null => {
    const others = rest(who, target === 'source' ? undefined : target);
    const ref: EffectRef = target;
    return others === null
      ? null
      : [...others, { op: 'changeCharacteristics', target: ref, changes }];
  };
  if (subject === 'it' || subject === 'that creature')
    return opts.lastTarget === undefined || opts.lastTargetHere !== true
      ? null
      : one(opts.lastTarget, 'it');
  if (/^(?:~|this (?:creature|equipment|artifact|enchantment|land|vehicle))$/.test(subject))
    return card.types.includes('Instant') || card.types.includes('Sorcery')
      ? null
      : one('source', '~');

  const target = subject.match(/^(another )?target (.+)$/);
  if (target !== null) {
    const clause = parseTargetClause(`${target[1] ?? ''}${target[2] as string}`);
    if (
      clause === null ||
      clause.kind === 'player' ||
      clause.kind === 'spell' ||
      clause.kind === 'cardInGraveyard'
    )
      return null;
    return one(alloc(clause.kind, clause.filter, clause.controller), 'it');
  }
  const [change] = changes;
  const trigger =
    changes.length === 1 && change !== undefined && 'addTrigger' in change.op
      ? change.op.addTrigger
      : null;
  const many = subject.match(/^any number of target creatures( you control)?$/);
  if (many !== null) {
    const others = plain === '' ? null : sentence(`${subject} each ${plain} until end of turn`);
    const slots = new Set(
      others?.map((effect) => ('targetSlot' in effect ? effect.targetSlot : undefined)),
    );
    const [targetSlot] = slots;
    if (others === null || trigger === null || slots.size !== 1 || targetSlot === undefined)
      return null;
    return [...others, { op: 'grantAbilityEachChosenUntilEot', targetSlot, ability: trigger }];
  }
  const selector: Selector | null = parseMassSubject(subject, card);
  const others = selector === null ? null : rest(subject);
  return selector === null || others === null
    ? null
    : [...others, { op: 'changeCharacteristics', selector, changes }];
}

/** The quoted ability as a change to whatever gains it. "This creature" in it is that object. */
function gainedChanges(quoted: string, card: OracleCard): CharacteristicChange[] | null {
  const text = quoted.replace(/\.$/, '');
  // A spell has no "this creature" of its own: the text belongs to whatever gains it.
  const holder: OracleCard =
    card.types.includes('Instant') || card.types.includes('Sorcery')
      ? { ...card, types: ['Creature'] }
      : card;
  const ops = parseQuotedGrant(text, holder, card.name);
  return ops === null ? null : ops.map((op) => ({ op }));
}
