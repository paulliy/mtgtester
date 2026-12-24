/**
 * Statics that change what players may do or what it costs them: "Spells your opponents cast that
 * target a creature you control cost {2} more" (Kasmina), "You may activate equip abilities any
 * time you could cast an instant" (Leonin Shikari), "Tapped creatures you control can block as
 * though they were untapped" (Masako). Lines arrive lowercased, with no final period and `~` for
 * the card's own name.
 */
import type { OracleCard } from '@mtg/shared';
import type { RuleStatic } from '../rule-statics';
import { SELF, YOURS, allOf, anyOf, ofType } from '../selector';
import type { TokenSpec } from '../ability';
import { parseMassSubject } from './subject';

type TokenReader = (sentence: string) => TokenSpec | null;

const EXACT: Readonly<Record<string, RuleStatic>> = {
  'you may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once':
    { kind: 'loyaltyTwiceEachTurn' },
  'you may activate equip abilities any time you could cast an instant': {
    kind: 'equipAtInstantSpeed',
  },
  "if a nontoken creature would enter and it wasn't cast, exile it instead": {
    kind: 'uncastCreaturesEnterExiled',
  },
  'all creatures can attack your opponents and planeswalkers your opponents control as though those creatures had haste':
    { kind: 'attackYourOpponentsAsThoughHaste' },
  "enchanted creature's controller may have it assign its combat damage as though it weren't blocked":
    { kind: 'mayAssignAsThoughUnblocked', creatures: { kind: 'attachedToSource' } },
  "as long as this creature is attacking, for each creature you control, you may have that creature assign its combat damage as though it weren't blocked":
    {
      kind: 'mayAssignAsThoughUnblocked',
      creatures: allOf(YOURS, ofType('Creature')),
      whileAttacking: true,
    },
  'if a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else':
    { kind: 'opponentDiscardMayGoToLibraryTop' },
};

export function parsePermissionStatic(
  lower: string,
  card: OracleCard,
  readToken: TokenReader,
): RuleStatic[] | null {
  const exact = EXACT[lower];
  if (exact !== undefined) return [exact];

  // "Creatures your opponents control can be the targets of spells and abilities as though they
  // didn't have hexproof. Ward abilities of those creatures don't trigger." (Nowhere to Run)
  const hexproof = lower.match(
    /^creatures your opponents control can be the targets of spells and abilities as though they didn't have hexproof(\. ward abilities of those creatures don't trigger)?$/,
  );
  if (hexproof !== null)
    return [
      { kind: 'ignoresHexproof', by: 'anyone', of: 'opponentsCreatures' },
      ...(hexproof[1] === undefined ? [] : [{ kind: 'opponentsWardDoesntTrigger' } as const]),
    ];

  // A price that depends on the targets (CR 601.2f). "Creatures you control with flying have
  // 'Spells your opponents cast that target this creature cost {2} more to cast.'" gives each of
  // them the ability, so a spell pays for every one it targets.
  const taxed = lower.match(
    /^spells your opponents cast that target an? (creature|permanent|creature or planeswalker) you control cost \{(\d+)\} more to cast$/,
  );
  if (taxed !== null)
    return [
      {
        kind: 'targetingCostIncrease',
        amount: Number(taxed[2]),
        taxed:
          taxed[1] === 'permanent'
            ? YOURS
            : allOf(
                YOURS,
                taxed[1] === 'creature'
                  ? ofType('Creature')
                  : anyOf(ofType('Creature'), ofType('Planeswalker')),
              ),
      },
    ];
  const each = lower.match(
    /^(creatures you control(?: with [a-z ]+)?|this creature|~) ha(?:ve|s) "spells your opponents cast that target this creature cost \{(\d+)\} more to cast\.?"$/,
  );
  if (each !== null) {
    const creatures =
      each[1] === 'this creature' || each[1] === '~'
        ? SELF
        : parseMassSubject(each[1] as string, card);
    return creatures === null
      ? null
      : [
          {
            kind: 'targetingCostIncrease',
            amount: Number(each[2]),
            taxed: creatures,
            perTarget: true,
          },
        ];
  }

  const unlock = lower.match(/^unlock costs you pay cost \{(\d+)\} less$/);
  if (unlock !== null) return [{ kind: 'unlockCostReduction', amount: Number(unlock[1]) }];

  const tapped = lower.match(
    /^tapped (creatures you control) can block as though they were untapped$/,
  );
  if (tapped !== null) {
    const creatures = parseMassSubject(tapped[1] as string, card);
    return creatures === null ? null : [{ kind: 'tappedMayBlock', creatures }];
  }

  const host = lower.match(
    /^(?:~|this equipment) can be attached only to a creature with power (\d+) or greater$/,
  );
  if (host !== null) return [{ kind: 'attachesOnlyToPower', atLeast: Number(host[1]) }];

  // "If a creature an opponent controls would die, exile it instead. When you do, create a 1/1
  // green Saproling creature token." (Nemata): the second sentence is a reflexive trigger.
  const dies = lower.match(
    /^if a creature an opponent controls would die, exile it instead\. when you do, (create .+)$/,
  );
  if (dies !== null) {
    const token = readToken(dies[1] as string);
    if (token === null) return null;
    return [
      {
        kind: 'graveyardToExile',
        scope: 'opponents',
        basis: 'controller',
        includeTokens: true,
        creatureFromBattlefieldOnly: true,
        thenCreate: token,
      },
    ];
  }
  return null;
}
