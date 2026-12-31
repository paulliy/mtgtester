/**
 * Cost phrases for the card grammar (ADR 0038): the left of an activated ability's colon, the
 * additional cost of casting a spell (CR 601.2b), and the non-mana alternative costs printed on
 * cards like Force of Will. Each parser returns `AbilityCost`s or null, and null leaves the card
 * unmodeled.
 */

import type { Color, OracleCard } from '@mtg/shared';
import { parseManaCost } from '../../mana/cost';
import type { ParsedManaCost } from '../../mana/cost';
import type { AbilityCost } from '../ability';
import {
  CARD_TYPE_SINGULARS,
  COLOR_WORDS,
  parseAmount,
  resolveSubtype,
  SELF_OBJECT_RE,
} from './words';
import { parseSubject } from './subject';
import { parseConditionClause } from './condition';
import type { Condition } from '../condition';
import type { Selector } from '../selector';
import {
  CHOSEN_SUBTYPE,
  IS_TOKEN,
  SELF,
  YOURS,
  allOf,
  anyOf,
  ofColor,
  not,
  ofSubtype,
  ofSupertype,
  ofType,
  readsAnnouncedX,
  withKeyword,
} from '../selector';
import { noteSlotFailure } from './diagnostics';

/**
 * Split "`<costs>`: `<effect>`" at the FIRST colon. Returns null for a line that is not an
 * activated ability at all.
 */
export function splitActivation(lower: string): { costText: string; effectText: string } | null {
  const i = lower.indexOf(': ');
  if (i <= 0) return null;
  return { costText: lower.slice(0, i), effectText: lower.slice(i + 2) };
}

/** One permanent noun: a card type ("land"), else a subtype ("Forest", "Elf"). */
function permanentNoun(noun: string, card: OracleCard): Selector | null {
  const type = CARD_TYPE_SINGULARS[noun];
  if (type !== undefined) return type === 'Instant' || type === 'Sorcery' ? null : ofType(type);
  const subtype = resolveSubtype(noun, card);
  return subtype === null ? null : ofSubtype(subtype);
}

/**
 * The sacrificed object of a cost where one plain noun does not name it: two alternatives, a
 * nontoken artifact, an enchantment, or "of the chosen type". Null for every other phrase,
 * including the ones the caller reads itself.
 */
function sacrificeNoun(phrase: string, card: OracleCard): Selector | null {
  if (phrase === 'enchantment') return ofType('Enchantment');
  if (phrase === 'nonland permanent') return not(ofType('Land'));
  if (phrase === 'nontoken artifact') return allOf(ofType('Artifact'), not(IS_TOKEN));
  if (phrase === 'creature of the chosen type') return allOf(ofType('Creature'), CHOSEN_SUBTYPE);
  // The older reading of this one is pinned by existing definitions.
  if (phrase === 'artifact or creature') return null;
  const either = phrase.match(/^([a-z]+) or ([a-z]+)$/);
  if (either === null) return null;
  const first = permanentNoun(either[1] as string, card);
  const second = permanentNoun(either[2] as string, card);
  return first === null || second === null ? null : anyOf(first, second);
}

/**
 * A sacrifice that announces X: "X Treasures" (Grim Hireling), "an artifact with mana value X"
 * (Scrap Welder) and "a creature you control with mana value X other than ~" (Sidisi).
 */
function sacrificeAnnouncingX(phrase: string, card: OracleCard): AbilityCost | null {
  const counted = phrase.match(/^x ([a-z]+)$/);
  if (counted !== null) {
    const word = (counted[1] as string).replace(/s$/, '');
    const noun = word === 'permanent' ? YOURS : permanentNoun(word, card);
    return noun === null
      ? null
      : {
          kind: 'sacrificeOther',
          selector: noun === YOURS ? YOURS : allOf(YOURS, noun),
          countIsX: true,
          allowSelf: true,
        };
  }
  const valued = phrase.match(
    /^an? ([a-z]+)(?: you control)? with mana value x( other than (?:~|this [a-z]+))?$/,
  );
  if (valued === null) return null;
  const noun = permanentNoun(valued[1] as string, card);
  return noun === null
    ? null
    : {
        kind: 'sacrificeOther',
        selector: allOf(YOURS, noun, { kind: 'manaValueIsX' }),
        ...(valued[2] === undefined ? { allowSelf: true } : {}),
      };
}

/** Whether only an activated ability of a permanent can pay a cost, because it announces X. */
const announcesXItself = (cost: AbilityCost): boolean =>
  cost.kind === 'tapXOthers' ||
  (cost.kind === 'sacrificeOther' && (cost.countIsX === true || readsAnnouncedX(cost))) ||
  (cost.kind === 'removeCountersFromAmong' && cost.countIsX === true);

