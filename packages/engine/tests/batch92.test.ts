/**
 * Batch 92: a random game with Game of Chaos reached billions of life, and the next card that names
 * a number built one option for each of them ("Array length must be a positive integer").
 */
import { describe, expect, it } from 'vitest';
import { chooseNumber } from '../src/effects/sorcery-acts';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

/** Names `wanted` through every menu; the number given and the sizes of the menus shown. */
function name(wanted: number, most: number, least = 0) {
  const menus: number[] = [];
  const choosing = chooseNumber('P1', 'How many?', most, least, 'None');
  for (let step = choosing.next(); ;) {
    if (step.done === true) return { given: step.value, menus };
    const options = (step.value as { options: { description: string }[] }).options;
    menus.push(options.length);
    const index = options.findIndex(({ description }) => {
      const [from, to = from] = (description.match(/\d+/g) ?? []).map(Number);
      return from !== undefined && from <= wanted && wanted <= to!;
    });
    step = choosing.next({ index: index < 0 ? options.length - 1 : index } as never);
  }
}

const scenario = (card: string, fields: Record<string, unknown>) => {
  const entry = {
    id: 'inline',
    title: `${card}: inline`,
    clauses: [1],
    instructions: ['inline'],
    expectedOutcome: 'inline',
    ...fields,
  };
  const file = parseCardScenarioFile(
    { schemaVersion: 1, card, scenarios: [entry] },
    'batch92.test.ts',
  );
  return { file, entry: file.scenarios[0]! };
};

describe('batch 92', () => {
  it('lists ordinary numbers one by one', () => {
    expect(name(45, 45)).toEqual({ given: 45, menus: [47] });
    expect(name(200, 200, 1)).toEqual({ given: 200, menus: [201] });
    expect(name(-1, 45)).toEqual({ given: null, menus: [47] });
  });

  it.each([0, 1, 200, 201, 99_999, 2 ** 40 - 1, 2 ** 40])(
    'offers %d out of a trillion through menus of a few ranges',
    (wanted) => {
      const { given, menus } = name(wanted, 2 ** 40);
      expect(given).toBe(wanted);
      expect(Math.max(...menus)).toBeLessThanOrEqual(202);
      expect(menus.length).toBeLessThan(9);
    },
  );

  it('Wheel of Misfortune resolves beside a player with five billion life', () => {
    const pick = (player: string) => [
      { player, choose: '/^Choose from 0 to/' },
      { player, choose: '/^Choose from 0 to/' },
      { player, choose: '/^Choose from 0 to/' },
      { player, choose: '/^Choose from 0 to/' },
      { player, choose: '/^Choose 7$/' },
    ];
    const { file, entry } = scenario('Wheel of Misfortune', {
      seats: {
        P1: { hand: ['Wheel of Misfortune'], battlefield: ['Mountain', 'Mountain', 'Mountain'] },
        P2: { life: 5_000_000_000 },
      },
      script: [{ player: 'P1', choose: '/^Cast/' }, ...['P1', 'P2', 'P3', 'P4'].flatMap(pick)],
      expect: [{ life: { player: 'P1', equals: 33 } }],
    });
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('Game of Chaos offers its next flip as two plain choices', () => {
    // A bot always takes 'accept' over 'decline', so that pair would flip until the limit.
    const play = (winner: string) => {
      const { file, entry } = scenario('Game of Chaos', {
        seats: {
          P1: { hand: ['Game of Chaos'], battlefield: ['Mountain', 'Mountain', 'Mountain'] },
        },
        script: [
          { player: 'P1', choose: '/^Cast/', targets: ['P2'] },
          { player: winner, choose: 'Stop' },
        ],
        expect: [],
      });
      return runScenario(file, entry);
    };
    // Whoever wins the flip is asked, and the wrong script throws.
    let run;
    try {
      run = play('P1');
    } catch {
      run = play('P2');
    }
    const flips = run.answered.filter(({ request }) => request.prompt.includes('Flip again for'));
    expect(flips).not.toHaveLength(0);
    for (const { request } of flips)
      expect(request.legalActions.map(({ type }) => type)).toEqual(['pressOn', 'stopThere']);
  });
});
