/**
 * Subject and condition grammar batch:
 * - mass subjects with leading negated qualifiers ("nonartifact, nonblack creatures", Reiver
 *   Demon) and comma type lists ("artifacts, creatures, and enchantments", Nevinyrral's Disk);
 * - trigger subjects naming either of two tribes ("a Samurai or Warrior you control", Imperial
 *   Subduer) and spell filters naming either of two subtypes (Oyobi's "Spirit or Arcane spell");
 * - "if you cast it from your hand" (CR 601.2: the permanent's cast record and its zone) and
 *   "if you attacked this turn" (Raid) intervening-if conditions.
 * The cast path and the turn records are exercised in the Reiver Demon, Searslicer Goblin,
 * Nevinyrral's Disk and Imperial Subduer scenario files.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { oracle } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/mass-subjects-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const not = (of: unknown) => ({ kind: 'not', of });
const type = (value: string) => ({ kind: 'type', value });
const color = (value: string) => ({ kind: 'color', value });

describe('mass subjects, two-tribe subjects, and cast/attack conditions', () => {
  it('mass-subject-negated-qualifiers — leading non- qualifiers narrow a mass subject', () => {
    const cases: Array<[string, string, unknown[]]> = [
      ['Extinguish All Hope', 'destroyEach', [type('Creature'), not(type('Enchantment'))]],
      ['Mass Calcify', 'destroyEach', [type('Creature'), not(color('W'))]],
      ['Inundate', 'returnToHandEach', [type('Creature'), not(color('U'))]],
      ['Filter Out', 'returnToHandEach', [not(type('Land')), not(type('Creature'))]],
      ['Organic Extinction', 'destroyEach', [type('Creature'), not(type('Artifact'))]],
      ['Their Name Is Death', 'destroyEach', [type('Creature'), not(type('Artifact'))]],
    ];
    for (const [name, op, of] of cases) {
      const definition = interpretCard(pinned(name));
      expect(definition.modeled, name).toBe(true);
      expect(definition.spellAbility?.effects, name).toEqual([
        { op, selector: { kind: 'allOf', of } },
      ]);
    }
  });

  it('mass-subject-comma-type-list — "artifacts, creatures, and lands" is one either-type subject', () => {
    for (const name of ['Obliterate', 'Jokulhaups']) {
      const definition = interpretCard(pinned(name));
      expect(definition.modeled, name).toBe(true);
      expect(definition.spellAbility?.effects, name).toEqual([
        {
          op: 'destroyEach',
          selector: { kind: 'anyOf', of: [type('Artifact'), type('Creature'), type('Land')] },
          cantRegenerate: true,
        },
      ]);
    }
    const disk = interpretCard(pinned("Nevinyrral's Disk"));
    expect(disk.modeled).toBe(true);
    expect(disk.entersTapped).toBe(true);
    expect(disk.activatedAbilities[0]!.ability.effects).toEqual([
      {
        op: 'destroyEach',
        selector: {
          kind: 'anyOf',
          of: [type('Artifact'), type('Creature'), type('Enchantment')],
        },
      },
    ]);
  });

  it('two-tribe-subject — "a Samurai or Warrior you control" and "a Spirit or Arcane spell"', () => {
    const subduer = interpretCard(pinned('Imperial Subduer'));
    expect(subduer.modeled).toBe(true);
    expect(subduer.triggers[0]!.trigger).toEqual({
      when: 'attacks',
      alone: true,
      subject: {
        kind: 'permanent',
        selector: {
          kind: 'allOf',
          of: [
            {
              kind: 'anyOf',
              of: [
                { kind: 'subtype', value: 'Samurai' },
                { kind: 'subtype', value: 'Warrior' },
              ],
            },
            { kind: 'controller', who: 'you' },
          ],
        },
      },
    });
    const oyobi = interpretCard(pinned('Oyobi, Who Split the Heavens'));
    expect(oyobi.modeled).toBe(true);
    expect(oyobi.triggers[0]!.trigger).toMatchObject({
      when: 'castsSpell',
      filter: {
        kind: 'anyOf',
        of: [
          { kind: 'subtype', value: 'Spirit' },
          { kind: 'subtype', value: 'Arcane' },
        ],
      },
    });
    // A card type is not a tribe: "a creature or planeswalker you control" is not read this way.
    const mixed = interpretCard(
      oracle({
        name: 'Mixed Watcher',
        typeLine: 'Creature — Human',
        oracleText: 'Whenever a Samurai or Creature you control attacks alone, draw a card.',
      }),
    );
    expect(mixed.modeled).toBe(false);
  });

  it('cast-from-hand-and-raid-conditions — the conditions read the cast zone and the turn record', () => {
    for (const name of ['Reiver Demon', "Wakening Sun's Avatar", 'Angel of the Dire Hour']) {
      const definition = interpretCard(pinned(name));
      expect(definition.modeled, name).toBe(true);
      expect(definition.triggers?.[0]?.trigger?.condition, name).toEqual({
        kind: 'sourceWasCast',
        fromZone: 'hand',
      });
    }
    const demon = interpretCard(pinned('Reiver Demon'));
    expect(demon.triggers[0]!.effects).toEqual([
      {
        op: 'destroyEach',
        selector: {
          kind: 'allOf',
          of: [type('Creature'), not(type('Artifact')), not(color('B'))],
        },
        cantRegenerate: true,
      },
    ]);
    const goblin = interpretCard(pinned('Searslicer Goblin'));
    expect(goblin.modeled).toBe(true);
    expect(goblin.triggers[0]!.trigger).toMatchObject({
      when: 'endStep',
      player: 'you',
      condition: { kind: 'youAttackedThisTurn' },
    });
  });
});
