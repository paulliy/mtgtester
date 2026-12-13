/**
 * Batch 17 readings:
 * - "whenever <subject> deals damage" (Spirit Link, Vampiric Link, Armadillo Cloak, Spirit Loop,
 *   Olivia's Attendants): one event per damage event, carrying everything that source dealt in
 *   it (CR 603.2c, 510.2, 120.3f); "deals combat damage" (Umezawa's Jitte) is the combat half;
 * - "deals damage to an opponent" for any subject (Curiosity, Ophidian Eye, Keen Sense, Thieving
 *   Otter): an opponent of the ABILITY's controller; "deals damage to a player" (Goblin Lackey,
 *   Niv-Mizzet, Dracogenius);
 * - predefined Blood, Gold, Lander and Clue tokens (CR 111.10);
 * - "take an extra turn after this one. At the beginning of that turn's end step, you lose the
 *   game." (Final Fortune, Last Chance, Warrior's Oath), and the Pact payment "at the beginning
 *   of your next upkeep, pay {3}{U}{U}. If you don't, you lose the game." (Pact of Negation);
 * - "you untap all lands you control" (Sword of Feast and Famine), "that player loses half their
 *   life, rounded up" (Quietus Spike), "double target player's life total" (Beacon of
 *   Immortality, CR 701.10d).
 * The normal cast paths for one card of each are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { runCombatPhase } from '../src/combat/combat';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { executeAbility, permanentSource } from '../src/effects/resolve';
import { advanceToNextTurnPlayer } from '../src/flow/game';
import { priorityCheckpoint } from '../src/sba/sba';
import { GameOverSignal } from '../src/signals';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { queueStepTriggers } from '../src/turn/turn';
import {
  bear,
  conjure,
  copies,
  declareAttacks,
  declareBlocks,
  declareNoAttacks,
  gameConfig,
  island,
  keywordCreature,
  oracle,
  pick,
  pump,
  pumpStrict,
  spawn,
  splitDamage,
} from './fixtures';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch17-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string, seats = 2): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: seats }, () => ({ cards: copies(20, island) })),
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

const lands = (ctx: GameContext, color: string, n: number, seat = 'P1'): void => {
  for (let i = 0; i < n; i++)
    spawn(
      ctx,
      seat,
      oracle({
        name: `Cost Land ${seat}${color}${i}`,
        typeLine: 'Land',
        oracleText: `{T}: Add {${color}}.`,
      }),
    );
};

const life = (ctx: GameContext, seat: string): number => playerById(ctx, seat).life;
const handSize = (ctx: GameContext, seat: string): number => playerById(ctx, seat).hand.length;
const named = (ctx: GameContext, name: string): EnginePermanent[] =>
  ctx.state.battlefield.filter((perm) => perm.name === name);
const lifeGains = (ctx: GameContext, seat: string): number[] =>
  ctx.state.eventLog
    .filter((event) => event.type === 'lifeGain' && event.payload['player'] === seat)
    .map((event) => event.payload['amount'] as number);

function attach(ctx: GameContext, seat: string, card: OracleCard, host: EnginePermanent) {
  const attachment = spawn(ctx, seat, card);
  attachment.attachedTo = host.id;
  return attachment;
}

/**
 * Run the active player's combat: `attacks` maps attacker ids to the defending player, `blocks`
 * maps blocker ids to the attacker they block, `split` answers a trample damage assignment, and
 * every other decision (priority, a "may" trigger) is answered by `other` or passed.
 */
function combat(
  ctx: GameContext,
  attacks: Record<string, string>,
  blocks: Record<string, string> = {},
  opts: {
    split?: Record<string, number>;
    other?: (decision: PendingDecision) => DecisionOutcome | undefined;
  } = {},
): void {
  let declared = false;
  pump(
    runCombatPhase(ctx),
    (decision) => {
      if (decision.decisionType === 'declareAttackers') {
        if (declared) return declareNoAttacks(decision);
        declared = true;
        return declareAttacks(decision, (id) => attacks[id] ?? null);
      }
      if (decision.decisionType === 'declareBlockers')
        return declareBlocks(decision, (id) => blocks[id] ?? null);
      if (decision.decisionType === 'assignCombatDamage' && opts.split !== undefined)
        return splitDamage(opts.split);
      return opts.other?.(decision) ?? pick(decision, /Pass|does not|Decline|No/);
    },
    { strict: true },
  );
}

