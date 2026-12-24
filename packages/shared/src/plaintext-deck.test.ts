import { describe, it, expect } from 'vitest';
import { parsePlaintextDeck } from './plaintext-deck';

describe('parsePlaintextDeck', () => {
  it('parses sections, quantities, and strips set/foil annotations', () => {
    const deck = parsePlaintextDeck(
      `Commander
1 Atraxa, Praetors' Voice

Deck
1 Sol Ring (C21) 250 *F*
1x Arcane Signet
3 Forest
# a comment
// another comment

Companion
1 Lutri, the Spellchaser

Sideboard
1 Ignored Card`,
    );

    expect(deck.sourceType).toBe('plaintext');
    expect(deck.commanderNames).toEqual(["Atraxa, Praetors' Voice"]);
    expect(deck.companionName).toBe('Lutri, the Spellchaser');
    expect(deck.cards).toContainEqual({ name: 'Sol Ring', quantity: 1 });
    expect(deck.cards).toContainEqual({ name: 'Arcane Signet', quantity: 1 });
    expect(deck.cards).toContainEqual({ name: 'Forest', quantity: 3 });
    // Sideboard entries are ignored (Commander has no sideboard beyond the companion).
    expect(deck.cards.find((c) => c.name === 'Ignored Card')).toBeUndefined();
  });

  it('supports an inline "Commander: Name" designation', () => {
    const deck = parsePlaintextDeck(`Commander: Krenko, Mob Boss\n1 Goblin Warrens`);
    expect(deck.commanderNames).toEqual(['Krenko, Mob Boss']);
    expect(deck.cards).toEqual([{ name: 'Goblin Warrens', quantity: 1 }]);
  });

  it('keeps both commanders of a partner pair, from a section or inline lines', () => {
    const section = parsePlaintextDeck(
      `Commanders\n1 Tymna the Weaver\n1 Thrasios, Triton Hero\n\nDeck\n1 Sol Ring`,
    );
    expect(section.commanderNames).toEqual(['Tymna the Weaver', 'Thrasios, Triton Hero']);
    const inline = parsePlaintextDeck(
      `Commander: Wilson, Refined Grizzly\nCommander: Raised by Giants\n1 Sol Ring`,
    );
    expect(inline.commanderNames).toEqual(['Wilson, Refined Grizzly', 'Raised by Giants']);
    expect(inline.cards).toEqual([{ name: 'Sol Ring', quantity: 1 }]);
  });

  it('merges duplicate lines of the same card', () => {
    const deck = parsePlaintextDeck(`Deck\n1 Forest\n1 Forest`);
    expect(deck.cards).toEqual([{ name: 'Forest', quantity: 2 }]);
  });

  const names = (text: string) => {
    const deck = parsePlaintextDeck(text);
    return {
      commander: deck.commanderNames,
      cards: deck.cards.map((entry) => `${entry.quantity} ${entry.name}`),
      side: deck.sideboard?.map((entry) => entry.name) ?? [],
    };
  };
  const atraxa = "Atraxa, Praetors' Voice";

  it.each([
    [
      'Arena',
      `About\nName Superfriends\n\nCommander\n1 ${atraxa} (CM2) 10\n\nDeck\n1 Sol Ring (C21) 263\n\nSideboard\n1 Duress (M20) 97`,
    ],
    [
      'Archidekt',
      `1x ${atraxa} (cm2) 10 [Commander{top}]\n1x Sol Ring (c21) 263 [Ramp] ^Have,#37d67a^\n1x Mana Crypt (2xm) 270 [Maybeboard{noDeck}{noPrice},Ramp]\n1x Duress (m20) 97 [Sideboard]`,
    ],
    ['TappedOut', `1x ${atraxa} *CMDR*\n1x Sol Ring (C21) *f-etch*`],
    [
      'a list grouped by type',
      `Commander (1)\n1x ${atraxa}\n\nCreatures (0)\n\nArtifacts (1)\n1x Sol Ring\n\nMaybeboard (1)\n1x Mana Crypt`,
    ],
    ['categories of your own', `Commander (1)\n1 ${atraxa}\nFast mana (1)\n1 Sol Ring`],
    ['ManaBox', `// COMMANDER\n1 ${atraxa} (CM2) 10\n\n1 Sol Ring (C21) 263 *F*`],
    [
      'MythicHub',
      `== COMMANDER ==\n1 ${atraxa} [CM2] #10 foil (draw)\n== MAINBOARD ==\n1 Sol Ring [C20] #252 (mana rock)`,
    ],
    [
      'Deckstats',
      `//Main\n1 [C21#263] Sol Ring\n1 [CM2#10] ${atraxa} # !Commander\n//Maybeboard\n1 Mana Crypt`,
    ],
  ])('reads the commander and deck of %s', (_site, text) => {
    expect(names(text)).toMatchObject({ commander: [atraxa], cards: ['1 Sol Ring'] });
  });

  it('keeps sideboard lines apart from the deck', () => {
    expect(names(`1 Sol Ring\n\nSIDEBOARD:\n1 ${atraxa}`)).toEqual({
      commander: [],
      cards: ['1 Sol Ring'],
      side: [atraxa],
    });
    expect(names(`1 Sol Ring\nSB: 1 ${atraxa}`).side).toEqual([atraxa]);
  });

  it('takes the deck name from an Arena export', () => {
    expect(parsePlaintextDeck('About\nName Superfriends\n\nDeck\n1 Sol Ring').name).toBe(
      'Superfriends',
    );
  });
});
