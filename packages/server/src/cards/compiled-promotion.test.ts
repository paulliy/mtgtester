/**
 * The promotion path for compiled cards (`scripts/card-compiler/promote.ts`): which queue entries
 * may enter the engine, and the check that a promotion added cards and changed nothing else.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '@mtg/engine';
import { pinnedPool, type PinnedRow } from '../../../../scripts/card-compiler/lib';
import {
  additiveViolations,
  calibrationRefusal,
  renderCompiledModule,
  selectForPromotion,
  strandedReading,
  type PromotionContext,
  type VerifiedTexts,
} from '../../../../scripts/card-compiler/promote';
import type { QueueEntry } from '../../../../scripts/card-compiler/run';

const root = resolve(import.meta.dirname, '../../../..');
const PATCH = 'docs/reviews/card-compiler-trial-02/patches/perception-bobblehead.json';
const patchBytes = readFileSync(resolve(root, PATCH));
const pinned = new Map(pinnedPool().map((row) => [row.card.name, row]));
const bobblehead = pinned.get('Perception Bobblehead')!;

/** Perception Bobblehead's real queue entry, accepted. It passed trial 02's checks. */
const accepted = (over: Partial<QueueEntry> = {}): QueueEntry => ({
  name: 'Perception Bobblehead',
  oracleId: bobblehead.card.oracleId,
  source: 'compiler@haiku-worker',
  status: 'compiled-checked',
  handledLines: [
    '{3}, {T}: Look at the top X cards of your library, where X is the number of Bobbleheads you control. You may cast a spell with mana value 3 or less from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.',
  ],
  patch: PATCH,
  patchSha256: '0baec15e543f456154998716358da722a9164dd61f14efd381728b951c10b485',
  trial: 'docs/reviews/card-compiler-trial-02',
  smokeExercised: true,
  review: { verdict: 'accepted', by: 'test' },
  ...over,
});

const context = (over: Partial<PromotionContext> = {}): PromotionContext => ({
  promoted: new Set(),
  hasAuthoredOverride: () => false,
  pinned: (name) => pinned.get(name),
  readPatch: () => patchBytes,
  retired: new Set(),
  calibration: () => null,
  ...over,
});

const reasons = (entries: QueueEntry[], over: Partial<PromotionContext> = {}): string[] => {
  const { cards, refused } = selectForPromotion(entries, context(over));
  expect(cards).toEqual([]);
  return refused.map((refusal) => refusal.reason);
};