/** Drain the stack, resolving each object with no unforced decision. */
function drain(ctx: GameContext): void {
  pumpStrict(priorityCheckpoint(ctx));
  while (ctx.state.stack.length > 0) {
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
  }
}

/** The state-based check, reporting the winner when it ends the game. */
function checkpoint(ctx: GameContext): string | null | undefined {
  try {
    pumpStrict(priorityCheckpoint(ctx));
  } catch (signal) {
    if (!(signal instanceof GameOverSignal)) throw signal;
    return signal.winner;
  }
  return undefined;
}

function castFromHand(ctx: GameContext, seat: string, cardId: string, targets = new Map()) {
  const player = playerById(ctx, seat);
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === cardId;
  });
  expect(option, `cast ${cardId}`).toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
      index: 0,
      targets,
    }),
  );
}

/** Run `seat`'s end step triggers, reporting the winner if the game ends. */
function endStep(ctx: GameContext): string | null | undefined {
  Object.assign(ctx.state, { phase: 'ending', step: 'endStep' });
  queueStepTriggers(ctx, 'endStep');
  try {
    drain(ctx);
  } catch (signal) {
    if (!(signal instanceof GameOverSignal)) throw signal;
    return signal.winner;
  }
  return undefined;
}

function nextTurn(ctx: GameContext): void {
  advanceToNextTurnPlayer(ctx);
  ctx.state.turnNumber += 1;
  Object.assign(ctx.state, { phase: 'precombatMain', step: null });
}

const pinger = () =>
  keywordCreature(
    'Test Pestilence Beast',
    '{T}: This creature deals 1 damage to each creature and each player.',
    '{2}{B}',
    '1/4',
  );

