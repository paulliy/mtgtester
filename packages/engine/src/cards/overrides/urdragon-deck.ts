import { defineCard, extendCard } from './index';
import {
  activated,
  grantsKeyword,
  mana,
  onAttacks,
  onCast,
  onCombatDamageToPlayer,
  onUpkeep,
  SAC_SELF,
  TAP,
  triggered,
} from '../templates';
import type { KeywordAbility } from '../ability';
import { FAERIE_DRAGON_1_1_FLYING, TREASURE } from '../tokens';
import { constant } from '../value';
import { countPermanents } from '../condition';
import { allOf, anyOf, ofColor, ofSubtype, ofType, YOURS } from '../selector';
import { PERMANENT_CARD_TYPES } from '../definition';

const ANY_COLOR: Array<'W' | 'U' | 'B' | 'R' | 'G'> = ['W', 'U', 'B', 'R', 'G'];

/**
 * Card batch `urdragon-deck`: the cards blocking the EDHREC average deck for The Ur-Dragon
 * (`packages/server/fixtures/edhrec-average-decks.json`), started with card:new.
 */
export function registerUrdragonDeckOverrides(): void {
  // Ramos, Dragon Engine. "That spell's colors" are read from the spell as it was cast
  // (`spellColorCount`, the cast trigger's scope fact); a colorless spell puts no counters.
  defineCard(
    '3ed41d2d-211b-4013-8562-8c64d54cc43a',
    'Ramos, Dragon Engine',
    ["Whenever you cast a spell, put a +1/+1 counter on ~ for each of that spell's colors."],
    {
      triggers: [
        triggered(onCast('you'), {
          effects: [
            {
              op: 'putCounters',
              target: 'source',
              counter: '+1/+1',
              count: { kind: 'spellColorCount' },
            },
          ],
          description:
            "Whenever you cast a spell, put a +1/+1 counter on Ramos for each of that spell's colors",
        }),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  // Goldspan Dragon. "Becomes the target of a spell" is any player's spell and never an ability
  // (`targetedBy: 'anySpell'`). The granted ability is a mana ability added in layer 6 to every
  // Treasure its controller controls, beside the Treasure's own; "two mana of any one color" is
  // one linked choice of color for both units.
  const goldspanTreasure = {
    op: 'createToken' as const,
    spec: TREASURE,
    count: constant(1),
  };
  defineCard(
    '716b3ea2-45b7-4a8f-af72-de7f4e510eff',
    'Goldspan Dragon',
    [
      'Whenever this creature attacks or becomes the target of a spell, create a Treasure token.',
      'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."',
    ],
    {
      triggers: [
        triggered(onAttacks(), {
          effects: [goldspanTreasure],
          description: 'Whenever Goldspan Dragon attacks, create a Treasure token',
        }),
        triggered(
          { when: 'becomesTargeted', subject: { kind: 'self' }, targetedBy: 'anySpell' },
          {
            effects: [goldspanTreasure],
            description:
              'Whenever Goldspan Dragon becomes the target of a spell, create a Treasure token',
          },
        ),
      ],
      staticEffects: [
        {
          affects: allOf(YOURS, ofSubtype('Treasure')),
          op: {
            layer: 6,
            addManaAbility: {
              units: [ANY_COLOR, ANY_COLOR],
              linked: true,
              costs: [TAP, SAC_SELF],
            },
          },
        },
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  // Ancient Copper, Gold and Silver Dragon: "roll a d20" is `rollDie` (CR 706), and "equal to
  // the result" reads it back as the `dieRolled` scope fact of the same resolution.
  const d20 = { op: 'rollDie' as const, sides: 20 };
  const theResult = { kind: 'dieRolled' as const };
  defineCard(
    '48daee9d-ddaf-410f-8c3a-12fa1064ab56',
    'Ancient Copper Dragon',
    [
      'Whenever this creature deals combat damage to a player, roll a d20. You create a number of Treasure tokens equal to the result.',
    ],
    {
      triggers: [
        triggered(onCombatDamageToPlayer(), {
          effects: [d20, { op: 'createToken', spec: TREASURE, count: theResult }],
          description:
            'Whenever Ancient Copper Dragon deals combat damage to a player, roll a d20 and create that many Treasure tokens',
        }),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  defineCard(
    '44cb725a-72fc-4e0d-b966-f0b6d33f6b79',
    'Ancient Gold Dragon',
    [
      'Whenever this creature deals combat damage to a player, roll a d20. You create a number of 1/1 blue Faerie Dragon creature tokens with flying equal to the result.',
    ],
    {
      triggers: [
        triggered(onCombatDamageToPlayer(), {
          effects: [d20, { op: 'createToken', spec: FAERIE_DRAGON_1_1_FLYING, count: theResult }],
          description:
            'Whenever Ancient Gold Dragon deals combat damage to a player, roll a d20 and create that many 1/1 blue Faerie Dragon tokens with flying',
        }),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  defineCard(
    '939556c8-e363-4453-a624-ca52b151467e',
    'Ancient Silver Dragon',
    [
      'Whenever this creature deals combat damage to a player, roll a d20. Draw cards equal to the result. You have no maximum hand size for the rest of the game.',
    ],
    {
      triggers: [
        triggered(onCombatDamageToPlayer(), {
          effects: [
            d20,
            { op: 'draw', count: theResult },
            { op: 'noMaximumHandSizeForRestOfGame' },
          ],
          description:
            'Whenever Ancient Silver Dragon deals combat damage to a player, roll a d20, draw that many cards, and have no maximum hand size for the rest of the game',
        }),
      ],
    },
  );

  // Call the Spirit Dragons. The indestructible grant parses and is kept. The upkeep trigger
  // chooses a Dragon of each color (one may serve several colors), puts the counters as one
  // batch, and wins the game (CR 104.2b) when five different Dragons actually got counters.
  extendCard(
    '3ceb23f5-abb1-4569-a1e4-1eed9a9babcf',
    'Call the Spirit Dragons',
    [
      'At the beginning of your upkeep, for each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1 counters on five Dragons this way, you win the game.',
    ],
    {
      triggers: [
        triggered(onUpkeep(), {
          effects: [
            {
              op: 'putCounterOnChosenPerColor',
              selector: allOf(YOURS, ofSubtype('Dragon')),
              counter: '+1/+1',
              winIfDistinctAtLeast: 5,
            },
          ],
          description:
            'At the beginning of your upkeep, for each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1 counters on five Dragons this way, you win the game.',
        }),
      ],
    },
  );

  // Dracogenesis. An alternative cost of nothing (CR 118.9) for its controller's Dragon spells,
  // offered wherever those spells may be cast; commander tax and additional costs are still paid.
  defineCard(
    '9b06f2bf-146d-4b30-b467-e16f1a942253',
    'Dracogenesis',
    ['You may cast Dragon spells without paying their mana costs.'],
    { ruleStatics: [{ kind: 'castWithoutPayingManaCost', filter: ofSubtype('Dragon') }] },
  );

  // Sarkhan Unbroken. The +1 and −2 parse; the −8 is appended beside them. The chosen Dragons
  // move together, so they enter at the same time (CR 603.6a), and the library is shuffled even
  // when nothing is found (CR 701.23b allows finding nothing).
  extendCard(
    '1d37b453-f10c-42f2-8390-626a8a8eb27c',
    'Sarkhan Unbroken',
    [
      '−8: Search your library for any number of Dragon creature cards, put them onto the battlefield, then shuffle.',
    ],
    {
      activatedAbilities: [
        activated({
          costs: [{ kind: 'loyalty', delta: -8 }],
          timing: 'sorcery',
          oncePerTurn: true,
          effects: [
            {
              op: 'searchLibraryAnyNumber',
              filter: allOf(ofType('Creature'), ofSubtype('Dragon')),
              destination: { zone: 'battlefield' },
            },
            { op: 'shuffle' },
          ],
          description:
            '−8: Search your library for any number of Dragon creature cards, put them onto the battlefield, then shuffle.',
        }),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  // Scion of Draco. Its Domain cost reduction parses (`basicLandTypesAmongLandsYouControl`). The
  // keyword line is five layer 6 grants, one per color: a creature that is several colors gets
  // each matching keyword, and a colorless one gets none.
  const dracoGrant = (color: 'W' | 'U' | 'B' | 'R' | 'G', keyword: KeywordAbility) =>
    grantsKeyword(allOf(YOURS, ofType('Creature'), ofColor(color)), keyword);
  defineCard(
    'fd547632-a29a-4dad-a9da-155882391815',
    'Scion of Draco',
    [
      "Each creature you control has vigilance if it's white, hexproof if it's blue, lifelink if it's black, first strike if it's red, and trample if it's green.",
    ],
    {
      staticEffects: [
        dracoGrant('W', 'vigilance'),
        dracoGrant('U', 'hexproof'),
        dracoGrant('B', 'lifelink'),
        dracoGrant('R', 'first strike'),
        dracoGrant('G', 'trample'),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  // Scion of the Ur-Dragon. "A Dragon permanent card" is a Dragon card of a permanent type
  // (CR 110.4b). "If you do" reads the search's binding: finding nothing copies nothing, and the
  // library is shuffled either way. The copy is of the card's printed front face (CR 707.2), so
  // Scion loses this ability until end of turn.
  extendCard(
    'b4031540-584b-4c8a-9e4e-d68ae5cdec5b',
    'Scion of the Ur-Dragon',
    [
      '{2}: Search your library for a Dragon permanent card and put it into your graveyard. If you do, ~ becomes a copy of that card until end of turn. Then shuffle.',
    ],
    {
      activatedAbilities: [
        activated({
          costs: [mana('{2}')],
          effects: [
            {
              op: 'searchLibrary',
              filter: allOf(
                ofSubtype('Dragon'),
                anyOf(...PERMANENT_CARD_TYPES.map((type) => ofType(type))),
              ),
              destinations: [{ zone: 'graveyard' }],
              bind: 'found',
            },
            { op: 'becomeCopyOfBoundCard', binding: 'found', untilEot: true },
            { op: 'shuffle' },
          ],
          description:
            '{2}: Search your library for a Dragon permanent card and put it into your graveyard. If you do, Scion of the Ur-Dragon becomes a copy of that card until end of turn. Then shuffle.',
        }),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  // The World Tree. "Enters tapped" and "{T}: Add {G}" parse and are kept. The grant is a layer 6
  // ability-adding effect that applies exactly while you control six or more lands (CR 611.3a)
  // and covers every land you control, The World Tree included. "God cards" are cards with the
  // God subtype, whatever their card type.
  extendCard(
    '3437d504-bf62-4c27-b15f-f6330182ff7e',
    'The World Tree',
    [
      'As long as you control six or more lands, lands you control have "{T}: Add one mana of any color."',
      '{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}, {T}, Sacrifice this land: Search your library for any number of God cards, put them onto the battlefield, then shuffle.',
    ],
    {
      staticEffects: [
        {
          affects: allOf(YOURS, ofType('Land')),
          op: { layer: 6, addManaAbility: { units: [ANY_COLOR], costs: [TAP] } },
          condition: countPermanents(ofType('Land'), 'you', '>=', 6),
        },
      ],
      activatedAbilities: [
        activated({
          costs: [mana('{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}'), TAP, SAC_SELF],
          effects: [
            {
              op: 'searchLibraryAnyNumber',
              filter: ofSubtype('God'),
              destination: { zone: 'battlefield' },
            },
            { op: 'shuffle' },
          ],
          description:
            '{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}, {T}, Sacrifice The World Tree: Search your library for any number of God cards, put them onto the battlefield, then shuffle.',
        }),
      ],
    },
  );

  // card:new scaffold: the card stays unmodeled until this becomes a real definition, built
  // with spell()/triggered()/activated() and targetSlots() named slots.
  // Silumgar, the Drifting Death. Each attacking Dragon triggers separately (CR 508.3a), and its
  // event player is the player that Dragon attacks; the creatures that player controls are fixed
  // as the ability resolves (CR 611.2c). The same IR as the compiled patch in
  // docs/reviews/card-compiler-trial-02, authored here with its evidence.
  defineCard(
    'b26c91d9-87de-45f7-a24c-bbe0cef3a35c',
    'Silumgar, the Drifting Death',
    [
      'Whenever a Dragon you control attacks, creatures defending player controls get -1/-1 until end of turn.',
    ],
    {
      triggers: [
        triggered(
          {
            when: 'attacks',
            subject: { kind: 'permanent', selector: allOf(YOURS, ofSubtype('Dragon')) },
            defendingPlayerIsEventPlayer: true,
          },
          {
            effects: [
              {
                op: 'pumpEachUntilEot',
                selector: allOf(ofType('Creature'), { kind: 'controller', who: 'eventPlayer' }),
                power: -1,
                toughness: -1,
              },
            ],
            description:
              'Whenever a Dragon you control attacks, creatures defending player controls get -1/-1 until end of turn',
          },
        ),
      ],
    },
  );
}
