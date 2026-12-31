/**
 * Triggered abilities of artifacts and enchantments: Equipment that sacrifices what it comes off
 * (Grafted Wargear), Vehicles that know their crew (Golden Argosy), Curses, and enchantments that
 * make each player act (Pandemonium, Confusion in the Ranks). Every reading covers the whole head or
 * the whole body, or none of it.
 */

import type { Effect, TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  IS_TOKEN,
  not,
  ofSubtype,
  ofSupertype,
  ofType,
  YOURS,
  type Selector,
} from '../selector';
import { graveyardCardTarget } from '../target-builders';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const INSTANT_OR_SORCERY = anyOf(ofType('Instant'), ofType('Sorcery'));
const PERMANENT_CARD = anyOf(
  ...['Artifact', 'Battle', 'Creature', 'Enchantment', 'Land', 'Planeswalker'].map(ofType),
);
const THIS = '(?:~|this (?:creature|artifact|enchantment|equipment|vehicle|aura|permanent))';
const ANY_NUMBER = { min: 0, max: Number.POSITIVE_INFINITY };
const DAMAGE: Value = { kind: 'damageDealt' };

type Head = EventHead & { implicitCondition?: Condition };

const SELF_CYCLED: TriggerHead = {
  when: 'discardsCard',
  player: 'you',
  filter: { kind: 'self' },
  cycled: true,
};
const EQUIPPED = { kind: 'permanent', selector: { kind: 'attachedToSource' } } as const;
const permanents = (selector: Selector) => ({ kind: 'permanent', selector }) as const;

/** The words of a head, what it triggers on, and what is checked as it happens. */
const HEADS: ReadonlyArray<[string, TriggerHead[], Condition?]> = [
  // Karmic Justice.
  [
    'whenever a spell or ability an opponent controls destroys a noncreature permanent you control',
    [
      {
        when: 'destroyed',
        subject: permanents(allOf(not(CREATURE), YOURS)),
        byOpponent: true,
      },
    ],
  ],
  // Grafted Wargear, Grafted Exoskeleton.
  [
    `whenever ${THIS} becomes unattached from a permanent`,
    [{ when: 'becomesUnattached', subject: { kind: 'self' } }],
  ],
  // Sword of Kaldra: "that creature" is the one dealt the damage.
  [
    'whenever equipped creature deals damage to a creature',
    [{ when: 'dealsDamageToCreature', subject: EQUIPPED, objectIsDamaged: true }],
  ],
  // Kusari-Gama.
  [
    'whenever equipped creature deals damage to a blocking creature',
    [
      {
        when: 'dealsDamageToCreature',
        subject: EQUIPPED,
        objectIsDamaged: true,
        damagedIsBlocking: true,
      },
    ],
  ],
  // Curse of Shaken Faith.
  [
    'whenever enchanted player casts a spell other than the first spell they cast each turn or copies a spell',
    [{ when: 'castsSpell', caster: 'enchanted', fromOrdinal: 2, orCopies: true }],
  ],
  // Curse of Echoes.
  [
    'whenever enchanted player casts an instant or sorcery spell',
    [{ when: 'castsSpell', caster: 'enchanted', filter: INSTANT_OR_SORCERY }],
  ],
  // Sentinel Tower.
  [
    'whenever an instant or sorcery spell is cast during your turn',
    [{ when: 'castsSpell', caster: 'each', filter: INSTANT_OR_SORCERY }],
    { kind: 'yourTurn' },
  ],
  // Astral Drift: cycling it, and cycling another card while it's on the battlefield.
  [
    `whenever you cycle this card or cycle another card while ${THIS} is on the battlefield`,
    [SELF_CYCLED, { when: 'discardsCard', player: 'you', cycled: true }],
  ],
  // Historian's Boon.
  [
    'whenever the final chapter ability of a saga you control triggers',
    [{ when: 'finalChapterTriggers', subject: permanents(allOf(ofSubtype('Saga'), YOURS)) }],
  ],
  // Confusion in the Ranks: "its controller" is the event player.
  [
    'whenever an artifact, creature, or enchantment enters',
    [
      {
        when: 'enters',
        subject: permanents(anyOf(ofType('Artifact'), CREATURE, ofType('Enchantment'))),
        subjectControllerIsEventPlayer: true,
      },
    ],
  ],
  // Web of Inertia.
  [
    "at the beginning of combat on each opponent's turn",
    [{ when: 'beginningOfCombat', player: 'opponent' }],
  ],
  // Echoing Assault: once for each player attacked.
  [
    'whenever you attack a player',
    [
      {
        when: 'attackDeclared',
        attacker: 'you',
        attacking: { who: 'opponent', planeswalkers: false },
        perDefender: true,
      },
    ],
  ],
];

