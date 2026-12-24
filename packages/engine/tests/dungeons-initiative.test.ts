/**
 * Venturing into the dungeon (CR 309, 701.49) and the initiative (CR 726).
 *
 * - 309.4c: each room is a triggered ability of the dungeon, controlled by the dungeon's owner.
 * - 309.5a, 701.49b: the venture marker follows an arrow, and its owner picks when there are two.
 * - 309.6, 309.7: a finished dungeon leaves the game once no room ability of it is pending.
 * - 701.49d: "venture into Undercity" is the only way into Undercity, and only a way in.
 * - 726.2: taking the initiative, the holder's upkeep and combat damage to them all trigger.
 * - 726.4, 726.5: it passes on when its holder leaves, and can be taken again by who has it.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { DUNGEONS } from '../src/cards/dungeons';
import { interpretCard } from '../src/cards/interpret';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { computeCharacteristics } from '../src/effects/continuous';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { takeInitiative, ventureIntoDungeon } from '../src/state/dungeons';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { runCombatAndExtraCombats } from '../src/turn/turn';
import { buildSpectatorState } from '../src/view/spectator';
import {
  bear,
  conjure,
  copies,
  declareAttacks,
  forest,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const printed = (
  JSON.parse(readFileSync(new URL('./fixtures/dungeons-oracle.json', import.meta.url), 'utf8')) as {
    dungeons: { name: string; oracleText: string }[];
  }
).dungeons;
const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/dungeons-initiative-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards;
const pinned = (name: string): OracleCard => {
  const entry = pins.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const rock = oracle({ name: 'Lab Rock', typeLine: 'Artifact', oracleText: '' });
const giant = oracle({
  name: 'Lab Giant',
  typeLine: 'Creature — Giant',
  power: '5',
  toughness: '5',
});

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(20, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 4,
    phase: 'precombatMain',
    step: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}
const p = (ctx: GameContext, id: string) => playerById(ctx, id);

/**
 * Answers each unforced decision with the next step, which must match an option's description.
 * `target` steps name the object an ability targets instead. Every step must be used.
 */
type Step = string | { target: string };
function answers(steps: Step[], asked: string[] = []) {
  const left = [...steps];
  const answer = (decision: PendingDecision): DecisionOutcome => {
    asked.push(...decision.options.map((option) => option.description));
    const step = left.shift();
    if (step === undefined) throw new Error(`unexpected decision: ${decision.prompt}`);
    if (typeof step !== 'string') {
      const slot = decision.options[0]?.targets?.[0];
      if (slot === undefined || !slot.options.includes(step.target))
        throw new Error(`${step.target} is not a target of: ${decision.prompt}`);
      return { index: 0, targets: new Map([[slot.slot, step.target]]) };
    }
    const index = decision.options.findIndex((option) => option.description.includes(step));
    if (index < 0)
      throw new Error(
        `no "${step}" in ${decision.prompt}: ${decision.options.map((o) => o.description).join(' | ')}`,
      );
    return { index, targets: new Map() };
  };
  return { answer, done: () => expect(left, 'unused steps').toEqual([]) };
}

/** Run `gen`, then every trigger it leads to, answering with `steps` in order. */
function settle(ctx: GameContext, gen: ReturnType<typeof ventureIntoDungeon>, steps: Step[] = []) {
  const asked: string[] = [];
  const { answer, done } = answers(steps, asked);
  pump(gen, answer, { strict: true });
  pump(priorityCheckpoint(ctx), answer, { strict: true });
  while (ctx.state.stack.length > 0) {
    pump(resolveTopOfStack(ctx), answer, { strict: true });
    pump(priorityCheckpoint(ctx), answer, { strict: true });
  }
  done();
  return asked;
}
const venture = (ctx: GameContext, steps: Step[] = [], named?: string, id = 'P1') =>
  settle(ctx, ventureIntoDungeon(ctx, p(ctx, id), 'Test', named), steps);
/** Put P1's venture marker straight on a room, without its ability. */
const stand = (ctx: GameContext, name: string, room: string) => {
  p(ctx, 'P1').dungeon = { id: 'dungeon-test', name, room };
};
function* checkpoint(ctx: GameContext) {
  yield* priorityCheckpoint(ctx);
}
const at = (ctx: GameContext, id = 'P1') => p(ctx, id).dungeon?.room;
const named = (ctx: GameContext, name: string, id = 'P1') =>
  ctx.state.battlefield.filter((perm) => perm.name === name && perm.controllerId === id);
