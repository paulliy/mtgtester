import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { resolveTopOfStack } from '../src/stack/stack';
import { computeCharacteristics } from '../src/effects/continuous';
import { createGame } from '../src/state/game';
import { bear, copies, forest, gameConfig, oracle, pump, spawn } from './fixtures';

// Revelsong Horn Oracle text, also reached by the browser-trial-batch-2026-09-05:s1:g1 replay.
const hornCard = () =>
  oracle({
    name: 'Revelsong Horn',
    typeLine: 'Artifact',
    manaCost: '{2}',
    oracleText:
      '{1}, {T}, Tap an untapped creature you control: Target creature gets +1/+1 until end of turn.',
  });
const elfCard = () => oracle({ name: 'Mana Creature', oracleText: '{T}: Add {G}.' });
function setup() {
  const ctx = createGame(
    gameConfig(
      [0, 1, 2, 3].map(() => ({ cards: copies(4, forest) })),
      { seed: 'horn-payment' },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  const player = ctx.state.players.find((p) => p.id === 'P1')!;
  const horn = spawn(ctx, 'P1', hornCard());
  const elf = spawn(ctx, 'P1', elfCard());
  const activation = () =>
    computePriorityOptions(ctx, player).find((option) => {
      const payload = option.payload as PriorityActionPayload;
      return payload.kind === 'activateAbility' && payload.objectId === horn.id;
    });
  return { ctx, player, horn, elf, activation };
}
describe('joint mana and creature tap payment', () => {
  it('does not offer Horn when the only creature must also provide its mana', () => {
    const { activation } = setup();
    expect(activation()).toBeUndefined();
  });
  it('reserves the mana creature while paying Horn and resolves the buff', () => {
    const { ctx, player, horn, elf, activation } = setup();
    const creature = spawn(ctx, 'P1', bear());
    const choice = activation();
    expect(choice).toBeDefined();
    pump(
      applyPriorityAction(ctx, player, choice!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map([[0, creature.id]]),
      }),
    );
    expect(horn.tapped).toBe(true);
    expect(elf.tapped).toBe(true);
    expect(creature.tapped).toBe(true);
    expect(ctx.state.stack).toHaveLength(1);
    pump(resolveTopOfStack(ctx));
    expect(computeCharacteristics(ctx, creature).power).toBe(3);
  });
  it.each([0, 1])('keeps both payable creature choices available (choice %i)', (chosen) => {
    const { ctx, player, elf, activation } = setup();
    const second = spawn(ctx, 'P1', oracle({ ...elfCard(), name: 'Second Mana Creature' }));
    const choice = activation();
    expect(choice).toBeDefined();
    const seen: string[][] = [];
    pump(
      applyPriorityAction(ctx, player, choice!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map([[0, elf.id]]),
      }),
      (decision) => {
        seen.push(decision.options.map((o) => o.description));
        expect(decision.options).toHaveLength(2);
        return { index: chosen, targets: new Map() };
      },
    );
    expect(seen).toHaveLength(1);
    expect(elf.tapped).toBe(true);
    expect(second.tapped).toBe(true);
  });
});

