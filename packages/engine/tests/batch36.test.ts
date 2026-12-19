/**
 * Batch 36 readings:
 * - "Create a token that's a copy of <target permanent | it | equipped creature>, except …"
 *   (Molten Duplication, Helm of the Host, Impostor Syndrome, Irenicus's Vile Duplication): the
 *   exceptions — not legendary, an added card type, added keywords, a set power and toughness —
 *   are part of the token's copiable values (CR 707.9b). A creature type, a color or a quoted
 *   ability stays unparsed.
 * - After a created token, "It gains haste" with no duration lasts (Saheeli, the Sun's
 *   Brilliance), and "Sacrifice it at the beginning of the next end step" is one delayed trigger
 *   for the tokens this resolution created (CR 603.7); "it" there is the token, not the target
 *   that was copied.
 * - "Double the number of +1/+1 counters on this creature / on each creature you control"
 *   (Mossborn Hydra, Kalonian Hydra): that many more counters of that kind are put on it.
 * - "Return all land cards from your graveyard to the battlefield tapped" (Splendid
 *   Reclamation), "all artifact and enchantment cards" (Brilliant Restoration).
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch36-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...pinned('Mossborn Hydra'),
    name: 'Probe',
    oracleId: 'probe',
    manaCost: '{2}',
    oracleText,
    typeLine,
    types,
    subtypes: [],
  } as OracleCard);

describe('batch 36', () => {
  it('batch36-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch36-refusals', () => {
    // A creature type added to a copy is not an exception the token copy carries.
    expect(
      probe(
        "Whenever another nontoken creature you control dies, create a token that's a copy of that creature, except it's a Nightmare in addition to its other types.",
      ).modeled,
    ).toBe(false);
    // "Except it's legendary" adds a supertype, which the token copy can't.
    expect(
      probe(
        "{3}, {T}: Create a token that's a copy of target artifact you control, except it's legendary.",
      ).modeled,
    ).toBe(false);
    // A card in a graveyard is not a permanent to copy.
    expect(
      probe(
        "{T}: Create a token that's a copy of target creature card in your graveyard, except it's an artifact in addition to its other types.",
      ).modeled,
    ).toBe(false);
    // "On it" from another creature's trigger is not this creature.
    expect(
      probe(
        'Whenever another creature you control attacks, double the number of +1/+1 counters on it.',
      ).modeled,
    ).toBe(false);
    // "Tapped" only goes with the battlefield.
    expect(
      probe('Return all land cards from your graveyard to your hand tapped.', 'Sorcery', [
        'Sorcery',
      ]).modeled,
    ).toBe(false);
  });

  it('batch36-ir', () => {
    expect(interpretCard(pinned('Molten Duplication')).spellAbility!.effects).toEqual([
      { op: 'createTokenCopyOf', ref: 0, count: { kind: 'const', n: 1 }, addTypes: ['Artifact'] },
      { op: 'grantCreatedTokensKeywordUntilEot', keyword: 'haste' },
      { op: 'exileCreatedTokensAtNextEndStep', how: 'sacrifice' },
    ]);
    expect(
      interpretCard(pinned("Saheeli, the Sun's Brilliance")).activatedAbilities[0]!.ability.effects,
    ).toEqual([
      { op: 'createTokenCopyOf', ref: 0, count: { kind: 'const', n: 1 }, addTypes: ['Artifact'] },
      { op: 'grantCreatedTokensKeywordUntilEot', keyword: 'haste', permanent: true },
      { op: 'exileCreatedTokensAtNextEndStep', how: 'sacrifice' },
    ]);
    expect(interpretCard(pinned('Helm of the Host')).triggers[0]!.effects).toEqual([
      {
        op: 'createTokenCopyOf',
        ref: 'attachedToSource',
        count: { kind: 'const', n: 1 },
        exceptNonLegendary: true,
      },
      { op: 'grantCreatedTokensKeywordUntilEot', keyword: 'haste', permanent: true },
    ]);
    expect(interpretCard(pinned("Irenicus's Vile Duplication")).spellAbility!.effects).toEqual([
      {
        op: 'createTokenCopyOf',
        ref: 0,
        count: { kind: 'const', n: 1 },
        exceptNonLegendary: true,
        addKeywords: ['flying'],
      },
    ]);
    expect(interpretCard(pinned('Mossborn Hydra')).triggers[0]!.effects).toEqual([
      { op: 'doubleCountersTarget', target: 'source', counter: '+1/+1' },
    ]);
    expect(interpretCard(pinned('Splendid Reclamation')).spellAbility!.effects).toEqual([
      {
        op: 'graveyardToBattlefieldEach',
        filter: { kind: 'type', value: 'Land' },
        tapped: true,
      },
    ]);
  });
});
