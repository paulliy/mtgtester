/**
 * Cost reductions read from more of their printed shapes (CR 601.2f, 602.2b, 118.7):
 * - a spell's own "costs {N} less to cast if <condition>" over per-opponent, per-player and
 *   life-total conditions, and "for each creature in your party" (CR 700.8);
 * - a spell's own "costs {N} less to cast if it targets <noun>", priced against the targets chosen
 *   (CR 601.2c before 601.2f), spells on the stack included;
 * - reducers with compound spell filters ("Black creature spells", "Goblin spells and Rogue
 *   spells", "Aura and Equipment spells", "Creature spells with flying");
 * - "This ability costs {N} less to activate for each …", which reduces that one ability only;
 * - "Whenever this creature deals combat damage to a player or planeswalker" (CR 120.3c, 510.2).
 * The normal cast, activation and combat paths for one card of each are the scenario files.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard, PlayerId } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { runCombatPhase } from '../src/combat/combat';
import type { PendingDecision } from '../src/decisions';
import { evaluateValueIn } from '../src/effects/values';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { counterCount } from '../src/state/counters';
import type { EnginePermanent, GameContext } from '../src/state/types';
import {
  conjure,
  copies,
  declareAttacks,
  declareBlocks,
  gameConfig,
  island,
  oracle,
  pick,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(
    new URL('./fixtures/cost-reduction-conditions-oracle.json', import.meta.url),
    'utf8',
  ),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string, players = 2): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: players }, () => ({ cards: copies(20, island) })),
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

type Symbol = 'W' | 'U' | 'B' | 'R' | 'G' | 'C';
const pool = (ctx: GameContext, symbols: Symbol[], who: PlayerId = 'P1'): void =>
  addMana(
    playerById(ctx, who),
    symbols.map((symbol) => ({ symbol })),
  );

const optionFor = (ctx: GameContext, kind: 'castSpell' | 'activateAbility', objectId: string) =>
  computePriorityOptions(ctx, playerById(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === kind && payload.objectId === objectId;
  });

/** Cast with the pool as it stands; the pool must cover exactly the reduced cost. */
function castAll(ctx: GameContext, objectId: string, targets = new Map<number, string>()): void {
  const option = optionFor(ctx, 'castSpell', objectId);
  expect(option, 'cast option').toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, playerById(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets,
    }),
  );
  expect(playerById(ctx, 'P1').manaEntries).toHaveLength(0);
}

const creature = (name: string, typeLine: string, extra: Partial<OracleCard> = {}): OracleCard =>
  oracle({ name, typeLine, manaCost: '{2}', cmc: 2, ...extra });
const basic = (): OracleCard =>
  oracle({
    name: 'Swamp',
    typeLine: 'Basic Land — Swamp',
    manaCost: null,
    cmc: 0,
    oracleText: '({T}: Add {B}.)',
  });