const power = (ctx: GameContext, perm: EnginePermanent) => computeCharacteristics(ctx, perm).power;
const lives = (ctx: GameContext) => ctx.state.players.map((player) => player.life);

function combat(ctx: GameContext, attackers: readonly EnginePermanent[], defender: string) {
  Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat', combat: null });
  pump(
    runCombatAndExtraCombats(ctx),
    (decision) => {
      if (decision.presentationAttackDeclaration !== undefined)
        return declareAttacks(decision, (id) =>
          attackers.some((attacker) => attacker.id === id) ? defender : null,
        );
      const pass = decision.options.findIndex((option) => option.type === 'pass');
      return { index: Math.max(pass, 0), targets: new Map() };
    },
    { strict: true },
  );
}

describe('the dungeon cards', () => {
  it('have the printed rooms, in order, with the printed arrows', () => {
    expect(DUNGEONS.map((dungeon) => dungeon.name)).toEqual(printed.map((entry) => entry.name));
    for (const [index, dungeon] of DUNGEONS.entries()) {
      const lines = dungeon.rooms.map(
        (room) =>
          `${room.name} — ${room.text}${room.leadsTo.length === 0 ? '' : ` (Leads to: ${room.leadsTo.join(', ')})`}`,
      );
      const text = (printed[index] as { oracleText: string }).oracleText.split('\n');
      expect(lines).toEqual(dungeon.onlyByName === true ? text.slice(1) : text);
      for (const room of dungeon.rooms)
        for (const next of room.leadsTo)
          expect(dungeon.rooms.map((entry) => entry.name)).toContain(next);
    }
  });

  it('do what the grammar reads from the same words, wherever it reads them', () => {
    const read = DUNGEONS.flatMap((dungeon) => dungeon.rooms).filter((room) => {
      const def = interpretCard(
        oracle({ name: 'Lab Spell', typeLine: 'Sorcery', oracleText: room.text }),
      );
      if (!def.modeled || def.spellAbility === null || def.spellAbility === undefined) return false;
      expect(def.spellAbility.targets, room.name).toEqual(room.targets);
      // The grammar prints "Token Creature" in some type lines, which no rule reads.
      const plain = (value: unknown) =>
        JSON.parse(JSON.stringify(value).replaceAll('"Token Creature', '"Creature')) as unknown;
      expect(plain(def.spellAbility.effects), room.name).toEqual(plain(room.effects));
      return true;
    });
    // The other rooms' wordings belong to no card the grammar reads yet.
    expect(read.length).toBeGreaterThanOrEqual(17);
  });
});

