/**
 * Bodies that copy a card just exiled or discarded ("If you do, create a token that's a copy of that
 * card, except it's a 4/4 black Zombie", God-Pharaoh's Gift), and other instructions whose second
 * half counts or follows the first ("Remove all charge counters from this artifact. Add one mana of
 * any color for each charge counter removed this way", Coalition Relic).
 */

import type { Color, OracleCard } from '@mtg/shared';
import type { Effect, TokenCopyFields } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, OPPONENTS, OTHER, YOURS, ofType, not, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseTokenCopyExceptions, parseTokenFace } from './effect';
import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseCardFilterPhrase, parseSubject, type SlotAllocator } from './subject';

const X: Value = { kind: 'xValue' };
const CREATURE = ofType('Creature');

const FORMS: readonly RegExp[] = [
  /\b(exile an? [^."\n]+ card from your (?:graveyard|hand))\. (If you do, create a (?:tapped )?token that's a copy of (?:that card|the exiled card)(?:, except [^."\n]+)?)(?:\. (It gains [a-z ]+ until end of turn))?(?=\.|$)/i,
  /\b(exile (?:up to one )?target [^."\n]+ card from (?:a|your) graveyard)\. ((?:If you exiled a card this way, )?create a (?:tapped )?token that's a copy of that card(?:, except [^."\n]+)?)(?=\.|$)/i,
  /\b(remove all [a-z]+ counters from (?:~|this [a-z]+))\. ((?:Add one mana of any color|Draw a card) for each [a-z]+ counter removed this way)(?=\.|$)/i,
  /\b(cop(?:y|ies) that spell for each other [^."\n]+? (?:that )?(?:the|that) spell could target)\. (Each copy targets a different one of those [a-z]+)(?=\.|$)/i,
  /\b(copy that spell)\. (The copy targets (?:~|that token))(?=\.|$)/i,
  /\b(return target creature card from your graveyard to the battlefield)\. (You gain life equal to its mana value)(?=\.|$)/i,
  /\b(Starting with the next opponent in turn order, each player chooses a creature you don't control)\. (Destroy the chosen creatures)(?=\.|$)/i,
  /\b(Exile all creatures)\. (Each player creates a [^."\n]+ token and puts a number of \+1\/\+1 counters on it equal to the total power of creatures they controlled that were exiled this way)(?=\.|$)/i,
];

export function mergeEchoForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseEchoSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseCardCopies(s, alloc, card, opts) ??
    parseAimedCopies(s, card, opts) ??
    parseMana(s, card, opts) ??
    parseAboutTrigger(s, alloc, card, opts, sentence) ??
    parseReturns(s, sentence, opts) ??
    parseGroups(s, card)
  );
}

/** "Create a [tapped] token that's a copy of that card[, except …]" → how the copy differs. */
function parseCardCopy(text: string, card: OracleCard): TokenCopyFields | null {
  const m = text.match(
    /^create a (tapped )?token that's a copy of (?:that card|the exiled card)(?:, except (.+))?$/,
  );
  if (m === null) return null;
  const except = m[2] === undefined ? {} : parseTokenCopyExceptions(m[2], card);
  return except === null
    ? null
    : { ...(m[1] === undefined ? {} : { tapped: true as const }), ...except };
}

function parseCardCopies(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  const mine = s.match(
    /^(?:then )?(you may )?exile an? (.+ card) from your (graveyard|hand); if you do, (create [^;]+?)(?:; (it gains .+))?$/,
  );
  if (mine !== null) {
    const selector = parseCardFilterPhrase(mine[2] as string, card);
    const copy = parseCardCopy(mine[4] as string, card);
    // The follow-up's "it" is the token, as after any other creation.
    const more = mine[5] === undefined ? [] : gainsUntilEndOfTurn(mine[5]);
    if (selector === null || copy === null || more === null) return null;
    return [
      {
        op: 'copyCardToken',
        from: mine[3] as 'graveyard' | 'hand',
        selector,
        ...(mine[1] === undefined ? {} : { optional: true as const }),
        copy,
        ...(more.length === 0 ? {} : { then: more }),
      },
    ];
  }
  const target = s.match(
    /^exile (up to one )?target (.+ card) from (a|your) graveyard; (?:if you exiled a card this way, )?(create .+)$/,
  );
  if (target !== null) {
    const filter = parseCardFilterPhrase(target[2] as string, card);
    const copy = parseCardCopy(target[4] as string, card);
    if (filter === null || copy === null) return null;
    const anywhere = target[3] === 'a';
    if (target[1] === undefined)
      return [
        {
          op: 'copyCardToken',
          from: 'target',
          target: alloc('cardInGraveyard', filter, undefined, anywhere ? 'any' : undefined),
          copy,
        },
      ];
    return opts.allocCount === undefined
      ? null
      : [
          {
            op: 'copyCardToken',
            from: 'target',
            targetSlot: opts.allocCount('cardInGraveyard', { min: 0, max: 1 }, undefined, filter, {
              graveyardOwnerScope: anywhere ? 'any' : 'controller',
            }),
            copy,
          },
        ];
  }
  if (opts.discardTrigger === true) {
    const copy = parseCardCopy(s, card);
    if (copy !== null) return [{ op: 'copyCardToken', from: 'discarded', copy }];
  }
  return null;
}

/** "It gains haste until end of turn", about the token just made. */
function gainsUntilEndOfTurn(text: string): Effect[] | null {
  const keyword = text.match(/^it gains (haste|flying|trample|lifelink) until end of turn$/);
  return keyword === null
    ? null
    : [{ op: 'grantCreatedTokensKeywordUntilEot', keyword: keyword[1] as 'haste' }];
}

const MANA_LETTERS: Readonly<Record<string, Color | 'C'>> = {
  w: 'W',
  u: 'U',
  b: 'B',
  r: 'R',
  g: 'G',
  c: 'C',
};

function parseMana(s: string, card: OracleCard, opts: EventFormOptions): Effect[] | null {
  // "That player adds {C} for each artifact they control" (Blinkmoth Urn).
  const theirs = s.match(/^that player adds \{([wubrgc])\} for each (.+) they control$/);
  if (theirs !== null) {
    const selector = parseSubject(theirs[2] as string, card);
    return selector === null || opts.eventPlayer !== true
      ? null
      : [
          {
            op: 'addMana',
            amount: { kind: 'countPermanentsControlledByTarget', target: 'eventPlayer', selector },
            colors: [MANA_LETTERS[theirs[1] as string] as Color],
            player: 'eventPlayer',
          },
        ];
  }
  // "Add an amount of {C} equal to the number of …" (Mana Echoes).
  const amount = s.match(/^add an amount of \{([wubrgc])\} equal to (.+)$/);
  if (amount !== null) {
    const counted =
      amount[2] === 'the number of creatures you control that share a creature type with it'
        ? opts.triggerObject === true
          ? ({ kind: 'creaturesSharingTypeWithTriggerObject' } as const)
          : null
        : parseDynamicCountValue(amount[2] as string, card);
    return counted === null
      ? null
      : [
          {
            op: 'addMana',
            amount: counted,
            colors: [MANA_LETTERS[amount[1] as string] as Color],
          },
        ];
  }
  // "Add X mana of any one color, where X is the number of Shrines you control".
  const oneColor = s.match(/^add x mana of any one color, where x is (.+)$/);
  if (oneColor !== null) {
    const counted = parseDynamicCountValue(oneColor[1] as string, card);
    return counted === null
      ? null
      : [{ op: 'addMana', amount: counted, colors: 'any', oneColor: true }];
  }
  // "Remove all charge counters from ~. Add one mana of any color for each … removed this way".
  const spent = s.match(
    /^remove all ([a-z]+) counters from (?:~|this [a-z]+); (add one mana of any color|draw a card) for each ([a-z]+) counter removed this way$/,
  );
  if (spent !== null && spent[1] === spent[3]) {
    const counter = spent[1] as string;
    return [
      {
        op: 'lockXThen',
        x: { kind: 'countersOnSelf', counter },
        then: [
          { op: 'removeCounters', target: 'source', counter, count: X },
          (spent[2] as string).startsWith('add')
            ? { op: 'addMana', amount: X, colors: 'any' }
            : { op: 'draw', count: X },
        ],
      },
    ];
  }
  return null;
}

/** Instructions about the object, spell or player of a trigger's event. */
/** Copies of the spell that was cast, each aimed at a named creature (CR 707.10d-e). */
function parseAimedCopies(s: string, card: OracleCard, opts: EventFormOptions): Effect[] | null {
  if (opts.castSpellTrigger !== true) return null;
  const each = s.match(
    /^(that player copies|copy) that spell for each other (.+?) (?:the|that) spell could target; each copy targets a different one of those ([a-z]+)$/,
  );
  if (each !== null) {
    const caster = each[1] === 'that player copies';
    // "That" joins the noun to "the spell could target". "They" is the player who copies it, whom
    // the selector reads as "you".
    const noun = (each[2] as string)
      .replace(/ that$/, '')
      .replace(/ they control$/, caster ? ' you control' : ' they control');
    const forEachOther = parseSubject(noun, card);
    if (forEachOther === null || !noun.startsWith((each[3] as string).replace(/s$/, '')))
      return null;
    return [{ op: 'copyCastSpell', ...(caster ? { by: 'caster' as const } : {}), forEachOther }];
  }
  const one = s.match(/^(?:then )?(you may )?copy that spell; the copy targets (~|that token)$/);
  if (one === null) return null;
  return [
    {
      op: 'copyCastSpell',
      ...(one[1] === undefined ? {} : { optional: true as const }),
      copyTargets: one[2] === '~' ? 'source' : 'createdToken',
    },
  ];
}

function parseAboutTrigger(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const blocked = s.match(
    /^it gets \+(\d+)\/\+(\d+) until end of turn for each creature blocking it$/,
  );
  if (blocked !== null && (opts.triggerObject === true || opts.selfSubject === true)) {
    const each = (n: string): Value => ({
      kind: 'times',
      of: { kind: 'blockersOfTriggerObject' },
      n: Number(n),
    });
    return [
      {
        op: 'pumpUntilEot',
        target: 'triggerObject',
        power: each(blocked[1] as string),
        toughness: each(blocked[2] as string),
      },
    ];
  }
  const allColors = s.match(/^if that spell was all colors, (.+)$/);
  if (allColors !== null) {
    const then = sentence(allColors[1] as string);
    const condition: Condition = {
      kind: 'compareValues',
      left: { kind: 'spellColorCount' },
      cmp: '>=',
      right: constant(5),
    };
    return then === null || opts.castSpellTrigger !== true
      ? null
      : [{ op: 'conditionalEffect', condition, then, else: [] }];
  }
  // "Put its counters on up to one target creature you control" (Host of the Hereafter).
  const inherits = s.match(/^put its counters on (up to one )?target creature you control$/);
  if (inherits !== null && opts.departedTriggerObject === true) {
    if (inherits[1] === undefined)
      return [
        {
          op: 'transferCountersFromTriggerObject',
          target: alloc('creature', undefined, 'you'),
        },
      ];
    return opts.allocCount === undefined
      ? null
      : [
          {
            op: 'transferCountersFromTriggerObjectToChosenCreatures',
            targetSlot: opts.allocCount('creature', { min: 0, max: 1 }, 'you'),
          },
        ];
  }
  // "Distribute a number of +1/+1 counters equal to the number of +1/+1 counters on ~" (Vastwood
  // Hydra): how many it last had, for a trigger from its own death.
  const spreads = s.match(
    /^distribute a number of (\+1\/\+1) counters equal to the number of \+1\/\+1 counters on (?:~|this creature) among any number of (other )?creatures you control$/,
  );
  if (spreads !== null) {
    const counter = spreads[1] as string;
    return [
      {
        op: 'distributeCounters',
        counter,
        total: { kind: 'countersOnSelf', counter },
        selector: spreads[2] === undefined ? CREATURE : allOf(CREATURE, OTHER),
      },
    ];
  }
  return null;
}

function parseReturns(s: string, sentence: Sentence, opts: EventFormOptions): Effect[] | null {
  // Phytotitan: its owner's next upkeep, whoever controlled it.
  if (
    s ===
      "return it to the battlefield tapped under its owner's control at the beginning of their next upkeep" &&
    opts.departedToGraveyard === true
  )
    return [
      {
        op: 'returnDepartedSourceToBattlefield',
        delay: 'ownersNextUpkeep',
        under: 'owner',
        tapped: true,
      },
    ];
  // "Return target creature card … to the battlefield. You gain life equal to its mana value"
  // (Sister Hospitaller), "… and attach this Equipment to it" (Pre-War Formalwear).
  const reward = s.match(
    /^(return target .+ from your graveyard to the battlefield)(; you gain life equal to its mana value| and attach (?:~|this equipment) to it)$/,
  );
  if (reward === null) return null;
  const [put, ...rest] = sentence(reward[1] as string) ?? [];
  if (put?.op !== 'graveyardToBattlefield' || rest.length > 0) return null;
  if ((reward[2] as string).startsWith(' and'))
    return [put, { op: 'attachSelfTo', target: put.target }];
  return [
    {
      op: 'lockXThen',
      x: { kind: 'manaValueOfTarget', target: put.target },
      then: [put, { op: 'gainLife', amount: X }],
    },
  ];
}

function parseGroups(s: string, card: OracleCard): Effect[] | null {
  // "Destroy all artifacts and enchantments your opponents control" (Ori, Plate Stacker).
  const both = s.match(
    /^(destroy|exile) all ([a-z]+) and ([a-z]+) (your opponents control|you control|you don't control)$/,
  );
  if (both !== null) {
    const kinds = [both[2], both[3]].map((kind) => parseSubject(kind as string, card));
    if (kinds.some((kind) => kind === null)) return null;
    const whose =
      both[4] === 'you control' ? YOURS : both[4] === "you don't control" ? not(YOURS) : OPPONENTS;
    const selector = allOf(anyOf(...(kinds as Selector[])), whose);
    return [
      both[1] === 'destroy' ? { op: 'destroyEach', selector } : { op: 'exileEach', selector },
    ];
  }
  // "Put a land card from your hand or graveyard onto the battlefield tapped" (Dread Tiller).
  const put = s.match(
    /^(?:you may )?put an? (.+ card) from your hand or graveyard onto the battlefield( tapped)?$/,
  );
  if (put !== null) {
    const filter = parseCardFilterPhrase(put[1] as string, card);
    return filter === null
      ? null
      : [
          {
            op: 'handToBattlefield',
            filter,
            count: 'one',
            orGraveyard: true,
            ...(put[2] === undefined ? {} : { tapped: true as const }),
          },
        ];
  }
  if (
    s ===
    "starting with the next opponent in turn order, each player chooses a creature you don't control; destroy the chosen creatures"
  )
    return [{ op: 'eachPlayerChoosesThenDestroy', selector: allOf(CREATURE, not(YOURS)) }];
  if (
    s ===
    'each player exiles all artifact cards from their graveyard, then sacrifices all artifacts they control, then puts all cards they exiled this way onto the battlefield'
  )
    return [{ op: 'livingDeath', type: 'Artifact' }];
  const simplified = s.match(
    /^exile all creatures; each player creates an? (.+ token) and puts a number of \+1\/\+1 counters on it equal to the total power of creatures they controlled that were exiled this way$/,
  );
  if (simplified !== null) {
    const face = parseTokenFace(simplified[1] as string, card);
    return face === null ? null : [{ op: 'exileCreaturesForTokens', spec: face }];
  }
  return null;
}