/** Costs only a permanent's activated ability can pay; no spell, flashback or mana path pays them. */
const PERMANENT_ONLY_COSTS: ReadonlySet<AbilityCost['kind']> = new Set([
  'removeAnyCounterFromAmong',
  'putCounterOnSelf',
  'blight',
  'handCardToLibraryTop',
  'returnPermanentToHand',
  'exilePermanent',
  'exileCardsFromGraveyard',
  'untapSelf',
]);

/** Costs a mana ability can have while only its controller, never the payment planner, pays them. */
const MANUAL_MANA_COSTS: ReadonlySet<AbilityCost['kind']> = new Set([
  'putCounterOnSelf',
  'returnPermanentToHand',
  'exileCardsFromGraveyard',
  'untapSelf',
]);

export function isManualManaCost(cost: AbilityCost): boolean {
  return MANUAL_MANA_COSTS.has(cost.kind);
}

export function hasPermanentOnlyCost(costs: readonly AbilityCost[]): boolean {
  return costs.some((cost) => PERMANENT_ONLY_COSTS.has(cost.kind) || announcesXItself(cost));
}

/** `costs` for a spell or a graveyard cast, or null when one of them only a permanent can pay. */
function spellPayable(costs: AbilityCost[] | null): AbilityCost[] | null {
  return costs === null ||
    hasPermanentOnlyCost(costs) ||
    costs.some(
      (cost) => cost.kind === 'exertSelf' || (cost.kind === 'mana' && cost.aid !== undefined),
    )
    ? null
    : costs;
}

/**
 * The cost segment of an activated ability — "{1}, {T}, Sacrifice this creature" — as a list of
 * `AbilityCost`s. Returns null if ANY component is unrecognized: a cost the engine cannot charge
 * is worse than an ability it cannot use, because the ability would then be free.
 */