describe('conditional self cost reductions', () => {
  it('cost-reduction-conditions-parse — the pinned cards model, with the conditions they print', () => {
    for (const entry of fixture.cards)
      expect(interpretCard(entry.card).modeled, entry.card.name).toBe(true);
    // "… deals combat damage to a player or battle" is its own event, not the player-only one.
    const battleTriggers = ['Beamtown Beatstick', "Thorin, Company's Leader"];
    for (const entry of fixture.cards.filter(({ card }) => battleTriggers.includes(card.name)))
      expect(JSON.stringify(interpretCard(entry.card).triggers), entry.card.name).toContain(
        '"dealsCombatDamageToPlayerOrBattle"',
      );
    const reduction = (name: string) =>
      interpretCard(pinned(name)).ruleStatics.find((rule) => rule.kind === 'costReduction');
    expect(reduction('Hagra Mauling // Hagra Broodpit')).toMatchObject({
      selfOnly: true,
      condition: { kind: 'anOpponentControls', cmp: '<=', n: 0 },
    });
    expect(reduction('Into the Story')).toMatchObject({
      condition: { kind: 'playerStat', who: 'anOpponent', stat: 'cardsInGraveyard', n: 7 },
    });
    expect(reduction('Gwaihir the Windlord')).toMatchObject({
      condition: { kind: 'playerStat', who: 'you', stat: 'cardsDrawnThisTurn', n: 2 },
    });
    expect(reduction('Focus the Mind')).toMatchObject({
      condition: { kind: 'castSpellThisTurn', category: 'any', cmp: '>=', n: 1 },
    });
    expect(reduction('Spoils of Adventure')).toMatchObject({ amount: { kind: 'partySize' } });
    // The intervening-if reading of "another spell" is not learned from the cost line.
    expect(
      interpretCard(
        oracle({
          name: 'Another Spell Probe',
          typeLine: 'Enchantment',
          oracleText:
            "Whenever you cast a spell, if you've cast another spell this turn, draw a card.",
        }),
      ).modeled,
    ).toBe(false);
  });

  it('cost-reduction-conditions-opponent — Hagra Mauling is cheaper only while some single opponent has no basic land', () => {
    const ctx = pod('hagra', 3);
    const hagra = conjure(ctx, 'P1', pinned('Hagra Mauling // Hagra Broodpit'), 'hand');
    const victim = spawn(ctx, 'P2', creature('Hagra Victim', 'Creature — Bear'));
    spawn(ctx, 'P2', basic());
    spawn(ctx, 'P3', basic());
    pool(ctx, ['B', 'B', 'B']);
    // Both opponents have a basic land: full price {2}{B}{B} is out of reach with three mana.
    expect(optionFor(ctx, 'castSpell', hagra.id)).toBeUndefined();
    // P3 loses its basic; P2 still has one. One opponent qualifies, so {1}{B}{B}.
    ctx.state.battlefield = ctx.state.battlefield.filter(
      (perm) => !(perm.controllerId === 'P3' && perm.name === 'Swamp'),
    );
    castAll(ctx, hagra.id, new Map([[0, victim.id]]));
  });

  it('cost-reduction-conditions-tallies — graveyard size, cards drawn, spells cast and poison counters', () => {
    // Into the Story: {5}{U}{U} becomes {2}{U}{U} with an opponent's seventh graveyard card.
    {
      const ctx = pod('into-the-story');
      const story = conjure(ctx, 'P1', pinned('Into the Story'), 'hand');
      for (let i = 0; i < 6; i++) conjure(ctx, 'P2', island(), 'graveyard');
      pool(ctx, ['U', 'U', 'U', 'U']);
      expect(optionFor(ctx, 'castSpell', story.id)).toBeUndefined();
      conjure(ctx, 'P2', island(), 'graveyard');
      // Your own graveyard never counts: the seven are the opponent's.
      castAll(ctx, story.id);
    }
    // Gwaihir: {4}{W}{U} becomes {2}{W}{U} after your second draw this turn.
    {
      const ctx = pod('gwaihir');
      const gwaihir = conjure(ctx, 'P1', pinned('Gwaihir the Windlord'), 'hand');
      pool(ctx, ['W', 'U', 'U', 'U']);
      playerById(ctx, 'P1').cardsDrawnThisTurn = 1;
      playerById(ctx, 'P2').cardsDrawnThisTurn = 5;
      expect(optionFor(ctx, 'castSpell', gwaihir.id)).toBeUndefined();
      playerById(ctx, 'P1').cardsDrawnThisTurn = 2;
      castAll(ctx, gwaihir.id);
    }
    // Focus the Mind: {4}{U} becomes {2}{U} once you have cast another spell this turn.
    {
      const ctx = pod('focus');
      const focus = conjure(ctx, 'P1', pinned('Focus the Mind'), 'hand');
      pool(ctx, ['U', 'U', 'U']);
      expect(optionFor(ctx, 'castSpell', focus.id)).toBeUndefined();
      playerById(ctx, 'P1').spellsCastThisTurn = 1;
      castAll(ctx, focus.id);
      // Its own cast is tallied only once it has been cast.
      expect(playerById(ctx, 'P1').spellsCastThisTurn).toBe(2);
    }
    // Distorted Curiosity: {2}{U} becomes {U} at three poison counters on an opponent.
    {
      const ctx = pod('curiosity');
      const curiosity = conjure(ctx, 'P1', pinned('Distorted Curiosity'), 'hand');
      pool(ctx, ['U']);
      playerById(ctx, 'P2').poisonCounters = 2;
      playerById(ctx, 'P1').poisonCounters = 5;
      expect(optionFor(ctx, 'castSpell', curiosity.id)).toBeUndefined();
      playerById(ctx, 'P2').poisonCounters = 3;
      castAll(ctx, curiosity.id);
    }
  });

  it('cost-reduction-conditions-life — Game Over is cheaper once any player is at half the starting 40 or less', () => {
    const ctx = pod('game-over');
    const over = conjure(ctx, 'P1', pinned('Game Over'), 'hand');
    pool(ctx, ['B', 'B', 'B']);
    playerById(ctx, 'P2').life = 21;
    expect(optionFor(ctx, 'castSpell', over.id)).toBeUndefined();
    playerById(ctx, 'P1').life = 20;
    castAll(ctx, over.id);
  });

  it('cost-reduction-conditions-flying — Winged Words checks for a creature with flying you control', () => {
    const ctx = pod('winged-words');
    const words = conjure(ctx, 'P1', pinned('Winged Words'), 'hand');
    spawn(
      ctx,
      'P2',
      creature('Their Flyer', 'Creature — Bird', { oracleText: 'Flying', keywords: ['Flying'] }),
    );
    spawn(ctx, 'P1', creature('Our Walker', 'Creature — Bear'));
    pool(ctx, ['U', 'U']);
    expect(optionFor(ctx, 'castSpell', words.id)).toBeUndefined();
    spawn(
      ctx,
      'P1',
      creature('Our Flyer', 'Creature — Bird', { oracleText: 'Flying', keywords: ['Flying'] }),
    );
    castAll(ctx, words.id);
  });

  it('cost-reduction-conditions-party — the party counts each role once, filling the most slots (CR 700.8)', () => {
    const ctx = pod('party');
    const party = () =>
      evaluateValueIn(ctx, { kind: 'partySize' }, { controllerId: 'P1', sourceCardId: 'x' });
    expect(party()).toBe(0);
    // A Cleric Wizard fills one slot; a second Wizard lets it be the Cleric.
    spawn(ctx, 'P1', creature('Cleric Wizard', 'Creature — Human Cleric Wizard'));
    expect(party()).toBe(1);
    spawn(ctx, 'P1', creature('Plain Wizard', 'Creature — Human Wizard'));
    expect(party()).toBe(2);
    // Two Rogues still fill one slot, and an opponent's Warrior is not in your party.
    spawn(ctx, 'P1', creature('Rogue One', 'Creature — Human Rogue'));
    spawn(ctx, 'P1', creature('Rogue Two', 'Creature — Human Rogue'));
    spawn(ctx, 'P2', creature('Their Warrior', 'Creature — Human Warrior'));
    expect(party()).toBe(3);
    // A changeling is every creature type (CR 702.73a) and fills the last slot.
    spawn(
      ctx,
      'P1',
      creature('Shapeshifter', 'Creature — Shapeshifter', {
        oracleText: 'Changeling (This card is every creature type.)',
        keywords: ['Changeling'],
      }),
    );
    expect(party()).toBe(4);
    // Deadly Alliance: {4}{B} less four is {B}.
    const alliance = conjure(ctx, 'P1', pinned('Deadly Alliance'), 'hand');
    const victim = spawn(ctx, 'P2', creature('Alliance Victim', 'Creature — Bear'));
    pool(ctx, ['B']);
    castAll(ctx, alliance.id, new Map([[0, victim.id]]));
  });
});