describe('venturing into the dungeon', () => {
  it('offers the three dungeons, never Undercity, and starts in the topmost room', () => {
    const ctx = pod('enter');
    const asked = venture(ctx, ['Lost Mine of Phandelver', 'Keep']);
    expect(asked.slice(0, 3).map((option) => option.split(' (')[0])).toEqual([
      'Lost Mine of Phandelver',
      'Dungeon of the Mad Mage',
      'Tomb of Annihilation',
    ]);
    expect(at(ctx)).toBe('Cave Entrance');
  });

  it('follows an arrow each time and lets the player choose between two', () => {
    const ctx = pod('follow');
    stand(ctx, 'Lost Mine of Phandelver', 'Cave Entrance');
    const asked = venture(ctx, ['Goblin Lair']);
    expect(asked).toEqual([
      'Goblin Lair: Create a 1/1 red Goblin creature token.',
      'Mine Tunnels: Create a Treasure token.',
    ]);
    expect(named(ctx, 'Goblin')).toHaveLength(1);
    venture(ctx, ['Dark Pool']);
    expect(lives(ctx)).toEqual([41, 39, 39, 39]);
    // One arrow leads on, so nothing is asked; the last room draws and the dungeon is done.
    expect(venture(ctx)).toEqual([]);
    expect(p(ctx, 'P1').hand).toHaveLength(1);
    expect(p(ctx, 'P1').dungeon).toBeUndefined();
  });

  it('keeps a finished dungeon while its last room ability is on the stack', () => {
    const ctx = pod('finish');
    stand(ctx, 'Lost Mine of Phandelver', 'Dark Pool');
    pumpStrict(ventureIntoDungeon(ctx, p(ctx, 'P1'), 'Test'));
    pumpStrict(priorityCheckpoint(ctx));
    expect(ctx.state.stack).toHaveLength(1);
    expect(at(ctx)).toBe('Temple of Dumathoin');
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    expect(p(ctx, 'P1').dungeon).toBeUndefined();
  });

  it('starts a new dungeon from the last room, and the old room ability still resolves', () => {
    const ctx = pod('again');
    stand(ctx, 'Lost Mine of Phandelver', 'Dark Pool');
    pumpStrict(ventureIntoDungeon(ctx, p(ctx, 'P1'), 'Test'));
    pumpStrict(priorityCheckpoint(ctx));
    venture(ctx, ['Tomb of Annihilation']);
    expect(p(ctx, 'P1').dungeon).toMatchObject({
      name: 'Tomb of Annihilation',
      room: 'Trapped Entry',
    });
    expect(lives(ctx)).toEqual([39, 39, 39, 39]);
    expect(p(ctx, 'P1').hand).toHaveLength(1);
  });

  it('gives each player a dungeon of their own', () => {
    const ctx = pod('own');
    venture(ctx, ['Tomb of Annihilation']);
    venture(ctx, ['Dungeon of the Mad Mage'], undefined, 'P2');
    expect([at(ctx), at(ctx, 'P2')]).toEqual(['Trapped Entry', 'Yawning Portal']);
    expect(lives(ctx)).toEqual([39, 40, 39, 39]);
  });

  it('enters Undercity only by name, and by name just moves on inside another dungeon', () => {
    const ctx = pod('undercity');
    p(ctx, 'P1').library = [];
    venture(ctx, [], 'Undercity');
    expect(p(ctx, 'P1').dungeon).toMatchObject({ name: 'Undercity', room: 'Secret Entrance' });
    stand(ctx, 'Tomb of Annihilation', 'Veils of Fear');
    venture(ctx, [], 'Undercity');
    expect(at(ctx)).toBe('Sandfall Cell');
  });

  it('shows the table which room a player is in', () => {
    const ctx = pod('view');
    venture(ctx, ['Tomb of Annihilation']);
    const seat = buildSpectatorState(ctx).seats[0];
    expect(seat?.dungeon).toEqual({
      name: 'Tomb of Annihilation',
      room: 'Trapped Entry',
      text: 'Each player loses 1 life.',
    });
  });
});

