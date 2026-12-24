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
 * `value` with `sentenceCase` on the description of every ability and mode inside it (whatever
 * has effects). Other descriptions are phrases used inside a sentence. Parts that don't change
 * are shared, not copied.
 */
export function withSentenceCase<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => withSentenceCase(item));
    return items.some((item, i) => item !== value[i]) ? (items as T) : value;
  }
  const source = value as Record<string, unknown>;
  let copy: Record<string, unknown> | null = null;
  for (const [key, entry] of Object.entries(source)) {
    const next =
      key === 'description' && typeof entry === 'string'
        ? Array.isArray(source['effects'])
          ? sentenceCase(entry)
          : entry
        : withSentenceCase(entry);
    if (next !== entry) (copy ??= { ...source })[key] = next;
  }
  return (copy ?? value) as T;
}
