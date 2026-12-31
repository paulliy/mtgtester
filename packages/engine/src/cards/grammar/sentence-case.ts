/**
 * Printed casing for ability text the grammar only had in lower case. A quoted ability that names
 * its own card is read from the normalized text, where "{T}: Tap target creature. Return this
 * Equipment …" is "{t}: tap target creature. return ~ …". Players read that text on buttons and
 * in the game log.
 */
export function sentenceCase(text: string): string {
  const first = /[A-Za-z]/.exec(text.replace(/\{[^}]*\}/g, ''))?.[0];
  if (first === undefined || first !== first.toLowerCase()) return text;
  return text
    .replace(/\{[^}]*\}/g, (symbol) => symbol.toUpperCase())
    .replace(/(^|[.:—,] )([a-z])/g, (match, before: string, letter: string, at: number) =>
      // A comma starts a new part only between costs: "{1}, {T}, sacrifice ~: …".
      before === ', ' && !isCost(text, at) ? match : before + letter.toUpperCase(),
    );
}

/** Whether `at` is inside the cost of an activated ability, the part before its colon. */
function isCost(text: string, at: number): boolean {
  const colon = text.indexOf(': ');
  return colon > at && /^(?:\{|sacrifice|discard|pay|remove|exile|tap|untap)/.test(text);
}

/**
 * `text` with the capitals `oracleText` prints: "create x 1/1 red elemental creature tokens" becomes
 * "create X 1/1 red Elemental creature tokens". The first letter is kept, since many descriptions
 * are phrases used inside a sentence. Text the card doesn't print word for word still gets its X
 * and the start of each later sentence.
 */
export function printedCase(text: string, oracleText: string, oracleLower: string): string {
  if (oracleText.includes(text)) return text;
  const at = oracleLower.indexOf(text.toLowerCase());
  if (at >= 0) return text.slice(0, 1) + oracleText.slice(at + 1, at + text.length);
  return text
    .replace(/\bx\b/g, 'X')
    .replace(
      /([\w)}"]\. )([a-z])/g,
      (_, end: string, letter: string) => end + letter.toUpperCase(),
    );
}

/**
 * `def` with `printedCase` on every description, and `sentenceCase` on the description of every
 * ability and mode (whatever has effects). Parts that don't change are shared, not copied.
 */
export function withPrintedCase<T>(def: T, oracleText: string): T {
  const lower = oracleText.toLowerCase();
  const visit = <V>(value: V): V => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      const items = value.map((item: unknown) => visit(item));
      return items.some((item, i) => item !== value[i]) ? (items as V) : value;
    }
    const source = value as Record<string, unknown>;
    let copy: Record<string, unknown> | null = null;
    for (const [key, entry] of Object.entries(source)) {
      let next = entry;
      if (key === 'description' && typeof entry === 'string') {
        const printed = printedCase(entry, oracleText, lower);
        next = Array.isArray(source['effects']) ? sentenceCase(printed) : printed;
      } else next = visit(entry);
      if (next !== entry) (copy ??= { ...source })[key] = next;
    }
    return (copy ?? value) as V;
  };
  return visit(def);
}