describe('room abilities', () => {
  it('Fungi Cavern lasts until your next turn', () => {
    const ctx = pod('fungi');
    const target = spawn(ctx, 'P2', giant);
    stand(ctx, 'Lost Mine of Phandelver', 'Mine Tunnels');
    venture(ctx, ['Fungi Cavern']);
    expect(power(ctx, target)).toBe(1);
    expect(ctx.state.effects.at(-1)?.expires).toEqual({
      kind: 'untilNextTurn',
      playerId: 'P1',
      setTurn: 4,
    });
  });

  it('Twisted Caverns stops the creature from attacking anyone', () => {
    const ctx = pod('caverns');
    const target = spawn(ctx, 'P1', giant);
    const other = spawn(ctx, 'P1', bear());
    stand(ctx, 'Dungeon of the Mad Mage', 'Dungeon Level');
    venture(ctx, ['Twisted Caverns', { target: target.id }]);
    const offered: string[] = [];
    Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat', combat: null });
    pump(
      runCombatAndExtraCombats(ctx),
      (decision) => {
        const declaration = decision.presentationAttackDeclaration;
        if (declaration === undefined) return undefined;
        offered.push(
          ...declaration.subjects
            .filter((subject) => subject.defenders.length > 0)
            .map((subject) => subject.subjectId),
        );
        return declareAttacks(decision, () => null);
      },
      { strict: true },
    );
    expect(offered).toEqual([other.id]);
  });

  it('Runestone Caverns lets you play both cards for as long as they stay exiled', () => {
    const ctx = pod('runestone');
    stand(ctx, 'Dungeon of the Mad Mage', 'Lost Level');
    venture(ctx, ['Runestone Caverns']);
    expect(ctx.state.exile).toHaveLength(2);
    for (const card of ctx.state.exile)
      expect(card).toMatchObject({ playableUntilEotBy: 'P1', playableWhileExiled: true });
  });

  it("Mad Wizard's Lair casts one of the three drawn cards, never one already in hand", () => {
    const ctx = pod('lair');
    conjure(ctx, 'P1', bear(), 'hand');
    conjure(ctx, 'P1', giant, 'library');
    stand(ctx, 'Dungeon of the Mad Mage', 'Deep Mines');
    const asked = venture(ctx, ['Cast Lab Giant']);
    expect(asked).toEqual(['Cast Lab Giant without paying its mana cost', 'Cast no spell']);
    expect(named(ctx, 'Lab Giant')).toHaveLength(1);
    expect(
      p(ctx, 'P1')
        .hand.map((card) => card.name)
        .sort(),
    ).toEqual(['Forest', 'Forest', bear().name].sort());
    expect(p(ctx, 'P1').dungeon).toBeUndefined();
  });

  it('Veils of Fear asks every player, the one who ventured included', () => {
    const ctx = pod('veils');
    conjure(ctx, 'P1', island(), 'hand');
    conjure(ctx, 'P2', island(), 'hand');
    stand(ctx, 'Tomb of Annihilation', 'Trapped Entry');
    venture(ctx, ['Veils of Fear', 'Discard a card', 'Lose 2 life']);
    expect(lives(ctx)).toEqual([40, 38, 38, 38]);
    expect(p(ctx, 'P1').hand).toHaveLength(0);
    expect(p(ctx, 'P2').hand).toHaveLength(1);
  });

  it('Sandfall Cell takes a creature, artifact or land from whoever would rather keep the life', () => {
    const ctx = pod('sandfall');
    spawn(ctx, 'P1', rock);
    spawn(ctx, 'P2', bear());
    stand(ctx, 'Tomb of Annihilation', 'Veils of Fear');
    venture(ctx, ['Sacrifice a permanent', 'Lose 2 life']);
    expect(lives(ctx)).toEqual([40, 38, 38, 38]);
    expect(named(ctx, 'Lab Rock')).toHaveLength(0);
    expect(named(ctx, bear().name, 'P2')).toHaveLength(1);
  });

  it('Oubliette discards a card and sacrifices one of each kind', () => {
    const ctx = pod('oubliette');
    conjure(ctx, 'P1', island(), 'hand');
    spawn(ctx, 'P1', rock);
    spawn(ctx, 'P1', bear());
    spawn(ctx, 'P1', forest());
    spawn(ctx, 'P2', bear());
    stand(ctx, 'Tomb of Annihilation', 'Trapped Entry');
    venture(ctx, ['Oubliette']);
    expect(p(ctx, 'P1').hand).toHaveLength(0);
    expect(ctx.state.battlefield.map((perm) => perm.controllerId)).toEqual(['P2']);
    venture(ctx);
    const [atropal] = named(ctx, 'The Atropal');
    expect(computeCharacteristics(ctx, atropal as EnginePermanent)).toMatchObject({
      power: 4,
      toughness: 4,
      supertypes: ['Legendary'],
      keywords: ['deathtouch'],
    });
  });

  it('Throne of the Dead Three puts a creature from the top ten and shuffles', () => {
    const ctx = pod('throne');
    for (let i = 0; i < 9; i++) conjure(ctx, 'P1', island(), 'library');
    conjure(ctx, 'P1', giant, 'library');
    stand(ctx, 'Undercity', 'Archives');
    venture(ctx);
    const [put] = named(ctx, 'Lab Giant') as [EnginePermanent];
    expect(put.counters).toEqual({ '+1/+1': 3 });
    expect(computeCharacteristics(ctx, put).keywords).toEqual(['hexproof']);
    expect(ctx.state.effects.at(-1)?.expires).toMatchObject({ playerId: 'P1', setTurn: 4 });
    // The other nine never left the library.
    expect(p(ctx, 'P1').library.filter((card) => card.name === 'Island')).toHaveLength(9);
  });

  it('Throne of the Dead Three puts nothing when no creature is among the ten', () => {
    const ctx = pod('throne-none');
    conjure(ctx, 'P1', giant, 'library');
    for (let i = 0; i < 10; i++) conjure(ctx, 'P1', island(), 'library');
    stand(ctx, 'Undercity', 'Archives');
    venture(ctx);
    expect(ctx.state.battlefield).toHaveLength(0);
    expect(p(ctx, 'P1').dungeon).toBeUndefined();
  });

  it('Forge, Arena and Trap! target what their controller picks', () => {
    const ctx = pod('targets');
    const mine = spawn(ctx, 'P1', bear());
    const theirs = spawn(ctx, 'P2', giant);
    stand(ctx, 'Undercity', 'Secret Entrance');
    venture(ctx, ['Forge', { target: mine.id }]);
    expect(mine.counters).toEqual({ '+1/+1': 2 });
    venture(ctx, ['Arena', { target: theirs.id }]);
    expect(theirs.goadedBy).toHaveLength(1);
    stand(ctx, 'Undercity', 'Forge');
    venture(ctx, ['Trap!', { target: 'P3' }]);
    expect(lives(ctx)).toEqual([40, 40, 35, 40]);
  });
});

