/**
 * Copies made by someone other than you, or of more than one thing: a cast spell copied by its
 * caster (Bonus Round), by every other player (Hive Mind) or once for each earlier spell
 * (Thousand-Year Storm), and token copies of each token an event was about (Kambal, Profiteering
 * Mayor) or created by the other players (Fractured Identity).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { allOf, IS_TOKEN, ofType, YOURS } from '../selector';

import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseSpellFilter, parseSubject, parseTargetClause, type SlotAllocator } from './subject';

const COPY_FORMS: readonly RegExp[] = [
  /\b(copy it for each (?:other instant and sorcery spell you've cast before it this turn|time you've cast your commander from the command zone this game))\. (You may choose new targets for the copies)(?=\.|$)/i,
  /\b(each other player copies that spell)\. (Each of those players may choose new targets for their copy)(?=\.|$)/i,
  /\b(when you next cast an instant or sorcery spell this turn, copy that spell X times)\. (You may choose new targets for the copies)(?=\.|$)/i,
  /\b(copy target instant or sorcery spell, except that the copy is red)\. (You may choose new targets for the copy)(?=\.|$)/i,
  /\b(exile target nonland permanent)\. (Each player other than its controller creates a token that's a copy of it)(?=\.|$)/i,
  /\b(choose (?:target|each) artifact creature you control)\. (For each creature chosen this way, create a token that's a copy of it)(?=\.|$)/i,
  /\b(for each creature token you control that entered this turn, create a tapped and attacking token that's a copy of that token)\. (At the beginning of the next end step, sacrifice those tokens)(?=\.|$)/i,
];

export function mergeCopyForms(line: string, fragments: [string, string][]): string {
  return mergeForms(COPY_FORMS, line, fragments);
}

export function parseCopyForm(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  return parseSpellCopies(s, alloc, card, opts) ?? parseTokenCopies(s, alloc, card, opts);
}

function parseSpellCopies(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  if (opts.castSpellTrigger === true) {
    if (
      s ===
      "copy it for each other instant and sorcery spell you've cast before it this turn; you may choose new targets for the copies"
    )
      return [{ op: 'copyCastSpell', perEarlierInstantOrSorcery: true }];
    if (
      s ===
      'each other player copies that spell; each of those players may choose new targets for their copy'
    )
      return [{ op: 'copyCastSpell', by: 'otherPlayers' }];
    if (/^that player copies it(?: and| ,|,)? may choose new targets for the copy$/.test(s))
      return [{ op: 'copyCastSpell', by: 'caster' }];
    if (s === "copy it, except the copy isn't legendary")
      return [{ op: 'copyCastSpell', keepTargets: true, exceptNonLegendary: true }];
  }
  const next = s.match(
    /^when you next cast an? (.+? spell) this turn, copy (?:that spell x times|(it for each time you've cast your commander from the command zone this game)); you may choose new targets for the copies$/,
  );
  if (next !== null) {
    const filter = parseSpellFilter(next[1] as string, card);
    return filter === null
      ? null
      : [
          {
            op: 'nextCastThisTurn',
            filter,
            ability: {
              kind: 'triggered',
              optional: false,
              targets: [],
              effects: [
                next[2] === undefined
                  ? { op: 'copyCastSpell', times: { kind: 'xValue' } }
                  : { op: 'copyCastSpell', perCommanderCast: true },
              ],
              description:
                next[2] === undefined
                  ? 'Copy that spell X times. You may choose new targets for the copies.'
                  : "Copy that spell for each time you've cast your commander from the command zone this game. You may choose new targets for the copies.",
            },
          },
        ];
  }
  // "Copy target instant or sorcery spell, except that the copy is red[, choosing …]" (Fork) and
  // "copy target creature spell you control, except it isn't legendary if the spell is legendary"
  // (Double Major).
  const spell = s.match(
    /^copy target ([a-z ]+? spell)( you control)?, except (?:(that the copy is red)|it isn't legendary if the spell is legendary)(; you may choose new targets for the copy)?$/,
  );
  if (spell === null) return null;
  const filter = parseSpellFilter(spell[1] as string, card);
  if (filter === null || Object.keys(filter).length === 0) return null;
  return [
    {
      op: 'copyTargetSpell',
      target: alloc('spell', filter, spell[2] === undefined ? undefined : 'you'),
      ...(spell[4] === undefined ? {} : { newTargets: true as const }),
      ...(spell[3] === undefined
        ? { exceptNonLegendary: true as const }
        : { setColors: ['R' as const] }),
    },
  ];
}

function parseTokenCopies(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  if (
    s ===
    "exile target nonland permanent; each player other than its controller creates a token that's a copy of it"
  )
    return [{ op: 'exileAndOthersCopy', target: alloc('nonlandPermanent') }];
  const chosen = s.match(
    /^choose (target|each) artifact creature you control; for each creature chosen this way, create a token that's a copy of it$/,
  );
  if (chosen !== null) {
    if (chosen[1] === 'each')
      return [
        {
          op: 'createTokenCopiesOfEach',
          selector: allOf(ofType('Artifact'), ofType('Creature'), YOURS),
          creator: 'you',
        },
      ];
    return [
      {
        op: 'createTokenCopyOf',
        ref: alloc('creature', ofType('Artifact'), 'you'),
        count: { kind: 'const', n: 1 },
      },
    ];
  }
  // "For each of them, create a tapped token that's a copy of it" (Kambal, Profiteering Mayor).
  const each = s.match(/^for each of them, create an? (tapped )?token that's a copy of it$/);
  if (each !== null)
    return opts.eventGroup === true
      ? [
          {
            op: 'createTokenCopiesOfEach',
            selector: IS_TOKEN,
            creator: 'you',
            eventGroup: true,
            ...(each[1] === undefined ? {} : { tapped: true as const }),
          },
        ]
      : null;
  // "Create X tokens that are copies of target token you control" (For the Common Good).
  const copies = s.match(/^create x tokens that are copies of target (.+)$/);
  if (copies !== null) {
    const clause = parseTargetClause(copies[1] as string);
    if (clause === null) return null;
    return [
      {
        op: 'createTokenCopyOf',
        ref: alloc(clause.kind, clause.filter, clause.controller),
        count: { kind: 'xValue' },
      },
    ];
  }
  // Renewed Solidarity, Redoubled Stormsinger.
  const entered = s.match(
    /^for each ((?:creature )?token) you control( of the chosen type)? that entered this turn, create a (tapped and attacking )?token that's a copy of (?:it|that token)(; at the beginning of the next end step, sacrifice those tokens)?$/,
  );
  if (entered !== null) {
    const selector = parseSubject(`${entered[1] as string}s you control`, card);
    if (selector === null) return null;
    return [
      {
        op: 'createTokenCopiesOfEach',
        selector: allOf(
          selector,
          { kind: 'enteredThisTurn' },
          ...(entered[2] === undefined ? [] : [{ kind: 'chosenSubtype' as const }]),
        ),
        creator: 'you',
        ...(entered[3] === undefined ? {} : { attacking: true as const }),
        ...(entered[4] === undefined ? {} : { sacrificeAt: 'endStep' as const }),
      },
    ];
  }
  // "Create a token that's a copy of that creature" by its controller (Bramble Sovereign).
  if (s === "that creature's controller creates a token that's a copy of that creature")
    return opts.triggerObject === true
      ? [
          {
            op: 'createTokenCopyOf',
            ref: 'triggerObject',
            count: { kind: 'const', n: 1 },
            forPlayer: { controllerOf: 'triggerObject' },
          },
        ]
      : null;
  return null;
}
