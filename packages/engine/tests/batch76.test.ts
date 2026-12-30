/**
 * Batch 76: players who answer (pay life, take damage, show a hand), state triggers and tokens with
 * their own abilities. The scenario files play each card's main line; these are the cases next to it.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { pinStore } from './scenario/pin-store';
import { runScenario, scenarioFailures } from './scenario/runner';

const creature = (name: string, type: string, size = '2', oracleText?: string) => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost: '{1}',
  power: size,
  toughness: size,
  ...(oracleText === undefined ? {} : { oracleText }),
});
const spell = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const SUPPORT = [
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Mend', 'Instant', 'You gain 1 life.'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rummage', 'Sorcery', 'Discard a card, then draw a card.'),
  spell('Scenario Boon', 'Sorcery', 'You gain 2 life.', '{2}'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Glass', 'Artifact', '{T}: Add {C}.', '{2}'),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  creature('Scenario Bear', 'Bear'),
  creature('Scenario Elf', 'Elf', '1'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});

let lastRun: ReturnType<typeof runScenario> | undefined;
/** Play one inline scenario; returns its failures (empty when every expectation held). */
function play(card: string, scenario: Record<string, unknown>): string[] {
  const names = JSON.stringify(scenario);
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: SUPPORT.filter((support) => names.includes(support.name)),
      scenarios: [
        {
          id: 'inline',
          title: `${card}: inline`,
          clauses: [1],
          instructions: ['inline'],
          expectedOutcome: 'inline',
          ...scenario,
        },
      ],
    },
    'batch76.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

const turn = (player: string) => ({ turn: { player } });

