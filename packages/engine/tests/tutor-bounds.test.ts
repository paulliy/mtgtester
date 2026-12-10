/**
 * Five readings that let a search, a life gain or a sweeper name something fixed only as the
 * spell or ability resolves:
 * - "a creature card with mana value X or less" (Green Sun's Zenith, Wargate) and "with mana value
 *   equal to 1 plus the sacrificed creature's mana value" (Birthing Pod): a mana value bound fixed
 *   as the search resolves (CR 608.2h), X only where the card announces one (CR 107.3);
 * - "the sacrificed permanent's mana value" (Reckoner's Bargain, Bosh): the one permanent the cost
 *   sacrificed, as it last existed (CR 113.7a);
 * - "a creature card with power 2 or less" / "with defender" / "a legendary card" / "a permanent
 *   card" / "a black card" (Imperial Recruiter, Shield-Wall Sentinel, Captain Sisay, Wargate,
 *   Mausoleum Secrets): search filters with stat, keyword, supertype, permanent and colour words;
 * - "you gain life equal to that creature's toughness" (Verdant Sun's Avatar, Angelic Chorus): the
 *   entering creature's toughness as the trigger resolves;
 * - "Choose a creature type. Destroy all creatures that aren't of the chosen type." (Kindred
 *   Dominance, Crippling Fear): the type is named as the spell resolves (CR 608.2d) and every "of
 *   the chosen type" after it reads that name.
 * The normal cast and activation paths for one card of each are in the scenario files named in
 * the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { conjure, copies, gameConfig, island, oracle, pump, pumpStrict, spawn } from './fixtures';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/tutor-bounds-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(20, island) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}

const creature = (
  name: string,
  manaCost: string,
  power: number,
  toughness: number,
  extra: Partial<OracleCard> = {},
): OracleCard =>
  oracle({
    name,
    typeLine: 'Creature — Beast',
    subtypes: ['Beast'],
    manaCost,
    power: String(power),
    toughness: String(toughness),
    ...extra,
  });

const lands = (ctx: GameContext, color: string, n: number): void => {
  for (let i = 0; i < n; i++)
    spawn(
      ctx,
      'P1',
      oracle({
        name: `Cost Land ${color}${i}`,
        typeLine: 'Land',
        oracleText: `{T}: Add {${color}}.`,
      }),
    );
};

/** The search's offered cards, then the named one put onto the battlefield or into hand. */
function searchFor(name: string, seen: string[][]) {
  return {
    prompt: 'search your library',
    answer: (decision: PendingDecision): DecisionOutcome => {
      seen.push(decision.options.map((option) => option.description));
      const index = decision.options.findIndex((option) => option.description.includes(name));
      expect(index, name).toBeGreaterThanOrEqual(0);
      return { index, targets: new Map() };
    },
  };
}

function castWithX(ctx: GameContext, objectId: string, x: number): void {
  const player = playerById(ctx, 'P1');
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload & { x?: number };
    return payload.kind === 'castSpell' && payload.objectId === objectId && payload.x === x;
  });
  expect(option, `cast with X=${x}`).toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
}

function priority(ctx: GameContext, sourceId: string, kind: 'castSpell' | 'activateAbility') {
  const player = playerById(ctx, 'P1');
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === kind && payload.objectId === sourceId;
  });
  expect(option).toBeDefined();
  return applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
    index: 0,
    targets: new Map(),
  });
}

const sacrificing =
  (name: string) =>
  (decision: PendingDecision): DecisionOutcome | undefined => {
    const index = decision.options.findIndex((option) => option.description.includes(name));
    return index < 0 ? undefined : { index, targets: new Map() };
  };

