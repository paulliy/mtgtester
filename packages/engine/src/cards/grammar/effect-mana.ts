/**
 * Mana abilities (CR 605.1a) whose effect isn't a production the payment planner can reckon with:
 * mana that goes to another player, reads a hand or the unspent mana, or comes with cards revealed.
 * Each resolves at once, without the stack, for a player who makes mana by hand
 * (`ActivatedAbility.manaAbility`).
 */
import type { OracleCard } from '@mtg/shared';
import type { AbilityCost, ActivatedAbility, Effect, ManaRestriction } from '../ability';
import { constant, type Value } from '../value';
import { parseDynamicCountValue } from './amount';
import { hasPermanentOnlyCost, isManualManaCost, parseActivationCosts } from './cost';
import { parseCardFilterPhrase } from './subject';

const X: Value = { kind: 'xValue' };

/** Reads what comes after "Spend this mana only to" in the caller's grammar. */
type SpendClause = (clause: string, card: OracleCard) => ManaRestriction | null;

function parseEffects(
  effect: string,
  costs: readonly AbilityCost[],
  card: OracleCard,
  spendClause: SpendClause,
): Effect[] | null {
  // The player who gets the mana can be the ability's controller, whose half is an ordinary mana
  // ability (`parseManaForAnyPlayer`), or an opponent.
  if (effect === 'a player of your choice adds {c}')
    return [{ op: 'addMana', amount: constant(1), colors: ['C'], player: 'chosenOpponent' }];
  if (effect === 'choose a player. that player adds one mana of any color they choose')
    return [{ op: 'addMana', amount: constant(1), colors: 'any', player: 'chosenOpponent' }];
  if (effect === 'double the amount of each type of unspent mana you have')
    return [{ op: 'doubleUnspentMana' }];
  if (
    effect ===
    'each player reveals the top card of their library. for each nonland card revealed this way, add {g} and you gain 1 life. then each player draws a card'
  )
    return [
      {
        op: 'parley',
        perNonland: [
          { op: 'addMana', amount: X, colors: ['G'] },
          { op: 'gainLife', amount: X },
        ],
      },
      { op: 'eachPlayerDraws', scope: 'all', count: constant(1) },
    ];
  // Springjack Pasture: X is how many were sacrificed.
  if (
    effect === 'add x mana of any one color. you gain x life' &&
    costs.some((cost) => cost.kind === 'sacrificeOther' && cost.countIsX === true)
  )
    return [
      { op: 'addMana', amount: X, colors: 'any', oneColor: true },
      { op: 'gainLife', amount: X },
    ];
  const shown = effect.match(
    /^reveal any number of ([a-z]+) cards in your hand\. add \{c\}\{c\} for each card revealed this way$/,
  );
  if (shown !== null) {
    const filter = parseCardFilterPhrase(`${shown[1] as string} card`, card);
    return filter === null
      ? null
      : [
          {
            op: 'revealAnyNumberFromHandThen',
            filter,
            then: [{ op: 'addMana', amount: { kind: 'times', of: X, n: 2 }, colors: ['C'] }],
          },
        ];
  }
  // "Add X mana of any one color, where X is 1 plus the exiled creature's mana value" (Food Chain).
  const exiled = effect.match(
    /^add x mana of any one color, where x is (1 plus )the exiled (creature's mana value)\. spend this mana only to (.+)$/,
  );
  if (exiled === null || !costs.some((cost) => cost.kind === 'exilePermanent')) return null;
  const of = parseDynamicCountValue(`the sacrificed ${exiled[2] as string}`, card);
  const restriction = spendClause(exiled[3] as string, card);
  if (of === null || restriction === null) return null;
  return [
    {
      op: 'addMana',
      amount: { kind: 'plus', of, n: 1 },
      colors: 'any',
      oneColor: true,
      restriction,
    },
  ];
}

/** One of these abilities, or null. `line` is the printed line and `lower` its folded text. */
export function parseEffectManaAbility(
  line: string,
  lower: string,
  card: OracleCard,
  spendClause: SpendClause,
): ActivatedAbility | null {
  const split = lower.replace(/^parley — /, '').match(/^([^:"]+): ([^"]+?)\.?$/);
  if (split === null) return null;
  const costs = parseActivationCosts(split[1] as string, card);
  // A loyalty ability is never a mana ability (CR 605.1a).
  if (costs === null || costs.some((cost) => cost.kind === 'loyalty')) return null;
  if (
    hasPermanentOnlyCost(
      costs.filter(
        (cost) =>
          cost.kind !== 'exilePermanent' &&
          !(cost.kind === 'sacrificeOther' && cost.countIsX === true) &&
          !isManualManaCost(cost),
      ),
    )
  )
    return null;
  const effects = parseEffects(split[2] as string, costs, card, spendClause);
  return effects === null
    ? null
    : {
        costs,
        timing: 'any',
        manaAbility: true,
        ability: { kind: 'activated', targets: [], effects, description: line },
      };
}

/** The production of "a player adds …" when its controller is the player who gets it. */
export function manaForAnyPlayer(effect: string): string | null {
  if (effect === 'a player of your choice adds {c}') return 'add {c}';
  if (effect === 'choose a player. that player adds one mana of any color they choose')
    return 'add one mana of any color';
  return null;
}