function parseActivationCostsUntraced(costText: string, card?: OracleCard): AbilityCost[] | null {
  const costs: AbilityCost[] = [];
  // "Remove three quest counters from this enchantment and sacrifice it" (Khalni Heart
  // Expedition) is two costs; "an artifact, creature, land, or planeswalker you control" (Soul
  // Diviner) is one object phrase whose commas don't separate costs.
  const components = costText
    .replace(
      /^((?:.+, )?remove [^,]+ counters? from (?:~|this [a-z]+)) and (sacrifice|exile) it$/,
      '$1, $2 this permanent',
    )
    .replace(
      'from an artifact, creature, land, or planeswalker you control',
      'from an artifact or creature or land or planeswalker you control',
    );
  for (const raw of components.split(',')) {
    const part = raw.trim();
    // "Waterbend {5}": the player may tap artifacts and creatures to pay its generic mana.
    const waterbend = part.match(/^waterbend ((?:\{[^}]+\})+)$/);
    if (waterbend !== null) {
      const { cost } = parseManaCost((waterbend[1] as string).toUpperCase() as never);
      if (cost === null) return null;
      costs.push({ kind: 'mana', cost, aid: 'waterbend' });
      continue;
    }
    if (part === 'tap an untapped legendary creature you control') {
      costs.push({
        kind: 'tapOther',
        selector: allOf(ofType('Creature'), ofSupertype('Legendary'), YOURS),
      });
      continue;
    }
    // "Tap an untapped creature you control" may tap the source itself when it is one: the cost
    // names any untapped creature you control, not "another" (allowSelf).
    if (part === 'tap an untapped creature you control') {
      costs.push({ kind: 'tapOther', selector: allOf(ofType('Creature'), YOURS), allowSelf: true });
      continue;
    }
    if (part === 'tap an untapped artifact you control') {
      costs.push({ kind: 'tapOther', selector: allOf(ofType('Artifact'), YOURS), allowSelf: true });
      continue;
    }
    // "Tap five untapped Vampires you control" (Captivating Vampire), "Tap an untapped Gate you
    // control" (Heap Gate): a tribe or subtype, the source itself included when it is one.
    const tapTribe = part.match(/^tap an untapped ([a-z]+) you control$/);
    if (tapTribe !== null && card !== undefined) {
      const subtype = resolveSubtype(tapTribe[1] as string, card);
      if (subtype === null) return null;
      // With {T} in the same cost the source is already tapped, so it can't be the one tapped.
      costs.push({
        kind: 'tapOther',
        selector: allOf(ofSubtype(subtype), YOURS),
        ...(/\{t\}/.test(costText) ? {} : { allowSelf: true }),
      });
      continue;
    }
    // "Tap X untapped artifacts you control" (Secluded Starforge): X is announced as the ability is
    // activated. With {T} in the same cost the source is already tapped, so it can't be one of them.
    // "… X untapped Knights …" (Aryel) names a creature type instead.
    const tapX = part.match(/^tap x untapped ([a-z]+) you control$/);
    if (tapX !== null) {
      const noun = card === undefined ? null : permanentNoun(tapX[1]!.replace(/s$/, ''), card);
      if (noun === null || !/\{t\}/.test(costText)) return null;
      costs.push({ kind: 'tapXOthers', selector: allOf(noun, YOURS) });
      continue;
    }
    // "Tap two untapped artifacts and/or creatures you control" (Sunshot Militia).
    if (part === 'tap two untapped artifacts and/or creatures you control') {
      costs.push({
        kind: 'tapOthers',
        selector: allOf(anyOf(ofType('Artifact'), ofType('Creature')), YOURS),
        count: 2,
        allowSelf: true,
      });
      continue;
    }
    // "Return a land you control to its owner's hand" (Meloku), "Return an Elf you control …"
    // (Wirewood Symbiote).
    const returned = part.match(/^return an? (tapped )?([a-z]+) you control to its owner's hand$/);
    if (returned !== null) {
      const noun = card === undefined ? null : permanentNoun(returned[2] as string, card);
      if (noun === null) return null;
      costs.push({
        kind: 'returnPermanentToHand',
        selector: allOf(
          noun,
          YOURS,
          ...(returned[1] === undefined ? [] : [{ kind: 'tapped' as const }]),
        ),
      });
      continue;
    }
    // "Exile a creature you control" (Food Chain).
    const exiledPermanent = part.match(/^exile an? ([a-z]+(?: [a-z]+)?) you control$/);
    if (exiledPermanent !== null) {
      const noun = card === undefined ? null : permanentNoun(exiledPermanent[1] as string, card);
      if (noun === null) return null;
      costs.push({ kind: 'exilePermanent', selector: allOf(noun, YOURS) });
      continue;
    }
    // "Return this land to its owner's hand" (Maze's End): the permanent that can pay is the source.
    const returnedSelf = part.match(/^return (.+) to its owner's hand$/);
    if (returnedSelf !== null && SELF_OBJECT_RE.test(returnedSelf[1] as string)) {
      costs.push({ kind: 'returnPermanentToHand', selector: SELF });
      continue;
    }
    // "Exile a creature card from your graveyard" (Moorland Haunt), "Exile two cards from your
    // graveyard" (Bearscape).
    // "Exile an artifact card with mana value X from your graveyard" (Osgir): X is announced.
    const exiledAtX = part.match(/^exile an? ([a-z]+) card with mana value x from your graveyard$/);
    if (exiledAtX !== null) {
      const type = CARD_TYPE_SINGULARS[exiledAtX[1] as string];
      if (type === undefined) return null;
      costs.push({
        kind: 'exileCardsFromGraveyard',
        count: 1,
        selector: allOf(ofType(type), { kind: 'manaValueIsX' }),
      });
      continue;
    }
    const exiledCards = part.match(
      /^exile (an?|one|two|three|four|five|six|seven|eight|nine|ten) (?:([a-z]+) )?cards? from your graveyard$/,
    );
    if (exiledCards !== null) {
      const word = exiledCards[1] as string;
      const count = word === 'a' || word === 'an' ? 1 : parseAmount(word);
      const type = exiledCards[2];
      if (count === null) return null;
      if (type !== undefined && CARD_TYPE_SINGULARS[type] === undefined) return null;
      costs.push({
        kind: 'exileCardsFromGraveyard',
        count,
        ...(type === undefined ? {} : { selector: ofType(CARD_TYPE_SINGULARS[type] as string) }),
      });
      continue;
    }
    // "Exile two creature cards from a single graveyard" (Night Soil).
    const single = part.match(
      /^exile (two|three|four|five) (?:([a-z]+) )?cards from a single graveyard$/,
    );
    if (single !== null) {
      const type = single[2];
      if (type !== undefined && CARD_TYPE_SINGULARS[type] === undefined) return null;
      costs.push({
        kind: 'exileCardsFromGraveyard',
        count: parseAmount(single[1] as string) as number,
        single: true,
        ...(type === undefined ? {} : { selector: ofType(CARD_TYPE_SINGULARS[type] as string) }),
      });
      continue;
    }
    // "Blight 1" (Gristle Glutton).
    const blight = part.match(/^blight (\d+)$/);
    if (blight !== null) {
      costs.push({ kind: 'blight', count: Number(blight[1]) });
      continue;
    }
    // Penance.
    if (part === 'put a card from your hand on top of your library') {
      costs.push({ kind: 'handCardToLibraryTop' });
      continue;
    }
    // "Mill a card" (Millikin).
    const milled = part.match(/^mill (a|two|three|four|five) cards?$/);
    if (milled !== null) {
      const count = milled[1] === 'a' ? 1 : parseAmount(milled[1] as string);
      if (count === null) return null;
      costs.push({ kind: 'mill', count });
      continue;
    }
    // "Put a -1/-1 counter on this creature" (Devoted Druid), "Put a verse counter on ~" (Yisan).
    const putCounter = part.match(/^put an? ([+-]\d+\/[+-]\d+|[a-z]+) counter on (.+)$/);
    if (putCounter !== null) {
      if (!SELF_OBJECT_RE.test(putCounter[2] as string)) return null;
      costs.push({ kind: 'putCounterOnSelf', counter: putCounter[1] as string });
      continue;
    }
    // "Exert this creature" (Pride Sovereign).
    const exert = part.match(/^exert (.+)$/);
    if (exert !== null) {
      if (!SELF_OBJECT_RE.test(exert[1] as string)) return null;
      costs.push({ kind: 'exertSelf' });
      continue;
    }
    // "Remove a counter from a creature you control" (Fain, the Broker): any kind of counter.
    const anyCounter = part.match(/^remove a counter from an? (.+) you control$/);
    if (anyCounter !== null) {
      const names = (anyCounter[1] as string).split(/, or |, | or /);
      const nouns = names.map((name) =>
        name === 'permanent'
          ? YOURS
          : name === 'nonland permanent'
            ? not(ofType('Land'))
            : CARD_TYPE_SINGULARS[name] === undefined
              ? null
              : ofType(CARD_TYPE_SINGULARS[name] as string),
      );
      if (nouns.some((noun) => noun === null)) return null;
      costs.push({
        kind: 'removeAnyCounterFromAmong',
        selector: allOf(anyOf(...(nouns as Selector[])), YOURS),
      });
      continue;
    }
    // "Remove a counter from this creature" (Glen Elendra Guardian): any kind, off the source.
    const ownCounter = part.match(/^remove a counter from (.+)$/);
    if (ownCounter !== null) {
      if (!SELF_OBJECT_RE.test(ownCounter[1] as string)) return null;
      costs.push({ kind: 'removeAnyCounterFromAmong', selector: SELF });
      continue;
    }
    const tapOthers = part.match(
      /^tap (two|three|four|five|six|seven|eight|nine|ten) untapped (.+) you control( with flying)?$/,
    );
    if (tapOthers !== null) {
      const count = parseAmount(tapOthers[1] as string) as number;
      const noun = tapOthers[2] as string;
      const type = noun === 'artifacts' ? 'Artifact' : noun === 'creatures' ? 'Creature' : null;
      const subtype =
        type !== null || card === undefined || !/^[a-z]+$/.test(noun)
          ? null
          : resolveSubtype(noun, card);
      if (type === null && subtype === null) return null;
      costs.push({
        kind: 'tapOthers',
        selector: allOf(
          type !== null ? ofType(type) : ofSubtype(subtype as string),
          YOURS,
          ...(tapOthers[3] === undefined ? [] : [withKeyword('flying')]),
        ),
        count,
        // "{T}, Tap ten untapped Elves you control" (Lathril): the tapped source isn't one of them.
        ...(type === null && /\{t\}/.test(costText) ? {} : { allowSelf: true }),
      });
      continue;
    }
    if (part === '{t}') {
      costs.push({ kind: 'tap' });
      continue;
    }
    if (part === '{q}') {
      costs.push({ kind: 'untapSelf' });
      continue;
    }
    if (part === 'unattach this equipment') {
      costs.push({ kind: 'unattachSelf' });
      continue;
    }
    // "{2}{G}, Exile this card from your graveyard: …" (CR 113.6, 602.5c): the ability works only
    // from the graveyard, and exiling the card is part of its cost.
    if (part === 'exile this card from your graveyard') {
      costs.push({ kind: 'exileSelfFromGraveyard' });
      continue;
    }
    // "Exile this artifact" (Perpetual Timepiece): exiling the source from the battlefield.
    const exiled = part.match(/^exile (.+)$/);
    if (exiled !== null && SELF_OBJECT_RE.test(exiled[1] as string)) {
      costs.push({ kind: 'exileSelf' });
      continue;
    }
    // "Remove X time counters from this artifact and exile it" (Hourglass of the Lost).
    const removedX = part.match(/^remove x ([a-z]+) counters from (.+)$/);
    if (removedX !== null && SELF_OBJECT_RE.test(removedX[2] as string)) {
      costs.push({
        kind: 'removeCounters',
        counter: removedX[1] as string,
        count: { kind: 'xValue' },
      });
      continue;
    }
    // "Sacrifice Mount Doom and a legendary artifact": two different objects.
    const alsoSacrificed = part.match(/^sacrifice (.+) and a legendary artifact$/);
    if (alsoSacrificed !== null && SELF_OBJECT_RE.test(alsoSacrificed[1] as string)) {
      costs.push(
        {
          kind: 'sacrificeOther',
          selector: allOf(YOURS, ofSupertype('Legendary'), ofType('Artifact')),
        },
        { kind: 'sacrificeSelf' },
      );
      continue;
    }
    const sacrifice = part.match(/^sacrifice (.+)$/);
    if (sacrifice !== null) {
      // Only "sacrifice THIS": sacrificing something else is a choice, and a cost that asks a
      // question needs machinery this increment does not have.
      const phrase = sacrifice[1] as string;
      if (SELF_OBJECT_RE.test(phrase)) {
        costs.push({ kind: 'sacrificeSelf' });
        continue;
      }
      const announced = card === undefined ? null : sacrificeAnnouncingX(phrase, card);
      if (announced !== null) {
        costs.push(announced);
        continue;
      }
      // The count word runs the full number vocabulary, not just one-to-three: Westvale Abbey
      // asks for FIVE creatures, and a truncated list silently left the whole cost unparsed.
      const picked = phrase.match(
        /^(?:(a|an|one|two|three|four|five|six|seven|eight|nine|ten) )?(another |other )?(.+)$/,
      );
      if (picked === null) return null;
      const countWord = picked[1] ?? 'one';
      const count = countWord === 'a' || countWord === 'an' ? 1 : (parseAmount(countWord) ?? 1);
      // "an artifact or land", "another creature or artifact", "a Forest or Plains", "a nontoken
      // artifact", "a creature of the chosen type": nouns the single-word reading below lacks.
      const compound =
        count === 1 && card !== undefined ? sacrificeNoun(picked[3] as string, card) : null;
      if (compound !== null) {
        costs.push({
          kind: 'sacrificeOther',
          selector: allOf(YOURS, compound),
          ...(picked[2] === undefined ? { allowSelf: true } : {}),
        });
        continue;
      }
      const noun = (picked[3] as string).replace(/s$/, '');
      const subtype = card === undefined ? null : resolveSubtype(noun, card);
      // "Sacrifice a nontoken blue creature" (the Flares' alternative cost): a token or color
      // qualifier on a creature.
      const qualified = noun.match(/^(nontoken )?(?:(white|blue|black|red|green) )?creature$/);
      const qualifiers: Selector[] =
        qualified === null
          ? []
          : [
              ...(qualified[1] !== undefined ? [not(IS_TOKEN)] : []),
              ...(qualified[2] !== undefined ? [ofColor(COLOR_WORDS[qualified[2]] as Color)] : []),
            ];
      const base =
        qualifiers.length > 0
          ? allOf(ofType('Creature'), ...qualifiers)
          : noun === 'artifact or creature'
            ? anyOf(ofType('Artifact'), ofType('Creature'))
            : noun === 'artifact'
              ? ofType('Artifact')
              : noun === 'creature'
                ? ofType('Creature')
                : noun === 'land'
                  ? ofType('Land')
                  : noun === 'permanent'
                    ? anyOf(
                        ofType('Artifact'),
                        ofType('Creature'),
                        ofType('Enchantment'),
                        ofType('Land'),
                        ofType('Planeswalker'),
                        ofType('Battle'),
                      )
                    : noun === 'servo'
                      ? ofSubtype('Servo')
                      : noun === 'token'
                        ? IS_TOKEN
                        : subtype !== null
                          ? ofSubtype(subtype)
                          : null;
      if (base === null) return null;
      costs.push({
        kind: 'sacrificeOther',
        selector: allOf(YOURS, base),
        ...(count > 1 ? { count } : {}),
        ...(picked[2] === undefined ? { allowSelf: true } : {}),
      });
      continue;
    }
    // "Discard your hand": payable with no cards in it (CR 118.3).
    if (part === 'discard your hand') {
      costs.push({ kind: 'discardHand' });
      continue;
    }
    // "Discard this card" (channel lands - Boseiju, Otawara) is the SOURCE leaving hand, not a
    // free choice of card, so it is `discardSelf` rather than `discardCard`. The zone that makes
    // it payable is set by the caller (`parseActivatedLine`), which sees the whole line.
    if (/^discard (?:~|this card)$/.test(part)) {
      costs.push({ kind: 'discardSelf' });
      continue;
    }
    const discard = part.match(
      /^discard (a|an|one|two|three|four|five|six|seven|eight|nine|ten) cards?$/,
    );
    if (discard !== null) {
      const count = parseAmount(discard[1] as string);
      if (count === null) return null;
      costs.push({ kind: 'discardCard', ...(count > 1 ? { count } : {}) });
      continue;
    }
    // "Discard a land card" (Magmatic Insight): one card of that type from your hand.
    const discardTyped = part.match(/^discard an? (land|creature|artifact|enchantment) card$/);
    if (discardTyped !== null) {
      const type = (discardTyped[1] as string).replace(/^./, (c) => c.toUpperCase());
      costs.push({ kind: 'discardCard', selector: ofType(type as 'Land') });
      continue;
    }
    // Jhoira of the Ghitu.
    if (part === 'exile a nonland card from your hand') {
      costs.push({ kind: 'exileCardFromHand', selector: not(ofType('Land')) });
      continue;
    }
    // "Discard a land card or Shrine card" (Sanctum of Shattered Heights).
    const discardEither = part.match(/^discard an? ([a-z]+) card or ([a-z]+) card$/);
    if (discardEither !== null && card !== undefined) {
      const first = permanentNoun(discardEither[1] as string, card);
      const second = permanentNoun(discardEither[2] as string, card);
      if (first === null || second === null) return null;
      costs.push({ kind: 'discardCard', selector: anyOf(first, second) });
      continue;
    }
    const payLife = part.match(/^pay (\d+) life$/);
    if (payLife !== null) {
      costs.push({ kind: 'payLife', amount: Number(payLife[1]) });
      continue;
    }
    const payEnergy = part.match(/^pay (\d+) \{e\}$/);
    if (payEnergy !== null) {
      costs.push({ kind: 'payEnergy', amount: Number(payEnergy[1]) });
      continue;
    }
    if (part === 'remove a time counter from a permanent you control or suspended card you own') {
      costs.push({
        kind: 'removeCountersFromAmong',
        counter: 'time',
        count: 1,
        selector: YOURS,
        orSuspended: true,
      });
      continue;
    }
    // "Remove a +1/+1 counter from a creature you control" (Sage of Fables): the counter comes off
    // any matching permanent you control, chosen as the cost is paid.
    const fromAmong = part.match(
      /^remove (a|an|one|two) (\+1\/\+1|[a-z]+) counters? from an? (.+) you control$/,
    );
    if (fromAmong !== null) {
      const count = parseAmount(fromAmong[1] as string);
      if (card === undefined) return null;
      const noun = parseSubject(`${fromAmong[3] as string}s you control`, card);
      if (count === null || noun === null) return null;
      costs.push({
        kind: 'removeCountersFromAmong',
        counter: fromAmong[2] as string,
        count,
        selector: noun,
      });
      continue;
    }
    const spread = part.match(
      /^remove x (\+1\/\+1|-1\/-1|[a-z]+) counters from among (.+) you control$/,
    );
    if (spread !== null) {
      const noun =
        card === undefined ? null : parseSubject(`${spread[2] as string} you control`, card);
      if (noun === null) return null;
      costs.push({
        kind: 'removeCountersFromAmong',
        counter: spread[1] as string,
        count: 1,
        countIsX: true,
        fromSeveral: true,
        selector: noun,
      });
      continue;
    }
    const counters = part.match(/^remove (\w+) ([+-]\d+\/[+-]\d+|\w+) counters? from (.+)$/);
    if (counters !== null) {
      if (!SELF_OBJECT_RE.test(counters[3] as string)) return null;
      const count = parseAmount(counters[1] as string);
      if (count === null) return null;
      costs.push({ kind: 'removeCounters', counter: counters[2] as string, count });
      continue;
    }
    const loyalty = part.match(/^([+\u2212-]\d+)$/);
    if (loyalty !== null) {
      const valStr = loyalty[1]!.replace('\u2212', '-');
      costs.push({ kind: 'loyalty', delta: Number(valStr) });
      continue;
    }
    if (/^(?:\{[^}]+\})+$/.test(part)) {
      const parsed = parseManaCost(part.toUpperCase() as never);
      if (parsed.cost === null) return null;
      costs.push({ kind: 'mana', cost: parsed.cost });
      continue;
    }
    return null;
  }
  return costs.length > 0 ? costs : null;
}

