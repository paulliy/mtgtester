/**
 * One-off triggered abilities printed behind a name of their own: "Shooting Star — Whenever Auron
 * attacks, …" (Auron, Venerated Guardian), "Decimate — When Legate Lanius enters, …". The name has
 * no rules meaning (CR 207.2d) and is gone before a body reaches here. Every reading covers the
 * whole body, or none of it.
 */

import type { TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { allOf, manaValueAtLeast, NONLAND, not, ofSupertype, ofType, YOURS } from '../selector';
import { JUNK } from '../tokens';
import { constant, type Value } from '../value';

import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const PLUS = '+1/+1';

const every = (r: Reading, test: (head: TriggerHead) => boolean): boolean => r.heads.every(test);
const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const enters = (r: Reading): boolean => every(r, (head) => head.when === 'enters' && isSelf(head));
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;
const UP_TO_ONE = { min: 0, max: 1 };

/** Intervening "if" clauses only these print. */
export function parseNamedAbilityCondition(text: string): Condition | null {
  // Void (Elegy Acolyte): any player's permanent or spell.
  if (text === 'a nonland permanent left the battlefield this turn or a spell was warped this turn')
    return { kind: 'voidThisTurn' };
  if (text === 'a counter was put on ~ this turn') return { kind: 'counterPutOnSourceThisTurn' };
  return null;
}

/** What entering does to one other permanent, or to one from each opponent. */
function enteringBodies(r: Reading): Result {
  const { body } = r;
  if (!enters(r)) return null;
  // Commander Sofia Daguerre.
  if (
    /^destroy up to one target legendary permanent\. that permanent's controller creates a junk token\b/.test(
      body,
    )
  ) {
    const targetSlot = slot(r, {
      kind: 'permanent',
      count: UP_TO_ONE,
      filter: ofSupertype('Legendary'),
    });
    return [
      { op: 'destroyEachChosen', targetSlot },
      { op: 'createTokensForRemoved', how: 'targets', spec: JUNK, creator: 'controller' },
    ];
  }
  // Legate Lanius.
  if (
    body ===
    'each opponent sacrifices a tenth of the creatures they control of their choice, rounded up'
  )
    return [
      {
        op: 'eachPlayerLosesFraction',
        divisor: 10,
        round: 'up',
        scope: 'opponents',
        parts: [CREATURE],
      },
    ];
  // Dragon Turtle.
  if (
    body ===
    "tap it and up to one target creature an opponent controls. they don't untap during their controllers' next untap steps"
  )
    return [
      { op: 'tapTarget', target: 'source' },
      { op: 'skipNextUntapTarget', target: 'source' },
      {
        op: 'forEachChosen',
        targetSlot: slot(r, { kind: 'creature', controller: 'opponent', count: UP_TO_ONE }),
        then: [
          { op: 'tapTarget', target: 'triggerObject' },
          { op: 'skipNextUntapTarget', target: 'triggerObject' },
        ],
      },
    ];
  // The Wondrous Wasp.
  if (
    body ===
    'tap up to one target creature. it loses all abilities for as long as ~ remains on the battlefield'
  ) {
    const targetSlot = slot(r, { kind: 'creature', count: UP_TO_ONE });
    return [
      { op: 'tapEachChosen', targetSlot },
      { op: 'silenceWhileSourceRemains', targetSlot },
    ];
  }
  // Omega, Heartless Evolution.
  if (
    /^for each opponent, tap up to one target nonland permanent that opponent controls\. put x stun counters on each of those permanents and you gain x life, where x is the number of nonbasic lands you control\b/.test(
      body,
    )
  ) {
    const x: Value = {
      kind: 'countPermanents',
      scope: 'you',
      selector: allOf(ofType('Land'), not(ofSupertype('Basic'))),
    };
    const targetSlot = slot(r, {
      kind: 'nonlandPermanent',
      controller: 'opponent',
      count: UP_TO_ONE,
      perPlayer: true,
    });
    return [
      { op: 'tapEachChosen', targetSlot },
      { op: 'putCountersEachChosen', targetSlot, counter: 'stun', count: x },
      { op: 'gainLife', amount: x },
    ];
  }
  // Quistis Trepe.
  if (
    body ===
    'you may cast target instant or sorcery card from a graveyard, and mana of any type can be spent to cast that spell. if that spell would be put into a graveyard, exile it instead'
  )
    return [
      {
        op: 'castTargetFromGraveyardPaying',
        target: slot(r, {
          kind: 'cardInGraveyard',
          graveyardOwnerScope: 'any',
          filter: { kind: 'anyOf', of: [ofType('Instant'), ofType('Sorcery')] },
        }),
      },
    ];
  // Sibylline Soothsayer.
  if (
    body ===
    "reveal cards from the top of your library until you reveal a nonland card with mana value 3 or greater. exile that card with three time counters on it. if it doesn't have suspend, it gains suspend. put the rest of the revealed cards on the bottom of your library in a random order"
  )
    return [
      {
        op: 'revealUntil',
        who: 'you',
        filter: allOf(NONLAND, manaValueAtLeast(3)),
        count: constant(1),
        hit: 'suspended',
        timeCounters: 3,
        rest: 'bottomRandom',
      },
    ];
  return null;
}