describe('self cost reductions that depend on the target', () => {
  it('cost-reduction-conditions-targets — Price of Fame is {2} less only when its target is legendary', () => {
    const ctx = pod('price-of-fame');
    const price = conjure(ctx, 'P1', pinned('Price of Fame'), 'hand');
    const common = spawn(ctx, 'P2', creature('Common Bear', 'Creature — Bear'));
    const legend = spawn(ctx, 'P2', creature('Legend Bear', 'Legendary Creature — Bear'));
    pool(ctx, ['B', 'B']);
    const option = optionFor(ctx, 'castSpell', price.id);
    expect(option).toBeDefined();
    // Only the legendary creature is offered at the reduced price.
    const gen = applyPriorityAction(
      ctx,
      playerById(ctx, 'P1'),
      option!.payload as PriorityActionPayload,
      { index: 0, targets: new Map([[0, common.id]]) },
    );
    expect(() => pumpStrict(gen)).toThrow();
    const ctx2 = pod('price-of-fame-2');
    const price2 = conjure(ctx2, 'P1', pinned('Price of Fame'), 'hand');
    const legend2 = spawn(ctx2, 'P2', creature('Legend Bear', 'Legendary Creature — Bear'));
    pool(ctx2, ['B', 'B']);
    castAll(ctx2, price2.id, new Map([[0, legend2.id]]));
    expect(legend.id).toBeDefined();
  });

  it('cost-reduction-conditions-tapped — Luminous Rebuke is {3} less for a tapped creature', () => {
    const ctx = pod('rebuke');
    const rebuke = conjure(ctx, 'P1', pinned('Luminous Rebuke'), 'hand');
    spawn(ctx, 'P2', creature('Untapped Bear', 'Creature — Bear'));
    pool(ctx, ['W', 'W']);
    expect(optionFor(ctx, 'castSpell', rebuke.id)).toBeUndefined();
    const tapped = spawn(ctx, 'P2', creature('Tapped Bear', 'Creature — Bear'), { tapped: true });
    castAll(ctx, rebuke.id, new Map([[0, tapped.id]]));
  });

  it("cost-reduction-conditions-partial-target — with Killian out, an untapped target still earns Killian's {2}", () => {
    const ctx = pod('rebuke-killian');
    spawn(
      ctx,
      'P1',
      creature('Killian Stand-In', 'Legendary Creature — Human Warlock', {
        oracleText: 'Spells you cast that target a creature cost {2} less to cast.',
      }),
    );
    const rebuke = conjure(ctx, 'P1', pinned('Luminous Rebuke'), 'hand');
    const untapped = spawn(ctx, 'P2', creature('Untapped Bear', 'Creature — Bear'));
    // {4}{W} less Killian's {2} only: the untapped bear does not earn the Rebuke's own {3}.
    pool(ctx, ['W', 'W', 'W']);
    castAll(ctx, rebuke.id, new Map([[0, untapped.id]]));
    expect(ctx.state.stack.some((entry) => entry.kind === 'spell')).toBe(true);
  });

  it('cost-reduction-conditions-spell-target — Mystical Dispute is {U} against a blue spell, {2}{U} otherwise', () => {
    const blueSpell = oracle({
      name: 'Opposing Blue Spell',
      typeLine: 'Sorcery',
      manaCost: '{U}',
      colors: ['U'],
      oracleText: 'Draw a card.',
    });
    const redSpell = oracle({
      name: 'Opposing Red Spell',
      typeLine: 'Sorcery',
      manaCost: '{R}',
      colors: ['R'],
      oracleText: 'Draw a card.',
    });
    for (const [spell, cheap] of [
      [blueSpell, true],
      [redSpell, false],
    ] as const) {
      const ctx = pod(`dispute-${spell.name}`);
      const dispute = conjure(ctx, 'P1', pinned('Mystical Dispute'), 'hand');
      // P2 casts its spell on its own turn, then P1 gets priority with it on the stack.
      ctx.state.currentTurnPlayer = 'P2';
      ctx.state.activePlayerIndex = 1;
      const theirs = conjure(ctx, 'P2', spell, 'hand');
      pool(ctx, spell === blueSpell ? ['U'] : ['R'], 'P2');
      const theirOption = computePriorityOptions(ctx, playerById(ctx, 'P2')).find((candidate) => {
        const payload = candidate.payload as PriorityActionPayload;
        return payload.kind === 'castSpell' && payload.objectId === theirs.id;
      });
      pumpStrict(
        applyPriorityAction(
          ctx,
          playerById(ctx, 'P2'),
          theirOption!.payload as PriorityActionPayload,
          { index: 0, targets: new Map() },
        ),
      );
      const onStack = ctx.state.stack[0]!;
      pool(ctx, ['U']);
      if (cheap) castAll(ctx, dispute.id, new Map([[0, onStack.id]]));
      else expect(optionFor(ctx, 'castSpell', dispute.id)).toBeUndefined();
    }
  });
});