describe('an ability that sacrifices or exiles its own source, beside a sacrifice for mana', () => {
  // Nettle Guard's Oracle text; Phyrexian Altar paid its {1} by sacrificing it (random deck 884).
  const guardCard = (cost: string) =>
    oracle({
      name: 'Nettle Guard',
      typeLine: 'Creature — Mouse Soldier',
      manaCost: '{1}{W}',
      oracleText: `{1}, ${cost} this creature: Destroy target artifact or enchantment.`,
    });
  const altarCard = () =>
    oracle({
      name: 'Phyrexian Altar',
      typeLine: 'Artifact',
      manaCost: '{3}',
      oracleText: 'Sacrifice a creature: Add one mana of any color.',
      power: null,
      toughness: null,
    });
  function guardBeside(cost: string) {
    const { ctx, player, horn, elf } = setup();
    // Only the Altar can make mana here.
    ctx.state.battlefield = ctx.state.battlefield.filter((p) => p !== horn && p !== elf);
    const guard = spawn(ctx, 'P1', guardCard(cost));
    const altar = spawn(ctx, 'P1', altarCard());
    const activation = () =>
      computePriorityOptions(ctx, player).find((option) => {
        const payload = option.payload as PriorityActionPayload;
        return payload.kind === 'activateAbility' && payload.objectId === guard.id;
      });
    return { ctx, player, guard, altar, activation };
  }

  it('does not sacrifice for mana the creature its own cost taps, which would be gone (CR 601.2h)', () => {
    const { ctx, player, activation } = guardBeside('{T}, Sacrifice');
    ctx.state.battlefield = ctx.state.battlefield.filter((p) => p.name === 'Phyrexian Altar');
    const tapper = spawn(
      ctx,
      'P1',
      oracle({ name: 'Test Tapper', oracleText: '{1}, {T}: You gain 1 life.' }),
    );
    const option = () =>
      computePriorityOptions(ctx, player).find((one) => {
        const payload = one.payload as PriorityActionPayload;
        return payload.kind === 'activateAbility' && payload.objectId === tapper.id;
      });
    expect(activation()).toBeUndefined();
    expect(option()).toBeUndefined();
    spawn(ctx, 'P1', bear());
    const choice = option();
    expect(choice).toBeDefined();
    pump(
      applyPriorityAction(ctx, player, choice!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
      () => undefined,
      { strict: true },
    );
    expect(tapper.tapped).toBe(true);
    expect(ctx.state.battlefield).toContain(tapper);
    expect(player.graveyard).toHaveLength(1);
  });

  it.each(['Sacrifice', 'Exile'])('is not payable with the source alone (%s)', (cost) => {
    expect(guardBeside(cost).activation()).toBeUndefined();
  });

  it.each([
    ['Sacrifice', ['Grizzly Bears', 'Nettle Guard'], []],
    ['Exile', ['Grizzly Bears'], ['Nettle Guard']],
  ])('spends another creature for the mana (%s)', (cost, graveyard, exile) => {
    const { ctx, player, altar, activation } = guardBeside(cost);
    const fodder = spawn(ctx, 'P1', oracle({ ...bear(), name: 'Grizzly Bears' }));
    const choice = activation();
    expect(choice).toBeDefined();
    pump(
      applyPriorityAction(ctx, player, choice!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map([[0, altar.id]]),
      }),
      () => undefined,
      { strict: true },
    );
    expect(ctx.state.battlefield).not.toContain(fodder);
    expect(player.graveyard.map((card) => card.name).sort()).toEqual(graveyard);
    expect(ctx.state.exile.map((card) => card.name)).toEqual(exile);
    expect(ctx.state.stack).toHaveLength(1);
  });
});

