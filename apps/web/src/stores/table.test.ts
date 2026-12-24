/**
 * The table store (plan M6 task 2) over a fake socket: table frames stay here, game frames reach
 * the game store, the game store's answers go out on the table socket, the seat token is kept
 * per table and resumed on every reconnect, and a takeover, a version mismatch or a closed table
 * stops reconnecting.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { PROTOCOL_VERSION } from '@mtg/shared';
import { useGameStore } from './game';
import { useTableStore, type TableSocketLike } from './table';

class FakeSocket implements TableSocketLike {
  readonly sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
  closed = false;
  private openListener: () => void = () => undefined;
  private messageListener: (text: string) => void = () => undefined;
  private closeListener: () => void = () => undefined;
  constructor(readonly url: string) {}
  send(text: string): void {
    this.sent.push(JSON.parse(text) as { type: string; payload: Record<string, unknown> });
  }
  close(): void {
    this.closed = true;
    this.closeListener();
  }
  onOpen(listener: () => void): void {
    this.openListener = listener;
  }
  onMessage(listener: (text: string) => void): void {
    this.messageListener = listener;
  }
  onClose(listener: () => void): void {
    this.closeListener = listener;
  }
  open(): void {
    this.openListener();
  }
  deliver(message: object): void {
    this.messageListener(JSON.stringify(message));
  }
  drop(): void {
    this.closeListener();
  }
}

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
  removeItem: (key: string) => memory.delete(key),
});
vi.stubGlobal('window', {
  location: {
    protocol: 'https:',
    host: 'tables.example.com',
    origin: 'https://tables.example.com',
  },
});

let sockets: FakeSocket[] = [];
let now = 1_000;
const missingTables = new Set<string>();

function setup() {
  setActivePinia(createPinia());
  sockets = [];
  const table = useTableStore();
  table.configure({
    factory: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    now: () => now,
    hasNoTable: (id) => Promise.resolve(missingTables.has(id)),
  });
  return { table, game: useGameStore() };
}

const tableState = (you: Record<string, unknown>, phase = 'open') => ({
  type: 'tableState',
  payload: {
    tableId: 't1',
    phase,
    seats: [
      { seat: 'P1', controller: 'human', displayName: 'Ann', connected: true },
      { seat: 'P2', controller: 'bot', displayName: null, connected: false },
    ],
    canStart: false,
    startBlockers: [],
    insecureLan: true,
    clock: 'relaxed',
    you: { displayName: 'Ann', seat: null, claim: null, isHost: false, ...you },
  },
});

beforeEach(() => {
  memory.clear();
  missingTables.clear();
  vi.useRealTimers();
});

describe('table store', () => {
  it("opens the table's socket on the page's origin and joins with the invite", () => {
    const { table } = setup();
    table.open('t1');
    expect(sockets[0]?.url).toBe('wss://tables.example.com/tables/t1/ws');
    sockets[0]!.open();
    table.join('inv-1', 'Ann');
    expect(sockets[0]!.sent.at(-1)).toEqual({
      type: 'joinTable',
      payload: {
        inviteCode: 'inv-1',
        displayName: 'Ann',
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
      },
    });
  });

  it('keeps the seat token per table and resumes it, on this socket and the next', () => {
    const { table } = setup();
    table.open('t1');
    const first = sockets[0]!;
    first.open();
    first.deliver({ type: 'seatGranted', payload: { seat: 'P1', seatToken: 'tok-1' } });
    expect(memory.get('mtg-table-seat:t1')).toBe('tok-1');
    expect(first.sent.at(-1)).toMatchObject({
      type: 'resumeSeat',
      payload: { seatToken: 'tok-1', protocolVersion: PROTOCOL_VERSION },
    });
    // A new store (a reloaded page) finds the token and resumes on connect.
    const reloaded = setup().table;
    reloaded.open('t1');
    sockets[0]!.open();
    expect(sockets[0]!.sent[0]).toMatchObject({
      type: 'resumeSeat',
      payload: { seatToken: 'tok-1' },
    });
  });

  it('reconnects with backoff after a drop, and resumes the seat', () => {
    vi.useFakeTimers();
    const { table } = setup();
    memory.set('mtg-table-seat:t1', 'tok-9');
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.drop();
    expect(table.connection).toBe('closed');
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(sockets[1]!.sent[0]).toMatchObject({
      type: 'resumeSeat',
      payload: { seatToken: 'tok-9' },
    });
  });

  it('stops trying once the server says there is no such table', async () => {
    vi.useFakeTimers();
    missingTables.add('t1');
    const { table } = setup();
    table.open('t1');
    sockets[0]!.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(table.stopped).toBe('noSuchTable');
    expect(sockets).toHaveLength(1);
    // Another table is not affected.
    table.open('t2');
    expect(table.stopped).toBeNull();
    expect(sockets).toHaveLength(2);
  });

  it('keeps trying a table it cannot reach, and says so after three attempts', async () => {
    vi.useFakeTimers();
    const { table } = setup();
    table.open('t1');
    sockets[0]!.drop();
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[1]!.drop();
    expect(table.unreachable).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    sockets[2]!.drop();
    expect(table.unreachable).toBe(true);
    await vi.advanceTimersByTimeAsync(4_000);
    sockets[3]!.open();
    expect(table.unreachable).toBe(false);
    expect(table.stopped).toBeNull();
  });

  it('reopens the same table after leaving its page', () => {
    const { table } = setup();
    table.open('t1');
    sockets[0]!.open();
    table.close();
    table.open('t1');
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(table.connection).toBe('open');
    expect(table.stopped).toBeNull();
  });

  it('closes the old transport before switching tables and ignores its late frames', () => {
    const { table, game } = setup();
    table.open('t1');
    const old = sockets[0]!;
    old.open();
    memory.set('mtg-table-seat:t2', 'second-seat');
    table.open('t2');
    expect(old.closed).toBe(true);
    expect(sockets[1]?.url).toBe('wss://tables.example.com/tables/t2/ws');
    old.deliver({ type: 'seatGranted', payload: { seat: 'P1', seatToken: 'old-seat' } });
    expect(table.seatToken).toBe('second-seat');
    sockets[1]!.open();
    game.cancelYield();
    expect(sockets[1]!.sent.at(-1)?.type).toBe('cancelYield');
    expect(old.sent).toEqual([]);
  });

  it('forgets a revoked seat token while keeping the host role', () => {
    const { table } = setup();
    memory.set('mtg-table-host:t1', 'host');
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.deliver({ type: 'seatGranted', payload: { seat: 'P1', seatToken: 'tok' } });
    sockets[0]!.deliver(tableState({ seat: 'P1', isHost: true }));
    sockets[0]!.deliver(tableState({ seat: null, isHost: true }));
    expect(table.seatToken).toBeNull();
    expect(memory.has('mtg-table-seat:t1')).toBe(false);
    expect(table.hostToken).toBe('host');
    expect(memory.get('mtg-table-host:t1')).toBe('host');
  });

  it('retains the seat token through host authentication on a new connection', () => {
    vi.useFakeTimers();
    const { table } = setup();
    memory.set('mtg-table-host:t1', 'host');
    memory.set('mtg-table-seat:t1', 'tok');
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.deliver(tableState({ seat: 'P1', isHost: true }));
    sockets[0]!.drop();
    vi.advanceTimersByTime(1_000);
    sockets[1]!.open();
    // hostAuth is answered before resumeSeat, on a new socket that does not yet hold a seat.
    sockets[1]!.deliver(tableState({ seat: null, isHost: true }));
    sockets[1]!.deliver(tableState({ seat: 'P1', isHost: true }));
    expect(table.seatToken).toBe('tok');
    expect(memory.get('mtg-table-seat:t1')).toBe('tok');
  });

  it('drops a seat token the server refuses on resume, keeping the host token', () => {
    const { table } = setup();
    memory.set('mtg-table-host:t1', 'host');
    memory.set('mtg-table-seat:t1', 'stale');
    table.open('t1');
    sockets[0]!.open();
    // The host token is accepted (tableState holds the host role); only the seat token is refused.
    sockets[0]!.deliver(tableState({ displayName: null, isHost: true }));
    sockets[0]!.deliver({ type: 'error', payload: { message: 'That token is not valid.' } });
    expect(table.seatToken).toBeNull();
    expect(memory.has('mtg-table-seat:t1')).toBe(false);
    expect(table.hostToken).toBe('host');
    expect(memory.get('mtg-table-host:t1')).toBe('host');
    expect(table.errors).toEqual([]);
  });

  it('reads the first bad-token refusal as the host token when both were sent', () => {
    const { table } = setup();
    memory.set('mtg-table-host:t1', 'old-host');
    memory.set('mtg-table-seat:t1', 'tok');
    table.open('t1');
    sockets[0]!.open();
    // hostAuth is refused first; the seat token's answer is still to come.
    sockets[0]!.deliver({ type: 'error', payload: { message: 'That token is not valid.' } });
    expect(table.seatToken).toBe('tok');
    sockets[0]!.deliver(tableState({ seat: 'P1' }));
    expect(table.seatToken).toBe('tok');
  });

  it('ignores a bad-token refusal when no stored token awaits an answer', () => {
    const { table } = setup();
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.deliver({ type: 'error', payload: { message: 'That token is not valid.' } });
    expect(table.errors).toEqual(['That token is not valid.']);
  });

  it('rejoins the lobby after reconnecting before a seat was approved', () => {
    vi.useFakeTimers();
    const { table } = setup();
    table.open('t1');
    sockets[0]!.open();
    table.join('invite', 'Ann');
    sockets[0]!.deliver(tableState({ seat: null }));
    sockets[0]!.drop();
    vi.advanceTimersByTime(1_000);
    sockets[1]!.open();
    expect(sockets[1]!.sent).toEqual([
      {
        type: 'joinTable',
        payload: {
          inviteCode: 'invite',
          displayName: 'Ann',
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
        },
      },
    ]);
  });

  it('never reconnects after a takeover or a version mismatch', () => {
    vi.useFakeTimers();
    for (const frame of [
      { type: 'seatTakenOver', payload: { seat: 'P1' } },
      { type: 'protocolMismatch', payload: { serverVersion: 9, clientVersion: 1 } },
    ]) {
      const { table } = setup();
      table.open('t1');
      sockets[0]!.open();
      sockets[0]!.deliver(frame);
      vi.advanceTimersByTime(60_000);
      expect(sockets, frame.type).toHaveLength(1);
      expect(table.stopped).not.toBeNull();
    }
  });

  it('forgets the tokens when the table closes', () => {
    const { table } = setup();
    memory.set('mtg-table-seat:t1', 'tok');
    memory.set('mtg-table-host:t1', 'host');
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.deliver({ type: 'tableClosed', payload: { reason: 'kicked' } });
    expect(memory.has('mtg-table-seat:t1')).toBe(false);
    expect(memory.has('mtg-table-host:t1')).toBe(false);
    expect(table.stopped).toBe('kicked');
  });

  it('authenticates a stored host token on connect', () => {
    const { table } = setup();
    memory.set('mtg-table-host:t1', 'host-token');
    table.open('t1');
    sockets[0]!.open();
    expect(sockets[0]!.sent[0]).toEqual({ type: 'hostAuth', payload: { hostToken: 'host-token' } });
  });

  it('keeps table frames, and hands game frames to the game store and its answers back', () => {
    const { table, game } = setup();
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.deliver(tableState({ seat: 'P1' }));
    expect(table.mySeat).toBe('P1');
    expect(table.insecureLan).toBe(true);
    expect(table.displayNames).toEqual({ P1: 'Ann' });
    sockets[0]!.deliver({
      type: 'gameStarted',
      payload: {
        gameId: 'g1',
        seed: '',
        seats: [],
        providerKind: 'random',
        gameMode: 'table',
        humanSeat: 'P1',
        startedAt: 'now',
      },
    });
    expect(game.gameId).toBe('g1');
    expect(game.gameMode).toBe('table');
    game.cancelYield();
    expect(sockets[0]!.sent.at(-1)).toEqual({ type: 'cancelYield', payload: {} });
  });

  it('counts a running clock down from its report, and holds a stopped one', () => {
    const { table } = setup();
    table.open('t1');
    sockets[0]!.open();
    now = 10_000;
    sockets[0]!.deliver({
      type: 'clockState',
      payload: { seat: 'P2', remainingMs: 30_000, bankMs: 20_000, running: true },
    });
    expect(table.remainingMs('P2', 14_000)).toBe(26_000);
    expect(table.remainingMs('P2', 100_000)).toBe(0);
    sockets[0]!.deliver({
      type: 'clockState',
      payload: { seat: 'P2', remainingMs: 25_000, bankMs: 15_000, running: false },
    });
    expect(table.remainingMs('P2', 50_000)).toBe(25_000);
    sockets[0]!.deliver({
      type: 'seatStatus',
      payload: { seat: 'P1', connected: true, fallback: true },
    });
    expect(table.seatStatus['P1']?.fallback).toBe(true);
    table.resumeControl();
    expect(sockets[0]!.sent.at(-1)).toEqual({ type: 'resumeControl', payload: {} });
    table.resolveSeat('P2');
    expect(sockets[0]!.sent.at(-1)).toEqual({ type: 'hostResolveSeat', payload: { seat: 'P2' } });
  });

  it('keeps the AI budget notice, asks for a model seat, and clears both on a new table (ADR 0055)', () => {
    const { table } = setup();
    table.open('t1');
    sockets[0]!.open();
    expect(table.aiBudget).toBeNull();
    sockets[0]!.deliver({ type: 'aiBudget', payload: { reason: 'cap' } });
    expect(table.aiBudget).toBe('cap');
    table.setSeat('P2', 'model');
    expect(sockets[0]!.sent.at(-1)).toEqual({
      type: 'hostSetSeat',
      payload: { seat: 'P2', controller: 'model' },
    });
    table.open('t2');
    expect(table.aiBudget).toBeNull();
  });

  it('keeps the post-game record and asks for replay turns', () => {
    const { table } = setup();
    table.open('t1');
    sockets[0]!.open();
    sockets[0]!.deliver({
      type: 'tableResults',
      payload: { ending: 'gameOver', result: null, rngKey: 'ab', decks: [], replayTurns: [0, 1] },
    });
    expect(table.results?.replayTurns).toEqual([0, 1]);
    table.requestReplayTurn(1);
    expect(sockets[0]!.sent.at(-1)).toEqual({ type: 'replayTurn', payload: { turn: 1 } });
    sockets[0]!.deliver({ type: 'replayTurnState', payload: { turn: 1, state: { seats: [] } } });
    expect(table.replayTurn?.turn).toBe(1);
  });
  it('keeps a new table’s host token in the tab when storage writes throw, and authenticates with it', () => {
    // A full quota or a private window: reads find nothing and every write throws.
    const blocked = () => {
      throw new Error('QuotaExceededError');
    };
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: blocked, removeItem: blocked });
    try {
      const { table } = setup();
      table.storeHostToken('t1', 'host-token');
      table.open('t1');
      sockets[0]!.open();
      expect(sockets[0]!.sent[0]).toEqual({
        type: 'hostAuth',
        payload: { hostToken: 'host-token' },
      });
    } finally {
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => memory.set(key, value),
        removeItem: (key: string) => memory.delete(key),
      });
    }
  });
});
