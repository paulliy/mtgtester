/**
 * "Whenever you gain life this turn, each opponent loses that much life" (Vizkopa Guildmage): an
 * effect that makes a delayed triggered ability, which triggers on every such event until the turn
 * ends (CR 603.7b). The ability itself reads like any printed trigger line.
 */
import type { OracleCard } from '@mtg/shared';
import type { Effect, TriggerSpec } from '../ability';
import { parseTriggerLine } from './effect';
import type { RuleStatic } from '../rule-statics';
import { constant } from '../value';
import { ANY_SPELL, parseSpellFilter, parseSubject } from './subject';

const THIS_TURN_RE = /^whenever ([^.]+?) this turn, (.+)$/is;
/** "Until end of turn, whenever …" (Benefactor's Draught) says the same. */
const UNTIL_EOT_RE = /^until end of turn, whenever ([^.,]+), (.+)$/is;

/** Whether a sentence starts such an ability: the sentences after it are the ability's own. */
export function startsThisTurnTrigger(sentence: string): boolean {
  return THIS_TURN_RE.test(sentence) || UNTIL_EOT_RE.test(sentence);
}

/**
 * The events a trigger kept outside the battlefield is offered, with nothing on the head that only
 * a permanent's own trigger is checked for (a per-turn limit, one trigger for the whole group).
 */
function watchedAnywhere(trigger: TriggerSpec): boolean {
  switch (trigger.when) {
    case 'gainsLife':
    case 'attackDeclared':
      return true;
    case 'castsSpell':
      return trigger.sharesCreatureType === undefined;
    case 'enters':
    case 'dies':
    case 'attacks':
    case 'blocks':
    case 'dealsCombatDamageToPlayer':
    case 'dealsCombatDamageToPlayerOrPlaneswalker':
    case 'dealsCombatDamageToPlayerOrBattle':
      return (
        trigger.subject.kind === 'permanent' &&
        Object.entries(trigger).every(
          ([key, value]) =>
            key === 'when' ||
            key === 'subject' ||
            // "Whenever you attack" (Dalkovan Encampment): one trigger for all the attackers.
            (key === 'aggregate' && value === true),
        )
      );
    default:
      return false;
  }
}

export function parseThisTurnTrigger(sentence: string, card: OracleCard): Effect[] | null {
  const m = sentence.match(THIS_TURN_RE) ?? sentence.match(UNTIL_EOT_RE);
  if (m === null) return null;
  const abilities = parseTriggerLine(`Whenever ${m[1] as string}, ${m[2] as string}.`, card);
  if (
    abilities === null ||
    abilities.length === 0 ||
    abilities.some(
      ({ trigger, triggersOncePerTurn, functionsInGraveyard }) =>
        trigger === undefined ||
        triggersOncePerTurn === true ||
        functionsInGraveyard === true ||
        !watchedAnywhere(trigger),
    )
  )
    return null;
  return [{ op: 'thisTurnAbility', abilities }];
}

/**
 * "You may cast creature spells this turn as though they had flash" (Winding Canyons) and "The next
 * sorcery spell you cast this turn can be cast as though it had flash" (Quicken): a timing
 * permission for the turn (CR 601.3b).
 */
export function parseFlashThisTurn(s: string, card: OracleCard): Effect[] | null {
  const all = s.match(/^you may cast (.+ spells) this turn as though they had flash$/);
  const next = s.match(
    /^the next (.+ )?spell (of the chosen type )?you cast this turn can be cast as though it had flash$/,
  );
  const phrase =
    all !== null
      ? (all[1] as string)
      : next !== null
        ? `${next[1] ?? ''}spells${next[2] === undefined ? '' : ' of the chosen type'}`
        : null;
  if (phrase === null) return null;
  const filter = parseSpellFilter(phrase, card);
  if (filter === null) return null;
  return [
    {
      op: 'thisTurnAbility',
      abilities: [],
      ruleStatics: [
        {
          kind: 'castAsThoughFlash',
          ...(filter === ANY_SPELL ? {} : { filter }),
          ...(next === null ? {} : { nextMatchingSpell: true as const }),
        },
      ],
    },
  ];
}

/**
 * A rule for the turn: "Creature spells you cast this turn can't be countered" (Domri, Anarch of
 * Bolas), "This turn, each creature you control enters with an additional +1/+1 counter on it"
 * (Zameck Guildmage).
 */
export function parseRuleThisTurn(s: string, card: OracleCard): Effect[] | null {
  const rule = (ruleStatic: RuleStatic): Effect[] => [
    { op: 'thisTurnAbility', abilities: [], ruleStatics: [ruleStatic] },
  ];
  const uncounterable = s.match(/^(.+ spells) you cast this turn can't be countered$/);
  if (uncounterable !== null) {
    const filter = parseSpellFilter(uncounterable[1] as string, card);
    return filter === null || filter === ANY_SPELL
      ? null
      : rule({ kind: 'cantBeCountered', filter });
  }
  // "Until end of turn, your opponents and creatures your opponents control with hexproof can be the
  // targets of spells and abilities you control as though they didn't have hexproof." (Detection
  // Tower): whoever and whatever has hexproof later in the turn too.
  if (
    s ===
    "until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof"
  )
    return rule({ kind: 'ignoresHexproof', by: 'you', of: 'opponentsAndCreatures' });
  const counters = s.match(
    /^this turn, each (.+) enters with an additional ([+-]\d+\/[+-]\d+) counter on it$/,
  );
  if (counters === null) return null;
  const affects = parseSubject(`${counters[1] as string}`, card);
  return affects === null
    ? null
    : rule({
        kind: 'additionalCountersOnEntry',
        affects,
        counter: counters[2] as string,
        count: constant(1),
      });
}
