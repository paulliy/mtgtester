/**
 * Whole instant and sorcery texts whose sentences refer to each other: "counter that spell instead"
 * (Bring the Ending), "the owners of those cards" (Turn the Earth), "if you win" after a clash
 * (Whirlpool Whelm). Each is matched whole, so a wording this file doesn't know stays unread.
 */

import type { Color } from '@mtg/shared';
import type { Effect, TargetSpec } from '../ability';
import type { RuleStatic } from '../rule-statics';
import { CODA_BLOCKS } from './coda-acts';
import { CURTAIN_BLOCKS } from './curtain-acts';
import { EPILOGUE_BLOCKS } from './epilogue-acts';
import {
  allOf,
  anyOf,
  IS_COMMANDER,
  ofColor,
  ofSubtype,
  ofType,
  withKeyword,
  YOURS,
} from '../selector';
import { counterSpellTarget } from '../target-builders';
import { constant } from '../value';
import { emptyCost } from '../../mana/cost';

import { ACT_BLOCKS } from './instant-acts';
import { parseVoidInstead, RITE_BLOCKS } from './sorcery-rites';
import { BARGAIN_BLOCKS } from './instant-bargains';
import { FINAL_BLOCKS } from './final-acts';
import { LOOSE_BLOCKS } from './loose-ends';
import { LAST_BLOCKS } from './last-acts';
import { TRADE_BLOCKS } from './instant-trades';
import { FEAT_BLOCKS } from './instant-feats';
import { parseAmount } from './words';

/** Pushes a slot and returns its index. */
type Slot = (spec: TargetSpec) => number;

export type Block = (match: RegExpMatchArray, slot: Slot) => Effect[] | null;

const CREATURE = ofType('Creature');
const DRAW: Effect = { op: 'draw', count: constant(1) };

const COLOR_LETTERS: Record<string, Color> = {
  white: 'W',
  blue: 'U',
  black: 'B',
  red: 'R',
  green: 'G',
};
const COLOR = '(white|blue|black|red|green)';
const colorsNamed = (...names: (string | undefined)[]): Color[] =>
  names.map((name) => COLOR_LETTERS[name as string] as Color);

const thisTurn = (...rules: RuleStatic[]): Effect => ({
  op: 'thisTurnAbility',
  abilities: [],
  ruleStatics: rules,
});

const hexproofForYouAndYours: Effect[] = [
  { op: 'controllerHexproofUntilEot' },
  { op: 'grantKeywordEachUntilEot', selector: YOURS, keyword: 'hexproof' },
];

const BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // High Tide, Bubbling Muck.
  [
    /^until end of turn, whenever a player taps an? (plains|island|swamp|mountain|forest) for mana, that player adds an additional \{([wubrg])\}$/,
    (m) => {
      const type = m[1] as string;
      return [
        thisTurn({
          kind: 'manaActivationRider',
          source: allOf(ofType('Land'), ofSubtype(type[0]!.toUpperCase() + type.slice(1))),
          add: { kind: 'fixed', units: [[(m[2] as string).toUpperCase() as Color]] },
        }),
      ];
    },
  ],
  // Veil of Summer.
  [
    new RegExp(
      `^draw a card if an opponent has cast a ${COLOR} or ${COLOR} spell this turn\\. spells you control can't be countered this turn\\. you and permanents you control gain hexproof from ${COLOR} and from ${COLOR} until end of turn$`,
    ),
    (m) => [
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'opponentCastThisTurn',
          selector: anyOf(...colorsNamed(m[1], m[2]).map(ofColor)),
        },
        then: [DRAW],
        else: [],
      },
      thisTurn({ kind: 'cantBeCountered' }),
      {
        op: 'hexproofFromColorsUntilEot',
        colors: colorsNamed(m[3], m[4]),
        selector: YOURS,
        you: true,
      },
    ],
  ],
  // Autumn's Veil.
  [
    new RegExp(
      `^spells you control can't be countered by ${COLOR} or ${COLOR} spells this turn, and creatures you control can't be the targets of ${COLOR} or ${COLOR} spells this turn$`,
    ),
    (m) => [
      thisTurn(
        { kind: 'cantBeCountered', bySpellsOfColors: colorsNamed(m[1], m[2]) },
        {
          kind: 'cantBeTargetedBySpells',
          affects: allOf(YOURS, CREATURE),
          colors: colorsNamed(m[3], m[4]),
        },
      ),
    ],
  ],
  // Surge of Salvation.
  [
    new RegExp(
      `^you and permanents you control gain hexproof until end of turn(?:\\. prevent all damage that ${COLOR} and/or ${COLOR} sources would deal to creatures you control this turn)?$`,
    ),
    (m) => [
      ...hexproofForYouAndYours,
      ...(m[1] === undefined
        ? []
        : [
            {
              op: 'createDamageShield' as const,
              recipients: allOf(YOURS, CREATURE),
              sourceFilter: anyOf(...colorsNamed(m[1], m[2]).map(ofColor)),
            },
          ]),
    ],
  ],
  // Flare of Fortitude.
  [
    /^until end of turn, your life total can't change, and permanents you control gain hexproof and indestructible$/,
    () => [
      thisTurn({ kind: 'lifeTotalCantChange' }),
      { op: 'grantKeywordEachUntilEot', selector: YOURS, keyword: 'hexproof' },
      { op: 'grantKeywordEachUntilEot', selector: YOURS, keyword: 'indestructible' },
    ],
  ],
  // Counterflux.
  [
    /^counter target spell you don't control$/,
    (_m, slot) => [
      { op: 'counter', target: slot(counterSpellTarget('spell', { controller: 'opponent' })) },
    ],
  ],
  // Dina's Guidance.
  [
    /^search your library for a creature card, reveal it, put it into your hand or graveyard, then shuffle$/,
    () => [
      {
        op: 'searchLibrary',
        filter: CREATURE,
        destinations: [{ zone: 'hand', orGraveyard: true }],
        reveal: true,
      },
      { op: 'shuffle' },
    ],
  ],
  // Turn the Earth.
  [
    /^choose up to (\w+) target cards in graveyards\. the owners of those cards shuffle them into their libraries\. you gain (\d+) life$/,
    (m, slot) => {
      const max = parseAmount(m[1] as string);
      return max === null
        ? null
        : [
            {
              op: 'graveyardToLibraryEachChosen',
              targetSlot: slot({
                kind: 'cardInGraveyard',
                graveyardOwnerScope: 'any',
                count: { min: 0, max },
              }),
              position: 'shuffle',
              ownersOnly: true,
            },
            { op: 'gainLife', amount: constant(Number(m[2])) },
          ];
    },
  ],
  // Spell Crumple.
  [
    /^counter target spell\. if that spell is countered this way, put it on the bottom of its owner's library instead of into that player's graveyard\. put ~ on the bottom of its owner's library$/,
    (_m, slot) => [
      { op: 'counter', target: slot(counterSpellTarget()), counteredTo: 'libraryBottom' },
      { op: 'resolvingSpellToLibraryBottom' },
    ],
  ],
  // Bane's Contingency.
  [
    /^counter target spell; if that spell targets a commander you control, instead counter that spell, scry (\d+), then draw a card$/,
    (m, slot) => {
      const target = slot(counterSpellTarget());
      return [
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'targetSpellTargets',
            target,
            selector: allOf(IS_COMMANDER, YOURS),
          },
          then: [{ op: 'counter', target }, { op: 'scry', count: Number(m[1]) }, DRAW],
          else: [{ op: 'counter', target }],
        },
      ];
    },
  ],
  // Bandage.
  [
    /^prevent the next (\d+) damage that would be dealt to any target this turn$/,
    (m, slot) => [
      {
        op: 'createDamageShield',
        target: slot({ kind: 'anyTarget' }),
        dealtTo: true,
        next: constant(Number(m[1])),
      },
    ],
  ],
  // Needle Drop.
  [
    /^~ deals (\d+) damage to any target that was dealt damage this turn$/,
    (m, slot) => [
      {
        op: 'dealDamage',
        target: slot({ kind: 'anyTarget', filter: { kind: 'dealtDamageThisTurn' } }),
        amount: constant(Number(m[1])),
      },
    ],
  ],
  // Terrifying Presence.
  [
    /^prevent all combat damage that would be dealt by creatures other than target creature this turn$/,
    (_m, slot) => [
      {
        op: 'createDamageShield',
        anyRecipient: true,
        combatOnly: true,
        sourceFilter: CREATURE,
        exceptSource: slot({ kind: 'creature' }),
      },
    ],
  ],
  // Groundswell: the landfall ability is one replaced instruction, so only one bonus is given.
  [
    /^target creature gets \+(\d+)\/\+(\d+) until end of turn; if you had a land enter the battlefield under your control this turn, instead that creature gets \+(\d+)\/\+(\d+) until end of turn$/,
    (m, slot) => {
      const target = slot({ kind: 'creature' });
      const pump = (power: string, toughness: string): Effect[] => [
        {
          op: 'pumpUntilEot',
          target,
          power: Number(power),
          toughness: Number(toughness),
        },
      ];
      return [
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'turnHistoryCount',
            event: 'entered',
            selector: ofType('Land'),
            cmp: '>=',
            n: 1,
          },
          then: pump(m[3] as string, m[4] as string),
          else: pump(m[1] as string, m[2] as string),
        },
      ];
    },
  ],
  // Baleful Mastery.
  [
    /^if the (?:\{[^}]+\})+ cost was paid, an opponent draws a card$/,
    () => [
      {
        op: 'conditionalEffect',
        condition: { kind: 'alternativeCostPaid' },
        then: [{ op: 'chosenOpponentDraws', count: 1 }],
        else: [],
      },
    ],
  ],
  // Vision of Love.
  [
    /^you may sacrifice an artifact or discard a card\. if you do, draw two cards$/,
    () => {
      const then: Effect[] = [{ op: 'draw', count: constant(2) }];
      return [
        {
          op: 'chooseOne',
          options: [
            {
              description: 'Sacrifice an artifact',
              effects: [
                { op: 'sacrificeOneThen', selector: allOf(YOURS, ofType('Artifact')), then },
              ],
            },
            { description: 'Discard a card', effects: [{ op: 'discardOneThen', then }] },
            { description: "Don't draw", effects: [] },
          ],
        },
      ];
    },
  ],
  // Return to Dust.
  [
    /^exile target artifact or enchantment\. if you cast this spell during your main phase, you may exile up to one other target artifact or enchantment$/,
    (_m, slot) => {
      const first = slot({ kind: 'artifactOrEnchantment' });
      const other = slot({
        kind: 'artifactOrEnchantment',
        count: { min: 0, max: 1 },
        differentFromSlots: [first],
        onlyInYourMainPhase: true,
      });
      return [
        { op: 'exile', target: first },
        // The condition is about casting, so a copy exiles only the first (CR 707.10).
        {
          op: 'conditionalEffect',
          condition: { kind: 'castDuringYourMainPhase' },
          then: [{ op: 'exileEachChosen', targetSlot: other }],
          else: [],
        },
      ];
    },
  ],
  // Whirlpool Whelm.
  [
    /^clash with an opponent, then return target creature to its owner's hand; if you win, instead you may put that creature on top of its owner's library$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature' });
      const toHand: Effect[] = [{ op: 'returnToHand', target }];
      return [
        {
          op: 'clash',
          win: [
            {
              op: 'chooseOne',
              options: [
                {
                  description: "Put it on top of its owner's library",
                  effects: [{ op: 'targetIntoOwnersLibrary', target, places: ['top'] }],
                },
                { description: "Return it to its owner's hand", effects: toHand },
              ],
            },
          ],
          lose: toHand,
        },
      ];
    },
  ],
  // Run for Your Life.
  [
    /^one or two target creatures each gain haste until end of turn\. they can't be blocked this turn except by creatures with haste$/,
    (_m, slot) => {
      const targetSlot = slot({ kind: 'creature', count: { min: 1, max: 2 } });
      return [
        { op: 'grantKeywordEachChosenUntilEot', targetSlot, keyword: 'haste' },
        { op: 'cantBeBlockedEachChosen', targetSlot, exceptBy: withKeyword('haste') },
      ];
    },
  ],
  // Contagion.
  [
    /^distribute (\w+) (-\d+\/-\d+) counters among one or two target creatures$/,
    (m, slot) => {
      const total = parseAmount(m[1] as string);
      return total === null || total < 2
        ? null
        : [
            {
              op: 'putCountersDivided',
              targetSlot: slot({ kind: 'creature', count: { min: 1, max: 2 } }),
              counter: m[2] as string,
              total: constant(total),
            },
          ];
    },
  ],
  // Power Sink.
  [
    /^counter target spell unless its controller pays \{x\}\. if that player doesn't, they tap all lands with mana abilities they control and lose all unspent mana$/,
    (_m, slot) => [
      {
        op: 'counterUnlessControllerPays',
        target: slot(counterSpellTarget()),
        cost: { ...emptyCost(), x: 1 },
        elseTapsLands: true,
      },
    ],
  ],
];

