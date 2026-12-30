/**
 * Cascade given to other spells, costs that read what paid them, and copies of exiled cards.
 *
 * - 118.7, 702.193: power-up takes the permanent's mana cost off, and works once.
 * - 601.2f: Trinisphere applies last to the total cost, for everyone, free spells included.
 * - 604.3: a land that is every nonbasic land type has those types in every zone.
 * - 607.2a: a bonus counts only the cards its own permanent exiled.
 * - 702.25: flanking triggers for each blocker without it, once for each instance.
 * - 702.85: cascade from an effect applies to the spells it names and no others.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/costs-and-copies-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

const pinned = (name: string) => pins.find((card) => card.name === name)!;

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (typeLine: string, oracleText: string) =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{U}', oracleText }))
        .modeled;
    for (const text of [
      'As long as this artifact is untapped, each spell that would cost less than three mana to cast costs four mana to cast.',
      'If you would lose unspent mana, that mana becomes red instead.',
      "{1}, {T}, Exile a creature card from your graveyard: Create a token that's a copy of the exiled card, except it's a 1/1 Construct artifact in addition to its other types.",
      '{T}, Sacrifice up to three permanents: If there were three or more colors among the sacrificed permanents, you draw three cards.',
      '{2}{B}: Target creature gets +2/+0 until end of turn. If mana from a creature was spent to activate this ability, that creature also gains deathtouch until end of turn.',
      'As long as there are four or more card types among cards exiled with this creature, this creature has trample.',
      'This creature is every nonbasic land type.',
      '{3}, {T}: The next noncreature spell you cast this turn has storm.',
      '{1}, {T}: Exile any number of cards from your hand. Put that many cards from the top of your library into your hand.',
    ])
      expect(reads('Creature — Test', text), text).toBe(false);
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<
    Pick<
      CardScenario,
      'expect' | 'commanders' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'
    >
  >;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string) => ({
  ...spell(name, 'Creature — Bear', manaCost),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Giant', '{2}{G}{G}', '5'),
  creature('Lab Cub', '{1}', '2'),
  creature('Lab Titan', '{1}', '10'),
  { ...creature('Lab Slug', '{1}', '6'), power: '1' },
  { ...creature('Lab Sliver', '{1}', '6'), typeLine: 'Creature — Sliver' },
  { ...creature('Lab Golem', '{1}', '2'), typeLine: 'Artifact Creature — Golem' },
  { ...creature('Lab Elf', '{3}{G}', '3'), typeLine: 'Legendary Creature — Elf' },
  spell(
    'Lab Treasure',
    'Artifact — Treasure',
    '{1}',
    '{T}, Sacrifice this artifact: Add one mana of any color.',
  ),
  spell('Lab Purge', 'Sorcery', '{1}', 'Destroy all Elves.'),
  spell('Lab Doom', 'Instant', '{1}', 'Destroy target black creature.'),
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Engine', 'Artifact', '{4}'),
  spell('Lab Study', 'Sorcery', '{U}', 'Draw a card.'),
  spell('Lab Growth', 'Sorcery', '{1}{G}', 'You gain 3 life.'),
  spell('Lab Feast', 'Sorcery', '{3}{G}', 'You gain 3 life.'),
  spell('Lab Jab', 'Instant', '{R/P}', 'Lab Jab deals 1 damage to target player.'),
  spell('Lab Cinder', 'Instant', '{R}', 'Lab Cinder deals 2 damage to target player.'),
  spell(
    'Lab Scout',
    'Sorcery',
    '{G}',
    'Search your library for a Desert card, reveal it, put it into your hand, then shuffle.',
  ),
];

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'case',
          title: card,
          clauses: [1],
          instructions: ['Play the script.'],
          expectedOutcome: 'The listed facts hold.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const tapped = (card: string) => ({ tapped: { card, equals: true } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

describe('cascade', () => {
  it('rain-of-riches-first-only — Rain of Riches: only the first such spell each turn, whatever was cast before it', () => {
    const riches = 'Rain of Riches';
    // Lab Study is the turn's first spell, but no Treasure paid for it.
    play(riches, {
      seats: {
        P1: {
          battlefield: [riches, 'Island', 'Forest', ...many('Lab Treasure', 3)],
          hand: ['Lab Study', 'Lab Growth', 'Lab Growth'],
          libraryTop: ['Plains', 'Lab Cub', 'Lab Cub'],
        },
      },
      script: [
        p1('/^Cast Lab Study/'),
        p1('/^Cast Lab Growth/'),
        p1('/^Cast Lab Cub without paying/'),
        p1('/^Cast Lab Growth/'),
      ],
      expect: [onField('Lab Cub'), inZone('P1', 'library', { has: ['Lab Cub'] }), life('P1', 46)],
    });
  });

  it('rain-of-riches-needs-treasure — Rain of Riches: a spell cast without Treasure mana doesn’t cascade', () => {
    play('Rain of Riches', {
      seats: {
        P1: {
          battlefield: ['Rain of Riches', 'Forest', 'Forest', 'Lab Treasure'],
          hand: ['Lab Growth'],
          libraryTop: ['Lab Cub'],
        },
      },
      script: [p1('/^Cast Lab Growth/')],
      expect: [life('P1', 43), inZone('P1', 'library', { has: ['Lab Cub'] })],
    });
  });

  it('dark-apostle-next-only — Dark Apostle: a creature spell doesn’t use it up, and the second noncreature spell has no cascade', () => {
    play('Dark Apostle', {
      seats: {
        P1: {
          battlefield: ['Dark Apostle', ...many('Forest', 8)],
          hand: ['Lab Bear', 'Lab Growth', 'Lab Growth'],
          libraryTop: ['Lab Cub', 'Lab Cub'],
        },
      },
      script: [
        p1('/^Dark Apostle/'),
        p1('/^Cast Lab Bear/'),
        p1('/^Cast Lab Growth/'),
        p1('/^Cast Lab Cub without paying/'),
        p1('/^Cast Lab Growth/'),
      ],
      expect: [
        onField('Lab Bear', 'Lab Cub'),
        inZone('P1', 'library', { has: ['Lab Cub'] }),
        life('P1', 46),
      ],
    });
  });

  it('abaddon-limit — Abaddon the Despoiler: a spell above the life lost, or with no life lost, has no cascade', () => {
    const abaddon = 'Abaddon the Despoiler';
    play(abaddon, {
      seats: {
        P1: {
          battlefield: [abaddon, 'Mountain', ...many('Forest', 6)],
          hand: ['Lab Growth', 'Lab Cinder', 'Lab Feast'],
          libraryTop: ['Lab Cub'],
        },
      },
      script: [p1('/^Cast Lab Growth/'), p1('/^Cast Lab Cinder/', ['P2']), p1('/^Cast Lab Feast/')],
      expect: [life('P1', 46), life('P2', 38), inZone('P1', 'library', { has: ['Lab Cub'] })],
    });
  });
});

describe('costs', () => {
  const bearFor = (lands: number, sphere: string | { card: string; tapped: true }) => ({
    seats: { P1: { battlefield: [sphere, ...many('Forest', lands)], hand: ['Lab Bear'] } },
    script: [p1('/^Cast Lab Bear/')],
    expect: [onField('Lab Bear')],
  });

  it('trinisphere-everyone — Trinisphere: it taxes every player, and free spells too', () => {
    const cast = (lands: number) => ({
      ...theirTurn,
      seats: {
        P1: { battlefield: ['Trinisphere'] },
        P2: { battlefield: many('Forest', lands), hand: ['Lab Bear'] },
      },
      script: [p2('/^Cast Lab Bear/')],
    });
    play('Trinisphere', {
      ...cast(3),
      expect: [inZone('P2', 'battlefield', { has: ['Lab Bear'] })],
    });
    refused('Trinisphere', { ...cast(2), expect: [] });

    // Lab Growth costs three, and Lab Cub, cast without paying its mana cost, costs three too.
    const free = (lands: number) => ({
      seats: {
        P1: {
          battlefield: ['Trinisphere', 'Rain of Riches', 'Lab Treasure', ...many('Forest', lands)],
          hand: ['Lab Growth'],
          libraryTop: ['Lab Cub'],
        },
      },
      script: [p1('/^Cast Lab Growth/'), p1('/^Cast Lab Cub/')],
    });
    refused('Trinisphere', { ...free(2), expect: [] });
  });

  it('trinisphere-phyrexian — Trinisphere: a Phyrexian symbol paid with life isn’t mana, so three mana are still needed', () => {
    const jab = (lands: string[]) => ({
      seats: { P1: { battlefield: ['Trinisphere', ...lands], hand: ['Lab Jab'] } },
      script: [p1('/^Cast Lab Jab/', ['P2'])],
    });
    refused('Trinisphere', { ...jab(many('Forest', 2)), expect: [] });
    play('Trinisphere', { ...jab(many('Forest', 3)), expect: [life('P1', 38), life('P2', 39)] });
    play('Trinisphere', {
      ...jab(['Forest', 'Forest', 'Mountain']),
      expect: [life('P1', 40), life('P2', 39)],
    });
  });

  it('trinisphere-tapped — Trinisphere: it does nothing while tapped', () => {
    play('Trinisphere', bearFor(1, { card: 'Trinisphere', tapped: true }));
    refused('Trinisphere', bearFor(2, 'Trinisphere'));
  });

  it('trinisphere-three-or-more — Trinisphere: a spell that costs three or more is unchanged', () => {
    play('Trinisphere', {
      seats: { P1: { battlefield: ['Trinisphere', ...many('Forest', 4)], hand: ['Lab Giant'] } },
      script: [p1('/^Cast Lab Giant/')],
      expect: [onField('Lab Giant')],
    });
  });

  const torch = 'Human Torch, Johnny Storm';
  const castThenPowerUp = (lands: number) => ({
    seats: { P1: { battlefield: many('Mountain', lands), hand: [torch] } },
    script: [p1('/^Cast Human Torch/'), p1('/^Human Torch/')],
    expect: [stats(torch, 5, 5)],
  });
  const powerUp = (lands: number, times: number) => ({
    seats: { P1: { battlefield: [torch, ...many('Mountain', lands)] } },
    script: many('/^Human Torch/', times).map((choose) => p1(choose)),
    expect: [stats(torch, 5, 5)],
  });

  it('power-up-discount — Human Torch, Johnny Storm: the turn he enters, his mana cost comes off', () => {
    play(torch, castThenPowerUp(7));
    refused(torch, castThenPowerUp(6));
    play(torch, powerUp(7, 1));
    refused(torch, powerUp(6, 1));
  });

  it('power-up-once — Human Torch, Johnny Storm: it can be activated only once', () => {
    refused(torch, powerUp(14, 2));
  });

  it('forsworn-paladin-no-treasure — Forsworn Paladin: without Treasure mana there’s no deathtouch', () => {
    play('Forsworn Paladin', {
      seats: {
        P1: { battlefield: ['Forsworn Paladin', 'Lab Bear', 'Lab Treasure', ...many('Swamp', 3)] },
      },
      script: [p1('/gets \\+2/', ['Lab Bear'])],
      expect: [stats('Lab Bear', 4, 2), { keywords: { card: 'Lab Bear', lacks: ['deathtouch'] } }],
    });
  });

  const baba = 'Baba Lysaga, Night Witch';
  it('baba-lysaga-two-types — Baba Lysaga, Night Witch: fewer than three card types do nothing, and four permanents can’t be sacrificed', () => {
    const battlefield = [baba, 'Lab Trinket', 'Lab Engine', 'Lab Bear', 'Forest'];
    play(baba, {
      seats: { P1: { battlefield, libraryTop: ['Island'] } },
      script: [
        p1('/X=3/'),
        p1('Sacrifice Lab Trinket'),
        p1('Sacrifice Lab Engine'),
        p1('Sacrifice Lab Bear'),
      ],
      expect: [
        life('P1', 40),
        life('P2', 40),
        inZone('P1', 'hand', { lacks: ['Island'] }),
        inZone('P1', 'graveyard', { has: ['Lab Trinket', 'Lab Engine', 'Lab Bear'] }),
      ],
    });
    refused(baba, { seats: { P1: { battlefield } }, script: [p1('/X=4/')], expect: [] });
  });

  it('baba-lysaga-none — Baba Lysaga, Night Witch: sacrificing nothing is allowed and does nothing', () => {
    play(baba, {
      seats: { P1: { battlefield: [baba, 'Lab Bear'] } },
      script: [p1('/X=0/')],
      expect: [life('P1', 40), onField(baba, 'Lab Bear'), tapped(baba)],
    });
  });

  it('baba-lysaga-one-artifact-creature — Baba Lysaga, Night Witch: one permanent can bring two card types', () => {
    play(baba, {
      seats: { P1: { battlefield: [baba, 'Lab Golem', 'Forest'], libraryTop: ['Island'] } },
      script: [p1('/X=2/'), p1('Sacrifice Lab Golem'), p1('Sacrifice Forest')],
      expect: [life('P1', 43), life('P3', 37), inZone('P1', 'hand', { has: ['Island'] })],
    });
  });

  it('retribution-among — Retribution of the Ancients: the counters can come off several creatures, never an opponent’s', () => {
    const retribution = 'Retribution of the Ancients';
    const grown = (card: string, count: number) => ({ card, counters: { '+1/+1': count } });
    const seats = {
      P1: { battlefield: [retribution, 'Swamp', grown('Lab Bear', 1), grown('Lab Cub', 1)] },
      P2: { battlefield: [grown('Lab Giant', 2)] },
    };
    play(retribution, {
      seats,
      script: [p1('/X=2/', ['Lab Giant']), p1('Remove from Lab Cub')],
      expect: [stats('Lab Giant', 5, 5), stats('Lab Bear', 2, 2), stats('Lab Cub', 2, 2)],
    });
    refused(retribution, { seats, script: [p1('/X=3/', ['Lab Giant'])], expect: [] });
  });
});

describe('copies', () => {
  it('osgir-x-matches — Osgir, the Reconstructor: X is the exiled card’s mana value', () => {
    const osgir = 'Osgir, the Reconstructor';
    const copy = (x: number, graveyard: string[]) => ({
      seats: { P1: { battlefield: [osgir, ...many('Mountain', 4)], graveyard } },
      script: [p1(`/X=${x}/`)],
    });
    play(osgir, {
      ...copy(4, ['Lab Trinket', 'Lab Engine']),
      expect: [
        onField('Lab Engine', 'Lab Engine'),
        inZone('P1', 'graveyard', { has: ['Lab Trinket'] }),
      ],
    });
    refused(osgir, { ...copy(3, ['Lab Trinket', 'Lab Engine']), expect: [] });
    refused(osgir, { ...copy(1, ['Lab Bear']), expect: [] });
  });

  const dollhouse = 'Dollhouse of Horrors';
  it('dollhouse-counts-constructs — Dollhouse of Horrors: each token counts every Construct you control', () => {
    play(dollhouse, {
      seats: {
        P1: {
          battlefield: [dollhouse, dollhouse, 'Forest', 'Forest'],
          graveyard: ['Lab Giant', 'Lab Slug'],
        },
      },
      script: [p1(`/^${dollhouse}/`), p1('/Lab Giant/'), p1(`/^${dollhouse}/`)],
      expect: [stats('Lab Giant', 2, 2), stats('Lab Slug', 2, 2)],
    });
  });

  it('dollhouse-haste-ends — Dollhouse of Horrors: the haste ends with the turn', () => {
    play(dollhouse, {
      seats: { P1: { battlefield: [dollhouse, 'Forest'], graveyard: ['Lab Giant'] } },
      script: [p1(`/^${dollhouse}/`), p1('Declare attackers', ['__no_attack__'])],
      continue: { throughCombat: true, throughPrecombatMains: 1 },
      end: { turn: 5 },
      expect: [stats('Lab Giant', 1, 1), { keywords: { card: 'Lab Giant', lacks: ['haste'] } }],
    });
  });

  it('lazotep-quarry-sacrifices-itself — Lazotep Quarry: it can be the Desert, and the copy is only black and only a Zombie', () => {
    const quarry = 'Lazotep Quarry';
    play(quarry, {
      seats: {
        P1: {
          battlefield: [quarry, ...many('Wastes', 8)],
          hand: ['Lab Purge', 'Lab Doom'],
          graveyard: ['Lab Elf'],
        },
      },
      // The Purge spares it, so it's no Elf, and the Doom can target it, so it's black.
      script: [
        p1('/X=4/', ['Lab Elf']),
        p1('/^Cast Lab Purge/'),
        p1('/^Cast Lab Doom/', ['Lab Elf']),
      ],
      expect: [
        inZone('P1', 'battlefield', { lacks: ['Lab Elf', quarry] }),
        inZone('P1', 'exile', { has: ['Lab Elf'] }),
      ],
    });
  });

  it('planar-nexus-types — Planar Nexus: it has the nonbasic land types everywhere, and no basic ones', () => {
    const { subtypes } = interpretCard(pinned('Planar Nexus'));
    expect(subtypes).toEqual(expect.arrayContaining(['Desert', 'Gate', 'Locus', "Urza's"]));
    for (const basic of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'])
      expect(subtypes).not.toContain(basic);
    play('Planar Nexus', {
      seats: {
        P1: { battlefield: ['Forest'], hand: ['Lab Scout'], libraryTop: ['Planar Nexus'] },
      },
      script: [p1('/^Cast Lab Scout/'), p1('/Planar Nexus/')],
      expect: [inZone('P1', 'hand', { has: ['Planar Nexus'] })],
    });
  });
});

describe('combat, exile and mana', () => {
  const sidewinder = 'Sidewinder Sliver';
  it('flanking-each-blocker — Sidewinder Sliver: one trigger for each blocker, and for each instance', () => {
    play(sidewinder, {
      seats: {
        P1: {
          battlefield: [
            { card: sidewinder, tapped: true },
            { card: sidewinder, tapped: true },
            'Lab Sliver',
          ],
        },
        P2: { battlefield: ['Lab Bear', 'Lab Titan'] },
      },
      script: [
        p1('Declare attackers', ['P2']),
        p2('Declare blockers', ['Lab Sliver', 'Lab Sliver']),
        ...many('Lab Sliver: Flanking', 3).map((choose) => p1(choose)),
      ],
      ...throughCombat,
      // Two Sidewinders give each Sliver flanking twice: the 2/2 dies and the 10/10 is 8/8.
      expect: [stats('Lab Titan', 8, 8), inZone('P2', 'graveyard', { has: ['Lab Bear'] })],
    });
  });

  it('flanking-flanker — Sidewinder Sliver: a blocker with flanking isn’t weakened', () => {
    play(sidewinder, {
      seats: {
        P1: { battlefield: [sidewinder] },
        P2: { battlefield: ['Lab Sliver'] },
      },
      script: [p1('Declare attackers', ['P2']), p2('Declare blockers', [sidewinder])],
      ...throughCombat,
      expect: [stats('Lab Sliver', 6, 6), inZone('P1', 'graveyard', { has: [sidewinder] })],
    });
  });

  it('keen-eyed-curator-linked — Keen-Eyed Curator: only cards it exiled itself count', () => {
    const curator = 'Keen-Eyed Curator';
    const osgir = 'Osgir, the Reconstructor';
    // Four card types are in exile, but Osgir exiled the artifact.
    play(curator, {
      seats: {
        P1: { battlefield: [curator, osgir, ...many('Forest', 4)], graveyard: ['Lab Trinket'] },
        P2: { graveyard: ['Lab Bear', 'Lab Study', 'Forest'] },
      },
      script: [
        p1('/X=1/'),
        p1(`/^${curator}/`, ['Lab Bear']),
        p1(`/^${curator}/`, ['Lab Study']),
        p1(`/^${curator}/`, ['Forest']),
      ],
      expect: [stats(curator, 3, 3), { keywords: { card: curator, lacks: ['trample'] } }],
    });
  });

  const rack = (script: ReturnType<typeof p1>[], expected: Play['expect']): Play => ({
    seats: {
      P1: {
        battlefield: ['Scroll Rack', 'Island', 'Island'],
        hand: ['Lab Study', 'Lab Bear', 'Lab Giant'],
        libraryTop: ['Plains', 'Swamp'],
      },
    },
    script: [p1('/^Scroll Rack/'), ...script],
    expect: expected ?? [],
  });

  it('scroll-rack-none — Scroll Rack: exiling nothing changes nothing', () => {
    play(
      'Scroll Rack',
      rack(
        [p1('Exile no more cards')],
        [inZone('P1', 'hand', { has: ['Lab Study', 'Lab Bear', 'Lab Giant'], lacks: ['Plains'] })],
      ),
    );
  });

  it('scroll-rack-order — Scroll Rack: the exiled cards go back in the order you choose', () => {
    play(
      'Scroll Rack',
      rack(
        [
          p1('Exile Lab Bear'),
          p1('Exile Lab Giant'),
          p1('Exile no more cards'),
          p1('Choose a new top order'),
          p1('Put Lab Giant next on the top'),
          p1('/^Cast Lab Study/'),
        ],
        [
          inZone('P1', 'hand', { has: ['Plains', 'Swamp', 'Lab Giant'], lacks: ['Lab Bear'] }),
          inZone('P1', 'library', { has: ['Lab Bear'] }),
        ],
      ),
    );
  });

  it('horizon-stone-colorless — Horizon Stone: kept mana is colorless, and without the Stone it’s lost', () => {
    const later = (battlefield: string[], card: string): Play => ({
      manualMana: ['P1'],
      seats: { P1: { battlefield: [...battlefield, 'Lab Slug', 'Forest'], hand: [card] } },
      script: [p1('/^Forest/'), p1('Declare attackers', ['P2']), p1(`/^Cast ${card}/`)],
      ...throughCombat,
      expect: [life('P2', 39), onField('Lab Bear')],
    });
    play('Horizon Stone', later(['Horizon Stone'], 'Lab Bear'));
    refused('Horizon Stone', later(['Horizon Stone'], 'Lab Scout'));
    refused('Horizon Stone', later([], 'Lab Bear'));
  });

  it('horizon-stone-kept-mana — Horizon Stone: mana that wouldn’t be lost yet keeps its color', () => {
    // Savage Ventmaw's attack trigger adds three red and three green mana that last the turn.
    play('Horizon Stone', {
      manualMana: ['P1'],
      seats: { P1: { battlefield: ['Horizon Stone', 'Savage Ventmaw'], hand: ['Lab Growth'] } },
      script: [p1('Declare attackers', ['P2']), p1('/^Cast Lab Growth/')],
      ...throughCombat,
      expect: [life('P2', 36), life('P1', 43)],
    });
  });
});
