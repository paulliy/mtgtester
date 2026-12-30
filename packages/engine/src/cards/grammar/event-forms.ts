/**
 * Trigger events and bodies the older readings do not cover, tried after them: "whenever an opponent
 * attacks you", "whenever … enters untapped", "… attacks while you don't control another Dinosaur",
 * and what follows a mill or an exile from the top of a library ("you mill that many cards. You may
 * put any number of legendary and/or enchantment cards from among them into your hand").
 */

import type { OracleCard } from '@mtg/shared';
import type { KeywordAbility, Effect, TriggerHead } from '../ability';
import { parseManaCost } from '../../mana/cost';
import {
  allOf,
  anyOf,
  ofColor,
  not,
  ofType,
  OTHER,
  powerAtLeast,
  SELF,
  type Selector,
} from '../selector';
import { constant, type Value } from '../value';

import { parseOneEach } from './dig';
import type { EventHead } from './event-heads';
import type { PairedOptions } from './paired-forms';
import { mergeForms } from './pile-forms';
import {
  HISTORIC,
  parseCardFilterPhrase,
  parseSearchFilter,
  parseSpellFilter,
  parseSubject,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };

const FORMS: readonly RegExp[] = [
  /\b(they may tap that permanent)\. (If they don't, [^."\n]+)(?=\.|$)/i,
  /\b(return it to the battlefield under its owner's control)\. (It's an enchantment)(?=\.|$)/i,
  /\b(exile the top card of that player's library)\. (You may play that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it)(?=\.|$)/i,
  /\b(search your library and\/or graveyard for an? [^."\n]*?card[^."\n]*?, reveal it, and put it into your hand)\. (If you search your library this way, shuffle)(?=\.|$)/i,
  /\b(search target opponent's library for an? [^."\n]+? card and put that card onto the battlefield under your control)\. (Then that player shuffles)(?=\.|$)/i,
  /\b(choose a number between 0 and 10)\. (Destroy all creatures with power greater than or equal to the chosen number)(?=\.|$)/i,
  /\b((?:~|it|this creature) deals \d+ damage to it)\. (If an? [a-z]+ is dealt damage this way, [^."\n]+)(?=\.|$)/i,
  /\b(destroy (?:another )?target creature)\. (If a creature is destroyed this way, you gain life equal to its toughness)(?=\.|$)/i,
  /\b(target player draws cards equal to half the number of cards in their library and loses half their life)\. (Round up each time)(?=\.|$)/i,
  /\b((?:exile the top X cards of (?:your|their) library|target opponent exiles the top X cards of their library)(?:, where X is the amount of damage dealt)?)\. (You may cast (?:any number of |instant and sorcery )spells with mana value X or less from among them without paying their mana costs)(?:\. (Then put all cards exiled this way that weren't cast into your graveyard))?(?=\.|$)/i,
  /\b(exile all attacking creatures target player controls)\. (That player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle)(?=\.|$)/i,
  /\b(you may exile it)\. (If you do, create a token that's a copy of that creature, except [^."\n]+)(?=\.|$)/i,
  /\b(return target [^."\n]+ card from your graveyard to your hand)\. (~ deals damage equal to that card's mana value to each [^."\n]+)(?=\.|$)/i,
  /\b(choose target creature attacking you)\. (Put a stun counter on that creature)(?=\.|$)/i,
];

export function mergeEventForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

type FormHead = EventHead & { implicitCondition?: EventHead['eventCondition'] };
type ParseHead = (line: string) => FormHead | null;

/** Heads made of a plainer head and one more fact about the event. */
export function parseEventFormHead(
  line: string,
  card: OracleCard,
  parseHead: ParseHead,
): FormHead | null {
  const plain = (text: string): EventHead | null => {
    const head = parseHead(text);
    return head === null ||
      head.implicitCondition !== undefined ||
      head.eventCondition !== undefined
      ? null
      : head;
  };
  // "Whenever a permanent becomes untapped, that permanent's controller mills a card" (Mesmeric Orb).
  const untaps = line.match(
    /^whenever a permanent becomes untapped, that permanent's controller (.*)$/,
  );
  if (untaps !== null)
    return {
      heads: [
        {
          when: 'becomesUntapped',
          subject: { kind: 'permanent', selector: allOf() },
          subjectControllerIsEventPlayer: true,
        },
      ],
      body: `that player ${untaps[1] as string}`,
    };
  // "Whenever you cast an instant or sorcery spell that targets only ~" (Zada), "… only a single
  // creature you control" (Frontline Heroism).
  const only = line.match(
    /^whenever (you|a player) casts? an? ((?:.+ )?spell) that targets only (~|this creature|a single ([a-z ]+?)( other than (?:~|this creature))?), (.*)$/,
  );
  if (only !== null) {
    const filter = parseSpellFilter(only[2] as string, card);
    const single = only[4] === undefined ? SELF : parseSubject(only[4], card);
    if (filter === null || single === null) return null;
    return {
      heads: [
        {
          when: 'castsSpell',
          caster: only[1] === 'you' ? 'you' : 'each',
          ...(only[2] === 'spell' ? {} : { filter }),
          targetFilter: only[5] === undefined ? single : allOf(single, OTHER),
          onlyTarget: true,
        },
      ],
      body: only[6] as string,
    };
  }
  // "At the beginning of each of your postcombat main phases" (Sphinx of the Second Sun, CR 505.1a).
  const postcombat = line.match(
    /^at the beginning of each of (your|enchanted player's) postcombat main phases, (.*)$/,
  );
  if (postcombat !== null) {
    if (postcombat[1] !== 'your' && !card.subtypes.includes('Aura')) return null;
    return {
      heads: [{ when: 'mainPhase', player: postcombat[1] === 'your' ? 'you' : 'enchanted' }],
      body: postcombat[2] as string,
      implicitCondition: { kind: 'postcombatMainPhase' },
    };
  }
  // "When enchanted permanent leaves the battlefield[, if it was historic]" (Curator's Ward).
  const hostLeaves = line.match(
    /^when enchanted permanent leaves the battlefield, (if it was historic, )?(.*)$/,
  );
  if (hostLeaves !== null) {
    if (!card.subtypes.includes('Aura')) return null;
    return {
      heads: [
        {
          when: 'leavesBattlefield',
          subject: { kind: 'permanent', selector: { kind: 'attachedToSource' } },
        },
      ],
      body: hostLeaves[2] as string,
      ...(hostLeaves[1] === undefined
        ? {}
        : { implicitCondition: { kind: 'triggerObjectMatches', selector: HISTORIC } }),
    };
  }
  // "At the beginning of enchanted player's first upkeep each turn" (Paradox Haze).
  const firstUpkeep = line.match(
    /^at the beginning of enchanted player's first upkeep each turn, (.*)$/,
  );
  if (firstUpkeep !== null)
    return card.subtypes.includes('Aura')
      ? {
          heads: [{ when: 'upkeep', player: 'enchanted' }],
          body: firstUpkeep[1] as string,
          implicitCondition: { kind: 'firstUpkeepThisTurn' },
        }
      : null;
  // "Whenever ~ becomes untapped during your untap step" (The Ninth Doctor).
  const untapStep = line.match(/^(whenever .+? becomes untapped) during your untap step, (.*)$/);
  if (untapStep !== null) {
    const head = plain(`${untapStep[1] as string}, ${untapStep[2] as string}`);
    return head === null
      ? null
      : {
          ...head,
          eventCondition: {
            kind: 'allOf',
            of: [{ kind: 'yourTurn' }, { kind: 'duringStep', step: 'untap' }],
          },
        };
  }
  // "Whenever an artifact or creature an opponent controls enters untapped" (Charismatic Conqueror).
  const untapped = line.match(/^whenever (an? [^,]+?) enters untapped, (.*)$/);
  if (untapped !== null) {
    const head = plain(`whenever ${untapped[1] as string} enters, ${untapped[2] as string}`);
    if (head === null) return null;
    const heads: TriggerHead[] = [];
    for (const one of head.heads) {
      if (one.when !== 'enters' || one.aggregate !== undefined) return null;
      heads.push({ ...one, entersUntapped: true, subjectControllerIsEventPlayer: true });
    }
    return { heads, body: head.body };
  }
  // "Whenever you sacrifice another nontoken permanent during your turn" (Szarel).
  const sacrifices = line.match(/^(whenever you sacrifice [^,]+?) during your turn, (.*)$/);
  if (sacrifices !== null) {
    const head = plain(`${sacrifices[1] as string}, ${sacrifices[2] as string}`);
    return head === null || !head.heads.every((one) => one.when === 'sacrificed')
      ? null
      : { ...head, eventCondition: { kind: 'yourTurn' } };
  }
  // "Whenever this creature attacks while you don't control another Dinosaur".
  const without = line.match(
    /^(whenever (?:~|this creature) attacks) while you don't control (another|an?) ([^,]+), (.*)$/,
  );
  if (without !== null) {
    const head = plain(`${without[1] as string}, ${without[4] as string}`);
    const kind = parseSubject(without[3] as string, card);
    if (head === null || kind === null) return null;
    return {
      ...head,
      eventCondition: {
        kind: 'countPermanents',
        selector: without[2] === 'another' ? allOf(OTHER, kind) : kind,
        scope: 'you',
        cmp: '<=',
        n: 0,
      },
    };
  }
  // "Whenever an opponent attacks you and/or one or more planeswalkers you control".
  const attacksYou = line.match(
    /^whenever an opponent attacks you( and\/or one or more planeswalkers you control)?, (.*)$/,
  );
  if (attacksYou !== null)
    return {
      heads: [
        {
          when: 'attackDeclared',
          attacker: 'opponent',
          attacking: { who: 'you', planeswalkers: attacksYou[1] !== undefined },
        },
      ],
      body: attacksYou[2] as string,
    };
  // "Whenever a creature you control becomes tapped during your turn, if it's the first time that
  // creature has become tapped this turn" (Captain America, Living Legend).
  const firstTap = line.match(
    /^(whenever [^,]+? becomes tapped) during your turn, if it's the first time that [a-z]+ has become tapped this turn, (.*)$/,
  );
  if (firstTap !== null) {
    const head = plain(`${firstTap[1] as string}, ${firstTap[2] as string}`);
    if (head === null || !head.heads.every((one) => one.when === 'becomesTapped')) return null;
    return {
      heads: head.heads.map((one) => ({ ...one, firstTapOnYourTurn: true }) as TriggerHead),
      body: head.body,
    };
  }
  // "Whenever you cast your first spell during each opponent's turn" (Blightwing Bandit): the
  // active player's turn, so "that player" is the active player.
  const theirTurns = line.match(
    /^(whenever you cast your first spell) during each opponent's turn, (.*)$/,
  );
  if (theirTurns !== null) {
    const body = (theirTurns[2] as string).replace(
      /\bthat player's library\b/g,
      "the active player's library",
    );
    const head = plain(`${theirTurns[1] as string} each turn, ${body}`);
    if (head === null || /\bthat player\b/.test(body)) return null;
    return {
      heads: head.heads,
      implicitCondition: { kind: 'notYourTurn' },
      body,
    };
  }
  // "Whenever you cast a spell that's white, blue, black, or red" (Questing Druid).
  const colored = line.match(
    /^whenever you cast (an? spell that's [a-z]+(?:, [a-z]+)*, or [a-z]+), (.*)$/,
  );
  const colors = colored === null ? null : parseSpellFilter(colored[1] as string, card);
  if (colored !== null && colors !== null)
    return {
      heads: [{ when: 'castsSpell', caster: 'you', filter: colors }],
      body: colored[2] as string,
    };
  // "Whenever this creature blocks a creature" (Wall of Frost), "whenever equipped creature blocks
  // or becomes blocked by a creature" (Barrow-Blade): once for each, and "that creature" is it.
  const blocks = line.match(
    /^whenever (.+?) (blocks|becomes blocked by|blocks or becomes blocked by) a creature, (.*)$/,
  );
  if (blocks !== null) {
    const head = plain(`whenever ${blocks[1] as string} blocks, ${blocks[3] as string}`);
    const [one, ...more] = head?.heads ?? [];
    if (head === null || one?.when !== 'blocks' || more.length > 0) return null;
    const events = (blocks[2] as string).startsWith('blocks') ? ['blocks'] : [];
    if ((blocks[2] as string).includes('blocked')) events.push('blockedByCreature');
    return {
      heads: events.map(
        (when) => ({ when, subject: one.subject, objectIsOpposing: true }) as TriggerHead,
      ),
      body: head.body,
    };
  }
  // "Whenever a creature with deathtouch blocks or becomes blocked by this creature" (Mirror Shield):
  // this creature's own block events, whose "that creature" is the other one.
  const opposing = line.match(
    /^whenever a creature with ([a-z ]+) blocks or becomes blocked by (?:~|this creature), (.*)$/,
  );
  if (opposing !== null) {
    const keyword = opposing[1] as KeywordAbility;
    if (!['deathtouch', 'flying', 'first strike', 'trample'].includes(keyword)) return null;
    return {
      heads: (['blocks', 'blockedByCreature'] as const).map((when) => ({
        when,
        subject: { kind: 'self' },
        objectIsOpposing: true,
        opposingKeyword: keyword,
      })),
      body: opposing[2] as string,
    };
  }
  // "When ~ enters and at the beginning of your upkeep, mill a card" (Old Rutstein).
  const both = line.match(
    /^(when (?:~|this creature) enters) and (at the beginning of your upkeep), (.*)$/,
  );
  if (both !== null) {
    const [enters, upkeep] = [both[1], both[2]].map((event) => plain(`${event}, ${both[3]}`));
    return enters == null || upkeep == null
      ? null
      : { heads: [...enters.heads, ...upkeep.heads], body: both[3] as string };
  }
  return null;
}

export interface EventFormOptions extends PairedOptions {
  /** The trigger is about the attackers one player declared (`attackGroupIds`). */
  attackGroup?: boolean;
  thatMany?: Value;
  targetedTrigger?: boolean;
  departedSelf?: boolean;
  /** "Whenever you discard a creature card": "that card" is the one discarded. */
  discardTrigger?: boolean;
  /** The trigger watched a group ("one or more tokens"), which "each of them" names. */
  eventGroup?: boolean;
}

type Sentence = (text: string, opts?: PairedOptions) => Effect[] | null;

export function parseEventFormSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseAboutEvent(s, card, opts, sentence) ??
    parseLibraries(s, alloc, card, opts) ??
    parseBoard(s, alloc, card, opts, sentence)
  );
}

/** Instructions about the object or player of the event. */
function parseAboutEvent(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  // "Counter that spell or ability unless its controller pays {2}" (Diffusion Sliver).
  const taxed = s.match(
    /^counter that spell or ability unless its controller pays ((?:\{[^}]+\})+)$/,
  );
  if (taxed !== null) {
    if (opts.targetedTrigger !== true) return null;
    const { cost, unsupportedSymbols } = parseManaCost((taxed[1] as string).toUpperCase() as never);
    return cost === null || unsupportedSymbols.length > 0 || (cost.x ?? 0) > 0
      ? null
      : [{ op: 'counterTriggeringObject', unlessPays: cost }];
  }
  const taps = s.match(/^they may tap that permanent; if they don't, (.+)$/);
  if (taps !== null) {
    if (opts.triggerObject !== true || opts.subjectController !== true) return null;
    const otherwise = sentence(taps[1] as string);
    return otherwise === null
      ? null
      : [
          {
            op: 'playersMayAvoid',
            target: 'eventPlayer',
            ways: [{ how: 'tapEventObject' }],
            otherwise,
          },
        ];
  }
  // "It's an enchantment. (It's not a creature.)" (the Enduring cycle).
  if (s === "return it to the battlefield under its owner's control; it's an enchantment")
    return opts.departedSelf === true
      ? [
          {
            op: 'returnDiedSourceToBattlefield',
            becomes: [{ op: { layer: 4, removeCreatureType: true } }],
          },
        ]
      : null;
  if (
    s ===
    "exile the top card of that player's library; you may play that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it"
  )
    return opts.eventPlayer === true
      ? [
          {
            op: 'exileTopNPlayableUntilEot',
            count: constant(1),
            library: 'eventPlayer',
            whileExiled: true,
            spendAsAnyColor: true,
          },
        ]
      : null;
  // "You may exile it. If you do, create a token that's a copy of that creature, except …"
  // (Nightmare Shepherd); the "you may" is the ability's.
  const copies = s.match(
    /^exile it; if you do, (create a token that's a copy of that creature, .+)$/,
  );
  if (copies !== null) {
    const then = opts.diedTriggerObject === true ? sentence(copies[1] as string) : null;
    return then === null ? null : [{ op: 'exileDiedTriggerObjectThen', then }];
  }
  if (s === "that land doesn't untap during its controller's next untap step")
    return opts.triggerObject === true
      ? [{ op: 'skipNextUntapTarget', target: 'triggerObject' }]
      : null;
  // "This creature deals 2 damage to it. If a Dinosaur is dealt damage this way, …" (Marauding
  // Raptor).
  const bites = s.match(
    /^(?:~|this creature) deals (\d+) damage to it; if an? ([a-z]+) is dealt damage this way, (.+)$/,
  );
  if (bites !== null) {
    if (opts.triggerObject !== true || opts.lastTarget !== undefined) return null;
    const damage: Effect = {
      op: 'dealDamage',
      target: 'triggerObject',
      amount: constant(Number(bites[1])),
    };
    const selector = parseSubject(bites[2] as string, card);
    const then = sentence((bites[3] as string).replace(/^this creature /, '~ '));
    return selector === null || then === null
      ? null
      : [
          damage,
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'allOf',
              of: [
                { kind: 'triggerObjectMatches', selector },
                {
                  kind: 'compareValues',
                  left: { kind: 'damageDealtThisWay' },
                  cmp: '>=',
                  right: constant(1),
                },
              ],
            },
            then,
            else: [],
          },
        ];
  }
  // "Create a Treasure token for each artifact they control" (Hoard Hauler): the damaged player.
  const perPermanent = s.match(
    /^(create) (an? .+? token) for each ([a-z]+) (?:they|that player) controls?$/,
  );
  if (perPermanent !== null) {
    const selector = parseSubject(perPermanent[3] as string, card);
    const [made, ...more] = sentence(`create ${perPermanent[2] as string}`) ?? [];
    if (opts.eventPlayer !== true || opts.triggerObject === true || selector === null) return null;
    if (made?.op !== 'createToken' || more.length > 0) return null;
    return [
      {
        ...made,
        count: { kind: 'countPermanentsControlledByTarget', target: 'eventPlayer', selector },
      },
    ];
  }
  return null;
}

/** Instructions about cards in a library, exiled from one, or searched for in it. */
function parseLibraries(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  const announcesX = (card.manaCost ?? '').includes('{X}') || opts.xBound === true;
  const casts = s.match(
    /^(exile the top x cards of (?:your|their) library|target opponent exiles the top x cards of their library)(, where x is the amount of damage dealt)?; you may cast (any number of|instant and sorcery) spells with mana value x or less from among them without paying their mana costs(; then put all cards exiled this way that weren't cast into your graveyard)?$/,
  );
  if (casts !== null) {
    const count = casts[2] === undefined ? (announcesX ? X : null) : (opts.thatMany ?? null);
    const whose = casts[1] as string;
    if (count === null) return null;
    if (whose.endsWith('their library') && !whose.startsWith('target') && opts.eventPlayer !== true)
      return null;
    // Only your own cards go to your graveyard.
    if (casts[4] !== undefined && !whose.endsWith('your library')) return null;
    return [
      {
        op: 'exileTopThenUse',
        ...(whose.endsWith('your library')
          ? {}
          : {
              library: whose.startsWith('target')
                ? alloc('player', undefined, 'opponent')
                : ('eventPlayer' as const),
            }),
        count,
        use: 'castFree',
        filter:
          casts[3] === 'any number of' ? allOf() : anyOf(ofType('Instant'), ofType('Sorcery')),
        maxManaValue: count,
        ...(casts[4] === undefined ? {} : { restToGraveyard: true as const }),
      },
    ];
  }
  const takes = s.match(
    /^exile the top (\w+) cards of that player's library, then put an? (.+? card) from among them onto the battlefield under your control$/,
  );
  if (takes !== null) {
    const count = parseAmount(takes[1] as string);
    const filter = parseSearchFilter(`a ${takes[2] as string}`, card);
    return count === null || filter === null || opts.eventPlayer !== true
      ? null
      : [
          {
            op: 'exileTopThenUse',
            library: 'eventPlayer',
            count: constant(count),
            use: 'battlefield',
            filter,
          },
        ];
  }
  const both = s.match(
    /^search your library and\/or graveyard for an? (.+?), reveal it, and put it into your hand; if you search your library this way, shuffle$/,
  );
  if (both !== null) {
    const named = (both[1] as string).match(/^card named (.+)$/);
    const filter: Selector | null =
      named === null
        ? parseSearchFilter(`a ${both[1] as string}`, card)
        : { kind: 'name', value: printedName(named[1] as string, card) };
    return filter === null
      ? null
      : [{ op: 'searchLibraryAndOrGraveyardToBattlefield', filter, to: 'hand' }];
  }
  const steals = s.match(
    /^search target opponent's library for an? (.+? card) and put that card onto the battlefield under your control; then that player shuffles$/,
  );
  if (steals !== null) {
    const filter = parseCardFilterPhrase(steals[1] as string, card);
    return filter === null
      ? null
      : [
          {
            op: 'searchOpponentLibraryToBattlefield',
            target: alloc('player', undefined, 'opponent'),
            filter,
          },
        ];
  }
  if (
    s ===
    'target player draws cards equal to half the number of cards in their library and loses half their life; round up each time'
  ) {
    const target = alloc('player');
    return [
      { op: 'drawHalfLibrary', target },
      { op: 'loseHalfLifeTarget', target },
    ];
  }
  return null;
}

/** A card's name as printed: the text is read in lower case. */
function printedName(lower: string, card: OracleCard): string {
  const at = card.oracleText.toLowerCase().indexOf(`named ${lower}`);
  return at < 0
    ? lower
    : card.oracleText.slice(at + 'named '.length, at + 'named '.length + lower.length);
}

function parseBoard(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  if (s === "return all permanents of the color of your choice to their owners' hands")
    return [
      {
        op: 'chooseOne',
        options: (['White', 'Blue', 'Black', 'Red', 'Green'] as const).map((color, index) => ({
          effects: [
            {
              op: 'returnToHandEach',
              selector: ofColor((['W', 'U', 'B', 'R', 'G'] as const)[index]!),
            },
          ],
          description: color,
        })),
      },
    ];
  if (
    s ===
    'choose a number between 0 and 10; destroy all creatures with power greater than or equal to the chosen number'
  )
    return [
      {
        op: 'chooseOne',
        options: Array.from({ length: 11 }, (_, n) => ({
          effects: [{ op: 'destroyEach', selector: allOf(ofType('Creature'), powerAtLeast(n)) }],
          description: String(n),
        })),
      },
    ];
  if (s === 'choose target creature attacking you; put a stun counter on that creature')
    return [
      {
        op: 'putCounters',
        target: alloc('creature', { kind: 'attackingYou' }),
        counter: 'stun',
        count: 1,
      },
    ];
  // "Put a number of +1/+1 counters equal to ~'s power on up to one other target creature" (Szarel).
  if (
    s === "put a number of +1/+1 counters equal to ~'s power on up to one other target creature" &&
    opts.allocCount !== undefined
  )
    return [
      {
        op: 'putCountersEachChosen',
        targetSlot: opts.allocCount('creature', { min: 0, max: 1 }, undefined, OTHER),
        counter: '+1/+1',
        count: { kind: 'powerOfSource' },
      },
    ];
  if (s === 'put a stun counter on it' && opts.selfSubject === true && opts.departedSelf !== true)
    return [{ op: 'putCountersEach', selector: SELF, counter: 'stun', count: 1 }];
  // "If a creature is destroyed this way, you gain life equal to its toughness" (Noxious Gearhulk).
  const destroyed = s.match(
    /^(destroy (?:another )?target creature); if a creature is destroyed this way, you gain life equal to its toughness$/,
  );
  if (destroyed !== null) {
    const target = alloc('creature', s.includes('another') ? OTHER : undefined);
    return [
      { op: 'destroy', target },
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'compareValues',
          left: { kind: 'destroyedThisWay' },
          cmp: '>=',
          right: constant(1),
        },
        then: [{ op: 'gainLife', amount: { kind: 'toughnessOfTarget', target } }],
        else: [],
      },
    ];
  }
  // "~ deals damage equal to that card's mana value to each creature your opponents control"
  // (Volcanic Vision): the card the sentence before returned.
  const vision = s.match(
    /^(return target [^;]+ card from your graveyard to your hand); ~ deals damage equal to that card's mana value to (each .+)$/,
  );
  if (vision !== null) {
    const [damage, ...more] = sentence(`~ deals 1 damage to ${vision[2] as string}`) ?? [];
    if (damage?.op !== 'damageEach' || more.length > 0) return null;
    const [returned, ...others] = sentence(vision[1] as string) ?? [];
    if (returned?.op !== 'graveyardToHand' || others.length > 0) return null;
    const target = returned.target;
    return [returned, { ...damage, amount: { kind: 'manaValueOfTarget', target } }];
  }
  if (
    s ===
    'exile all attacking creatures target player controls; that player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle'
  ) {
    const target = alloc('player');
    return [
      {
        op: 'exileEach',
        selector: allOf(ofType('Creature'), { kind: 'combatRole', role: 'attacking' }),
        controlledBy: target,
      },
      {
        op: 'playersSearchLibrary',
        players: target,
        filter: allOf({ kind: 'supertype', value: 'Basic' }, ofType('Land')),
        destination: { zone: 'battlefield', tapped: true },
        optional: true,
        count: { kind: 'exiledThisWay' },
      },
    ];
  }
  return null;
}

const MILL_TAKE =
  /^(?:you )?mill (that many|[a-z]+) cards(?:\. if you do, |\. |, then )(you may )?put (all|any number of|an?) (.+?) from among (?:them|the cards milled this way) (into your hand|onto the battlefield)(?:\. if (.+))?$/;

/**
 * "You mill that many cards. You may put a Saga card and/or a land card from among them onto the
 * battlefield" (Eivor), "Mill a card. If a land card is milled this way, …" (Old Rutstein). A whole
 * body; `follow` reads a sentence that takes no targets.
 */
export function parseMillBlock(
  body: string,
  card: OracleCard,
  thatMany: Value | undefined,
  follow: (text: string) => Effect[] | null,
): Effect[] | null {
  const branches = body.match(
    /^mill (a|[a-z]+) cards?\. (if (?:at least one|an?) .+? card is milled this way, .+)$/,
  );
  if (branches !== null) {
    const count = parseAmount(branches[1] as string);
    const parsed = (branches[2] as string).split(/\. (?=if )/).map((text) => {
      const m = text.match(/^if (?:at least one|an?) (.+? card) is milled this way, (.+)$/);
      const filter =
        m === null
          ? null
          : m[1] === 'noncreature, nonland card'
            ? allOf(not(ofType('Creature')), not(ofType('Land')))
            : parseSearchFilter(`a ${m[1] as string}`, card);
      const effects = m === null ? null : follow(m[2] as string);
      return filter === null || effects === null ? null : { filter, effects };
    });
    return count === null || parsed.some((branch) => branch === null)
      ? null
      : [
          {
            op: 'millThen',
            count: constant(count),
            branches: parsed as { filter: Selector; effects: Effect[] }[],
          },
        ];
  }
  const m = body.match(MILL_TAKE);
  if (m === null) return null;
  const count: number | Value | null =
    m[1] === 'that many' ? (thatMany ?? null) : parseAmount(m[1] as string);
  const amount = m[3] as string;
  const noun = m[4] as string;
  const optional = m[2] !== undefined;
  // "Put a creature card from among them" is not a choice to make none; "all" is not one either.
  if (count === null || (amount === 'all' && optional)) return null;
  const oneEach = noun.includes(' card and/or a')
    ? parseOneEach(`${amount} ${noun}`, card)
    : undefined;
  const single =
    oneEach === undefined
      ? parseSearchFilter(
          noun
            .replace(/^/, 'a ')
            .replace(/ cards$/, ' card')
            .replace(/ and (?=[a-z]+ card$)/, ' and/or '),
          card,
        )
      : null;
  const filter = oneEach === undefined ? single : oneEach === null ? null : anyOf(...oneEach);
  if (filter === null) return null;
  const take: Extract<Effect, { op: 'millThenReturnMilledCard' }> = {
    op: 'millThenReturnMilledCard',
    count,
    filter,
    ...(m[5] === 'onto the battlefield' ? { to: 'battlefield' as const } : {}),
    ...(optional ? { optional: true as const } : {}),
    ...(oneEach === undefined || oneEach === null ? {} : { oneEach }),
    ...(amount === 'all'
      ? { pick: 'all' as const }
      : amount === 'any number of'
        ? { pick: 'any' as const }
        : {}),
  };
  const tail = m[6];
  if (tail === undefined) return [take];
  if (m[5] !== 'into your hand') return null;
  const none = tail.match(/^you (?:put no cards|didn't put a card) into your hand this way, (.+)$/);
  if (none !== null) {
    const otherwise = follow(none[1] as string);
    return otherwise === null ? null : [{ ...take, otherwise }];
  }
  // "If you control a Squirrel or returned a Squirrel card to your hand this way" (Cache Grab).
  const put = tail.match(
    /^(?:(you control an? [a-z]+) or returned|you put) an? (.+? card) (?:in)?to your hand this way, (.+)$/,
  );
  if (put === null) return null;
  const kind = parseSearchFilter(`a ${put[2] as string}`, card);
  const then = follow(put[3] as string);
  if (kind === null || then === null) return null;
  if (put[1] === undefined) return [{ ...take, ifPut: { filter: kind, then } }];
  const controlled = parseSubject((put[1] as string).replace(/^you control an? /, ''), card);
  if (controlled === null) return null;
  const control: Effect = {
    op: 'conditionalEffect',
    condition: { kind: 'countPermanents', selector: controlled, scope: 'you', cmp: '>=', n: 1 },
    then,
    else: [],
  };
  // Nothing taken is not a Squirrel card returned, so only the board can still answer yes.
  return [{ ...take, otherwise: [control], ifPut: { filter: kind, then, else: [control] } }];
}
