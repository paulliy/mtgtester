/**
 * Abilities of artifacts, enchantments and instants that few other cards share: Vehicles that open a
 * library (The Belligerent), a mirror that swaps creatures (Mirror of Life Trapping), lands that tap
 * each other (Mana Web), and instants about the next thing you do (Repeated Reverberation). Every
 * reading covers the whole head, body or text, or none of it.
 */
import type { Ability, Effect, KeywordAbility, TargetSpec, TriggerHead } from '../ability';
import { allOf, anyOf, CHOSEN_SUBTYPE, not, ofType, SELF, YOURS, type Selector } from '../selector';
import { graveyardCardTarget } from '../target-builders';
import { TREASURE } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Block } from './instant-blocks';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const PERMANENT_CARD = anyOf(
  ...['Artifact', 'Battle', 'Creature', 'Enchantment', 'Land', 'Planeswalker'].map(ofType),
);
const X: Value = { kind: 'xValue' };

export function parseLastHead(line: string): EventHead | null {
  // Mana Web.
  const web = line.match(/^whenever a land an opponent controls is tapped for mana, (.*)$/);
  return web === null
    ? null
    : {
        heads: [
          {
            when: 'becomesTapped',
            subject: {
              kind: 'permanent',
              selector: allOf(LAND, { kind: 'controller', who: 'opponents' }),
            },
            forMana: true,
          },
        ],
        body: web[1] as string,
      };
}

const every = (r: Reading, test: (head: TriggerHead) => boolean): boolean => r.heads.every(test);
const watches = (r: Reading, ...whens: TriggerHead['when'][]): boolean =>
  every(r, (head) => whens.includes(head.when));
const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;
const triggered = (effects: Effect[], description: string): Ability => ({
  kind: 'triggered',
  optional: false,
  targets: [],
  effects,
  description,
});

/** Equipment and Vehicles. */
function gearBodies(r: Reading): Result {
  const { body } = r;
  const attacks = watches(r, 'attacks') && every(r, isSelf);
  // Dream-Thief's Bandana.
  if (
    body ===
      'look at the top card of their library, then exile it face down. for as long as it remains exiled, you may play it, and mana of any type can be spent to cast that spell' &&
    watches(r, 'dealsCombatDamageToPlayer')
  )
    return [
      {
        op: 'exileFaceDownPlayable',
        library: 'eventPlayer',
        from: { look: 1, rest: 'bottomRandom' },
        castOnly: false,
        anyType: true,
      },
    ];
  // The Belligerent.
  if (
    body ===
      'create a treasure token. until end of turn, you may look at the top card of your library any time, and you may play lands and cast spells from the top of your library' &&
    attacks
  )
    return [
      { op: 'createToken', spec: TREASURE, count: constant(1) },
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [
          { kind: 'lookTopLibrary' },
          { kind: 'playFromZone', zone: 'libraryTop', filter: LAND },
          { kind: 'castFromZone', zone: 'libraryTop' },
        ],
      },
    ];
  // TARDIS. Planeswalking does nothing outside a Planechase game.
  if (body === 'the next spell you cast this turn has cascade and you may planeswalk' && attacks)
    return [
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [{ kind: 'spellsHaveCascade', nextMatchingSpell: true }],
      },
    ];
  // Smuggler's Buggy.
  if (
    /^you may cast the exiled card without paying its mana cost\. if you do, return (?:~|this vehicle) to its owner's hand$/.test(
      body,
    ) &&
    /^Hideaway \d/m.test(r.card.oracleText) &&
    watches(r, 'dealsCombatDamageToPlayer') &&
    every(r, isSelf)
  )
    return [
      {
        op: 'playExiledCardFree',
        castOnly: true,
        then: [{ op: 'returnToHand', target: 'source' }],
      },
    ];
  // Nazgûl Battle-Mace.
  const unless = body.match(
    /^put that card onto the battlefield under your control unless that player pays (\d+) life$/,
  );
  if (unless !== null && watches(r, 'sacrificed'))
    return [
      {
        op: 'eventPlayerMay',
        description: `pay ${unless[1] as string} life`,
        paysLife: Number(unless[1]),
        then: [],
        otherwise: [{ op: 'graveyardToBattlefield', target: 'triggerObject' }],
      },
    ];
  // Sting, Bilbo's Sword.
  if (
    /^put a hone counter on ~ for each creature target opponent controls\. attach (?:~|it) to up to one target creature you control$/.test(
      body,
    ) &&
    watches(r, 'enters') &&
    every(r, isSelf)
  ) {
    const opponent = slot(r, { kind: 'player', controller: 'opponent' });
    const targetSlot = slot(r, { kind: 'creature', controller: 'you', count: { min: 0, max: 1 } });
    return [
      {
        op: 'putCountersEach',
        selector: SELF,
        counter: 'hone',
        count: { kind: 'countPermanentsControlledByTarget', target: opponent, selector: CREATURE },
      },
      { op: 'attachSelfToChosen', targetSlot },
    ];
  }
  return null;
}