export function parseRelicHead(line: string): Head | null {
  for (const [words, heads, during] of HEADS) {
    const m = line.match(new RegExp(`^${words}, (.*)$`));
    if (m === null) continue;
    // Other abilities on this event are the compiled cards' (Soaring Lightbringer).
    if (words === 'whenever you attack a player' && !(m[1] as string).startsWith('choose target'))
      continue;
    return {
      heads,
      body: m[1] as string,
      ...(during === undefined ? {} : { implicitCondition: during }),
    };
  }
  return null;
}

const every = (r: Reading, test: (head: TriggerHead) => boolean): boolean => r.heads.every(test);
const watches = (r: Reading, ...whens: TriggerHead['when'][]): boolean =>
  every(r, (head) => whens.includes(head.when));
const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;
/** "This Aura", "this Equipment": the card itself, as the other bodies already write it. */
const wordsOf = (r: Reading): string => r.body.replace(/\bthis (?:aura|equipment)\b/g, '~');

/** Equipment: what the creature wearing it fights, and what it is taken off. */
function equipmentBodies(r: Reading): Result {
  const body = wordsOf(r);
  // Grafted Wargear.
  if (body === 'sacrifice that permanent' && watches(r, 'becomesUnattached'))
    return [{ op: 'sacrificeIfYours' }];
  // Kusari-Gama.
  if (
    body === '~ deals that much damage to each other creature defending player controls' &&
    watches(r, 'dealsDamageToCreature')
  )
    return [
      {
        op: 'damageEach',
        selector: CREATURE,
        controlledBy: { controllerOf: 'triggerObject' },
        exceptTarget: 'triggerObject',
        amount: DAMAGE,
      },
    ];
  // Sword of Kaldra.
  if (body === 'exile that creature' && watches(r, 'dealsDamageToCreature'))
    return [{ op: 'exile', target: 'triggerObject' }];
  // Holy Avenger.
  if (
    body === 'you may put an aura card from your hand onto the battlefield attached to it' &&
    watches(r, 'dealsCombatDamage')
  )
    return [
      {
        op: 'handToBattlefield',
        filter: ofSubtype('Aura'),
        count: 'one',
        attachedToTriggerObject: true,
      },
    ];
  // Grappling Hook.
  if (body === 'you may have target creature block it this turn if able' && watches(r, 'attacks'))
    return {
      optional: true,
      effects: [{ op: 'mustBlockTriggerObject', target: slot(r, { kind: 'creature' }) }],
    };
  return null;
}

/** Vehicles, and the creatures that crewed them. */
function vehicleBodies(r: Reading): Result {
  const { body } = r;
  const attacks = watches(r, 'attacks') && every(r, isSelf);
  // Subterranean Schooner.
  if (body === 'target creature that crewed it this turn explores' && attacks)
    return [{ op: 'explore', target: slot(r, { kind: 'creature', crewedSource: true }) }];
  // Golden Argosy.
  if (
    body ===
      "exile each creature that crewed it this turn. return them to the battlefield tapped under their owner's control at the beginning of the next end step" &&
    attacks
  )
    return [{ op: 'exileCrewOfSource' }, { op: 'returnExiledThisWayAtNextEndStep', tapped: true }];
  // Possession Engine.
  if (
    body ===
      "gain control of target creature an opponent controls for as long as you control ~. that creature can't attack or block for as long as you control ~" &&
    watches(r, 'enters')
  ) {
    const target = slot(r, { kind: 'creature', controller: 'opponent' });
    return [
      { op: 'gainControlTarget', target, duration: 'whileYouControlSource' },
      { op: 'holdBackWhileYouControlSource', target },
    ];
  }
  return null;
}

