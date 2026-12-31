import type { ProtectionQuality } from '../cards/continuous-types';
import { dungeonPosition } from '../state/dungeons';
import { isRingBearer, ringTemptationsOf } from '../state/ring';
import { withReadScope } from '../effects/layer-cache';
/**
 * The spectator projection (brief §10.2) and the minimal action log derived from the event
 * stream. This lives in the engine, next to `buildPlayerView`, for one reason: the UI must
 * never re-derive rules. Effective power/toughness, current keywords, and commander tax are
 * all layer-computed (ADR 0007), and only the engine may compute them.
 *
 * Unlike `PlayerView` this hides nothing for anti-cheat reasons — the human is watching, not
 * playing. It still reduces libraries to a count: library ORDER is secret to every player
 * including its owner (brief §7.1), and a spectator screen is readable over a shoulder.
 */

import type {
  BoardGroup,
  CommanderDamageEntry,
  DecisionType,
  GameEvent,
  PlayerBoardState,
  SpectatorCard,
  SpectatorCommander,
  SpectatorLogLine,
  SpectatorPermanent,
  SpectatorSeat,
  SpectatorStackObject,
  SpectatorState,
} from '@mtg/shared';
import { COMMANDER_DAMAGE_LETHAL } from '@mtg/shared';
import { faceDownExileVisibleTo, faceDownPermanentVisibleTo, isExiledFaceDown } from './face-down';
import { computeCharacteristics } from '../effects/continuous';
import { manaSourcesFor, scryfallIdOf } from '../state/queries';
import { copyImageFace, knownHandOf, playerById } from '../state/objects';
import { visibleLibraryTops } from './library-top';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';

/**
 * The board row a permanent sits in, from its computed types (ADR 0032 decision 2): an animated
 * land, or a land creature such as Dryad Arbor, can attack and block, so it groups with creatures.
 */
export function boardGroupOf(types: readonly string[]): BoardGroup {
  if (types.includes('Creature')) return 'creatures';
  if (types.includes('Land')) return 'lands';
  return 'other';
}

const COLOR_NAMES: Record<string, string> = {
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
};

/** "white", "multicolored", "artifacts" or "Demon": what a permanent has protection from. */
function protectionLabel(quality: ProtectionQuality): string {
  return COLOR_NAMES[quality] ?? quality.replace(/^subtype:/, '');
}

function cardView(ctx: GameContext, obj: EngineCardObject): SpectatorCard {
  const def = ctx.defs.get(obj.oracleId);
  return {
    id: obj.id,
    name: obj.name,
    typeLine: obj.typeLine,
    manaCost: obj.manaCost,
    oracleText: obj.oracleText,
    scryfallId: scryfallIdOf(ctx, obj.oracleId),
    owner: obj.ownerId,
    // Off the battlefield a card has its printed characteristics.
    ...(def !== undefined && {
      types: [...def.types],
      supertypes: [...def.supertypes],
      subtypes: [...def.subtypes],
    }),
    isToken: obj.isToken,
    ...(def?.trust === 'provisional' && { provisional: true as const }),
  };
}

function permanentView(ctx: GameContext, perm: EnginePermanent): SpectatorPermanent {
  const chars = computeCharacteristics(ctx, perm);
  const isCreature = chars.types.includes('Creature');
  // eslint-disable-next-line no-restricted-syntax -- a player projection or its redaction table, not a TokenSpec
  return {
    id: perm.id,
    // The spectator projection sees everything; `buildPlayerBoardState` redacts a face-down
    // permanent for everyone but its controller (CR 708.5). An effect that renames a permanent
    // (The Irencrag, Witness Protection) shows on its tile.
    name:
      perm.faceDown === true
        ? (ctx.defs.get(perm.oracleId)?.name ?? perm.name)
        : (chars.name ?? perm.name),
    typeLine: perm.typeLine,
    manaCost: perm.manaCost,
    oracleText: perm.oracleText,
    controller: perm.controllerId,
    tapped: perm.tapped,
    power: isCreature ? chars.power : null,
    toughness: isCreature ? chars.toughness : null,
    damageMarked: perm.damageMarked,
    counters: { ...perm.counters },
    statuses: [...new Set([...perm.statuses, ...(perm.faceDown ? ['faceDown' as const] : [])])],
    summoningSick: perm.summoningSick && isCreature,
    attachedTo: perm.attachedTo,
    attacking: perm.attacking,
    attackingPlaneswalker: perm.attackedPlaneswalkerRemoved ? null : perm.attackingPlaneswalker,
    blocking: perm.blocking,
    ...(perm.alsoBlocking === undefined ? {} : { alsoBlocking: [...perm.alsoBlocking] }),
    blockedBy: [...perm.blockedByOrdered],
    keywords: [
      ...new Set([
        ...chars.keywords,
        ...chars.protectionFrom.map((quality) => `protection from ${protectionLabel(quality)}`),
      ]),
    ],
    isToken: perm.isToken,
    types: [...chars.types],
    supertypes: [...chars.supertypes],
    subtypes: [...chars.subtypes],
    boardGroup: boardGroupOf(chars.types),
    colors: [...chars.colors],
    imageFace: copyImageFace(ctx, perm),
    scryfallId: scryfallIdOf(ctx, perm.oracleId),
    owner: perm.ownerId,
    ...(ctx.defs.get(perm.oracleId)?.trust === 'provisional' && { provisional: true as const }),
    ...(isRingBearer(perm) && { ringBearer: ringTemptationsOf(ctx, perm.controllerId) }),
  };
}