/** What attacking or connecting sets off. */
function combatBodies(r: Reading): Result {
  const { body } = r;
  // Lightning, Army of One.
  if (
    body ===
      'until your next turn, if a source would deal damage to that player or a permanent that player controls, it deals double that damage instead' &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer')
  )
    return [{ op: 'doubleDamageToEventPlayerUntilYourTurn' }];
  // Auron, Venerated Guardian: the head has made the defending player "that player".
  if (
    /^put a \+1\/\+1 counter on (?:it|him|~)\. when you do, exile target creature that player controls with power less than ~'s power until ~ leaves the battlefield$/.test(
      body,
    ) &&
    every(r, (head) => head.when === 'attacks' && isSelf(head))
  )
    return [
      {
        op: 'putCountersOnSourceThenReflexive',
        counter: PLUS,
        count: 1,
        then: {
          kind: 'triggered',
          targets: [
            {
              kind: 'creature',
              controller: 'eventPlayer',
              filter: { kind: 'powerAtMostSource', strict: true },
            },
          ],
          effects: [{ op: 'exileUntilSourceLeaves', targetSlot: 0 }],
          description: `Exile target creature defending player controls with power less than ${r.card.name}'s power until ${r.card.name} leaves the battlefield.`,
        },
      },
    ];
  // Craig Boone, Novac Guard.
  if (
    body ===
      "put two quest counters on ~. when you do, ~ deals damage equal to the number of quest counters on it to up to one target creature unless that creature's controller has ~ deal that much damage to them" &&
    every(r, (head) => head.when === 'attackDeclared')
  )
    return [
      {
        op: 'putCountersOnSourceThenReflexive',
        counter: 'quest',
        count: 2,
        then: {
          kind: 'triggered',
          targets: [{ kind: 'creature', count: UP_TO_ONE }],
          effects: [
            {
              op: 'damageChosenUnlessController',
              targetSlot: 0,
              amount: { kind: 'countersOnSelf', counter: 'quest' },
            },
          ],
          description: `${r.card.name} deals damage equal to the number of quest counters on it to up to one target creature unless that creature's controller has it deal that much damage to them.`,
        },
      },
    ];
  // Midnight Crusader Shuttle.
  if (
    /^(?:defending player|that player) faces a villainous choice — that player sacrifices a creature of their choice, or you gain control of a creature of your choice that player controls until end of turn\. if you gain control of a creature this way, tap it, and it's attacking that player$/.test(
      body,
    ) &&
    every(r, (head) => head.when === 'attacks' && isSelf(head))
  ) {
    const sacrifice = r.say('sacrifice a creature');
    return sacrifice === null
      ? null
      : [
          {
            op: 'villainousChoice',
            target: 'eventPlayer',
            options: [
              {
                description: 'Sacrifice a creature of your choice',
                by: 'them',
                effects: sacrifice,
              },
              {
                description:
                  'The attacker gains control of a creature you control until end of turn, tapped and attacking you',
                effects: [{ op: 'borrowCreatureToAttack' }],
              },
            ],
          },
        ];
  }
  return null;
}

