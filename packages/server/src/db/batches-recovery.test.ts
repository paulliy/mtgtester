import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('recovers interrupted batches in SQLite without changing completed history', () => {
  // Vitest runs under Node; run the native Bun SQLite adapter against an in-memory DB.
  const result = execFileSync(
    'bun',
    [
      '-e',
      `
    import { Database } from 'bun:sqlite';
    import { SCHEMA_SQL } from './packages/server/src/db/schema.ts';
    import { BatchRepository } from './packages/server/src/db/batches.ts';
    const db = new Database(':memory:');
    db.exec(SCHEMA_SQL);
    const repo = new BatchRepository(db);
    const scenario = [{ id: 'pod', name: 'Pod', games: 1, seats: [], providerKind: 'random' }];
    repo.create('interrupted', 'seed', scenario);
    repo.markRunning('interrupted');
    repo.createGame('interrupted', 'pod', 0, 'game', 'seed');
    repo.create('completed', 'seed', scenario);
    repo.markFinished('completed', 'completed');
    const count = repo.recoverInterrupted();
    console.log(JSON.stringify({ count, active: repo.activeBatchExists(), interrupted: repo.get('interrupted').status, completed: repo.get('completed').status, game: db.query('SELECT status FROM batch_games WHERE game_id = ?').get('game').status, second: repo.recoverInterrupted() }));
    db.close();
  `,
    ],
    { encoding: 'utf8' },
  );
  expect(JSON.parse(result)).toEqual({
    count: 1,
    active: false,
    interrupted: 'failed',
    completed: 'completed',
    game: 'failed',
    second: 0,
  });
});

it('closes a game the last server left running, and leaves finished games alone', () => {
  const result = execFileSync(
    'bun',
    [
      '-e',
      `
    import { GameStore } from './packages/server/src/db/index.ts';
    const store = new GameStore(':memory:');
    const db = store.db;
    const add = db.query("INSERT INTO games (id, seed, started_at, ended_at, status) VALUES (?, 's', 't0', ?, ?)");
    add.run('left-running', null, 'running');
    add.run('finished', 't1', 'finished');
    store.recoverInterruptedGames();
    const rows = db.query('SELECT id, status, ended_at IS NOT NULL AS ended, ended_at = \\'t1\\' AS untouched FROM games ORDER BY id').all();
    console.log(JSON.stringify(rows));
    store.close();
  `,
    ],
    { encoding: 'utf8' },
  );
  expect(JSON.parse(result)).toEqual([
    { id: 'finished', status: 'finished', ended: 1, untouched: 1 },
    { id: 'left-running', status: 'abandoned', ended: 1, untouched: 0 },
  ]);
});
