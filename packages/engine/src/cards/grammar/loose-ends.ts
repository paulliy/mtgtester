/**
 * Single sentences no other card prints: counters you put on anything (All Will Be One), a Vehicle
 * that copies its crew (Mindlink Mech), an artifact that turns into its reward (The Irencrag), a
 * tax on blocking (War Cadence), and a handful of instants. Every reading covers the whole head,
 * body or text, or none of it.
 */
import type { ActivatedAbility, Effect, TargetSpec, TriggerHead } from '../ability';
import { SELF_SUBJECT } from '../ability';
import { not, ofColor, ofSupertype } from '../selector';
import { constant } from '../value';
import { emptyCost } from '../../mana/cost';

import type { EventHead } from './event-heads';
import type { Block } from './instant-blocks';
import type { Reading, Result } from './trigger-forms';
import { parseAmount } from './words';

const HEADS: readonly (readonly [RegExp, TriggerHead])[] = [
  // All Will Be One.
  [
    /^whenever you put one or more counters on a permanent or player, (.*)$/,
    { when: 'putsCounters', player: 'you' },
  ],
  // Mindlink Mech.
  [
    /^whenever (?:~|this vehicle) becomes crewed for the first time each turn, (.*)$/,
    { when: 'becomesCrewed', subject: SELF_SUBJECT, firstCrewThisTurn: true },
  ],
];

export function parseLooseHead(line: string): EventHead | null {
  for (const [pattern, head] of HEADS) {
    const match = line.match(pattern);
    if (match !== null) return { heads: [head], body: match[1] as string };
  }
  return null;
}

function looseBodies(r: Reading): Result {
  const { body } = r;
  if (
    /^~ deals that much damage to target opponent, creature an opponent controls, or planeswalker an opponent controls$/.test(
      body,
    ) &&
    r.heads.every(({ when }) => when === 'putsCounters')
  ) {
    // "Any target" would let it hit a battle, which the card doesn't name.
    r.targets.push({
      kind: 'anyTarget',
      controller: 'opponent',
      noBattles: true,
    });
    return [{ op: 'dealDamage', target: r.targets.length - 1, amount: { kind: 'damageDealt' } }];
  }
  const mech = body.match(
    /^until end of turn, ~ becomes a copy of target nonlegendary creature that crewed it this turn, except it's (\d+)\/(\d+), it's a vehicle artifact in addition to its other types, and it has flying$/,
  );
  if (mech !== null && r.heads.every(({ when }) => when === 'becomesCrewed')) {
    r.targets.push({
      kind: 'creature',
      filter: not(ofSupertype('Legendary')),
      crewedSource: true,
    });
    return [
      {
        op: 'becomeCopyOf',
        ref: r.targets.length - 1,
        untilEot: true,
        power: Number(mech[1]),
        toughness: Number(mech[2]),
        addTypes: ['Artifact'],
        addSubtypes: ['Vehicle'],
        addKeywords: ['flying'],
      },
    ];
  }
  // The Irencrag.
  const reward = body.match(
    /^you may have ~ become a legendary equipment artifact named (.+?)\. if you do, it gains equip \{(\d+)\} and "equipped creature gets \+(\d+)\/\+(\d+)" and loses all other abilities$/,
  );
  if (reward !== null) {
    const name = reward[1] as string;
    const at = r.card.oracleText.toLowerCase().indexOf(name);
    if (at < 0) return null;
    const equip: ActivatedAbility = {
      costs: [{ kind: 'mana', cost: { ...emptyCost(), generic: Number(reward[2]) } }],
      timing: 'sorcery',
      ability: {
        kind: 'activated',
        targets: [{ kind: 'creature', controller: 'you' }],
        effects: [{ op: 'attachSelfTo', target: 0 }],
        description: `Equip {${reward[2] as string}}`,
      },
    };
    return {
      optional: true,
      effects: [
        {
          op: 'changeCharacteristics',
          target: 'source',
          changes: [
            {
              op: {
                layer: 4,
                setTypes: ['Artifact'],
                setSubtypes: ['Equipment'],
                addSupertypes: ['Legendary'],
                setName: r.card.oracleText.slice(at, at + name.length),
              },
            },
            { op: { layer: 6, loseAllAbilities: true } },
            { op: { layer: 6, addActivatedAbility: equip } },
            {
              op: {
                layer: 6,
                addStaticEffect: {
                  affects: { kind: 'attachedToSource' },
                  op: {
                    layer: 7,
                    sublayer: 'd',
                    power: Number(reward[3]),
                    toughness: Number(reward[4]),
                  },
                },
              },
            },
          ],
          duration: 'permanent',
        },
      ],
    };
  }
  return null;
}

export const LOOSE_BODIES: readonly ((r: Reading) => Result)[] = [looseBodies];

const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' } as const;

export const LOOSE_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Reap.
  [
    /^return up to x target cards from your graveyard to your hand, where x is the number of (white|blue|black|red|green) permanents target opponent controls as you cast this spell$/,
    (m, slot) => {
      const opponent = slot({ kind: 'player', controller: 'opponent' });
      const cards = slot({
        kind: 'cardInGraveyard',
        count: { min: 0, max: Infinity },
        atMostControlledBy: {
          slot: opponent,
          selector: ofColor(COLORS[m[1] as keyof typeof COLORS]),
        },
      });
      return [{ op: 'graveyardToHandEachChosen', targetSlot: cards }];
    },
  ],
  // Spy Network.
  [
    /^look at target player's hand, the top card of that player's library, and any face-down creatures they control[.;] look at the top ([a-z]+) cards of your library, then put them back in any order$/,
    (m, slot) => {
      const count = parseAmount(m[1] as string);
      if (count === null) return null;
      const target = slot({ kind: 'player' });
      return [
        { op: 'lookAtHand', target },
        { op: 'lookAtTopCardOf', target },
        { op: 'lookAtFaceDownCreatures', target },
        { op: 'lookAtTopN', count, rest: 'topAnyOrder' },
      ];
    },
  ],
];

type ActivatedBlock = (
  match: RegExpMatchArray,
  slot: (spec: TargetSpec) => number,
) => Effect[] | null;

export const LOOSE_ACTIVATED: readonly (readonly [RegExp, ActivatedBlock])[] = [
  // Trenzalore Clocktower.
  [
    /^shuffle your (?:graveyard and hand|hand and graveyard) into your library, then draw ([a-z]+) cards$/,
    (m) => {
      const count = parseAmount(m[1] as string);
      return count === null
        ? null
        : [{ op: 'shuffleHandGraveyardIntoLibrary' }, { op: 'draw', count: constant(count) }];
    },
  ],
  // War Cadence.
  [
    /^this turn, creatures can't block unless their controller pays \{x\} for each blocking creature they control$/,
    () => [{ op: 'taxBlocksThisTurn', amount: { kind: 'xValue' } }],
  ],
];
