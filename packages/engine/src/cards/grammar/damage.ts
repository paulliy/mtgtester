/**
 * Damage clauses for the effect grammar (ADR 0038 decision 3, EDHREC plan Phase 4 batch 4):
 * "<source> deals <amount> damage to <recipient>", with the source "~", "this <type>" or "it",
 * any count phrase as the amount ("3", "X", "that much"), and the recipient a target phrase,
 * "each opponent", "each player", "you" or the event's player.
 *
 * Tried only after the sentence-level parse fails. A combination with no existing op returns
 * null (ADR 0038 decision 4).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, EffectRef } from '../ability';
import { playerFilterAlwaysTrue } from '../effect-reference-contracts';
import { allOf, anyOf, not, ofType, YOURS, type Selector } from '../selector';
import type { Value } from '../value';
import { parseCountPhrase } from './amount';
import type { CountSlotAllocator, SlotAllocator } from './subject';
import { parseTargetClause, parseTriggerSubject } from './subject';
import { knowsX } from './player-verb';

export interface DamageOptions {
  triggerObject?: boolean;
  eventPlayer?: boolean;
  selfSubject?: boolean;
  subjectController?: boolean;
  thatMany?: Value;
  xBound?: boolean;
  lastPlayerTarget?: number;
  lastTarget?: number;
  allocCount?: CountSlotAllocator;
}

const isSpell = (card: OracleCard): boolean =>
  card.types.includes('Instant') || card.types.includes('Sorcery');

/**
 * Who "it" is. Inside a trigger watching another object it is that object (its last-known
 * facts, CR 608.2h). On a permanent's own ability it is the permanent. A spell's "it" refers back
 * to something an earlier sentence named, which this clause cannot see.
 */
function parseDamageSource(
  phrase: string,
  card: OracleCard,
  opts: DamageOptions,
): { source?: EffectRef } | null {
  if (
    phrase === '~' ||
    /^this (?:creature|artifact|enchantment|land|permanent|vehicle)$/.test(phrase)
  )
    return isSpell(card) && phrase !== '~' ? null : {};
  if (phrase !== 'it') return null;
  if (opts.triggerObject === true) return { source: 'triggerObject' };
  return isSpell(card) ? null : {};
}

