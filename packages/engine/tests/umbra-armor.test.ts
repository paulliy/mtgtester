/**
 * Umbra armor (CR 702.89a): "If enchanted permanent would be destroyed, instead remove all damage
 * marked on it and destroy this Aura." It replaces a destruction by an effect and by the
 * lethal-damage state-based action alike (unlike a shield counter, CR 122.1c), but not a
 * zero-toughness death, a sacrifice or an exile, none of which is a destruction.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../src/cards/ability';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { executeAbility, permanentSource } from '../src/effects/resolve';
import { priorityCheckpoint } from '../src/sba/sba';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { copies, gameConfig, keywordCreature, oracle, pump, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/umbra-armor-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const hyenaUmbra = pinned('Hyena Umbra');
const elandUmbra = pinned('Eland Umbra');

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Plains', typeLine: 'Basic Land — Plains', manaCost: null, cmc: 0 });
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, basic) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 3,
    phase: 'precombatMain',
    step: null,
  });
  return ctx;
}

const bear = () => keywordCreature('Umbra Test Bear', '');

/** A 2/2 under P1 enchanted by `aura`. */
function enchanted(
  ctx: GameContext,
  aura: OracleCard,
): { host: EnginePermanent; aura: EnginePermanent } {
  const host = spawn(ctx, 'P1', bear());
  const attached = spawn(ctx, 'P1', aura);
  attached.attachedTo = host.id;
  return { host, aura: attached };
}

/** Resolve `effects` as P2's ability with `targets`. */
function resolveAsP2(ctx: GameContext, effects: Effect[], targets: string[]) {
  const holder = spawn(ctx, 'P2', keywordCreature('Umbra Test Destroyer', '', '{1}', '1/1'));
  return pumpStrict(
    executeAbility(
      ctx,
      permanentSource(holder),
      {
        kind: 'triggered',
        targets: targets.map(() => ({ kind: 'creature' as const })),
        effects,
        description: 'Test ability',
      },
      targets,
    ),
  );
}

const onBattlefield = (ctx: GameContext, perm: EnginePermanent) =>
  ctx.state.battlefield.some((candidate) => candidate.id === perm.id);
const inGraveyard = (ctx: GameContext, perm: EnginePermanent) =>
  playerById(ctx, perm.ownerId).graveyard.some((card) => card.cardId === perm.cardId);

