/**
 * Batch 34 readings:
 * - "+X/+X" and "-X/-X" target pumps (Slice from the Shadows) and self pumps ("it gets +X/+X …,
 *   where X is …", Tuya Bearclaw): X from the announced X or a surrounding "where X is", read as
 *   the ability resolves (CR 608.2h). An X nothing defines stays unparsed.
 * - The exile-top-card impulse block in its other orders ("You may play that card this turn",
 *   "Until end of turn, you may play that card", "You may play it until the end of your next
 *   turn", and "the top card" singular), Alania's Pathmaker.
 * - Keyword grants to a creature-type target ("another target Dinosaur you control gains flying",
 *   Majestic Heliopterus).
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch34-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...fixture.cards[2]!.card,
    name: 'Probe',
    oracleId: 'probe',
    manaCost: '{2}',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

describe('batch 34', () => {
  it('batch34-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch34-refusals', () => {
    // A spell with no {X} in its cost and no "where X is" has no X to read.
    expect(
      probe('Target creature gets -X/-X until end of turn.', 'Sorcery', ['Sorcery']).modeled,
    ).toBe(false);
    expect(probe('Whenever this creature attacks, it gets +X/+X until end of turn.').modeled).toBe(
      false,
    );
    // A target that names no creature type and no creature stays unparsed for a keyword grant.
    expect(
      probe('{T}: Another target artifact you control gains flying until end of turn.').modeled,
    ).toBe(false);
  });

  it('batch34-x-pump-ir', () => {
    const slice = interpretCard(fixture.cards[0]!.card);
    expect(slice.spellAbility?.effects).toEqual([
      {
        op: 'pumpUntilEot',
        target: 0,
        power: { kind: 'negate', of: { kind: 'xValue' } },
        toughness: { kind: 'negate', of: { kind: 'xValue' } },
      },
    ]);
  });
});