describe('permanent-target reducers never match spells', () => {
  it('cost-reduction-conditions-creature-spell — a Killian-style reducer does not discount countering a creature spell', () => {
    const ctx = pod('killian-counter');
    spawn(
      ctx,
      'P1',
      creature('Killian Stand-In', 'Legendary Creature — Human Warlock', {
        oracleText: 'Spells you cast that target a creature cost {2} less to cast.',
      }),
    );
    const cancel = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Stand-In Cancel',
        typeLine: 'Instant',
        manaCost: '{1}{U}{U}',
        cmc: 3,
        colors: ['U'],
        oracleText: 'Counter target spell.',
      }),
      'hand',
    );
    ctx.state.currentTurnPlayer = 'P2';
    ctx.state.activePlayerIndex = 1;
    const theirs = conjure(
      ctx,
      'P2',
      creature('Opposing Creature Spell', 'Creature — Bear', { manaCost: '{G}', cmc: 1 }),
      'hand',
    );
    pool(ctx, ['G'], 'P2');
    const theirOption = computePriorityOptions(ctx, playerById(ctx, 'P2')).find((candidate) => {
      const payload = candidate.payload as PriorityActionPayload;
      return payload.kind === 'castSpell' && payload.objectId === theirs.id;
    });
    pumpStrict(
      applyPriorityAction(
        ctx,
        playerById(ctx, 'P2'),
        theirOption!.payload as PriorityActionPayload,
        { index: 0, targets: new Map() },
      ),
    );
    const onStack = ctx.state.stack[0]!;
    // "Target a creature" is a creature permanent, so {U}{U} cannot pay for the counterspell.
    pool(ctx, ['U', 'U']);
    expect(optionFor(ctx, 'castSpell', cancel.id)).toBeUndefined();
    pool(ctx, ['U']);
    castAll(ctx, cancel.id, new Map([[0, onStack.id]]));
  });
});

