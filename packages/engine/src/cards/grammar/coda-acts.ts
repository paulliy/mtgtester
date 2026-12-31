/**
 * One-off creature triggers and sorceries read whole after `finale-acts.ts`: a creature swapped for a
 * spell (Perplexing Chimera), a card cast from the graveyard as its Adventure (Mosswood Dreadknight),
 * abilities countered and then lost (Tishana's Tidebinder), a secret council (Elrond), and the like.
 * Every reading covers the whole line, or none of it.
 */
import { parseManaCost } from '../../mana/cost';
import type { Effect, TriggerHead } from '../ability';
import { allOf, anyOf, ofSubtype, ofType, OTHER } from '../selector';
import { constant } from '../value';

import type { Block } from './instant-blocks';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const UP_TO_ONE = { min: 0, max: 1 };

const when = (r: Reading, event: TriggerHead['when']): boolean =>
  r.heads.every((head) => head.when === event);

export const CODA_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Flameshape.
  [
    /^look at the top two cards of your library and exile them face down\. for as long as they remain exiled, you may play them if you control a wizard$/,
    () => [{ op: 'exileTopsHiddenWhileYouControl', count: 2, selector: ofSubtype('Wizard') }],
  ],
];

const TREASURE_MANA: Effect = {
  op: 'changeChosenWhileSourceRemains',
  targetSlot: 0,
  changes: [
    { op: { layer: 4, setTypes: ['Artifact'], setSubtypes: ['Treasure'] } },
    { op: { layer: 6, loseAllAbilities: true } },
    {
      op: {
        layer: 6,
        addManaAbility: {
          costs: [{ kind: 'tap' }, { kind: 'sacrificeSelf' }],
          units: [['W', 'U', 'B', 'R', 'G']],
        },
      },
    },
  ],
};