describe('batch 76', () => {
  it('vexing-devil-two-accept — every opponent may take the damage', () => {
    expect(
      play('Vexing Devil', {
        seats: { P1: { hand: ['Vexing Devil'], battlefield: ['Mountain'] } },
        script: [
          cast('Vexing Devil'),
          P2('Take 4 damage'),
          { ...P1('Take 4 damage'), player: 'P3' },
          { ...P1('Decline'), player: 'P4' },
        ],
        expect: [
          life('P2', 36),
          life('P3', 36),
          life('P4', 40),
          zone('P1', 'graveyard', ['Vexing Devil']),
        ],
      }),
    ).toEqual([]);
  });
  it('vexing-devil-nobody — it stays when everybody declines', () => {
    expect(
      play('Vexing Devil', {
        seats: { P1: { hand: ['Vexing Devil'], battlefield: ['Mountain'] } },
        script: [
          cast('Vexing Devil'),
          P2('Decline'),
          { ...P1('Decline'), player: 'P3' },
          { ...P1('Decline'), player: 'P4' },
        ],
        expect: [life('P2', 40), zone('P1', 'battlefield', ['Vexing Devil'])],
      }),
    ).toEqual([]);
  });
  it('dash-hopes-nobody-pays — it counters the spell when nobody pays', () => {
    expect(
      play('Dash Hopes', {
        ...turn('P2'),
        seats: {
          P1: { hand: ['Dash Hopes'], battlefield: ['Swamp', 'Swamp'] },
          P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'] },
        },
        script: [
          P2('/^Cast Scenario Salve/'),
          cast('Dash Hopes', 'Scenario Salve'),
          P2("Don't pay"),
          { ...P1("Don't pay"), player: 'P3' },
          { ...P1("Don't pay"), player: 'P4' },
          P1("Don't pay"),
        ],
        expect: [life('P2', 40), zone('P2', 'graveyard', ['Scenario Salve'])],
      }),
    ).toEqual([]);
  });
  it('temporal-extortion-half — half a life total, rounded up', () => {
    expect(
      play('Temporal Extortion', {
        seats: {
          P1: { hand: ['Temporal Extortion'], battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp'] },
          P2: { life: 15 },
        },
        script: [
          cast('Temporal Extortion'),
          P1("Don't pay"),
          P2('Pay 8 life'),
          { ...P1("Don't pay"), player: 'P3' },
          { ...P1("Don't pay"), player: 'P4' },
        ],
        expect: [life('P2', 7), zone('P1', 'graveyard', ['Temporal Extortion'])],
      }),
    ).toEqual([]);
  });
  it('dash-hopes-not-enough-life — a player with less than 5 life is not asked', () => {
    expect(
      play('Dash Hopes', {
        ...turn('P2'),
        seats: {
          P1: { hand: ['Dash Hopes'], battlefield: ['Swamp', 'Swamp'], life: 4 },
          P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'], life: 3 },
          P3: { life: 2 },
          P4: { life: 1 },
        },
        script: [P2('/^Cast Scenario Salve/'), cast('Dash Hopes', 'Scenario Salve')],
        expect: [life('P2', 3), life('P1', 4)],
      }),
    ).toEqual([]);
  });
  it('chalice-other-value — another mana value resolves', () => {
    expect(
      play('Chalice of the Void', {
        ...turn('P2'),
        seats: {
          P1: { battlefield: [{ card: 'Chalice of the Void', counters: { charge: 2 } }] },
          P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'] },
        },
        script: [P2('/^Cast Scenario Salve/')],
        expect: [life('P2', 43)],
      }),
    ).toEqual([]);
  });
  it('deep-cavern-bat-returns — the card returns to its owner’s hand when the Bat leaves', () => {
    expect(
      play('Deep-Cavern Bat', {
        seats: {
          P1: {
            hand: ['Deep-Cavern Bat', 'Scenario Doom'],
            battlefield: ['Swamp', 'Swamp', 'Swamp'],
          },
          P2: { hand: ['Scenario Salve'] },
        },
        script: [
          cast('Deep-Cavern Bat'),
          P1('/^Targets for Deep/', ['P2']),
          P1('Pass priority'),
          P1('/Scenario Salve/'),
          cast('Scenario Doom', 'Deep-Cavern Bat'),
        ],
        expect: [
          zone('P2', 'hand', ['Scenario Salve']),
          zone('P1', 'graveyard', ['Deep-Cavern Bat']),
        ],
      }),
    ).toEqual([]);
  });
  it('deep-cavern-bat-gone — nothing is exiled when the Bat already left', () => {
    expect(
      play('Deep-Cavern Bat', {
        seats: {
          P1: {
            hand: ['Deep-Cavern Bat', 'Scenario Doom'],
            battlefield: ['Swamp', 'Swamp', 'Swamp'],
          },
          P2: { hand: ['Scenario Salve'] },
        },
        script: [
          cast('Deep-Cavern Bat'),
          P1('/^Targets for Deep/', ['P2']),
          cast('Scenario Doom', 'Deep-Cavern Bat'),
        ],
        expect: [zone('P2', 'hand', ['Scenario Salve'])],
      }),
    ).toEqual([]);
  });
  it('oildeep-gearhulk-discard — the player discards the chosen card, then draws', () => {
    expect(
      play('Oildeep Gearhulk', {
        seats: {
          P1: { hand: ['Oildeep Gearhulk'], battlefield: ['Island', 'Island', 'Swamp', 'Swamp'] },
          P2: { hand: ['Scenario Salve'], libraryTop: ['Plains'] },
        },
        script: [
          cast('Oildeep Gearhulk'),
          P1('/^Targets for Oildeep/', ['P2']),
          P1('/Scenario Salve/'),
        ],
        expect: [zone('P2', 'graveyard', ['Scenario Salve']), zone('P2', 'hand', ['Plains'])],
      }),
    ).toEqual([]);
  });
  it('reality-smasher-discards — discarding a card lets the spell resolve', () => {
    expect(
      play('Reality Smasher', {
        ...turn('P2'),
        seats: {
          P1: { battlefield: ['Reality Smasher'] },
          P2: { hand: ['Scenario Doom', 'Island'], battlefield: ['Swamp'] },
        },
        script: [P2('/^Cast Scenario Doom/', ['Reality Smasher']), P2('/Island|^Yes|^Discard/')],
        expect: [
          zone('P1', 'graveyard', ['Reality Smasher']),
          zone('P2', 'graveyard', ['Island', 'Scenario Doom']),
        ],
      }),
    ).toEqual([]);
  });
  it('screaming-nemesis-creature — damage to a creature stops no player’s life gain', () => {
    expect(
      play('Screaming Nemesis', {
        seats: {
          P1: {
            hand: ['Scenario Shock', 'Scenario Salve'],
            battlefield: ['Screaming Nemesis', 'Mountain', 'Mountain'],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [
          cast('Scenario Shock', 'Screaming Nemesis'),
          P1('/^Targets for Screaming/', ['Scenario Bear']),
          cast('Scenario Salve'),
        ],
        expect: [life('P1', 43), zone('P2', 'graveyard', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('screaming-nemesis-other-players — only the damaged player is affected', () => {
    expect(
      play('Screaming Nemesis', {
        seats: {
          P1: {
            hand: ['Scenario Shock', 'Scenario Salve'],
            battlefield: ['Screaming Nemesis', 'Mountain', 'Mountain'],
          },
        },
        script: [
          cast('Scenario Shock', 'Screaming Nemesis'),
          P1('/^Targets for Screaming/', ['P2']),
          cast('Scenario Salve'),
        ],
        expect: [life('P1', 43), life('P2', 38)],
      }),
    ).toEqual([]);
  });
  it('dark-depths-counters-left — it stays while an ice counter is left', () => {
    expect(
      play('Dark Depths', {
        seats: {
          P1: {
            battlefield: [
              { card: 'Dark Depths', counters: { ice: 2 } },
              'Island',
              'Island',
              'Island',
            ],
          },
        },
        script: [P1('/Dark Depths/')],
        expect: [zone('P1', 'battlefield', ['Dark Depths'], ['Marit Lage'])],
      }),
    ).toEqual([]);
  });
  it('standstill-own-spell — your own spell gives your opponents the cards', () => {
    expect(
      play('Standstill', {
        seats: {
          P1: { hand: ['Scenario Salve'], battlefield: ['Standstill', 'Swamp'] },
          P2: { libraryTop: ['Plains', 'Island', 'Swamp'] },
        },
        script: [cast('Scenario Salve')],
        expect: [
          life('P1', 43),
          zone('P1', 'graveyard', ['Standstill']),
          zone('P2', 'hand', ['Plains', 'Island', 'Swamp']),
        ],
      }),
    ).toEqual([]);
  });
  it('diviner-of-mist-limit — a spell with mana value 5 can’t be cast', () => {
    expect(
      play('Diviner of Mist', {
        seats: {
          P1: {
            battlefield: ['Diviner of Mist'],
            graveyard: ['Scenario Epic', 'Scenario Salve'],
            libraryTop: ['Island', 'Island', 'Island', 'Island'],
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('/Scenario Salve/')],
        continue: { throughCombat: true },
        expect: [
          life('P1', 43),
          zone('P1', 'exile', ['Scenario Salve']),
          zone('P1', 'graveyard', ['Scenario Epic']),
        ],
      }),
    ).toEqual([]);
  });
  it('scholar-artifact — an artifact enters and is not exiled', () => {
    expect(
      play('Scholar of the Lost Trove', {
        seats: {
          P1: {
            hand: ['Scholar of the Lost Trove'],
            battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'],
            graveyard: ['Scenario Glass'],
          },
        },
        script: [cast('Scholar of the Lost Trove'), P1('/^(Yes|Use|Cast)/')],
        expect: [zone('P1', 'battlefield', ['Scenario Glass'])],
      }),
    ).toEqual([]);
  });
  it('curse-of-vitality-opponent — an opponent who attacks gains life too', () => {
    expect(
      play('Curse of Vitality', {
        continue: {
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
          throughNextTurn: true,
        },
        seats: {
          P1: { hand: ['Curse of Vitality'], battlefield: ['Plains', 'Plains', 'Plains'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [cast('Curse of Vitality', 'P3'), P2('Declare attackers', ['P3'])],
        expect: [life('P1', 42), life('P2', 42), life('P3', 38)],
      }),
    ).toEqual([]);
  });
  it('the-prydwen-later-turn — a Knight is 2/2 with no artifact this turn', () => {
    expect(
      play('The Prydwen, Steel Flagship', {
        continue: {
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
          throughNextTurn: true,
        },
        seats: {
          P1: {
            hand: ['Scenario Glass'],
            battlefield: ['The Prydwen, Steel Flagship', 'Plains', 'Plains'],
          },
          P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'], libraryTop: ['Island'] },
        },
        script: [cast('Scenario Glass'), P2('/^Cast Scenario Salve/')],
        expect: [{ stats: { card: 'Human Knight', power: 2, toughness: 2, player: 'P1' } }],
      }),
    ).toEqual([]);
  });
  it('wasitora-sacrifice — a player with a creature sacrifices it', () => {
    expect(
      play('Wasitora, Nekoru Queen', {
        seats: {
          P1: { battlefield: ['Wasitora, Nekoru Queen'] },
          P2: { battlefield: [{ card: 'Scenario Elf', tapped: true }] },
        },
        script: [P1('Declare attackers', ['P2'])],
        continue: { throughCombat: true },
        expect: [
          zone('P2', 'graveyard', ['Scenario Elf']),
          zone('P1', 'battlefield', [], ['Cat Dragon']),
        ],
      }),
    ).toEqual([]);
  });
  it('elvish-guidance-no-elves — no Elf adds nothing', () => {
    expect(
      play('Elvish Guidance', {
        seats: {
          P1: {
            hand: ['Scenario Boon', 'Scenario Salve'],
            battlefield: [
              'Island',
              { card: 'Elvish Guidance', attachedTo: { player: 'P1', card: 'Island' } },
            ],
          },
        },
        script: [cast('Scenario Salve')],
        expect: [life('P1', 43)],
      }),
    ).toEqual([]);
  });
  it('vernal-bloom-opponent — an opponent’s Forest gives them the extra mana', () => {
    expect(
      play('Vernal Bloom', {
        ...turn('P2'),
        seats: {
          P1: { battlefield: ['Vernal Bloom'] },
          P2: { hand: ['Scenario Boon'], battlefield: ['Forest'] },
        },
        script: [P2('/^Cast Scenario Boon/')],
        expect: [life('P2', 42)],
      }),
    ).toEqual([]);
  });
  it('horrid-shadowspinner-declined — no cards when declined', () => {
    expect(
      play('Horrid Shadowspinner', {
        seats: { P1: { battlefield: ['Horrid Shadowspinner'], libraryTop: ['Swamp'] } },
        script: [P1('Declare attackers', ['P2']), P1('/^(No|Decline|Don)/')],
        continue: { throughCombat: true },
        expect: [zone('P1', 'hand', [], ['Swamp'])],
      }),
    ).toEqual([]);
  });
  it('unread — mana abilities, madness counting and tokens that name their maker', () => {
    const reasons = (name: string, oracleText: string, typeLine = 'Enchantment') =>
      interpretCard({
        ...pinStore.get('Standstill'),
        name,
        oracleText,
        typeLine,
      }).unmodeledReasons.length;
    // Tapping an artifact for mana is an activation too, and those are not seen here.
    expect(
      reasons(
        'Scenario Avalanche',
        'Whenever an opponent activates an ability of an artifact they control, Scenario Avalanche deals 1 damage to that player.',
      ),
    ).toBeGreaterThan(0);
    expect(
      reasons(
        'Scenario Grime',
        'At the beginning of your upkeep, create a green Ooze creature token with "This token\'s power and toughness are each equal to the number of slime counters on Scenario Grime."',
      ),
    ).toBeGreaterThan(0);
    expect(
      reasons(
        'Scenario Extortion',
        'When you cast this spell, any player may pay {2}. If a player does, counter Scenario Extortion.\nYou gain 3 life.',
        'Sorcery',
      ),
    ).toBeGreaterThan(0);
  });
});