describe('the initiative', () => {
  it('ventures into Undercity when taken, even by the player who has it', () => {
    const ctx = pod('take');
    p(ctx, 'P1').library = [];
    takeInitiative(ctx, 'P1');
    settle(ctx, checkpoint(ctx));
    expect(at(ctx)).toBe('Secret Entrance');
    takeInitiative(ctx, 'P1');
    settle(ctx, checkpoint(ctx), ['Lost Well']);
    expect(at(ctx)).toBe('Lost Well');
    expect(buildSpectatorState(ctx).initiativeSeat).toBe('P1');
  });

  it('goes to the player whose creatures deal combat damage to its holder', () => {
    const ctx = pod('steal');
    p(ctx, 'P1').library = [];
    ctx.state.initiativePlayerId = 'P2';
    const attackers = [spawn(ctx, 'P1', giant), spawn(ctx, 'P1', bear())];
    combat(ctx, attackers, 'P2');
    expect(ctx.state.initiativePlayerId).toBe('P1');
    // Two creatures, one trigger: P1 is in the first room, not the second.
    expect(at(ctx)).toBe('Secret Entrance');
    expect(at(ctx, 'P2')).toBeUndefined();
  });

  it('stays put when another player is damaged', () => {
    const ctx = pod('keep');
    ctx.state.initiativePlayerId = 'P2';
    combat(ctx, [spawn(ctx, 'P1', giant)], 'P3');
    expect(ctx.state.initiativePlayerId).toBe('P2');
    expect(at(ctx)).toBeUndefined();
  });

  it('passes to the active player when its holder leaves the game', () => {
    const ctx = pod('leave');
    p(ctx, 'P1').library = [];
    ctx.state.initiativePlayerId = 'P3';
    p(ctx, 'P3').life = 0;
    settle(ctx, checkpoint(ctx));
    expect(ctx.state.initiativePlayerId).toBe('P1');
    expect(at(ctx)).toBe('Secret Entrance');
  });
});

describe('a legendary token', () => {
  it('is legendary, so its controller keeps one of two with the same name', () => {
    const ctx = pod('atropal');
    for (let i = 0; i < 2; i++) {
      stand(ctx, 'Tomb of Annihilation', 'Oubliette');
      venture(ctx, i === 0 ? [] : ['The Atropal']);
    }
    expect(named(ctx, 'The Atropal')).toHaveLength(1);
  });
});

describe('room abilities that trigger again', () => {
  it('Hama Pashar, Ruin Seeker doubles only its controller’s rooms', () => {
    const ctx = pod('hama');
    spawn(ctx, 'P1', pinned('Hama Pashar, Ruin Seeker'));
    venture(ctx, ['Tomb of Annihilation', 'Trapped Entry']);
    expect(lives(ctx)).toEqual([38, 38, 38, 38]);
    venture(ctx, ['Tomb of Annihilation'], undefined, 'P2');
    expect(lives(ctx)).toEqual([37, 37, 37, 37]);
  });

  it('Dungeon Delver gives it to commander creatures you own, so without one nothing changes', () => {
    const ctx = pod('delver');
    spawn(ctx, 'P1', pinned('Dungeon Delver'));
    venture(ctx, ['Tomb of Annihilation']);
    expect(lives(ctx)).toEqual([39, 39, 39, 39]);
    delete p(ctx, 'P1').dungeon;
    spawn(ctx, 'P1', giant, { isCommander: true });
    venture(ctx, ['Tomb of Annihilation', 'Trapped Entry']);
    expect(lives(ctx)).toEqual([37, 37, 37, 37]);
  });
});