/**
 * Locate a commander by its stable card id, wherever it currently sits.
 *
 * `gone` is a real answer, not a failure: when a player is eliminated their objects leave the
 * game entirely (CR 800.4a), so their commander is in no zone at all.
 */
function commanderZone(ctx: GameContext, player: EnginePlayerState, cardId: string): string {
  if (ctx.state.battlefield.some((p) => p.cardId === cardId)) return 'battlefield';
  if (ctx.state.stack.some((s) => s.card?.cardId === cardId)) return 'stack';
  if (player.commandZone.some((o) => o.cardId === cardId)) return 'command';
  if (player.graveyard.some((o) => o.cardId === cardId)) return 'graveyard';
  if (player.hand.some((o) => o.cardId === cardId)) return 'hand';
  if (player.library.some((o) => o.cardId === cardId)) return 'library';
  if (ctx.state.exile.some((o) => o.cardId === cardId)) return 'exile';
  return player.hasLost ? 'gone' : 'unknown';
}

/**
 * A commander's name must not depend on finding its card in a zone. Scanning zones returned
 * "unknown" the moment the card was not in one — which is exactly what happens to an eliminated
 * player's commander — and the seat panel is labelled from this, so a losing deck lost its name
 * on the screen whose entire purpose is comparing decks. The game config is the durable source.
 */
function commanderName(ctx: GameContext, player: EnginePlayerState, cardId: string): string {
  const declared = player.commanderNames?.[cardId];
  if (declared !== undefined) return declared;

  const zones: EngineCardObject[][] = [
    player.commandZone,
    player.graveyard,
    player.hand,
    player.library,
    ctx.state.exile,
  ];
  for (const zone of zones) {
    const found = zone.find((o) => o.cardId === cardId);
    if (found !== undefined) return found.name;
  }
  const perm = ctx.state.battlefield.find((p) => p.cardId === cardId);
  if (perm !== undefined) return perm.name;
  return ctx.state.stack.find((s) => s.card?.cardId === cardId)?.card?.name ?? 'unknown';
}

function commanderViews(ctx: GameContext, player: EnginePlayerState): SpectatorCommander[] {
  return player.commanderCardIds.map((cardId) => {
    const castCount = player.commanderCastCount[cardId] ?? 0;
    const zoneObject = [
      ...player.commandZone,
      ...player.graveyard,
      ...player.hand,
      ...player.library,
      ...ctx.state.exile,
    ].find((candidate) => candidate.cardId === cardId);
    const permanent = ctx.state.battlefield.find((candidate) => candidate.cardId === cardId);
    const stackObject = ctx.state.stack.find((candidate) => candidate.card?.cardId === cardId);
    const visibleObject = zoneObject ?? permanent ?? stackObject?.card ?? null;
    return {
      cardId,
      objectId: visibleObject?.id ?? null,
      name: commanderName(ctx, player, cardId),
      zone: commanderZone(ctx, player, cardId),
      castCount,
      // Commander tax: an additional {2} for each previous cast from the command zone
      // (brief §5.7). Mirrors `legal.ts`, which is what actually charges it.
      taxGeneric: 2 * castCount,
      scryfallId: visibleObject === null ? null : scryfallIdOf(ctx, visibleObject.oracleId),
      colorIdentity:
        // A player who has left the game took their cards along: the deck keeps its colors.
        visibleObject === null
          ? [...player.commanderColorIdentity]
          : [...(ctx.defs.get(visibleObject.oracleId)?.colorIdentity ?? [])],
      ...(visibleObject !== null &&
        ctx.defs.get(visibleObject.oracleId)?.trust === 'provisional' && {
          provisional: true as const,
        }),
    };
  });
}

/**
 * The 4×4 grid's nonzero cells. `commanderDamageTaken` is keyed by the *source* commander's
 * card id, so the dealing seat is found by looking up which player owns that commander.
 */
function commanderDamage(ctx: GameContext): CommanderDamageEntry[] {
  const ownerOf = new Map<string, EnginePlayerState>();
  for (const player of ctx.state.players) {
    for (const cardId of player.commanderCardIds) ownerOf.set(cardId, player);
  }

  const entries: CommanderDamageEntry[] = [];
  for (const victim of ctx.state.players) {
    for (const [sourceCardId, damage] of Object.entries(victim.commanderDamageTaken)) {
      if (damage <= 0) continue;
      const source = ownerOf.get(sourceCardId);
      if (source === undefined) continue;
      entries.push({
        victimSeat: victim.id,
        sourceSeat: source.id,
        sourceCardId,
        sourceName: commanderName(ctx, source, sourceCardId),
        damage,
        lethal: damage >= COMMANDER_DAMAGE_LETHAL,
        remaining: Math.max(0, COMMANDER_DAMAGE_LETHAL - damage),
      });
    }
  }
  return entries;
}

