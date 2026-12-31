import type { TriggerHead } from './ability';
import type { AuthoringIssue } from './authoring-validation';
import { validateExpression } from './expression-validation';
import { assertNever } from '../utils/assert-never';

/** The `becomesTargeted` targeting-source restrictions. */
/** Where a permanent can go as it leaves the battlefield. */
const LEAVES_TO_ZONES: ReadonlySet<string> = new Set([
  'graveyard',
  'exile',
  'hand',
  'library',
  'command',
]);

const TARGETED_BY_VALUES: ReadonlySet<string> = new Set([
  'anySpell',
  'instantOrSorcerySpell',
  'yoursFirstTimeEachTurn',
  'anyFirstTimeEachTurn',
  'anySpellOrAbility',
  'yourSpellOrAbility',
  'yourSpell',
  'yourAbility',
  'opponentSpell',
]);

/** Every event belongs to an explicit dispatcher; new events require classification. */
export function triggerEventFamily(
  when: TriggerHead['when'],
): 'object' | 'cast' | 'step' | 'player' | 'attackDeclaration' | 'card' | 'state' {
  switch (when) {
    case 'discardsCard':
      return 'card';
    case 'enters':
    case 'dies':
    case 'attacks':
    case 'blocks':
    case 'becomesBlocked':
    case 'blockedByCreature':
    case 'connives':
    case 'explores':
    case 'destroyed':
    case 'dealtDamageBySource':
    case 'dealsCombatDamageToCreature':
    case 'dealsDamageToCreature':
    case 'finalChapterResolved':
    case 'dealsCombatDamageToPlayer':
    case 'dealsCombatDamageToPlayerOrPlaneswalker':
    case 'dealsDamageToOpponent':
    case 'dealsDamageToPlayer':
    case 'dealsDamage':
    case 'dealsCombatDamage':
    case 'entersAttacking':
    case 'becomesTapped':
    case 'becomesUntapped':
    case 'becomesCrewed':
    case 'becomesUnattached':
    case 'finalChapterTriggers':
    case 'exertedAsItAttacks':
    case 'enteringCausesTrigger':
    case 'turnedFaceUp':
    case 'fights':
    case 'becomesTargeted':
    case 'enchantedPlayerAttacked':
    case 'attacksUnblocked':
    case 'dealtDamage':
    case 'sacrificed':
    case 'tokenCreated':
    case 'putIntoGraveyardFromAnywhere':
    case 'leavesGraveyard':
    case 'leavesBattlefield':
    case 'transformsInto':
    case 'countersPut':
      return 'object';
    case 'castsSpell':
      return 'cast';
    case 'upkeep':
    case 'endStep':
    case 'untapStep':
    case 'drawStep':
    case 'beginningOfCombat':
    case 'endOfCombat':
    case 'cleanupStep':
    case 'mainPhase':
    case 'precombatMain':
    case 'secondMainPhase':
      return 'step';
    case 'gainsLife':
    case 'losesLife':
    case 'paysLife':
    case 'drawsCard':
    case 'foretells':
    case 'scries':
    case 'searchesLibrary':
    case 'votingFinished':
    case 'investigates':
    case 'losesGame':
    case 'putOntoStackWithOneTarget':
    case 'countersSpell':
    case 'proliferates':
    case 'surveils':
    case 'discovers':
    case 'manifestsDread':
    case 'activatesAbility':
    case 'sourceDealsDamage':
    case 'damagePreventedToPlayer':
    case 'playerDealtDamage':
    case 'commitsCrime':
    case 'playsLand':
    case 'expends':
    case 'rollsDice':
    case 'fullyUnlocksRoom':
    case 'putsCounters':
      return 'player';
    case 'attackDeclared':
      return 'attackDeclaration';
    case 'stateIs':
      return 'state';
    default:
      return assertNever(when, 'trigger event dispatcher');
  }
}

/** Specialized dispatchers may not silently accept another event domain. */
export function assertTriggerEventFamily(
  when: TriggerHead['when'],
  family: ReturnType<typeof triggerEventFamily>,
): void {
  if (triggerEventFamily(when) !== family)
    throw new Error(`trigger event ${when} requires a different dispatcher`);
}