describe('reducers with compound spell filters', () => {
  it("cost-reduction-conditions-filters — Bontu's Monument reduces black creature spells, not black instants or white creatures", () => {
    const ctx = pod('monument');
    spawn(ctx, 'P1', pinned("Bontu's Monument"));
    const blackCreature = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Black Creature',
        typeLine: 'Creature — Zombie',
        manaCost: '{1}{B}',
        cmc: 2,
        colors: ['B'],
      }),
      'hand',
    );
    const blackInstant = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Black Instant',
        typeLine: 'Instant',
        manaCost: '{1}{B}',
        cmc: 2,
        colors: ['B'],
        oracleText: 'Draw a card.',
      }),
      'hand',
    );
    const whiteCreature = conjure(
      ctx,
      'P1',
      oracle({
        name: 'White Creature',
        typeLine: 'Creature — Soldier',
        manaCost: '{1}{W}',
        cmc: 2,
        colors: ['W'],
      }),
      'hand',
    );
    pool(ctx, ['B']);
    expect(optionFor(ctx, 'castSpell', blackInstant.id)).toBeUndefined();
    playerById(ctx, 'P1').manaEntries = [];
    pool(ctx, ['W']);
    expect(optionFor(ctx, 'castSpell', whiteCreature.id)).toBeUndefined();
    playerById(ctx, 'P1').manaEntries = [];
    pool(ctx, ['B']);
    castAll(ctx, blackCreature.id);
  });

  it('cost-reduction-conditions-either — a Banneret reduces either named tribe, and Danitha either Aura or Equipment', () => {
    const ctx = pod('banneret');
    spawn(ctx, 'P1', pinned('Frogtosser Banneret'));
    spawn(ctx, 'P1', pinned('Danitha Capashen, Paragon'));
    const rogue = conjure(
      ctx,
      'P1',
      oracle({ name: 'Plain Rogue', typeLine: 'Creature — Human Rogue', manaCost: '{2}', cmc: 2 }),
      'hand',
    );
    const elf = conjure(
      ctx,
      'P1',
      oracle({ name: 'Plain Elf', typeLine: 'Creature — Elf', manaCost: '{2}', cmc: 2 }),
      'hand',
    );
    const equipment = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Plain Sword',
        typeLine: 'Artifact — Equipment',
        manaCost: '{2}',
        cmc: 2,
        oracleText: 'Equip {2}',
      }),
      'hand',
    );
    pool(ctx, ['C']);
    expect(optionFor(ctx, 'castSpell', elf.id)).toBeUndefined();
    expect(optionFor(ctx, 'castSpell', equipment.id)).toBeDefined();
    castAll(ctx, rogue.id);
  });

  it('cost-reduction-conditions-keyword — Warden of Evos Isle reads the flying printed on the creature spell', () => {
    const ctx = pod('warden');
    spawn(ctx, 'P1', pinned('Warden of Evos Isle'));
    const ground = conjure(
      ctx,
      'P1',
      oracle({ name: 'Ground Bear', typeLine: 'Creature — Bear', manaCost: '{2}', cmc: 2 }),
      'hand',
    );
    const flyer = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Sky Bear',
        typeLine: 'Creature — Bear',
        manaCost: '{2}',
        cmc: 2,
        oracleText: 'Flying',
        keywords: ['Flying'],
      }),
      'hand',
    );
    pool(ctx, ['C']);
    expect(optionFor(ctx, 'castSpell', ground.id)).toBeUndefined();
    castAll(ctx, flyer.id);
  });
});