/** Where the player's venture marker is, when they are in a dungeon (public, CR 309.2b). */
function dungeonOf(player: EnginePlayerState): Pick<SpectatorSeat, 'dungeon'> {
  const at = dungeonPosition(player);
  if (at === undefined) return {};
  return { dungeon: { name: at.dungeon.name, room: at.room.name, text: at.room.text } };
}

function seatView(ctx: GameContext, player: EnginePlayerState): SpectatorSeat {
  const commanders = commanderViews(ctx, player);
  return {
    seat: player.id,
    deckId: player.deckId,
    label: commanders.map((c) => c.name).join(' + ') || player.id,
    life: player.life,
    hand: player.hand.map((c) => cardView(ctx, c)),
    librarySize: player.library.length,
    graveyard: player.graveyard.map((c) => cardView(ctx, c)),
    commanders,
    manaPool: { ...player.manaPool },
    energy: player.energy,
    ...dungeonOf(player),
    poisonCounters: player.poisonCounters,
    counters: { ...(player.counters ?? {}) },
    landsPlayedThisTurn: player.landsPlayedThisTurn,
    mulligansTaken: player.mulligansTaken,
    hasLost: player.hasLost,
    lossReason: player.lossReason,
    yieldingUntilEndOfTurn: player.yieldUntilEndOfTurn === true,
  };
}

/** Build everything the spectator UI needs to draw the current moment of the game. */
export function buildSpectatorState(ctx: GameContext): SpectatorState {
  // Reads only: one layer digest serves every permanent's view (`withReadScope`).
  return withReadScope(ctx, () => spectatorState(ctx));
}

function spectatorState(ctx: GameContext): SpectatorState {
  const s = ctx.state;
  const priorityPlayer =
    s.priorityPlayerIndex === null ? null : (s.turnOrder[s.priorityPlayerIndex] ?? null);

  const stack: SpectatorStackObject[] = s.stack.map((so) => ({
    id: so.id,
    controller: so.controllerId,
    kind: so.kind,
    description: so.description,
    // Stack targets are indexed by slot, so an unchosen mode leaves a hole that would serialize as
    // `null`; the projection carries only the targets actually chosen.
    targets: so.targets.filter((id) => id !== undefined),
    scryfallId: scryfallIdOf(ctx, so.sourceOracleId),
  }));

  return {
    gameId: s.gameId,
    seed: s.seed,
    turnNumber: s.turnNumber,
    activePlayer: s.currentTurnPlayer,
    monarchSeat: s.monarchPlayerId,
    ...(s.initiativePlayerId === undefined ? {} : { initiativeSeat: s.initiativePlayerId }),
    priorityPlayer,
    phase: s.phase,
    step: s.step,
    // Fixed seating order, so an eliminated player's panel stays where it was.
    seats: s.seating
      .map((id) => s.players.find((p) => p.id === id))
      .filter((p): p is EnginePlayerState => p !== undefined)
      .map((p) => seatView(ctx, p)),
    battlefield: s.battlefield.map((perm) => permanentView(ctx, perm)),
    exile: s.exile.map((c) => cardView(ctx, c)),
    stack,
    turnOrder: [...s.turnOrder],
    seating: [...s.seating],
    eliminatedPlayers: [...s.eliminatedPlayers],
    commanderDamage: commanderDamage(ctx),
  };
}

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'] as const;

/** See `PlayerBoardState.viewerMana`. */
function viewerMana(ctx: GameContext, playerId: string): PlayerBoardState['viewerMana'] {
  const pool = playerById(ctx, playerId).manaPool;
  const colors = new Set<string>();
  let units = 0;
  for (const symbol of [...COLOR_ORDER, 'C'] as const) {
    units += pool[symbol];
    if (symbol !== 'C' && pool[symbol] > 0) colors.add(symbol);
  }
  // A permanent with several mana abilities is one source per ability, all sharing its card id,
  // and tapping it activates only one of them: count its largest one, not their sum.
  const bestByCard = new Map<string, number>();
  for (const source of manaSourcesFor(ctx, playerId, false, 'payment', false)) {
    if (source.manaCost !== undefined || source.restriction !== undefined) continue;
    bestByCard.set(
      source.cardId,
      Math.max(bestByCard.get(source.cardId) ?? 0, source.units.length),
    );
    for (const unit of source.units) for (const symbol of unit) colors.add(symbol);
  }
  for (const best of bestByCard.values()) units += best;
  return { units, colors: COLOR_ORDER.filter((color) => colors.has(color)) };
}

/**
 * Active-player browser projection. Build it inside the engine so hidden cards never cross the
 * server/browser boundary and face-down objects are redacted before serialization.
 */
/** Whether another player sees a field of a hidden object as it is, or a redacted value. */
type Disclosure = 'keep' | 'redact';

/**
 * Another player's view of a face-down permanent (CR 708.2): a 2/2 creature with no name, text,
 * mana cost or colors, whose public state (tapped, counters, combat) is still visible. Every
 * projected field is classified, so a new one fails typecheck until it is decided (ADR 0031
 * decision 12); a field the table does not list is dropped.
 */