/** Delayed registrations currently have object and step dispatchers only. */
export function assertDelayedTriggerEvent(when: TriggerHead['when']): void {
  const family = triggerEventFamily(when);
  if (family !== 'object' && family !== 'step')
    throw new Error(`delayed trigger event ${when} has no supported dispatcher`);
}

/** Only these dispatchers bind a player independently of the ability controller. */
export function triggerProvidesEventPlayer(when: TriggerHead['when']): boolean {
  switch (when) {
    case 'discardsCard':
      return true;
    case 'attacks':
    case 'enchantedPlayerAttacked':
    case 'attacksUnblocked':
    case 'dealsCombatDamageToPlayer':
    case 'dealsCombatDamageToPlayerOrPlaneswalker':
    case 'becomesTargeted':
    case 'dealsDamageToOpponent':
    case 'dealsDamageToPlayer':
    case 'castsSpell':
    case 'gainsLife':
    case 'losesLife':
    case 'paysLife':
    case 'drawsCard':
    case 'foretells':
    case 'scries':
    case 'searchesLibrary':
    case 'votingFinished':
    case 'investigates':
    case 'losesGame':
    case 'putOntoStackWithOneTarget':
    case 'countersSpell':
    case 'proliferates':
    case 'surveils':
    case 'discovers':
    case 'manifestsDread':
    case 'activatesAbility':
    case 'sourceDealsDamage':
    case 'damagePreventedToPlayer':
    case 'playerDealtDamage':
    case 'commitsCrime':
    case 'playsLand':
    case 'expends':
    case 'rollsDice':
    case 'fullyUnlocksRoom':
    case 'putsCounters':
    case 'attackDeclared':
    case 'upkeep':
    case 'endStep':
    case 'untapStep':
    case 'drawStep':
    case 'beginningOfCombat':
    case 'endOfCombat':
    case 'cleanupStep':
    case 'mainPhase':
    case 'precombatMain':
    case 'secondMainPhase':
    case 'dealtDamageBySource':
    case 'destroyed':
      return true;
    case 'enters':
    case 'dies':
    case 'blocks':
    case 'becomesBlocked':
    case 'blockedByCreature':
    case 'connives':
    case 'explores':
    case 'dealsCombatDamageToCreature':
    case 'dealsDamageToCreature':
    case 'finalChapterResolved':
    case 'entersAttacking':
    case 'becomesTapped':
    case 'becomesUntapped':
    case 'becomesCrewed':
    case 'becomesUnattached':
    case 'finalChapterTriggers':
    case 'exertedAsItAttacks':
    case 'enteringCausesTrigger':
    case 'turnedFaceUp':
    case 'fights':
    case 'dealtDamage':
    case 'dealsDamage':
    case 'dealsCombatDamage':
    case 'sacrificed':
    case 'tokenCreated':
    case 'putIntoGraveyardFromAnywhere':
    case 'leavesGraveyard':
    case 'leavesBattlefield':
    case 'transformsInto':
    case 'countersPut':
    case 'stateIs':
      return false;
    default:
      return assertNever(when, 'event player dispatcher');
  }
}

