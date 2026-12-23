/**
 * Vitest setup (ADR 0034 decision 8): every game a test runs with `strictInvariants` checks the
 * whole-state invariants after state-based actions at each priority checkpoint.
 *
 * Each test also ends with a turn of the event loop. Synchronous tests otherwise run back to back,
 * and a file that takes over a minute never reads the reporter's answers: Vitest then fails the run
 * with `Timeout calling "onTaskUpdate"` though every test passed (three payment tests of 20 s each).
 */
import { afterEach } from 'vitest';
import { installStateInvariants } from '../src/testing/invariants';

installStateInvariants();

// Read now, so a test's fake timers cannot replace it.
const nextTurn = setImmediate;
afterEach(() => new Promise<void>((resolve) => nextTurn(resolve)));