// eslint-disable-next-line no-restricted-syntax -- a player projection or its redaction table, not a TokenSpec
const FACE_DOWN_PERMANENT_FIELDS = {
  id: 'keep',
  name: 'redact',
  typeLine: 'redact',
  manaCost: 'redact',
  oracleText: 'redact',
  scryfallId: 'redact',
  owner: 'keep',
  imageFace: 'redact',
  controller: 'keep',
  tapped: 'keep',
  power: 'keep',
  toughness: 'keep',
  damageMarked: 'keep',
  counters: 'keep',
  statuses: 'keep',
  summoningSick: 'keep',
  attachedTo: 'keep',
  attacking: 'keep',
  attackingPlaneswalker: 'keep',
  blocking: 'keep',
  alsoBlocking: 'keep',
  blockedBy: 'keep',
  keywords: 'keep',
  isToken: 'redact',
  types: 'redact',
  supertypes: 'redact',
  subtypes: 'redact',
  boardGroup: 'redact',
  colors: 'redact',
  provisional: 'redact',
  // Which creature is a Ring-bearer is public, face down or not (CR 701.54).
  ringBearer: 'keep',
} satisfies Record<keyof SpectatorPermanent, Disclosure>;

/** Another player's view of a card exiled face down: whose it is, and nothing about it. */
const FACE_DOWN_CARD_FIELDS = {
  id: 'keep',
  name: 'redact',
  typeLine: 'redact',
  manaCost: 'redact',
  oracleText: 'redact',
  scryfallId: 'redact',
  owner: 'keep',
  types: 'redact',
  supertypes: 'redact',
  subtypes: 'redact',
  isToken: 'redact',
  provisional: 'redact',
} satisfies Record<keyof SpectatorCard, Disclosure>;

/** Another player's view of a commander in a hidden zone: its public identity and tax only. */
const HIDDEN_COMMANDER_FIELDS = {
  cardId: 'keep',
  objectId: 'redact',
  name: 'keep',
  zone: 'redact',
  castCount: 'keep',
  taxGeneric: 'keep',
  scryfallId: 'redact',
  colorIdentity: 'keep',
  // A commander's identity is public (CR 903.3), and so is the trust tier of its rules.
  provisional: 'keep',
} satisfies Record<keyof SpectatorCommander, Disclosure>;

function disclose<T extends object>(
  value: T,
  fields: Record<keyof T, Disclosure>,
  redacted: Partial<T>,
): T {
  const out: Partial<T> = { ...redacted };
  for (const field of Object.keys(fields) as (keyof T)[]) {
    if (fields[field] === 'keep' && field in value) out[field] = value[field];
  }
  return out as T;
}

/** The redaction tables, for the test that every key a real projection carries is classified. */
export const PLAYER_BOARD_DISCLOSURE = {
  faceDownPermanent: FACE_DOWN_PERMANENT_FIELDS,
  faceDownCard: FACE_DOWN_CARD_FIELDS,
  hiddenCommander: HIDDEN_COMMANDER_FIELDS,
} as const;

/** Is a commander somewhere only its owner may look: a hand, a library, or face down? */
function commanderHidden(ctx: GameContext, commander: SpectatorCommander): boolean {
  if (commander.zone === 'hand' || commander.zone === 'library') return true;
  const permanent = ctx.state.battlefield.find((p) => p.cardId === commander.cardId);
  if (permanent?.faceDown === true) return true;
  const exiled = ctx.state.exile.find((card) => card.cardId === commander.cardId);
  return isExiledFaceDown(exiled);
}

/** What `playerId` still knows of other hands, as a field only when there is any. */
function knownHandsField(ctx: GameContext, playerId: string): Pick<PlayerBoardState, 'knownHands'> {
  const viewer = ctx.state.players.find((player) => player.id === playerId);
  if (viewer === undefined) return {};
  const knownHands = ctx.state.players.flatMap((owner) => {
    const cards = knownHandOf(ctx, viewer, owner);
    return cards.length === 0
      ? []
      : [{ player: owner.id, cards: cards.map((card) => cardView(ctx, card)) }];
  });
  return knownHands.length === 0 ? {} : { knownHands };
}

export function buildPlayerBoardState(ctx: GameContext, playerId: string): PlayerBoardState {
  const spectator = buildSpectatorState(ctx);
  // eslint-disable-next-line no-restricted-syntax -- a player projection or its redaction table, not a TokenSpec
  return {
    ...spectator,
    viewerSeat: playerId,
    viewerMana: viewerMana(ctx, playerId),
    revealedLibraryTops: visibleLibraryTops(ctx, playerId).map(({ player, card }) => ({
      player,
      card: cardView(ctx, card),
    })),
    ...knownHandsField(ctx, playerId),
    seats: spectator.seats.map((seat) => {
      const own = seat.seat === playerId;
      return {
        ...seat,
        handSize: seat.hand.length,
        hand: own ? seat.hand : null,
        // Another seat's yield is its own intent, not game state the table can see.
        yieldingUntilEndOfTurn: own && seat.yieldingUntilEndOfTurn,
        commanders: own
          ? seat.commanders
          : seat.commanders.map((commander) =>
              commanderHidden(ctx, commander)
                ? disclose(commander, HIDDEN_COMMANDER_FIELDS, {
                    zone: 'hidden',
                    objectId: null,
                    scryfallId: null,
                  })
                : commander,
            ),
      };
    }),
    battlefield: spectator.battlefield.map((permanent) =>
      !permanent.statuses.includes('faceDown') ||
      faceDownPermanentVisibleTo(ctx, permanent, playerId)
        ? permanent
        : // eslint-disable-next-line no-restricted-syntax -- a player projection or its redaction table, not a TokenSpec
          disclose(permanent, FACE_DOWN_PERMANENT_FIELDS, {
            name: 'Face-down permanent',
            typeLine: 'Creature',
            manaCost: null,
            oracleText: '',
            scryfallId: null,
            isToken: false,
            // A face-down permanent is a plain 2/2 Creature with no subtypes (CR 708.2).
            types: ['Creature'],
            supertypes: [],
            subtypes: [],
            boardGroup: 'creatures',
            colors: [],
          }),
    ),
    exile: spectator.exile.map((card) => {
      const engineCard = ctx.state.exile.find((candidate) => candidate.id === card.id);
      if (!isExiledFaceDown(engineCard) || faceDownExileVisibleTo(engineCard!, playerId))
        return card;
      return disclose(card, FACE_DOWN_CARD_FIELDS, {
        name: 'Face-down card',
        typeLine: '',
        manaCost: null,
        oracleText: '',
        scryfallId: null,
      });
    }),
  };
}

