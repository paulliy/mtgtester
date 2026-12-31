/**
 * More one-off sorceries read as one procedure (see `sorcery-acts.ts`): cards exiled to be cast
 * later in the turn or at once, graveyards emptied onto the battlefield, and a board taken, copied
 * or burned at a price. Each reading covers all of its sentences, or none of them.
 */
import type { CharacteristicChange, Effect } from '../ability';
import { allOf, anyOf, not, ofSubtype, ofType, YOURS, type Selector } from '../selector';
import { ELDRAZI_SPAWN_0_1 } from '../tokens';
import { constant, type Value } from '../value';

import type { Act } from './sorcery-acts';

const CREATURE = ofType('Creature');
const ARTIFACT = ofType('Artifact');
const ENCHANTMENT = ofType('Enchantment');
const LAND = ofType('Land');
const PLANESWALKER = ofType('Planeswalker');
const X: Value = { kind: 'xValue' };
const UP_TO_X: Selector = { kind: 'manaValueAtMostX' };

/** "Becomes a P/T creature in addition to its other types". */
const alsoCreature = (n: number): CharacteristicChange[] => [
  { op: { layer: 4, addTypes: ['Creature'] } },
  { op: { layer: 7, sublayer: 'b', power: constant(n), toughness: constant(n) } },
];

/** The first effects, then the rest, or nothing when any part can't be read. */
const all = (...parts: (Effect[] | null)[]): Effect[] | null =>
  parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);

const SPEND_ANY = 'and mana of any type can be spent to cast them';

