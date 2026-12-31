/**
 * Trigger heads about damage a player is dealt, permanents tapped for mana and permanents put into
 * a graveyard named by its owner. Tried only once every other head failed (see trigger-event.ts).
 */

import type { Color, OracleCard } from '@mtg/shared';
import type { Condition } from '../condition';
import { SELF_SUBJECT, type TriggerHead, type TriggerSubject } from '../ability';
import { allOf, anyOf, ofSupertype, ofType, SELF, type Selector } from '../selector';
import { parseTriggerSubject } from './subject';
import { enchantedPlayerHeads } from './trigger-bodies';
import { parseAmount } from './words';

export interface EventHead {
  heads: TriggerHead[];
  body: string;
  /** A condition on the triggering event, checked when the event happens. */
  eventCondition?: Condition | undefined;
}

/** The whole head grammar, for a line whose head is made of other heads. */
type ParseHead = (
  line: string,
) => (EventHead & { implicitCondition?: Condition | undefined }) | null;

const SELF_PHRASE = /^(?:~|this (?:creature|land|artifact|permanent))$/;

const PERMANENT_TYPES: Record<string, string> = {
  artifact: 'Artifact',
  creature: 'Creature',
  enchantment: 'Enchantment',
  land: 'Land',
  planeswalker: 'Planeswalker',
};

const SOURCE_COLORS: Record<string, Color> = {
  white: 'W',
  blue: 'U',
  black: 'B',
  red: 'R',
  green: 'G',
};

const permanent = (selector: Selector): TriggerSubject => ({ kind: 'permanent', selector });

export function parseEventHead(
  line: string,
  card: OracleCard,
  parseHead: ParseHead,
): EventHead | null {
  return (
    parsePlayerEvent(line) ??
    parseEnchantedPlayers(line, parseHead) ??
    parseSelfFromAnywhere(line) ??
    parsePlayed(line, parseHead) ??
    parseCompound(line, parseHead) ??
    parseLeavesAlive(line, parseHead) ??
    parseCardsIntoGraveyard(line, parseHead) ??
    parseCardMilled(line, parseHead) ??
    parseCreatureEvent(line, card) ??
    parseDamageHead(line, card) ??
    parseTappedForMana(line, card) ??
    parseGraveyardOf(line, card) ??
    parseActivates(line)
  );
}

/**
 * "Whenever an opponent activates an ability of a creature or land that isn't a mana ability"
 * (Runic Armasaur) / "… of an artifact, creature, or land on the battlefield, if it isn't a mana
 * ability" (Harsh Mentor). A creature or land is a permanent, so abilities activated from a hand
 * or graveyard don't count.
 */
function parseActivates(line: string): EventHead | null {
  // "Whenever you activate an ability, if it isn't a mana ability" (Rings of Brighthearth) and
  // "whenever an ability of equipped creature is activated, …" (Illusionist's Bracers), by anyone.
  const plain = line.match(
    /^whenever (?:(you activate an ability)|an ability of equipped creature is activated), if it isn't a mana ability, (.*)$/,
  );
  if (plain !== null)
    return {
      heads: [
        plain[1] !== undefined
          ? { when: 'activatesAbility', player: 'you' }
          : {
              when: 'activatesAbility',
              player: 'each',
              sourceFilter: { kind: 'attachedToSource' },
            },
      ],
      body: plain[2] as string,
    };
  const m = line.match(
    /^whenever (you|an opponent) activates? an ability of an? ([a-z, ]+?)(?: that isn't a mana ability| on the battlefield, if it isn't a mana ability), (.*)$/,
  );
  if (m === null) return null;
  // "… of a permanent" (Wizened Mentor): any of them.
  const any = m[2] === 'permanent';
  const types = any
    ? []
    : (m[2] as string).split(/, or |, | or /).map((type) => PERMANENT_TYPES[type]);
  if (types.some((type) => type === undefined)) return null;
  const filters = types.map((type) => ofType(type as string));
  return {
    heads: [
      {
        when: 'activatesAbility',
        player: m[1] === 'you' ? 'you' : 'opponent',
        sourceFilter: any
          ? allOf()
          : filters.length === 1
            ? (filters[0] as Selector)
            : anyOf(...filters),
      },
    ],
    body: m[3] as string,
  };
}

