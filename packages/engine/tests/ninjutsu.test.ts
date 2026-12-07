/**
 * Ninjutsu (CR 702.49): "[Cost], Reveal this card from your hand, Return an unblocked attacking
 * creature you control to its owner's hand: Put this card onto the battlefield from your hand
 * tapped and attacking." The return is a cost; the card enters attacking the same player or
 * planeswalker as the returned creature (CR 702.49c), unblocked (CR 508.4d), and not at all if
 * that player or planeswalker is gone (CR 508.4a).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { addMana } from '../src/mana/pool';
import { moveObject, playerById, stackAbilitySnapshot } from '../src/state/objects';
import { createGame } from '../src/state/game';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { queueAbilityCopy } from '../src/stack/copy';
import { resolveTopOfStack } from '../src/stack/stack';
import { runCombatAndExtraCombats } from '../src/turn/turn';
import {
  bear,
  conjure,
  copies,
  declareAttacks,
  declareNoBlocks,
  forest,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/ninjutsu-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const deepHours = pinned('Ninja of the Deep Hours');
const moonsnare = pinned('Moonsnare Specialist');

/** A four-player game in P1's combat, `step`, with P2 attacked. */
function inCombat(seed: string, step: GameContext['state']['step'] = 'declareBlockers') {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 4,
    phase: 'combat',
    step,
    combat: { defendingPlayers: ['P2'] },
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);

function attacker(ctx: GameContext, name: string, blockedBy: string[] = []): EnginePermanent {
  const creature = spawn(ctx, 'P1', oracle({ name, typeLine: 'Creature — Test', power: '1' }));
  creature.attacking = 'P2';
  creature.statuses.push('attacking');
  creature.blockedByOrdered = [...blockedBy] as EnginePermanent['blockedByOrdered'];
  return creature;
}

const ninjutsuOptions = (ctx: GameContext, objectId: string) =>
  computePriorityOptions(ctx, p(ctx, 'P1')).filter((option) => {
    const payload = option.payload as PriorityActionPayload;
    return (
      payload.kind === 'activateAbility' &&
      payload.objectId === objectId &&
      (payload as { fromHand?: boolean }).fromHand === true
    );
  });