/** Curses, and other abilities about one player's turn. */
function playerBodies(r: Reading): Result {
  const body = wordsOf(r);
  const upkeep = watches(r, 'upkeep');
  // Curse of Shaken Faith.
  if (body === '~ deals 2 damage to them' && watches(r, 'castsSpell'))
    return [{ op: 'dealDamage', target: 'eventPlayer', amount: constant(2) }];
  // Curse of Echoes.
  if (
    body ===
      'each other player may copy that spell and may choose new targets for the copy they control' &&
    watches(r, 'castsSpell')
  )
    return [{ op: 'copyCastSpell', by: 'otherPlayers', optional: true }];
  // Curse of Surveillance.
  if (
    body ===
      'any number of target players other than that player each draw cards equal to the number of curses attached to that player' &&
    upkeep
  )
    return [
      {
        op: 'chosenPlayersDraw',
        targetSlot: slot(r, { kind: 'player', notEventPlayer: true, count: ANY_NUMBER }),
        count: { kind: 'cursesOnEventPlayer' },
      },
    ];
  // Power Surge.
  if (
    body ===
      '~ deals x damage to that player, where x is the number of untapped lands they controlled at the beginning of this turn' &&
    upkeep
  )
    return [
      {
        op: 'dealDamage',
        target: 'eventPlayer',
        amount: { kind: 'untappedLandsAtTurnStart' },
      },
    ];
  // Oath of Lieges.
  if (
    body ===
      'that player chooses target player who controls more lands than they do and is their opponent. the first player may search their library for a basic land card, put that card onto the battlefield, then shuffle' &&
    upkeep
  ) {
    slot(r, {
      kind: 'player',
      notEventPlayer: true,
      chosenByEventPlayer: true,
      controlsMoreThanEventPlayer: ofType('Land'),
    });
    return [
      {
        op: 'playersSearchLibrary',
        players: 'eventPlayer',
        filter: allOf(ofType('Land'), ofSupertype('Basic')),
        destination: { zone: 'battlefield' },
        optional: true,
      },
    ];
  }
  // Web of Inertia.
  if (
    body ===
      "that player may exile a card from their graveyard. if the player doesn't, creatures they control can't attack you this turn" &&
    watches(r, 'beginningOfCombat')
  )
    return [
      {
        op: 'eventPlayerMay',
        description: 'exile a card from your graveyard',
        needsGraveyardCard: true,
        then: [{ op: 'targetPlayerExilesFromGraveyard', target: 'eventPlayer' }],
        otherwise: [{ op: 'cantBeAttackedThisTurn' }],
      },
    ];
  return null;
}

/** What a creature's controller, rather than yours, decides about it. */
function controllerBodies(r: Reading): Result {
  const { body } = r;
  const CONTROLLER = { controllerOf: 'triggerObject' } as const;
  // Pandemonium.
  if (
    body ===
      "that creature's controller may have it deal damage equal to its power to any target of their choice" &&
    watches(r, 'enters') &&
    !r.heads.some(isSelf)
  )
    return [
      {
        op: 'eventPlayerMay',
        player: CONTROLLER,
        description: 'have the creature deal damage equal to its power to the target',
        then: [
          {
            op: 'dealDamage',
            target: slot(r, { kind: 'anyTarget', chosenByEventPlayer: true }),
            amount: { kind: 'powerOfTriggerObject' },
            source: 'triggerObject',
          },
        ],
      },
    ];
  // Expedited Inheritance.
  if (
    body ===
      'its controller may exile that many cards from the top of their library. they may play those cards until the end of their next turn' &&
    watches(r, 'dealtDamage')
  )
    return [
      {
        op: 'eventPlayerMay',
        player: CONTROLLER,
        description: 'exile that many cards from the top of your library',
        then: [{ op: 'playerExilesTopToPlay', player: CONTROLLER, count: DAMAGE }],
      },
    ];
  // Confusion in the Ranks.
  if (
    body ===
      'its controller chooses target permanent another player controls that shares a card type with it. exchange control of those permanents' &&
    watches(r, 'enters')
  )
    return [
      {
        op: 'exchangeSharingCardType',
        target: slot(r, {
          kind: 'permanent',
          chosenByEventPlayer: true,
          sharesCardTypeWithTriggerObject: true,
        }),
      },
    ];
  return null;
}

