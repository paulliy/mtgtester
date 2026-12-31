/**
 * Condition phrases for the card grammar (ADR 0038): intervening-if clauses on triggers
 * (CR 603.4), activation restrictions ("Activate only if …"), and the "unless …" of a land that
 * enters tapped. Each parser returns a `Condition` or null, and null leaves the card unmodeled.
 */

import type { Color, OracleCard } from '@mtg/shared';
import {
  CARD_TYPE_SINGULARS,
  LAND_SUBTYPES,
  COLOR_WORDS,
  parseAmount,
  resolveSubtype,
  titleCase,
} from './words';
import { parseMassSubject, parseSubject, parseTriggerSubject } from './subject';
import type { Condition } from '../condition';
import { STARTING_LIFE, anyOfConditions, countPermanents } from '../condition';
import type { Selector } from '../selector';
import type { Value } from '../value';
import { constant } from '../value';
import {
  OTHER,
  allOf,
  anyOf,
  manaValueAtLeast,
  manaValueAtMost,
  named,
  not,
  ofSubtype,
  ofSupertype,
  ofColor,
  ofType,
  SELF,
} from '../selector';
import { noteSlotFailure } from './diagnostics';

/** The intervening-if clause (CR 603.4): "…, if you control a Dragon, draw a card". */
export const INTERVENING_IF_RE = /^if (.+?), (.+)$/;

/**
 * A condition clause as rules text writes it — "you control a creature with power 4 or
 * greater". Reuses `parseTriggerSubject`, so anything expressible as a trigger subject is
 * automatically countable here too.
 */
/**
 * "This turn" history clauses shared by intervening-ifs and activation restrictions: revolt
 * ("a permanent left the battlefield under your control this turn"), descend (CR 700.11), "a
 * card left your graveyard this turn", and "<a|N or more> <subject> entered the battlefield /
 * died under your control this turn", which count the turn's records rather than the board.
 */
function parseTurnHistoryClause(text: string, card: OracleCard): Condition | null {
  if (
    text === 'a permanent left the battlefield under your control this turn' ||
    text === 'a permanent you controlled left the battlefield this turn'
  )
    return { kind: 'turnHistoryHappened', event: 'permanentLeftBattlefield' };
  if (text === 'a creature card was put into your graveyard from anywhere this turn')
    return { kind: 'turnHistoryHappened', event: 'creatureCardToGraveyard' };
  if (text === 'an opponent was dealt combat damage by a legendary creature this turn')
    return { kind: 'opponentCombatDamagedByLegendaryThisTurn' };
  const hurt = text.match(/^a player was dealt (\w+) or more combat damage this turn$/);
  if (hurt !== null) {
    const minDamage = parseAmount(hurt[1] as string);
    return minDamage === null ? null : { kind: 'playerDealtCombatDamageThisTurn', minDamage };
  }
  // Dragon Cultist: the damage of one source, as it was controlled when it dealt it.
  const dealt = text.match(/^a source you controlled dealt (\w+) or more damage this turn$/);
  if (dealt !== null) {
    const minDamage = parseAmount(dealt[1] as string);
    return minDamage === null
      ? null
      : { kind: 'sourceYouControlledDealtDamageThisTurn', minDamage };
  }
  if (text === 'you descended this turn')
    return { kind: 'turnHistoryHappened', event: 'descended' };
  if (text === 'a card left your graveyard this turn')
    return { kind: 'turnHistoryHappened', event: 'cardLeftGraveyard' };
  if (text === 'an enchantment was put into your graveyard from the battlefield this turn')
    return { kind: 'turnHistoryHappened', event: 'enchantmentToGraveyard' };
  // "a creature not named ~ died this turn" (Ebondeath, Dracolich): under anyone's control.
  if (text === 'a creature not named ~ died this turn')
    return {
      kind: 'turnHistoryCount',
      event: 'died',
      anyPlayer: true,
      selector: not(named(card.name)),
      cmp: '>=',
      n: 1,
    };
  const m = text.match(
    /^(an?|\w+ or more) (.+) (entered the battlefield|died) under your control this turn$/,
  );
  if (m === null) return null;
  const quantity = m[1] as string;
  const noun = m[2] as string;
  // "another Human entered" excludes the source itself, which a record cannot tell apart.
  if (/^(?:another|other)\b/.test(noun)) return null;
  let n = 1;
  let selector: Selector | null;
  // "a Bird, Frog, Otter, or Rat entered the battlefield …" (Lilypad Village).
  const tribes = noun.split(/, or |, /);
  if ((quantity === 'a' || quantity === 'an') && tribes.length > 2) {
    const each = tribes.map((tribe) => parseTriggerSubject(tribe, card));
    selector = each.some((one) => one === null) ? null : anyOf(...(each as Selector[]));
  } else if (quantity === 'a' || quantity === 'an') {
    selector = parseTriggerSubject(noun, card);
  } else {
    const parsed = parseAmount(quantity.replace(/ or more$/, ''));
    if (parsed === null) return null;
    n = parsed;
    selector = parseSubject(noun, card);
  }
  if (selector === null) return null;
  const event = m[3] === 'died' ? 'died' : 'entered';
  return { kind: 'turnHistoryCount', event, selector, cmp: '>=', n };
}