const BODIES: readonly (readonly [RegExp, (r: Reading, m: RegExpMatchArray) => Result])[] = [
  // Kheru Spellsnatcher.
  [
    /^counter target spell\. if that spell is countered this way, exile it instead of putting it into its owner's graveyard\. you may cast that card without paying its mana cost for as long as it remains exiled$/,
    (r) => {
      const target = r.targets.push({ kind: 'spell' }) - 1;
      return [{ op: 'counterExileThenMayCast', target, whileExiled: true }];
    },
  ],
  // Perplexing Chimera.
  [
    /^you may exchange control of ~ and that spell\. if you do, you may choose new targets for the spell$/,
    (r) => (when(r, 'castsSpell') ? [{ op: 'swapSourceForCastSpell' }] : null),
  ],
  // Firion, Wild Rose Warrior.
  [
    /^create a token that's a copy of it, except it has "(?:this equipment|~)'s equip abilities cost \{(\d)\} less to activate\.?"\.? sacrifice that token at the beginning of the next upkeep$/,
    (r, m) =>
      when(r, 'enters')
        ? [
            {
              op: 'createTokenCopyOf',
              ref: 'triggerObject',
              count: constant(1),
              equipDiscount: Number(m[1]),
              sacrificeAt: 'nextUpkeep',
            },
          ]
        : null,
  ],
  // Commander Liara Portyr.
  [
    /^spells you cast from exile this turn cost \{x\} less to cast, where x is the number of players being attacked\. exile the top x cards of your library\. until end of turn, you may cast spells from among those exiled cards$/,
    (r) =>
      r.heads.every((head) => head.when === 'attacks' && head.aggregate === true)
        ? [{ op: 'exileTopsPerAttackedPlayer' }]
        : null,
  ],
  // Altaïr Ibn-La'Ahad.
  [
    /^exile up to one target assassin creature card from your graveyard with a memory counter on it\. then for each creature card you own in exile with a memory counter on it, create a tapped and attacking token that's a copy of it\. exile those tokens at end of combat$/,
    (r) => {
      if (!when(r, 'attacks')) return null;
      const targetSlot =
        r.targets.push({
          kind: 'cardInGraveyard',
          filter: allOf(CREATURE, ofSubtype('Assassin')),
          count: UP_TO_ONE,
        }) - 1;
      return [{ op: 'exileThenCopyRemembered', targetSlot, counter: 'memory' }];
    },
  ],
  // Mosswood Dreadknight, Hildibrand Manderville.
  [
    /^you may cast it from your graveyard as an adventure until the end of your next turn$/,
    (r) => (when(r, 'dies') ? [{ op: 'castableAsAdventure' }] : null),
  ],
  // Ultimecia, Time Sorceress.
  [
    /^you may pay ((?:\{[^}]+\})+) and exile (eight) cards from your graveyard\. if you do, transform ~$/,
    (_r, m) => {
      const { cost, unsupportedSymbols } = parseManaCost((m[1] as string).toUpperCase() as never);
      if (cost === null || unsupportedSymbols.length > 0) return null;
      return [
        {
          op: 'conditionalEffect',
          // Nothing is paid unless both halves of the cost can be (CR 118.3).
          condition: { kind: 'cardsInYourGraveyard', cmp: '>=', n: 8 },
          then: [
            {
              op: 'conditionalEffect',
              condition: { kind: 'mayPayMana', cost },
              then: [{ op: 'exileFromGraveyardThen', count: 8, then: [{ op: 'transformSelf' }] }],
              else: [],
            },
          ],
          else: [],
        },
      ];
    },
  ],
  // Kitesail Larcenist.
  [
    /^for each player, choose up to one other target artifact or creature that player controls\. for as long as ~ remains on the battlefield, the chosen permanents become treasure artifacts with "\{t\}, sacrifice this artifact: add one mana of any color" and lose all other abilities$/,
    (r) => {
      const targetSlot =
        r.targets.push({
          kind: 'permanent',
          filter: allOf(OTHER, anyOf(ofType('Artifact'), CREATURE)),
          count: UP_TO_ONE,
          perPlayer: true,
        }) - 1;
      return [{ ...TREASURE_MANA, targetSlot } as Effect];
    },
  ],
  // Tishana's Tidebinder.
  [
    /^counter up to one target activated or triggered ability\. if an ability of an artifact, creature, or planeswalker is countered this way, that permanent loses all abilities for as long as ~ remains on the battlefield$/,
    (r) => {
      const targetSlot =
        r.targets.push({ kind: 'stackObject', stackKind: 'ability', count: UP_TO_ONE }) - 1;
      return [{ op: 'counterAbilitiesThenSilence', targetSlot }];
    },
  ],
  // Elrond of the White Council.
  [
    /^each player secretly votes for fellowship or aid, then those votes are revealed\. for each fellowship vote, the voter chooses a creature they control\. you gain control of each creature chosen this way, and they gain "(?:this creature|~) can't attack its owner\.?"\.? then for each aid vote, put a \+1\/\+1 counter on each creature you control$/,
    () => [{ op: 'voteFellowshipOrAid' }],
  ],
  // Leori, Sparktouched Hunter.
  [
    /^choose a planeswalker type\. until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability\. you may choose new targets for the copies$/,
    () => [{ op: 'copyChosenTypesLoyaltyThisTurn' }],
  ],
  // Bane of the Living.
  [
    /^all creatures get -x\/-x until end of turn$/,
    (r) =>
      when(r, 'turnedFaceUp')
        ? [
            {
              op: 'pumpEachUntilEot',
              selector: CREATURE,
              power: { kind: 'negate', of: { kind: 'xValue' } },
              toughness: { kind: 'negate', of: { kind: 'xValue' } },
            },
          ]
        : null,
  ],
];

export const CODA_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => {
    const body = r.body.replace(/ \./g, '.');
    for (const [pattern, read] of BODIES) {
      const m = body.match(pattern);
      if (m !== null) return read(r, m);
    }
    return null;
  },
];