/** A union's combined field inventory is insufficient: each event has its own required shape. */
export function validateTriggerHead(value: unknown, path: string, issues: AuthoringIssue[]): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    issues.push({ path, message: 'trigger requires an event head' });
    return;
  }
  const head = value as Record<string, unknown>;
  let family: ReturnType<typeof triggerEventFamily>;
  try {
    family = triggerEventFamily(head['when'] as TriggerHead['when']);
  } catch {
    issues.push({ path: `${path}.when`, message: 'unknown trigger event' });
    return;
  }
  const allowed = [
    'when',
    'condition',
    // "During your turn" (Kishla Skimmer) is part of a graveyard event, as an attack's are.
    ...(head['when'] === 'attacks' ||
    head['when'] === 'dealsCombatDamageToPlayer' ||
    head['when'] === 'leavesGraveyard' ||
    head['when'] === 'gainsLife' ||
    head['when'] === 'becomesUntapped' ||
    head['when'] === 'losesLife' ||
    head['when'] === 'sacrificed' ||
    head['when'] === 'putIntoGraveyardFromAnywhere'
      ? ['eventCondition']
      : []),
    ...(family === 'state' ? ['state'] : []),
    ...(family === 'object'
      ? [
          'subject',
          'aggregate',
          'fromAnyOrigin',
          'entersUntapped',
          'entersTapped',
          'toYou',
          'perCounter',
          'targetedBy',
          'orYouTargeted',
          'orAnyPlayerTargeted',
          'orYourSpellTargeted',
          'entersFrom',
          'entersWithoutManaSpentToCast',
          'entersNotFromYourHand',
          'leavesTo',
          'defendingPlayerIsEventPlayer',
          'attackingPlayerIsEventPlayer',
          'subjectControllerIsEventPlayer',
          'objectIsDamaged',
          'blockerWithoutKeyword',
          'opposingKeyword',
          'toEnchantedPlayer',
          'withOtherAttackers',
          'alone',
          'firstAttackThisTurn',
          'firstTapOnYourTurn',
          'firstCrewThisTurn',
          'firstTimeThisTurn',
          'firstLandsThisTurn',
          'entersWithoutBeingPlayed',
          'excess',
          'objectIsOpposing',
          'byOpponent',
          'damagedIsBlocking',
          'attacksPlayer',
          'toOpponent',
          'counter',
          'chapter',
          'byYou',
          'forMana',
          'noncombat',
          'combat',
          'damagedBySourceThisTurn',
          'damagedBy',
          'countPlayers',
          'cardFrom',
          'oncePerTurn',
        ]
      : family === 'cast'
        ? [
            'caster',
            'filter',
            'targetFilter',
            'onlyTarget',
            'ordinal',
            'firstOfKinds',
            'castFrom',
            'cardOnly',
            'orCopies',
            'fromOrdinal',
            'sharesCreatureType',
            'manaValueIsCounters',
            'sameNameInGraveyard',
          ]
        : family === 'attackDeclaration'
          ? ['attacker', 'attacking', 'perDefender', 'minAttackers', 'attackerFilter']
          : family === 'card'
            ? ['player', 'filter', 'cycled', 'aggregate', 'firstCycleThisTurn', 'hasMadness']
            : [
                'player',
                ...(head['when'] === 'playerDealtDamage'
                  ? ['sourceController', 'noncombat', 'minAmount']
                  : []),
                ...(head['when'] === 'activatesAbility' ? ['lifePaid', 'sourceFilter'] : []),
                ...(head['when'] === 'sourceDealsDamage'
                  ? ['eachHit', 'exactly', 'other', 'color', 'spellTargetsOnlyIt']
                  : []),
                ...(head['when'] === 'losesLife' ||
                head['when'] === 'gainsLife' ||
                head['when'] === 'investigates'
                  ? ['firstTimeEachTurn']
                  : []),
                ...(head['when'] === 'drawsCard' ? ['ordinalThisTurn'] : []),
                ...(head['when'] === 'playsLand' ? ['filter', 'playedFrom'] : []),
                ...(head['when'] === 'expends' ? ['threshold'] : []),
                ...(head['when'] === 'rollsDice' ? ['natural'] : []),
                ...(head['when'] === 'losesGame' ? ['attackedBy'] : []),
                ...(head['when'] === 'commitsCrime' ? ['oncePerTurn'] : []),
                ...(head['when'] === 'endStep' ? ['aboutEnchantedPlayer'] : []),
              ]),
  ];
  for (const key of Object.keys(head))
    if (!allowed.includes(key))
      issues.push({
        path: `${path}.${key}`,
        message: `field is incompatible with ${family} trigger`,
      });
  if (family === 'object') {
    if (
      head['fromAnyOrigin'] !== undefined &&
      (head['fromAnyOrigin'] !== true || head['when'] !== 'putIntoGraveyardFromAnywhere')
    )
      issues.push({
        path: `${path}.fromAnyOrigin`,
        message: 'all-origin graveyard entry requires its card-zone event and true flag',
      });
    const subject = head['subject'];
    if (subject === null || typeof subject !== 'object' || Array.isArray(subject))
      issues.push({ path: `${path}.subject`, message: 'object trigger requires a subject' });
    else {
      const record = subject as Record<string, unknown>;
      const kind = record['kind'];
      if (kind !== 'self' && kind !== 'permanent')
        issues.push({ path: `${path}.subject`, message: 'unknown object trigger subject' });
      for (const key of Object.keys(record))
        if (key !== 'kind' && !(kind === 'permanent' && key === 'selector'))
          issues.push({
            path: `${path}.subject.${key}`,
            message: 'incompatible trigger subject field',
          });
      if (kind === 'permanent')
        validateExpression('selector', record['selector'], `${path}.subject.selector`, issues);
    }
    if (
      head['aggregate'] !== undefined &&
      ![true, false, 'byEventPlayer'].includes(head['aggregate'] as boolean | string)
    )
      issues.push({ path: `${path}.aggregate`, message: 'invalid trigger aggregation' });
    if (
      head['entersUntapped'] !== undefined &&
      (head['entersUntapped'] !== true || head['when'] !== 'enters')
    )
      issues.push({
        path: `${path}.entersUntapped`,
        message: 'untapped entry restriction requires an enters event',
      });
    if (
      head['entersTapped'] !== undefined &&
      (head['entersTapped'] !== true || head['when'] !== 'enters')
    )
      issues.push({
        path: `${path}.entersTapped`,
        message: 'tapped entry restriction requires an enters event',
      });
    if (
      head['toYou'] !== undefined &&
      (head['toYou'] !== true ||
        !['dealsCombatDamageToPlayer', 'dealsDamageToPlayer', 'attacksUnblocked'].includes(
          String(head['when']),
        ))
    )
      issues.push({
        path: `${path}.toYou`,
        message: 'a damaged-controller restriction requires a damage-to-a-player event',
      });
    if (
      head['targetedBy'] !== undefined &&
      (!TARGETED_BY_VALUES.has(String(head['targetedBy'])) || head['when'] !== 'becomesTargeted')
    )
      issues.push({
        path: `${path}.targetedBy`,
        message: 'a targeting-source restriction requires a becomesTargeted event',
      });
    if (
      head['attacksPlayer'] !== undefined &&
      (head['attacksPlayer'] !== true ||
        !['attacks', 'attacksUnblocked'].includes(String(head['when'])))
    )
      issues.push({
        path: `${path}.attacksPlayer`,
        message: 'an attacks-a-player restriction requires an attacks event',
      });
    if (
      head['toOpponent'] !== undefined &&
      (head['toOpponent'] !== true || head['when'] !== 'dealsCombatDamageToPlayer')
    )
      issues.push({
        path: `${path}.toOpponent`,
        message: 'a damaged-opponent restriction requires a combat-damage-to-a-player event',
      });
    if (
      head['firstAttackThisTurn'] !== undefined &&
      (head['firstAttackThisTurn'] !== true || head['when'] !== 'attacks')
    )
      issues.push({
        path: `${path}.firstAttackThisTurn`,
        message: 'a first-attack restriction requires an attacks event',
      });
    if (
      head['firstTapOnYourTurn'] !== undefined &&
      (head['firstTapOnYourTurn'] !== true || head['when'] !== 'becomesTapped')
    )
      issues.push({
        path: `${path}.firstTapOnYourTurn`,
        message: 'a first-tap restriction requires a becomes-tapped event',
      });
    if (
      head['withOtherAttackers'] !== undefined &&
      (head['when'] !== 'attacks' ||
        typeof head['withOtherAttackers'] !== 'number' ||
        !Number.isInteger(head['withOtherAttackers']) ||
        head['withOtherAttackers'] < 1)
    )
      issues.push({
        path: `${path}.withOtherAttackers`,
        message: 'an attacker-count requirement needs an attacks event and a positive count',
      });
    if (
      head['entersWithoutManaSpentToCast'] !== undefined &&
      (head['entersWithoutManaSpentToCast'] !== true || head['when'] !== 'enters')
    )
      issues.push({
        path: `${path}.entersWithoutManaSpentToCast`,
        message: 'uncast or free entry restriction requires an enters event',
      });
    if (head['leavesTo'] !== undefined) {
      const zones = head['leavesTo'];
      if (
        head['when'] !== 'leavesBattlefield' ||
        !Array.isArray(zones) ||
        zones.length === 0 ||
        zones.some((zone) => !LEAVES_TO_ZONES.has(String(zone)))
      )
        issues.push({
          path: `${path}.leavesTo`,
          message: 'destination restriction requires a leaves-the-battlefield event',
        });
    }
    if (head['entersFrom'] !== undefined) {
      const origin = head['entersFrom'];
      const record =
        origin !== null && typeof origin === 'object' && !Array.isArray(origin)
          ? (origin as Record<string, unknown>)
          : undefined;
      if (
        head['when'] !== 'enters' ||
        record === undefined ||
        record['zone'] !== 'graveyard' ||
        (record['graveyardOwner'] !== undefined && record['graveyardOwner'] !== 'you') ||
        (record['orCastFrom'] !== undefined && record['orCastFrom'] !== true) ||
        Object.keys(record).some((key) => !['zone', 'graveyardOwner', 'orCastFrom'].includes(key))
      )
        issues.push({
          path: `${path}.entersFrom`,
          message: 'origin-zone entry restriction requires an enters event and a graveyard origin',
        });
    }
    if (
      head['defendingPlayerIsEventPlayer'] !== undefined &&
      (head['defendingPlayerIsEventPlayer'] !== true ||
        !['attacks', 'attacksUnblocked', 'becomesBlocked'].includes(String(head['when'])))
    )
      issues.push({
        path: `${path}.defendingPlayerIsEventPlayer`,
        message: 'defending player requires an attacks event',
      });
    if (
      head['attackingPlayerIsEventPlayer'] !== undefined &&
      (head['attackingPlayerIsEventPlayer'] !== true ||
        head['when'] !== 'attacks' ||
        head['aggregate'] !== 'byEventPlayer' ||
        head['defendingPlayerIsEventPlayer'] !== undefined)
    )
      issues.push({
        path: `${path}.attackingPlayerIsEventPlayer`,
        message:
          'attacking player binding requires defender-grouped attacks without a defending-player binding',
      });
    if (
      head['subjectControllerIsEventPlayer'] !== undefined &&
      (head['subjectControllerIsEventPlayer'] !== true ||
        ![
          'dies',
          'enters',
          'leavesBattlefield',
          'dealtDamage',
          'becomesUntapped',
          'attacksUnblocked',
        ].includes(head['when'] as string) ||
        (head['subject'] as { kind?: string } | undefined)?.kind !== 'permanent' ||
        // One player attacks at a time, so the group's creatures share a controller.
        (head['aggregate'] !== undefined && head['when'] !== 'attacksUnblocked'))
    )
      issues.push({
        path: `${path}.subjectControllerIsEventPlayer`,
        message:
          "the permanent's controller binding requires a per-permanent dies, enters, leaves or dealt-damage event",
      });
    if (
      head['counter'] !== undefined &&
      (typeof head['counter'] !== 'string' || head['when'] !== 'countersPut')
    )
      issues.push({
        path: `${path}.counter`,
        message: 'a counter kind requires a countersPut event',
      });
    if (
      head['chapter'] !== undefined &&
      (head['when'] !== 'countersPut' ||
        head['counter'] !== 'lore' ||
        (head['subject'] as { kind?: string } | undefined)?.kind !== 'self' ||
        typeof head['chapter'] !== 'number' ||
        !Number.isInteger(head['chapter']) ||
        head['chapter'] < 1)
    )
      issues.push({
        path: `${path}.chapter`,
        message: "a chapter ability is a positive lore-counter crossing of the Saga's own counters",
      });
    if (head['byYou'] !== undefined && (head['byYou'] !== true || head['when'] !== 'countersPut'))
      issues.push({
        path: `${path}.byYou`,
        message: 'a placing player requires a countersPut event',
      });
    if (
      head['forMana'] !== undefined &&
      (head['forMana'] !== true || head['when'] !== 'becomesTapped')
    )
      issues.push({
        path: `${path}.forMana`,
        message: 'tapped for mana requires a becomesTapped event',
      });
    for (const field of ['orYouTargeted', 'orAnyPlayerTargeted', 'orYourSpellTargeted'])
      if (head[field] !== undefined && head['when'] !== 'becomesTargeted')
        issues.push({
          path: `${path}.${field}`,
          message: `${field} requires a becomesTargeted event`,
        });
    for (const [field, expected, event] of [
      ['noncombat', true, 'dealtDamage'],
      ['objectIsDamaged', true, 'dealsCombatDamageToCreature'],
      ['firstTimeThisTurn', true, 'countersPut'],
      ['perCounter', true, 'countersPut'],
      ['firstCrewThisTurn', true, 'becomesCrewed'],
      ['toEnchantedPlayer', true, 'dealsCombatDamageToPlayer'],
      ['damagedBySourceThisTurn', true, 'dies'],
      ['countPlayers', true, 'dealsCombatDamageToPlayer'],
      ['cardFrom', 'library', 'putIntoGraveyardFromAnywhere'],
    ] as const)
      if (
        head[field] !== undefined &&
        (head[field] !== expected ||
          (head['when'] !== event &&
            !(field === 'objectIsDamaged' && head['when'] === 'dealsDamageToCreature')))
      )
        issues.push({
          path: `${path}.${field}`,
          message: `${field} requires a ${event} event`,
        });
    if (
      head['blockerWithoutKeyword'] !== undefined &&
      (typeof head['blockerWithoutKeyword'] !== 'string' || head['when'] !== 'blockedByCreature')
    )
      issues.push({
        path: `${path}.blockerWithoutKeyword`,
        message: 'a keyword the blocker lacks requires a blockedByCreature event',
      });
    if (
      head['opposingKeyword'] !== undefined &&
      (typeof head['opposingKeyword'] !== 'string' ||
        head['objectIsOpposing'] !== true ||
        !['blocks', 'blockedByCreature'].includes(head['when'] as string))
    )
      issues.push({
        path: `${path}.opposingKeyword`,
        message: 'a keyword of the opposing creature requires a block event that names it',
      });
    if (head['oncePerTurn'] !== undefined && head['oncePerTurn'] !== true)
      issues.push({ path: `${path}.oncePerTurn`, message: 'once each turn is a flag' });
  } else if (family === 'cast') {
    if (!['you', 'opponent', 'each', 'enchanted'].includes(head['caster'] as string))
      issues.push({
        path: `${path}.caster`,
        message: 'spell trigger requires an explicit caster scope',
      });
    for (const key of ['filter', 'targetFilter'])
      if (head[key] !== undefined)
        validateExpression('selector', head[key], `${path}.${key}`, issues);
    if (head['firstOfKinds'] !== undefined) {
      const kinds = head['firstOfKinds'];
      if (!Array.isArray(kinds) || kinds.length === 0)
        issues.push({ path: `${path}.firstOfKinds`, message: 'needs at least one kind of spell' });
      else
        kinds.forEach((kind, i) =>
          validateExpression('selector', kind, `${path}.firstOfKinds.${i}`, issues),
        );
    }
    if (
      head['ordinal'] !== undefined &&
      (!Number.isSafeInteger(head['ordinal']) || (head['ordinal'] as number) < 1)
    )
      issues.push({ path: `${path}.ordinal`, message: 'spell ordinal must be a positive integer' });
    if (
      head['castFrom'] !== undefined &&
      !['graveyard', 'notHand', 'hand', 'exile', 'yourGraveyard', 'yourLibrary'].includes(
        head['castFrom'] as string,
      )
    )
      issues.push({ path: `${path}.castFrom`, message: 'unknown spell origin restriction' });
    if (
      head['onlyTarget'] !== undefined &&
      (head['onlyTarget'] !== true || head['targetFilter'] === undefined)
    )
      issues.push({
        path: `${path}.onlyTarget`,
        message: 'an only-target restriction needs the target it describes',
      });
    // A copy is never cast, so it has no origin and no number among the spells cast this turn.
    if (head['sharesCreatureType'] !== undefined && head['sharesCreatureType'] !== true)
      issues.push({
        path: `${path}.sharesCreatureType`,
        message: 'a shared-creature-type restriction can only be true',
      });
    if (
      head['orCopies'] !== undefined &&
      (head['orCopies'] !== true || head['castFrom'] !== undefined || head['ordinal'] !== undefined)
    )
      issues.push({
        path: `${path}.orCopies`,
        message: 'cast or copy must be true, without a spell origin or ordinal',
      });
  } else if (family === 'attackDeclaration') {
    if (
      !['you', 'opponent', 'otherPlayer', 'any', 'enchantedPlayer'].includes(
        head['attacker'] as string,
      )
    )
      issues.push({
        path: `${path}.attacker`,
        message: 'attack trigger requires an attacker scope',
      });
    const attacking = head['attacking'];
    if (attacking !== undefined) {
      const record =
        attacking !== null && typeof attacking === 'object' && !Array.isArray(attacking)
          ? (attacking as Record<string, unknown>)
          : undefined;
      if (
        record === undefined ||
        !['you', 'opponent', 'enchantedPlayer'].includes(record['who'] as string) ||
        typeof record['planeswalkers'] !== 'boolean' ||
        (record['planeswalkersOnly'] !== undefined &&
          (record['planeswalkersOnly'] !== true || record['planeswalkers'] !== true)) ||
        Object.keys(record).some(
          (key) => !['who', 'planeswalkers', 'planeswalkersOnly'].includes(key),
        )
      )
        issues.push({ path: `${path}.attacking`, message: 'attacked-player filter is malformed' });
    }
    if (head['perDefender'] !== undefined && head['perDefender'] !== true)
      issues.push({ path: `${path}.perDefender`, message: 'per-defender grouping is a flag' });
    if (
      head['minAttackers'] !== undefined &&
      (!Number.isSafeInteger(head['minAttackers']) || (head['minAttackers'] as number) < 1)
    )
      issues.push({
        path: `${path}.minAttackers`,
        message: 'attacker count must be a positive integer',
      });
  } else if (family === 'state') {
    validateExpression('condition', head['state'], `${path}.state`, issues);
  } else if (family === 'card') {
    if (!['you', 'each', 'opponent'].includes(head['player'] as string))
      issues.push({
        path: `${path}.player`,
        message: 'card trigger requires a supported player scope',
      });
    if (head['filter'] !== undefined)
      validateExpression('selector', head['filter'], `${path}.filter`, issues);
    if (head['cycled'] !== undefined && head['cycled'] !== true)
      issues.push({ path: `${path}.cycled`, message: 'cycling-only discard is a flag' });
    for (const flag of ['firstCycleThisTurn', 'hasMadness'])
      if (head[flag] !== undefined && head[flag] !== true)
        issues.push({ path: `${path}.${flag}`, message: `${flag} must be true when present` });
  } else if (
    !(
      head['when'] === 'drawsCard' ||
      head['when'] === 'gainsLife' ||
      head['when'] === 'losesLife' ||
      head['when'] === 'playerDealtDamage' ||
      head['when'] === 'playsLand' ||
      head['when'] === 'searchesLibrary' ||
      head['when'] === 'losesGame'
        ? ['you', 'each', 'opponent']
        : head['when'] === 'foretells' ||
            head['when'] === 'paysLife' ||
            head['when'] === 'scries' ||
            head['when'] === 'countersSpell' ||
            head['when'] === 'proliferates' ||
            head['when'] === 'surveils' ||
            head['when'] === 'expends' ||
            head['when'] === 'rollsDice' ||
            head['when'] === 'sourceDealsDamage' ||
            head['when'] === 'fullyUnlocksRoom' ||
            head['when'] === 'putsCounters'
          ? ['you']
          : head['when'] === 'commitsCrime'
            ? ['you', 'opponent']
            : head['when'] === 'activatesAbility'
              ? ['you', 'opponent', 'each']
              : family === 'step' && !['precombatMain'].includes(head['when'] as string)
                ? [
                    'you',
                    'each',
                    'enchanted',
                    // "At the beginning of each opponent's upkeep / end step / combat".
                    ...(head['when'] === 'upkeep' ? ['enchantedController'] : []),
                    ...(head['when'] === 'upkeep' ||
                    head['when'] === 'endStep' ||
                    head['when'] === 'beginningOfCombat'
                      ? ['opponent']
                      : []),
                  ]
                : ['you', 'each']
    ).includes(head['player'] as string)
  )
    issues.push({ path: `${path}.player`, message: 'trigger requires a supported player scope' });
  if (
    head['sourceController'] !== undefined &&
    head['sourceController'] !== 'opponent' &&
    head['sourceController'] !== 'you'
  )
    issues.push({
      path: `${path}.sourceController`,
      message: 'source controller restriction must be opponent or you',
    });
  if (head['noncombat'] !== undefined && head['noncombat'] !== true)
    issues.push({ path: `${path}.noncombat`, message: 'noncombat qualification requires true' });
  if (head['lifePaid'] !== undefined && head['lifePaid'] !== true)
    issues.push({ path: `${path}.lifePaid`, message: 'life paid qualification requires true' });
  if (head['condition'] !== undefined)
    validateExpression('condition', head['condition'], `${path}.condition`, issues);
  if (head['eventCondition'] !== undefined)
    validateExpression('condition', head['eventCondition'], `${path}.eventCondition`, issues);
}
