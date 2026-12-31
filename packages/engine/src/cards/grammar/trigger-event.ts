/**
 * Trigger-event phrases for the card grammar (ADR 0038): the head of a triggered ability ("When
 * ~ enters", "Whenever you cast a noncreature spell", "At the beginning of your upkeep"), parsed
 * to the `TriggerHead`s it fires on and the rest of the line. A head this module does not know
 * returns null, and null leaves the card unmodeled.
 */

import type { Color, OracleCard } from '@mtg/shared';
import { SELF_SUBJECT } from '../ability';
import type { ObjectTriggerWhen, TriggerHead, TriggerSubject } from '../ability';
import { CARD_TYPE_SINGULARS, COLOR_WORDS, parseAmount } from './words';
import {
  ANY_SPELL,
  parseCardFilterPhrase,
  parseSpellFilter,
  parseSubject,
  parseTriggerSubject,
} from './subject';
import { parseConditionClause } from './condition';
import type { Condition } from '../condition';
import type { Selector } from '../selector';
import {
  IS_COMMANDER,
  IS_TOKEN,
  OPPONENTS,
  OTHER,
  SELF,
  YOURS,
  allOf,
  hasCounter,
  anyOf,
  not,
  ofColor,
  ofType,
} from '../selector';
import { noteSlotFailure } from './diagnostics';
import { parseAnswerHead, parseEachAttackerHead } from './answer-forms';
import { parseTriggerFormHead } from './trigger-forms';
import { parseTriggerDeedHead } from './trigger-deeds';
import { parseTriggerGambitHead } from './trigger-gambits';
import { parseFinalHead } from './final-acts';
import { parseLooseHead } from './loose-ends';
import { parseLastHead } from './last-acts';
import { parseEnchantedPlayerMill, parseRelicHead } from './relic-triggers';
import { parseCreatureActHead } from './creature-acts';
import { parseCreatureFeatHead } from './creature-feats';
import { parseCurtainHead } from './curtain-acts';
import { parseFinaleHead } from './finale-acts';
import { parseEpilogueHead } from './epilogue-acts';
import { parseTriggerMoveHead } from './trigger-moves';
import { parseTriggerFeatHead } from './trigger-feats';
import { parseTriggerRiteHead } from './trigger-rites';
import { parseEventFormHead } from './event-forms';
import { parseEventHead } from './event-heads';
import { parseShareHead } from './share-forms';

/**
 * "When ~ enters" / "Whenever a Dragon you control attacks" — one shape covering both, because
 * they are the same event seen from two vantage points (see `TriggerSubject`).
 */
export const OBJECT_TRIGGER_HEAD_RE =
  /^when(?:ever)? (.+?) (enters from (?:a|your) graveyard|enters or leaves the battlefield|enters(?: the battlefield)?(?: or attacks| or transforms into ~)?|transforms into ~|leaves the battlefield|is put into a graveyard from the battlefield or is put into exile from the battlefield|is put into a graveyard from the battlefield|dies or is put into exile from the battlefield|dies|attacks alone|attacks for the first time each turn|attacks a player|attacks|blocks|becomes blocked|becomes tapped|becomes tapped for the first time during each of your turns|becomes untapped|becomes crewed|is turned face up|deals combat damage to a player|deals combat damage to a player or planeswalker|deals combat damage|deals damage to an opponent|deals damage to a player|deals damage|is dealt damage), (.*)$/;