describe('"this ability costs less to activate"', () => {
  it('cost-reduction-conditions-ability — Sanctum of Tranquil Light counts Shrines and reduces only its own ability', () => {
    const ctx = pod('sanctum');
    const sanctum = spawn(ctx, 'P1', pinned('Sanctum of Tranquil Light'));
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Other Shrine', typeLine: 'Enchantment — Shrine', manaCost: '{1}' }),
    );
    const relic = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Plain Relic',
        typeLine: 'Artifact',
        manaCost: '{1}',
        oracleText: '{3}, {T}: You gain 1 life.',
      }),
    );
    const victim = spawn(ctx, 'P2', creature('Sanctum Victim', 'Creature — Bear'));
    pool(ctx, ['C', 'C']);
    // The Relic's {3} is not reduced by the Sanctum's discount.
    expect(optionFor(ctx, 'activateAbility', relic.id)).toBeUndefined();
    pool(ctx, ['C', 'W']);
    // {5}{W} less two Shrines is {3}{W}.
    const option = optionFor(ctx, 'activateAbility', sanctum.id);
    expect(option).toBeDefined();
    pumpStrict(
      applyPriorityAction(ctx, playerById(ctx, 'P1'), option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map([[0, victim.id]]),
      }),
    );
    expect(playerById(ctx, 'P1').manaEntries).toHaveLength(0);
  });

  it('cost-reduction-conditions-counters — Diary of Dreams is {1} less for each page counter on it', () => {
    const ctx = pod('diary');
    const diary = spawn(ctx, 'P1', pinned('Diary of Dreams'));
    diary.counters['page'] = 3;
    pool(ctx, ['C']);
    expect(optionFor(ctx, 'activateAbility', diary.id)).toBeUndefined();
    pool(ctx, ['C']);
    const option = optionFor(ctx, 'activateAbility', diary.id);
    expect(option).toBeDefined();
    pumpStrict(
      applyPriorityAction(ctx, playerById(ctx, 'P1'), option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
    );
    expect(playerById(ctx, 'P1').manaEntries).toHaveLength(0);
  });

  it('cost-reduction-conditions-equip — Plate Armor equip is {1} less for each other Equipment', () => {
    const ctx = pod('plate-armor');
    const armor = spawn(ctx, 'P1', pinned('Plate Armor'));
    const bearer = spawn(ctx, 'P1', creature('Armor Bearer', 'Creature — Bear'));
    pool(ctx, ['C', 'C']);
    // Alone, the equip costs the full {3}.
    expect(optionFor(ctx, 'activateAbility', armor.id)).toBeUndefined();
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Other Sword',
        typeLine: 'Artifact — Equipment',
        manaCost: '{1}',
        oracleText: 'Equip {1}',
      }),
    );
    const equip = computePriorityOptions(ctx, playerById(ctx, 'P1')).find((candidate) => {
      const payload = candidate.payload as PriorityActionPayload;
      return payload.kind === 'activateAbility' && payload.objectId === armor.id;
    });
    expect(equip).toBeDefined();
    pumpStrict(
      applyPriorityAction(ctx, playerById(ctx, 'P1'), equip!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map([[0, bearer.id]]),
      }),
    );
    expect(playerById(ctx, 'P1').manaEntries).toHaveLength(0);
  });
});