function enchantmentBodies(r: Reading): Result {
  const { body } = r;

  // Mirror of Life Trapping.
  if (
    /^exile it, then return all other permanent cards exiled with (?:~|this artifact) to the battlefield under their owners' control$/.test(
      body,
    ) &&
    watches(r, 'enters') &&
    !r.heads.some(isSelf)
  )
    return [
      { op: 'exileTargetWithSource', target: 'triggerObject' },
      { op: 'returnExiledWithSource', filter: PERMANENT_CARD, exceptTriggerObject: true },
    ];
  // Impulsive Maneuvers.
  if (
    body ===
      'flip a coin. on a win the next time that creature would deal combat damage this turn, it deals double that damage instead. on a lose the next time that creature would deal combat damage this turn, prevent that damage' &&
    watches(r, 'attacks')
  )
    return [
      {
        op: 'flipCoin',
        onWin: [{ op: 'gambleTriggerObject', won: true }],
        onLose: [{ op: 'gambleTriggerObject', won: false }],
      },
    ];
  // All-Out Assault.
  if (
    body ===
      'there is an additional combat phase after this phase followed by an additional main phase. when you next attack this turn, untap each creature you control' &&
    watches(r, 'enters')
  )
    return [
      { op: 'extraCombatPhase', additionalMain: true },
      {
        op: 'nextAttackThisTurn',
        ability: triggered(
          [{ op: 'untapEach', selector: allOf(CREATURE, YOURS) }],
          'Untap each creature you control.',
        ),
      },
    ];
  // From the Rubble.
  if (
    body ===
      'return target creature card of the chosen type from your graveyard to the battlefield with a finality counter on it' &&
    watches(r, 'endStep')
  )
    return [
      {
        op: 'graveyardToBattlefield',
        target: slot(
          r,
          graveyardCardTarget('controller', { filter: allOf(CREATURE, CHOSEN_SUBTYPE) }),
        ),
        withCounter: 'finality',
      },
    ];
  // The Ruinous Powers.
  if (
    body ===
      "choose an opponent at random. exile the top card of that player's library. until end of turn, you may play that card and you may spend mana as though it were mana of any color to cast it. when you cast a spell this way, its owner loses life equal to its mana value" &&
    watches(r, 'upkeep')
  )
    return [
      {
        op: 'exileRandomOpponentsTop',
        whenCast: {
          ...triggered(
            [{ op: 'loseLifeTarget', target: 'eventPlayer', amount: { kind: 'spellManaValue' } }],
            "The spell's owner loses life equal to its mana value.",
          ),
          trigger: { when: 'castsSpell', caster: 'you' },
        },
      },
    ];
  // Mana Web.
  if (
    body ===
      'tap all lands that player controls that could produce any type of mana that land could produce' &&
    watches(r, 'becomesTapped')
  )
    return [{ op: 'tapLandsSharingMana' }];
  // Concerted Effort.
  const shared = body.match(
    /^creatures you control share ([a-z, ]+) until end of turn with a creature you control$/,
  );
  if (shared !== null && watches(r, 'upkeep')) {
    const words = (shared[1] as string).split(/, and |, /);
    const SIMPLE: readonly KeywordAbility[] = [
      'flying',
      'fear',
      'first strike',
      'double strike',
      'trample',
      'vigilance',
    ];
    const keywords = SIMPLE.filter((keyword) => words.includes(keyword));
    if (
      words.length !== keywords.length + 2 ||
      !words.includes('landwalk') ||
      !words.includes('protection')
    )
      return null;
    return [
      {
        op: 'creaturesShareKeywords',
        keywords,
        landwalk: true,
        protection: true,
      },
    ];
  }
  return null;
}

export const LAST_BODIES: readonly ((r: Reading) => Result)[] = [gearBodies, enchantmentBodies];

const INSTANT = ofType('Instant');
const SORCERY = ofType('Sorcery');

export const LAST_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Repeated Reverberation.
  [
    /^when you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn, copy that spell or ability twice[.;] you may choose new targets for the copies$/,
    () => [
      {
        op: 'nextCastThisTurn',
        filter: anyOf(INSTANT, SORCERY),
        orLoyaltyAbility: true,
        ability: triggered(
          [
            { op: 'copyCastSpell', times: constant(2) },
            { op: 'copyActivatedAbility', copies: 2 },
          ],
          'Copy that spell or ability twice. You may choose new targets for the copies.',
        ),
      },
    ],
  ],
  // Hellish Rebuke.
  [
    /^until end of turn, permanents your opponents control gain "when this permanent deals damage to the player who cast ~, sacrifice this permanent\. you lose (\d+) life\.?"$/,
    (m) => [
      {
        op: 'opposingPermanentsGainAgainstYou',
        ability: {
          ...triggered(
            [
              { op: 'sacrifice', target: 'source' },
              { op: 'loseLife', amount: constant(Number(m[1])) },
            ],
            `When this permanent deals damage to the player who cast the spell, sacrifice this permanent. You lose ${m[1] as string} life.`,
          ),
          trigger: { when: 'dealsDamageToPlayer', subject: { kind: 'self' } },
        },
      },
    ],
  ],
  // Duelist's Flame.
  [
    /^until end of turn, target blocked creature you control gets \+x\/\+0 and gains trample and "whenever this creature deals combat damage to a player, look at that many cards from the top of your library\. exile up to one nonland card from among them and put the rest on the bottom of your library in a random order\. you may cast the exiled card without paying its mana cost\.?"$/,
    (_m, pick) => {
      const target = pick({
        kind: 'creature',
        controller: 'you',
        filter: { kind: 'combatRole', role: 'blocked' },
      });
      return [
        { op: 'pumpUntilEot', target, power: X, toughness: 0 },
        { op: 'grantKeywordUntilEot', target, keyword: 'trample' },
        {
          op: 'grantAbilityUntilEot',
          target,
          ability: {
            ...triggered(
              [
                {
                  op: 'exileOneOfTopThenMayCast',
                  count: { kind: 'damageDealt' },
                  filter: not(LAND),
                },
              ],
              'Look at that many cards from the top of your library. Exile up to one nonland card from among them and put the rest on the bottom of your library in a random order. You may cast the exiled card without paying its mana cost.',
            ),
            trigger: { when: 'dealsCombatDamageToPlayer', subject: { kind: 'self' } },
          },
        },
      ];
    },
  ],
];
