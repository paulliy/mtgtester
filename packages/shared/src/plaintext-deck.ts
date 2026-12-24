/**
 * Plaintext decklist parser (brief §8.1 fallback), used by the server's importer and by the
 * browser's import report. One card per line, with an optional quantity, plus whatever the deck
 * sites add to that when they export a list:
 *
 *   - headings (`Commander`, `Deck`, `// COMMANDER`, `== MAINBOARD ==`, `Creatures (30)`)
 *   - printing and foil notes (`1 Sol Ring (C21) 263 *F*`, `[C20] #18`, `<extended>`)
 *   - a commander marked on its own line: `*CMDR*` (TappedOut), `[Commander{top}]` (Archidekt)
 *   - Arena's `About` / `Name …` block, and `SB: 1 Name` sideboard lines
 *   - `Commander: Name`, and `#` or `//` comments
 *
 * Sideboard and maybeboard cards are not part of the deck. Parsing does not validate (§8.3) and
 * knows no card data: a list that marks no commander is returned that way, and `resolveDeck`
 * looks for one where the sites put it.
 */

import type { ParsedDeck, ParsedDeckEntry } from './decks';

type Section = 'deck' | 'commander' | 'companion' | 'sideboard' | 'about' | 'ignored';

const SECTION_HEADERS: ReadonlyMap<string, Section> = new Map([
  ['commander', 'commander'],
  ['commanders', 'commander'],
  ['companion', 'companion'],
  ['deck', 'deck'],
  ['mainboard', 'deck'],
  ['maindeck', 'deck'],
  ['main deck', 'deck'],
  ['main', 'deck'],
  ['sideboard', 'sideboard'],
  ['maybeboard', 'ignored'],
  ['considering', 'ignored'],
  ['tokens', 'ignored'],
  ['about', 'about'],
]);

/** Headings of a list grouped by card type. */
const TYPE_HEADING =
  /^(?:creatures?|artifacts?|enchantments?|instants?|sorcery|sorceries|planeswalkers?|battles?|lands?)$/;

/** Archidekt categories whose cards are not in the deck. */
const EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  'sideboard',
  'maybeboard',
  'considering',
]);

/** The section a heading line starts, or `null` for any other line. */
function headingOf(line: string): Section | null {
  const isComment = /^(?:#|\/\/)/.test(line);
  const text = line.replace(/^(?:#+|\/\/|=+)\s*/, '').replace(/\s*=+$/, '');
  const match = /^(\D.*?)\s*(\(\d{1,3}\))?\s*:?$/.exec(text);
  if (match === null) return null;
  const title = match[1]!.toLowerCase();
  const known = SECTION_HEADERS.get(title) ?? (TYPE_HEADING.test(title) ? 'deck' : null);
  if (known !== null) return known;
  // "Ramp (10)": a category of the person's own. A comment that ends that way is only a comment.
  return match[2] !== undefined && !isComment ? 'deck' : null;
}

/**
 * Drop everything a paste export appends to a name: a `(SET)` code, `[…]`, `<…>`, `*F*`, `^…^` or
 * `#…`, and what follows it. A set code can also come first (`[C21#263] Sol Ring`).
 */
function stripAnnotations(name: string): string {
  return name
    .replace(/^\[[^\]]*\]\s*/, '')
    .replace(/\s+(?:\([A-Za-z0-9]{2,6}\)|\[|<|\*[A-Za-z-]+\*|\^|#).*$/, '')
    .trim();
}

/** Parse a single card line into `(quantity, name)`, or `null` if it isn't a card line. */
function parseCardLine(line: string): ParsedDeckEntry | null {
  const match = /^(\d+)\s*[xX]?\s+(.+)$/.exec(line);
  // A bare name with no leading quantity is treated as a single copy.
  const quantity = match === null ? 1 : Number.parseInt(match[1]!, 10);
  const name = stripAnnotations(match === null ? line : match[2]!);
  return name ? { quantity, name } : null;
}

/** The section a card line names for itself, or `null` when it leaves that to its heading. */
function ownSection(line: string): Section | null {
  if (/\*CMDR\*|#\s*!Commander\b/i.test(line)) return 'commander';
  // Archidekt: `[Commander{top}]`, `[Maybeboard{noDeck}{noPrice},Ramp]`.
  const bracket = /\s\[([^\]]*)\]/.exec(line)?.[1];
  if (bracket === undefined) return null;
  const categories = bracket
    .toLowerCase()
    .split(',')
    .map((category) => category.replace(/\{[^}]*\}/g, '').trim());
  if (/\{noDeck\}/i.test(bracket) || categories.some((c) => EXCLUDED_CATEGORIES.has(c)))
    return 'ignored';
  if (categories.includes('commander')) return 'commander';
  return categories.includes('companion') ? 'companion' : null;
}

export function parsePlaintextDeck(
  text: string,
  meta: { sourceUrl?: string | null; name?: string | null; archetypeTag?: string | null } = {},
): ParsedDeck {
  const commanderNames: string[] = [];
  const cards = new Map<string, number>(); // name → merged quantity
  const sideboard = new Map<string, number>();
  let companionName: string | null = null;
  let deckName: string | null = null;
  let section: Section = 'deck';
  /** Whether the current section has a card yet. */
  let filled = false;

  const add = (to: Section, entry: ParsedDeckEntry): void => {
    if (to === 'commander') {
      for (let i = 0; i < entry.quantity; i++) commanderNames.push(entry.name);
    } else if (to === 'companion') {
      companionName = entry.name;
    } else if (to === 'deck' || to === 'sideboard') {
      const pile = to === 'deck' ? cards : sideboard;
      pile.set(entry.name, (pile.get(entry.name) ?? 0) + entry.quantity);
    }
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      // The blank line after the commander (or companion) ends that block: ManaBox puts no
      // heading above the rest of the deck.
      if (filled && (section === 'commander' || section === 'companion')) section = 'deck';
      continue;
    }

    const heading = headingOf(line);
    if (heading !== null) {
      section = heading;
      filled = false;
      continue;
    }
    if (line.startsWith('#') || line.startsWith('//')) continue;
    if (section === 'about') {
      deckName = /^name\s+(.+)$/i.exec(line)?.[1] ?? deckName;
      continue;
    }

    // Inline designation: "Commander: Atraxa, Praetors' Voice", "SB: 1 Forest"
    const inline = /^(commander|companion|sb)\s*:\s*(.+)$/i.exec(line);
    const entry = parseCardLine(inline?.[2] ?? line);
    if (entry === null) continue;
    if (inline !== null) {
      const kind = inline[1]!.toLowerCase();
      add(kind === 'sb' ? 'sideboard' : (kind as Section), entry);
      continue;
    }
    add(ownSection(line) ?? section, entry);
    filled = true;
  }

  const entries = (pile: ReadonlyMap<string, number>): ParsedDeckEntry[] =>
    [...pile].map(([name, quantity]) => ({ name, quantity }));
  return {
    sourceType: 'plaintext',
    sourceUrl: meta.sourceUrl ?? null,
    name: meta.name ?? deckName,
    commanderNames,
    companionName,
    cards: entries(cards),
    ...(sideboard.size > 0 ? { sideboard: entries(sideboard) } : {}),
    archetypeTag: meta.archetypeTag ?? null,
  };
}
