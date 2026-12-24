/**
 * The dungeon cards (CR 309): their rooms, the arrows between them, and each room ability.
 *
 * A dungeon is not part of any deck, so it is never interpreted from a card pin. The printed room
 * texts are kept here next to the effects written for them, and `dungeons-initiative.test.ts`
 * compares the texts with the pinned Oracle text and the effects with what the grammar reads.
 */
import type { Color } from '@mtg/shared';
import type { Ability, Effect, TargetSpec, TokenSpec } from './ability';
import { anyOf, ofType } from './selector';
import { creatureToken, SKELETON_4_1_BLACK_MENACE, TREASURE } from './tokens';
import type { Value } from './value';

export interface DungeonRoom {
  /** Flavor text to the rules (CR 309.4b), but it is how players name where they are. */
  name: string;
  /** The effect as printed; the trigger condition is not (CR 309.4c). */
  text: string;
  targets: TargetSpec[];
  effects: Effect[];
  /** The rooms its arrows point to; none from the bottommost room. */
  leadsTo: string[];
}

export interface Dungeon {
  name: string;
  /** "You can't enter this dungeon unless you 'venture into Undercity.'" */
  onlyByName?: true;
  /** Topmost room first. */
  rooms: DungeonRoom[];
}

const n = (value: number): Value => ({ kind: 'const', n: value });
const CREATURE: TargetSpec[] = [{ kind: 'creature' }];

const room = (
  name: string,
  text: string,
  leadsTo: string[],
  effects: Effect[],
  targets: TargetSpec[] = [],
): DungeonRoom => ({ name, text, targets, effects, leadsTo });

const token = (subtype: string, color: Color): TokenSpec =>
  creatureToken({
    name: subtype,
    subtypes: [subtype],
    colors: [color],
    power: 1,
    toughness: 1,
  });

const treasure: Effect = { op: 'createToken', spec: TREASURE, count: n(1) };

export const LOST_MINE_OF_PHANDELVER: Dungeon = {
  name: 'Lost Mine of Phandelver',
  rooms: [
    room('Cave Entrance', 'Scry 1.', ['Goblin Lair', 'Mine Tunnels'], [{ op: 'scry', count: 1 }]),
    room(
      'Goblin Lair',
      'Create a 1/1 red Goblin creature token.',
      ['Storeroom', 'Dark Pool'],
      [{ op: 'createToken', spec: token('Goblin', 'R'), count: n(1) }],
    ),
    room('Mine Tunnels', 'Create a Treasure token.', ['Dark Pool', 'Fungi Cavern'], [treasure]),
    room(
      'Storeroom',
      'Put a +1/+1 counter on target creature.',
      ['Temple of Dumathoin'],
      [{ op: 'putCounters', target: 0, counter: '+1/+1', count: 1 }],
      CREATURE,
    ),
    room(
      'Dark Pool',
      'Each opponent loses 1 life and you gain 1 life.',
      ['Temple of Dumathoin'],
      [
        { op: 'eachOpponentLosesLife', amount: 1 },
        { op: 'gainLife', amount: n(1) },
      ],
    ),
    room(
      'Fungi Cavern',
      'Target creature gets -4/-0 until your next turn.',
      ['Temple of Dumathoin'],
      [
        {
          op: 'changeCharacteristics',
          target: 0,
          changes: [{ op: { layer: 7, sublayer: 'd', power: -4, toughness: 0 } }],
          duration: 'untilYourNextTurn',
        },
      ],
      CREATURE,
    ),
    room('Temple of Dumathoin', 'Draw a card.', [], [{ op: 'draw', count: n(1) }]),
  ],
};

export const DUNGEON_OF_THE_MAD_MAGE: Dungeon = {
  name: 'Dungeon of the Mad Mage',
  rooms: [
    room(
      'Yawning Portal',
      'You gain 1 life.',
      ['Dungeon Level'],
      [{ op: 'gainLife', amount: n(1) }],
    ),
    room(
      'Dungeon Level',
      'Scry 1.',
      ['Goblin Bazaar', 'Twisted Caverns'],
      [{ op: 'scry', count: 1 }],
    ),
    room('Goblin Bazaar', 'Create a Treasure token.', ['Lost Level'], [treasure]),
    room(
      'Twisted Caverns',
      "Target creature can't attack until your next turn.",
      ['Lost Level'],
      [
        {
          op: 'addAttackRequirement',
          target: 0,
          requirements: [],
          cantAttack: 'anyone',
          duration: 'untilYourNextTurn',
        },
      ],
      CREATURE,
    ),
    room(
      'Lost Level',
      'Scry 2.',
      ['Runestone Caverns', "Muiral's Graveyard"],
      [{ op: 'scry', count: 2 }],
    ),
    room(
      'Runestone Caverns',
      'Exile the top two cards of your library. You may play them.',
      ['Deep Mines'],
      [{ op: 'exileTopNPlayableUntilEot', count: n(2), whileExiled: true }],
    ),
    room(
      "Muiral's Graveyard",
      'Create two 1/1 black Skeleton creature tokens.',
      ['Deep Mines'],
      [{ op: 'createToken', spec: token('Skeleton', 'B'), count: n(2) }],
    ),
    room('Deep Mines', 'Scry 3.', ["Mad Wizard's Lair"], [{ op: 'scry', count: 3 }]),
    room(
      "Mad Wizard's Lair",
      'Draw three cards and reveal them. You may cast one of them without paying its mana cost.',
      [],
      [{ op: 'drawRevealCastOneFree', count: 3 }],
    ),
  ],
};

