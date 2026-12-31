/**
 * Batch 12 readings:
 * - "each player chooses an artifact, a creature, an enchantment, and a land …, then sacrifices
 *   the rest" (Cataclysm, Cataclysmic Gearhulk, Planetary Annihilation) and "that player chooses
 *   up to two creatures they control, then sacrifices the rest" (Archfiend of Depravity): choices
 *   in APNAP order, then every unchosen permanent of the named kinds is sacrificed at once
 *   (CR 101.4);
 * - "reveal / look at the top card of your library. If it's a land card, (you may) put it onto
 *   the battlefield …. Otherwise / If you don't …, put it into your hand" (Coiling Oracle, Risen
 *   Reef, Sarinth Steelseeker);
 * - "target creature you control deals damage equal to its power to each other creature and each
 *   opponent" (Chandra's Ignition) and "~ deals damage equal to its power to each opponent" (Gau);
 * - "each player / target player searches their library for a basic land card, puts it onto the
 *   battlefield, then shuffles" (Field of Ruin, Fertilid);
 * - "you may cast creature spells of the chosen type from the top of your library" (Realmwalker).
 * The normal cast and activation paths for one card of each are in the scenario files named in
 * the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { castFromLibraryTopCandidates, effectivePT } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import {
  conjure,
  copies,
  forest,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/keep-rest-oracle.json', import.meta.url), 'utf8'),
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
  power: number,
  toughness: number,
  extra: Partial<OracleCard> = {},
): OracleCard =>
  oracle({
    name,
    typeLine: 'Creature — Beast',
    subtypes: ['Beast'],
    manaCost: '{1}{G}',
    power: String(power),
    toughness: String(toughness),
    ...extra,
  });

const lands = (ctx: GameContext, color: string, n: number, seat: 'P1' | 'P2' = 'P1'): void => {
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

function priority(
  ctx: GameContext,
  sourceId: string,
  kind: 'castSpell' | 'activateAbility',
  targets: Map<number, string> = new Map(),
) {
  const player = playerById(ctx, 'P1');
  const option = computePriorityOptions(ctx, player).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === kind && payload.objectId === sourceId;
  });
  expect(option).toBeDefined();
  return applyPriorityAction(ctx, player, option!.payload as PriorityActionPayload, {
    index: 0,
    targets,
  });
}

const names = (ctx: GameContext, seat: 'P1' | 'P2'): string[] =>
  ctx.state.battlefield
    .filter((perm) => perm.controllerId === seat && !perm.name.startsWith('Cost Land'))
    .map((perm) => perm.name)
    .sort();

const keeping = (name: string) => ({
  prompt: 'choose a permanent to keep',
  answer: (decision: PendingDecision): DecisionOutcome => {
    const index = decision.options.findIndex((option) => option.description === `Keep ${name}`);
    expect(
      index,
      `${name} in ${decision.options.map((o) => o.description).join(', ')}`,
    ).toBeGreaterThanOrEqual(0);
    return { index, targets: new Map() };
  },
});

describe('keep-and-sacrifice-the-rest, top-card puts, power damage to each, player searches', () => {
  it('keep-rest-parse — the pinned cards read their new shapes; the riders they cannot read stay out', () => {
    for (const name of [
      "Chandra's Ignition",
      'Field of Ruin',
      'Coiling Oracle',
      'Archfiend of Depravity',
      'Risen Reef',
      'Fertilid',
      'Sarinth Steelseeker',
      'Planetary Annihilation',
      'Cataclysmic Gearhulk',
      'Archghoul of Thraben',
      'Gau, Feral Youth',
      'Wickerfolk Thresher',
      'Lantern of Revealing',
      'Cataclysm',
      'Realmwalker',
    ])
      expect(interpretCard(pinned(name)).modeled, name).toBe(true);
    // Batch 88 reads "you choose the permanents for each player instead".
    expect(interpretCard(pinned('Mythos of Snapdax')).modeled).toBe(true);
    // Batch 84 reads the casting restriction too.
    expect(interpretCard(pinned('Single Combat')).modeled).toBe(true);
    expect(interpretCard(pinned('Cataclysm')).spellAbility?.effects).toEqual([
      {
        op: 'keepChosenSacrificeRest',
        players: 'each',
        pool: {
          kind: 'anyOf',
          of: ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Land', 'Planeswalker'].map(
            (value) => ({ kind: 'type', value }),
          ),
        },
        keep: ['Artifact', 'Creature', 'Enchantment', 'Land'].map((value) => ({
          kind: 'type',
          value,
        })),
      },
    ]);
    expect(interpretCard(pinned('Archfiend of Depravity')).triggers[0]?.effects).toEqual([
      {
        op: 'keepChosenSacrificeRest',
        players: 'eventPlayer',
        pool: { kind: 'type', value: 'Creature' },
        keep: [
          { kind: 'type', value: 'Creature' },
          { kind: 'type', value: 'Creature' },
        ],
        upTo: true,
      },
    ]);
    // "That player chooses" with no event player to be "that player" is not read.
    expect(
      interpretCard(
        oracle({
          name: 'Keep Probe',
          typeLine: 'Sorcery',
          manaCost: '{2}',
          oracleText: 'That player chooses a creature they control, then sacrifices the rest.',
        }),
      ).modeled,
    ).toBe(false);
  });

  it('keep-rest-cataclysm — each player keeps one of each named type and sacrifices every other permanent at once', () => {
    const ctx = pod('cataclysm');
    lands(ctx, 'W', 4);
    const cataclysm = conjure(ctx, 'P1', pinned('Cataclysm'), 'hand');
    spawn(ctx, 'P1', creature('Own Bear', 2, 2));
    spawn(ctx, 'P1', creature('Own Wolf', 3, 3));
    spawn(ctx, 'P1', oracle({ name: 'Own Relic', typeLine: 'Artifact', manaCost: '{1}' }));
    spawn(ctx, 'P2', creature('Rival Bear', 2, 2));
    spawn(
      ctx,
      'P2',
      oracle({ name: 'Rival Aura Field', typeLine: 'Enchantment', manaCost: '{1}' }),
    );
    spawn(ctx, 'P2', oracle({ name: 'Rival Totem', typeLine: 'Enchantment', manaCost: '{1}' }));
    spawn(ctx, 'P2', forest());
    spawn(ctx, 'P2', forest());
    pumpStrict(priority(ctx, cataclysm.id, 'castSpell'));
    // P1 (the active player) chooses first, then P2 (CR 101.4).
    const asked: string[] = [];
    pump(
      resolveTopOfStack(ctx),
      script([
        // P1's artifact slot has one candidate, Own Relic, so it is not asked.
        { ...keeping('Own Wolf'), label: 'P1 creature' },
        // P1's land slot: four Cost Lands to choose from.
        {
          prompt: 'choose a permanent to keep',
          label: 'P1 land',
          answer: (decision) => {
            asked.push(decision.player);
            return { index: 0, targets: new Map() };
          },
        },
        // P2 has no artifact and one creature, so neither slot is asked.
        { ...keeping('Rival Totem'), label: 'P2 enchantment' },
        {
          prompt: 'choose a permanent to keep',
          label: 'P2 land',
          answer: (decision) => {
            asked.push(decision.player);
            return { index: 0, targets: new Map() };
          },
        },
      ]),
    );
    expect(asked).toEqual(['P1', 'P2']);
    expect(names(ctx, 'P1')).toEqual(['Own Relic', 'Own Wolf']);
    expect(
      ctx.state.battlefield.filter(
        (perm) => perm.controllerId === 'P1' && perm.name.startsWith('Cost Land'),
      ),
    ).toHaveLength(1);
    expect(names(ctx, 'P2')).toEqual(['Forest', 'Rival Bear', 'Rival Totem']);
    expect(
      playerById(ctx, 'P2')
        .graveyard.map((card) => card.name)
        .sort(),
    ).toEqual(['Forest', 'Rival Aura Field']);
  });

  it('keep-rest-multi-type — an artifact creature may be kept as both the artifact and the creature', () => {
    // Cataclysmic Gearhulk ruling: one artifact creature can fill the artifact and the creature
    // slot, so the other creature is sacrificed.
    const ctx = pod('cataclysm-multi-type');
    lands(ctx, 'W', 4);
    const cataclysm = conjure(ctx, 'P1', pinned('Cataclysm'), 'hand');
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Own Golem',
        typeLine: 'Artifact Creature — Golem',
        manaCost: '{3}',
        power: '3',
        toughness: '3',
      }),
    );
    spawn(ctx, 'P1', creature('Own Bear', 2, 2));
    pumpStrict(priority(ctx, cataclysm.id, 'castSpell'));
    pump(
      resolveTopOfStack(ctx),
      script([
        // The artifact slot has one candidate, Own Golem, so it is not asked; the creature slot
        // still offers the Golem.
        { ...keeping('Own Golem'), label: 'P1 creature' },
        {
          prompt: 'choose a permanent to keep',
          label: 'P1 land',
          answer: (decision) => ({
            index: decision.options.findIndex((option) =>
              option.description.startsWith('Keep Cost Land'),
            ),
            targets: new Map(),
          }),
        },
      ]),
    );
    expect(names(ctx, 'P1')).toEqual(['Own Golem']);
    expect(playerById(ctx, 'P1').graveyard.map((card) => card.name)).toContain('Own Bear');
  });

  it('keep-rest-up-to — "up to two" may keep fewer, and only the named kind is sacrificed', () => {
    const ctx = pod('keep-up-to');
    lands(ctx, 'B', 2);
    const spell = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Keep Purge',
        typeLine: 'Sorcery',
        manaCost: '{2}',
        oracleText:
          'Each player chooses up to two creatures they control, then sacrifices the rest.',
      }),
      'hand',
    );
    for (const name of ['Keep A', 'Keep B', 'Keep C']) spawn(ctx, 'P1', creature(name, 1, 1));
    spawn(ctx, 'P1', oracle({ name: 'Keep Relic', typeLine: 'Artifact', manaCost: '{1}' }));
    spawn(ctx, 'P2', creature('Rival Only', 1, 1));
    pumpStrict(priority(ctx, spell.id, 'castSpell'));
    pump(
      resolveTopOfStack(ctx),
      script([
        keeping('Keep B'),
        { prompt: 'choose a permanent to keep', choose: 'Keep no more' },
        keeping('Rival Only'),
      ]),
    );
    expect(names(ctx, 'P1')).toEqual(['Keep B', 'Keep Relic']);
    expect(names(ctx, 'P2')).toEqual(['Rival Only']);
  });

  it('top-card-coiling-oracle — a land goes onto the battlefield; anything else into the hand', () => {
    for (const [top, zone] of [
      [forest(), 'battlefield'],
      [creature('Oracle Bear', 2, 2), 'hand'],
    ] as const) {
      const ctx = pod(`coiling-${zone}`);
      lands(ctx, 'G', 1);
      lands(ctx, 'U', 1);
      const oracleCard = conjure(ctx, 'P1', pinned('Coiling Oracle'), 'hand');
      // `conjure` puts a library card on top.
      conjure(ctx, 'P1', top, 'library');
      pumpStrict(priority(ctx, oracleCard.id, 'castSpell'));
      pumpStrict(resolveTopOfStack(ctx));
      pumpStrict(priorityCheckpoint(ctx));
      pumpStrict(resolveTopOfStack(ctx));
      const name = top.name;
      if (zone === 'battlefield')
        expect(ctx.state.battlefield.some((perm) => perm.name === name)).toBe(true);
      else expect(playerById(ctx, 'P1').hand.map((card) => card.name)).toEqual([name]);
    }
  });

  it('top-card-may — Risen Reef may leave a land for the hand, and Sarinth may leave a card on top', () => {
    const ctx = pod('risen-reef');
    spawn(ctx, 'P1', pinned('Risen Reef'));
    lands(ctx, 'G', 2);
    const elemental = conjure(
      ctx,
      'P1',
      creature('Reef Elemental', 1, 1, {
        typeLine: 'Creature — Elemental',
        subtypes: ['Elemental'],
      }),
      'hand',
    );
    conjure(ctx, 'P1', forest(), 'library');
    pumpStrict(priority(ctx, elemental.id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    pump(
      resolveTopOfStack(ctx),
      script([{ prompt: 'you may put a card from among the top 1', choose: 'Put none of them' }]),
    );
    // Not put onto the battlefield, so into the hand (no choice).
    expect(playerById(ctx, 'P1').hand.map((card) => card.name)).toEqual(['Forest']);

    const sarinth = pod('sarinth');
    spawn(sarinth, 'P1', pinned('Sarinth Steelseeker'));
    lands(sarinth, 'U', 1);
    const relic = conjure(
      sarinth,
      'P1',
      oracle({ name: 'Sarinth Relic', typeLine: 'Artifact', manaCost: '{1}' }),
      'hand',
    );
    const before = playerById(sarinth, 'P1').library[0]!.cardId;
    pumpStrict(priority(sarinth, relic.id, 'castSpell'));
    pumpStrict(resolveTopOfStack(sarinth));
    pumpStrict(priorityCheckpoint(sarinth));
    // The top card is an Island, a land: decline the hand, then decline the graveyard.
    pump(
      resolveTopOfStack(sarinth),
      script([
        { prompt: 'you may put a card from among the top 1', choose: 'Put none of them' },
        { prompt: 'you may put Island into your graveyard', choose: 'Leave it on top' },
      ]),
    );
    expect(playerById(sarinth, 'P1').library[0]!.cardId).toBe(before);
    expect(playerById(sarinth, 'P1').graveyard).toHaveLength(0);
  });

  it("power-to-each — Chandra's Ignition: the chosen creature deals its power to each other creature and each opponent", () => {
    const ctx = pod('ignition');
    lands(ctx, 'R', 5);
    const ignition = conjure(ctx, 'P1', pinned("Chandra's Ignition"), 'hand');
    const giant = spawn(ctx, 'P1', creature('Ignition Giant', 4, 6, { oracleText: 'Lifelink' }));
    const own = spawn(ctx, 'P1', creature('Ignition Pup', 1, 5));
    const rival = spawn(ctx, 'P2', creature('Ignition Rival', 2, 6));
    pumpStrict(priority(ctx, ignition.id, 'castSpell', new Map([[0, giant.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(giant.damageMarked).toBe(0);
    expect(own.damageMarked).toBe(4);
    expect(rival.damageMarked).toBe(4);
    expect(playerById(ctx, 'P2').life).toBe(36);
    // The Giant is the source: its lifelink gains for all 12 damage (CR 702.15b).
    expect(playerById(ctx, 'P1').life).toBe(52);
  });

  it('power-to-each-once — the power is read once for the creatures and the opponents', () => {
    // Divinity of Pride at 24 life: its lifelink damage to the other creature crosses 25 and
    // makes it 8/8, but the opponent still takes the 4 read at the start (CR 608.2h).
    const ctx = pod('ignition-once');
    lands(ctx, 'R', 5);
    playerById(ctx, 'P1').life = 24;
    const ignition = conjure(ctx, 'P1', pinned("Chandra's Ignition"), 'hand');
    const divinity = spawn(ctx, 'P1', pinned('Divinity of Pride'));
    spawn(ctx, 'P2', creature('Ignition Rival', 1, 5));
    pumpStrict(priority(ctx, ignition.id, 'castSpell', new Map([[0, divinity.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(effectivePT(ctx, divinity).power).toBe(8);
    expect(playerById(ctx, 'P2').life).toBe(36);
    expect(playerById(ctx, 'P1').life).toBe(24 + 4 + 4);
  });

  it('player-search — Field of Ruin: each player finds a basic land onto the battlefield', () => {
    const ctx = pod('field');
    lands(ctx, 'C', 2);
    const field = spawn(ctx, 'P1', pinned('Field of Ruin'));
    const nonbasic = spawn(
      ctx,
      'P2',
      oracle({ name: 'Rival Nonbasic', typeLine: 'Land', oracleText: '{T}: Add {C}.' }),
    );
    pump(priority(ctx, field.id, 'activateAbility', new Map([[0, nonbasic.id]])), undefined, {
      strict: true,
    });
    pump(
      resolveTopOfStack(ctx),
      script([
        {
          prompt: 'search your library',
          // Every Island in the library reads the same, so take the first one by name.
          answer: (decision) => ({
            index: decision.options.findIndex((option) => option.description === 'Find Island'),
            targets: new Map(),
          }),
        },
        {
          prompt: 'search your library',
          // Every Island in the library reads the same, so take the first one by name.
          answer: (decision) => ({
            index: decision.options.findIndex((option) => option.description === 'Find Island'),
            targets: new Map(),
          }),
        },
      ]),
    );
    expect(ctx.state.battlefield.filter((perm) => perm.name === 'Island')).toHaveLength(2);
    expect(ctx.state.battlefield.some((perm) => perm.id === nonbasic.id)).toBe(false);
  });

  it('cast-top-chosen-type — Realmwalker allows only creature spells of its chosen type from the top', () => {
    const ctx = pod('realmwalker');
    const walker = spawn(ctx, 'P1', pinned('Realmwalker'));
    walker.chosenOption = 'Elf';
    conjure(
      ctx,
      'P1',
      creature('Top Elf', 1, 1, { typeLine: 'Creature — Elf', subtypes: ['Elf'] }),
      'library',
    );
    expect(castFromLibraryTopCandidates(ctx, 'P1').map((card) => card.name)).toEqual(['Top Elf']);
    conjure(ctx, 'P1', creature('Top Bear', 2, 2), 'library');
    expect(castFromLibraryTopCandidates(ctx, 'P1')).toEqual([]);
  });
});