/** What a step, a spell, a token or a death sets off. */
function otherBodies(r: Reading): Result {
  const { body } = r;
  // The Fifth Doctor.
  if (
    body ===
    "put a +1/+1 counter on each creature you control that didn't attack or enter this turn. untap those creatures"
  ) {
    const selector = allOf(
      CREATURE,
      YOURS,
      not({ kind: 'attackedThisTurn' }),
      not({ kind: 'enteredThisTurn' }),
    );
    return [
      { op: 'putCountersEach', selector, counter: PLUS, count: 1 },
      { op: 'untapEach', selector },
    ];
  }
  // Cait Sith, Fortune Teller.
  const lucky = body.match(
    /^scry 1, then exile the top card of your library\. you may play that card this turn\. when you exile a card this way, (target creature you control gets \+x\/\+0 until end of turn), where x is that card's mana value$/,
  );
  if (lucky !== null) {
    const then = r.reflexive(lucky[1] as string, true);
    return then === null
      ? null
      : [
          { op: 'scry', count: constant(1) },
          { op: 'exileTopToPlayThenReflexive', then },
        ];
  }
  // Taskmaster, Mercenary Mimic.
  if (
    /^until your next turn, ~ becomes a copy of up to one target creature on the battlefield or creature card in a graveyard, except (?:his|her|its|their) name is ~ and (?:he's|she's|it's|they're) a legendary human mercenary villain creature$/.test(
      body,
    )
  )
    return [
      {
        op: 'becomeCopyOfChosen',
        targetSlot: slot(r, { kind: 'creatureOrCreatureCard', count: UP_TO_ONE }),
        untilNextTurn: true,
        nameOverride: r.card.name,
        setTypes: ['Creature'],
        setSubtypes: ['Human', 'Mercenary', 'Villain'],
        addSupertypes: ['Legendary'],
      },
    ];
  // Taigam, Master Opportunist.
  if (
    /^copy it, then exile the spell you cast with four time counters on it\. if it doesn't have suspend, it gains suspend$/.test(
      body,
    ) &&
    every(r, (head) => head.when === 'castsSpell')
  )
    return [{ op: 'copyCastSpell' }, { op: 'suspendCastSpell', timeCounters: 4 }];
  // Bygone Marvels.
  if (
    body === 'copy this spell twice. you may choose new targets for the copies' &&
    every(r, (head) => head.when === 'castsSpell')
  )
    return [{ op: 'copyCastSpell', times: constant(2) }];
  // The Master, Gallifrey's End.
  if (
    body ===
    "you may exile it. if you do, choose an opponent with the most life among your opponents. that player faces a villainous choice — they lose 4 life, or you create a token that's a copy of that card"
  )
    return {
      optional: true,
      effects: [
        {
          op: 'exileDiedTriggerObjectThen',
          then: [
            {
              op: 'villainousChoice',
              mostLife: true,
              options: [
                {
                  description: 'Lose 4 life',
                  by: 'them',
                  effects: [{ op: 'loseLife', amount: constant(4) }],
                },
                {
                  description: "Your opponent creates a token that's a copy of the exiled card",
                  effects: [{ op: 'copyCardToken', from: 'discarded', copy: {} }],
                },
              ],
            },
          ],
        },
      ],
    };
  // Lucy MacLean: the head has made the token's controller the event player.
  if (
    body ===
      "you may have target player other than its controller create a token that's a copy of it, then you draw a card if an opponent created a token this way" &&
    every(r, (head) => head.when === 'enters' && !isSelf(head))
  )
    return {
      optional: true,
      effects: [
        {
          op: 'targetPlayerCopiesTriggerObject',
          target: slot(r, { kind: 'player', notEventPlayer: true }),
          ifOpponent: [{ op: 'draw', count: constant(1) }],
        },
      ],
    };
  return null;
}

export const NAMED_BODIES: readonly ((r: Reading) => Result)[] = [
  enteringBodies,
  combatBodies,
  otherBodies,
];