/**
 * "Whenever a creature dies or a creature card is put into a graveyard from a library" (Dreadhound).
 * A token is not a card, but one can't come from a library either.
 */
function parseCardMilled(line: string, parseHead: ParseHead): EventHead | null {
  const m = line.match(
    /^whenever a creature dies or a creature card is put into a graveyard from a library, (.*)$/,
  );
  if (m === null) return null;
  const dies = parseHead(`whenever a creature dies, ${m[1] as string}`);
  if (dies === null || !isPlain(dies)) return null;
  return {
    heads: [
      ...dies.heads,
      {
        when: 'putIntoGraveyardFromAnywhere',
        subject: permanent(ofType('Creature')),
        cardFrom: 'library',
      },
    ],
    body: dies.body,
  };
}

/** Events about one creature that share a shape: "whenever <creature> <event>, …". */
const CREATURE_EVENTS: ReadonlyArray<[RegExp, (subject: TriggerSubject) => TriggerHead]> = [
  // "Whenever equipped creature becomes blocked by a creature" (Infiltration Lens).
  [
    /^whenever (.+?) becomes blocked by a creature, (.*)$/,
    (subject) => ({ when: 'blockedByCreature', subject }),
  ],
  // "Whenever a creature you control connives" (Iron Monger, Sadistic Tycoon).
  [/^whenever (.+?) connives, (.*)$/, (subject) => ({ when: 'connives', subject })],
  // "Whenever a creature you control explores" (Merfolk Cave-Diver).
  [/^whenever (.+?) explores, (.*)$/, (subject) => ({ when: 'explores', subject })],
  // "Whenever ~ deals combat damage to a creature" (Mirri the Cursed).
  [
    /^whenever (.+?) deals combat damage to a creature, (.*)$/,
    (subject) => ({ when: 'dealsCombatDamageToCreature', subject }),
  ],
  // "Whenever ~ is dealt noncombat damage" (Smaug the Impenetrable).
  [
    /^whenever (.+?) is dealt noncombat damage, (.*)$/,
    (subject) => ({ when: 'dealtDamage', subject, noncombat: true }),
  ],
  // "Whenever a creature dealt damage by this creature this turn dies" (Predator Ooze).
  [
    /^whenever (a creature) dealt damage by (?:~|this creature) this turn dies, (.*)$/,
    (subject) => ({ when: 'dies', subject, damagedBySourceThisTurn: true }),
  ],
];