// ── The spectator action log (brief §10.2) ──────────────────────────────────────────────────

function str(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' ? value : null;
}

/**
 * What did something, by name. An ability on the stack is called "Blood Rites — {1}{R}, Sacrifice
 * a creature: …", and the line that says it was put there already quotes the text.
 */
function sourceName(payload: Record<string, unknown>, key: string): string | null {
  const label = str(payload, key);
  // "Llanowar Elves — ward—{2}" is short, and is the reason a spell was countered.
  if (label === null || label.includes(' — ward')) return label;
  const name = label.split(' — ')[0]!;
  return name === 'Delayed Trigger' ? 'a delayed trigger' : name;
}

function num(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key];
  return typeof value === 'number' ? value : null;
}

/**
 * The spectator log is *minimal* (brief §10.2) — it is not the debug log (§13) and it never
 * carries AI reasoning (§7.3, §15). Events not listed here are deliberately dropped rather
 * than rendered generically: an unfiltered dump of every SBA check and priority pass is what
 * the debug panel is for, and it would bury the five lines a human actually reads per turn.
 *
 * Returns `null` for an event that produces no spectator line.
 */
export function formatSpectatorLine(event: GameEvent): SpectatorLogLine | null {
  const p = event.payload;
  const base = { sequence: event.sequence, turn: event.turn, actorSeat: event.actorSeat };

  switch (event.type) {
    case 'turnBegin':
      return { ...base, text: `— turn ${event.turn} — ${event.actorSeat ?? ''}`, emphasis: 'turn' };

    case 'decision': {
      // The chosen action's own description is already written for a human ("Cast Giant
      // Growth targeting Llanowar Elves"), so the log reads as the player's action.
      const description = str(p, 'description');
      if (description === null) return null;
      // A combat-damage division is narrated by the `damageAssignmentDivision` event, which
      // records the division the engine actually applied (after validating the response).
      if (str(p, 'decisionType') === 'assignCombatDamage') return null;
      // Configuration is followed by one authoritative cast event, including forced choices.
      if (str(p, 'actionType') === 'castFree') return null;
      // Passing priority is the overwhelming majority of decisions and says nothing.
      if (/^pass\b/i.test(description)) return null;
      // A land play is announced twice — "Play Swamp" here and "plays Swamp" from the
      // `playLand` event that follows. Keep the second: it reads as narration like the rest of
      // the log, and it is emitted on the far side of the zone change, so seeking to it shows
      // the land on the battlefield. `Play ` is `legal.ts`'s land-play action, and only that.
      if (/^Play\s/.test(description)) return null;
      return { ...base, text: description };
    }

    case 'permanentChoice':
      return {
        ...base,
        text: `${sourceName(p, 'source') ?? 'An ability'}: chooses ${str(p, 'name') ?? 'no permanent'}`,
      };

    // A die roll's result is public (CR 706.2).
    case 'dieRolled':
      return {
        ...base,
        text: `${sourceName(p, 'source') ?? 'An ability'}: rolls a d${num(p, 'sides') ?? '?'} and gets ${num(p, 'result') ?? '?'}${p['ignored'] === true ? ' (ignored)' : ''}`,
      };

    case 'searchTaxPaid':
      return {
        ...base,
        text: `${str(p, 'player') ?? 'A player'} pays to search despite ${sourceName(p, 'name') ?? 'a permanent'} this turn`,
      };

    case 'noMaximumHandSize':
      return {
        ...base,
        text: `${sourceName(p, 'source') ?? 'An ability'}: has no maximum hand size for the rest of the game`,
      };

    // A council vote names a battlefield permanent, so it is public like every other board fact —
    // and the log says who voted for what, not just that someone voted.
    case 'vote':
      return {
        ...base,
        text: `${sourceName(p, 'source') ?? 'An ability'}: ${str(p, 'voter') ?? 'a player'} votes for ${str(p, 'name') ?? 'a permanent'}`,
      };

    case 'castSpell':
      return p['duringResolution'] === true
        ? { ...base, text: `casts ${str(p, 'name') ?? 'a spell'} without paying its mana cost` }
        : null;

    case 'playLand':
      return { ...base, text: `plays ${str(p, 'name') ?? 'a land'}` };

    case 'damageAssignmentDivision': {
      const assignments = Array.isArray(p['assignments'])
        ? (p['assignments'] as unknown[]).filter(
            (entry): entry is { target: string; amount: number } =>
              typeof entry === 'object' &&
              entry !== null &&
              typeof (entry as { target?: unknown }).target === 'string' &&
              typeof (entry as { amount?: unknown }).amount === 'number',
          )
        : [];
      if (assignments.length === 0) return null;
      const parts = assignments.map((entry) => `${entry.amount} to ${entry.target}`);
      return {
        ...base,
        text: `${str(p, 'attacker') ?? 'An attacker'} divides its combat damage: ${parts.join(', ')}`,
      };
    }

    case 'resolved':
      return { ...base, text: `${str(p, 'description') ?? 'spell'} resolves` };

    case 'suspended':
      return {
        ...base,
        text: `suspends ${str(p, 'name') ?? 'a card'} with ${num(p, 'counters') ?? 0} time counters`,
      };
    case 'suspendTimeCounterRemoved':
      return {
        ...base,
        text: `removes a time counter from ${str(p, 'name') ?? 'a suspended card'} (${num(p, 'counters') ?? 0} left)`,
      };
    case 'suspendTimeCounterAdded':
      return {
        ...base,
        text: `puts a time counter on ${str(p, 'name') ?? 'a suspended card'} (${num(p, 'counters') ?? 0} now)`,
      };
    // CR 731.1: day and night are designations of the game, not of a player.
    case 'dayNight':
      return { ...base, text: `It becomes ${str(p, 'now') ?? 'day'}` };
    case 'suspected':
      return {
        ...base,
        text: `${str(p, 'target') ?? 'A creature'} is suspected: it has menace and can't block`,
      };
    case 'combatDamageShield':
      return {
        ...base,
        text: `Combat damage that would be dealt to ${str(p, 'player') ?? 'the player'} is prevented this combat`,
      };
    case 'planarEvent':
      return {
        ...base,
        text:
          p['event'] === 'planeswalk'
            ? 'Planeswalk: nothing happens, as this game has no planar deck'
            : 'Chaos ensues: nothing happens, as this game has no planar deck',
      };
    case 'mustBeBlocked':
      return {
        ...base,
        text: `${str(p, 'target') ?? 'A creature'} must be blocked this turn if able`,
      };
    case 'mustBlock':
      return {
        ...base,
        text: `${str(p, 'target') ?? 'A creature'} must block ${str(p, 'attacker') ?? 'an attacker'} this combat if able`,
      };
    case 'blockChoice':
      return {
        ...base,
        text: `chooses which creatures block this combat (${sourceName(p, 'source') ?? 'an effect'})`,
      };
    case 'foretold':
      return { ...base, text: 'foretells a card' };

    // CR 700.13: targeting an opponent or what they control or own is a crime.
    case 'crime':
      return { ...base, text: 'commits a crime' };

    case 'turnEndedEarly':
      return { ...base, text: `ends the turn (${sourceName(p, 'source') ?? 'an effect'})` };

    // Time Warp: the log names who gets the turn, which may not be the caster.
    case 'extraTurn':
      return {
        ...base,
        text: `will take an extra turn after this one (${sourceName(p, 'source') ?? 'an effect'})`,
      };

    // "Skips their next untap step" (Yosei), as the effect resolves and as it applies.
    case 'willSkip':
    case 'skipped': {
      const part = { untapStep: 'untap step', combatPhase: 'combat phase', turn: 'turn' }[
        str(p, 'part') as 'untapStep' | 'combatPhase' | 'turn'
      ];
      const count = typeof p['count'] === 'number' ? p['count'] : 1;
      if (event.type === 'skipped') return { ...base, text: `skips their ${part}` };
      return {
        ...base,
        text: `will skip their next ${count === 1 ? part : `${count} ${part}s`} (${sourceName(p, 'source') ?? 'an effect'})`,
      };
    }

    // "You lose the game" from an effect (Final Fortune's end step, an unpaid Pact).
    case 'loseGame':
      return { ...base, text: `loses the game (${sourceName(p, 'source') ?? 'an effect'})` };

    case 'manaAbilityActivated':
      return {
        ...base,
        text: `adds ${str(p, 'mana') ?? 'mana'} with ${str(p, 'name') ?? 'a permanent'}`,
      };

    case 'turnedFaceUp':
      return { ...base, text: `turns ${str(p, 'name') ?? 'a permanent'} face up` };

    case 'spellCopied':
      return { ...base, text: `copies ${str(p, 'name') ?? 'a spell'}` };

    case 'counterSpell':
      return {
        ...base,
        text: `${str(p, 'countered') ?? 'spell'} is countered by ${sourceName(p, 'by') ?? 'an effect'}`,
      };

    case 'fizzle':
      return {
        ...base,
        text: `${str(p, 'description') ?? 'spell'} fizzles — all targets illegal`,
      };

    case 'attackersDeclared': {
      const count = num(p, 'count') ?? 0;
      if (count === 0) return null;
      return { ...base, text: `attacks with ${count} creature${count === 1 ? '' : 's'}` };
    }

    case 'combatDamageStep': {
      const assignments = num(p, 'assignments') ?? 0;
      if (assignments === 0) return null;
      return { ...base, text: `combat damage (${str(p, 'step') ?? 'normal'})` };
    }

    case 'damage': {
      const amount = num(p, 'amount');
      if (amount === null) return null;
      const source = sourceName(p, 'source') ?? 'a source';
      const target = str(p, 'target') ?? 'a permanent';
      const commander = p['commanderDamage'] === true ? ' (commander damage)' : '';
      return { ...base, text: `${source} deals ${amount} to ${target}${commander}` };
    }

    case 'lifeGain':
      return { ...base, text: `gains ${num(p, 'amount') ?? 0} life` };

    case 'unlessPaid':
      return {
        ...base,
        text: `pays ${str(p, 'cost') ?? 'the cost'} for ${sourceName(p, 'source') ?? 'an effect'}`,
      };

    case 'unlessNotPaid':
      return {
        ...base,
        text: `${p['reason'] === 'unable' ? "can't pay" : "doesn't pay"} ${str(p, 'cost') ?? 'the cost'} for ${sourceName(p, 'source') ?? 'an effect'}`,
      };

    case 'draw':
      return {
        ...base,
        text: `draws ${str(p, 'name') ?? 'a card'}${sourceName(p, 'source') == null ? '' : ` (${sourceName(p, 'source')})`}`,
      };

    case 'discard':
      return { ...base, text: `discards ${str(p, 'name') ?? 'a card'}` };

    case 'mill':
      return { ...base, text: `mills ${str(p, 'name') ?? 'a card'}` };

    case 'scry':
      return { ...base, text: `scries ${num(p, 'looked') ?? 0}` };

    case 'ringTempts': {
      const bearer = str(p, 'ringBearer');
      return {
        ...base,
        text: `is tempted by the Ring (${num(p, 'times') ?? 1} time${num(p, 'times') === 1 ? '' : 's'})${bearer === null ? '' : `; ${bearer} is the Ring-bearer`}`,
      };
    }

    case 'ventured':
      return {
        ...base,
        text: `ventures into ${str(p, 'room') ?? 'a room'} (${str(p, 'dungeon') ?? 'a dungeon'})`,
      };

    case 'dungeonCompleted':
      return { ...base, text: `completes ${str(p, 'dungeon') ?? 'a dungeon'}` };

    case 'initiative':
      return { ...base, text: 'takes the initiative' };

    case 'surveil':
      return { ...base, text: `surveils ${num(p, 'looked') ?? 0}` };

    // Only an explicitly revealed search result is narrated: CR 701.16a makes it public, while an
    // unrevealed find bound for a hidden zone must stay private to the searcher.
    case 'searchFound':
    case 'revealCard':
      return p['revealed'] === true
        ? { ...base, text: `reveals ${str(p, 'name') ?? 'a card'}` }
        : null;
    // The look is private (CR 402.3): the log says it happened and how many cards, never which.
    case 'lookAtHand': {
      const count = num(p, 'count') ?? 0;
      return {
        ...base,
        text: `looks at ${str(p, 'target') ?? 'a player'}'s hand (${count} card${count === 1 ? '' : 's'})`,
      };
    }
    case 'lookAtLibraryTop':
      return {
        ...base,
        text: `looks at the top card of ${str(p, 'target') ?? 'a player'}'s library`,
      };
    case 'nextSpellHasPaymentAid':
      return {
        ...base,
        text: `the next spell they cast this turn has ${str(p, 'aid') ?? 'an aid'}`,
      };
    case 'damageRedirected':
      return {
        ...base,
        text: `${num(p, 'amount') ?? 0} damage from ${sourceName(p, 'source') ?? 'a source'} to ${str(p, 'from') ?? 'a player'} is dealt to ${str(p, 'target') ?? 'a creature'} instead`,
      };
    case 'damageWillBeRedirected':
      return {
        ...base,
        text: `damage this turn is dealt to ${str(p, 'target') ?? 'a creature'} instead`,
      };
    case 'lifeBid':
      return { ...base, text: `bids ${num(p, 'amount') ?? 0} life` };
    case 'cardNamed':
      return { ...base, text: `names ${str(p, 'name') ?? 'a card'}` };
    case 'enlisted':
      return {
        ...base,
        text: `taps ${str(p, 'tapped') ?? 'a creature'}, enlisted by ${str(p, 'creature') ?? 'an attacker'}`,
      };
    case 'choosesVotes':
      return { ...base, text: 'chooses how each player votes this turn' };
    case 'attackersLimited':
      return { ...base, text: 'limits who can attack them until their next turn' };
    case 'revealHandNoEligible':
      return {
        ...base,
        text: `finds no eligible card in ${str(p, 'target') ?? 'the'}${str(p, 'target') === undefined ? '' : "'s"} revealed hand to discard`,
      };
    case 'returnSpell':
      return { ...base, text: `${str(p, 'name') ?? 'a spell'} returns to its owner's hand` };
    case 'lifeLoss':
      return { ...base, text: `loses ${num(p, 'amount') ?? 0} life` };

    case 'sbaCreatureDies':
      return { ...base, text: `${str(p, 'name') ?? 'a creature'} dies` };

    case 'destroy':
      return {
        ...base,
        text: `${str(p, 'target') ?? 'a permanent'} is destroyed by ${sourceName(p, 'source') ?? 'an effect'}`,
      };

    case 'regenerated':
      return {
        ...base,
        text: `${str(p, 'permanent') ?? 'a permanent'} regenerates instead of being destroyed`,
      };

    case 'sacrifice':
      return { ...base, text: `sacrifices ${str(p, 'name') ?? 'a permanent'}` };

    case 'exile':
      return {
        ...base,
        text: `${str(p, 'target') ?? 'a card'} is exiled by ${sourceName(p, 'source') ?? 'an effect'}`,
      };

    case 'sbaLegendRule':
      return { ...base, text: `legend rule — keeps one ${str(p, 'name') ?? 'legend'}` };

    case 'commanderToCommandZone':
      return {
        ...base,
        text: `${str(p, 'name') ?? 'commander'} goes to the command zone from ${str(p, 'from') ?? 'play'}`,
      };

    // Mulligan number, not resulting hand size: London draws a fresh 7 every time and bottoms
    // on the keep, so "mulligans to 6" would be wrong until the bottoming actually happens.
    case 'mulligan':
      return { ...base, text: `takes mulligan #${num(p, 'number') ?? 1}` };

    case 'playerEliminated':
      return {
        ...base,
        text: `${event.actorSeat ?? 'a player'} is eliminated — ${str(p, 'reason') ?? 'unknown'}`,
        emphasis: 'elimination',
      };

    case 'engineHalt':
      return {
        ...base,
        text: `ENGINE HALT — ${str(p, 'reason') ?? 'unknown'}`,
        emphasis: 'warning',
      };

    case 'conceded':
      return {
        ...base,
        text:
          p['reason'] === 'timeLimit'
            ? 'the table reached its time limit — the game is a draw'
            : 'every player at the table is away — the game is a draw',
        emphasis: 'warning',
      };

    // H1: a card playing by a machine-checked patch nobody has reviewed yet.
    case 'provisionalCardUsed':
      return {
        ...base,
        text: `${str(p, 'name') ?? 'a card'} is provisional: its rules were machine-checked but not yet reviewed`,
        emphasis: 'warning',
      };

    case 'gameOver':
      return {
        ...base,
        text: `game over — winner ${str(p, 'winner') ?? '(none)'}`,
        emphasis: 'elimination',
      };

    default:
      return null;
  }
}

