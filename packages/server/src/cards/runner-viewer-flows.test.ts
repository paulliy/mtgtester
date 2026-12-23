import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RUNNER_ALL_SCENARIO_IDS } from './runner-scenario-catalog';

const E2E = new URL('../../../../apps/web/e2e/', import.meta.url);

/**
 * The Card Test Lab spec fails on a runner scenario with no viewer flow, but only the weekly run
 * plays every scenario: a pull request plays a sample. This catches a missing flow offline.
 */
describe('runner scenario viewer flows', () => {
  it('has a flow for every scenario', () => {
    const flows = readdirSync(E2E)
      .filter((name) => name === 'runner-card-test-lab.spec.ts' || name.startsWith('runner-flows-'))
      .map((name) => readFileSync(new URL(name, E2E), 'utf8'))
      .join('\n');
    const missing = RUNNER_ALL_SCENARIO_IDS.filter(
      (id) => !new RegExp(`['"]${id}['"]: `).test(flows),
    );
    expect(missing).toEqual([]);
  });
});
