/**
 * "~ has all activated abilities of …" (CR 613.1f), and "affinity for …" on a spell or given to
 * spells you cast (CR 702.41a).
 */
import type { OracleCard } from '@mtg/shared';
import type { ActivatedAbility, Effect, KeywordAbility } from '../ability';
import type { ActivatedAbilitySource, StaticEffect } from '../continuous-types';
import type { RuleStatic } from '../rule-statics';
import { allOf, ofType, type Selector } from '../selector';
import { parseMassSubject, parseSearchFilter } from './subject';
import { KEYWORD_SET } from './words';

/** The cards or permanents named after "all activated abilities of". */
function parseAbilitySource(text: string, card: OracleCard): ActivatedAbilitySource | null {
  const cards =
    /^(?:all )?(?:(.+?) )?cards (in all graveyards|exiled with (?:it|~|this \w+))$/.exec(text);
  if (cards !== null) {
    const filter = cards[1] === undefined ? allOf() : parseSearchFilter(`${cards[1]} card`, card);
    if (filter === null) return null;
    return {
      from: cards[2] === 'in all graveyards' ? 'allGraveyards' : 'exiledWithSource',
      filter,
    };
  }
  const renamed = /^(.+?) that don't have the same name as (?:this creature|~)$/.exec(text);
  const permanents = parseMassSubject(
    (renamed?.[1] ?? text)
      .replace(/^(?:each|all) other creature\b/, 'other creatures')
      .replace(/ on the battlefield$/, ''),
    card,
  );
  if (permanents === null) return null;
  return {
    from: 'battlefield',
    filter:
      renamed === null
        ? permanents
        : allOf(permanents, { kind: 'not', of: { kind: 'sameNameAsSource' } }),
  };
}

const HAS_ALL_RE =
  /^(?:as long as (?:this \w+|~) is on the battlefield, )?(?:~|this \w+|it) has all activated abilities of (.+)$/;
const TOP_CARD_RE =
  /^as long as the top card of your library is an? (.+? card), (?:~|this \w+|it) has all activated abilities of that card$/;

/** "This creature has all activated abilities of all creature cards in all graveyards." */
export function parseHasAllActivatedAbilities(
  lower: string,
  card: OracleCard,
): StaticEffect[] | null {
  // Cairn Wanderer.
  const shared = lower.match(
    /^as long as a creature card with ([a-z ]+) is in a graveyard, (?:~|this creature) has \1\. the same is true for (.+)$/,
  );
  if (shared !== null) {
    const words = [
      shared[1] as string,
      ...(shared[2] as string).replace(/\.$/, '').split(/, and |, | and /),
    ];
    const keywords = words.filter((word) => word !== 'landwalk' && word !== 'protection');
    if (keywords.some((word) => !KEYWORD_SET.has(word))) return null;
    return [
      {
        affects: { kind: 'self' },
        op: {
          layer: 6,
          addKeywordsOfGraveyards: {
            filter: ofType('Creature'),
            keywords: keywords as KeywordAbility[],
            ...(words.includes('landwalk') ? { landwalk: true as const } : {}),
            ...(words.includes('protection') ? { protection: true as const } : {}),
          },
        },
      },
    ];
  }
  let source: ActivatedAbilitySource | null = null;
  const top = TOP_CARD_RE.exec(lower);
  if (top !== null) {
    const filter = parseSearchFilter(top[1] as string, card);
    if (filter !== null) source = { from: 'yourLibraryTop', filter };
  } else {
    const all = HAS_ALL_RE.exec(lower);
    if (all !== null) source = parseAbilitySource(all[1] as string, card);
  }
  if (source === null) return null;
  return [{ affects: { kind: 'self' }, op: { layer: 6, addActivatedAbilitiesOf: source } }];
}

/**
 * Make the abilities that exile remember what they exiled, for a static that reads "cards exiled
 * with it" (CR 607.2a). False when the card reads them and nothing it does exiles anything.
 */
export function linkExiledAbilities(
  statics: readonly StaticEffect[],
  activated: ActivatedAbility[],
): boolean {
  const reads = statics.some(
    ({ op }) =>
      'addActivatedAbilitiesOf' in op && op.addActivatedAbilitiesOf.from === 'exiledWithSource',
  );
  if (!reads) return true;
  let linked = false;
  for (const [index, ability] of activated.entries()) {
    const effects = ability.ability.effects.map((effect): Effect => {
      if (effect.op !== 'exile' || effect.warp === true) return effect;
      linked = true;
      return { op: 'exileTargetWithSource', target: effect.target };
    });
    activated[index] = { ...ability, ability: { ...ability.ability, effects } };
  }
  return linked;
}

/** "Affinity for Slivers", and "Artifact creature spells you cast have affinity for artifacts". */
export function parseAffinity(lower: string, card: OracleCard): RuleStatic[] | null {
  const m = /^(?:(.+?) spells you cast have )?affinity for ([a-z' ]+)$/.exec(lower);
  if (m === null) return null;
  const counted = parseMassSubject(`${m[2] as string} you control`, card);
  if (counted === null) return null;
  const amount = { kind: 'countPermanents', selector: counted, scope: 'all' } as const;
  if (m[1] === undefined) return [{ kind: 'costReduction', amount, selfOnly: true }];
  const filter: Selector | null = parseSearchFilter(`${m[1]} card`, card);
  return filter === null ? null : [{ kind: 'costReduction', amount, filter }];
}
