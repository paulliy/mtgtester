import type { Locator } from '@playwright/test';
import { expect, test } from './setup-test';

/**
 * A real single-player game against built-in bots, driven through the player board: keep, the
 * land-drop reminder, a land from the "Playable now" list, a spell paid by auto-pay, the
 * opponent summary, and abandoning with confirmation. Runs against the DB-backed server from
 * `playwright.setup.config.ts`, which loads the committed Oracle fixture.
 *
 * The seed fixes the decks, the shuffles, and the built-in bots' choices, but generated decks come
 * from the current supported pool. As card coverage changes, the same seed can produce different
 * opening hands; this scenario therefore casts whichever spell is available after its opening land
 * line instead of pinning to one card name.
 */
const SEED = 'e2e-1';

test('a seeded player game plays a land, casts a spell, and abandons cleanly', async ({ page }) => {
  const playerActionRequestIds: string[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', (frame) => {
      try {
        const message = JSON.parse(String(frame.payload));
        if (message.type === 'playerActionRequired') {
          const requestId = message.payload?.request?.requestId;
          if (typeof requestId === 'string') playerActionRequestIds.push(requestId);
        }
      } catch {
        // Non-JSON socket frames are unrelated to player action requests.
      }
    });
  });
  const waitForNewPlayerAction = async (previousRequestId: string | undefined): Promise<string> => {
    await expect
      .poll(() => playerActionRequestIds.at(-1), { timeout: 60_000 })
      .not.toBe(previousRequestId);
    const requestId = playerActionRequestIds.at(-1);
    if (requestId === undefined || requestId === previousRequestId) {
      throw new Error('Expected a new playerActionRequired request ID after the UI action.');
    }
    // The frame can arrive before Vue renders; bind controls to this exact request.
    await expect(page.locator('.decision')).toHaveAttribute('data-request-id', requestId);
    return requestId;
  };

  await page.goto('/');
  await page.getByRole('button', { name: 'Extras', exact: true }).click();
  await page.getByLabel('Replay seed').fill(SEED);
  await expect(page.getByText(`Seed ${SEED}`)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Seats', exact: true }).click();
  await expect(page.getByLabel('Matchup preview').getByText('Fully modeled')).toHaveCount(4, {
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page).toHaveURL(/\/game$/);

  // The opening hand's title and both answers fit on a phone, upright and on its side.
  const keep = page.getByRole('button', { name: /^Keep \d+$/ });
  await expect(keep).toBeVisible({ timeout: 60_000 });
  const desktop = page.viewportSize()!;
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    const mulligan = page.getByRole('button', { name: 'Mulligan', exact: true });
    for (const part of [page.getByRole('heading', { name: 'Opening hand' }), mulligan, keep])
      await expect(part).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize(desktop);
  await keep.click();

  // Leaving the game stays reachable at every width, on tablets in both orientations too.
  const leave = page.getByRole('button', { name: 'Leave game', exact: true });
  for (const width of [390, 768, 820, 1024, 1180]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(leave).toBeInViewport({ ratio: 1 });
  }
  // Across a tablet each opponent's counts are whole, and your board's labels stay in their columns.
  await page.setViewportSize({ width: 1024, height: 768 });
  const cutOff = (selector: string) =>
    page
      .locator(selector)
      .evaluateAll((parts) => parts.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
  await expect.poll(() => cutOff('.opponent .seat-sub')).toBe(0);
  await expect.poll(() => cutOff('.me-cols > .me-zone')).toBe(0);
  await page.setViewportSize(desktop);

  // On a phone the decision stays on screen from the first opponent's board to your own hand,
  // which scrolls clear of it. On its side, the bar above keeps to one line.
  const pass = page.getByRole('button', { name: 'Pass priority', exact: true });
  await expect(pass).toBeVisible({ timeout: 60_000 });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await page.locator('.player-layout').evaluate((layout) => (layout.scrollTop = 0));
    await expect(page.locator('.opponent .id-badge').first()).toBeInViewport({ ratio: 1 });
    await expect(pass).toBeInViewport({ ratio: 1 });
    await expect(async () => {
      await page
        .locator('.player-layout')
        .evaluate((layout) => (layout.scrollTop = layout.scrollHeight));
      const hand = (await page.locator('.hand-row').boundingBox())!;
      const decision = (await page.locator('.decision').boundingBox())!;
      expect(hand.y + hand.height).toBeLessThanOrEqual(decision.y);
    }).toPass({ timeout: 10_000 });
    await expect(pass).toBeInViewport({ ratio: 1 });
  }
  expect((await page.locator('.topbar').boundingBox())!.height).toBeLessThan(64);
  await page.setViewportSize(desktop);

  const playable = page.locator('.playable-now');
  // Whichever basic land the seed's deck has: its colors move with the supported pool.
  const playBasic = playable
    .getByRole('button', { name: /^Play (Plains|Island|Swamp|Mountain|Forest)(?: ×\d+)?$/ })
    .first();
  await expect(playBasic).toBeVisible({ timeout: 60_000 });
  const basic = (await playBasic.innerText()).replace(/^Play\s+/, '').replace(/\s+×\d+$/, '');
  await expect(page.locator('.turn-badge')).toContainText('Your turn');
  await expect(page.getByText('Land drop available')).toBeVisible();

  // On a phone every answer is tall enough to tap, in the reminder below too.
  const phoneHeight = async (button: Locator) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const height = (await button.boundingBox())!.height;
    await page.setViewportSize(desktop);
    return height;
  };
  expect(await phoneHeight(playBasic)).toBeGreaterThanOrEqual(44);

  // The answer stays on screen in a short window, where the board and the decision both scroll.
  const staysOnScreen = async (answer: Locator) => {
    for (const height of [760, 640, 560]) {
      await page.setViewportSize({ width: 1180, height });
      await expect(answer).toBeInViewport({ ratio: 0.99 });
    }
    await page.setViewportSize(desktop);
  };
  await staysOnScreen(page.getByRole('button', { name: 'Pass priority', exact: true }));

  // Passing with the land drop unused asks first; choosing to play a land keeps priority.
  await page.getByRole('button', { name: 'Pass priority', exact: true }).click();
  const reminder = page.getByRole('alertdialog', { name: /haven't played a land/ });
  await expect(reminder).toBeVisible();
  for (const name of ['Play a land', 'Pass anyway'])
    expect(
      await phoneHeight(reminder.getByRole('button', { name, exact: true })),
    ).toBeGreaterThanOrEqual(44);
  await page.getByRole('button', { name: 'Play a land' }).click();
  await expect(reminder).toBeHidden();

  const requestBeforeLand = playerActionRequestIds.at(-1);
  await playBasic.click();
  await expect(page.locator('.log .line', { hasText: `plays ${basic}` }).last()).toBeVisible();
  let currentRequestId = await waitForNewPlayerAction(requestBeforeLand);
  // On common laptop sizes your land tiles are whole, not cut off by the hand pinned below them.
  const land = page.locator('#player-lands .object').first();
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(land).toBeInViewport({ ratio: 0.99 });
    const handTop = (await page.locator('.hand-band').boundingBox())!.y;
    const tile = (await land.boundingBox())!;
    expect(tile.y + tile.height, `lands at ${viewport.width} wide`).toBeLessThanOrEqual(handTop);
  }
  await page.setViewportSize(desktop);

  const castButton = playable.getByRole('button', { name: /^Cast / }).first();
  const playableLand = playable.getByRole('button', { name: /^Play (?!a land\b)/ }).first();
  const passPriority = page.getByRole('button', { name: 'Pass priority', exact: true });
  const passAnyway = page.getByRole('button', { name: 'Pass anyway', exact: true });
  const discardPrompt = page.locator('.decision .prompt', { hasText: /^Discard down to / });
  let foundCast = await castButton.isVisible();
  for (let actionCount = 0; !foundCast && actionCount < 80; actionCount++) {
    const requestBeforeAction = currentRequestId;
    if (await playableLand.isVisible()) {
      await playableLand.click();
      await expect(page.locator('.log .line', { hasText: /plays .+/ }).last()).toBeVisible();
    } else if (await passPriority.isVisible()) {
      await passPriority.click();
      if (await passAnyway.isVisible()) await passAnyway.click();
    } else if (await discardPrompt.isVisible()) {
      // A deck with nothing castable yet reaches cleanup with eight cards: discard one by
      // clicking it in hand.
      await page.locator('.hand-card.actionable').first().click();
      const confirm = page.locator('.tray-actions').getByRole('button', { name: 'Confirm' });
      if (await confirm.isVisible({ timeout: 1000 }).catch(() => false)) await confirm.click();
    } else {
      const choice = (await page.locator('.decision').innerText()).replace(/\s+/g, ' ').trim();
      throw new Error(
        `A non-priority human choice appeared before a cast action; this scenario needs an explicit UI step. The choice: ${choice}`,
      );
    }
    currentRequestId = await waitForNewPlayerAction(requestBeforeAction);
    foundCast = await castButton.isVisible();
  }
  if (!foundCast)
    throw new Error('No normal cast action became available after 80 production UI actions.');
  await expect(castButton).toBeVisible({ timeout: 60_000 });
  const castLabel = (await castButton.innerText()).trim();
  const castName = castLabel.replace(/^Cast\s+/, '').replace(/\s+×\d+$/, '');
  // On a short tablet the list of playable cards scrolls. Picking one opens its payment and
  // targets at the top of the decision, in view.
  await page.setViewportSize({ width: 1024, height: 640 });
  await castButton.scrollIntoViewIfNeeded();
  const scrolledTo = () => page.locator('.decision').evaluate((decision) => decision.scrollTop);
  expect(await scrolledTo()).toBeGreaterThan(0);
  await castButton.click();
  await expect(page.getByText(/Auto-pay:/)).toBeVisible();
  await expect.poll(scrolledTo).toBe(0);
  await page.setViewportSize(desktop);
  const confirmCast = page.locator('.tray-actions').getByRole('button', { name: 'Confirm' });
  await staysOnScreen(confirmCast);
  const turnOf = async () =>
    Number(/Turn (\d+)/.exec(await page.locator('.turn-badge').innerText())?.[1] ?? 0);
  // Read before the cast: with nothing left to do the game runs straight on, and a slow machine can
  // be back at your next turn by the time the spell is seen to resolve.
  const castTurn = await turnOf();
  await confirmCast.click();
  await expect(page.locator('.log .line', { hasText: `${castName} resolves` })).toBeVisible({
    timeout: 30_000,
  });

  // Pass the rest of this turn; the bots take theirs, and the summary reports what they did
  // since your spell resolved.
  // The cast answered `currentRequestId`. The next request may not come this turn: the engine
  // auto-passes a player whose only options are passes (brief §7.4), so with every land tapped
  // for the spell the game can run straight on to the bots and back to your next upkeep. Each
  // step therefore waits for a request newer than the last one answered, never the answered one.
  let answeredRequestId = currentRequestId;
  for (let passes = 0; passes < 40; passes++) {
    const requestId = await waitForNewPlayerAction(answeredRequestId);
    if ((await turnOf()) > castTurn && (await passPriority.isVisible())) {
      if ((await page.locator('.turn-badge').innerText()).includes('Your turn')) break;
    }
    if (await passPriority.isVisible()) {
      await passPriority.click();
      if (await passAnyway.isVisible()) await passAnyway.click();
    } else if (await discardPrompt.isVisible()) {
      await page.locator('.hand-card.actionable').first().click();
      const confirm = page.locator('.tray-actions').getByRole('button', { name: 'Confirm' });
      if (await confirm.isVisible({ timeout: 1000 }).catch(() => false)) await confirm.click();
    } else {
      const choice = (await page.locator('.decision').innerText()).replace(/\s+/g, ' ').trim();
      throw new Error(
        `A non-priority human choice appeared while passing to your next turn; this scenario needs an explicit UI step. The choice: ${choice}`,
      );
    }
    answeredRequestId = requestId;
  }
  await expect(page.locator('.turn-badge')).toContainText('Your turn');
  const summary = page.locator('.bot-summary');
  await expect(summary.getByText('Since your last action')).toBeVisible();
  await expect(summary.locator('.bot-seat').first()).toBeVisible();

  // "Copy game report" puts a filable report on the clipboard: this seed and the player's own
  // deck, but no opponent decklist while the game is live.
  // The board keeps it in its Settings menu.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  await page.getByRole('button', { name: 'Copy game report' }).click();
  await expect(page.getByText('Game report copied.')).toBeAttached();
  await settings.click();
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toContain('## MTG Tester game report');
  expect(report).toContain(`seed \`${SEED}\``);
  expect(report).toMatch(/Position: Turn \d+/);
  expect(report).toContain('### P1 decklist (engine order)');
  expect(report).not.toMatch(/### P[234] decklist/);

  // The menu lies over an opponent's board: Escape or a press anywhere else puts it away.
  const menu = page.locator('#player-settings');
  await settings.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  // On a phone the log comes after the boards, so opening it brings it on screen.
  await page.setViewportSize({ width: 390, height: 844 });
  const log = page.getByRole('button', { name: 'Game log', exact: true });
  if ((await log.getAttribute('aria-expanded')) === 'true') await log.click();
  await settings.click();
  await expect(menu).toBeVisible();
  await log.click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#player-game-info h2')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('phone-log.png') });
  await page.setViewportSize(desktop);

  // A new turn brings a new land drop, so with a land in hand passing asks again; "Pass anyway"
  // passes. Without one there is nothing to remind, which the opening check above covered.
  const landInHand = await playableLand.isVisible();
  await page.getByRole('button', { name: 'Pass priority', exact: true }).click();
  if (landInHand) {
    await expect(reminder).toBeVisible();
    await page.getByRole('button', { name: 'Pass anyway' }).click();
    await expect(reminder).toBeHidden();
  } else {
    await expect(reminder).toBeHidden();
  }

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Abandon', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm Abandon' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'New game' })).toBeVisible();
});