describe('umbra armor', () => {
  it('umbra-armor-pinned-interpret — each pinned Aura is modeled with the umbra armor keyword', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(def.keywords).toContain('umbra armor');
    }
  });

  it('umbra-armor-destroy-effect — a destroy effect removes the damage and destroys the Aura instead', () => {
    const ctx = pod('umbra-destroy');
    const { host, aura } = enchanted(ctx, hyenaUmbra);
    host.damageMarked = 1;
    expect(computeCharacteristics(ctx, host).power).toBe(3);
    resolveAsP2(ctx, [{ op: 'destroy', target: 0 }], [host.id]);
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(host.damageMarked).toBe(0);
    expect(onBattlefield(ctx, aura)).toBe(false);
    expect(inGraveyard(ctx, aura)).toBe(true);
    // The Aura's bonus left with it.
    expect(computeCharacteristics(ctx, host).power).toBe(2);
  });

  it('umbra-armor-lethal-damage — lethal damage is a destruction the Aura replaces (unlike a shield counter)', () => {
    const ctx = pod('umbra-lethal');
    // Eland Umbra makes it a 2/6; six damage is lethal.
    const { host, aura } = enchanted(ctx, elandUmbra);
    host.damageMarked = 6;
    pumpStrict(priorityCheckpoint(ctx));
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(host.damageMarked).toBe(0);
    expect(inGraveyard(ctx, aura)).toBe(true);
  });

  it('umbra-armor-deathtouch — deathtouch damage is also replaced, and the deathtouch mark is cleared', () => {
    const ctx = pod('umbra-deathtouch');
    const { host, aura } = enchanted(ctx, hyenaUmbra);
    host.damageMarked = 1;
    host.damagedByDeathtouch = true;
    pumpStrict(priorityCheckpoint(ctx));
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(host.damagedByDeathtouch).toBe(false);
    expect(inGraveyard(ctx, aura)).toBe(true);
  });

  it('umbra-armor-not-destruction — zero toughness, sacrifice and exile are not replaced', () => {
    const ctx = pod('umbra-not-destroy');
    const shrunk = enchanted(ctx, hyenaUmbra);
    resolveAsP2(
      ctx,
      [{ op: 'pumpUntilEot', target: 0, power: -3, toughness: -3 }],
      [shrunk.host.id],
    );
    pumpStrict(priorityCheckpoint(ctx));
    expect(onBattlefield(ctx, shrunk.host)).toBe(false);
    // The Aura then goes to the graveyard as an unattached Aura, not by its own replacement.
    expect(inGraveyard(ctx, shrunk.aura)).toBe(true);

    const exiled = enchanted(ctx, hyenaUmbra);
    resolveAsP2(ctx, [{ op: 'exile', target: 0 }], [exiled.host.id]);
    expect(onBattlefield(ctx, exiled.host)).toBe(false);
    expect(ctx.state.exile.some((card) => card.cardId === exiled.host.cardId)).toBe(true);
  });

  it('umbra-armor-choice — with two Auras the controller picks which one is destroyed', () => {
    const ctx = pod('umbra-choice');
    const { host, aura: hyena } = enchanted(ctx, hyenaUmbra);
    const eland = spawn(ctx, 'P1', elandUmbra);
    eland.attachedTo = host.id;
    const holder = spawn(ctx, 'P2', keywordCreature('Umbra Test Destroyer', '', '{1}', '1/1'));
    const { decisions } = pump(
      executeAbility(
        ctx,
        permanentSource(holder),
        {
          kind: 'triggered',
          targets: [{ kind: 'creature' }],
          effects: [{ op: 'destroy', target: 0 }],
          description: 'Test ability',
        },
        [host.id],
      ),
      (decision) => {
        const eland = decision.options.findIndex((option) =>
          option.description.includes('Eland Umbra'),
        );
        return eland >= 0 ? { index: eland, targets: new Map() } : undefined;
      },
      { strict: true },
    );
    const choice = decisions.find((decision) => /would be destroyed/.test(decision.prompt));
    expect(choice?.player).toBe('P1');
    expect(choice?.options).toHaveLength(2);
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(onBattlefield(ctx, hyena)).toBe(true);
    expect(inGraveyard(ctx, eland)).toBe(true);
  });

  it('umbra-armor-destroy-all-aura-first — the Aura earlier in battlefield order is moved once', () => {
    const ctx = pod('umbra-wrath-aura-first');
    const host = spawn(ctx, 'P1', bear());
    const aura = spawn(ctx, 'P1', hyenaUmbra);
    aura.attachedTo = host.id;
    // Put the Aura before its host, so the wrath visits it first.
    ctx.state.battlefield.splice(ctx.state.battlefield.indexOf(aura), 1);
    ctx.state.battlefield.splice(ctx.state.battlefield.indexOf(host), 0, aura);
    resolveAsP2(ctx, [{ op: 'destroyEach', selector: { kind: 'other' } }], []);
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(
      playerById(ctx, 'P1').graveyard.filter((card) => card.cardId === aura.cardId),
    ).toHaveLength(1);
  });

  it('umbra-armor-destroy-all — a wrath that also destroys the Aura does not move it twice', () => {
    const ctx = pod('umbra-wrath');
    const { host, aura } = enchanted(ctx, hyenaUmbra);
    const other = spawn(ctx, 'P2', bear());
    resolveAsP2(ctx, [{ op: 'destroyEach', selector: { kind: 'other' } }], []);
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(onBattlefield(ctx, other)).toBe(false);
    expect(
      playerById(ctx, 'P1').graveyard.filter((card) => card.cardId === aura.cardId),
    ).toHaveLength(1);
  });
});