export const TOMB_OF_ANNIHILATION: Dungeon = {
  name: 'Tomb of Annihilation',
  rooms: [
    room(
      'Trapped Entry',
      'Each player loses 1 life.',
      ['Veils of Fear', 'Oubliette'],
      [{ op: 'eachPlayerLosesLife', amount: n(1) }],
    ),
    room(
      'Veils of Fear',
      'Each player loses 2 life unless they discard a card.',
      ['Sandfall Cell'],
      [{ op: 'playersMayAvoid', everyone: true, ways: [{ how: 'discard' }], loses: n(2) }],
    ),
    room(
      'Sandfall Cell',
      'Each player loses 2 life unless they sacrifice a creature, artifact, or land of their choice.',
      ['Cradle of the Death God'],
      [
        {
          op: 'playersMayAvoid',
          everyone: true,
          ways: [
            {
              how: 'sacrifice',
              filter: anyOf(ofType('Creature'), ofType('Artifact'), ofType('Land')),
            },
          ],
          loses: n(2),
        },
      ],
    ),
    room(
      'Oubliette',
      'Discard a card and sacrifice a creature, an artifact, and a land.',
      ['Cradle of the Death God'],
      [
        { op: 'discard', count: 1 },
        { op: 'sacrificeOneThen', selector: ofType('Creature'), then: [] },
        { op: 'sacrificeOneThen', selector: ofType('Artifact'), then: [] },
        { op: 'sacrificeOneThen', selector: ofType('Land'), then: [] },
      ],
    ),
    room(
      'Cradle of the Death God',
      'Create The Atropal, a legendary 4/4 black God Horror creature token with deathtouch.',
      [],
      [
        {
          op: 'createToken',
          spec: creatureToken({
            name: 'The Atropal',
            subtypes: ['God', 'Horror'],
            colors: ['B'],
            power: 4,
            toughness: 4,
            keywords: ['deathtouch'],
            legendary: true,
          }),
          count: n(1),
        },
      ],
    ),
  ],
};

export const UNDERCITY: Dungeon = {
  name: 'Undercity',
  onlyByName: true,
  rooms: [
    room(
      'Secret Entrance',
      'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.',
      ['Forge', 'Lost Well'],
      [
        {
          op: 'searchLibrary',
          filter: { kind: 'allOf', of: [{ kind: 'supertype', value: 'Basic' }, ofType('Land')] },
          destinations: [{ zone: 'hand' }],
          reveal: true,
        },
        { op: 'shuffle' },
      ],
    ),
    room(
      'Forge',
      'Put two +1/+1 counters on target creature.',
      ['Trap!', 'Arena'],
      [{ op: 'putCounters', target: 0, counter: '+1/+1', count: 2 }],
      CREATURE,
    ),
    room('Lost Well', 'Scry 2.', ['Arena', 'Stash'], [{ op: 'scry', count: 2 }]),
    room(
      'Trap!',
      'Target player loses 5 life.',
      ['Archives'],
      [{ op: 'loseLifeTarget', target: 0, amount: n(5) }],
      [{ kind: 'player' }],
    ),
    room(
      'Arena',
      'Goad target creature.',
      ['Archives', 'Catacombs'],
      [{ op: 'goad', target: 0 }],
      CREATURE,
    ),
    room('Stash', 'Create a Treasure token.', ['Catacombs'], [treasure]),
    room('Archives', 'Draw a card.', ['Throne of the Dead Three'], [{ op: 'draw', count: n(1) }]),
    room(
      'Catacombs',
      'Create a 4/1 black Skeleton creature token with menace.',
      ['Throne of the Dead Three'],
      [
        {
          op: 'createToken',
          spec: SKELETON_4_1_BLACK_MENACE,
          count: n(1),
        },
      ],
    ),
    room(
      'Throne of the Dead Three',
      'Reveal the top ten cards of your library. Put a creature card from among them onto the battlefield with three +1/+1 counters on it. It gains hexproof until your next turn. Then shuffle.',
      [],
      [
        {
          op: 'revealTopPutOntoBattlefield',
          count: 10,
          filter: ofType('Creature'),
          withCounters: { '+1/+1': 3 },
          keywordUntilYourNextTurn: 'hexproof',
        },
        { op: 'shuffle' },
      ],
    ),
  ],
};

export const DUNGEONS: readonly Dungeon[] = [
  LOST_MINE_OF_PHANDELVER,
  DUNGEON_OF_THE_MAD_MAGE,
  TOMB_OF_ANNIHILATION,
  UNDERCITY,
];

/** "When you move your venture marker into this room, [effect]" (CR 309.4c). */
export function roomAbility(entered: DungeonRoom): Ability {
  return {
    kind: 'triggered',
    targets: entered.targets,
    effects: entered.effects,
    description: `${entered.name}: ${entered.text}`,
  };
}
