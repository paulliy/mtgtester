/**
 * Two amount readings that name an object rather than count the board:
 * - "the sacrificed creature's power / toughness" (Greater Good, Altar of Dementia, Fling): the
 *   one creature the spell's or ability's cost sacrificed, as it last existed on the battlefield
 *   (CR 608.2h, 113.7a), recorded when the cost is paid and kept by a copy (CR 707.10);
 * - "target creature you control deals damage equal to its power to target creature you don't
 *   control" (Rabid Bite): the first target is the damage source and its power the amount, and
 *   nothing is dealt if either target is illegal as the spell resolves (CR 608.2b).
 * The normal cast and activation paths for one card of each are in the Altar of Dementia and
 * Rabid Bite scenario files.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import type { DecisionOutcome } from '../src/decisions';
import { queueSpellCopy } from '../src/stack/copy';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { moveObject, playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { conjure, copies, gameConfig, island, oracle, pump, pumpStrict, spawn } from './fixtures';
import { script } from './script';
import type { PendingDecision } from '../src/decisions';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/sacrifice-cost-power-oracle.json', import.meta.url), 'utf8'),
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

const creature = (name: string, power: number, toughness: number, oracleText = ''): OracleCard =>
  oracle({
    name,
    typeLine: 'Creature — Beast',
    power: String(power),
    toughness: String(toughness),
    oracleText,
  });
const mountains = (ctx: GameContext, n: number): void => {
  for (let i = 0; i < n; i++)
    spawn(
      ctx,
      'P1',
      oracle({ name: `Cost Mountain ${i}`, typeLine: 'Land', oracleText: '{T}: Add {R}.' }),
    );
};

/** Answer each sacrifice prompt with the named permanent; anything else throws. */
const sacrificing =
  (name: string) =>
  (decision: PendingDecision): DecisionOutcome | undefined => {
    const index = decision.options.findIndex((option) => option.description.includes(name));
    return index < 0 ? undefined : { index, targets: new Map() };
  };

function activate(
  ctx: GameContext,
  sourceId: string,
  targets: Map<number, string>,
  sacrifice?: string,
): void {
  const player = playerById(ctx, 'P1');
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'activateAbility' && payload.objectId === sourceId;
  });
  expect(option).toBeDefined();
  const gen = applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
    index: 0,
    targets,
  });
  if (sacrifice === undefined) pumpStrict(gen);
  else pump(gen, sacrificing(sacrifice), { strict: true });
}

function cast(
  ctx: GameContext,
  objectId: string,
  targets: Map<number, string>,
  sacrifice?: string,
): void {
  const player = playerById(ctx, 'P1');
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === objectId;
  });
  expect(option).toBeDefined();
  const gen = applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
    index: 0,
    targets,
  });
  if (sacrifice === undefined) pumpStrict(gen);
  else pump(gen, sacrificing(sacrifice), { strict: true });
}

const counters = (perm: EnginePermanent, n: number): void => {
  perm.counters['+1/+1'] = n;
};