/** Parse Flashback/Escape non-mana components that are not ordinary activation costs. */
export function parseGraveyardAlternativeCosts(costText: string): AbilityCost[] | null {
  const exileOther = costText.match(
    /^exile (one|two|three|four|five|six|seven|eight|nine|ten|\d+) other cards? from your graveyard$/,
  );
  if (exileOther !== null) {
    const count = parseAmount(exileOther[1] as string);
    return count === null ? null : [{ kind: 'exileOtherCardsFromGraveyard', count }];
  }
  // "Tap three untapped white creatures you control" (Battle Screech): one creature at a time.
  const tapped = costText.match(
    /^tap (two|three|four|five) untapped (white|blue|black|red|green) creatures you control$/,
  );
  if (tapped !== null)
    return Array.from({ length: parseAmount(tapped[1] as string) as number }, () => ({
      kind: 'tapOther' as const,
      selector: allOf(
        YOURS,
        ofType('Creature'),
        ofColor(COLOR_WORDS[tapped[2] as string] as Color),
      ),
      allowSelf: true,
    }));
  return spellPayable(parseActivationCosts(costText));
}

/** Parse a non-mana alternate-cost line such as Force of Will's pitch cost. */
function parseNonManaAlternativeCostUntraced(
  line: string,
  card: OracleCard,
): { costs: AbilityCost[]; manaCost?: ParsedManaCost; condition?: Condition } | null {
  const plain = line.match(
    /^you may (.+) rather than pay (?:this spell's|its) mana cost(?: if (.+))?$/,
  );
  // "If you attacked this turn, you may pay {U} rather than pay …" (Admiral's Order).
  const fronted = line.match(
    /^if (.+?), you may (.+) rather than pay (?:this spell's|its) mana cost$/,
  );
  // "If you control a Forest, rather than pay this spell's mana cost, you may …" (Invigorate).
  const inverted = line.match(/^if (.+?), rather than pay this spell's mana cost, you may (.+)$/);
  const payment = plain?.[1] ?? fronted?.[2] ?? inverted?.[2];
  if (payment === undefined) return null;
  // "... if there are thirteen or more creatures on the battlefield" (Blasphemous Edict): a
  // condition on choosing the alternative cost, checked as the spell is cast.
  const when = plain?.[2] ?? fronted?.[1] ?? inverted?.[1];
  const condition: Condition | null | undefined =
    when === undefined
      ? undefined
      : when === "it's not your turn"
        ? { kind: 'notYourTurn' }
        : parseConditionClause(when, card);
  if (condition === null) return null;
  const costs: AbilityCost[] = [];
  let manaCost: ParsedManaCost | undefined;
  const parts = payment
    // "Discard an Island card and another card" (Foil).
    .replace(/^(discard an? .+ card) and another card$/, '$1 and discard a card')
    .split(' and ');
  for (const part of parts) {
    // "Return an Island you control to its owner's hand" (Daze), "return two Islands …" (Gush).
    const returned = part.match(
      /^return (an?|two|three) ([a-z]+?)(s?) you control to (?:its|their) owner's hand$/,
    );
    if (returned !== null) {
      const count = parseAmount(returned[1] as string);
      const noun = permanentNoun(returned[2] as string, card);
      if (count === null || noun === null || count > 1 !== (returned[3] === 's')) return null;
      for (let i = 0; i < count; i++)
        costs.push({ kind: 'returnPermanentToHand', selector: allOf(noun, YOURS) });
      continue;
    }
    // "Discard a Plains card" (Abolish).
    const discarded = part.match(/^discard an? (?:([a-z]+) )?card$/);
    if (discarded !== null) {
      const noun = discarded[1] === undefined ? undefined : permanentNoun(discarded[1], card);
      if (noun === null) return null;
      costs.push({ kind: 'discardCard', ...(noun === undefined ? {} : { selector: noun }) });
      continue;
    }
    const opponentGains = part.match(/^have an opponent gain (\d+) life$/);
    if (opponentGains !== null) {
      costs.push({ kind: 'opponentGainsLife', amount: Number(opponentGains[1]) });
      continue;
    }
    // "You may pay {B} rather than pay this spell's mana cost": a replacement mana cost.
    const pay = part.match(/^pay ((?:\{[^}]+\})+)$/);
    if (pay !== null && manaCost === undefined) {
      const parsed = parseManaCost((pay[1] as string).toUpperCase() as never);
      if (parsed.cost === null) return null;
      manaCost = parsed.cost;
      continue;
    }
    const payLife = part.match(/^(?:pay) (\d+) life$/);
    if (payLife !== null) {
      costs.push({ kind: 'payLife', amount: Number(payLife[1]) });
      continue;
    }
    const exile = part.match(/^exile (?:a|one) (white|blue|black|red|green) card from your hand$/);
    if (exile !== null) {
      const colors: Record<string, Color> = {
        white: 'W',
        blue: 'U',
        black: 'B',
        red: 'R',
        green: 'G',
      };
      costs.push({
        kind: 'exileCardFromHand',
        selector: ofColor(colors[exile[1] as string] as Color),
      });
      continue;
    }
    // "You may sacrifice a nontoken blue creature rather than pay this spell's mana cost" (the
    // Flares). A spell is never a permanent, so "a creature" can never be the spell itself.
    if (/^sacrifice /.test(part)) {
      const sacrifice = parseActivationCosts(part);
      if (sacrifice === null || sacrifice.some((cost) => cost.kind !== 'sacrificeOther')) {
        return null;
      }
      costs.push(...sacrifice);
      continue;
    }
    return null;
  }
  if (costs.length === 0 && manaCost === undefined) return null;
  return {
    costs,
    ...(manaCost !== undefined ? { manaCost } : {}),
    ...(condition !== undefined ? { condition } : {}),
  };
}

/** Parse the "As an additional cost to cast this spell, ..." header. */
function parseSpellAdditionalCostUntraced(line: string, card?: OracleCard): AbilityCost[] | null {
  const m = line.match(/^as an additional cost to cast this spell, (.+)$/i);
  if (m === null) return null;
  // "pay X life" (Toxic Deluge): X is announced with the spell (CR 601.2b) and paid as a cost
  // while casting (CR 601.2h). The caller marks the spell as announcing X.
  if (m[1] === 'pay x life') return [{ kind: 'payLifeValue', amount: { kind: 'xValue' } }];
  if (m[1] === 'sacrifice half the lands you control, rounded up')
    return [
      { kind: 'sacrificeOther', selector: allOf(YOURS, ofType('Land')), halfRoundedUp: true },
    ];
  if (m[1] === 'sacrifice a creature that dealt damage this turn')
    return [
      {
        kind: 'sacrificeOther',
        selector: allOf(YOURS, ofType('Creature'), { kind: 'didDamageThisTurn' }),
      },
    ];
  // "Return a creature you control to its owner's hand" (Familiar's Ruse): the joint payment of
  // `planSpellPayment` chooses the permanent.
  const returned = (m[1] as string).match(/^return an? ([a-z]+) you control to its owner's hand$/);
  if (returned !== null) {
    const noun = card === undefined ? null : permanentNoun(returned[1] as string, card);
    return noun === null ? null : [{ kind: 'returnPermanentToHand', selector: allOf(noun, YOURS) }];
  }
  return spellPayable(parseActivationCosts(m[1] as string));
}

/**
 * "As an additional cost to cast this spell, <A> or <B>" (Bone Shards, Eaten Alive): one of two
 * costs, chosen while announcing the spell (CR 601.2b). Each side is an ordinary activation cost
 * or a mana payment ("pay {3}{B}"). Null when the line is not of this shape or a side is not a
 * cost this parser reads; "sacrifice an artifact or creature" is one cost, so the split needs a
 * cost verb after the "or".
 */
export function parseSpellAdditionalCostChoices(
  line: string,
  card?: OracleCard,
): Array<{ description: string; costs: AbilityCost[] }> | null {
  const m = line.match(/^as an additional cost to cast this spell, (.+)$/i);
  if (m === null) return null;
  // "Forage or pay {B}" (Feed the Cycle): each way to forage is its own choice (CR 701.61a).
  const forage = (m[1] as string).match(/^forage or pay ((?:\{[^}]+\})+)$/);
  if (forage !== null) {
    const parsed = parseManaCost((forage[1] as string).toUpperCase() as never);
    if (parsed.cost === null || parsed.cost.x !== undefined) return null;
    return [
      {
        description: 'forage: exile three cards from your graveyard',
        costs: [{ kind: 'exileOtherCardsFromGraveyard', count: 3 }],
      },
      {
        description: 'forage: sacrifice a Food',
        costs: [{ kind: 'sacrificeOther', selector: allOf(YOURS, ofSubtype('Food')) }],
      },
      {
        description: `pay ${(forage[1] as string).toUpperCase()}`,
        costs: [{ kind: 'mana', cost: parsed.cost }],
      },
    ];
  }
  const split = (m[1] as string).match(
    /^(.+?) or ((?:pay|discard|sacrifice|exile|tap|return|reveal|remove) .+)$/,
  );
  if (split === null) return null;
  const choices: Array<{ description: string; costs: AbilityCost[] }> = [];
  for (const side of [split[1] as string, split[2] as string]) {
    const mana = side.match(/^pay ((?:\{[^}]+\})+)$/);
    if (mana !== null) {
      const parsed = parseManaCost((mana[1] as string).toUpperCase() as never);
      if (parsed.cost === null || parsed.cost.x !== undefined) return null;
      choices.push({
        description: `pay ${(mana[1] as string).toUpperCase()}`,
        costs: [{ kind: 'mana', cost: parsed.cost }],
      });
      continue;
    }
    // "Blight 2 or pay {1}" (Wild Unraveling).
    const blight = side.match(/^blight (\d+)$/);
    if (blight !== null) {
      choices.push({ description: side, costs: [{ kind: 'blight', count: Number(blight[1]) }] });
      continue;
    }
    // "Reveal a Dinosaur card from your hand" (Thunderherd Migration).
    const revealed = side.match(/^reveal an? ([a-z]+) card from your hand$/);
    if (revealed !== null) {
      const noun = card === undefined ? null : permanentNoun(revealed[1] as string, card);
      if (noun === null) return null;
      choices.push({
        description: side,
        costs: [{ kind: 'revealCardFromHand', selector: noun }],
      });
      continue;
    }
    const costs = spellPayable(parseActivationCostsUntraced(side));
    if (costs === null || costs.length === 0) return null;
    // Only costs a spell can pay: nothing that taps or sacrifices the spell itself.
    if (
      costs.some((cost) => ['tap', 'sacrificeSelf', 'exileSelf', 'discardSelf'].includes(cost.kind))
    )
      return null;
    choices.push({ description: side, costs });
  }
  return choices;
}

/** `parseActivationCostsUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseActivationCosts(
  ...args: Parameters<typeof parseActivationCostsUntraced>
): ReturnType<typeof parseActivationCostsUntraced> {
  const result = parseActivationCostsUntraced(...args);
  if (result === null) noteSlotFailure('cost', args[0]);
  return result;
}

/** `parseNonManaAlternativeCostUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseNonManaAlternativeCost(
  ...args: Parameters<typeof parseNonManaAlternativeCostUntraced>
): ReturnType<typeof parseNonManaAlternativeCostUntraced> {
  const result = parseNonManaAlternativeCostUntraced(...args);
  if (result === null) noteSlotFailure('cost', args[0]);
  return result;
}

/** `parseSpellAdditionalCostUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseSpellAdditionalCost(
  ...args: Parameters<typeof parseSpellAdditionalCostUntraced>
): ReturnType<typeof parseSpellAdditionalCostUntraced> {
  const result = parseSpellAdditionalCostUntraced(...args);
  if (result === null) noteSlotFailure('cost', args[0]);
  return result;
}
