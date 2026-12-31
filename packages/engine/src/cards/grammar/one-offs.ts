/**
 * The sentences of the last single cards: Cyber Conversion, Demonic Consultation, Martyrdom,
 * Priority Boarding and Illithid Harvester. Every reading covers the whole head, body or text.
 */
import type { ActivatedAbility, CharacteristicChange } from '../ability';
import { IS_TOKEN, not } from '../selector';
import { emptyCost } from '../../mana/cost';

import type { EventHead } from './event-heads';
import type { Block } from './instant-blocks';
import type { Reading, Result } from './trigger-forms';
import { parseAmount } from './words';

/** "… 2/2 Cyberman artifact creature", "… 2/2 Horror creatures": what it is besides a 2/2. */
function faceDownForm(subtype: string, artifact: string | undefined): CharacteristicChange[] {
  const name = subtype.charAt(0).toUpperCase() + subtype.slice(1);
  return [
    {
      op: {
        layer: 4,
        addSubtypes: [name],
        ...(artifact === undefined ? {} : { addTypes: ['Artifact'] }),
      },
    },
  ];
}

export function parseOneOffHead(line: string): EventHead | null {
  // Priority Boarding. "Do this only once each turn" is about the first "you may", so it moves
  // to the end, where every other card prints it.
  const die = line.match(
    /^whenever you roll a die, (you may .+?)\. do this only once each turn\. (whenever .+)$/,
  );
  return die === null
    ? null
    : {
        heads: [{ when: 'rollsDice', player: 'you', eachDie: true }],
        body: `${die[1] as string}. ${(die[2] as string).replace(/\.$/, '')}. do this only once each turn`,
      };
}

function oneOffBodies(r: Reading): Result {
  if (
    r.body ===
      'you may reveal the top card of your library. whenever you reveal a card with mana value less than the result this way, you may exile it. if you do, you may play it this turn' &&
    r.heads.every((head) => head.when === 'rollsDice' && head.eachDie === true)
  )
    return { effects: [{ op: 'revealTopToExile' }], optional: true };
  const turned = r.body.match(
    /^turn any number of target tapped nontoken creatures face down\. they're 2\/2 ([a-z]+)( artifact)? creatures$/,
  );
  if (turned !== null) {
    r.targets.push({
      kind: 'creature',
      tapState: 'tapped',
      filter: not(IS_TOKEN),
      count: { min: 0, max: Infinity },
    });
    return [
      {
        op: 'turnFaceDown',
        targetSlot: r.targets.length - 1,
        changes: faceDownForm(turned[1] as string, turned[2]),
      },
    ];
  }
  return null;
}

export const ONE_OFF_BODIES: readonly ((r: Reading) => Result)[] = [oneOffBodies];

export const ONE_OFF_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Cyber Conversion.
  [
    /^turn target creature face down[.;] it's a 2\/2 ([a-z]+)( artifact)? creature$/,
    (m, slot) => [
      {
        op: 'turnFaceDown',
        target: slot({ kind: 'creature' }),
        changes: faceDownForm(m[1] as string, m[2]),
      },
    ],
  ],
  // Demonic Consultation.
  [
    /^choose a card name[.;] exile the top ([a-z]+) cards of your library, then reveal cards from the top of your library until you reveal a card with the chosen name[.;] put that card into your hand and exile all other cards revealed this way$/,
    (m) => {
      const exile = parseAmount(m[1] as string);
      return exile === null ? null : [{ op: 'nameCardDig', exile }];
    },
  ],
  // Martyrdom.
  [
    /^until end of turn, target creature you control gains "\{0\}: the next (\d+) damage that would be dealt to target creature, planeswalker, or player this turn is dealt to this creature instead\."[.;]? only you may activate this ability$/,
    (m, slot) => {
      const amount = Number(m[1]);
      const ability: ActivatedAbility = {
        costs: [{ kind: 'mana', cost: emptyCost() }],
        timing: 'any',
        onlyPlayer: 'granter',
        ability: {
          kind: 'activated',
          targets: [{ kind: 'anyTarget', noBattles: true }],
          effects: [{ op: 'nextDamageToSource', target: 0, amount }],
          description: `{0}: The next ${amount} damage that would be dealt to target creature, planeswalker, or player this turn is dealt to this creature instead.`,
        },
      };
      return [
        {
          op: 'changeCharacteristics',
          target: slot({ kind: 'creature', controller: 'you' }),
          changes: [{ op: { layer: 6, addActivatedAbility: ability } }],
        },
      ];
    },
  ],
];