describe('promoting compiled cards', () => {
  it('promotes an accepted, checked, exercised patch with its provenance', () => {
    const { cards, refused } = selectForPromotion([accepted()], context());
    expect(refused).toEqual([]);
    expect(cards).toHaveLength(1);
    const card = cards[0]!;
    expect(card).toMatchObject({
      name: 'Perception Bobblehead',
      oracleId: bobblehead.card.oracleId,
      handledLines: [
        '{3}, {T}: Look at the top X cards of your library, where X is the number of Bobbleheads you control. You may cast a spell with mana value 3 or less from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.',
      ],
      source: 'compiler@haiku-worker',
      trial: 'docs/reviews/card-compiler-trial-02',
      patchSha256: '0baec15e543f456154998716358da722a9164dd61f14efd381728b951c10b485',
      acceptedBy: 'test',
    });
    expect(card.def.activatedAbilities).toHaveLength(1);
    expect(card.behaviorSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('leaves a card alone until it is accepted', () => {
    for (const review of [null, { verdict: 'rejected', by: 'test' } as const]) {
      const { cards, refused } = selectForPromotion([accepted({ review })], context());
      expect(cards).toEqual([]);
      expect(refused).toEqual([]);
    }
  });

  it('skips a card that is already promoted, and keeps to the trial asked for', () => {
    const already = selectForPromotion(
      [accepted()],
      context({ promoted: new Set([bobblehead.card.oracleId]) }),
    );
    expect(already).toEqual({ cards: [], refused: [] });
    const otherTrial = selectForPromotion([accepted()], context(), { trial: 'some/other-trial' });
    expect(otherTrial).toEqual({ cards: [], refused: [] });
  });

  it('refuses a patch whose checks failed, even when it is accepted', () => {
    expect(reasons([accepted({ status: 'smoke-failed' })])).toEqual([
      'its checks ended as smoke-failed',
    ]);
    expect(reasons([accepted({ status: 'invalid' })])).toEqual(['its checks ended as invalid']);
  });

  it('takes a flagged patch the reviewer accepted', () => {
    const { cards } = selectForPromotion([accepted({ status: 'meaning-differs' })], context());
    expect(cards).toHaveLength(1);
  });

  it('refuses a patch whose own ability no smoke game resolved', () => {
    const expected = ['no smoke game resolved its ability or spell'];
    expect(reasons([accepted({ smokeExercised: false })])).toEqual(expected);
    const { smokeExercised: _dropped, ...unknown } = accepted();
    expect(reasons([unknown])).toEqual(expected);
  });

  it('refuses a patch file that changed after review, or is gone', () => {
    expect(
      reasons([accepted()], { readPatch: () => Buffer.from(`${patchBytes.toString()} `) }),
    ).toEqual(['the patch file changed after it was reviewed']);
    expect(reasons([accepted()], { readPatch: () => null })).toEqual([
      `the patch file ${PATCH} is missing`,
    ]);
  });

  it('refuses a card with an authored override, and a card two accepted patches claim', () => {
    expect(reasons([accepted()], { hasAuthoredOverride: () => true })).toEqual([
      'the card already has an authored override',
    ]);
    const both = reasons([accepted(), accepted({ source: 'xmage@31ede542' })]);
    expect(both).toEqual([
      'more than one accepted patch claims this card; reject all but one',
      'more than one accepted patch claims this card; reject all but one',
    ]);
  });

  it('refuses the exact bytes of a retired patch, whatever the queue says', () => {
    expect(reasons([accepted()], { retired: new Set([accepted().patchSha256!]) })).toEqual([
      'this exact patch was retired; a new patch has to be reviewed',
    ]);
  });

  it('refuses a patch whose trial did not finish, or failed, its calibration', () => {
    const score = { cases: 10, pending: [], missed: [], falseAlarms: ['b'] };
    expect(calibrationRefusal(score)).toBeNull();
    expect(calibrationRefusal({ ...score, pending: ['x', 'y'] })).toBe(
      'its trial has 2 calibration case(s) without a verdict',
    );
    expect(calibrationRefusal({ ...score, missed: ['z'] })).toBe(
      "its trial's meaning check missed calibration case(s): z",
    );
    expect(calibrationRefusal({ ...score, cases: 0 })).toBe('its trial ran no calibration cases');
    expect(
      reasons([accepted()], { calibration: (trial) => (trial === accepted().trial ? 'no' : null) }),
    ).toEqual(['no']);
  });

  it('refuses a card the interpreter models without the patch', () => {
    const solRing = pinned.get('Sol Ring')!;
    expect(interpretCard(solRing.card).modeled).toBe(true);
    expect(reasons([accepted({ name: 'Sol Ring', oracleId: solRing.card.oracleId })])).toEqual([
      'the interpreter now models the card without the patch',
    ]);
  });

  it('refuses a patch written for lines the card no longer leaves unparsed', () => {
    // The patch is Perception Bobblehead's; any other unmodeled card's unparsed line is a different one.
    const other = [...pinned.values()].find(
      (row) => row.card.name !== 'Perception Bobblehead' && !interpretCard(row.card).modeled,
    )!;
    const moved = Buffer.from(
      JSON.stringify({ ...JSON.parse(patchBytes.toString()), oracleId: other.card.oracleId }),
    );
    expect(
      reasons(
        [
          accepted({
            name: other.card.name,
            oracleId: other.card.oracleId,
            patchSha256: createHash('sha256').update(moved).digest('hex'),
          }),
        ],
        { readPatch: () => moved },
      ),
    ).toEqual(['the lines the patch was written for are no longer the unparsed lines of the card']);
  });
});

describe('a stranded compiled card', () => {
  const card = selectForPromotion([accepted()], context()).cards[0]!;
  const alone = interpretCard(bobblehead.card);

  it('is unmodeled while the interpreter still cannot read the line', () => {
    expect(alone.modeled).toBe(false);
    expect(strandedReading(bobblehead, card, () => alone)).toBe('unmodeled');
  });

  it('agrees when the interpreter reads the same behavior, in any ability order', () => {
    // The interpreter's own reading, had it parsed the line: the patch's ability first.
    const reading = (ability: unknown) => (_row: PinnedRow) => ({
      ...alone,
      modeled: true,
      unmodeledReasons: [],
      activatedAbilities: [ability, ...alone.activatedAbilities] as typeof alone.activatedAbilities,
    });
    const ability = card.def.activatedAbilities![0]!;
    expect(strandedReading(bobblehead, card, reading(ability))).toBe('agrees');
    // The same ability only at sorcery speed is a different card.
    const narrowed = { ...ability, timing: 'sorcery' as const };
    expect(strandedReading(bobblehead, card, reading(narrowed))).toBe('differs');
  });
});

describe('the generated module', () => {
  it('renders an empty registry, and batches and their cards in a fixed order', () => {
    const empty = renderCompiledModule([]);
    expect(empty).toContain('COMPILED_BATCHES: readonly CompiledBatch[] = [];');
    expect(empty).toContain("import type { CompiledBatch } from './types';");
    const card = selectForPromotion([accepted()], context()).cards[0]!;
    const module = renderCompiledModule([
      { id: 'chunk-02', cards: [{ ...card, name: 'Zebra' }, card] },
      { id: 'chunk-01', cards: [card] },
      { id: 'chunk-00', cards: [] },
    ]);
    expect(module.indexOf('BATCH_CHUNK_01:')).toBeLessThan(module.indexOf('BATCH_CHUNK_02:'));
    expect(module).toContain("{ id: 'chunk-01', cards: BATCH_CHUNK_01 },");
    // A batch left empty by `retire` is dropped, so retiring a whole batch restores the file.
    expect(module).not.toContain('CHUNK_00');
    const second = module.slice(module.indexOf('BATCH_CHUNK_02:'));
    expect(second.indexOf('Perception Bobblehead')).toBeLessThan(second.indexOf('Zebra'));
    expect(() => renderCompiledModule([{ id: 'Chunk 01', cards: [card] }])).toThrow(/batch id/);
  });
});

describe('a promotion may only add cards', () => {
  const entry = (oracleId: string, name: string, body = 'a') => ({ oracleId, name, body });
  const ratchet = (modeled: string[], fingerprints: Record<string, string>) =>
    JSON.stringify({ fixtureSha256: 'f', modeled, fingerprints });
  const base: VerifiedTexts = {
    overrideDefs: JSON.stringify([entry('o-old', 'Old Override')]),
    interpretDefs: JSON.stringify([entry('i-one', 'One')]),
    interpretDefsPinned: JSON.stringify([entry('i-one', 'One'), entry('o-new', 'New Card')]),
    corpusOutcomes: 'line\tparsed\n',
    modeled: ratchet(['One'], { One: 'aaaa' }),
  };
  const compiled = [{ oracleId: 'o-new', name: 'New Card' }];
  /** The base plus exactly the promotion of New Card. */
  const head: VerifiedTexts = {
    ...base,
    // A promoted card registers under its real id and its name-derived fixture id.
    overrideDefs: JSON.stringify([
      entry('o-old', 'Old Override'),
      entry('o-new', 'New Card'),
      entry('oracle-new-card', 'New Card'),
    ]),
    interpretDefsPinned: JSON.stringify([entry('i-one', 'One'), entry('o-new', 'New Card', 'b')]),
    modeled: ratchet(['One', 'New Card'], { One: 'aaaa', 'New Card': 'bbbb' }),
  };
  const sources = ['packages/engine/src/cards/overrides/compiled/index.ts'];
  const check = (over: Partial<VerifiedTexts>, changedEngineSources = sources) =>
    additiveViolations({ base, head: { ...head, ...over }, changedEngineSources, compiled })
      .violations;

  it('passes a change that adds the promoted card to each net', () => {
    const result = additiveViolations({ base, head, changedEngineSources: sources, compiled });
    expect(result).toEqual({ promoted: ['New Card'], violations: [] });
  });

  it('fails when engine source outside the generated modules changed', () => {
    expect(check({}, [...sources, 'packages/engine/src/cards/interpret.ts'])).toEqual([
      'engine source changed outside the generated compiled module: packages/engine/src/cards/interpret.ts',
    ]);
    expect(check({}, ['packages/engine/src/cards/overrides/compiled/register.ts'])).toHaveLength(1);
  });

  it('fails when an existing override changed, vanished, or an unpromoted one appeared', () => {
    expect(
      check({
        overrideDefs: JSON.stringify([entry('o-old', 'Old Override', 'b'), entry('o-new', 'N')]),
      }),
    ).toEqual(['override snapshot entry changed: o-old']);
    expect(check({ overrideDefs: JSON.stringify([entry('o-new', 'New Card')]) })).toEqual([
      'override snapshot lost o-old',
    ]);
    expect(
      check({
        overrideDefs: JSON.stringify([
          entry('o-old', 'Old Override'),
          entry('o-new', 'New Card'),
          entry('o-hand', 'Hand Written'),
        ]),
      }),
    ).toEqual(['override snapshot gained o-hand, which is not a promoted compiled card']);
  });

  it('fails on a stale override snapshot or ratchet', () => {
    expect(check({ overrideDefs: base.overrideDefs })).toEqual([
      'override snapshot is stale: New Card is promoted but not in it',
    ]);
    expect(check({ modeled: base.modeled })).toEqual([
      'the modeled ratchet is stale or New Card does not model: it is promoted but not recorded',
    ]);
  });

  it('fails when another card’s definition changed in any net', () => {
    expect(
      check({
        interpretDefsPinned: JSON.stringify([
          entry('i-one', 'One', 'b'),
          entry('o-new', 'New Card', 'b'),
        ]),
      }),
    ).toEqual([
      'packages/engine/tests/fixtures/interpret-defs-pinned.json changed for i-one, which was not promoted',
    ]);
    expect(check({ corpusOutcomes: 'line\tunparsed\n' })).toEqual([
      'packages/engine/tests/fixtures/one-line-outcomes.tsv changed',
    ]);
    expect(
      check({ modeled: ratchet(['One', 'New Card'], { One: 'cccc', 'New Card': 'bbbb' }) }),
    ).toEqual(['One still models, with a different definition']);
  });

  it('fails when a card regressed, or one outside the promotion newly models', () => {
    expect(check({ modeled: ratchet(['New Card'], { 'New Card': 'bbbb' }) })).toEqual([
      'One no longer models',
    ]);
    expect(
      check({
        modeled: ratchet(['One', 'New Card', 'Stray'], {
          One: 'aaaa',
          'New Card': 'bbbb',
          Stray: 'dddd',
        }),
      }),
    ).toEqual(['Stray newly models, and is not a promoted compiled card']);
  });

  it('fails without fingerprints to compare', () => {
    expect(
      check({ modeled: JSON.stringify({ fixtureSha256: 'f', modeled: ['One', 'New Card'] }) }),
    ).toEqual(['the modeled ratchet has no definition fingerprints to compare']);
  });
});

describe('tokens in a compiled card', () => {
  it('accepts the catalog token and refuses one of the same name that differs', async () => {
    const { tokenDrift } = await import('../../../../scripts/card-compiler/promote');
    const { TREASURE } = await import('../../../engine/src/cards/tokens');
    const effect = (spec: unknown): unknown => ({
      triggers: [{ effects: [{ op: 'createToken', spec }] }],
    });
    expect(tokenDrift(effect(TREASURE))).toEqual([]);
    // The drift the catalog exists to stop: a Treasure that is not sacrificed for its mana.
    const free = { ...TREASURE, manaAbilities: [{ units: [['W', 'U', 'B', 'R', 'G']] }] };
    expect(tokenDrift(effect(free))).toEqual(['Treasure']);
    // A token the catalog does not name is not checked here.
    expect(tokenDrift(effect({ ...TREASURE, name: 'Shard' }))).toEqual([]);
    // Nor is a creature token: the name of a Soldier does not fix its color or abilities.
    expect(
      tokenDrift(
        effect({
          name: 'Soldier',
          typeLine: 'Token Creature — Soldier',
          types: ['Creature'],
          subtypes: ['Soldier'],
          colors: ['R', 'W'],
          power: 1,
          toughness: 1,
          keywords: ['haste'],
        }),
      ),
    ).toEqual([]);
  });

  it('holds for every promoted card', async () => {
    const { tokenDrift } = await import('../../../../scripts/card-compiler/promote');
    const { COMPILED_BATCHES } = await import('../../../engine/src/cards/overrides/compiled/index');
    for (const batch of COMPILED_BATCHES)
      for (const card of batch.cards)
        expect([card.name, tokenDrift(card.def)]).toEqual([card.name, []]);
  });
});
