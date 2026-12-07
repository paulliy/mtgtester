/**
 * Myriad (CR 702.116a): "Whenever this creature attacks, for each opponent other than the
 * defending player, you may create a token that's a copy of this creature that's tapped and
 * attacking that player or a planeswalker they control. If one or more tokens are created this
 * way, exile the tokens at end of combat." Multiple instances trigger separately (702.116b).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { createGame } from '../src/state/game';
import { moveObject, playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { runCombatAndExtraCombats } from '../src/turn/turn';
import {
  bear,
  bolt,
  conjure,
  copies,
  declareAttacks,
  declareNoBlocks,
  forest,
  mountain,
  oracle,
  gameConfig,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/myriad-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const patrol = pinned("Wyrm's Crossing Patrol");
const scurry = pinned('Scurry of Squirrels');

function pod(seed: string, players = 4): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: players }, () => ({ cards: copies(8, forest) })),
      { seed },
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
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const copiesOf = (ctx: GameContext, name: string) =>
  ctx.state.battlefield.filter((perm) => perm.isToken && perm.name === name);

interface Snapshot {
  tokens: { tapped: boolean; attacking: string | null | undefined }[];
  /** Group sizes of the pending "exile the tokens" delayed triggers. */
  removals: number[];
  /** Other tokens on the battlefield while the copies exist, such as a replacement's extra token. */
  others: { name: string; tapped: boolean; attacking: string | null | undefined }[];
}

/**
 * Run P1's whole combat with `attackerId` attacking P2 and nobody blocking. `accept` decides each
 * myriad offer. Returns the offers seen and the copies as they stood before they left.
 */
function combat(
  ctx: GameContext,
  attackerId: string,
  name: string,
  accept: (description: string) => boolean = () => true,
) {
  const offers: string[] = [];
  const seen: Snapshot = { tokens: [], removals: [], others: [] };
  pump(
    runCombatAndExtraCombats(ctx),
    (decision) => {
      if (decision.presentationAttackDeclaration !== undefined)
        return declareAttacks(decision, (id) => (id === attackerId ? 'P2' : null));
      // Remember the copies as they stand at the latest decision made while they exist.
      const current = copiesOf(ctx, name);
      if (current.length > 0)
        seen.tokens = current.map((token) => ({
          tapped: token.tapped,
          attacking: token.attacking,
        }));
      if (current.length > 0)
        seen.others = ctx.state.battlefield
          .filter((perm) => perm.isToken && perm.name !== name)
          .map((token) => ({
            name: token.name,
            tapped: token.tapped,
            attacking: token.attacking,
          }));
      if (current.length > 0)
        seen.removals = ctx.state.delayedTriggers.flatMap((trigger) =>
          trigger.ability.effects.flatMap((effect) =>
            effect.op === 'removeCreatedObjects' ? [effect.objectIds.length] : [],
          ),
        );
      if (decision.presentationBlockDeclaration !== undefined) return declareNoBlocks(decision);
      const myriad = decision.options.findIndex((option) => option.type === 'myriadCopy');
      if (myriad >= 0) {
        const description = decision.options[myriad]!.description;
        offers.push(description);
        const decline = decision.options.findIndex((option) => option.type === 'decline');
        return { index: accept(description) ? myriad : decline, targets: new Map() };
      }
      const pass = decision.options.findIndex((option) => option.type === 'pass');
      return { index: Math.max(pass, 0), targets: new Map() };
    },
    { strict: true },
  );
  return { offers, seen };
}