describe('the sacrificed creature and bite damage', () => {
  it('sacrifice-cost-power-parse — the pinned cards read the sacrificed creature, its own power and the bite', () => {
    for (const name of [
      'Greater Good',
      'Altar of Dementia',
      'Fling',
      'Thud',
      "Kazuul's Fury // Kazuul's Cliffs",
      "Life's Legacy",
      'Ghoulcaller Gisa',
      'Brion Stoutarm',
      'Miren, the Moaning Well',
      'Disciple of Griselbrand',
      'Rabid Bite',
      'Stump Stomp // Burnwillow Clearing',
      'Hard-Hitting Question',
      'Jagged-Scar Archers',
      'Mindcrank',
      'Space-Time Anomaly',
      'Lich Lord of Unx',
      'Go-Shintai of Lost Wisdom',
      'Razorgrass Ambush // Razorgrass Field',
      'Kabira Takedown // Kabira Plateau',
    ])
      expect(interpretCard(pinned(name)).modeled, name).toBe(true);
    expect(
      interpretCard(pinned('Altar of Dementia')).activatedAbilities[0]?.ability.effects,
    ).toEqual([{ op: 'millTargetPlayer', target: 0, count: { kind: 'sacrificedPower' } }]);
    expect(
      interpretCard(pinned('Miren, the Moaning Well')).activatedAbilities.at(-1)?.ability.effects,
    ).toEqual([{ op: 'gainLife', amount: { kind: 'sacrificedToughness' } }]);
    expect(interpretCard(pinned('Fling')).spellAbility?.effects).toEqual([
      { op: 'dealDamage', target: 0, amount: { kind: 'sacrificedPower' } },
    ]);
    expect(interpretCard(pinned('Rabid Bite')).spellAbility?.targets).toEqual([
      { kind: 'creature', controller: 'you' },
      { kind: 'creature', controller: 'opponent' },
    ]);
    expect(interpretCard(pinned('Rabid Bite')).spellAbility?.effects).toEqual([
      { op: 'dealDamage', target: 1, amount: { kind: 'powerOfTarget', target: 0 }, source: 0 },
    ]);
    expect(
      interpretCard(pinned('Jagged-Scar Archers')).activatedAbilities[0]?.ability.effects,
    ).toEqual([{ op: 'dealDamage', target: 0, amount: { kind: 'powerOfSource' } }]);
    // Momentous Fall reads both numbers; tests/batch62.test.ts casts it.
    expect(interpretCard(pinned('Momentous Fall')).modeled).toBe(true);
    // A "where X is" over two verbs binds X for both (Dina): life and counters each read the
    // sacrificed creature's power.
    expect(
      interpretCard(pinned('Dina, Essence Brewer')).activatedAbilities[0]?.ability.effects,
    ).toEqual([
      { op: 'gainLife', amount: { kind: 'sacrificedPower' } },
      { op: 'putCounters', target: 0, counter: '+1/+1', count: { kind: 'sacrificedPower' } },
    ]);
  });

  it('sacrifice-cost-power-needs-one-sacrifice — only a cost that sacrifices exactly one permanent names "the sacrificed creature"', () => {
    const probe = (typeLine: string, oracleText: string) =>
      interpretCard(oracle({ name: 'Sacrifice Probe', typeLine, manaCost: '{2}', oracleText }));
    expect(
      probe(
        'Artifact',
        "{T}, Sacrifice a creature: Draw cards equal to the sacrificed creature's power.",
      ).modeled,
    ).toBe(true);
    for (const [typeLine, text] of [
      ['Artifact', "{T}: Draw cards equal to the sacrificed creature's power."],
      [
        'Artifact',
        "{T}, Sacrifice two creatures: Draw cards equal to the sacrificed creature's power.",
      ],
      ['Sorcery', "Draw cards equal to the sacrificed creature's power."],
    ] as const) {
      const result = probe(typeLine, text);
      expect(result.modeled, text).toBe(false);
      expect(result.unmodeledReasons.join(' '), text).toMatch(/sacrificedPower/);
    }
  });

  it("sacrifice-cost-power-activation — Altar of Dementia mills by the chosen creature's last known power, counters included", () => {
    const ctx = pod('sacrificed-altar');
    const altar = spawn(ctx, 'P1', pinned('Altar of Dementia'));
    const big = spawn(ctx, 'P1', creature('Altar Bear', 2, 2));
    counters(big, 2);
    spawn(ctx, 'P1', creature('Altar Squirrel', 1, 1));
    const library = playerById(ctx, 'P2').library.length;
    activate(ctx, altar.id, new Map([[0, 'P2']]), 'Altar Bear');
    expect(ctx.state.battlefield.some((perm) => perm.id === big.id)).toBe(false);
    expect(ctx.state.stack[0]?.triggerScope).toMatchObject({
      sacrificedPower: 4,
      sacrificedToughness: 4,
    });
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P2').library.length).toBe(library - 4);
    expect(playerById(ctx, 'P2').graveyard).toHaveLength(4);
  });

  it('sacrifice-cost-power-only-candidate — with one creature the sacrifice is forced and still recorded', () => {
    const ctx = pod('sacrificed-greater-good');
    const goodness = spawn(ctx, 'P1', pinned('Greater Good'));
    spawn(ctx, 'P1', creature('Greater Ox', 3, 5));
    const player = playerById(ctx, 'P1');
    for (const letter of ['A', 'B', 'C'])
      conjure(ctx, 'P1', oracle({ name: `Good Card ${letter}`, typeLine: 'Artifact' }), 'hand');
    activate(ctx, goodness.id, new Map());
    // The Ox's power is 3: draw three Islands, then discard three cards.
    pump(
      resolveTopOfStack(ctx),
      script(
        ['A', 'B', 'C'].map((letter, index) => ({
          prompt: `Discard a card (${index + 1} of 3)`,
          choose: `Good Card ${letter}`,
        })),
      ),
    );
    expect(player.hand.map((card) => card.name)).toEqual(['Island', 'Island', 'Island']);
    expect(player.graveyard.map((card) => card.name).sort()).toEqual([
      'Good Card A',
      'Good Card B',
      'Good Card C',
      'Greater Ox',
    ]);
  });

  it("sacrifice-cost-power-tokens — Ghoulcaller Gisa makes one Zombie per point of the other creature's power", () => {
    const ctx = pod('sacrificed-gisa');
    spawn(ctx, 'P1', oracle({ name: 'Gisa Swamp', typeLine: 'Land', oracleText: '{T}: Add {B}.' }));
    const gisa = spawn(ctx, 'P1', pinned('Ghoulcaller Gisa'));
    const ogre = spawn(ctx, 'P1', creature('Gisa Ogre', 3, 3));
    activate(ctx, gisa.id, new Map());
    // Gisa itself is never a candidate ("another creature"), so the Ogre is the forced choice.
    expect(ctx.state.battlefield.some((perm) => perm.id === ogre.id)).toBe(false);
    expect(ctx.state.battlefield.some((perm) => perm.id === gisa.id)).toBe(true);
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.battlefield.filter((perm) => perm.name === 'Zombie')).toHaveLength(3);
  });

  it('sacrifice-cost-power-self — Disciple of Griselbrand may sacrifice itself and gains its last known toughness', () => {
    const ctx = pod('sacrificed-disciple');
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Disciple Plains', typeLine: 'Land', oracleText: '{T}: Add {W}.' }),
    );
    const disciple = spawn(ctx, 'P1', pinned('Disciple of Griselbrand'));
    counters(disciple, 2);
    spawn(ctx, 'P1', creature('Disciple Rat', 1, 1));
    activate(ctx, disciple.id, new Map(), 'Sacrifice Disciple of Griselbrand');
    expect(ctx.state.battlefield.some((perm) => perm.id === disciple.id)).toBe(false);
    pumpStrict(resolveTopOfStack(ctx));
    // A 1/1 with two +1/+1 counters when it was sacrificed: 3 life.
    expect(playerById(ctx, 'P1').life).toBe(43);
  });

  it("sacrifice-cost-power-spell — Fling deals the sacrificed creature's power, and a copy deals it too", () => {
    const ctx = pod('sacrificed-fling');
    mountains(ctx, 2);
    const fling = conjure(ctx, 'P1', pinned('Fling'), 'hand');
    const giant = spawn(ctx, 'P1', creature('Fling Giant', 5, 5));
    spawn(ctx, 'P1', creature('Fling Goblin', 1, 1));
    cast(ctx, fling.id, new Map([[0, 'P2']]), 'Fling Giant');
    expect(ctx.state.battlefield.some((perm) => perm.id === giant.id)).toBe(false);
    const copy = queueSpellCopy(ctx, ctx.state.stack[0]!, 'P1');
    expect(copy.triggerScope?.sacrificedPower).toBe(5);
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P2').life).toBe(35);
    pumpStrict(resolveTopOfStack(ctx));
    expect(playerById(ctx, 'P2').life).toBe(30);
  });

  it('bite-damage — the creature deals damage equal to its power, as the source (lifelink applies)', () => {
    const ctx = pod('bite');
    mountains(ctx, 1);
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Bite Forest', typeLine: 'Land', oracleText: '{T}: Add {G}.' }),
    );
    const bite = conjure(ctx, 'P1', pinned('Rabid Bite'), 'hand');
    const biter = spawn(ctx, 'P1', creature('Bite Wolf', 3, 3, 'Lifelink'));
    const prey = spawn(ctx, 'P2', creature('Bite Prey', 2, 3));
    cast(
      ctx,
      bite.id,
      new Map([
        [0, biter.id],
        [1, prey.id],
      ]),
    );
    pumpStrict(resolveTopOfStack(ctx));
    // Damage from the Wolf, not the spell: lifelink applies (CR 702.15b).
    expect(prey.damageMarked).toBe(3);
    expect(playerById(ctx, 'P1').life).toBe(43);
  });

  it('bite-illegal-source — no damage when the biting creature has left before resolution', () => {
    const ctx = pod('bite-fizzle');
    mountains(ctx, 1);
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Bite Forest', typeLine: 'Land', oracleText: '{T}: Add {G}.' }),
    );
    const bite = conjure(ctx, 'P1', pinned('Rabid Bite'), 'hand');
    const biter = spawn(ctx, 'P1', creature('Bite Wolf', 3, 3));
    const prey = spawn(ctx, 'P2', creature('Bite Prey', 2, 3));
    cast(
      ctx,
      bite.id,
      new Map([
        [0, biter.id],
        [1, prey.id],
      ]),
    );
    pumpStrict(moveObject(ctx, biter, { zone: 'graveyard' }));
    pumpStrict(resolveTopOfStack(ctx));
    const survivor = ctx.state.battlefield.find((perm) => perm.id === prey.id);
    expect(survivor?.damageMarked ?? 0).toBe(0);
  });

  it('bite-own-power — Jagged-Scar Archers deals its own power, and only to a creature with flying', () => {
    const ctx = pod('archers');
    const archers = spawn(ctx, 'P1', pinned('Jagged-Scar Archers'));
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Archer Elf', typeLine: 'Creature — Elf', power: '1', toughness: '1' }),
    );
    const bird = spawn(ctx, 'P2', creature('Archer Target Bird', 2, 2, 'Flying'));
    const walker = spawn(ctx, 'P2', creature('Archer Target Walker', 1, 1));
    expect(
      interpretCard(pinned('Jagged-Scar Archers')).activatedAbilities[0]?.ability.targets,
    ).toEqual([{ kind: 'creature', filter: { kind: 'hasKeyword', keyword: 'flying' } }]);
    activate(ctx, archers.id, new Map([[0, bird.id]]));
    pumpStrict(resolveTopOfStack(ctx));
    // Two Elves, the Archers and the Archer Elf, make it a 2/2.
    expect(bird.damageMarked).toBe(2);
    expect(walker.damageMarked).toBe(0);
  });
});