/** Give P2 the initiative and a dungeon room in every board state the server sends. */
function giveInitiative(value: unknown): void {
  if (Array.isArray(value)) value.forEach(giveInitiative);
  else if (typeof value === 'object' && value !== null) {
    const state = value as { initiativeSeat?: string; seats?: unknown };
    if (Array.isArray(state.seats)) {
      const p2 = state.seats.find((seat) => seat?.seat === 'P2' && 'life' in seat);
      if (p2 !== undefined) {
        state.initiativeSeat = 'P2';
        p2.dungeon = { name: 'Undercity', room: 'Secret Entrance', text: 'Search your library.' };
      }
    }
    Object.values(value).forEach(giveInitiative);
  }
}

test("an opponent's initiative and dungeon room are readable beside their name", async ({
  page,
}) => {
  await page.routeWebSocket('**/ws', (socket) => {
    const server = socket.connectToServer();
    server.onMessage((frame) => {
      const message: unknown = JSON.parse(String(frame));
      giveInitiative(message);
      socket.send(JSON.stringify(message));
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page).toHaveURL(/\/game$/);
  await page.getByRole('button', { name: /^Keep \d+$/ }).click({ timeout: 60_000 });

  const header = page.locator('.opponent > header').first();
  const badges = header.locator('.monarch-badge');
  await expect(badges).toHaveText(['INITIATIVE', 'Secret Entrance'], { timeout: 60_000 });
  // Badges in one narrow seat used to be printed on top of each other.
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(
        async () => {
          const boxes = await header
            .locator('.seat-name, .monarch-badge, .life-badge')
            .evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect().toJSON()));
          return boxes.some((a, i) =>
            boxes
              .slice(i + 1)
              .some(
                (b) =>
                  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
              ),
          );
        },
        { message: `nothing overlaps at ${viewport.width} wide` },
      )
      .toBe(false);
  }

  await page.getByRole('button', { name: 'Leave game', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm Abandon' }).click();
  await expect(page).toHaveURL(/\/$/);
});
