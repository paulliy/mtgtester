/**
 * Abilities that take a spell apart or lean on a counter: storms that exile what was cast
 * (Possibility Storm, Eye of the Storm), targets picked at random (Grip of Chaos, Chef's Kiss), a
 * Plan's last counter (Doom Reigns Supreme), a hand borrowed for a turn (Apple of Eden) and a creature
 * bound by its duty counter (Immortal Obligation). Every reading covers the whole head, body or text,
 * or none of it.
 */
import type { Ability, Effect, TargetSpec, TriggerHead } from '../ability';
import type { CardDefinition } from '../definition';
import { allOf, anyOf, IS_TOKEN, not, ofType, type Selector } from '../selector';
import { graveyardCardTarget } from '../target-builders';
import { creatureToken } from '../tokens';
import { constant } from '../value';

import type { EventHead } from './event-heads';
import type { Block } from './instant-blocks';
import type { Reading, Result } from './trigger-forms';
import { parseAmount } from './words';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const INSTANT_OR_SORCERY = anyOf(ofType('Instant'), ofType('Sorcery'));
const PLUS = '+1/+1';

const HEADS: readonly (readonly [RegExp, TriggerHead])[] = [
  // Possibility Storm.
  [
    /^whenever a player casts a spell from their hand, (that player exiles it, .*)$/,
    { when: 'castsSpell', caster: 'each', castFrom: 'hand' },
  ],
  // Eye of the Storm.
  [
    /^whenever a player casts an instant or sorcery card, (.*)$/,
    { when: 'castsSpell', caster: 'each', filter: INSTANT_OR_SORCERY, cardOnly: true },
  ],
  // Grip of Chaos.
  [
    /^whenever a spell or ability is put onto the stack, if it has a single target, (.*)$/,
    { when: 'putOntoStackWithOneTarget', player: 'each' },
  ],
  // Overburden.
  [
    /^whenever a player puts a nontoken creature onto the battlefield, (.*)$/,
    {
      when: 'enters',
      subject: { kind: 'permanent', selector: allOf(CREATURE, not(IS_TOKEN)) },
      subjectControllerIsEventPlayer: true,
    },
  ],
];

export function parseFinalHead(line: string): EventHead | null {
  for (const [pattern, head] of HEADS) {
    const match = line.match(pattern);
    if (match !== null) return { heads: [head], body: match[1] as string };
  }
  return null;
}

const watches = (r: Reading, ...whens: TriggerHead['when'][]): boolean =>
  r.heads.every((head) => whens.includes(head.when));

function finalBodies(r: Reading): Result {
  const { body } = r;
  if (
    /^that player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type with it\. that player may cast that card without paying its mana cost\. then they put all cards exiled with (?:~|this enchantment) on the bottom of their library in a random order$/.test(
      body,
    ) &&
    watches(r, 'castsSpell')
  )
    return [{ op: 'exileCastThenKindred' }];
  if (
    /^exile it\. then that player copies each instant or sorcery card exiled with (?:~|this enchantment)\. for each copy, the player may cast the copy without paying its mana cost$/.test(
      body,
    ) &&
    watches(r, 'castsSpell')
  )
    return [{ op: 'exileCastThenCopyLinked', filter: INSTANT_OR_SORCERY }];
  if (body === 'reselect its target at random' && watches(r, 'putOntoStackWithOneTarget'))
    return [{ op: 'reselectAtRandom' }];
  if (
    body === "that player returns a land they control to its owner's hand" &&
    watches(r, 'enters') &&
    r.heads.every((head) => 'subjectControllerIsEventPlayer' in head)
  )
    return [
      {
        op: 'playersMoveChosen',
        player: 'eventPlayer',
        from: 'battlefield',
        filter: LAND,
        count: 1,
        to: 'hand',
      },
    ];
  // Sidequest: Play Blitzball.
  if (
    /^transform (?:~|this enchantment), then attach it to a creature you control$/.test(body) &&
    watches(r, 'endOfCombat')
  )
    return [{ op: 'transformSelf' }, { op: 'attachSourceToOneOfYours' }];
  // Gutter Grime.
  const grime = body.match(
    /^put an? ([a-z]+) counter on ~, then create a green ooze creature token with "~'s power and toughness are each equal to the number of ([a-z]+) counters on ~\.?"$/,
  );
  if (grime !== null && grime[1] === grime[2] && watches(r, 'dies')) {
    const counter = grime[1] as string;
    return [
      { op: 'putCounters', target: 'source', counter, count: constant(1) },
      {
        op: 'createTokenSizedByCounters',
        counter,
        spec: creatureToken({
          name: 'Ooze',
          subtypes: ['Ooze'],
          colors: ['G'],
          power: 0,
          toughness: 0,
        }),
      },
    ];
  }
  return null;
}

export const FINAL_BODIES: readonly ((r: Reading) => Result)[] = [finalBodies];

const NONENCHANTMENT_NONLAND: Selector = allOf(not(ofType('Enchantment')), not(LAND));