export const STEP_TRIGGER_HEAD_RE =
  /^at the beginning of (your|each(?: player's)?) (upkeep|end step|combat|first main phase|precombat main phase|second main phase), (.*)$/;

/**
 * "Whenever **one or more** Dragons you control attack" — the aggregate form (CR 603.2c). The
 * plural subject is stripped back to its singular here so `parseTriggerSubject` sees the same
 * phrase it would in the ordinary form; the aggregation is a flag on the head, not a different
 * selector.
 */
export const AGGREGATE_TRIGGER_HEAD_RE =
  /^whenever (?:(~) and\/or )?one or more (.+?) (attack|enter|die|deals? combat damage to a player), (.*)$/;

/**
 * "Whenever you cast a Dragon spell" (CR 603.2) / "Whenever you cast OR COPY an instant or
 * sorcery spell" (Archmage Emeritus, Storm-Kiln Artist) — the "or copy" half is the
 * `orCopies` flag on the same `castsSpell` head.
 */
export const TOKEN_CREATED_TRIGGER_HEAD_RE =
  /^whenever (you|a player|an opponent) create(?:s)? ((?:one or more |a )?(?:creature )?tokens?), (.*)$/;

// English verb agreement makes the second person a separate surface form: cards print
// "Whenever YOU DRAW YOUR second card" but "Whenever an opponent DRAWS THEIR second card".
// `draws?` plus an either-possessive keeps one regex over both rather than two that drift.
export const DRAW_COUNT_TRIGGER_HEAD_RE =
  /^whenever (you|a player|an opponent) draws? (?:their|your) (second|third|fourth|fifth|sixth) card each turn, (.*)$/;

/** "Whenever you foretell a card" (Dream Devourer): the foretell special action (CR 702.143c). */
export const FORETELL_TRIGGER_HEAD_RE = /^whenever you foretell a card, (.*)$/;

export const DRAW_TRIGGER_HEAD_RE =
  /^whenever (you|a player|an opponent) draws? (?:a|one) card, (.*)$/;

export const DRAW_EXCEPT_FIRST_TRIGGER_HEAD_RE =
  /^whenever (you|a player|an opponent) draws? a card except the first one they draw in each of their draw steps, (.*)$/;

export const SACRIFICE_TRIGGER_HEAD_RE =
  /^whenever (you|a player|an opponent) sacrifices? (.+?), (.*)$/;

export const TOKEN_OR_SACRIFICE_TRIGGER_HEAD_RE =
  /^whenever (you|a player|an opponent) create(?:s)? or sacrifice(?:s)? (?:a )?tokens?, (.*)$/;

export const GRAVEYARD_CROSSING_TRIGGER_HEAD_RE =
  /^whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard, (.*)$/;

export const ORDINAL_CAST_TRIGGER_HEAD_RE =
  /^whenever (you|an opponent|a player) casts? (?:your|their) (first|second|third|fourth|fifth|sixth) (.+?) each turn, (.*)$/;

// The spell phrase may itself hold a comma list: "an instant, sorcery, or Wizard spell".
export const CAST_TRIGGER_HEAD_RE =
  /^whenever (you|an opponent|a player) casts?(?: or copy)? (.+?(?:, [a-z]+,? or [a-z]+ spells?)?), (.*)$/;

/**
 * Self-reference in a trigger head. `~` is the substituted card name; the "this <type>" forms
 * appear here in LOWERCASE ("When this enchantment enters"), so `SELF_REFERENCE_RE` — which is
 * deliberately case-sensitive, to leave mid-sentence back-references alone — does not catch
 * them. In a trigger head the ambiguity it guards against cannot arise: nothing precedes the
 * subject for "this" to refer back to.
 */
export const SELF_TRIGGER_SUBJECT_RE =
  /^(?:~|this (?:creature|artifact|enchantment|land|permanent|token|vehicle|equipment|saga|planeswalker|aura|siege|spacecraft))$/;

/** A trigger head as `parseTriggerHead` reads it: the events, and the line after the head. */
export interface ParsedTriggerHead {
  heads: TriggerHead[];
  body: string;
  /** A condition the head itself implies ("attacks while …"), checked like an intervening-if. */
  implicitCondition: Condition | undefined;
  /** A condition on the triggering event, checked when the event happens. */
  eventCondition: Condition | undefined;
}

/**
 * Read the head of a trigger line (its first line, lowercased, with the card's name as `~`).
 * Null means the head is not one the grammar knows, which leaves the card unmodeled.
 */
type TargetedBy =
  | 'instantOrSorcerySpell'
  | 'anySpell'
  | 'anySpellOrAbility'
  | 'yourSpellOrAbility'
  | 'yourSpell'
  | 'opponentSpell';

/**
 * Who and what must target the subject for a "becomes the target of …" head. `undefined` is the
 * default head ("a spell or ability an opponent controls"); `null` is a shape left unsupported.
 */
function becomesTargetedHeadKind(
  what: string,
  controller: string | undefined,
): TargetedBy | null | undefined {
  if (what === 'a spell or ability') {
    if (controller === 'an opponent controls') return undefined;
    return controller === 'you control' ? 'yourSpellOrAbility' : 'anySpellOrAbility';
  }
  if (what === 'an instant or sorcery spell')
    return controller === undefined ? 'instantOrSorcerySpell' : null;
  if (controller === undefined) return 'anySpell';
  return controller === 'you control' ? 'yourSpell' : 'opponentSpell';
}

function parseTriggerHeadUntraced(firstLine: string, card: OracleCard): ParsedTriggerHead | null {
  let heads: TriggerHead[];
  let body: string;
  let implicitCondition: Condition | undefined;
  let eventCondition: Condition | undefined;
  // Eerie: "Whenever an enchantment you control enters and whenever you fully unlock a Room"
  // (CR 709.5i): the first head as written, plus the unlock event for the same ability.
  const fullyUnlock = firstLine.match(
    /^(whenever .+?) and whenever you fully unlock a room, (.*)$/,
  );
  if (fullyUnlock !== null) {
    const first = parseTriggerHeadUntraced(`${fullyUnlock[1]}, ${fullyUnlock[2]}`, card);
    if (first === null || first.implicitCondition !== undefined) return null;
    if (first.eventCondition !== undefined) return null;
    return { ...first, heads: [...first.heads, { when: 'fullyUnlocksRoom', player: 'you' }] };
  }
  const enterAndCast = firstLine.match(
    /^when (.+?) enters and whenever (you|an opponent|a player) casts? (.+?), (.*)$/,
  );
  // Valiant: "Whenever this creature becomes the target of a spell or ability you control for
  // the first time each turn" — the object's own first such targeting this turn.
  const valiant = firstLine.match(
    /^whenever (?:this creature|~) becomes the target of a spell or ability you control for the first time each turn, (.*)$/,
  );
  // "Becomes the target of a spell or ability an opponent controls" (Thunderbreak Regent), "of a
  // spell" (Bonecrusher Giant), "of a spell or ability" (Horobi), "of a spell you control"
  // (Stormchaser Drake), "of a spell an opponent controls" (Reality Smasher).
  const becomesTargetedMatch = firstLine.match(
    /^(?:when|whenever) (.+?) becomes the target of (a spell or ability|a spell|an instant or sorcery spell)(?: (you control|an opponent controls))?, (.*)$/,
  );
  const becomesTargetedBy: TargetedBy | null | undefined =
    becomesTargetedMatch === null
      ? undefined
      : becomesTargetedHeadKind(
          becomesTargetedMatch[2] as string,
          becomesTargetedMatch[3] as string | undefined,
        );
  const becomesTargeted =
    becomesTargetedMatch === null || becomesTargetedBy === null
      ? null
      : ([
          becomesTargetedMatch[0],
          becomesTargetedMatch[1],
          becomesTargetedMatch[4],
        ] as unknown as RegExpMatchArray);
  const attacksWhile = firstLine.match(/^whenever (.+?) attacks while (.+?), (.*)$/);
  const attacksPlayerWithMoreLife = firstLine.match(
    /^whenever (.+?) attacks a player who has more life than you, (.*)$/,
  );
  const step = firstLine.match(STEP_TRIGGER_HEAD_RE);
  const combatOnTurn = firstLine.match(
    /^at the beginning of combat on (your|each(?: player's)?) turn, (.*)$/,
  );
  const attackEachOpponent = firstLine.match(
    /^whenever you attack( with (?:this creature|~) and\/or your commander)?, for each opponent, (.*)$/,
  );
  const aggregate = firstLine.match(AGGREGATE_TRIGGER_HEAD_RE);
  const ordinalCast = firstLine.match(ORDINAL_CAST_TRIGGER_HEAD_RE);
  const cast = firstLine.match(CAST_TRIGGER_HEAD_RE);
  const tokenCreated = firstLine.match(TOKEN_CREATED_TRIGGER_HEAD_RE);
  const tokenOrSacrifice = firstLine.match(TOKEN_OR_SACRIFICE_TRIGGER_HEAD_RE);
  const sacrifice = firstLine.match(SACRIFICE_TRIGGER_HEAD_RE);
  const drawCount = firstLine.match(DRAW_COUNT_TRIGGER_HEAD_RE);
  const drawExceptFirst = firstLine.match(DRAW_EXCEPT_FIRST_TRIGGER_HEAD_RE);
  const draw = firstLine.match(DRAW_TRIGGER_HEAD_RE);
  const foretell = firstLine.match(FORETELL_TRIGGER_HEAD_RE);
  // "Whenever you scry" (Arwen Undómiel) / "Whenever you scry or surveil" (Matoya): the keyword
  // actions (CR 701.22, 701.25); scrying or surveilling 0 is no event (CR 701.22b, 701.25c).
  const lookAction = firstLine.match(/^whenever you (scry|surveil|scry or surveil), (.*)$/);
  // "When you cast this spell" (Desolation Twin): its own cast, from the stack.
  const castSelf = firstLine.match(/^when you cast (?:this spell|~), (.*)$/);
  // "Whenever you commit a crime" (CR 700.13).
  const crime = firstLine.match(/^whenever (you commit|an opponent commits) a crime, (.*)$/);
  const proliferate = firstLine.match(/^whenever you proliferate, (.*)$/);
  // "Whenever you gain life" (Ajani's Pridemate) / "Whenever an opponent loses life" (Exquisite
  // Blood): one event per life gain or loss, with the amount (CR 119.9, 119.10).
  // "Whenever a source you control deals noncombat damage to an opponent" (Niv-Mizzet,
  // Visionary): any source, a spell included, once per source's damage event to each opponent.
  const noncombatToOpponent = firstLine.match(
    /^whenever a source you control deals noncombat damage to an opponent, (.+)$/,
  );
  const lifeChange = firstLine.match(
    /^whenever (you|a player|an opponent) (gains?|loses?) life( for the first time each turn| for the first time during each of your turns)?, (.*)$/,
  );
  const graveyardCrossing = firstLine.match(GRAVEYARD_CROSSING_TRIGGER_HEAD_RE);
  // "Whenever one or more artifact cards leave your graveyard" (Imotekh the Stormlord): one
  // aggregate event per batch of cards leaving (CR 603.2c); a card is in its owner's graveyard,
  // so "your" is the card's owner.
  const leaveGraveyard = firstLine.match(
    /^whenever (one or more|an?) (?:(artifact|creature|land|enchantment) )?cards? leaves? your graveyard( during your turn)?, (.*)$/,
  );
  // "Whenever one or more +1/+1 counters are put on this creature" (Pensive Professor): one
  // event per placement, entering with counters included (CR 122.6).
  const countersPutOnSelf = firstLine.match(
    /^whenever one or more ([+-]\d+\/[+-]\d+|[a-z]+) counters are put on (?:~|this creature), (.*)$/,
  );
  // "Whenever one or more +1/+1 counters are put on another creature you control" (Enduring
  // Scalelord): one event per permanent per placement, whoever put them there (CR 122.6).
  const countersPutOnOther =
    countersPutOnSelf === null
      ? firstLine.match(
          /^whenever one or more ([+-]\d+\/[+-]\d+|[a-z]+) counters are put on (an? .+?|another .+?), (.*)$/,
        )
      : null;
  // "Whenever you put a counter on a creature you control" (Mikey & Leo): any kind, placed by
  // you (CR 122.6a: an entering permanent's counters are put on it by its controller).
  const countersPutByYou = firstLine.match(
    /^whenever you put (?:a|one or more) (?:([+-]\d+\/[+-]\d+|[a-z]+) )?counters? on (.+?), (.*)$/,
  );
  // Heroic (Hero of Iroas, Akroan Crusader): "Whenever you cast a spell that targets this
  // creature" — any of the spell's announced targets is this permanent (CR 115.1, 601.2c).
  const heroic = firstLine.match(
    /^whenever you cast a spell that targets (?:~|this creature), (.*)$/,
  );
  // Repartee (Stirring Hopesinger): any one of the spell's targets matches.
  const targetsAnother = firstLine.match(
    /^whenever you cast an? ([a-z ]*?spell) that targets (an? (?!single\b).+?), (.*)$/,
  );
  // Kira, Great Glass-Spinner: the first spell or ability of any player to target it each turn.
  const firstTargeting = firstLine.match(
    /^whenever (?:this creature|~) becomes the target of a spell or ability for the first time each turn, (.*)$/,
  );
  const sharesType = firstLine.match(
    /^whenever you cast a spell that shares a creature type with (?:~|this creature), (.*)$/,
  );
  if (sharesType !== null) {
    heads = [{ when: 'castsSpell', caster: 'you', sharesCreatureType: true }];
    body = sharesType[1] as string;
  } else if (firstTargeting !== null) {
    heads = [
      { when: 'becomesTargeted', subject: SELF_SUBJECT, targetedBy: 'anyFirstTimeEachTurn' },
    ];
    body = firstTargeting[1] as string;
  } else if (heroic !== null) {
    heads = [{ when: 'castsSpell', caster: 'you', targetFilter: { kind: 'self' } }];
    body = heroic[1] as string;
  } else if (
    targetsAnother !== null &&
    // "That creature" would be the one targeted, which the trigger doesn't carry.
    !/\b(?:that (?:creature|permanent|card|spell)|it|its)\b/.test(targetsAnother[3] as string)
  ) {
    const filter = parseSpellFilter(targetsAnother[1] as string, card);
    const targetFilter = parseTriggerSubject(targetsAnother[2] as string, card);
    if (filter === null || targetFilter === null) return null;
    heads = [
      {
        when: 'castsSpell',
        caster: 'you',
        ...(filter === ANY_SPELL ? {} : { filter }),
        targetFilter,
      },
    ];
    body = targetsAnother[3] as string;
  } else if (valiant !== null) {
    heads = [
      { when: 'becomesTargeted', subject: SELF_SUBJECT, targetedBy: 'yoursFirstTimeEachTurn' },
    ];
    body = valiant[1] as string;
  } else if (countersPutByYou !== null) {
    const selector = parseTriggerSubject(countersPutByYou[2] as string, card);
    if (selector === null) return null;
    // "Whenever you put one or more -1/-1 counters on a creature" (Hapatra) names the kind.
    const counter = countersPutByYou[1];
    heads = [
      {
        when: 'countersPut',
        subject: { kind: 'permanent', selector },
        ...(counter === undefined ? {} : { counter }),
        byYou: true,
      },
    ];
    body = countersPutByYou[3] as string;
  } else if (countersPutOnOther !== null) {
    const selector = parseTriggerSubject(countersPutOnOther[2] as string, card);
    if (selector === null) return null;
    heads = [
      {
        when: 'countersPut',
        subject: { kind: 'permanent', selector },
        counter: countersPutOnOther[1] as string,
      },
    ];
    body = countersPutOnOther[3] as string;
  } else if (countersPutOnSelf !== null) {
    heads = [
      { when: 'countersPut', subject: SELF_SUBJECT, counter: countersPutOnSelf[1] as string },
    ];
    body = countersPutOnSelf[2] as string;
  } else if (enterAndCast !== null) {
    const subjectPhrase = enterAndCast[1] as string;
    let subject: TriggerSubject;
    if (SELF_TRIGGER_SUBJECT_RE.test(subjectPhrase)) {
      subject = SELF_SUBJECT;
    } else {
      const selector = parseTriggerSubject(subjectPhrase, card);
      if (selector === null) return null;
      subject = { kind: 'permanent', selector };
    }
    const filter = parseSpellFilter(enterAndCast[3] as string, card);
    if (filter === null) return null;
    heads = [
      { when: 'enters', subject },
      {
        when: 'castsSpell',
        caster:
          enterAndCast[2] === 'you'
            ? 'you'
            : enterAndCast[2] === 'an opponent'
              ? 'opponent'
              : 'each',
        ...(filter === ANY_SPELL ? {} : { filter }),
      },
    ];
    body = enterAndCast[4] as string;
  } else if (
    becomesTargeted !== null ||
    attacksWhile !== null ||
    attacksPlayerWithMoreLife !== null
  ) {
    const match = becomesTargeted ?? attacksWhile ?? attacksPlayerWithMoreLife;
    if (match === null) return null;
    const subjectPhrase = match[1] as string;
    let subject: TriggerSubject;
    if (SELF_TRIGGER_SUBJECT_RE.test(subjectPhrase)) {
      subject = SELF_SUBJECT;
    } else {
      const selector = parseTriggerSubject(subjectPhrase, card);
      if (selector === null) return null;
      subject = { kind: 'permanent', selector };
    }
    heads = [
      becomesTargeted !== null
        ? {
            when: 'becomesTargeted',
            subject,
            ...(becomesTargetedBy === undefined || becomesTargetedBy === null
              ? {}
              : { targetedBy: becomesTargetedBy }),
          }
        : { when: 'attacks', subject },
    ];
    if (attacksWhile !== null) {
      const parsed = parseConditionClause(attacksWhile[2] as string, card);
      if (parsed === null) return null;
      eventCondition = parsed;
      body = attacksWhile[3] as string;
    } else if (attacksPlayerWithMoreLife !== null) {
      eventCondition = { kind: 'attackingPlayerHasMoreLifeThanYou' };
      // "That player" in the effect refers to the attacked player, not the attacker.
      heads = heads.map((head) => ({ ...head, defendingPlayerIsEventPlayer: true as const }));
      body = attacksPlayerWithMoreLife[2] as string;
    } else {
      body = match[2] as string;
      // "Whenever this creature becomes the target of a spell, this creature deals 2 damage to
      // that spell's controller" (Bonecrusher Giant): only a spell can target it, and the event
      // player is the targeting spell's controller.
      if (
        becomesTargetedBy === 'anySpell' ||
        becomesTargetedBy === 'yourSpell' ||
        becomesTargetedBy === 'opponentSpell'
      )
        body = body.replace(/\bthat spell's controller\b/g, 'that player');
    }
  } else if (leaveGraveyard !== null) {
    const type = CARD_TYPE_SINGULARS[leaveGraveyard[2] ?? ''];
    // "During your turn" (Kishla Skimmer) is part of the event.
    if (leaveGraveyard[3] !== undefined) eventCondition = { kind: 'yourTurn' };
    heads = [
      {
        when: 'leavesGraveyard',
        subject: {
          kind: 'permanent',
          selector: type === undefined ? YOURS : allOf(ofType(type), YOURS),
        },
        ...(leaveGraveyard[1] === 'one or more' ? { aggregate: true } : {}),
      },
    ];
    body = leaveGraveyard[4] as string;
  } else if (graveyardCrossing !== null) {
    heads = [
      {
        when: 'dies',
        subject: { kind: 'permanent', selector: allOf(ofType('Creature'), OTHER) },
      },
      {
        when: 'putIntoGraveyardFromAnywhere',
        subject: { kind: 'permanent', selector: allOf(ofType('Creature'), not(IS_TOKEN)) },
      },
      {
        when: 'leavesGraveyard',
        subject: {
          kind: 'permanent',
          selector: allOf(ofType('Creature'), not(IS_TOKEN), YOURS),
        },
      },
    ];
    body = graveyardCrossing[1] as string;
  } else if (tokenOrSacrifice !== null) {
    const relation =
      tokenOrSacrifice[1] === 'you'
        ? YOURS
        : tokenOrSacrifice[1] === 'an opponent'
          ? OPPONENTS
          : undefined;
    const selector = relation === undefined ? IS_TOKEN : allOf(IS_TOKEN, relation);
    heads = [
      { when: 'tokenCreated', subject: { kind: 'permanent', selector } },
      { when: 'sacrificed', subject: { kind: 'permanent', selector } },
    ];
    body = tokenOrSacrifice[2] as string;
  } else if (sacrifice !== null) {
    const relation =
      sacrifice[1] === 'you' ? YOURS : sacrifice[1] === 'an opponent' ? OPPONENTS : undefined;
    const phrase = sacrifice[2] as string;
    let selector =
      phrase === 'a permanent' || phrase === 'permanent'
        ? allOf()
        : parseTriggerSubject(phrase, card);
    if (selector === null) return null;
    if (relation !== undefined) selector = allOf(selector, relation);
    heads = [{ when: 'sacrificed', subject: { kind: 'permanent', selector } }];
    body = sacrifice[3] as string;
  } else if (drawExceptFirst !== null) {
    const playerPhrase = drawExceptFirst[1] as string;
    heads = [
      {
        when: 'drawsCard',
        player:
          playerPhrase === 'you' ? 'you' : playerPhrase === 'an opponent' ? 'opponent' : 'each',
      },
    ];
    implicitCondition = { kind: 'notFirstDrawInOwnDrawStep' };
    body = drawExceptFirst[2] as string;
  } else if (step !== null) {
    heads = [
      {
        when:
          step[2] === 'upkeep'
            ? 'upkeep'
            : step[2] === 'end step'
              ? 'endStep'
              : step[2] === 'combat'
                ? 'beginningOfCombat'
                : step[2] === 'second main phase'
                  ? 'secondMainPhase'
                  : 'precombatMain',
        player: step[1] === 'your' ? 'you' : 'each',
      },
    ];
    body = step[3] as string;
  } else if (combatOnTurn !== null) {
    heads = [{ when: 'beginningOfCombat', player: combatOnTurn[1] === 'your' ? 'you' : 'each' }];
    body = combatOnTurn[2] as string;
  } else if (attackEachOpponent !== null) {
    // "Whenever you attack" is the AGGREGATE attack trigger (CR 603.2c over the CR 508.1
    // declaration): it fires once when you declare one or more attackers, whether or not this
    // creature is among them. Reading it as `subject: self` silently narrows Adeline to
    // "whenever Adeline attacks" — she still triggers with a tapped-out Adeline at home.
    // The longer form names its own attackers instead: Ainok Strike Leader fires on this
    // creature AND/OR your commander, so either one attacking is enough.
    const selector =
      attackEachOpponent[1] === undefined
        ? allOf(ofType('Creature'), YOURS)
        : anyOf(SELF, allOf(IS_COMMANDER, YOURS));
    heads = [{ when: 'attacks', subject: { kind: 'permanent', selector }, aggregate: true }];
    body = attackEachOpponent[2] as string;
  } else if (tokenCreated !== null) {
    const relation =
      tokenCreated[1] === 'you' ? YOURS : tokenCreated[1] === 'an opponent' ? OPPONENTS : undefined;
    const tokenSelector =
      tokenCreated[2]?.includes('creature') === true
        ? allOf(IS_TOKEN, ofType('Creature'))
        : IS_TOKEN;
    const selector = relation === undefined ? tokenSelector : allOf(tokenSelector, relation);
    heads = [
      {
        when: 'tokenCreated',
        subject: { kind: 'permanent', selector },
        aggregate: tokenCreated[2]?.startsWith('one or more') === true,
      },
    ];
    body = tokenCreated[3] as string;
  } else if (lifeChange !== null) {
    const playerPhrase = lifeChange[1] as string;
    const player =
      playerPhrase === 'you' ? 'you' : playerPhrase === 'an opponent' ? 'opponent' : 'each';
    const gains = (lifeChange[2] as string).startsWith('gain');
    const firstTime = lifeChange[3] !== undefined;
    // "For the first time during each of your turns" (Cat Collector): the turn's first gain,
    // on your turn. Only "you" gains it on your own turn.
    const yourTurns = lifeChange[3] === ' for the first time during each of your turns';
    if (yourTurns && (!gains || player !== 'you')) return null;
    if (yourTurns) implicitCondition = { kind: 'yourTurn' };
    heads = gains
      ? [{ when: 'gainsLife', player, ...(firstTime ? { firstTimeEachTurn: true as const } : {}) }]
      : [{ when: 'losesLife', player, ...(firstTime ? { firstTimeEachTurn: true as const } : {}) }];
    body = lifeChange[4] as string;
  } else if (noncombatToOpponent !== null) {
    heads = [
      { when: 'playerDealtDamage', player: 'opponent', sourceController: 'you', noncombat: true },
    ];
    body = noncombatToOpponent[1] as string;
  } else if (lookAction !== null) {
    const kinds = lookAction[1] as string;
    heads = [
      ...(kinds.includes('scry') ? [{ when: 'scries' as const, player: 'you' as const }] : []),
      ...(kinds.includes('surveil') ? [{ when: 'surveils' as const, player: 'you' as const }] : []),
    ];
    body = lookAction[2] as string;
  } else if (foretell !== null) {
    heads = [{ when: 'foretells', player: 'you' }];
    body = foretell[1] as string;
  } else if (castSelf !== null) {
    heads = [{ when: 'castsSpell', caster: 'you', filter: { kind: 'self' } }];
    body = castSelf[1] as string;
  } else if (crime !== null) {
    heads = [{ when: 'commitsCrime', player: crime[1] === 'you commit' ? 'you' : 'opponent' }];
    body = crime[2] as string;
  } else if (proliferate !== null) {
    heads = [{ when: 'proliferates', player: 'you' }];
    body = proliferate[1] as string;
  } else if (drawCount !== null || draw !== null) {
    const match = drawCount ?? draw;
    if (match === null) return null;
    const playerPhrase = match[1] as string;
    const player =
      playerPhrase === 'you' ? 'you' : playerPhrase === 'an opponent' ? 'opponent' : 'each';
    heads = [{ when: 'drawsCard', player }];
    if (drawCount !== null) {
      const ordinal = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }[match[2] as string];
      if (ordinal === undefined) return null;
      // "your SECOND card each turn" fires once, on that draw, and it is part of the event, not
      // an intervening-if (CR 603.4): a later draw before it resolves does not undo it.
      heads = [{ when: 'drawsCard', player, ordinalThisTurn: ordinal }];
      body = match[3] as string;
    } else {
      body = match[2] as string;
      // "Whenever this creature becomes the target of a spell, this creature deals 2 damage to
      // that spell's controller" (Bonecrusher Giant): only a spell can target it, and the event
      // player is the targeting spell's controller.
      if (
        becomesTargetedBy === 'anySpell' ||
        becomesTargetedBy === 'yourSpell' ||
        becomesTargetedBy === 'opponentSpell'
      )
        body = body.replace(/\bthat spell's controller\b/g, 'that player');
    }
  } else if (aggregate !== null) {
    // The subject is plural here ("Dragons you control"), so it reads through `parseSubject`
    // rather than `parseTriggerSubject`.
    // "… with +1/+1 counters on them" (Haliya, Ascendant Cadet).
    const counters = (aggregate[2] as string).match(
      /^(.+) with ([+-]\d+\/[+-]\d+) counters on them$/,
    );
    const noun = parseSubject((counters?.[1] ?? aggregate[2]) as string, card);
    if (noun === null) return null;
    const plural = counters === null ? noun : allOf(noun, hasCounter(counters[2] as string));
    // "Whenever Satoru and/or one or more other nontoken creatures you control enter" — the
    // source itself joins the same aggregate event.
    const selector = aggregate[1] === undefined ? plural : anyOf(SELF, plural);
    heads = [
      {
        when:
          aggregate[3] === 'attack'
            ? 'attacks'
            : aggregate[3] === 'enter'
              ? 'enters'
              : aggregate[3] === 'die'
                ? 'dies'
                : 'dealsCombatDamageToPlayer',
        subject: { kind: 'permanent', selector },
        // "… deal combat damage to a player" fires once for EACH player dealt damage, "that
        // damage" being the damage to that player — the same grouping as Pia Nalaar's override.
        aggregate: (aggregate[3] as string).startsWith('deal') ? 'byEventPlayer' : true,
      },
    ];
    body = aggregate[4] as string;
  } else if (ordinalCast !== null) {
    const filter = parseSpellFilter(ordinalCast[3] as string, card);
    const ordinal = {
      first: 1,
      second: 2,
      third: 3,
      fourth: 4,
      fifth: 5,
      sixth: 6,
    }[ordinalCast[2] as string];
    if (filter === null || ordinal === undefined) return null;
    heads = [
      {
        when: 'castsSpell',
        caster:
          ordinalCast[1] === 'you' ? 'you' : ordinalCast[1] === 'a player' ? 'each' : 'opponent',
        ...(filter === ANY_SPELL ? {} : { filter }),
        ordinal,
      },
    ];
    body = ordinalCast[4] as string;
  } else if (cast !== null) {
    // "… casts a spell from a graveyard" / "from anywhere other than your hand": the origin is a
    // restriction on the cast event, not part of the spell's characteristics.
    const origin = (cast[2] as string).match(
      /^(.+?) from (a graveyard|anywhere other than your hand|exile|your graveyard|your library|your hand)$/,
    );
    // The caster's own zones are only "your" zones when you are the caster.
    if (origin !== null && /^your /.test(origin[2] as string) && cast[1] !== 'you') return null;
    const filter = parseSpellFilter(
      origin === null ? (cast[2] as string) : (origin[1] as string),
      card,
    );
    if (filter === null) return null;
    heads = [
      {
        when: 'castsSpell',
        caster: cast[1] === 'you' ? 'you' : cast[1] === 'an opponent' ? 'opponent' : 'each',
        ...(filter === ANY_SPELL ? {} : { filter }),
        ...(/^whenever (?:you|an opponent|a player) casts? or cop(?:y|ies) /.test(firstLine)
          ? { orCopies: true as const }
          : {}),
        ...(origin === null
          ? {}
          : {
              castFrom: (
                {
                  'a graveyard': 'graveyard',
                  'anywhere other than your hand': 'notHand',
                  exile: 'exile',
                  'your graveyard': 'yourGraveyard',
                  'your library': 'yourLibrary',
                  'your hand': 'hand',
                } as const
              )[origin[2] as 'exile'],
            }),
      },
    ];
    body = cast[3] as string;
  } else if (/^whenever enchanted player is attacked, /.test(firstLine)) {
    // Curse of Bounty: the Aura's own event, queued for each Aura attached to a defending player
    // as attackers are declared; the event player is the attacking player.
    heads = [{ when: 'enchantedPlayerAttacked', subject: SELF_SUBJECT }];
    body = firstLine.slice('whenever enchanted player is attacked, '.length);
  } else {
    const m = firstLine.match(OBJECT_TRIGGER_HEAD_RE);
    if (m === null) return parseMoreTriggerHeads(firstLine, card);
    const subjectPhrase = m[1] as string;
    const event = m[2] as string;
    const events: ObjectTriggerWhen[] = event.startsWith('enters')
      ? event === 'enters or leaves the battlefield'
        ? ['enters', 'leavesBattlefield']
        : event.endsWith('or attacks')
          ? ['enters', 'attacks']
          : event.includes('transforms into')
            ? ['enters', 'transformsInto']
            : ['enters']
      : // A BACK face prints the bare form ("When this creature transforms into Awoken Horror"):
        // it only ever exists after the flip, so unlike the front face's "enters or transforms
        // into ~" there is no entry event to pair it with.
        event === 'transforms into ~'
        ? ['transformsInto']
        : event === 'leaves the battlefield' || event.endsWith('from the battlefield')
          ? ['leavesBattlefield']
          : event === 'dies'
            ? ['dies']
            : event === 'attacks' ||
                event === 'attacks alone' ||
                event === 'attacks for the first time each turn' ||
                event === 'attacks a player'
              ? ['attacks']
              : event === 'blocks'
                ? // Shield Sphere, Perimeter Captain: once per blocker as blockers are declared
                  // (CR 509.1i, 603.2).
                  ['blocks']
                : event === 'becomes blocked'
                  ? // Stormsurge Kraken: once, however many creatures block it (CR 509.3c).
                    ['becomesBlocked']
                  : event.startsWith('becomes tapped')
                    ? // City of Brass. `becomesTapped` is queued from every tap path already, including
                      // `payAbilityCosts(..., 'tapForMana')` - so tapping the land for mana fires it.
                      ['becomesTapped']
                    : event === 'becomes untapped'
                      ? ['becomesUntapped']
                      : event === 'is turned face up'
                        ? // Morph, megamorph, disguise and manifest (CR 708.8); queued by `turnFaceUp`.
                          ['turnedFaceUp']
                        : event === 'becomes crewed'
                          ? // Ghost Ark. Queued only when a crew ability resolves (CR 702.122e), never
                            // from another "becomes an artifact creature" effect.
                            ['becomesCrewed']
                          : event === 'deals combat damage to a player or planeswalker'
                            ? // Grateful Apparition: players and planeswalkers, one combined event.
                              ['dealsCombatDamageToPlayerOrPlaneswalker']
                            : event === 'deals combat damage'
                              ? // Umezawa's Jitte: any recipient, one event per combat damage step.
                                ['dealsCombatDamage']
                              : event === 'deals damage'
                                ? // Spirit Link: any damage to any recipient (CR 603.2c).
                                  ['dealsDamage']
                                : event === 'is dealt damage'
                                  ? // Rite of Passage: one event per permanent dealt damage in a
                                    // damage event, carrying how much (CR 603.2c, 120.3).
                                    ['dealtDamage']
                                  : event === 'deals damage to an opponent'
                                    ? ['dealsDamageToOpponent']
                                    : event === 'deals damage to a player'
                                      ? ['dealsDamageToPlayer']
                                      : // "… to a player or battle" (Beamtown Beatstick) stays
                                        // unsupported until battles can be attacked: the head above
                                        // does not match it.
                                        ['dealsCombatDamageToPlayer'];
    body = m[3] as string;

    let subject: TriggerSubject;
    if (SELF_TRIGGER_SUBJECT_RE.test(subjectPhrase)) {
      subject = SELF_SUBJECT;
    } else {
      const selector = parseTriggerSubject(subjectPhrase, card);
      // "When this creature enters or dies" reaches here as the subject "this creature enters
      // or" dying; the compound reading is tried instead.
      if (selector === null) return parseMoreTriggerHeads(firstLine, card);
      subject = { kind: 'permanent', selector };
    }
    // "enters from a graveyard" / "enters from your graveyard" (CR 603.6a): the origin zone is
    // part of the enters event, read off the permanent as it arrives.
    const origin = event.match(/^enters from (a|your) graveyard$/);
    // "is put into a graveyard … or … into exile from the battlefield" / "dies or is put into
    // exile from the battlefield": a leave event narrowed to those destinations.
    // The bare "is put into a graveyard from the battlefield" (Fallen Ideal) is the same leave
    // event narrowed to the graveyard alone — "dies" for a permanent that need not be a creature.
    const leavesTo = event.endsWith('into exile from the battlefield')
      ? (['graveyard', 'exile'] as ('graveyard' | 'exile')[])
      : event === 'is put into a graveyard from the battlefield'
        ? (['graveyard'] as ('graveyard' | 'exile')[])
        : undefined;
    // "attacks alone" (exalted, CR 702.83a): the only creature declared as an attacker (CR 506.5).
    if (event === 'attacks alone') {
      heads = [{ when: 'attacks', subject, alone: true }];
      return { heads, body, implicitCondition, eventCondition };
    }
    // "Whenever this creature attacks a player" (Guild Artisan): attacking the player, not a
    // planeswalker of theirs; "that player" is the attacked player.
    if (event === 'attacks a player') {
      heads = [
        { when: 'attacks', subject, attacksPlayer: true, defendingPlayerIsEventPlayer: true },
      ];
      return { heads, body, implicitCondition, eventCondition };
    }
    // Tale of Katara and Toph.
    if (event === 'becomes tapped for the first time during each of your turns') {
      heads = [{ when: 'becomesTapped', subject, firstTapOnYourTurn: true }];
      return { heads, body, implicitCondition, eventCondition };
    }
    // "Whenever ~ attacks for the first time each turn" (Aurelia, the Warleader).
    if (event === 'attacks for the first time each turn') {
      heads = [{ when: 'attacks', subject, firstAttackThisTurn: true }];
      return { heads, body, implicitCondition, eventCondition };
    }
    heads = events.map((when) =>
      leavesTo !== undefined
        ? { when, subject, leavesTo }
        : origin === null
          ? { when, subject }
          : {
              when,
              subject,
              entersFrom: {
                zone: 'graveyard' as const,
                ...(origin[1] === 'your' ? { graveyardOwner: 'you' as const } : {}),
              },
            },
    );
  }
  return { heads, body, implicitCondition, eventCondition };
}

/**
 * Trigger heads over events the engine already dispatches (EDHREC plan Phase 4 step 2), tried
 * only once every other head failed, so no head that already parsed changes.
 */
function parseMoreTriggerHeads(firstLine: string, card: OracleCard): ParsedTriggerHead | null {
  const none = { implicitCondition: undefined, eventCondition: undefined };
  // "At the beginning of each opponent's upkeep" / "enchanted player's upkeep" / "each player's
  // draw step" / "the end step" (each player's) / "end of combat".
  const step = firstLine.match(
    /^at the beginning of (your|each player's|each opponent's|enchanted player's|the|each) (upkeep|end step|draw step|combat|end of combat), (.*)$/,
  );
  if (step !== null) {
    const when =
      step[2] === 'upkeep'
        ? 'upkeep'
        : step[2] === 'end step'
          ? 'endStep'
          : step[2] === 'draw step'
            ? 'drawStep'
            : step[2] === 'combat'
              ? 'beginningOfCombat'
              : 'endOfCombat';
    const player =
      step[1] === 'your'
        ? 'you'
        : step[1] === "each opponent's"
          ? 'opponent'
          : step[1] === "enchanted player's"
            ? 'enchanted'
            : 'each';
    // The engine queues an opponent's step only for upkeep, end step and combat.
    if (player === 'opponent' && (when === 'drawStep' || when === 'endOfCombat')) return null;
    if (player === 'enchanted' && !card.subtypes.includes('Aura')) return null;
    return { heads: [{ when, player }], body: step[3] as string, ...none };
  }
  // "At the end of combat on your turn, …" (Sidequest: Play Blitzball).
  const combatEnd = firstLine.match(/^at the end of combat on your turn, (.*)$/);
  if (combatEnd !== null)
    return {
      heads: [{ when: 'endOfCombat', player: 'you' }],
      body: combatEnd[1] as string,
      ...none,
    };
  // "At the beginning of the upkeep of enchanted creature's controller" (Stab Wound).
  const hostUpkeep = firstLine.match(
    /^at the beginning of the upkeep of enchanted (?:creature|permanent|land|artifact)'s controller, (.*)$/,
  );
  if (hostUpkeep !== null)
    return card.subtypes.includes('Aura')
      ? {
          heads: [{ when: 'upkeep', player: 'enchantedController' }],
          body: hostUpkeep[1] as string,
          ...none,
        }
      : null;
  // "Whenever an opponent plays a land" (Burgeoning), CR 305.4: playing, not putting one there.
  const landPlay = firstLine.match(/^whenever (you|an opponent|a player) plays? a land, (.*)$/);
  if (landPlay !== null)
    return {
      heads: [
        {
          when: 'playsLand',
          player:
            landPlay[1] === 'you' ? 'you' : landPlay[1] === 'an opponent' ? 'opponent' : 'each',
        },
      ],
      body: landPlay[2] as string,
      ...none,
    };
  // "Whenever you attack with three or more creatures" / "with one or more Rats": the attackers
  // you declared that match, counted as they are declared (CR 508.1, 603.2c).
  const attackWith = firstLine.match(/^whenever you attack with (\w+) or more ([^,]+), (.*)$/);
  if (attackWith !== null) {
    const minAttackers = parseAmount(attackWith[1] as string);
    const attackerFilter = parseSubject(attackWith[2] as string, card);
    if (minAttackers === null || minAttackers < 1 || attackerFilter === null) return null;
    return {
      heads: [
        {
          when: 'attackDeclared',
          attacker: 'you',
          minAttackers,
          // Every attacker is a creature, so plain "creatures" filters nothing.
          ...(attackWith[2] === 'creatures' ? {} : { attackerFilter }),
        },
      ],
      body: attackWith[3] as string,
      ...none,
    };
  }
  // "Whenever two or more creatures you control attack a player" (Horn of the Mark): once for each
  // player attacked by that many of your creatures; planeswalkers and battles don't count.
  const attackPlayer = firstLine.match(
    /^whenever (\w+) or more (.+?) you control attack a player, (.*)$/,
  );
  if (attackPlayer !== null) {
    const minAttackers = parseAmount(attackPlayer[1] as string);
    const attackerFilter = parseSubject(attackPlayer[2] as string, card);
    if (minAttackers === null || minAttackers < 1 || attackerFilter === null) return null;
    return {
      heads: [
        {
          when: 'attackDeclared',
          attacker: 'you',
          attacking: { who: 'opponent', planeswalkers: false },
          perDefender: true,
          minAttackers,
          ...(attackPlayer[2] === 'creatures' ? {} : { attackerFilter }),
        },
      ],
      body: attackPlayer[3] as string,
      ...none,
    };
  }
  // "Whenever a permanent you control enters tapped" (Amulet of Vigor).
  const entersTapped = firstLine.match(/^whenever (an? .+?|another .+?) enters tapped, (.*)$/);
  if (entersTapped !== null) {
    const selector = parseTriggerSubject(entersTapped[1] as string, card);
    if (selector === null) return null;
    return {
      heads: [{ when: 'enters', subject: { kind: 'permanent', selector }, entersTapped: true }],
      body: entersTapped[2] as string,
      ...none,
    };
  }
  // "Whenever a creature deals [combat] damage to you" (No Mercy, Teysa).
  const damagesYou = firstLine.match(/^whenever (an? .+?) deals (combat )?damage to you, (.*)$/);
  if (damagesYou !== null && damagesYou[1] !== 'a permanent') {
    const selector = parseTriggerSubject(damagesYou[1] as string, card);
    if (selector === null) return null;
    return {
      heads: [
        {
          when: damagesYou[2] === undefined ? 'dealsDamageToPlayer' : 'dealsCombatDamageToPlayer',
          subject: { kind: 'permanent', selector },
          toYou: true,
        },
      ],
      body: damagesYou[3] as string,
      ...none,
    };
  }
  // "Whenever a creature attacks you" (Hissing Miasma): you, not a planeswalker you control.
  const attacksYou = firstLine.match(/^whenever (an? .+?) attacks you, (.*)$/);
  if (attacksYou !== null) {
    const selector = parseTriggerSubject(attacksYou[1] as string, card);
    if (selector === null) return null;
    return {
      heads: [{ when: 'attacks', subject: { kind: 'permanent', selector }, attacksPlayer: true }],
      body: attacksYou[2] as string,
      implicitCondition: undefined,
      eventCondition: { kind: 'eventObjectDefendingPlayerIsYou' },
    };
  }
  // "Whenever a land card is put into your graveyard from anywhere" (Skola Grovedancer), "… an
  // opponent's graveyard …" (Profane Memento): a card's owner is whose graveyard it goes to. A
  // token is not a card (CR 111.1) and never fires this.
  const intoGraveyard = firstLine.match(
    /^whenever an? (?:(.+?) )?card is put into (your|an opponent's|a) graveyard from anywhere, (.*)$/,
  );
  if (intoGraveyard !== null) {
    const filter =
      intoGraveyard[1] === undefined
        ? undefined
        : COLOR_WORDS[intoGraveyard[1]] !== undefined
          ? // "Whenever a black card is put into an opponent's graveyard" (Compost).
            ofColor(COLOR_WORDS[intoGraveyard[1]] as Color)
          : parseCardFilterPhrase(`${intoGraveyard[1]} card`, card);
    if (filter === null) return null;
    const whose =
      intoGraveyard[2] === 'your' ? YOURS : intoGraveyard[2] === 'a' ? undefined : OPPONENTS;
    const parts = [filter, whose].filter((part) => part !== undefined);
    return {
      heads: [
        {
          when: 'putIntoGraveyardFromAnywhere',
          fromAnyOrigin: true,
          subject: {
            kind: 'permanent',
            selector: parts.length === 1 ? (parts[0] as Selector) : allOf(...parts),
          },
        },
      ],
      body: intoGraveyard[3] as string,
      ...none,
    };
  }
  // "When you cast your commander" (Skyfire Phoenix): a commander you own.
  const castCommander = firstLine.match(/^when(?:ever)? you cast your commander, (.*)$/);
  if (castCommander !== null)
    return {
      heads: [
        {
          when: 'castsSpell',
          caster: 'you',
          filter: allOf(IS_COMMANDER, { kind: 'owner', who: 'you' }),
        },
      ],
      body: castCommander[1] as string,
      ...none,
    };
  // "Whenever you attack" (with no "for each opponent"): the aggregate attack (CR 508.1).
  const attack = firstLine.match(/^whenever you attack, (.*)$/);
  if (attack !== null)
    return {
      heads: [
        {
          when: 'attacks',
          subject: { kind: 'permanent', selector: allOf(ofType('Creature'), YOURS) },
          aggregate: true,
        },
      ],
      body: attack[1] as string,
      ...none,
    };
  // Cycling triggers (CR 702.29c): "when you cycle this card" fires from the zone the card went
  // to; "whenever you cycle another card" / "whenever a player cycles a card" from the battlefield.
  // "Cycle or discard" triggers once per cycled card (CR 702.29d), so it is the discard trigger.
  const cycleSelf = firstLine.match(/^when you cycle (?:this card|~), (.*)$/);
  if (cycleSelf !== null)
    return {
      heads: [{ when: 'discardsCard', player: 'you', filter: { kind: 'self' }, cycled: true }],
      body: cycleSelf[1] as string,
      ...none,
    };
  const cycleAny = firstLine.match(
    /^whenever (you|a player|an opponent) cycles? (a|another) card, (.*)$/,
  );
  if (cycleAny !== null)
    return {
      heads: [
        {
          when: 'discardsCard',
          player: cycleAny[1] === 'you' ? 'you' : cycleAny[1] === 'a player' ? 'each' : 'opponent',
          ...(cycleAny[2] === 'another' ? { filter: { kind: 'other' as const } } : {}),
          cycled: true,
        },
      ],
      body: cycleAny[3] as string,
      ...none,
    };
  // "Whenever you discard a card" / "an opponent discards a creature card" / "whenever you cycle
  // or discard another card".
  const discard = firstLine
    .replace(/^whenever you cycle or discard (an?|another) /, 'whenever you discard $1 ')
    .match(
      /^whenever (you|a player|an opponent) discards? (?:an?|(another)) (?:(.+?) )?card, (.*)$/,
    );
  if (discard !== null) {
    const typed = discard[3] === undefined ? undefined : parseDiscardedKind(discard[3], card);
    if (discard[3] !== undefined && typed === null) return null;
    const other = discard[2] === undefined ? undefined : { kind: 'other' as const };
    const filter =
      typed === undefined || typed === null
        ? other
        : other === undefined
          ? typed
          : allOf(other, typed);
    const player =
      discard[1] === 'you' ? 'you' : discard[1] === 'an opponent' ? 'opponent' : 'each';
    return {
      heads: [
        {
          when: 'discardsCard',
          player,
          ...(filter !== undefined && filter !== null ? { filter } : {}),
        },
      ],
      body: discard[4] as string,
      ...none,
    };
  }
  // "Whenever this creature is dealt damage" (Ripjaw Raptor).
  const dealt = firstLine.match(/^whenever (.+?) is dealt damage, (.*)$/);
  if (dealt !== null && SELF_TRIGGER_SUBJECT_RE.test(dealt[1] as string))
    return {
      heads: [{ when: 'dealtDamage', subject: SELF_SUBJECT }],
      body: dealt[2] as string,
      ...none,
    };
  // Compound heads: "When this creature enters or dies" (two triggers, CR 603.2), "attacks or
  // blocks", "enters or is put into a graveyard from the battlefield".
  const compound = firstLine.match(
    /^when(?:ever)? (.+?) (enters or dies|attacks or blocks|enters or is put into a graveyard from the battlefield|enters or deals combat damage to a player|deals combat damage to one of your opponents), (.*)$/,
  );
  if (compound !== null) {
    const subjectPhrase = compound[1] as string;
    let subject: TriggerSubject;
    if (SELF_TRIGGER_SUBJECT_RE.test(subjectPhrase)) subject = SELF_SUBJECT;
    else {
      const selector = parseTriggerSubject(subjectPhrase, card);
      if (selector === null) return null;
      subject = { kind: 'permanent', selector };
    }
    const heads: TriggerHead[] =
      compound[2] === 'enters or dies'
        ? [
            { when: 'enters', subject },
            { when: 'dies', subject },
          ]
        : compound[2] === 'attacks or blocks'
          ? [
              { when: 'attacks', subject },
              { when: 'blocks', subject },
            ]
          : compound[2] === 'enters or deals combat damage to a player'
            ? [
                { when: 'enters', subject },
                { when: 'dealsCombatDamageToPlayer', subject },
              ]
            : compound[2] === 'deals combat damage to one of your opponents'
              ? [{ when: 'dealsCombatDamageToPlayer', subject, toOpponent: true }]
              : [
                  { when: 'enters', subject },
                  { when: 'leavesBattlefield', subject, leavesTo: ['graveyard'] },
                ];
    return { heads, body: compound[3] as string, ...none };
  }
  const event = parseEventHead(firstLine, card, (line) => parseTriggerHead(line, card));
  return event === null ? null : { ...none, ...event };
}

/** `parseTriggerHeadUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseTriggerHead(
  ...args: Parameters<typeof parseTriggerHeadUntraced>
): ReturnType<typeof parseTriggerHeadUntraced> {
  const [line, card] = args;
  const attackers = parseEachAttackerHead(line) ?? parseEnchantedPlayerMill(line);
  if (attackers !== null)
    return { implicitCondition: undefined, eventCondition: undefined, ...attackers };
  // Whole phrases, some of which an event with an unread condition would match first.
  const move =
    parseTriggerMoveHead(line) ??
    parseCreatureActHead(line) ??
    parseCreatureFeatHead(line) ??
    parseEpilogueHead(line) ??
    parseFinaleHead(line) ??
    parseCurtainHead(line);
  if (move !== null) return { implicitCondition: undefined, eventCondition: undefined, ...move };
  const result = parseTriggerHeadUntraced(...args);
  if (result !== null) return result;
  const event =
    parseEventFormHead(line, card, (text) => parseTriggerHead(text, card)) ??
    parseShareHead(line, (text) => parseTriggerHead(text, card)) ??
    parseAnswerHead(line, card, (text) => parseTriggerHead(text, card)) ??
    parseTriggerFormHead(line, (text) => parseTriggerHead(text, card)) ??
    parseTriggerRiteHead(line, (text) => parseTriggerHead(text, card)) ??
    parseTriggerFeatHead(line) ??
    parseTriggerDeedHead(line) ??
    parseTriggerGambitHead(line) ??
    parseRelicHead(line) ??
    parseLastHead(line) ??
    parseFinalHead(line) ??
    parseLooseHead(line);
  if (event !== null) return { implicitCondition: undefined, eventCondition: undefined, ...event };
  noteSlotFailure('trigger event', line);
  return null;
}

/** "An Island, Pirate, or Vehicle card" (Mary Read and Anne Bonny): any of the listed kinds. */
function parseDiscardedKind(phrase: string, card: OracleCard): Selector | null {
  const whole = parseCardFilterPhrase(phrase, card);
  const parts = phrase.split(/, or |, /);
  if (whole !== null || parts.length < 2) return whole;
  const kinds = parts.map((part) => parseCardFilterPhrase(part, card));
  return kinds.some((kind) => kind === null) ? null : anyOf(...(kinds as Selector[]));
}