/** Convenience: format a run of events, dropping the ones with no spectator meaning. */
export function formatSpectatorLog(events: readonly GameEvent[]): SpectatorLogLine[] {
  const lines: SpectatorLogLine[] = [];
  for (const event of events) {
    const line = formatSpectatorLine(event);
    if (line !== null) lines.push(line);
  }
  return lines;
}

/**
 * Whether another seat's decision line reaches a player (ADR 0031 decision 12). Every decision
 * type is classified, so a new one fails typecheck until it is decided; a type this table does
 * not know is withheld.
 */
const DECISION_VISIBLE_TO_OTHERS = {
  priority: true,
  mulligan: false,
  bottomCards: false,
  declareAttackers: true,
  declareBlockers: true,
  chooseTargets: true,
  chooseModes: true,
  chooseX: true,
  orderTriggers: true,
  optionalTrigger: true,
  commanderReplacement: true,
  legendRule: true,
  assignCombatDamage: true,
  general: false,
} satisfies Record<DecisionType, boolean>;

/**
 * Event types only their own seat sees: another seat's draws and library manipulation reveal
 * hidden information, and a cancelled yield reveals a seat's intent. Their public consequences
 * (discard, mill) are still narrated by later events.
 */
const PRIVATE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'draw',
  'scry',
  'surveil',
  'yieldCancelled',
]);