/** Your own artifacts and enchantments. */
function ownBodies(r: Reading): Result {
  const body = wordsOf(r);
  // Karmic Justice.
  if (body === 'you may destroy target permanent that opponent controls' && watches(r, 'destroyed'))
    return {
      optional: true,
      effects: [
        { op: 'destroy', target: slot(r, { kind: 'permanent', controller: 'eventPlayer' }) },
      ],
    };
  // Puca's Mischief.
  if (
    body ===
      'you may exchange control of target nonland permanent you control and target nonland permanent an opponent controls with equal or lesser mana value' &&
    watches(r, 'upkeep')
  ) {
    const first = slot(r, { kind: 'nonlandPermanent', controller: 'you' });
    const second = slot(r, {
      kind: 'nonlandPermanent',
      controller: 'opponent',
      relatedTo: { slot: first, how: 'manaValueAtMost' },
    });
    return { optional: true, effects: [{ op: 'exchangeControl', first, second }] };
  }
  // Puca's Covenant.
  if (
    body ===
      'you may return another target permanent card with mana value less than or equal to the number of counters on that creature from your graveyard to your hand' &&
    watches(r, 'dies') &&
    !r.heads.some(isSelf)
  )
    return {
      optional: true,
      targetsX: { kind: 'countersOnTriggerObject', counter: 'any' },
      effects: [
        {
          op: 'graveyardToHand',
          target: slot(r, {
            ...graveyardCardTarget('controller', {
              filter: allOf(PERMANENT_CARD, { kind: 'manaValueAtMostX' }),
            }),
            notTriggerObject: true,
          }),
        },
      ],
    };
  // Sentinel Tower.
  if (
    body ===
      '~ deals damage to any target equal to 1 plus the number of instant and sorcery spells cast before that spell this turn' &&
    watches(r, 'castsSpell')
  )
    return [
      {
        op: 'dealDamage',
        target: slot(r, { kind: 'anyTarget' }),
        amount: {
          kind: 'plus',
          of: { kind: 'spellsCastBeforeThisOne', filter: INSTANT_OR_SORCERY },
          n: 1,
        },
      },
    ];
  // Thran Turbine.
  if (
    body === "you may add {c}{c}. this mana can't be spent to cast spells" &&
    watches(r, 'upkeep')
  )
    return {
      optional: true,
      effects: [
        {
          op: 'addMana',
          amount: constant(2),
          colors: ['C'],
          restriction: {
            purposes: ['castSpell', 'activateAbility'],
            limitsSpellsOnly: true,
            filter: anyOf(),
            description: "This mana can't be spent to cast spells",
          },
        },
      ],
    };
  // Gatewatch Beacon.
  if (
    body === 'you may move a loyalty counter from ~ onto that planeswalker' &&
    watches(r, 'enters') &&
    !r.heads.some(isSelf)
  )
    return {
      optional: true,
      effects: [
        { op: 'moveCounters', from: 'source', to: 'triggerObject', counter: 'loyalty', count: 1 },
      ],
    };
  // Veilstone Amulet.
  if (
    body ===
      "creatures you control can't be the targets of spells or abilities your opponents control this turn" &&
    watches(r, 'castsSpell')
  )
    return [{ op: 'creaturesCantBeTargetedThisTurn' }];
  // Echoing Assault.
  if (
    body ===
      "choose target nontoken creature that's attacking that player. create a token that's a copy of that creature, except it's 1/1. the token enters tapped and attacking that player. sacrifice it at the beginning of the next end step" &&
    watches(r, 'attackDeclared')
  )
    return [
      {
        op: 'createTokenCopyOf',
        ref: slot(r, {
          kind: 'creature',
          inAttackGroup: true,
          filter: allOf(not(IS_TOKEN), { kind: 'combatRole', role: 'attacking' }),
        }),
        count: constant(1),
        powerOverride: 1,
        toughnessOverride: 1,
        tapped: true,
        attacking: true,
        attackedPlayer: true,
        sacrificeAt: 'endStep',
      },
    ] satisfies Effect[];
  // Saving Grace.
  if (
    body ===
      'all damage that would be dealt this turn to you and permanents you control is dealt to enchanted creature instead' &&
    watches(r, 'enters') &&
    every(r, isSelf)
  )
    return [{ op: 'redirectDamageThisTurn', target: 'attachedToSource', covers: YOURS }];
  return null;
}

/** "… enchanted player mills X cards, where X is the number of cards put into …" (Fraying Sanity). */
export function parseEnchantedPlayerMill(line: string): Head | null {
  const m = line.match(
    /^at the beginning of each end step, enchanted player (mills x cards, where x is the number of cards put into their graveyard from anywhere this turn\.?)$/,
  );
  return m === null
    ? null
    : {
        heads: [{ when: 'endStep', player: 'each', aboutEnchantedPlayer: true }],
        body: `that player ${m[1] as string}`,
      };
}

function millBody(r: Reading): Result {
  return r.body ===
    'that player mills x cards, where x is the number of cards put into their graveyard from anywhere this turn' &&
    every(r, (head) => 'aboutEnchantedPlayer' in head && head.aboutEnchantedPlayer === true)
    ? [
        {
          op: 'millTargetPlayer',
          target: 'eventPlayer',
          count: { kind: 'cardsIntoGraveyardThisTurn' },
        },
      ]
    : null;
}

export const RELIC_BODIES: readonly ((r: Reading) => Result)[] = [
  equipmentBodies,
  vehicleBodies,
  playerBodies,
  controllerBodies,
  ownBodies,
  millBody,
];