describe('resolution-time tutor bounds, sacrificed mana value, filters, toughness and chosen types', () => {
  it('tutor-bounds-parse — the pinned cards read their bounds, filters, toughness and chosen type', () => {
    for (const entry of fixture.cards)
      expect(interpretCard(entry.card).modeled, entry.card.name).toBe(true);
    expect(interpretCard(pinned("Green Sun's Zenith")).spellAbility?.effects[0]).toMatchObject({
      op: 'searchLibrary',
      maxManaValue: { kind: 'xValue' },
    });
    expect(
      interpretCard(pinned('Birthing Pod')).activatedAbilities[0]?.ability.effects[0],
    ).toMatchObject({
      op: 'searchLibrary',
      exactManaValue: { kind: 'plus', of: { kind: 'sacrificedManaValue' }, n: 1 },
    });
    expect(interpretCard(pinned('Kindred Dominance')).spellAbility?.effects).toEqual([
      {
        op: 'chooseCreatureTypeThen',
        then: [
          {
            op: 'destroyEach',
            selector: {
              kind: 'allOf',
              of: [
                { kind: 'not', of: { kind: 'chosenSubtype' } },
                { kind: 'type', value: 'Creature' },
              ],
            },
          },
        ],
      },
    ]);
  });

  it('tutor-bounds-x-needs-announcement — "mana value X or less" with no X to announce stays unmodeled', () => {
    const probe = (manaCost: string) =>
      interpretCard(
        oracle({
          name: 'Bound Probe',
          typeLine: 'Sorcery',
          manaCost,
          oracleText:
            'Search your library for a creature card with mana value X or less, put it onto the battlefield, then shuffle.',
        }),
      ).modeled;
    expect(probe('{X}{G}')).toBe(true);
    expect(probe('{2}{G}')).toBe(false);
    // "Choose a creature type." with nothing after it that reads the choice says nothing modeled.
    expect(
      interpretCard(
        oracle({
          name: 'Choice Probe',
          typeLine: 'Sorcery',
          manaCost: '{2}',
          oracleText: 'Choose a creature type. Draw a card.',
        }),
      ).modeled,
    ).toBe(false);
  });

  it("tutor-bounds-x — Green Sun's Zenith with X=2 offers only green creature cards of mana value 2 or less", () => {
    const ctx = pod('gsz');
    lands(ctx, 'G', 3);
    const zenith = conjure(ctx, 'P1', pinned("Green Sun's Zenith"), 'hand');
    for (const card of [
      creature('Zenith Elf', '{G}', 1, 1, { colors: ['G'] }),
      creature('Zenith Bear', '{1}{G}', 2, 2, { colors: ['G'] }),
      creature('Zenith Troll', '{2}{G}', 3, 3, { colors: ['G'] }),
      creature('Zenith Rat', '{B}', 1, 1, { colors: ['B'] }),
    ])
      conjure(ctx, 'P1', card, 'library');
    castWithX(ctx, zenith.id, 2);
    const seen: string[][] = [];
    pump(resolveTopOfStack(ctx), script([searchFor('Zenith Bear', seen)]));
    expect(seen[0]?.filter((option) => option.startsWith('Put')).sort()).toEqual([
      'Put Zenith Bear onto the battlefield',
      'Put Zenith Elf onto the battlefield',
    ]);
    expect(ctx.state.battlefield.some((perm) => perm.name === 'Zenith Bear')).toBe(true);
    // CR 608.2h-style self-shuffle: the Zenith goes back into the library.
    expect(playerById(ctx, 'P1').library.some((card) => card.name === "Green Sun's Zenith")).toBe(
      true,
    );
  });

  it("tutor-bounds-sacrificed-mana-value — Birthing Pod finds exactly one more than the sacrificed creature's mana value", () => {
    const ctx = pod('pod');
    lands(ctx, 'G', 2);
    const birthingPod = spawn(ctx, 'P1', pinned('Birthing Pod'));
    spawn(ctx, 'P1', creature('Pod Bear', '{1}{G}', 2, 2));
    for (const card of [
      creature('Pod Two', '{1}{G}', 2, 2),
      creature('Pod Three', '{2}{G}', 3, 3),
      creature('Pod Four', '{3}{G}', 4, 4),
    ])
      conjure(ctx, 'P1', card, 'library');
    pump(priority(ctx, birthingPod.id, 'activateAbility'), sacrificing('Pod Bear'), {
      strict: true,
    });
    expect(ctx.state.stack[0]?.triggerScope).toMatchObject({ sacrificedManaValue: 2 });
    const seen: string[][] = [];
    pump(resolveTopOfStack(ctx), script([searchFor('Pod Three', seen)]));
    expect(seen[0]?.filter((option) => option.startsWith('Put'))).toEqual([
      expect.stringContaining('Pod Three'),
    ]);
    expect(ctx.state.battlefield.some((perm) => perm.name === 'Pod Three')).toBe(true);
  });

  it("tutor-bounds-sacrificed-life — Reckoner's Bargain gains the sacrificed permanent's mana value", () => {
    const ctx = pod('bargain');
    lands(ctx, 'B', 2);
    const bargain = conjure(ctx, 'P1', pinned("Reckoner's Bargain"), 'hand');
    spawn(ctx, 'P1', oracle({ name: 'Bargain Relic', typeLine: 'Artifact', manaCost: '{5}' }));
    spawn(ctx, 'P1', creature('Bargain Rat', '{B}', 1, 1));
    pump(priority(ctx, bargain.id, 'castSpell'), sacrificing('Bargain Relic'), { strict: true });
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P1').life).toBe(45);
    expect(ctx.state.battlefield.some((perm) => perm.name === 'Bargain Rat')).toBe(true);
  });

  it('tutor-bounds-filter — Imperial Recruiter offers only creature cards with power 2 or less', () => {
    const ctx = pod('recruiter');
    lands(ctx, 'R', 3);
    const recruiter = conjure(ctx, 'P1', pinned('Imperial Recruiter'), 'hand');
    for (const card of [
      creature('Recruit Scout', '{W}', 1, 4),
      creature('Recruit Knight', '{1}{W}', 2, 2),
      creature('Recruit Giant', '{4}{R}', 5, 5),
      oracle({ name: 'Recruit Relic', typeLine: 'Artifact', manaCost: '{1}' }),
    ])
      conjure(ctx, 'P1', card, 'library');
    pumpStrict(priority(ctx, recruiter.id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    const seen: string[][] = [];
    pump(resolveTopOfStack(ctx), script([searchFor('Recruit Knight', seen)]));
    expect(seen[0]?.filter((option) => option.startsWith('Put')).sort()).toEqual([
      expect.stringContaining('Recruit Knight'),
      expect.stringContaining('Recruit Scout'),
    ]);
    expect(playerById(ctx, 'P1').hand.map((card) => card.name)).toEqual(['Recruit Knight']);
  });

  it('tutor-bounds-filter-cda — a "*" creature card in the library is judged by its characteristic-defining power (CR 604.3)', () => {
    const swarm = oracle({
      name: 'Recruit Swarm',
      typeLine: 'Creature — Insect',
      subtypes: ['Insect'],
      manaCost: '{2}{G}',
      power: '*',
      toughness: '*',
      oracleText:
        "Recruit Swarm's power and toughness are each equal to the number of creatures you control.",
    });
    expect(interpretCard(swarm).modeled).toBe(true);
    const offered = (extraCreatures: number): string[] => {
      const ctx = pod(`recruiter-cda-${extraCreatures}`);
      lands(ctx, 'R', 3);
      for (let i = 0; i < extraCreatures; i++)
        spawn(ctx, 'P1', creature(`Recruit Guard ${i}`, '{W}', 1, 1));
      const recruiter = conjure(ctx, 'P1', pinned('Imperial Recruiter'), 'hand');
      conjure(ctx, 'P1', swarm, 'library');
      conjure(ctx, 'P1', creature('Recruit Knight', '{1}{W}', 2, 2), 'library');
      pumpStrict(priority(ctx, recruiter.id, 'castSpell'));
      pumpStrict(resolveTopOfStack(ctx));
      pumpStrict(priorityCheckpoint(ctx));
      const seen: string[][] = [];
      pump(resolveTopOfStack(ctx), script([searchFor('Recruit Knight', seen)]));
      return (seen[0] ?? []).filter((option) => option.startsWith('Put')).sort();
    };
    // The Recruiter and one Guard: the Swarm is a 2/2 in the library, so it is offered.
    expect(offered(1)).toEqual([
      expect.stringContaining('Recruit Knight'),
      expect.stringContaining('Recruit Swarm'),
    ]);
    // The Recruiter and two Guards: a 3/3, so it is not.
    expect(offered(2)).toEqual([expect.stringContaining('Recruit Knight')]);
  });

  it("tutor-bounds-toughness — Verdant Sun's Avatar gains life equal to the entering creature's toughness", () => {
    const ctx = pod('avatar');
    spawn(ctx, 'P1', pinned("Verdant Sun's Avatar"));
    lands(ctx, 'G', 2);
    const wall = conjure(ctx, 'P1', creature('Avatar Wall', '{1}{G}', 0, 4), 'hand');
    pumpStrict(priority(ctx, wall.id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P1').life).toBe(44);
  });

  it('tutor-bounds-chosen-type — Kindred Dominance destroys every creature not of the named type, on both sides', () => {
    const ctx = pod('dominance');
    lands(ctx, 'B', 7);
    const dominance = conjure(ctx, 'P1', pinned('Kindred Dominance'), 'hand');
    const elfTyped = (name: string) =>
      oracle({
        name,
        typeLine: 'Creature — Elf',
        subtypes: ['Elf'],
        manaCost: '{G}',
        power: '1',
        toughness: '1',
      });
    spawn(ctx, 'P1', elfTyped('Dominance Elf'));
    spawn(ctx, 'P2', elfTyped('Enemy Elf'));
    spawn(ctx, 'P1', creature('Dominance Beast', '{G}', 2, 2));
    spawn(ctx, 'P2', creature('Enemy Beast', '{G}', 2, 2));
    pumpStrict(priority(ctx, dominance.id, 'castSpell'));
    pump(resolveTopOfStack(ctx), script([{ prompt: 'choose a creature type', choose: /^Elf$/ }]));
    expect(
      ctx.state.battlefield
        .filter((perm) => perm.name.includes('Elf') || perm.name.includes('Beast'))
        .map((perm) => perm.name)
        .sort(),
    ).toEqual(['Dominance Elf', 'Enemy Elf']);
  });

  it('tutor-bounds-chosen-type-any — Kindred Dominance can name a type no creature has, destroying every creature but a changeling', () => {
    const ctx = pod('dominance-any');
    lands(ctx, 'B', 7);
    const dominance = conjure(ctx, 'P1', pinned('Kindred Dominance'), 'hand');
    const elf = (name: string, oracleText = '') =>
      oracle({
        name,
        typeLine: 'Creature — Elf',
        subtypes: ['Elf'],
        manaCost: '{G}',
        power: '1',
        toughness: '1',
        oracleText,
      });
    spawn(ctx, 'P1', elf('Lone Elf'));
    spawn(ctx, 'P2', elf('Rival Elf'));
    spawn(ctx, 'P2', elf('Rival Changeling', 'Changeling'));
    pumpStrict(priority(ctx, dominance.id, 'castSpell'));
    let options: string[] = [];
    pump(
      resolveTopOfStack(ctx),
      script([
        {
          prompt: 'choose a creature type',
          answer: (decision) => {
            options = decision.options.map((option) => option.description);
            const index = options.findIndex((option) => option.includes('no creature here has'));
            return { index, targets: new Map() };
          },
        },
      ]),
    );
    expect(options).toContain('Elf');
    expect(options.filter((option) => option.includes('no creature here has'))).toHaveLength(1);
    expect(
      ctx.state.battlefield
        .filter((perm) => perm.name.includes('Elf') || perm.name.includes('Changeling'))
        .map((perm) => perm.name),
    ).toEqual(['Rival Changeling']);
  });

  it('tutor-bounds-chosen-type-computed — a type a creature has only from an effect can be named', () => {
    const ctx = pod('dominance-frog');
    lands(ctx, 'B', 7);
    const dominance = conjure(ctx, 'P1', pinned('Kindred Dominance'), 'hand');
    const frogged = spawn(ctx, 'P2', creature('Frogged Bear', '{1}{G}', 2, 2));
    spawn(ctx, 'P2', creature('Plain Bear', '{1}{G}', 2, 2));
    ctx.state.effects.push({
      id: 'eff-test-frog',
      sourceId: 'test-frogify',
      description: 'Frogged Bear is a 1/1 Frog',
      targetCardIds: [frogged.cardId],
      kind: 'becomeCreature',
      duration: 'permanent',
      becomeCreature: {
        addSubtypes: ['Frog'],
        replaceTypes: ['Creature'],
        power: 1,
        toughness: 1,
        addKeywords: [],
      },
      timestamp: ctx.state.nextTimestamp++,
    });
    pumpStrict(priority(ctx, dominance.id, 'castSpell'));
    pump(resolveTopOfStack(ctx), script([{ prompt: 'choose a creature type', choose: /^Frog$/ }]));
    expect(
      ctx.state.battlefield.filter((perm) => perm.name.includes('Bear')).map((perm) => perm.name),
    ).toEqual(['Frogged Bear']);
  });

  it('tutor-bounds-chosen-type-shrink — Crippling Fear spares the named type and the shrink lasts the turn', () => {
    const ctx = pod('fear');
    lands(ctx, 'B', 4);
    const fear = conjure(ctx, 'P1', pinned('Crippling Fear'), 'hand');
    const own = spawn(ctx, 'P1', creature('Fear Beast', '{G}', 4, 4));
    const enemy = spawn(
      ctx,
      'P2',
      oracle({
        name: 'Fear Zombie',
        typeLine: 'Creature — Zombie',
        subtypes: ['Zombie'],
        manaCost: '{B}',
        power: '4',
        toughness: '4',
      }),
    );
    pumpStrict(priority(ctx, fear.id, 'castSpell'));
    pump(resolveTopOfStack(ctx), script([{ prompt: 'choose a creature type', choose: /^Beast$/ }]));
    const zombie = ctx.state.battlefield.find((perm) => perm.id === enemy.id);
    const beast = ctx.state.battlefield.find((perm) => perm.id === own.id);
    expect(computeCharacteristics(ctx, zombie!).toughness).toBe(1);
    expect(computeCharacteristics(ctx, beast!).toughness).toBe(4);
    expect(ctx.state.effects.some((effect) => effect.targetCardIds?.includes(enemy.cardId))).toBe(
      true,
    );
    expect(ctx.state.effects.some((effect) => effect.targetCardIds?.includes(own.cardId))).toBe(
      false,
    );
  });
});