describe('myriad', () => {
  it('myriad-pinned-interpret — each pinned myriad card has one attack trigger per instance', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const myriad = def.triggers.filter((trigger) => trigger.description === 'Myriad');
      expect(myriad, entry.card.name).toHaveLength(
        entry.card.name === 'Scurry of Squirrels' ? 2 : 1,
      );
      for (const trigger of myriad) {
        expect(trigger.trigger).toEqual({ when: 'attacks', subject: { kind: 'self' } });
        expect(trigger.effects[0]).toMatchObject({ op: 'createTokenCopyOf', myriad: true });
      }
    }
  });

  it('myriad-positive-copies-attack-other-opponents — copies enter tapped and attacking each other opponent', () => {
    const ctx = pod('myriad-positive');
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    // Potential blockers, so the other defenders get a block declaration while the copies exist.
    spawn(ctx, 'P3', bear());
    spawn(ctx, 'P4', bear());
    const { offers, seen } = combat(ctx, self.id, patrol.name);
    // The defending player P2 gets no offer; P3 and P4 each get one.
    expect(offers).toEqual(['Create a copy attacking P3', 'Create a copy attacking P4']);
    expect(seen.tokens).toEqual([
      { tapped: true, attacking: 'P3' },
      { tapped: true, attacking: 'P4' },
    ]);
    // Each 1/1 deals its combat damage to the player it attacks.
    expect(p(ctx, 'P2').life).toBe(39);
    expect(p(ctx, 'P3').life).toBe(39);
    expect(p(ctx, 'P4').life).toBe(39);
  });

  it('myriad-exiled-at-end-of-combat — the copies are exiled at end of combat; the original stays', () => {
    const ctx = pod('myriad-exile');
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    spawn(ctx, 'P3', bear());
    const { seen } = combat(ctx, self.id, patrol.name);
    // One "exile the tokens" trigger for both copies (CR 702.116a), not one per token.
    expect(seen.removals).toEqual([2]);
    expect(copiesOf(ctx, patrol.name)).toHaveLength(0);
    expect(ctx.state.battlefield).toContain(self);
  });

  it('myriad-optional-per-opponent — declining one offer skips only that copy', () => {
    const ctx = pod('myriad-decline');
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    const { offers } = combat(ctx, self.id, patrol.name, (description) =>
      description.endsWith('P4'),
    );
    expect(offers).toEqual(['Create a copy attacking P3', 'Create a copy attacking P4']);
    // Only the accepted copy attacked: P3 took nothing, P4 took the copy's 1 damage.
    expect(p(ctx, 'P3').life).toBe(40);
    expect(p(ctx, 'P4').life).toBe(39);
  });

  it('myriad-instances-trigger-separately — Scurry of Squirrels makes two copies for each other opponent', () => {
    const ctx = pod('myriad-twice');
    const self = spawn(ctx, 'P1', scurry);
    self.enteredTurnNumber = 1;
    spawn(ctx, 'P3', bear());
    spawn(ctx, 'P4', bear());
    const { offers, seen } = combat(ctx, self.id, scurry.name);
    expect(offers).toHaveLength(4);
    expect(seen.tokens.filter((token) => token.attacking === 'P3')).toHaveLength(2);
    expect(seen.tokens.filter((token) => token.attacking === 'P4')).toHaveLength(2);
  });

  it('myriad-negative-two-player — with only the defending player as an opponent, nothing is offered', () => {
    const ctx = pod('myriad-duel', 2);
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    const { offers } = combat(ctx, self.id, patrol.name);
    expect(offers).toHaveLength(0);
    expect(copiesOf(ctx, patrol.name)).toHaveLength(0);
  });

  it('myriad-negative-not-attacking — a myriad creature that stays home makes no copies', () => {
    const ctx = pod('myriad-home');
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    const other = spawn(ctx, 'P1', bear());
    other.enteredTurnNumber = 1;
    const { offers } = combat(ctx, other.id, patrol.name);
    expect(offers).toHaveLength(0);
    expect(copiesOf(ctx, patrol.name)).toHaveLength(0);
  });

  it('myriad-source-left — the trigger still makes copies after the attacker leaves in response (CR 113.7a)', () => {
    const ctx = pod('myriad-left');
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    // An instant and a land, so P1 really gets priority with the trigger on the stack.
    conjure(ctx, 'P1', bolt(), 'hand');
    spawn(ctx, 'P1', mountain());
    const offers: string[] = [];
    pump(
      runCombatAndExtraCombats(ctx),
      (decision) => {
        if (decision.presentationAttackDeclaration !== undefined)
          return declareAttacks(decision, (id) => (id === self.id ? 'P2' : null));
        if (decision.presentationBlockDeclaration !== undefined) return declareNoBlocks(decision);
        // With the myriad trigger on the stack, the attacker is destroyed in response.
        if (ctx.state.stack.length > 0 && ctx.state.battlefield.includes(self))
          pumpStrict(moveObject(ctx, self, { zone: 'graveyard' }));
        const myriad = decision.options.findIndex((option) => option.type === 'myriadCopy');
        if (myriad >= 0) {
          offers.push(decision.options[myriad]!.description);
          return { index: myriad, targets: new Map() };
        }
        const pass = decision.options.findIndex((option) => option.type === 'pass');
        return { index: Math.max(pass, 0), targets: new Map() };
      },
      { strict: true },
    );
    expect(ctx.state.battlefield).not.toContain(self);
    expect(offers).toEqual(['Create a copy attacking P3', 'Create a copy attacking P4']);
    expect(p(ctx, 'P3').life).toBe(39);
    expect(p(ctx, 'P4').life).toBe(39);
  });

  it("myriad-copies-enter-together — all of one resolution's copies are one entry event", () => {
    const ctx = pod('myriad-together');
    const self = spawn(ctx, 'P1', patrol);
    self.enteredTurnNumber = 1;
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Lab Welcome',
        typeLine: 'Enchantment',
        oracleText: 'Whenever one or more other creatures you control enter, you gain 1 life.',
      }),
    );
    const { offers } = combat(ctx, self.id, patrol.name);
    expect(offers).toHaveLength(2);
    // One trigger for both copies, not one per opponent.
    expect(p(ctx, 'P1').life).toBe(41);
  });

  it('myriad-replacement-tokens-exiled — a token a replacement adds to the event attacks and is exiled with the copies', () => {
    const support = JSON.parse(
      readFileSync(new URL('./fixtures/myriad-support-oracle.json', import.meta.url), 'utf8'),
    ) as { cards: { sha256: string; card: OracleCard }[] };
    const automaton = support.cards[0]!;
    expect(createHash('sha256').update(JSON.stringify(automaton.card)).digest('hex')).toBe(
      automaton.sha256,
    );
    const ctx = pod('myriad-replacement');
    spawn(ctx, 'P1', automaton.card);
    const golem = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Lab Myriad Golem',
        typeLine: 'Artifact Creature — Golem',
        oracleText: 'Myriad',
        power: '1',
        toughness: '1',
      }),
    );
    golem.enteredTurnNumber = 1;
    spawn(ctx, 'P3', bear());
    spawn(ctx, 'P4', bear());
    const thopters = () =>
      ctx.state.battlefield.filter(
        (permanent) => permanent.isToken && permanent.name === 'Thopter',
      );
    const { offers, seen } = combat(ctx, golem.id, golem.name);
    expect(offers).toHaveLength(2);
    // The Thopter joins the copies' event, so it too enters tapped and attacking (Queen Allenal
    // ruling: everything the creating effect specifies applies to the added token).
    expect(seen.others).toHaveLength(1);
    expect(seen.others[0]).toMatchObject({ name: 'Thopter', tapped: true });
    expect(['P3', 'P4']).toContain(seen.others[0]!.attacking);
    expect(seen.removals).toEqual([3]);
    // The Automaton added a Thopter to the copies' creation event; "the tokens" include it.
    expect(thopters()).toHaveLength(0);
    expect(copiesOf(ctx, golem.name)).toHaveLength(0);
  });

  it('myriad-replacement-token-same-event — the copies and the added Thopter enter as one event', () => {
    const support = JSON.parse(
      readFileSync(new URL('./fixtures/myriad-support-oracle.json', import.meta.url), 'utf8'),
    ) as { cards: { sha256: string; card: OracleCard }[] };
    const pinned = JSON.parse(
      readFileSync(new URL('./fixtures/coverage-pr04-oracle.json', import.meta.url), 'utf8'),
    ) as { cards: { sha256: string; card: OracleCard }[] };
    const bessEntry = pinned.cards.find((entry) => entry.card.name === 'Bess, Soul Nourisher')!;
    // pr04-card-coverage.test.ts verifies this fixture's canonical hash.
    const ctx = pod('myriad-replacement-event');
    spawn(ctx, 'P1', support.cards[0]!.card);
    const bess = spawn(ctx, 'P1', bessEntry.card);
    const golem = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Lab Myriad Golem',
        typeLine: 'Artifact Creature — Golem',
        oracleText: 'Myriad',
        power: '1',
        toughness: '1',
      }),
    );
    golem.enteredTurnNumber = 1;
    spawn(ctx, 'P3', bear());
    spawn(ctx, 'P4', bear());
    combat(ctx, golem.id, golem.name);
    // Two 1/1 copies plus the 1/1 Thopter enter together: Bess's "one or more" trigger fires once.
    expect(bess.counters['+1/+1'] ?? 0).toBe(1);
  });
});