/** Activate the ninjutsu of `card`, returning `returnName` for its cost. */
function activate(ctx: GameContext, cardId: string, returnName: string) {
  const option = ninjutsuOptions(ctx, cardId)[0];
  if (option === undefined) throw new Error('ninjutsu not offered');
  return pump(
    applyPriorityAction(ctx, p(ctx, 'P1'), option.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
    (decision) => {
      const index = decision.options.findIndex(
        (candidate) => candidate.description === `Return to hand ${returnName}`,
      );
      if (index < 0) throw new Error(`no return choice for ${returnName}`);
      return { index, targets: new Map() };
    },
    { strict: true },
  );
}

describe('ninjutsu', () => {
  it('ninjutsu-pinned-interpret — the pinned ninjutsu cards interpret to a hand ability', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const ninjutsu = def.activatedAbilities.find((ability) => ability.zone === 'hand');
      expect(ninjutsu?.costs.map((cost) => cost.kind)).toEqual(['mana', 'returnUnblockedAttacker']);
      expect(ninjutsu?.ability.effects).toEqual([{ op: 'ninjutsu' }]);
    }
    expect(deepHours.oracleText).toContain('Ninjutsu {1}{U}');
  });

  it('ninjutsu-positive-return-and-enter — pays {1}{U}, returns the unblocked attacker, and enters tapped and attacking the same player', () => {
    const ctx = inCombat('ninjutsu-positive');
    const returned = attacker(ctx, 'Scout');
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);

    activate(ctx, ninja.id, 'Scout');
    // The return is a cost: the attacker is already in hand while the ability is on the stack,
    // and the ninja is still in hand (revealed).
    expect(ctx.state.battlefield.some((permanent) => permanent.id === returned.id)).toBe(false);
    expect(p(ctx, 'P1').hand.map((card) => card.name)).toEqual([
      'Ninja of the Deep Hours',
      'Scout',
    ]);
    expect(ctx.state.stack).toHaveLength(1);
    expect(p(ctx, 'P1').manaEntries).toHaveLength(0);

    pumpStrict(resolveTopOfStack(ctx));
    const entered = ctx.state.battlefield.find((permanent) => permanent.cardId === ninja.cardId);
    expect(entered).toBeDefined();
    expect(entered!.tapped).toBe(true);
    expect(entered!.attacking).toBe('P2');
    expect(entered!.attackingPlaneswalker).toBeNull();
    expect(entered!.blockedByOrdered).toEqual([]);
    expect(p(ctx, 'P1').hand.map((card) => card.name)).toEqual(['Scout']);
  });

  it('ninjutsu-planeswalker-defender — enters attacking the planeswalker the returned creature attacked', () => {
    const ctx = inCombat('ninjutsu-walker');
    const walker = spawn(
      ctx,
      'P2',
      oracle({ name: 'Test Walker', typeLine: 'Legendary Planeswalker — Test', loyalty: '3' }),
    );
    const returned = attacker(ctx, 'Scout');
    returned.attackingPlaneswalker = walker.id;
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
    activate(ctx, ninja.id, 'Scout');
    pumpStrict(resolveTopOfStack(ctx));
    const entered = ctx.state.battlefield.find((permanent) => permanent.cardId === ninja.cardId)!;
    expect(entered.attacking).toBe('P2');
    expect(entered.attackingPlaneswalker).toBe(walker.id);
  });

  it('ninjutsu-planeswalker-gone — enters but never attacks once the attacked planeswalker has left (CR 508.4a)', () => {
    const ctx = inCombat('ninjutsu-walker-gone');
    const walker = spawn(
      ctx,
      'P2',
      oracle({ name: 'Test Walker', typeLine: 'Legendary Planeswalker — Test', loyalty: '3' }),
    );
    const returned = attacker(ctx, 'Scout');
    returned.attackingPlaneswalker = walker.id;
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
    activate(ctx, ninja.id, 'Scout');
    pumpStrict(moveObject(ctx, walker, { zone: 'graveyard' }));
    pumpStrict(resolveTopOfStack(ctx));
    const entered = ctx.state.battlefield.find((permanent) => permanent.cardId === ninja.cardId)!;
    expect(entered.tapped).toBe(true);
    expect(entered.attacking).toBeNull();
    expect(entered.statuses).not.toContain('attacking');
  });

  it('ninjutsu-card-left-hand — does nothing if the card left your hand before it resolves', () => {
    const ctx = inCombat('ninjutsu-left-hand');
    attacker(ctx, 'Scout');
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
    activate(ctx, ninja.id, 'Scout');
    const inHand = p(ctx, 'P1').hand.find((card) => card.id === ninja.id)!;
    pumpStrict(moveObject(ctx, inHand, { zone: 'graveyard' }));
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.battlefield.some((permanent) => permanent.cardId === ninja.cardId)).toBe(
      false,
    );
    expect(p(ctx, 'P1').graveyard.some((card) => card.cardId === ninja.cardId)).toBe(true);
    // The returned attacker stays returned: the cost was paid.
    expect(p(ctx, 'P1').hand.map((card) => card.name)).toEqual(['Scout']);
  });

  it('ninjutsu-defender-lost — enters but never attacks if the attacked player has left the game', () => {
    const ctx = inCombat('ninjutsu-defender-lost');
    attacker(ctx, 'Scout');
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
    activate(ctx, ninja.id, 'Scout');
    p(ctx, 'P2').hasLost = true;
    pumpStrict(resolveTopOfStack(ctx));
    const entered = ctx.state.battlefield.find((permanent) => permanent.cardId === ninja.cardId)!;
    expect(entered.attacking).toBeNull();
  });

  it('ninjutsu-availability — needs your turn, a step after blockers, an unblocked attacker you control, and the mana', () => {
    const cases: [string, (ctx: GameContext, creature: EnginePermanent) => void][] = [
      ['not your turn', (ctx) => void (ctx.state.currentTurnPlayer = 'P2')],
      ['declare attackers step', (ctx) => void (ctx.state.step = 'declareAttackers')],
      [
        'main phase',
        (ctx) => void Object.assign(ctx.state, { phase: 'postcombatMain', step: null }),
      ],
      ['not attacking', (_ctx, creature) => void (creature.attacking = null)],
      [
        'blocked, blocker since removed',
        (_ctx, creature) =>
          void (creature.blockedByOrdered = [
            'gone' as EnginePermanent['blockedByOrdered'][number],
          ]),
      ],
      ['no mana', (ctx) => void (p(ctx, 'P1').manaEntries = [])],
    ];
    for (const [label, alter] of cases) {
      const ctx = inCombat(`ninjutsu-availability-${label}`);
      const creature = attacker(ctx, 'Scout');
      const ninja = conjure(ctx, 'P1', deepHours, 'hand');
      addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
      expect(ninjutsuOptions(ctx, ninja.id), `offered before: ${label}`).toHaveLength(1);
      alter(ctx, creature);
      expect(ninjutsuOptions(ctx, ninja.id), label).toHaveLength(0);
    }
    // Every step from blockers to the end of combat has unblocked attackers.
    for (const step of ['firstStrikeCombatDamage', 'combatDamage', 'endCombat'] as const) {
      const ctx = inCombat(`ninjutsu-step-${step}`, step);
      attacker(ctx, 'Scout');
      const ninja = conjure(ctx, 'P1', deepHours, 'hand');
      addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
      expect(ninjutsuOptions(ctx, ninja.id), step).toHaveLength(1);
    }
  });

  it('ninjutsu-only-unblocked-returnable — offers only your unblocked attackers for the cost', () => {
    const ctx = inCombat('ninjutsu-choices');
    attacker(ctx, 'Free Scout');
    attacker(ctx, 'Blocked Scout', ['blocker']);
    const theirs = spawn(ctx, 'P3', oracle({ name: 'Their Scout', typeLine: 'Creature — Test' }));
    theirs.attacking = 'P2';
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
    // The only legal choice is forced, so no question is asked: the free scout goes back.
    activate(ctx, ninja.id, 'Free Scout');
    expect(p(ctx, 'P1').hand.map((card) => card.name)).toEqual([
      'Ninja of the Deep Hours',
      'Free Scout',
    ]);
    expect(ctx.state.battlefield.map((permanent) => permanent.name)).toEqual(
      expect.arrayContaining(['Blocked Scout', 'Their Scout']),
    );
  });

  it('ninjutsu-normal-path — in a real combat, swaps an unblocked attacker for the ninja, which deals combat damage and triggers', () => {
    const ctx = createGame(
      gameConfig(
        Array.from({ length: 4 }, () => ({ cards: copies(8, island) })),
        { seed: 'ninjutsu-normal-path' },
      ),
    );
    Object.assign(ctx.state, {
      currentTurnPlayer: 'P1',
      activePlayerIndex: 0,
      turnNumber: 4,
      phase: 'combat',
      step: 'beginCombat',
      combat: null,
    });
    for (const player of ctx.state.players) player.hand = [];
    const scout = spawn(ctx, 'P1', bear());
    scout.enteredTurnNumber = 1;
    spawn(ctx, 'P1', island());
    spawn(ctx, 'P1', island());
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    const libraryBefore = p(ctx, 'P1').library.length;
    let activated = false;
    pump(
      runCombatAndExtraCombats(ctx),
      (decision) => {
        if (decision.presentationAttackDeclaration !== undefined)
          return declareAttacks(decision, (id) => (id === scout.id ? 'P2' : null));
        if (decision.presentationBlockDeclaration !== undefined) return declareNoBlocks(decision);
        const descriptions = decision.options.map((option) => option.description);
        const ninjutsu = descriptions.findIndex((text) => text.includes('Ninjutsu'));
        if (!activated && ninjutsu >= 0) {
          activated = true;
          return { index: ninjutsu, targets: new Map() };
        }
        const returned = descriptions.indexOf(`Return to hand ${scout.name}`);
        if (returned >= 0) return { index: returned, targets: new Map() };
        // "You may draw a card": yes.
        const yes = descriptions.findIndex((text) => /^(yes|draw)/i.test(text));
        if (decision.decisionType !== 'priority' && yes >= 0)
          return { index: yes, targets: new Map() };
        const pass = decision.options.findIndex((option) => option.type === 'pass');
        return { index: Math.max(pass, 0), targets: new Map() };
      },
      { strict: true },
    );
    expect(activated).toBe(true);
    expect(p(ctx, 'P1').hand.some((card) => card.cardId === scout.cardId)).toBe(true);
    expect(ctx.state.battlefield.some((permanent) => permanent.cardId === ninja.cardId)).toBe(true);
    // The 2/2 ninja, not the returned bear, dealt the combat damage, and its trigger drew a card.
    expect(p(ctx, 'P2').life).toBe(38);
    expect(p(ctx, 'P1').library.length).toBe(libraryBefore - 1);
  });

  it('ninjutsu-enters-trigger — an enters trigger of the ninja fires as it enters attacking', () => {
    const ctx = inCombat('ninjutsu-moonsnare');
    attacker(ctx, 'Scout');
    const target = spawn(ctx, 'P2', bear());
    const ninja = conjure(ctx, 'P1', moonsnare, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }, { symbol: 'C' }]);
    activate(ctx, ninja.id, 'Scout');
    pumpStrict(resolveTopOfStack(ctx));
    const trigger = ctx.state.pendingTriggers.find(
      (pending) => pending.sourceCardId === ninja.cardId,
    );
    expect(trigger?.ability.description).toMatch(/return up to one target creature/i);
    expect(ctx.state.battlefield.some((permanent) => permanent.id === target.id)).toBe(true);
  });

  it("ninjutsu-copied-ability — a copy (Rowan Kenrith's emblem) carries the revealed card and puts it in once", () => {
    const ctx = inCombat('ninjutsu-copy');
    attacker(ctx, 'Scout');
    const ninja = conjure(ctx, 'P1', deepHours, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }]);
    activate(ctx, ninja.id, 'Scout');
    queueAbilityCopy(ctx, stackAbilitySnapshot(ctx.state.stack[0]!), 'P1');
    expect(ctx.state.stack).toHaveLength(2);
    // The copy resolves first and puts the ninja in attacking; the original then finds the card
    // no longer in hand and does nothing (CR 707.10, 400.7).
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(resolveTopOfStack(ctx));
    const entered = ctx.state.battlefield.filter((permanent) => permanent.cardId === ninja.cardId);
    expect(entered).toHaveLength(1);
    expect(entered[0]!.attacking).toBe('P2');
  });
});