/** What a player reads in place of the engine's own halt reason. */
export const PLAYER_HALT_TEXT = 'The rules engine could not continue this game.';

/**
 * Hidden-information-safe live log. Private bottoming and catch-all card choices made by
 * another seat are omitted; their public consequences are still narrated by later events.
 */
export function formatPlayerLog(
  events: readonly GameEvent[],
  playerId: string,
): SpectatorLogLine[] {
  return formatSpectatorLog(
    events
      .map((event) => {
        // The raw halt reason names engine internals; a player reads a fixed text.
        if (event.type === 'engineHalt') return { ...event, payload: { reason: PLAYER_HALT_TEXT } };
        // Another seat's hidden-information action (a face-down cast) reads as its public
        // description, never its card's name.
        const publicDescription = event.payload['publicDescription'];
        if (
          event.type !== 'decision' ||
          event.actorSeat === playerId ||
          typeof publicDescription !== 'string'
        ) {
          return event;
        }
        return { ...event, payload: { ...event.payload, description: publicDescription } };
      })
      .filter((event) => {
        if (event.actorSeat === playerId) return true;
        if (PRIVATE_EVENT_TYPES.has(event.type)) return false;
        if (event.type !== 'decision') return true;
        const decisionType = event.payload['decisionType'];
        return (
          typeof decisionType === 'string' &&
          Object.hasOwn(DECISION_VISIBLE_TO_OTHERS, decisionType) &&
          DECISION_VISIBLE_TO_OTHERS[decisionType as DecisionType]
        );
      }),
  );
}