function parseConditionClauseUntraced(clause: string, card: OracleCard): Condition | null {
  // Read before the generic "you control <subject>" count below, which now also reads "your
  // commander" as a subject: this one names the dedicated condition.
  if (clause === 'you control your commander') return { kind: 'controlsYourCommander' };
  if (clause === "you're the monarch") return { kind: 'youAreMonarch' };
  const history = parseTurnHistoryClause(clause, card);
  if (history !== null) return history;
  if (clause === 'it was kicked' || clause === 'this spell was kicked') {
    return { kind: 'wasKicked' };
  }
  // "When this creature enters, if you cast it, …" (Shard of the Nightbringer): read from the
  // permanent's cast record, so reanimating or flickering it does not count.
  if (clause === 'you cast it') return { kind: 'sourceWasCast' };
  // "if you cast it from your hand" (Wakening Sun's Avatar): the cast record's zone too.
  if (clause === 'you cast it from your hand' || clause === 'it was cast from your hand')
    return { kind: 'sourceWasCast', fromZone: 'hand' };
  // "if you attacked this turn" (Alesha, Searslicer Goblin): the same turn record the
  // activation restriction reads (Bloodsoaked Champion).
  if (clause === 'you attacked this turn') return { kind: 'youAttackedThisTurn' };
  if (clause === 'you cast this spell during your main phase')
    return { kind: 'castDuringYourMainPhase' };
  // "if equipped creature is a Vampire" (Blade of the Bloodchief).
  {
    const m = clause.match(/^(?:equipped|enchanted) creature is an? ([a-z]+)$/);
    const subtype = m === null ? null : resolveSubtype(m[1] as string, card);
    if (subtype !== null)
      return countPermanents(
        allOf({ kind: 'attachedToSource' }, ofSubtype(subtype)),
        'all',
        '>=',
        1,
      );
  }
  if (clause === 'this spell was cast from a graveyard') return { kind: 'castFromGraveyard' };
  if (clause === 'this spell was cast from anywhere other than your hand')
    return { kind: 'castFromElsewhereThanHand' };
  // "If you control more creatures of the chosen type than each other player" (Peer Pressure): no
  // opponent controls as many. With none of your own, every opponent does.
  {
    const m = clause.match(/^you control more (.+) than each other player$/);
    const selector = m === null ? null : parseSubject(m[1] as string, card);
    if (selector !== null)
      return {
        kind: 'compareValues',
        left: { kind: 'opponentsControllingMore', selector, orAsMany: true },
        cmp: '<=',
        right: constant(0),
      };
  }
  // "If you've cast both a creature spell and a noncreature spell this turn" (Fae Offering).
  if (clause === "you've cast both a creature spell and a noncreature spell this turn") {
    const cast = (filter: Selector): Condition =>
      atLeast({ kind: 'spellsCastThisTurn', filter }, 1);
    return { kind: 'allOf', of: [cast(ofType('Creature')), cast(not(ofType('Creature')))] };
  }
  // "if the sacrificed creature was legendary" (Nasty End), "if the sacrificed creature's
  // toughness was 4 or greater" (Witch's Oven): the permanent the cost took, as it last was.
  if (/^the sacrificed (?:creature|artifact|permanent) was legendary$/.test(clause))
    return atLeast({ kind: 'sacrificedLegendary' }, 1);
  {
    const m = clause.match(/^the sacrificed creature's (power|toughness) was (\d+) or greater$/);
    if (m !== null)
      return atLeast(
        { kind: m[1] === 'power' ? 'sacrificedPower' : 'sacrificedToughness' },
        Number(m[2]),
      );
  }
  // "if a graveyard has twenty or more cards in it" (Visions of Beyond): any one player's.
  {
    const m = clause.match(/^a graveyard has (\w+) or more cards in it$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null)
      return anyOfConditions(
        { kind: 'cardsInYourGraveyard', cmp: '>=', n },
        { kind: 'playerStat', who: 'anOpponent', stat: 'cardsInGraveyard', cmp: '>=', n },
      );
  }
  {
    const m = clause.match(/^there are (\w+) or more mana values among cards in your graveyard$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) return atLeast({ kind: 'manaValuesInYourGraveyard' }, n);
  }
  if (clause === 'it escaped' || clause === '~ escaped') {
    return { kind: 'escaped' };
  }
  if (
    clause === 'a creature or planeswalker an opponent controlled was dealt excess damage this turn'
  ) {
    return { kind: 'excessDamageDealtTo', scope: 'opponents' };
  }
  // "if you've cast a noncreature spell this turn" — the shared intervening-if of the Fantastic
  // Four cycle. A tally kept at cast time, not a board read, so it survives the spell resolving.
  {
    const cast = clause.match(/^you've cast (?:a|an) (noncreature )?spell this turn$/);
    if (cast !== null) {
      return {
        kind: 'castSpellThisTurn',
        category: cast[1] === undefined ? 'any' : 'noncreature',
        cmp: '>=',
        n: 1,
      };
    }
  }
  // "if there are thirteen or more creatures on the battlefield" (Blasphemous Edict) — every
  // player's permanents count.
  {
    const total = clause.match(/^there are (\w+) or more (.+) on the battlefield$/);
    if (total !== null) {
      const n = parseAmount(total[1] as string);
      const selector = parseSubject(total[2] as string, card);
      if (n === null || selector === null) return null;
      return countPermanents(selector, 'all', '>=', n);
    }
  }
  // "if you control four or more creatures" — a threshold rather than the bare "you control a
  // creature" below, which is the same condition with an implied n of 1. The subject is stripped
  // of its count before `parseTriggerSubject` sees it, so it reads the same singular grammar.
  {
    const counted = clause.match(/^you control (\w+) or more (.+)$/);
    if (counted !== null) {
      const n = parseAmount(counted[1] as string);
      // "four or more creatures named Biovisionary".
      const own = counted[2] === 'creatures named ~';
      const selector = own
        ? allOf(ofType('Creature'), named(card.name))
        : parseSubject(counted[2] as string, card);
      if (n === null || selector === null) return null;
      return countPermanents(selector, 'you', '>=', n);
    }
  }
  // "if it has no ice counters on it" / "if ~ has three or more charge counters on it" — the
  // ability's own source, not a selector match.
  {
    const counters = clause.match(
      /^(?:it|~|this (?:artifact|creature|enchantment|land|permanent)) has (no|\w+ or more|\w+ or fewer) ([a-z]+|\+1\/\+1|-1\/-1) counters? on it$/,
    );
    if (counters !== null) {
      const quantifier = counters[1] as string;
      const counter = counters[2] as string;
      if (quantifier === 'no') return { kind: 'sourceHasCounters', counter, cmp: '<=', n: 0 };
      const [word, , direction] = quantifier.split(' ');
      const n = parseAmount(word as string);
      if (n === null) return null;
      return { kind: 'sourceHasCounters', counter, cmp: direction === 'more' ? '>=' : '<=', n };
    }
  }
  // "if there are no charge counters on this Vehicle" (Reckoner Bankbuster).
  {
    const none = clause.match(
      /^there are no ([a-z]+|\+1\/\+1|-1\/-1) counters on (?:it|~|this (?:artifact|creature|enchantment|land|permanent|vehicle))$/,
    );
    if (none !== null)
      return { kind: 'sourceHasCounters', counter: none[1] as string, cmp: '<=', n: 0 };
  }
  // "as long as there are four or more quest counters on this enchantment" (Quest for Renewal).
  {
    const some = clause.match(
      /^there are (\w+) or more ([a-z]+) counters on (?:~|this (?:artifact|creature|enchantment|land|permanent|vehicle))$/,
    );
    const n = some === null ? null : parseAmount(some[1] as string);
    if (some !== null && n !== null)
      return { kind: 'sourceHasCounters', counter: some[2] as string, cmp: '>=', n };
  }
  // "if you have seven or more cards in your graveyard" (Search for Azcanta).
  {
    const graveyard = clause.match(/^you have (\w+) or more cards in your graveyard$/);
    if (graveyard !== null) {
      const n = parseAmount(graveyard[1] as string);
      if (n === null) return null;
      return { kind: 'cardsInYourGraveyard', cmp: '>=', n };
    }
  }
  // "if you have ten or more cards in hand" (Nerd Rage).
  {
    const hand = clause.match(/^you have (\w+) or more cards in hand$/);
    const n = hand === null ? null : parseAmount(hand[1] as string);
    if (n !== null) return { kind: 'playerStat', who: 'you', stat: 'cardsInHand', cmp: '>=', n };
  }
  // "if you control a commander" (Biowaste Blob): anyone's commander, as long as you control it.
  if (clause === 'you control a commander')
    return countPermanents({ kind: 'isCommander' }, 'you', '>=', 1);
  const m = clause.match(/^you control (.+)$/);
  if (m === null) return null;
  const selector = parseTriggerSubject(m[1] as string, card);
  if (selector === null) return null;
  return countPermanents(selector, 'you', '>=', 1);
}

/** The land types of the Urza's lands (CR 205.3i), in their printed casing. */
const URZAS_TYPES: Record<string, string> = {
  mine: 'Mine',
  'power-plant': 'Power-Plant',
  tower: 'Tower',
};

/**
 * The condition of an "Activate only if …" restriction (CR 602.5b), lowercased with no trailing
 * period. Returns null for any phrasing it does not know, so the ability stays unmodeled rather
 * than becoming activatable at times the card forbids.
 */
function parseActivationConditionUntraced(text: string, card: OracleCard): Condition | null {
  const sameName = text.match(/^you control (\w+) or more lands with the same name$/);
  if (sameName !== null) {
    const n = parseAmount(sameName[1] as string);
    return n === null ? null : { kind: 'controlsLandsWithSameName', n };
  }
  // "At least two more lands than you" (Isolated Watchtower).
  const opponentMore = text.match(/^an opponent controls (?:at least (\w+) )?more (.+) than you$/);
  if (opponentMore !== null) {
    const selector = parseSubject(opponentMore[2] as string, card);
    const by = opponentMore[1] === undefined ? 1 : parseAmount(opponentMore[1]);
    return selector === null || by === null
      ? null
      : { kind: 'opponentControlsMore', selector, ...(by === 1 ? {} : { by }) };
  }
  if (text === 'you created a token this turn') return { kind: 'createdTokenThisTurn' };
  // Bonecache Overseer.
  const leftOrFood = text.match(
    /^(\w+) or more cards left your graveyard this turn or if you've sacrificed a food this turn$/,
  );
  if (leftOrFood !== null) {
    const n = parseAmount(leftOrFood[1] as string);
    return n === null
      ? null
      : {
          kind: 'anyOf',
          of: [
            { kind: 'cardsLeftYourGraveyardThisTurn', n },
            { kind: 'turnHistoryHappened', event: 'foodSacrificed' },
          ],
        };
  }
  // "If you played a land this turn" (River of Tears).
  if (text === 'you played a land this turn' || text === "you've played a land this turn")
    return { kind: 'playerStat', who: 'you', stat: 'landsPlayedThisTurn', cmp: '>=', n: 1 };
  // "Activate only if you have no cards in hand" (Sea Gate Wreckage).
  if (text === 'you have no cards in hand')
    return {
      kind: 'compareValues',
      left: {
        kind: 'countCardsInZone',
        zone: 'hand',
        selector: { kind: 'allOf', of: [] },
        owner: 'you',
      },
      cmp: '<=',
      right: constant(0),
    };
  // "Activate only if an opponent controls four or more lands" (Tectonic Edge): one opponent.
  const opponentCounted = text.match(/^an opponent controls (\w+) or more (.+)$/);
  if (opponentCounted !== null) {
    const n = parseAmount(opponentCounted[1] as string);
    const selector = parseSubject(opponentCounted[2] as string, card);
    return n === null || selector === null
      ? null
      : { kind: 'anOpponentControls', selector, cmp: '>=', n };
  }
  // "you control an Urza's Mine and an Urza's Tower" (Urza's Power Plant).
  const both = text.match(/^you control an? (.+) and an? (.+)$/);
  if (both !== null) {
    const parts = [both[1] as string, both[2] as string].map((noun) => {
      const urzas = noun.match(/^urza's (mine|power-plant|tower)$/);
      return urzas === null
        ? parseSubject(noun, card)
        : allOf(ofSubtype("Urza's"), ofSubtype(URZAS_TYPES[urzas[1] as string] as string));
    });
    if (parts.some((part) => part === null)) return null;
    return {
      kind: 'allOf',
      of: (parts as Selector[]).map((part) => countPermanents(part, 'you', '>=', 1)),
    };
  }
  if (text === 'you attacked this turn') return { kind: 'youAttackedThisTurn' };
  const history = parseTurnHistoryClause(text, card);
  if (history !== null) return history;
  // Facts about players and zones an activation reads exactly as an intervening-if does
  // (Gutterbones; Balustrade Wurm's delirium).
  if (
    text === 'an opponent lost life this turn' ||
    /^there are \w+ or more card types among cards in your graveyard$/.test(text)
  )
    return parseConditionClause(text, card);
  // "you control a legendary creature" (Haunt of the Dead Marshes): at least one such permanent.
  const controlsOne = text.match(/^you control an? (.+)$/);
  if (controlsOne !== null) {
    // "an Island or a Swamp" (Gloomlake Verge): one permanent that is either.
    const either = (controlsOne[1] as string)
      .split(/ or an? /)
      .map((noun) => parseSubject(noun, card));
    if (either.some((selector) => selector === null)) return null;
    const selector = either.length === 1 ? either[0]! : anyOf(...(either as Selector[]));
    return countPermanents(selector, 'you', '>=', 1);
  }
  const counted = text.match(/^you control (\w+) or more (.+)$/);
  if (counted !== null) {
    const n = parseAmount(counted[1] as string);
    // "three or more tapped Pirates and/or Vehicles" (The Indomitable).
    const either = (counted[2] as string).match(/^tapped (\w+) and\/or (\w+)$/);
    if (either !== null) {
      const a = parseSubject(either[1] as string, card);
      const b = parseSubject(either[2] as string, card);
      return n === null || a === null || b === null
        ? null
        : countPermanents(allOf({ kind: 'tapped' }, anyOf(a, b)), 'you', '>=', n);
    }
    const selector = parseSubject(counted[2] as string, card);
    return n === null || selector === null ? null : countPermanents(selector, 'you', '>=', n);
  }
  return null;
}

/**
 * The "unless …" clause of a conditional-enters-tapped land → a `Condition`. Returns null for
 * anything unlisted, leaving the card unmodeled rather than guessing a predicate — a land that
 * silently entered untapped would be a real (if small) misplay every game.
 */
function parseEntersUnlessClauseUntraced(clause: string, card: OracleCard): Condition | null {
  // "a player has 13 or less life" (Razortrap Gorge and the other Duskmourn lands).
  {
    const m = clause.match(/^a player has (\w+) or less life$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) return { kind: 'anyPlayerLifeAtMost', n };
  }
  // "~ enters tapped unless it's your turn" (Horned Loch-Whale).
  if (clause === "it's your turn") return { kind: 'yourTurn' };
  if (clause === "it's your first, second, or third turn of the game")
    return { kind: 'yourEarlyTurn', n: 3 };
  // "you have two or more opponents"
  {
    const m = clause.match(/^you have (\w+) or (more|fewer) opponents$/);
    if (m) {
      const n = parseAmount(m[1] as string);
      if (n === null) return null;
      return { kind: 'opponentCount', cmp: m[2] === 'more' ? '>=' : '<=', n };
    }
  }
  // "you control a Mountain or a Forest" — a subtype list, any of which satisfies it.
  {
    const m = clause.match(/^you control (a|an) (.+)$/);
    if (m) {
      const nouns = (m[2] as string).split(/,? or (?:a |an )?/).map((s) => s.trim());
      const selectors: Selector[] = [];
      for (const noun of nouns) {
        // Printed capitalized on the card ("a Mountain"), but `clause` is lowercased; match
        // against the land subtypes this card itself can check for.
        // "you control a basic land" (Abandoned Air Temple): any land with the basic supertype.
        if (noun === 'basic land') {
          selectors.push(allOf(ofSupertype('Basic'), ofType('Land')));
          continue;
        }
        const subtype = LAND_SUBTYPES.find((s) => s.toLowerCase() === noun);
        if (subtype === undefined) return null;
        selectors.push(ofSubtype(subtype));
      }
      if (selectors.length === 0) return null;
      return countPermanents(
        selectors.length === 1 ? (selectors[0] as Selector) : anyOf(...selectors),
        'you',
        '>=',
        1,
      );
    }
  }
  // "you control two or more other lands" / "… two or fewer other lands"
  // "you control two or more basic lands"
  // "your opponents control eight or more lands"
  {
    const m = clause.match(
      /^(you|your opponents) controls? (\w+) or (more|fewer) (other |basic )?lands$/,
    );
    if (m) {
      const n = parseAmount(m[2] as string);
      if (n === null) return null;
      const parts: Selector[] = [ofType('Land')];
      if ((m[4] ?? '').trim() === 'other') parts.push(OTHER);
      if ((m[4] ?? '').trim() === 'basic') parts.push(ofSupertype('Basic'));
      return countPermanents(
        parts.length === 1 ? (parts[0] as Selector) : allOf(...parts),
        m[1] === 'you' ? 'you' : 'opponents',
        m[3] === 'more' ? '>=' : '<=',
        n,
      );
    }
  }
  void card;
  return null;
}

type PlayerStat = Extract<Condition, { kind: 'playerStat' }>['stat'];

const atLeast = (left: Value, n: number): Condition => ({
  kind: 'compareValues',
  left,
  cmp: '>=',
  right: { kind: 'const', n },
});

/**
 * Turn-history, life and board conditions (EDHREC plan Phase 4 step 3) over `Value`s and
 * `Condition`s the engine already evaluates. Tried only once the clause parser failed.
 */
function parseMoreConditions(clause: string, card: OracleCard): Condition | null {
  if (clause === "it's your turn") return { kind: 'yourTurn' };
  if (clause === "it's not your turn") return { kind: 'notYourTurn' };
  if (clause === "it's the first combat phase of the turn")
    return { kind: 'firstCombatPhaseThisTurn' };
  if (clause === 'an opponent lost life last turn') return { kind: 'opponentLostLifeLastTurn' };
  if (
    clause === "you've committed a crime this turn" ||
    clause === 'you committed a crime this turn'
  )
    return { kind: 'turnHistoryHappened', event: 'committedCrime' };
  if (clause === 'a permanent was put into your hand from the battlefield this turn')
    return { kind: 'turnHistoryHappened', event: 'permanentToHand' };
  if (clause === "you've drawn more than one card this turn")
    return { kind: 'playerStat', who: 'you', stat: 'cardsDrawnThisTurn', cmp: '>=', n: 2 };
  // "Then if your library has no cards in it, you win the game" (Doctor Doom, Unrivaled).
  if (clause === 'your library has no cards in it')
    return {
      kind: 'compareValues',
      left: {
        kind: 'countCardsInZone',
        zone: 'library',
        selector: { kind: 'allOf', of: [] },
        owner: 'you',
      },
      cmp: '<=',
      right: { kind: 'const', n: 0 },
    };
  if (clause === '~ is tapped') return { kind: 'not', of: { kind: 'isUntapped' } };
  // "your devotion to white and black is seven or greater" (March of the Canonized): a hybrid
  // symbol of both counts once (CR 700.5b).
  {
    const m = clause.match(
      /^your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is (\w+) or greater$/,
    );
    const n = m === null ? null : parseAmount(m[3] as string);
    if (m !== null && n !== null)
      return atLeast(
        {
          kind: 'devotionTo',
          color: COLOR_WORDS[m[1] as string]!,
          ...(m[2] === undefined ? {} : { and: COLOR_WORDS[m[2]]! }),
        },
        n,
      );
  }
  // Malcolm, Alluring Scoundrel.
  {
    const m = clause.match(/^there are (\w+) or more ([a-z]+) counters on ~$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (m !== null && n !== null)
      return { kind: 'sourceHasCounters', counter: m[2] as string, cmp: '>=', n };
  }
  // Beza, the Bounding Spring.
  if (clause === 'an opponent has more life than you')
    return atLeast({ kind: 'opponentsWithLife', than: 'more' }, 1);
  if (clause === 'an opponent has more cards in hand than you')
    return atLeast({ kind: 'opponentsWithCardsInHand' }, 1);
  if (clause === 'an opponent controls more creatures than you')
    return { kind: 'opponentControlsMore', selector: ofType('Creature') };
  // Transpose: how the resolving spell itself was cast.
  if (
    clause === 'this spell was cast from your hand' &&
    (card.types.includes('Instant') || card.types.includes('Sorcery'))
  )
    return { kind: 'sourceWasCast', fromZone: 'hand' };
  // "you control no Thopters other than this creature" (Thopter Assembly).
  {
    const m = clause.match(/^you control no (.+) other than (?:~|this creature)$/);
    const selector = m === null ? null : parseSubject(m[1] as string, card);
    if (selector !== null)
      return countPermanents(allOf(selector, { kind: 'other' }), 'you', '<=', 0);
  }
  // "you cast it from your hand and there are five or more other creatures on the battlefield"
  // (Deathbringer Regent).
  {
    const m = clause.match(
      /^you cast it from your hand and there are (\w+) or more other creatures on the battlefield$/,
    );
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null)
      return {
        kind: 'allOf',
        of: [
          { kind: 'sourceWasCast', fromZone: 'hand' },
          countPermanents(allOf(ofType('Creature'), { kind: 'other' }), 'all', '>=', n),
        ],
      };
  }
  // "a player has no cards in hand" (Lupine Prototype): any one player, you included.
  if (clause === 'a player has no cards in hand')
    return anyOfConditions(
      { kind: 'playerStat', who: 'you', stat: 'cardsInHand', cmp: '<=', n: 0 },
      { kind: 'playerStat', who: 'anOpponent', stat: 'cardsInHand', cmp: '<=', n: 0 },
    );
  // "you control a creature with the greatest power among creatures on the battlefield" (High
  // Score) / "you control the creature with the greatest toughness or tied for the greatest
  // toughness" (Abzan Beastmaster): ties count, and only that card type is compared.
  const greatest = clause.match(
    /^you control (?:a|an|the) (creature|artifact) with the greatest (power|toughness|mana value)(?: among (creatures|artifacts) on the battlefield| or tied for the greatest (power|toughness|mana value))$/,
  );
  if (greatest !== null) {
    const noun = greatest[1] as string;
    const stat = greatest[2] as string;
    if (greatest[3] !== undefined ? greatest[3] === `${noun}s` : greatest[4] === stat)
      return {
        kind: 'controlsGreatest',
        selector: ofType(noun === 'creature' ? 'Creature' : 'Artifact'),
        stat: stat === 'mana value' ? 'manaValue' : (stat as 'power' | 'toughness'),
      };
  }
  // "you control three or more creatures with different powers" (coven) / "seven or more lands
  // with different names" (Field of the Dead).
  {
    const m = clause.match(/^you control (\w+) or more (.+) with different (powers|names)$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    const selector = m === null ? null : parseSubject(m[2] as string, card);
    if (m !== null && n !== null && selector !== null)
      return atLeast(
        {
          kind: 'differentAmong',
          by: m[3] === 'powers' ? 'power' : 'name',
          selector,
          scope: 'you',
        },
        n,
      );
  }
  if (clause === 'you put a counter on a creature this turn')
    return { kind: 'putCounterOnCreatureThisTurn' };
  if (clause === 'a creature died this turn') return atLeast({ kind: 'creaturesDiedThisTurn' }, 1);
  // "At the beginning of each end step, if you created a token this turn, draw a card."
  if (clause === 'you created a token this turn' || clause === "you've created a token this turn")
    return { kind: 'createdTokenThisTurn' };
  if (clause === 'an opponent lost life this turn')
    return atLeast({ kind: 'opponentsLostLifeThisTurn' }, 1);
  // "if an opponent lost 3 or more life this turn" / "if a player lost 4 or more life this
  // turn" / "if you lost 2 or more life this turn": one player's losses summed (CR 119.3).
  {
    const m = clause.match(/^(an opponent|a player|you) lost (\w+) or more life this turn$/);
    const n = m === null ? null : parseAmount(m[2] as string);
    if (m !== null && n !== null && n > 0)
      return atLeast(
        {
          kind: 'mostLifeLostThisTurn',
          who: m[1] === 'you' ? 'you' : m[1] === 'a player' ? 'players' : 'opponents',
        },
        n,
      );
  }
  // Life gained this turn (CR 119.10): The Gaffer, Angelic Accord, Mortality Spear.
  if (clause === 'you gained life this turn' || clause === "you've gained life this turn")
    return atLeast({ kind: 'lifeGainedThisTurn' }, 1);
  {
    const m = clause.match(/^you(?:'ve)? gained (\w+) or more life this turn$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null && n > 0) return atLeast({ kind: 'lifeGainedThisTurn' }, n);
  }
  if (clause === 'you gained or lost life this turn')
    return anyOfConditions(
      atLeast({ kind: 'lifeGainedThisTurn' }, 1),
      atLeast({ kind: 'youLostLifeThisTurn' }, 1),
    );
  // "Activate only if you've cast an instant or sorcery spell this turn" (Potioner's Trove).
  if (clause === "you've cast an instant or sorcery spell this turn")
    return { kind: 'castSpellThisTurn', category: 'instantOrSorcery', cmp: '>=', n: 1 };
  // "7 life more than your starting life total" (Speaker of the Heavens).
  {
    const m = clause.match(
      /^you have (?:at least )?(\w+)(?: or more)? life more than your starting life total$/,
    );
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) return atLeast({ kind: 'lifeTotal', scope: 'you' }, STARTING_LIFE + n);
  }
  // "your life total is greater than your starting life total" (Cosmos Elixir).
  if (clause === 'your life total is greater than your starting life total')
    return atLeast({ kind: 'lifeTotal', scope: 'you' }, STARTING_LIFE + 1);
  // "your life total is less than your starting life total" (Resolute Archangel).
  if (clause === 'your life total is less than your starting life total')
    return {
      kind: 'not',
      of: atLeast({ kind: 'lifeTotal', scope: 'you' }, STARTING_LIFE),
    };
  if (clause === 'it was cast') return { kind: 'sourceWasCast' };
  // All-Out Assault.
  if (clause === "it's your main phase") return { kind: 'duringYourMainPhase' };
  if (clause === 'you control your commander') return { kind: 'controlsYourCommander' };
  if (clause === "you're the monarch") return { kind: 'youAreMonarch' };
  if (/^(?:~|this (?:artifact|creature|enchantment|land|permanent)) is untapped$/.test(clause))
    return { kind: 'isUntapped' };
  // "As long as this creature is modified" (Orochi Merge-Keeper): the source, on the battlefield.
  if (/^(?:~|this creature) is modified$/.test(clause))
    return countPermanents(allOf(SELF, { kind: 'isModified' }), 'all', '>=', 1);
  // "As long as the top card of your library is black" (Vampire Nocturnus).
  const topColor = clause.match(
    /^the top card of your library is (white|blue|black|red|green)$/,
  )?.[1];
  if (topColor !== undefined)
    return {
      kind: 'libraryTopMatches',
      selector: ofColor(COLOR_WORDS[topColor] as Color),
    };
  if (clause === 'an opponent controls more lands than you')
    return { kind: 'opponentControlsMore', selector: ofType('Land') };
  // "if you have exactly thirteen cards in your hand" (Triskaidekaphile).
  {
    const m = clause.match(/^you have exactly (\w+) cards? in your hand$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null)
      return {
        kind: 'compareValues',
        left: { kind: 'countCardsInZone', zone: 'hand', selector: allOf(), owner: 'you' },
        cmp: '==',
        right: { kind: 'const', n },
      };
  }
  // "if twenty or more creature cards are in your graveyard" (Mortal Combat).
  {
    const m = clause.match(
      /^(\w+) or more (creature|land|artifact|instant|sorcery) cards are in your graveyard$/,
    );
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) {
      const type = (m![2] as string).replace(/^./, (c) => c.toUpperCase());
      return atLeast(
        {
          kind: 'countCardsInZone',
          zone: 'graveyard',
          selector: ofType(type as 'Creature'),
          owner: 'you',
        },
        n,
      );
    }
  }
  {
    const m = clause.match(/^you have (\w+) or more life$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) return atLeast({ kind: 'lifeTotal', scope: 'you' }, n);
  }
  {
    // "As long as you have 5 or less life" (Thraben Doomsayer).
    const m = clause.match(/^you have (\w+) or less life$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null)
      return {
        kind: 'compareValues',
        left: { kind: 'lifeTotal', scope: 'you' },
        cmp: '<=',
        right: { kind: 'const', n },
      };
  }
  {
    const m = clause.match(/^there are (\w+) or more cards in your graveyard$/);
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null) return { kind: 'cardsInYourGraveyard', cmp: '>=', n };
  }
  // "there are three or more Lesson cards in your graveyard" / "there's a Lesson card in your
  // graveyard" (Fire Nation Cadets): cards of one type or subtype.
  {
    const m = clause.match(
      /^there(?: are (\w+) or more|'s an?| is an?) ([a-z]+?)( creature)? cards? in your graveyard$/,
    );
    const n = m === null ? null : m[1] === undefined ? 1 : parseAmount(m[1]);
    if (m !== null && n !== null) {
      const word = m[2] as string;
      const type = CARD_TYPE_SINGULARS[word];
      const subtype = type === undefined ? resolveSubtype(titleCase(word), card) : null;
      const kind =
        type !== undefined
          ? ofType(type)
          : subtype !== null
            ? ofSubtype(subtype)
            : word === 'permanent'
              ? // CR 110.4a: any card that isn't an instant or sorcery.
                not(anyOf(ofType('Instant'), ofType('Sorcery')))
              : null;
      const selector = kind === null || m[3] === undefined ? kind : allOf(kind, ofType('Creature'));
      if (selector !== null)
        return atLeast({ kind: 'countCardsInZone', zone: 'graveyard', selector, owner: 'you' }, n);
    }
  }
  // "you have four or more creature cards in your graveyard" (Oversold Cemetery).
  {
    const m = clause.match(
      /^you have (\w+) or more (artifact|creature|enchantment|instant|land|sorcery) cards in your graveyard$/,
    );
    const n = m === null ? null : parseAmount(m[1] as string);
    const type = m === null ? undefined : CARD_TYPE_SINGULARS[m[2] as string];
    if (n !== null && type !== undefined)
      return atLeast(
        { kind: 'countCardsInZone', zone: 'graveyard', selector: ofType(type), owner: 'you' },
        n,
      );
  }
  if (
    /^(?:~|this (?:artifact|aura|creature|enchantment|land|permanent)) entered this turn$/.test(
      clause,
    )
  )
    return { kind: 'enteredThisTurn' };
  {
    const m = clause.match(
      /^there are (\w+) or more card types among cards (?:in your graveyard|(exiled with (?:~|this \w+)))$/,
    );
    const n = m === null ? null : parseAmount(m[1] as string);
    if (n !== null)
      return m?.[2] === undefined
        ? atLeast({ kind: 'cardTypesInYourGraveyard' }, n)
        : { kind: 'cardTypesExiledWithSourceAtLeast', n };
  }
  {
    const m = clause.match(/^creatures you control have total (power|toughness) (\w+) or greater$/);
    const n = m === null ? null : parseAmount(m[2] as string);
    if (n !== null)
      return {
        kind: 'totalCreaturePower',
        scope: 'you',
        cmp: '>=',
        n,
        ...(m?.[1] === 'toughness' ? { stat: 'toughness' as const } : {}),
      };
  }
  // Per-opponent and per-player tallies (cost reductions such as Hagra Mauling, Into the Story,
  // Gwaihir, Distorted Curiosity, Even the Score, Ertai's Scorn): "an opponent" asks whether any
  // single opponent qualifies, never the opponents' pooled total.
  {
    const none = clause.match(/^an opponent controls no (.+)$/);
    if (none !== null) {
      const selector = parseSubject(none[1] as string, card);
      if (selector !== null) return { kind: 'anOpponentControls', selector, cmp: '<=', n: 0 };
    }
    const some = clause.match(/^an opponent controls (an?|\w+ or more) (.+)$/);
    if (some !== null) {
      const word = (some[1] as string).replace(/ or more$/, '');
      const n = word === 'a' || word === 'an' ? 1 : parseAmount(word);
      const selector =
        word === 'a' || word === 'an'
          ? parseTriggerSubject(some[2] as string, card)
          : parseSubject(some[2] as string, card);
      if (n !== null && selector !== null)
        return { kind: 'anOpponentControls', selector, cmp: '>=', n };
    }
    const tallies: [RegExp, 'you' | 'anOpponent', PlayerStat][] = [
      [/^you(?:'ve| have) drawn (\w+) or more cards this turn$/, 'you', 'cardsDrawnThisTurn'],
      [/^an opponent has drawn (\w+) or more cards this turn$/, 'anOpponent', 'cardsDrawnThisTurn'],
      [
        /^an opponent has (\w+) or more cards in their graveyard$/,
        'anOpponent',
        'cardsInGraveyard',
      ],
      [/^an opponent has (\w+) or more poison counters$/, 'anOpponent', 'poisonCounters'],
      [/^an opponent cast (\w+) or more spells this turn$/, 'anOpponent', 'spellsCastThisTurn'],
    ];
    for (const [re, who, stat] of tallies) {
      const m = clause.match(re);
      const n = m === null ? null : parseAmount(m[1] as string);
      if (n !== null) return { kind: 'playerStat', who, stat, cmp: '>=', n };
    }
    if (clause === "a player's life total is less than or equal to half their starting life total")
      return { kind: 'anyPlayerLifeAtMostHalfStarting' };
  }
  // "you control a legendary creature" / "you control no Snakes" / "you control ten or more
  // Treasures" / "no creatures are on the battlefield".
  {
    const none = clause.match(/^you control no (.+)$/);
    if (none !== null) {
      const selector = parseSubject(none[1] as string, card);
      if (selector !== null) return countPermanents(selector, 'you', '<=', 0);
    }
    if (clause === 'no creatures are on the battlefield')
      return countPermanents(ofType('Creature'), 'all', '<=', 0);
    const some = clause.match(/^you control (an?|\w+ or more) (.+)$/);
    if (some !== null) {
      const word = (some[1] as string).replace(/ or more$/, '');
      const n = word === 'a' || word === 'an' ? 1 : parseAmount(word);
      const noun = some[2] as string;
      // "if you control a creature with flying" (Winged Words): the keyword clause the mass
      // subject grammar reads, judged on current characteristics as the condition is checked.
      // "A permanent with mana value 4 or greater" (Ascendant Packleader): any permanent.
      const bound = noun.match(/^permanents? with mana value (\d+) or (greater|less)$/);
      const selector =
        bound !== null
          ? (bound[2] === 'greater' ? manaValueAtLeast : manaValueAtMost)(Number(bound[1]))
          : (parseSubject(noun, card) ??
            (/ with(?:out)? [a-z ]+$/.test(noun) ? parseMassSubject(noun, card) : null));
      if (n !== null && selector !== null) return countPermanents(selector, 'you', '>=', n);
    }
  }
  return null;
}

/** `parseConditionClauseUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseConditionClause(
  ...args: Parameters<typeof parseConditionClauseUntraced>
): ReturnType<typeof parseConditionClauseUntraced> {
  // "you control at least three creatures" is "three or more". "At least five OTHER Mountains"
  // (Valakut) means other than the Mountain that entered, which a source-relative "other" can't
  // say, so that form is left alone and stays unparsed.
  const atLeastN = args[0].match(/^(.*?)\bat least (\w+) (?!other\b)(.+)$/);
  if (atLeastN !== null) args[0] = `${atLeastN[1]}${atLeastN[2]} or more ${atLeastN[3]}`;
  const result = parseConditionClauseUntraced(...args) ?? parseMoreConditions(...args);
  if (result === null) noteSlotFailure('condition', args[0]);
  return result;
}

/** `parseActivationConditionUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseActivationCondition(
  ...args: Parameters<typeof parseActivationConditionUntraced>
): ReturnType<typeof parseActivationConditionUntraced> {
  // What else an intervening-if can ask of players and the board. "It …" clauses are about a
  // trigger's object or a cast, which an activation has none of.
  const result =
    parseActivationConditionUntraced(...args) ??
    (/^(?:you|an opponent|there|a |creatures )/.test(args[0]) &&
    !/^you cast it|\bother\b/.test(args[0])
      ? parseConditionClause(...args)
      : null);
  if (result === null) noteSlotFailure('condition', args[0]);
  return result;
}

/** `parseEntersUnlessClauseUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseEntersUnlessClause(
  ...args: Parameters<typeof parseEntersUnlessClauseUntraced>
): ReturnType<typeof parseEntersUnlessClauseUntraced> {
  const result = parseEntersUnlessClauseUntraced(...args);
  if (result === null) noteSlotFailure('condition', args[0]);
  return result;
}
