/**
 * Single player on the public site, with no game server (ADR 0053, plan section 8): a watch game
 * against four bots plays to its end and rewinds, and a solo game deals an opening hand, takes
 * the player's land drops and passes across turns, then ends when the player leaves.
 */

import { expect, test, type Locator } from '@playwright/test';
import { boardTurn, chooseMode, collectPageErrors } from './helpers';

test('a watch game plays to the end in the browser and rewinds', async ({ page }) => {
  const errors = collectPageErrors(page);
  await chooseMode(page, 'Watch');
  await page.getByRole('button', { name: 'Pacing', exact: true }).click();
  await page.getByLabel('Pace').fill('0');
  await page.getByRole('button', { name: 'Start watching' }).click();
  await expect(page).toHaveURL(/\/game$/);

  const result = page.getByRole('dialog', { name: /wins|halted|drawn/ });
  await expect(result).toBeVisible({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Close results' }).click();
  await expect(result).toBeHidden();
  // With one player left, nobody is shown as having priority.
  await expect(page.locator('.priority-badge, .priority-dot')).toHaveCount(0);
  // Every player who is out says why, since their life total alone may not.
  for (const seat of await page.locator('.seat.eliminated').all())
    await expect(seat.locator('.empty')).toHaveText(/^(Lost |Out of the game)/);

  // On a phone, a player with nothing left, or with only lands, still shows whole labels.
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  const cutLabels = () =>
    page
      .locator('.battlefield-col > .row-header')
      .evaluateAll((labels) =>
        labels
          .filter((label) => label.scrollWidth > label.clientWidth)
          .map((label) => label.textContent),
      );
  await expect(page.locator('.battlefield-col > .row-header').first()).toBeAttached();
  await expect.poll(cutLabels).toEqual([]);
  // Each board shows at least its first card whole, not a strip of it, and two fit side by side.
  // Polled, because a tile's width animates to its new size.
  const squeezedBoards = () =>
    page.locator('.battlefield-col:has(.tile)').evaluateAll((columns) =>
      columns
        .filter((column) => {
          const tile = column.querySelector('.tile')!.getBoundingClientRect();
          return (
            column.getBoundingClientRect().bottom < tile.bottom ||
            (column.classList.contains('nonlands-col') && tile.width * 2 > column.clientWidth)
          );
        })
        .map((column) => column.textContent),
    );
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(squeezedBoards).toEqual([]);
  }
  // The small buttons around the seats are tall enough for a finger.
  for (const name of [/zones/, 'Results'])
    expect(
      (await page.getByRole('button', { name }).first().boundingBox())!.height,
    ).toBeGreaterThanOrEqual(28);
  await page.screenshot({ path: test.info().outputPath('phone-end.png') });

  // A long commander name wraps in the narrow results: each row's line still runs straight across.
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await expect(result).toBeVisible();
  const unevenRows = await result.locator('.standings tbody tr').evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const heights = [...row.children].map((cell) => cell.getBoundingClientRect().height);
        return Math.max(...heights) - Math.min(...heights) > 0.5;
      }).length,
  );
  expect(unevenRows).toBe(0);
  await page.getByRole('button', { name: 'Close results' }).click();

  // On a phone every playback control is on screen, and Game info covers the seats, whole.
  await page.getByRole('button', { name: 'Playback', exact: true }).click();
  for (const name of ['◀ Turn', '◀ Action', 'Action ▶', 'Turn ▶', 'Abandon Game'])
    await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Hide playback' }).click();
  await page.getByRole('button', { name: 'Game info', exact: true }).click();
  const info = page.getByRole('complementary', { name: 'Game info' });
  await expect(info).toBeInViewport({ ratio: 1 });
  expect((await info.boundingBox())!.width).toBeGreaterThan(340);
  // The log opens at the present, not at the first line of the game.
  await expect(info.locator('.line').last()).toBeInViewport();
  await page.getByRole('button', { name: 'Close game info' }).click();

  // On an upright tablet with Game info open the seats are narrow: no tile runs past its column,
  // which would cut off a creature's power and toughness.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.getByRole('button', { name: 'Game info', exact: true }).click();
  await expect(page.locator('.battlefield-col .tile').first()).toBeAttached();
  await expect
    .poll(() =>
      page
        .locator('.battlefield-col')
        .evaluateAll(
          (columns) => columns.filter((column) => column.scrollWidth > column.clientWidth).length,
        ),
    )
    .toBe(0);
  await page.getByRole('button', { name: 'Close game info' }).click();
  await page.setViewportSize(desktop);

  // Opening a player's zones on a laptop leaves their board readable, playback controls and all.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: 'Playback', exact: true }).click();
  for (const seat of await page.locator('.seat').all()) {
    await seat.getByRole('button', { name: /zones/ }).click();
    await expect(seat.locator('.detail')).toBeInViewport({ ratio: 0.95 });
    expect((await seat.locator('.battlefield-grid').boundingBox())!.height).toBeGreaterThan(150);
    await seat.getByRole('button', { name: /zones/ }).click();
  }
  await page.getByRole('button', { name: 'Hide playback' }).click();
  await page.setViewportSize(desktop);

  const last = await boardTurn(page);
  expect(last).toBeGreaterThan(2);
  await page.getByRole('button', { name: 'Playback' }).click();
  await page.getByRole('button', { name: '◀ Turn' }).click();
  await page.getByRole('button', { name: '◀ Turn' }).click();
  await expect.poll(() => boardTurn(page)).toBeLessThan(last);
  expect(errors).toEqual([]);
});