describe('batch 17: damage triggers, predefined tokens, extra turns with a cost, life totals', () => {
  it('batch17-parse — every pinned card reads with no unmodeled line', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.modeled, `${card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
    const attached = { kind: 'permanent', selector: { kind: 'attachedToSource' } };
    expect(interpretCard(pinned('Spirit Link')).triggers[0]?.trigger).toEqual({
      when: 'dealsDamage',
      subject: attached,
    });
    expect(interpretCard(pinned("Umezawa's Jitte")).triggers[0]?.trigger).toEqual({
      when: 'dealsCombatDamage',
      subject: attached,
    });
    expect(interpretCard(pinned('Curiosity')).triggers[0]?.trigger).toEqual({
      when: 'dealsDamageToOpponent',
      subject: attached,
    });
    expect(interpretCard(pinned('Goblin Lackey')).triggers[0]?.trigger).toEqual({
      when: 'dealsDamageToPlayer',
      subject: { kind: 'self' },
    });
    expect(interpretCard(pinned('Final Fortune')).spellAbility?.effects).toEqual([
      { op: 'takeExtraTurn' },
      { op: 'loseAtExtraTurnEndStep' },
    ]);
    expect(interpretCard(pinned('Quietus Spike')).triggers[0]?.effects).toEqual([
      { op: 'loseHalfLifeTarget', target: 'eventPlayer' },
    ]);
    // "That turn" means nothing without the extra turn before it.
    const orphan = interpretCard(
      oracle({
        name: 'Test Orphan Doom',
        typeLine: 'Sorcery',
        oracleText: "At the beginning of that turn's end step, you lose the game.",
      }),
    );
    expect(orphan.modeled).toBe(false);
  });

  it('batch17-spirit-link — Spirit Link: combat damage gains its controller that much life, even on an opponent’s creature', () => {
    const ctx = pod('spirit-link');
    const attacker = spawn(ctx, 'P1', bear());
    // P2 controls the Aura on P1's creature: P2 gains the life (Armadillo Cloak ruling).
    attach(ctx, 'P2', pinned('Spirit Link'), attacker);
    const before = { p1: life(ctx, 'P1'), p2: life(ctx, 'P2') };
    combat(ctx, { [attacker.id]: 'P2' });
    expect(life(ctx, 'P2')).toBe(before.p2 - 2 + 2);
    expect(life(ctx, 'P1')).toBe(before.p1);
  });

  it('batch17-armadillo-one-event — Armadillo Cloak: trample damage to a blocker and a player is one event, one gain of the total', () => {
    const ctx = pod('armadillo');
    const attacker = spawn(ctx, 'P1', bear());
    attach(ctx, 'P1', pinned('Armadillo Cloak'), attacker);
    const blocker = spawn(ctx, 'P2', keywordCreature('Test Chump', '', '{W}', '1/1'));
    const before = life(ctx, 'P1');
    combat(
      ctx,
      { [attacker.id]: 'P2' },
      { [blocker.id]: attacker.id },
      {
        split: { [blocker.id]: 1, P2: 3 },
      },
    );
    expect(life(ctx, 'P1')).toBe(before + 4);
    expect(lifeGains(ctx, 'P1')).toEqual([4]);
  });

  it('batch17-spirit-link-noncombat — Vampiric Link: a run of simultaneous noncombat damage triggers once, for its total', () => {
    const ctx = pod('vampiric-noncombat');
    const beast = spawn(ctx, 'P1', pinger());
    attach(ctx, 'P1', pinned('Vampiric Link'), beast);
    spawn(ctx, 'P2', bear());
    const before = life(ctx, 'P1');
    const ability = interpretCard(pinger()).activatedAbilities[0]!.ability;
    // 1 to each of two creatures and each of two players: 4 damage, one event.
    pumpStrict(executeAbility(ctx, permanentSource(beast), ability, []));
    drain(ctx);
    expect(lifeGains(ctx, 'P1')).toEqual([4]);
    expect(life(ctx, 'P1')).toBe(before - 1 + 4);
  });

  it('batch17-spirit-link-prevented — Spirit Loop: prevented damage was never dealt, so nothing triggers', () => {
    const ctx = pod('spirit-loop-prevented');
    const attacker = spawn(ctx, 'P1', bear());
    attach(ctx, 'P1', pinned('Spirit Loop'), attacker);
    ctx.state.damageShields.push({
      id: 'test-fog',
      effectSource: permanentSource(attacker),
      playerId: 'P2',
      combatOnly: true,
    });
    const before = life(ctx, 'P2');
    combat(ctx, { [attacker.id]: 'P2' });
    expect(life(ctx, 'P2')).toBe(before);
    expect(lifeGains(ctx, 'P1')).toEqual([]);
  });

  it("batch17-jitte — Umezawa's Jitte: combat damage to a blocker puts two charge counters on it; noncombat damage does not", () => {
    const ctx = pod('jitte');
    const attacker = spawn(ctx, 'P1', pinger());
    const jitte = attach(ctx, 'P1', pinned("Umezawa's Jitte"), attacker);
    const blocker = spawn(ctx, 'P2', keywordCreature('Test Wall', '', '{W}', '0/5'));
    const ability = interpretCard(pinger()).activatedAbilities[0]!.ability;
    pumpStrict(executeAbility(ctx, permanentSource(attacker), ability, []));
    drain(ctx);
    expect(jitte.counters?.['charge'] ?? 0).toBe(0);
    combat(ctx, { [attacker.id]: 'P2' }, { [blocker.id]: attacker.id });
    expect(jitte.counters?.['charge']).toBe(2);
  });

  it("batch17-curiosity — Curiosity: an opponent of the Aura's controller must be dealt the damage, whoever controls the creature", () => {
    const ctx = pod('curiosity', 3);
    // P1 enchants P2's creature. P2 attacks P1, then P3.
    ctx.state.currentTurnPlayer = 'P2';
    ctx.state.activePlayerIndex = 1;
    const creature = spawn(ctx, 'P2', bear());
    attach(ctx, 'P1', pinned('Curiosity'), creature);
    const may = (decision: PendingDecision) =>
      /draw/i.test(decision.prompt) || decision.options.some((o) => /^Yes/.test(o.description))
        ? pick(decision, /Yes|draw/i)
        : undefined;
    const hand = handSize(ctx, 'P1');
    combat(ctx, { [creature.id]: 'P1' }, {}, { other: may });
    expect(handSize(ctx, 'P1')).toBe(hand);
    creature.tapped = false;
    combat(ctx, { [creature.id]: 'P3' }, {}, { other: may });
    expect(handSize(ctx, 'P1')).toBe(hand + 1);
  });

  it('batch17-goblin-lackey — Goblin Lackey: damage to a player puts a Goblin from hand onto the battlefield; a blocked Lackey does not', () => {
    const ctx = pod('lackey');
    const lackey = spawn(ctx, 'P1', pinned('Goblin Lackey'));
    const goblin = conjure(
      ctx,
      'P1',
      oracle({ name: 'Test Goblin Chieftain', typeLine: 'Creature — Goblin', manaCost: '{4}{R}' }),
      'hand',
    );
    const wall = spawn(ctx, 'P2', keywordCreature('Test Wall', '', '{W}', '0/5'));
    const yes = (decision: PendingDecision) =>
      decision.options.some((o) => /Goblin Chieftain/.test(o.description))
        ? pick(decision, /Goblin Chieftain/)
        : decision.options.some((o) => /^Yes/.test(o.description))
          ? pick(decision, /^Yes/)
          : undefined;
    combat(ctx, { [lackey.id]: 'P2' }, { [wall.id]: lackey.id }, { other: yes });
    expect(named(ctx, 'Test Goblin Chieftain')).toHaveLength(0);
    lackey.tapped = false;
    combat(ctx, { [lackey.id]: 'P2' }, {}, { other: yes });
    expect(named(ctx, 'Test Goblin Chieftain')).toHaveLength(1);
    expect(playerById(ctx, 'P1').hand.some((card) => card.id === goblin.id)).toBe(false);
  });

  it("batch17-olivia-blood — Olivia's Attendants: three damage makes three Blood tokens, and Blood draws for {1}, a tap and a discard", () => {
    const ctx = pod('olivia');
    const olivia = spawn(ctx, 'P1', pinned("Olivia's Attendants"));
    combat(ctx, { [olivia.id]: 'P2' });
    const blood = named(ctx, 'Blood');
    expect(blood).toHaveLength(6);
    expect(blood.every((token) => token.isToken)).toBe(true);

    lands(ctx, 'R', 1);
    const player = playerById(ctx, 'P1');
    conjure(ctx, 'P1', bear(), 'hand');
    const hand = player.hand.length;
    const option = computePriorityOptions(ctx, player).find((candidate) => {
      const payload = candidate.payload as PriorityActionPayload;
      return payload.kind === 'activateAbility' && payload.objectId === blood[0]!.id;
    });
    expect(option).toBeDefined();
    // The bear is the only card in hand, so the discard cost needs no choice.
    pumpStrict(
      applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
    );
    drain(ctx);
    expect(named(ctx, 'Blood')).toHaveLength(5);
    // Discarded one, drew one.
    expect(player.hand.length).toBe(hand);
    expect(player.graveyard.map((card) => card.name)).toContain('Test Bear');
  });

  it('batch17-final-fortune — Final Fortune: the caster loses at the end step of that extra turn, not of this turn', () => {
    const ctx = pod('final-fortune');
    lands(ctx, 'R', 2);
    const fortune = conjure(ctx, 'P1', pinned('Final Fortune'), 'hand');
    castFromHand(ctx, 'P1', fortune.id);
    drain(ctx);
    expect(ctx.state.extraTurns).toEqual(['P1']);
    expect(endStep(ctx)).toBeUndefined();
    expect(playerById(ctx, 'P1').hasLost).toBe(false);
    nextTurn(ctx);
    expect(ctx.state.currentTurnPlayer).toBe('P1');
    expect(endStep(ctx)).toBe('P2');
    expect(playerById(ctx, 'P1').hasLost).toBe(true);
  });

  it('batch17-final-fortune-nested — Last Chance: a newer extra turn comes first, and its end step is not "that turn"', () => {
    const ctx = pod('last-chance');
    lands(ctx, 'R', 2);
    lands(ctx, 'U', 1);
    const chance = conjure(ctx, 'P1', pinned('Last Chance'), 'hand');
    const walk = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Test Walk',
        typeLine: 'Instant',
        manaCost: '{U}',
        oracleText: 'Take an extra turn after this one.',
      }),
      'hand',
    );
    castFromHand(ctx, 'P1', chance.id);
    drain(ctx);
    castFromHand(ctx, 'P1', walk.id);
    drain(ctx);
    expect(ctx.state.extraTurns).toEqual(['P1', 'P1']);
    nextTurn(ctx);
    expect(endStep(ctx)).toBeUndefined();
    nextTurn(ctx);
    expect(ctx.state.currentTurnPlayer).toBe('P1');
    expect(endStep(ctx)).toBe('P2');
  });

  it("batch17-final-fortune-cant-lose — Warrior's Oath: a player who can't lose survives that end step", () => {
    const ctx = pod('oath');
    lands(ctx, 'R', 2);
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Test Angel Ward',
        typeLine: 'Artifact',
        oracleText: "You can't lose the game and your opponents can't win the game.",
      }),
    );
    const oath = conjure(ctx, 'P1', pinned("Warrior's Oath"), 'hand');
    castFromHand(ctx, 'P1', oath.id);
    drain(ctx);
    nextTurn(ctx);
    expect(endStep(ctx)).toBeUndefined();
    expect(playerById(ctx, 'P1').hasLost).toBe(false);
  });

  it('batch17-pact — Pact of Negation: paid in your next upkeep, you live; unpaid, you lose; an opponent’s upkeep is not yours', () => {
    for (const pays of [true, false]) {
      const ctx = pod(`pact-${pays}`);
      lands(ctx, 'G', 2);
      const spell = conjure(ctx, 'P1', bear(), 'hand');
      const pact = conjure(ctx, 'P1', pinned('Pact of Negation'), 'hand');
      castFromHand(ctx, 'P1', spell.id);
      const target = ctx.state.stack[0]!.id;
      castFromHand(ctx, 'P1', pact.id, new Map([[0, target]]));
      drain(ctx);
      expect(named(ctx, 'Test Bear')).toHaveLength(0);
      for (const land of ctx.state.battlefield) land.tapped = false;
      if (pays) lands(ctx, 'U', 5);

      // P2's upkeep: nothing.
      nextTurn(ctx);
      Object.assign(ctx.state, { phase: 'beginning', step: 'upkeep' });
      queueStepTriggers(ctx, 'upkeep');
      expect(ctx.state.pendingTriggers).toHaveLength(0);

      nextTurn(ctx);
      expect(ctx.state.currentTurnPlayer).toBe('P1');
      Object.assign(ctx.state, { phase: 'beginning', step: 'upkeep' });
      queueStepTriggers(ctx, 'upkeep');
      pumpStrict(priorityCheckpoint(ctx));
      expect(ctx.state.stack).toHaveLength(1);
      if (pays) {
        pump(resolveTopOfStack(ctx), script([{ prompt: /pay/i, choose: /^Pay/ }]));
        expect(checkpoint(ctx)).toBeUndefined();
        expect(playerById(ctx, 'P1').hasLost).toBe(false);
      } else {
        pumpStrict(resolveTopOfStack(ctx));
        expect(checkpoint(ctx)).toBe('P2');
      }
    }
  });

  it('batch17-sword-feast-famine — Sword of Feast and Famine: that player discards and you untap all your lands', () => {
    const ctx = pod('feast-famine');
    const attacker = spawn(ctx, 'P1', bear());
    attach(ctx, 'P1', pinned('Sword of Feast and Famine'), attacker);
    lands(ctx, 'G', 3);
    conjure(ctx, 'P2', bear(), 'hand');
    for (const perm of ctx.state.battlefield)
      if (perm.name.startsWith('Cost Land')) perm.tapped = true;
    const hand = handSize(ctx, 'P2');
    combat(
      ctx,
      { [attacker.id]: 'P2' },
      {},
      {
        other: (decision) =>
          decision.player === 'P2' && /discard/i.test(decision.prompt)
            ? { index: 0, targets: new Map() }
            : undefined,
      },
    );
    expect(handSize(ctx, 'P2')).toBe(hand - 1);
    expect(
      ctx.state.battlefield
        .filter((perm) => perm.name.startsWith('Cost Land'))
        .every((l) => !l.tapped),
    ).toBe(true);
  });

  it('batch17-quietus-spike — Quietus Spike: that player loses half their life, rounded up', () => {
    const ctx = pod('quietus');
    const attacker = spawn(ctx, 'P1', keywordCreature('Test Shade', '', '{B}', '1/1'));
    attach(ctx, 'P1', pinned('Quietus Spike'), attacker);
    playerById(ctx, 'P2').life = 21;
    combat(ctx, { [attacker.id]: 'P2' });
    // 21 - 1 combat damage = 20, then half of 20.
    expect(life(ctx, 'P2')).toBe(10);
  });

  it('batch17-beacon — Beacon of Immortality: doubles a positive total, and a negative one goes further below zero (CR 107.1b)', () => {
    const ctx = pod('beacon');
    lands(ctx, 'W', 6);
    playerById(ctx, 'P2').life = 17;
    const beacon = conjure(ctx, 'P1', pinned('Beacon of Immortality'), 'hand');
    castFromHand(ctx, 'P1', beacon.id, new Map([[0, 'P2']]));
    drain(ctx);
    expect(life(ctx, 'P2')).toBe(34);
    expect(
      playerById(ctx, 'P1').library.some((card) => card.name === 'Beacon of Immortality'),
    ).toBe(true);

    const negative = pod('beacon-negative');
    playerById(negative, 'P1').life = -3;
    const ability = interpretCard(pinned('Beacon of Immortality')).spellAbility!;
    const source = permanentSource(spawn(negative, 'P2', bear()));
    pumpStrict(
      executeAbility(negative, source, { ...ability, effects: [ability.effects[0]!] }, ['P1']),
    );
    expect(life(negative, 'P1')).toBe(-6);
  });

  it('batch17-tokens — True Ancestry makes a Clue; the predefined Gold and Lander tokens carry their rules', () => {
    const ctx = pod('ancestry');
    lands(ctx, 'G', 2);
    const ancestry = conjure(ctx, 'P1', pinned('True Ancestry'), 'hand');
    castFromHand(ctx, 'P1', ancestry.id);
    drain(ctx);
    expect(named(ctx, 'Clue')).toHaveLength(1);
    const gold = interpretCard(
      oracle({ name: 'Test Gold Maker', typeLine: 'Sorcery', oracleText: 'Create a Gold token.' }),
    ).spellAbility?.effects[0];
    expect(gold).toMatchObject({
      op: 'createToken',
      spec: {
        name: 'Gold',
        manaAbilities: [{ units: [['W', 'U', 'B', 'R', 'G']], costs: [{ kind: 'sacrificeSelf' }] }],
      },
    });
    const lander = interpretCard(
      oracle({
        name: 'Test Lander Maker',
        typeLine: 'Sorcery',
        oracleText: 'Create a Lander token.',
      }),
    ).spellAbility?.effects[0];
    expect(lander).toMatchObject({ op: 'createToken', spec: { name: 'Lander' } });
  });
});