describe('a permanent tapped for an ability, beside other ways to use it for mana', () => {
  const creature = (name: string, oracleText = '') => oracle({ name, oracleText });
  const artifact = (name: string, oracleText: string) =>
    oracle({
      name,
      typeLine: 'Artifact',
      manaCost: '{1}',
      oracleText,
      power: null,
      toughness: null,
    });
  const altar = () =>
    artifact('Phyrexian Altar', 'Sacrifice a creature: Add one mana of any color.');
  const drum = () =>
    artifact(
      'Springleaf Drum',
      '{T}, Tap an untapped creature you control: Add one mana of any color.',
    );
  const shire = () =>
    artifact('Test Shire', '{1}, {T}, Tap an untapped creature you control: You gain 1 life.');
  const grove = () =>
    artifact(
      'Test Grove',
      '{1}, {T}, Tap two untapped creatures you control, Sacrifice this artifact: You gain 1 life.',
    );

  function board(...cards: ReturnType<typeof oracle>[]) {
    const { ctx, player } = setup();
    ctx.state.battlefield = [];
    const [source, ...rest] = cards.map((card) => spawn(ctx, 'P1', card));
    const activate = (choose = 0) => {
      const option = computePriorityOptions(ctx, player).find((one) => {
        const payload = one.payload as PriorityActionPayload;
        return payload.kind === 'activateAbility' && payload.objectId === source!.id;
      });
      if (option === undefined) return false;
      pump(
        applyPriorityAction(ctx, player, option.payload as PriorityActionPayload, {
          index: 0,
          targets: new Map(),
        }),
        (decision) => {
          expect(decision.prompt).toMatch(/to tap as an activation cost/);
          return { index: choose, targets: new Map() };
        },
        { strict: true },
      );
      return true;
    };
    return { ctx, player, source: source!, rest, activate };
  }

  it('is not payable by sacrificing the one creature it taps (CR 601.2g-h)', () => {
    const { activate } = board(shire(), altar(), creature('Tapped Bear'));
    expect(activate()).toBe(false);
  });

  it.each([0, 1])('sacrifices the other creature for the mana (tap choice %i)', (choice) => {
    const { ctx, player, activate } = board(
      shire(),
      altar(),
      creature('First Bear'),
      creature('Second Bear'),
    );
    expect(activate(choice)).toBe(true);
    const kept = ['First Bear', 'Second Bear'][choice]!;
    expect(player.graveyard.map((card) => card.name)).toEqual(
      ['First Bear', 'Second Bear'].filter((name) => name !== kept),
    );
    expect(ctx.state.battlefield.find((p) => p.name === kept)?.tapped).toBe(true);
    expect(ctx.state.stack).toHaveLength(1);
  });

  it('counts a creature already tapped for the same cost (two to tap)', () => {
    const cost = '{1}, {T}, Tap two untapped creatures you control: You gain 1 life.';
    const bears = [creature('First Bear'), creature('Second Bear')];
    expect(board(artifact('Test Pair', cost), altar(), ...bears).activate()).toBe(false);
    const { ctx, player, activate } = board(
      artifact('Test Pair', cost),
      altar(),
      ...bears,
      creature('Third Bear'),
    );
    expect(activate()).toBe(true);
    expect(player.graveyard).toHaveLength(1);
    expect(ctx.state.battlefield.filter((p) => p.name.endsWith('Bear') && p.tapped)).toHaveLength(
      2,
    );
  });

  // The mana comes first here, because the source is sacrificed (Grove of the Guardian).
  it.each([
    ['a mana creature', creature('Mana Elf', '{T}: Add {G}.'), null],
    ['a creature tapped by Springleaf Drum', creature('First Bear'), drum()],
    ['a creature sacrificed to Phyrexian Altar', creature('First Bear'), altar()],
  ])('keeps the creatures it still has to tap: %s', (_label, first, maker) => {
    const makers = maker === null ? [] : [maker];
    expect(board(grove(), ...makers, first, creature('Second Bear')).activate()).toBe(false);
    const { ctx, player, activate } = board(
      grove(),
      ...makers,
      first,
      creature('Second Bear'),
      creature('Third Bear'),
      ...(maker === null ? [artifact('Mana Rock', '{T}: Add {C}.')] : []),
    );
    expect(activate()).toBe(true);
    expect(player.graveyard.map((card) => card.name)).toContain('Test Grove');
    expect(ctx.state.stack).toHaveLength(1);
  });

  it('may tap its own source for the mana when its cost does not', () => {
    const { source, rest, activate } = board(
      creature(
        'Test Mystic',
        '{T}: Add {G}.\n{1}, Tap an untapped creature you control: You gain 1 life.',
      ),
      creature('Tapped Bear'),
    );
    expect(activate()).toBe(true);
    expect([source.tapped, rest[0]!.tapped]).toEqual([true, true]);
  });
});