describe('combat damage to a player or planeswalker', () => {
  const walker = () =>
    oracle({
      name: 'Target Walker',
      typeLine: 'Planeswalker — Test',
      manaCost: '{2}',
      cmc: 2,
      loyalty: '6',
      oracleText: '',
    });

  function combat(seed: string): GameContext {
    const ctx = pod(seed);
    ctx.state.phase = 'combat';
    return ctx;
  }

  /** Attack with `name` at `target`, choose every proliferate candidate, pass everything else. */
  function fight(ctx: GameContext, name: string, target: string): PendingDecision[] {
    return pump(
      runCombatPhase(ctx),
      (d) => {
        if (d.decisionType === 'declareAttackers')
          return declareAttacks(d, (_id, subject) => (subject.name === name ? target : null));
        if (d.decisionType === 'declareBlockers') return declareBlocks(d, () => null);
        if (/proliferate/i.test(d.prompt ?? '')) return { index: 0, targets: new Map() };
        return pick(d, /Pass|does not/);
      },
      { strict: true },
    ).decisions;
  }

  const loyalty = (perm: EnginePermanent) => counterCount(perm.counters, 'loyalty');

  it('cost-reduction-conditions-combat — Grateful Apparition proliferates after hitting a planeswalker or a player, not a creature', () => {
    // Planeswalker: 6 loyalty, takes 1, proliferate puts it back to 6.
    {
      const ctx = combat('apparition-walker');
      spawn(ctx, 'P1', pinned('Grateful Apparition'));
      const pw = spawn(ctx, 'P2', walker());
      pw.counters['loyalty'] = 6;
      fight(ctx, 'Grateful Apparition', pw.id);
      expect(loyalty(pw)).toBe(6);
    }
    // Player: the Apparition's own +1/+1 counter grows.
    {
      const ctx = combat('apparition-player');
      const apparition = spawn(ctx, 'P1', pinned('Grateful Apparition'));
      apparition.counters['+1/+1'] = 1;
      fight(ctx, 'Grateful Apparition', 'P2');
      expect(playerById(ctx, 'P2').life).toBe(38);
      expect(counterCount(apparition.counters, '+1/+1')).toBe(2);
    }
  });

  it('cost-reduction-conditions-combat-player-only — a plain "to a player" trigger still ignores planeswalker damage', () => {
    const ctx = combat('player-only');
    spawn(
      ctx,
      'P1',
      creature('Player Only', 'Creature — Spirit', {
        oracleText: 'Whenever this creature deals combat damage to a player, you gain 5 life.',
      }),
    );
    const pw = spawn(ctx, 'P2', walker());
    pw.counters['loyalty'] = 6;
    fight(ctx, 'Player Only', pw.id);
    expect(loyalty(pw)).toBe(4);
    expect(playerById(ctx, 'P1').life).toBe(40);
  });
});