export function parseInstantBlock(
  text: string,
  targets: TargetSpec[],
  effects: Effect[],
): Effect[] | null {
  // Dropped reminder text leaves a space before the comma: "{e}{e} , then" (Aether Spike).
  const body = text.trim().replace(/\.$/, '').replace(/ ,/g, ',');
  // "Corrupted — Counter that spell instead if …" (Bring the Ending) replaces the line before it.
  const corrupted = body.match(
    /^counter that spell instead if its controller has (\w+) or more poison counters$/,
  );
  const taxed = effects.at(-1);
  if (corrupted !== null && taxed?.op === 'counterUnlessControllerPays') {
    const atLeast = parseAmount(corrupted[1] as string);
    if (atLeast === null) return null;
    effects.pop();
    return [
      {
        op: 'conditionalEffect',
        condition: { kind: 'targetSpellControllerPoisoned', target: taxed.target, atLeast },
        then: [{ op: 'counter', target: taxed.target }],
        else: [taxed],
      },
    ];
  }
  const voided = parseVoidInstead(body, effects);
  if (voided !== null) return voided;
  for (const [pattern, read] of [
    ...BLOCKS,
    ...FEAT_BLOCKS,
    ...ACT_BLOCKS,
    ...TRADE_BLOCKS,
    ...BARGAIN_BLOCKS,
    ...LAST_BLOCKS,
    ...FINAL_BLOCKS,
    ...LOOSE_BLOCKS,
    ...RITE_BLOCKS,
    ...EPILOGUE_BLOCKS,
    ...CODA_BLOCKS,
    ...CURTAIN_BLOCKS,
  ]) {
    const match = body.match(pattern);
    if (match === null) continue;
    const slots: TargetSpec[] = [];
    const reading = read(match, (spec) => targets.length + slots.push(spec) - 1);
    if (reading === null) continue;
    targets.push(...slots);
    return reading;
  }
  return null;
}
