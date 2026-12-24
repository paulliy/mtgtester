import { expect, type Locator, type Page } from '@playwright/test';
import { hand, permanent, seatZone } from './pr09-viewer-helpers';

type Flow = (page: Page) => Promise<void>;
type Helpers = {
  passUntil: (page: Page, target: Locator) => Promise<void>;
  passStackUntil: (page: Page, target: Locator) => Promise<void>;
};

/** Viewer flows for the Dragon card batch: Ramos through Silumgar (group urdragon). */
export function urdragonFlows(h: Helpers): Record<string, Flow> {
  const { passUntil, passStackUntil } = h;

  const confirmButton = (page: Page): Locator =>
    page.getByRole('button', { name: 'Confirm', exact: true });
  const logLine = (page: Page, text: string | RegExp): Locator =>
    page.locator('.log').getByText(text).first();
  const life = (page: Page, seat: string): Locator =>
    page.locator(`${seat === 'P1' ? '.human-zone' : `.opponent[data-seat="${seat}"]`} .life-badge`);
  const inZone = (page: Page, seat: string, zone: string, name: string): Locator =>
    seatZone(page, seat, zone).getByRole('img', { name, exact: true });
  const actionable = (page: Page): Locator => page.locator('.actionable');
  const keywordOn = (page: Page, seat: string, name: string, keyword: string): Locator =>
    permanent(page, seat, name).locator(`.keywords[title*="${keyword}" i]`);
  const gameOver = (page: Page): Promise<void> => passUntil(page, logLine(page, /game over/));
  const statsOf = (page: Page, seat: string, name: string): Locator =>
    permanent(page, seat, name).locator('.pt').first();
  const counters = (page: Page, seat: string, name: string): Locator =>
    permanent(page, seat, name).locator('.counters');
  const seatHeader = (page: Page, seat: string): Locator =>
    page.locator(
      seat === 'P1' ? '.human-zone > header' : `.opponent[data-seat="${seat}"] > header`,
    );

  /** Wait until the game waits on a pass (or has ended), so "not offered" is checked on a settled UI. */
  async function settled(page: Page): Promise<void> {
    await expect(
      page
        .getByRole('button', { name: 'Pass priority', exact: true })
        .or(logLine(page, /game over/)),
    ).toBeVisible();
  }

  /** A card that cannot be cast stays in hand, shown but not actionable. */
  async function expectStaysInHand(page: Page, name: string): Promise<void> {
    await settled(page);
    const card = hand(page, name);
    await expect(card).toBeVisible();
    await expect(card).not.toHaveClass(/actionable/);
    await expect(card).toHaveCount(1);
  }

  /** A permanent shown but offering no action. */
  async function expectNotActionable(page: Page, seat: string, name: string): Promise<void> {
    await settled(page);
    await expect(permanent(page, seat, name)).toHaveCount(1);
    await expect(permanent(page, seat, name)).not.toHaveClass(/actionable/);
  }

  /** The counters shown on a permanent: `n` of `kind` (no counters row at all for 0). */
  async function expectCounters(
    page: Page,
    seat: string,
    name: string,
    kind: string,
    n: number,
  ): Promise<void> {
    if (n === 0) {
      await expect(counters(page, seat, name).filter({ hasText: kind })).toHaveCount(0);
      return;
    }
    const escaped = kind.replace(/[+/]/g, '\\$&');
    await expect(counters(page, seat, name)).toContainText(new RegExp(`${escaped}×${n}(?!\\d)`));
  }

  /** A stack of identical tokens: 0 is absent, 1 a lone permanent, more a "×n" badge. */
  async function expectTokens(page: Page, seat: string, name: string, n: number): Promise<void> {
    const tokens = permanent(page, seat, name);
    if (n === 0) {
      await expect(tokens).toHaveCount(0);
      return;
    }
    await expect(tokens).toHaveCount(1);
    if (n === 1) await expect(tokens.locator('.stack-count-badge')).toHaveCount(0);
    else await expect(tokens.locator('.stack-count-badge').first()).toHaveText(`×${n}`);
  }

  /** The number a "rolls a d20 and gets N" log line reports. */
  async function dieResult(page: Page): Promise<number> {
    const line = logLine(page, /rolls a d20 and gets \d+/);
    await expect(line).toBeVisible();
    const text = (await line.textContent()) ?? '';
    const match = /gets (\d+)/.exec(text);
    if (match === null) throw new Error(`No die result in "${text}"`);
    return Number(match[1]);
  }

  /**
   * Choose the action of `source` matching `entry`: from its action list when the source offers
   * several, or as the pending activation prompt when it offers only one (shown with its text).
   */
  async function chooseAction(page: Page, source: Locator, entry: RegExp): Promise<void> {
    await source.click();
    const action = page
      .locator('.source-actions .source-action-row button')
      .filter({ hasText: entry })
      .first();
    const prompt = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect(action.or(prompt)).toBeVisible();
    if (await action.isVisible()) await action.click();
    else await expect(page.getByText(/^Activate /).first()).toBeVisible();
  }

  /**
   * Cast a hand card through its cast entry (`mode` picks one when the card offers several), choose
   * each [seat, name] permanent target, confirm, and wait for it to resolve.
   */
  async function cast(
    page: Page,
    name: string,
    options: { mode?: RegExp; targets?: Array<[string, string]>; resolves: Locator },
  ): Promise<void> {
    const source = hand(page, name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const modes = page.locator('.source-actions .source-action-row button');
    if (options.mode !== undefined) {
      // A card with one way to cast goes straight to its pending prompt, which names the mode.
      const mode = modes.filter({ hasText: options.mode }).first();
      await expect(mode.or(confirmButton(page))).toBeVisible();
      if (await mode.isVisible()) await mode.click();
    } else if ((await modes.count()) > 1)
      await modes
        .filter({ has: page.locator('span', { hasText: /^Cast$/ }) })
        .first()
        .click();
    for (const [seat, target] of options.targets ?? []) {
      const chosen = permanent(page, seat, target).first();
      await expect(chosen).toHaveClass(/targetable|actionable/);
      await chosen.click();
    }
    const confirm = confirmButton(page);
    if (await confirm.isVisible()) await confirm.click();
    await passStackUntil(page, options.resolves);
  }

  /** Play a land from hand, through its own menu when the card offers more than one action. */
  async function playLand(page: Page, name: string): Promise<void> {
    const land = hand(page, name);
    await passUntil(page, land.and(actionable(page)));
    await land.click();
    const play = page.locator('.source-actions').getByRole('button', { name: /^Play/ }).first();
    if (
      await play.waitFor({ state: 'visible', timeout: 1_000 }).then(
        () => true,
        () => false,
      )
    )
      await play.click();
    await expect(hand(page, name)).toHaveCount(0);
  }

  /** Confirm the pending activation prompt (shown after choosing an ability). */
  async function confirmActivation(page: Page): Promise<void> {
    await expect(confirmButton(page)).toBeVisible();
    await confirmButton(page).click();
  }

  /** Pick the card named `name` in the pending search prompt, through its own button. */
  async function pickCard(page: Page, name: string): Promise<void> {
    const pick = page
      .locator('.decision-panel .panel-group')
      .filter({ has: page.getByText(name, { exact: true }) })
      .getByRole('button')
      .first();
    await passStackUntil(page, pick);
    await pick.click();
  }

  /** Click the button named `name` (or matching it) once it is offered. */
  async function press(page: Page, name: string | RegExp): Promise<void> {
    const button = page.getByRole('button', { name, exact: typeof name === 'string' }).first();
    await passStackUntil(page, button);
    await button.click();
  }

  /** Declare each [creature, defender] attack, every other creature not attacking. */
  async function attack(page: Page, attacks: Array<[string, string]>): Promise<void> {
    const declare = page.getByRole('button', { name: /Declare attackers/ });
    await passUntil(page, declare);
    await declare.click();
    for (const [creature, defender] of attacks)
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: creature })
        .getByRole('button', { name: defender, exact: true })
        .click();
    await page.getByRole('button', { name: 'Confirm attacks' }).click();
  }

  /** Declare no blockers against the opposing attack. */
  async function noBlocks(page: Page): Promise<void> {
    const declare = page.getByRole('button', { name: /Declare blockers/ });
    await passUntil(page, declare);
    await declare.click();
    await page.getByRole('button', { name: 'Confirm blocks' }).click();
  }

  const flying =
    (name: string): Flow =>
    async (page) => {
      await expect(permanent(page, 'P1', name)).toHaveCount(1);
      await expect(keywordOn(page, 'P1', name, 'flying')).toHaveCount(1);
    };

  // ── Ramos, Dragon Engine ────────────────────────────────────────────────────────────────────
  const ramosCast =
    (spell: string, n: number): Flow =>
    async (page) => {
      await cast(page, spell, { resolves: inZone(page, 'P1', 'Graveyard', spell) });
      await expect(inZone(page, 'P1', 'Graveyard', spell)).toHaveCount(1);
      await expectCounters(page, 'P1', 'Ramos, Dragon Engine', '+1/+1', n);
    };

  /** Activate Ramos's "Remove five +1/+1 counters" mana ability from its action list. */
  async function ramosMana(page: Page): Promise<void> {
    const ramos = permanent(page, 'P1', 'Ramos, Dragon Engine');
    await passUntil(page, ramos.and(actionable(page)));
    await chooseAction(page, ramos, /Remove 5 \+1\/\+1 counters/);
    await confirmButton(page).click();
    // The ability resolves off the stack and leaves its mana floating; wait for it before casting.
    await passStackUntil(page, page.getByText(/Floating/).first());
  }

  // ── Dice-rolling Ancient Dragons ────────────────────────────────────────────────────────────
  /** Attack P2 with `dragon`, unblocked, and read the d20 the combat damage trigger rolled. */
  async function dragonHits(page: Page, dragon: string, p2Life: string): Promise<number> {
    await attack(page, [[dragon, 'P2']]);
    await gameOver(page);
    await expect(life(page, 'P2')).toHaveText(p2Life);
    const roll = await dieResult(page);
    expect(roll).toBeGreaterThanOrEqual(1);
    expect(roll).toBeLessThanOrEqual(20);
    return roll;
  }

  /** P2 blocks with Scenario Drake: no combat damage to a player, so no die is rolled. */
  const dragonBlocked =
    (dragon: string): Flow =>
    async (page) => {
      await attack(page, [[dragon, 'P2']]);
      await gameOver(page);
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(logLine(page, /rolls a d20/)).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Drake')).toHaveCount(1);
    };

  const copperHits = (): Flow => async (page) => {
    const roll = await dragonHits(page, 'Ancient Copper Dragon', '34');
    await expectTokens(page, 'P1', 'Treasure', roll);
  };

  const goldHits = (): Flow => async (page) => {
    const roll = await dragonHits(page, 'Ancient Gold Dragon', '33');
    await expectTokens(page, 'P1', 'Faerie Dragon', roll);
    await expect(keywordOn(page, 'P1', 'Faerie Dragon', 'flying')).toHaveCount(1);
  };

  const silverHits = (): Flow => async (page) => {
    const roll = await dragonHits(page, 'Ancient Silver Dragon', '32');
    await expect(seatHeader(page, 'P1')).toContainText(new RegExp(`hand ${roll}(?!\\d)`));
  };

  // Call the Spirit Dragons
  /** The lab ends the scenario with "winner (none)": the Dragons did not win it. */
  async function expectNoWinner(page: Page): Promise<void> {
    await passUntil(page, logLine(page, /game over/));
    await expect(logLine(page, /winner \(none\)/)).toBeVisible();
  }
  /** Play on to your next upkeep trigger: `dragon` gets its counter. */
  async function nextUpkeepCounter(page: Page, dragon: string): Promise<void> {
    await passUntil(page, counters(page, 'P1', dragon).filter({ hasText: '+1/+1' }));
  }

  const spiritCounters =
    (dragons: string[], none: string[] = []): Flow =>
    async (page) => {
      await nextUpkeepCounter(page, dragons[0]!);
      await settled(page);
      for (const dragon of dragons) await expectCounters(page, 'P1', dragon, '+1/+1', 1);
      for (const dragon of none) await expectCounters(page, 'P1', dragon, '+1/+1', 0);
      await expectNoWinner(page);
    };

  // ── Dracogenesis ────────────────────────────────────────────────────────────────────────────
  const freeCast =
    (spell: string, resolved: (page: Page) => Locator): Flow =>
    async (page) => {
      await cast(page, spell, {
        mode: /without paying its mana cost/,
        resolves: resolved(page),
      });
    };

  // ── Sarkhan Unbroken ────────────────────────────────────────────────────────────────────────
  const sarkhan = (page: Page): Locator => permanent(page, 'P1', 'Sarkhan Unbroken');

  async function sarkhanAbility(page: Page, ability: RegExp): Promise<void> {
    await passUntil(page, sarkhan(page).and(actionable(page)));
    await chooseAction(page, sarkhan(page), ability);
    await confirmActivation(page);
  }

  /** The +1: draw a card, then choose red for the mana. */
  async function sarkhanPlusOne(page: Page): Promise<void> {
    await sarkhanAbility(page, /\+1: Draw a card/);
    await press(page, /red|\{R\}/i);
  }

  // ── Scion of the Ur-Dragon ──────────────────────────────────────────────────────────────────
  async function scionSearch(page: Page): Promise<void> {
    const scion = permanent(page, 'P1', 'Scion of the Ur-Dragon');
    await passUntil(page, scion.and(actionable(page)));
    await chooseAction(page, scion, /Search your library for a Dragon permanent card/);
    await confirmActivation(page);
  }

  async function scionCopiesFireDragon(page: Page): Promise<void> {
    await scionSearch(page);
    await pickCard(page, 'Scenario Fire Dragon');
    await passStackUntil(page, permanent(page, 'P1', 'Scenario Fire Dragon'));
    await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Fire Dragon')).toHaveCount(1);
  }

  // ── Scion of Draco ──────────────────────────────────────────────────────────────────────────
  const scionCast =
    (check: (page: Page) => Promise<void> = async () => undefined): Flow =>
    async (page) => {
      await cast(page, 'Scion of Draco', { resolves: permanent(page, 'P1', 'Scion of Draco') });
      await expect(permanent(page, 'P1', 'Scion of Draco')).toHaveCount(1);
      await expect(hand(page, 'Scion of Draco')).toHaveCount(0);
      await check(page);
    };

  /** `name` has exactly the granted keywords in `has` and none of those in `lacks`. */
  async function expectKeywords(
    page: Page,
    seat: string,
    name: string,
    has: string[],
    lacks: string[],
  ): Promise<void> {
    await expect(permanent(page, seat, name)).toHaveCount(1);
    for (const keyword of has) await expect(keywordOn(page, seat, name, keyword)).toHaveCount(1);
    for (const keyword of lacks) await expect(keywordOn(page, seat, name, keyword)).toHaveCount(0);
  }

  // ── The World Tree ──────────────────────────────────────────────────────────────────────────
  const tree = (page: Page): Locator => permanent(page, 'P1', 'The World Tree');

  // ── Silumgar, the Drifting Death ────────────────────────────────────────────────────────────
  const SILUMGAR = 'Silumgar, the Drifting Death';

  return {
    // Ramos, Dragon Engine
    'ramos-flying': flying('Ramos, Dragon Engine'),
    'ramos-two-colors': async (page) => {
      await ramosCast('Scenario Boros Study', 2)(page);
      await expect(statsOf(page, 'P1', 'Ramos, Dragon Engine')).toHaveText('6/6');
    },
    'ramos-five-colors': ramosCast('Scenario Prismatic Study', 5),
    'ramos-colorless-spell': ramosCast('Scenario Trinket Study', 0),
    'ramos-opponent-spell': async (page) => {
      await gameOver(page);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ember Study')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Ramos, Dragon Engine')).toHaveCount(1);
      await expectCounters(page, 'P1', 'Ramos, Dragon Engine', '+1/+1', 0);
    },
    'ramos-mana': async (page) => {
      await ramosMana(page);
      await cast(page, 'Scenario Rainbow Study', {
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Rainbow Study'),
      });
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Rainbow Study')).toHaveCount(1);
      await expectCounters(page, 'P1', 'Ramos, Dragon Engine', '+1/+1', 5);
    },
    'ramos-mana-once-each-turn': async (page) => {
      await ramosMana(page);
      await cast(page, 'Scenario Ember Study', {
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Ember Study'),
      });
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ember Study')).toHaveCount(1);
      await expectCounters(page, 'P1', 'Ramos, Dragon Engine', '+1/+1', 6);
      // Six counters would pay again, but the ability is once each turn.
      await expectNotActionable(page, 'P1', 'Ramos, Dragon Engine');
    },

    // Goldspan Dragon
    'goldspan-keywords': async (page) => {
      await expectKeywords(page, 'P1', 'Goldspan Dragon', ['flying', 'haste'], []);
    },
    'goldspan-attacks': async (page) => {
      await attack(page, [['Goldspan Dragon', 'P2']]);
      await gameOver(page);
      await expectTokens(page, 'P1', 'Treasure', 1);
      await expect(life(page, 'P2')).toHaveText('36');
    },
    'goldspan-own-spell-targets': async (page) => {
      await cast(page, 'Scenario Growth', {
        targets: [['P1', 'Goldspan Dragon']],
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Growth'),
      });
      await expectTokens(page, 'P1', 'Treasure', 1);
      await expect(statsOf(page, 'P1', 'Goldspan Dragon')).toHaveText('7/7');
    },
    'goldspan-opponent-spell-targets': async (page) => {
      await gameOver(page);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Shock')).toHaveCount(1);
      await expectTokens(page, 'P1', 'Treasure', 1);
      await expect(permanent(page, 'P1', 'Goldspan Dragon')).toHaveCount(1);
      await expectTokens(page, 'P2', 'Treasure', 0);
    },
    'goldspan-ability-targets': async (page) => {
      const prod = permanent(page, 'P1', 'Scenario Prod');
      await passUntil(page, prod.and(actionable(page)));
      await chooseAction(page, prod, /Target creature gets \+1\/\+0/);
      const dragon = permanent(page, 'P1', 'Goldspan Dragon');
      await expect(dragon).toHaveClass(/targetable|actionable/);
      await dragon.click();
      await confirmButton(page).click();
      await passStackUntil(page, statsOf(page, 'P1', 'Goldspan Dragon').filter({ hasText: '5/4' }));
      await expectTokens(page, 'P1', 'Treasure', 0);
    },
    'goldspan-other-target': async (page) => {
      await cast(page, 'Scenario Growth', {
        targets: [['P1', 'Scenario Bear']],
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Growth'),
      });
      await expect(statsOf(page, 'P1', 'Scenario Bear')).toHaveText('5/5');
      await expectTokens(page, 'P1', 'Treasure', 0);
    },
    'goldspan-treasure-two-mana': async (page) => {
      await cast(page, 'Scenario Hoard', {
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Hoard'),
      });
      await expectTokens(page, 'P1', 'Treasure', 1);
      await cast(page, 'Scenario Twin Embers', {
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Twin Embers'),
      });
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Twin Embers')).toHaveCount(1);
      await expectTokens(page, 'P1', 'Treasure', 0);
    },
    'goldspan-treasure-one-color': async (page) => {
      await cast(page, 'Scenario Hoard', {
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Hoard'),
      });
      await expectTokens(page, 'P1', 'Treasure', 1);
      await expectStaysInHand(page, 'Scenario Split Embers');
    },
    'goldspan-opponent-treasure': async (page) => {
      await gameOver(page);
      await expectTokens(page, 'P2', 'Treasure', 1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Hoard')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Twin Embers')).toHaveCount(0);
    },
    'goldspan-treasure-one-color-control': async (page) => {
      await cast(page, 'Scenario Hoard', {
        resolves: inZone(page, 'P1', 'Graveyard', 'Scenario Hoard'),
      });
      await expectTokens(page, 'P1', 'Treasure', 1);
      await expect(hand(page, 'Scenario Twin Embers')).toHaveClass(/actionable/);
    },

    // Ancient Copper Dragon
    'copper-flying': flying('Ancient Copper Dragon'),
    'copper-hits-a': copperHits(),
    'copper-hits-b': copperHits(),
    'copper-hits-c': copperHits(),
    'copper-blocked': dragonBlocked('Ancient Copper Dragon'),

    // Ancient Gold Dragon
    'gold-flying': flying('Ancient Gold Dragon'),
    'gold-hits-a': goldHits(),
    'gold-hits-b': goldHits(),
    'gold-hits-c': goldHits(),
    'gold-blocked': dragonBlocked('Ancient Gold Dragon'),

    // Ancient Silver Dragon
    'silver-flying': flying('Ancient Silver Dragon'),
    'silver-hits-a': silverHits(),
    'silver-hits-b': silverHits(),
    'silver-hits-c': silverHits(),
    'silver-blocked': dragonBlocked('Ancient Silver Dragon'),
    'silver-keeps-hand': async (page) => {
      await attack(page, [['Ancient Silver Dragon', 'P2']]);
      await gameOver(page);
      await dieResult(page);
      await expect(logLine(page, /discard/i)).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Plains')).toHaveCount(0);
    },
    'silver-control-discards': async (page) => {
      await attack(page, []);
      await passUntil(page, page.getByText(/Discard down to seven cards/));
      await hand(page, 'Plains').first().click();
      await confirmButton(page).click();
      await gameOver(page);
      await expect(logLine(page, /rolls a d20/)).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Plains')).toHaveCount(1);
    },

    // Call the Spirit Dragons
    'spirit-indestructible': async (page) => {
      await expectKeywords(page, 'P1', 'Scenario Red Dragon', ['indestructible'], []);
      await expectKeywords(page, 'P1', 'Scenario Bear', [], ['indestructible']);
      await expectKeywords(page, 'P2', 'Scenario Ember Dragon', [], ['indestructible']);
    },
    'spirit-five-dragons-win': async (page) => {
      // The win ends the game, and the viewer moves on to its results page.
      await passUntil(page, page.getByText(/Game Over: Winner P1/));
      await expect(page.getByText('3/3', { exact: true })).toHaveCount(5);
    },
    'spirit-four-colors': spiritCounters([
      'Scenario White Dragon',
      'Scenario Blue Dragon',
      'Scenario Black Dragon',
      'Scenario Red Dragon',
    ]),
    'spirit-one-dragon-all-colors': async (page) => {
      await nextUpkeepCounter(page, 'Scenario Prism Dragon');
      await settled(page);
      await expectCounters(page, 'P1', 'Scenario Prism Dragon', '+1/+1', 5);
      await expectNoWinner(page);
    },
    'spirit-choose-red': async (page) => {
      const ember = page
        .locator('.decision-panel .panel-group')
        .filter({ has: page.getByText('Scenario Ember Dragon', { exact: true }) })
        .getByRole('button', { name: 'Put a counter on', exact: true });
      await passUntil(page, ember);
      await ember.click();
      await nextUpkeepCounter(page, 'Scenario Ember Dragon');
      await settled(page);
      await expectCounters(page, 'P1', 'Scenario Ember Dragon', '+1/+1', 1);
      await expectCounters(page, 'P1', 'Scenario Red Dragon', '+1/+1', 0);
    },
    'spirit-no-dragons-other-player': async (page) => {
      await passUntil(page, logLine(page, /Call the Spirit Dragons/).and(page.locator('.log *')));
      await settled(page);
      await expectCounters(page, 'P1', 'Scenario Bear', '+1/+1', 0);
      await expectCounters(page, 'P2', 'Scenario Ember Dragon', '+1/+1', 0);
    },

    // Dracogenesis
    'draco-free-dragon': async (page) => {
      await freeCast('Scenario Fire Dragon', (p) => permanent(p, 'P1', 'Scenario Fire Dragon'))(
        page,
      );
      await expect(permanent(page, 'P1', 'Scenario Fire Dragon')).toHaveCount(1);
    },
    'draco-free-kindred-dragon': async (page) => {
      await freeCast('Scenario Dragon Breath', (p) =>
        inZone(p, 'P1', 'Graveyard', 'Scenario Dragon Breath'),
      )(page);
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Dragon Breath')).toHaveCount(1);
    },
    'draco-not-for-others': async (page) => {
      await expectStaysInHand(page, 'Scenario Wurm');
    },
    'draco-opponents-own': async (page) => {
      await expectStaysInHand(page, 'Scenario Fire Dragon');
    },

    // Sarkhan Unbroken
    'sarkhan-plus-one': async (page) => {
      await sarkhanPlusOne(page);
      await passStackUntil(page, hand(page, 'Scenario Wurm'));
      await expectCounters(page, 'P1', 'Sarkhan Unbroken', 'loyalty', 5);
    },
    'sarkhan-minus-two': async (page) => {
      await sarkhanAbility(page, /−2: Create/);
      await passStackUntil(page, permanent(page, 'P1', 'Dragon'));
      await expectCounters(page, 'P1', 'Sarkhan Unbroken', 'loyalty', 2);
      await expect(statsOf(page, 'P1', 'Dragon')).toHaveText('4/4');
      await expect(keywordOn(page, 'P1', 'Dragon', 'flying')).toHaveCount(1);
    },
    'sarkhan-ultimate': async (page) => {
      await sarkhanAbility(page, /−8: Search/);
      await pickCard(page, 'Scenario Red Dragon');
      await pickCard(page, 'Scenario Blue Dragon');
      await press(page, /^Done/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Blue Dragon'));
      await expect(permanent(page, 'P1', 'Scenario Red Dragon')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Green Dragon')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Sarkhan Unbroken')).toHaveCount(1);
      // Five cards on top of 24; the two found left, so Green Dragon, the Shrine and Wurm stay.
      await expect(seatHeader(page, 'P1')).toContainText(/library 27(?!\d)/);
      await expect(logLine(page, /shuffle/i)).toBeVisible();
    },
    'sarkhan-ultimate-find-nothing': async (page) => {
      await sarkhanAbility(page, /−8: Search/);
      await press(page, 'Find nothing');
      await passStackUntil(page, logLine(page, /shuffle/i));
      await expectCounters(page, 'P1', 'Sarkhan Unbroken', 'loyalty', 1);
      await expect(seatHeader(page, 'P1')).toContainText(/library 25(?!\d)/);
      await expect(permanent(page, 'P1', 'Scenario Red Dragon')).toHaveCount(0);
    },
    'sarkhan-after-plus-one': async (page) => {
      await sarkhanPlusOne(page);
      await expectCounters(page, 'P1', 'Sarkhan Unbroken', 'loyalty', 10);
      await expectNotActionable(page, 'P1', 'Sarkhan Unbroken');
    },
    'sarkhan-low-loyalty': async (page) => {
      await passUntil(page, sarkhan(page).and(actionable(page)));
      await sarkhan(page).click();
      // With one ability offered, the click goes straight to its prompt: no list of abilities.
      await expect(page.getByText(/^Activate Sarkhan Unbroken/).first()).toBeVisible();
      await expect(page.locator('.source-actions .source-action-row')).toHaveCount(0);
      await confirmActivation(page);
      // That one ability is the +1: it asks for a color of mana and adds a loyalty counter.
      await press(page, /red|\{R\}/i);
      await expectCounters(page, 'P1', 'Sarkhan Unbroken', 'loyalty', 2);
    },
    'sarkhan-seven-loyalty': async (page) => {
      await passUntil(page, sarkhan(page).and(actionable(page)));
      await sarkhan(page).click();
      const rows = page.locator('.source-actions .source-action-row');
      await expect(rows.filter({ hasText: /\+1: Draw a card/ })).toHaveCount(1);
      await expect(rows.filter({ hasText: /−2: Create/ })).toHaveCount(1);
      await expect(rows.filter({ hasText: /−8/ })).toHaveCount(0);
    },

    // Scion of Draco
    'draco-domain-five': scionCast(async (page) => {
      await expectKeywords(page, 'P1', 'Scion of Draco', ['flying'], []);
    }),
    'draco-domain-two': scionCast(),
    'draco-domain-counts-types-once': async (page) => {
      await expectStaysInHand(page, 'Scion of Draco');
    },
    'draco-domain-opponent-lands': async (page) => {
      await expectStaysInHand(page, 'Scion of Draco');
    },
    'draco-color-keywords': async (page) => {
      const all = ['vigilance', 'hexproof', 'lifelink', 'first strike', 'trample'];
      const only = (...has: string[]): string[] => all.filter((k) => !has.includes(k));
      await expectKeywords(page, 'P1', 'Scenario White Knight', ['vigilance'], only('vigilance'));
      await expectKeywords(page, 'P1', 'Scenario Blue Drake', ['hexproof'], only('hexproof'));
      await expectKeywords(page, 'P1', 'Scenario Black Rat', ['lifelink'], only('lifelink'));
      await expectKeywords(
        page,
        'P1',
        'Scenario Red Goblin',
        ['first strike'],
        only('first strike'),
      );
      await expectKeywords(page, 'P1', 'Scenario Green Bear', ['trample'], only('trample'));
      await expectKeywords(
        page,
        'P1',
        'Scenario Azorius Knight',
        ['vigilance', 'hexproof'],
        only('vigilance', 'hexproof'),
      );
      await expectKeywords(page, 'P1', 'Scenario Golem', [], all);
      await expectKeywords(page, 'P1', 'Scion of Draco', ['flying'], all);
      // Tiles shrink until all eight fit, so none wraps to a row below the edge of your board.
      const desktop = page.viewportSize()!;
      const creatures = page.locator('.human-zone .me-zone').first().locator('.permanents');
      for (const width of [1100, 1280, 1366, 1440, 1600, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() => creatures.evaluate((zone) => zone.scrollHeight - zone.clientHeight), {
            message: `rows out of sight at ${width}px`,
          })
          .toBeLessThanOrEqual(1);
      }
      // On a phone your board grows with its rows, so no tile is cut off. Copies of the eight tiles
      // stand in for a board with more rows than its usual height holds.
      await page.setViewportSize({ width: 390, height: 844 });
      const cutTiles = () =>
        creatures.evaluate((zone) => {
          const copies = [...zone.querySelectorAll('.object')].map((tile) => tile.cloneNode(true));
          zone.append(...copies);
          const bottom = zone.getBoundingClientRect().bottom;
          const cut = [...zone.querySelectorAll('.object')].filter(
            (tile) => tile.getBoundingClientRect().bottom > bottom,
          ).length;
          for (const copy of copies) zone.removeChild(copy);
          return cut;
        });
      await expect.poll(cutTiles).toBe(0);
      await page.setViewportSize(desktop);
    },
    'draco-opponent-creatures': async (page) => {
      await expectKeywords(page, 'P2', 'Scenario Red Goblin', [], ['first strike']);
      await expectKeywords(page, 'P2', 'Scenario White Knight', [], ['vigilance']);
    },

    // Scion of the Ur-Dragon
    'scion-copies-dragon': async (page) => {
      await scionCopiesFireDragon(page);
      await expect(statsOf(page, 'P1', 'Scenario Fire Dragon')).toHaveText('6/6');
      await expect(keywordOn(page, 'P1', 'Scenario Fire Dragon', 'haste')).toHaveCount(1);
      await expect(keywordOn(page, 'P1', 'Scenario Fire Dragon', 'flying')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scion of the Ur-Dragon')).toHaveCount(0);
      await expect(logLine(page, /shuffle/i)).toBeVisible();
    },
    'scion-finds-nothing': async (page) => {
      await scionSearch(page);
      await passStackUntil(page, logLine(page, /shuffle/i));
      await expect(statsOf(page, 'P1', 'Scion of the Ur-Dragon')).toHaveText('4/4');
      await expect(keywordOn(page, 'P1', 'Scion of the Ur-Dragon', 'flying')).toHaveCount(1);
      await expect(seatHeader(page, 'P1')).toContainText(/library 26(?!\d)/);
    },
    'scion-flying': flying('Scion of the Ur-Dragon'),
    'scion-copy-wears-off': async (page) => {
      await scionCopiesFireDragon(page);
      await attack(page, []);
      await passUntil(page, permanent(page, 'P1', 'Scion of the Ur-Dragon'));
      await expect(statsOf(page, 'P1', 'Scion of the Ur-Dragon')).toHaveText('4/4');
      await expect(keywordOn(page, 'P1', 'Scion of the Ur-Dragon', 'flying')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Fire Dragon')).toHaveCount(1);
    },
    'scion-copy-loses-ability': async (page) => {
      await scionCopiesFireDragon(page);
      await expect(statsOf(page, 'P1', 'Scenario Fire Dragon')).toHaveText('6/6');
      // Four Wastes and the copy could pay again, but the copy has no search ability.
      await expectNotActionable(page, 'P1', 'Scenario Fire Dragon');
    },

    // The World Tree
    'tree-enters-tapped': async (page) => {
      await playLand(page, 'The World Tree');
      await expect(tree(page)).toHaveCount(1);
      await expect(tree(page).locator('.tap-badge')).toHaveCount(1);
    },
    'tree-taps-for-green': async (page) => {
      await cast(page, 'Scenario Sapling', { resolves: permanent(page, 'P1', 'Scenario Sapling') });
      await expect(permanent(page, 'P1', 'Scenario Sapling')).toHaveCount(1);
      await expect(tree(page).locator('.tap-badge')).toHaveCount(1);
    },
    'tree-taps-for-green-offers': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Sapling')).toHaveClass(/actionable/);
      await expect(hand(page, 'Scenario Ember')).not.toHaveClass(/actionable/);
      await expect(hand(page, 'Scenario Ember')).toHaveCount(1);
    },
    'tree-five-lands-no-grant': async (page) => {
      await expectStaysInHand(page, 'Scenario Ember');
    },
    'tree-six-lands-grant': async (page) => {
      await cast(page, 'Scenario Prism', { resolves: permanent(page, 'P1', 'Scenario Prism') });
      await expect(permanent(page, 'P1', 'Scenario Prism')).toHaveCount(1);
    },
    'tree-finds-gods': async (page) => {
      await passUntil(page, tree(page).and(actionable(page)));
      await chooseAction(page, tree(page), /Search your library for any number of God cards/);
      await confirmActivation(page);
      await pickCard(page, 'Scenario Sky God');
      await pickCard(page, 'Scenario Sea God');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Sea God'));
      await expect(permanent(page, 'P1', 'Scenario Sky God')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Angel')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'The World Tree')).toHaveCount(1);
      await expect(seatHeader(page, 'P1')).toContainText(/library 25(?!\d)/);
      await expect(logLine(page, /shuffle/i)).toBeVisible();
    },
    'tree-nine-other-lands': async (page) => {
      await settled(page);
      await expect(tree(page)).toHaveCount(1);
      await tree(page).click({ trial: true });
      await expect(
        page.locator('.source-actions .source-action-row').filter({ hasText: /God cards/ }),
      ).toHaveCount(0);
      await expect(seatHeader(page, 'P1')).toContainText(/library 25(?!\d)/);
    },

    // Silumgar, the Drifting Death
    'silumgar-keywords': async (page) => {
      await expectKeywords(page, 'P1', SILUMGAR, ['flying', 'hexproof'], []);
    },
    'silumgar-attacks': async (page) => {
      await attack(page, [[SILUMGAR, 'P2']]);
      await gameOver(page);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Squire')).toHaveCount(1);
      await expect(statsOf(page, 'P2', 'Scenario Ox')).toHaveText('1/2');
      await expect(statsOf(page, 'P3', 'Scenario Squire')).toHaveText('1/1');
      await expect(statsOf(page, 'P1', 'Scenario Bear')).toHaveText('2/2');
    },
    'silumgar-two-dragons': async (page) => {
      await attack(page, [
        [SILUMGAR, 'P2'],
        ['Scenario Whelp', 'P2'],
      ]);
      await press(page, /Silumgar/);
      await gameOver(page);
      await expect(statsOf(page, 'P2', 'Scenario Ox')).toHaveText('0/1');
    },
    'silumgar-split-attack': async (page) => {
      await attack(page, [
        [SILUMGAR, 'P2'],
        ['Scenario Whelp', 'P3'],
      ]);
      await press(page, /\(for P2\)/);
      await gameOver(page);
      await expect(statsOf(page, 'P2', 'Scenario Ox')).toHaveText('1/2');
      await expect(statsOf(page, 'P3', 'Scenario Ox')).toHaveText('1/2');
    },
    'silumgar-non-dragon-attacks': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await gameOver(page);
      await expect(logLine(page, new RegExp(`${SILUMGAR} — Whenever`))).toHaveCount(0);
      await expect(statsOf(page, 'P2', 'Scenario Ox')).toHaveText('2/3');
    },
    'silumgar-opponent-dragon': async (page) => {
      await noBlocks(page);
      await gameOver(page);
      await expect(logLine(page, new RegExp(`${SILUMGAR} — Whenever`))).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Squire')).toHaveCount(1);
      await expect(statsOf(page, 'P1', 'Scenario Squire')).toHaveText('1/1');
    },
    'silumgar-until-end-of-turn': async (page) => {
      await attack(page, [[SILUMGAR, 'P2']]);
      await gameOver(page);
      await expect(statsOf(page, 'P2', 'Scenario Ox')).toHaveText('2/3');
    },
  };
}