function parseCreatureEvent(line: string, card: OracleCard): EventHead | null {
  for (const [re, head] of CREATURE_EVENTS) {
    const m = line.match(re);
    if (m === null) continue;
    const phrase = m[1] as string;
    // "That creature" is the one dealt the damage (Toxin Sliver); beside it, "it" could be either.
    const damaged =
      / deals combat damage to a creature,/.test(line) && /\bthat creature\b/.test(m[2] as string);
    if (damaged && /\b(?:it|its)\b(?! can't be regenerated)/.test(m[2] as string)) return null;
    if (/ becomes blocked by a creature,/.test(line) && /\bthat creature\b/.test(m[2] as string))
      return null;
    const selector = SELF_PHRASE.test(phrase) ? null : parseTriggerSubject(phrase, card);
    if (selector === null && !SELF_PHRASE.test(phrase)) return null;
    const read = head(selector === null ? SELF_SUBJECT : permanent(selector));
    return {
      heads: [
        damaged && read.when === 'dealsCombatDamageToCreature'
          ? { ...read, objectIsDamaged: true }
          : read,
      ],
      body: m[2] as string,
    };
  }
  return null;
}

function parseDamageHead(line: string, card: OracleCard): EventHead | null {
  // "Whenever a permanent deals damage to you" (Dissipation Field).
  const byPermanent = line.match(/^whenever a permanent deals damage to you, (.*)$/);
  if (byPermanent !== null)
    return {
      heads: [{ when: 'dealsDamageToPlayer', subject: permanent(allOf()), toYou: true }],
      body: byPermanent[1] as string,
    };
  // "Whenever another source you control deals exactly 1 damage to a permanent or player" (Ghyrson
  // Starn, Kelermorph).
  const exact = line.match(
    /^whenever (a|another) source you control deals exactly (\w+) damage to a permanent or player, (.*)$/,
  );
  if (exact !== null) {
    const exactly = parseAmount(exact[2] as string);
    if (exactly === null || exactly < 1) return null;
    return {
      heads: [
        {
          when: 'sourceDealsDamage',
          player: 'you',
          eachHit: true,
          exactly,
          ...(exact[1] === 'another' ? { other: true as const } : {}),
        },
      ],
      body: exact[3] as string,
    };
  }
  // "Whenever a red source you control deals damage to one or more permanents and/or players" (The
  // Red Terror).
  const colored = line.match(
    /^whenever a (?:(white|blue|black|red|green) )?source you control deals damage to one or more permanents and\/or players, (.*)$/,
  );
  if (colored !== null) {
    const color = SOURCE_COLORS[colored[1] ?? ''];
    return {
      heads: [
        { when: 'sourceDealsDamage', player: 'you', ...(color === undefined ? {} : { color }) },
      ],
      body: colored[2] as string,
    };
  }
  // "Whenever this creature deals combat damage to an opponent" (Hydra Omnivore).
  const toOpponent = line.match(/^whenever (.+?) deals combat damage to an opponent, (.*)$/);
  if (toOpponent !== null) {
    const phrase = toOpponent[1] as string;
    const selector = SELF_PHRASE.test(phrase) ? null : parseTriggerSubject(phrase, card);
    if (selector === null && !SELF_PHRASE.test(phrase)) return null;
    return {
      heads: [
        {
          when: 'dealsCombatDamageToPlayer',
          subject: selector === null ? SELF_SUBJECT : permanent(selector),
          toOpponent: true,
        },
      ],
      body: toOpponent[2] as string,
    };
  }
  // "Whenever a source you control deals 5 or more damage to a player" (Dragonborn Champion): the
  // damage one source deals that player in one event.
  const big = line.match(
    /^whenever a source you control deals (\w+) or more damage to (a player|an opponent), (.*)$/,
  );
  if (big === null) return null;
  const minAmount = parseAmount(big[1] as string);
  if (minAmount === null || minAmount < 1) return null;
  return {
    heads: [
      {
        when: 'playerDealtDamage',
        player: big[2] === 'a player' ? 'each' : 'opponent',
        sourceController: 'you',
        minAmount,
      },
    ],
    body: big[3] as string,
  };
}

/**
 * "Whenever you tap this creature for mana" (Zhur-Taa Druid), "whenever an opponent taps a land for
 * mana" (Vorinclex): a mana ability with {T} in its cost, and the event player tapped it. Only its
 * controller can activate a permanent's abilities (CR 602.2), so "you" is a permanent you control.
 */
function parseTappedForMana(line: string, card: OracleCard): EventHead | null {
  const m = line.match(/^whenever (you|an opponent|a player) taps? (.+?) for mana, (.*)$/);
  if (m === null) return null;
  const phrase = m[2] as string;
  let subject: TriggerSubject;
  if (SELF_PHRASE.test(phrase)) {
    if (m[1] !== 'you') return null;
    subject = SELF_SUBJECT;
  } else {
    if (/ you control$| controls?$/.test(phrase)) return null;
    const suffix = { you: ' you control', 'an opponent': ' an opponent controls', 'a player': '' }[
      m[1] as 'you'
    ];
    const selector = parseTriggerSubject(`${phrase}${suffix}`, card);
    if (selector === null) return null;
    subject = permanent(selector);
  }
  return { heads: [{ when: 'becomesTapped', subject, forMana: true }], body: m[3] as string };
}

/**
 * "Whenever an artifact is put into an opponent's graveyard from the battlefield" (Viridian Revel):
 * whose graveyard it is depends on the card's owner, whoever controlled the permanent.
 */
function parseGraveyardOf(line: string, card: OracleCard): EventHead | null {
  const m = line.match(
    /^whenever (an? .+?) is put into (an opponent's|your) graveyard from the battlefield, (.*)$/,
  );
  if (m === null) return null;
  const selector = parseTriggerSubject(m[1] as string, card);
  if (selector === null) return null;
  const mine: Selector = { kind: 'owner', who: 'you' };
  const whose: Selector = m[2] === 'your' ? mine : { kind: 'not', of: mine };
  return {
    heads: [
      {
        when: 'leavesBattlefield',
        subject: permanent(allOf(selector, whose)),
        leavesTo: ['graveyard'],
      },
    ],
    body: m[3] as string,
  };
}

const ONCE_EACH_TURN = /this ability triggers only once each turn\.?$/;

function parsePlayerEvent(line: string): EventHead | null {
  // "Whenever you expend 4" (CR 700.14).
  const expend = line.match(/^whenever you expend (\d+), (.*)$/);
  if (expend !== null)
    return {
      heads: [{ when: 'expends', player: 'you', threshold: Number(expend[1]) }],
      body: expend[2] as string,
    };
  // "Whenever an opponent searches their library" (Archivist of Oghma).
  const searched = line.match(
    /^whenever (?:(an opponent|a player) searches their|you search your) library, (.*)$/,
  );
  if (searched !== null)
    return {
      heads: [
        {
          when: 'searchesLibrary',
          player:
            searched[1] === undefined ? 'you' : searched[1] === 'a player' ? 'each' : 'opponent',
        },
      ],
      body: searched[2] as string,
    };
  // "Whenever a spell or ability you control counters a spell" (Baral, Chief of Compliance).
  const countered = line.match(/^whenever a spell or ability you control counters a spell, (.*)$/);
  if (countered !== null)
    return { heads: [{ when: 'countersSpell', player: 'you' }], body: countered[1] as string };
  const dice = line.match(/^whenever you roll one or more dice, (.*)$/);
  if (dice !== null)
    return { heads: [{ when: 'rollsDice', player: 'you' }], body: dice[1] as string };
  const natural = line.match(/^when(?:ever)? you roll a natural (\d+), (.*)$/);
  if (natural !== null)
    return {
      heads: [{ when: 'rollsDice', player: 'you', natural: Number(natural[1]) }],
      body: natural[2] as string,
    };
  // "Whenever you're dealt damage, … that many …" (Darien): the amount of each event.
  const dealt = line.match(/^whenever you(?:'re| are) dealt damage, (.*)$/);
  if (dealt !== null && /\bthat (?:many|much)\b/.test(dealt[1] as string))
    return { heads: [{ when: 'playerDealtDamage', player: 'you' }], body: dealt[1] as string };
  // "Whenever an opponent is dealt noncombat damage" (Chandra's Spitfire): any source's. The event
  // player of this head is the source's controller, so a body about "that player" is not read.
  const burned = line.match(
    /^whenever (you are|you're|an opponent is|a player is) dealt noncombat damage, (.*)$/,
  );
  if (burned !== null && !/\bthat player\b|\bthey\b/.test(burned[2] as string)) {
    const who = burned[1] as string;
    return {
      heads: [
        {
          when: 'playerDealtDamage',
          player: who.startsWith('you') ? 'you' : who.startsWith('an') ? 'opponent' : 'each',
          noncombat: true,
        },
      ],
      body: burned[2] as string,
    };
  }
  // "Whenever you discard one or more cards, … This ability triggers only once each turn." (Dying
  // to Serve): with that limit, one trigger per batch and one per card are the same.
  // "Whenever you gain or lose life during your turn" (Moonstone Harbinger): either event.
  const change = line.match(/^whenever you gain or lose life( during your turn)?, (.*)$/);
  if (change !== null)
    return {
      heads: [
        { when: 'gainsLife', player: 'you' },
        { when: 'losesLife', player: 'you' },
      ],
      body: change[2] as string,
      ...(change[1] === undefined ? {} : { eventCondition: { kind: 'yourTurn' } }),
    };
  const discard = line.match(/^whenever you discard one or more cards, (.*)$/);
  if (discard !== null)
    return {
      heads: [
        {
          when: 'discardsCard',
          player: 'you',
          ...(ONCE_EACH_TURN.test(discard[1] as string) ? {} : { aggregate: true as const }),
        },
      ],
      body: discard[1] as string,
    };
  return null;
}

/** "Whenever a creature enchanted player controls enters" (Trespasser's Curse), on a Curse. */
function parseEnchantedPlayers(line: string, parseHead: ParseHead): EventHead | null {
  const phrase = ' enchanted player controls ';
  const [first, rest, ...more] = line.split(phrase);
  if (first === undefined || rest === undefined || more.length > 0 || first.includes(','))
    return null;
  const parsed = parseHead(`${first} an opponent controls ${rest}`);
  if (parsed === null || !isPlain(parsed)) return null;
  const heads = enchantedPlayerHeads(parsed.heads);
  return heads === null ? null : { heads, body: parsed.body };
}

/** "When ~ is put into a graveyard from anywhere" (Worldspine Wurm): the card's own ability. */
function parseSelfFromAnywhere(line: string): EventHead | null {
  const m = line.match(
    /^when(?:ever)? (?:~|this card) is put into a graveyard from anywhere, (.*)$/,
  );
  return m === null
    ? null
    : {
        heads: [
          {
            when: 'putIntoGraveyardFromAnywhere',
            subject: { kind: 'self' },
            fromAnyOrigin: true,
          },
        ],
        body: m[1] as string,
      };
}

/**
 * "Whenever you play a legendary land or cast a legendary spell" (Shanid), "… play a land from
 * exile or cast a spell from exile" (Pia Nalaar), "… play a card from exile"; "when you play
 * another land" (City of Traitors).
 */
function parsePlayed(line: string, parseHead: ParseHead): EventHead | null {
  const another = line.match(/^when(?:ever)? you play another land, (.*)$/);
  if (another !== null)
    return {
      heads: [{ when: 'playsLand', player: 'you', filter: { kind: 'other' } }],
      body: another[1] as string,
    };
  const card = line.match(/^whenever you play a card from exile, (.*)$/);
  const m =
    card === null
      ? line.match(
          /^whenever you play a (legendary )?land( from exile)? or (cast an? (?:[a-z]+ )?spell(?: from exile)?), (.*)$/,
        )
      : ['', undefined, ' from exile', 'cast a spell from exile', card[1] as string];
  if (m === null || (m[1] === undefined && m[2] === undefined)) return null;
  const cast = parseHead(`whenever you ${m[3] as string}, ${m[4] as string}`);
  if (cast === null || !isPlain(cast)) return null;
  return {
    heads: [
      {
        when: 'playsLand',
        player: 'you',
        ...(m[1] === undefined ? {} : { filter: ofSupertype('Legendary') }),
        ...(m[2] === undefined ? {} : { playedFrom: 'exile' as const }),
      },
      ...cast.heads,
    ],
    body: m[4] as string,
  };
}

const isPlain = (head: NonNullable<ReturnType<ParseHead>>): boolean =>
  head.implicitCondition === undefined && head.eventCondition === undefined;

/** Two events that share one effect (CR 603.2): each is read on its own. */
function parseCompound(line: string, parseHead: ParseHead): EventHead | null {
  const both = (first: string, second: string, body: string): EventHead | null => {
    const heads = [first, second].map((head) => parseHead(`${head}, ${body}`));
    if (heads.some((head) => head === null || !isPlain(head) || head.body !== body)) return null;
    return { heads: heads.flatMap((head) => head!.heads), body };
  };
  // "When you cast this spell and whenever this creature attacks" (Cityscape Leveler).
  const two = line.match(/^(when(?:ever)? [^,]+?) and (when(?:ever)? [^,]+), (.*)$/);
  if (two !== null) return both(two[1] as string, two[2] as string, two[3] as string);
  // "Whenever this creature dies or another artifact you control is put into a graveyard from the
  // battlefield" (Scrap Trawler): never the same object, so never one event twice.
  const dies = line.match(
    /^whenever (~|this creature) dies or (another [^,]+? is put into a graveyard from the battlefield), (.*)$/,
  );
  if (dies !== null)
    return both(
      `whenever ${dies[1] as string} dies`,
      `whenever ${dies[2] as string}`,
      dies[3] as string,
    );
  // "Whenever this creature or a commander you control attacks alone" (Ironsoul Enforcer): one
  // event with two ways to match, so a source that is also a commander triggers once.
  const alone = line.match(/^whenever (?:~|this creature) or (an? [^,]+?) attacks alone, (.*)$/);
  if (alone !== null) {
    const other = parseHead(`whenever ${alone[1] as string} attacks alone, ${alone[2] as string}`);
    const [head] = other?.heads ?? [];
    if (other === null || !isPlain(other) || other.heads.length !== 1) return null;
    if (head?.when !== 'attacks' || head.subject.kind !== 'permanent') return null;
    const selector = anyOf(SELF, head.subject.selector);
    return { heads: [{ ...head, subject: { ...head.subject, selector } }], body: other.body };
  }
  // "Whenever Raph & Mikey attack": a card whose name is plural.
  const plural = line.match(/^whenever ~ attack, (.*)$/);
  return plural === null ? null : parseHead(`whenever ~ attacks, ${plural[1] as string}`);
}

/** "Whenever a creature you control leaves the battlefield without dying" (Three Tree Scribe). */
function parseLeavesAlive(line: string, parseHead: ParseHead): EventHead | null {
  const m = line.match(/^whenever (.+?) leaves the battlefield without dying, (.*)$/);
  if (m === null) return null;
  const leaves = parseHead(`whenever ${m[1] as string} leaves the battlefield, ${m[2] as string}`);
  if (leaves === null || !isPlain(leaves)) return null;
  const heads: TriggerHead[] = [];
  for (const head of leaves.heads) {
    if (head.when !== 'leavesBattlefield') return null;
    heads.push({ ...head, leavesTo: ['exile', 'hand', 'library', 'command'] });
  }
  return { heads, body: leaves.body };
}

/**
 * "Whenever one or more creature cards are put into your graveyard from anywhere during your turn,
 * … This ability triggers only once each turn." (Crawling Infestation): with that limit, one
 * trigger per batch and one per card are the same.
 */
function parseCardsIntoGraveyard(line: string, parseHead: ParseHead): EventHead | null {
  const m = line.match(
    /^whenever one or more ((?:[a-z]+ )?card)s are put into your graveyard from (anywhere|your library)( during your turn)?, (.*)$/,
  );
  if (m === null) return null;
  const body = m[4] as string;
  const single = parseHead(
    `whenever a ${m[1] as string} is put into your graveyard from anywhere, ${body}`,
  );
  if (single === null || !isPlain(single)) return null;
  const heads: TriggerHead[] = [];
  for (const head of single.heads) {
    if (head.when !== 'putIntoGraveyardFromAnywhere') return null;
    heads.push({
      ...head,
      ...(m[2] === 'your library' ? { cardFrom: 'library' as const } : {}),
      ...(ONCE_EACH_TURN.test(body) ? {} : { aggregate: true as const }),
    });
  }
  return {
    heads,
    body: single.body,
    ...(m[3] === undefined ? {} : { eventCondition: { kind: 'yourTurn' } }),
  };
}