test('a solo game deals, plays across turns, and ends when the player leaves', async ({ page }) => {
  const errors = collectPageErrors(page);
  await chooseMode(page, 'Play');
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page).toHaveURL(/\/game$/);
  await page.getByRole('button', { name: /^Keep \d+$/ }).click({ timeout: 60_000 });

  const playable = page.locator('.playable-now');
  const playLand = playable
    .getByRole('button', { name: /^Play (Plains|Island|Swamp|Mountain|Forest)(?: ×\d+)?$/ })
    .first();
  const pass = page.getByRole('button', { name: 'Pass priority', exact: true });
  const passAnyway = page.getByRole('button', { name: 'Pass anyway', exact: true });
  // The matchup is random, so an opponent's card can ask for anything: a discard, a trigger's
  // target, a yes or no, a block. Answer with the first thing offered, confirming when possible.
  const answers = [
    page
      .getByRole('button', { name: /^Confirm( attacks| blocks)?$/ })
      .and(page.locator(':enabled')),
    page.locator('.targetable'),
    page
      .locator('.decision button:enabled')
      .filter({ hasNotText: /cancel|pass|yield|clear targets/i }),
    page.locator('.hand-card.actionable'),
    page.locator('.human-zone .object.actionable'),
  ];
  const badge = page.locator('.turn-badge');
  await expect(badge).toBeVisible({ timeout: 60_000 });
  const firstTurn = await boardTurn(page);

  // Play a land when one is offered and pass otherwise, until the game is two rounds on. The
  // board re-renders as the bots act, so a control seen a moment ago may be gone: each click
  // gives up quickly and the loop looks again.
  const tryClick = (target: Locator) =>
    target.click({ timeout: 2_000 }).then(
      () => true,
      () => false,
    );
  for (let step = 0; step < 300 && (await boardTurn(page)) < firstTurn + 8; step++) {
    if ((await passAnyway.isVisible()) && (await tryClick(passAnyway))) continue;
    if ((await playLand.isVisible()) && (await tryClick(playLand))) continue;
    if ((await pass.isVisible()) && (await tryClick(pass))) {
      // The reminder about an unused land drop opens over the board, so it is answered here.
      const reminded = await passAnyway.waitFor({ timeout: 150 }).then(
        () => true,
        () => false,
      );
      if (reminded) await tryClick(passAnyway);
      continue;
    }
    if (
      (await page.locator('.decision[data-request-id]').count()) > 0 &&
      !(await pass.isVisible())
    ) {
      let answered = false;
      for (const answer of answers) {
        const first = answer.first();
        if (!answered && (await first.isVisible())) answered = await tryClick(first);
      }
      if (answered) continue;
    }
    await page.waitForTimeout(250);
  }
  expect(await boardTurn(page)).toBeGreaterThanOrEqual(firstTurn + 8);

  await page.getByRole('button', { name: 'Leave game' }).click();
  await page.getByRole('button', { name: 'Confirm Abandon' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(errors).toEqual([]);
});