export const FINAL_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Guff Rewrites History.
  [
    /^for each player, choose target nonenchantment, nonland permanent that player controls[.;] those permanents' owners shuffle them into their libraries[.;] each player who controlled one of those permanents exiles cards from the top of their library until they exile a nonland card, then puts the rest on the bottom of their library in a random order[.;] each player may cast the nonland card they exiled without paying its mana cost$/,
    (_m, slot) => [
      {
        op: 'shuffleAwayThenCast',
        targetSlot: slot({
          kind: 'permanent',
          filter: NONENCHANTMENT_NONLAND,
          differentControllers: true,
          everyController: true,
          count: { min: 0, max: Infinity },
        }),
      },
    ],
  ],
  // Mythos of Nethroi.
  [
    /^destroy target nonland permanent if it's a creature or if \{g\}\{w\} was spent to cast (?:~|this spell)$/,
    (_m, slot) => {
      const target = slot({ kind: 'permanent', filter: not(LAND) });
      return [
        {
          op: 'ifColorsSpent',
          colors: ['G', 'W'],
          target,
          filter: CREATURE,
          then: [{ op: 'destroy', target }],
        },
      ];
    },
  ],
  // Batwing Brume.
  [
    /^prevent all combat damage that would be dealt this turn if \{w\} was spent to cast (?:~|this spell)[.;] each player loses 1 life for each attacking creature they control if \{b\} was spent to cast (?:~|this spell)$/,
    () => [
      { op: 'ifColorsSpent', colors: ['W'], then: [{ op: 'preventCombatDamageAll' }] },
      {
        op: 'ifColorsSpent',
        colors: ['B'],
        then: [
          {
            op: 'eachPlayerLosesLife',
            perPlayer: true,
            amount: {
              kind: 'countPermanents',
              selector: allOf(CREATURE, { kind: 'combatRole', role: 'attacking' }),
              scope: 'you',
            },
          },
        ],
      },
    ],
  ],
  // Chef's Kiss.
  [
    /^gain control of target spell that targets only a single permanent or player[.;] copy it, then reselect the targets at random for the spell and the copy[.;] the new targets can't be you or a permanent you control$/,
    (_m, slot) => [
      {
        op: 'takeCopyAndScramble',
        target: slot({ kind: 'spell', spellTargetsOnePermanentOrPlayer: true }),
      },
    ],
  ],
  // Immortal Obligation.
  [
    /^return target creature card from an opponent's graveyard to the battlefield under their control with a duty counter on it[.;] for as long as that creature has a duty counter on it, it is goaded, can't attack you or a permanent you control, and can't block creatures you control$/,
    (_m, slot) => {
      const target = slot(graveyardCardTarget('opponent', { filter: CREATURE }));
      return [
        { op: 'graveyardToBattlefield', target, under: 'owner', withCounter: 'duty' },
        { op: 'boundToYouWhileCounter', target, counter: 'duty' },
      ];
    },
  ],
];

type ActivatedBlock = (match: RegExpMatchArray, slot: (spec: TargetSpec) => number) => Effect[];

export const FINAL_ACTIVATED: readonly (readonly [RegExp, ActivatedBlock])[] = [
  // Apple of Eden, Isu Relic.
  [
    /^look at target opponent's hand and exile those cards face down\. you may play those cards this turn, and mana of any type can be spent to cast them\. until end of turn, whenever you play a land or cast a spell this way, its owner draws a card\. at the beginning of the next end step, return the exiled cards to their owner's hand$/,
    (_m, slot) => [
      { op: 'borrowHandThisTurn', target: slot({ kind: 'player', controller: 'opponent' }) },
    ],
  ],
];

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

/** "When the fifth plan counter is put on this enchantment, sacrifice it. When you do, …" */
export function parseCounterThreshold(
  line: string,
): NonNullable<CardDefinition['counterThresholdTriggers']>[number] | null {
  const m = line.match(
    /^when the ([a-z]+) ([a-z]+) counter is put on (?:~|this enchantment), sacrifice it\. when you do, target opponent exiles the top ([a-z]+) cards of their library\. you may cast up to ([a-z]+) spells from among the exiled cards without paying their mana costs\.$/,
  );
  if (m === null) return null;
  const threshold = ORDINALS.indexOf(m[1] as string) + 1;
  const count = parseAmount(m[3] as string);
  const casts = parseAmount(m[4] as string);
  if (threshold === 0 || count === null || casts === null) return null;
  const then: Ability = {
    kind: 'triggered',
    targets: [{ kind: 'player', controller: 'opponent' }],
    effects: [{ op: 'exileTopsThenCastFree', target: 0, count, casts }],
    description: `Target opponent exiles the top ${m[3] as string} cards of their library. You may cast up to ${m[4] as string} spells from among the exiled cards without paying their mana costs.`,
  };
  return {
    counter: m[2] as string,
    threshold,
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'sacrificeSourceThenReflexive', then }],
      description: `When the ${m[1] as string} ${m[2] as string} counter is put on this enchantment, sacrifice it.`,
    },
  };
}

/** What the spell gets when this mana is spent on it (Jade Orb of Dragonkind). */
export function parsePaidSpellBlessing(text: string): Effect[] | null {
  // Sunken Palace: whichever the mana paid for (`forPaidPurpose`).
  if (/^copy that spell or ability\. you may choose new targets for the copy\.?$/.test(text))
    return [{ op: 'copyCastSpell' }, { op: 'copyActivatedAbility' }];
  return /^it enters with an additional \+1\/\+1 counter on it and gains hexproof until your next turn$/.test(
    text,
  )
    ? [{ op: 'blessPaidSpell', counter: PLUS, keyword: 'hexproof' }]
    : null;
}