/** Sentences joined with "; ", in lower case, as `sorcery-acts.ts` describes. */
export const SORCERY_DEEDS: readonly Act[] = [
  // --- Cards exiled to be played or cast ---
  [
    'exile the top three cards of your library; you may play those cards this turn; at the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create a 0/1 colorless eldrazi spawn creature token for each card put into your graveyard this way; those tokens have "sacrifice this token: add \\{c\\}."',
    () => [
      {
        op: 'exileTopsForPlay',
        count: constant(3),
        playUntil: 'endOfTurn',
        leftoverToken: ELDRAZI_SPAWN_0_1,
      },
    ],
  ],
  [
    'shuffle your library; then exile the top card of your library; until end of turn, you may play that card without paying its mana cost',
    () => [
      { op: 'shuffle' },
      {
        op: 'exileTopsForPlay',
        count: constant(1),
        playUntil: 'endOfTurn',
        free: true,
      },
    ],
  ],
  [
    'each opponent exiles cards from the top of their library until they have exiled cards with total mana value (?<total>\\d+) or greater this way; until end of turn, you may cast cards exiled this way without paying their mana costs',
    ({ groups }) => [
      {
        op: 'exileTopsForPlay',
        fromEachOpponent: true,
        totalReaches: Number(groups['total']),
        playUntil: 'endOfTurn',
        free: true,
        castOnly: true,
      },
    ],
  ],
  [
    'target opponent exiles cards from the top of their library until they exile a nonland card; until end of turn, you may cast that card without paying its mana cost',
    ({ alloc }) => [
      {
        op: 'exileTopsForPlay',
        target: alloc('player', undefined, 'opponent'),
        untilNonland: true,
        playUntil: 'endOfTurn',
        free: true,
        castOnly: true,
      },
    ],
  ],
  [
    'exile the top card of your library; during your next turn, you may play that card',
    () => [{ op: 'exileTopsForPlay', count: constant(1), playUntil: 'yourNextTurn' }],
  ],
  [
    `exile all opponents' graveyards; you may cast spells from among those cards this turn, ${SPEND_ANY}; at the beginning of the next end step, if any of those cards remain exiled, return them to their owners' graveyards`,
    () => [{ op: 'exileGraveyardsToCast' }],
  ],
  [
    `exile all creature cards from target player's graveyard; you may cast spells from among those cards for as long as they remain exiled, ${SPEND_ANY}`,
    ({ alloc }) => [
      {
        op: 'exileGraveyardsToCast',
        target: alloc('player'),
        filter: CREATURE,
        stays: true,
      },
    ],
  ],
  [
    'each opponent faces a villainous choice — they exile cards from the top of their library until they exile a nonland card, then you may cast that card without paying its mana cost, or that player exiles the top four cards of their library and ~ deals damage equal to the total mana value of those exiled cards to that player',
    () => [{ op: 'castOrBurnChoice', count: 4 }],
  ],
  [
    'exile the top four cards of your library in a face-down pile, then exile the top four cards of your library in a face-up pile; an opponent chooses one of those piles; put that pile into your graveyard; look at the cards in the other pile; you may cast a spell from among them without paying its mana cost; put the rest into your hand',
    () => [{ op: 'castFromUnchosenPile', count: 4 }],
  ],
  [
    'exile the top five cards of your library; an opponent separates those cards into two piles; you may play lands and cast spells from one of those piles; if you cast a spell this way, you cast it without paying its mana cost',
    () => [{ op: 'playFromOnePile', count: 5 }],
  ],
  [
    "choose any number of target creatures, planeswalkers, and/or players; for each of them, exile the top card of your library, then ~ deals damage equal to that card's mana value to that permanent or player; you may play the exiled cards until the end of your next turn",
    ({ slot }) => {
      const targetSlot = slot('anyTarget', { min: 0, max: Infinity });
      return targetSlot === null ? null : [{ op: 'exileTopPerTarget', targetSlot }];
    },
  ],
  [
    'look at the top three cards of your library; you may exile a nonland card from among them; if you do, it becomes plotted; put the rest into your hand',
    () => [{ op: 'plotOneOfTop', count: 3 }],
  ],
  [
    "exile target instant or sorcery card from your graveyard; creatures you control get \\+x/\\+0 until end of turn, where x is that card's mana value; whenever a creature you control deals combat damage to a player this turn, copy the exiled card; you may cast the copy without paying its mana cost",
    ({ alloc, sentence }) => {
      const target = alloc('cardInGraveyard', anyOf(ofType('Instant'), ofType('Sorcery')));
      const [watch] =
        sentence(
          'whenever a creature you control deals combat damage to a player this turn, draw a card',
        ) ?? [];
      const whenDamage = watch?.op === 'thisTurnAbility' ? watch.abilities[0] : undefined;
      return whenDamage === undefined
        ? null
        : [
            {
              op: 'copyExiledOnDamage',
              target,
              whenDamage: {
                ...whenDamage,
                description:
                  'Whenever a creature you control deals combat damage to a player this turn, copy the exiled card. You may cast the copy without paying its mana cost.',
              },
            },
          ];
    },
  ],
  // --- Graveyards and libraries onto the battlefield ---
  [
    'return up to x target artifact and/or non-aura enchantment cards each with mana value x or less from your graveyard to the battlefield; if x is 6 or more, those permanents are 4/4 creatures in addition to their other types',
    ({ slot }) => {
      const targetSlot = slot(
        'cardInGraveyard',
        { min: 0, max: Infinity },
        undefined,
        allOf(anyOf(ARTIFACT, allOf(ENCHANTMENT, not(ofSubtype('Aura')))), UP_TO_X),
        { xTargets: 'upTo' },
      );
      return targetSlot === null
        ? null
        : [
            {
              op: 'conditionalEffect',
              condition: { kind: 'announcedXAtLeast', n: 6 },
              then: [{ op: 'reanimateEachChosen', targetSlot, becomes: alsoCreature(4) }],
              else: [{ op: 'reanimateEachChosen', targetSlot }],
            },
          ];
    },
  ],
  [
    'return target creature card from your graveyard to the battlefield, then return up to two target aura and/or equipment cards from your graveyard to the battlefield attached to that creature',
    ({ alloc, slot }) => {
      const target = alloc('cardInGraveyard', CREATURE);
      const targetSlot = slot(
        'cardInGraveyard',
        { min: 0, max: 2 },
        undefined,
        anyOf(ofSubtype('Aura'), ofSubtype('Equipment')),
      );
      return targetSlot === null ? null : [{ op: 'returnThenAttach', target, targetSlot }];
    },
  ],
  [
    "choose up to one target artifact or creature card in your graveyard; you get \\{e\\}\\{e\\} ?; then you may pay an amount of \\{e\\} equal to that card's mana value; if you do, return it from your graveyard to the battlefield",
    ({ slot }) => {
      const targetSlot = slot(
        'cardInGraveyard',
        { min: 0, max: 1 },
        undefined,
        anyOf(ARTIFACT, CREATURE),
      );
      return targetSlot === null
        ? null
        : [
            { op: 'gainEnergy', amount: constant(2) },
            { op: 'payEnergyToReturn', targetSlot },
          ];
    },
  ],
  [
    'choose any number of target creature and/or planeswalker cards in graveyards; ~ deals damage to you equal to the total mana value of those cards; put them onto the battlefield under your control',
    ({ slot }) => {
      const targetSlot = slot(
        'cardInGraveyard',
        { min: 0, max: Infinity },
        undefined,
        anyOf(CREATURE, PLANESWALKER),
        { graveyardOwnerScope: 'any' },
      );
      return targetSlot === null
        ? null
        : [
            { op: 'damageYouByManaValues', targetSlot },
            { op: 'reanimateEachChosen', targetSlot },
          ];
    },
  ],
  [
    'return up to two target creature cards with total mana value 3 or less from your graveyard to the battlefield; put a deathtouch counter on either of them; then put a menace counter on either of them',
    ({ slot }) => {
      const targetSlot = slot('cardInGraveyard', { min: 0, max: 2 }, undefined, CREATURE, {
        totalManaValueAtMost: 3,
      });
      return targetSlot === null
        ? null
        : [{ op: 'returnWithSharedCounters', targetSlot, counters: ['deathtouch', 'menace'] }];
    },
  ],
  [
    'return from your graveyard to the battlefield any number of target creature cards that each have a different mana value x or less',
    ({ slot }) => {
      const targetSlot = slot(
        'cardInGraveyard',
        { min: 0, max: Infinity },
        undefined,
        allOf(CREATURE, UP_TO_X),
        { differentManaValues: true },
      );
      return targetSlot === null ? null : [{ op: 'reanimateEachChosen', targetSlot }];
    },
  ],
  [
    "return target artifact card from your graveyard to the battlefield; if it's a vehicle, it becomes an artifact creature",
    ({ alloc }) => {
      const target = alloc('cardInGraveyard', ARTIFACT);
      return [
        { op: 'graveyardToBattlefield', target },
        {
          op: 'conditionalEffect',
          condition: { kind: 'targetWas', target, selector: ofSubtype('Vehicle') },
          then: [
            {
              op: 'changeCharacteristics',
              target,
              changes: [{ op: { layer: 4, addTypes: ['Artifact', 'Creature'] } }],
              duration: 'permanent',
            },
          ],
          else: [],
        },
      ];
    },
  ],
  [
    'return x cards at random from your graveyard to your hand; (?<exile>exile ~)',
    ({ groups, sentence }) =>
      all(
        [{ op: 'returnRandomFromGraveyard', filter: allOf(), count: X, to: 'hand' }],
        sentence(groups['exile'] as string),
      ),
  ],
  [
    'reveal the top six cards of your library; you may put up to one land card from among them onto the battlefield tapped and up to one elf card from among them into your hand; put the rest on the bottom of your library in a random order',
    () => [{ op: 'landAndKindFromTop', count: 6, kinds: [ofSubtype('Elf')] }],
  ],
  [
    'look at the top seven cards of your library; you may put a creature card from among them onto the battlefield; if that card has mana value 3 or less, it enters with three additional \\+1/\\+1 counters on it; put the rest on the bottom of your library in a random order',
    () => [{ op: 'putCreatureWithBonus', count: 7, bonusUpTo: 3, counterCount: 3 }],
  ],
  [
    "search your library for an equipment or vehicle card, put that card onto the battlefield, then shuffle; if it has mana value less than the sacrificed permanent's mana value, scry 2",
    () => [
      {
        op: 'searchThenIfCheaper',
        filter: anyOf(ofSubtype('Equipment'), ofSubtype('Vehicle')),
        than: { kind: 'sacrificedManaValue' },
        then: [{ op: 'scry', count: constant(2) }],
      },
    ],
  ],
  [
    "search your library for a basic land card, put it onto the battlefield tapped, then shuffle; that land becomes a 0/0 green and blue fractal creature that's still a land; put a \\+1/\\+1 counter on it for each land you had enter the battlefield under your control this turn",
    () => [
      {
        op: 'searchBasicToAnimate',
        changes: [
          { op: { layer: 4, addTypes: ['Creature'], addSubtypes: ['Fractal'] } },
          { op: { layer: 5, setColors: ['G', 'U'] } },
          { op: { layer: 7, sublayer: 'b', power: constant(0), toughness: constant(0) } },
        ],
        plusCounters: {
          kind: 'turnHistoryCount',
          event: 'entered',
          selector: LAND,
          who: 'yourControl',
        },
      },
    ],
  ],
  [
    "search your library for up to four basic land cards and reveal them; put one of them onto the battlefield tapped under an opponent's control if the \\{3\\}\\{g\\} cost was paid; put two of them onto the battlefield tapped under your control and the rest into your hand; then shuffle",
    () => [
      {
        op: 'conditionalEffect',
        condition: { kind: 'alternativeCostPaid' },
        then: [{ op: 'splitFoundBasics', count: 4, yours: 2, oneTheirs: true }],
        else: [{ op: 'splitFoundBasics', count: 4, yours: 2 }],
      },
    ],
  ],
  [
    "if the \\{2\\}\\{u\\} cost was paid, you draw three cards, then an opponent creates two treasure tokens and they scry 2; if that cost wasn't paid, you draw x cards",
    ({ sentence }) => {
      const gift = all(sentence('create two treasure tokens'), sentence('scry 2'));
      return gift === null
        ? null
        : [
            {
              op: 'conditionalEffect',
              condition: { kind: 'alternativeCostPaid' },
              then: [
                { op: 'draw', count: constant(3) },
                { op: 'chosenOpponentDoes', then: gift },
              ],
              else: [{ op: 'draw', count: X }],
            },
          ];
    },
  ],
  [
    'destroy x target artifacts and/or creatures; for each permanent destroyed this way, its controller reveals cards from the top of their library until an artifact or creature card is revealed and exiles that card; those players put the exiled cards onto the battlefield, then shuffle',
    ({ slot }) => {
      const targetSlot = slot(
        'permanent',
        { min: 0, max: Infinity },
        undefined,
        anyOf(ARTIFACT, CREATURE),
        { xTargets: 'exactly' },
      );
      return targetSlot === null
        ? null
        : [{ op: 'destroyThenReveal', targetSlot, until: anyOf(ARTIFACT, CREATURE) }];
    },
  ],
  // --- Costs that matter ---
  [
    "draw two cards; if the discarded card wasn't a land card, (?<burn>~ deals 2 damage to each opponent)",
    ({ groups, sentence }) => {
      const burn = sentence(groups['burn'] as string);
      return burn === null
        ? null
        : [
            { op: 'draw', count: constant(2) },
            {
              op: 'conditionalEffect',
              condition: { kind: 'not', of: { kind: 'costObjectMatches', selector: LAND } },
              then: burn,
              else: [],
            },
          ];
    },
  ],
  [
    "add x mana of any one color, where x is 1 plus the sacrificed creature's mana value; spend this mana only to cast creature spells",
    () => [
      {
        op: 'addMana',
        amount: { kind: 'plus', of: { kind: 'sacrificedManaValue' }, n: 1 },
        colors: 'any',
        oneColor: true,
        restriction: {
          purposes: ['castSpell'],
          filter: CREATURE,
          description: 'Spend this mana only to cast creature spells',
        },
      },
    ],
  ],
  [
    'add seven \\{r\\}; you can cast only one more spell this turn',
    () => [
      {
        op: 'addMana',
        amount: constant(7),
        colors: [],
        fixedSymbols: ['R', 'R', 'R', 'R', 'R', 'R', 'R'],
      },
      { op: 'limitSpellsThisTurn', moreSpells: 1 },
    ],
  ],
  [
    'you get \\{e\\} ?, then you may pay one or more \\{e\\}; if you do, each creature you control with power equal to the amount of \\{e\\} paid this way gains indestructible until end of turn',
    () => [{ op: 'gainEnergy', amount: constant(1) }, { op: 'payEnergyToSpare' }],
  ],
  [
    'you get x \\{e\\} ?, then you may pay any amount of \\{e\\}; destroy each artifact, creature, and enchantment with mana value less than or equal to the amount of \\{e\\} paid this way',
    () => [
      { op: 'gainEnergy', amount: X },
      { op: 'payEnergyToDestroy', selector: anyOf(ARTIFACT, CREATURE, ENCHANTMENT) },
    ],
  ],
  [
    '(?<tap>tap all creatures target player controls); you may pay any amount of \\{e\\}; if you do, choose up to that many creatures tapped this way; put a stun counter on each of them',
    ({ groups, sentence }) => {
      const tapThem = sentence(groups['tap'] as string);
      return tapThem === null ? null : [{ op: 'tapThenStunForEnergy', tapThem }];
    },
  ],
  [
    'starting with you, each player may pay any amount of mana; each player creates x (?<token>1/1 white soldier creature tokens), where x is the total amount of mana paid this way',
    ({ groups, sentence }) => {
      const [only] = sentence(`create two ${groups['token'] as string}`) ?? [];
      return only?.op === 'createToken'
        ? [
            {
              op: 'joinForces',
              then: [
                { op: 'eachOpponentCreatesTokens', spec: only.spec, count: X, includeYou: true },
              ],
            },
          ]
        : null;
    },
  ],
  [
    'sacrifice x lands; for each land sacrificed this way, draw a card; you may play x additional lands this turn; lands you control enter tapped this turn',
    () => [
      { op: 'sacrificeLandsForCards', count: X },
      { op: 'additionalLandPlaysThisTurn', count: X },
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [{ kind: 'otherPermanentsEnterTapped', filter: allOf(LAND, YOURS) }],
      },
    ],
  ],
  // --- The board ---
  [
    'destroy up to one target artifact, enchantment, or tapped creature; then if you control an artifact and an enchantment, (?<make>create a 2/2 white samurai creature token with vigilance)',
    ({ groups, slot, sentence }) => {
      const targetSlot = slot(
        'permanent',
        { min: 0, max: 1 },
        undefined,
        anyOf(ARTIFACT, ENCHANTMENT, allOf(CREATURE, { kind: 'tapped' })),
      );
      const then = sentence(groups['make'] as string);
      const control = (selector: Selector) =>
        ({ kind: 'countPermanents', selector, scope: 'you', cmp: '>=', n: 1 }) as const;
      return targetSlot === null || then === null
        ? null
        : [
            { op: 'destroyEachChosen', targetSlot },
            {
              op: 'conditionalEffect',
              condition: { kind: 'allOf', of: [control(ARTIFACT), control(ENCHANTMENT)] },
              then,
              else: [],
            },
          ];
    },
  ],
  [
    "after the second main phase this turn, there's an additional combat phase followed by an additional main phase; at the beginning of that combat, untap all creatures that attacked this turn",
    () => [{ op: 'combatAfterSecondMain' }],
  ],
  [
    'choose two target creatures; untap them; put two \\+1/\\+1 counters on each of them; they gain vigilance, indestructible, and haste until end of turn; after this main phase, there is an additional combat phase; only the chosen creatures can attack during that combat phase',
    ({ slot }) => {
      const targetSlot = slot('creature', { min: 2, max: 2 });
      return targetSlot === null
        ? null
        : [
            { op: 'untapEachChosen', targetSlot },
            { op: 'putCountersEachChosen', targetSlot, counter: '+1/+1', count: constant(2) },
            ...(['vigilance', 'indestructible', 'haste'] as const).map((keyword) => ({
              op: 'grantKeywordEachChosenUntilEot' as const,
              targetSlot,
              keyword,
            })),
            { op: 'combatForChosen', targetSlot },
          ];
    },
  ],
  [
    "gain control of all creatures target opponent controls until end of turn; untap those creatures; they gain haste until end of turn; you can't attack that player this turn; you can't sacrifice those creatures this turn",
    ({ alloc }) => [{ op: 'borrowAllCreatures', target: alloc('player', undefined, 'opponent') }],
  ],
  [
    "damage can't be prevented this turn; if a source you control would deal damage this turn to an opponent or a permanent an opponent controls, it deals triple that damage instead",
    () => [
      { op: 'damageCantBePreventedThisTurn' },
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [
          { kind: 'damageReplacement', sourceFilter: YOURS, recipient: 'opponents', factor: 3 },
        ],
      },
    ],
  ],
  [
    'exchange control of two target permanents that share a permanent type',
    ({ slot }) => {
      const targetSlot = slot('permanent', { min: 2, max: 2 }, undefined, undefined, {
        sharePermanentType: true,
      });
      return targetSlot === null ? null : [{ op: 'exchangeControl', targetSlot }];
    },
  ],
  [
    'x target creatures can\'t be blocked this turn; until end of turn, those creatures gain (?<gain>".+")',
    ({ groups, slot, sentence }) => {
      const targetSlot = slot('creature', { min: 0, max: Infinity }, undefined, undefined, {
        xTargets: 'exactly',
      });
      const [only] =
        sentence(`until end of turn, creatures you control gain ${groups['gain'] as string}`) ?? [];
      if (targetSlot === null || only?.op !== 'changeCharacteristics') return null;
      return [
        { op: 'cantBeBlockedEachChosen', targetSlot },
        { op: 'changeCharacteristics', targetSlot, changes: only.changes },
      ];
    },
  ],
  [
    'until end of turn, creatures you control gain menace and "whenever this creature deals combat damage to a player, exile the top card of that player\'s library face down; you may look at and play that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast that spell\\."',
    ({ sentence }) => {
      const read = sentence(
        'until end of turn, creatures you control gain menace and "whenever this creature deals combat damage to a player, draw a card."',
      );
      return (
        read?.map((effect): Effect =>
          effect.op !== 'changeCharacteristics'
            ? effect
            : {
                ...effect,
                changes: effect.changes.map((change) =>
                  'addTrigger' in change.op
                    ? {
                        op: {
                          ...change.op,
                          addTrigger: {
                            ...change.op.addTrigger,
                            effects: [
                              {
                                op: 'exileTopNPlayableUntilEot',
                                count: constant(1),
                                library: 'eventPlayer',
                                faceDown: true,
                                whileExiled: true,
                                spendAsAnyColor: true,
                              },
                            ],
                            description:
                              "Whenever this creature deals combat damage to a player, exile the top card of that player's library face down. You may look at and play that card for as long as it remains exiled",
                          },
                        },
                      }
                    : change,
                ),
              },
        ) ?? null
      );
    },
  ],
  [
    "~ deals x damage to target player or planeswalker and each creature that player or that planeswalker's controller controls",
    ({ alloc }) => [
      { op: 'burnPlayerAndCreatures', target: alloc('playerOrPlaneswalker'), amount: X },
    ],
  ],
  [
    '~ deals x damage divided as you choose among any number of target creatures, where x is the greatest power among creatures you control as you cast this spell',
    ({ slot }) => {
      const targetSlot = slot('creature', { min: 0, max: Infinity });
      return targetSlot === null
        ? null
        : [
            {
              op: 'dealDamageDivided',
              targetSlot,
              total: { kind: 'greatestPowerAmong', selector: CREATURE, scope: 'you' },
            },
          ];
    },
  ],
  [
    '~ deals x damage divided as you choose among up to two target creatures and/or planeswalkers; if x is 6 or more, ~ deals twice x damage divided as you choose among them instead',
    ({ slot }) => {
      const targetSlot = slot(
        'permanent',
        { min: 0, max: 2 },
        undefined,
        anyOf(CREATURE, PLANESWALKER),
      );
      return targetSlot === null
        ? null
        : [
            {
              op: 'dealDamageDivided',
              targetSlot,
              total: {
                kind: 'sum',
                of: X,
                addend: {
                  kind: 'ifCondition',
                  condition: { kind: 'announcedXAtLeast', n: 6 },
                  of: X,
                },
              },
            },
          ];
    },
  ],
  [
    '~ deals x damage divided as you choose among any number of target creatures; whenever a creature dealt damage this way dies this turn, (?<then>populate)',
    ({ groups, slot, sentence }) => {
      const targetSlot = slot('creature', { min: 0, max: Infinity });
      const then = sentence(groups['then'] as string);
      return targetSlot === null || then === null
        ? null
        : [
            {
              op: 'damageThenOnDeath',
              damageBy: [{ op: 'dealDamageDivided', targetSlot, total: X }],
              then,
            },
          ];
    },
  ],
  [
    '(?<damage>~ deals 5 damage to each creature); whenever a creature you control dealt damage this way dies this turn, (?<then>add \\{r\\})',
    ({ groups, sentence }) => {
      const damage = sentence(groups['damage'] as string);
      const then = sentence(groups['then'] as string);
      return damage === null || then === null
        ? null
        : [{ op: 'damageThenOnDeath', damageBy: damage, then, onlyYours: true }];
    },
  ],
  [
    '~ deals x damage to any target; if a creature is dealt damage this way, it loses indestructible until end of turn; if that creature would die this turn, exile it instead',
    ({ alloc }) => [{ op: 'burnAndUnmake', target: alloc('anyTarget'), amount: X }],
  ],
  [
    "if this spell was cast from your hand and you've cast another spell named ~ this game, you win the game; otherwise, put ~ into its owner's library seventh from the top and you gain 7 life",
    () => [{ op: 'winOrReturnSeventh', life: constant(7) }],
  ],
  [
    'gain control of target creature until end of turn; untap that creature; it gains haste until end of turn; you may attach an equipment you control to that creature; if you do, unattach it at the beginning of the next end step',
    ({ alloc }) => {
      const target = alloc('creature');
      return [
        { op: 'gainControlTarget', target, duration: 'untilEndOfTurn' },
        { op: 'untapTarget', target },
        { op: 'grantKeywordUntilEot', target, keyword: 'haste' },
        { op: 'lendEquipment', target },
      ];
    },
  ],
  ["redistribute any number of players' life totals", () => [{ op: 'redistributeLife' }]],
  [
    "each player chooses a creature or planeswalker they control, then sacrifices the rest; players can't cast creature or planeswalker spells until the end of your next turn",
    () => [
      {
        op: 'keepChosenSacrificeRest',
        players: 'each',
        pool: anyOf(CREATURE, PLANESWALKER),
        keep: [anyOf(CREATURE, PLANESWALKER)],
      },
      { op: 'banSpellTypes', types: ['Creature', 'Planeswalker'] },
    ],
  ],
  [
    'exile all creatures except those that share a creature type with a creature that convoked this spell, all artifacts, and all enchantments',
    () => [{ op: 'exileAllButConvokedKinds' }],
  ],
  [
    'until end of turn, creatures you control have base power and toughness x/x, where x is the number of cards you own in exile and in your graveyard that are instant cards, are sorcery cards, and/or have an adventure',
    () => [{ op: 'basePtPerSpellCard' }],
  ],
  [
    'target noncreature artifact you control becomes a 0/0 artifact creature; put four \\+1/\\+1 counters on each artifact that became a creature this way',
    ({ alloc }) => [
      {
        op: 'animateWithCounters',
        target: alloc('artifact', not(CREATURE), 'you'),
        counterCount: 4,
      },
    ],
  ],
  [
    "destroy up to x target artifacts; if x is 5 or more, for each artifact destroyed this way, create a token that's a copy of it; those tokens gain haste; exile them at the beginning of the next end step",
    ({ slot }) => {
      const targetSlot = slot('artifact', { min: 0, max: Infinity }, undefined, undefined, {
        xTargets: 'upTo',
      });
      return targetSlot === null
        ? null
        : [
            {
              op: 'conditionalEffect',
              condition: { kind: 'announcedXAtLeast', n: 5 },
              then: [{ op: 'destroyThenBorrowCopies', targetSlot }],
              else: [{ op: 'destroyEachChosen', targetSlot }],
            },
          ];
    },
  ],
  [
    'manifest dread x times, then put x \\+1/\\+1 counters on each of those creatures',
    () => [{ op: 'manifestDreadTimes', count: X }],
  ],
  [
    "choose up to four target creatures you don't control; for each of them, that creature's controller faces a villainous choice — that creature becomes a 1/1 white human creature and loses all abilities, or you create a token that's a copy of it",
    ({ slot }) => {
      const targetSlot = slot('creature', { min: 0, max: 4 }, 'opponent');
      return targetSlot === null ? null : [{ op: 'humbledOrCopied', targetSlot }];
    },
  ],
  [
    'starting with you, each player votes for time or money; for each time vote, take an extra turn after this one; for each money vote, choose a permanent owned by the voter and gain control of it; (?<exile>exile ~)',
    ({ groups, sentence }) => all([{ op: 'timeOrMoney' }], sentence(groups['exile'] as string)),
  ],
];