export function parseDamageSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: DamageOptions,
): Effect[] | null {
  const bite = parseBiteSentence(s, alloc);
  if (bite !== null) return bite;
  // "{T}: This creature deals damage equal to its power to target creature with flying"
  // (Jagged-Scar Archers): on a permanent, "its power" is the source's own, as the ability
  // resolves or as the source last existed (CR 608.2h).
  // "Whenever this creature attacks, it deals …": "it" is the source there too.
  const ownPower = s.match(/^(~|this creature|it) deals damage equal to its power to (.+)$/);
  if (
    ownPower !== null &&
    !isSpell(card) &&
    (ownPower[1] !== 'it' || (opts.selfSubject === true && opts.triggerObject !== true))
  ) {
    const upToOne = (ownPower[2] as string).match(/^up to one target (.+)$/);
    const clause = upToOne === null ? null : parseTargetClause(upToOne[1] as string);
    if (upToOne !== null)
      return clause === null || opts.allocCount === undefined
        ? null
        : [
            {
              op: 'dealDamageEachChosen',
              targetSlot: opts.allocCount(
                clause.kind,
                { min: 0, max: 1 },
                clause.controller,
                clause.filter,
              ),
              amount: { kind: 'powerOfSource' },
            },
          ];
    const parsed = parseDamageSentence(
      `~ deals 1 damage to ${ownPower[2] as string}`,
      alloc,
      card,
      {
        ...opts,
        triggerObject: false,
      },
    );
    // "… to each opponent" (Gau, Feral Youth) and the other mass recipients read it too.
    if (
      parsed === null ||
      parsed.length !== 1 ||
      !['dealDamage', 'eachOpponentDamage', 'damageEach', 'damageEachPlayer'].includes(
        parsed[0]?.op ?? '',
      )
    )
      return null;
    return [{ ...parsed[0], amount: { kind: 'powerOfSource' } } as Effect];
  }
  const m = s.match(
    /^(~|it|this (?:creature|artifact|enchantment|land|permanent|vehicle)) deals (\S+|that much) damage to (.+)$/,
  );
  if (m === null) return null;
  const source = parseDamageSource(m[1] as string, card, opts);
  if (source === null) return null;
  const word = m[2] as string;
  if (word === 'x' && !knowsX(card, opts)) return null;
  const amount = parseCountPhrase(word, opts.thatMany);
  if (amount === null) return null;
  const recipient = m[3] as string;
  const one = (target: EffectRef): Effect[] => [{ op: 'dealDamage', target, amount, ...source }];
  // "each opponent and each creature and planeswalker they control" (Goblin Chainwhirler), "each
  // opponent and 1 damage to each creature your opponents control" (Dagger Caster).
  const both = recipient.match(
    /^each opponent and (?:(\S+) damage to )?(each creature)( and planeswalker)? (?:they|your opponents) control$/,
  );
  if (both !== null) {
    if (both[1] !== undefined && both[1] !== word) return null;
    const theirs = (type: string): Selector => allOf(ofType(type), not(YOURS));
    const creature = theirs('Creature');
    return [
      {
        op: 'damageEach',
        selector: both[3] === undefined ? creature : anyOf(creature, theirs('Planeswalker')),
        amount,
        ...source,
        andEachOpponent: true,
      },
    ];
  }
  switch (recipient) {
    case 'any target':
      return one(alloc('anyTarget'));
    case 'each other opponent':
      // "It deals that much damage to each other opponent" (Hydra Omnivore): the source is the
      // ability's own, and the event names the opponent left out.
      return opts.eventPlayer === true && (source.source === undefined || opts.selfSubject === true)
        ? [{ op: 'eachOpponentDamage', amount, exceptEventPlayer: true }]
        : null;
    case 'any other target':
      return source.source === undefined || opts.selfSubject === true
        ? one(alloc('anyTarget', not({ kind: 'self' })))
        : null;
    case "that creature's controller":
    case "that permanent's controller":
      return opts.subjectController === true ? one('eventPlayer') : null;
    // "Whenever enchanted creature deals damage, this Aura deals that much damage to that
    // creature" (Guilty Conscience): the trigger's own creature.
    case 'that creature':
      return opts.triggerObject === true &&
        opts.lastTarget === undefined &&
        source.source === undefined
        ? one('triggerObject')
        : null;
    case 'each opponent':
      return [{ op: 'eachOpponentDamage', amount, ...source }];
    case 'each player':
      return [{ op: 'damageEachPlayer', amount, ...source }];
    case 'you':
      return source.source === undefined
        ? [{ op: 'damageController', amount: amount.kind === 'const' ? amount.n : amount }]
        : null;
    // "Whenever a player casts a spell, … deals 4 damage to them" (Scytheclaw Raptor).
    case 'them':
    case 'that player':
      if (opts.lastPlayerTarget !== undefined) return one(opts.lastPlayerTarget);
      return opts.eventPlayer === true ? one('eventPlayer') : null;
    case 'target opponent or planeswalker':
      return one(alloc('playerOrPlaneswalker', undefined, 'opponent'));
    case 'target opponent':
      return one(alloc('player', undefined, 'opponent'));
    case 'target player':
      return one(alloc('player'));
    case 'target player or planeswalker':
      return one(alloc('playerOrPlaneswalker'));
    default: {
      // "any target that isn't a Dinosaur" (Wrathful Raptors): players always qualify.
      const except = recipient.match(/^any target that isn't an? ([a-z]+)$/);
      if (except !== null) {
        const subject = parseTriggerSubject(`a ${except[1] as string}`, card);
        return subject === null || !playerFilterAlwaysTrue(not(subject))
          ? null
          : one(alloc('anyTarget', not(subject)));
      }
      const t = recipient.match(/^target (.+)$/);
      const clause = t === null ? null : parseTargetClause(t[1] as string);
      if (clause === null) return null;
      return one(alloc(clause.kind, clause.filter, clause.controller));
    }
  }
}

/**
 * "Target creature you control deals damage equal to its power to target creature you don't
 * control" (Rabid Bite): the first target is the source and its power the amount, both read as
 * the spell resolves (CR 608.2h). If either target is illegal by then, no damage is dealt: the
 * source reference and the recipient both come back empty (CR 608.2b).
 */
function parseBiteSentence(s: string, alloc: SlotAllocator): Effect[] | null {
  // "Target creature you control deals damage equal to its power to each other creature and each
  // opponent" (Chandra's Ignition): every recipient is dealt damage by the target, at its power
  // as the spell resolves; with the target gone, the spell does nothing (CR 608.2b).
  const each = s.match(/^target (.+?) deals damage equal to its power to (each .+)$/);
  if (each !== null) {
    const sourceClause = parseTargetClause(each[1] as string);
    if (sourceClause?.kind !== 'creature') return null;
    const recipients = (each[2] as string).split(' and ');
    const creatures = recipients.filter(
      (recipient) => recipient === 'each other creature' || recipient === 'each creature',
    );
    const opponents = recipients.filter((recipient) => recipient === 'each opponent');
    if (
      creatures.length > 1 ||
      opponents.length > 1 ||
      creatures.length + opponents.length !== recipients.length
    )
      return null;
    const source = alloc(sourceClause.kind, sourceClause.filter, sourceClause.controller);
    // One instruction, so its amount is read once for every recipient (CR 608.2h).
    const amount: Value = { kind: 'powerOfTarget', target: source as number };
    if (creatures.length === 0) return [{ op: 'eachOpponentDamage', amount, source }];
    return [
      {
        op: 'damageEach',
        selector: { kind: 'type', value: 'Creature' },
        amount,
        source,
        ...(creatures[0] === 'each other creature' ? { exceptSource: true as const } : {}),
        ...(opponents.length > 0 ? { andEachOpponent: true as const } : {}),
      },
    ];
  }
  const m = s.match(/^target (.+?) deals damage equal to its power to target (.+)$/);
  if (m === null) return null;
  const sourceClause = parseTargetClause(m[1] as string);
  const recipientClause = parseTargetClause(m[2] as string);
  if (sourceClause?.kind !== 'creature' || recipientClause === null) return null;
  const source = alloc(sourceClause.kind, sourceClause.filter, sourceClause.controller);
  const target = alloc(recipientClause.kind, recipientClause.filter, recipientClause.controller);
  return [{ op: 'dealDamage', target, amount: { kind: 'powerOfTarget', target: source }, source }];
}
