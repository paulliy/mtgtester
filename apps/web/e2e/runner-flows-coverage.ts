import { expect, type Locator, type Page } from '@playwright/test';
import { hand, permanent, seatZone } from './pr09-viewer-helpers';

type Flow = (page: Page) => Promise<void>;
type Helpers = {
  passUntil: (page: Page, target: Locator) => Promise<void>;
  passStackUntil: (page: Page, target: Locator) => Promise<void>;
};

/**
 * Viewer flows for the coverage hill-climb PRs: one representative card per new engine feature
 * (sacrifice-unless lands and creatures, counter-unless-pay taxes, clones with added types, edicts,
 * life gained this turn, variable-count "up to N target" spells and abilities, shield counters,
 * mass subjects, two-tribe subjects, cast-from-hand and raid conditions, and the turn-history
 * conditions: revolt, descend, a card leaving a graveyard, permanents entering and creatures dying,
 * the sacrificed creature's power, a creature dealing damage equal to its power, evoke, umbra
 * armor, dredge, delve, mana value bounds on searches, search filters by power, entering
 * toughness, a creature type chosen as a spell resolves, conditional and target-dependent self
 * cost reductions, party counts, compound reducer filters, an ability's own activation discount,
 * combat damage to a player or planeswalker, counters that put the spell on the library, targeted
 * extra turns, every player's wheel, "discard two unless you discard an artifact", area fogs,
 * cycling triggers, "cycle or discard", crimes, "when you cast this spell", artifact types as
 * subjects, land mana riders, "that many" counters, "you win the game", counters on the
 * enchanted creature, "that player sacrifices" at each upkeep, "deals damage" triggers, damage to an
 * opponent of an Aura's controller, predefined tokens, an extra turn that ends in a loss, the Pact
 * upkeep payment, doubling a life total, an either-or additional cost, a "discard a creature card"
 * activation cost, "for each creature destroyed this way", a countered spell's controller, and three
 * cards the card compiler's API run compiled: Culling Ritual, Aetherflux Reservoir and The Reaver Cleaver,
 * "you control enchanted creature", an anthem for creatures with flying, a target "that was dealt
 * damage this turn", shuffling a graveyard into a library, "you can't cast creature spells" and
 * "you have hexproof", an impulse draw that lasts through your next turn, a bounce that draws if you
 * controlled the permanent, adding a counter then doubling, "unless you control a basic land",
 * cost reductions for graveyard casts and other players' turns, creatures damaging themselves, and
 * putting a land from your hand onto the battlefield tapped, life equal to the damage dealt this
 * way, X counters on each creature, an additional draw-step draw, a nontoken edict, a blocks
 * trigger for creatures with defender, a basic land card from your hand, "as long as" statics,
 * "can't attack or block unless", pump keyword lists, and "you may sacrifice …; when/if you do"),
 * abilities that trigger an additional time, magecraft copies, permanents that don't untap, Auras
 * and creatures that stop attacks and blocks, statics that work from the graveyard, discounted
 * activations, granted cascade and convoke, smaller hand sizes, toughness as combat damage, and
 * attackers every able creature must block, spells and abilities with X targets, "twice X" tokens,
 * paying {X} as a trigger resolves, "if you do" / "when you do" riders on an optional action, mana
 * multipliers, storage lands, uncounterable spells, phasing out by an ability, ward costs, draw
 * replacements, attacker limits, life totals exchanged with toughness, alternative costs from
 * another permanent, token replacements, types in every zone, Junk tokens, historic cards, limits
 * on casting, drawing and playing lands, echo, protection from a chosen quality, and Curses on a
 * player's permanents, cycling, unearth, retrace, flashback and scavenge given to cards in a hand or
 * graveyard, an opponent's emblem, waterbend costs, "has all activated abilities of", devour
 * affinity for a subtype, tempting offers, damage any player may take, creature types every player chooses,
 * odd or even mana values, what each player keeps, tokens with prowess, and counts taken from attached
 * Equipment, revealed cards and opponents' lands, costs that scale with the game state, and combat
 * rules for a turn, Role tokens, abilities quoted for a turn, votes counted one by one, and
 * villainous choices, one target for each opponent, copied activated abilities, and searches and
 * draws offered to several players.
 */
export function coverageFlows(h: Helpers): Record<string, Flow> {
  const { passUntil, passStackUntil } = h;

  const confirmButton = (page: Page): Locator =>
    page.getByRole('button', { name: 'Confirm', exact: true });
  const logLine = (page: Page, text: string | RegExp): Locator =>
    page.locator('.log').getByText(text).first();
  const life = (page: Page, seat: string): Locator =>
    page.locator(`${seat === 'P1' ? '.human-zone' : `.opponent[data-seat="${seat}"]`} .life-badge`);
  const inZone = (page: Page, seat: string, zone: string, name: string | RegExp): Locator =>
    seatZone(page, seat, zone).getByRole('img', { name, exact: typeof name === 'string' });
  const actionable = (page: Page): Locator => page.locator('.actionable');
  /** P1's clickable graveyard thumbnail for `name` (graveyard activations start there). */
  const graveyardThumb = (page: Page, name: string): Locator =>
    seatZone(page, 'P1', 'Graveyard')
      .locator('.zone-card-thumb')
      .filter({ has: page.getByRole('img', { name, exact: true }) });
  const tapBadge = (page: Page, seat: string, name: string): Locator =>
    permanent(page, seat, name).locator('.tap-badge');
  const gameOver = (page: Page): Locator => logLine(page, /game over/);
  /** How many tapped copies of `name` `seat` controls, counting a stacked tile's badge. */
  async function tappedCopies(page: Page, seat: string, name: string): Promise<number> {
    const tiles = permanent(page, seat, name).filter({ has: page.locator('.tap-badge') });
    let total = 0;
    for (let i = 0; i < (await tiles.count()); i++) {
      const badge = await tiles.nth(i).locator('.stack-count-badge').allInnerTexts();
      total += badge.length > 0 ? Number(badge[0]!.replace(/\D/g, '')) : 1;
    }
    return total;
  }
  /** The decision-panel button `verb` for the option about the card named `card`. */
  const cardChoice = (page: Page, card: string, verb: string): Locator =>
    page
      .locator('.decision-panel .panel-group')
      .filter({ has: page.getByText(card, { exact: true }) })
      .getByRole('button', { name: verb, exact: true });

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

  /**
   * Answer a sacrifice-unless trigger by returning `card`: the choice is made on the board, the
   * way Simic Growth Chamber's is, and the source's "Sacrifice" button is the other way out.
   */
  async function returnOnBoard(
    page: Page,
    source: string,
    seat: string,
    card: string,
  ): Promise<void> {
    await passStackUntil(page, page.getByRole('button', { name: `Sacrifice ${source}` }));
    const chosen = permanent(page, seat, card).first();
    await expect(chosen).toHaveClass(/actionable|targetable/);
    await chosen.click();
    const confirm = confirmButton(page);
    if ((await confirm.isVisible()) && (await confirm.isEnabled())) await confirm.click();
  }

  /** Click a hand card, pick its Cast mode when it offers more than one, and open the cast. */
  async function copyWithPhantasmalImage(page: Page): Promise<void> {
    const image = hand(page, 'Phantasmal Image');
    await passUntil(page, image.and(page.locator('.actionable')));
    await image.click();
    await confirmButton(page).click();
    const choice = cardChoice(page, 'Scenario Ogre', 'Copy');
    await passStackUntil(page, choice);
    await choice.click();
    await passUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
  }
  async function startCast(page: Page, name: string): Promise<void> {
    const source = hand(page, name);
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const modes = page.locator('.source-actions .source-action-row button');
    if ((await modes.count()) > 1)
      await modes
        .filter({ has: page.locator('span', { hasText: /^Cast$/ }) })
        .first()
        .click();
  }

  const visibleSoon = (locator: Locator): Promise<boolean> =>
    locator.waitFor({ state: 'visible', timeout: 1_500 }).then(
      () => true,
      () => false,
    );

  /**
   * Answer an "up to N target" prompt: click each of `targets`, then "Choose no more targets" when
   * `stopEarly`. The prompt comes once the cast or activation is confirmed, or straight away.
   */
  async function chooseUpTo(page: Page, targets: string[], stopEarly: boolean): Promise<void> {
    const prompt = page.getByRole('button', { name: /^Target |Choose no more targets/ }).first();
    const confirm = confirmButton(page);
    if (!(await visibleSoon(prompt)) && (await visibleSoon(confirm))) await confirm.click();
    for (const target of targets)
      await page
        .getByRole('button', { name: new RegExp(`Target ${target}`) })
        .first()
        .click();
    // "Choose no more targets" ends the announcement itself; taking all N may still need Confirm.
    if (stopEarly) await page.getByRole('button', { name: /Choose no more targets/ }).click();
    else if (await visibleSoon(confirm)) await confirm.click();
  }

  /** Open a hand card's cast and answer its "up to N" target prompt. */
  async function castChoosing(
    page: Page,
    name: string,
    targets: string[],
    stopEarly: boolean,
  ): Promise<void> {
    await startCast(page, name);
    await chooseUpTo(page, targets, stopEarly);
  }

  /** Activate the only ability of the P1 permanent `name` and answer its "up to N" prompt. */
  async function activateChoosing(
    page: Page,
    name: string,
    targets: string[],
    stopEarly: boolean,
  ): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    await chooseUpTo(page, targets, stopEarly);
  }

  /** Cast one of several same-named hand cards that need no targets. */
  async function castFirstOf(page: Page, name: string): Promise<void> {
    const card = hand(page, name).first();
    await passUntil(page, card.and(actionable(page)));
    await card.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Activate the only ability of the P1 permanent `name`, confirming when the viewer asks. */
  async function activateOnly(page: Page, name: string): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** Activate the ability of the P1 permanent `name` whose button matches `label`. */
  async function activateNamed(page: Page, name: string, label: RegExp): Promise<void> {
    // With two copies on the battlefield, the first may already be tapped.
    const source = permanent(page, 'P1', name).and(actionable(page)).first();
    await passUntil(page, source);
    await source.click();
    const button = page.locator('.source-actions').getByRole('button', { name: label }).first();
    if (await visibleSoon(button)) await button.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast or play the known top card of P1's library. */
  async function castTopOfLibrary(page: Page, name: string): Promise<void> {
    const top = libraryTop(page, name);
    await passStackUntil(page, top.and(actionable(page)));
    await top.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Activate the only ability of the P1 permanent `name` at the P1 graveyard card `target`. */
  async function activateAtGraveyard(page: Page, name: string, target: string): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const card = inZone(page, 'P1', 'Graveyard', target);
    if (await visibleSoon(card)) await card.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast the hand card `name` at the card `target` in `seat`'s graveyard. */
  async function castAtGraveyard(
    page: Page,
    name: string,
    seat: string,
    target: string,
  ): Promise<void> {
    await startCast(page, name);
    const card = inZone(page, seat, 'Graveyard', target).first();
    if (await visibleSoon(card)) await card.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Activate the {X} ability of the P1 permanent `name` for `x`. */
  async function activateWithX(page: Page, name: string, x: number): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** The only decision-panel button for the option about the card named `card`. */
  const panelPick = (page: Page, card: string): Locator =>
    page
      .locator('.decision-panel .panel-group')
      .filter({ has: page.getByText(card, { exact: true }) })
      .getByRole('button')
      .first();
  const keyword = (page: Page, seat: string, name: string, word: string): Locator =>
    permanent(page, seat, name).locator(`.keywords[title*="${word}" i]`);
  /** One tile of `count` identical P1 tokens. */
  const stackedTokens = (page: Page, name: string, count: number): Locator =>
    permanent(page, 'P1', name).filter({
      has: page.locator('.stack-count-badge').filter({ hasText: String(count) }),
    });
  const powerToughness = (page: Page, seat: string, name: string, pt: string): Locator =>
    permanent(page, seat, name).locator('.pt').filter({ hasText: pt });

  /** Pay a cost or answer a choice with the P1 permanent `name`, on the board. */
  async function chooseOnBoard(page: Page, name: string): Promise<void> {
    const chosen = permanent(page, 'P1', name).first();
    await expect(chosen).toHaveClass(/actionable|targetable/);
    await chosen.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast a hand card with no targets and wait for the spell to resolve. */
  async function cast(page: Page, name: string, resolves: RegExp): Promise<void> {
    await startCast(page, name);
    const confirm = confirmButton(page);
    if (
      await confirm.waitFor({ state: 'visible', timeout: 1_000 }).then(
        () => true,
        () => false,
      )
    )
      await confirm.click();
    await passStackUntil(page, logLine(page, resolves));
  }

  /** Cast Cornered by Black Mages at P2 by clicking P2's name bar, and wait for it to resolve. */
  async function cornerP2(page: Page): Promise<void> {
    await startCast(page, 'Cornered by Black Mages');
    const p2 = page.locator('.opponent[data-seat="P2"]');
    await expect(p2).toHaveClass(/targetable/);
    await p2.locator('> header').click();
    await confirmButton(page).click();
    await passStackUntil(page, logLine(page, /Cornered by Black Mages[^]*resolves/));
    await passUntil(page, permanent(page, 'P1', 'Wizard').first());
  }

  /** P2 casts Scenario Bolt at P1; P1 answers with Syncopate for X=1 and lets the game run out. */
  async function syncopateTheBolt(page: Page): Promise<void> {
    const bolt = page.locator('.stack li', { hasText: 'Scenario Bolt' });
    const syncopate = hand(page, 'Syncopate');
    await passUntil(page, bolt);
    await passUntil(page, syncopate.and(actionable(page)));
    await syncopate.click();
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill('1');
    await row.getByRole('button').click();
    await expect(bolt.first()).toHaveClass(/targetable/);
    await bolt.first().click();
    await confirmButton(page).click();
    await passUntil(page, gameOver(page));
    await expect(inZone(page, 'P1', 'Graveyard', 'Syncopate')).toHaveCount(1);
  }

  /** Several triggers of `source` at once: put the first offered one on the stack. */
  async function orderTriggers(page: Page, source: string): Promise<void> {
    const trigger = page.getByRole('button', { name: new RegExp(`^${source}: `) }).first();
    await passStackUntil(page, trigger);
    await trigger.click();
  }

  /** Declare each [creature, defender] attack in the attack panel, the rest not attacking. */
  async function attack(page: Page, attacks: Array<[string, string]>): Promise<void> {
    const declare = page.getByRole('button', { name: /Declare attackers/ });
    await passUntil(page, declare);
    await declare.click();
    for (const [creature, defender] of attacks)
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: creature })
        .getByRole('button', { name: defender })
        .click();
    await page.getByRole('button', { name: 'Confirm attacks' }).click();
  }

  /** Attack P2 with each of the `count` same-named creatures `name`, one combat row each. */
  async function attackWithEach(page: Page, name: string, count: number): Promise<void> {
    const declare = page.getByRole('button', { name: /Declare attackers/ });
    await passUntil(page, declare);
    await declare.click();
    const rows = page.locator('.combat-assignment-row').filter({ hasText: name });
    await expect(rows).toHaveCount(count);
    for (let i = 0; i < count; i++) await rows.nth(i).getByRole('button', { name: 'P2' }).click();
    await page.getByRole('button', { name: 'Confirm attacks' }).click();
  }

  /** King Macar's untap trigger is on its way to the stack: aim it at Scenario Ogre. */
  async function kingMacarTargetsOgre(page: Page): Promise<void> {
    const ogre = permanent(page, 'P2', 'Scenario Ogre').first();
    await passStackUntil(page, ogre.and(page.locator('.targetable')));
    await ogre.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast a hand card at one [seat, name] permanent target and wait for it to resolve. */
  async function castAt(page: Page, name: string, target: [string, string], resolves: RegExp) {
    await startCast(page, name);
    const chosen = permanent(page, target[0], target[1]).first();
    await expect(chosen).toHaveClass(/targetable|actionable/);
    await chosen.click();
    await confirmButton(page).click();
    await passStackUntil(page, logLine(page, resolves));
  }

  /** Activate Altar of Dementia at P2 and sacrifice `victim` for its cost. */
  async function altarSacrificing(page: Page, victim: string): Promise<void> {
    const altar = permanent(page, 'P1', 'Altar of Dementia').first();
    await passUntil(page, altar.and(actionable(page)));
    await altar.click();
    const p2 = page.locator('.opponent[data-seat="P2"]');
    await expect(p2).toHaveClass(/targetable/);
    await p2.locator('> header').click();
    await confirmButton(page).click();
    await expect(page.getByText(/to sacrifice as an activation cost/).first()).toBeVisible();
    await permanent(page, 'P1', victim).first().click();
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** Cast Rabid Bite: your `biter`, then P2's `prey`. */
  async function bite(page: Page, biter: string, prey: string): Promise<void> {
    await startCast(page, 'Rabid Bite');
    for (const [seat, name] of [
      ['P1', biter],
      ['P2', prey],
    ] as const) {
      const chosen = permanent(page, seat, name).first();
      await expect(chosen).toHaveClass(/targetable|actionable/);
      await chosen.click();
    }
    await confirmButton(page).click();
  }

  /** The pending search's button for the card named `card`. */
  const searchChoice = (page: Page, card: string): Locator =>
    page
      .locator('.decision-panel .panel-group')
      .filter({ has: page.getByText(card, { exact: true }) })
      .getByRole('button')
      .first();

  /** Cast Green Sun's Zenith for `x`. */
  async function castZenith(page: Page, x: number): Promise<void> {
    await startCast(page, "Green Sun's Zenith");
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** Cast `name`, a spell with no targets, for `x`. */
  async function castWithX(page: Page, name: string, x: number): Promise<void> {
    await startCast(page, name);
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast `name` with `x` at the permanent `target` ([player, card]). */
  async function castWithXAt(
    page: Page,
    name: string,
    x: number,
    target: [string, string],
  ): Promise<void> {
    await startCast(page, name);
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    const chosen = permanent(page, target[0], target[1]).first();
    await expect(chosen).toHaveClass(/targetable|actionable/);
    await chosen.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast `name` with `x`, then click each of `targets` in its "Target …" prompt. */
  async function castWithXChoosing(
    page: Page,
    name: string,
    x: number,
    targets: string[],
    stopEarly = false,
  ): Promise<void> {
    await startCast(page, name);
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    await chooseUpTo(page, targets, stopEarly);
  }

  /** Cast Slice from the Shadows with `x` on P2's `target`. */
  async function sliceWithX(page: Page, x: number, target: string): Promise<void> {
    await startCast(page, 'Slice from the Shadows');
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    const chosen = permanent(page, 'P2', target).first();
    await expect(chosen).toHaveClass(/targetable|actionable/);
    await chosen.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Cast `name` from exile through the "playable now" strip. */
  async function castExiled(page: Page, name: string): Promise<void> {
    const play = page
      .locator('.playable-now')
      .getByRole('button', { name: new RegExp(name) })
      .first();
    await passUntil(page, play);
    await play.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Activate Birthing Pod sacrificing `victim`, the only creature, so the sacrifice is forced. */
  async function podSacrificing(page: Page, victim: string): Promise<void> {
    await activateOnly(page, 'Birthing Pod');
    await expect(page.locator('.log').getByText(`sacrifices ${victim}`).first()).toBeVisible();
  }

  /** A pending keep/search choice: the decision-panel button for `card`, else the board permanent. */
  async function keepChoosing(page: Page, seat: string, card: string): Promise<void> {
    const button = searchChoice(page, card);
    const onBoard = permanent(page, seat, card)
      .first()
      .and(page.locator('.actionable, .targetable'));
    await passStackUntil(page, button.or(onBoard));
    if (await button.isVisible()) await button.click();
    else await onBoard.click();
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** The card named `name` in P1's "Top of library" strip. */
  const libraryTop = (page: Page, name: string): Locator =>
    page
      .locator('.zone-card-thumb')
      .filter({ has: page.getByRole('img', { name, exact: true }) })
      .first();

  /** Activate Field of Ruin's destroy ability at the P2 land `target`. */
  async function fieldOfRuinAt(page: Page, target: string): Promise<void> {
    const field = permanent(page, 'P1', 'Field of Ruin').first();
    await passUntil(page, field.and(actionable(page)));
    await field.click();
    const rows = page.locator('.source-actions .source-action-row button');
    if ((await rows.count()) > 1)
      await rows
        .filter({ hasText: /Destroy/ })
        .first()
        .click();
    const chosen = permanent(page, 'P2', target).first();
    await expect(chosen).toHaveClass(/targetable|actionable/);
    await chosen.click();
    await confirmButton(page).click();
  }

  /** Cast Kindred Dominance and name `type` as it resolves. */
  async function dominanceNaming(page: Page, type: string): Promise<void> {
    await startCast(page, 'Kindred Dominance');
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
    const named = page.locator('.decision-panel').getByRole('button', { name: type, exact: true });
    await passStackUntil(page, named);
    await named.click();
  }

  /** Answer a pending choice by its button `name`, in the decision panel or the quick actions. */
  async function decide(page: Page, name: string): Promise<void> {
    const button = page
      .locator('.decision-panel, .quick-actions')
      .getByRole('button', { name, exact: true })
      .first();
    await passStackUntil(page, button);
    await button.click();
  }

  /** Answer each choice in turn with the decision panel's button for the card named. */
  async function pickEach(page: Page, cards: readonly string[]): Promise<void> {
    for (const card of cards) {
      const pick = searchChoice(page, card);
      await passStackUntil(page, pick);
      await pick.click();
    }
  }

  /** Choose the opponent `seat` in the decision panel. */
  async function chooseOpponent(page: Page, seat: string): Promise<void> {
    const button = page
      .locator('.decision-panel')
      .getByRole('button', { name: new RegExp(`${seat}\\b|^Choose$`) })
      .first();
    const header = page.locator(`.opponent[data-seat="${seat}"]`);
    const onBoard = header.and(page.locator('.targetable'));
    await passStackUntil(page, button.or(onBoard).first());
    if (await onBoard.isVisible()) await header.locator('> header').click();
    else await button.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Answer a replacement-order question by applying `source`'s effect first. */
  async function applyFirst(page: Page, source: string): Promise<void> {
    const choice = cardChoice(page, source, 'Apply first');
    await passStackUntil(page, choice);
    await choice.click();
  }

  /** Cast a hand card at one [seat, name] permanent target, without waiting for it to resolve. */
  async function castTargeting(page: Page, name: string, target: [string, string]): Promise<void> {
    await startCast(page, name);
    const chosen = permanent(page, target[0], target[1]).first();
    await expect(chosen).toHaveClass(/targetable|actionable/);
    await chosen.click();
    await confirmButton(page).click();
  }
  /** Cast `name`, which has no target, for `x`. */
  async function castWithX(page: Page, name: string, x: number): Promise<void> {
    await startCast(page, name);
    const row = page.locator('.source-actions .x-group');
    await row.getByRole('spinbutton').fill(String(x));
    await row.getByRole('button').click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }
  /** Exile Naga Fleshcrafter from the graveyard for its renew ability on Scenario Ogre. */
  async function renewNaga(page: Page): Promise<void> {
    const thumb = graveyardThumb(page, 'Naga Fleshcrafter');
    await passUntil(page, thumb.and(actionable(page)));
    await thumb.click();
    await permanent(page, 'P1', 'Scenario Ogre').first().click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
    await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '6/6'));
  }
  /** Answer "you may have it enter as a copy" once it is asked; null enters it as itself. */
  async function enterAsCopy(page: Page, of: string | null): Promise<void> {
    const choice =
      of === null
        ? page.getByRole('button', { name: 'Enter normally' })
        : cardChoice(page, of, 'Copy');
    await passStackUntil(page, choice);
    await choice.click();
  }
  /** Activate a permanent's one targeted ability (by its button when it has others). */
  async function activateAtPermanent(
    page: Page,
    name: string,
    label: RegExp,
    target: [string, string],
  ): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const button = page.locator('.source-actions').getByRole('button', { name: label }).first();
    if (await visibleSoon(button)) await button.click();
    await permanent(page, target[0], target[1]).first().click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** Begin activating a permanent's ability whose targets are then picked one after another. */
  async function startActivation(page: Page, name: string, label: RegExp): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const button = page.locator('.source-actions').getByRole('button', { name: label }).first();
    if (await visibleSoon(button)) await button.click();
  }

  /** Exile a card from P2's graveyard with a permanent's targeted ability. */
  async function exileFrom(page: Page, name: string, target: string): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    if (!(await visibleSoon(confirmButton(page))))
      await page.locator('.source-actions .source-action-row button').first().click();
    await inZone(page, 'P2', 'Graveyard', target).click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }

  /** The button in a player's row of the choice panel. */
  const panelPlayer = (page: Page, seat: string): Locator =>
    page
      .locator('.panel-group')
      .filter({ has: page.locator('.group-player', { hasText: seat }) })
      .getByRole('button')
      .first();

  /** Cast a hand card with no targets, without waiting for it to resolve. */
  async function castOnly(page: Page, name: string): Promise<void> {
    await startCast(page, name);
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** Click a hand card and pick the Cast row whose text matches `mode`, when it offers several. */
  async function startCastMode(page: Page, name: string, mode: RegExp): Promise<void> {
    const source = hand(page, name);
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const rows = page.locator('.source-actions .source-action-row button');
    if ((await rows.count()) > 1) await rows.filter({ hasText: mode }).first().click();
  }

  /**
   * Activate `ability` of the P1 permanent `source` at the stack entry showing `entry` (Strionic
   * Resonator, Drafna): pass until the entry and the activation are both offered, then target it.
   */
  async function activateAtStack(
    page: Page,
    source: string,
    ability: RegExp,
    entry: RegExp,
  ): Promise<void> {
    const onStack = page.locator('.stack li', { hasText: entry }).first();
    // A spell just cast may not be drawn yet: passing before it shows would resolve it.
    if (!(await visibleSoon(onStack))) await passUntil(page, onStack);
    const permanentTile = permanent(page, 'P1', source).first();
    await expect(permanentTile).toHaveClass(/actionable/);
    await permanentTile.click();
    const rows = page.locator('.source-actions .source-action-row button');
    if ((await rows.count()) > 1) await rows.filter({ hasText: ability }).first().click();
    if (!(await visibleSoon(onStack.and(page.locator('.targetable'))))) {
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
    }
    await expect(onStack).toHaveClass(/targetable/);
    await onStack.click();
    await confirmButton(page).click();
  }

  /** Hold priority over `first` on the stack and cast `counter` at it. */
  async function counterOnStack(page: Page, counter: string, first: string): Promise<void> {
    const onStack = page.locator('.stack li', { hasText: first });
    await passUntil(page, onStack.first());
    const card = hand(page, counter);
    await passUntil(page, card.and(actionable(page)));
    await card.click();
    await expect(onStack.first()).toHaveClass(/targetable/);
    await onStack.first().click();
    await confirmButton(page).click();
    await passStackUntil(page, inZone(page, 'P1', 'Graveyard', counter));
  }

  /** The action-log lines saying `seat` will take an extra turn from Time Warp. */
  const extraTurnLine = (page: Page, seat: string): Locator =>
    page
      .locator('.log .line')
      .filter({ has: page.locator('.actor', { hasText: new RegExp(`^${seat}$`) }) })
      .filter({ hasText: 'will take an extra turn after this one (Time Warp)' });

  /** Cast a hand card at a seat by clicking its name bar (P1 is the human zone's header). */
  async function castAtSeat(page: Page, name: string, seat: string): Promise<void> {
    await startCast(page, name);
    await expect(page.getByText(/Target 1 of 1/).first()).toBeVisible();
    await page
      .locator(seat === 'P1' ? '.human-zone > header' : `.opponent[data-seat="${seat}"] > header`)
      .click();
    await confirmButton(page).click();
  }

  /** Answer a proliferate choice on the P1 permanent `name` with yes. */
  async function proliferateOne(page: Page, name: string): Promise<void> {
    const chosen = permanent(page, 'P1', name).and(actionable(page));
    await passUntil(page, chosen);
    await chosen.click();
    await page
      .locator('.source-actions .source-action-row button')
      .filter({ hasText: /^Proliferate/ })
      .click();
    await confirmButton(page).click();
  }

  /** Activate the P1 permanent `name`'s only ability at the player `seat`. */
  async function activateAtPlayer(page: Page, name: string, seat: string): Promise<void> {
    const source = permanent(page, 'P1', name).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    await expect(page.getByText(/Target 1 of 1/).first()).toBeVisible();
    await page
      .locator(seat === 'P1' ? '.human-zone > header' : `.opponent[data-seat="${seat}"] > header`)
      .click();
    await confirmButton(page).click();
  }

  /** Cycle the hand card `name` (its Cycling row when it offers several), confirming if asked. */
  async function cycleCard(page: Page, name: string): Promise<void> {
    await startCastMode(page, name, /cycling|draw a card/i);
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** The action-log lines whose text matches `text`. */
  const logLines = (page: Page, text: RegExp): Locator =>
    page.locator('.log .line .text').filter({ hasText: text });

  /** Wait until the game waits on a pass (or has ended), so "not offered" is checked on a settled UI. */
  /** Activate `equipment`'s Equip ability at the P1 creature `creature`. */
  async function equipTo(page: Page, equipment: string, creature: string): Promise<void> {
    const source = permanent(page, 'P1', equipment).first();
    await passUntil(page, source.and(actionable(page)));
    await source.click();
    const equip = page.locator('.source-actions .source-action-row button').filter({
      hasText: /Equip/,
    });
    if ((await equip.count()) > 0) await equip.first().click();
    const chosen = permanent(page, 'P1', creature).first();
    await expect(chosen).toHaveClass(/targetable|actionable/);
    await chosen.click();
    const confirm = confirmButton(page);
    if (await visibleSoon(confirm)) await confirm.click();
  }

  /** Cast the P1 graveyard card `name` (flashback). */
  async function castFromGraveyard(page: Page, name: string): Promise<void> {
    const card = graveyardThumb(page, name);
    await passUntil(page, card.and(actionable(page)));
    await card.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
  }
  /** Pass until a protection effect asks for its quality, and choose it. */
  async function protectFrom(page: Page, quality: string): Promise<void> {
    const choice = page.getByRole('button', { name: `Protection from ${quality}`, exact: true });
    await passStackUntil(page, choice);
    await choice.click();
  }
  /** How many copies of `name` `seat` controls, counting a stacked tile's badge. */
  async function copies(page: Page, seat: string, name: string): Promise<number> {
    let total = 0;
    for (const tile of await permanent(page, seat, name).all()) {
      const badge = tile.locator('.stack-count-badge');
      total += (await badge.count()) > 0 ? Number((await badge.innerText()).replace(/\D/g, '')) : 1;
    }
    return total;
  }

  async function settled(page: Page): Promise<void> {
    await expect(
      page.getByRole('button', { name: 'Pass priority', exact: true }).or(gameOver(page)),
    ).toBeVisible();
  }

  /** Casts Scenario Bolt at P2 and aims the copy a trigger makes of it at P3. */
  /** The spell aimed at P2 is on the stack: aim its copy at P3, and let both deal `damage`. */
  const aimCopyAtP3 = async (page: Page, damage: number): Promise<void> => {
    const left = String(40 - damage);
    const p3 = page.locator('.opponent[data-seat="P3"]');
    const p3Button = page.getByRole('button', { name: /P3/ }).first();
    await passStackUntil(page, p3.and(page.locator('.targetable')).or(p3Button));
    if (await p3.and(page.locator('.targetable')).isVisible()) await p3.locator('> header').click();
    else await p3Button.click();
    if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
    await passStackUntil(page, life(page, 'P2').filter({ hasText: left }));
    await expect(life(page, 'P3')).toHaveText(left);
  };
  const copyBoltAtP3 = async (page: Page): Promise<void> => {
    await castAtSeat(page, 'Scenario Bolt', 'P2');
    await aimCopyAtP3(page, 3);
  };
  return {
    'titanoth-rex-cycle-trample-counter': async (page) => {
      await cycleCard(page, 'Titanoth Rex');
      const counters = permanent(page, 'P1', 'Scenario Bear').locator('.counters');
      await passStackUntil(page, counters);
      await expect(counters).toContainText(/trample/i);
      await expect(inZone(page, 'P1', 'Graveyard', 'Titanoth Rex')).toHaveCount(1);
    },
    'titanoth-rex-cast-no-trigger': async (page) => {
      await cast(page, 'Titanoth Rex', /Titanoth Rex[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Titanoth Rex'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toHaveCount(0);
    },
    'drannith-stinger-cycle-another': async (page) => {
      await cycleCard(page, 'Scenario Cycler');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P3')).toHaveText('39');
      await expect(life(page, 'P4')).toHaveText('39');
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Cycler')).toHaveCount(1);
    },
    'drannith-stinger-discard-is-not-cycling': async (page) => {
      await startCast(page, 'Scenario Rummage');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const discard = page
        .locator('.decision-panel')
        .getByRole('button', { name: /Scenario Cycler/ })
        .or(cardChoice(page, 'Scenario Cycler', 'Discard'))
        .first();
      await passStackUntil(page, discard);
      await discard.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Cycler'));
      await settled(page);
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'curator-of-mysteries-cycle-scry-once': async (page) => {
      await cycleCard(page, 'Scenario Cycler');
      const keep = page.getByRole('button', { name: /on top/ }).first();
      await passStackUntil(page, keep);
      await keep.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Cycler'));
      await settled(page);
      await expect(page.getByRole('button', { name: /on top/ })).toHaveCount(0);
      await expect(logLines(page, /^scries 1$/)).toHaveCount(1);
    },
    'curator-of-mysteries-discard-scry': async (page) => {
      await startCast(page, 'Scenario Rummage');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const discard = page
        .locator('.decision-panel')
        .getByRole('button', { name: /Scenario Cycler/ })
        .or(cardChoice(page, 'Scenario Cycler', 'Discard'))
        .first();
      await passStackUntil(page, discard);
      await discard.click();
      const keep = page.getByRole('button', { name: /on top/ }).first();
      await passStackUntil(page, keep);
      await keep.click();
      await settled(page);
      await expect(logLines(page, /^scries 1$/)).toHaveCount(1);
    },
    'raven-of-fell-omens-crime-once': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(life(page, 'P1')).toHaveText('41');
      await castAtSeat(page, 'Scenario Jolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await settled(page);
      await expect(life(page, 'P1')).toHaveText('41');
      await expect(life(page, 'P3')).toHaveText('39');
      await expect(logLines(page, /commits a crime/)).toHaveCount(2);
    },
    'raven-of-fell-omens-own-target-no-crime': async (page) => {
      await castAt(page, 'Scenario Shock', ['P1', 'Scenario Bear'], /Scenario Shock[^]*resolves/);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await settled(page);
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(logLines(page, /commits a crime/)).toHaveCount(0);
    },
    'desolation-twin-cast-trigger': async (page) => {
      await startCast(page, 'Desolation Twin');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Desolation Twin'));
      await expect(permanent(page, 'P1', 'Eldrazi')).toHaveCount(1);
    },
    'mana-flare-cast-doubles-land': async (page) => {
      await cast(page, 'Mana Flare', /Mana Flare[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Mana Flare'));
      // One untapped Mountain is left, and it pays the {R}{R} spell on its own.
      await castAtSeat(page, 'Scenario Ember', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ember')).toHaveCount(1);
      expect(await tappedCopies(page, 'P1', 'Mountain')).toBe(4);
    },
    'mana-flare-opponent-gets-the-mana': async (page) => {
      // P2's one Mountain pays P2's {R}{R} spell, aimed at you.
      await passUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ember')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Mana Flare')).toHaveCount(1);
    },
    'hardened-scales-applied-first': async (page) => {
      await cast(page, 'Hardened Scales', /Hardened Scales[^]*resolves/);
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      await applyFirst(page, 'Hardened Scales');
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '6/6' }));
      await expect(bear.locator('.counters')).toContainText('×4');
    },
    'hardened-scales-applied-second': async (page) => {
      await cast(page, 'Hardened Scales', /Hardened Scales[^]*resolves/);
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      await applyFirst(page, 'Doubling Season');
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '5/5' }));
      await expect(bear.locator('.counters')).toContainText('×3');
    },
    'stridehangar-automaton-thopter-before-doubling': async (page) => {
      await cast(page, 'Stridehangar Automaton', /Stridehangar Automaton[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Stridehangar Automaton'));
      await castOnly(page, 'Scenario Hoard');
      await decide(page, 'Stridehangar Automaton: those tokens plus a Thopter token');
      await passStackUntil(page, permanent(page, 'P1', 'Thopter').first());
      await settled(page);
      await expect(permanent(page, 'P1', 'Thopter').locator('.stack-count-badge')).toHaveText('×2');
      await expect(permanent(page, 'P1', 'Treasure').locator('.stack-count-badge')).toHaveText(
        '×2',
      );
    },
    'stridehangar-automaton-doubling-first': async (page) => {
      await cast(page, 'Stridehangar Automaton', /Stridehangar Automaton[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Stridehangar Automaton'));
      await castOnly(page, 'Scenario Hoard');
      await decide(page, 'Doubling Season: twice that many tokens');
      await passStackUntil(page, permanent(page, 'P1', 'Thopter').first());
      await settled(page);
      await expect(permanent(page, 'P1', 'Thopter')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Thopter').locator('.stack-count-badge')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Thopter').locator('.pt')).toHaveText('2/2');
      await expect(permanent(page, 'P1', 'Treasure').locator('.stack-count-badge')).toHaveText(
        '×2',
      );
    },
    'sarkhan-dragon-ascendant-behold-by-revealing': async (page) => {
      await cast(page, 'Sarkhan, Dragon Ascendant', /Sarkhan, Dragon Ascendant[^]*resolves/);
      await decide(page, 'Yes');
      await decide(page, 'Reveal a Dragon card');
      await passStackUntil(page, permanent(page, 'P1', 'Treasure').first());
      await settled(page);
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(1);
      await expect(hand(page, 'Scenario Drake')).toHaveCount(1);
    },
    'sarkhan-dragon-ascendant-decline-behold': async (page) => {
      await cast(page, 'Sarkhan, Dragon Ascendant', /Sarkhan, Dragon Ascendant[^]*resolves/);
      await decide(page, 'Yes');
      await decide(page, "Don't reveal");
      await settled(page);
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
      await expect(hand(page, 'Scenario Drake')).toHaveCount(1);
    },
    'sarkhan-dragon-ascendant-dragon-enters': async (page) => {
      await cast(page, 'Scenario Drake', /Scenario Drake[^]*resolves/);
      const sarkhan = permanent(page, 'P1', 'Sarkhan, Dragon Ascendant');
      await passStackUntil(page, sarkhan.locator('.pt').filter({ hasText: '3/3' }));
      await expect(sarkhan.locator('.counters')).toContainText('×1');
    },
    'banisher-priest-returns-exiled-creature': async (page) => {
      await cast(page, 'Banisher Priest', /Banisher Priest[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await castAt(page, 'Scenario Smite', ['P1', 'Banisher Priest'], /Scenario Smite[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Banisher Priest')).toHaveCount(1);
    },
    'banisher-priest-keeps-creature-exiled': async (page) => {
      await cast(page, 'Banisher Priest', /Banisher Priest[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'sunbond-counters-for-life-gained': async (page) => {
      await castAt(page, 'Sunbond', ['P1', 'Scenario Bear'], /Sunbond[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Sunbond'));
      await cast(page, 'Scenario Salve', /Scenario Salve[^]*resolves/);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '5/5' }));
      await expect(bear.locator('.counters')).toContainText('×3');
      await expect(life(page, 'P1')).toHaveText('43');
    },
    'sunbond-opponent-gain-does-nothing': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '43' }));
      await settled(page);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await expect(bear.locator('.counters')).toHaveCount(0);
      await expect(bear.locator('.pt')).toHaveText('2/2');
    },
    'captain-lannery-storm-sacrifice-treasure': async (page) => {
      await cast(page, 'Captain Lannery Storm', /Captain Lannery Storm[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Captain Lannery Storm'));
      await activateOnly(page, 'Scenario Vault');
      const captain = permanent(page, 'P1', 'Captain Lannery Storm');
      await passStackUntil(page, captain.locator('.pt').filter({ hasText: '3/2' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Treasure')).toHaveCount(1);
      await expect(life(page, 'P1')).toHaveText('41');
    },
    'captain-lannery-storm-opponent-treasure': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '41' }));
      await settled(page);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Treasure')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Captain Lannery Storm').locator('.pt')).toHaveText('2/2');
    },
    'test-of-endurance-cast-then-win': async (page) => {
      await startCast(page, 'Test of Endurance');
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      // It resolves, and at P1's next upkeep the win ends the game: the viewer moves on to its
      // results page, so the log line for the resolution is gone by the time it is checked.
      await passUntil(page, page.getByText(/Game Over: Winner P1/));
    },
    'test-of-endurance-below-fifty': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(logLine(page, /winner \(none\)/)).toBeVisible();
      await expect(life(page, 'P1')).toHaveText('49');
    },
    'forced-adaptation-counter-each-upkeep': async (page) => {
      await castAt(
        page,
        'Forced Adaptation',
        ['P1', 'Scenario Bear'],
        /Forced Adaptation[^]*resolves/,
      );
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passUntil(page, bear.locator('.pt').filter({ hasText: '3/3' }));
      await expect(bear.locator('.counters')).toContainText('+1/+1');
    },
    'forced-adaptation-not-on-opponents-upkeep': async (page) => {
      await passUntil(page, gameOver(page));
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await expect(bear.locator('.counters')).toHaveCount(0);
      await expect(bear.locator('.pt')).toHaveText('2/2');
    },
    'braids-cabal-minion-next-player-sacrifices': async (page) => {
      await cast(page, 'Braids, Cabal Minion', /Braids, Cabal Minion[^]*resolves/);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rock'));
      await expect(permanent(page, 'P2', 'Scenario Charm')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Braids, Cabal Minion')).toHaveCount(1);
    },
    'braids-cabal-minion-enchantments-are-safe': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Charm')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Charm')).toHaveCount(0);
    },
    'desolation-twin-countered-keeps-token': async (page) => {
      await startCast(page, 'Desolation Twin');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      // Passing once resolves the cast trigger, which is above the spell.
      await passUntil(page, permanent(page, 'P1', 'Eldrazi'));
      await counterOnStack(page, 'Scenario Negate', 'Desolation Twin');
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Desolation Twin'));
      await expect(permanent(page, 'P1', 'Eldrazi')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Desolation Twin')).toHaveCount(0);
    },
    'memory-lapse-top-of-library': async (page) => {
      await startCast(page, 'Scenario Insight');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await counterOnStack(page, 'Memory Lapse', 'Scenario Insight');
      await settled(page);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Insight')).toHaveCount(0);
      await expect(hand(page, 'Scenario Insight')).toHaveCount(0);
      await expect(page.locator('.stack li', { hasText: 'Scenario Insight' })).toHaveCount(0);
    },
    'memory-lapse-flashback-exiled': async (page) => {
      const offer = page
        .locator('.playable-now')
        .getByRole('button', { name: /Scenario Echo/ })
        .first();
      await passUntil(page, offer);
      await offer.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await counterOnStack(page, 'Memory Lapse', 'Scenario Echo');
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Echo'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Echo')).toHaveCount(0);
    },
    'time-warp-target-opponent': async (page) => {
      await castAtSeat(page, 'Time Warp', 'P2');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Time Warp'));
      await expect(extraTurnLine(page, 'P2')).toHaveCount(1);
      await expect(extraTurnLine(page, 'P1')).toHaveCount(0);
    },
    'time-warp-target-self': async (page) => {
      await castAtSeat(page, 'Time Warp', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Time Warp'));
      await expect(extraTurnLine(page, 'P1')).toHaveCount(1);
      await expect(extraTurnLine(page, 'P2')).toHaveCount(0);
    },
    'timetwister-each-player-wheels': async (page) => {
      await cast(page, 'Timetwister', /Timetwister[^]*resolves/);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Timetwister'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Relic')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Rival Relic')).toHaveCount(0);
    },
    'timetwister-battlefield-untouched': async (page) => {
      await cast(page, 'Timetwister', /Timetwister[^]*resolves/);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Timetwister'));
      await expect(permanent(page, 'P2', 'Scenario Rival Statue')).toHaveCount(1);
    },
    'thirst-for-knowledge-discard-artifact': async (page) => {
      await startCast(page, 'Thirst for Knowledge');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const relic = cardChoice(page, 'Scenario Relic', 'Discard');
      await passStackUntil(page, relic);
      await relic.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Relic'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Thirst for Knowledge')).toHaveCount(1);
    },
    'thirst-for-knowledge-discard-two': async (page) => {
      await startCast(page, 'Thirst for Knowledge');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const two = page.getByRole('button', { name: /Discard 2/ }).first();
      await passStackUntil(page, two);
      await two.click();
      for (let i = 0; i < 2; i++) {
        const island = cardChoice(page, 'Island', 'Discard');
        await passUntil(page, island.first());
        await island.first().click();
      }
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Thirst for Knowledge'));
      await expect(hand(page, 'Scenario Relic')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Relic')).toHaveCount(0);
    },
    'safe-passage-you-and-your-creatures': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Squire' })
        .getByRole('button', { name: /Scenario Rival Bear/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await cast(page, 'Safe Passage', /Safe Passage[^]*resolves/);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rival Bear'));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(permanent(page, 'P1', 'Scenario Squire')).toHaveCount(1);
    },
    'karoo-returns-untapped-plains': async (page) => {
      await playLand(page, 'Karoo');
      await returnOnBoard(page, 'Karoo', 'P1', 'Plains');
      await passUntil(page, hand(page, 'Plains'));
      await expect(tapBadge(page, 'P1', 'Karoo')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(0);
    },
    'karoo-only-tapped-plains-sacrificed': async (page) => {
      await playLand(page, 'Karoo');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Karoo'));
      await expect(permanent(page, 'P1', 'Karoo')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Island')).toHaveCount(1);
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'karoo-decline-sacrifices': async (page) => {
      await playLand(page, 'Karoo');
      const sacrifice = page.getByRole('button', { name: 'Sacrifice Karoo' });
      await passStackUntil(page, sacrifice);
      await sacrifice.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Karoo'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'karoo-taps-for-colorless-and-white': async (page) => {
      await cast(page, 'Scenario Squire', /Scenario Squire[^]*resolves/);
      await expect(permanent(page, 'P1', 'Scenario Squire')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Karoo')).toHaveCount(1);
    },

    'quickling-returns-another-creature': async (page) => {
      await cast(page, 'Quickling', /Quickling[^]*resolves/);
      await passStackUntil(page, page.getByRole('button', { name: 'Sacrifice Quickling' }));
      // Quickling cannot return itself: only the Bear is offered.
      await expect(permanent(page, 'P1', 'Quickling')).not.toHaveClass(/actionable|targetable/);
      await returnOnBoard(page, 'Quickling', 'P1', 'Scenario Bear');
      await passUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Quickling')).toHaveCount(1);
    },
    'quickling-alone-is-sacrificed': async (page) => {
      await cast(page, 'Quickling', /Quickling[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Quickling'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },

    'syncopate-unpaid-spell-is-exiled': async (page) => {
      await syncopateTheBolt(page);
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bolt')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bolt')).toHaveCount(0);
    },
    'syncopate-paid-spell-resolves': async (page) => {
      await syncopateTheBolt(page);
      await expect(life(page, 'P1')).toHaveText('37');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bolt')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bolt')).toHaveCount(0);
    },

    'cornered-opponent-chooses-sacrifice': async (page) => {
      await cornerP2(page);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Brute')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Wizard')).toHaveCount(1);
    },
    'cornered-spares-your-own-creature': async (page) => {
      await cornerP2(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'cornered-wizard-pings-on-noncreature-spell': async (page) => {
      await cornerP2(page);
      await cast(page, 'Scenario Tonic', /Scenario Tonic[^]*resolves/);
      await expect(life(page, 'P2')).toHaveText('39');
      await expect(life(page, 'P1')).toHaveText('41');
    },

    'glasspool-mimic-copies-your-creature': async (page) => {
      await startCast(page, 'Glasspool Mimic // Glasspool Shore');
      const confirm = confirmButton(page);
      if (await confirm.isVisible()) await confirm.click();
      const giant = cardChoice(page, 'Scenario Giant', 'Copy');
      await passStackUntil(page, giant);
      await giant.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Giant').nth(1));
      await expect(permanent(page, 'P1', 'Scenario Giant')).toHaveCount(2);
    },
    'glasspool-mimic-cannot-copy-opponents-creature': async (page) => {
      await startCast(page, 'Glasspool Mimic // Glasspool Shore');
      const confirm = confirmButton(page);
      if (await confirm.isVisible()) await confirm.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', /Glasspool Mimic/));
      await expect(permanent(page, 'P2', 'Scenario Giant')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Giant')).toHaveCount(0);
    },

    'the-gaffer-three-life-draws': async (page) => {
      await cast(page, 'Scenario Tonic', /Scenario Tonic[^]*resolves/);
      await expect(life(page, 'P1')).toHaveText('43');
      await attack(page, []);
      await passUntil(page, hand(page, 'Scenario Page'));
    },
    'the-gaffer-one-life-no-draw': async (page) => {
      await cast(page, 'Scenario Sip', /Scenario Sip[^]*resolves/);
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toHaveText('41');
      await expect(hand(page, 'Scenario Page')).toHaveCount(0);
    },
    'the-gaffer-resets-next-turn': async (page) => {
      await cast(page, 'Scenario Tonic', /Scenario Tonic[^]*resolves/);
      await attack(page, []);
      await passUntil(page, hand(page, 'Scenario Page'));
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Note')).toHaveCount(0);
    },

    'mortality-spear-cheaper-after-life-gain': async (page) => {
      await cast(page, 'Scenario Sip', /Scenario Sip[^]*resolves/);
      await castAt(
        page,
        'Mortality Spear',
        ['P2', 'Scenario Relic'],
        /Mortality Spear[^]*resolves/,
      );
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
    },
    'mortality-spear-full-price-without-life-gain': async (page) => {
      await settled(page);
      await expect(hand(page, 'Mortality Spear')).toBeVisible();
      await expect(hand(page, 'Mortality Spear')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Relic')).toHaveCount(1);
    },

    'starlit-soothsayer-lost-life-surveils': async (page) => {
      await cast(page, 'Scenario Pact', /Scenario Pact[^]*resolves/);
      await expect(life(page, 'P1')).toHaveText('38');
      await attack(page, []);
      const toGraveyard = cardChoice(page, 'Scenario Page', 'Put into graveyard');
      await passStackUntil(page, toGraveyard);
      await expect(cardChoice(page, 'Scenario Page', 'Keep on top')).toBeVisible();
      await toGraveyard.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Page'));
    },
    'starlit-soothsayer-no-life-change-no-surveil': async (page) => {
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Page')).toHaveCount(0);
    },

    'defiling-daemogoth-drains-total-gained': async (page) => {
      await cast(page, 'Scenario Tonic', /Scenario Tonic[^]*resolves/);
      await cast(page, 'Scenario Sip', /Scenario Sip[^]*resolves/);
      await attack(page, []);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(life(page, 'P1')).toHaveText('44');
      await expect(life(page, 'P3')).toHaveText('36');
    },
    'defiling-daemogoth-combat-gain-then-drain': async (page) => {
      await attack(page, [['Defiling Daemogoth', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(life(page, 'P1')).toHaveText('41');
    },

    'courier-bat-returns-after-life-gain': async (page) => {
      await cast(page, 'Scenario Sip', /Scenario Sip[^]*resolves/);
      await cast(page, 'Courier Bat', /Courier Bat[^]*resolves/);
      // "Up to one target": the Bear is offered, and so is choosing none.
      const stop = page.getByRole('button', { name: /Choose no more targets/ });
      await passStackUntil(page, stop);
      const bear = page.getByRole('button', { name: /Target Scenario Bear/ }).first();
      await bear.click();
      const confirm = confirmButton(page);
      if ((await confirm.isVisible()) && (await confirm.isEnabled())) await confirm.click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'courier-bat-up-to-one-chooses-none': async (page) => {
      await cast(page, 'Scenario Sip', /Scenario Sip[^]*resolves/);
      await cast(page, 'Courier Bat', /Courier Bat[^]*resolves/);
      const stop = page.getByRole('button', { name: /Choose no more targets/ });
      await passStackUntil(page, stop);
      await stop.click();
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'courier-bat-no-life-gain-no-trigger': async (page) => {
      await cast(page, 'Courier Bat', /Courier Bat[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'fight-on-returns-two': async (page) => {
      await castChoosing(page, 'Fight On!', ['Scenario Bear', 'Scenario Wolf'], false);
      await passStackUntil(page, logLine(page, /Fight On![^]*resolves/));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Wolf')).toHaveCount(1);
    },
    'fight-on-chooses-none': async (page) => {
      await castChoosing(page, 'Fight On!', [], true);
      await passStackUntil(page, logLine(page, /Fight On![^]*resolves/));
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Wolf')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'displace-blinks-two': async (page) => {
      await castChoosing(page, 'Displace', ['Scenario Cleric', 'Scenario Monk'], false);
      await passStackUntil(page, logLine(page, /Displace[^]*resolves/));
      const order = page.getByRole('button', { name: /Scenario Cleric/ }).first();
      await order.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(permanent(page, 'P1', 'Scenario Cleric').locator('.counters')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Monk').locator('.counters')).toHaveCount(0);
    },
    'displace-only-chosen-creature': async (page) => {
      await castChoosing(page, 'Displace', ['Scenario Monk'], true);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(permanent(page, 'P1', 'Scenario Cleric').locator('.counters')).toContainText(
        /\+1\/\+1/,
      );
      await expect(permanent(page, 'P1', 'Scenario Monk').locator('.counters')).toHaveCount(0);
    },
    'displace-returns-together': async (page) => {
      await castChoosing(page, 'Displace', ['Scenario Bear', 'Scenario Wolf'], false);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toContainText('41');
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Wolf')).toHaveCount(1);
    },
    'protection-magic-shields-three': async (page) => {
      await castChoosing(
        page,
        'Protection Magic',
        ['Scenario Bear', 'Scenario Wolf', 'Scenario Elk'],
        false,
      );
      await passStackUntil(page, logLine(page, /Protection Magic[^]*resolves/));
      for (const name of ['Scenario Bear', 'Scenario Wolf', 'Scenario Elk'])
        await expect(permanent(page, 'P1', name).locator('.counters')).toContainText(/shield/i);
    },
    'protection-magic-shield-saves-only-chosen': async (page) => {
      await castChoosing(page, 'Protection Magic', ['Scenario Bear'], true);
      await passStackUntil(page, logLine(page, /Protection Magic[^]*resolves/));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toContainText(
        /shield/i,
      );
      for (const [spell, target] of [
        ['Scenario Shock', 'Scenario Bear'],
        ['Scenario Jolt', 'Scenario Wolf'],
      ] as const) {
        await startCast(page, spell);
        await permanent(page, 'P1', target).first().click();
        await confirmButton(page).click();
        await passStackUntil(page, logLine(page, new RegExp(`${spell}[^]*resolves`)));
      }
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Wolf')).toHaveCount(1);
    },
    'cryogen-relic-stuns-tapped-creature': async (page) => {
      await activateChoosing(page, 'Cryogen Relic', ['Scenario Bear'], false);
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear').locator('.counters'));
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.counters')).toContainText(
        /stun/i,
      );
      await passUntil(page, hand(page, 'Island'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Cryogen Relic')).toHaveCount(1);
    },
    'cryogen-relic-chooses-none': async (page) => {
      await activateChoosing(page, 'Cryogen Relic', [], true);
      await passUntil(page, hand(page, 'Island'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.counters')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Cryogen Relic')).toHaveCount(1);
    },
    'hidden-stockpile-revolt-makes-servo': async (page) => {
      await activateOnly(page, 'Hidden Stockpile');
      const keep = page.getByRole('button', { name: /Keep Plains on top/ });
      await passStackUntil(page, keep);
      await keep.click();
      await passUntil(page, permanent(page, 'P1', 'Servo'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'hidden-stockpile-no-revolt-no-servo': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Servo')).toHaveCount(0);
    },
    'enterprising-scallywag-descended-makes-treasure': async (page) => {
      await castAt(page, 'Scenario Doom', ['P1', 'Scenario Bear'], /Scenario Doom[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'enterprising-scallywag-instant-card-is-not-descending': async (page) => {
      await cast(page, 'Scenario Balm', /Scenario Balm[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'malcator-three-artifacts-make-golem': async (page) => {
      for (const name of ['Scenario Trinket', 'Scenario Bauble', 'Scenario Idol'])
        await cast(page, name, new RegExp(`${name}[^]*resolves`));
      await passUntil(page, permanent(page, 'P1', 'Phyrexian Golem'));
      await expect(permanent(page, 'P1', 'Phyrexian Golem')).toHaveCount(1);
    },
    'malcator-two-artifacts-no-golem': async (page) => {
      for (const name of ['Scenario Trinket', 'Scenario Bauble'])
        await cast(page, name, new RegExp(`${name}[^]*resolves`));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Phyrexian Golem')).toHaveCount(0);
    },
    'relic-retriever-card-left-graveyard-makes-treasure': async (page) => {
      await startCast(page, 'Scenario Unearth');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Bear').click();
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passUntil(page, permanent(page, 'P1', 'Treasure'));
    },
    'relic-retriever-graveyard-untouched-no-treasure': async (page) => {
      await cast(page, 'Scenario Balm', /Scenario Balm[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'altar-of-dementia-mills-sacrificed-power': async (page) => {
      await altarSacrificing(page, 'Scenario Bear');
      await passStackUntil(page, seatZone(page, 'P2', 'Graveyard').getByRole('img').nth(3));
      await expect(seatZone(page, 'P2', 'Graveyard').getByRole('img')).toHaveCount(4);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'altar-of-dementia-mills-only-the-chosen-creatures-power': async (page) => {
      await altarSacrificing(page, 'Scenario Squirrel');
      await passStackUntil(page, seatZone(page, 'P2', 'Graveyard').getByRole('img').first());
      await passUntil(page, gameOver(page));
      await expect(seatZone(page, 'P2', 'Graveyard').getByRole('img')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'rabid-bite-creature-deals-its-power': async (page) => {
      await bite(page, 'Scenario Wolf', 'Scenario Bear');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P1')).toHaveText('43');
      await expect(permanent(page, 'P1', 'Scenario Wolf')).toHaveCount(1);
    },
    'rabid-bite-one-sided': async (page) => {
      await bite(page, 'Scenario Pup', 'Scenario Giant');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Rabid Bite'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Pup')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Giant')).toHaveCount(1);
    },
    'green-suns-zenith-x-bounds-the-search': async (page) => {
      await castZenith(page, 2);
      const bear = searchChoice(page, 'Scenario Bear');
      await passStackUntil(page, bear);
      await expect(searchChoice(page, 'Scenario Troll')).toHaveCount(0);
      await expect(searchChoice(page, 'Scenario Rat')).toHaveCount(0);
      await bear.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Troll')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', "Green Sun's Zenith")).toHaveCount(0);
    },
    'green-suns-zenith-x-too-small': async (page) => {
      await castZenith(page, 1);
      await passStackUntil(page, logLine(page, /Green Sun's Zenith[^]*resolves/));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Troll')).toHaveCount(0);
    },
    'birthing-pod-finds-one-more-mana-value': async (page) => {
      await podSacrificing(page, 'Scenario Bear');
      const troll = searchChoice(page, 'Scenario Troll');
      await passStackUntil(page, troll);
      await expect(searchChoice(page, 'Scenario Ogre')).toHaveCount(0);
      await troll.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Troll'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'birthing-pod-no-exact-match': async (page) => {
      await podSacrificing(page, 'Scenario Squirrel');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Squirrel'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Troll')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'imperial-recruiter-finds-small-power': async (page) => {
      await cast(page, 'Imperial Recruiter', /Imperial Recruiter[^]*resolves/);
      const bear = searchChoice(page, 'Scenario Bear');
      await passStackUntil(page, bear);
      await expect(searchChoice(page, 'Scenario Ogre')).toHaveCount(0);
      await bear.click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'imperial-recruiter-skips-big-power': async (page) => {
      await cast(page, 'Imperial Recruiter', /Imperial Recruiter[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Imperial Recruiter')).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'verdant-suns-avatar-gains-toughness': async (page) => {
      await cast(page, 'Scenario Wall', /Scenario Wall[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Wall')).toHaveCount(1);
      await expect(life(page, 'P1')).toHaveText('44');
    },
    'verdant-suns-avatar-ignores-noncreatures': async (page) => {
      await cast(page, 'Scenario Trinket', /Scenario Trinket[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Trinket')).toHaveCount(1);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'cataclysm-keeps-one-of-each-type': async (page) => {
      await cast(page, 'Cataclysm', /Cataclysm/);
      await keepChoosing(page, 'P1', 'Scenario Bear');
      await keepChoosing(page, 'P1', 'Plains');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ox'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Relic')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Charm')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Forest')).toHaveCount(1);
    },
    'cataclysm-other-creature-kept': async (page) => {
      await cast(page, 'Cataclysm', /Cataclysm/);
      await keepChoosing(page, 'P1', 'Scenario Ox');
      await keepChoosing(page, 'P1', 'Plains');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Ox')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'coiling-oracle-land-onto-battlefield': async (page) => {
      await cast(page, 'Coiling Oracle', /Coiling Oracle[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'coiling-oracle-nonland-to-hand': async (page) => {
      await cast(page, 'Coiling Oracle', /Coiling Oracle[^]*resolves/);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'chandras-ignition-power-to-each': async (page) => {
      await castAt(
        page,
        "Chandra's Ignition",
        ['P1', 'Scenario Giant'],
        /Chandra's Ignition[^]*resolves/,
      );
      await expect(life(page, 'P2')).toHaveText('36');
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Rival Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Rival Wall')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Giant')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Squire')).toHaveCount(1);
    },
    'chandras-ignition-damage-follows-power': async (page) => {
      await castAt(
        page,
        "Chandra's Ignition",
        ['P1', 'Scenario Squire'],
        /Chandra's Ignition[^]*resolves/,
      );
      await expect(life(page, 'P2')).toHaveText('39');
      await expect(permanent(page, 'P2', 'Scenario Rival Ogre')).toHaveCount(1);
    },
    'field-of-ruin-each-player-fetches-basic': async (page) => {
      await fieldOfRuinAt(page, 'Scenario Rival Vault');
      await keepChoosing(page, 'P1', 'Plains');
      await passStackUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Rival Vault')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Field of Ruin')).toHaveCount(1);
    },
    'field-of-ruin-search-may-find-nothing': async (page) => {
      await fieldOfRuinAt(page, 'Scenario Rival Vault');
      const nothing = page.getByRole('button', { name: 'Find nothing', exact: true }).first();
      await passStackUntil(page, nothing);
      await nothing.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rival Vault'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(0);
    },
    'realmwalker-casts-chosen-type-from-top': async (page) => {
      await cast(page, 'Realmwalker', /Realmwalker/);
      const elf = page.locator('.decision-panel').getByRole('button', { name: 'Elf', exact: true });
      await passStackUntil(page, elf);
      await elf.click();
      await passStackUntil(page, permanent(page, 'P1', 'Realmwalker'));
      const top = libraryTop(page, 'Scenario Elf');
      await passUntil(page, top.and(actionable(page)));
      await top.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Elf'));
    },
    'realmwalker-other-type-stays': async (page) => {
      await cast(page, 'Realmwalker', /Realmwalker/);
      const named = page
        .locator('.decision-panel')
        .getByRole('button', { name: 'Shapeshifter', exact: true });
      await passStackUntil(page, named);
      await named.click();
      await passStackUntil(page, permanent(page, 'P1', 'Realmwalker'));
      await expect(libraryTop(page, 'Scenario Bear')).toBeVisible();
      await expect(libraryTop(page, 'Scenario Bear').and(actionable(page))).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'kindred-dominance-spares-chosen-type': async (page) => {
      await dominanceNaming(page, 'Elf');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Rival Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Elf')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Rival Elf')).toHaveCount(1);
    },
    'kindred-dominance-other-type-named': async (page) => {
      await dominanceNaming(page, 'Bear');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Elf'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Rival Elf')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Rival Bear')).toHaveCount(1);
    },
    'mulldrifter-evoked-draws-and-is-sacrificed': async (page) => {
      await startCastMode(page, 'Mulldrifter', /evoke/i);
      await confirmButton(page).click();
      // Its draw trigger and its evoke trigger fire together: put the draw on the stack first.
      const draw = page.getByRole('button', {
        name: /Mulldrifter: When this creature enters, draw two cards/,
      });
      await passStackUntil(page, draw);
      await draw.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mulldrifter'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Mulldrifter')).toHaveCount(0);
      await expect(hand(page, 'Mulldrifter')).toHaveCount(0);
    },
    'mulldrifter-hard-cast-stays': async (page) => {
      await startCastMode(page, 'Mulldrifter', /^(?!.*evoke)/i);
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Mulldrifter'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Mulldrifter')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Mulldrifter')).toHaveCount(0);
    },
    'hyena-umbra-destroyed-instead': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Hyena Umbra'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Hyena Umbra')).toHaveCount(0);
    },
    'hyena-umbra-lethal-damage': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Hyena Umbra'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'life-from-the-loam-dredges-instead-of-drawing': async (page) => {
      await startCast(page, 'Scenario Insight');
      await confirmButton(page).click();
      const dredge = cardChoice(page, 'Life from the Loam', 'Dredge');
      await passStackUntil(page, dredge);
      await dredge.click();
      await passStackUntil(page, hand(page, 'Life from the Loam'));
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Life from the Loam')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Rock')).toHaveCount(3);
    },
    'life-from-the-loam-decline-draws': async (page) => {
      await startCast(page, 'Scenario Insight');
      await confirmButton(page).click();
      const draw = page
        .locator('.decision-panel')
        .getByRole('button', { name: 'Draw', exact: true });
      await passStackUntil(page, draw);
      await draw.click();
      await passStackUntil(page, hand(page, 'Scenario Rock'));
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Life from the Loam')).toHaveCount(1);
      await expect(hand(page, 'Life from the Loam')).toHaveCount(0);
    },
    'treasure-cruise-delves-seven': async (page) => {
      await startCast(page, 'Treasure Cruise');
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Treasure Cruise'));
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Rock')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Rock')).toHaveCount(7);
    },
    'treasure-cruise-delves-only-your-graveyard': async (page) => {
      await startCast(page, 'Treasure Cruise');
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Treasure Cruise'));
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Rock')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Rock')).toHaveCount(7);
    },
    'obsessive-search-madness-cast': async (page) => {
      await activateOnly(page, 'Scenario Outlet');
      const madness = page
        .locator('.decision-panel')
        .getByRole('button', { name: /Cast Obsessive Search for its madness cost/ });
      await passStackUntil(page, madness);
      await madness.click();
      const castFree = page
        .locator('.decision-panel')
        .getByRole('button', { name: 'Cast Obsessive Search', exact: true });
      if (await visibleSoon(castFree)) await castFree.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Obsessive Search'));
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Exile', 'Obsessive Search')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
    },
    'obsessive-search-madness-declined': async (page) => {
      await activateOnly(page, 'Scenario Outlet');
      const decline = page.getByRole('button', {
        name: 'Put Obsessive Search into your graveyard',
      });
      await passStackUntil(page, decline);
      await decline.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Obsessive Search'));
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Exile', 'Obsessive Search')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(0);
    },
    'suspend-exiles-with-two-counters': async (page) => {
      await castAt(page, 'Suspend', ['P2', 'Scenario Bear'], /Suspend[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(logLine(page, /time counter/i).first()).toBeVisible();
    },
    'suspend-only-owners-upkeep': async (page) => {
      await castAt(page, 'Suspend', ['P1', 'Scenario Bear'], /Suspend[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'kappa-cannoneer-improvise': async (page) => {
      await cast(page, 'Kappa Cannoneer', /Kappa Cannoneer[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Kappa Cannoneer')).toHaveCount(1);
      for (const name of ['Scenario Gear', 'Scenario Cog', 'Scenario Sprocket'])
        await expect(tapBadge(page, 'P1', name)).toHaveCount(1);
    },
    'kappa-cannoneer-improvise-not-blue': async (page) => {
      const card = hand(page, 'Kappa Cannoneer');
      await expect(card).toBeVisible();
      await expect(card).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Kappa Cannoneer')).toHaveCount(1);
    },
    'cloudfin-raptor-cast-then-evolves': async (page) => {
      await cast(page, 'Cloudfin Raptor', /Cloudfin Raptor[^]*resolves/);
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Cloudfin Raptor').locator('.counters')).toContainText(
        '1',
      );
    },
    'umbra-mystic-cast-then-saves': async (page) => {
      await cast(page, 'Umbra Mystic', /Umbra Mystic[^]*resolves/);
      await castAt(
        page,
        'Scenario Removal',
        ['P1', 'Scenario Bear'],
        /Scenario Removal[^]*resolves/,
      );
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Aura')).toHaveCount(1);
    },
    'sire-of-seven-deaths-cast-then-ward': async (page) => {
      await cast(page, 'Sire of Seven Deaths', /Sire of Seven Deaths[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toContainText('33');
      await expect(inZone(page, 'P1', 'Graveyard', 'Sire of Seven Deaths')).toHaveCount(1);
    },
    'cloudfin-raptor-evolves': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Cloudfin Raptor').locator('.counters')).toContainText(
        '1',
      );
    },
    'cloudfin-raptor-not-bigger': async (page) => {
      await cast(page, 'Scenario Wisp', /Scenario Wisp[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Wisp')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Cloudfin Raptor').locator('.counters')).toHaveCount(0);
    },
    'weaponcraft-enthusiast-fabricate-counters': async (page) => {
      await cast(page, 'Weaponcraft Enthusiast', /Weaponcraft Enthusiast[^]*resolves/);
      const counters = page.getByRole('button', {
        name: 'Put 2 +1/+1 counters on Weaponcraft Enthusiast',
      });
      await passStackUntil(page, counters);
      await counters.click();
      await passUntil(page, gameOver(page));
      await expect(
        permanent(page, 'P1', 'Weaponcraft Enthusiast').locator('.counters'),
      ).toContainText('2');
      await expect(permanent(page, 'P1', 'Servo')).toHaveCount(0);
    },
    'weaponcraft-enthusiast-fabricate-servos': async (page) => {
      await cast(page, 'Weaponcraft Enthusiast', /Weaponcraft Enthusiast[^]*resolves/);
      const servos = page.getByRole('button', { name: 'Create 2 1/1 Servo tokens' });
      await passStackUntil(page, servos);
      await servos.click();
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Servo').locator('.stack-count-badge')).toHaveText('×2');
      await expect(
        permanent(page, 'P1', 'Weaponcraft Enthusiast').locator('.counters'),
      ).toHaveCount(0);
    },
    'four-knocks-cast-enters-with-four-counters': async (page) => {
      await cast(page, 'Four Knocks', /Four Knocks[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Four Knocks').locator('.counters')).toContainText('4');
    },
    'four-knocks-last-counter-sacrificed': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Four Knocks')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Four Knocks')).toHaveCount(1);
    },
    'four-knocks-counts-down': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Four Knocks').locator('.counters')).toContainText('3');
    },
    'devastation-tide-miracle-cast': async (page) => {
      await activateOnly(page, 'Scenario Scroll');
      const reveal = page.getByRole('button', { name: /^Reveal Devastation Tide/ });
      await passStackUntil(page, reveal);
      await reveal.click();
      const miracle = page.getByRole('button', {
        name: /^Cast Devastation Tide for its miracle cost/,
      });
      await passStackUntil(page, miracle);
      await miracle.click();
      const castFree = page
        .locator('.decision-panel')
        .getByRole('button', { name: 'Cast Devastation Tide', exact: true });
      if (await visibleSoon(castFree)) await castFree.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Devastation Tide'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Scroll')).toHaveCount(0);
    },
    'devastation-tide-not-revealed': async (page) => {
      await activateOnly(page, 'Scenario Scroll');
      const decline = page.getByRole('button', { name: "Don't reveal Devastation Tide" });
      await passStackUntil(page, decline);
      await decline.click();
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Devastation Tide')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'worm-harvest-retrace': async (page) => {
      const offer = page
        .locator('.playable-now')
        .getByRole('button', { name: /Worm Harvest/ })
        .first();
      await passUntil(page, offer);
      await offer.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passStackUntil(page, logLine(page, /Worm Harvest[^]*resolves/));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Worm').locator('.stack-count-badge')).toHaveText('×2');
      await expect(inZone(page, 'P1', 'Graveyard', 'Worm Harvest')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'worm-harvest-no-land-no-retrace': async (page) => {
      await expect(
        page.locator('.playable-now').getByRole('button', { name: /Worm Harvest/ }),
      ).toHaveCount(0);
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Worm Harvest')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Worm')).toHaveCount(0);
    },
    'sire-of-seven-deaths-ward-paid': async (page) => {
      await startCast(page, 'Scenario Removal');
      await permanent(page, 'P2', 'Sire of Seven Deaths').click();
      await confirmButton(page).click();
      const pay = page.getByRole('button', { name: /7 life/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toContainText('33');
      await expect(inZone(page, 'P2', 'Graveyard', 'Sire of Seven Deaths')).toHaveCount(1);
    },
    'sire-of-seven-deaths-ward-declined': async (page) => {
      await startCast(page, 'Scenario Removal');
      await permanent(page, 'P2', 'Sire of Seven Deaths').click();
      await confirmButton(page).click();
      const decline = page.getByRole('button', { name: 'Let Scenario Removal be countered' });
      await passStackUntil(page, decline);
      await decline.click();
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toContainText('40');
      await expect(permanent(page, 'P2', 'Sire of Seven Deaths')).toHaveCount(1);
    },
    'umbra-mystic-aura-saves-creature': async (page) => {
      await castAt(
        page,
        'Scenario Removal',
        ['P1', 'Scenario Bear'],
        /Scenario Removal[^]*resolves/,
      );
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Aura')).toHaveCount(1);
    },
    'umbra-mystic-opponents-creature': async (page) => {
      await castAt(
        page,
        'Scenario Removal',
        ['P2', 'Scenario Bear'],
        /Scenario Removal[^]*resolves/,
      );
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'denethor-creature-died-makes-soldier': async (page) => {
      await activateOnly(page, 'Denethor, Ruling Steward');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passUntil(page, permanent(page, 'P1', 'Human Soldier'));
      await expect(life(page, 'P1')).toContainText('41');
    },
    'denethor-opponent-creature-died-no-soldier': async (page) => {
      await castAt(page, 'Scenario Doom', ['P2', 'Scenario Wolf'], /Scenario Doom[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Human Soldier')).toHaveCount(0);
    },
    'reiver-demon-cast-destroys-nonartifact-nonblack': async (page) => {
      await cast(page, 'Reiver Demon', /Reiver Demon[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Wolf')).toHaveCount(1);
      for (const name of ['Reiver Demon', 'Scenario Golem', 'Scenario Shade'])
        await expect(permanent(page, 'P1', name)).toHaveCount(1);
    },
    'reiver-demon-not-cast-no-destruction': async (page) => {
      await startCast(page, 'Scenario Unearth');
      // The graveyard target is chosen by clicking its highlighted thumbnail.
      await inZone(page, 'P1', 'Graveyard', 'Reiver Demon').click();
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Reiver Demon'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Wolf')).toHaveCount(1);
    },
    'searslicer-goblin-raid-makes-goblin': async (page) => {
      await attack(page, [['Searslicer Goblin', 'P2']]);
      await passUntil(page, permanent(page, 'P1', 'Goblin'));
      await expect(permanent(page, 'P1', 'Goblin')).toHaveCount(1);
    },
    'searslicer-goblin-no-attack-no-token': async (page) => {
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Goblin')).toHaveCount(0);
    },
    'nevinyrrals-disk-destroys-artifacts-creatures-enchantments': async (page) => {
      const disk = permanent(page, 'P1', "Nevinyrral's Disk").first();
      await passUntil(page, disk.and(actionable(page)));
      await disk.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "Nevinyrral's Disk"));
      for (const name of ['Scenario Bear', 'Scenario Idol', 'Scenario Glyph'])
        await expect(inZone(page, 'P1', 'Graveyard', name)).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Walker')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Forest')).toHaveCount(1);
    },
    'nevinyrrals-disk-enters-tapped': async (page) => {
      await cast(page, "Nevinyrral's Disk", /Nevinyrral's Disk[^]*resolves/);
      await expect(tapBadge(page, 'P1', "Nevinyrral's Disk")).toHaveCount(1);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'imperial-subduer-warrior-alone-taps': async (page) => {
      await attack(page, [['Scenario Warrior', 'P2']]);
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Wolf'));
      await expect(tapBadge(page, 'P2', 'Scenario Wolf')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Imperial Subduer')).toHaveCount(0);
    },
    'imperial-subduer-two-attackers-no-trigger': async (page) => {
      await attack(page, [
        ['Imperial Subduer', 'P2'],
        ['Scenario Warrior', 'P2'],
      ]);
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Wolf')).toHaveCount(0);
    },
    'into-the-story-reduced-by-opponent-graveyard': async (page) => {
      await cast(page, 'Into the Story', /Into the Story[^]*resolves/);
      await expect(hand(page, 'Plains')).toHaveCount(4);
      await expect.poll(() => tappedCopies(page, 'P1', 'Island')).toBe(4);
      await expect(inZone(page, 'P1', 'Graveyard', 'Into the Story')).toHaveCount(1);
    },
    'into-the-story-full-cost-with-six': async (page) => {
      await settled(page);
      await expect(hand(page, 'Into the Story')).toBeVisible();
      await expect(hand(page, 'Into the Story')).not.toHaveClass(/actionable/);
    },
    'luminous-rebuke-tapped-target-reduced': async (page) => {
      await castAt(page, 'Luminous Rebuke', ['P2', 'Scenario Bear'], /Luminous Rebuke[^]*resolves/);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect.poll(() => tappedCopies(page, 'P1', 'Plains')).toBe(2);
    },
    'luminous-rebuke-untapped-target-full-cost': async (page) => {
      await settled(page);
      await expect(hand(page, 'Luminous Rebuke')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'bontus-monument-black-creature-reduced': async (page) => {
      await cast(page, 'Scenario Zombie', /Scenario Zombie[^]*resolves/);
      await expect(permanent(page, 'P1', 'Scenario Zombie')).toHaveCount(1);
      await expect(life(page, 'P2')).toHaveText('39');
      await expect(life(page, 'P1')).toHaveText('41');
    },
    'bontus-monument-white-creature-full-cost': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Soldier')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'diary-of-dreams-page-counters-reduce': async (page) => {
      await activateOnly(page, 'Diary of Dreams');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(tapBadge(page, 'P1', 'Diary of Dreams')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
    },
    'diary-of-dreams-casting-adds-page': async (page) => {
      await cast(page, 'Scenario Insight', /Scenario Insight[^]*resolves/);
      await expect(permanent(page, 'P1', 'Diary of Dreams').locator('.counters')).toContainText(
        /page.*4/i,
      );
      await expect(permanent(page, 'P1', 'Diary of Dreams')).not.toHaveClass(/actionable/);
    },
    'grateful-apparition-hits-planeswalker': async (page) => {
      await attack(page, [['Grateful Apparition', 'Scenario Walker']]);
      // The proliferate choice opens from the planeswalker itself.
      const walker = permanent(page, 'P2', 'Scenario Walker').and(actionable(page));
      await passStackUntil(page, walker);
      await expect(permanent(page, 'P2', 'Scenario Walker')).toContainText('loyalty×4');
      await walker.click();
      await page
        .locator('.source-actions .source-action-row button')
        .filter({ hasText: /^Proliferate/ })
        .click();
      await page.getByRole('button', { name: 'Confirm', exact: true }).click();
      await passUntil(
        page,
        permanent(page, 'P2', 'Scenario Walker').filter({ hasText: 'loyalty×5' }),
      );
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'grateful-apparition-blocked-no-trigger': async (page) => {
      await attack(page, [['Grateful Apparition', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(logLine(page, /proliferate/i)).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Walker')).toContainText('loyalty×5');
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'deadly-alliance-party-of-two': async (page) => {
      await castAt(page, 'Deadly Alliance', ['P2', 'Scenario Bear'], /Deadly Alliance[^]*resolves/);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect.poll(() => tappedCopies(page, 'P1', 'Swamp')).toBe(3);
    },
    'spirit-link-combat-gain': async (page) => {
      await castAt(page, 'Spirit Link', ['P1', 'Scenario Bear'], /Spirit Link[^]*resolves/);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(logLines(page, /gains 2 life/)).toHaveCount(1);
    },
    'spirit-link-other-creature': async (page) => {
      await attack(page, [['Scenario Wolf', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(logLines(page, /gains \d+ life/)).toHaveCount(0);
    },
    'curiosity-damage-to-opponent-draws': async (page) => {
      await castAt(page, 'Curiosity', ['P1', 'Scenario Bear'], /Curiosity[^]*resolves/);
      await attack(page, [['Scenario Bear', 'P2']]);
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, logLine(page, /draws [^]*Curiosity|draws a card/));
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'curiosity-blocked-no-draw': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(logLines(page, /^draws/)).toHaveCount(0);
    },
    'true-ancestry-returns-and-clue': async (page) => {
      await castChoosing(page, 'True Ancestry', ['Scenario Bear'], false);
      await passStackUntil(page, logLine(page, /True Ancestry[^]*resolves/));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Clue')).toHaveCount(1);
    },
    'true-ancestry-clue-draws': async (page) => {
      // An empty graveyard leaves the "up to one" target with nothing to choose.
      await startCast(page, 'True Ancestry');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Clue'));
      await activateOnly(page, 'Clue');
      await passStackUntil(page, logLine(page, /draws/));
      await expect(permanent(page, 'P1', 'Clue')).toHaveCount(0);
    },
    'final-fortune-loses-that-turn': async (page) => {
      await startCast(page, 'Final Fortune');
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passUntil(page, gameOver(page));
      await expect(
        logLines(page, /will take an extra turn after this one \(Final Fortune\)/),
      ).toHaveCount(1);
      // The extra turn's end step: its delayed trigger takes P1 out of the game.
      await expect(logLines(page, /^loses the game \(a delayed trigger/)).toHaveCount(1);
      await expect(logLines(page, /P1 is eliminated/)).toHaveCount(1);
    },
    'final-fortune-not-this-turn': async (page) => {
      await startCast(page, 'Final Fortune');
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passUntil(page, gameOver(page));
      await expect(logLines(page, /will take an extra turn after this one/)).toHaveCount(1);
      await expect(logLines(page, /loses the game/)).toHaveCount(0);
    },
    'pact-of-negation-pays': async (page) => {
      await startCast(page, 'Scenario Bear');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await counterOnStack(page, 'Pact of Negation', 'Scenario Bear');
      const pay = page.getByRole('button', { name: /^Pay/ }).first();
      await passUntil(page, pay);
      await pay.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(logLines(page, /loses the game/)).toHaveCount(0);
    },
    'pact-of-negation-unpaid-loses': async (page) => {
      await startCast(page, 'Scenario Bear');
      // Target the Bear on the stack. With nothing left to do, the run goes straight on to the
      // next upkeep, so the graveyard is not checked: P1 leaves the game with every card.
      const onStack = page.locator('.stack li', { hasText: 'Scenario Bear' });
      // Never pass while waiting here: a pass before the Bear shows on the stack would resolve it.
      await expect(confirmButton(page).or(onStack).first()).toBeVisible({ timeout: 15_000 });
      if (await confirmButton(page).isVisible()) await confirmButton(page).click();
      await expect(onStack.first()).toBeVisible({ timeout: 15_000 });
      const pact = hand(page, 'Pact of Negation');
      await expect(pact.and(actionable(page))).toBeVisible({ timeout: 15_000 });
      await pact.click();
      await expect(onStack.first()).toHaveClass(/targetable/);
      await onStack.first().click();
      await confirmButton(page).click();
      await passUntil(page, gameOver(page));
      await expect(logLines(page, /countered by Pact of Negation/)).toHaveCount(1);
      await expect(logLines(page, /can't pay \{3\}\{U\}\{U\}/)).toHaveCount(1);
      await expect(logLines(page, /^loses the game/)).toHaveCount(1);
    },
    'beacon-doubles-target': async (page) => {
      await castAtSeat(page, 'Beacon of Immortality', 'P1');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Beacon of Immortality')).toHaveCount(0);
    },
    'beacon-only-target': async (page) => {
      await castAtSeat(page, 'Beacon of Immortality', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '30' }));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'bone-shards-sacrifice': async (page) => {
      await startCastMode(page, 'Bone Shards', /sacrifice a creature/);
      const victim = permanent(page, 'P2', 'Scenario Bear').first();
      await expect(victim).toHaveClass(/targetable|actionable/);
      await victim.click();
      await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /Bone Shards[^]*resolves/));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Wolf')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Book')).toHaveCount(1);
    },
    'bone-shards-discard': async (page) => {
      await startCastMode(page, 'Bone Shards', /discard a card/);
      const victim = permanent(page, 'P2', 'Scenario Bear').first();
      await expect(victim).toHaveClass(/targetable|actionable/);
      await victim.click();
      await confirmButton(page).click();
      // The discard is chosen as the cost is paid: Scenario Book is the only other card.
      const book = page
        .locator('.decision-panel')
        .getByRole('button', { name: /Scenario Book/ })
        .first()
        .or(hand(page, 'Scenario Book').and(page.locator('.actionable, .targetable')));
      if (await visibleSoon(book)) {
        await book.click();
        const confirm = confirmButton(page);
        if (await visibleSoon(confirm)) await confirm.click();
      }
      await passStackUntil(page, logLine(page, /Bone Shards[^]*resolves/));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Book')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Wolf')).toHaveCount(1);
    },
    'survival-tutors-creature': async (page) => {
      await cast(page, 'Survival of the Fittest', /Survival of the Fittest[^]*resolves/);
      await activateOnly(page, 'Survival of the Fittest');
      await keepChoosing(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Wolf')).toHaveCount(1);
      await expect(hand(page, 'Scenario Book')).toHaveCount(1);
    },
    'survival-noncreature-cannot-pay': async (page) => {
      await cast(page, 'Survival of the Fittest', /Survival of the Fittest[^]*resolves/);
      await settled(page);
      await expect(permanent(page, 'P1', 'Survival of the Fittest').first()).not.toHaveClass(
        /actionable/,
      );
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Book')).toHaveCount(1);
      await expect(logLines(page, /discards/)).toHaveCount(0);
    },
    'culling-ritual-mana-per-destroyed': async (page) => {
      await startCast(page, 'Culling Ritual');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const black = page.getByRole('button', { name: /^Distribute 2 mana \(allowed: \{B\}/ });
      await passStackUntil(page, black);
      // The two mana can be one of each color, and not three.
      const more = (color: string) => page.getByRole('button', { name: `One more to ${color}` });
      const confirmSplit = page.getByRole('button', { name: 'Confirm split' });
      await more('Black').click();
      await expect(confirmSplit).toBeDisabled();
      await more('Green').click();
      await expect(confirmSplit).toBeEnabled();
      await expect(more('Green')).toBeDisabled();
      await black.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Culling Ritual'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'culling-ritual-survivor-not-counted': async (page) => {
      await startCast(page, 'Culling Ritual');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const green = page.getByRole('button', { name: /^Distribute 1 mana \(allowed: \{G\}/ });
      await passStackUntil(page, green);
      await green.click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Wall')).toHaveCount(1);
    },
    'aetherflux-reservoir-counts-the-turn': async (page) => {
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await startCast(page, 'Aetherflux Reservoir');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Aetherflux Reservoir'));
      await expect(life(page, 'P1')).toHaveText('40');
      await startCast(page, 'Scenario Review');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'aetherflux-reservoir-not-its-own-cast': async (page) => {
      await startCast(page, 'Aetherflux Reservoir');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Aetherflux Reservoir'));
      await settled(page);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'reaver-cleaver-treasures-per-damage': async (page) => {
      await startCast(page, 'The Reaver Cleaver');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const cleaver = permanent(page, 'P1', 'The Reaver Cleaver').first();
      await passStackUntil(page, cleaver.and(actionable(page)));
      await cleaver.click();
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await expect(bear).toHaveClass(/targetable|actionable/);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '3/3' }));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, permanent(page, 'P1', 'Treasure').first());
      await expect(
        permanent(page, 'P1', 'Treasure').first().locator('.stack-count-badge'),
      ).toHaveText(/3/);
    },
    'reaver-cleaver-blocked-no-treasure': async (page) => {
      const cleaver = permanent(page, 'P1', 'The Reaver Cleaver').first();
      await passUntil(page, cleaver.and(actionable(page)));
      await cleaver.click();
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await expect(bear).toHaveClass(/targetable|actionable/);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '3/3' }));
      await attack(page, [['Scenario Bear', 'P2']]);
      // P2's block of the Bear with Scenario Wall comes from the scenario script.
      await decide(page, 'All 3 damage to Scenario Wall');
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Wall'));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    // The trample damage is divided by hand: lethal to the blocker, the rest to P2.
    'reaver-cleaver-tramples-past-a-blocker': async (page) => {
      const cleaver = permanent(page, 'P1', 'The Reaver Cleaver').first();
      await passUntil(page, cleaver.and(actionable(page)));
      await cleaver.click();
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await expect(bear).toHaveClass(/targetable|actionable/);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '3/3' }));
      await attack(page, [['Scenario Bear', 'P2']]);
      const split = page.locator('.split-panel');
      await passUntil(page, split);
      const wall = split.getByLabel('Assigned to Scenario Wall');
      const button = (name: string | RegExp) => split.getByRole('button', { name });
      // It opens on the usual play: 1 is lethal to the Wall, so 2 go past it.
      await expect(wall).toHaveText('1');
      await expect(split.getByLabel(/^Assigned to .*P2/)).toHaveText('2');
      // The Wall has to have lethal damage before any goes past it.
      await button('One less to Scenario Wall').click();
      await button(/^One more to .*P2/).click();
      await expect(split.locator('.split-confirm')).toContainText('lethal damage');
      await expect(button('Confirm split')).toBeDisabled();
      await button(/^One less to .*P2/).click();
      await expect(split.locator('.split-confirm')).toContainText('1 left to assign.');
      await button('One more to Scenario Wall').click();
      await button('Confirm split').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Wall')).toHaveCount(1);
      const treasure = permanent(page, 'P1', 'Treasure').first();
      await passStackUntil(page, treasure);
      await expect(treasure.locator('.stack-count-badge')).toHaveText(/2/);
    },
    'fumigate-gains-per-creature': async (page) => {
      await cast(page, 'Fumigate', /Fumigate[^]*resolves/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'fumigate-survivor-not-counted': async (page) => {
      await cast(page, 'Fumigate', /Fumigate[^]*resolves/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(permanent(page, 'P2', 'Scenario Wall')).toHaveCount(1);
    },
    'didnt-say-please-opponent-mills': async (page) => {
      await counterOnStack(page, "Didn't Say Please", 'Scenario Bear');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Page 1')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Page 3')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Page 4')).toHaveCount(0);
    },
    'didnt-say-please-own-spell': async (page) => {
      await startCast(page, 'Scenario Bear');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await counterOnStack(page, "Didn't Say Please", 'Scenario Bear');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Page 1')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Page 3')).toHaveCount(1);
    },
    'deadly-alliance-no-party': async (page) => {
      await settled(page);
      await expect(hand(page, 'Deadly Alliance')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'control-magic-steals-creature': async (page) => {
      await castAt(page, 'Control Magic', ['P2', 'Scenario Ogre'], /Control Magic[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre').first());
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'control-magic-ends-when-aura-leaves': async (page) => {
      await castAt(page, 'Control Magic', ['P2', 'Scenario Ogre'], /Control Magic[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre').first());
      await castAt(
        page,
        'Scenario Disenchant',
        ['P1', 'Control Magic'],
        /Scenario Disenchant[^]*resolves/,
      );
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Ogre').first());
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Control Magic')).toHaveCount(1);
    },
    'empyrean-eagle-pumps-fliers': async (page) => {
      await startCast(page, 'Empyrean Eagle');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const sparrow = permanent(page, 'P1', 'Scenario Sparrow').first();
      await passStackUntil(page, sparrow.locator('.pt').filter({ hasText: '2/2' }));
      await expect(permanent(page, 'P1', 'Scenario Bear').first().locator('.pt')).toHaveText('2/2');
      await expect(permanent(page, 'P1', 'Empyrean Eagle').first().locator('.pt')).toHaveText(
        '2/3',
      );
    },
    'empyrean-eagle-granted-flying-counts': async (page) => {
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await expect(bear.locator('.pt')).toHaveText('2/2');
      await castAt(page, 'Scenario Wings', ['P1', 'Scenario Bear'], /Scenario Wings[^]*resolves/);
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '3/3' }));
    },
    'you-are-already-dead-damaged-creature': async (page) => {
      await castAt(page, 'Scenario Spark', ['P2', 'Scenario Ogre'], /Scenario Spark[^]*resolves/);
      await castAt(
        page,
        'You Are Already Dead',
        ['P2', 'Scenario Ogre'],
        /You Are Already Dead[^]*resolves/,
      );
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
    },
    'you-are-already-dead-needs-damage': async (page) => {
      await settled(page);
      await expect(hand(page, 'You Are Already Dead')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'clear-the-mind-opponent-graveyard': async (page) => {
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Relic')).toHaveCount(2);
      await castAtSeat(page, 'Clear the Mind', 'P2');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Clear the Mind'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Relic')).toHaveCount(0);
    },
    'clear-the-mind-own-graveyard': async (page) => {
      await castAtSeat(page, 'Clear the Mind', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Clear the Mind'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Relic')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
    },
    'steel-golem-noncreature-allowed': async (page) => {
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
      await settled(page);
      await expect(hand(page, 'Scenario Bear')).not.toHaveClass(/actionable/);
    },
    'steel-golem-no-creature-spells': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Bear')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    'aegis-of-the-gods-you-can-target-yourself': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P1');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
    },
    'aegis-of-the-gods-cast-normally': async (page) => {
      await startCast(page, 'Aegis of the Gods');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Aegis of the Gods').first());
    },
    'reckless-impulse-play-exiled-land': async (page) => {
      await cast(page, 'Reckless Impulse', /Reckless Impulse[^]*resolves/);
      const play = page
        .locator('.playable-now')
        .getByRole('button', { name: /Forest/ })
        .first();
      await passUntil(page, play);
      await play.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P1', 'Forest').first());
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'reckless-impulse-exiled-not-drawn': async (page) => {
      await cast(page, 'Reckless Impulse', /Reckless Impulse[^]*resolves/);
      await expect(inZone(page, 'P1', 'Exile', 'Forest')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'boomerang-basics-own-permanent-draws': async (page) => {
      await castAt(
        page,
        'Boomerang Basics',
        ['P1', 'Scenario Bear'],
        /Boomerang Basics[^]*resolves/,
      );
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(logLines(page, /draws/)).not.toHaveCount(0);
    },
    'boomerang-basics-opponent-permanent-no-draw': async (page) => {
      await castAt(
        page,
        'Boomerang Basics',
        ['P2', 'Scenario Bear'],
        /Boomerang Basics[^]*resolves/,
      );
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(logLines(page, /P1[^]*draws/)).toHaveCount(0);
    },
    'growth-curve-doubles-after-adding': async (page) => {
      const counters = permanent(page, 'P1', 'Scenario Bear').locator('.counters');
      await castAt(page, 'Growth Curve', ['P1', 'Scenario Bear'], /Growth Curve[^]*resolves/);
      await passStackUntil(page, counters.filter({ hasText: '4' }));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('6/6');
    },
    'growth-curve-no-counters-yet': async (page) => {
      await castAt(page, 'Growth Curve', ['P1', 'Scenario Bear'], /Growth Curve[^]*resolves/);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.pt').filter({ hasText: '4/4' }),
      );
    },
    'abandoned-air-temple-untapped-with-basic': async (page) => {
      const land = hand(page, 'Abandoned Air Temple');
      await passUntil(page, land.and(actionable(page)));
      await land.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P1', 'Abandoned Air Temple'));
      await expect(tapBadge(page, 'P1', 'Abandoned Air Temple')).toHaveCount(0);
    },
    'abandoned-air-temple-tapped-without-basic': async (page) => {
      const land = hand(page, 'Abandoned Air Temple');
      await passUntil(page, land.and(actionable(page)));
      await land.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P1', 'Abandoned Air Temple'));
      await expect(tapBadge(page, 'P1', 'Abandoned Air Temple')).toHaveCount(1);
    },
    'gravebreaker-lamia-graveyard-cast-costs-less': async (page) => {
      const offer = page
        .locator('.playable-now')
        .getByRole('button', { name: /Scenario Recollection/ })
        .first();
      await passUntil(page, offer);
      await offer.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Recollection'));
    },
    'gravebreaker-lamia-hand-cast-full-price': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Heavy Study')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Heavy Study')).toHaveCount(1);
    },
    'geyser-drake-cheaper-on-opponent-turn': async (page) => {
      await cast(page, 'Scenario Insight', /Scenario Insight[^]*resolves/);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Insight')).toHaveCount(1);
    },
    'geyser-drake-full-price-on-your-turn': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Insight')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Insight')).toHaveCount(1);
    },
    'wave-of-reckoning-power-at-least-toughness-dies': async (page) => {
      await cast(page, 'Wave of Reckoning', /Wave of Reckoning[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Brute'));
      await expect(permanent(page, 'P2', 'Scenario Wall')).toHaveCount(1);
    },
    'wave-of-reckoning-creature-is-the-source': async (page) => {
      await cast(page, 'Wave of Reckoning', /Wave of Reckoning[^]*resolves/);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '42' }));
      await expect(permanent(page, 'P2', 'Scenario Cleric')).toHaveCount(1);
    },
    'lessons-from-life-land-enters-tapped': async (page) => {
      await startCast(page, 'Lessons from Life');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const none = page.getByRole('button', { name: 'Put none of them' });
      await passStackUntil(page, none);
      await hand(page, 'Plains').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P1', 'Plains').first());
      await expect(tapBadge(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'metallic-mimic-chosen-type-is-its-type': async (page) => {
      await cast(page, 'Metallic Mimic', /Metallic Mimic/);
      const elf = page.locator('.decision-panel').getByRole('button', { name: 'Elf', exact: true });
      await passStackUntil(page, elf);
      await elf.click();
      await passStackUntil(page, permanent(page, 'P1', 'Metallic Mimic'));
      await expect(permanent(page, 'P1', 'Metallic Mimic').locator('.pt')).toHaveText('3/2');
    },
    'metallic-mimic-other-type-not-an-elf': async (page) => {
      await cast(page, 'Metallic Mimic', /Metallic Mimic/);
      const goblin = page
        .locator('.decision-panel')
        .getByRole('button', { name: 'Goblin', exact: true });
      await passStackUntil(page, goblin);
      await goblin.click();
      await passStackUntil(page, permanent(page, 'P1', 'Metallic Mimic'));
      await expect(permanent(page, 'P1', 'Metallic Mimic').locator('.pt')).toHaveText('2/1');
    },
    'twiddle-tap-opponent-creature': async (page) => {
      await startCast(page, 'Twiddle');
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      await confirmButton(page).click();
      const tap = page.getByRole('button', { name: 'Tap it', exact: true });
      await passStackUntil(page, tap);
      await tap.click();
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Bear'));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'twiddle-untap-own-land': async (page) => {
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
      await startCast(page, 'Twiddle');
      await permanent(page, 'P1', 'Forest').first().click();
      await confirmButton(page).click();
      const untap = page.getByRole('button', { name: 'Untap it', exact: true });
      await passStackUntil(page, untap);
      await untap.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Twiddle'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
    },
    'twiddle-may-leave-it': async (page) => {
      await startCast(page, 'Twiddle');
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      await confirmButton(page).click();
      const leave = page.getByRole('button', { name: 'Leave it as it is', exact: true });
      await passStackUntil(page, leave);
      await leave.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Twiddle'));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'maelstrom-pulse-destroys-same-name': async (page) => {
      await castAt(page, 'Maelstrom Pulse', ['P2', 'Scenario Bear'], /Maelstrom Pulse[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P3', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'maelstrom-pulse-other-names-survive': async (page) => {
      await castAt(page, 'Maelstrom Pulse', ['P2', 'Scenario Ogre'], /Maelstrom Pulse[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(permanent(page, 'P2', 'Scenario Bear').first()).toBeVisible();
    },
    'pestilence-sacrificed-with-no-creatures': async (page) => {
      await cast(page, 'Pestilence', /Pestilence[^]*resolves/);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Pestilence'));
      await expect(permanent(page, 'P1', 'Pestilence')).toHaveCount(0);
    },
    'pestilence-stays-with-a-creature': async (page) => {
      await cast(page, 'Pestilence', /Pestilence[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Pestilence')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Pestilence')).toHaveCount(0);
    },
    'mystical-teachings-finds-flash-card': async (page) => {
      await cast(page, 'Mystical Teachings', /Mystical Teachings/);
      const flash = searchChoice(page, 'Scenario Flash Bear');
      await passStackUntil(page, flash);
      await expect(searchChoice(page, 'Scenario Bear')).toHaveCount(0);
      await expect(searchChoice(page, 'Scenario Study')).toHaveCount(0);
      await flash.click();
      await passStackUntil(page, hand(page, 'Scenario Flash Bear'));
    },
    'mystical-teachings-no-plain-creature-or-sorcery': async (page) => {
      await cast(page, 'Mystical Teachings', /Mystical Teachings/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
      await expect(hand(page, 'Scenario Study')).toHaveCount(0);
    },
    'otherworldly-journey-returns-with-counter': async (page) => {
      await castAt(
        page,
        'Otherworldly Journey',
        ['P1', 'Scenario Bear'],
        /Otherworldly Journey[^]*resolves/,
      );
      await passUntil(page, permanent(page, 'P1', 'Scenario Bear').locator('.counters'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('3/3');
    },
    'otherworldly-journey-returns-to-owner': async (page) => {
      await castAt(
        page,
        'Otherworldly Journey',
        ['P2', 'Scenario Bear'],
        /Otherworldly Journey[^]*resolves/,
      );
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear').locator('.counters'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'hazardous-blast-hits-only-opponents': async (page) => {
      await cast(page, 'Hazardous Blast', /Hazardous Blast[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Mite'));
      await expect(inZone(page, 'P3', 'Graveyard', 'Scenario Mite')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Mite')).toHaveCount(1);
    },
    'hazardous-blast-opponents-cant-block': async (page) => {
      await cast(page, 'Hazardous Blast', /Hazardous Blast[^]*resolves/);
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'kindred-discovery-chosen-type-enters-draws': async (page) => {
      await cast(page, 'Kindred Discovery', /Kindred Discovery/);
      const elf = page.locator('.decision-panel').getByRole('button', { name: 'Elf', exact: true });
      await passStackUntil(page, elf);
      await elf.click();
      await passStackUntil(page, permanent(page, 'P1', 'Kindred Discovery'));
      await cast(page, 'Scenario Elf', /Scenario Elf/);
      await passStackUntil(page, hand(page, 'Scenario Page'));
      await expect(permanent(page, 'P1', 'Scenario Elf')).toHaveCount(1);
    },
    'kindred-discovery-other-type-no-draw': async (page) => {
      await cast(page, 'Kindred Discovery', /Kindred Discovery/);
      const elf = page.locator('.decision-panel').getByRole('button', { name: 'Elf', exact: true });
      await passStackUntil(page, elf);
      await elf.click();
      await passStackUntil(page, permanent(page, 'P1', 'Kindred Discovery'));
      await cast(page, 'Scenario Mite', /Scenario Mite/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Mite')).toHaveCount(1);
      await expect(hand(page, 'Scenario Page')).toHaveCount(0);
    },
    'uthros-psionicist-second-spell-costs-less': async (page) => {
      await cast(page, 'Scenario Quick Study', /Scenario Quick Study[^]*resolves/);
      await cast(page, 'Scenario Heavy Study', /Scenario Heavy Study[^]*resolves/);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Heavy Study')).toHaveCount(1);
    },
    'uthros-psionicist-first-spell-full-price': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Heavy Study')).not.toHaveClass(/actionable/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Heavy Study')).toHaveCount(1);
    },
    'gravepurge-orders-chosen-cards-on-top': async (page) => {
      await castChoosing(page, 'Gravepurge', ['Scenario Bear', 'Scenario Ogre'], false);
      const reorder = page.getByRole('button', { name: /Choose a new (top )?order/ }).first();
      await passStackUntil(page, reorder);
      await reorder.click();
      await cardChoice(page, 'Scenario Ogre', 'Put next on the top').click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'gravepurge-choosing-none-just-draws': async (page) => {
      await castChoosing(page, 'Gravepurge', [], true);
      await passStackUntil(page, logLine(page, /Gravepurge[^]*resolves/));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'perpetual-timepiece-exiles-itself-and-shuffles-targets': async (page) => {
      const source = permanent(page, 'P1', 'Perpetual Timepiece').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      await page
        .getByRole('button', { name: /Shuffle any number/ })
        .first()
        .click();
      await chooseUpTo(page, ['Scenario Bear'], true);
      await passStackUntil(page, logLine(page, /Perpetual Timepiece[^]*resolves/));
      await expect(permanent(page, 'P1', 'Perpetual Timepiece')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'perpetual-timepiece-no-targets-still-shuffles': async (page) => {
      const source = permanent(page, 'P1', 'Perpetual Timepiece').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      await page
        .getByRole('button', { name: /Shuffle any number/ })
        .first()
        .click();
      await chooseUpTo(page, [], true);
      await passStackUntil(page, logLine(page, /Perpetual Timepiece[^]*resolves/));
      await expect(permanent(page, 'P1', 'Perpetual Timepiece')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'perpetual-timepiece-mills-two': async (page) => {
      const source = permanent(page, 'P1', 'Perpetual Timepiece').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      const mill = page.getByRole('button', { name: /Mill two/ }).first();
      if (await visibleSoon(mill)) await mill.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Perpetual Timepiece')).toHaveCount(1);
    },
    'raid-bombardment-small-attacker-pings-defender': async (page) => {
      await attack(page, [['Scenario Goblin', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'raid-bombardment-big-attacker-no-ping': async (page) => {
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('37');
    },
    'eladamris-vineyard-gives-active-player-gg': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Scenario Green Bear'));
    },
    'eladamris-vineyard-not-for-controller': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Scenario Green Bear'));
      await expect(hand(page, 'Scenario Flash Bear')).toHaveCount(1);
    },
    'silence-controller-still-casts': async (page) => {
      await cast(page, 'Silence', /Silence[^]*resolves/);
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
    },
    'silence-ends-at-end-of-turn': async (page) => {
      await cast(page, 'Silence', /Silence[^]*resolves/);
      await passUntil(page, permanent(page, 'P2', 'Scenario Flash Bear'));
    },
    'render-silent-counters-and-silences-caster': async (page) => {
      await counterOnStack(page, 'Render Silent', 'Scenario Bear');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Study')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'render-silent-caster-still-casts': async (page) => {
      await counterOnStack(page, 'Render Silent', 'Scenario Bear');
      await cast(page, 'Scenario Flash Bear', /Scenario Flash Bear/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Flash Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'vow-of-duty-pumps-with-vigilance': async (page) => {
      await castAt(page, 'Vow of Duty', ['P1', 'Scenario Bear'], /Vow of Duty[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Vow of Duty'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.tap-badge')).toHaveCount(0);
    },
    'vow-of-duty-cant-attack-you': async (page) => {
      await castAt(page, 'Vow of Duty', ['P2', 'Scenario Bear'], /Vow of Duty[^]*resolves/);
      await passUntil(page, life(page, 'P3').filter({ hasText: '36' }));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'damning-verdict-spares-creatures-with-counters': async (page) => {
      await cast(page, 'Damning Verdict', /Damning Verdict[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'damning-verdict-any-counter-kind': async (page) => {
      await cast(page, 'Damning Verdict', /Damning Verdict[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'gremlin-tamer-room-enters-and-fully-unlocks': async (page) => {
      await startCastMode(page, "Dollmaker's Shop // Porcelain Gallery", /as Dollmaker's Shop/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Gremlin'));
      const room = permanent(page, 'P1', "Dollmaker's Shop").first();
      await passUntil(page, room.and(actionable(page)));
      await room.click();
      const unlock = page.getByRole('button', { name: /Unlock Porcelain Gallery/ }).first();
      if (await visibleSoon(unlock)) await unlock.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Gremlin').locator('.stack-count-badge').filter({ hasText: '×2' }),
      );
    },
    'gremlin-tamer-opponent-unlock-no-gremlin': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', "Dollmaker's Shop // Porcelain Gallery")).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Gremlin')).toHaveCount(0);
    },
    'gloomlake-verge-makes-blue': async (page) => {
      await startCast(page, 'Scenario Blue Gem');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Blue Gem'));
      expect(await tappedCopies(page, 'P1', 'Gloomlake Verge')).toBe(1);
    },
    'gloomlake-verge-black-with-island': async (page) => {
      await startCast(page, 'Scenario Dimir Gem');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Dimir Gem'));
      expect(await tappedCopies(page, 'P1', 'Gloomlake Verge')).toBe(1);
    },
    'gloomlake-verge-black-with-swamp': async (page) => {
      await startCast(page, 'Scenario Black Gem');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Black Gem'));
      expect(await tappedCopies(page, 'P1', 'Gloomlake Verge')).toBe(1);
    },
    'gloomlake-verge-no-black-with-forest': async (page) => {
      await settled(page);
      await expect(hand(page, 'Scenario Black Gem')).toBeVisible();
      await expect(hand(page, 'Scenario Black Gem')).not.toHaveClass(/actionable/);
      expect(await tappedCopies(page, 'P1', 'Gloomlake Verge')).toBe(0);
    },
    'grove-of-the-guardian-makes-colorless': async (page) => {
      await startCast(page, 'Scenario Gem');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gem'));
      expect(await tappedCopies(page, 'P1', 'Grove of the Guardian')).toBe(1);
    },
    'grove-of-the-guardian-beside-a-sacrifice': async (page) => {
      const grove = permanent(page, 'P1', 'Grove of the Guardian');
      await passUntil(page, grove.and(actionable(page)));
      await grove.click();
      await confirmButton(page).click();
      await expect(page.getByText(/to tap as an activation cost/).first()).toBeVisible();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      await confirmButton(page).click();
      const elemental = permanent(page, 'P1', 'Elemental');
      await passStackUntil(page, elemental);
      await expect(elemental).toContainText('8/8');
      expect(await tappedCopies(page, 'P1', 'Scenario Bear')).toBe(2);
      for (const name of ['Grove of the Guardian', 'Scenario Bear'])
        await expect(inZone(page, 'P1', 'Graveyard', name)).toHaveCount(1);
    },
    'grove-of-the-guardian-cannot-sacrifice-what-it-taps': async (page) => {
      const grove = permanent(page, 'P1', 'Grove of the Guardian');
      await passUntil(page, permanent(page, 'P1', 'Scenario Altar').first());
      await expect(grove).toHaveCount(1);
      await expect(grove).not.toHaveClass(/actionable/);
      expect(await tappedCopies(page, 'P1', 'Scenario Bear')).toBe(0);
    },
    'nettle-guard-valiant-first-time-only': async (page) => {
      await castAt(page, 'Scenario Boost', ['P1', 'Nettle Guard'], /Scenario Boost[^]*resolves/);
      await castAt(page, 'Scenario Lift', ['P1', 'Nettle Guard'], /Scenario Lift[^]*resolves/);
      await expect(permanent(page, 'P1', 'Nettle Guard').locator('.pt')).toHaveText('5/3');
    },
    'nettle-guard-opponent-target-no-valiant': async (page) => {
      const guard = permanent(page, 'P1', 'Nettle Guard');
      await passUntil(page, guard.locator('.pt').filter({ hasText: '4/1' }));
      await expect(guard.locator('.pt')).toHaveText('4/1');
    },
    'nettle-guard-paid-by-another-sacrifice': async (page) => {
      const guard = permanent(page, 'P1', 'Nettle Guard');
      await passUntil(page, guard.and(actionable(page)));
      await guard.click();
      await permanent(page, 'P2', 'Scenario Gem').click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Gem'));
      for (const name of ['Nettle Guard', 'Scenario Bear'])
        await expect(inZone(page, 'P1', 'Graveyard', name)).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Altar')).toHaveCount(1);
    },
    'nettle-guard-cannot-pay-with-itself': async (page) => {
      // The only creature to sacrifice for the {1} is the Guard itself.
      await passUntil(page, permanent(page, 'P1', 'Scenario Altar').first());
      const guard = permanent(page, 'P1', 'Nettle Guard');
      await expect(guard).toHaveCount(1);
      await expect(guard).not.toHaveClass(/actionable/);
    },
    'akki-ronin-attacks-alone-rummages': async (page) => {
      await attack(page, [['Akki Ronin', 'P2']]);
      const discard = cardChoice(page, 'Scenario Study', 'Discard');
      await passStackUntil(page, discard);
      await discard.click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
    },
    'akki-ronin-not-alone-no-rummage': async (page) => {
      await attack(page, [
        ['Akki Ronin', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(hand(page, 'Scenario Study')).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'daydream-blinks-with-counter': async (page) => {
      await castAt(page, 'Daydream', ['P1', 'Scenario Bear'], /Daydream[^]*resolves/);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await expect(bear.locator('.pt')).toHaveText('3/3');
      await expect(bear.locator('.counters')).toContainText('×1');
      await expect(bear.locator('.tap-badge')).toHaveCount(0);
    },
    'daydream-flashback-from-graveyard': async (page) => {
      const offer = page
        .locator('.playable-now')
        .getByRole('button', { name: /Daydream/ })
        .first();
      await passUntil(page, offer);
      await offer.click();
      const ogre = permanent(page, 'P1', 'Scenario Ogre').first();
      await expect(ogre).toHaveClass(/targetable|actionable/);
      await ogre.click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Daydream'));
      await expect(permanent(page, 'P1', 'Scenario Ogre').locator('.pt')).toHaveText('4/4');
    },
    'dolmen-gate-attacker-survives-block': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'dolmen-gate-blocker-not-protected': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Bear' })
        .getByRole('button', { name: /Scenario Ogre/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'dont-make-a-sound-paid-surveils': async (page) => {
      const onStack = page.locator('.stack li', { hasText: 'Scenario Bear' });
      await passUntil(page, onStack.first());
      const card = hand(page, "Don't Make a Sound");
      await passUntil(page, card.and(actionable(page)));
      await card.click();
      await onStack.first().click();
      await confirmButton(page).click();
      const put = cardChoice(page, 'Scenario Page', 'Put into graveyard');
      await passStackUntil(page, put);
      await put.click();
      const keep = cardChoice(page, 'Forest', 'Keep on top');
      await passStackUntil(page, keep);
      await keep.click();
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Page')).toHaveCount(1);
    },
    'dont-make-a-sound-unpaid-no-surveil': async (page) => {
      await counterOnStack(page, "Don't Make a Sound", 'Scenario Bear');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Page')).toHaveCount(0);
    },
    'daring-piracy-pirate-attacks-then-exiled': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Pirate'));
      await attack(page, [['Pirate', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Pirate')).toHaveCount(0);
    },
    'daring-piracy-not-on-opponents-turn': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Pirate')).toHaveCount(0);
    },
    'krenko-baron-of-tin-street-hasty-goblin': async (page) => {
      await activateOnly(page, 'Krenko, Baron of Tin Street');
      const pay = page.getByRole('button', { name: /^Pay \{R\}/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(page, permanent(page, 'P1', 'Goblin').locator('.counters'));
      await attack(page, [['Goblin', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'krenko-baron-of-tin-street-declines': async (page) => {
      await activateOnly(page, 'Krenko, Baron of Tin Street');
      const decline = page.getByRole('button', { name: /Don't pay/ }).first();
      await passStackUntil(page, decline);
      await decline.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bauble'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Goblin')).toHaveCount(0);
    },
    'creeping-bloodsucker-drains-each-opponent': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      for (const seat of ['P2', 'P3', 'P4']) await expect(life(page, seat)).toHaveText('39');
    },
    'creeping-bloodsucker-not-on-opponents-upkeep': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'ouroboroid-counters-equal-to-its-power': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Scenario Bear').locator('.counters'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('4/4');
      await expect(permanent(page, 'P1', 'Ouroboroid').locator('.pt')).toHaveText('4/6');
      await attack(page, [
        ['Ouroboroid', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await expect(permanent(page, 'P3', 'Scenario Bear').locator('.counters')).toHaveCount(0);
    },
    'ouroboroid-not-on-opponents-turn': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Ouroboroid').locator('.counters')).toHaveCount(0);
    },
    'spiteful-visions-extra-draw': async (page) => {
      const done = life(page, 'P1').filter({ hasText: '38' });
      const order = page.getByRole('button', { name: /draws an additional card/ }).first();
      await passUntil(page, order.or(done));
      if (await order.isVisible()) await order.click();
      await passStackUntil(page, done);
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'spiteful-visions-each-player': async (page) => {
      const done = life(page, 'P2').filter({ hasText: '38' });
      const order = page.getByRole('button', { name: /draws an additional card/ }).first();
      await passUntil(page, order.or(done));
      if (await order.isVisible()) await order.click();
      await passStackUntil(page, done);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'accursed-marauder-each-player-sacrifices': async (page) => {
      await startCast(page, 'Accursed Marauder');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Accursed Marauder'));
    },
    'accursed-marauder-tokens-are-safe': async (page) => {
      await startCast(page, 'Scenario Muster');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await startCast(page, 'Accursed Marauder');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Accursed Marauder'));
      await expect(permanent(page, 'P1', 'Soldier')).toHaveCount(1);
    },
    'perimeter-captain-defender-blocks': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Perimeter Captain' })
        .getByRole('button', { name: /Scenario Ogre/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'perimeter-captain-nondefender-blocks': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Bear' })
        .getByRole('button', { name: /Scenario Ogre/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'elvish-pioneer-puts-basic-land': async (page) => {
      await startCast(page, 'Elvish Pioneer');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      // The choice is made on the hand card itself.
      await passStackUntil(page, page.getByRole('button', { name: 'Put none of them' }));
      await hand(page, 'Plains').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, tapBadge(page, 'P1', 'Plains'));
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'elvish-pioneer-nonbasic-stays': async (page) => {
      await startCast(page, 'Elvish Pioneer');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Elvish Pioneer'));
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Vault')).toHaveCount(1);
    },
    'thraben-doomsayer-fateful-hour': async (page) => {
      await startCast(page, 'Thraben Doomsayer');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Thraben Doomsayer'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('4/4');
      await expect(permanent(page, 'P1', 'Thraben Doomsayer').locator('.pt')).toHaveText('2/2');
    },
    'thraben-doomsayer-above-five-life': async (page) => {
      await startCast(page, 'Thraben Doomsayer');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Thraben Doomsayer'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('2/2');
    },
    'rhonas-the-indomitable-blocks-with-big-friend': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Rhonas the Indomitable' })
        .getByRole('button', { name: /Scenario Ogre/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'rhonas-the-indomitable-cant-block-alone': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      // Only the Ogre is offered as a blocker: Rhonas has no row in the block panel.
      await expect(
        page.locator('.combat-assignment-row').filter({ hasText: 'Scenario Ogre' }),
      ).toHaveCount(1);
      await expect(
        page.locator('.combat-assignment-row').filter({ hasText: 'Rhonas the Indomitable' }),
      ).toHaveCount(0);
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '37' }));
    },
    'rhonas-the-indomitable-cast-then-attacks': async (page) => {
      await startCast(page, 'Rhonas the Indomitable');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Rhonas the Indomitable'));
    },
    'overprotect-pump-and-keywords': async (page) => {
      await castAt(page, 'Overprotect', ['P1', 'Scenario Bear'], /Overprotect[^]*resolves/);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await expect(bear.locator('.pt')).toHaveText('5/5');
      for (const keyword of ['trample', 'hexproof', 'indestructible'])
        await expect(bear.locator(`.keywords[title*="${keyword}" i]`)).toHaveCount(1);
    },
    'overprotect-ends-at-end-of-turn': async (page) => {
      await castAt(page, 'Overprotect', ['P1', 'Scenario Bear'], /Overprotect[^]*resolves/);
      await passUntil(page, gameOver(page));
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await expect(bear.locator('.pt')).toHaveText('2/2');
      await expect(bear.locator('.keywords[title*="hexproof" i]')).toHaveCount(0);
    },
    'cavalier-of-night-sacrifice-then-destroy': async (page) => {
      await startCast(page, 'Cavalier of Night');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      // The sacrifice is chosen on the board; "Sacrifice nothing" is the other way out.
      await passStackUntil(page, page.getByRole('button', { name: 'Sacrifice nothing' }));
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      const sacrifice = page.getByRole('button', { name: /Sacrifice Scenario Bear|^Sacrifice$/ });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      else if (await visibleSoon(sacrifice.first())) await sacrifice.first().click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      // The reflexive trigger's only legal target is P2's Ogre.
      const ogre = permanent(page, 'P2', 'Scenario Ogre').first();
      const destroyed = inZone(page, 'P2', 'Graveyard', 'Scenario Ogre');
      await passStackUntil(page, ogre.and(page.locator('.targetable')).or(destroyed));
      if (await ogre.isVisible()) {
        await ogre.click();
        if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      }
      await passStackUntil(page, destroyed);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'cavalier-of-night-decline': async (page) => {
      await startCast(page, 'Cavalier of Night');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const none = page.getByRole('button', { name: 'Sacrifice nothing' });
      await passStackUntil(page, none);
      await none.click();
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'high-society-hunter-sacrifice-for-counter': async (page) => {
      await attack(page, [['High-Society Hunter', 'P2']]);
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'High-Society Hunter').locator('.counters')).toHaveCount(
        1,
      );
    },
    'high-society-hunter-decline': async (page) => {
      await attack(page, [['High-Society Hunter', 'P2']]);
      const no = page.getByRole('button', { name: 'No', exact: true });
      await passStackUntil(page, no);
      await no.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'lessons-from-life-may-decline': async (page) => {
      await startCast(page, 'Lessons from Life');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const none = page.getByRole('button', { name: 'Put none of them' });
      await passStackUntil(page, none);
      await none.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Lessons from Life'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'academy-rector-exile-and-search': async (page) => {
      await cast(page, 'Academy Rector', /Academy Rector[^]*resolves/);
      await castAt(page, 'Scenario Snuff', ['P1', 'Academy Rector'], /Scenario Snuff[^]*resolves/);
      await decide(page, 'Yes');
      const charm = searchChoice(page, 'Scenario Charm');
      await passStackUntil(page, charm);
      await expect(searchChoice(page, 'Scenario Bear')).toHaveCount(0);
      await charm.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Charm'));
      await expect(inZone(page, 'P1', 'Exile', 'Academy Rector')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Academy Rector')).toHaveCount(0);
    },
    'academy-rector-decline': async (page) => {
      await cast(page, 'Academy Rector', /Academy Rector[^]*resolves/);
      await castAt(page, 'Scenario Snuff', ['P1', 'Academy Rector'], /Scenario Snuff[^]*resolves/);
      await decide(page, 'No');
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Academy Rector')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Charm')).toHaveCount(0);
    },
    'hero-of-precinct-one-multicolored-spell': async (page) => {
      await cast(page, 'Hero of Precinct One', /Hero of Precinct One[^]*resolves/);
      await cast(page, 'Scenario Gold Study', /Scenario Gold Study[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Human'));
      await expect(permanent(page, 'P1', 'Human')).toHaveCount(1);
    },
    'hero-of-precinct-one-monocolored-spell': async (page) => {
      await cast(page, 'Hero of Precinct One', /Hero of Precinct One[^]*resolves/);
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Human')).toHaveCount(0);
    },
    'leonin-warleader-tapped-and-attacking-cats': async (page) => {
      await attack(page, [['Leonin Warleader', 'P2']]);
      // Each Cat asks whom it attacks (CR 508.4); the first row is P2.
      for (let i = 0; i < 2; i++) {
        const prompt = page.locator('.decision-panel').filter({ hasText: /who the token attacks/ });
        await passStackUntil(page, prompt);
        await prompt.getByRole('button', { name: 'Attack', exact: true }).first().click();
      }
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(life(page, 'P1')).toHaveText('42');
    },
    'leonin-warleader-no-attack': async (page) => {
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Cat')).toHaveCount(0);
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'grasp-of-fate-exiles-one-per-opponent': async (page) => {
      await castOnly(page, 'Grasp of Fate');
      // One prompt per opponent, each offering only that player's permanents (CR 603.3d).
      await decide(page, 'Target Scenario Bear');
      await decide(page, 'Target Scenario Ogre');
      await decide(page, 'Choose no more targets');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await expect(inZone(page, 'P3', 'Exile', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P4', 'Scenario Relic')).toHaveCount(1);
    },
    'grasp-of-fate-returns-when-it-leaves': async (page) => {
      await castOnly(page, 'Grasp of Fate');
      await decide(page, 'Target Scenario Bear');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await castAt(
        page,
        'Scenario Disenchant',
        ['P1', 'Grasp of Fate'],
        /Scenario Disenchant[^]*resolves/,
      );
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Grasp of Fate')).toHaveCount(1);
    },
    'tri-sentinel-act-of-vengeance-three-to-each-opponent': async (page) => {
      await castOnly(page, 'Tri-Sentinel, Act of Vengeance');
      await decide(page, 'Target Scenario Bear');
      await decide(page, 'Target Scenario Brute');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      // The second opponent's target is dealt its 3 too, and survives.
      await expect(logLine(page, /deals 3 to Scenario Brute/)).toHaveCount(1);
      await expect(permanent(page, 'P3', 'Scenario Brute')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'rite-of-passage-damaged-creature-grows': async (page) => {
      await cast(page, 'Rite of Passage', /Rite of Passage[^]*resolves/);
      await castAt(page, 'Scenario Scorch', ['P1', 'Scenario Ogre'], /Scenario Scorch[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre').locator('.counters'));
      await expect(permanent(page, 'P1', 'Scenario Ogre').locator('.pt')).toHaveText('4/4');
    },
    'rite-of-passage-opponents-creature': async (page) => {
      await cast(page, 'Rite of Passage', /Rite of Passage[^]*resolves/);
      await castAt(page, 'Scenario Scorch', ['P2', 'Scenario Ogre'], /Scenario Scorch[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Ogre').locator('.counters')).toHaveCount(0);
    },
    'high-score-draws-with-greatest-power': async (page) => {
      await cast(page, 'High Score', /High Score[^]*resolves/);
      await attack(page, []);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'high-score-no-draw-when-outclassed': async (page) => {
      await cast(page, 'High Score', /High Score[^]*resolves/);
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'stormchaser-drake-your-spell-draws': async (page) => {
      await castAt(
        page,
        'Scenario Boost',
        ['P1', 'Stormchaser Drake'],
        /Scenario Boost[^]*resolves/,
      );
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Stormchaser Drake').locator('.pt')).toHaveText('4/3');
    },
    'stormchaser-drake-opponents-spell-no-draw': async (page) => {
      await passUntil(page, logLine(page, /Scenario Boost[^]*resolves/));
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'phantasmal-image-copy-sacrificed-when-targeted': async (page) => {
      await copyWithPhantasmalImage(page);
      await startCast(page, 'Scenario Boost');
      await permanent(page, 'P1', 'Scenario Ogre').first().click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Phantasmal Image'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'phantasmal-image-original-not-sacrificed': async (page) => {
      await copyWithPhantasmalImage(page);
      await castAt(page, 'Scenario Boost', ['P2', 'Scenario Ogre'], /Scenario Boost[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre').locator('.pt')).toHaveText('5/5');
    },
    'skullcrack-no-prevention-no-life-gain': async (page) => {
      await castAtSeat(page, 'Skullcrack', 'P2');
      await passStackUntil(page, logLine(page, /Skullcrack[^]*resolves/));
      await cast(page, 'Scenario Fog', /Scenario Fog[^]*resolves/);
      await cast(page, 'Scenario Feast', /Scenario Feast[^]*resolves/);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(life(page, 'P3')).toHaveText('40');
    },
    'skullcrack-next-turn-life-gain': async (page) => {
      await castAtSeat(page, 'Skullcrack', 'P2');
      await passStackUntil(page, logLine(page, /Skullcrack[^]*resolves/));
      await passUntil(page, logLine(page, /Scenario Feast[^]*resolves/));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(life(page, 'P1')).toHaveText('43');
    },
    'frenzied-baloth-combat-damage-unpreventable': async (page) => {
      await cast(page, 'Scenario Fog', /Scenario Fog[^]*resolves/);
      await attack(page, [['Frenzied Baloth', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'frenzied-baloth-gone-fog-prevents': async (page) => {
      await cast(page, 'Scenario Fog', /Scenario Fog[^]*resolves/);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'knight-of-dusks-shadow-opponents-cant-gain': async (page) => {
      await cast(page, 'Scenario Feast', /Scenario Feast[^]*resolves/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(life(page, 'P4')).toHaveText('40');
    },
    'knight-of-dusks-shadow-opponents-turn': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'aurelia-the-warleader-extra-combat': async (page) => {
      const both: Array<[string, string]> = [
        ['Aurelia, the Warleader', 'P2'],
        ['Scenario Bear', 'P2'],
      ];
      await attack(page, both);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await attack(page, both);
      await passUntil(page, life(page, 'P2').filter({ hasText: '30' }));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('30');
    },
    'aurelia-the-warleader-no-attack-no-extra-combat': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'relentless-assault-untaps-attackers-extra-combat': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await cast(page, 'Relentless Assault', /Relentless Assault[^]*resolves/);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'marisi-breaker-of-the-coil-goads-damaged-players-creatures': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P3').filter({ hasText: '37' }));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'deepchannel-mentor-blue-creature-unblockable': async (page) => {
      await attack(page, [['Scenario Merfolk', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'deepchannel-mentor-green-creature-blockable': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'liliana-the-repentant-creature-enters-mills': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island').first());
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(2);
    },
    'liliana-the-repentant-artifact-no-mill': async (page) => {
      await cast(page, 'Scenario Relic', /Scenario Relic[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(0);
    },
    'raffine-scheming-seer-connives-x-nonland': async (page) => {
      await attack(page, [
        ['Raffine, Scheming Seer', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      // Raffine's trigger targets an attacking creature: Scenario Bear, picked on the board.
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await passStackUntil(page, bear.and(page.locator('.targetable')));
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const study = cardChoice(page, 'Scenario Study', 'Discard');
      await passStackUntil(page, study.first());
      await study.first().click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(bear.locator('.pt')).toHaveText('4/4');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(2);
    },
    'raffine-scheming-seer-connives-lands-no-counters': async (page) => {
      await attack(page, [
        ['Raffine, Scheming Seer', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await passStackUntil(page, bear.and(page.locator('.targetable')));
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const island = cardChoice(page, 'Island', 'Discard');
      await passStackUntil(page, island.first());
      await island.first().click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(bear.locator('.pt')).toHaveText('2/2');
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(2);
    },
    'blood-seeker-opponent-creature-enters': async (page) => {
      await decide(page, 'Yes');
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'blood-seeker-own-creature-no-trigger': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'kederekt-parasite-red-permanent-pings': async (page) => {
      await castAtSeat(page, 'Scenario Gift', 'P2');
      await decide(page, 'Yes');
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'kederekt-parasite-no-red-permanent': async (page) => {
      await castAtSeat(page, 'Scenario Gift', 'P2');
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'exsanguinator-cavalry-knight-damage-counter': async (page) => {
      await attack(page, [['Scenario Knight', 'P2']]);
      const knight = permanent(page, 'P1', 'Scenario Knight');
      await passUntil(page, knight.locator('.pt').filter({ hasText: '3/3' }));
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(permanent(page, 'P1', 'Blood')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Exsanguinator Cavalry').locator('.pt')).toHaveText('2/3');
    },
    'exsanguinator-cavalry-non-knight-no-counter': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('2/2');
      await expect(permanent(page, 'P1', 'Blood')).toHaveCount(0);
    },
    'foundry-street-denizen-red-creature-enters': async (page) => {
      await cast(page, 'Scenario Ogre', /Scenario Ogre[^]*resolves/);
      const denizen = permanent(page, 'P1', 'Foundry Street Denizen');
      await passStackUntil(page, denizen.locator('.pt').filter({ hasText: '2/1' }));
    },
    'foundry-street-denizen-green-creature-no-pump': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Foundry Street Denizen').locator('.pt')).toHaveText(
        '1/1',
      );
    },
    'slice-from-the-shadows-x-two-kills': async (page) => {
      await sliceWithX(page, 2, 'Scenario Bear');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'slice-from-the-shadows-x-one-shrinks': async (page) => {
      await sliceWithX(page, 1, 'Scenario Ogre');
      const ogre = permanent(page, 'P2', 'Scenario Ogre');
      await passStackUntil(page, ogre.locator('.pt').filter({ hasText: '2/2' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'alanias-pathmaker-play-exiled-card-this-turn': async (page) => {
      await cast(page, "Alania's Pathmaker", /Alania's Pathmaker[^]*resolves/);
      await castExiled(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear').first());
    },
    'alanias-pathmaker-play-exiled-card-next-turn': async (page) => {
      await cast(page, "Alania's Pathmaker", /Alania's Pathmaker[^]*resolves/);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      // All four lands paid for Alania's Pathmaker: the Bear waits for P1's next turn.
      await castExiled(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear').first());
    },
    'majestic-heliopterus-dinosaur-gains-flying': async (page) => {
      await attack(page, [
        ['Majestic Heliopterus', 'P2'],
        ['Scenario Dinosaur', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'majestic-heliopterus-non-dinosaur-no-flying': async (page) => {
      await attack(page, [
        ['Majestic Heliopterus', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'tuya-bearclaw-gets-greatest-other-power': async (page) => {
      await attack(page, [['Tuya Bearclaw', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'tuya-bearclaw-alone-gets-nothing': async (page) => {
      await attack(page, [['Tuya Bearclaw', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(permanent(page, 'P1', 'Tuya Bearclaw').locator('.pt')).toHaveText('2/2');
    },
    'harvester-own-land': async (page) => {
      await playLand(page, 'Swamp');
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(permanent(page, 'P1', 'Nightshade Harvester').locator('.counters')).toHaveCount(
        0,
      );
    },
    'harvester-opponent-land': async (page) => {
      await attack(page, []);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(
        permanent(page, 'P1', 'Nightshade Harvester').locator('.counters'),
      ).toContainText('1');
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'molten-duplication-artifact-copy-attacks': async (page) => {
      await castAt(
        page,
        'Molten Duplication',
        ['P1', 'Scenario Bear'],
        /Molten Duplication[^]*resolves/,
      );
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(2);
      await attackWithEach(page, 'Scenario Bear', 2);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'molten-duplication-copy-sacrificed-at-end-step': async (page) => {
      await castAt(
        page,
        'Molten Duplication',
        ['P1', 'Scenario Bear'],
        /Molten Duplication[^]*resolves/,
      );
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(2);
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'helm-of-the-host-nonlegendary-hasty-copy': async (page) => {
      await attackWithEach(page, 'Scenario Legend', 2);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(permanent(page, 'P1', 'Scenario Legend')).toHaveCount(2);
    },
    'helm-of-the-host-unattached-no-copy': async (page) => {
      await attack(page, [['Scenario Legend', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(permanent(page, 'P1', 'Scenario Legend')).toHaveCount(1);
    },
    'kalonian-hydra-attack-doubles-your-counters': async (page) => {
      await attack(page, [['Kalonian Hydra', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await expect(permanent(page, 'P1', 'Kalonian Hydra').locator('.counters')).toContainText(
        '×8',
      );
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toContainText('×2');
      await expect(permanent(page, 'P2', 'Scenario Ogre').locator('.counters')).toContainText('×2');
    },
    'kalonian-hydra-no-attack-no-doubling': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(permanent(page, 'P1', 'Kalonian Hydra').locator('.counters')).toContainText(
        '×4',
      );
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toContainText('×1');
    },
    'splendid-reclamation-lands-return-tapped': async (page) => {
      await cast(page, 'Splendid Reclamation', /Splendid Reclamation[^]*resolves/);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'splendid-reclamation-only-your-graveyard': async (page) => {
      await cast(page, 'Splendid Reclamation', /Splendid Reclamation[^]*resolves/);
      await expect(inZone(page, 'P2', 'Graveyard', 'Plains')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(0);
    },
    'cat-collector-first-gain-only': async (page) => {
      await cast(page, 'Scenario Salve', /Scenario Salve[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Cat'));
      await cast(page, 'Scenario Balm', /Scenario Balm[^]*resolves/);
      await expect(life(page, 'P1')).toHaveText('44');
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Cat')).toHaveCount(1);
    },
    'cat-collector-not-on-opponents-turn': async (page) => {
      await cast(page, 'Scenario Salve', /Scenario Salve[^]*resolves/);
      await expect(life(page, 'P1')).toHaveText('42');
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Cat')).toHaveCount(0);
    },
    'ceremonial-knife-equipped-hit-makes-blood': async (page) => {
      await equipTo(page, 'Ceremonial Knife', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, permanent(page, 'P1', 'Blood'));
      await expect(life(page, 'P2')).toHaveText('37');
    },
    'ceremonial-knife-unequipped-no-blood': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(permanent(page, 'P1', 'Blood')).toHaveCount(0);
    },
    'minions-return-steals-dying-creature': async (page) => {
      await castTargeting(page, "Minion's Return", ['P2', 'Scenario Bear']);
      await passStackUntil(
        page,
        permanent(page, 'P2', "Minion's Return").or(permanent(page, 'P1', "Minion's Return")),
      );
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'minions-return-other-creature-stays-dead': async (page) => {
      await castTargeting(page, "Minion's Return", ['P2', 'Scenario Ogre']);
      await passStackUntil(
        page,
        permanent(page, 'P2', "Minion's Return").or(permanent(page, 'P1', "Minion's Return")),
      );
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'luminous-broodmoth-returns-creature-without-flying': async (page) => {
      await cast(page, 'Luminous Broodmoth', /Luminous Broodmoth[^]*resolves/);
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, bear.locator('.counters').filter({ hasText: /flying/i }));
      await expect(bear.locator('.keywords')).toContainText(/flying/i);
    },
    'luminous-broodmoth-flyer-stays-dead': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bird']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bird'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bird')).toHaveCount(0);
    },
    'archetype-of-imagination-opponents-lose-flying': async (page) => {
      await cast(page, 'Archetype of Imagination', /Archetype of Imagination[^]*resolves/);
      await passUntil(page, permanent(page, 'P1', 'Archetype of Imagination'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.keywords')).toContainText(
        /flying/i,
      );
      await expect(permanent(page, 'P2', 'Scenario Bird').locator('.keywords')).toHaveCount(0);
    },
    'archetype-of-imagination-opponent-cant-gain-flying': async (page) => {
      await castAt(page, 'Scenario Wings', ['P2', 'Scenario Bear'], /Scenario Wings[^]*resolves/);
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.keywords')).toHaveCount(0);
    },
    'golem-skin-gauntlets-counts-each-equipment': async (page) => {
      await equipTo(page, 'Golem-Skin Gauntlets', 'Scenario Bear');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.pt').filter({ hasText: '4/2' }),
      );
    },
    'golem-skin-gauntlets-alone-plus-one': async (page) => {
      await equipTo(page, 'Golem-Skin Gauntlets', 'Scenario Bear');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.pt').filter({ hasText: '3/2' }),
      );
    },
    'smell-fear-fights-chosen-creature': async (page) => {
      await startCast(page, 'Smell Fear');
      const ogre = permanent(page, 'P1', 'Scenario Ogre').first();
      await expect(ogre).toHaveClass(/targetable|actionable/);
      await ogre.click();
      await chooseUpTo(page, ['Scenario Bear'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'smell-fear-no-second-target-no-fight': async (page) => {
      await startCast(page, 'Smell Fear');
      const ogre = permanent(page, 'P1', 'Scenario Ogre').first();
      await expect(ogre).toHaveClass(/targetable|actionable/);
      await ogre.click();
      await chooseUpTo(page, [], true);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Smell Fear'));
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'murderous-rider-dies-goes-to-library-bottom': async (page) => {
      await cast(page, 'Murderous Rider', /Murderous Rider[^]*resolves/);
      await castTargeting(page, 'Scenario Doom', ['P1', 'Murderous Rider // Swift End']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Doom'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Murderous Rider // Swift End')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', /Murderous Rider/)).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Exile', /Murderous Rider/)).toHaveCount(0);
    },
    'murderous-rider-exiled-no-trigger': async (page) => {
      await castAt(
        page,
        'Scenario Banish',
        ['P1', 'Murderous Rider // Swift End'],
        /Scenario Banish[^]*resolves/,
      );
      await passStackUntil(page, inZone(page, 'P1', 'Exile', /Murderous Rider/));
    },
    'hell-to-pay-excess-makes-treasures': async (page) => {
      await castWithXAt(page, 'Hell to Pay', 5, ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await settled(page);
      const treasures = permanent(page, 'P1', 'Treasure');
      await expect(treasures.locator('.stack-count-badge')).toHaveText('×3');
      await expect(treasures.locator('.tap-badge')).toHaveCount(1);
    },
    'hell-to-pay-no-excess-no-treasure': async (page) => {
      await castWithXAt(page, 'Hell to Pay', 2, ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'enduring-scalelord-counter-on-other-creature': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      await decide(page, 'Yes');
      const scalelord = permanent(page, 'P1', 'Enduring Scalelord');
      await passStackUntil(page, scalelord.locator('.pt').filter({ hasText: '5/5' }));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('3/3');
    },
    'enduring-scalelord-counter-on-itself-no-trigger': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Enduring Scalelord']);
      const scalelord = permanent(page, 'P1', 'Enduring Scalelord');
      await passStackUntil(page, scalelord.locator('.pt').filter({ hasText: '5/5' }));
      await settled(page);
      await expect(scalelord.locator('.pt')).toHaveText('5/5');
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('2/2');
    },
    'rockslide-sorcerer-instant-deals-damage': async (page) => {
      await castTargeting(page, 'Scenario Wings', ['P1', 'Scenario Bear']);
      const p2 = page.locator('.opponent[data-seat="P2"]');
      await passUntil(page, p2.and(page.locator('.targetable')));
      await p2.locator('> header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'rockslide-sorcerer-creature-spell-no-trigger': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'heap-gate-taps-another-gate-for-treasure': async (page) => {
      await activateOnly(page, 'Heap Gate');
      const other = permanent(page, 'P1', 'Scenario Gate').first();
      if (await visibleSoon(other.and(page.locator('.targetable')))) {
        await other.click();
        if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      }
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(tapBadge(page, 'P1', 'Scenario Gate')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Heap Gate')).toHaveCount(1);
    },
    'heap-gate-tapped-gate-cant-pay': async (page) => {
      await settled(page);
      await expect(
        page.locator('.pending, .decision-panel').filter({ hasText: /Activate Heap Gate/ }),
      ).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Heap Gate').first().and(actionable(page))).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'nest-invader-spawn-pays-colorless': async (page) => {
      await cast(page, 'Nest Invader', /Nest Invader[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Eldrazi Spawn'));
      await expect(permanent(page, 'P1', 'Eldrazi Spawn').locator('.pt')).toHaveText('0/1');
      await cast(page, 'Scenario Trinket', /Scenario Trinket[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(permanent(page, 'P1', 'Eldrazi Spawn')).toHaveCount(0);
    },
    'nest-invader-spawn-mana-is-colorless': async (page) => {
      await cast(page, 'Nest Invader', /Nest Invader[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Eldrazi Spawn'));
      await settled(page);
      await expect(hand(page, 'Scenario Sprout').and(actionable(page))).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Eldrazi Spawn')).toHaveCount(1);
    },
    'spectral-steel-graveyard-returns-aura': async (page) => {
      const steel = graveyardThumb(page, 'Spectral Steel');
      await expect(steel).toHaveClass(/actionable/, { timeout: 15_000 });
      await steel.click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Charm').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Charm'));
      await expect(inZone(page, 'P1', 'Exile', 'Spectral Steel')).toHaveCount(1);
    },
    'spectral-steel-no-aura-not-offered': async (page) => {
      await settled(page);
      await expect(graveyardThumb(page, 'Spectral Steel').and(actionable(page))).toHaveCount(0);
      await expect(graveyardThumb(page, 'Spectral Steel')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'wildwood-scourge-grows-from-non-hydra': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      const scourge = permanent(page, 'P1', 'Wildwood Scourge');
      await passStackUntil(page, scourge.locator('.pt').filter({ hasText: '2/2' }));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('3/3');
    },
    'wildwood-scourge-hydra-no-trigger': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Hydra']);
      const hydra = permanent(page, 'P1', 'Scenario Hydra');
      await passStackUntil(page, hydra.locator('.pt').filter({ hasText: '3/3' }));
      await settled(page);
      await expect(permanent(page, 'P1', 'Wildwood Scourge').locator('.pt')).toHaveText('1/1');
    },
    'shalai-and-hallar-deals-that-much': async (page) => {
      await castTargeting(page, 'Scenario Double Growth', ['P1', 'Scenario Bear']);
      const p2 = page.locator('.opponent[data-seat="P2"]');
      await passUntil(page, p2.and(page.locator('.targetable')));
      await p2.locator('> header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('4/4');
    },
    'shalai-and-hallar-opponent-creature-no-trigger': async (page) => {
      await castTargeting(page, 'Scenario Double Growth', ['P2', 'Scenario Bear']);
      const bear = permanent(page, 'P2', 'Scenario Bear');
      await passStackUntil(page, bear.locator('.pt').filter({ hasText: '4/4' }));
      await settled(page);
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'torrential-gearhulk-casts-instant-free': async (page) => {
      await cast(page, 'Torrential Gearhulk', /Torrential Gearhulk[^]*resolves/);
      await passStackUntil(page, page.getByRole('button', { name: 'Yes', exact: true }));
      await decide(page, 'Yes');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Balm')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Balm')).toHaveCount(0);
    },
    'torrential-gearhulk-sorcery-not-a-target': async (page) => {
      await cast(page, 'Torrential Gearhulk', /Torrential Gearhulk[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Torrential Gearhulk'));
      await settled(page);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'snapcaster-mage-flashback-bolt': async (page) => {
      await cast(page, 'Snapcaster Mage', /Snapcaster Mage[^]*resolves/);
      const bolt = graveyardThumb(page, 'Scenario Bolt');
      await passStackUntil(page, bolt.and(actionable(page)));
      await bolt.click();
      await expect(page.getByText(/Target 1 of 1/).first()).toBeVisible();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bolt')).toHaveCount(1);
    },
    'snapcaster-mage-creature-card-not-a-target': async (page) => {
      await cast(page, 'Snapcaster Mage', /Snapcaster Mage[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Snapcaster Mage'));
      await settled(page);
      await expect(graveyardThumb(page, 'Scenario Bear')).toHaveCount(1);
      await expect(graveyardThumb(page, 'Scenario Bear').and(actionable(page))).toHaveCount(0);
    },
    'traumatize-mills-half-rounded-down': async (page) => {
      await castAtSeat(page, 'Traumatize', 'P2');
      await passStackUntil(page, logLine(page, /Traumatize[^]*resolves/));
      await settled(page);
      await expect(seatZone(page, 'P2', 'Graveyard').getByRole('img')).toHaveCount(12);
    },
    'traumatize-other-players-keep-libraries': async (page) => {
      await castAtSeat(page, 'Traumatize', 'P2');
      await passStackUntil(page, logLine(page, /Traumatize[^]*resolves/));
      await settled(page);
      await expect(seatZone(page, 'P3', 'Graveyard').getByRole('img')).toHaveCount(0);
      await expect(seatZone(page, 'P4', 'Graveyard').getByRole('img')).toHaveCount(0);
    },
    'hero-of-iroas-heroic-counter': async (page) => {
      await castTargeting(page, 'Scenario Blessing', ['P1', 'Hero of Iroas']);
      const hero = permanent(page, 'P1', 'Hero of Iroas');
      await passStackUntil(page, hero.locator('.pt').filter({ hasText: '3/3' }));
      await expect(hero.locator('.keywords')).toContainText(/vigilance/i);
    },
    'hero-of-iroas-other-target-no-counter': async (page) => {
      await castTargeting(page, 'Scenario Blessing', ['P1', 'Scenario Bear']);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, bear.locator('.keywords').filter({ hasText: /vigilance/i }));
      await settled(page);
      await expect(permanent(page, 'P1', 'Hero of Iroas').locator('.pt')).toHaveText('2/2');
    },
    'double-vision-copies-first-spell': async (page) => {
      await copyBoltAtP3(page);
    },
    'double-vision-copies-a-paid-sacrifice': async (page) => {
      await castAtSeat(page, 'Scenario Toss', 'P2');
      await aimCopyAtP3(page, 4);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'double-vision-copy-spent-no-snow': async (page) => {
      await cast(page, 'Scenario Thaw', /^Scenario Thaw resolves/);
      await settled(page);
      await expect(life(page, 'P1')).toHaveText('42');
    },
    'pyromancers-goggles-copies-red-spell': async (page) => {
      await copyBoltAtP3(page);
      await expect(tapBadge(page, 'P1', "Pyromancer's Goggles")).toHaveCount(1);
    },
    'pyromancers-goggles-other-spell-not-copied': async (page) => {
      await castOnly(page, 'Scenario Relic');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await settled(page);
      await expect(life(page, 'P1')).toHaveText('43');
      await expect(permanent(page, 'P1', 'Scenario Relic')).toHaveCount(1);
    },
    'double-vision-second-spell-not-copied': async (page) => {
      for (const total of ['46', '49']) {
        const balm = hand(page, 'Scenario Balm').first();
        await passUntil(page, balm.and(actionable(page)));
        await balm.click();
        if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
        await passStackUntil(page, life(page, 'P1').filter({ hasText: total }));
      }
      await settled(page);
      await expect(life(page, 'P1')).toHaveText('49');
    },
    'strionic-resonator-copies-trigger': async (page) => {
      await castOnly(page, 'Scenario Healer');
      await activateAtStack(page, 'Strionic Resonator', /Copy target/, /When this creature enters/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await expect(tapBadge(page, 'P1', 'Strionic Resonator')).toHaveCount(1);
    },
    'strionic-resonator-spell-not-a-target': async (page) => {
      // With only a spell on the stack the copy ability has no legal target and is not offered,
      // so the instant resolves without a priority stop for it.
      await cast(page, 'Scenario Balm', /Scenario Balm[^]*resolves/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await settled(page);
      await expect(tapBadge(page, 'P1', 'Strionic Resonator')).toHaveCount(0);
      await expect(logLine(page, /Strionic Resonator/)).toHaveCount(0);
    },
    'drafna-copies-artifact-spell': async (page) => {
      await castOnly(page, 'Scenario Relic');
      // Passing before the spell is drawn on the stack would resolve it.
      await expect(page.locator('.stack li', { hasText: /Scenario Relic/ })).toBeVisible();
      await activateAtStack(
        page,
        'Drafna, Founder of Lat-Nam',
        /Copy target artifact spell/,
        /Scenario Relic/,
      );
      // The token copy stacks with the original in one tile badged ×2.
      const copies = permanent(page, 'P1', 'Scenario Relic').locator('.stack-count-badge');
      await passStackUntil(page, copies.filter({ hasText: '2' }));
      await expect(copies).toHaveText(/2/);
    },
    'drafna-instant-not-a-target': async (page) => {
      await cast(page, 'Scenario Balm', /Scenario Balm[^]*resolves/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await settled(page);
      await expect(tapBadge(page, 'P1', 'Drafna, Founder of Lat-Nam')).toHaveCount(0);
      await expect(logLine(page, /copies/i)).toHaveCount(0);
    },
    'necroduality-copies-zombie': async (page) => {
      await castOnly(page, 'Scenario Zombie');
      // The token copy stacks with the original in one tile badged ×2.
      const copies = permanent(page, 'P1', 'Scenario Zombie').locator('.stack-count-badge');
      await passStackUntil(page, copies.filter({ hasText: '2' }));
      await settled(page);
      await expect(copies).toHaveText(/2/);
    },
    'necroduality-non-zombie-no-copy': async (page) => {
      await castOnly(page, 'Scenario Skeleton');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Skeleton'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Skeleton')).toHaveCount(1);
    },
    'secrets-of-the-dead-flashback-draws': async (page) => {
      const recall = graveyardThumb(page, 'Scenario Recall');
      await passUntil(page, recall.and(actionable(page)));
      await recall.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await settled(page);
      await expect(page.locator('.human-zone .hand-card')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Recall')).toHaveCount(1);
    },
    'secrets-of-the-dead-hand-cast-no-draw': async (page) => {
      await cast(page, 'Scenario Recall', /Scenario Recall[^]*resolves/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await settled(page);
      await expect(page.locator('.human-zone .hand-card')).toHaveCount(0);
    },
    'double-down-copies-outlaw-spell': async (page) => {
      await castAtSeat(page, 'Scenario Knife', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'double-down-creature-copy-becomes-token': async (page) => {
      await castOnly(page, 'Scenario Rogue');
      // The token copy stacks with the original in one tile badged ×2.
      const copies = permanent(page, 'P1', 'Scenario Rogue').locator('.stack-count-badge');
      await passStackUntil(page, copies.filter({ hasText: '2' }));
      await settled(page);
      await expect(copies).toHaveText(/2/);
    },
    'double-down-non-outlaw-not-copied': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'sigiled-sword-of-valeron-knight-enters-attacking': async (page) => {
      await equipTo(page, 'Sigiled Sword of Valeron', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const prompt = page.locator('.decision-panel').filter({ hasText: /who the token attacks/ });
      await passStackUntil(page, prompt);
      await prompt.getByRole('button', { name: 'Attack', exact: true }).first().click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(permanent(page, 'P1', 'Knight')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Knight')).toHaveCount(0);
    },
    'sigiled-sword-of-valeron-unequipped-no-knight': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(permanent(page, 'P1', 'Knight')).toHaveCount(0);
    },
    'stormsplitter-sorcery-makes-copy': async (page) => {
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await passStackUntil(page, logLine(page, /Stormsplitter[^]*resolves/));
      await expect(permanent(page, 'P1', 'Stormsplitter')).toHaveCount(2);
    },
    'stormsplitter-copy-exiled-at-end-step': async (page) => {
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await passStackUntil(page, logLine(page, /Stormsplitter[^]*resolves/));
      await expect(permanent(page, 'P1', 'Stormsplitter')).toHaveCount(2);
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Stormsplitter')).toHaveCount(1);
    },
    'stormsplitter-creature-spell-no-copy': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Stormsplitter')).toHaveCount(1);
    },
    'niv-mizzet-visionary-shock-opponent-draws': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Goblin')).toHaveCount(0);
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'niv-mizzet-visionary-damage-to-creature-no-draw': async (page) => {
      await castAt(page, 'Scenario Shock', ['P2', 'Scenario Ogre'], /Scenario Shock[^]*resolves/);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'niv-mizzet-visionary-combat-damage-no-draw': async (page) => {
      await attack(page, [['Niv-Mizzet, Visionary', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'sword-of-sinew-and-steel-destroys-both': async (page) => {
      await equipTo(page, 'Sword of Sinew and Steel', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const prompt = page.getByRole('button', { name: /^Target Scenario Walker/ }).first();
      await passStackUntil(page, prompt);
      await prompt.click();
      await page
        .getByRole('button', { name: /^Target Scenario Rock/ })
        .first()
        .click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rock'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Walker')).toHaveCount(1);
      await expect(life(page, 'P2')).toHaveText('36');
    },
    'sword-of-sinew-and-steel-up-to-one-none': async (page) => {
      await equipTo(page, 'Sword of Sinew and Steel', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const none = page.getByRole('button', { name: /Choose no more targets/ }).first();
      await passStackUntil(page, none);
      await none.click();
      await page
        .getByRole('button', { name: /^Target Scenario Rock/ })
        .first()
        .click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rock'));
      await expect(permanent(page, 'P2', 'Scenario Walker')).toHaveCount(1);
    },
    'worldslayer-destroys-everything-else': async (page) => {
      await equipTo(page, 'Worldslayer', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rock'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Worldslayer')).toHaveCount(1);
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'worldslayer-blocked-destroys-nothing': async (page) => {
      await equipTo(page, 'Worldslayer', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Rock')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains').first()).toBeVisible();
    },
    'dowsing-dagger-transforms': async (page) => {
      await equipTo(page, 'Dowsing Dagger', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await decide(page, 'Yes');
      await passStackUntil(page, permanent(page, 'P1', 'Lost Vale'));
      await expect(life(page, 'P2')).toHaveText('36');
    },
    'dowsing-dagger-blocked-no-transform': async (page) => {
      await equipTo(page, 'Dowsing Dagger', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Dowsing Dagger')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Lost Vale')).toHaveCount(0);
    },
    'sword-of-light-and-shadow-life-and-return': async (page) => {
      await equipTo(page, 'Sword of Light and Shadow', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const prompt = page.getByRole('button', { name: /^Target Scenario Ogre/ }).first();
      await passStackUntil(page, prompt);
      await prompt.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await decide(page, 'Return the chosen card');
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(life(page, 'P1')).toHaveText('43');
      await expect(life(page, 'P2')).toHaveText('36');
    },
    'sword-of-light-and-shadow-decline-on-resolution': async (page) => {
      await equipTo(page, 'Sword of Light and Shadow', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const prompt = page.getByRole('button', { name: /^Target Scenario Ogre/ }).first();
      await passStackUntil(page, prompt);
      await prompt.click();
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await decide(page, "Don't return it");
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'virtue-of-persistence-reanimates-opponents-creature': async (page) => {
      await startCastMode(
        page,
        'Virtue of Persistence // Locthwain Scorn',
        /Virtue of Persistence/,
      );
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'virtue-of-persistence-no-creature-card': async (page) => {
      await startCastMode(
        page,
        'Virtue of Persistence // Locthwain Scorn',
        /Virtue of Persistence/,
      );
      const confirm = confirmButton(page);
      if (await visibleSoon(confirm)) await confirm.click();
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Study')).toHaveCount(1);
    },
    'poetic-ingenuity-first-artifact': async (page) => {
      await castFirstOf(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Dinosaur'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Dinosaur')).toHaveCount(1);
    },
    'poetic-ingenuity-second-artifact': async (page) => {
      await castFirstOf(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Dinosaur'));
      await castFirstOf(page, 'Scenario Relic');
      const relics = permanent(page, 'P1', 'Scenario Relic').locator('.stack-count-badge');
      await passStackUntil(page, relics.filter({ hasText: '2' }));
      await settled(page);
      // One Dinosaur only: a second token would stack the tile and show a badge.
      await expect(permanent(page, 'P1', 'Dinosaur')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Dinosaur').locator('.stack-count-badge')).toHaveCount(0);
    },
    'ondu-spiritdancer-copies-enchantment': async (page) => {
      await castFirstOf(page, 'Scenario Glyph');
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      const glyphs = permanent(page, 'P1', 'Scenario Glyph').locator('.stack-count-badge');
      await passStackUntil(page, glyphs.filter({ hasText: '2' }));
      await settled(page);
      await expect(glyphs).toHaveText(/2/);
      await expect(page.getByRole('button', { name: 'Yes', exact: true })).toHaveCount(0);
    },
    'ondu-spiritdancer-only-once': async (page) => {
      await castFirstOf(page, 'Scenario Glyph');
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      const glyphs = permanent(page, 'P1', 'Scenario Glyph').locator('.stack-count-badge');
      await passStackUntil(page, glyphs.filter({ hasText: '2' }));
      await castFirstOf(page, 'Scenario Glyph');
      await passStackUntil(page, glyphs.filter({ hasText: '3' }));
      await settled(page);
      await expect(glyphs).toHaveText(/3/);
      await expect(page.getByRole('button', { name: 'Yes', exact: true })).toHaveCount(0);
    },
    'satyr-wayfinder-takes-land': async (page) => {
      await castOnly(page, 'Satyr Wayfinder');
      const choice = cardChoice(page, 'Mountain', 'Put into your hand');
      await passStackUntil(page, choice);
      await choice.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Mountain'));
      await settled(page);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Balm')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'satyr-wayfinder-no-land': async (page) => {
      await castOnly(page, 'Satyr Wayfinder');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
      await settled(page);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Balm')).toHaveCount(1);
      await expect(page.locator('.human-zone .hand-card')).toHaveCount(0);
    },
    'eerie-gravestone-takes-milled-creature': async (page) => {
      await activateOnly(page, 'Eerie Gravestone');
      const choice = cardChoice(page, 'Scenario Ogre', 'Return');
      await passStackUntil(page, choice);
      await choice.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await settled(page);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Eerie Gravestone')).toHaveCount(1);
    },
    'eerie-gravestone-old-creature-not-offered': async (page) => {
      await activateOnly(page, 'Eerie Gravestone');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Eerie Gravestone'));
      await settled(page);
      await expect(page.locator('.human-zone .hand-card')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'helping-hand-returns-tapped': async (page) => {
      await startCast(page, 'Helping Hand');
      await graveyardThumb(page, 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'helping-hand-big-creature-not-a-target': async (page) => {
      await settled(page);
      await expect(hand(page, 'Helping Hand').and(actionable(page))).toHaveCount(0);
      await expect(hand(page, 'Helping Hand')).toHaveCount(1);
    },
    'demonic-taskmaster-sacrifices-other': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Demonic Taskmaster')).toHaveCount(1);
    },
    'demonic-taskmaster-alone': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Demonic Taskmaster')).toHaveCount(1);
    },
    'sygg-river-cutthroat-draws-after-three': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await attack(page, []);
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, hand(page, 'Scenario Ogre'));
    },
    'sygg-river-cutthroat-two-life-no-trigger': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Yes', exact: true })).toHaveCount(0);
    },
    'bennie-bracks-zoologist-token-draws': async (page) => {
      await cast(page, 'Scenario Squire', /Scenario Squire[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await attack(page, []);
      await passUntil(page, hand(page, 'Scenario Ogre'));
    },
    'bennie-bracks-zoologist-no-token': async (page) => {
      await cast(page, 'Scenario Study', /Scenario Study[^]*resolves/);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'wake-the-reflections-copies-token': async (page) => {
      await cast(page, 'Scenario Squire', /Scenario Squire[^]*resolves/);
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await castOnly(page, 'Wake the Reflections');
      const soldiers = permanent(page, 'P1', 'Soldier').locator('.stack-count-badge');
      await passStackUntil(page, soldiers.filter({ hasText: '2' }));
      await expect(soldiers).toHaveText(/2/);
    },
    'wake-the-reflections-nontoken-not-copied': async (page) => {
      await castOnly(page, 'Wake the Reflections');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Wake the Reflections'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(
        permanent(page, 'P1', 'Scenario Bear').locator('.stack-count-badge'),
      ).toHaveCount(0);
    },
    'pia-aether-ascetic-discard-finds-enchantment': async (page) => {
      await castOnly(page, 'Pia, Aether Ascetic');
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      const choice = cardChoice(page, 'Scenario Glyph', 'Put into your hand');
      await passStackUntil(page, choice);
      await choice.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Glyph'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'pia-aether-ascetic-no-card-no-search': async (page) => {
      await castOnly(page, 'Pia, Aether Ascetic');
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, permanent(page, 'P1', 'Pia, Aether Ascetic'));
      await settled(page);
      await expect(hand(page, 'Scenario Glyph')).toHaveCount(0);
    },
    'howling-moon-pumps-wolf': async (page) => {
      const wolf = permanent(page, 'P1', 'Scenario Wolf');
      await passUntil(page, wolf.locator('.pt').filter({ hasText: '4/4' }));
      await expect(wolf.locator('.pt')).toHaveText(/4\/4/);
    },
    'howling-moon-bear-not-a-target': async (page) => {
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText(/2\/2/);
    },
    'freeze-in-place-stuns-through-untap': async (page) => {
      await castTargeting(page, 'Freeze in Place', ['P2', 'Scenario Bear']);
      for (const name of ['Scenario Ogre', 'Scenario Wolf']) {
        const keep = page.getByRole('button', { name: `Keep ${name} on top` });
        await passStackUntil(page, keep);
        await keep.click();
      }
      const order = page.getByRole('button', { name: /Keep (the )?current (top )?order/ });
      await passStackUntil(page, order);
      await order.click();
      const counters = permanent(page, 'P2', 'Scenario Bear').locator('.counters');
      await passStackUntil(page, counters.filter({ hasText: /stun/i }));
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(counters).toContainText('stun×2');
    },
    'freeze-in-place-own-creature-not-a-target': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Freeze in Place')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toHaveCount(0);
    },
    'plunge-into-winter-taps-and-draws': async (page) => {
      await castChoosing(page, 'Plunge into Winter', ['Scenario Bear'], false);
      const keep = page.getByRole('button', { name: 'Keep Scenario Ogre on top' });
      await passStackUntil(page, keep);
      await keep.click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'plunge-into-winter-no-target': async (page) => {
      await castChoosing(page, 'Plunge into Winter', [], true);
      const keep = page.getByRole('button', { name: 'Keep Scenario Ogre on top' });
      await passStackUntil(page, keep);
      await keep.click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'arwen-undomiel-scry-counter': async (page) => {
      await castOnly(page, 'Scenario Peek');
      const keep = page.getByRole('button', { name: 'Keep Scenario Ogre on top' });
      await passStackUntil(page, keep);
      await keep.click();
      const arwen = permanent(page, 'P1', 'Arwen Undómiel');
      await passStackUntil(page, arwen.locator('.pt').filter({ hasText: '3/3' }));
      await expect(arwen.locator('.counters')).toContainText('×1');
    },
    'arwen-undomiel-opponent-scry-no-trigger': async (page) => {
      await passUntil(page, gameOver(page));
      const arwen = permanent(page, 'P1', 'Arwen Undómiel');
      await expect(arwen.locator('.counters')).toHaveCount(0);
      await expect(arwen.locator('.pt')).toHaveText(/2\/2/);
    },
    'commissar-severina-raine-drains-per-attacker': async (page) => {
      await attack(page, [
        ['Commissar Severina Raine', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P3').filter({ hasText: '39' }));
      await expect(life(page, 'P4')).toContainText('39');
    },
    'commissar-severina-raine-alone-no-loss': async (page) => {
      await attack(page, [['Commissar Severina Raine', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P3')).toContainText('40');
    },
    'tome-of-legends-commander-attacks': async (page) => {
      await attack(page, [['Scenario General', 'P2']]);
      const tome = permanent(page, 'P1', 'Tome of Legends').locator('.counters');
      await passUntil(page, tome.filter({ hasText: 'page×2' }));
    },
    'tome-of-legends-noncommander-attacks': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(permanent(page, 'P1', 'Tome of Legends').locator('.counters')).toContainText(
        'page×1',
      );
    },
    'spyglass-siren-map-explores': async (page) => {
      await castOnly(page, 'Spyglass Siren');
      const map = permanent(page, 'P1', 'Map').first();
      await passStackUntil(page, map.and(actionable(page)));
      await map.click();
      const siren = permanent(page, 'P1', 'Spyglass Siren').first();
      if (await visibleSoon(siren.and(page.locator('.targetable')))) await siren.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(permanent(page, 'P1', 'Map')).toHaveCount(0);
    },
    'spyglass-siren-map-needs-mana': async (page) => {
      await castOnly(page, 'Spyglass Siren');
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Map')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'brokers-ascendancy-creatures-and-planeswalkers': async (page) => {
      await attack(page, []);
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passUntil(page, bear.locator('.pt').filter({ hasText: '3/3' }));
      await expect(permanent(page, 'P1', 'Scenario Walker').locator('.counters')).toContainText(
        'loyalty×4',
      );
    },
    'brokers-ascendancy-opponents-untouched': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.pt')).toHaveText(/2\/2/);
    },
    'virtue-of-loyalty-counters-and-untaps': async (page) => {
      const counters = permanent(page, 'P1', 'Scenario Bear').locator('.counters');
      await passUntil(page, counters.filter({ hasText: '+1/+1×1' }));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'virtue-of-loyalty-opponent-stays-tapped': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.counters')).toHaveCount(0);
    },
    'duke-ulder-ravengard-grants-myriad': async (page) => {
      await castOnly(page, 'Duke Ulder Ravengard');
      await attack(page, [['Scenario Bear', 'P2']]);
      for (const opponent of ['P3', 'P4']) {
        const copy = page.getByRole('button', { name: `Create a copy attacking ${opponent}` });
        await passStackUntil(page, copy);
        await copy.click();
      }
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await expect(life(page, 'P4')).toContainText('38');
      await expect(life(page, 'P2')).toContainText('38');
    },
    'duke-ulder-ravengard-other-creatures-no-myriad': async (page) => {
      await attack(page, [['Duke Ulder Ravengard', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(life(page, 'P3')).toContainText('40');
      await expect(life(page, 'P4')).toContainText('40');
    },
    'legion-loyalty-creatures-have-myriad': async (page) => {
      await castOnly(page, 'Legion Loyalty');
      await attack(page, [['Scenario Bear', 'P3']]);
      for (const opponent of ['P2', 'P4']) {
        const copy = page.getByRole('button', { name: `Create a copy attacking ${opponent}` });
        await passStackUntil(page, copy);
        await copy.click();
      }
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P3')).toContainText('38');
      await expect(life(page, 'P4')).toContainText('38');
    },
    'legion-loyalty-opponents-creatures-lack-myriad': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1')).toContainText('38');
      await expect(life(page, 'P3')).toContainText('40');
      await expect(life(page, 'P4')).toContainText('40');
    },
    'abominable-treefolk-target-stays-tapped': async (page) => {
      await castOnly(page, 'Abominable Treefolk');
      const target = permanent(page, 'P2', 'Scenario Bear');
      await passStackUntil(page, target.and(page.locator('.targetable')));
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(tapBadge(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'abominable-treefolk-only-next-untap-step': async (page) => {
      await castOnly(page, 'Abominable Treefolk');
      const target = permanent(page, 'P2', 'Scenario Bear');
      await passStackUntil(page, target.and(page.locator('.targetable')));
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'ainok-wayfarer-takes-land': async (page) => {
      await castOnly(page, 'Ainok Wayfarer');
      const island = cardChoice(page, 'Island', 'Return');
      await passStackUntil(page, island);
      await island.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Ainok Wayfarer').locator('.pt')).toHaveText(/1\/1/);
    },
    'ainok-wayfarer-declines-counter': async (page) => {
      await castOnly(page, 'Ainok Wayfarer');
      const decline = page
        .getByRole('button', { name: /Don't put a card into your hand|^Decline$/ })
        .first();
      await passStackUntil(page, decline);
      await decline.click();
      const ainok = permanent(page, 'P1', 'Ainok Wayfarer');
      await passStackUntil(page, ainok.locator('.pt').filter({ hasText: '2/2' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'squee-goblin-nabob-returns-in-upkeep': async (page) => {
      await passUntil(page, page.getByRole('button', { name: 'Yes', exact: true }));
      await decide(page, 'Yes');
      await passStackUntil(page, hand(page, 'Squee, Goblin Nabob'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Squee, Goblin Nabob')).toHaveCount(0);
    },
    'squee-goblin-nabob-battlefield-no-trigger': async (page) => {
      await castOnly(page, 'Squee, Goblin Nabob');
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Squee, Goblin Nabob')).toHaveCount(1);
      await expect(hand(page, 'Squee, Goblin Nabob')).toHaveCount(0);
    },
    'cauldron-familiar-sacrifice-food-returns': async (page) => {
      const familiar = graveyardThumb(page, 'Cauldron Familiar');
      await expect(familiar).toHaveClass(/actionable/, { timeout: 15_000 });
      await familiar.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P2')).toContainText('39');
      await expect(permanent(page, 'P1', 'Cauldron Familiar')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Trinket')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Loaf')).toHaveCount(1);
    },
    'cauldron-familiar-hand-cast-drains': async (page) => {
      await castOnly(page, 'Cauldron Familiar');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P3')).toContainText('39');
    },
    'gravecrawler-cast-from-graveyard-with-zombie': async (page) => {
      const crawler = graveyardThumb(page, 'Gravecrawler');
      await expect(crawler).toHaveClass(/actionable/, { timeout: 15_000 });
      await crawler.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Gravecrawler'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Gravecrawler')).toHaveCount(0);
    },
    'gravecrawler-needs-a-zombie-on-battlefield': async (page) => {
      await settled(page);
      const crawler = graveyardThumb(page, 'Gravecrawler');
      await expect(crawler).toHaveCount(1);
      await expect(crawler.and(actionable(page))).toHaveCount(0);
      await castOnly(page, 'Scenario Zombie');
      await passStackUntil(page, crawler.and(actionable(page)));
      await crawler.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Gravecrawler'));
      await expect(permanent(page, 'P1', 'Scenario Zombie')).toHaveCount(1);
    },
    'phoenix-chick-returns-attacking': async (page) => {
      await attackWithEach(page, 'Scenario Bear', 3);
      const pay = page.getByRole('button', { name: /^Pay \{R\}\{R\}/ });
      await passStackUntil(page, pay);
      await pay.click();
      const attackP3 = page
        .locator('.decision-panel .panel-group')
        .filter({ hasText: 'P3' })
        .getByRole('button', { name: 'Attack', exact: true });
      await passStackUntil(page, attackP3);
      await attackP3.click();
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await expect(life(page, 'P2')).toContainText('34');
      await expect(permanent(page, 'P1', 'Phoenix Chick').locator('.pt')).toHaveText('2/2');
    },
    'phoenix-chick-two-attackers-no-trigger': async (page) => {
      await attackWithEach(page, 'Scenario Bear', 2);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(page.getByRole('button', { name: /^Pay \{R\}\{R\}/ })).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Phoenix Chick')).toHaveCount(1);
    },
    'sword-of-the-meek-returns-attached': async (page) => {
      await castOnly(page, 'Scenario Squire');
      await passStackUntil(page, page.getByRole('button', { name: 'Yes', exact: true }));
      await decide(page, 'Yes');
      const squire = permanent(page, 'P1', 'Scenario Squire');
      await passStackUntil(page, squire.locator('.pt').filter({ hasText: '2/3' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Sword of the Meek')).toHaveCount(0);
    },
    'sword-of-the-meek-two-two-no-trigger': async (page) => {
      await cast(page, 'Scenario Bear', /Scenario Bear[^]*resolves/);
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText('2/2');
      await expect(page.getByRole('button', { name: 'Yes', exact: true })).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Sword of the Meek')).toHaveCount(1);
    },
    'm-o-d-o-k-connives-on-your-turn': async (page) => {
      await activateOnly(page, 'M.O.D.O.K.');
      const bear = cardChoice(page, 'Scenario Bear', 'Discard');
      await passStackUntil(page, bear);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P1')).toContainText('37');
    },
    'meloku-returns-land-for-illusion': async (page) => {
      await castOnly(page, 'Meloku the Clouded Mirror');
      await passStackUntil(page, permanent(page, 'P1', 'Meloku the Clouded Mirror'));
      await activateOnly(page, 'Meloku the Clouded Mirror');
      await expect(
        page.getByText(/to return to its owner's hand as an activation cost/).first(),
      ).toBeVisible();
      await cardChoice(page, 'Island', 'Return').click();
      await expect(hand(page, 'Island')).toHaveCount(1);
      await passStackUntil(page, permanent(page, 'P1', 'Illusion'));
      await expect(permanent(page, 'P1', 'Illusion').locator('.pt')).toHaveText(/1\/1/);
    },
    'meloku-returns-only-a-land': async (page) => {
      await activateOnly(page, 'Meloku the Clouded Mirror');
      await passStackUntil(page, permanent(page, 'P1', 'Illusion'));
      await expect(hand(page, 'Forest')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Forest')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'moorland-haunt-exiles-creature-card': async (page) => {
      await playLand(page, 'Moorland Haunt');
      await activateNamed(page, 'Moorland Haunt', /Exile a creature card/);
      await passStackUntil(page, permanent(page, 'P1', 'Spirit'));
      await expect(permanent(page, 'P1', 'Spirit').locator('.pt')).toHaveText(/1\/1/);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
    },
    'moorland-haunt-chooses-which-card': async (page) => {
      await activateNamed(page, 'Moorland Haunt', /Exile a creature card/);
      const ogre = cardChoice(page, 'Scenario Ogre', 'Exile');
      await expect(ogre).toBeVisible();
      await ogre.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Spirit'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Ogre')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'oaka-removes-any-kind-of-counter': async (page) => {
      await castOnly(page, "O'aka, Traveling Merchant");
      await passStackUntil(page, permanent(page, 'P1', "O'aka, Traveling Merchant"));
      await activateOnly(page, "O'aka, Traveling Merchant");
      await expect(page.getByText(/choose a counter to remove/i).first()).toBeVisible();
      await chooseOnBoard(page, 'Scenario Relic');
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(permanent(page, 'P1', 'Scenario Relic').locator('.counters')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText(/3\/3/);
    },
    'oaka-removes-only-one-counter': async (page) => {
      await activateOnly(page, "O'aka, Traveling Merchant");
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.pt')).toHaveText(/3\/3/);
      await expect(tapBadge(page, 'P1', "O'aka, Traveling Merchant")).toHaveCount(1);
    },
    'devoted-druid-untaps': async (page) => {
      await expect(tapBadge(page, 'P1', 'Devoted Druid')).toHaveCount(1);
      await activateOnly(page, 'Devoted Druid');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Devoted Druid').filter({ hasNot: page.locator('.tap-badge') }),
      );
      await expect(tapBadge(page, 'P1', 'Devoted Druid')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Devoted Druid').locator('.pt')).toHaveText(/-1\/1/);
    },
    'devoted-druid-dies-to-second-counter': async (page) => {
      await castOnly(page, 'Devoted Druid');
      await passStackUntil(page, permanent(page, 'P1', 'Devoted Druid'));
      await activateOnly(page, 'Devoted Druid');
      await expect(permanent(page, 'P1', 'Devoted Druid').locator('.pt')).toHaveText(/-1\/1/);
      await activateOnly(page, 'Devoted Druid');
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Devoted Druid'));
      await expect(permanent(page, 'P1', 'Devoted Druid')).toHaveCount(0);
    },
    'stormclaw-rager-sacrifices-artifact': async (page) => {
      await castOnly(page, 'Stormclaw Rager');
      await passStackUntil(page, permanent(page, 'P1', 'Stormclaw Rager'));
      await activateOnly(page, 'Stormclaw Rager');
      await expect(page.getByText(/to sacrifice as an activation cost/).first()).toBeVisible();
      await expect(permanent(page, 'P1', 'Stormclaw Rager')).not.toHaveClass(/targetable/);
      await chooseOnBoard(page, 'Scenario Relic');
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(permanent(page, 'P1', 'Stormclaw Rager').locator('.pt')).toHaveText(/3\/3/);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'stormclaw-rager-does-not-sacrifice-itself': async (page) => {
      await activateOnly(page, 'Stormclaw Rager');
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Stormclaw Rager').locator('.pt')).toHaveText(/3\/3/);
    },
    'khalni-heart-expedition-third-counter': async (page) => {
      await playLand(page, 'Forest');
      const yes = page.getByRole('button', { name: /^Yes$/i }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Khalni Heart Expedition').and(actionable(page)),
      );
      await activateOnly(page, 'Khalni Heart Expedition');
      for (const land of ['Island', 'Mountain']) {
        const pick = page
          .locator('.decision-panel .panel-group')
          .filter({ has: page.getByText(land, { exact: true }) })
          .getByRole('button')
          .first();
        await passStackUntil(page, pick);
        await pick.click();
        if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      }
      await passStackUntil(page, permanent(page, 'P1', 'Mountain'));
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Mountain')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Khalni Heart Expedition')).toHaveCount(1);
    },
    'khalni-heart-expedition-first-counter': async (page) => {
      await castOnly(page, 'Khalni Heart Expedition');
      await passStackUntil(page, permanent(page, 'P1', 'Khalni Heart Expedition'));
      await playLand(page, 'Plains');
      const yes = page.getByRole('button', { name: /^Yes$/i }).first();
      await passStackUntil(page, yes);
      await yes.click();
      const counters = permanent(page, 'P1', 'Khalni Heart Expedition').locator('.counters');
      await expect(counters).toContainText('quest');
      await expect(permanent(page, 'P1', 'Khalni Heart Expedition')).not.toHaveClass(/actionable/);
    },
    // Each creature that dies triggers for its own controller, and the caster orders the triggers.
    'wurm-opponents-lose-life': async (page) => {
      await castOnly(page, 'Massacre Wurm');
      const first = page.getByRole('button', { name: /\(for P2\)/ });
      await passStackUntil(page, first);
      await first.click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await expect(life(page, 'P4')).toHaveText('40');
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ox')).toHaveCount(1);
    },
    'polymorph-reveals-until-creature': async (page) => {
      await castAt(page, 'Polymorph', ['P2', 'Scenario Bear'], /Polymorph[^]*resolves/);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Trinket')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Trinket')).toHaveCount(0);
    },
    'polymorph-no-creature-in-library': async (page) => {
      await castAt(page, 'Polymorph', ['P2', 'Scenario Bear'], /Polymorph[^]*resolves/);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'turn-to-frog-loses-abilities': async (page) => {
      const pt = (name: string): Locator => permanent(page, 'P2', name).locator('.pt');
      await expect(pt('Scenario Bear')).toHaveText('3/3');
      await castAt(page, 'Turn to Frog', ['P2', 'Scenario Captain'], /Turn to Frog[^]*resolves/);
      await expect(pt('Scenario Captain')).toHaveText('1/1');
      await expect(pt('Scenario Bear')).toHaveText('2/2');
    },
    'turn-to-frog-ends-with-turn': async (page) => {
      const pt = (name: string): Locator => permanent(page, 'P2', name).locator('.pt');
      await castAt(page, 'Turn to Frog', ['P2', 'Scenario Captain'], /Turn to Frog[^]*resolves/);
      // The scenario runs on into P2's turn by itself, so the change has already ended here.
      await passUntil(page, gameOver(page));
      await expect(pt('Scenario Captain')).toHaveText('3/3');
      await expect(pt('Scenario Bear')).toHaveText('3/3');
    },
    'biorhythm-life-becomes-creature-count': async (page) => {
      await castOnly(page, 'Biorhythm');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: /^\D*3\b/ }));
      await expect(life(page, 'P2')).toContainText('2');
      await expect(life(page, 'P3')).toContainText('1');
      await expect(life(page, 'P4')).toContainText('1');
    },
    'biorhythm-no-creatures-loses': async (page) => {
      await castOnly(page, 'Biorhythm');
      await passStackUntil(page, logLine(page, /P4[^]*(?:loses|lost|eliminated)/));
      await expect(life(page, 'P1')).toContainText('1');
      await expect(life(page, 'P1')).not.toContainText('40');
    },
    'vendetta-lose-life-equal-to-toughness': async (page) => {
      await castAt(page, 'Vendetta', ['P2', 'Scenario Colossus'], /Vendetta[^]*resolves/);
      await expect(life(page, 'P1')).toContainText('35');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Colossus')).toHaveCount(1);
    },
    'vendetta-black-creature-not-a-target': async (page) => {
      await startCast(page, 'Vendetta');
      await expect(permanent(page, 'P2', 'Scenario Colossus')).toHaveClass(/targetable/);
      await expect(permanent(page, 'P2', 'Scenario Shade')).not.toHaveClass(/targetable/);
      await permanent(page, 'P2', 'Scenario Colossus').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Colossus'));
      await expect(permanent(page, 'P2', 'Scenario Shade')).toHaveCount(1);
      await expect(life(page, 'P1')).toContainText('35');
    },
    'spell-swindle-treasures-equal-mana-value': async (page) => {
      await startCast(page, 'Scenario Study');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await counterOnStack(page, 'Spell Swindle', 'Scenario Study');
      const treasure = permanent(page, 'P1', 'Treasure');
      await expect(treasure.locator('.stack-count-badge')).toHaveText(/2/);
      await expect(life(page, 'P1')).toContainText('40');
    },
    'nissa-leyline-tamer-first-land-reveals': async (page) => {
      await playLand(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(hand(page, 'Island')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Mountain')).toHaveCount(0);
    },
    'nissa-leyline-tamer-second-land-only-draws': async (page) => {
      await playLand(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await castOnly(page, 'Scenario Hike');
      const plains = hand(page, 'Plains').and(actionable(page));
      await passStackUntil(page, page.getByRole('button', { name: /^Put none of them$/i }));
      await plains.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'the-gold-saucer-win-the-flip': async (page) => {
      await activateNamed(page, 'The Gold Saucer', /Flip a coin/);
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(1);
    },
    'the-gold-saucer-lose-the-flip': async (page) => {
      await activateNamed(page, 'The Gold Saucer', /Flip a coin/);
      await passStackUntil(page, logLine(page, /The Gold Saucer[^]*resolves/));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'The Gold Saucer')).toHaveCount(1);
    },
    'yarok-doubles-your-enters-trigger': async (page) => {
      await castOnly(page, 'Yarok, the Desecrated');
      await passStackUntil(page, permanent(page, 'P1', 'Yarok, the Desecrated'));
      await castOnly(page, 'Scenario Medic');
      await orderTriggers(page, 'Scenario Medic');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'yarok-not-an-opponents-permanent': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await orderTriggers(page, 'Scenario Warden');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '41' }));
    },
    'veyran-counts-casts-and-copies': async (page) => {
      const veyran = permanent(page, 'P1', 'Veyran, Voice of Duality');
      await castOnly(page, 'Veyran, Voice of Duality');
      await passStackUntil(page, veyran);
      await castOnly(page, 'Scenario Spark');
      await orderTriggers(page, 'Veyran, Voice of Duality');
      await startCast(page, 'Scenario Echo');
      const spark = page.locator('.stack li', { hasText: 'Scenario Spark' }).last();
      await expect(spark).toHaveClass(/targetable/);
      await spark.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await orderTriggers(page, 'Veyran, Voice of Duality');
      await orderTriggers(page, 'Veyran, Voice of Duality');
      await passStackUntil(page, veyran.locator('.pt').filter({ hasText: /8\/8/ }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'veyran-ignores-a-creature-spell': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Veyran, Voice of Duality').locator('.pt')).toHaveText(
        /2\/2/,
      );
    },
    'back-to-basics-nonbasic-stays-tapped': async (page) => {
      await castOnly(page, 'Back to Basics');
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Back to Basics')).toHaveCount(1);
      await expect(tapBadge(page, 'P2', 'Scenario Vale')).toHaveCount(1);
      await expect(tapBadge(page, 'P2', 'Forest')).toHaveCount(0);
    },
    'back-to-basics-only-lands': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Vale')).toHaveCount(1);
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'arrest-enchanted-creature-cannot-block': async (page) => {
      await castAt(page, 'Arrest', ['P2', 'Scenario Ogre'], /Arrest[^]*resolves/);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'arrest-other-creatures-still-block': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'blazing-archon-protects-you': async (page) => {
      await castOnly(page, 'Blazing Archon');
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'blazing-archon-your-creatures-attack': async (page) => {
      await attack(page, [['Blazing Archon', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'anger-gives-haste-from-graveyard': async (page) => {
      await castOnly(page, 'Anger');
      await passStackUntil(page, permanent(page, 'P1', 'Anger'));
      await activateOnly(page, 'Scenario Altar');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Anger')).toHaveCount(1);
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'anger-needs-a-mountain': async (page) => {
      await castOnly(page, 'Scenario Bear');
      const bear = permanent(page, 'P1', 'Scenario Bear');
      await passStackUntil(page, bear);
      await expect(bear.locator('.keywords[title*="haste" i]')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Anger')).toHaveCount(1);
    },
    'resculpt-its-controller-gets-the-elemental': async (page) => {
      await castAt(page, 'Resculpt', ['P2', 'Scenario Ogre'], /Resculpt[^]*resolves/);
      await expect(permanent(page, 'P2', 'Elemental')).toContainText('4/4');
      await expect(permanent(page, 'P1', 'Elemental')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'resculpt-your-own-artifact': async (page) => {
      await castAt(page, 'Resculpt', ['P1', 'Scenario Trinket'], /Resculpt[^]*resolves/);
      await expect(permanent(page, 'P1', 'Elemental')).toContainText('4/4');
      await expect(permanent(page, 'P2', 'Elemental')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'descent-of-the-dragons-one-each': async (page) => {
      await castChoosing(page, 'Descent of the Dragons', ['Scenario Bear', 'Scenario Ogre'], false);
      await passStackUntil(page, logLine(page, /Descent of the Dragons[^]*resolves/));
      await expect(permanent(page, 'P1', 'Dragon')).toContainText('4/4');
      await expect(permanent(page, 'P2', 'Dragon')).toContainText('4/4');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'descent-of-the-dragons-indestructible-makes-none': async (page) => {
      await castChoosing(
        page,
        'Descent of the Dragons',
        ['Scenario Bear', 'Scenario Statue'],
        false,
      );
      await passStackUntil(page, logLine(page, /Descent of the Dragons[^]*resolves/));
      await expect(permanent(page, 'P1', 'Dragon')).toContainText('4/4');
      await expect(permanent(page, 'P2', 'Dragon')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Statue')).toHaveCount(1);
    },
    'second-harvest-copies-each-token': async (page) => {
      await cast(page, 'Scenario Rally', /Scenario Rally[^]*resolves/);
      await expect(permanent(page, 'P1', 'Soldier').locator('.stack-count-badge')).toHaveCount(0);
      await cast(page, 'Second Harvest', /Second Harvest[^]*resolves/);
      await expect(permanent(page, 'P1', 'Soldier').locator('.stack-count-badge')).toHaveText('×2');
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(
        permanent(page, 'P1', 'Scenario Bear').locator('.stack-count-badge'),
      ).toHaveCount(0);
    },
    'martial-coup-x-five-destroys-others': async (page) => {
      await castWithX(page, 'Martial Coup', 5);
      await passStackUntil(page, logLine(page, /Martial Coup[^]*resolves/));
      await expect(permanent(page, 'P1', 'Soldier').locator('.stack-count-badge')).toHaveText('×5');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'martial-coup-x-four-destroys-nothing': async (page) => {
      await castWithX(page, 'Martial Coup', 4);
      await passStackUntil(page, logLine(page, /Martial Coup[^]*resolves/));
      await expect(permanent(page, 'P1', 'Soldier').locator('.stack-count-badge')).toHaveText('×4');
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'cling-to-dust-creature-card-gains-life': async (page) => {
      await startCast(page, 'Cling to Dust');
      await inZone(page, 'P2', 'Graveyard', 'Scenario Bear').click();
      await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'cling-to-dust-other-card-draws': async (page) => {
      await startCast(page, 'Cling to Dust');
      await inZone(page, 'P2', 'Graveyard', 'Scenario Study').click();
      await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P1')).toHaveText('40');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Study')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'druidic-satchel-creature-makes-a-saproling': async (page) => {
      await activateOnly(page, 'Druidic Satchel');
      await passStackUntil(page, permanent(page, 'P1', 'Saproling'));
      await expect(permanent(page, 'P1', 'Saproling')).toContainText('1/1');
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'druidic-satchel-land-enters': async (page) => {
      await activateOnly(page, 'Druidic Satchel');
      await passStackUntil(page, permanent(page, 'P1', 'Swamp'));
      await expect(permanent(page, 'P1', 'Saproling')).toHaveCount(0);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'druidic-satchel-other-card-gains-life': async (page) => {
      await activateOnly(page, 'Druidic Satchel');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(permanent(page, 'P1', 'Saproling')).toHaveCount(0);
    },
    'edric-its-controller-may-draw': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const draw = page.getByRole('button', { name: /^Draw/ }).first();
      await passUntil(page, draw);
      await draw.click();
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'edric-may-decline': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const decline = page.getByRole('button', { name: /^Don't/ }).first();
      await passUntil(page, decline);
      await decline.click();
      await settled(page);
      await expect(life(page, 'P2')).toHaveText('38');
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'training-grounds-discounts-creature-ability': async (page) => {
      await castOnly(page, 'Training Grounds');
      await passStackUntil(page, permanent(page, 'P1', 'Training Grounds'));
      await activateOnly(page, 'Scenario Trainee');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(tapBadge(page, 'P1', 'Scenario Trainee')).toHaveCount(1);
    },
    'training-grounds-only-creatures': async (page) => {
      await activateOnly(page, 'Scenario Font');
      for (const land of ['Island', 'Swamp', 'Forest'])
        await expect(tapBadge(page, 'P1', land)).toHaveCount(1);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'maelstrom-nexus-first-spell-cascades': async (page) => {
      await castOnly(page, 'Scenario Giant');
      const free = page.getByRole('button', { name: /Cast Scenario Cub without paying/ }).first();
      await passStackUntil(page, free);
      await free.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
    },
    'maelstrom-nexus-second-spell-does-not': async (page) => {
      await castOnly(page, 'Maelstrom Nexus');
      await passStackUntil(page, permanent(page, 'P1', 'Maelstrom Nexus'));
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await expect(permanent(page, 'P1', 'Scenario Cub')).toHaveCount(0);
    },
    'chief-engineer-artifact-convokes': async (page) => {
      await castOnly(page, 'Chief Engineer');
      await passStackUntil(page, permanent(page, 'P1', 'Chief Engineer'));
      await castOnly(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await expect(tapBadge(page, 'P1', 'Chief Engineer')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'chief-engineer-creature-spell-does-not': async (page) => {
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await expect(tapBadge(page, 'P1', 'Chief Engineer')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
    },
    'gnat-miser-opponent-discards-to-six': async (page) => {
      await castOnly(page, 'Gnat Miser');
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Gnat Miser')).toHaveCount(1);
    },
    'gnat-miser-not-its-controller': async (page) => {
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(0);
    },
    'doran-attacker-deals-its-toughness': async (page) => {
      await castOnly(page, 'Doran, the Siege Tower');
      await passStackUntil(page, permanent(page, 'P1', 'Doran, the Siege Tower'));
      await attack(page, [['Scenario Wall', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'doran-blocker-with-more-power-deals-less': async (page) => {
      await attack(page, [['Doran, the Siege Tower', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Doran, the Siege Tower')).toHaveCount(1);
    },
    'lure-every-able-creature-blocks': async (page) => {
      await castAt(page, 'Lure', ['P1', 'Scenario Wall'], /Lure[^]*resolves/);
      await attack(page, [
        ['Scenario Wall', 'P2'],
        ['Scenario Ogre', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'lure-only-creatures-able-to-block': async (page) => {
      await attack(page, [['Scenario Flyer', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'by-force-x-two-destroys-two': async (page) => {
      await castWithXChoosing(page, 'By Force', 2, ['Scenario Trinket', 'Scenario Charm']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Trinket'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Charm')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Idol')).toHaveCount(1);
    },
    'by-force-x-one-stops-at-one': async (page) => {
      await castWithXChoosing(page, 'By Force', 1, ['Scenario Idol']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Idol'));
      await expect(permanent(page, 'P2', 'Scenario Trinket')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Charm')).toHaveCount(1);
    },
    'magus-of-the-candelabra-untaps-x-lands': async (page) => {
      const magus = permanent(page, 'P1', 'Magus of the Candelabra').first();
      await passUntil(page, magus.and(actionable(page)));
      await magus.click();
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await chooseUpTo(page, ['Forest', 'Swamp'], false);
      await passStackUntil(page, logLine(page, /Magus of the Candelabra[^]*resolves/));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Mountain')).toHaveCount(1);
    },
    'mass-manipulation-takes-x': async (page) => {
      await castWithXChoosing(page, 'Mass Manipulation', 1, ['Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'pest-infestation-twice-x': async (page) => {
      await castWithXChoosing(page, 'Pest Infestation', 2, ['Scenario Trinket'], true);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Trinket'));
      await expect(permanent(page, 'P2', 'Scenario Charm')).toHaveCount(1);
      await expect(
        permanent(page, 'P1', 'Pest').first().locator('.stack-count-badge'),
      ).toContainText('4');
    },
    'wildborn-preserver-pays-x': async (page) => {
      await castOnly(page, 'Scenario Elf');
      const pay = page.getByRole('button', { name: /^Pay X=3/ });
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Wildborn Preserver').filter({ hasText: /5\s*\/\s*5/ }),
      );
    },
    'wildborn-preserver-declines': async (page) => {
      await castOnly(page, 'Scenario Elf');
      const decline = page.getByRole('button', { name: "Don't pay", exact: true });
      await passStackUntil(page, decline);
      await decline.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Elf'));
      await expect(
        permanent(page, 'P1', 'Wildborn Preserver').filter({ hasText: /2\s*\/\s*2/ }),
      ).toHaveCount(1);
    },
    'masked-vandal-exiles': async (page) => {
      await castOnly(page, 'Masked Vandal');
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Trinket'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'masked-vandal-no-creature-card': async (page) => {
      await castOnly(page, 'Masked Vandal');
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Trinket')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'sutina-returns-a-land': async (page) => {
      await attack(page, [['Sutina, Speaker of the Tajuru', 'P2']]);
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passUntil(page, yes);
      await yes.click();
      const elf = permanent(page, 'P1', 'Scenario Elf').first();
      await passUntil(page, elf.and(page.locator('.targetable')));
      await elf.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, elf.filter({ hasText: /2\s*\/\s*2/ }));
      await expect(hand(page, 'Forest')).toHaveCount(1);
    },
    'sutina-declines': async (page) => {
      await attack(page, [['Sutina, Speaker of the Tajuru', 'P2']]);
      const no = page.getByRole('button', { name: 'No', exact: true });
      await passUntil(page, no);
      await no.click();
      await settled(page);
      await expect(permanent(page, 'P1', 'Forest')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'cenote-scout-reveals-land': async (page) => {
      await castOnly(page, 'Cenote Scout');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(
        permanent(page, 'P1', 'Cenote Scout').filter({ hasText: /1\s*\/\s*1/ }),
      ).toHaveCount(1);
    },
    'cenote-scout-reveals-nonland': async (page) => {
      await castOnly(page, 'Cenote Scout');
      const bin = page.getByRole('button', { name: 'Put into graveyard', exact: true });
      await passStackUntil(page, bin);
      await bin.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(
        permanent(page, 'P1', 'Cenote Scout').filter({ hasText: /2\s*\/\s*2/ }),
      ).toHaveCount(1);
    },
    'phyrexian-awakening-incubates': async (page) => {
      await castOnly(page, 'Phyrexian Awakening');
      const incubator = permanent(page, 'P1', 'Incubator').first();
      await passStackUntil(page, incubator.and(actionable(page)));
      await activateOnly(page, 'Incubator');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Phyrexian Token').filter({ hasText: /4\s*\/\s*4/ }),
      );
    },
    'rat-out-shrinks-and-makes-a-rat': async (page) => {
      await castChoosing(page, 'Rat Out', ['Scenario Elf'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Elf'));
      await expect(permanent(page, 'P1', 'Rat')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'rat-out-no-target': async (page) => {
      await castChoosing(page, 'Rat Out', [], true);
      await passStackUntil(page, permanent(page, 'P1', 'Rat'));
      await expect(permanent(page, 'P2', 'Scenario Elf')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'fynn-deathtouch-poisons': async (page) => {
      await attack(page, [
        ['Scenario Adder', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passUntil(page, logLine(page, /Fynn, the Fangbearer[^]*resolves/));
    },
    'viseling-counts-past-four': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'viseling-never-below-zero': async (page) => {
      await passUntil(page, logLine(page, /Viseling[^]*resolves/));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'horn-of-greed-land-draws': async (page) => {
      await playLand(page, 'Forest');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Forest')).toHaveCount(1);
    },
    'stab-wound-upkeep-loss': async (page) => {
      await castAt(page, 'Stab Wound', ['P2', 'Scenario Ogre'], /Stab Wound[^]*resolves/);
      await passStackUntil(
        page,
        permanent(page, 'P2', 'Scenario Ogre').filter({ hasText: /1\s*\/\s*1/ }),
      );
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'lasting-tarfire-after-a-counter': async (page) => {
      await castAt(page, 'Scenario Growth', ['P1', 'Scenario Bear'], /Scenario Growth[^]*resolves/);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').filter({ hasText: /3\s*\/\s*3/ }),
      );
      await attack(page, []);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P4').filter({ hasText: '38' })).toHaveCount(1);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'lasting-tarfire-no-counter': async (page) => {
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'king-macar-untaps': async (page) => {
      await castAt(
        page,
        'Scenario Twiddle',
        ['P1', 'King Macar, the Gold-Cursed'],
        /Scenario Twiddle[^]*resolves/,
      );
      await kingMacarTargetsOgre(page);
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Gold')).toHaveCount(1);
    },
    'king-macar-declines': async (page) => {
      await castAt(
        page,
        'Scenario Twiddle',
        ['P1', 'King Macar, the Gold-Cursed'],
        /Scenario Twiddle[^]*resolves/,
      );
      await kingMacarTargetsOgre(page);
      const no = page.getByRole('button', { name: 'No', exact: true });
      await passStackUntil(page, no);
      await no.click();
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Gold')).toHaveCount(0);
    },
    'dark-deal-each-counts-own-hand': async (page) => {
      await castOnly(page, 'Dark Deal');
      const discard = page.getByRole('button', { name: 'Discard', exact: true }).first();
      await passStackUntil(page, discard);
      await discard.click();
      await passStackUntil(page, hand(page, 'Mountain'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'mutavault-becomes-every-creature-type': async (page) => {
      await activateNamed(page, 'Mutavault', /becomes a 2\/2/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Mutavault', '3/3'));
      await attack(page, [['Mutavault', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'mutavault-played-this-turn-cannot-attack': async (page) => {
      await playLand(page, 'Mutavault');
      await activateNamed(page, 'Mutavault', /becomes a 2\/2/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Mutavault', '2/2'));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'mutavault-taps-for-mana': async (page) => {
      await playLand(page, 'Mutavault');
      await castOnly(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await expect(tapBadge(page, 'P1', 'Mutavault')).toHaveCount(1);
    },
    'svogthos-grows-with-the-graveyard': async (page) => {
      await activateNamed(page, 'Svogthos, the Restless Tomb', /becomes a/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Svogthos, the Restless Tomb', '1/1'));
      await castOnly(page, 'Scenario Rite');
      await passStackUntil(page, powerToughness(page, 'P1', 'Svogthos, the Restless Tomb', '3/3'));
    },
    'svogthos-counts-only-your-graveyard': async (page) => {
      await activateNamed(page, 'Svogthos, the Restless Tomb', /becomes a/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Svogthos, the Restless Tomb', '1/1'));
      await castOnly(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await expect(tapBadge(page, 'P1', 'Svogthos, the Restless Tomb')).toHaveCount(1);
    },
    'kenriths-transformation-elk': async (page) => {
      const dragon = permanent(page, 'P2', 'Scenario Dragon');
      await expect(dragon.locator('.keywords[title*="flying" i]')).toHaveCount(1);
      await castTargeting(page, "Kenrith's Transformation", ['P2', 'Scenario Dragon']);
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Dragon', '3/3'));
      await expect(dragon.locator('.keywords[title*="flying" i]')).toHaveCount(0);
      await passStackUntil(page, hand(page, 'Scenario Disenchant'));
    },
    'kenriths-transformation-ends-with-the-aura': async (page) => {
      const dragon = permanent(page, 'P2', 'Scenario Dragon');
      await expect(dragon.locator('.pt')).toHaveText(/3\/3/);
      await castTargeting(page, 'Scenario Disenchant', ['P1', "Kenrith's Transformation"]);
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Dragon', '5/5'));
      await expect(dragon.locator('.keywords[title*="flying" i]')).toHaveCount(1);
    },
    'mirror-entity-changes-your-creatures': async (page) => {
      await castOnly(page, 'Mirror Entity');
      await passStackUntil(page, permanent(page, 'P1', 'Mirror Entity'));
      await activateWithX(page, 'Mirror Entity', 3);
      await passStackUntil(page, powerToughness(page, 'P1', 'Mirror Entity', '4/4'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '4/4')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Elder', '3/3')).toHaveCount(1);
    },
    'mirror-entity-misses-later-creatures': async (page) => {
      await activateWithX(page, 'Mirror Entity', 4);
      await passStackUntil(page, powerToughness(page, 'P1', 'Mirror Entity', '4/4'));
      await castOnly(page, 'Scenario Bird');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bird', '1/1'));
      await expect(powerToughness(page, 'P2', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'mass-diminish-lasts-through-their-turn': async (page) => {
      await castAtSeat(page, 'Mass Diminish', 'P2');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Ogre', '1/1'));
      await passUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'mass-diminish-only-that-player-until-your-turn': async (page) => {
      const thumb = graveyardThumb(page, 'Mass Diminish');
      await passUntil(page, thumb.and(actionable(page)));
      await thumb.click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Ogre', '1/1'));
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '5/5')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Mass Diminish')).toHaveCount(1);
    },
    'genesis-wave-x-three': async (page) => {
      await castWithX(page, 'Genesis Wave', 3);
      const bear = cardChoice(page, 'Scenario Bear', 'Put onto the battlefield');
      await passStackUntil(page, bear);
      await expect(cardChoice(page, 'Scenario Titan', 'Put onto the battlefield')).toHaveCount(0);
      await bear.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Titan')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
    },
    'goblin-ringleader-takes-every-goblin': async (page) => {
      await castOnly(page, 'Goblin Ringleader');
      const keep = page.getByRole('button', { name: 'Keep current order', exact: true });
      await passStackUntil(page, keep);
      await keep.click();
      await passStackUntil(page, hand(page, 'Scenario Goblin').first());
      await expect(hand(page, 'Scenario Goblin')).toHaveCount(2);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'esikas-chariot-copies-a-token': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await activateNamed(page, "Esika's Chariot", /Crew 4/);
      await chooseOnBoard(page, 'Scenario Titan');
      const stop = page.getByRole('button', { name: /Stop tapping/ });
      if (await visibleSoon(stop)) await stop.click();
      await passStackUntil(page, powerToughness(page, 'P1', "Esika's Chariot", '4/4'));
      await attack(page, [["Esika's Chariot", 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(permanent(page, 'P1', 'Soldier').locator('.stack-count-badge')).toHaveText(/2/);
    },
    'croaking-counterpart-makes-a-frog': async (page) => {
      await castTargeting(page, 'Croaking Counterpart', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '1/1'));
      await expect(powerToughness(page, 'P2', 'Scenario Ogre', '3/3')).toHaveCount(1);
    },
    'electroduplicate-hasty-copy-attacks': async (page) => {
      await castTargeting(page, 'Electroduplicate', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre').nth(1));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'preston-copies-a-reanimated-creature': async (page) => {
      await startCast(page, 'Scenario Raise');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Ogre').click();
      await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '0/1'));
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '3/3')).toHaveCount(1);
    },
    'preston-ignores-a-cast-creature': async (page) => {
      await castOnly(page, 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'sibsig-ceremony-destroys-a-cast-creature': async (page) => {
      await castOnly(page, 'Scenario Ogre');
      await passStackUntil(page, powerToughness(page, 'P1', 'Zombie Druid', '2/2'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Zombie Druid')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'sibsig-ceremony-ignores-a-reanimated-creature': async (page) => {
      await startCast(page, 'Scenario Raise');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Ogre').click();
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await settled(page);
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '3/3')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Zombie Druid')).toHaveCount(0);
    },
    'vaultborn-tyrant-dies-once': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Vaultborn Tyrant']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Vaultborn Tyrant')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Vaultborn Tyrant')).toHaveCount(1);
    },
    'horn-of-the-mark-two-at-one-player': async (page) => {
      await attack(page, [
        ['Scenario Ogre', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      const goblin = cardChoice(page, 'Scenario Goblin', 'Put into your hand');
      await passUntil(page, goblin);
      await goblin.click();
      await passUntil(page, hand(page, 'Scenario Goblin'));
    },
    'horn-of-the-mark-split-attack': async (page) => {
      await attack(page, [
        ['Scenario Ogre', 'P2'],
        ['Scenario Bear', 'P3'],
      ]);
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
      await expect(hand(page, 'Scenario Goblin')).toHaveCount(0);
    },
    'gleeful-demolition-own-artifact': async (page) => {
      await castTargeting(page, 'Gleeful Demolition', ['P1', 'Scenario Trinket']);
      await passStackUntil(page, permanent(page, 'P1', 'Phyrexian Goblin'));
      await expect(
        permanent(page, 'P1', 'Phyrexian Goblin').locator('.stack-count-badge'),
      ).toHaveText(/3/);
      await expect(permanent(page, 'P1', 'Scenario Trinket')).toHaveCount(0);
    },
    'gleeful-demolition-their-artifact': async (page) => {
      await castTargeting(page, 'Gleeful Demolition', ['P2', 'Scenario Trinket']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Trinket'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Phyrexian Goblin')).toHaveCount(0);
    },
    'ankh-of-mishra-damages-the-lands-controller': async (page) => {
      await playLand(page, 'Forest');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'match-the-odds-counts-opposing-creatures': async (page) => {
      await castOnly(page, 'Match the Odds');
      await passStackUntil(page, powerToughness(page, 'P1', 'Ally', '4/4'));
    },
    'earthbending-lesson-land-becomes-a-creature': async (page) => {
      await castTargeting(page, 'Earthbending Lesson', ['P1', 'Wastes']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Wastes', '4/4'));
      await expect(permanent(page, 'P1', 'Wastes').locator('.keywords')).toContainText(/haste/i);
    },
    'earthbending-lesson-dies-and-returns': async (page) => {
      await castTargeting(page, 'Earthbending Lesson', ['P1', 'Wastes']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Wastes', '4/4'));
      await castTargeting(page, 'Scenario Bolt', ['P1', 'Wastes']);
      await passStackUntil(page, tapBadge(page, 'P1', 'Wastes'));
      await expect(powerToughness(page, 'P1', 'Wastes', '4/4')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Wastes')).toHaveCount(0);
    },
    'airbending-lesson-cast-for-two': async (page) => {
      await castTargeting(page, 'Airbending Lesson', ['P1', 'Scenario Titan']);
      const exiled = inZone(page, 'P1', 'Exile', 'Scenario Titan');
      await passStackUntil(page, exiled);
      await expect(permanent(page, 'P1', 'Scenario Titan')).toHaveCount(0);
      await expect(hand(page, 'Island')).toHaveCount(1);
      await exiled.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
    },
    'fire-sages-firebending-pays-in-combat': async (page) => {
      await attack(page, [['Fire Sages', 'P2']]);
      await activateOnly(page, 'Fire Sages');
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(powerToughness(page, 'P1', 'Fire Sages', '3/3')).toHaveCount(1);
    },
    'deranged-hermit-echo-paid': async (page) => {
      await castOnly(page, 'Deranged Hermit');
      await passStackUntil(page, powerToughness(page, 'P1', 'Squirrel', '2/2').first());
      const pay = page.getByRole('button', { name: /^Pay/ });
      await passUntil(page, pay);
      await pay.click();
      await settled(page);
      await expect(permanent(page, 'P1', 'Deranged Hermit')).toHaveCount(1);
    },
    'deranged-hermit-echo-unpaid': async (page) => {
      await castOnly(page, 'Deranged Hermit');
      await passStackUntil(page, powerToughness(page, 'P1', 'Squirrel', '2/2').first());
      const decline = page.getByRole('button', { name: /^(Decline|Don't|Do not)/ });
      await passUntil(page, decline);
      await decline.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Deranged Hermit'));
      await expect(powerToughness(page, 'P1', 'Squirrel', '1/1').first()).toBeVisible();
    },
    'phyrexian-soulgorger-second-upkeep': async (page) => {
      const pay = page.getByRole('button', { name: /^Pay/ });
      await passUntil(page, pay);
      await pay.click();
      await cardChoice(page, 'Scenario Bear', 'Sacrifice').click();
      const elf = cardChoice(page, 'Scenario Elf', 'Sacrifice');
      if (await visibleSoon(elf)) await elf.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Elf'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Phyrexian Soulgorger')).toHaveCount(1);
    },
    'stern-lesson-draw-discard-powerstone': async (page) => {
      await castOnly(page, 'Stern Lesson');
      const forest = cardChoice(page, 'Forest', 'Discard');
      await passStackUntil(page, forest);
      await forest.click();
      await passStackUntil(page, tapBadge(page, 'P1', 'Powerstone'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Forest')).toHaveCount(1);
    },
    'walk-with-the-ancestors-discover-four': async (page) => {
      await castChoosing(page, 'Walk with the Ancestors', ['Scenario Elf'], false);
      const free = page.getByRole('button', { name: /^Cast Scenario Ogre|^Cast for free/ }).first();
      await passStackUntil(page, free);
      await free.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(hand(page, 'Scenario Elf')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Titan')).toHaveCount(0);
    },
    'scheming-aspirant-proliferate-twice': async (page) => {
      await castWithX(page, 'Expansion Algorithm', 2);
      for (let time = 0; time < 2; time++) {
        await proliferateOne(page, 'Scenario Bear');
        await expect(
          powerToughness(page, 'P1', 'Scenario Bear', time === 0 ? '4/4' : '5/5'),
        ).toHaveCount(1);
      }
      const order = page.getByRole('button', { name: /^Scheming Aspirant/ }).first();
      if (await visibleSoon(order)) await order.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await expect(life(page, 'P2').filter({ hasText: '36' })).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '5/5')).toHaveCount(1);
    },
    'patrolling-peacemaker-opponent-crime': async (page) => {
      await proliferateOne(page, 'Patrolling Peacemaker');
      await passUntil(page, powerToughness(page, 'P1', 'Patrolling Peacemaker', '3/3'));
      await passUntil(page, life(page, 'P1').filter({ hasText: '35' }));
    },
    'vedalken-plotter-swaps-two-lands': async (page) => {
      await castOnly(page, 'Vedalken Plotter');
      const wastes = permanent(page, 'P1', 'Wastes');
      await passStackUntil(page, wastes.and(page.locator('.targetable')));
      await wastes.click();
      const mountain = permanent(page, 'P2', 'Mountain');
      if (await visibleSoon(mountain.and(page.locator('.targetable')))) await mountain.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Mountain'));
      await expect(permanent(page, 'P2', 'Wastes')).toHaveCount(1);
    },
    'foray-of-orcs-army-power-damage': async (page) => {
      await castOnly(page, 'Foray of Orcs');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(powerToughness(page, 'P1', 'Orc Army', '2/2')).toHaveCount(1);
    },
    'cut-down-total-five': async (page) => {
      await castTargeting(page, 'Cut Down', ['P2', 'Scenario Boar']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Boar'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'dragonborn-champion-five-damage': async (page) => {
      await attack(page, [['Dragonborn Champion', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'nest-of-scarabs-that-many-insects': async (page) => {
      await castTargeting(page, 'Scenario Wither', ['P2', 'Scenario Colossus']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Insect', '1/1').first());
      await expect(powerToughness(page, 'P2', 'Scenario Colossus', '1/3')).toHaveCount(1);
    },
    'viridian-revel-opponent-artifact': async (page) => {
      await castTargeting(page, 'Scenario Smash', ['P2', 'Scenario Trinket']);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, hand(page, 'Island'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Trinket')).toHaveCount(1);
    },
    'zhur-taa-druid-mana-pings': async (page) => {
      await castOnly(page, 'Scenario Elf');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Elf'));
      for (const seat of ['P2', 'P3', 'P4'])
        await expect(life(page, seat).filter({ hasText: '39' })).toHaveCount(1);
    },
    'runic-armasaur-opponent-ability': async (page) => {
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ });
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, hand(page, 'Island'));
      await passUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'hydra-omnivore-other-opponents': async (page) => {
      await attack(page, [['Hydra Omnivore', 'P2']]);
      for (const seat of ['P2', 'P3', 'P4'])
        await passUntil(page, life(page, seat).filter({ hasText: '32' }));
    },
    'wrathful-red-dragon-passes-damage-on': async (page) => {
      await castTargeting(page, 'Scenario Shock', ['P1', 'Wrathful Red Dragon']);
      const seat = page.locator('.opponent[data-seat="P2"] > header');
      await passStackUntil(page, page.getByText(/Target 1 of 1/).first());
      await seat.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(permanent(page, 'P1', 'Wrathful Red Dragon')).toHaveCount(1);
    },
    'tifa-lockhart-landfall-doubles-power': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Tifa Lockhart']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Tifa Lockhart', '2/3'));
      await playLand(page, 'Forest');
      await passStackUntil(page, powerToughness(page, 'P1', 'Tifa Lockhart', '4/3'));
    },
    'eerie-interlude-returns-together': async (page) => {
      await castChoosing(page, 'Eerie Interlude', ['Scenario Sage', 'Scenario Bear'], false);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Eerie Interlude'));
      // The life comes from Scenario Sage entering again; the tapped Bear is back untapped.
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(permanent(page, 'P1', 'Scenario Sage')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'open-the-vaults-every-graveyard': async (page) => {
      await castOnly(page, 'Open the Vaults');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(permanent(page, 'P2', 'Scenario Idol')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'carmen-cruel-skymarcher-attack-returns-card': async (page) => {
      await attack(page, [['Carmen, Cruel Skymarcher', 'P2']]);
      const target = page.getByRole('button', { name: /Target Scenario Trinket/ });
      await passUntil(page, target);
      await chooseUpTo(page, ['Scenario Trinket'], false);
      await passUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'arabella-abandoned-doll-counts-small-creatures': async (page) => {
      await attack(page, [['Arabella, Abandoned Doll', 'P2']]);
      await passUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(life(page, 'P3').filter({ hasText: '38' })).toHaveCount(1);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'repercussion-controller-takes-it-too': async (page) => {
      await castTargeting(page, 'Scenario Shock', ['P2', 'Scenario Colossus']);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(permanent(page, 'P2', 'Scenario Colossus')).toHaveCount(1);
    },
    'dissipation-field-returns-the-source': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Pinger')).toHaveCount(0);
    },
    'into-the-north-snow-land': async (page) => {
      await castOnly(page, 'Into the North');
      const pick = cardChoice(page, 'Scenario Glacier', 'Put onto the battlefield tapped');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Glacier'));
      await expect(tapBadge(page, 'P1', 'Scenario Glacier')).toHaveCount(1);
    },
    'gaze-of-granite-x-two': async (page) => {
      await castWithX(page, 'Gaze of Granite', 2);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Trinket')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Island')).toHaveCount(1);
    },
    'rivers-rebuke-one-players-board': async (page) => {
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await castAtSeat(page, "River's Rebuke", 'P2');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "River's Rebuke"));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Trinket')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Island')).toHaveCount(1);
      await expect(permanent(page, 'P3', 'Scenario Ogre')).toHaveCount(1);
    },
    'nasty-end-legendary-sacrifice': async (page) => {
      await castOnly(page, 'Nasty End');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Baron')).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(1);
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'nasty-end-other-sacrifice': async (page) => {
      await castOnly(page, 'Nasty End');
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Island')).toHaveCount(1);
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'increasing-savagery-from-hand': async (page) => {
      await castTargeting(page, 'Increasing Savagery', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '7/7'));
    },
    'increasing-savagery-from-graveyard': async (page) => {
      await inZone(page, 'P1', 'Graveyard', 'Increasing Savagery').click();
      await permanent(page, 'P1', 'Scenario Bear').click();
      await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '12/12'));
      await expect(inZone(page, 'P1', 'Exile', 'Increasing Savagery')).toHaveCount(1);
    },
    'tales-end-counters-a-trigger': async (page) => {
      await castOnly(page, 'Scenario Sage');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Sage'));
      await counterOnStack(page, "Tale's End", 'Scenario Sage');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "Tale's End"));
      await settled(page);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'tales-end-counters-a-legendary-spell': async (page) => {
      await castOnly(page, 'Scenario Baron');
      await counterOnStack(page, "Tale's End", 'Scenario Baron');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Baron'));
      await expect(permanent(page, 'P1', 'Scenario Baron')).toHaveCount(0);
    },
    'unsubstantiate-returns-a-spell': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await counterOnStack(page, 'Unsubstantiate', 'Scenario Bear');
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'unsubstantiate-returns-a-creature': async (page) => {
      await castTargeting(page, 'Unsubstantiate', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Unsubstantiate'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'journey-to-nowhere-exile-and-return': async (page) => {
      await castOnly(page, 'Journey to Nowhere');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await castTargeting(page, 'Scenario Undo', ['P1', 'Journey to Nowhere']);
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Journey to Nowhere')).toHaveCount(1);
    },
    'smallpox-each-player-loses-one-of-each': async (page) => {
      await castOnly(page, 'Smallpox');
      const swamp = cardChoice(page, 'Swamp', 'Sacrifice').first();
      await passStackUntil(page, swamp);
      await swamp.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Forest'));
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '39' })).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'exhume-each-player-returns-one': async (page) => {
      await castOnly(page, 'Exhume');
      const titan = cardChoice(page, 'Scenario Titan', 'Put onto the battlefield');
      await passStackUntil(page, titan);
      await titan.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'gift-of-the-viper-three-counters': async (page) => {
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await castTargeting(page, 'Gift of the Viper', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      const keywords = permanent(page, 'P1', 'Scenario Bear').locator('.keywords');
      await expect(keywords).toContainText(/reach/i);
      await expect(keywords).toContainText(/deathtouch/i);
    },
    'perennation-returns-with-two-counters': async (page) => {
      await startCast(page, 'Perennation');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Bear').click();
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      const keywords = permanent(page, 'P1', 'Scenario Bear').locator('.keywords');
      await expect(keywords).toContainText(/hexproof/i);
      await expect(keywords).toContainText(/indestructible/i);
    },
    'amulet-of-vigor-untaps-a-tapped-land': async (page) => {
      await playLand(page, 'Scenario Grove');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Grove'));
      await settled(page);
      await expect(tapBadge(page, 'P1', 'Scenario Grove')).toHaveCount(0);
    },
    'amulet-of-vigor-ignores-an-untapped-land': async (page) => {
      await playLand(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
      await settled(page);
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
      await expect(page.locator('.stack li')).toHaveCount(0);
    },
    'no-mercy-destroys-a-creature-that-damages-you': async (page) => {
      await activateAtPlayer(page, 'Scenario Pinger', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Pinger'));
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
    },
    'no-mercy-ignores-damage-to-others': async (page) => {
      await activateAtPlayer(page, 'Scenario Pinger', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Pinger')).toHaveCount(1);
    },
    'skola-grovedancer-mills-a-land': async (page) => {
      await activateOnly(page, 'Skola Grovedancer');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'skola-grovedancer-mills-a-creature': async (page) => {
      await activateOnly(page, 'Skola Grovedancer');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await settled(page);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'chart-a-course-without-attacking': async (page) => {
      await castOnly(page, 'Chart a Course');
      const island = cardChoice(page, 'Island', 'Discard');
      await passStackUntil(page, island);
      await island.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
      await expect(hand(page, 'Forest')).toHaveCount(1);
    },
    'immortal-servitude-x-three': async (page) => {
      await castWithX(page, 'Immortal Servitude', 3);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Pinger')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
    },
    'sledge-class-seedship-attacks-at-seven': async (page) => {
      await attack(page, [['Sledge-Class Seedship', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ });
      await passUntil(page, yes);
      await yes.click();
      await hand(page, 'Scenario Bear').click();
      await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'vesuva-enters-tapped-as-a-copy': async (page) => {
      await playLand(page, 'Vesuva');
      await enterAsCopy(page, 'Scenario Grove');
      await expect(permanent(page, 'P1', 'Scenario Grove')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Grove')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Vesuva')).toHaveCount(0);
    },
    'vesuva-copies-enters-with-counters': async (page) => {
      await playLand(page, 'Vesuva');
      await enterAsCopy(page, 'Scenario Quarry');
      await expect(permanent(page, 'P1', 'Scenario Quarry').locator('.counters')).toContainText(
        'charge×2',
      );
    },
    'vesuva-declined-enters-untapped': async (page) => {
      await playLand(page, 'Vesuva');
      await enterAsCopy(page, null);
      await expect(permanent(page, 'P1', 'Vesuva')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Vesuva')).toHaveCount(0);
    },
    'body-double-copies-a-graveyard-creature': async (page) => {
      await castOnly(page, 'Body Double');
      await enterAsCopy(page, 'Scenario Herald');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(powerToughness(page, 'P1', 'Scenario Herald', '3/3')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Herald')).toHaveCount(1);
    },
    'body-double-ignores-other-cards': async (page) => {
      await castOnly(page, 'Body Double');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Body Double'));
      await expect(permanent(page, 'P1', 'Body Double')).toHaveCount(0);
    },
    'thespians-stage-becomes-a-copy': async (page) => {
      await activateAtPermanent(page, "Thespian's Stage", /becomes a copy/, [
        'P2',
        'Scenario Quarry',
      ]);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Quarry'));
      await expect(tapBadge(page, 'P1', 'Scenario Quarry')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Quarry').locator('.counters')).toHaveCount(0);
    },
    'thespians-stage-keeps-this-ability': async (page) => {
      await activateAtPermanent(page, "Thespian's Stage", /becomes a copy/, [
        'P2',
        'Scenario Quarry',
      ]);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Quarry'));
      await castAt(page, 'Scenario Rest', ['P1', 'Scenario Quarry'], /Scenario Rest[^]*resolves/);
      await activateAtPermanent(page, 'Scenario Quarry', /becomes a copy/, [
        'P2',
        'Scenario Grove',
      ]);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Grove'));
      await expect(permanent(page, 'P1', 'Scenario Quarry')).toHaveCount(0);
    },
    'mockingbird-copies-within-the-mana-spent': async (page) => {
      await castWithX(page, 'Mockingbird', 2);
      await enterAsCopy(page, 'Scenario Ogre');
      const copy = permanent(page, 'P1', 'Scenario Ogre');
      await expect(copy.locator('.pt')).toHaveText('5/5');
      await expect(copy.locator('.keywords[title*="flying" i]')).toHaveCount(1);
    },
    'mockingbird-cannot-copy-above-the-mana-spent': async (page) => {
      await castWithX(page, 'Mockingbird', 1);
      await passStackUntil(page, powerToughness(page, 'P1', 'Mockingbird', '1/1'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'cursed-mirror-attacks-as-a-copy': async (page) => {
      await castOnly(page, 'Cursed Mirror');
      await enterAsCopy(page, 'Scenario Ogre');
      await attack(page, [['Scenario Ogre', 'P3']]);
      await passUntil(page, life(page, 'P3').filter({ hasText: '35' }));
    },
    'cursed-mirror-is-itself-again-next-turn': async (page) => {
      await castOnly(page, 'Cursed Mirror');
      await enterAsCopy(page, 'Scenario Ogre');
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
      await attack(page, []);
      await passUntil(page, permanent(page, 'P1', 'Cursed Mirror'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
      await expect(powerToughness(page, 'P2', 'Scenario Ogre', '5/5')).toHaveCount(1);
    },
    'cursed-mirror-taps-for-red': async (page) => {
      await castOnly(page, 'Scenario Banner');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Banner'));
      await expect(tapBadge(page, 'P1', 'Cursed Mirror')).toHaveCount(1);
    },
    'evil-twin-destroys-the-original': async (page) => {
      await castOnly(page, 'Evil Twin');
      await enterAsCopy(page, 'Scenario Ogre');
      await activateAtPermanent(page, 'Scenario Ogre', /Destroy target creature/, [
        'P2',
        'Scenario Ogre',
      ]);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      const bear = permanent(page, 'P2', 'Scenario Bear');
      await expect(bear).toHaveCount(1);
      // P2's graveyard is open below it: the board makes room instead of cutting the tile off.
      await bear.scrollIntoViewIfNeeded();
      await expect(bear).toBeInViewport({ ratio: 0.95 });
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '5/5')).toHaveCount(1);
    },
    'evil-twin-declined-dies': async (page) => {
      await castOnly(page, 'Evil Twin');
      await enterAsCopy(page, null);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Evil Twin'));
    },
    'naga-fleshcrafter-enters-as-a-copy': async (page) => {
      await castOnly(page, 'Naga Fleshcrafter');
      await enterAsCopy(page, 'Scenario Ogre');
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '5/5')).toHaveCount(1);
    },
    'naga-fleshcrafter-renew-copies-each': async (page) => {
      await renewNaga(page);
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '5/5')).toHaveCount(1);
      await expect(powerToughness(page, 'P3', 'Scenario Bear', '2/2')).toHaveCount(1);
      const declare = page.getByRole('button', { name: /Declare attackers/ });
      await passUntil(page, declare);
      await declare.click();
      const rows = page.locator('.combat-assignment-row').filter({ hasText: 'Scenario Ogre' });
      await expect(rows).toHaveCount(2);
      for (const at of [0, 1]) await rows.nth(at).getByRole('button', { name: 'P2' }).click();
      await page.getByRole('button', { name: 'Confirm attacks' }).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '29' }));
    },
    'naga-fleshcrafter-renew-ends': async (page) => {
      await renewNaga(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await attack(page, []);
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '6/6')).toHaveCount(1);
    },
    'champions-helm-legend-has-hexproof': async (page) => {
      await equipTo(page, "Champion's Helm", 'Scenario Chief');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Chief', '5/5'));
      await expect(keyword(page, 'P1', 'Scenario Chief', 'hexproof')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'hexproof')).toHaveCount(0);
    },
    'champions-helm-no-hexproof-on-a-nonlegend': async (page) => {
      await equipTo(page, "Champion's Helm", 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'hexproof')).toHaveCount(0);
    },
    'dragons-rage-channeler-surveil-reaches-delirium': async (page) => {
      await castOnly(page, 'Scenario Pact');
      const toGraveyard = cardChoice(page, 'Island', 'Put into graveyard');
      await passStackUntil(page, toGraveyard);
      await toGraveyard.click();
      await passStackUntil(page, powerToughness(page, 'P1', "Dragon's Rage Channeler", '3/3'));
      await expect(keyword(page, 'P1', "Dragon's Rage Channeler", 'flying')).toHaveCount(1);
      await attack(page, [["Dragon's Rage Channeler", 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'dragons-rage-channeler-three-types-is-not-enough': async (page) => {
      await castOnly(page, 'Scenario Pact');
      const keep = cardChoice(page, 'Island', 'Keep on top');
      await passStackUntil(page, keep);
      await keep.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(powerToughness(page, 'P1', "Dragon's Rage Channeler", '1/1')).toHaveCount(1);
      await expect(keyword(page, 'P1', "Dragon's Rage Channeler", 'flying')).toHaveCount(0);
    },
    'cultist-of-the-absolute-commander-is-bigger': async (page) => {
      await castOnly(page, 'Cultist of the Absolute');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Chief', '6/6'));
      await expect(keyword(page, 'P1', 'Scenario Chief', 'flying')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Chief', 'deathtouch')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'cultist-of-the-absolute-ward-costs-life': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      // Destroyed, it goes to the command zone, since it is P1's commander.
      await passUntil(page, logLine(page, /Scenario Chief is destroyed by Scenario Bolt/));
      await expect(powerToughness(page, 'P1', 'Scenario Chief', '6/6')).toHaveCount(0);
    },
    'cultist-of-the-absolute-upkeep-sacrifice': async (page) => {
      const bear = panelPick(page, 'Scenario Bear');
      await passUntil(page, bear);
      await bear.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Chief')).toHaveCount(1);
    },
    'elspeth-suns-champion-three-soldiers': async (page) => {
      await activateNamed(page, "Elspeth, Sun's Champion", /Soldier/);
      const soldiers = permanent(page, 'P1', 'Soldier');
      await passStackUntil(page, soldiers.first());
      await expect(soldiers.locator('.stack-count-badge')).toContainText('3');
      await expect(permanent(page, 'P1', "Elspeth, Sun's Champion")).toContainText('loyalty×5');
    },
    'elspeth-suns-champion-destroys-the-big-ones': async (page) => {
      await activateNamed(page, "Elspeth, Sun's Champion", /Destroy/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Giant'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Giant')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'elspeth-suns-champion-emblem-outlives-her': async (page) => {
      await activateNamed(page, "Elspeth, Sun's Champion", /emblem/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Giant', '6/6'));
      await expect(permanent(page, 'P1', "Elspeth, Sun's Champion")).toHaveCount(0);
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'flying')).toHaveCount(1);
      await expect(powerToughness(page, 'P2', 'Scenario Bear', '2/2')).toHaveCount(1);
      await attack(page, [['Scenario Giant', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'elvish-reclaimer-third-land-makes-it-bigger': async (page) => {
      await activateOnly(page, 'Elvish Reclaimer');
      await chooseOnBoard(page, 'Forest');
      const swamp = panelPick(page, 'Swamp');
      await passStackUntil(page, swamp);
      await swamp.click();
      await passStackUntil(page, tapBadge(page, 'P1', 'Swamp'));
      await expect(powerToughness(page, 'P1', 'Elvish Reclaimer', '3/4')).toHaveCount(1);
    },
    'elvish-reclaimer-two-lands-is-not-enough': async (page) => {
      await expect(powerToughness(page, 'P1', 'Elvish Reclaimer', '1/2')).toHaveCount(1);
    },
    'gran-gran-third-lesson-discounts': async (page) => {
      await castOnly(page, 'Scenario Lesson');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'gran-gran-loots-when-tapped': async (page) => {
      await attack(page, [['Gran-Gran', 'P2']]);
      const discard = cardChoice(page, 'Scenario Bear', 'Discard');
      await passUntil(page, discard);
      await discard.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'winters-rest-holds-with-another-snow-permanent': async (page) => {
      await castAt(page, "Winter's Rest", ['P2', 'Scenario Bear'], /Winter's Rest[^]*resolves/);
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Bear'));
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'winters-rest-alone-lets-it-untap': async (page) => {
      await castAt(page, "Winter's Rest", ['P2', 'Scenario Bear'], /Winter's Rest[^]*resolves/);
      await passStackUntil(page, logLine(page, /tap enchanted creature[^]*resolves/));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'champion-of-the-flame-counts-both': async (page) => {
      await castAt(
        page,
        'Scenario Mantle',
        ['P1', 'Champion of the Flame'],
        /Scenario Mantle[^]*resolves/,
      );
      await equipTo(page, 'Scenario Strap', 'Champion of the Flame');
      await passStackUntil(page, powerToughness(page, 'P1', 'Champion of the Flame', '5/5'));
      await attack(page, [['Champion of the Flame', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'bearded-axe-counts-each-kind': async (page) => {
      await equipTo(page, 'Bearded Axe', 'Scenario Mason');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Mason', '4/4'));
      await expect(powerToughness(page, 'P2', 'Scenario Mason', '1/1')).toHaveCount(1);
    },
    'spreading-seas-makes-an-island': async (page) => {
      await castAt(page, 'Spreading Seas', ['P1', 'Scenario Grove'], /Spreading Seas[^]*resolves/);
      await passStackUntil(page, hand(page, 'Mountain'));
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(tapBadge(page, 'P1', 'Scenario Grove')).toHaveCount(1);
    },
    'bloodletter-doubles-combat-damage-loss': async (page) => {
      await castOnly(page, 'Scenario Bond');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await attack(page, [['Bloodletter of Aclazotz', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(life(page, 'P1').filter({ hasText: '38' })).toHaveCount(1);
    },
    'bloodletter-only-on-its-controllers-turn': async (page) => {
      await castOnly(page, 'Scenario Bond');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
    },
    'bruvac-doubles-an-opponents-mill': async (page) => {
      await castAtSeat(page, 'Scenario Grind', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Forest'));
      await expect(seatZone(page, 'P2', 'Graveyard').getByRole('img')).toHaveCount(4);
    },
    'bruvac-leaves-your-own-mill-alone': async (page) => {
      await startCast(page, 'Scenario Grind');
      await page.locator('.human-zone > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Swamp'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Mountain')).toHaveCount(0);
    },
    'feline-sovereign-dogs-cannot-block': async (page) => {
      await expect(powerToughness(page, 'P1', 'Scenario Cat', '3/3')).toHaveCount(1);
      await attack(page, [['Scenario Cat', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await chooseUpTo(page, ['Scenario Relic'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Relic'));
    },
    'brass-squire-attaches-equipment': async (page) => {
      const squire = permanent(page, 'P1', 'Brass Squire').first();
      await passUntil(page, squire.and(actionable(page)));
      await squire.click();
      await permanent(page, 'P1', 'Scenario Strap').first().click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'vigilance'));
      await expect(tapBadge(page, 'P1', 'Brass Squire')).toHaveCount(1);
    },
    'viridian-joiner-taps-for-its-power': async (page) => {
      await expect(powerToughness(page, 'P1', 'Viridian Joiner', '2/2')).toHaveCount(1);
      await castOnly(page, 'Scenario Twin');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Twin'));
      await expect(tapBadge(page, 'P1', 'Viridian Joiner')).toHaveCount(1);
    },
    'urzas-mine-complete-set-makes-seven': async (page) => {
      await castOnly(page, 'Scenario Engine');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Engine'));
    },
    'urzas-mine-alone-makes-one': async (page) => {
      await castOnly(page, 'Scenario Cog');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cog'));
      await expect(tapBadge(page, 'P1', "Urza's Mine")).toHaveCount(1);
      await expect(tapBadge(page, 'P1', "Urza's Tower")).toHaveCount(1);
    },
    'river-of-tears-black-after-a-land-drop': async (page) => {
      await playLand(page, 'River of Tears');
      await castOnly(page, 'Scenario Shade');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Shade'));
      await expect(tapBadge(page, 'P1', 'River of Tears')).toHaveCount(1);
    },
    'river-of-tears-blue-before-a-land-drop': async (page) => {
      await castAtSeat(page, 'Scenario Grind', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Swamp'));
      await expect(tapBadge(page, 'P1', 'River of Tears')).toHaveCount(1);
    },
    'kher-keep-makes-a-named-kobold': async (page) => {
      await activateOnly(page, 'Kher Keep');
      await passStackUntil(page, powerToughness(page, 'P1', 'Kobolds of Kher Keep', '0/1'));
    },
    'shalai-protects-others-and-grows-all': async (page) => {
      await activateOnly(page, 'Shalai, Voice of Plenty');
      await passStackUntil(page, powerToughness(page, 'P1', 'Shalai, Voice of Plenty', '4/5'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '3/3')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'hexproof')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Shalai, Voice of Plenty', 'hexproof')).toHaveCount(0);
    },
    'harbinger-of-the-seas-turns-a-land-into-an-island': async (page) => {
      await castOnly(page, 'Harbinger of the Seas');
      await passStackUntil(page, permanent(page, 'P1', 'Harbinger of the Seas'));
      await castAtSeat(page, 'Scenario Grind', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Swamp'));
      await expect(tapBadge(page, 'P1', 'Scenario Grove')).toHaveCount(1);
    },
    'yavimaya-hollow-regenerates-a-creature': async (page) => {
      await activateAtPermanent(page, 'Yavimaya Hollow', /Regenerate/, ['P1', 'Scenario Bear']);
      await castAt(page, 'Scenario Bolt', ['P1', 'Scenario Bear'], /Scenario Bolt[^]*resolves/);
      await passStackUntil(page, tapBadge(page, 'P1', 'Scenario Bear'));
    },
    'pendelhaven-pumps-a-one-one': async (page) => {
      await activateAtPermanent(page, 'Pendelhaven', /gets/, ['P1', 'Scenario Squire']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Squire', '2/3'));
    },
    'liquimetal-coating-makes-an-artifact': async (page) => {
      await activateAtPermanent(page, 'Liquimetal Coating', /becomes/, ['P2', 'Scenario Bear']);
      await castAt(
        page,
        'Scenario Shatter',
        ['P2', 'Scenario Bear'],
        /Scenario Shatter[^]*resolves/,
      );
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'teapot-slinger-expend-four': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'brazen-dwarf-rolls-a-die': async (page) => {
      await attack(page, [['Ancient Copper Dragon', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await expect(life(page, 'P3').filter({ hasText: '39' })).toHaveCount(1);
    },
    'chandras-spitfire-noncombat-damage': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      await passStackUntil(page, powerToughness(page, 'P1', "Chandra's Spitfire", '4/3'));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'wizened-mentor-opponent-ability': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Zombie')).toHaveCount(1);
    },
    'kishla-skimmer-card-leaves': async (page) => {
      await startCast(page, 'Scenario Raise');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'crawling-infestation-one-insect': async (page) => {
      await castOnly(page, 'Scenario Grind');
      await passStackUntil(page, permanent(page, 'P1', 'Insect'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'city-of-traitors-another-land': async (page) => {
      await playLand(page, 'Island');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'City of Traitors'));
      await expect(permanent(page, 'P1', 'City of Traitors')).toHaveCount(0);
    },
    'shanid-sleepers-scourge-legendary-spell': async (page) => {
      await castOnly(page, 'Scenario Regent');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
    },
    'pia-nalaar-consul-of-revival-land-from-exile': async (page) => {
      await castOnly(page, 'Scenario Glimpse');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Forest'));
      await castExiled(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Thopter'));
    },
    'cityscape-leveler-cast-trigger': async (page) => {
      await castOnly(page, 'Cityscape Leveler');
      await chooseUpTo(page, ['Scenario Ogre'], false);
      await passStackUntil(page, permanent(page, 'P1', 'Cityscape Leveler'));
      await expect(permanent(page, 'P2', 'Powerstone')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'ironsoul-enforcer-attacks-alone': async (page) => {
      await attack(page, [['Ironsoul Enforcer', 'P2']]);
      await passUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
    },
    'three-tree-scribe-leaves-without-dying': async (page) => {
      await castTargeting(page, 'Scenario Recall', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Three Tree Scribe', '3/4'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    'haliya-ascendant-cadet-counter-draws': async (page) => {
      await attack(page, [['Haliya, Ascendant Cadet', 'P2']]);
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P2').filter({ hasText: '36' })).toHaveCount(1);
    },
    'aya-of-alexandria-historic-creature': async (page) => {
      await attack(page, [
        ['Aya of Alexandria', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, permanent(page, 'P1', 'Assassin'));
    },
    'sp-dr-piloted-by-peni-modified-draws': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
    },
    'symmetry-matrix-equal-stats': async (page) => {
      await castOnly(page, 'Scenario Bear');
      const pay = page.getByRole('button', { name: /^(Yes|Pay|Use|Accept)/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(page, hand(page, 'Island'));
    },
    'stone-haven-outfitter-equipped-dies': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await passStackUntil(page, hand(page, 'Island'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'winter-orb-one-land-untaps': async (page) => {
      const island = cardChoice(page, 'Island', 'Untap');
      await passUntil(page, island);
      await island.click();
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(1);
    },
    'winter-orb-cast': async (page) => {
      await castOnly(page, 'Winter Orb');
      await passStackUntil(page, permanent(page, 'P1', 'Winter Orb'));
    },
    'winter-orb-tapped-does-nothing': async (page) => {
      // Nobody has anything to decide, so the game can reach P2's turn before the page is read:
      // the evidence is that both lands ended up untapped.
      await passUntil(page, gameOver(page));
      await expect(page.locator('.opponent[data-seat="P2"]')).toContainText(/Lands 2 · 2 open/i);
    },
    'adept-watershaper-tapped-creatures-survive': async (page) => {
      await castOnly(page, 'Adept Watershaper');
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'indestructible'));
      await expect(keyword(page, 'P1', 'Scenario Elf', 'indestructible')).toHaveCount(0);
      await castOnly(page, 'Scenario Blast');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Adept Watershaper'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'shao-jun-flies-on-your-turn': async (page) => {
      await castOnly(page, 'Shao Jun');
      await passStackUntil(page, keyword(page, 'P1', 'Shao Jun', 'flying'));
      await expect(keyword(page, 'P1', 'Shao Jun', 'first strike')).toHaveCount(1);
    },
    'shao-jun-grounded-on-other-turns': async (page) => {
      await expect(permanent(page, 'P2', 'Shao Jun')).toHaveCount(1);
      await expect(keyword(page, 'P2', 'Shao Jun', 'flying')).toHaveCount(0);
    },
    'shao-jun-rope-dart': async (page) => {
      await activateOnly(page, 'Shao Jun');
      const relic = permanent(page, 'P1', 'Scenario Relic')
        .filter({ hasNot: page.locator('.tap-badge') })
        .first();
      await expect(page.getByText(/to tap as an activation cost/).first()).toBeVisible();
      await relic.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P3')).toHaveText('39');
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'tainted-remedy-opponents-lose-life': async (page) => {
      await castOnly(page, 'Tainted Remedy');
      await passStackUntil(page, permanent(page, 'P1', 'Tainted Remedy'));
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2')).toHaveText('37');
      await expect(life(page, 'P4')).toHaveText('37');
    },
    'alchemists-vial-stops-a-blocker': async (page) => {
      await castOnly(page, "Alchemist's Vial");
      await passStackUntil(page, hand(page, 'Island'));
      await activateAtPermanent(page, "Alchemist's Vial", /can't attack or block/, [
        'P2',
        'Scenario Giant',
      ]);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "Alchemist's Vial"));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'reconnaissance-calls-off-an-attack': async (page) => {
      await castOnly(page, 'Reconnaissance');
      await passStackUntil(page, permanent(page, 'P1', 'Reconnaissance'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await activateAtPermanent(page, 'Reconnaissance', /combat/, ['P1', 'Scenario Bear']);
      await passStackUntil(page, logLine(page, /Reconnaissance[^]*resolves/));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'vampire-hexmage-strips-counters': async (page) => {
      await expect(powerToughness(page, 'P2', 'Scenario Bear', '5/5')).toHaveCount(1);
      await castOnly(page, 'Vampire Hexmage');
      await passStackUntil(page, permanent(page, 'P1', 'Vampire Hexmage'));
      await activateAtPermanent(page, 'Vampire Hexmage', /counters/, ['P2', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Bear', '2/2'));
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.counters')).toHaveCount(0);
    },
    'soul-conduit-swaps-life-totals': async (page) => {
      await castOnly(page, 'Scenario Bond');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await activateOnly(page, 'Soul Conduit');
      await chooseUpTo(page, ['P1', 'P2'], false);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
      await expect(life(page, 'P2')).toHaveText('38');
    },
    'sigarda-ignores-an-edict': async (page) => {
      await castOnly(page, 'Scenario Edict');
      await passStackUntil(page, inZone(page, 'P3', 'Graveyard', 'Scenario Elf'));
      await expect(permanent(page, 'P2', 'Sigarda, Host of Herons')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'sigarda-your-own-costs-still-work': async (page) => {
      await castOnly(page, 'Sigarda, Host of Herons');
      await passStackUntil(page, permanent(page, 'P1', 'Sigarda, Host of Herons'));
      await castOnly(page, 'Scenario Offering');
      await panelPick(page, 'Scenario Bear').click();
      await passStackUntil(page, hand(page, 'Mountain'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'ruins-of-oran-rief-grows-a-new-creature': async (page) => {
      await castOnly(page, 'Scenario Golem');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Golem'));
      await activateAtPermanent(page, 'Ruins of Oran-Rief', /counter/, ['P1', 'Scenario Golem']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Golem', '3/3'));
    },
    'ruins-of-oran-rief-enters-tapped': async (page) => {
      await playLand(page, 'Ruins of Oran-Rief');
      await expect(tapBadge(page, 'P1', 'Ruins of Oran-Rief')).toHaveCount(1);
    },
    'goblin-burrows-pumps-a-goblin': async (page) => {
      await activateAtPermanent(page, 'Goblin Burrows', /gets/, ['P1', 'Scenario Goblin']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Goblin', '3/1'));
    },
    'ruins-of-oran-rief-no-legal-creature': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await settled(page);
      const ruins = permanent(page, 'P1', 'Ruins of Oran-Rief');
      await expect(ruins).toHaveCount(1);
      await expect(ruins.and(actionable(page))).toHaveCount(0);
    },
    'potioners-trove-creature-spell-is-not-enough': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await settled(page);
      const trove = permanent(page, 'P1', "Potioner's Trove");
      await expect(trove).toHaveCount(1);
      await expect(trove.and(actionable(page))).toHaveCount(0);
    },
    'potioners-trove-after-a-sorcery': async (page) => {
      await castOnly(page, "Potioner's Trove");
      await passStackUntil(page, permanent(page, 'P1', "Potioner's Trove"));
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      // Its five mana buttons cover the middle of the tile, so click the name for the ability.
      const trove = permanent(page, 'P1', "Potioner's Trove").first();
      await passUntil(page, trove.and(actionable(page)));
      await trove.click({ position: { x: 10, y: 8 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'field-of-the-dead-seven-names': async (page) => {
      await playLand(page, 'Scenario Grove');
      await passStackUntil(page, permanent(page, 'P1', 'Zombie'));
    },
    'redemption-choir-three-powers': async (page) => {
      await castOnly(page, 'Redemption Choir');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(permanent(page, 'P1', 'Redemption Choir')).toHaveCount(1);
    },
    'archivist-of-oghma-opponent-searches': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'baral-chief-of-compliance-counters-a-spell': async (page) => {
      await castOnly(page, 'Scenario Study');
      await counterOnStack(page, 'Scenario Denial', 'Scenario Study');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ });
      await passStackUntil(page, yes);
      await yes.click();
      await cardChoice(page, 'Island', 'Discard').click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
      await expect(hand(page, 'Forest')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
    },
    'oversold-cemetery-four-creatures': async (page) => {
      const ogre = inZone(page, 'P1', 'Graveyard', 'Scenario Ogre');
      await passUntil(page, page.getByText(/Targets for Oversold Cemetery/i).first());
      await ogre.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ });
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, hand(page, 'Scenario Ogre'));
    },
    'wound-reflection-doubles-the-loss': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      await passUntil(page, life(page, 'P2').filter({ hasText: '30' }));
      await expect(life(page, 'P3').filter({ hasText: '40' })).toHaveCount(1);
    },
    'dragonlord-silumgar-takes-a-creature': async (page) => {
      await castOnly(page, 'Dragonlord Silumgar');
      const ogre = permanent(page, 'P2', 'Scenario Ogre').first();
      await passStackUntil(page, page.locator('.targetable').first());
      await ogre.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'cosmos-elixir-above-starting-life': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P1').filter({ hasText: '43' })).toHaveCount(1);
    },
    'blowfly-infestation-spreads': async (page) => {
      await castTargeting(page, 'Scenario Wither', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Elf'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'rug-of-smothering-second-spell': async (page) => {
      await castFirstOf(page, 'Scenario Rally');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
    },
    'murmuration-storm-crow': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await passUntil(page, powerToughness(page, 'P1', 'Storm Crow', '2/3'));
    },
    'wolfcallers-howl-full-hands': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Wolf'));
    },
    'wild-defiance-sorcery-target': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '6/6'));
    },
    'edgewall-innkeeper-adventurer': async (page) => {
      await castOnly(page, 'Foulmire Knight // Profane Insight');
      await passStackUntil(page, hand(page, 'Island'));
    },
    'slitherwisp-flash-spell': async (page) => {
      await castOnly(page, 'Scenario Wisp');
      await passStackUntil(page, hand(page, 'Island'));
      for (const seat of ['P2', 'P3', 'P4'])
        await expect(life(page, seat).filter({ hasText: '39' })).toHaveCount(1);
    },
    'gargos-vicious-watcher-fights': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      await chooseUpTo(page, ['Scenario Titan'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Titan'));
      await expect(permanent(page, 'P1', 'Gargos, Vicious Watcher')).toHaveCount(1);
    },
    'mana-reflection-doubles-lands': async (page) => {
      await castOnly(page, 'Mana Reflection');
      await passStackUntil(page, permanent(page, 'P1', 'Mana Reflection'));
      await castOnly(page, 'Scenario Hulk');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Hulk'));
    },
    'dreadship-reef-stores-a-counter': async (page) => {
      await playLand(page, 'Dreadship Reef');
      await activateOnly(page, 'Dreadship Reef');
      const counters = permanent(page, 'P1', 'Dreadship Reef').locator('.counters');
      await passStackUntil(page, counters);
      await expect(counters).toContainText(/storage×1/);
      await expect(tapBadge(page, 'P1', 'Dreadship Reef')).toHaveCount(1);
    },
    'dreadship-reef-pays-with-counters': async (page) => {
      const counters = permanent(page, 'P1', 'Dreadship Reef').locator('.counters');
      await expect(counters).toContainText(/storage×4/);
      await castOnly(page, 'Scenario Rite');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(counters).toContainText(/storage×1/);
    },
    'mistrise-village-enters-tapped': async (page) => {
      await playLand(page, 'Mistrise Village');
      await expect(tapBadge(page, 'P1', 'Mistrise Village')).toHaveCount(1);
    },
    'mistrise-village-protects-the-next-spell': async (page) => {
      await playLand(page, 'Mistrise Village');
      await activateOnly(page, 'Mistrise Village');
      await passStackUntil(page, logLine(page, /Mistrise Village[^]*resolves/));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Denial')).toHaveCount(1);
    },
    'millikin-mills-for-mana': async (page) => {
      await castOnly(page, 'Scenario Cub');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Plains')).toHaveCount(0);
    },
    'millikin-cast': async (page) => {
      await castOnly(page, 'Millikin');
      await passStackUntil(page, powerToughness(page, 'P1', 'Millikin', '0/1'));
    },
    'tin-street-dodger-slips-past': async (page) => {
      await castOnly(page, 'Tin Street Dodger');
      await passStackUntil(page, permanent(page, 'P1', 'Tin Street Dodger'));
      await activateOnly(page, 'Tin Street Dodger');
      await passStackUntil(page, logLine(page, /Tin Street Dodger[^]*can't be blocked/));
      await attack(page, [['Tin Street Dodger', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'tin-street-dodger-meets-a-wall': async (page) => {
      await activateOnly(page, 'Tin Street Dodger');
      await attack(page, [['Tin Street Dodger', 'P2']]);
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(permanent(page, 'P2', 'Scenario Wall')).toHaveCount(1);
    },
    'vexing-shusher-cant-be-countered': async (page) => {
      await castOnly(page, 'Vexing Shusher');
      await passStackUntil(page, permanent(page, 'P1', 'Vexing Shusher'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Denial')).toHaveCount(1);
    },
    'vexing-shusher-saves-a-spell': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Denial' }));
      await activateAtStack(page, 'Vexing Shusher', /countered/, /^(?!.*Denial).*Scenario Bear/s);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Denial')).toHaveCount(1);
    },
    'robe-of-stars-toughens': async (page) => {
      await castOnly(page, 'Robe of Stars');
      await passStackUntil(page, permanent(page, 'P1', 'Robe of Stars'));
      await equipTo(page, 'Robe of Stars', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/5'));
    },
    'robe-of-stars-astral-projection': async (page) => {
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await activateNamed(page, 'Robe of Stars', /phases out/);
      await passStackUntil(page, logLine(page, /phases out[^]*resolves/));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Robe of Stars')).toHaveCount(0);
    },
    'vein-ripper-ward-paid': async (page) => {
      await startCast(page, 'Scenario Bolt');
      await permanent(page, 'P2', 'Vein Ripper').click();
      await confirmButton(page).click();
      const pay = page.getByRole('button', { name: /^Sacrifice a creature/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '36' }));
      await expect(life(page, 'P2')).toHaveText('44');
      await expect(inZone(page, 'P2', 'Graveyard', 'Vein Ripper')).toHaveCount(1);
    },
    'vein-ripper-ward-unpaid': async (page) => {
      await startCast(page, 'Scenario Bolt');
      await permanent(page, 'P2', 'Vein Ripper').click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bolt'));
      await expect(permanent(page, 'P2', 'Vein Ripper')).toHaveCount(1);
    },
    'vein-ripper-cast': async (page) => {
      await castOnly(page, 'Vein Ripper');
      await passStackUntil(page, powerToughness(page, 'P1', 'Vein Ripper', '6/5'));
      await expect(keyword(page, 'P1', 'Vein Ripper', 'flying')).toHaveCount(1);
    },
    'tetsuko-small-creatures-slip-through': async (page) => {
      await castOnly(page, 'Tetsuko Umezawa, Fugitive');
      await passStackUntil(page, permanent(page, 'P1', 'Tetsuko Umezawa, Fugitive'));
      await attack(page, [['Scenario Elf', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'tetsuko-leaves-a-bear-blockable': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'oketra-attacks-with-three-others': async (page) => {
      await expect(keyword(page, 'P1', 'Oketra the True', 'double strike')).toHaveCount(1);
      await attack(page, [['Oketra the True', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'oketra-waits-with-two-others': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(tapBadge(page, 'P1', 'Oketra the True')).toHaveCount(0);
    },
    'oketra-makes-a-warrior': async (page) => {
      await castOnly(page, 'Oketra the True');
      await passStackUntil(page, permanent(page, 'P1', 'Oketra the True'));
      await activateOnly(page, 'Oketra the True');
      await passStackUntil(page, powerToughness(page, 'P1', 'Warrior', '1/1'));
      await expect(keyword(page, 'P1', 'Warrior', 'vigilance')).toHaveCount(1);
    },
    'ascendant-evincar-sorts-by-color': async (page) => {
      await castOnly(page, 'Ascendant Evincar');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Shade', '3/3'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '1/1')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Ascendant Evincar', '3/3')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
    },
    'gaeas-herald-cast': async (page) => {
      await castOnly(page, "Gaea's Herald");
      await passStackUntil(page, powerToughness(page, 'P1', "Gaea's Herald", '1/1'));
    },
    'gaeas-herald-protects-creature-spells': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Denial')).toHaveCount(1);
    },
    'gaeas-herald-leaves-sorceries-alone': async (page) => {
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Pact'));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'stonehorn-dignitary-no-combat': async (page) => {
      await castOnly(page, 'Stonehorn Dignitary');
      const p2 = page.locator('.opponent[data-seat="P2"] > header');
      await passStackUntil(page, page.getByText(/Targets for Stonehorn Dignitary/i).first());
      await p2.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P2', 'Scenario Berserker')).toHaveCount(1);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'niv-mizzet-ghost-counsel-pays-life': async (page) => {
      await castOnly(page, 'Scenario Feast');
      const pay = page.getByRole('button', { name: /^Pay/ });
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(1);
      await expect(hand(page, 'Swamp')).toHaveCount(1);
    },
    'terisian-mindbreaker-mills-half': async (page) => {
      await attack(page, [['Terisian Mindbreaker', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Island').first()).toBeAttached();
    },
    'bane-of-bala-ged-exiles-two': async (page) => {
      await attack(page, [['Bane of Bala Ged', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Trinket')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Forest')).toHaveCount(0);
    },
    'price-of-glory-other-turn': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Mountain'));
      await expect(permanent(page, 'P2', 'Mountain')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(0);
    },
    'scytheclaw-raptor-other-turn': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P2').filter({ hasText: '36' })).toHaveCount(1);
    },
    'plaguecrafter-sacrifice-or-discard': async (page) => {
      await castOnly(page, 'Plaguecrafter');
      const bear = cardChoice(page, 'Scenario Bear', 'Sacrifice');
      await passStackUntil(page, bear);
      await bear.click();
      await passStackUntil(page, inZone(page, 'P3', 'Graveyard', 'Scenario Trinket'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plaguecrafter')).toHaveCount(1);
    },
    'mana-breach-returns-a-land': async (page) => {
      await castOnly(page, 'Scenario Study');
      const swamp = cardChoice(page, 'Swamp', 'Return');
      await passStackUntil(page, swamp);
      await swamp.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
    },
    'marching-duodrone-treasure-for-all': async (page) => {
      await attack(page, [['Marching Duodrone', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      for (const seat of ['P1', 'P2', 'P3', 'P4'])
        await expect(permanent(page, seat, 'Treasure')).toHaveCount(1);
    },
    'citadel-of-pain-untapped-lands': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passUntil(page, logLine(page, /Citadel of Pain[^]*deals 3 to P1/));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'black-market-tycoon-two-treasures': async (page) => {
      await activateOnly(page, 'Black Market Tycoon');
      await passUntil(page, life(page, 'P1').filter({ hasText: '36' }));
    },
    'biovisionary-four-named': async (page) => {
      await attack(page, []);
      const won = page.getByText(/P1 wins/).first();
      const next = page.locator('.decision-panel').getByRole('button', { name: /Biovisionary/ });
      await passUntil(page, next.first());
      // Four triggers to order: three picks, each from one fewer.
      for (const left of [4, 3, 2]) {
        await expect(next).toHaveCount(left);
        await next.first().click();
      }
      await passUntil(page, won);
    },
    'resolute-archangel-restores-life': async (page) => {
      await expect(life(page, 'P1').filter({ hasText: '12' })).toHaveCount(1);
      await castOnly(page, 'Resolute Archangel');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'guilty-conscience-damages-itself': async (page) => {
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Guilty Conscience')).toHaveCount(1);
    },
    'mana-cannons-two-colors': async (page) => {
      await castOnly(page, 'Scenario Accord');
      const p2 = page.locator('.opponent[data-seat="P2"] > header');
      await passStackUntil(page, page.getByText(/Targets for Mana Cannons/i).first());
      await p2.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'sardian-avenger-artifact-dies': async (page) => {
      await castTargeting(page, 'Scenario Smash', ['P2', 'Scenario Trinket']);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P3').filter({ hasText: '40' })).toHaveCount(1);
    },
    'infiltration-lens-blocked-draws': async (page) => {
      await attack(page, [['Scenario Ogre', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, hand(page, 'Island'));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
    },
    'mirri-the-cursed-grows-in-combat': async (page) => {
      await attack(page, [['Mirri the Cursed', 'P2']]);
      await passUntil(page, powerToughness(page, 'P1', 'Mirri the Cursed', '4/3'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'smaug-the-impenetrable-treasures': async (page) => {
      await castTargeting(page, 'Scenario Shock', ['P1', 'Smaug the Impenetrable']);
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(permanent(page, 'P1', 'Treasure').locator('.stack-count-badge')).toHaveText(
        '×2',
      );
    },
    'predator-ooze-eats-blocker': async (page) => {
      await attack(page, [['Predator Ooze', 'P2']]);
      await passUntil(page, powerToughness(page, 'P1', 'Predator Ooze', '3/3'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Imp')).toHaveCount(1);
    },
    'compost-black-card': async (page) => {
      await castTargeting(page, 'Scenario Shock', ['P2', 'Scenario Shade']);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, hand(page, 'Island'));
    },
    'aerial-surveyor-behind-on-lands': async (page) => {
      await activateOnly(page, 'Aerial Surveyor');
      const bear = cardChoice(page, 'Scenario Bear', 'Tap');
      if (await visibleSoon(bear)) await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Aerial Surveyor', '3/4'));
      await attack(page, [['Aerial Surveyor', 'P2']]);
      const plains = searchChoice(page, 'Plains');
      await passUntil(page, plains);
      await plains.click();
      await passUntil(page, permanent(page, 'P1', 'Plains'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'genji-glove-two-combats': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
    },
    'samut-vizier-of-naktamun-new-attacker': async (page) => {
      await castOnly(page, 'Samut, Vizier of Naktamun');
      await passStackUntil(page, permanent(page, 'P1', 'Samut, Vizier of Naktamun'));
      await attack(page, [['Samut, Vizier of Naktamun', 'P2']]);
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'valakut-the-molten-pinnacle-sixth-mountain': async (page) => {
      await playLand(page, 'Mountain');
      const p2 = page.locator('.opponent[data-seat="P2"] > header');
      await passStackUntil(page, page.getByText(/Targets for Valakut/i).first());
      await p2.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'moonstone-harbinger-gains-life': async (page) => {
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bat', '3/2'));
      await expect(powerToughness(page, 'P1', 'Moonstone Harbinger', '2/3')).toHaveCount(1);
    },
    'servant-of-the-stinger-after-a-crime': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await attack(page, [['Servant of the Stinger', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      const charm = searchChoice(page, 'Scenario Charm');
      await passUntil(page, charm);
      await charm.click();
      await passUntil(page, hand(page, 'Scenario Charm'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Servant of the Stinger')).toHaveCount(1);
    },
    'cerulean-wisps-turns-blue': async (page) => {
      await castTargeting(page, 'Cerulean Wisps', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Cerulean Wisps'));
      await castTargeting(page, 'Scenario Ward', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'grapple-with-the-past-returns': async (page) => {
      await castOnly(page, 'Grapple with the Past');
      const bear = cardChoice(page, 'Scenario Bear', 'Return');
      await passStackUntil(page, bear);
      await bear.click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(1);
    },
    'wrap-in-vigor-saves-team': async (page) => {
      await castOnly(page, 'Wrap in Vigor');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Wrap in Vigor'));
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Bear').first()).toBeVisible();
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'fight-to-the-death-blocked-and-blocking': async (page) => {
      await attack(page, [
        ['Scenario Ogre', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, logLine(page, /P2[^]*Declare blockers/));
      await castOnly(page, 'Fight to the Death');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Colossus'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'release-to-memory-spirits': async (page) => {
      await castAtSeat(page, 'Release to Memory', 'P2');
      await passStackUntil(page, permanent(page, 'P1', 'Spirit'));
      await expect(permanent(page, 'P1', 'Spirit').locator('.stack-count-badge')).toHaveText('×2');
      await expect(inZone(page, 'P2', 'Exile', 'Island')).toHaveCount(1);
    },
    'cerebral-vortex-draw-then-burn': async (page) => {
      await castAtSeat(page, 'Cerebral Vortex', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'feast-on-the-fallen-after-damage': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'fecundity-controller-draws': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(
        page
          .locator('.opponent[data-seat="P2"]')
          .getByText(/hand 1/)
          .first(),
      ).toBeVisible();
    },
    'thought-reflection-doubles-a-draw': async (page) => {
      await castOnly(page, 'Thought Reflection');
      await passStackUntil(page, permanent(page, 'P1', 'Thought Reflection'));
      await castOnly(page, 'Scenario Peek');
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'thought-reflection-leaves-opponents-alone': async (page) => {
      await castOnly(page, 'Scenario Peek');
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'notion-thief-steals-a-draw-spell': async (page) => {
      await castOnly(page, 'Notion Thief');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Mountain')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Notion Thief')).toHaveCount(1);
    },
    'notion-thief-leaves-the-draw-step': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Plains')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Notion Thief')).toHaveCount(1);
    },
    'alms-collector-shares-a-draw-spell': async (page) => {
      await castOnly(page, 'Alms Collector');
      await passStackUntil(page, hand(page, 'Mountain'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
      await expect(powerToughness(page, 'P1', 'Alms Collector', '3/4')).toHaveCount(1);
    },
    'alms-collector-ignores-one-card': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Peek'));
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'laboratory-maniac-wins-on-empty': async (page) => {
      await castOnly(page, 'Laboratory Maniac');
      await passStackUntil(page, permanent(page, 'P1', 'Laboratory Maniac'));
      for (let left = 2; left >= 0; left--) {
        const flood = hand(page, 'Scenario Flood').first();
        await passUntil(page, flood.and(actionable(page)));
        await flood.click();
        await page.locator('.human-zone > header').click();
        await confirmButton(page).click();
        await passStackUntil(page, logLines(page, /Scenario Flood[^]*resolves/).nth(2 - left));
      }
      await castOnly(page, 'Scenario Peek');
      await passStackUntil(page, page.getByText(/Winner P1/).first());
    },
    'laboratory-maniac-draws-normally': async (page) => {
      await castOnly(page, 'Scenario Peek');
      await passStackUntil(page, hand(page, 'Swamp'));
    },
    'sphere-of-safety-taxes-by-enchantments': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'sphere-of-safety-spares-other-players': async (page) => {
      await castOnly(page, 'Sphere of Safety');
      await passStackUntil(page, permanent(page, 'P1', 'Sphere of Safety'));
      await attack(page, [['Scenario Bear', 'P3']]);
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
    },
    'crawlspace-lets-two-through': async (page) => {
      await attackWithEach(page, 'Scenario Bear', 3);
      await expect(page.getByText(/No more than 2 creatures can attack P2/).first()).toBeVisible();
      const declare = page.getByRole('button', { name: /Declare attackers/ });
      if (await visibleSoon(declare)) await declare.click();
      const rows = page.locator('.combat-assignment-row').filter({ hasText: 'Scenario Bear' });
      await expect(rows).toHaveCount(3);
      for (const [i, seat] of ['P2', 'P2', 'P3'].entries())
        await rows.nth(i).getByRole('button', { name: seat }).click();
      await page.getByRole('button', { name: 'Confirm attacks' }).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(life(page, 'P3')).toHaveText('38');
    },
    'crawlspace-cast': async (page) => {
      await castOnly(page, 'Crawlspace');
      await passStackUntil(page, permanent(page, 'P1', 'Crawlspace'));
      await attackWithEach(page, 'Scenario Bear', 3);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'radagast-first-creature-on-an-opponents-turn': async (page) => {
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      expect(await tappedCopies(page, 'P1', 'Forest')).toBe(3);
    },
    'radagast-second-creature-costs-full-price': async (page) => {
      await castOnly(page, 'Radagast of Rhosgobel');
      await passStackUntil(page, permanent(page, 'P1', 'Radagast of Rhosgobel'));
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
      expect(await tappedCopies(page, 'P1', 'Forest')).toBe(8);
    },
    'tree-of-perdition-trades-toughness-for-life': async (page) => {
      await activateAtPlayer(page, 'Tree of Perdition', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '13' }));
      await expect(powerToughness(page, 'P1', 'Tree of Perdition', '0/40')).toHaveCount(1);
    },
    'tree-of-perdition-cast': async (page) => {
      await castOnly(page, 'Tree of Perdition');
      await passStackUntil(page, powerToughness(page, 'P1', 'Tree of Perdition', '0/13'));
      await expect(keyword(page, 'P1', 'Tree of Perdition', 'defender')).toHaveCount(1);
    },
    'boseiju-shelters-all-protects-a-sorcery': async (page) => {
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Denial')).toHaveCount(1);
    },
    'boseiju-shelters-all-ignores-a-creature': async (page) => {
      await castOnly(page, 'Scenario Cub');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Cub'));
      await expect(life(page, 'P1')).toHaveText('38');
      await expect(permanent(page, 'P1', 'Scenario Cub')).toHaveCount(0);
    },
    'boseiju-shelters-all-enters-tapped': async (page) => {
      await playLand(page, 'Boseiju, Who Shelters All');
      await expect(tapBadge(page, 'P1', 'Boseiju, Who Shelters All')).toHaveCount(1);
    },
    'hall-of-the-bandit-lord-grants-haste': async (page) => {
      await castOnly(page, 'Scenario Cub');
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Cub', 'haste'));
      await expect(life(page, 'P1')).toHaveText('37');
      await attack(page, [['Scenario Cub', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'hall-of-the-bandit-lord-other-mana': async (page) => {
      await playLand(page, 'Hall of the Bandit Lord');
      await expect(tapBadge(page, 'P1', 'Hall of the Bandit Lord')).toHaveCount(1);
      await castOnly(page, 'Scenario Cub');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await expect(keyword(page, 'P1', 'Scenario Cub', 'haste')).toHaveCount(0);
    },
    'thousand-year-elixir-no-waiting': async (page) => {
      await castOnly(page, 'Thousand-Year Elixir');
      await passStackUntil(page, permanent(page, 'P1', 'Thousand-Year Elixir'));
      await castOnly(page, 'Scenario Healer');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Healer'));
      await activateOnly(page, 'Scenario Healer');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      const elixir = permanent(page, 'P1', 'Thousand-Year Elixir').first();
      await passUntil(page, elixir.and(actionable(page)));
      await elixir.click();
      await permanent(page, 'P1', 'Scenario Healer').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /Thousand-Year Elixir[^]*resolves/));
      await activateOnly(page, 'Scenario Healer');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'thousand-year-elixir-cant-attack-sooner': async (page) => {
      await castOnly(page, 'Scenario Healer');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Healer'));
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(keyword(page, 'P1', 'Scenario Healer', 'haste')).toHaveCount(0);
    },
    'demolition-field-trades-lands': async (page) => {
      const field = permanent(page, 'P1', 'Demolition Field').first();
      await passUntil(page, field.and(actionable(page)));
      await field.click();
      const mill = permanent(page, 'P2', 'Scenario Mill').first();
      await expect(mill).toHaveClass(/targetable|actionable/);
      await mill.click();
      await confirmButton(page).click();
      const search = page.getByRole('button', { name: /^Search your library/ }).first();
      await passStackUntil(page, search);
      await search.click();
      const plains = panelPick(page, 'Plains');
      await expect(plains).toBeVisible();
      await plains.click();
      await passStackUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Mill')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Demolition Field')).toHaveCount(0);
    },
    'demolition-field-taps-for-mana': async (page) => {
      await playLand(page, 'Demolition Field');
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'omniscience-casts-for-free': async (page) => {
      await castOnly(page, 'Omniscience');
      await passStackUntil(page, permanent(page, 'P1', 'Omniscience'));
      expect(await tappedCopies(page, 'P1', 'Island')).toBe(10);
      await castOnly(page, 'Scenario Titan');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
    },
    'omniscience-can-still-be-paid': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(tapBadge(page, 'P2', 'Forest')).toHaveCount(1);
    },
    'fist-of-suns-replaces-the-cost': async (page) => {
      await castOnly(page, 'Scenario Titan');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
      for (const land of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'])
        await expect(tapBadge(page, 'P1', land)).toHaveCount(1);
    },
    'fist-of-suns-is-optional': async (page) => {
      await castOnly(page, 'Fist of Suns');
      await passStackUntil(page, permanent(page, 'P1', 'Fist of Suns'));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
    },
    'aluren-serves-every-player': async (page) => {
      await castOnly(page, 'Aluren');
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Aluren')).toHaveCount(1);
    },
    'aluren-stops-at-three': async (page) => {
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      expect(await tappedCopies(page, 'P1', 'Forest')).toBe(4);
      await expect(tapBadge(page, 'P1', 'Mountain')).toHaveCount(1);
    },
    'as-foretold-one-free-spell': async (page) => {
      await castOnly(page, 'Scenario Cub');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
    },
    'as-foretold-gains-a-counter': async (page) => {
      await castOnly(page, 'As Foretold');
      await passUntil(
        page,
        permanent(page, 'P1', 'As Foretold').locator('.counters').filter({ hasText: /time/ }),
      );
    },
    'xorn-adds-a-treasure': async (page) => {
      await castOnly(page, 'Xorn');
      await passStackUntil(page, permanent(page, 'P1', 'Xorn'));
      await castOnly(page, 'Scenario Hoard');
      await passStackUntil(page, stackedTokens(page, 'Treasure', 2));
    },
    'xorn-ignores-food': async (page) => {
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, stackedTokens(page, 'Food', 2));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'divine-visitation-makes-angels': async (page) => {
      await castOnly(page, 'Divine Visitation');
      await passStackUntil(page, permanent(page, 'P1', 'Divine Visitation'));
      await castOnly(page, 'Scenario Spore');
      await passStackUntil(page, powerToughness(page, 'P1', 'Angel', '4/4'));
      await expect(keyword(page, 'P1', 'Angel', 'vigilance')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Saproling')).toHaveCount(0);
    },
    'divine-visitation-ignores-treasure': async (page) => {
      await castOnly(page, 'Scenario Hoard');
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(permanent(page, 'P1', 'Angel')).toHaveCount(0);
    },
    'bilbo-fellow-conspirator-pairs-food-with-treasure': async (page) => {
      await castOnly(page, 'Bilbo, Fellow Conspirator');
      await passStackUntil(page, permanent(page, 'P1', 'Bilbo, Fellow Conspirator'));
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, stackedTokens(page, 'Food', 2));
      await expect(stackedTokens(page, 'Treasure', 2)).toHaveCount(1);
    },
    'bilbo-fellow-conspirator-ignores-treasure': async (page) => {
      await castOnly(page, 'Scenario Hoard');
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(permanent(page, 'P1', 'Food')).toHaveCount(0);
    },
    'maskwood-nexus-reaches-the-graveyard': async (page) => {
      await castOnly(page, 'Maskwood Nexus');
      await passStackUntil(page, permanent(page, 'P1', 'Maskwood Nexus'));
      await startCast(page, 'Scenario Recall');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'maskwood-nexus-token-and-opponents': async (page) => {
      await activateOnly(page, 'Maskwood Nexus');
      await passStackUntil(page, powerToughness(page, 'P1', 'Shapeshifter', '3/3'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '3/3')).toHaveCount(1);
      await expect(powerToughness(page, 'P2', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'encroaching-mycosynth-makes-artifacts': async (page) => {
      await castOnly(page, 'Encroaching Mycosynth');
      await passStackUntil(page, permanent(page, 'P1', 'Encroaching Mycosynth'));
      await castOnly(page, 'Scenario Rust');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      expect(await tappedCopies(page, 'P1', 'Island')).toBe(5);
    },
    'encroaching-mycosynth-absent': async (page) => {
      await castOnly(page, 'Scenario Rust');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Rust'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'junktown-makes-junk': async (page) => {
      await activateOnly(page, 'Junktown');
      await passStackUntil(page, stackedTokens(page, 'Junk', 3));
      await activateOnly(page, 'Junk');
      const swamp = inZone(page, 'P1', 'Exile', 'Swamp');
      await passStackUntil(page, swamp);
      await swamp.click();
      await passStackUntil(page, permanent(page, 'P1', 'Swamp'));
      await expect(stackedTokens(page, 'Junk', 2)).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Junktown')).toHaveCount(0);
    },
    'junktown-taps-for-mana': async (page) => {
      await playLand(page, 'Junktown');
      await castOnly(page, 'Scenario Hoard');
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await expect(tapBadge(page, 'P1', 'Junktown')).toHaveCount(1);
    },
    'children-of-korlis-restores-life': async (page) => {
      await castOnly(page, 'Children of Korlis');
      await passStackUntil(page, permanent(page, 'P1', 'Children of Korlis'));
      await castAtSeat(page, 'Scenario Jolt', 'P1');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '33' }));
      await playLand(page, 'Forest');
      await activateOnly(page, 'Children of Korlis');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'children-of-korlis-counts-only-your-loss': async (page) => {
      await castAtSeat(page, 'Scenario Jolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await playLand(page, 'Forest');
      await activateOnly(page, 'Children of Korlis');
      await passStackUntil(page, logLine(page, /Children of Korlis[^]*resolves/));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'samwise-gamgee-returns-a-historic-card': async (page) => {
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, stackedTokens(page, 'Food', 2));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, stackedTokens(page, 'Food', 3));
      const sam = permanent(page, 'P1', 'Samwise Gamgee').first();
      await passUntil(page, sam.and(actionable(page)));
      await sam.click();
      await inZone(page, 'P1', 'Graveyard', 'Fist of Suns').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Fist of Suns'));
      await expect(permanent(page, 'P1', 'Food')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Spores')).toHaveCount(1);
    },
    'samwise-gamgee-ignores-tokens': async (page) => {
      await castOnly(page, 'Samwise Gamgee');
      await passStackUntil(page, permanent(page, 'P1', 'Samwise Gamgee'));
      await castOnly(page, 'Scenario Spores');
      await passStackUntil(page, stackedTokens(page, 'Saproling', 2));
      await expect(permanent(page, 'P1', 'Food')).toHaveCount(0);
    },
    'elixir-of-immortality-shuffles-everything': async (page) => {
      await castOnly(page, 'Elixir of Immortality');
      await passStackUntil(page, permanent(page, 'P1', 'Elixir of Immortality'));
      await activateOnly(page, 'Elixir of Immortality');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(permanent(page, 'P1', 'Elixir of Immortality')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', /./)).toHaveCount(0);
    },
    'elixir-of-immortality-spares-opponents': async (page) => {
      await activateOnly(page, 'Elixir of Immortality');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'cori-mountain-monastery-plays-from-exile': async (page) => {
      await playLand(page, 'Cori Mountain Monastery');
      await expect(tapBadge(page, 'P1', 'Cori Mountain Monastery')).toHaveCount(0);
      await activateOnly(page, 'Cori Mountain Monastery');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Chief'));
      await castExiled(page, 'Scenario Chief');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Chief'));
    },
    'cori-mountain-monastery-enters-tapped': async (page) => {
      await playLand(page, 'Cori Mountain Monastery');
      await expect(tapBadge(page, 'P1', 'Cori Mountain Monastery')).toHaveCount(1);
    },
    'cori-mountain-monastery-taps-for-red': async (page) => {
      await castOnly(page, 'Scenario Chief');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Chief'));
      await expect(tapBadge(page, 'P1', 'Cori Mountain Monastery')).toHaveCount(1);
    },
    'drannith-magistrate-spares-its-controller': async (page) => {
      await castOnly(page, 'Drannith Magistrate');
      await passStackUntil(page, permanent(page, 'P1', 'Drannith Magistrate'));
      await castFromGraveyard(page, 'Scenario Echoes');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Echoes')).toHaveCount(1);
    },
    'drannith-magistrate-opponents-use-their-hand': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '45' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Echoes')).toHaveCount(1);
    },
    'ashes-of-the-abhorrent-locks-graveyards': async (page) => {
      const echoes = graveyardThumb(page, 'Scenario Echoes');
      await passUntil(page, echoes.and(actionable(page)));
      await castOnly(page, 'Ashes of the Abhorrent');
      await passStackUntil(page, permanent(page, 'P1', 'Ashes of the Abhorrent'));
      await passUntil(page, hand(page, 'Scenario Pact').and(actionable(page)));
      await expect(echoes.and(actionable(page))).toHaveCount(0);
      await expect(graveyardThumb(page, 'Scenario Relic').and(actionable(page))).toHaveCount(0);
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'ashes-of-the-abhorrent-counts-deaths': async (page) => {
      await castTargeting(page, 'Scenario Zap', ['P2', 'Scenario Bear']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'dosan-the-falling-leaf-own-turn': async (page) => {
      await castOnly(page, 'Dosan the Falling Leaf');
      await passStackUntil(page, permanent(page, 'P1', 'Dosan the Falling Leaf'));
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'dosan-the-falling-leaf-other-turns': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '43' }));
      await expect(hand(page, 'Scenario Salve')).toHaveCount(1);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'conquerors-flail-counts-colors': async (page) => {
      await castOnly(page, "Conqueror's Flail");
      await passStackUntil(page, permanent(page, 'P1', "Conqueror's Flail"));
      await equipTo(page, "Conqueror's Flail", 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(powerToughness(page, 'P1', 'Scenario Knight', '2/2')).toHaveCount(1);
    },
    'conquerors-flail-lying-idle': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '43' }));
      await expect(permanent(page, 'P1', "Conqueror's Flail")).toHaveCount(1);
    },
    'ethersworn-canonist-artifacts-are-free': async (page) => {
      for (const name of ['Ethersworn Canonist', 'Scenario Bear', 'Scenario Construct']) {
        await castOnly(page, name);
        await passStackUntil(page, permanent(page, 'P1', name));
      }
    },
    'ethersworn-canonist-second-spell-waits': async (page) => {
      await passUntil(page, hand(page, 'Scenario Cub').and(actionable(page)));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(hand(page, 'Scenario Cub')).toHaveCount(1);
      await expect(hand(page, 'Scenario Cub').and(actionable(page))).toHaveCount(0);
      expect(await tappedCopies(page, 'P1', 'Forest')).toBe(1);
    },
    'spirit-of-the-labyrinth-one-card': async (page) => {
      await castOnly(page, 'Spirit of the Labyrinth');
      await passStackUntil(page, permanent(page, 'P1', 'Spirit of the Labyrinth'));
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Study')).toHaveCount(1);
      await expect(hand(page, 'Mountain')).toHaveCount(0);
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'spirit-of-the-labyrinth-opponents-too': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study'));
      await expect(page.locator(`.opponent[data-seat="P2"] > header`)).toContainText(/hand 1\D/);
    },
    'aggressive-mining-trades-a-land': async (page) => {
      await passUntil(page, hand(page, 'Forest').and(actionable(page)));
      await castOnly(page, 'Aggressive Mining');
      await passStackUntil(page, permanent(page, 'P1', 'Aggressive Mining'));
      await activateOnly(page, 'Aggressive Mining');
      await chooseOnBoard(page, 'Plains');
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Plains')).toHaveCount(1);
      await expect(hand(page, 'Forest').and(actionable(page))).toHaveCount(0);
    },
    'aggressive-mining-binds-only-you': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Forest'));
    },
    'mirror-gallery-keeps-both': async (page) => {
      await castOnly(page, 'Mirror Gallery');
      await passStackUntil(page, permanent(page, 'P1', 'Mirror Gallery'));
      await castOnly(page, 'Scenario King');
      await passStackUntil(page, logLine(page, /Scenario King resolves/));
      expect(await copies(page, 'P1', 'Scenario King')).toBe(2);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario King')).toHaveCount(0);
    },
    'mirror-gallery-serves-opponents': async (page) => {
      await passUntil(page, logLine(page, /Scenario King resolves/));
      expect(await copies(page, 'P2', 'Scenario King')).toBe(2);
    },
    'curse-of-exhaustion-spares-its-controller': async (page) => {
      await castAtSeat(page, 'Curse of Exhaustion', 'P2');
      await passStackUntil(page, logLine(page, /Curse of Exhaustion resolves/));
      await castOnly(page, 'Scenario Pact');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'curse-of-exhaustion-one-spell': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Cub')).toHaveCount(0);
    },
    'curse-of-deaths-hold-shrinks-their-creatures': async (page) => {
      await castAtSeat(page, "Curse of Death's Hold", 'P2');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Bear', '1/1'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Cub')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'curse-of-deaths-hold-other-opponents': async (page) => {
      await castOnly(page, 'Scenario Cub');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await expect(powerToughness(page, 'P2', 'Scenario Bear', '2/2')).toHaveCount(1);
      await expect(powerToughness(page, 'P3', 'Scenario Bear', '1/1')).toHaveCount(1);
    },
    'giver-of-runes-protects-from-colorless': async (page) => {
      await activateAtPermanent(page, 'Giver of Runes', /protection/, ['P1', 'Scenario Bear']);
      await protectFrom(page, 'colorless');
      await castOnly(page, 'Scenario Tremor');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Giver of Runes'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'giver-of-runes-one-quality': async (page) => {
      await activateAtPermanent(page, 'Giver of Runes', /protection/, ['P1', 'Scenario Bear']);
      await protectFrom(page, 'colorless');
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'pippin-guard-of-the-citadel-names-sorceries': async (page) => {
      const pippin = 'Pippin, Guard of the Citadel';
      await activateAtPermanent(page, pippin, /protection/, ['P1', 'Scenario Bear']);
      await protectFrom(page, 'sorceries');
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', pippin));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'pippin-guard-of-the-citadel-wrong-type': async (page) => {
      const pippin = 'Pippin, Guard of the Citadel';
      await activateAtPermanent(page, pippin, /protection/, ['P1', 'Scenario Bear']);
      await protectFrom(page, 'instants');
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'pippin-guard-of-the-citadel-arrives': async (page) => {
      const pippin = 'Pippin, Guard of the Citadel';
      await castOnly(page, pippin);
      await passStackUntil(page, permanent(page, 'P1', pippin));
      await expect(keyword(page, 'P1', pippin, 'vigilance')).toHaveCount(1);
    },
    'brave-the-elements-white-creatures-only': async (page) => {
      await castOnly(page, 'Brave the Elements');
      await protectFrom(page, 'R');
      await playLand(page, 'Mountain');
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Knight')).toHaveCount(1);
    },
    'brave-the-elements-wrong-color': async (page) => {
      await castOnly(page, 'Brave the Elements');
      await protectFrom(page, 'U');
      await playLand(page, 'Mountain');
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Knight'));
    },
    'glory-protects-from-the-graveyard': async (page) => {
      const glory = graveyardThumb(page, 'Glory');
      await passUntil(page, glory.and(actionable(page)));
      await glory.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await protectFrom(page, 'R');
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'glory-on-the-battlefield': async (page) => {
      await castOnly(page, 'Glory');
      await passStackUntil(page, keyword(page, 'P1', 'Glory', 'flying'));
      await expect(permanent(page, 'P1', 'Glory').and(actionable(page))).toHaveCount(0);
    },
    'enchanted-evening-enchants-everything': async (page) => {
      await castOnly(page, 'Enchanted Evening');
      await passStackUntil(page, permanent(page, 'P1', 'Enchanted Evening'));
      await castOnly(page, 'Scenario Purge');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Enchanted Evening')).toHaveCount(0);
    },
    'enchanted-evening-absent': async (page) => {
      await castOnly(page, 'Scenario Purge');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Purge'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'faeburrow-elder-counts-its-own-colors': async (page) => {
      await castOnly(page, 'Faeburrow Elder');
      await passStackUntil(page, powerToughness(page, 'P1', 'Faeburrow Elder', '2/2'));
      await castOnly(page, 'Scenario Ember');
      await passStackUntil(page, powerToughness(page, 'P1', 'Faeburrow Elder', '3/3'));
      await expect(keyword(page, 'P1', 'Faeburrow Elder', 'vigilance')).toHaveCount(1);
    },
    'faeburrow-elder-taps-for-each-color': async (page) => {
      await castOnly(page, 'Scenario Charter');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Charter'));
      await expect(tapBadge(page, 'P1', 'Faeburrow Elder')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Faeburrow Elder', '2/2')).toHaveCount(1);
    },
    'coat-of-arms-counts-each-creature': async (page) => {
      await castOnly(page, 'Coat of Arms');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Cub', '3/3'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '3/3')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Knight', '3/3')).toHaveCount(1);
    },
    'coat-of-arms-nothing-shared': async (page) => {
      await castOnly(page, 'Coat of Arms');
      await passStackUntil(page, permanent(page, 'P1', 'Coat of Arms'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Golem', '3/5')).toHaveCount(1);
    },
    'knight-of-new-alara-counts-colors': async (page) => {
      await castOnly(page, 'Knight of New Alara');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Drake', '4/7'));
    },
    'knight-of-new-alara-one-color': async (page) => {
      await castOnly(page, 'Knight of New Alara');
      await passStackUntil(page, powerToughness(page, 'P1', 'Knight of New Alara', '2/2'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'kyler-sigardian-emissary-grows-the-humans': async (page) => {
      await castOnly(page, 'Scenario Knight');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Knight', '5/5'));
    },
    'kyler-sigardian-emissary-not-a-human': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
      await expect(powerToughness(page, 'P1', 'Kyler, Sigardian Emissary', '4/4')).toHaveCount(1);
    },
    'knowledge-is-power-two-draws': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
    },
    'knowledge-is-power-no-draws': async (page) => {
      await castOnly(page, 'Knowledge Is Power');
      await passStackUntil(page, permanent(page, 'P1', 'Knowledge Is Power'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'emissary-escort-greatest-artifact': async (page) => {
      await castOnly(page, 'Emissary Escort');
      await passStackUntil(page, powerToughness(page, 'P1', 'Emissary Escort', '5/4'));
    },
    'emissary-escort-alone': async (page) => {
      await castOnly(page, 'Emissary Escort');
      await passStackUntil(page, powerToughness(page, 'P1', 'Emissary Escort', '0/4'));
    },
    'blessed-sanctuary-stops-a-bolt': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bolt'));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'blessed-sanctuary-combat-still-hurts': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '38' }));
    },
    'blessed-sanctuary-makes-a-unicorn': async (page) => {
      await castOnly(page, 'Blessed Sanctuary');
      await passStackUntil(page, permanent(page, 'P1', 'Blessed Sanctuary'));
      await playLand(page, 'Forest');
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Unicorn'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'temple-altisaur-all-but-one': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bolt')).toHaveCount(2);
      await expect(permanent(page, 'P1', 'Scenario Dino')).toHaveCount(1);
    },
    'temple-altisaur-not-itself': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Temple Altisaur'));
    },
    'angel-of-suffering-mills-instead': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Island').first());
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'angel-of-suffering-only-you': async (page) => {
      await castOnly(page, 'Angel of Suffering');
      await passStackUntil(page, permanent(page, 'P1', 'Angel of Suffering'));
      await expect(keyword(page, 'P1', 'Angel of Suffering', 'flying')).toHaveCount(1);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(0);
    },
    'the-mindskinner-everyone-mills': async (page) => {
      await castAtSeat(page, 'Scenario Ray', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Forest').first());
      await expect(inZone(page, 'P3', 'Graveyard', 'Forest').first()).toBeAttached();
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'the-mindskinner-unblocked': async (page) => {
      await attack(page, [['The Mindskinner', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Forest').first());
      await expect(inZone(page, 'P3', 'Graveyard', 'Forest').first()).toBeAttached();
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'the-mindskinner-creatures-still-hurt': async (page) => {
      await castTargeting(page, 'Scenario Ray', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Forest')).toHaveCount(0);
    },
    'panther-habit-turns-damage-into-counters': async (page) => {
      await equipTo(page, 'Panther Habit', 'Scenario Bear');
      await passStackUntil(page, logLine(page, /Panther Habit.*resolves/));
      await playLand(page, 'Island');
      await castTargeting(page, 'Scenario Bolt', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
    },
    'panther-habit-only-the-equipped': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(powerToughness(page, 'P1', 'Scenario Golem', '3/5')).toHaveCount(1);
    },
    'curse-of-bloodletting-doubles': async (page) => {
      await castAtSeat(page, 'Curse of Bloodletting', 'P2');
      await passStackUntil(page, logLine(page, /Curse of Bloodletting resolves/));
      await playLand(page, 'Mountain');
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'curse-of-bloodletting-spares-others': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P3');
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '37' }));
    },
    'fire-servant-doubles-a-red-spell': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'fire-servant-red-only': async (page) => {
      await castAtSeat(page, 'Scenario Ray', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'fated-firepower-adds-its-counters': async (page) => {
      await castWithX(page, 'Fated Firepower', 2);
      await passStackUntil(page, permanent(page, 'P1', 'Fated Firepower'));
      await playLand(page, 'Mountain');
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'fated-firepower-flash': async (page) => {
      await passUntil(page, hand(page, 'Fated Firepower').and(actionable(page)));
      await castWithX(page, 'Fated Firepower', 1);
      await passStackUntil(page, permanent(page, 'P1', 'Fated Firepower'));
      await expect(permanent(page, 'P1', 'Fated Firepower').locator('.counters')).toContainText(
        /fire/,
      );
    },
    'fated-firepower-not-against-you': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P1');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
    },
    'collective-inferno-chosen-type': async (page) => {
      await castOnly(page, 'Collective Inferno');
      await decide(page, 'Goblin');
      await passStackUntil(page, permanent(page, 'P1', 'Collective Inferno'));
      await activateAtPlayer(page, 'Scenario Pinger', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'collective-inferno-convoke': async (page) => {
      await castOnly(page, 'Collective Inferno');
      await passStackUntil(page, permanent(page, 'P1', 'Collective Inferno'));
      expect(await tappedCopies(page, 'P1', 'Scenario Bear')).toBe(1);
    },
    'collective-inferno-another-type': async (page) => {
      await castOnly(page, 'Collective Inferno');
      await decide(page, 'Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Collective Inferno'));
      await activateAtPlayer(page, 'Scenario Pinger', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'lotus-vale-two-lands': async (page) => {
      await hand(page, 'Lotus Vale').click();
      const play = page.locator('.source-actions').getByRole('button', { name: /^Play/ }).first();
      if (await visibleSoon(play)) await play.click();
      await cardChoice(page, 'Forest', 'Sacrifice').click();
      await cardChoice(page, 'Swamp', 'Sacrifice').click();
      await passStackUntil(page, permanent(page, 'P1', 'Lotus Vale'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Forest')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(1);
    },
    'lotus-vale-three-mana': async (page) => {
      await castOnly(page, 'Scenario Tide');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      expect(await tappedCopies(page, 'P1', 'Lotus Vale')).toBe(1);
    },
    'lotus-vale-declined': async (page) => {
      await hand(page, 'Lotus Vale').click();
      const play = page.locator('.source-actions').getByRole('button', { name: /^Play/ }).first();
      if (await visibleSoon(play)) await play.click();
      await decide(page, 'Sacrifice nothing');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Lotus Vale'));
      await expect(permanent(page, 'P1', 'Forest')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Swamp')).toHaveCount(1);
    },
    'narnam-renegade-after-a-land-left': async (page) => {
      await castTargeting(page, 'Scenario Clearing', ['P1', 'Swamp']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Swamp'));
      await playLand(page, 'Forest');
      await castOnly(page, 'Narnam Renegade');
      await passStackUntil(page, powerToughness(page, 'P1', 'Narnam Renegade', '2/3'));
      await expect(keyword(page, 'P1', 'Narnam Renegade', 'deathtouch')).toHaveCount(1);
    },
    'narnam-renegade-nothing-left': async (page) => {
      await castOnly(page, 'Narnam Renegade');
      await passStackUntil(page, powerToughness(page, 'P1', 'Narnam Renegade', '1/2'));
    },
    'ferocious-tigorilla-trample': async (page) => {
      await castOnly(page, 'Ferocious Tigorilla');
      await decide(page, 'Enter with a trample counter');
      await passStackUntil(page, permanent(page, 'P1', 'Ferocious Tigorilla'));
      await expect(keyword(page, 'P1', 'Ferocious Tigorilla', 'trample')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Ferocious Tigorilla', 'menace')).toHaveCount(0);
    },
    'ferocious-tigorilla-menace': async (page) => {
      await castOnly(page, 'Ferocious Tigorilla');
      await decide(page, 'Enter with a menace counter');
      await passStackUntil(page, permanent(page, 'P1', 'Ferocious Tigorilla'));
      await expect(keyword(page, 'P1', 'Ferocious Tigorilla', 'menace')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Ferocious Tigorilla', 'trample')).toHaveCount(0);
    },
    'kess-dissident-mage-casts-and-exiles': async (page) => {
      await castFromGraveyard(page, 'Scenario Tale');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Tale')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Kess, Dissident Mage', 'flying')).toHaveCount(1);
    },
    'kess-dissident-mage-hand-spell-not-exiled': async (page) => {
      await castOnly(page, 'Scenario Tale');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Tale'));
      await expect(life(page, 'P1')).toHaveText('45');
    },
    'assemble-the-players-small-creature': async (page) => {
      await castOnly(page, 'Assemble the Players');
      await passStackUntil(page, permanent(page, 'P1', 'Assemble the Players'));
      await playLand(page, 'Forest');
      await castTopOfLibrary(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'assemble-the-players-power-four': async (page) => {
      await castOnly(page, 'Assemble the Players');
      await passStackUntil(page, permanent(page, 'P1', 'Assemble the Players'));
      await expect(libraryTop(page, 'Scenario Ogre')).toBeVisible();
      await expect(libraryTop(page, 'Scenario Ogre').and(actionable(page))).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'verge-rangers-behind-on-lands': async (page) => {
      await castOnly(page, 'Verge Rangers');
      await passStackUntil(page, permanent(page, 'P1', 'Verge Rangers'));
      await castTopOfLibrary(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
      await expect(keyword(page, 'P1', 'Verge Rangers', 'first strike')).toHaveCount(1);
    },
    'verge-rangers-even-on-lands': async (page) => {
      await castOnly(page, 'Verge Rangers');
      await passStackUntil(page, permanent(page, 'P1', 'Verge Rangers'));
      await expect(libraryTop(page, 'Forest')).toBeVisible();
      await expect(libraryTop(page, 'Forest').and(actionable(page))).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Forest')).toHaveCount(0);
    },
    'errant-and-giada-casts-a-flyer': async (page) => {
      await castOnly(page, 'Errant and Giada');
      await passStackUntil(page, permanent(page, 'P1', 'Errant and Giada'));
      await playLand(page, 'Island');
      await castTopOfLibrary(page, 'Scenario Wisp');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Wisp'));
      await expect(keyword(page, 'P1', 'Errant and Giada', 'flying')).toHaveCount(1);
    },
    'errant-and-giada-flash-in': async (page) => {
      await passUntil(page, hand(page, 'Errant and Giada').and(actionable(page)));
      await castOnly(page, 'Errant and Giada');
      await passStackUntil(page, permanent(page, 'P1', 'Errant and Giada'));
      await expect(libraryTop(page, 'Scenario Bear')).toBeVisible();
      await expect(libraryTop(page, 'Scenario Bear').and(actionable(page))).toHaveCount(0);
    },
    'whip-of-erebos-hasty-lifelinker': async (page) => {
      await activateAtGraveyard(page, 'Whip of Erebos', 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(life(page, 'P1')).toHaveText('44');
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Ogre'));
    },
    'whip-of-erebos-destroyed-is-exiled': async (page) => {
      await activateAtGraveyard(page, 'Whip of Erebos', 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await playLand(page, 'Swamp');
      await castTargeting(page, 'Scenario Rite', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'whip-of-erebos-cast': async (page) => {
      await castOnly(page, 'Whip of Erebos');
      await passStackUntil(page, permanent(page, 'P1', 'Whip of Erebos'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'lifelink')).toHaveCount(1);
      await expect(keyword(page, 'P2', 'Scenario Bear', 'lifelink')).toHaveCount(0);
    },
    'sneak-attack-hits-and-leaves': async (page) => {
      await activateOnly(page, 'Sneak Attack');
      await passStackUntil(page, page.getByRole('button', { name: 'Put none of them' }));
      await hand(page, 'Scenario Ogre').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
    },
    'sneak-attack-declined': async (page) => {
      await castOnly(page, 'Sneak Attack');
      await passStackUntil(page, permanent(page, 'P1', 'Sneak Attack'));
      await playLand(page, 'Mountain');
      await activateOnly(page, 'Sneak Attack');
      await decide(page, 'Put none of them');
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'feldon-of-the-third-path-copies-the-dead': async (page) => {
      await activateAtGraveyard(page, 'Feldon of the Third Path', 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'feldon-of-the-third-path-token-leaves': async (page) => {
      await activateAtGraveyard(page, 'Feldon of the Third Path', 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'splinter-twin-attacks-with-the-copy': async (page) => {
      await castTargeting(page, 'Splinter Twin', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Splinter Twin'));
      await playLand(page, 'Mountain');
      await activateOnly(page, 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre').nth(1));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'splinter-twin-copy-is-exiled': async (page) => {
      await activateOnly(page, 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre').nth(1));
      await attack(page, []);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'astral-cornucopia-two-counters': async (page) => {
      await castWithX(page, 'Astral Cornucopia', 2);
      await passStackUntil(page, permanent(page, 'P1', 'Astral Cornucopia'));
      await expect(permanent(page, 'P1', 'Astral Cornucopia').locator('.counters')).toContainText(
        'charge×2',
      );
      await playLand(page, 'Forest');
      await castOnly(page, 'Scenario Tide');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'astral-cornucopia-no-counters': async (page) => {
      await castOnly(page, 'Astral Cornucopia');
      await passStackUntil(page, permanent(page, 'P1', 'Astral Cornucopia'));
      await expect(hand(page, 'Scenario Tide').and(actionable(page))).toHaveCount(0);
    },
    'the-eternity-elevator-twenty-counters': async (page) => {
      await castOnly(page, 'Scenario Deluge');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'the-eternity-elevator-stations': async (page) => {
      await castOnly(page, 'The Eternity Elevator');
      await passStackUntil(page, permanent(page, 'P1', 'The Eternity Elevator'));
      await activateNamed(page, 'The Eternity Elevator', /[Ss]tation/);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'The Eternity Elevator')
          .locator('.counters')
          .filter({ hasText: 'charge×4' }),
      );
      await playLand(page, 'Forest');
      await castOnly(page, 'Scenario Colossus');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
    },
    'susur-secundi-void-altar-draws': async (page) => {
      await activateNamed(page, 'Susur Secundi, Void Altar', /Sacrifice a creature/);
      await passStackUntil(page, hand(page, 'Island').first());
      await expect(hand(page, 'Island')).toHaveCount(4);
      await expect(life(page, 'P1')).toHaveText('38');
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'susur-secundi-void-altar-stations': async (page) => {
      await playLand(page, 'Susur Secundi, Void Altar');
      await passStackUntil(page, permanent(page, 'P1', 'Susur Secundi, Void Altar'));
      await activateNamed(page, 'Susur Secundi, Void Altar', /[Ss]tation/);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Susur Secundi, Void Altar')
          .locator('.counters')
          .filter({ hasText: 'charge×4' }),
      );
      expect(await tappedCopies(page, 'P1', 'Susur Secundi, Void Altar')).toBe(1);
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'secret-tunnel-two-bears': async (page) => {
      await activateChoosing(page, 'Secret Tunnel', ['Scenario Bear'], false);
      await passStackUntil(page, logLine(page, /Secret Tunnel.*resolves/));
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Cub', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'secret-tunnel-play-it': async (page) => {
      await playLand(page, 'Secret Tunnel');
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      expect(await tappedCopies(page, 'P1', 'Secret Tunnel')).toBe(1);
    },
    'break-through-the-line-attacks-at-once': async (page) => {
      await castOnly(page, 'Break Through the Line');
      await passStackUntil(page, permanent(page, 'P1', 'Break Through the Line'));
      await castOnly(page, 'Scenario Pup');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Pup'));
      await playLand(page, 'Mountain');
      await activateAtPermanent(page, 'Break Through the Line', /Break Through/, [
        'P1',
        'Scenario Pup',
      ]);
      await passStackUntil(page, logLine(page, /Break Through the Line.*resolves/));
      await attack(page, [['Scenario Pup', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'break-through-the-line-without-it': async (page) => {
      await attack(page, [['Scenario Pup', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rat'));
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'kaito-cunning-infiltrator-unblocked': async (page) => {
      await castOnly(page, 'Kaito, Cunning Infiltrator');
      await passStackUntil(page, permanent(page, 'P1', 'Kaito, Cunning Infiltrator'));
      await activateNamed(page, 'Kaito, Cunning Infiltrator', /\+1/);
      await chooseUpTo(page, ['Scenario Bear'], false);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'kaito-cunning-infiltrator-ninja': async (page) => {
      await activateNamed(page, 'Kaito, Cunning Infiltrator', /[−-]2/);
      await passStackUntil(page, permanent(page, 'P1', 'Ninja'));
      await expect(powerToughness(page, 'P1', 'Ninja', '2/1')).toHaveCount(1);
    },
    'kaito-cunning-infiltrator-emblem': async (page) => {
      await activateNamed(page, 'Kaito, Cunning Infiltrator', /[−-]9/);
      await passStackUntil(page, logLine(page, /Kaito, Cunning Infiltrator.*resolves/));
      await playLand(page, 'Swamp');
      await castOnly(page, 'Scenario Tale');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, permanent(page, 'P1', 'Ninja'));
    },
    'show-and-tell-both-players': async (page) => {
      await castOnly(page, 'Show and Tell');
      await passStackUntil(page, searchChoice(page, 'Scenario Titan'));
      await searchChoice(page, 'Scenario Titan').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
      await expect(permanent(page, 'P2', 'Scenario Charm')).toBeVisible();
    },
    'desecration-demon-fed': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(powerToughness(page, 'P1', 'Desecration Demon', '7/7')).toBeVisible();
      await expect(life(page, 'P2')).toHaveText('40');
    },
    'verdurous-gearhulk-splits-counters': async (page) => {
      await castOnly(page, 'Verdurous Gearhulk');
      await passStackUntil(page, page.getByRole('button', { name: /Target Scenario Bear/ }));
      await chooseUpTo(page, ['Scenario Bear', 'Verdurous Gearhulk'], false);
      await page.getByRole('button', { name: '1', exact: true }).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(powerToughness(page, 'P1', 'Verdurous Gearhulk', '7/7')).toBeVisible();
    },
    'guardian-of-faith-phases-team': async (page) => {
      await castOnly(page, 'Guardian of Faith');
      await passStackUntil(page, page.getByRole('button', { name: /Target Scenario Bear/ }));
      await chooseUpTo(page, ['Scenario Bear'], true);
      await passStackUntil(page, hand(page, 'Scenario Sweep').and(actionable(page)));
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Guardian of Faith')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'sunfall-incubates': async (page) => {
      await castOnly(page, 'Sunfall');
      await passStackUntil(page, permanent(page, 'P1', 'Incubator'));
      await expect(permanent(page, 'P1', 'Incubator').locator('.counters')).toHaveText(/3/);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'caller-of-the-claw-after-sweep': async (page) => {
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await castOnly(page, 'Caller of the Claw');
      await passStackUntil(page, stackedTokens(page, 'Bear', 2));
    },
    'unseal-the-necropolis-returns-two': async (page) => {
      await castOnly(page, 'Unseal the Necropolis');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Return'));
      await cardChoice(page, 'Scenario Bear', 'Return').click();
      await cardChoice(page, 'Scenario Ogre', 'Return').click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(hand(page, 'Scenario Bear')).toBeVisible();
    },
    'crypt-incursion-exiles-creatures': async (page) => {
      await castAtSeat(page, 'Crypt Incursion', 'P2');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'excise-the-imperfect-its-controller': async (page) => {
      await castTargeting(page, 'Excise the Imperfect', ['P2', 'Scenario Idol']);
      await passStackUntil(page, permanent(page, 'P2', 'Incubator'));
      await expect(permanent(page, 'P2', 'Incubator').locator('.counters')).toHaveText(/3/);
    },
    'the-spots-portal-bottom': async (page) => {
      await castTargeting(page, "The Spot's Portal", ['P2', 'Scenario Bear']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'goblin-chainwhirler-opponents-only': async (page) => {
      await castOnly(page, 'Goblin Chainwhirler');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Elf')).toBeVisible();
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'scourge-of-fleets-small-toughness': async (page) => {
      await castOnly(page, 'Scourge of Fleets');
      await passStackUntil(page, logLine(page, /Islands you control\. resolves/));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Colossus')).toBeVisible();
    },
    'dire-tactics-no-human': async (page) => {
      await castTargeting(page, 'Dire Tactics', ['P2', 'Scenario Colossus']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '35' }));
      await expect(permanent(page, 'P2', 'Scenario Colossus')).toHaveCount(0);
    },
    'collected-company-two-creatures': async (page) => {
      await castOnly(page, 'Collected Company');
      await passStackUntil(page, searchChoice(page, 'Scenario Bear'));
      await searchChoice(page, 'Scenario Bear').click();
      await searchChoice(page, 'Scenario Ogre').click();
      await passStackUntil(page, page.getByRole('button', { name: 'Keep current order' }));
      await page.getByRole('button', { name: 'Keep current order' }).click();
      await expect(permanent(page, 'P1', 'Scenario Bear')).toBeVisible();
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toBeVisible();
      await expect(permanent(page, 'P1', 'Scenario Titan')).toHaveCount(0);
    },
    'ancestral-blade-arms-a-soldier': async (page) => {
      await castOnly(page, 'Ancestral Blade');
      await passStackUntil(page, powerToughness(page, 'P1', 'Soldier', '2/2'));
    },
    'blood-curdle-menace-counter': async (page) => {
      await castTargeting(page, 'Blood Curdle', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'menace'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'scale-the-heights-second-land': async (page) => {
      await playLand(page, 'Forest');
      await castChoosing(page, 'Scale the Heights', ['Scenario Bear'], false);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(life(page, 'P1')).toHaveText('42');
      await playLand(page, 'Island');
      await expect(permanent(page, 'P1', 'Island')).toBeVisible();
      await expect(hand(page, 'Swamp')).toBeVisible();
    },
    'endless-ranks-of-the-dead-half-rounded-down': async (page) => {
      await passUntil(page, stackedTokens(page, 'Zombie', 2));
    },
    'charmbreaker-devils-random-return': async (page) => {
      await passUntil(page, hand(page, 'Scenario Shock'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'dominus-of-fealty-borrows': async (page) => {
      const ogre = permanent(page, 'P2', 'Scenario Ogre');
      await passUntil(page, ogre.and(page.locator('.targetable')));
      await ogre.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const yes = page.getByRole('button', { name: /^(Yes|Use|Accept)/ });
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Ogre', 'haste'));
    },
    'bleed-dry-exiled-not-dead': async (page) => {
      await castTargeting(page, 'Bleed Dry', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'anger-of-the-gods-later-death': async (page) => {
      await castOnly(page, 'Anger of the Gods');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Titan']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Titan'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Titan')).toHaveCount(0);
    },
    'scarblades-malice-dies-this-turn': async (page) => {
      await castTargeting(page, "Scarblade's Malice", ['P1', 'Scenario Bear']);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'deathtouch'));
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Elf', '2/2'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'duneblast-keep-one': async (page) => {
      await castOnly(page, 'Duneblast');
      const keep = page.getByRole('button', { name: 'Keep Scenario Titan', exact: true });
      await passStackUntil(page, keep);
      await keep.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Titan')).toBeVisible();
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'sleep-stays-tapped': async (page) => {
      await castAtSeat(page, 'Sleep', 'P2');
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Bear'));
      await expect(tapBadge(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'savor-the-moment-no-untap': async (page) => {
      await castOnly(page, 'Savor the Moment');
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(1);
    },
    'permission-denied-noncreature-lock': async (page) => {
      await counterOnStack(page, 'Permission Denied', 'Scenario Study');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Study')).toHaveCount(1);
    },
    'full-flowering-x-is-two': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await castWithX(page, 'Full Flowering', 2);
      const soldier = page.getByRole('button', { name: /Soldier \(1\/1\)/ }).first();
      await passStackUntil(page, soldier);
      await soldier.click();
      await passStackUntil(page, stackedTokens(page, 'Soldier', 3));
    },
    'unwanted-remake-they-manifest': async (page) => {
      await castTargeting(page, 'Unwanted Remake', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Island'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'compulsive-research-discards-a-land': async (page) => {
      await castAtSeat(page, 'Compulsive Research', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Island'));
      await settled(page);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'depopulate-multicolored-draws': async (page) => {
      await castOnly(page, 'Depopulate');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Hybrid'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Swamp')).toHaveCount(0);
    },
    'price-of-progress-per-player': async (page) => {
      await castOnly(page, 'Price of Progress');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(life(page, 'P1')).toHaveText('38');
      await expect(life(page, 'P3')).toHaveText('40');
    },
    'fell-the-mighty-greater-power': async (page) => {
      await castTargeting(page, 'Fell the Mighty', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Titan'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toBeVisible();
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toBeVisible();
    },
    'early-harvest-basics-only': async (page) => {
      await castAtSeat(page, 'Early Harvest', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Early Harvest'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Scenario Grove')).toHaveCount(1);
    },
    'aether-snap-counters-and-tokens': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, permanent(page, 'P1', 'Soldier'));
      await castOnly(page, 'Aether Snap');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Titan', '5/5'));
      await expect(permanent(page, 'P1', 'Soldier')).toHaveCount(0);
    },
    'exponential-growth-x-is-two': async (page) => {
      await castWithXAt(page, 'Exponential Growth', 2, ['P1', 'Scenario Ogre']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '12/3'));
    },
    'unstable-experiment-draw-and-connive': async (page) => {
      await castAtSeat(page, 'Unstable Experiment', 'P2');
      await passStackUntil(page, page.getByRole('button', { name: /Target Scenario Bear/ }));
      await chooseUpTo(page, ['Scenario Bear'], false);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'coronation-of-chaos-goads-both': async (page) => {
      await castChoosing(page, 'Coronation of Chaos', ['Scenario Bear', 'Scenario Ogre'], false);
      await passUntil(page, life(page, 'P3').filter({ hasText: '35' }));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'galvanic-blast-metalcraft': async (page) => {
      await castAtSeat(page, 'Galvanic Blast', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'lunar-insight-different-values': async (page) => {
      await castOnly(page, 'Lunar Insight');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toBeVisible();
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'strategic-betrayal-creature-and-graveyard': async (page) => {
      await castAtSeat(page, 'Strategic Betrayal', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Island'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
    },
    'memory-plunder-from-an-opponent': async (page) => {
      await startCast(page, 'Memory Plunder');
      const study = inZone(page, 'P2', 'Graveyard', 'Scenario Study');
      if (await visibleSoon(study)) await study.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const cast = page.locator('.decision-panel').getByRole('button', { name: /^Cast/ }).first();
      await passStackUntil(page, cast);
      await cast.click();
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(study).toHaveCount(1);
    },
    'eldritch-pact-graveyard-size': async (page) => {
      await castAtSeat(page, 'Eldritch Pact', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'adarkar-valkyrie-steals-the-dead': async (page) => {
      await permanent(page, 'P1', 'Adarkar Valkyrie').click();
      const bear = permanent(page, 'P2', 'Scenario Bear');
      await expect(bear).toHaveClass(/targetable|actionable/);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      // Let the ability resolve before Scenario Doom, which is castable while it waits.
      await passStackUntil(page, page.getByText('empty', { exact: true }));
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'heritage-druid-pays-twice': async (page) => {
      await startCast(page, 'Scenario Titan');
      // Three Elves for the first activation and two for the second; its third is the only one left.
      const elves = ['Heritage Druid', ...Array.from({ length: 4 }, () => 'Scenario Elf')];
      for (const [index, elf] of elves.entries()) {
        // Until the cast is confirmed and asks, a click on the Druid would activate it by hand.
        const question = page.getByText(
          new RegExp(`choose permanent ${(index % 3) + 1} of 3 to tap`),
        );
        const confirm = confirmButton(page);
        // Only the cast itself is confirmed first. Later on, a Confirm with no question is the last
        // answer's button on its way out.
        if (index === 0) await confirm.click();
        await expect(question.first()).toBeVisible({ timeout: 30_000 });
        await permanent(page, 'P1', elf).and(actionable(page)).first().click();
        await confirm.click();
      }
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
      expect(await tappedCopies(page, 'P1', 'Heritage Druid')).toBe(1);
      expect(await tappedCopies(page, 'P1', 'Scenario Elf')).toBe(5);
    },
    'heritage-druid-five-elves-pay-once': async (page) => {
      await expect(hand(page, 'Scenario Titan')).toHaveCount(1);
      await expect(hand(page, 'Scenario Titan')).not.toHaveClass(/actionable/);
      expect(await tappedCopies(page, 'P1', 'Scenario Elf')).toBe(0);
    },
    'nyx-lotus-enters-tapped': async (page) => {
      await startCast(page, 'Nyx Lotus');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Nyx Lotus'));
      expect(await tappedCopies(page, 'P1', 'Nyx Lotus')).toBe(1);
    },
    'nyx-lotus-pays-beside-a-sacrifice': async (page) => {
      await startCast(page, 'Scenario Ogre');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Zealot')).toHaveCount(0);
      expect(await tappedCopies(page, 'P1', 'Nyx Lotus')).toBe(1);
    },
    'nyx-lotus-pays-after-a-permanent-entered': async (page) => {
      await startCast(page, 'Scenario Relic');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await startCast(page, 'Scenario Ogre');
      await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Zealot')).toHaveCount(0);
      expect(await tappedCopies(page, 'P1', 'Nyx Lotus')).toBe(1);
    },
    'nyx-lotus-beside-your-own-animated-lands': async (page) => {
      await expect(hand(page, 'Scenario Colossus')).toHaveCount(1);
      await expect(hand(page, 'Scenario Colossus')).not.toHaveClass(/actionable/);
      await startCast(page, 'Scenario Giant');
      await confirmButton(page).click();
      await expect(page.getByText(/to sacrifice as an activation cost/).first()).toBeVisible();
      await chooseOnBoard(page, 'Swamp');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await expect(permanent(page, 'P1', 'Swamp')).toHaveCount(0);
      expect(await tappedCopies(page, 'P1', 'Nyx Lotus')).toBe(1);
    },
    'nyx-lotus-cannot-pay-four': async (page) => {
      await expect(hand(page, 'Scenario Giant')).toHaveCount(1);
      await expect(hand(page, 'Scenario Giant')).not.toHaveClass(/actionable/);
      await expect(permanent(page, 'P1', 'Scenario Zealot')).toHaveCount(1);
      expect(await tappedCopies(page, 'P1', 'Nyx Lotus')).toBe(0);
    },
    'pernicious-deed-x-two': async (page) => {
      await activateWithX(page, 'Pernicious Deed', 2);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Pernicious Deed'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Gem'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'pernicious-deed-x-zero': async (page) => {
      await castOnly(page, 'Pernicious Deed');
      await passStackUntil(page, permanent(page, 'P1', 'Pernicious Deed'));
      await activateOnly(page, 'Pernicious Deed');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Pernicious Deed'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'the-mycosynth-gardens-copies-x-two': async (page) => {
      // The mana value 3 Idol is out of reach, so X = 2 is the only choice and isn't asked for.
      const gardens = permanent(page, 'P1', 'The Mycosynth Gardens').first();
      await passUntil(page, gardens.and(actionable(page)));
      await gardens.click();
      await permanent(page, 'P1', 'Scenario Gem').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /The Mycosynth Gardens.*resolves/));
      await expect(permanent(page, 'P1', 'The Mycosynth Gardens')).toHaveCount(0);
      expect(await copies(page, 'P1', 'Scenario Gem')).toBe(2);
    },
    'the-mycosynth-gardens-makes-mana': async (page) => {
      await playLand(page, 'The Mycosynth Gardens');
      await castOnly(page, 'Scenario Knight');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Knight'));
      expect(await tappedCopies(page, 'P1', 'The Mycosynth Gardens')).toBe(1);
      expect(await tappedCopies(page, 'P1', 'Forest')).toBe(1);
    },
    'drix-fatemaker-warped-and-exiled': async (page) => {
      await startCastMode(page, 'Drix Fatemaker', /warp/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Drix Fatemaker'));
      await permanent(page, 'P1', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await attack(page, []);
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Drix Fatemaker'));
      await expect(permanent(page, 'P1', 'Drix Fatemaker')).toHaveCount(0);
    },
    'drix-fatemaker-cast-normally': async (page) => {
      await startCastMode(page, 'Drix Fatemaker', /^(?!.*warp)/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Drix Fatemaker'));
      await permanent(page, 'P1', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'trample')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Drix Fatemaker', 'trample')).toHaveCount(0);
    },
    'electros-bolt-discarded-then-cast': async (page) => {
      await castOnly(page, 'Scenario Chore');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      const bolt = graveyardThumb(page, "Electro's Bolt");
      await passUntil(page, bolt.and(actionable(page)));
      await bolt.click();
      await permanent(page, 'P2', 'Scenario Ogre').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
    },
    'electros-bolt-from-hand': async (page) => {
      await castTargeting(page, "Electro's Bolt", ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
    },
    'oscorp-industries-from-the-graveyard': async (page) => {
      await castOnly(page, 'Scenario Chore');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await castFromGraveyard(page, 'Oscorp Industries');
      await passStackUntil(page, permanent(page, 'P1', 'Oscorp Industries'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      expect(await tappedCopies(page, 'P1', 'Oscorp Industries')).toBe(1);
    },
    'oscorp-industries-from-hand': async (page) => {
      await playLand(page, 'Oscorp Industries');
      await castOnly(page, 'Scenario Rat');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Rat'));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'merciless-harlequin-after-an-assassin-hits': async (page) => {
      await attack(page, [['Scenario Cutter', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await startCastMode(page, 'Merciless Harlequin', /freerunning/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Merciless Harlequin'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'merciless-harlequin-before-combat': async (page) => {
      await castOnly(page, 'Merciless Harlequin');
      await passStackUntil(page, permanent(page, 'P1', 'Merciless Harlequin'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'spider-man-web-slinger-returns-the-bear': async (page) => {
      await startCastMode(page, 'Spider-Man, Web-Slinger', /web-slinging/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Spider-Man, Web-Slinger'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Rat')).toHaveCount(1);
    },
    'spider-man-web-slinger-picks-one': async (page) => {
      await startCastMode(page, 'Spider-Man, Web-Slinger', /web-slinging/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await panelPick(page, 'Scenario Rat').click();
      await passStackUntil(page, permanent(page, 'P1', 'Spider-Man, Web-Slinger'));
      await expect(hand(page, 'Scenario Rat')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'oroku-saki-shredder-rising-sneaks-in': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await startCastMode(page, 'Oroku Saki, Shredder Rising', /sneak/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Oroku Saki, Shredder Rising'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'oroku-saki-shredder-rising-cast-normally': async (page) => {
      await castOnly(page, 'Oroku Saki, Shredder Rising');
      await passStackUntil(page, permanent(page, 'P1', 'Oroku Saki, Shredder Rising'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'undying-evil-returns-the-bear': async (page) => {
      await castTargeting(page, 'Undying Evil', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Undying Evil'));
      await castTargeting(page, 'Scenario Zap', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Zap'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(permanent(page, 'P1', 'Scenario Bear').locator('.counters')).toContainText(
        '+1/+1',
      );
    },
    'undying-evil-with-a-counter': async (page) => {
      await castTargeting(page, 'Undying Evil', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Undying Evil'));
      await castTargeting(page, 'Scenario Zap', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'haunted-fengraf-returns-a-creature': async (page) => {
      await activateNamed(page, 'Haunted Fengraf', /at random/);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Haunted Fengraf'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Trinket'));
    },
    'haunted-fengraf-makes-mana': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Haunted Fengraf')).toHaveCount(1);
    },
    'mishras-bauble-looks-then-draws': async (page) => {
      await activateAtPlayer(page, "Mishra's Bauble", 'P2');
      await passStackUntil(page, logLine(page, /looks at the top card of .*library/));
      await expect(libraryTop(page, 'Mountain')).toBeVisible();
      await passUntil(page, hand(page, 'Island'));
    },
    'mishras-bauble-no-draw-yet': async (page) => {
      await activateAtPlayer(page, "Mishra's Bauble", 'P1');
      await passStackUntil(page, logLine(page, /looks at the top card of .*library/));
      await expect(libraryTop(page, 'Island')).toBeVisible();
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'weaver-of-harmony-copies-the-fount': async (page) => {
      await activateOnly(page, 'Scenario Fount');
      await activateAtStack(page, 'Weaver of Harmony', /Copy target/, /You gain 3 life/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
      await expect(tapBadge(page, 'P1', 'Weaver of Harmony')).toHaveCount(1);
    },
    'weaver-of-harmony-pumps-enchantment-creatures': async (page) => {
      await castOnly(page, 'Weaver of Harmony');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Shade', '2/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Weaver of Harmony', '2/2'));
    },
    'wand-of-the-worldsoul-convokes': async (page) => {
      await activateNamed(page, 'Wand of the Worldsoul', /convoke/);
      await passStackUntil(page, logLine(page, /next spell they cast this turn has convoke/));
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Rat')).toHaveCount(1);
    },
    'wand-of-the-worldsoul-enters-tapped': async (page) => {
      await castOnly(page, 'Wand of the Worldsoul');
      await passStackUntil(page, permanent(page, 'P1', 'Wand of the Worldsoul'));
      await expect(tapBadge(page, 'P1', 'Wand of the Worldsoul')).toHaveCount(1);
    },
    'pariah-takes-the-damage': async (page) => {
      await castTargeting(page, 'Pariah', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Pariah'));
      await castAtSeat(page, 'Scenario Flare', 'P1');
      await passStackUntil(
        page,
        logLine(page, /3 damage from Scenario Flare to .* is dealt to Scenario Ogre instead/),
      );
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'pariah-the-creature-dies': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Pariah'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'stonehewer-giant-arms-the-bear': async (page) => {
      await activateNamed(page, 'Stonehewer Giant', /Search your library/);
      await passStackUntil(page, searchChoice(page, 'Scenario Blade'));
      await searchChoice(page, 'Scenario Blade').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Attach'));
      await cardChoice(page, 'Scenario Bear', 'Attach').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Stonehewer Giant', '4/4'));
    },
    'stonehewer-giant-vigilance': async (page) => {
      await attack(page, [['Stonehewer Giant', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(tapBadge(page, 'P1', 'Stonehewer Giant')).toHaveCount(0);
    },
    'brazen-borrower-flash-block': async (page) => {
      await castOnly(page, 'Brazen Borrower // Petty Theft');
      await passStackUntil(page, permanent(page, 'P1', 'Brazen Borrower // Petty Theft'));
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Brazen Borrower' })
        .getByRole('button', { name: /Scenario Wisp/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Wisp'));
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'brazen-borrower-cant-block-the-bear': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await expect(permanent(page, 'P1', 'Brazen Borrower // Petty Theft')).toHaveCount(1);
    },
    'cloakwood-hermit-after-a-death': async (page) => {
      await castTargeting(page, 'Scenario Rite', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await attack(page, []);
      await passUntil(page, permanent(page, 'P1', 'Squirrel').first());
      expect(await copies(page, 'P1', 'Squirrel')).toBe(2);
      expect(await tappedCopies(page, 'P1', 'Squirrel')).toBe(2);
    },
    'cloakwood-hermit-no-death': async (page) => {
      await attack(page, []);
      await passUntil(page, logLine(page, /game over/i));
      await expect(permanent(page, 'P1', 'Squirrel')).toHaveCount(0);
    },
    'nezahal-primal-tide-blinks-tapped': async (page) => {
      await activateOnly(page, 'Nezahal, Primal Tide');
      for (let discarded = 0; discarded < 2; discarded += 1) {
        const island = cardChoice(page, 'Island', 'Discard').first();
        await passStackUntil(page, island);
        await island.click();
      }
      await passStackUntil(page, logLine(page, /Nezahal, Primal Tide is exiled by/));
      await passUntil(page, permanent(page, 'P1', 'Nezahal, Primal Tide'));
      await expect(tapBadge(page, 'P1', 'Nezahal, Primal Tide')).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'nezahal-primal-tide-draws': async (page) => {
      await passUntil(page, hand(page, 'Island'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '43' }));
    },
    'nezahal-primal-tide-cant-be-countered': async (page) => {
      await castOnly(page, 'Nezahal, Primal Tide');
      await passStackUntil(page, permanent(page, 'P1', 'Nezahal, Primal Tide'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Denial'));
    },
    'all-fates-scroll-counts-names': async (page) => {
      const scroll = permanent(page, 'P1', 'All-Fates Scroll').first();
      await passUntil(page, scroll.and(actionable(page)));
      // The middle of the tile is its mana buttons.
      await scroll.click({ position: { x: 12, y: 8 } });
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'All-Fates Scroll'));
      await passStackUntil(page, hand(page, 'Forest').first());
      await expect(logLines(page, /draws Forest/)).toHaveCount(3);
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'all-fates-scroll-makes-mana': async (page) => {
      await castOnly(page, 'Scenario Knight');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Knight'));
      await expect(tapBadge(page, 'P1', 'All-Fates Scroll')).toHaveCount(1);
    },
    'machine-gods-effigy-is-not-a-creature': async (page) => {
      await castOnly(page, "Machine God's Effigy");
      await enterAsCopy(page, 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'machine-gods-effigy-copies-nothing': async (page) => {
      await castOnly(page, "Machine God's Effigy");
      await passStackUntil(page, permanent(page, 'P1', "Machine God's Effigy"));
      await castOnly(page, 'Scenario Peek');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(tapBadge(page, 'P1', "Machine God's Effigy")).toHaveCount(1);
    },
    'flesh-duplicate-gains-vanishing': async (page) => {
      await castOnly(page, 'Flesh Duplicate');
      await enterAsCopy(page, 'Scenario Ogre');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '4/4'));
      await expect(permanent(page, 'P1', 'Scenario Ogre').locator('.counters')).toContainText(
        'time×3',
      );
    },
    'flesh-duplicate-keeps-its-own-vanishing': async (page) => {
      await castOnly(page, 'Flesh Duplicate');
      await enterAsCopy(page, 'Scenario Fader');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Fader', '3/3'));
      await expect(permanent(page, 'P1', 'Scenario Fader').locator('.counters')).toContainText(
        'time×2',
      );
    },
    'wall-of-stolen-identity-holds-the-original': async (page) => {
      await castOnly(page, 'Wall of Stolen Identity');
      await enterAsCopy(page, 'Scenario Ogre');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '4/4'));
      await expect(
        permanent(page, 'P1', 'Scenario Ogre').locator('.keywords[title*="defender" i]'),
      ).toHaveCount(1);
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Ogre'));
      await passUntil(page, logLine(page, /game over/i));
      await expect(tapBadge(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'wall-of-stolen-identity-lets-go': async (page) => {
      await castOnly(page, 'Wall of Stolen Identity');
      await enterAsCopy(page, 'Scenario Ogre');
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Ogre'));
      await castTargeting(page, 'Scenario Rite', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Wall of Stolen Identity'));
      await passUntil(page, logLine(page, /game over/i));
      await expect(tapBadge(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
    },
    'activated-sleeper-copies-the-dead': async (page) => {
      await activateOnly(page, 'Scenario Martyr');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await castOnly(page, 'Activated Sleeper');
      await enterAsCopy(page, 'Scenario Martyr');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Martyr', '2/2'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Martyr'));
    },
    'activated-sleeper-ignores-old-cards': async (page) => {
      await castOnly(page, 'Activated Sleeper');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Activated Sleeper'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'hall-of-echoes-doubles-a-legend': async (page) => {
      await activateAtPermanent(page, 'Hall of Echoes', /copy/, ['P1', 'Scenario Captain']);
      await passStackUntil(page, logLine(page, /becomes a copy/));
      await expect(permanent(page, 'P1', 'Hall of Echoes')).toHaveCount(0);
      expect(await copies(page, 'P1', 'Scenario Captain')).toBe(2);
    },
    'hall-of-echoes-ends-with-the-turn': async (page) => {
      await activateAtPermanent(page, 'Hall of Echoes', /copy/, ['P1', 'Scenario Captain']);
      await passStackUntil(page, logLine(page, /becomes a copy/));
      await passUntil(page, logLine(page, /game over/i));
      await expect(permanent(page, 'P1', 'Hall of Echoes')).toHaveCount(1);
      expect(await copies(page, 'P1', 'Scenario Captain')).toBe(1);
    },
    'hall-of-echoes-makes-mana': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Hall of Echoes')).toHaveCount(1);
    },
    'giant-ox-crews-with-toughness': async (page) => {
      await activateNamed(page, 'Scenario Barge', /Crew 6/);
      const stop = page.getByRole('button', { name: /Stop tapping/ });
      if (await visibleSoon(stop)) await stop.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Barge', '5/5'));
      await attack(page, [['Scenario Barge', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(tapBadge(page, 'P1', 'Giant Ox')).toHaveCount(1);
    },
    'giant-ox-crews-with-help': async (page) => {
      await activateNamed(page, 'Scenario Ark', /Crew 7/);
      await chooseOnBoard(page, 'Giant Ox');
      const stop = page.getByRole('button', { name: /Stop tapping/ });
      if (await visibleSoon(stop)) await stop.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ark', '5/5'));
      await attack(page, [['Scenario Ark', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(tapBadge(page, 'P1', 'Giant Ox')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Rat')).toHaveCount(1);
    },
    'reckoner-bankbuster-draws': async (page) => {
      await castOnly(page, 'Reckoner Bankbuster');
      await passStackUntil(page, permanent(page, 'P1', 'Reckoner Bankbuster'));
      await activateNamed(page, 'Reckoner Bankbuster', /Draw/i);
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Reckoner Bankbuster').locator('.counters')).toContainText(
        'charge×2',
      );
      await expect(permanent(page, 'P1', 'Pilot')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'reckoner-bankbuster-last-counter': async (page) => {
      await activateNamed(page, 'Reckoner Bankbuster', /Draw/i);
      await passStackUntil(page, permanent(page, 'P1', 'Pilot'));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(1);
      await activateNamed(page, 'Scenario Skiff', /Crew 3/);
      const stop = page.getByRole('button', { name: /Stop tapping/ });
      if (await visibleSoon(stop)) await stop.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Skiff', '2/2'));
      await attack(page, [['Scenario Skiff', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(tapBadge(page, 'P1', 'Pilot')).toHaveCount(1);
    },
    'reckoner-bankbuster-crewed': async (page) => {
      await activateNamed(page, 'Reckoner Bankbuster', /Crew 3/);
      const stop = page.getByRole('button', { name: /Stop tapping/ });
      if (await visibleSoon(stop)) await stop.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Reckoner Bankbuster', '4/4'));
      await attack(page, [['Reckoner Bankbuster', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'glorybringer-exerted': async (page) => {
      await castOnly(page, 'Glorybringer');
      await passStackUntil(page, permanent(page, 'P1', 'Glorybringer'));
      await attack(page, [['Glorybringer', 'P2']]);
      await passStackUntil(page, page.getByRole('button', { name: /^Exert/ }).first());
      await page
        .getByRole('button', { name: /^Exert/ })
        .first()
        .click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'glorybringer-stays-tapped': async (page) => {
      await attack(page, [['Glorybringer', 'P2']]);
      await passStackUntil(page, page.getByRole('button', { name: /^Exert/ }).first());
      await page
        .getByRole('button', { name: /^Exert/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passUntil(page, logLine(page, /game over/i));
      await expect(tapBadge(page, 'P1', 'Glorybringer')).toHaveCount(1);
    },
    'glorybringer-not-exerted': async (page) => {
      await attack(page, [['Glorybringer', 'P2']]);
      await passStackUntil(page, page.getByRole('button', { name: /Don.t exert/ }).first());
      await page
        .getByRole('button', { name: /Don.t exert/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passUntil(page, logLine(page, /game over/i));
      await expect(tapBadge(page, 'P1', 'Glorybringer')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'arena-of-glory-gives-haste': async (page) => {
      await castOnly(page, 'Scenario Imp');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Imp'));
      await attack(page, [['Scenario Imp', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(tapBadge(page, 'P1', 'Arena of Glory')).toHaveCount(1);
    },
    'arena-of-glory-enters-tapped': async (page) => {
      await playLand(page, 'Arena of Glory');
      await passStackUntil(page, permanent(page, 'P1', 'Arena of Glory'));
      await expect(tapBadge(page, 'P1', 'Arena of Glory')).toHaveCount(1);
    },
    'arena-of-glory-taps-for-red': async (page) => {
      await playLand(page, 'Arena of Glory');
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(tapBadge(page, 'P1', 'Arena of Glory')).toHaveCount(1);
    },
    'lizard-blades-attach': async (page) => {
      await activateAtPermanent(page, 'Lizard Blades', /attach/i, ['P1', 'Scenario Bear']);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.keywords[title*="double strike" i]'),
      );
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'lizard-blades-not-a-creature': async (page) => {
      await activateAtPermanent(page, 'Lizard Blades', /attach/i, ['P1', 'Scenario Bear']);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.keywords[title*="double strike" i]'),
      );
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Lizard Blades', '1/1'));
    },
    'lizard-blades-unattach': async (page) => {
      await activateAtPermanent(page, 'Lizard Blades', /attach/i, ['P1', 'Scenario Bear']);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.keywords[title*="double strike" i]'),
      );
      await activateNamed(page, 'Lizard Blades', /unattach/i);
      await passStackUntil(page, powerToughness(page, 'P1', 'Lizard Blades', '1/1'));
      await attack(page, [['Lizard Blades', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'overlord-of-the-mistmoors-impending': async (page) => {
      await startCastMode(page, 'Overlord of the Mistmoors', /impending/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Overlord of the Mistmoors'));
      await passStackUntil(page, permanent(page, 'P1', 'Insect').first());
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Sweep'));
      await expect(permanent(page, 'P1', 'Insect')).toHaveCount(0);
      await expect(
        permanent(page, 'P1', 'Overlord of the Mistmoors').locator('.counters'),
      ).toContainText('time×4');
    },
    'overlord-of-the-mistmoors-counts-down': async (page) => {
      await startCastMode(page, 'Overlord of the Mistmoors', /impending/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Overlord of the Mistmoors'));
      await passUntil(
        page,
        permanent(page, 'P1', 'Overlord of the Mistmoors')
          .locator('.counters')
          .filter({ hasText: 'time×3' }),
      );
      expect(await copies(page, 'P1', 'Insect')).toBe(2);
    },
    'overlord-of-the-mistmoors-full-price': async (page) => {
      await startCastMode(page, 'Overlord of the Mistmoors', /^(?!.*impending)/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Overlord of the Mistmoors', '6/6'));
      await passStackUntil(page, permanent(page, 'P1', 'Insect').first());
      expect(await copies(page, 'P1', 'Insect')).toBe(2);
    },
    'slickshot-show-off-plotted': async (page) => {
      await startCastMode(page, 'Slickshot Show-Off', /plot/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Slickshot Show-Off'));
      await castExiled(page, 'Slickshot Show-Off');
      await passStackUntil(page, permanent(page, 'P1', 'Slickshot Show-Off'));
    },
    'slickshot-show-off-grows': async (page) => {
      await startCastMode(page, 'Slickshot Show-Off', /^(?!.*plot)/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Slickshot Show-Off'));
      await castOnly(page, 'Scenario Tale');
      await passStackUntil(page, powerToughness(page, 'P1', 'Slickshot Show-Off', '3/2'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await attack(page, [['Slickshot Show-Off', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'tectonic-reformation-cycles-a-land': async (page) => {
      await cycleCard(page, 'Forest');
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Forest'));
      await expect(tapBadge(page, 'P1', 'Mountain')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    'tectonic-reformation-cycles-itself': async (page) => {
      await cycleCard(page, 'Tectonic Reformation');
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Tectonic Reformation'));
    },
    'dregscape-sliver-unearths-another': async (page) => {
      await castFromGraveyard(page, 'Scenario Sliver');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Sliver'));
      await attack(page, [['Scenario Sliver', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Sliver'));
    },
    'dregscape-sliver-unearths-itself': async (page) => {
      await castFromGraveyard(page, 'Dregscape Sliver');
      await passStackUntil(page, permanent(page, 'P1', 'Dregscape Sliver'));
      await attack(page, [['Dregscape Sliver', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Dregscape Sliver'));
    },
    'deeproot-historian-retrace': async (page) => {
      await castFromGraveyard(page, 'Scenario Diver');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Diver'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Forest'));
    },
    'return-the-past-flashback': async (page) => {
      await castFromGraveyard(page, 'Scenario Tale');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Tale'));
    },
    'young-deathclaws-scavenge': async (page) => {
      await graveyardThumb(page, 'Scenario Beast').click();
      await permanent(page, 'P1', 'Young Deathclaws').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Young Deathclaws', '7/5'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Beast'));
    },
    'young-deathclaws-menace': async (page) => {
      await attack(page, [['Young Deathclaws', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'ob-nixilis-reignited-plus': async (page) => {
      await activateNamed(page, 'Ob Nixilis Reignited', /draw a card/i);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, hand(page, 'Island'));
      await expect(
        permanent(page, 'P1', 'Ob Nixilis Reignited').locator('.counters'),
      ).toContainText('loyalty×6');
    },
    'ob-nixilis-reignited-minus': async (page) => {
      await activateAtPermanent(page, 'Ob Nixilis Reignited', /Destroy/, ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(
        permanent(page, 'P1', 'Ob Nixilis Reignited').locator('.counters'),
      ).toContainText('loyalty×2');
    },
    'ob-nixilis-reignited-emblem': async (page) => {
      await permanent(page, 'P1', 'Ob Nixilis Reignited').first().click();
      await page
        .locator('.source-actions')
        .getByRole('button', { name: /emblem/ })
        .first()
        .click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await expect(
        permanent(page, 'P1', 'Ob Nixilis Reignited').locator('.counters'),
      ).toContainText('loyalty×1');
      await castOnly(page, 'Scenario Peek');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'yue-the-moon-spirit-waterbends': async (page) => {
      await activateOnly(page, 'Yue, the Moon Spirit');
      await passStackUntil(page, cardChoice(page, 'Scenario Boon', 'Cast for free'));
      await cardChoice(page, 'Scenario Boon', 'Cast for free').click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '47' }));
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Trinket')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Yue, the Moon Spirit')).toHaveCount(1);
    },
    'yue-the-moon-spirit-attacks': async (page) => {
      await attack(page, [['Yue, the Moon Spirit', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(tapBadge(page, 'P1', 'Yue, the Moon Spirit')).toHaveCount(0);
    },
    'heirloom-epic-taps-creatures': async (page) => {
      await activateOnly(page, 'Heirloom Epic');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'waterbending-lesson-pays': async (page) => {
      await castOnly(page, 'Waterbending Lesson');
      await passStackUntil(page, page.getByRole('button', { name: /^(Pay|Waterbend)/ }).first());
      await page
        .getByRole('button', { name: /^(Pay|Waterbend)/ })
        .first()
        .click();
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Trinket')).toHaveCount(1);
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'waterbending-lesson-discards': async (page) => {
      await castOnly(page, 'Waterbending Lesson');
      await passStackUntil(page, panelPick(page, 'Swamp'));
      await panelPick(page, 'Swamp').click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Swamp'));
      await expect(hand(page, 'Forest')).toHaveCount(1);
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'necrotic-ooze-uses-a-dead-creature': async (page) => {
      await activateOnly(page, 'Necrotic Ooze');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(tapBadge(page, 'P1', 'Necrotic Ooze')).toHaveCount(1);
    },
    'marvin-murderous-mimic-copies-abilities': async (page) => {
      await activateOnly(page, 'Marvin, Murderous Mimic');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await activateOnly(page, 'Scenario Healer');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
      await expect(tapBadge(page, 'P1', 'Scenario Healer')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Marvin, Murderous Mimic')).toHaveCount(1);
    },
    'mycoloth-devours-two': async (page) => {
      await castOnly(page, 'Mycoloth');
      await passStackUntil(page, panelPick(page, 'Scenario Bear'));
      await panelPick(page, 'Scenario Bear').click();
      await passStackUntil(page, panelPick(page, 'Scenario Rat'));
      await panelPick(page, 'Scenario Rat').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Mycoloth', '8/8'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'mycoloth-devours-nothing': async (page) => {
      await castOnly(page, 'Mycoloth');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^(Done|Sacrifice no)/ }).first(),
      );
      await page
        .getByRole('button', { name: /^(Done|Sacrifice no)/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Mycoloth', '4/4'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'mycoloth-makes-saprolings': async (page) => {
      await attack(page, []);
      await passUntil(page, permanent(page, 'P1', 'Saproling').first());
      expect(await copies(page, 'P1', 'Saproling')).toBe(2);
    },
    'thrumming-hivepool-affinity': async (page) => {
      await castOnly(page, 'Thrumming Hivepool');
      await passStackUntil(page, permanent(page, 'P1', 'Thrumming Hivepool'));
      await expect(keyword(page, 'P1', 'Scenario Sliver', 'double strike')).toHaveCount(1);
      await attack(page, [['Scenario Sliver', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'thrumming-hivepool-upkeep': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Sliver').first());
      expect(await copies(page, 'P1', 'Sliver')).toBe(2);
    },
    'mycosynth-golem-gives-affinity': async (page) => {
      await castOnly(page, 'Scenario Robot');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Robot'));
      expect(await tappedCopies(page, 'P1', 'Mountain')).toBe(2);
    },
    'mycosynth-golem-own-affinity': async (page) => {
      await castOnly(page, 'Mycosynth Golem');
      await passStackUntil(page, powerToughness(page, 'P1', 'Mycosynth Golem', '4/5'));
      expect(await tappedCopies(page, 'P1', 'Mountain')).toBe(9);
    },
    'haruspex-pays-with-counters': async (page) => {
      await castOnly(page, 'Scenario Titan');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
      await expect(tapBadge(page, 'P1', 'Haruspex')).toHaveCount(1);
      await passStackUntil(page, powerToughness(page, 'P1', 'Haruspex', '2/2'));
    },
    'haruspex-grows': async (page) => {
      await castTargeting(page, 'Scenario Rite', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Haruspex', '3/3'));
    },
    'tempt-with-vengeance-one-accepts': async (page) => {
      await castWithX(page, 'Tempt with Vengeance', 2);
      await passStackUntil(page, stackedTokens(page, 'Elemental', 4));
      await expect(permanent(page, 'P2', 'Elemental')).toBeVisible();
      await expect(permanent(page, 'P3', 'Elemental')).toHaveCount(0);
    },
    'perforating-artist-three-ways': async (page) => {
      await attack(page, [['Perforating Artist', 'P4']]);
      await passUntil(page, life(page, 'P4').filter({ hasText: '34' }));
      await expect(life(page, 'P2')).toHaveText('40');
      await expect(life(page, 'P3')).toHaveText('40');
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P3', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'browbeat-nobody-pays': async (page) => {
      await castAtSeat(page, 'Browbeat', 'P1');
      await decide(page, 'Decline');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toBeVisible();
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'slaughter-the-strong-total-power-four': async (page) => {
      await castOnly(page, 'Slaughter the Strong');
      for (const kept of [0, 2]) {
        const total = page.getByText(new RegExp(`\\(${kept} so far\\)`)).first();
        await passStackUntil(page, total);
        await page
          .getByRole('button', { name: /Keep Scenario Bear/ })
          .first()
          .click();
      }
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Titan'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'harsh-mercy-types-saved': async (page) => {
      await castOnly(page, 'Harsh Mercy');
      await decide(page, 'Bear');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ghoul'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
    },
    'peer-pressure-steals-the-type': async (page) => {
      await castOnly(page, 'Peer Pressure');
      await decide(page, 'Bear');
      // The stolen one stands apart from P1's own pair.
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear').nth(1));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'extinction-event-odd': async (page) => {
      await castOnly(page, 'Extinction Event');
      await decide(page, 'Odd');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Titan'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Ghoul')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Mammoth')).toBeVisible();
    },
    'brought-back-died-this-turn': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await castChoosing(page, 'Brought Back', ['Scenario Bear'], false);
      await passStackUntil(page, tapBadge(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'consuming-tide-keep-one-each': async (page) => {
      await castOnly(page, 'Consuming Tide');
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Relic')).toHaveCount(0);
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'desertion-steals-a-creature': async (page) => {
      await counterOnStack(page, 'Desertion', 'Scenario Sprite');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Sprite'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Sprite')).toHaveCount(0);
    },
    'breakthrough-keeps-x': async (page) => {
      await castWithX(page, 'Breakthrough', 1);
      await decide(page, 'Keep Scenario Bear');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mountain'));
      await expect(hand(page, 'Scenario Bear')).toBeVisible();
      await expect(hand(page, 'Swamp')).toHaveCount(0);
    },
    'valduk-keeper-of-the-flame-two-equipment': async (page) => {
      const declare = page.getByRole('button', { name: /Declare attackers/ });
      await passUntil(page, declare);
      await expect(stackedTokens(page, 'Elemental', 2)).toBeVisible();
      await declare.click();
      const rows = page.locator('.combat-assignment-row');
      for (let row = 0; row < 3; row++)
        await rows.nth(row).getByRole('button', { name: 'P2' }).click();
      await page.getByRole('button', { name: 'Confirm attacks' }).click();
      await passUntil(page, gameOver(page));
      await expect(life(page, 'P2')).toHaveText('29');
      await expect(permanent(page, 'P1', 'Elemental')).toHaveCount(0);
    },
    'canopy-gargantuan-own-toughness': async (page) => {
      await passUntil(page, gameOver(page));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '4/4')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '6/6')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Canopy Gargantuan', '7/7')).toHaveCount(1);
    },
    'baneful-omen-reveals-five': async (page) => {
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(life(page, 'P4')).toHaveText('35');
      await expect(life(page, 'P1')).toHaveText('40');
    },
    'cruel-reality-cannot-sacrifice': async (page) => {
      await castAtSeat(page, 'Cruel Reality', 'P2');
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'otterball-antics-from-the-graveyard': async (page) => {
      await castFromGraveyard(page, 'Otterball Antics');
      await passStackUntil(page, powerToughness(page, 'P1', 'Otter', '2/2'));
      await expect(inZone(page, 'P1', 'Exile', 'Otterball Antics')).toHaveCount(1);
    },
    'priest-of-the-blessed-graf-two-opponents': async (page) => {
      await passUntil(page, stackedTokens(page, 'Spirit', 2));
    },
    'feed-the-pack-three-wolves': async (page) => {
      const yes = page.getByRole('button', { name: 'Yes', exact: true });
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, stackedTokens(page, 'Wolf', 3));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'enter-the-infinite-no-maximum': async (page) => {
      await castOnly(page, 'Enter the Infinite');
      const back = cardChoice(page, 'Scenario Bear', 'Put on top');
      await passStackUntil(page, back);
      await back.click();
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
      // Far more than seven: nothing was discarded at the cleanup step.
      await expect(page.getByText(/^Your hand [123]\d$/i).first()).toBeVisible();
    },
    'kwain-itinerant-meddler-some-draw': async (page) => {
      await activateOnly(page, 'Kwain, Itinerant Meddler');
      await passStackUntil(page, page.getByRole('button', { name: /^Draw/ }).first());
      await page.getByRole('button', { name: /^Draw/ }).first().click();
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'stonespeaker-crystal-two-graveyards': async (page) => {
      await activateChoosing(page, 'Stonespeaker Crystal', ['P1', 'P2'], true);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'stonespeaker-crystal-mana': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Stonespeaker Crystal')).toHaveCount(1);
    },
    'heartless-hidetsugu-halves': async (page) => {
      await activateOnly(page, 'Heartless Hidetsugu');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '4' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '20' }));
    },
    'grove-of-the-burnwillows-colored': async (page) => {
      await castOnly(page, 'Scenario Archer');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Archer'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '41' }));
    },
    'grove-of-the-burnwillows-colorless': async (page) => {
      await castOnly(page, 'Scenario Gizmo');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gizmo'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'ensnaring-bridge-small-attacker': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'aether-vial-exact-mana-value': async (page) => {
      await activateOnly(page, 'Aether Vial');
      await passStackUntil(page, page.getByRole('button', { name: 'Put none of them' }));
      await hand(page, 'Scenario Cub').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
    },
    'aether-vial-upkeep': async (page) => {
      await passUntil(page, page.getByRole('button', { name: /^(Yes|Use|Put)/ }).first());
      await page
        .getByRole('button', { name: /^(Yes|Use|Put)/ })
        .first()
        .click();
      await passUntil(
        page,
        permanent(page, 'P1', 'Aether Vial').locator('.counters').filter({ hasText: 'charge' }),
      );
    },
    'mausoleum-wanderer-counters': async (page) => {
      await activateAtStack(page, 'Mausoleum Wanderer', /[Cc]ounter/, /Scenario Tale/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Tale'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mausoleum Wanderer'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'mausoleum-wanderer-grows': async (page) => {
      await castOnly(page, 'Scenario Wisp');
      await passStackUntil(page, powerToughness(page, 'P1', 'Mausoleum Wanderer', '2/2'));
      await attack(page, [['Mausoleum Wanderer', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'door-to-nothingness-ends-a-player': async (page) => {
      await activateAtPlayer(page, 'Door to Nothingness', 'P2');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Door to Nothingness'));
      await passStackUntil(page, logLine(page, /P2.*(loses the game|lost)/).first());
    },
    'door-to-nothingness-enters-tapped': async (page) => {
      await castOnly(page, 'Door to Nothingness');
      await passStackUntil(page, permanent(page, 'P1', 'Door to Nothingness'));
      await expect(tapBadge(page, 'P1', 'Door to Nothingness')).toHaveCount(1);
    },
    'erratic-portal-returns': async (page) => {
      await activateAtPermanent(page, 'Erratic Portal', /Return/, ['P2', 'Scenario Bear']);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'erratic-portal-paid': async (page) => {
      await activateAtPermanent(page, 'Erratic Portal', /Return/, ['P2', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
      await expect(tapBadge(page, 'P2', 'Forest')).toHaveCount(1);
    },
    'vampire-nocturnus-black-card': async (page) => {
      await passStackUntil(page, powerToughness(page, 'P1', 'Vampire Nocturnus', '5/4'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Fledgling', '4/3'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
      await expect(keyword(page, 'P1', 'Scenario Fledgling', 'flying')).toHaveCount(1);
      await expect(libraryTop(page, 'Scenario Fledgling')).toBeVisible();
    },
    'vampire-nocturnus-land-on-top': async (page) => {
      await passStackUntil(page, powerToughness(page, 'P1', 'Vampire Nocturnus', '3/3'));
      await expect(keyword(page, 'P1', 'Vampire Nocturnus', 'flying')).toHaveCount(0);
    },
    'temur-sabertooth-survives': async (page) => {
      await activateOnly(page, 'Temur Sabertooth');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Return'));
      await cardChoice(page, 'Scenario Bear', 'Return').click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Temur Sabertooth'));
    },
    'ominous-cemetery-shuffles-away': async (page) => {
      await activateAtPermanent(page, 'Ominous Cemetery', /shuffles/, ['P2', 'Scenario Bear']);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Ominous Cemetery'));
    },
    'ominous-cemetery-mana': async (page) => {
      await castOnly(page, 'Scenario Gizmo');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gizmo'));
      await expect(tapBadge(page, 'P1', 'Ominous Cemetery')).toHaveCount(1);
    },
    'scrabbling-claws-player-chooses': async (page) => {
      await activateAtPlayer(page, 'Scrabbling Claws', 'P2');
      await passStackUntil(
        page,
        page.locator('.opponent[data-seat="P2"]').getByRole('button', { name: /Exile 1/ }),
      );
      await expect(tapBadge(page, 'P1', 'Scrabbling Claws')).toHaveCount(1);
    },
    'scrabbling-claws-targets-a-card': async (page) => {
      await permanent(page, 'P1', 'Scrabbling Claws').first().click();
      await page.locator('.source-actions').getByRole('button', { name: /Draw/i }).first().click();
      await inZone(page, 'P2', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scrabbling Claws'));
    },
    'thranduils-company-two-lands': async (page) => {
      await playLand(page, 'Forest');
      await chooseOnBoard(page, "Thranduil's Company");
      await passStackUntil(page, powerToughness(page, 'P1', "Thranduil's Company", '5/6'));
      await playLand(page, 'Island');
      await chooseOnBoard(page, "Thranduil's Company");
      await passStackUntil(page, powerToughness(page, 'P1', "Thranduil's Company", '7/8'));
      await expect(keyword(page, 'P1', "Thranduil's Company", 'vigilance')).toHaveCount(1);
    },
    'mazes-end-fetches-a-gate': async (page) => {
      await activateOnly(page, "Maze's End");
      await passStackUntil(page, cardChoice(page, 'Scenario Gate', 'Put onto the battlefield'));
      await cardChoice(page, 'Scenario Gate', 'Put onto the battlefield').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gate'));
      await passStackUntil(page, hand(page, "Maze's End"));
    },
    'mazes-end-enters-tapped': async (page) => {
      await playLand(page, "Maze's End");
      await passStackUntil(page, permanent(page, 'P1', "Maze's End"));
      await expect(tapBadge(page, 'P1', "Maze's End")).toHaveCount(1);
    },
    'mazes-end-mana': async (page) => {
      await castOnly(page, 'Scenario Gizmo');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gizmo'));
    },
    'ezzaroot-channeler-discount': async (page) => {
      await activateOnly(page, 'Ezzaroot Channeler');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await castOnly(page, 'Scenario Colossus');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
    },
    'ezzaroot-channeler-reach': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Ezzaroot Channeler' })
        .getByRole('button', { name: /Scenario Wisp/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Wisp'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'lumbering-megasloth-counters': async (page) => {
      await castOnly(page, 'Lumbering Megasloth');
      await passStackUntil(page, permanent(page, 'P1', 'Lumbering Megasloth'));
      await expect(tapBadge(page, 'P1', 'Lumbering Megasloth')).toHaveCount(1);
    },
    'lumbering-megasloth-trample': async (page) => {
      await attack(page, [['Lumbering Megasloth', 'P2']]);
      await passUntil(
        page,
        page.getByRole('button', { name: /^All 8 damage to Scenario Guard/ }).first(),
      );
      await page
        .getByRole('button', { name: /^All 8 damage to Scenario Guard/ })
        .first()
        .click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Guard'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'deepwood-denizen-discount': async (page) => {
      await activateOnly(page, 'Deepwood Denizen');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(tapBadge(page, 'P1', 'Deepwood Denizen')).toHaveCount(1);
    },
    'deepwood-denizen-vigilance': async (page) => {
      await attack(page, [['Deepwood Denizen', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(tapBadge(page, 'P1', 'Deepwood Denizen')).toHaveCount(0);
    },
    'daybreak-coronet-second-aura': async (page) => {
      await castTargeting(page, 'Daybreak Coronet', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '6/6'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'lifelink')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'first strike')).toHaveCount(1);
    },
    'walking-bulwark-sends-a-wall': async (page) => {
      await activateAtPermanent(page, 'Walking Bulwark', /defender/, ['P1', 'Scenario Wall']);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Wall', 'haste'));
      await attack(page, [['Scenario Wall', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'walking-bulwark-blocks': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Walking Bulwark' })
        .getByRole('button', { name: /Scenario Bear/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, logLine(page, /combat damage/));
      await passStackUntil(page, permanent(page, 'P1', 'Walking Bulwark'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'wakestone-gargoyle-attacks': async (page) => {
      await activateOnly(page, 'Wakestone Gargoyle');
      await passStackUntil(page, logLine(page, /Wakestone Gargoyle[^]*resolves/));
      await attack(page, [['Wakestone Gargoyle', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'evra-halcyon-witness-exchange': async (page) => {
      await activateOnly(page, 'Evra, Halcyon Witness');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '4' }));
      await passStackUntil(page, powerToughness(page, 'P1', 'Evra, Halcyon Witness', '25/4'));
    },
    'evra-halcyon-witness-lifelink': async (page) => {
      await attack(page, [['Evra, Halcyon Witness', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
    },
    'varragoth-bloodsky-sire-boast': async (page) => {
      await attack(page, [['Varragoth, Bloodsky Sire', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await activateAtPlayer(page, 'Varragoth, Bloodsky Sire', 'P1');
      await passStackUntil(page, cardChoice(page, 'Scenario Gizmo', 'Find'));
      await cardChoice(page, 'Scenario Gizmo', 'Find').click();
      await passStackUntil(page, logLine(page, /Varragoth[^]*resolves/));
    },
    'varragoth-bloodsky-sire-deathtouch': async (page) => {
      await attack(page, [['Varragoth, Bloodsky Sire', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Colossus'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Varragoth, Bloodsky Sire'));
    },
    'shielding-plax-draws': async (page) => {
      await castTargeting(page, 'Shielding Plax', ['P1', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Shielding Plax'));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'shielding-plax-protects': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Cub'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'quest-for-renewal-counter': async (page) => {
      await activateOnly(page, 'Scenario Healer');
      await passStackUntil(page, page.getByRole('button', { name: /^(Yes|Use|Put)/ }).first());
      await page
        .getByRole('button', { name: /^(Yes|Use|Put)/ })
        .first()
        .click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Quest for Renewal')
          .locator('.counters')
          .filter({ hasText: 'quest' }),
      );
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'quest-for-renewal-untaps': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Scenario Healer').and(actionable(page)));
      await expect(tapBadge(page, 'P1', 'Scenario Healer')).toHaveCount(0);
    },
    'prosthetic-injector-poison': async (page) => {
      await equipTo(page, 'Prosthetic Injector', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/4'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(page.locator('.opponent[data-seat="P2"] .counter-poison')).toContainText('1');
    },
    'sun-quan-lord-of-wu-unblocked': async (page) => {
      await expect(keyword(page, 'P1', 'Scenario Bear', 'horsemanship')).toHaveCount(1);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'full-moons-rise-regenerates': async (page) => {
      await activateOnly(page, "Full Moon's Rise");
      await passStackUntil(page, logLine(page, /Full Moon.s Rise[^]*resolves/));
      await castOnly(page, 'Scenario Sweep');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Wolf'));
      await expect(tapBadge(page, 'P1', 'Scenario Wolf')).toHaveCount(1);
    },
    'full-moons-rise-werewolves': async (page) => {
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Wolf', '3/2'));
      await expect(keyword(page, 'P1', 'Scenario Wolf', 'trample')).toHaveCount(1);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'doctor-doom-unrivaled-draws': async (page) => {
      await activateOnly(page, 'Doctor Doom, Unrivaled');
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'doctor-doom-unrivaled-lifelink': async (page) => {
      await attack(page, [['Doctor Doom, Unrivaled', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
    },
    'secluded-starforge-taps-two': async (page) => {
      const starforge = permanent(page, 'P1', 'Secluded Starforge').first();
      await passUntil(page, starforge.and(actionable(page)));
      await starforge.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await chooseOnBoard(page, 'Scenario Gizmo');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/2'));
    },
    'secluded-starforge-robot': async (page) => {
      await activateNamed(page, 'Secluded Starforge', /Robot/);
      await passStackUntil(page, permanent(page, 'P1', 'Robot'));
    },
    'secluded-starforge-mana': async (page) => {
      await castOnly(page, 'Scenario Gizmo');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gizmo'));
      await expect(tapBadge(page, 'P1', 'Secluded Starforge')).toHaveCount(1);
    },
    'friendly-neighborhood-tokens': async (page) => {
      await castTargeting(page, 'Friendly Neighborhood', ['P1', 'Island']);
      await passStackUntil(page, stackedTokens(page, 'Human Citizen', 3));
    },
    'friendly-neighborhood-pump': async (page) => {
      await activateAtPermanent(page, 'Island', /gets/, ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
    },
    'goro-goro-disciple-of-ryusei-dragon': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await activateNamed(page, 'Goro-Goro, Disciple of Ryusei', /Dragon/);
      await passStackUntil(page, permanent(page, 'P1', 'Dragon Spirit'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'goro-goro-disciple-of-ryusei-haste': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await activateNamed(page, 'Goro-Goro, Disciple of Ryusei', /haste/);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'haste'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'mushroom-watchdogs-eats': async (page) => {
      await activateOnly(page, 'Mushroom Watchdogs');
      await passStackUntil(page, powerToughness(page, 'P1', 'Mushroom Watchdogs', '3/3'));
      await attack(page, [['Mushroom Watchdogs', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(tapBadge(page, 'P1', 'Mushroom Watchdogs')).toHaveCount(0);
    },
    'tel-jilad-stylus-bottom': async (page) => {
      await activateAtPermanent(page, 'Tel-Jilad Stylus', /library/, ['P1', 'Scenario Bear']);
      await passStackUntil(page, logLine(page, /Tel-Jilad Stylus[^]*resolves/));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'archon-of-the-wild-rose-enchanted': async (page) => {
      await castTargeting(page, 'Scenario Halo', ['P1', 'Scenario Guard']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Guard', '5/5'));
      await expect(keyword(page, 'P1', 'Scenario Guard', 'flying')).toHaveCount(1);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'feral-appetite-creature-card': async (page) => {
      const appetite = permanent(page, 'P1', 'Feral Appetite').first();
      await passUntil(page, appetite.and(actionable(page)));
      await appetite.click();
      await inZone(page, 'P2', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Pest'));
    },
    'feral-appetite-attacking-pest': async (page) => {
      await attack(page, [['Scenario Pest', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'jadar-ghoulcaller-of-nephalia-decayed-zombie': async (page) => {
      await passUntil(page, keyword(page, 'P1', 'Zombie', 'decayed'));
      await expect(powerToughness(page, 'P1', 'Zombie', '2/2')).toBeVisible();
    },
    'marauding-mako-two-cards': async (page) => {
      await castOnly(page, 'Scenario Purge');
      const discarded = cardChoice(page, 'Island', 'Discard');
      await passStackUntil(page, discarded);
      await discarded.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Marauding Mako', '3/3'));
    },
    'sidisi-brood-tyrant-one-zombie': async (page) => {
      await castOnly(page, 'Sidisi, Brood Tyrant');
      await passStackUntil(page, permanent(page, 'P1', 'Zombie'));
      await expect(permanent(page, 'P1', 'Zombie')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Zombie').locator('.stack-count-badge')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'warden-of-the-grove-endures': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await decide(page, 'Create a 2/2 white Spirit creature token');
      await passStackUntil(page, powerToughness(page, 'P1', 'Spirit', '2/2'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toBeVisible();
    },
    'spellstutter-sprite-counters-small-spell': async (page) => {
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Study' }).first());
      await castOnly(page, 'Spellstutter Sprite');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study'));
      await expect(permanent(page, 'P1', 'Spellstutter Sprite')).toBeVisible();
      await expect(logLine(page, /counter/)).toBeVisible();
    },
    'scrap-trawler-lesser-mana-value': async (page) => {
      await castTargeting(page, 'Scenario Crush', ['P1', 'Scenario Relic']);
      await passStackUntil(page, hand(page, 'Scenario Trinket'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
    },
    'trespassers-curse-enchanted-player': async (page) => {
      await castAtSeat(page, "Trespasser's Curse", 'P2');
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P1')).toHaveText('41');
      await expect(permanent(page, 'P2', 'Scenario Sprite')).toBeVisible();
    },
    'alesha-who-smiles-at-death-returns-attacking': async (page) => {
      await attack(page, [['Alesha, Who Smiles at Death', 'P2']]);
      await decide(page, 'Pay {W/B}{W/B}');
      const defender = cardChoice(page, 'P2', 'Attack');
      await passStackUntil(page, defender);
      await defender.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toBeVisible();
    },
    'war-effort-brief-warrior': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const defender = cardChoice(page, 'P2', 'Attack');
      await passStackUntil(page, defender);
      await expect(permanent(page, 'P1', 'Warrior')).toBeVisible();
      await defender.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Warrior')).toHaveCount(0);
    },
    'worldspine-wurm-dies-and-shuffles': async (page) => {
      await castTargeting(page, 'Scenario Crush', ['P1', 'Worldspine Wurm']);
      await orderTriggers(page, 'Worldspine Wurm');
      await passStackUntil(page, stackedTokens(page, 'Wurm', 3));
      await expect(inZone(page, 'P1', 'Graveyard', 'Worldspine Wurm')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Worldspine Wurm')).toHaveCount(0);
    },
    'refurbished-familiar-one-cannot': async (page) => {
      await castOnly(page, 'Refurbished Familiar');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Forest')).toBeVisible();
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'voracious-fell-beast-two-food': async (page) => {
      await castOnly(page, 'Voracious Fell Beast');
      await passStackUntil(page, stackedTokens(page, 'Food', 2));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P3', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'monstrosity-of-the-lake-taps-and-stuns': async (page) => {
      await castOnly(page, 'Monstrosity of the Lake');
      await decide(page, 'Pay {5}');
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Bear').locator('.counters')).toContainText(
        'stun',
      );
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'darien-king-of-kjeldor-that-many': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P1');
      await decide(page, 'Yes');
      await passStackUntil(page, stackedTokens(page, 'Soldier', 3));
      await expect(life(page, 'P1')).toHaveText('37');
    },
    'pain-distributor-each-players-treasure': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Treasure'));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'dire-fleet-ravager-a-third': async (page) => {
      await castOnly(page, 'Dire Fleet Ravager');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '26' }));
      for (const seat of ['P2', 'P3', 'P4']) await expect(life(page, seat)).toHaveText('26');
    },
    'celestial-mantle-doubles-life': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P1').filter({ hasText: '80' }));
      await expect(life(page, 'P2')).toHaveText('35');
    },
    'deathrender-rearms': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await decide(page, 'Yes');
      const titan = hand(page, 'Scenario Titan').and(actionable(page));
      await passStackUntil(page, titan);
      await titan.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Titan', '7/7'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'leveler-empties-the-library': async (page) => {
      await castOnly(page, 'Leveler');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Swamp').first());
      await expect(inZone(page, 'P1', 'Exile', 'Plains').first()).toBeAttached();
      await expect(permanent(page, 'P1', 'Leveler')).toBeVisible();
    },
    'nyleas-colossus-doubles': async (page) => {
      await castOnly(page, "Nylea's Colossus");
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await passStackUntil(page, bear.and(page.locator('.targetable')));
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
    },
    'banner-of-kinship-bears': async (page) => {
      await castOnly(page, 'Banner of Kinship');
      await decide(page, 'Bear');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Banner of Kinship')
          .locator('.counters')
          .filter({ hasText: 'fellowship×2' }),
      );
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Guard', '1/1'));
    },
    'grim-hireling-two-treasures': async (page) => {
      const source = permanent(page, 'P1', 'Grim Hireling').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await permanent(page, 'P2', 'Scenario Ogre').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await chooseOnBoard(page, 'Scenario Coin');
      await chooseOnBoard(page, 'Scenario Coin');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Ogre', '2/2'));
    },
    'grim-hireling-combat': async (page) => {
      await attack(page, [['Grim Hireling', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
    },
    'shadow-of-mortality-discount': async (page) => {
      await castOnly(page, 'Shadow of Mortality');
      await passStackUntil(page, permanent(page, 'P1', 'Shadow of Mortality'));
    },
    'spear-of-heliod-answers': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '36' }));
      await activateAtPermanent(page, 'Spear of Heliod', /[Dd]estroy/, ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
    },
    'spear-of-heliod-anthem': async (page) => {
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Cub', '2/2'));
    },
    'sidisi-regent-of-the-mire-upgrade': async (page) => {
      const source = permanent(page, 'P1', 'Sidisi, Regent of the Mire').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Cub').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Whelp'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
    },
    'medomai-the-ageless-extra-turn': async (page) => {
      await attack(page, [['Medomai the Ageless', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passUntil(
        page,
        logLine(page, /will take an extra turn after this one \(Medomai the Ageless/),
      );
      await expect(keyword(page, 'P1', 'Medomai the Ageless', 'flying')).toHaveCount(1);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'oath-of-gideon-tokens': async (page) => {
      await castOnly(page, 'Oath of Gideon');
      await passStackUntil(page, stackedTokens(page, 'Kor Ally', 2));
    },
    'oath-of-gideon-loyalty': async (page) => {
      await castOnly(page, 'Ob Nixilis Reignited');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Ob Nixilis Reignited').filter({ hasText: 'loyalty×6' }),
      );
    },
    'huskburster-swarm-discount': async (page) => {
      await castOnly(page, 'Huskburster Swarm');
      await passStackUntil(page, permanent(page, 'P1', 'Huskburster Swarm'));
      await expect(keyword(page, 'P1', 'Huskburster Swarm', 'menace')).toHaveCount(1);
    },
    'locket-of-yesterdays-two-copies': async (page) => {
      await castOnly(page, 'Scenario Echo');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'ancient-imperiosaur-convoked': async (page) => {
      await castOnly(page, 'Ancient Imperiosaur');
      await passStackUntil(page, powerToughness(page, 'P1', 'Ancient Imperiosaur', '10/10'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Cub')).toHaveCount(1);
    },
    'aryel-knight-of-windgrace-destroys': async (page) => {
      const source = permanent(page, 'P1', 'Aryel, Knight of Windgrace').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await permanent(page, 'P2', 'Scenario Cub').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await chooseOnBoard(page, 'Scenario Squire');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Cub'));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Ogre'));
    },
    'aryel-knight-of-windgrace-token': async (page) => {
      await activateNamed(page, 'Aryel, Knight of Windgrace', /[Cc]reate/);
      await passStackUntil(page, permanent(page, 'P1', 'Knight'));
      await expect(keyword(page, 'P1', 'Aryel, Knight of Windgrace', 'vigilance')).toHaveCount(1);
    },
    'bonders-ornament-draws': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', "Bonder's Ornament").first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Island'));
      await expect(page.locator('.opponent[data-seat="P2"]')).toContainText('hand 1');
      await expect(page.locator('.opponent[data-seat="P3"]')).toContainText('hand 0');
    },
    'bonders-ornament-mana': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', "Bonder's Ornament")).toHaveCount(1);
    },
    'slumbering-trudge-x-one': async (page) => {
      await castWithX(page, 'Slumbering Trudge', 1);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Slumbering Trudge')
          .locator('.counters')
          .filter({ hasText: 'stun×2' }),
      );
      await expect(tapBadge(page, 'P1', 'Slumbering Trudge')).toHaveCount(1);
    },
    'scrap-welder-trades-down': async (page) => {
      const source = permanent(page, 'P1', 'Scrap Welder').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Construct').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Construct'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Engine'));
      await attack(page, [['Scenario Construct', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'balthor-the-defiled-returns': async (page) => {
      await activateOnly(page, 'Balthor the Defiled');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ghoul'));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Devil'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Boar'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Balthor the Defiled'));
    },
    'balthor-the-defiled-minions': async (page) => {
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Lackey', '2/2'));
    },
    'throatseeker-unblocked': async (page) => {
      await attack(page, [
        ['Throatseeker', 'P2'],
        ['Scenario Shinobi', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'valiant-changeling-types': async (page) => {
      await castOnly(page, 'Valiant Changeling');
      await passStackUntil(page, permanent(page, 'P1', 'Valiant Changeling'));
      await expect(keyword(page, 'P1', 'Valiant Changeling', 'double strike')).toHaveCount(1);
    },
    'carrion-grub-mills': async (page) => {
      await castOnly(page, 'Carrion Grub');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Colossus'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Carrion Grub', '5/5'));
    },
    'serra-avenger-fourth-turn': async (page) => {
      await castOnly(page, 'Serra Avenger');
      await passStackUntil(page, permanent(page, 'P1', 'Serra Avenger'));
      await expect(keyword(page, 'P1', 'Serra Avenger', 'vigilance')).toHaveCount(1);
    },
    'wand-of-vertebrae-shuffles': async (page) => {
      await activateNamed(page, 'Wand of Vertebrae', /[Ss]huffle/);
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Cub'], true);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Wand of Vertebrae'));
      await passStackUntil(page, logLine(page, /Wand of Vertebrae[^]*resolves/));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
    },
    'wand-of-vertebrae-mills': async (page) => {
      await activateNamed(page, 'Wand of Vertebrae', /[Mm]ill/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'blitzball-goal': async (page) => {
      await attack(page, [['Scenario Hero', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Blitzball').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, hand(page, 'Plains'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Blitzball'));
    },
    'blitzball-mana': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Blitzball')).toHaveCount(1);
    },
    'mirrorshell-crab-counters-an-ability': async (page) => {
      const onStack = page.locator('.stack li', { hasText: 'Scenario Healer' }).first();
      await passUntil(page, onStack);
      await startCastMode(page, 'Mirrorshell Crab', /channel|counter/i);
      await onStack.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mirrorshell Crab'));
      await passStackUntil(page, logLine(page, /Mirrorshell Crab[^]*resolves/));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'mirrorshell-crab-ward': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Strike'));
      await passStackUntil(page, permanent(page, 'P1', 'Mirrorshell Crab'));
    },
    'vizkopa-guildmage-drains': async (page) => {
      await activateNamed(page, 'Vizkopa Guildmage', /[Ww]henever/);
      await passStackUntil(page, hand(page, 'Scenario Lore').and(actionable(page)));
      await castOnly(page, 'Scenario Lore');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'vizkopa-guildmage-lifelink': async (page) => {
      await activateAtPermanent(page, 'Vizkopa Guildmage', /lifelink/, ['P1', 'Scenario Ogre']);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Ogre', 'lifelink'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
    },
    'dalkovan-encampment-warriors': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Dalkovan Encampment').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /Dalkovan Encampment[^]*resolves/));
      await attack(page, [['Scenario Bear', 'P2']]);
      const each = page
        .locator('.decision-panel')
        .getByRole('button', { name: 'Attack', exact: true })
        .first();
      await passStackUntil(page, each);
      await each.click();
      await expect(permanent(page, 'P1', 'Warrior').first()).toBeVisible();
      await passStackUntil(
        page,
        page.locator('.opponent[data-seat="P2"]').filter({ hasText: '3 incoming' }),
      );
      await each.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'dalkovan-encampment-enters': async (page) => {
      await playLand(page, 'Dalkovan Encampment');
      await passStackUntil(page, permanent(page, 'P1', 'Dalkovan Encampment'));
      await expect(tapBadge(page, 'P1', 'Dalkovan Encampment')).toHaveCount(0);
    },
    'flitterwing-nuisance-draws': async (page) => {
      await activateOnly(page, 'Flitterwing Nuisance');
      await passStackUntil(page, powerToughness(page, 'P1', 'Flitterwing Nuisance', '2/2'));
      await passStackUntil(page, logLine(page, /Flitterwing Nuisance[^]*resolves/));
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Cub', 'P2'],
      ]);
      await passUntil(
        page,
        page.locator('.decision-panel').filter({ hasText: 'triggered simultaneously' }),
      );
      await orderTriggers(page, 'Flitterwing Nuisance');
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passStackUntil(page, hand(page, 'Mountain'));
      await passStackUntil(page, hand(page, 'Swamp'));
    },
    'flitterwing-nuisance-enters': async (page) => {
      await castOnly(page, 'Flitterwing Nuisance');
      await passStackUntil(page, powerToughness(page, 'P1', 'Flitterwing Nuisance', '1/1'));
      await expect(keyword(page, 'P1', 'Flitterwing Nuisance', 'flying')).toHaveCount(1);
    },
    'glimpse-of-nature-creature-spell': async (page) => {
      await castOnly(page, 'Glimpse of Nature');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Glimpse of Nature'));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, hand(page, 'Mountain'));
      await castOnly(page, 'Scenario Lore');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(hand(page, 'Swamp')).toHaveCount(0);
    },
    'massacre-girl-chain': async (page) => {
      await castOnly(page, 'Massacre Girl');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Ogre', '1/1'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Whelp'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Cub'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Massacre Girl', '4/4'));
    },
    'noxious-assault-blocked': async (page) => {
      await castOnly(page, 'Noxious Assault');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(
        page,
        page.locator('.opponent[data-seat="P2"] .counter-poison').filter({ hasText: '1' }),
      );
    },
    'winding-canyons-opponents-turn': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Winding Canyons').first().and(actionable(page)));
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Winding Canyons').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Bear').and(actionable(page)));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'winding-canyons-mana': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Winding Canyons')).toHaveCount(1);
    },
    'progenitors-icon-next-beast': async (page) => {
      await castOnly(page, "Progenitor's Icon");
      await decide(page, 'Beast');
      await passStackUntil(page, permanent(page, 'P1', "Progenitor's Icon"));
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Lore' }).first());
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', "Progenitor's Icon").first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Beast').and(actionable(page)));
      await castOnly(page, 'Scenario Beast');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Beast'));
    },
    'progenitors-icon-mana': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', "Progenitor's Icon")).toHaveCount(1);
    },
    'final-word-phantom-end-step': async (page) => {
      await passUntil(page, hand(page, 'Scenario Lore').and(actionable(page)));
      await castOnly(page, 'Scenario Lore');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(keyword(page, 'P1', 'Final-Word Phantom', 'flying')).toHaveCount(1);
    },
    'vizier-of-remedies-minus-one': async (page) => {
      await castTargeting(page, 'Scenario Blight', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Blight'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'mowu-loyal-companion-three': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Mowu, Loyal Companion']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Mowu, Loyal Companion', '6/6'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Mowu, Loyal Companion')
          .locator('.counters')
          .filter({ hasText: '+1/+1×3' }),
      );
    },
    'blightbeetle-no-counters': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Growth'));
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Bear', '2/2'));
    },
    'gorma-the-gullet-one-died': async (page) => {
      await castTargeting(page, 'Scenario Smite', ['P1', 'Scenario Cub']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Gorma, the Gullet', '2/2'));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'rise-from-the-grave-zombie': async (page) => {
      await castAtGraveyard(page, 'Rise from the Grave', 'P2', 'Scenario Priest');
      await orderTriggers(page, 'Scenario Lich');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Priest'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'grimoire-of-the-dead-all': async (page) => {
      await activateOnly(page, 'Grimoire of the Dead');
      await orderTriggers(page, 'Scenario Priest');
      await orderTriggers(page, 'Scenario Lich');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Priest'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '50' }));
    },
    'grimoire-of-the-dead-studies': async (page) => {
      await activateOnly(page, 'Grimoire of the Dead');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Grimoire of the Dead')
          .locator('.counters')
          .filter({ hasText: 'study×1' }),
      );
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
    },
    'valkyries-call-returns': async (page) => {
      await castTargeting(page, 'Scenario Smite', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'flying')).toHaveCount(1);
    },
    'valkyries-call-angel': async (page) => {
      await castTargeting(page, 'Scenario Smite', ['P1', 'Scenario Seraph']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Seraph'));
      await expect(permanent(page, 'P1', 'Scenario Seraph')).toHaveCount(0);
    },
    'fated-return-opponents-turn': async (page) => {
      await passUntil(page, hand(page, 'Fated Return').and(actionable(page)));
      await castAtGraveyard(page, 'Fated Return', 'P2', 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
    },
    'capital-punishment-every-vote-counts': async (page) => {
      await castOnly(page, 'Capital Punishment');
      await decide(page, 'Vote for death');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Capital Punishment'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
      for (const card of ['Island', 'Forest'])
        await expect(inZone(page, 'P2', 'Graveyard', card)).toHaveCount(1);
    },
    'great-intelligences-plan-villainous-choice': async (page) => {
      await castAtSeat(page, "Great Intelligence's Plan", 'P2');
      const free = page.getByRole('button', { name: /^Cast Scenario Bear|^Cast for free/ }).first();
      const bear = hand(page, 'Scenario Bear').and(actionable(page));
      await passStackUntil(page, free.or(bear).first());
      if (await free.isVisible()) await free.click();
      else await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(hand(page, 'Forest')).toBeVisible();
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(0);
    },
    'retraction-helix-taps-to-return': async (page) => {
      await castTargeting(page, 'Retraction Helix', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Retraction Helix'));
      await activateAtPermanent(page, 'Scenario Bear', /Return target nonland/, [
        'P2',
        'Scenario Ogre',
      ]);
      await passStackUntil(page, logLine(page, /Scenario Bear[^]*resolves/));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toBeVisible();
    },
    'rain-of-filth-sacrifice-lands': async (page) => {
      await castOnly(page, 'Rain of Filth');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Rain of Filth'));
      await castOnly(page, 'Scenario Treatise');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(permanent(page, 'P1', 'Island')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Swamp')).toHaveCount(0);
    },
    'not-dead-after-all-returns-with-role': async (page) => {
      await castTargeting(page, 'Not Dead After All', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Not Dead After All'));
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toBeVisible();
    },
    'monstrous-rage-monster-role': async (page) => {
      await castTargeting(page, 'Monstrous Rage', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/3'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'trample')).toBeVisible();
    },
    'odric-lunarch-marshal-shares-keywords': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'flying')).toBeVisible();
      await expect(keyword(page, 'P1', 'Scenario Bear', 'first strike')).toBeVisible();
      await expect(keyword(page, 'P1', 'Scenario Bear', 'trample')).toHaveCount(0);
    },
    'skyskipper-duo-back-next-end-step': async (page) => {
      await castOnly(page, 'Skyskipper Duo');
      const none = page.getByRole('button', { name: 'Choose no more targets' }).first();
      await passStackUntil(page, none);
      await chooseUpTo(page, ['Scenario Greeter'], false);
      await passUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(permanent(page, 'P1', 'Scenario Greeter')).toBeVisible();
    },
    'hate-mirage-copies-two': async (page) => {
      await castChoosing(page, 'Hate Mirage', ['Scenario Bear', 'Scenario Ogre'], false);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'haste'));
      await expect(keyword(page, 'P1', 'Scenario Ogre', 'haste')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Bear')).toBeVisible();
    },
    'giant-opportunity-otherwise-food': async (page) => {
      await castOnly(page, 'Giant Opportunity');
      await passStackUntil(page, stackedTokens(page, 'Food', 3));
      await expect(permanent(page, 'P1', 'Giant')).toHaveCount(0);
    },
    'determined-iteration-hasty-copy': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await attack(page, [['Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Bear').locator('.stack-count-badge')).toHaveCount(0);
    },
    'stirring-hopesinger-repartee': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(powerToughness(page, 'P1', 'Stirring Hopesinger', '2/4')).toBeVisible();
    },
    'phyrexian-negator-that-many': async (page) => {
      await castTargeting(page, 'Scenario Bolt', ['P1', 'Phyrexian Negator']);
      const island = cardChoice(page, 'Island', 'Sacrifice');
      for (let left = 3; left > 0; left--) {
        await passStackUntil(page, island.first());
        await expect(island).toHaveCount(left);
        await island.first().click();
      }
      await expect(permanent(page, 'P1', 'Island')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Phyrexian Negator')).toBeVisible();
    },
    'manaform-hellkite-mana-spent': async (page) => {
      await castOnly(page, 'Scenario Treatise');
      await passStackUntil(page, powerToughness(page, 'P1', 'Dragon Illusion', '3/3'));
      await expect(keyword(page, 'P1', 'Dragon Illusion', 'flying')).toBeVisible();
      await expect(keyword(page, 'P1', 'Dragon Illusion', 'haste')).toBeVisible();
    },
    'ilharg-the-raze-boar-attacks-and-returns': async (page) => {
      await attack(page, [['Ilharg, the Raze-Boar', 'P2']]);
      await decide(page, 'Yes');
      const ogre = hand(page, 'Scenario Ogre').and(actionable(page));
      await passStackUntil(page, ogre);
      await ogre.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const attackP2 = cardChoice(page, 'P2', 'Attack');
      await passStackUntil(page, attackP2);
      await attackP2.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '31' }));
      await passUntil(page, gameOver(page));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
    },
    'vorpal-sword-loses-the-game': async (page) => {
      await activateNamed(page, 'Vorpal Sword', /Until end of turn/);
      await attack(page, [['Scenario Bear', 'P2']]);
      // P2 is out and keeps a narrow panel: the name has the panel's whole width to itself.
      const out = page.locator('.opponent.out[data-seat="P2"]');
      await passUntil(page, out);
      const desktop = page.viewportSize()!;
      await page.setViewportSize({ width: 1366, height: 768 });
      const width = async (part: Locator) => (await part.boundingBox())!.width;
      await expect
        .poll(
          async () =>
            (await width(out.locator('.seat-name'))) / (await width(out.locator('header'))),
        )
        .toBeGreaterThan(0.95);
      await page.setViewportSize(desktop);
      await passUntil(page, gameOver(page));
      await expect(logLine(page, /P2[^]*loses the game/)).toBeVisible();
    },
    'kona-rescue-beastie-survival': async (page) => {
      // On a crowded board's small tiles, the P/T box stays clear of the "Legendary" tag.
      const kona = page.locator('.human-zone .object', { hasText: 'Kona' });
      for (const width of [74, 82, 90]) {
        const clear = await kona.evaluate((tile: HTMLElement, chipWidth) => {
          const before = tile.style.getPropertyValue('--chip-w');
          tile.style.setProperty('--chip-w', `${chipWidth}px`);
          const tag = tile.querySelector('.art-tag')!.getBoundingClientRect();
          const corner = tile.querySelector('.corner')!.getBoundingClientRect();
          tile.style.setProperty('--chip-w', before);
          return tag.width > 0 && (tag.bottom <= corner.top || tag.right <= corner.left);
        }, width);
        expect(clear, `at ${width}px`).toBe(true);
      }
      await attack(page, [['Kona, Rescue Beastie', 'P2']]);
      await decide(page, 'Yes');
      const bear = hand(page, 'Scenario Bear').and(actionable(page));
      await passStackUntil(page, bear);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(life(page, 'P2')).toHaveText('36');
    },
    'pupu-ufo-towns': async (page) => {
      await activateNamed(page, 'PuPu UFO', /base power/);
      await passStackUntil(page, powerToughness(page, 'P1', 'PuPu UFO', '2/4'));
    },
    'pupu-ufo-land': async (page) => {
      await activateNamed(page, 'PuPu UFO', /land card/);
      await passStackUntil(page, hand(page, 'Island').and(actionable(page)));
      await hand(page, 'Island').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
    },
    'squee-the-immortal-exile': async (page) => {
      await castTargeting(page, 'Scenario Banish', ['P1', 'Squee, the Immortal']);
      const exiled = page
        .locator('.zones-strip .zone', { hasText: 'Exile' })
        .locator('.zone-card-thumb')
        .first();
      await passStackUntil(page, exiled.and(actionable(page)));
      await exiled.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Squee, the Immortal'));
    },
    'squee-the-immortal-graveyard': async (page) => {
      await castFromGraveyard(page, 'Squee, the Immortal');
      await passStackUntil(page, permanent(page, 'P1', 'Squee, the Immortal'));
    },
    'starfield-of-nyx-five': async (page) => {
      await castOnly(page, 'Scenario Banner');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Shrine', '3/3'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Banner', '2/2'));
    },
    'crowded-crypt-zombies': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Crowded Crypt').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Zombie'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Crowded Crypt'));
    },
    'crowded-crypt-dies': async (page) => {
      await castTargeting(page, 'Scenario Smite', ['P1', 'Scenario Bear']);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Crowded Crypt').locator('.counters').filter({ hasText: 'corpse×1' }),
      );
      await expect(tapBadge(page, 'P1', 'Crowded Crypt')).toHaveCount(1);
    },
    'heroes-podium-boost': async (page) => {
      await castOnly(page, "Heroes' Podium");
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Captain', '3/3'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Hero', '4/4'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'heroes-podium-dig': async (page) => {
      await activateWithX(page, "Heroes' Podium", 2);
      await passStackUntil(page, cardChoice(page, 'Scenario Queen', 'Put into your hand'));
      await cardChoice(page, 'Scenario Queen', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Scenario Queen'));
    },
    'domri-anarch-of-bolas-uncounterable': async (page) => {
      await activateNamed(page, 'Domri, Anarch of Bolas', /Add/);
      await passStackUntil(page, page.getByRole('button', { name: /allowed: \{G\}/ }).first());
      await page
        .getByRole('button', { name: /allowed: \{G\}/ })
        .first()
        .click();
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/2'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Denial'));
    },
    'domri-anarch-of-bolas-fight': async (page) => {
      const domri = permanent(page, 'P1', 'Domri, Anarch of Bolas').first();
      await passUntil(page, domri.and(actionable(page)));
      await domri.click();
      await page
        .locator('.source-actions')
        .getByRole('button', { name: /fights/ })
        .first()
        .click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'cyberman-patrol-blocked': async (page) => {
      await attack(page, [['Scenario Robot', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'magewrights-stone-untap': async (page) => {
      await activateAtPermanent(page, "Magewright's Stone", /Untap/, ['P1', 'Scenario Healer']);
      await passStackUntil(page, logLine(page, /Magewright's Stone[^]*resolves/));
      await expect(tapBadge(page, 'P1', 'Scenario Healer')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'master-biomancer-enters': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.counters').filter({ hasText: '+1/+1×2' }),
      );
    },
    'displaced-dinosaurs-artifact': async (page) => {
      await castOnly(page, 'Scenario Lens');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Lens', '7/7'));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'zur-eternal-schemer-animates': async (page) => {
      await activateAtPermanent(page, 'Zur, Eternal Schemer', /becomes/, ['P1', 'Scenario Shrine']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Shrine', '3/3'));
      await expect(keyword(page, 'P1', 'Scenario Shrine', 'lifelink')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Shrine', 'hexproof')).toHaveCount(1);
    },
    'into-the-pit-top': async (page) => {
      await castTopOfLibrary(page, 'Scenario Bear');
      if (await visibleSoon(cardChoice(page, 'Scenario Lens', 'Sacrifice')))
        await cardChoice(page, 'Scenario Lens', 'Sacrifice').click();
      else await chooseOnBoard(page, 'Scenario Lens');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Lens'));
    },
    'crawling-barrens-animates': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Crawling Barrens').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /become/i }).first());
      await page
        .getByRole('button', { name: /become/i })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Crawling Barrens', '2/2'));
    },
    'crawling-barrens-mana': async (page) => {
      await castOnly(page, 'Scenario Lens');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Lens'));
      await expect(tapBadge(page, 'P1', 'Crawling Barrens')).toHaveCount(1);
    },
    'twisted-image-switches': async (page) => {
      await castTargeting(page, 'Twisted Image', ['P1', 'Scenario Lancer']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Lancer', '4/1'));
      await passStackUntil(page, hand(page, 'Mountain'));
    },
    'littjara-mirrorlake-copy': async (page) => {
      const lake = permanent(page, 'P1', 'Littjara Mirrorlake').first();
      await passUntil(page, lake.and(actionable(page)));
      await lake.click({ position: { x: 12, y: 6 } });
      const copy = page.locator('.source-actions').getByRole('button', { name: /copy/ }).first();
      if (await visibleSoon(copy)) await copy.click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Littjara Mirrorlake'));
    },
    'littjara-mirrorlake-enters': async (page) => {
      await playLand(page, 'Littjara Mirrorlake');
      await passStackUntil(page, permanent(page, 'P1', 'Littjara Mirrorlake'));
      await expect(tapBadge(page, 'P1', 'Littjara Mirrorlake')).toHaveCount(1);
    },
    'gloomshrieker-exiled': async (page) => {
      await castTargeting(page, 'Scenario Smite', ['P1', 'Gloomshrieker']);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Gloomshrieker'));
      await expect(permanent(page, 'P1', 'Gloomshrieker')).toHaveCount(0);
    },
    'gloomshrieker-enters': async (page) => {
      await castOnly(page, 'Gloomshrieker');
      await passStackUntil(page, permanent(page, 'P1', 'Gloomshrieker'));
      await passStackUntil(page, hand(page, 'Scenario Lens'));
      await expect(keyword(page, 'P1', 'Gloomshrieker', 'menace')).toHaveCount(1);
    },
    'wandering-fumarole-switches': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Wandering Fumarole').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Wandering Fumarole', '1/4'));
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const animated = permanent(page, 'P1', 'Wandering Fumarole').first();
      await passUntil(page, animated.and(actionable(page)));
      await animated.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Wandering Fumarole', '4/1'));
    },
    'wandering-fumarole-enters': async (page) => {
      await playLand(page, 'Wandering Fumarole');
      await passStackUntil(page, permanent(page, 'P1', 'Wandering Fumarole'));
      await expect(tapBadge(page, 'P1', 'Wandering Fumarole')).toHaveCount(1);
    },
    'elixir-shuffles': async (page) => {
      await activateOnly(page, 'Elixir');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mountain'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Elixir'));
    },
    'elixir-enters': async (page) => {
      await castOnly(page, 'Elixir');
      await passStackUntil(page, permanent(page, 'P1', 'Elixir'));
      await expect(tapBadge(page, 'P1', 'Elixir')).toHaveCount(1);
    },
    'falco-spara-pactweaver-top': async (page) => {
      await castTopOfLibrary(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(
        permanent(page, 'P1', 'Falco Spara, Pactweaver').locator('.counters'),
      ).toHaveCount(0);
    },
    'hammerheim-landwalk': async (page) => {
      await expect(keyword(page, 'P2', 'Scenario Lurker', 'swampwalk')).toHaveCount(1);
      const land = permanent(page, 'P1', 'Hammerheim').first();
      await passUntil(page, land.and(actionable(page)));
      await land.click({ position: { x: 12, y: 6 } });
      await permanent(page, 'P2', 'Scenario Lurker').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /Hammerheim[^]*resolves/));
      await expect(keyword(page, 'P2', 'Scenario Lurker', 'swampwalk')).toHaveCount(0);
    },
    'zameck-guildmage-both': async (page) => {
      await activateNamed(page, 'Zameck Guildmage', /enters/);
      await passStackUntil(page, logLine(page, /Zameck Guildmage[^]*resolves/));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await activateNamed(page, 'Zameck Guildmage', /[Dd]raw/);
      await passStackUntil(page, hand(page, 'Mountain'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'corrosive-mentor-wither': async (page) => {
      await attack(page, [['Scenario Rat', 'P2']]);
      await passUntil(page, powerToughness(page, 'P2', 'Scenario Ogre', '2/2'));
    },
    'dungeon-map-enter': async (page) => {
      await activateNamed(page, 'Dungeon Map', /Venture/);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '39' }));
      await expect(page.locator('.dungeon-badge')).toHaveText('Trapped Entry');
    },
    'dungeon-map-second-room': async (page) => {
      await activateNamed(page, 'Dungeon Map', /Venture/);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Lost Mine of Phandelver/ }).first(),
      );
      await page
        .getByRole('button', { name: /Lost Mine of Phandelver/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /Keep.*top/ }).first());
      await page
        .getByRole('button', { name: /Keep.*top/ })
        .first()
        .click();
      await activateNamed(page, 'Dungeon Map', /Venture/);
      await passStackUntil(page, page.getByRole('button', { name: /Mine Tunnels/ }).first());
      await page
        .getByRole('button', { name: /Mine Tunnels/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
    },
    'dungeon-descent-venture': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Dungeon Descent').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '39' }));
      await expect(tapBadge(page, 'P1', 'Scenario Captain')).toHaveCount(1);
    },
    'displacer-beast-enters': async (page) => {
      await castOnly(page, 'Displacer Beast');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '39' }));
      await passStackUntil(page, permanent(page, 'P1', 'Displacer Beast'));
    },
    'displacer-beast-displacement': async (page) => {
      await activateOnly(page, 'Displacer Beast');
      await passStackUntil(page, hand(page, 'Displacer Beast'));
    },
    'fly-connects': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, page.getByRole('button', { name: /Tomb of Annihilation/ }).first());
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'bar-the-gate-creature': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '39' }));
    },
    'fates-reversal-return': async (page) => {
      await castChoosing(page, "Fates' Reversal", ['Scenario Bear'], false);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '39' }));
    },
    'kick-in-the-door-wall': async (page) => {
      await castTargeting(page, 'Kick in the Door', ['P1', 'Scenario Bear']);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'aarakocra-sneak-enters': async (page) => {
      await castOnly(page, 'Aarakocra Sneak');
      await passStackUntil(page, cardChoice(page, 'Island', 'Put into your hand'));
      await cardChoice(page, 'Island', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Island'));
      await expect(
        page.locator('.human-zone .monarch-badge').filter({ hasText: 'INITIATIVE' }),
      ).toHaveCount(1);
    },
    'aarakocra-sneak-upkeep': async (page) => {
      await castOnly(page, 'Aarakocra Sneak');
      await passStackUntil(page, cardChoice(page, 'Island', 'Put into your hand'));
      await cardChoice(page, 'Island', 'Put into your hand').click();
      await passUntil(page, page.getByRole('button', { name: /^Forge/ }).first());
      await page
        .getByRole('button', { name: /^Forge/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Aarakocra Sneak', '3/6'));
    },
    'explore-the-underdark-lands': async (page) => {
      await castOnly(page, 'Explore the Underdark');
      await passStackUntil(page, cardChoice(page, 'Island', 'Put onto the battlefield tapped'));
      await cardChoice(page, 'Island', 'Put onto the battlefield tapped').click();
      await passStackUntil(
        page,
        cardChoice(page, 'Swamp', 'Put onto the battlefield tapped').first(),
      );
      await cardChoice(page, 'Swamp', 'Put onto the battlefield tapped').first().click();
      await passStackUntil(page, cardChoice(page, 'Plains', 'Put into your hand').first());
      await cardChoice(page, 'Plains', 'Put into your hand').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Swamp'));
      await passStackUntil(page, hand(page, 'Plains'));
    },
    'from-the-catacombs-leaves': async (page) => {
      await startCast(page, 'From the Catacombs');
      await inZone(page, 'P2', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Island', 'Put into your hand'));
      await cardChoice(page, 'Island', 'Put into your hand').click();
      await castTargeting(page, 'Scenario Smite', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
    },
    'from-the-catacombs-escape': async (page) => {
      const card = graveyardThumb(page, 'From the Catacombs');
      await passUntil(page, card.and(actionable(page)));
      await card.click();
      await inZone(page, 'P2', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      for (let i = 0; i < 4; i++) await cardChoice(page, 'Plains', 'Exile').first().click();
      await passStackUntil(page, cardChoice(page, 'Island', 'Put into your hand'));
      await cardChoice(page, 'Island', 'Put into your hand').click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.counters').filter({ hasText: 'corpse×1' }),
      );
    },
    'dungeoneers-pack-open': async (page) => {
      await activateOnly(page, "Dungeoneer's Pack");
      await passStackUntil(page, cardChoice(page, 'Island', 'Put into your hand'));
      await cardChoice(page, 'Island', 'Put into your hand').click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await passStackUntil(page, hand(page, 'Swamp'));
    },
    'hama-pashar-ruin-seeker-twice': async (page) => {
      await activateNamed(page, 'Dungeon Map', /Venture/);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Trapped Entry: Each player/ }).first(),
      );
      await page
        .getByRole('button', { name: /Trapped Entry: Each player/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '38' }));
    },
    'dungeon-delver-commander': async (page) => {
      await activateNamed(page, 'Dungeon Map', /Venture/);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Tomb of Annihilation/ }).first(),
      );
      await page
        .getByRole('button', { name: /Tomb of Annihilation/ })
        .first()
        .click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Trapped Entry: Each player/ }).first(),
      );
      await page
        .getByRole('button', { name: /Trapped Entry: Each player/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P4').filter({ hasText: '38' }));
    },
    'mass-mutiny-one-each': async (page) => {
      await castChoosing(page, 'Mass Mutiny', ['Scenario Bear', 'Scenario Spirit'], false);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'haste'));
      await expect(permanent(page, 'P1', 'Scenario Spirit')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'run-away-together-two-players': async (page) => {
      await castChoosing(page, 'Run Away Together', ['Scenario Bear', 'Scenario Ogre'], false);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Spirit')).toBeVisible();
    },
    'essence-flux-spirit-counter': async (page) => {
      await castTargeting(page, 'Essence Flux', ['P1', 'Scenario Spirit']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Spirit', '2/2'));
    },
    'rings-of-brighthearth-copies-ability': async (page) => {
      await activateAtPlayer(page, 'Scenario Pinger', 'P2');
      const pay = page.getByRole('button', { name: /^Pay / }).first();
      await passStackUntil(page, pay);
      await pay.click();
      const third = page.locator('.decision-panel').getByRole('button', { name: /P3/ }).first();
      await passStackUntil(page, third);
      await third.click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(life(page, 'P3')).toHaveText('39');
    },
    'veteran-explorer-each-may-search': async (page) => {
      // The other seats answer for themselves, from the scenario.
      await castTargeting(page, 'Scenario Doom', ['P1', 'Veteran Explorer']);
      await decide(page, 'Search');
      for (const land of ['Forest', 'Plains']) {
        const pick = searchChoice(page, land);
        await passStackUntil(page, pick);
        await pick.click();
      }
      await passStackUntil(page, permanent(page, 'P2', 'Mountain'));
      await expect(permanent(page, 'P2', 'Island')).toBeVisible();
      await expect(permanent(page, 'P1', 'Forest')).toBeVisible();
      await expect(permanent(page, 'P1', 'Plains')).toBeVisible();
    },
    'heartwood-storyteller-opponents-may-draw': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
      for (const [seat, cards] of [
        ['P2', 1],
        ['P3', 0],
        ['P4', 0],
      ] as const)
        await expect(page.locator(`.opponent[data-seat="${seat}"] > header`)).toContainText(
          `hand ${cards}`,
        );
    },
    'hedge-shredder-milled-lands': async (page) => {
      await castOnly(page, 'Scenario Mill');
      await passStackUntil(page, tapBadge(page, 'P1', 'Forest'));
      await expect(tapBadge(page, 'P1', 'Plains')).toBeVisible();
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'faiths-reward-this-turn-only': async (page) => {
      await castOnly(page, 'Scenario Wipe');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await castOnly(page, "Faith's Reward");
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'teferis-puzzle-box-replaces-hand': async (page) => {
      await passUntil(page, logLine(page, /Puzzle Box[^]*resolves/).first());
      await passUntil(page, gameOver(page));
      await expect(page.locator('.opponent[data-seat="P2"] > header')).toContainText('hand 2');
    },
    'clone-legion-copies-each': async (page) => {
      await castAtSeat(page, 'Clone Legion', 'P2');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toBeVisible();
      await expect(permanent(page, 'P2', 'Scenario Bear')).toBeVisible();
    },
    'shared-animosity-shares-type': async (page) => {
      const declare = page.getByRole('button', { name: /Declare attackers/ });
      await passUntil(page, declare);
      await declare.click();
      const rows = page.locator('.combat-assignment-row');
      await expect(rows).toHaveCount(3);
      for (let i = 0; i < 3; i++) await rows.nth(i).getByRole('button', { name: 'P2' }).click();
      await page.getByRole('button', { name: 'Confirm attacks' }).click();
      await orderTriggers(page, 'Shared Animosity');
      await orderTriggers(page, 'Shared Animosity');
      await passUntil(page, life(page, 'P2').filter({ hasText: '31' }));
    },
    'rakdos-patron-of-chaos-they-sacrifice': async (page) => {
      const p2 = page.locator('.opponent[data-seat="P2"]');
      await passUntil(page, p2.and(page.locator('.targetable')));
      await p2.locator('> header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'go-shintai-of-hidden-cruelty-toughness-bound': async (page) => {
      const pay = page.getByRole('button', { name: /^Pay / }).first();
      await passUntil(page, pay);
      await pay.click();
      const bear = permanent(page, 'P2', 'Scenario Bear').first();
      await passStackUntil(page, bear.and(page.locator('.targetable')));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).not.toHaveClass(/targetable/);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
    },
    'gishath-suns-avatar-reveals-that-many': async (page) => {
      await attack(page, [['Gishath', 'P2']]);
      for (let left = 2; left > 0; left--) {
        const pick = searchChoice(page, 'Scenario Dinosaur');
        await passUntil(page, pick);
        await pick.click();
      }
      await passUntil(page, permanent(page, 'P1', 'Scenario Dinosaur').first());
      await expect(stackedTokens(page, 'Scenario Dinosaur', 2)).toBeVisible();
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(life(page, 'P2')).toHaveText('33');
    },
    'selfless-safewright-chosen-type': async (page) => {
      await castOnly(page, 'Selfless Safewright');
      const type = page.locator('.decision-panel').getByRole('button', { name: /^Bear/ }).first();
      await passStackUntil(page, type);
      await type.click();
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'hexproof'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toBeVisible();
      await expect(keyword(page, 'P1', 'Scenario Ogre', 'hexproof')).toHaveCount(0);
    },
    'cyclone-summoner-spares-wizards': async (page) => {
      await castOnly(page, 'Cyclone Summoner');
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Wizard')).toBeVisible();
      await expect(permanent(page, 'P1', 'Cyclone Summoner')).toBeVisible();
    },
    'genesis-hydra-cast-trigger-x': async (page) => {
      await castWithX(page, 'Genesis Hydra', 3);
      const ogre = searchChoice(page, 'Scenario Ogre');
      await passStackUntil(page, ogre);
      await ogre.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Genesis Hydra', '3/3'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toBeVisible();
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'lions-eye-diamond-flashback': async (page) => {
      const diamond = permanent(page, 'P1', "Lion's Eye Diamond").first();
      await passUntil(page, diamond);
      await diamond.locator('button').filter({ hasText: /R/ }).first().click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "Lion's Eye Diamond"));
      await castFromGraveyard(page, 'Scenario Echoes');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'umbral-mantle-untap': async (page) => {
      await activateNamed(page, 'Scenario Tapper', /gain 3/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await activateNamed(page, 'Scenario Tapper', /gets/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Tapper', '3/3'));
      await expect(tapBadge(page, 'P1', 'Scenario Tapper')).toHaveCount(0);
    },
    'infantry-shield-mobilize': async (page) => {
      await attack(page, [['Scenario Knight', 'P2']]);
      for (let i = 0; i < 2; i++) {
        const pick = page.getByRole('button', { name: /^Attack$/ }).first();
        await passUntil(page, pick);
        await pick.click();
      }
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'folk-hero-draw': async (page) => {
      await castOnly(page, 'Scenario Recruit');
      await passStackUntil(page, hand(page, 'Island'));
    },
    'kira-great-glass-spinner-counter': async (page) => {
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bolt'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'kira-great-glass-spinner-counters-trigger': async (page) => {
      await castOnly(page, 'Scenario Sparker');
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await passStackUntil(page, bear.and(page.locator('.targetable')));
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /Kira, Great Glass-Spinner|counter that spell/));
      await settled(page);
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Sparker')).toHaveCount(1);
    },
    'tale-of-katara-and-toph-tap': async (page) => {
      await activateNamed(page, 'Scenario Tapper', /gain 3/);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Tapper').locator('.counters').filter({ hasText: '+1/+1' }),
      );
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'jace-unraveler-of-secrets-emblem': async (page) => {
      await activateNamed(page, 'Jace, Unraveler of Secrets', /emblem/);
      await castOnly(page, 'Scenario Tale');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Denial'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'stormsurge-kraken-blocked': async (page) => {
      await attack(page, [['Stormsurge Kraken', 'P2']]);
      await passUntil(page, page.getByRole('button', { name: /Draw|Use|Yes/ }).first());
      await page
        .getByRole('button', { name: /Draw|Use|Yes/ })
        .first()
        .click();
      await passUntil(page, hand(page, 'Island'));
      await passStackUntil(page, hand(page, 'Forest'));
    },
    'crystal-shard-blue': async (page) => {
      await activateAtPermanent(page, 'Crystal Shard', /Return/, ['P2', 'Scenario Bear']);
      await passStackUntil(page, logLine(page, /can't pay/));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'ulamogs-dreadsire-token': async (page) => {
      await activateNamed(page, "Ulamog's Dreadsire", /Create/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Eldrazi', '10/10'));
    },
    'virulent-sliver-poison': async (page) => {
      await attack(page, [
        ['Virulent Sliver', 'P2'],
        ['Scenario Sliver', 'P2'],
      ]);
      await passUntil(
        page,
        page.getByRole('button', { name: /Virulent Sliver: Whenever/ }).first(),
      );
      await page
        .getByRole('button', { name: /Virulent Sliver: Whenever/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'requiem-monolith-draw': async (page) => {
      await activateAtPermanent(page, 'Requiem Monolith', /target creature gains/, [
        'P1',
        'Scenario Ogre',
      ]);
      await passStackUntil(page, page.getByRole('button', { name: /Have it deal/ }).first());
      await page
        .getByRole('button', { name: /Have it deal/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'great-hall-of-the-biblioplex-wizard': async (page) => {
      await activateNamed(page, 'Great Hall of the Biblioplex', /becomes/);
      await castOnly(page, 'Scenario Tale');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, powerToughness(page, 'P1', 'Great Hall of the Biblioplex', '3/4'));
    },
    'dropkick-bomber-throw': async (page) => {
      await activateAtPermanent(page, 'Dropkick Bomber', /Until end of turn/, [
        'P1',
        'Scenario Goblin',
      ]);
      await attack(page, [['Scenario Goblin', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Goblin'));
    },
    'regal-sliver-crown': async (page) => {
      await castOnly(page, 'Regal Sliver');
      await castOnly(page, 'Scenario Sliver');
      await passStackUntil(page, powerToughness(page, 'P1', 'Regal Sliver', '4/4'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Sliver', '3/3'));
    },
    'phantom-train-haunt': async (page) => {
      await activateNamed(page, 'Phantom Train', /counter/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Phantom Train', '5/5'));
      await attack(page, [['Phantom Train', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'dwarven-armorer-sharpen': async (page) => {
      await activateAtPermanent(page, 'Dwarven Armorer', /Put/, ['P1', 'Scenario Bear']);
      await passStackUntil(page, page.getByRole('button', { name: /1..0 counter/ }).first());
      await page
        .getByRole('button', { name: /1..0 counter/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/2'));
    },
    'fact-or-fiction-two-piles': async (page) => {
      await castOnly(page, 'Fact or Fiction');
      await chooseOpponent(page, 'P2');
      await decide(page, 'Choose pile 2');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Mountain')).toBeVisible();
      await expect(hand(page, 'Island')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Forest')).toHaveCount(1);
    },
    'riddles-in-the-dark-face-down-pile': async (page) => {
      await castOnly(page, 'Riddles in the Dark');
      await chooseOpponent(page, 'P2');
      await pickEach(page, ['Island', 'Forest']);
      await decide(page, 'Done');
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(1);
    },
    'gifts-ungiven-opponent-buries-two': async (page) => {
      await castAtSeat(page, 'Gifts Ungiven', 'P2');
      await pickEach(page, ['Forest', 'Plains', 'Swamp', 'Mountain']);
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Plains')).toBeVisible();
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Mountain')).toHaveCount(1);
    },
    'research-the-deep-clash-won': async (page) => {
      await castOnly(page, 'Research the Deep');
      await chooseOpponent(page, 'P2');
      const bottom = page.getByRole('button', { name: 'Put on the bottom' }).first();
      await passStackUntil(page, bottom);
      await bottom.click();
      await passStackUntil(page, hand(page, 'Research the Deep'));
      await expect(hand(page, 'Plains')).toBeVisible();
    },
    'phabine-bosss-confidant-parley': async (page) => {
      const declare = page.getByRole('button', { name: /Declare attackers/ });
      await passUntil(page, declare);
      await declare.click();
      const rows = page.locator('.combat-assignment-row');
      await expect(rows).toHaveCount(3);
      for (let i = 0; i < 3; i++) await rows.nth(i).getByRole('button', { name: 'P2' }).click();
      await page.getByRole('button', { name: 'Confirm attacks' }).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '29' }));
      await expect(hand(page, 'Plains')).toBeVisible();
    },
    'scapeshift-two-for-two': async (page) => {
      await castOnly(page, 'Scapeshift');
      for (let i = 0; i < 2; i++) await keepChoosing(page, 'P1', 'Forest');
      await decide(page, 'Done');
      await pickEach(page, ['Island', 'Plains']);
      await passStackUntil(page, tapBadge(page, 'P1', 'Plains'));
      await expect(tapBadge(page, 'P1', 'Island')).toBeVisible();
      await expect(permanent(page, 'P1', 'Swamp')).toHaveCount(0);
    },
    'snort-who-discarded': async (page) => {
      await castOnly(page, 'Snort');
      await decide(page, 'Discard hand');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(life(page, 'P3')).toHaveText('40');
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'flux-each-player': async (page) => {
      await castOnly(page, 'Flux');
      const bear = cardChoice(page, 'Scenario Bear', 'Discard');
      await passStackUntil(page, bear);
      await bear.click();
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Plains')).toBeVisible();
      await expect(inZone(page, 'P2', 'Graveyard', 'Swamp')).toHaveCount(1);
    },
    'repeal-exactly-x': async (page) => {
      await castWithXAt(page, 'Repeal', 3, ['P2', 'Scenario Hulk']);
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(permanent(page, 'P2', 'Scenario Hulk')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toBeVisible();
    },
    'dominating-vampire-counts-vampires': async (page) => {
      await castOnly(page, 'Dominating Vampire');
      const bear = permanent(page, 'P2', 'Scenario Bear').first();
      await passStackUntil(page, bear.and(page.locator('.targetable')));
      await expect(permanent(page, 'P2', 'Scenario Hulk')).not.toHaveClass(/targetable/);
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'haste'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'defy-death-angel-counters': async (page) => {
      await castAtGraveyard(page, 'Defy Death', 'P1', 'Scenario Angel');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Angel', '4/4'));
    },
    'congregation-at-dawn-three-on-top': async (page) => {
      await castOnly(page, 'Congregation at Dawn');
      await pickEach(page, ['Scenario Ogre', 'Scenario Imp', 'Scenario Bear']);
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
    },
    'planar-genesis-card-to-hand': async (page) => {
      await castOnly(page, 'Planar Genesis');
      await decide(page, 'Put none of them');
      await pickEach(page, ['Scenario Ogre']);
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(0);
    },
    'volcanic-spite-swap-a-card': async (page) => {
      await castTargeting(page, 'Volcanic Spite', ['P2', 'Scenario Bear']);
      const island = cardChoice(page, 'Island', 'Put on bottom');
      await passStackUntil(page, island);
      await island.click();
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Island')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'another-chance-mills-first': async (page) => {
      await castOnly(page, 'Another Chance');
      await decide(page, 'Mill');
      await pickEach(page, ['Scenario Bear', 'Scenario Ogre']);
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(hand(page, 'Scenario Bear')).toBeVisible();
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'consuming-vapors-gains-toughness': async (page) => {
      await castAtSeat(page, 'Consuming Vapors', 'P2');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Hulk')).toHaveCount(1);
    },
    'neoform-one-more': async (page) => {
      await castOnly(page, 'Neoform');
      const guard = searchChoice(page, 'Scenario Guard');
      await passStackUntil(page, guard);
      await expect(searchChoice(page, 'Scenario Hulk')).toHaveCount(0);
      await guard.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Guard', '3/3'));
    },
    'bontus-last-reckoning-lands-stay-tapped': async (page) => {
      await castOnly(page, "Bontu's Last Reckoning");
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P1', 'Mountain')).toBeVisible();
    },
    'commanders-plate-protection': async (page) => {
      await activateAtPermanent(page, "Commander's Plate", /commander/, ['P1', 'Scenario Captain']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Captain', '6/6'));
    },
    'nesting-grounds-move': async (page) => {
      await startActivation(page, 'Nesting Grounds', /Move/);
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      await permanent(page, 'P2', 'Forest').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P2', 'Forest').locator('.counters').filter({ hasText: 'stun' }),
      );
    },
    'emry-lurker-of-the-loch-cast': async (page) => {
      await activateAtGraveyard(page, 'Emry, Lurker of the Loch', 'Scenario Gem');
      await castFromGraveyard(page, 'Scenario Gem');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gem'));
    },
    'windbrisk-heights-enters': async (page) => {
      await playLand(page, 'Windbrisk Heights');
      await passStackUntil(page, panelPick(page, 'Plains'));
      await panelPick(page, 'Plains').click();
      await expect(tapBadge(page, 'P1', 'Windbrisk Heights')).toHaveCount(1);
    },
    'loot-exuberant-explorer-dig': async (page) => {
      await activateNamed(page, 'Loot, Exuberant Explorer', /Look/);
      await passStackUntil(page, panelPick(page, 'Scenario Robot'));
      await panelPick(page, 'Scenario Robot').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Robot'));
    },
    'priest-of-forgotten-gods-toll': async (page) => {
      await activateNamed(page, 'Priest of Forgotten Gods', /Any number/);
      await passStackUntil(page, page.getByRole('button', { name: /^(Target )?P2|Bot/ }).first());
      await page
        .getByRole('button', { name: /^(Target )?P2|Bot/ })
        .first()
        .click();
    },
    'goblin-welder-swap': async (page) => {
      await startActivation(page, 'Goblin Welder', /./);
      await permanent(page, 'P1', 'Scenario Gem').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Robot').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Robot'));
      await expect(permanent(page, 'P1', 'Scenario Gem')).toHaveCount(0);
    },
    'diamond-city-shield': async (page) => {
      await castOnly(page, 'Scenario Archer');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Archer'));
      await castOnly(page, 'Scenario Rat');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Rat'));
      await activateAtPermanent(page, 'Diamond City', /Move/, ['P1', 'Scenario Archer']);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Archer').locator('.counters').filter({ hasText: 'shield' }),
      );
    },
    'axgard-armory-search': async (page) => {
      await activateNamed(page, 'Axgard Armory', /Search/);
      await passStackUntil(page, panelPick(page, 'Scenario Halo'));
      await panelPick(page, 'Scenario Halo').click();
      await passStackUntil(page, panelPick(page, 'Scenario Blade'));
      await panelPick(page, 'Scenario Blade').click();
      await passStackUntil(page, hand(page, 'Scenario Halo'));
      await passStackUntil(page, hand(page, 'Scenario Blade'));
    },
    'scavenged-brawler-counters': async (page) => {
      const thumb = graveyardThumb(page, 'Scavenged Brawler');
      await passUntil(page, thumb.and(actionable(page)));
      await thumb.click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '6/6'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'lifelink')).toHaveCount(1);
    },
    'chaos-wand-cast': async (page) => {
      await activateAtPlayer(page, 'Chaos Wand', 'P2');
      await passStackUntil(page, page.getByRole('button', { name: /Cast for free/ }).first());
      await page
        .getByRole('button', { name: /Cast for free/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'cleaver-skaab-copies': async (page) => {
      await activateNamed(page, 'Cleaver Skaab', /Create/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ghoul'));
      await passStackUntil(page, stackedTokens(page, 'Scenario Ghoul', 2));
    },
    'pyre-of-heroes-upgrade': async (page) => {
      await activateNamed(page, 'Pyre of Heroes', /Search/);
      await passStackUntil(page, panelPick(page, 'Scenario Elder'));
      await panelPick(page, 'Scenario Elder').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Elder'));
    },
    'oriq-loremage-bury': async (page) => {
      await activateNamed(page, 'Oriq Loremage', /Search/);
      await passStackUntil(page, panelPick(page, 'Scenario Tale'));
      await panelPick(page, 'Scenario Tale').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Oriq Loremage', '4/4'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Tale'));
    },
    'moria-scavenger-amass': async (page) => {
      await activateNamed(page, 'Moria Scavenger', /Draw/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Orc Army', '1/1'));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'grindstone-repeat': async (page) => {
      await activateAtPlayer(page, 'Grindstone', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rat'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Island'));
    },
    'will-scion-of-peace-discount': async (page) => {
      await castOnly(page, 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await activateNamed(page, 'Will, Scion of Peace', /cost/);
      await castOnly(page, 'Scenario Choir');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '50' }));
    },
    'stiltzkin-moogle-merchant-trade': async (page) => {
      await startActivation(page, 'Stiltzkin, Moogle Merchant', /gains control/);
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await permanent(page, 'P1', 'Scenario Gem').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Gem'));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'audacious-reshapers-reshape': async (page) => {
      await activateNamed(page, 'Audacious Reshapers', /Reveal/);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Robot'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
    },
    'goblin-charbelcher-mountain': async (page) => {
      await activateAtPlayer(page, 'Goblin Charbelcher', 'P2');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Keep the current|Keep current/ }).first(),
      );
      await page
        .getByRole('button', { name: /Keep the current|Keep current/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'kaza-roil-chaser-discount': async (page) => {
      await activateNamed(page, 'Kaza, Roil Chaser', /next/);
      await castOnly(page, 'Scenario Spark');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '47' }));
    },
    'echo-perceptive-prodigy-copy': async (page) => {
      await activateNamed(page, 'Scenario Tapper', /gain 3/);
      await activateAtStack(page, 'Echo, Perceptive Prodigy', /Copy/, /You gain 3 life/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'wonderscape-sage-town': async (page) => {
      await activateNamed(page, 'Wonderscape Sage', /Draw/);
      await passStackUntil(page, hand(page, 'Island'));
      await expect(hand(page, 'Scenario Town')).toHaveCount(1);
    },
    'sly-instigator-goad': async (page) => {
      await activateAtPermanent(page, 'Sly Instigator', /Until/, ['P2', 'Scenario Bear']);
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
    },
    'tariel-reckoner-of-souls-reckon': async (page) => {
      await activateAtPlayer(page, 'Tariel, Reckoner of Souls', 'P2');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'nico-minoru-runaway-witchbreaker': async (page) => {
      await activateNamed(page, 'Nico Minoru, Runaway', /Exile/);
      await passStackUntil(page, page.getByRole('button', { name: /Cast for free/ }).first());
      await page
        .getByRole('button', { name: /Cast for free/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'willowdusk-essence-seer-grow': async (page) => {
      await castOnly(page, 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await activateAtPermanent(page, 'Willowdusk, Essence Seer', /Choose/, [
        'P1',
        'Scenario Bear',
      ]);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
    },
    'elsewhere-flask-islands': async (page) => {
      await activateNamed(page, 'Elsewhere Flask', /basic land type/);
      await passStackUntil(page, page.getByRole('button', { name: /Island/ }).first());
      await page
        .getByRole('button', { name: /Island/ })
        .first()
        .click();
      await castOnly(page, 'Scenario Drown');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '47' }));
    },
    'gilt-leaf-archdruid-lands': async (page) => {
      await activateAtPlayer(page, 'Gilt-Leaf Archdruid', 'P2');
      for (let i = 0; i < 6; i++) {
        const druid = page
          .locator('.human-zone .object.targetable, .human-zone .object.actionable')
          .first();
        await expect(druid).toBeVisible();
        await druid.click();
        // Each tap is its own decision, so take its Confirm before looking for the next Druid.
        await confirmButton(page).click();
        await expect(confirmButton(page)).toBeHidden();
      }
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
      await passStackUntil(page, permanent(page, 'P1', 'Swamp'));
    },
    'instrument-of-the-bards-legend': async (page) => {
      await activateNamed(page, 'Instrument of the Bards', /Search/);
      await passStackUntil(page, panelPick(page, 'Scenario Captain'));
      await panelPick(page, 'Scenario Captain').click();
      await passStackUntil(page, hand(page, 'Scenario Captain'));
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
    },
    'band-together-two-hit-one': async (page) => {
      await castTargeting(page, 'Band Together', ['P2', 'Scenario Hulk']);
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Ogre'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Hulk'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toBeVisible();
    },
    'fear-fire-foes-burns-neighbours': async (page) => {
      await castWithXAt(page, 'Fear, Fire, Foes!', 3, ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Goblin')).toBeVisible();
    },
    'play-with-fire-player-scry': async (page) => {
      await castAtSeat(page, 'Play with Fire', 'P2');
      const bottom = page.getByRole('button', { name: /on (the )?bottom/ }).first();
      await passStackUntil(page, bottom);
      await expect(life(page, 'P2')).toHaveText('38');
      await bottom.click();
      await passStackUntil(page, logLine(page, /scry|scries/i));
    },
    'lost-to-legend-fourth-from-top': async (page) => {
      await castTargeting(page, 'Lost to Legend', ['P2', 'Scenario Relic']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Lost to Legend'));
      await expect(permanent(page, 'P2', 'Scenario Relic')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Relic')).toHaveCount(0);
    },
    'oblation-owner-draws-two': async (page) => {
      await castTargeting(page, 'Oblation', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Oblation'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
      await expect(page.locator('.human-zone .hand-card')).toHaveCount(2);
    },
    'echoing-return-all-copies': async (page) => {
      await castAtGraveyard(page, 'Echoing Return', 'P1', 'Scenario Bear');
      await passStackUntil(page, hand(page, 'Scenario Bear').first());
      await expect(hand(page, 'Scenario Bear')).toHaveCount(2);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'legions-to-ashes-exiles-tokens': async (page) => {
      await castOnly(page, 'Scenario Twins');
      await passStackUntil(page, permanent(page, 'P2', 'Soldier').first());
      await castTargeting(page, 'Legions to Ashes', ['P2', 'Soldier']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Legions to Ashes'));
      await expect(permanent(page, 'P2', 'Soldier')).toHaveCount(0);
      await expect(permanent(page, 'P3', 'Soldier').first()).toBeVisible();
    },
    'mists-of-lorien-same-mana-value': async (page) => {
      await castTargeting(page, 'Mists of Lórien', ['P2', 'Scenario Angel']);
      await passStackUntil(page, hand(page, 'Scenario Relic'));
      await expect(permanent(page, 'P2', 'Scenario Angel')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toBeVisible();
    },
    'dread-summons-zombies-for-creatures': async (page) => {
      await castWithX(page, 'Dread Summons', 2);
      await passStackUntil(page, stackedTokens(page, 'Zombie', 3));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Imp')).toHaveCount(1);
    },
    'malboro-bad-breath': async (page) => {
      await castOnly(page, 'Malboro');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P3')).toHaveText('38');
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Exile', 'Forest')).toHaveCount(1);
    },
    'hobbits-sting-two-counts-added': async (page) => {
      await castOnly(page, 'Scenario Snack');
      await passStackUntil(page, permanent(page, 'P1', 'Food'));
      await castTargeting(page, "Hobbit's Sting", ['P2', 'Scenario Imp']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Imp'));
    },
    'rot-hulk-up-to-opponents': async (page) => {
      await castOnly(page, 'Rot Hulk');
      const zombie = page.getByRole('button', { name: /^Target Scenario Zombie/ }).first();
      await passStackUntil(page, zombie);
      await expect(page.getByRole('button', { name: /^Target Scenario Bear/ })).toHaveCount(0);
      await zombie.click();
      await zombie.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Zombie').first());
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Zombie')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'incremental-blight-one-two-three': async (page) => {
      await startCast(page, 'Incremental Blight');
      for (const target of ['Scenario Hulk', 'Scenario Bear', 'Scenario Ogre']) {
        const chosen = permanent(page, 'P2', target).first();
        await expect(chosen).toHaveClass(/targetable|actionable/);
        await chosen.click();
      }
      await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Hulk', '3/3'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'ruinous-intrusion-counters-from-value': async (page) => {
      await startCast(page, 'Ruinous Intrusion');
      for (const [seat, target] of [
        ['P2', 'Scenario Relic'],
        ['P1', 'Scenario Bear'],
      ] as const) {
        const chosen = permanent(page, seat, target).first();
        await expect(chosen).toHaveClass(/targetable|actionable/);
        await chosen.click();
      }
      await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Relic')).toHaveCount(1);
    },
    'change-of-fortune-counts-discards': async (page) => {
      await castOnly(page, 'Change of Fortune');
      const island = cardChoice(page, 'Island', 'Discard');
      await passStackUntil(page, island);
      await island.click();
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Forest')).toBeVisible();
      await expect(hand(page, 'Wastes')).toHaveCount(0);
    },
    'infested-thrinax-watches-this-turn': async (page) => {
      await castOnly(page, 'Infested Thrinax');
      await passStackUntil(page, permanent(page, 'P1', 'Infested Thrinax'));
      const onStack = page.locator('.stack li');
      if (await visibleSoon(onStack.first()))
        await page.getByRole('button', { name: 'Pass priority' }).first().click();
      await expect(onStack).toHaveCount(0);
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, stackedTokens(page, 'Saproling', 3));
    },
    'second-sunrise-died-this-turn': async (page) => {
      await castOnly(page, 'Scenario Wipe');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await castOnly(page, 'Second Sunrise');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toBeVisible();
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Imp')).toHaveCount(1);
    },
    'protean-hulk-total-of-six': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Protean Hulk']);
      await pickEach(page, ['Scenario Angel', 'Scenario Hulk']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Hulk'));
      await expect(permanent(page, 'P1', 'Scenario Angel')).toBeVisible();
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'fade-from-history-bears-first': async (page) => {
      await castOnly(page, 'Fade from History');
      await passStackUntil(page, permanent(page, 'P2', 'Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Bear')).toHaveCount(0);
    },
    'luminate-primordial-one-for-each': async (page) => {
      await castOnly(page, 'Luminate Primordial');
      for (const target of ['Scenario Ogre', 'Scenario Hulk']) {
        const pick = page.getByRole('button', { name: `Target ${target}` }).first();
        await passStackUntil(page, pick);
        await pick.click();
      }
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '44' }));
      await expect(life(page, 'P2')).toHaveText('43');
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Ogre')).toHaveCount(1);
    },
    'rattleback-apothecary-menace-or-lifelink': async (page) => {
      await castAtSeat(page, 'Scenario Bolt', 'P2');
      const lifelink = page.getByRole('button', { name: /gains lifelink/ }).first();
      await passStackUntil(page, lifelink);
      await lifelink.click();
      await passStackUntil(page, keyword(page, 'P1', 'Rattleback Apothecary', 'lifelink'));
    },
    'sister-of-silence-counters-instant': async (page) => {
      await castOnly(page, 'Scenario Study');
      await castOnly(page, 'Sister of Silence');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Study'));
      await expect(permanent(page, 'P1', 'Sister of Silence')).toBeVisible();
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'undergrowth-champion-shield': async (page) => {
      await playLand(page, 'Forest');
      await passStackUntil(page, powerToughness(page, 'P1', 'Undergrowth Champion', '3/3'));
      await castTargeting(page, 'Scenario Flare', ['P1', 'Undergrowth Champion']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Undergrowth Champion', '2/2'));
    },
    'ugins-conjurant-shed': async (page) => {
      await castWithX(page, "Ugin's Conjurant", 5);
      await passStackUntil(page, powerToughness(page, 'P1', "Ugin's Conjurant", '5/5'));
      await castTargeting(page, 'Scenario Flare', ['P1', "Ugin's Conjurant"]);
      await passStackUntil(page, powerToughness(page, 'P1', "Ugin's Conjurant", '2/2'));
    },
    'phyrexian-vindicator-reflect': async (page) => {
      await castTargeting(page, 'Scenario Ray', ['P1', 'Phyrexian Vindicator']);
      await passStackUntil(
        page,
        page
          .locator('.opponent[data-seat="P2"].targetable, .opponent[data-seat="P2"] .targetable')
          .first(),
      );
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, permanent(page, 'P1', 'Phyrexian Vindicator'));
    },
    'worship-one-life': async (page) => {
      await castAtSeat(page, 'Scenario Blast', 'P1');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '1' }));
    },
    'platinum-emperion-fixed': async (page) => {
      await castOnly(page, 'Scenario Toll');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Toll'));
      await castOnly(page, 'Scenario Mend');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Mend'));
      await castAtSeat(page, 'Scenario Blast', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Blast'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'exquisite-archangel-save': async (page) => {
      await castAtSeat(page, 'Scenario Blast', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Exquisite Archangel'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'the-golden-throne-life-support': async (page) => {
      await castAtSeat(page, 'Scenario Blast', 'P1');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'The Golden Throne'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '1' }));
    },
    'martyrs-cause-shield': async (page) => {
      await activateAtPlayer(page, "Martyr's Cause", 'P1');
      await chooseOnBoard(page, 'Scenario Bear');
      await passStackUntil(page, cardChoice(page, 'Scenario Pinger', 'Choose'));
      await cardChoice(page, 'Scenario Pinger', 'Choose').click();
      await activateAtPlayer(page, 'Scenario Pinger', 'P1');
      await expect(tapBadge(page, 'P1', 'Scenario Pinger')).toHaveCount(1);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'penance-red-spell': async (page) => {
      await castAtSeat(page, 'Scenario Burn', 'P1');
      await activateOnly(page, 'Penance');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Burn'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'dark-sphere-half': async (page) => {
      await castAtSeat(page, 'Scenario Burn', 'P1');
      await activateOnly(page, 'Dark Sphere');
      await passStackUntil(page, cardChoice(page, 'Scenario Burn', 'Choose'));
      await cardChoice(page, 'Scenario Burn', 'Choose').click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Dark Sphere'));
    },
    'eiganjo-castle-guard': async (page) => {
      await activateAtPermanent(page, 'Eiganjo Castle', /Prevent/, ['P1', 'Scenario Captain']);
      await castTargeting(page, 'Scenario Flare', ['P1', 'Scenario Captain']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Flare'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Captain'));
    },
    'luck-bobblehead-roll': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Luck Bobblehead').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions').getByRole('button', { name: /Roll/ }).first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, logLine(page, /roll/i));
    },
    'agility-bobblehead-rush': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Agility Bobblehead').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions').getByRole('button', { name: /haste/ }).first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /Scenario Bear/ }).first());
      await page
        .getByRole('button', { name: /Scenario Bear/ })
        .first()
        .click();
      await expect(keyword(page, 'P1', 'Scenario Bear', 'haste')).toHaveCount(1);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'endurance-bobblehead-endure': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Endurance Bobblehead').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /indestructible/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /Scenario Bear/ }).first());
      await page
        .getByRole('button', { name: /Scenario Bear/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/2'));
      await castTargeting(page, 'Scenario Strike', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Strike'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'perception-bobblehead-cast': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Perception Bobblehead').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions').getByRole('button', { name: /Look/ }).first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /Cast for free/ }).first());
      await page
        .getByRole('button', { name: /Cast for free/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'oona-queen-of-the-fae-rogues': async (page) => {
      const source = permanent(page, 'P1', 'Oona, Queen of the Fae').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('3');
      await row.getByRole('button').click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /blue/i }).first());
      await page.getByRole('button', { name: /blue/i }).first().click();
      await passStackUntil(page, stackedTokens(page, 'Faerie Rogue', 2));
    },
    'hex-parasite-feed': async (page) => {
      const source = permanent(page, 'P1', 'Hex Parasite').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /Remove a/ }).first());
      await page
        .getByRole('button', { name: /Remove a/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /Remove a/ }).first());
      await page
        .getByRole('button', { name: /Remove a/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Hex Parasite', '3/1'));
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Bear', '2/2'));
    },
    'horde-of-notions-play': async (page) => {
      await activateAtGraveyard(page, 'Horde of Notions', 'Scenario Cinder');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^Cast$|^Cast Scenario Cinder/ }).first(),
      );
      await page
        .getByRole('button', { name: /^Cast$|^Cast Scenario Cinder/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cinder'));
    },
    'elven-passage-behold': async (page) => {
      await activateNamed(page, 'Elven Passage', /Search/);
      await passStackUntil(page, panelPick(page, 'Forest'));
      await panelPick(page, 'Forest').click();
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'lena-selfless-champion-save': async (page) => {
      await activateOnly(page, 'Lena, Selfless Champion');
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
      await castTargeting(page, 'Scenario Strike', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Strike'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'night-soil-grow': async (page) => {
      await activateOnly(page, 'Night Soil');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Exile'));
      await cardChoice(page, 'Scenario Bear', 'Exile').click();
      await passStackUntil(page, permanent(page, 'P1', 'Saproling'));
    },
    'gristle-glutton-blight': async (page) => {
      await activateOnly(page, 'Gristle Glutton');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Blight'));
      await cardChoice(page, 'Scenario Bear', 'Blight').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '1/1'));
      await passStackUntil(page, hand(page, 'Swamp'));
    },
    'beguiler-of-wills-beguile': async (page) => {
      await activateAtPermanent(page, 'Beguiler of Wills', /control/, ['P2', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'oath-of-teferi-twice': async (page) => {
      await castOnly(page, 'Oath of Teferi');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Shrine')
          .and(page.locator('.targetable, .actionable'))
          .first(),
      );
      await permanent(page, 'P1', 'Scenario Shrine').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Shrine'));
      await activateOnly(page, 'Scenario Walker');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await activateOnly(page, 'Scenario Walker');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
    },
    'inquisitive-glimmer-room': async (page) => {
      await startCastMode(page, "Dollmaker's Shop // Porcelain Gallery", /as Dollmaker's Shop/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const room = permanent(page, 'P1', "Dollmaker's Shop").first();
      await passStackUntil(page, room);
      await passUntil(page, room.and(actionable(page)));
      await room.click();
      const unlock = page.getByRole('button', { name: /Unlock Porcelain Gallery/ }).first();
      if (await visibleSoon(unlock)) await unlock.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', "Dollmaker's Shop // Porcelain Gallery"));
    },
    'nowhere-to-run-warden': async (page) => {
      await castOnly(page, 'Nowhere to Run');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Warden', '2/2'));
      await castTargeting(page, 'Scenario Flare', ['P2', 'Scenario Warden']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Warden'));
    },
    'detection-tower-reveal': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Detection Tower').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /hexproof/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Flare').and(actionable(page)));
      await castAtSeat(page, 'Scenario Flare', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'indomitable-might-through': async (page) => {
      await castTargeting(page, 'Indomitable Might', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, page.getByRole('button', { name: /^Deal 5 damage to P2/ }).first());
      await page
        .getByRole('button', { name: /^Deal 5 damage to P2/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Ogre'));
    },
    'containment-priest-reanimate': async (page) => {
      await startCast(page, 'Scenario Rise');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Ogre').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'nemata-primeval-warden-grow': async (page) => {
      await castTargeting(page, 'Scenario Zap', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Saproling'));
      await activateNamed(page, 'Nemata, Primeval Warden', /gets/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Nemata, Primeval Warden', '5/6'));
      await expect(permanent(page, 'P1', 'Saproling')).toHaveCount(0);
    },
    'nemata-primeval-warden-draw': async (page) => {
      const zap = hand(page, 'Scenario Zap').first();
      await passUntil(page, zap.and(actionable(page)));
      await zap.click();
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Saproling'));
      await castTargeting(page, 'Scenario Zap', ['P2', 'Scenario Captain']);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Saproling').locator('.stack-count-badge').filter({ hasText: '×2' }),
      );
      await activateNamed(page, 'Nemata, Primeval Warden', /Draw/);
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Saproling')).toHaveCount(0);
    },
    'jubilant-skybonder-tax': async (page) => {
      await startCast(page, 'Scenario Flare');
      await expect(page.locator('.cost-chip').first()).toHaveText('{1}');
      await permanent(page, 'P2', 'Jubilant Skybonder').first().click();
      // Its target makes it cost more, and the table says so before it's cast.
      await expect(page.locator('.cost-chip').first()).toHaveText('{3}');
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Jubilant Skybonder'));
    },
    'kasmina-enigmatic-mentor-tax': async (page) => {
      await startCast(page, 'Scenario Flare');
      await expect(page.locator('.cost-chip').first()).toHaveText('{1}');
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      // Its target makes it cost more, and the table says so before it's cast.
      await expect(page.locator('.cost-chip').first()).toHaveText('{3}');
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'kasmina-enigmatic-mentor-wizard': async (page) => {
      await activateOnly(page, 'Kasmina, Enigmatic Mentor');
      await passStackUntil(page, permanent(page, 'P1', 'Wizard'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
    },
    'leonin-shikari-ambush': async (page) => {
      await equipTo(page, 'Scenario Blade', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/2'));
    },
    'o-naginata-falls-off': async (page) => {
      await equipTo(page, 'O-Naginata', 'Scenario Captain');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Captain', '6/5'));
      await expect(keyword(page, 'P1', 'Scenario Captain', 'trample')).toHaveCount(1);
      await castTargeting(page, 'Scenario Shrink', ['P1', 'Scenario Captain']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Captain', '-1/5'));
      await expect(keyword(page, 'P1', 'Scenario Captain', 'trample')).toHaveCount(0);
    },
    'frenzied-saddlebrute-rush': async (page) => {
      await castOnly(page, 'Frenzied Saddlebrute');
      await passStackUntil(page, permanent(page, 'P1', 'Frenzied Saddlebrute'));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await attack(page, [
        ['Frenzied Saddlebrute', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
    },
    'siege-behemoth-stampede': async (page) => {
      await attack(page, [
        ['Siege Behemoth', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, page.getByRole('button', { name: /^Deal 2 damage to P2/ }).first());
      await page
        .getByRole('button', { name: /^Deal 2 damage to P2/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '31' }));
    },
    'feral-hydra-feed': async (page) => {
      await castWithX(page, 'Feral Hydra', 2);
      await passStackUntil(page, powerToughness(page, 'P1', 'Feral Hydra', '2/2'));
      await activateOnly(page, 'Feral Hydra');
      await passStackUntil(page, powerToughness(page, 'P1', 'Feral Hydra', '4/4'));
    },
    'nephalia-academy-keep': async (page) => {
      await passStackUntil(page, page.getByRole('button', { name: /^Reveal Island/ }).first());
      await page
        .getByRole('button', { name: /^Reveal Island/ })
        .first()
        .click();
      await expect(hand(page, 'Island')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(0);
    },
    'wilt-leaf-liege-discard': async (page) => {
      await passStackUntil(page, permanent(page, 'P1', 'Wilt-Leaf Liege'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Cub', '2/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Knight', '2/2'));
    },
    'masako-the-humorless-block': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Ogre' })
        .getByRole('button', { name: /Scenario Bear/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'head-of-the-hunt-wolf': async (page) => {
      await castTargeting(page, 'Scenario Zap', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Wolf'));
    },
    'winota-joiner-of-forces-human-joins': async (page) => {
      await attack(page, [
        ['Winota, Joiner of Forces', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passStackUntil(
        page,
        cardChoice(page, 'Scenario Saint', 'Put onto the battlefield tapped'),
      );
      await cardChoice(page, 'Scenario Saint', 'Put onto the battlefield tapped').click();
      await cardChoice(page, 'P2', 'Attack').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await expect(keyword(page, 'P1', 'Scenario Saint', 'indestructible')).toHaveCount(1);
    },
    'arthur-marigold-knight-back-to-hand': async (page) => {
      await attack(page, [
        ['Arthur, Marigold Knight', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passStackUntil(
        page,
        cardChoice(page, 'Scenario Ogre', 'Put onto the battlefield tapped'),
      );
      await cardChoice(page, 'Scenario Ogre', 'Put onto the battlefield tapped').click();
      await cardChoice(page, 'P2', 'Attack').click();
      await passUntil(page, hand(page, 'Scenario Ogre'));
    },
    'kaalia-zenith-seeker-one-of-each': async (page) => {
      await castOnly(page, 'Kaalia, Zenith Seeker');
      for (const card of ['Scenario Angel', 'Scenario Demon', 'Scenario Dragon']) {
        await passStackUntil(page, cardChoice(page, card, 'Put into your hand'));
        await cardChoice(page, card, 'Put into your hand').click();
      }
      await expect(hand(page, 'Scenario Dragon')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'contagious-vorrac-no-land-proliferates': async (page) => {
      await castOnly(page, 'Contagious Vorrac');
      const none = page.getByRole('button', { name: /^Put none of them/ }).first();
      await passStackUntil(page, none);
      await none.click();
      await proliferateOne(page, 'Scenario Ogre');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '5/5'));
    },
    'eivor-wolf-kissed-saga-and-land': async (page) => {
      await attack(page, [['Eivor, Wolf-Kissed', 'P2']]);
      await passUntil(page, cardChoice(page, 'Scenario Saga', 'Put onto the battlefield'));
      await cardChoice(page, 'Scenario Saga', 'Put onto the battlefield').click();
      await cardChoice(page, 'Island', 'Put onto the battlefield').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Saga'));
      await expect(permanent(page, 'P1', 'Island')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Plains').first()).toBeAttached();
    },
    'cache-grab-squirrel-returned': async (page) => {
      await castOnly(page, 'Cache Grab');
      await passStackUntil(page, cardChoice(page, 'Scenario Squirrel', 'Return'));
      await cardChoice(page, 'Scenario Squirrel', 'Return').click();
      await passStackUntil(page, permanent(page, 'P1', 'Food'));
      await expect(hand(page, 'Scenario Squirrel')).toHaveCount(1);
    },
    'old-rutstein-land-milled': async (page) => {
      await castOnly(page, 'Old Rutstein');
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
      await expect(permanent(page, 'P1', 'Insect')).toHaveCount(0);
    },
    'villainous-wealth-casts-theirs': async (page) => {
      await startCast(page, 'Villainous Wealth');
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const free = cardChoice(page, 'Scenario Bear', 'Cast for free');
      await passStackUntil(page, free);
      await free.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Colossus'));
    },
    'lord-of-the-void-takes-a-creature': async (page) => {
      await attack(page, [['Lord of the Void', 'P2']]);
      await passUntil(page, cardChoice(page, 'Scenario Ogre', 'Put onto the battlefield'));
      await cardChoice(page, 'Scenario Ogre', 'Put onto the battlefield').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'bribery-their-creature': async (page) => {
      await castAtSeat(page, 'Bribery', 'P2');
      await passStackUntil(page, cardChoice(page, 'Scenario Colossus', 'Put onto the battlefield'));
      await cardChoice(page, 'Scenario Colossus', 'Put onto the battlefield').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
    },
    'delivery-moogle-from-graveyard': async (page) => {
      await castOnly(page, 'Delivery Moogle');
      const graveyard = page.getByRole('button', { name: 'Search graveyard', exact: true });
      await passStackUntil(page, graveyard.first());
      await graveyard.first().click();
      await expect(cardChoice(page, 'Scenario Relic', 'Put into your hand')).toHaveCount(0);
      await cardChoice(page, 'Scenario Shard', 'Put into your hand').click();
      await expect(hand(page, 'Scenario Shard')).toHaveCount(1);
    },
    'mesmeric-orb-untap-mills': async (page) => {
      await castTargeting(page, 'Scenario Untap', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Island'));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'charismatic-conqueror-tap-to-avoid': async (page) => {
      await castOnly(page, 'Scenario Bear');
      const tap = page.getByRole('button', { name: /^Tap Scenario Bear/ }).first();
      await passStackUntil(page, tap);
      await tap.click();
      await passStackUntil(page, tapBadge(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Vampire')).toHaveCount(0);
    },
    'pugnacious-hammerskull-attacks-alone': async (page) => {
      await attack(page, [['Pugnacious Hammerskull', 'P2']]);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Pugnacious Hammerskull').getByText(/stun/i).first(),
      );
    },
    'vexing-bauble-free-spell': async (page) => {
      await castOnly(page, 'Scenario Free');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Free'));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'diffusion-sliver-pay-or-counter': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Sliver']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Doom'));
      await expect(permanent(page, 'P2', 'Scenario Sliver')).toHaveCount(1);
    },
    'guardian-project-new-name': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, hand(page, 'Island'));
    },
    'noxious-gearhulk-gains-toughness': async (page) => {
      await castOnly(page, 'Noxious Gearhulk');
      await passStackUntil(page, page.getByRole('button', { name: 'Yes', exact: true }).first());
      await decide(page, 'Yes');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Hulk')).toHaveCount(1);
    },
    'noxious-gearhulk-target-survives': async (page) => {
      await castOnly(page, 'Noxious Gearhulk');
      await passStackUntil(page, page.getByRole('button', { name: 'Yes', exact: true }).first());
      await decide(page, 'Yes');
      await passStackUntil(page, logLine(page, /Noxious Gearhulk.*resolves/));
      await expect(permanent(page, 'P2', 'Scenario Idol')).toHaveCount(1);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'nightmare-shepherd-one-one-copy': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Hulk']);
      await passStackUntil(page, page.getByRole('button', { name: 'Yes', exact: true }).first());
      await decide(page, 'Yes');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Hulk', '1/1'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Hulk')).toHaveCount(1);
    },
    'enduring-vitality-returns-enchantment': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Enduring Vitality']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Doom'));
      const back = permanent(page, 'P1', 'Enduring Vitality');
      await passStackUntil(page, back);
      await expect(back.locator('.pt')).toHaveCount(0);
    },
    'volcanic-vision-returned-card-value': async (page) => {
      await castAtGraveyard(page, 'Volcanic Vision', 'P1', 'Scenario Big');
      await passStackUntil(page, hand(page, 'Scenario Big'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Hulk')).toHaveCount(1);
    },
    'settle-the-wreckage-lands-for-attackers': async (page) => {
      await passUntil(page, logLine(page, /attacks with 2 creatures/));
      await castAtSeat(page, 'Settle the Wreckage', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Ogre'));
      await passStackUntil(page, tapBadge(page, 'P2', 'Forest'));
      await expect(tapBadge(page, 'P2', 'Island')).toHaveCount(1);
    },
    'expel-the-interlopers-chosen-number': async (page) => {
      await castOnly(page, 'Expel the Interlopers');
      await passStackUntil(page, page.getByRole('button', { name: '3', exact: true }).first());
      await decide(page, '3');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Hulk'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'liliana-dreadhorde-general-ultimate': async (page) => {
      await activateNamed(page, 'Liliana, Dreadhorde General', /each opponent chooses/i);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Island'));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Ogre'));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Shrine'));
    },
    'oblivion-stone-fate': async (page) => {
      await activateNamed(page, 'Oblivion Stone', /Destroy each/);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Oblivion Stone'));
    },
    'ghost-vacuum-release': async (page) => {
      await startActivation(page, 'Ghost Vacuum', /Exile target/);
      await inZone(page, 'P2', 'Graveyard', 'Scenario Ogre').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Ogre'));
      await activateNamed(page, 'Ghost Vacuum', /Put each/);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '1/1'));
      await expect(keyword(page, 'P1', 'Scenario Ogre', 'flying')).toHaveCount(1);
    },
    'endless-sands-return': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Endless Sands').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Exile target/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      await passUntil(page, permanent(page, 'P1', 'Endless Sands').first().and(actionable(page)));
      await permanent(page, 'P1', 'Endless Sands')
        .first()
        .click({ position: { x: 12, y: 6 } });
      const back = page
        .locator('.source-actions')
        .getByRole('button', { name: /Return each/ })
        .first();
      if (await visibleSoon(back)) await back.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Endless Sands'));
    },
    'papalymo-totolymo-sacrifice': async (page) => {
      await castAtSeat(page, 'Scenario Flare', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await playLand(page, 'Wastes');
      await activateOnly(page, 'Papalymo Totolymo');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
    },
    'soulbright-flamekin-third': async (page) => {
      await activateAtPermanent(page, 'Soulbright Flamekin', /trample/, ['P1', 'Scenario Bear']);
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'trample'));
      await activateAtPermanent(page, 'Soulbright Flamekin', /trample/, ['P1', 'Scenario Bear']);
      await activateAtPermanent(page, 'Soulbright Flamekin', /trample/, ['P1', 'Scenario Bear']);
      await passStackUntil(page, page.getByRole('button', { name: /^Add/ }).first());
      await page.getByRole('button', { name: /^Add/ }).first().click();
      await castAtSeat(page, 'Scenario Blaze', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '32' }));
    },
    'sorin-the-mirthless-dig': async (page) => {
      await activateNamed(page, 'Sorin the Mirthless', /Look at the top/);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^Put it into your hand/ }).first(),
      );
      await page
        .getByRole('button', { name: /^Put it into your hand/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Scenario Ghoul'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
    },
    'moonsilver-key-rock': async (page) => {
      await activateOnly(page, 'Moonsilver Key');
      await passStackUntil(page, cardChoice(page, 'Scenario Rock', 'Put into your hand'));
      await cardChoice(page, 'Scenario Rock', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Scenario Rock'));
    },
    'campfire-gather': async (page) => {
      await activateNamed(page, 'Campfire', /Put all commanders/);
      await passStackUntil(page, page.getByRole('button', { name: /^Let Scenario Noble/ }).first());
      await page
        .getByRole('button', { name: /^Let Scenario Noble/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Scenario Noble'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Campfire'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'surveyors-scope-catch-up': async (page) => {
      await activateOnly(page, "Surveyor's Scope");
      await passStackUntil(page, cardChoice(page, 'Forest', 'Put onto the battlefield').first());
      await cardChoice(page, 'Forest', 'Put onto the battlefield').first().click();
      await cardChoice(page, 'Island', 'Put onto the battlefield').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
    },
    'abyssal-harvester-dream': async (page) => {
      await castTargeting(page, 'Scenario Zap', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      const source = permanent(page, 'P1', 'Abyssal Harvester').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P2', 'Graveyard', 'Scenario Ogre').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '4/4'));
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Ogre'));
    },
    'yenna-redtooth-regent-garb': async (page) => {
      await activateAtPermanent(page, 'Yenna, Redtooth Regent', /token/, ['P1', 'Scenario Garb']);
      await passStackUntil(page, page.getByText('choose a permanent to enchant'));
      await chooseOnBoard(page, 'Scenario Bear');
      await passStackUntil(page, page.getByRole('button', { name: /Keep Forest/ }).first());
      await page
        .getByRole('button', { name: /Keep Forest/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /Keep Island/ }).first());
      await page
        .getByRole('button', { name: /Keep Island/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /Keep .*current/ }).first());
      await page
        .getByRole('button', { name: /Keep .*current/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(tapBadge(page, 'P1', 'Yenna, Redtooth Regent')).toHaveCount(0);
    },
    'xu-ifit-osteoharmonist-bones': async (page) => {
      const source = permanent(page, 'P1', 'Xu-Ifit, Osteoharmonist').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Wisp').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Wisp', '1/1'));
      await expect(keyword(page, 'P1', 'Scenario Wisp', 'flying')).toHaveCount(0);
    },
    'scuttlemutt-paint': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Scuttlemutt').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /becomes/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^Make it white, blue$/ }).first(),
      );
      await page
        .getByRole('button', { name: /^Make it white, blue$/ })
        .first()
        .click();
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'hourglass-of-the-lost-turn': async (page) => {
      const glass = permanent(page, 'P1', 'Hourglass of the Lost').first();
      await passUntil(page, glass.and(actionable(page)));
      await glass.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('3');
      await row.getByRole('button').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ghoul'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Orb'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Hourglass of the Lost'));
    },
    'legions-initiative-ambush': async (page) => {
      await activateOnly(page, "Legion's Initiative");
      await passStackUntil(page, inZone(page, 'P1', 'Exile', "Legion's Initiative"));
      await attack(page, [['Scenario Imp', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'saffi-eriksdotter-save': async (page) => {
      await activateAtPermanent(page, 'Saffi Eriksdotter', /return/, ['P1', 'Scenario Ogre']);
      await castTargeting(page, 'Scenario Zap', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Saffi Eriksdotter'));
    },
    'mount-doom-cast-it-in': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Mount Doom').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Choose up to two/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /^Keep Scenario Bear/ }).first());
      await page
        .getByRole('button', { name: /^Keep Scenario Bear/ })
        .first()
        .click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^Keep Scenario Ghoul/ }).first(),
      );
      await page
        .getByRole('button', { name: /^Keep Scenario Ghoul/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ghoul'));
    },
    'arcum-dagsson-rebuild': async (page) => {
      await activateAtPermanent(page, 'Arcum Dagsson', /sacrifices/, ['P1', 'Scenario Robot']);
      await passStackUntil(page, page.getByRole('button', { name: /^Search/ }).first());
      await page
        .getByRole('button', { name: /^Search/ })
        .first()
        .click();
      await passStackUntil(page, cardChoice(page, 'Scenario Orb', 'Find'));
      await cardChoice(page, 'Scenario Orb', 'Find').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Orb'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Robot'));
    },
    'bonecache-overseer-dig': async (page) => {
      for (const total of ['42', '44', '46']) {
        const relic = graveyardThumb(page, 'Scenario Relic').first();
        await passUntil(page, relic.and(actionable(page)));
        await relic.click();
        if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
        await passStackUntil(page, life(page, 'P1').filter({ hasText: total }));
      }
      await activateOnly(page, 'Bonecache Overseer');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'eden-seat-of-the-sanctum-return': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Eden, Seat of the Sanctum').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Mill two/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /^Sacrifice Eden/ }).first());
      await page
        .getByRole('button', { name: /^Sacrifice Eden/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
      await inZone(page, 'P1', 'Graveyard', 'Scenario Ogre').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Eden, Seat of the Sanctum'));
    },
    'pox-thirds': async (page) => {
      await castOnly(page, 'Pox');
      await passStackUntil(page, cardChoice(page, 'Swamp', 'Sacrifice').first());
      await cardChoice(page, 'Swamp', 'Sacrifice').first().click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '13' }));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(life(page, 'P1').filter({ hasText: '26' })).toHaveCount(1);
    },
    'by-invitation-only-chosen-number': async (page) => {
      await castOnly(page, 'By Invitation Only');
      const one = page.getByRole('button', { name: /^Each player sacrifices 1 creature$/ }).first();
      await passStackUntil(page, one);
      await one.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(permanent(page, 'P2', 'Scenario Imp')).toHaveCount(1);
    },
    'awaken-the-erstwhile-zombie-for-each': async (page) => {
      await castOnly(page, 'Awaken the Erstwhile');
      await passStackUntil(page, permanent(page, 'P1', 'Zombie'));
      await passStackUntil(page, permanent(page, 'P2', 'Zombie').first());
      await expect(inZone(page, 'P1', 'Graveyard', 'Island').first()).toBeAttached();
    },
    'ghouls-night-out-one-from-each': async (page) => {
      await castOnly(page, "Ghouls' Night Out");
      await passStackUntil(page, cardChoice(page, 'Scenario Ogre', 'Choose'));
      await cardChoice(page, 'Scenario Ogre', 'Choose').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Angel'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Angel', 'decayed')).toHaveCount(1);
    },
    'necromantic-selection-destroyed-this-way': async (page) => {
      await castOnly(page, 'Necromantic Selection');
      await passStackUntil(page, cardChoice(page, 'Scenario Angel', 'Return'));
      await expect(cardChoice(page, 'Scenario Dragon', 'Return')).toHaveCount(0);
      await cardChoice(page, 'Scenario Angel', 'Return').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Angel'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Necromantic Selection'));
    },
    'rise-of-the-witch-king-another-card': async (page) => {
      await castOnly(page, 'Rise of the Witch-king');
      await passStackUntil(page, cardChoice(page, 'Scenario Relic', 'Return'));
      await expect(cardChoice(page, 'Scenario Elf', 'Return')).toHaveCount(0);
      await cardChoice(page, 'Scenario Relic', 'Return').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'skullwinder-opponent-too': async (page) => {
      await castOnly(page, 'Skullwinder');
      await passStackUntil(page, cardChoice(page, 'P2', 'Choose'));
      await cardChoice(page, 'P2', 'Choose').click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'brightmare-life-for-power': async (page) => {
      await castOnly(page, 'Brightmare');
      await chooseUpTo(page, ['Scenario Dragon'], false);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await expect(tapBadge(page, 'P2', 'Scenario Dragon')).toHaveCount(1);
    },
    'sunpearl-kirin-token-draws': async (page) => {
      await castOnly(page, 'Scenario Snack');
      await passStackUntil(page, permanent(page, 'P1', 'Food'));
      await castOnly(page, 'Sunpearl Kirin');
      await chooseUpTo(page, ['Food'], false);
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Food')).toHaveCount(0);
    },
    'phyrexian-obliterator-source-controller-pays': async (page) => {
      await castTargeting(page, 'Scenario Bolt', ['P2', 'Phyrexian Obliterator']);
      for (const land of ['Mountain', 'Island', 'Plains']) {
        await passStackUntil(page, cardChoice(page, land, 'Sacrifice'));
        await cardChoice(page, land, 'Sacrifice').click();
      }
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Plains'));
      await expect(permanent(page, 'P1', 'Swamp')).toHaveCount(1);
    },
    'toxin-sliver-damaged-creature': async (page) => {
      await attack(page, [['Scenario Sliver', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Wall'));
    },
    'curse-of-stalked-prey-enchanted-player': async (page) => {
      await castAtSeat(page, 'Curse of Stalked Prey', 'P2');
      await passStackUntil(page, page.getByText('Curse of Stalked Prey').first());
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Ogre', 'P3'],
      ]);
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await passUntil(page, life(page, 'P3').filter({ hasText: '37' }));
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '3/3')).toHaveCount(1);
    },
    'treetop-sentries-forage': async (page) => {
      await castOnly(page, 'Treetop Sentries');
      const use = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passStackUntil(page, use);
      await use.click();
      for (const land of ['Island', 'Plains', 'Swamp']) {
        await passStackUntil(page, cardChoice(page, land, 'Exile'));
        await cardChoice(page, land, 'Exile').click();
      }
      await passStackUntil(page, hand(page, 'Mountain'));
      await expect(inZone(page, 'P1', 'Exile', 'Swamp').first()).toBeAttached();
    },
    'wheel-and-deal-chosen-opponents': async (page) => {
      await castChoosing(page, 'Wheel and Deal', ['P2'], true);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(inZone(page, 'P3', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'ferropede-one-counter': async (page) => {
      await attack(page, [['Ferropede', 'P2']]);
      await passUntil(page, page.getByText(/Targets for Ferropede/i).first());
      await permanent(page, 'P2', 'Scenario Bear').click();
      await confirmButton(page).click();
      const use = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passStackUntil(page, use);
      await use.click();
      const counter = page.getByRole('button', { name: /^Remove a \+1\/\+1 counter/ }).first();
      await passStackUntil(page, counter);
      await counter.click();
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Bear', '3/3'));
    },
    'phyresis-outbreak-poison-shrinks': async (page) => {
      await castOnly(page, 'Phyresis Outbreak');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Ogre', '2/2'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '2/2')).toHaveCount(1);
    },
    'paradoxical-outcome-draw-for-each': async (page) => {
      await castChoosing(page, 'Paradoxical Outcome', ['Scenario Bear', 'Scenario Relic'], false);
      await passStackUntil(page, hand(page, 'Scenario Relic'));
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'scion-of-darkness-their-graveyard': async (page) => {
      await attack(page, [['Scion of Darkness', 'P2']]);
      const use = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passUntil(page, use);
      await use.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'cephalid-constable-that-many': async (page) => {
      await attack(page, [['Cephalid Constable', 'P2']]);
      await passUntil(page, page.getByRole('button', { name: /^Target Scenario Relic/ }).first());
      await chooseUpTo(page, ['Scenario Relic', 'Island'], false);
      await passUntil(page, logLine(page, /their owner's hand. resolves/));
      await expect(permanent(page, 'P2', 'Scenario Relic')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Plains')).toHaveCount(1);
    },
    'leadership-vacuum-commanders-leave': async (page) => {
      await castAtSeat(page, 'Leadership Vacuum', 'P2');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(permanent(page, 'P2', 'Scenario Hero')).toHaveCount(0);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'boldwyr-heavyweights-opponents-search': async (page) => {
      await castOnly(page, 'Boldwyr Heavyweights');
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Bear'));
    },
    'abundance-nonland': async (page) => {
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, page.getByRole('button', { name: /^Apply/ }).first());
      await page
        .getByRole('button', { name: /^Apply/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /^Nonland/ }).first());
      await page
        .getByRole('button', { name: /^Nonland/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'inspiring-leader-token': async (page) => {
      await castOnly(page, 'Scenario Muster');
      await passStackUntil(page, powerToughness(page, 'P1', 'Soldier', '3/3'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Captain', '2/2'));
    },
    'tavern-brawler-upkeep': async (page) => {
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Captain', '5/2'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Ghoul'));
    },
    'nerd-rage-attack': async (page) => {
      await castTargeting(page, 'Nerd Rage', ['P1', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Nerd Rage'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '28' }));
    },
    'haunted-one-undying': async (page) => {
      await activateOnly(page, 'Scenario Drummer');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Drummer', '4/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Knight', '3/1'));
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Knight']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Knight', '2/2'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Knight').locator('.counters').filter({ hasText: '+1/+1' }),
      );
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'eruth-tormented-prophet-draw': async (page) => {
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      const island = seatZone(page, 'P1', 'Exile')
        .locator('.zone-card-thumb')
        .filter({ has: page.getByRole('img', { name: 'Island', exact: true }) });
      await passStackUntil(page, island);
      await island.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
    },
    'scion-of-halaster-first-draw': async (page) => {
      await castOnly(page, 'Scenario Tome');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Put into your graveyard'));
      await cardChoice(page, 'Scenario Bear', 'Put into your graveyard').click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'acolyte-of-bahamut-dragon': async (page) => {
      await castOnly(page, 'Scenario Wyrm');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Wyrm'));
    },
    'dragon-cultist-blast': async (page) => {
      await castAtSeat(page, 'Scenario Blast', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passUntil(page, powerToughness(page, 'P1', 'Dragon', '4/4'));
      await expect(keyword(page, 'P1', 'Dragon', 'flying')).toHaveCount(1);
    },
    'chains-of-mephistopheles-discard': async (page) => {
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Discard'));
      await cardChoice(page, 'Scenario Bear', 'Discard').click();
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'glowcap-lantern-explore': async (page) => {
      await expect(libraryTop(page, 'Island')).toHaveCount(0);
      await equipTo(page, 'Glowcap Lantern', 'Scenario Bear');
      await passStackUntil(page, libraryTop(page, 'Island'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, hand(page, 'Island'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'mark-of-sakiko-mana': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'custody-battle-handover': async (page) => {
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
    },
    'reed-richards-smartest-man-draw': async (page) => {
      await castOnly(page, 'Scenario Tome');
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, hand(page, 'Mountain'));
      await passStackUntil(page, hand(page, 'Scenario Tome'));
      await expect(hand(page, 'Swamp')).toHaveCount(0);
    },
    'sundial-of-the-infinite-end': async (page) => {
      await activateOnly(page, 'Sundial of the Infinite');
      await passStackUntil(page, logLine(page, /ends the turn|ended/));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'obeka-brute-chronologist-end': async (page) => {
      await activateOnly(page, 'Obeka, Brute Chronologist');
      await passStackUntil(page, page.getByRole('button', { name: /^End the turn/ }).first());
      await page
        .getByRole('button', { name: /^End the turn/ })
        .first()
        .click();
      await passStackUntil(page, logLine(page, /ends the turn|ended/));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'time-stop-own-spell': async (page) => {
      await castTargeting(page, 'Scenario Surge', ['P1', 'Scenario Bear']);
      await castOnly(page, 'Time Stop');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Time Stop'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Surge'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'ultima-clear': async (page) => {
      await castOnly(page, 'Ultima');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Ultima'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'days-undoing-own-turn': async (page) => {
      await castOnly(page, "Day's Undoing");
      await passStackUntil(page, inZone(page, 'P1', 'Exile', "Day's Undoing"));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'molt-tender-mill': async (page) => {
      await activateNamed(page, 'Molt Tender', /Mill/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
    },
    'molt-tender-mana': async (page) => {
      const mSource = permanent(page, 'P1', 'Molt Tender').first();
      await passUntil(page, mSource);
      await mSource.locator('button').filter({ hasText: /G/ }).first().click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Island'));
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'titans-nest-mana': async (page) => {
      const tSource = permanent(page, 'P1', "Titans' Nest").first();
      await passUntil(page, tSource);
      await tSource.locator('button').filter({ hasText: /C/ }).first().click();
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Exile'));
      await cardChoice(page, 'Scenario Bear', 'Exile').click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      await castOnly(page, 'Scenario Bloom');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'wall-of-roots-mana': async (page) => {
      const wSource = permanent(page, 'P1', 'Wall of Roots').first();
      await passUntil(page, wSource);
      await wSource.locator('button').filter({ hasText: /G/ }).first().click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Wall of Roots', '0/4'));
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'grinning-ignus-mana': async (page) => {
      const mSource = permanent(page, 'P1', 'Mountain').first();
      await passUntil(page, mSource);
      await mSource.locator('button').filter({ hasText: /R/ }).first().click();
      const gSource = permanent(page, 'P1', 'Grinning Ignus').first();
      await passUntil(page, gSource);
      await gSource.locator('button').filter({ hasText: /R/ }).first().click();
      await passStackUntil(page, hand(page, 'Grinning Ignus'));
      await castOnly(page, 'Scenario Spark');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'pili-pala-mana': async (page) => {
      const wSource = permanent(page, 'P1', 'Wastes').first();
      await passUntil(page, wSource);
      await wSource.locator('button').filter({ hasText: /C/ }).first().click();
      const sSource = permanent(page, 'P1', 'Swamp').first();
      await passUntil(page, sSource);
      await sSource.locator('button').filter({ hasText: /B/ }).first().click();
      const pSource = permanent(page, 'P1', 'Pili-Pala').first();
      await passUntil(page, pSource);
      await pSource.locator('button').filter({ hasText: /G/ }).first().click();
      await expect(tapBadge(page, 'P1', 'Pili-Pala')).toHaveCount(0);
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'vexilus-praetor-quake': async (page) => {
      await castOnly(page, 'Scenario Quake');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Captain'));
    },
    'spectra-ward-keeps-auras': async (page) => {
      await castTargeting(page, 'Spectra Ward', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Mark'));
    },
    'ground-seal-graveyard': async (page) => {
      await castOnly(page, 'Ground Seal');
      await passStackUntil(page, hand(page, 'Island'));
      await expect(permanent(page, 'P1', 'Scenario Digger').and(actionable(page))).toHaveCount(0);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'razorlash-transmogrant-return': async (page) => {
      await graveyardThumb(page, 'Razorlash Transmogrant').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Razorlash Transmogrant', '4/2'));
    },
    'thousand-year-storm-earlier-spells': async (page) => {
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await castOnly(page, 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'hive-mind-others-copy': async (page) => {
      await castOnly(page, 'Scenario Salve');
      for (const seat of ['P1', 'P2', 'P3', 'P4'])
        await passStackUntil(page, life(page, seat).filter({ hasText: '43' }));
    },
    'storm-kings-thunder-x-copies': async (page) => {
      await castWithX(page, "Storm King's Thunder", 2);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "Storm King's Thunder"));
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '49' }));
    },
    'double-major-not-legendary': async (page) => {
      await castOnly(page, 'Scenario Hero');
      await counterOnStack(page, 'Double Major', 'Scenario Hero');
      await passStackUntil(page, stackedTokens(page, 'Scenario Hero', 2));
    },
    'fork-red-copy': async (page) => {
      await castOnly(page, 'Scenario Mend');
      await counterOnStack(page, 'Fork', 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'kambal-profiteering-mayor-each-of-them': async (page) => {
      await passUntil(page, stackedTokens(page, 'Soldier', 2));
      await passUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P2').filter({ hasText: '39' })).toHaveCount(1);
    },
    'fractured-identity-everyone-else': async (page) => {
      await castTargeting(page, 'Fractured Identity', ['P2', 'Scenario Greeter']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Greeter'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '41' }));
      await expect(permanent(page, 'P1', 'Scenario Greeter')).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'redoubled-stormsinger-attacking-copies': async (page) => {
      await castOnly(page, 'Scenario Horde');
      await passStackUntil(page, stackedTokens(page, 'Soldier', 2));
      await attack(page, [['Redoubled Stormsinger', 'P2']]);
      for (let copy = 0; copy < 2; copy++) {
        await passUntil(page, cardChoice(page, 'P2', 'Attack'));
        await cardChoice(page, 'P2', 'Attack').click();
        if (copy === 0) await expect(page.getByText(/Choose who/).first()).toBeVisible();
      }
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'bramble-sovereign-their-copy': async (page) => {
      const pay = page.getByRole('button', { name: /^Pay/ }).first();
      await passUntil(page, pay);
      await pay.click();
      await passUntil(
        page,
        permanent(page, 'P2', 'Scenario Bear').filter({
          has: page.locator('.stack-count-badge', { hasText: '×2' }),
        }),
      );
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'reunion-of-the-house-total-power': async (page) => {
      await castChoosing(
        page,
        'Reunion of the House',
        ['Scenario Colossus', 'Scenario Hulk'],
        false,
      );
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
      await expect(permanent(page, 'P1', 'Scenario Hulk')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Reunion of the House')).toHaveCount(1);
    },
    'behold-the-sinister-six-different-names': async (page) => {
      await castChoosing(
        page,
        'Behold the Sinister Six!',
        ['Scenario Bear', 'Scenario Ogre'],
        false,
      );
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'vats-equal-toughness': async (page) => {
      await castChoosing(page, 'V.A.T.S.', ['Scenario Bear', 'Scenario Imp'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Imp')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'disorder-in-the-court-exile-and-clues': async (page) => {
      await castWithXChoosing(page, 'Disorder in the Court', 2, ['Scenario Bear', 'Scenario Imp']);
      await passStackUntil(page, stackedTokens(page, 'Clue', 2));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'moonmist-wolves-only': async (page) => {
      await castOnly(page, 'Moonmist');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Moonmist'));
      await attack(page, [
        ['Scenario Wolf', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'pack-leader-dogs-protected': async (page) => {
      await attack(page, [
        ['Pack Leader', 'P2'],
        ['Scenario Hound', 'P2'],
      ]);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Scenario Hound')).toHaveCount(1);
    },
    'electrodominance-x-or-less': async (page) => {
      await startCast(page, 'Electrodominance');
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const free = cardChoice(page, 'Scenario Glass', 'Cast for free');
      await passStackUntil(page, free);
      await expect(cardChoice(page, 'Scenario Relic', 'Cast for free')).toHaveCount(0);
      await free.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Glass'));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'geode-golem-free-commander': async (page) => {
      await attack(page, [['Geode Golem', 'P2']]);
      const use = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passUntil(page, use);
      await use.click();
      const free = cardChoice(page, 'Scenario Hero', 'Cast for free');
      await passStackUntil(page, free);
      await free.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Hero'));
      await expect(life(page, 'P2').filter({ hasText: '35' })).toHaveCount(1);
    },
    'kellan-the-kid-land-instead': async (page) => {
      const hero = page.locator('.command-zone .commander-card.actionable').first();
      await passUntil(page, hero);
      await hero.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const none = page.getByRole('button', { name: /Cast no spell/ }).first();
      await passStackUntil(page, none);
      await none.click();
      await passStackUntil(page, hand(page, 'Island').and(actionable(page)));
      await hand(page, 'Island').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    'fevered-suspicion-opponents-only': async (page) => {
      await castOnly(page, 'Fevered Suspicion');
      for (const card of ['Scenario Salve', 'Scenario Ogre']) {
        const free = cardChoice(page, card, 'Cast for free');
        await passStackUntil(page, free);
        await free.click();
      }
      const stop = page.getByRole('button', { name: /^Stop/ }).first();
      await passStackUntil(page, stop);
      await stop.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P4', 'Exile', 'Scenario Imp')).toHaveCount(1);
    },
    'fangs-of-kalonia-overload-each': async (page) => {
      const fangs = hand(page, 'Fangs of Kalonia');
      await passUntil(page, fangs.and(actionable(page)));
      await fangs.click();
      await page
        .locator('.source-action-row button')
        .filter({ hasText: /overload/i })
        .click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '5/5')).toHaveCount(1);
    },
    'turnabout-tap-one-type': async (page) => {
      await castAtSeat(page, 'Turnabout', 'P2');
      await decide(page, 'Tap all untapped creatures that player controls');
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Bear'));
      await expect(tapBadge(page, 'P2', 'Forest')).toHaveCount(0);
    },
    'within-range-per-opponent': async (page) => {
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Ogre', 'P2'],
        ['Scenario Imp', 'P3'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await expect(life(page, 'P3').filter({ hasText: '37' })).toHaveCount(1);
      await expect(life(page, 'P4').filter({ hasText: '40' })).toHaveCount(1);
    },
    'wand-of-orcus-it-and-zombies': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, keyword(page, 'P1', 'Scenario Bear', 'deathtouch'));
      await expect(keyword(page, 'P1', 'Scenario Zombie', 'deathtouch')).toHaveCount(1);
    },
    'motivated-pony-food-bonus': async (page) => {
      await castOnly(page, 'Scenario Snack');
      await passStackUntil(page, permanent(page, 'P1', 'Food'));
      await attack(page, [
        ['Motivated Pony', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '29' }));
    },
    'abundant-harvest-land-or-nonland': async (page) => {
      await castOnly(page, 'Abundant Harvest');
      await decide(page, 'Nonland');
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(hand(page, 'Island')).toHaveCount(0);
    },
    'fevered-visions-opponent-with-four': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'faceless-haven-animate': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Faceless Haven').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /becomes/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Faceless Haven', '4/3'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Snow-Covered Forest')).toHaveCount(1);
    },
    'scrying-sheets-take': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Scrying Sheets').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Look at/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Snow-Covered Swamp', 'Put into your hand'));
      await cardChoice(page, 'Snow-Covered Swamp', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Snow-Covered Swamp'));
    },
    'thermopod-haste': async (page) => {
      await castOnly(page, 'Thermopod');
      await activateNamed(page, 'Thermopod', /haste/);
      await attack(page, [['Thermopod', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'mouth-of-ronom-damage': async (page) => {
      await activateAtPermanent(page, 'Mouth of Ronom', /4 damage/, ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mouth of Ronom'));
    },
    'icebind-pillar-tap': async (page) => {
      await activateAtPermanent(page, 'Icebind Pillar', /Tap/, ['P2', 'Scenario Ogre']);
      await passStackUntil(page, tapBadge(page, 'P2', 'Scenario Ogre'));
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(0);
    },
    'frost-augur-take': async (page) => {
      await activateNamed(page, 'Frost Augur', /Look at/);
      await passStackUntil(page, cardChoice(page, 'Snow-Covered Swamp', 'Put into your hand'));
      await cardChoice(page, 'Snow-Covered Swamp', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Snow-Covered Swamp'));
    },
    'search-for-glory-legend': async (page) => {
      await castOnly(page, 'Search for Glory');
      await passStackUntil(page, cardChoice(page, 'Scenario Captain', 'Put into your hand'));
      await cardChoice(page, 'Scenario Captain', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Scenario Captain'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'graven-lore-scry': async (page) => {
      await castOnly(page, 'Graven Lore');
      await passStackUntil(page, page.getByRole('button', { name: /Keep Swamp on top/ }).first());
      await page
        .getByRole('button', { name: /Keep Swamp on top/ })
        .first()
        .click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Keep Mountain on top/ }).first(),
      );
      await page
        .getByRole('button', { name: /Keep Mountain on top/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /current/ }).first());
      await page
        .getByRole('button', { name: /current/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Plains'));
    },
    'blessing-of-frost-share': async (page) => {
      await castOnly(page, 'Blessing of Frost');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Put a counter'));
      await cardChoice(page, 'Scenario Bear', 'Put a counter').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Raider', 'Put a counter'));
      await cardChoice(page, 'Scenario Raider', 'Put a counter').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Put a counter'));
      await cardChoice(page, 'Scenario Bear', 'Put a counter').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Raider', 'Put a counter'));
      await cardChoice(page, 'Scenario Raider', 'Put a counter').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Raider', '5/5'));
      await passStackUntil(page, hand(page, 'Mountain'));
    },
    'brave-the-sands-two': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Guard' })
        .getByRole('button', { name: /Scenario Raider/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Scout', 'Block'));
      await cardChoice(page, 'Scenario Scout', 'Block').click();
      await passUntil(
        page,
        page.getByRole('button', { name: /^All . damage to Scenario Raider/ }).first(),
      );
      await page
        .getByRole('button', { name: /^All . damage to Scenario Raider/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '40' }));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Guard'));
    },
    'brave-the-sands-vigilance': async (page) => {
      await attack(page, [['Scenario Guard', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(tapBadge(page, 'P1', 'Scenario Guard')).toHaveCount(0);
    },
    'wall-of-glare-three': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Wall of Glare' })
        .getByRole('button', { name: /Scenario Raider/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Scout', 'Block'));
      await cardChoice(page, 'Scenario Scout', 'Block').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Block'));
      await cardChoice(page, 'Scenario Bear', 'Block').click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Wall of Glare'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'entangler-two': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Guard' })
        .getByRole('button', { name: /Scenario Raider/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Scout', 'Block'));
      await cardChoice(page, 'Scenario Scout', 'Block').click();
      await passUntil(
        page,
        page.getByRole('button', { name: /^All . damage to Scenario Raider/ }).first(),
      );
      await page
        .getByRole('button', { name: /^All . damage to Scenario Raider/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'watcher-in-the-web-two': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Watcher in the Web' })
        .getByRole('button', { name: /Scenario Raider/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Scout', 'Block'));
      await cardChoice(page, 'Scenario Scout', 'Block').click();
      await passUntil(
        page,
        page.getByRole('button', { name: /^All . damage to Scenario Scout/ }).first(),
      );
      await page
        .getByRole('button', { name: /^All . damage to Scenario Scout/ })
        .first()
        .click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Watcher in the Web'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Scout'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'valor-made-real-two': async (page) => {
      await castTargeting(page, 'Valor Made Real', ['P1', 'Scenario Guard']);
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Scenario Guard' })
        .getByRole('button', { name: /Scenario Raider/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Scout', 'Block'));
      await cardChoice(page, 'Scenario Scout', 'Block').click();
      await passUntil(
        page,
        page.getByRole('button', { name: /^All . damage to Scenario Raider/ }).first(),
      );
      await page
        .getByRole('button', { name: /^All . damage to Scenario Raider/ })
        .first()
        .click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'food-chain-exile': async (page) => {
      await activateOnly(page, 'Food Chain');
      await passUntil(page, page.getByRole('button', { name: /^Add 4 .G./ }).first());
      await page
        .getByRole('button', { name: /^Add 4 .G./ })
        .first()
        .click();
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Brute'));
    },
    'metalworker-two-artifacts': async (page) => {
      await activateOnly(page, 'Metalworker');
      await passStackUntil(page, cardChoice(page, 'Scenario Golem', 'Reveal'));
      await cardChoice(page, 'Scenario Golem', 'Reveal').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Trinket', 'Reveal'));
      await cardChoice(page, 'Scenario Trinket', 'Reveal').click();
      await castOnly(page, 'Scenario Golem');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Golem'));
      await expect(hand(page, 'Scenario Trinket')).toHaveCount(1);
    },
    'empowered-autogenerator-enters': async (page) => {
      await castOnly(page, 'Empowered Autogenerator');
      await passStackUntil(page, permanent(page, 'P1', 'Empowered Autogenerator'));
      await expect(tapBadge(page, 'P1', 'Empowered Autogenerator')).toHaveCount(1);
    },
    'empowered-autogenerator-second': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Empowered Autogenerator')
          .locator('.counters')
          .filter({ hasText: '×2' }),
      );
    },
    'victory-chimes-give': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Victory Chimes').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /player of your choice/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, cardChoice(page, 'P2', 'Choose'));
      await cardChoice(page, 'P2', 'Choose').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '43' }));
    },
    'victory-chimes-untap': async (page) => {
      await castOnly(page, 'Scenario Jolt');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passUntil(page, logLine(page, /turn 5/));
      await expect(tapBadge(page, 'P1', 'Victory Chimes')).toHaveCount(0);
    },
    'spectral-searchlight-give': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Spectral Searchlight').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Choose a player/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, cardChoice(page, 'P2', 'Choose'));
      await cardChoice(page, 'P2', 'Choose').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '43' }));
    },
    'doubling-cube-double': async (page) => {
      for (let taps = 1; taps <= 5; taps++) {
        const green = permanent(page, 'P1', 'Forest')
          .locator('button')
          .filter({ hasText: /G/ })
          .first();
        await passUntil(page, green);
        await green.click();
        await expect(page.locator('.log').getByText(/adds .G. with Forest/)).toHaveCount(taps);
      }
      await activateOnly(page, 'Doubling Cube');
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
    },
    'selvala-explorer-returned-parley': async (page) => {
      await activateOnly(page, 'Selvala, Explorer Returned');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'thornvault-forager-food': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Snack'));
    },
    'thornvault-forager-graveyard': async (page) => {
      const t0 = permanent(page, 'P1', 'Thornvault Forager').first();
      await passUntil(page, t0);
      await t0.locator('button').filter({ hasText: /G.*G/ }).first().click();
      await passStackUntil(page, cardChoice(page, 'Island', 'Exile'));
      await cardChoice(page, 'Island', 'Exile').click();
      await passStackUntil(page, cardChoice(page, 'Swamp', 'Exile'));
      await cardChoice(page, 'Swamp', 'Exile').click();
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Plains'));
    },
    'thornvault-forager-search': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Thornvault Forager').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Search/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Squirrel', 'Put into your hand'));
      await cardChoice(page, 'Scenario Squirrel', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Scenario Squirrel'));
    },
    'altar-of-bhaal-return': async (page) => {
      const source = permanent(page, 'P1', 'Altar of Bhaal // Bone Offering').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Brute').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brute'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
    },
    'dusk-rose-reliquary-exile': async (page) => {
      await castOnly(page, 'Dusk Rose Reliquary');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Trinket'));
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Brute'));
    },
    'dusk-rose-reliquary-ward': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Rust'));
      await passStackUntil(page, permanent(page, 'P1', 'Dusk Rose Reliquary'));
    },
    'samut-tyrant-of-naktamun-spell': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(logLine(page, /Counterspell/)).toHaveCount(0);
    },
    'krarks-thumb-choose': async (page) => {
      await activateNamed(page, 'The Gold Saucer', /Flip a coin/);
      await passStackUntil(page, page.getByRole('button', { name: /Win the flip/ }).first());
      await page
        .getByRole('button', { name: /Win the flip/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
    },
    'scroll-of-fate-manifest': async (page) => {
      await activateOnly(page, 'Scroll of Fate');
      await activateNamed(page, 'Scenario Brute', /face up/i);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Brute', '4/4'));
    },
    'mmmenon-the-right-hand-top': async (page) => {
      await castTopOfLibrary(page, 'Scenario Gear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Gear'));
      await expect(tapBadge(page, 'P1', 'Scenario Trinket')).toHaveCount(1);
    },
    'kid-loki-second-draw': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, powerToughness(page, 'P1', 'Kid Loki', '2/2'));
      await expect(keyword(page, 'P1', 'Kid Loki', 'hexproof')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'hexproof')).toHaveCount(0);
    },
    'leonin-arbiter-no-search': async (page) => {
      await castOnly(page, 'Scenario Harvest');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Harvest'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
    },
    'leonin-arbiter-pay': async (page) => {
      await castOnly(page, 'Scenario Harvest');
      await activateNamed(page, 'Leonin Arbiter', /ignore Leonin Arbiter/);
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Put into your hand'));
      await cardChoice(page, 'Scenario Bear', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'aven-mindcensor-top-four': async (page) => {
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Harvest/ }));
      await castOnly(page, 'Aven Mindcensor');
      await passStackUntil(page, permanent(page, 'P1', 'Aven Mindcensor'));
      await expect(keyword(page, 'P1', 'Aven Mindcensor', 'flying')).toHaveCount(1);
      await passStackUntil(page, logLine(page, /Scenario Bear/));
    },
    'ballot-broker-second-vote': async (page) => {
      await castOnly(page, 'Plea for Power');
      await passStackUntil(page, page.getByRole('button', { name: /time/ }).first());
      await page.getByRole('button', { name: /time/ }).first().click();
      await passStackUntil(page, page.getByRole('button', { name: /time/ }).first());
      await page.getByRole('button', { name: /time/ }).first().click();
      await passStackUntil(page, logLine(page, /extra turn/i));
    },
    'bragos-representative-second-vote': async (page) => {
      await castOnly(page, 'Plea for Power');
      await passStackUntil(page, page.getByRole('button', { name: /time/ }).first());
      await page.getByRole('button', { name: /time/ }).first().click();
      await passStackUntil(page, page.getByRole('button', { name: /time/ }).first());
      await page.getByRole('button', { name: /time/ }).first().click();
      await passStackUntil(page, logLine(page, /extra turn/i));
    },
    'pixie-guide-advantage': async (page) => {
      await activateOnly(page, "Bucknard's Everfull Purse");
      await passStackUntil(page, logLine(page, /gets 1 .ignored./));
      await passStackUntil(page, logLine(page, /gets 4$/));
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
    },
    'neverwinter-hydra-two-dice': async (page) => {
      await castWithX(page, 'Neverwinter Hydra', 2);
      await passStackUntil(page, powerToughness(page, 'P1', 'Neverwinter Hydra', '7/7'));
      await expect(keyword(page, 'P1', 'Neverwinter Hydra', 'trample')).toHaveCount(1);
    },
    'neverwinter-hydra-ward': async (page) => {
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ruin'));
      await passStackUntil(page, permanent(page, 'P1', 'Neverwinter Hydra'));
    },
    'bucknards-everfull-purse-pass': async (page) => {
      await activateOnly(page, "Bucknard's Everfull Purse");
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await passStackUntil(page, permanent(page, 'P4', "Bucknard's Everfull Purse"));
    },
    'kwende-pride-of-femeref-lancer': async (page) => {
      await expect(keyword(page, 'P1', 'Scenario Lancer', 'double strike')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'double strike')).toHaveCount(0);
      await attack(page, [['Scenario Lancer', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'zilortha-strength-incarnate-survives': async (page) => {
      await castTargeting(page, 'Scenario Bolt', ['P1', 'Zilortha, Strength Incarnate']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bolt'));
      await passStackUntil(page, permanent(page, 'P1', 'Zilortha, Strength Incarnate'));
      await expect(keyword(page, 'P1', 'Zilortha, Strength Incarnate', 'trample')).toHaveCount(1);
    },
    'zilortha-strength-incarnate-kills': async (page) => {
      await castTargeting(page, 'Scenario Bolt', ['P1', 'Scenario Guard']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Guard'));
    },
    'muraganda-petroglyphs-enters': async (page) => {
      await castOnly(page, 'Muraganda Petroglyphs');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bird', '1/1'));
    },
    'riftstone-portal-colorless': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Riftstone Portal')).toHaveCount(1);
    },
    'riftstone-portal-graveyard': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'dakra-mystic-graveyards': async (page) => {
      await activateOnly(page, 'Dakra Mystic');
      await passStackUntil(page, page.getByRole('button', { name: /Put into graveyards/ }).first());
      await page
        .getByRole('button', { name: /Put into graveyards/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Brute'));
    },
    'dakra-mystic-draw': async (page) => {
      await activateOnly(page, 'Dakra Mystic');
      await passStackUntil(page, page.getByRole('button', { name: /each player draws/i }).first());
      await page
        .getByRole('button', { name: /each player draws/i })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'isolated-watchtower-colorless': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Isolated Watchtower')).toHaveCount(1);
    },
    'isolated-watchtower-basic': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Isolated Watchtower').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions').getByRole('button', { name: /Scry/ }).first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /^Keep/ }).first());
      await page.getByRole('button', { name: /^Keep/ }).first().click();
      await passStackUntil(page, page.getByRole('button', { name: /Reveal/ }).first());
      await page
        .getByRole('button', { name: /Reveal/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Swamp'));
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(1);
    },
    'the-black-gate-pay': async (page) => {
      await playLand(page, 'The Black Gate');
      await passStackUntil(page, page.getByRole('button', { name: /^Pay/ }).first());
      await page.getByRole('button', { name: /^Pay/ }).first().click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
      await castOnly(page, 'Scenario Rite');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
    },
    'the-black-gate-unblockable': async (page) => {
      const gate = permanent(page, 'P1', 'The Black Gate').first();
      await passUntil(page, gate.and(actionable(page)));
      await gate.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /most life/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'P2', 'Choose'));
      await cardChoice(page, 'P2', 'Choose').click();
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'dwarven-scorcher-take-two': async (page) => {
      await activateAtPermanent(page, 'Dwarven Scorcher', /1 damage/, ['P2', 'Scenario Pup']);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Pup'));
    },
    'dwarven-scorcher-decline': async (page) => {
      await activateAtPermanent(page, 'Dwarven Scorcher', /1 damage/, ['P2', 'Scenario Pup']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Pup'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'timely-ward-save-commander': async (page) => {
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Ruin/ }));
      await castTargeting(page, 'Timely Ward', ['P1', 'Scenario Leader']);
      await passStackUntil(page, permanent(page, 'P1', 'Timely Ward'));
      await expect(keyword(page, 'P1', 'Scenario Leader', 'indestructible')).toHaveCount(1);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ruin'));
    },
    'daze-return-island': async (page) => {
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Bear/ }));
      await counterOnStack(page, 'Daze', 'Scenario Bear');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'invigorate-give-life': async (page) => {
      await castTargeting(page, 'Invigorate', ['P1', 'Scenario Bear']);
      await passStackUntil(page, cardChoice(page, 'P2', 'Choose'));
      await cardChoice(page, 'P2', 'Choose').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '6/6'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '43' }));
    },
    'vizier-of-the-menagerie-top-card': async (page) => {
      await castTopOfLibrary(page, 'Scenario Giant');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
    },
    'foil-discard-two': async (page) => {
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Bear/ }));
      await counterOnStack(page, 'Foil', 'Scenario Bear');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Trinket'));
    },
    'saproling-symbiosis-flash': async (page) => {
      await castOnly(page, 'Saproling Symbiosis');
      await passStackUntil(page, permanent(page, 'P1', 'Saproling'));
    },
    'thunderherd-migration-reveal': async (page) => {
      await castOnly(page, 'Thunderherd Migration');
      await passStackUntil(page, cardChoice(page, 'Mountain', 'Put onto the battlefield tapped'));
      await cardChoice(page, 'Mountain', 'Put onto the battlefield tapped').click();
      await passStackUntil(page, permanent(page, 'P1', 'Mountain'));
      await expect(tapBadge(page, 'P1', 'Mountain')).toHaveCount(1);
      await expect(hand(page, 'Scenario Dino')).toHaveCount(1);
    },
    'majestic-genesis-commander': async (page) => {
      await castOnly(page, 'Majestic Genesis');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Put onto the battlefield'));
      await cardChoice(page, 'Scenario Bear', 'Put onto the battlefield').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Ogre', 'Put onto the battlefield'));
      await cardChoice(page, 'Scenario Ogre', 'Put onto the battlefield').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
    },
    'visions-of-glory-flashback': async (page) => {
      await castFromGraveyard(page, 'Visions of Glory');
      await passStackUntil(page, permanent(page, 'P1', 'Human'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Visions of Glory'));
    },
    'gush-return-islands': async (page) => {
      await castOnly(page, 'Gush');
      await passStackUntil(page, cardChoice(page, 'Island', 'Return to hand').first());
      await expect(cardChoice(page, 'Island', 'Return to hand')).toHaveCount(2);
      await cardChoice(page, 'Island', 'Return to hand').first().click();
      await passStackUntil(page, hand(page, 'Forest'));
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(permanent(page, 'P1', 'Island')).toHaveCount(0);
    },
    'tegwylls-scouring-flash': async (page) => {
      await castOnly(page, "Tegwyll's Scouring");
      await passStackUntil(page, cardChoice(page, 'Scenario Blimp', 'Tap').first());
      await expect(cardChoice(page, 'Scenario Blimp', 'Tap')).toHaveCount(3);
      await cardChoice(page, 'Scenario Blimp', 'Tap').first().click();
      await passStackUntil(page, cardChoice(page, 'Scenario Blimp', 'Tap').first());
      await expect(cardChoice(page, 'Scenario Blimp', 'Tap')).toHaveCount(2);
      await cardChoice(page, 'Scenario Blimp', 'Tap').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Faerie Rogue'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
    },
    'rout-flash': async (page) => {
      await castOnly(page, 'Rout');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ogre'));
    },
    'silver-scrutiny-flash': async (page) => {
      await castWithX(page, 'Silver Scrutiny', 3);
      await passStackUntil(page, hand(page, 'Forest'));
      await passStackUntil(page, hand(page, 'Swamp'));
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'rowdy-research-attackers': async (page) => {
      await attackWithEach(page, 'Scenario Bear', 2);
      await castOnly(page, 'Rowdy Research');
      await passStackUntil(page, hand(page, 'Forest'));
      await passStackUntil(page, hand(page, 'Swamp'));
      await passStackUntil(page, hand(page, 'Plains'));
    },
    'explosive-singularity-tap-creatures': async (page) => {
      await castAtSeat(page, 'Explosive Singularity', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '30' }));
    },
    'admirals-order-raid': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Volley/ }));
      await counterOnStack(page, "Admiral's Order", 'Scenario Volley');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Volley'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'abolish-discard-plains': async (page) => {
      await castTargeting(page, 'Abolish', ['P2', 'Scenario Trinket']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Trinket'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Plains'));
    },
    'spellskite-take-the-spell': async (page) => {
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Ruin/ }));
      await activateAtStack(page, 'Spellskite', /Change a target/, /Scenario Ruin/);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Spellskite'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
    },
    'krrik-cast-for-life': async (page) => {
      await castOnly(page, "K'rrik, Son of Yawgmoth");
      await passStackUntil(page, permanent(page, 'P1', "K'rrik, Son of Yawgmoth"));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '34' }));
    },
    'krrik-pay-life': async (page) => {
      await castOnly(page, 'Scenario Shade');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Shade'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '36' }));
      await passStackUntil(page, powerToughness(page, 'P1', "K'rrik, Son of Yawgmoth", '3/3'));
      await attack(page, [["K'rrik, Son of Yawgmoth", 'P2']]);
      await passUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'caduceus-high-life': async (page) => {
      await equipTo(page, 'Caduceus, Staff of Hermes', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '7/7'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await passUntil(page, life(page, 'P1').filter({ hasText: '47' }));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'painful-truths-three-colors': async (page) => {
      await castOnly(page, 'Painful Truths');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
      await passStackUntil(page, hand(page, 'Forest'));
      await passStackUntil(page, hand(page, 'Mountain'));
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toHaveCount(0);
    },
    'tinder-wall-mana': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await castAtSeat(page, 'Scenario Blaze', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Tinder Wall'));
    },
    'tinder-wall-block': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Tinder Wall' })
        .getByRole('button', { name: /Scenario Scout/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await activateAtPermanent(page, 'Tinder Wall', /damage/, ['P2', 'Scenario Scout']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Scout'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Tinder Wall'));
    },
    'cactus-preserve-enters': async (page) => {
      await playLand(page, 'Cactus Preserve');
      await passStackUntil(page, permanent(page, 'P1', 'Cactus Preserve'));
      await expect(tapBadge(page, 'P1', 'Cactus Preserve')).toHaveCount(1);
    },
    'cactus-preserve-mana': async (page) => {
      await castOnly(page, 'Scenario Vine');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(tapBadge(page, 'P1', 'Cactus Preserve')).toHaveCount(1);
    },
    'cactus-preserve-creature': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'Cactus Preserve').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /creature/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Cactus Preserve', '5/5'));
      await expect(keyword(page, 'P1', 'Cactus Preserve', 'reach')).toHaveCount(1);
    },
    'pentad-prism-sunburst': async (page) => {
      await castOnly(page, 'Pentad Prism');
      await passStackUntil(page, permanent(page, 'P1', 'Pentad Prism'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Pentad Prism').locator('.counters').filter({ hasText: '2' }),
      );
      await castOnly(page, 'Scenario Sprout');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Pentad Prism').locator('.counters').filter({ hasText: '1' }),
      );
    },
    'telepathy-reveal-hands': async (page) => {
      await castOnly(page, 'Telepathy');
      await passStackUntil(page, permanent(page, 'P1', 'Telepathy'));
      const revealed = page.locator('.opponent[data-seat="P2"]');
      for (const name of ['Scenario Bear', 'Scenario Ogre'])
        await expect(revealed.getByRole('img', { name }).first()).toBeVisible();
    },
    'tributary-instructor-mentor': async (page) => {
      await attack(page, [
        ['Tributary Instructor', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, hand(page, 'Forest'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'myr-superion-creature-mana': async (page) => {
      await castOnly(page, 'Myr Superion');
      await passStackUntil(page, permanent(page, 'P1', 'Myr Superion'));
      await expect(tapBadge(page, 'P1', 'Scenario Druid')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(0);
    },
    'heartflame-duelist-lifelink': async (page) => {
      await castAtSeat(page, 'Scenario Spark', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'silvergill-adept-reveal': async (page) => {
      await castOnly(page, 'Silvergill Adept');
      await passStackUntil(page, permanent(page, 'P1', 'Silvergill Adept'));
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Scenario Merfolk')).toHaveCount(1);
    },
    'riders-of-gavony-ogres': async (page) => {
      await castOnly(page, 'Riders of Gavony');
      await passStackUntil(page, page.getByRole('button', { name: /Ogre/ }).first());
      await page.getByRole('button', { name: /Ogre/ }).first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Riders of Gavony'));
      await attack(page, [['Scenario Squire', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'ad-nauseam-repeat-then-stop': async (page) => {
      await castOnly(page, 'Ad Nauseam');
      await decide(page, 'Repeat');
      await expect(life(page, 'P1').filter({ hasText: '37' })).toHaveCount(1);
      await decide(page, 'Repeat');
      await decide(page, 'Stop');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '36' }));
      for (const card of ['Scenario Hulk', 'Forest', 'Scenario Bear'])
        await expect(hand(page, card)).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'primal-surge-until-a-sorcery': async (page) => {
      await castOnly(page, 'Primal Surge');
      await decide(page, 'Put it onto the battlefield');
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await decide(page, 'Put it onto the battlefield');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Salve'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(0);
    },
    'cultivator-colossus-lands-and-cards': async (page) => {
      await castOnly(page, 'Cultivator Colossus');
      for (const land of ['Island', 'Plains']) {
        const put = cardChoice(page, land, 'Put onto battlefield');
        await passStackUntil(page, put);
        await put.click();
      }
      await passStackUntil(page, powerToughness(page, 'P1', 'Cultivator Colossus', '9/9'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    'demonlord-belzenlok-four-or-more': async (page) => {
      await castOnly(page, 'Demonlord Belzenlok');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await expect(hand(page, 'Scenario Colossus')).toHaveCount(1);
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(0);
    },
    'chain-of-vapor-they-copy-it': async (page) => {
      await castTargeting(page, 'Chain of Vapor', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Forest'));
      const decline = page.getByRole('button', { name: /Don.t sacrifice|^Decline/ }).first();
      await passStackUntil(page, decline);
      await decline.click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'ram-through-trample-excess': async (page) => {
      await startCast(page, 'Ram Through');
      await permanent(page, 'P1', 'Scenario Rhino').click();
      await permanent(page, 'P2', 'Scenario Bear').click();
      await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'contest-of-claws-discover-the-excess': async (page) => {
      await startCast(page, 'Contest of Claws');
      await permanent(page, 'P1', 'Scenario Rhino').click();
      await permanent(page, 'P2', 'Scenario Ogre').click();
      await confirmButton(page).click();
      const take = page.getByRole('button', { name: /hand/i }).first();
      await passStackUntil(page, take);
      await take.click();
      await passStackUntil(page, hand(page, 'Scenario Relic'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'ezuris-predation-each-fights-one': async (page) => {
      await castOnly(page, "Ezuri's Predation");
      await passStackUntil(page, stackedTokens(page, 'Phyrexian Beast', 2));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P3', 'Graveyard', 'Scenario Imp')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Wall')).toHaveCount(1);
    },
    'jaws-of-defeat-power-and-toughness': async (page) => {
      await castOnly(page, 'Scenario Lopsided');
      await passStackUntil(page, page.getByText(/Targets for Jaws/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'contaminated-drink-rad-counters': async (page) => {
      await castWithX(page, 'Contaminated Drink', 4);
      await passUntil(page, hand(page, 'Scenario Wall'));
      await passUntil(page, life(page, 'P1').filter({ hasText: '39' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Forest')).toHaveCount(1);
    },
    'vexing-radgull-first-two': async (page) => {
      await attack(page, [['Vexing Radgull', 'P2']]);
      await passUntil(page, logLine(page, /P2.*rad|rad.*P2/i).first());
      await expect(life(page, 'P2').filter({ hasText: '39' })).toHaveCount(1);
    },
    'occult-epiphany-types-discarded': async (page) => {
      await castWithX(page, 'Occult Epiphany', 2);
      for (const card of ['Scenario Robot', 'Scenario Mend']) {
        await passStackUntil(page, cardChoice(page, card, 'Discard'));
        await cardChoice(page, card, 'Discard').click();
      }
      await passStackUntil(page, stackedTokens(page, 'Spirit', 3));
    },
    'flood-of-tears-four-returned': async (page) => {
      await castOnly(page, 'Flood of Tears');
      const relic = hand(page, 'Scenario Relic').and(actionable(page));
      await passStackUntil(page, relic);
      await relic.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
      await expect(permanent(page, 'P1', 'Scenario Robot')).toHaveCount(0);
    },
    'faerie-slumber-party-two-for-each': async (page) => {
      await castOnly(page, 'Faerie Slumber Party');
      await passStackUntil(page, stackedTokens(page, 'Faerie', 4));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
      await expect(permanent(page, 'P3', 'Scenario Imp')).toHaveCount(0);
    },
    'terastodon-their-elephants': async (page) => {
      await castOnly(page, 'Terastodon');
      await chooseUpTo(page, ['Scenario Glass', 'Scenario Relic'], true);
      await decide(page, 'Yes');
      await passStackUntil(page, permanent(page, 'P2', 'Elephant'));
      await expect(permanent(page, 'P3', 'Elephant')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Glass')).toHaveCount(1);
    },
    'hit-the-mother-lode-rest-in-treasure': async (page) => {
      await castOnly(page, 'Hit the Mother Lode');
      const take = page.getByRole('button', { name: /hand/i }).first();
      await passStackUntil(page, take);
      await take.click();
      await passStackUntil(page, stackedTokens(page, 'Treasure', 7));
      await expect(hand(page, 'Scenario Hulk')).toHaveCount(1);
    },
    'malcolm-alluring-scoundrel-fourth-counter': async (page) => {
      await attack(page, [['Malcolm, Alluring Scoundrel', 'P2']]);
      await passUntil(page, cardChoice(page, 'Scenario Relic', 'Discard'));
      await cardChoice(page, 'Scenario Relic', 'Discard').click();
      await decide(page, 'Cast Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
    },
    'stinging-study-commander-mana-value': async (page) => {
      await castOnly(page, 'Stinging Study');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '36' }));
      for (const card of ['Island', 'Plains', 'Mountain', 'Forest'])
        await expect(hand(page, card)).toHaveCount(1);
    },
    'sandstone-oracle-match-their-hand': async (page) => {
      await castOnly(page, 'Sandstone Oracle');
      await passStackUntil(page, cardChoice(page, 'P3', 'Choose'));
      await cardChoice(page, 'P3', 'Choose').click();
      await passStackUntil(page, hand(page, 'Mountain'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'spry-and-mighty-power-difference': async (page) => {
      await castOnly(page, 'Spry and Mighty');
      for (const card of ['Scenario Bear', 'Scenario Wall']) {
        await passStackUntil(page, cardChoice(page, card, 'Choose'));
        await cardChoice(page, card, 'Choose').click();
      }
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
      await expect(powerToughness(page, 'P1', 'Scenario Wall', '8/8')).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'killing-wave-pay-or-sacrifice': async (page) => {
      await castWithX(page, 'Killing Wave', 3);
      await decide(page, 'Sacrifice Scenario Bear');
      await decide(page, 'Pay 3 life');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'beza-the-bounding-spring-behind-on-two': async (page) => {
      await castOnly(page, 'Beza, the Bounding Spring');
      await passStackUntil(page, stackedTokens(page, 'Fish', 2));
      await expect(life(page, 'P1').filter({ hasText: '24' })).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'bonehoard-dracosaur-land-and-nonland': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Dinosaur'));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(1);
    },
    'transpose-cast-from-hand': async (page) => {
      await castOnly(page, 'Transpose');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Discard'));
      await cardChoice(page, 'Scenario Bear', 'Discard').click();
      await passStackUntil(page, permanent(page, 'P1', 'Wizard'));
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Transpose')).toHaveCount(1);
    },
    'cloudstone-curio-shared-type': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, cardChoice(page, 'Scenario Ogre', 'Return'));
      await expect(cardChoice(page, 'Forest', 'Return')).toHaveCount(0);
      await cardChoice(page, 'Scenario Ogre', 'Return').click();
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'fandaniel-telophoroi-ascian-sacrifice-or-life': async (page) => {
      await attack(page, []);
      await passUntil(page, life(page, 'P3').filter({ hasText: '36' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'mistbreath-elder-return-another': async (page) => {
      await passUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Mistbreath Elder')).toHaveCount(1);
    },
    'modify-memory-neither-yours': async (page) => {
      await castChoosing(page, 'Modify Memory', ['Scenario Bear'], false);
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Ogre'));
      await expect(permanent(page, 'P3', 'Scenario Bear')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(1);
    },
    'great-mound-vibranium': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'The Great Mound').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Vibranium/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Vibranium'));
      await expect(tapBadge(page, 'P1', 'Vibranium')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Vibranium', 'indestructible')).toHaveCount(1);
    },
    'great-mound-draw': async (page) => {
      // The tile's middle holds its mana buttons, so the click goes to its name.
      const source = permanent(page, 'P1', 'The Great Mound').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page
        .locator('.source-actions')
        .getByRole('button', { name: /Draw a card/ })
        .first();
      if (await visibleSoon(row)) await row.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Forest'));
    },
    'vibranium-mining-mech-attacks': async (page) => {
      await activateNamed(page, 'Vibranium Mining Mech', /gets/);
      await passStackUntil(page, logLine(page, /Vibranium Mining Mech/));
      await activateNamed(page, 'Vibranium Mining Mech', /Crew/);
      const stop = page.getByRole('button', { name: /Stop tapping/ });
      if (await visibleSoon(stop)) await stop.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Vibranium Mining Mech', '7/6'));
      await attack(page, [['Vibranium Mining Mech', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await passStackUntil(page, permanent(page, 'P1', 'Vibranium'));
      await expect(tapBadge(page, 'P1', 'Vibranium')).toHaveCount(1);
    },
    'vibranium-mining-mech-enters': async (page) => {
      await castOnly(page, 'Vibranium Mining Mech');
      await passStackUntil(page, permanent(page, 'P1', 'Vibranium'));
      await expect(tapBadge(page, 'P1', 'Vibranium')).toHaveCount(1);
    },
    'dragonwing-glider-rebel': async (page) => {
      await castOnly(page, 'Dragonwing Glider');
      await passStackUntil(page, powerToughness(page, 'P1', 'Rebel', '4/4'));
      await expect(keyword(page, 'P1', 'Rebel', 'flying')).toHaveCount(1);
      await attack(page, [['Rebel', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'dragonwing-glider-equip': async (page) => {
      await equipTo(page, 'Dragonwing Glider', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'flying')).toHaveCount(1);
    },
    'samurais-katana-hero': async (page) => {
      await castOnly(page, "Samurai's Katana");
      await passStackUntil(page, powerToughness(page, 'P1', 'Hero', '3/3'));
      await expect(keyword(page, 'P1', 'Hero', 'trample')).toHaveCount(1);
      await attack(page, [['Hero', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'samurais-katana-equip': async (page) => {
      await equipTo(page, "Samurai's Katana", 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'trample')).toHaveCount(1);
    },
    'ambitious-dragonborn-graveyard': async (page) => {
      await castOnly(page, 'Ambitious Dragonborn');
      await passStackUntil(page, powerToughness(page, 'P1', 'Ambitious Dragonborn', '5/5'));
    },
    'crypt-rats-sweep': async (page) => {
      await activateWithX(page, 'Crypt Rats', 2);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Crypt Rats'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
    },
    'absolute-virtue-no-damage': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page.getByRole('button', { name: /Confirm (?:blocks|no blocks)/ }).click();
      await passUntil(page, page.getByText(/P2 attacked you.*no damage to players/));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'absolute-virtue-cast': async (page) => {
      await castOnly(page, 'Absolute Virtue');
      await passStackUntil(page, permanent(page, 'P1', 'Absolute Virtue'));
      await expect(keyword(page, 'P1', 'Absolute Virtue', 'flying')).toHaveCount(1);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Negation'));
    },
    'words-of-waste-discard': async (page) => {
      await activateOnly(page, 'Words of Waste');
      await passStackUntil(page, hand(page, 'Scenario Insight').and(actionable(page)));
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'public-enemy-forced': async (page) => {
      await castTargeting(page, 'Public Enemy', ['P3', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Public Enemy'));
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
    },
    'public-enemy-dies': async (page) => {
      await castTargeting(page, 'Scenario Raze', ['P3', 'Scenario Ogre']);
      await passStackUntil(page, hand(page, 'Forest'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Public Enemy'));
    },
    'new-perspectives-free-cycling': async (page) => {
      await castOnly(page, 'New Perspectives');
      await passStackUntil(page, hand(page, 'Plains'));
      await cycleCard(page, 'Scenario Beast');
      await passStackUntil(page, hand(page, 'Wastes'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Beast'));
    },
    'urban-retreat-from-hand': async (page) => {
      await startCastMode(page, 'Urban Retreat', /return a tapped creature/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Urban Retreat'));
      await expect(tapBadge(page, 'P1', 'Urban Retreat')).toHaveCount(1);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await playLand(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
    },
    'rift-elemental-suspended': async (page) => {
      await startCastMode(page, 'Scenario Ember', /suspend/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Ember'));
      await activateOnly(page, 'Rift Elemental');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /without paying|^Cast/ }).first(),
      );
      await page
        .getByRole('button', { name: /without paying|^Cast/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, powerToughness(page, 'P1', 'Rift Elemental', '3/1'));
    },
    'black-panther-mine': async (page) => {
      await castOnly(page, 'Scenario Bear');
      const forest = permanent(page, 'P1', 'Forest').first();
      await passUntil(page, page.locator('.targetable').first());
      await forest.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Forest').locator('.counters').filter({ hasText: '3' }),
      );
      await startActivation(page, 'Black Panther, Wakandan King', /Move all/);
      await permanent(page, 'P1', 'Forest').first().click();
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, hand(page, 'Island'));
    },
    'black-panther-first-strike': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Black Panther, Wakandan King' })
        .getByRole('button', { name: /Scenario Bear/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Black Panther, Wakandan King'));
    },
    'osgir-two-copies': async (page) => {
      await activateOnly(page, 'Osgir, the Reconstructor');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Trinket'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Trinket'));
      await expect(tapBadge(page, 'P1', 'Osgir, the Reconstructor')).toHaveCount(1);
    },
    'osgir-pump': async (page) => {
      await startActivation(page, 'Osgir, the Reconstructor', /gets/);
      await permanent(page, 'P1', 'Osgir, the Reconstructor').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Osgir, the Reconstructor', '6/4'));
      await attack(page, [['Osgir, the Reconstructor', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
      await expect(tapBadge(page, 'P1', 'Osgir, the Reconstructor')).toHaveCount(0);
    },
    'dollhouse-of-horrors-lancer': async (page) => {
      await activateOnly(page, 'Dollhouse of Horrors');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Lancer', '1/1'));
      await expect(keyword(page, 'P1', 'Scenario Lancer', 'haste')).toHaveCount(1);
      await attack(page, [['Scenario Lancer', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'lazotep-quarry-zombie': async (page) => {
      const source = permanent(page, 'P1', 'Lazotep Quarry').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions .x-group').first();
      // With one legal X there is no field to fill in.
      if (await visibleSoon(row)) {
        await row.getByRole('spinbutton').fill('5');
        await row.getByRole('button').click();
      }
      const card = inZone(page, 'P1', 'Graveyard', 'Scenario Dino');
      if (await visibleSoon(card)) await card.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Dino', '4/4'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Dino'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Lazotep Quarry'));
    },
    'lazotep-quarry-mana': async (page) => {
      await castTargeting(page, 'Scenario Ruin', ['P2', 'Scenario Dino']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Dino'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'trinisphere-three-mana': async (page) => {
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Island')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Swamp')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
    },
    'rain-of-riches-cascade': async (page) => {
      await castOnly(page, 'Rain of Riches');
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(
        page,
        page
          .getByRole('button', { name: /^Cast Scenario Cub without|^Cast without|without paying/ })
          .first(),
      );
      await page
        .getByRole('button', { name: /^Cast Scenario Cub without|^Cast without|without paying/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'dark-apostle-cascade': async (page) => {
      await activateOnly(page, 'Dark Apostle');
      await passStackUntil(page, hand(page, 'Scenario Growth').and(actionable(page)));
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(
        page,
        page
          .getByRole('button', { name: /^Cast Scenario Cub without|^Cast without|without paying/ })
          .first(),
      );
      await page
        .getByRole('button', { name: /^Cast Scenario Cub without|^Cast without|without paying/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'abaddon-cascade': async (page) => {
      await castAtSeat(page, 'Scenario Cinder', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(
        page,
        page
          .getByRole('button', { name: /^Cast Scenario Cub without|^Cast without|without paying/ })
          .first(),
      );
      await page
        .getByRole('button', { name: /^Cast Scenario Cub without|^Cast without|without paying/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'abaddon-trample': async (page) => {
      await attack(page, [['Abaddon the Despoiler', 'P2']]);
      const split = page.locator('.split-panel');
      await passUntil(page, split);
      const button = (name: RegExp | string) => split.getByRole('button', { name });
      if ((await button('Confirm split').isDisabled()) === true)
        for (let i = 0; i < 3; i++) await button(/^One more to .*P2/).click();
      await button('Confirm split').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'forsworn-paladin-menace': async (page) => {
      await attack(page, [['Forsworn Paladin', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'forsworn-paladin-treasure': async (page) => {
      await activateNamed(page, 'Forsworn Paladin', /Treasure token/);
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await startActivation(page, 'Forsworn Paladin', /gets/);
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/2'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'deathtouch')).toHaveCount(1);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '39' }));
    },
    'human-torch-power-up': async (page) => {
      await castOnly(page, 'Human Torch, Johnny Storm');
      await passStackUntil(page, permanent(page, 'P1', 'Human Torch, Johnny Storm'));
      await activateOnly(page, 'Human Torch, Johnny Storm');
      await passStackUntil(page, powerToughness(page, 'P1', 'Human Torch, Johnny Storm', '5/5'));
      await expect(keyword(page, 'P1', 'Human Torch, Johnny Storm', 'flying')).toHaveCount(1);
    },
    'human-torch-draw': async (page) => {
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, page.locator('.opponent.targetable, .targetable').first());
      await page.locator('.opponent[data-seat="P3"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '39' }));
    },
    'sidewinder-sliver-flanking': async (page) => {
      await attack(page, [['Scenario Sliver', 'P2']]);
      await passUntil(page, powerToughness(page, 'P2', 'Scenario Guard', '0/5'));
    },
    'keen-eyed-curator-four-types': async (page) => {
      for (const name of ['Scenario Bear', 'Scenario Trinket', 'Scenario Insight', 'Forest']) {
        await exileFrom(page, 'Keen-Eyed Curator', name);
        await passStackUntil(page, inZone(page, 'P2', 'Exile', name));
      }
      await passStackUntil(page, powerToughness(page, 'P1', 'Keen-Eyed Curator', '7/7'));
      await expect(keyword(page, 'P1', 'Keen-Eyed Curator', 'trample')).toHaveCount(1);
    },
    'baba-lysaga-three-types': async (page) => {
      await activateWithX(page, 'Baba Lysaga, Night Witch', 3);
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Trinket')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Trinket');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Bear');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Forest').and(page.locator('.actionable, .targetable')).first(),
      );
      await chooseOnBoard(page, 'Forest');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, hand(page, 'Plains'));
    },
    'scroll-rack-swap': async (page) => {
      await activateOnly(page, 'Scroll Rack');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Exile'));
      await cardChoice(page, 'Scenario Bear', 'Exile').click();
      await passStackUntil(page, cardChoice(page, 'Scenario Giant', 'Exile'));
      await cardChoice(page, 'Scenario Giant', 'Exile').click();
      await passStackUntil(page, page.getByRole('button', { name: /Keep current order/ }).first());
      await page
        .getByRole('button', { name: /Keep current order/ })
        .first()
        .click();
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(0);
      await expect(hand(page, 'Scenario Giant')).toHaveCount(0);
    },
    'horizon-stone-keeps-mana': async (page) => {
      const pip = permanent(page, 'P1', 'Forest')
        .locator('button')
        .filter({ hasText: /G/ })
        .first();
      for (let left = 3; left > 0; left--) {
        await passUntil(page, pip);
        await pip.click();
        await expect(
          page.locator('.resource').filter({ hasText: `Floating ${4 - left}G` }),
        ).toHaveCount(1);
      }
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passUntil(page, hand(page, 'Scenario Brute').and(actionable(page)));
      await castOnly(page, 'Scenario Brute');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brute'));
    },
    'planar-nexus-any-color': async (page) => {
      await castOnly(page, 'Scenario Merfolk');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Merfolk'));
      await expect(tapBadge(page, 'P1', 'Planar Nexus')).toHaveCount(1);
    },
    'planar-nexus-desert': async (page) => {
      const source = permanent(page, 'P1', 'Lazotep Quarry').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions .x-group').first();
      // With one legal X there is no field to fill in.
      if (await visibleSoon(row)) {
        await row.getByRole('spinbutton').fill('2');
        await row.getByRole('button').click();
      }
      const card = inZone(page, 'P1', 'Graveyard', 'Scenario Merfolk');
      if (await visibleSoon(card)) await card.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Planar Nexus').and(page.locator('.actionable, .targetable')).first(),
      );
      await chooseOnBoard(page, 'Planar Nexus');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Merfolk', '4/4'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Planar Nexus'));
      await passStackUntil(page, permanent(page, 'P1', 'Lazotep Quarry'));
    },
    'retribution-three-counters': async (page) => {
      const source = permanent(page, 'P1', 'Retribution of the Ancients').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('3');
      await row.getByRole('button').click();
      await permanent(page, 'P2', 'Scenario Giant').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Bear');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Giant', '2/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Knight', '2/2'));
    },
    'shakedown-heavy-they-let-you': async (page) => {
      await attack(page, [['Shakedown Heavy', 'P2']]);
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Shakedown Heavy')).toHaveCount(0);
    },
    'witch-king-bringer-of-ruin-least-power': async (page) => {
      await attack(page, [['Witch-king', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Imp'));
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'guild-summit-tap-two-gates': async (page) => {
      await castOnly(page, 'Guild Summit');
      await pickEach(page, ['Scenario Gate', 'Scenario Gate']);
      await passStackUntil(page, hand(page, 'Mountain'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'beatrix-loyal-general-two-equipment': async (page) => {
      const bear = permanent(page, 'P1', 'Scenario Bear').first();
      await passUntil(page, bear.and(page.locator('.targetable')));
      await bear.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await pickEach(page, ['Scenario Blade', 'Scenario Blade']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/2'));
    },
    'bounty-board-marked-creature': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
      await expect(life(page, 'P3').filter({ hasText: '42' })).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'havoc-eater-total-power': async (page) => {
      await castOnly(page, 'Havoc Eater');
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Ogre'], false);
      await passStackUntil(page, powerToughness(page, 'P1', 'Havoc Eater', '8/8'));
    },
    'tashas-hideous-laughter-twenty-in-all': async (page) => {
      await castOnly(page, "Tasha's Hideous Laughter");
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Colossus').first());
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Ogre')).toHaveCount(0);
    },
    'selective-obliteration-chosen-color': async (page) => {
      await castOnly(page, 'Selective Obliteration');
      await decide(page, 'Green');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Red'));
      await expect(permanent(page, 'P1', 'Scenario Green')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Red')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Green')).toHaveCount(0);
    },
    'eerie-ultimatum-one-of-each-name': async (page) => {
      await castOnly(page, 'Eerie Ultimatum');
      await pickEach(page, ['Scenario Bear', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'doomsday-five-cards': async (page) => {
      await castOnly(page, 'Doomsday');
      await pickEach(page, ['Scenario Ogre', 'Island', 'Plains', 'Mountain', 'Forest']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '20' }));
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'minds-aglow-everyone-pays': async (page) => {
      await castOnly(page, 'Minds Aglow');
      await decide(page, 'Pay {1}');
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(hand(page, 'Mountain')).toHaveCount(0);
    },
    'sapling-of-colfenor-toughness-less-power': async (page) => {
      await attack(page, [['Sapling of Colfenor', 'P2']]);
      await passUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await expect(hand(page, 'Scenario Lopsided')).toHaveCount(1);
    },
    'hex-magic-exile-the-hand': async (page) => {
      await castOnly(page, 'Hex Magic');
      const salve = page
        .locator('.playable-now')
        .getByRole('button', { name: /Scenario Salve/ })
        .first();
      await passStackUntil(page, salve);
      await salve.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'sphinxs-tutelage-shared-color': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passUntil(page, page.getByText(/Targets for Sphinx's Tutelage/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Forest'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Swamp')).toHaveCount(0);
    },
    'overmaster-next-sorcery': async (page) => {
      await castOnly(page, 'Overmaster');
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'grave-betrayal-black-zombie': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'come-back-wrong-steal-the-card': async (page) => {
      await castTargeting(page, 'Come Back Wrong', ['P2', 'Scenario Greeter']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Greeter'));
      await expect(permanent(page, 'P1', 'Scenario Greeter')).toHaveCount(0);
    },
    'arid-archway-another-desert': async (page) => {
      await playLand(page, 'Arid Archway');
      const desert = permanent(page, 'P1', 'Scenario Desert').and(actionable(page));
      await passUntil(page, desert);
      await desert.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const bin = page
        .getByRole('button', { name: /graveyard/i })
        .and(page.locator('.decision-panel button'))
        .first();
      await passStackUntil(page, bin);
      await bin.click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await expect(hand(page, 'Scenario Desert')).toHaveCount(1);
    },
    'astarions-thirst-your-commander': async (page) => {
      const chief = page
        .locator('.playable-now')
        .getByRole('button', { name: /Scenario Chief/ })
        .first();
      await passUntil(page, chief);
      await chief.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Chief'));
      await castTargeting(page, "Astarion's Thirst", ['P2', 'Scenario Ogre']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Chief', '6/6'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Ogre')).toHaveCount(1);
    },
    'betor-kin-to-all-all-three-steps': async (page) => {
      await attack(page, [['Scenario Colossus', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '17' }));
      await expect(life(page, 'P3').filter({ hasText: '20' })).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'kari-zev-skyship-raider-ragavan': async (page) => {
      await attack(page, [['Kari Zev', 'P2']]);
      await passUntil(page, cardChoice(page, 'P2', 'Attack'));
      await cardChoice(page, 'P2', 'Attack').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(permanent(page, 'P1', 'Ragavan')).toHaveCount(0);
    },
    'teferis-time-twist-extra-counter': async (page) => {
      await castTargeting(page, "Teferi's Time Twist", ['P1', 'Scenario Bear']);
      await passUntil(page, logLine(page, /Scenario Bear is exiled by Teferi's Time Twist/));
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'rundvelt-hordemaster-goblin-card': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Goblin']);
      const goblin = page
        .locator('.playable-now')
        .getByRole('button', { name: /Scenario Goblin/ })
        .first();
      await passStackUntil(page, goblin);
      await goblin.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Goblin'));
    },
    'botanical-brawler-first-time-only': async (page) => {
      for (const size of ['3/3', '4/4']) {
        const grow = hand(page, 'Scenario Grow').first();
        await passUntil(page, grow.and(actionable(page)));
        await grow.click();
        await permanent(page, 'P1', 'Scenario Bear').first().click();
        await confirmButton(page).click();
        await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', size));
      }
      await expect(powerToughness(page, 'P1', 'Botanical Brawler', '3/3')).toHaveCount(1);
    },
    'wall-of-frost-blocked-stays-tapped': async (page) => {
      const blockers = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, blockers);
      await blockers.click();
      await page
        .locator('.combat-assignment-row')
        .filter({ hasText: 'Wall of Frost' })
        .getByRole('button', { name: /Scenario Ogre/ })
        .click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'expand-the-sphere-one-short': async (page) => {
      await castOnly(page, 'Expand the Sphere');
      await pickEach(page, ['Plains']);
      await proliferateOne(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'stargaze-twice-x': async (page) => {
      await castWithX(page, 'Stargaze', 2);
      await pickEach(page, ['Island', 'Mountain']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await expect(hand(page, 'Island')).toHaveCount(1);
      await expect(hand(page, 'Mountain')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Forest')).toHaveCount(1);
    },
    'reckless-handling-artifact-discarded': async (page) => {
      await castOnly(page, 'Reckless Handling');
      await pickEach(page, ['Scenario Glass']);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Glass')).toHaveCount(1);
    },
    'mathemagics-two-to-the-x': async (page) => {
      await startCast(page, 'Mathemagics');
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('1');
      await row.getByRole('button').click();
      await page.locator('.human-zone > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'coalstoke-gearhulk-borrowed-attacker': async (page) => {
      await castOnly(page, 'Coalstoke Gearhulk');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Ogre'));
    },
    'curse-of-verbosity-your-attack': async (page) => {
      await startCast(page, 'Curse of Verbosity');
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toHaveCount(0);
    },
    'captain-america-living-legend-first-tap': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'sevinnes-reclamation-from-the-graveyard': async (page) => {
      const offer = page
        .locator('.playable-now')
        .getByRole('button', { name: /Sevinne/ })
        .first();
      await passUntil(page, offer);
      await offer.click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Bear').first().click();
      await confirmButton(page).click();
      const copy = page.getByRole('button', { name: /^Copy/ }).first();
      await passStackUntil(page, copy);
      await copy.click();
      const glass = page.getByRole('button', { name: /Target Scenario Glass/ }).first();
      await passStackUntil(page, glass);
      await glass.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Glass')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', "Sevinne's Reclamation")).toHaveCount(1);
    },
    'saw-in-half-two-halves': async (page) => {
      await castTargeting(page, 'Saw in Half', ['P2', 'Scenario Wall']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Wall'));
      await passStackUntil(page, powerToughness(page, 'P2', 'Scenario Wall', '3/3').first());
      expect(await copies(page, 'P2', 'Scenario Wall')).toBe(2);
    },
    'emeria-shepherd-plains-instead': async (page) => {
      await playLand(page, 'Plains');
      const yes = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await decide(page, 'Return it to the battlefield');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
    },
    'demonic-junker-one-of-yours': async (page) => {
      await castOnly(page, 'Demonic Junker');
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Ogre'], true);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P3', 'Scenario Imp')).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Demonic Junker').locator('.counters')).toContainText(
        '×2',
      );
    },
    'lorthos-the-tidemaker-frozen': async (page) => {
      await attack(page, [['Lorthos', 'P2']]);
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Ogre'], true);
      const pay = page.getByRole('button', { name: /^Pay/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      await passUntil(page, gameOver(page));
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toHaveCount(1);
      await expect(tapBadge(page, 'P3', 'Scenario Ogre')).toHaveCount(1);
    },
    'thassas-oracle-devotion-dig': async (page) => {
      await castOnly(page, "Thassa's Oracle");
      await pickEach(page, ['Plains']);
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, hand(page, 'Plains'));
    },
    'dreadhorde-arcanist-power-one': async (page) => {
      await attack(page, [['Dreadhorde Arcanist', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Cast)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Mend')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Tome')).toHaveCount(1);
    },
    'geosurge-creature-only': async (page) => {
      await castOnly(page, 'Geosurge');
      await castOnly(page, 'Scenario Colossus');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
    },
    'goblin-traprunner-three-flips': async (page) => {
      await attack(page, [['Goblin Traprunner', 'P2']]);
      await passUntil(page, logLine(page, /flip three coins.*resolves/i));
    },
    'armory-automaton-any-equipment': async (page) => {
      await castOnly(page, 'Armory Automaton');
      await chooseUpTo(page, ['Scenario Blade', 'Scenario Blade'], false);
      await passStackUntil(page, powerToughness(page, 'P1', 'Armory Automaton', '4/2'));
    },
    'thrumming-stone-ripple': async (page) => {
      await castOnly(page, 'Scenario Sprout');
      await passStackUntil(page, page.getByRole('button', { name: /^Reveal/ }).first());
      await page
        .getByRole('button', { name: /^Reveal/ })
        .first()
        .click();
      await passStackUntil(page, cardChoice(page, 'Scenario Sprout', 'Cast for free'));
      await cardChoice(page, 'Scenario Sprout', 'Cast for free').click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Keep the current|Keep current order/ }).first(),
      );
      await page
        .getByRole('button', { name: /Keep the current|Keep current order/ })
        .first()
        .click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^Decline|Don.t reveal/ }).first(),
      );
      await page
        .getByRole('button', { name: /^Decline|Don.t reveal/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'silverquill-lecturer-demonstrate': async (page) => {
      await castOnly(page, 'Scenario Giant');
      await passStackUntil(page, page.getByRole('button', { name: /^Copy/ }).first());
      await page.getByRole('button', { name: /^Copy/ }).first().click();
      await passStackUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Giant'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
    },
    'silverquill-the-disputant-casualty': async (page) => {
      await startCastMode(page, 'Scenario Cinder', /casualty/i);
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Cub', 'Sacrifice'));
      await cardChoice(page, 'Scenario Cub', 'Sacrifice').click();
      await passStackUntil(page, page.getByRole('button', { name: /^Target P3/ }).first());
      await page
        .getByRole('button', { name: /^Target P3/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '37' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Cub'));
    },
    'silverquill-the-disputant-vigilance': async (page) => {
      await attack(page, [['Silverquill, the Disputant', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(tapBadge(page, 'P1', 'Silverquill, the Disputant')).toHaveCount(0);
    },
    'hunting-velociraptor-prowl': async (page) => {
      await attack(page, [['Hunting Velociraptor', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passUntil(page, hand(page, 'Scenario Dino').and(actionable(page)));
      await castOnly(page, 'Scenario Dino');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Dino'));
    },
    'hunting-velociraptor-first-strike': async (page) => {
      await attack(page, [['Hunting Velociraptor', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await passStackUntil(page, permanent(page, 'P1', 'Hunting Velociraptor'));
    },
    'falkenrath-gorger-madness': async (page) => {
      await castOnly(page, 'Scenario Study');
      await passStackUntil(page, cardChoice(page, 'Scenario Vampire', 'Discard'));
      await cardChoice(page, 'Scenario Vampire', 'Discard').click();
      await passStackUntil(page, page.getByRole('button', { name: /^Cast/ }).first());
      await page.getByRole('button', { name: /^Cast/ }).first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Vampire'));
    },
    'homing-sliver-grants': async (page) => {
      await cycleCard(page, 'Scenario Sliver');
      await passStackUntil(page, cardChoice(page, 'Homing Sliver', 'Put into your hand'));
      await cardChoice(page, 'Homing Sliver', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Homing Sliver'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Sliver'));
    },
    'homing-sliver-cycles': async (page) => {
      await cycleCard(page, 'Homing Sliver');
      await passStackUntil(page, cardChoice(page, 'Scenario Sliver', 'Put into your hand'));
      await cardChoice(page, 'Scenario Sliver', 'Put into your hand').click();
      await passStackUntil(page, hand(page, 'Scenario Sliver'));
    },
    'molecule-man-miracle': async (page) => {
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, page.getByRole('button', { name: /^Reveal/ }).first());
      await page
        .getByRole('button', { name: /^Reveal/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /^Cast/ }).first());
      await page.getByRole('button', { name: /^Cast/ }).first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
    },
    'aminatou-miracle': async (page) => {
      await castOnly(page, 'Scenario Insight');
      await passStackUntil(page, page.getByRole('button', { name: /^Reveal/ }).first());
      await page
        .getByRole('button', { name: /^Reveal/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /^Cast/ }).first());
      await page.getByRole('button', { name: /^Cast/ }).first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Banner'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Aminatou, Veil Piercer', '3/5'));
    },
    'aminatou-surveil': async (page) => {
      await passUntil(page, cardChoice(page, 'Island', 'Put into graveyard'));
      await cardChoice(page, 'Island', 'Put into graveyard').click();
      await passStackUntil(page, cardChoice(page, 'Swamp', 'Keep on top'));
      await cardChoice(page, 'Swamp', 'Keep on top').click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Island'));
    },
    'tannuk-warp': async (page) => {
      await castOnly(page, 'Scenario Golem');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Golem'));
      await attack(page, [['Scenario Golem', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Golem'));
    },
    'serra-paragon-cast': async (page) => {
      await castFromGraveyard(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, hand(page, 'Scenario Raze').and(actionable(page)));
      await castTargeting(page, 'Scenario Raze', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'serra-paragon-land': async (page) => {
      await castFromGraveyard(page, 'Forest');
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
    },
    'serra-paragon-flying': async (page) => {
      await attack(page, [['Serra Paragon', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'the-eighth-doctor-historic': async (page) => {
      await castOnly(page, 'The Eighth Doctor');
      await passStackUntil(page, permanent(page, 'P1', 'The Eighth Doctor'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Swamp'));
      await castFromGraveyard(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await castTargeting(page, 'Scenario Smash', ['P1', 'Scenario Relic']);
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Relic'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Forest'));
    },
    'arcade-gannon-quest': async (page) => {
      await activateOnly(page, 'Arcade Gannon');
      await passStackUntil(page, cardChoice(page, 'Scenario Pebble', 'Discard'));
      await cardChoice(page, 'Scenario Pebble', 'Discard').click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Arcade Gannon').locator('.counters').filter({ hasText: 'quest' }),
      );
      await castFromGraveyard(page, 'Scenario Pebble');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Pebble'));
    },
    'zaffai-free-spell': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'hatchery-sliver-gives-replicate': async (page) => {
      await startCastMode(page, 'Scenario Sliver', /replicate 2/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Sliver')
          .locator('.stack-count-badge')
          .filter({ hasText: '3' }),
      );
    },
    'hatchery-sliver-replicate': async (page) => {
      await startCastMode(page, 'Hatchery Sliver', /replicate 1/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Hatchery Sliver')
          .locator('.stack-count-badge')
          .filter({ hasText: '2' }),
      );
    },
    'dwarven-mauler-cheap-equip': async (page) => {
      await equipTo(page, 'Scenario Blade', 'Dwarven Mauler');
      await passStackUntil(page, powerToughness(page, 'P1', 'Dwarven Mauler', '3/2'));
    },
    'hope-of-ghirapur-silence': async (page) => {
      await attack(page, [['Hope of Ghirapur', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await activateAtPlayer(page, 'Hope of Ghirapur', 'P2');
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear'));
    },
    'shapesharer-borrows-a-form': async (page) => {
      await startActivation(page, 'Shapesharer', /copy/i);
      await permanent(page, 'P1', 'Shapesharer').first().click();
      await permanent(page, 'P2', 'Scenario Giant').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await expect(permanent(page, 'P1', 'Shapesharer')).toHaveCount(0);
    },
    'arena-opponent-picks': async (page) => {
      await activateAtPermanent(page, 'Arena', /Tap target creature/, ['P1', 'Scenario Giant']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Scenario Giant')).toHaveCount(1);
    },
    'dog-umbra-armor': async (page) => {
      await castTargeting(page, 'Scenario Ruin', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Dog Umbra'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
    },
    'dog-umbra-holds-a-blocker': async (page) => {
      await castTargeting(page, 'Dog Umbra', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, permanent(page, 'P1', 'Dog Umbra'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'aeve-storm-tokens': async (page) => {
      await castOnly(page, 'Scenario Sprout');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await castOnly(page, 'Aeve, Progenitor Ooze');
      await passStackUntil(page, powerToughness(page, 'P1', 'Aeve, Progenitor Ooze', '3/3'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Aeve, Progenitor Ooze', '2/2'));
    },
    'thief-of-blood-takes-counters': async (page) => {
      await castOnly(page, 'Thief of Blood');
      await passStackUntil(page, powerToughness(page, 'P1', 'Thief of Blood', '6/6'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/2'));
    },
    'the-lunar-whale-plays-the-top': async (page) => {
      await activateOnly(page, 'The Lunar Whale');
      await attack(page, [['The Lunar Whale', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await castTopOfLibrary(page, 'Scenario Sprout');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'cryptic-gateway-shared-type': async (page) => {
      await activateOnly(page, 'Cryptic Gateway');
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Adept')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Adept');
      await passStackUntil(page, page.getByRole('button', { name: 'Put none of them' }));
      await hand(page, 'Scenario Ranger').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ranger'));
    },
    'mirror-shield-against-deathtouch': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Viper'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'mirror-shield-equip': async (page) => {
      await equipTo(page, 'Mirror Shield', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '2/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'hexproof')).toHaveCount(1);
    },
    'errant-copies-a-copy': async (page) => {
      await castOnly(page, 'Scenario Sprout');
      await counterOnStack(page, 'Scenario Echo', 'Scenario Sprout');
      await activateAtStack(page, 'Errant, Street Artist', /Copy target/, /Copy/);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '49' }));
    },
    'thunderclap-drake-commander-copies': async (page) => {
      const leader = page
        .locator('.human-zone')
        .getByRole('button', { name: /Scenario Leader/ })
        .first();
      await passUntil(page, leader);
      await leader.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Leader'));
      await activateOnly(page, 'Thunderclap Drake');
      await castAtSeat(page, 'Scenario Blaze', 'P2');
      await passStackUntil(page, page.getByRole('button', { name: /^Target P3/ }).first());
      await page
        .getByRole('button', { name: /^Target P3/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passStackUntil(page, life(page, 'P3').filter({ hasText: '37' }));
    },
    'thunderclap-drake-discount': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'sting-against-goblins': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Goblin'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'sting-untaps-for-combat': async (page) => {
      await equipTo(page, 'Sting, the Glinting Dagger', 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'radiant-lotus-mana': async (page) => {
      const lotus = permanent(page, 'P1', 'Radiant Lotus').first();
      await passUntil(page, lotus.and(actionable(page)));
      await lotus.click();
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('1');
      await row.getByRole('button').click();
      await page.locator('.human-zone > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Trinket')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Trinket');
      await passStackUntil(page, page.getByRole('button', { name: /Add 3 \{G\}/ }).first());
      await page
        .getByRole('button', { name: /Add 3 \{G\}/ })
        .first()
        .click();
      await castOnly(page, 'Scenario Trample');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'thundermane-dragon-hasty-top-card': async (page) => {
      await castTopOfLibrary(page, 'Scenario Brawler');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brawler'));
      await attack(page, [['Scenario Brawler', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    'mikey-and-don-top-turtle': async (page) => {
      await libraryTop(page, 'Forest').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
      await castTopOfLibrary(page, 'Scenario Turtle');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Turtle', '3/3'));
    },
    'scale-deflection-bolsters': async (page) => {
      await startCastMode(page, 'Dread Linnorm', /Scale Deflection/i);
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'hexproof')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'stardew-valley-gift': async (page) => {
      await startActivation(page, 'Stardew Valley', /Choose target/);
      await permanent(page, 'P1', 'Scenario Trinket').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passStackUntil(page, permanent(page, 'P2', 'Scenario Trinket'));
    },
    'stardew-valley-food': async (page) => {
      await startActivation(page, 'Stardew Valley', /Food/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Food'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'jhoira-suspends-a-spell': async (page) => {
      await activateOnly(page, 'Jhoira of the Ghitu');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Tide'));
      await expect(logLine(page, /Scenario Tide/).first()).toBeVisible();
    },
    'thawing-glaciers-returns': async (page) => {
      await startActivation(page, 'Thawing Glaciers', /Search/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        cardChoice(page, 'Forest', 'Put onto the battlefield tapped').first(),
      );
      await cardChoice(page, 'Forest', 'Put onto the battlefield tapped').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Forest'));
      await passUntil(page, hand(page, 'Thawing Glaciers'));
    },
    'thawing-glaciers-enters-tapped': async (page) => {
      await playLand(page, 'Thawing Glaciers');
      await expect(tapBadge(page, 'P1', 'Thawing Glaciers')).toHaveCount(1);
    },
    'springjack-pasture-goats': async (page) => {
      const pasture = permanent(page, 'P1', 'Springjack Pasture').first();
      await passUntil(page, pasture.and(actionable(page)));
      await pasture.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('3');
      await row.getByRole('button').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /Add 3 \{G\}/ }).first());
      await page
        .getByRole('button', { name: /Add 3 \{G\}/ })
        .first()
        .click();
      await castOnly(page, 'Scenario Trample');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'springjack-pasture-makes-a-goat': async (page) => {
      await startActivation(page, 'Springjack Pasture', /Goat/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Goat'));
    },
    'tectonic-split-half-the-lands': async (page) => {
      await startCast(page, 'Tectonic Split');
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Forest', 'Sacrifice').first());
      await cardChoice(page, 'Forest', 'Sacrifice').first().click();
      await passStackUntil(page, cardChoice(page, 'Forest', 'Sacrifice').first());
      await cardChoice(page, 'Forest', 'Sacrifice').first().click();
      await passStackUntil(page, cardChoice(page, 'Forest', 'Sacrifice').first());
      await cardChoice(page, 'Forest', 'Sacrifice').first().click();
      await passStackUntil(page, cardChoice(page, 'Mountain', 'Sacrifice').first());
      await cardChoice(page, 'Mountain', 'Sacrifice').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Tectonic Split'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mountain'));
    },
    'master-chef-feeds-the-party': async (page) => {
      const leader = page
        .locator('.human-zone')
        .getByRole('button', { name: /Scenario Leader/ })
        .first();
      await passUntil(page, leader);
      await leader.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Leader', '4/4'));
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'helm-of-obedience-finds-a-giant': async (page) => {
      const helm = permanent(page, 'P1', 'Helm of Obedience').first();
      await passUntil(page, helm.and(actionable(page)));
      await helm.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('4');
      await row.getByRole('button').click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Giant'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Helm of Obedience'));
    },
    'keys-to-the-house-basic': async (page) => {
      await startActivation(page, 'Keys to the House', /Search/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Forest', 'Put into your hand').first());
      await cardChoice(page, 'Forest', 'Put into your hand').first().click();
      await passStackUntil(page, hand(page, 'Forest'));
    },
    'keys-to-the-house-unlocks-a-door': async (page) => {
      await startCastMode(page, "Dollmaker's Shop", /Dollmaker/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', "Dollmaker's Shop"));
      await startActivation(page, 'Keys to the House', /Lock or unlock/);
      await permanent(page, 'P1', "Dollmaker's Shop").first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Unlock Porcelain Gallery/ }).first(),
      );
      await page
        .getByRole('button', { name: /Unlock Porcelain Gallery/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Goat', '2/2'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '2/2'));
    },
    'memory-jar-returns-hands': async (page) => {
      await activateOnly(page, 'Memory Jar');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Memory Jar'));
      await expect(hand(page, 'Scenario Trinket')).toHaveCount(0);
      await passUntil(page, hand(page, 'Scenario Trinket'));
    },
    'marshland-bloodcaster-pays-life': async (page) => {
      await activateOnly(page, 'Marshland Bloodcaster');
      await passStackUntil(page, hand(page, 'Scenario Colossus').and(actionable(page)));
      await castOnly(page, 'Scenario Colossus');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '32' }));
    },
    'dream-halls-discard-to-cast': async (page) => {
      await castOnly(page, 'Scenario Tide');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Pupil'));
    },
    'sphinx-of-the-second-sun-second-beginning': async (page) => {
      await attack(page, []);
      await passUntil(page, hand(page, 'Island'));
      await expect(hand(page, 'Plains')).toHaveCount(0);
      await expect(tapBadge(page, 'P1', 'Scenario Curio')).toHaveCount(0);
    },
    'paradox-haze-two-upkeeps': async (page) => {
      const first = page.getByRole('button', { name: /^Paradox Haze:/ }).first();
      await passUntil(page, first);
      await first.click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'coalition-relic-charge-mana': async (page) => {
      const colors = page.getByRole('button', { name: /allowed: \{U\}/ }).first();
      await passUntil(page, colors);
      await colors.click();
      await castOnly(page, 'Scenario Tome');
      await passStackUntil(page, hand(page, 'Forest').first());
      await expect(hand(page, 'Swamp')).toHaveCount(1);
    },
    'ardyn-the-usurper-starscourge': async (page) => {
      await chooseUpTo(page, ['Scenario Greeter'], false);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Greeter')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Greeter', '5/5')).toHaveCount(1);
    },
    'mana-echoes-shared-type': async (page) => {
      await castOnly(page, 'Scenario Elf');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await castOnly(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
    },
    'mirrorwing-dragon-copy-for-each': async (page) => {
      await castTargeting(page, 'Scenario Growth', ['P1', 'Mirrorwing Dragon']);
      const order = page.getByRole('button', { name: 'Keep this order' }).first();
      await passStackUntil(page, order);
      await order.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Mirrorwing Dragon', '7/8'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '5/5')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '6/6')).toHaveCount(1);
      await expect(powerToughness(page, 'P2', 'Scenario Ogre', '3/3')).toHaveCount(1);
    },
    'ivy-gleeful-spellthief-steal-the-aura': async (page) => {
      await castTargeting(page, 'Scenario Mantle', ['P1', 'Scenario Bear']);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(powerToughness(page, 'P1', 'Ivy, Gleeful Spellthief', '4/3')).toHaveCount(1);
    },
    'sadistic-shell-game-each-chooses': async (page) => {
      await castOnly(page, 'Sadistic Shell Game');
      await pickEach(page, ['Scenario Imp']);
      await passStackUntil(page, inZone(page, 'P3', 'Graveyard', 'Scenario Imp'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'vastwood-hydra-distribute': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Vastwood Hydra']);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await pickEach(page, ['Scenario Bear', 'Scenario Bear', 'Scenario Ogre']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(powerToughness(page, 'P1', 'Scenario Ogre', '4/4')).toHaveCount(1);
    },
    'dread-tiller-tilled-land': async (page) => {
      await castOnly(page, 'Dread Tiller');
      const elf = permanent(page, 'P2', 'Scenario Elf').first();
      await passStackUntil(page, elf.and(page.locator('.targetable')));
      await elf.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await inZone(page, 'P1', 'Graveyard', 'Plains').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(tapBadge(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'curators-ward-historic': async (page) => {
      await castTargeting(page, 'Scenario Shatter', ['P1', 'Scenario Curio']);
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(0);
    },
    'blinkmoth-urn-colorless-each': async (page) => {
      const relic = hand(page, 'Scenario Relic').and(actionable(page)).first();
      await passUntil(page, relic);
      await castOnly(page, 'Scenario Relic');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
    },
    'pre-war-formalwear-dress-the-dead': async (page) => {
      await castOnly(page, 'Pre-War Formalwear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
    },
    'sister-hospitaller-medicus': async (page) => {
      await castOnly(page, 'Sister Hospitaller');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
      await expect(permanent(page, 'P1', 'Scenario Colossus')).toHaveCount(1);
    },
    'nexus-of-becoming-becomes-a-golem': async (page) => {
      await passUntil(page, hand(page, 'Island'));
      await pickEach(page, ['Scenario Greeter']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Greeter')).toHaveCount(1);
      await expect(powerToughness(page, 'P1', 'Scenario Greeter', '3/3')).toHaveCount(1);
    },
    'scrap-mastery-trade-artifacts': async (page) => {
      await castOnly(page, 'Scrap Mastery');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Relic'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Glass')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Glass')).toHaveCount(1);
    },
    'hashaton-scarabs-fist-embalmed': async (page) => {
      await castOnly(page, 'Scenario Rummage');
      const pay = page.getByRole('button', { name: /^Pay/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Greeter', '4/4'));
      await expect(tapBadge(page, 'P1', 'Scenario Greeter')).toHaveCount(1);
    },
    'oversimplify-one-fractal': async (page) => {
      await castOnly(page, 'Oversimplify');
      await passStackUntil(page, powerToughness(page, 'P1', 'Fractal', '5/5'));
      await expect(powerToughness(page, 'P2', 'Fractal', '3/3')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'host-of-the-hereafter-pass-them-on': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Host of the Hereafter']);
      await chooseUpTo(page, ['Scenario Bear'], false);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
    },
    'anikthea-hand-of-erebos-risen-shrine': async (page) => {
      await castOnly(page, 'Anikthea, Hand of Erebos');
      await chooseUpTo(page, ['Scenario Bell'], false);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bell', '3/3'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bell')).toHaveCount(1);
    },
    'god-pharaohs-gift-eternal': async (page) => {
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await attack(page, [['Scenario Colossus', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Colossus')).toHaveCount(1);
    },
    'jenson-carthalion-druid-exile-all-colors': async (page) => {
      await castOnly(page, 'Scenario Rainbow');
      const top = page.getByRole('button', { name: /on top/i }).first();
      await passStackUntil(page, top);
      await top.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Angel', '4/4'));
    },
    'general-marhault-elsdragon-double-block': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const split = page.getByRole('button', { name: /All 8 damage to Scenario Elf/ }).first();
      await passUntil(page, split);
      await split.click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Elf'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'ori-plate-stacker-stack-the-plates': async (page) => {
      await castOnly(page, 'Ori, Plate Stacker');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(permanent(page, 'P1', 'Scenario Relic')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Glass')).toHaveCount(1);
      await expect(inZone(page, 'P3', 'Graveyard', 'Scenario Relic')).toHaveCount(1);
    },
    'phytotitan-regrows': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Phytotitan']);
      await passUntil(page, gameOver(page));
      await expect(permanent(page, 'P1', 'Phytotitan')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Phytotitan')).toHaveCount(1);
    },
    'wurmcoil-engine-two-wurms': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Wurmcoil Engine']);
      await passStackUntil(page, permanent(page, 'P1', 'Phyrexian Wurm').first());
      expect(await copies(page, 'P1', 'Phyrexian Wurm')).toBe(2);
    },
    // BEGIN75
    'rashmi-eternities-crafter-lesser-value': async (page) => {
      await castOnly(page, 'Scenario Hulk');
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'powerbalance-same-value': async (page) => {
      const use = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passUntil(page, use);
      await use.click();
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'counterbalance-countered': async (page) => {
      const use = page.getByRole('button', { name: /^(Yes|Use)/ }).first();
      await passUntil(page, use);
      await use.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Salve'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'descendants-path-shared-type': async (page) => {
      const pick = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick);
      await pick.click();
      await expect.poll(() => copies(page, 'P1', 'Scenario Bear')).toBe(2);
    },
    'planetarium-of-wan-shi-tong-after-scry': async (page) => {
      await activateOnly(page, 'Planetarium of Wan Shi Tong');
      const salve = page.getByRole('button', { name: 'Keep Scenario Salve on top' }).first();
      await passUntil(page, salve);
      await salve.click();
      const swamp = page.getByRole('button', { name: 'Keep Swamp on top' }).first();
      await passUntil(page, swamp);
      await swamp.click();
      const keepOrder = page.getByRole('button', { name: 'Keep current order' }).first();
      await passUntil(page, keepOrder);
      await keepOrder.click();
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'breaching-dragonstorm-eight-or-less': async (page) => {
      await castOnly(page, 'Breaching Dragonstorm');
      const pick = panelPick(page, 'Scenario Colossus');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
      await expect(inZone(page, 'P1', 'Exile', 'Island')).toHaveCount(1);
    },
    'jodah-the-unifier-legendary-chain': async (page) => {
      await castOnly(page, 'Scenario Chief');
      const pick = panelPick(page, 'Scenario Hero');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Hero'));
    },
    'treasure-keeper-three-or-less': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Treasure Keeper']);
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'the-infamous-cruelclaw-discard-to-cast': async (page) => {
      await attack(page, [['The Infamous Cruelclaw', 'P2']]);
      const pick = panelPick(page, 'Scenario Colossus');
      await passUntil(page, pick);
      await pick.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Colossus'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(1);
    },
    'amped-raptor-pay-energy': async (page) => {
      await castOnly(page, 'Amped Raptor');
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'mnemonic-deluge-three-copies': async (page) => {
      await castAtGraveyard(page, 'Mnemonic Deluge', 'P2', 'Scenario Salve');
      const pick0 = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick0);
      await pick0.click();
      const pick1 = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick1);
      await pick1.click();
      const pick2 = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick2);
      await pick2.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '49' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'spelltwine-one-from-each': async (page) => {
      await startCast(page, 'Spelltwine');
      for (const [seat, card] of [
        ['P1', 'Scenario Salve'],
        ['P2', 'Scenario Study'],
      ] as const) {
        const target = inZone(page, seat, 'Graveyard', card).first();
        if (await visibleSoon(target)) await target.click();
      }
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'mizzixs-mastery-overloaded': async (page) => {
      const mastery = hand(page, "Mizzix's Mastery");
      await passUntil(page, mastery.and(actionable(page)));
      await mastery.click();
      await page
        .locator('.source-action-row button')
        .filter({ hasText: /overload/i })
        .click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      const next = panelPick(page, 'Scenario Study');
      await passStackUntil(page, next);
      await next.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'wondrous-crucible-random-copy': async (page) => {
      const pick = panelPick(page, 'Scenario Salve');
      await passUntil(page, pick);
      await pick.click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'wildfire-devils-random-player': async (page) => {
      await castOnly(page, 'Wildfire Devils');
      const pick = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'hurl-through-hell-cast-their-creature': async (page) => {
      await castTargeting(page, 'Hurl Through Hell', ['P2', 'Scenario Imp']);
      await castExiled(page, 'Scenario Imp');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Imp'));
    },
    'hostage-taker-cast-the-hostage': async (page) => {
      await castOnly(page, 'Hostage Taker');
      await castExiled(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'dire-fleet-daredevil-borrowed-spell': async (page) => {
      await castOnly(page, 'Dire Fleet Daredevil');
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'heartless-conscription-conscripts': async (page) => {
      await castOnly(page, 'Heartless Conscription');
      await castExiled(page, 'Scenario Bear');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Ogre')).toHaveCount(1);
    },
    'containment-construct-play-the-discard': async (page) => {
      await castOnly(page, 'Scenario Rummage');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'florian-voldaren-scion-after-combat': async (page) => {
      await attack(page, [['Florian, Voldaren Scion', 'P2']]);
      const salve = panelPick(page, 'Scenario Salve');
      await passUntil(page, salve);
      await salve.click();
      await castExiled(page, 'Scenario Salve');
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
    },
    'stolen-strategy-each-opponent': async (page) => {
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P3', 'Exile', 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P4', 'Exile', 'Forest')).toHaveCount(1);
    },
    'blightwing-bandit-on-their-turn': async (page) => {
      await castOnly(page, 'Scenario Study');
      await castExiled(page, 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
    },
    'outrageous-robbery-face-down': async (page) => {
      await startCast(page, 'Outrageous Robbery');
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await castExiled(page, 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
    },
    'haste-magic-until-next-end-step': async (page) => {
      await castTargeting(page, 'Haste Magic', ['P1', 'Scenario Bear']);
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '5/3')).toHaveCount(1);
    },
    'hugs-grisly-guardian-x-cards': async (page) => {
      await castWithX(page, 'Hugs, Grisly Guardian', 1);
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'sword-of-once-and-future-from-the-graveyard': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      for (const card of ['Island', 'Swamp']) {
        const keep = cardChoice(page, card, 'Keep on top');
        await passUntil(page, keep);
        await keep.click();
      }
      const keepOrder = page.getByRole('button', { name: 'Keep current order' }).first();
      await passUntil(page, keepOrder);
      await keepOrder.click();
      const salve = panelPick(page, 'Scenario Salve');
      await passUntil(page, salve);
      await salve.click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'diluvian-primordial-each-graveyard': async (page) => {
      await castOnly(page, 'Diluvian Primordial');
      await chooseUpTo(page, ['Scenario Salve', 'Scenario Study'], false);
      await pickEach(page, ['Scenario Salve', 'Scenario Study']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'mindleech-mass-from-their-hand': async (page) => {
      await attack(page, [['Mindleech Mass', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      const salve = panelPick(page, 'Scenario Salve');
      await passUntil(page, salve);
      await salve.click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2').filter({ hasText: '34' })).toHaveCount(1);
    },
    'in-search-of-greatness-one-greater': async (page) => {
      const hulk = panelPick(page, 'Scenario Hulk');
      await passUntil(page, hulk);
      await hulk.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Hulk'));
    },
    'mission-briefing-flashback-like': async (page) => {
      await castOnly(page, 'Mission Briefing');
      for (const card of ['Plains', 'Swamp']) {
        const keep = cardChoice(page, card, 'Keep on top');
        await passUntil(page, keep);
        await keep.click();
      }
      const keepOrder = page.getByRole('button', { name: 'Keep current order' }).first();
      await passUntil(page, keepOrder);
      await keepOrder.click();
      await castFromGraveyard(page, 'Scenario Mend');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Mend')).toHaveCount(1);
    },
    // END75
    'golden-guardian-becomes-a-land': async (page) => {
      await startActivation(page, 'Golden Guardian', /fights/);
      await permanent(page, 'P1', 'Scenario Titan').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Gold-Forge Garrison'));
      // Mana buttons cover this small tile, so the ability is picked from the list.
      const golem = page
        .locator('.playable-now')
        .getByRole('button', { name: /Golem|Gold-Forge/ })
        .first();
      await passUntil(page, golem);
      await golem.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Golem'));
      await expect(tapBadge(page, 'P1', 'Gold-Forge Garrison')).toHaveCount(1);
    },
    'tithing-blade-crafts-with-a-creature': async (page) => {
      await startActivation(page, 'Tithing Blade', /graveyard/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Consuming Sepulcher'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
    },
    'journey-to-eternity-both-return': async (page) => {
      await castTargeting(page, 'Scenario Ruin', ['P1', 'Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Atzal, Cave of Eternity'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(tapBadge(page, 'P1', 'Atzal, Cave of Eternity')).toHaveCount(0);
    },
    'zack-fair-hands-on-the-sword': async (page) => {
      await startActivation(page, 'Zack Fair', /indestructible/);
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
    },
    'gilraen-returns-it-later': async (page) => {
      await startActivation(page, 'Gilraen, Dúnedain Protector', /Exile/);
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /next end step/ }).first());
      await page
        .getByRole('button', { name: /next end step/ })
        .first()
        .click();
      await passUntil(page, keyword(page, 'P1', 'Scenario Bear', 'lifelink'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'vigilance')).toHaveCount(1);
    },
    'eladamri-reveals-from-hand': async (page) => {
      await startActivation(page, 'Eladamri, Korvecdal', /Reveal/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear')
          .and(page.locator('.actionable, .targetable'))
          .first(),
      );
      await chooseOnBoard(page, 'Scenario Bear');
      await passStackUntil(page, cardChoice(page, 'Scenario Titan', 'Reveal'));
      await cardChoice(page, 'Scenario Titan', 'Reveal').click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan'));
      await expect(tapBadge(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'conduit-of-worlds-one-spell': async (page) => {
      const source = permanent(page, 'P1', 'Conduit of Worlds').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Bear').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /^Cast$/ }).first());
      await page
        .getByRole('button', { name: /^Cast$/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(hand(page, 'Scenario Growth').and(actionable(page))).toHaveCount(0);
    },
    'gogo-mimics-twice': async (page) => {
      await activateOnly(page, 'Scenario Mender');
      await passUntil(page, page.locator('.stack li').filter({ hasText: /Scenario Mender/ }));
      const gogo = permanent(page, 'P1', 'Gogo, Master of Mimicry').first();
      await passUntil(page, gogo.and(actionable(page)));
      await gogo.click();
      const row = page.locator('.source-actions .x-group').first();
      await row.getByRole('spinbutton').fill('2');
      await row.getByRole('button').click();
      if (await visibleSoon(page.locator('.stack li.targetable, .stack li button').first()))
        await page.locator('.stack li.targetable, .stack li button').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '46' }));
    },
    'coin-of-mastery-counts-artifact-mana': async (page) => {
      await castOnly(page, 'Scenario Golem');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Golem', '6/6'));
    },
    'nexos-pays-for-x': async (page) => {
      await castWithX(page, 'Scenario Serpent', 2);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Serpent', '3/3'));
    },
    'axebane-ferox-evidence': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Axebane Ferox'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Titan')).toBeVisible();
    },
    'wishing-well-second-coin': async (page) => {
      await activateOnly(page, 'Wishing Well');
      await passStackUntil(page, page.getByRole('button', { name: /^Cast$/ }).first());
      await page
        .getByRole('button', { name: /^Cast$/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Current'));
    },
    'minas-morgul-makes-a-wraith': async (page) => {
      await startActivation(page, 'Minas Morgul, Dark Fortress', /shadow/);
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'shadow'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.counters').filter({ hasText: 'shadow' }),
      );
    },
    'tarmogoyf-nest-hatches': async (page) => {
      await startActivation(page, 'Mountain', /Tarmogoyf/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Tarmogoyf', '3/4'));
    },
    'scholar-of-new-horizons-catches-up': async (page) => {
      await startActivation(page, 'Scholar of New Horizons', /Search|Plains/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Plains', 'Put into your hand').first());
      await cardChoice(page, 'Plains', 'Put into your hand').first().click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /^Put onto battlefield/ }).first(),
      );
      await page
        .getByRole('button', { name: /^Put onto battlefield/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(tapBadge(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'hidetsugu-exiles-a-titan': async (page) => {
      await startActivation(page, 'Hidetsugu, Devouring Chaos', /Exile the top/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /Confirm|P2/ }).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Titan'));
    },
    'endless-whispers-changes-sides': async (page) => {
      await castTargeting(page, 'Scenario Ruin', ['P1', 'Scenario Bear']);
      await passStackUntil(
        page,
        page
          .locator(
            '.opponent[data-seat="P2"].targetable, .opponent[data-seat="P2"] .targetable, .opponent[data-seat="P2"] > header',
          )
          .first(),
      );
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear'));
    },
    // BEGIN76
    'darksteel-reactor-twentieth-counter': async (page) => {
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, page.getByText(/Game Over: Winner P1/));
    },
    'dark-depths-marit-lage': async (page) => {
      await activateOnly(page, 'Dark Depths');
      await passStackUntil(page, permanent(page, 'P1', 'Marit Lage'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Dark Depths')).toHaveCount(1);
    },
    'standstill-opponents-draw': async (page) => {
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Standstill')).toHaveCount(1);
    },
    'screaming-nemesis-no-life-gain': async (page) => {
      await castTargeting(page, 'Scenario Shock', ['P1', 'Screaming Nemesis']);
      await passStackUntil(page, page.getByText(/Targets for Screaming Nemesis/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await castAtSeat(page, 'Scenario Gift', 'P2');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Gift'));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'dash-hopes-pay-five-life': async (page) => {
      await startCast(page, 'Dash Hopes');
      const salve = page.locator('.stack li', { hasText: 'Scenario Salve' }).first();
      if (await visibleSoon(salve.and(page.locator('.targetable')))) await salve.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await decide(page, "Don't pay");
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Dash Hopes')).toHaveCount(1);
    },
    'vexing-devil-takes-the-damage': async (page) => {
      await castOnly(page, 'Vexing Devil');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Vexing Devil')).toHaveCount(1);
    },
    'vendilion-clique-bottom-then-draw': async (page) => {
      await castOnly(page, 'Vendilion Clique');
      await passStackUntil(page, page.getByText(/Targets for Vendilion Clique/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await pickEach(page, ['Scenario Salve']);
      await expect.poll(() => logLines(page, /Scenario Salve/).count()).toBeGreaterThan(0);
    },
    'deep-cavern-bat-exile-from-hand': async (page) => {
      await castOnly(page, 'Deep-Cavern Bat');
      await passStackUntil(page, page.getByText(/Targets for Deep-Cavern Bat/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await pickEach(page, ['Scenario Salve']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Salve'));
    },
    'mindclaw-shaman-cast-from-their-hand': async (page) => {
      await castOnly(page, 'Mindclaw Shaman');
      await passStackUntil(page, page.getByText(/Targets for Mindclaw Shaman/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await pickEach(page, ['Scenario Salve']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Salve')).toHaveCount(1);
    },
    'spectral-arcanist-any-graveyard': async (page) => {
      await castOnly(page, 'Spectral Arcanist');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await pickEach(page, ['Scenario Salve']);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'nettling-nuisance-goaded-pirate': async (page) => {
      await attack(page, [['Nettling Nuisance', 'P2']]);
      await passUntil(page, powerToughness(page, 'P2', 'Pirate', '4/2'));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
    },
    'chalice-of-the-void-counters-equal': async (page) => {
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Salve'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'dovescape-birds-instead': async (page) => {
      await castOnly(page, 'Scenario Big');
      await passStackUntil(page, stackedTokens(page, 'Bird', 3));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Big')).toHaveCount(1);
    },
    'reality-smasher-discard-or-counter': async (page) => {
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Shock'));
      await expect(permanent(page, 'P1', 'Reality Smasher')).toHaveCount(1);
    },
    'moonstone-harsh-mistress-play-the-discard': async (page) => {
      await castOnly(page, 'Scenario Rummage');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'raven-eagle-creature-card-clue': async (page) => {
      await castOnly(page, 'Raven Eagle');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Bear/ }).first(),
      );
      await chooseUpTo(page, ['Scenario Bear'], false);
      await passStackUntil(page, permanent(page, 'P1', 'Clue'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'deathgorge-scavenger-noncreature-card': async (page) => {
      await castOnly(page, 'Deathgorge Scavenger');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Deathgorge Scavenger', '4/3'));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Salve')).toHaveCount(1);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'curse-of-vitality-you-gain-life': async (page) => {
      await castAtSeat(page, 'Curse of Vitality', 'P2');
      await passStackUntil(
        page,
        page.locator('.human-zone').getByText('Curse of Vitality').first(),
      );
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'curse-of-the-pierced-heart-their-upkeep': async (page) => {
      await castAtSeat(page, 'Curse of the Pierced Heart', 'P2');
      await passUntil(page, life(page, 'P2').filter({ hasText: '39' }));
    },
    'lightmine-field-number-of-attackers': async (page) => {
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Hulk', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'olivia-mobilized-for-war-discard-to-grow': async (page) => {
      await castOnly(page, 'Scenario Bear');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
      await expect(keyword(page, 'P1', 'Scenario Bear', 'haste')).toHaveCount(1);
    },
    'eldrazi-mimic-same-size': async (page) => {
      await castOnly(page, 'Scenario Construct');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Eldrazi Mimic', '5/4'));
    },
    'herald-of-ilharg-big-creature-spell': async (page) => {
      await castOnly(page, 'Scenario Colossus');
      await passStackUntil(page, powerToughness(page, 'P1', 'Herald of Ilharg', '5/5'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await expect(life(page, 'P3').filter({ hasText: '38' })).toHaveCount(1);
      await expect(life(page, 'P4').filter({ hasText: '38' })).toHaveCount(1);
    },
    'wall-of-essence-gains-combat-damage': async (page) => {
      const block = page.getByRole('button', { name: /Declare blockers/ });
      await passUntil(page, block);
      await block.click();
      await permanent(page, 'P1', 'Wall of Essence').click();
      await permanent(page, 'P2', 'Scenario Bear').click();
      await page.getByRole('button', { name: /Confirm blocks/ }).click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'monkey-cage-mana-value-monkeys': async (page) => {
      await castOnly(page, 'Scenario Hulk');
      await passStackUntil(page, stackedTokens(page, 'Monkey', 3));
      await expect(inZone(page, 'P1', 'Graveyard', 'Monkey Cage')).toHaveCount(1);
    },
    'cradle-of-vitality-counters-for-life': async (page) => {
      await castOnly(page, 'Scenario Salve');
      const yes = page.getByRole('button', { name: /^(Yes|Use|Pay)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '5/5'));
    },
    'wasitora-nekoru-queen-cat-dragon': async (page) => {
      await attack(page, [['Wasitora, Nekoru Queen', 'P2']]);
      await passUntil(page, powerToughness(page, 'P1', 'Cat Dragon', '3/3'));
      await expect(life(page, 'P2').filter({ hasText: '35' })).toHaveCount(1);
    },
    'the-prydwen-steel-flagship-knights': async (page) => {
      await castOnly(page, 'Scenario Glass');
      await passStackUntil(page, powerToughness(page, 'P1', 'Human Knight', '4/4'));
    },
    'the-sentry-golden-guardian-the-void': async (page) => {
      await castOnly(page, 'The Sentry, Golden Guardian');
      await passStackUntil(page, page.getByText(/Targets for The Sentry/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P2', 'The Void', '5/5'));
    },
    'dragon-egg-firebreathing-token': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Dragon Egg']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Dragon', '2/2'));
      await activateOnly(page, 'Dragon');
      await passStackUntil(page, powerToughness(page, 'P1', 'Dragon', '3/2'));
    },
    'pink-horror-two-blue-horrors': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Pink Horror']);
      await passStackUntil(page, page.getByText(/Targets for Pink Horror/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passStackUntil(page, stackedTokens(page, 'Blue Horror', 2));
    },
    'elvish-guidance-green-for-each-elf': async (page) => {
      await castOnly(page, 'Scenario Big');
      await passStackUntil(page, hand(page, 'Plains'));
    },
    'vernal-bloom-an-extra-green': async (page) => {
      await castOnly(page, 'Scenario Hulk');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Hulk'));
    },
    'dragonlord-atarka-divided-damage': async (page) => {
      await castOnly(page, 'Dragonlord Atarka');
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Bear/ }).first(),
      );
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Elf'], false);
      await decide(page, '4');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Elf')).toHaveCount(1);
    },
    'red-hulk-counter-then-damage': async (page) => {
      await castTargeting(page, 'Scenario Shock', ['P1', 'Red Hulk']);
      await passStackUntil(page, page.getByText(/Targets for Red Hulk/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await expect(powerToughness(page, 'P1', 'Red Hulk', '7/8')).toHaveCount(1);
    },
    'horrid-shadowspinner-draw-then-discard': async (page) => {
      await attack(page, [['Horrid Shadowspinner', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Use|Copy)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      const swamp = cardChoice(page, 'Swamp', 'Discard');
      await passUntil(page, swamp);
      await swamp.click();
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Plains'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Swamp')).toHaveCount(1);
    },
    // END76
    // BEGIN77
    'mass-polymorph-one-for-each': async (page) => {
      await castOnly(page, 'Mass Polymorph');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mass Polymorph'));
      await expect.poll(() => copies(page, 'P1', 'Scenario Ogre')).toBe(2);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear').first()).toBeAttached();
    },
    'lay-down-arms-plains-limit': async (page) => {
      await castTargeting(page, 'Lay Down Arms', ['P2', 'Scenario Bear']);
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(1);
    },
    'rushed-rebirth-lesser-creature': async (page) => {
      await castTargeting(page, 'Rushed Rebirth', ['P1', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Rushed Rebirth'));
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Ogre']);
      await pickEach(page, ['Scenario Bear']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'desperate-measures-dies-draw-two': async (page) => {
      await castTargeting(page, 'Desperate Measures', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Desperate Measures'));
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await passStackUntil(page, hand(page, 'Island'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'vengeful-regrowth-plant-for-each': async (page) => {
      await castOnly(page, 'Vengeful Regrowth');
      await passStackUntil(page, page.getByRole('button', { name: /Target Plains/ }).first());
      await chooseUpTo(page, ['Plains', 'Island'], false);
      await passStackUntil(page, stackedTokens(page, 'Plant Warrior', 2));
    },
    'rally-the-ancestors-cheap-ones-back': async (page) => {
      await castWithX(page, 'Rally the Ancestors', 1);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'seasons-past-different-mana-values': async (page) => {
      await castOnly(page, 'Seasons Past');
      await pickEach(page, ['Scenario Bear', 'Scenario Ogre', 'Plains']);
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Salve')).toHaveCount(1);
    },
    'psychic-spiral-mills-that-many': async (page) => {
      await castAtSeat(page, 'Psychic Spiral', 'P2');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Island'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Swamp')).toHaveCount(0);
    },
    'shallow-grave-top-creature': async (page) => {
      await castOnly(page, 'Shallow Grave');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'mind-grind-until-x-lands': async (page) => {
      await castOnly(page, 'Mind Grind');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Plains'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(0);
    },
    'teachings-of-the-archaics-four-more-cards': async (page) => {
      await castOnly(page, 'Teachings of the Archaics');
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
      await expect(hand(page, 'Forest')).toHaveCount(1);
    },
    'secret-salvage-same-name-cards': async (page) => {
      await castAtGraveyard(page, 'Secret Salvage', 'P1', 'Scenario Salve');
      await pickEach(page, ['Scenario Salve', 'Scenario Salve']);
      await passStackUntil(page, hand(page, 'Scenario Salve').first());
      await expect(hand(page, 'Scenario Salve')).toHaveCount(2);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'from-father-to-son-flashback-battlefield': async (page) => {
      await castFromGraveyard(page, 'From Father to Son');
      await pickEach(page, ['Scenario Van']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Van'));
      await expect(inZone(page, 'P1', 'Exile', 'From Father to Son')).toHaveCount(1);
    },
    'too-greedily-too-deep-damages-the-others': async (page) => {
      await castAtGraveyard(page, 'Too Greedily, Too Deep', 'P2', 'Scenario Ogre');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'invoke-justice-distribute-four': async (page) => {
      await startCast(page, 'Invoke Justice');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Ogre').first().click();
      await page.locator('.human-zone > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, page.getByText('(4 left)').first());
      await panelPick(page, 'Scenario Bear').click();
      await passStackUntil(page, page.getByText('(3 left)').first());
      await panelPick(page, 'Scenario Ogre').click();
      await passStackUntil(page, page.getByText('(2 left)').first());
      await panelPick(page, 'Scenario Ogre').click();
      await passStackUntil(page, page.getByText('(1 left)').first());
      await panelPick(page, 'Scenario Ogre').click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '7/7'));
      await expect(powerToughness(page, 'P1', 'Scenario Bear', '3/3')).toHaveCount(1);
    },
    'biogenic-upgrade-double-the-counters': async (page) => {
      await castOnly(page, 'Biogenic Upgrade');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '8/8'));
    },
    'worldfire-one-life-left': async (page) => {
      await castOnly(page, 'Worldfire');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '1' }));
      await expect(life(page, 'P2').filter({ hasText: '1' })).toHaveCount(1);
      await expect(life(page, 'P3').filter({ hasText: '1' })).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Exile', 'Island')).toHaveCount(1);
    },
    'summary-dismissal-exiles-the-spell': async (page) => {
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Salve' }).first());
      await castOnly(page, 'Summary Dismissal');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Salve'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'glen-elendras-answer-faerie-for-each': async (page) => {
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Salve' }).first());
      await castOnly(page, "Glen Elendra's Answer");
      await passStackUntil(page, permanent(page, 'P1', 'Faerie'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Salve')).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'whirlwind-denial-pay-four': async (page) => {
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Salve' }).first());
      await castOnly(page, 'Whirlwind Denial');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Salve'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'cosmic-rebirth-onto-the-battlefield': async (page) => {
      await castAtGraveyard(page, 'Cosmic Rebirth', 'P1', 'Scenario Bear');
      const pick = page.getByRole('button', { name: /onto the battlefield/i }).first();
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'smite-the-deathless-loses-indestructible': async (page) => {
      await castTargeting(page, 'Smite the Deathless', ['P2', 'Scenario Idol']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Idol'));
    },
    'see-the-truth-one-of-three': async (page) => {
      await castOnly(page, 'See the Truth');
      await pickEach(page, ['Forest']);
      const pick = page.getByRole('button', { name: /current (bottom )?order/ }).first();
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'lidless-gaze-play-their-cards': async (page) => {
      await castOnly(page, 'Lidless Gaze');
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Salve')).toHaveCount(1);
    },
    'reinterpret-free-spell': async (page) => {
      await passUntil(page, page.locator('.stack li', { hasText: 'Scenario Salve' }).first());
      await startCast(page, 'Reinterpret');
      await page.locator('.stack li', { hasText: 'Scenario Salve' }).first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const pick = panelPick(page, 'Scenario Mend');
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Salve')).toHaveCount(1);
    },
    'mogg-infestation-two-goblins-each': async (page) => {
      await castAtSeat(page, 'Mogg Infestation', 'P2');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Mogg Infestation'));
      await expect.poll(() => copies(page, 'P2', 'Goblin')).toBe(4);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear').first()).toBeAttached();
    },
    'coalition-victory-wins': async (page) => {
      await castOnly(page, 'Coalition Victory');
      await passStackUntil(page, page.getByText(/Game Over: Winner P1/).first());
    },
    'valiant-endeavor-one-result-each': async (page) => {
      await castOnly(page, 'Valiant Endeavor');
      const result = page.getByRole('button', { name: /^Choose 3 / }).first();
      await passStackUntil(page, result);
      await result.click();
      await passStackUntil(page, stackedTokens(page, 'Knight', 6));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'grave-endeavor-counters-and-drain': async (page) => {
      await castOnly(page, 'Grave Endeavor');
      const result = page.getByRole('button', { name: /^Choose 2 / }).first();
      await passStackUntil(page, result);
      await result.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
    },
    'finale-of-revelation-draw-x': async (page) => {
      await castWithX(page, 'Finale of Revelation', 2);
      await passStackUntil(page, hand(page, 'Swamp'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Finale of Revelation')).toHaveCount(1);
    },
    'dream-cache-both-on-the-bottom': async (page) => {
      await castOnly(page, 'Dream Cache');
      await decide(page, 'Put them on the bottom');
      await pickEach(page, ['Plains', 'Swamp']);
      await passStackUntil(page, hand(page, 'Forest'));
      await expect(hand(page, 'Plains')).toHaveCount(0);
    },
    'here-comes-a-new-hero-copy-up-to-x': async (page) => {
      await startCast(page, 'Here Comes a New Hero!');
      const row = page.locator('.source-actions .x-group');
      await row.getByRole('spinbutton').fill('1');
      await row.getByRole('button').click();
      await page.locator('.human-zone > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const pick = page.getByRole('button', { name: /Scenario Bear/ }).first();
      await passStackUntil(page, pick);
      await pick.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    // END77
    'jinnie-fay-dogs-instead': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, page.getByRole('button', { name: /Dog/ }).first());
      await page.getByRole('button', { name: /Dog/ }).first().click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Dog').locator('.stack-count-badge').filter({ hasText: '2' }),
      );
      await expect(permanent(page, 'P1', 'Soldier')).toHaveCount(0);
    },
    'esix-copies-a-titan': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, page.getByRole('button', { name: /Scenario Titan/ }).first());
      await page
        .getByRole('button', { name: /Scenario Titan/ })
        .first()
        .click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Titan')
          .locator('.stack-count-badge')
          .filter({ hasText: '2' }),
      );
      await expect(permanent(page, 'P1', 'Soldier')).toHaveCount(0);
    },
    'mirrormind-crown-copies-the-wearer': async (page) => {
      await castOnly(page, 'Scenario Rally');
      await passStackUntil(page, page.getByRole('button', { name: /Scenario Titan/ }).first());
      await page
        .getByRole('button', { name: /Scenario Titan/ })
        .first()
        .click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Titan').nth(1));
      await expect(permanent(page, 'P1', 'Soldier')).toHaveCount(0);
    },
    'conspiracy-makes-elves': async (page) => {
      await castOnly(page, 'Conspiracy');
      await passStackUntil(page, page.getByRole('button', { name: /^Elf$|Choose Elf/ }).first());
      await page
        .getByRole('button', { name: /^Elf$|Choose Elf/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'rootpath-purifier-finds-a-nonbasic': async (page) => {
      await castOnly(page, 'Scenario Survey');
      await passStackUntil(page, cardChoice(page, 'Scenario Depths', 'Put into your hand').first());
      await cardChoice(page, 'Scenario Depths', 'Put into your hand').first().click();
      await passStackUntil(page, hand(page, 'Scenario Depths'));
    },
    'bello-wakes-an-engine': async (page) => {
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Engine', '4/4'));
      await attack(page, [['Scenario Engine', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'inspirit-charges-a-relic': async (page) => {
      await passUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Relic|^Target$/ }).first(),
      );
      await page
        .getByRole('button', { name: /Target Scenario Relic|^Target$/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /charge/ }).first());
      await page
        .getByRole('button', { name: /charge/ })
        .first()
        .click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Relic').locator('.counters').filter({ hasText: 'charge' }),
      );
    },
    'synthesizer-labship-launches-an-engine': async (page) => {
      await passUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Engine|^Target$/ }).first(),
      );
      await page
        .getByRole('button', { name: /Target Scenario Engine|^Target$/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Engine', '2/2'));
      await attack(page, [['Scenario Engine', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'adagia-copies-a-relic': async (page) => {
      await passUntil(
        page,
        permanent(page, 'P1', 'Adagia, Windswept Bastion').and(actionable(page)),
      );
      await permanent(page, 'P1', 'Adagia, Windswept Bastion').click({ position: { x: 12, y: 6 } });
      await permanent(page, 'P1', 'Scenario Relic').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Relic')
          .locator('.stack-count-badge')
          .filter({ hasText: '2' }),
      );
    },
    'cursecloth-embalms-an-ogre': async (page) => {
      const source = permanent(page, 'P1', 'Cursecloth Wrappings').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click();
      if (!(await visibleSoon(confirmButton(page))))
        await page.locator('.source-actions .source-action-row button').first().click();
      await inZone(page, 'P1', 'Graveyard', 'Scenario Brute').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, graveyardThumb(page, 'Scenario Brute').and(actionable(page)));
      await graveyardThumb(page, 'Scenario Brute').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Brute', '5/5'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Brute'));
    },
    'grim-captains-locker-lets-one-escape': async (page) => {
      await startActivation(page, "The Grim Captain's Locker", /Escape/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await castFromGraveyard(page, 'Scenario Brute');
      await passStackUntil(page, cardChoice(page, 'Scenario Relic', 'Exile').first());
      await cardChoice(page, 'Scenario Relic', 'Exile').first().click();
      await passStackUntil(page, cardChoice(page, 'Scenario Relic', 'Exile').first());
      await cardChoice(page, 'Scenario Relic', 'Exile').first().click();
      await passStackUntil(page, cardChoice(page, 'Scenario Relic', 'Exile').first());
      await cardChoice(page, 'Scenario Relic', 'Exile').first().click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brute'));
    },
    'osteomancer-adept-feeds-a-brute': async (page) => {
      await startActivation(page, 'Osteomancer Adept', /forag/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await castFromGraveyard(page, 'Scenario Brute');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brute'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Brute')
          .locator('.counters')
          .filter({ hasText: 'finality' }),
      );
    },
    'intrepid-paleontologist-digs-up-a-raptor': async (page) => {
      const source = permanent(page, 'P1', 'Intrepid Paleontologist').first();
      await passUntil(page, source.and(actionable(page)));
      await source.click({ position: { x: 12, y: 6 } });
      const row = page.locator('.source-actions .x-group').first();
      // With one legal X there is no field to fill in.
      if (await visibleSoon(row)) {
        await row.getByRole('spinbutton').fill('1');
        await row.getByRole('button').click();
      }
      const card = inZone(page, 'P1', 'Graveyard', 'Scenario Raptor');
      if (await visibleSoon(card)) await card.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Raptor'));
      await inZone(page, 'P1', 'Exile', 'Scenario Raptor').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Raptor'));
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Raptor')
          .locator('.counters')
          .filter({ hasText: 'finality' }),
      );
    },
    'wrens-run-packmaster-champions-an-elf': async (page) => {
      await castOnly(page, "Wren's Run Packmaster");
      await passStackUntil(
        page,
        permanent(page, 'P1', 'Scenario Elf').and(page.locator('.targetable, .actionable')),
      );
      await permanent(page, 'P1', 'Scenario Elf').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Elf'));
      await passStackUntil(page, permanent(page, 'P1', "Wren's Run Packmaster"));
    },
    'inferno-reaches-twenty-power': async (page) => {
      await activateOnly(page, 'Inferno of the Star Mounts');
      await passStackUntil(
        page,
        page
          .locator('.opponent[data-seat="P2"].targetable, .opponent[data-seat="P2"] .targetable')
          .first(),
      );
      await page.locator('.opponent[data-seat="P2"] > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '20' }));
      await passStackUntil(page, powerToughness(page, 'P1', 'Inferno of the Star Mounts', '20/19'));
    },
    'helm-of-kaldra-calls-the-avatar': async (page) => {
      await startActivation(page, 'Helm of Kaldra', /Kaldra/);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Kaldra', '9/9'));
      await expect(keyword(page, 'P1', 'Kaldra', 'indestructible')).toHaveCount(1);
    },
    'bloatfly-swarm-spreads-radiation': async (page) => {
      await castTargeting(page, 'Scenario Scorch', ['P1', 'Bloatfly Swarm']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Bloatfly Swarm', '2/2'));
      await expect(
        page
          .locator('.opponent[data-seat="P2"]')
          .getByText(/rad\s*3/i)
          .first(),
      ).toBeVisible();
    },
    // BEGIN78
    'admiral-brass-unsinkable-pirate-returns': async (page) => {
      const yes = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await attack(page, [['Scenario Pirate', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(powerToughness(page, 'P1', 'Scenario Pirate', '4/4')).toHaveCount(1);
    },
    'atraxa-grand-unifier-one-of-each-type': async (page) => {
      await castOnly(page, 'Atraxa, Grand Unifier');
      await pickEach(page, [
        'Scenario Relic',
        'Scenario Ogre',
        'Scenario Mend',
        'Plains',
        'Scenario Salve',
      ]);
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Scenario Relic')).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
      await expect(hand(page, 'Scenario Mend')).toHaveCount(1);
      await expect(hand(page, 'Scenario Salve')).toHaveCount(1);
    },
    'basalt-ravager-most-in-common': async (page) => {
      await castOnly(page, 'Basalt Ravager');
      await passStackUntil(page, page.getByText(/Targets for Basalt Ravager/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'chaos-defiler-one-at-random': async (page) => {
      await castOnly(page, 'Chaos Defiler');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Bear'));
      await expect(permanent(page, 'P2', 'Island')).toHaveCount(1);
    },
    'combustion-man-takes-the-damage': async (page) => {
      await attack(page, [['Combustion Man', 'P2']]);
      await passUntil(page, page.getByText(/Targets for Combustion Man/i).first());
      await permanent(page, 'P2', 'Scenario Bear').first().click();
      await confirmButton(page).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(1);
    },
    'conjurers-mantle-shares-a-type': async (page) => {
      await equipTo(page, "Conjurer's Mantle", 'Scenario Zombie');
      await attack(page, [['Scenario Zombie', 'P2']]);
      const zombie = panelPick(page, 'Scenario Zombie');
      await passUntil(page, zombie);
      await zombie.click();
      await passUntil(page, hand(page, 'Scenario Zombie'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'crystalline-giant-random-counter': async (page) => {
      await attack(page, []);
      await expect(keyword(page, 'P1', 'Crystalline Giant', 'hexproof')).toBeAttached();
    },
    'dragonlord-kolaghan-same-name-in-graveyard': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '30' }));
      await passUntil(page, permanent(page, 'P2', 'Scenario Bear'));
    },
    'drana-the-last-bloodchief-defender-chooses': async (page) => {
      await attack(page, [['Drana, the Last Bloodchief', 'P2']]);
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'geometers-arthropod-look-at-x': async (page) => {
      await castWithX(page, 'Scenario Surge', 2);
      await pickEach(page, ['Island']);
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
    },
    'goblin-kaboomist-land-mine': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Land Mine'));
    },
    'golbez-crystal-collector-eight-artifacts': async (page) => {
      await attack(page, []);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
      await expect(life(page, 'P4').filter({ hasText: '36' })).toHaveCount(1);
    },
    'grand-warlord-radha-mana-for-attackers': async (page) => {
      await attack(page, [
        ['Grand Warlord Radha', 'P2'],
        ['Scenario Bear', 'P2'],
      ]);
      const mana = page.getByRole('button', { name: /^Distribute 2 mana/ }).first();
      await passUntil(page, mana);
      await mana.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'haze-frog-prevents-the-others': async (page) => {
      await castOnly(page, 'Haze Frog');
      await passStackUntil(page, permanent(page, 'P1', 'Haze Frog'));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'iron-man-titan-of-innovation-one-more-mana-value': async (page) => {
      await attack(page, [['Iron Man, Titan of Innovation', 'P2']]);
      const trinket = cardChoice(page, 'Scenario Trinket', 'Sacrifice');
      await passUntil(page, trinket);
      await trinket.click();
      const glass = panelPick(page, 'Scenario Glass');
      await passUntil(page, glass);
      await glass.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Glass'));
      await passStackUntil(page, permanent(page, 'P1', 'Treasure'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'kethek-crucible-goliath-lesser-mana-value': async (page) => {
      await attack(page, []);
      const ogre = cardChoice(page, 'Scenario Ogre', 'Sacrifice');
      await passUntil(page, ogre);
      await ogre.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'lattice-library-fractals': async (page) => {
      await castWithX(page, 'Scenario Surge', 1);
      await passStackUntil(page, powerToughness(page, 'P1', 'Fractal', '2/2'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
    },
    'lily-bowen-raging-grandma-doubles': async (page) => {
      await passUntil(page, powerToughness(page, 'P1', 'Lily Bowen, Raging Grandma', '4/4'));
    },
    'loamcrafter-faun-lands-for-permanents': async (page) => {
      await castOnly(page, 'Loamcrafter Faun');
      const plains = cardChoice(page, 'Plains', 'Discard');
      await passStackUntil(page, plains);
      await plains.click();
      const island = cardChoice(page, 'Island', 'Discard');
      await passStackUntil(page, island);
      await island.click();
      await chooseUpTo(page, ['Scenario Bear', 'Scenario Ogre'], false);
      await passStackUntil(page, hand(page, 'Scenario Ogre'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Plains')).toHaveCount(1);
    },
    'lobelia-sackville-baggins-treasures-for-power': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Ogre']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await castOnly(page, 'Lobelia Sackville-Baggins');
      await passStackUntil(page, stackedTokens(page, 'Treasure', 4));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Ogre')).toHaveCount(1);
    },
    'moonshadow-loses-a-counter': async (page) => {
      await castOnly(page, 'Scenario Rummage');
      await passStackUntil(page, powerToughness(page, 'P1', 'Moonshadow', '2/2'));
    },
    'mutalith-vortex-beast-a-flip-for-each': async (page) => {
      await castOnly(page, 'Mutalith Vortex Beast');
      await passStackUntil(page, permanent(page, 'P1', 'Mutalith Vortex Beast'));
      await settled(page);
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(hand(page, 'Swamp')).toHaveCount(1);
      await expect(life(page, 'P3').filter({ hasText: '37' })).toHaveCount(1);
    },
    'norin-the-wary-runs-away': async (page) => {
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passUntil(page, permanent(page, 'P1', 'Norin the Wary'));
    },
    'oathkeeper-takenos-daisho-samurai-returns': async (page) => {
      await equipTo(page, "Oathkeeper, Takeno's Daisho", 'Scenario Samurai');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Samurai', '5/3'));
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Samurai']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Samurai', '2/2'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Doom')).toHaveCount(1);
    },
    'obzedat-ghost-council-away-until-upkeep': async (page) => {
      await attack(page, []);
      const yes = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Obzedat, Ghost Council'));
    },
    'olivia-crimson-bride-attacks-with-her': async (page) => {
      await attack(page, [['Olivia, Crimson Bride', 'P2']]);
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await castTargeting(page, 'Scenario Doom', ['P1', 'Olivia, Crimson Bride']);
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Olivia, Crimson Bride')).toHaveCount(1);
    },
    'owlin-spiralmancer-copies-the-first': async (page) => {
      await castWithX(page, 'Scenario Surge', 2);
      const yes = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, yes);
      await yes.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
    },
    'pias-revolution-returned-to-hand': async (page) => {
      await castTargeting(page, 'Scenario Shatter', ['P1', 'Scenario Trinket']);
      await passStackUntil(page, page.getByText(/Targets for Pia's Revolution/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      await passStackUntil(page, hand(page, 'Scenario Trinket'));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'reservoir-kraken-taps-for-a-fish': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Fish'));
      await expect(tapBadge(page, 'P1', 'Reservoir Kraken')).toBeAttached();
      await expect(tapBadge(page, 'P2', 'Scenario Bear')).toBeAttached();
    },
    'roar-of-resistance-attacking-opponents': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const yes = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'sin-prodder-damage-or-a-card': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'smoldering-egg-hatches': async (page) => {
      await castOnly(page, 'Scenario Epic');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await castOnly(page, 'Scenario Feast');
      await passStackUntil(page, permanent(page, 'P1', 'Ashmouth Dragon'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '47' }));
    },
    'strength-testing-hammer-rolls-for-power': async (page) => {
      await equipTo(page, 'Strength-Testing Hammer', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, hand(page, 'Plains'));
    },
    'talions-messenger-loot-and-counter': async (page) => {
      await attack(page, [["Talion's Messenger", 'P2']]);
      const island = cardChoice(page, 'Island', 'Discard');
      await passUntil(page, island);
      await island.click();
      await passUntil(page, powerToughness(page, 'P1', "Talion's Messenger", '2/4'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'tiana-ships-caretaker-equipment-returns': async (page) => {
      await castTargeting(page, 'Scenario Shatter', ['P1', 'Scenario Blade']);
      await attack(page, []);
      const yes = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passUntil(page, yes);
      await yes.click();
      await passUntil(page, hand(page, 'Scenario Blade'));
    },
    'trepanation-blade-power-for-each-card': async (page) => {
      await equipTo(page, 'Trepanation Blade', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'wedding-announcement-draws-after-two-attack': async (page) => {
      await attackWithEach(page, 'Scenario Bear', 2);
      await passUntil(page, hand(page, 'Plains'));
      await expect(life(page, 'P2').filter({ hasText: '36' })).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Wedding Announcement')).toHaveCount(1);
    },
    // END78
    'deprive-returns-a-land': async (page) => {
      await castOnly(page, 'Scenario Study Hall');
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Deprive');
      await page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first().click();
      await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Island', 'Return to hand').first());
      await cardChoice(page, 'Island', 'Return to hand').first().click();
      await passStackUntil(page, hand(page, 'Island'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'forbid-comes-back': async (page) => {
      await castOnly(page, 'Scenario Study Hall');
      await startCastMode(page, 'Forbid', /buyback/i);
      const onStack = page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first();
      if (await visibleSoon(onStack.and(page.locator('.targetable')))) await onStack.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Discard').first());
      await cardChoice(page, 'Scenario Bear', 'Discard').first().click();
      await passStackUntil(page, hand(page, 'Forbid'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'feed-the-cycle-eats-a-snack': async (page) => {
      await startCastMode(page, 'Feed the Cycle', /sacrifice a Food/);
      await permanent(page, 'P2', 'Scenario Colossus').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Snack'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Colossus'));
    },
    'wild-unraveling-blights-a-brute': async (page) => {
      await castOnly(page, 'Scenario Study Hall');
      await startCastMode(page, 'Wild Unraveling', /blight 2/);
      const onStack = page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first();
      if (await visibleSoon(onStack.and(page.locator('.targetable')))) await onStack.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Brute', '2/2'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'ertais-scorn-costs-less': async (page) => {
      await passUntil(page, hand(page, "Ertai's Scorn").and(actionable(page)).first());
      await counterOnStack(page, "Ertai's Scorn", 'Scenario Study Hall');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '43' }));
    },
    'high-tide-doubles-an-island': async (page) => {
      await castOnly(page, 'High Tide');
      await castOnly(page, 'Scenario Brute');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brute'));
    },
    'veil-of-summer-stops-a-denial': async (page) => {
      await castOnly(page, 'Scenario Study Hall');
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Denial' }).first(),
      );
      await castOnly(page, 'Veil of Summer');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'autumns-veil-stops-a-denial': async (page) => {
      await castOnly(page, 'Scenario Study Hall');
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Denial' }).first(),
      );
      await castOnly(page, "Autumn's Veil");
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'flare-of-fortitude-holds-still': async (page) => {
      await castOnly(page, 'Flare of Fortitude');
      await passStackUntil(page, keyword(page, 'P1', 'Scenario Bear', 'indestructible'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
      await castOnly(page, 'Scenario Study Hall');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'counterflux-counters-everything': async (page) => {
      await passUntil(page, hand(page, 'Counterflux').and(actionable(page)).first());
      await startCastMode(page, 'Counterflux', /overload/i);
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'banes-contingency-saves-a-commander': async (page) => {
      await castTargeting(page, 'Scenario Ruin', ['P1', 'Scenario Chief']);
      await passUntil(page, page.locator('.stack li').filter({ hasText: 'Scenario Ruin' }).first());
      await startCast(page, "Bane's Contingency");
      await page.locator('.stack li').filter({ hasText: 'Scenario Ruin' }).first().click();
      await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /on top$/ }).first());
      await page
        .getByRole('button', { name: /on top$/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /on top$/ }).first());
      await page
        .getByRole('button', { name: /on top$/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /Keep (the )?current/ }).first());
      await page
        .getByRole('button', { name: /Keep (the )?current/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Ruin'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Chief'));
    },
    'bring-the-ending-to-the-poisoned': async (page) => {
      await castOnly(page, 'Scenario Venom');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Venom'));
      await castOnly(page, 'Scenario Study Hall');
      await counterOnStack(page, 'Bring the Ending', 'Scenario Study Hall');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'power-sink-taps-the-lands': async (page) => {
      await castOnly(page, 'Scenario Study Hall');
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Power Sink');
      const row = page.locator('.source-actions .x-group');
      if (await visibleSoon(row)) {
        await row.getByRole('spinbutton').fill('1');
        await row.getByRole('button').click();
      }
      await page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        page
          .getByRole('button', { name: /Let Scenario Study Hall be countered|countered/ })
          .first(),
      );
      await page
        .getByRole('button', { name: /Let Scenario Study Hall be countered|countered/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Study Hall'));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(1);
      await expect(tapBadge(page, 'P1', 'Mountain')).toHaveCount(1);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'dinas-guidance-buries-a-colossus': async (page) => {
      await castOnly(page, "Dina's Guidance");
      await passStackUntil(page, panelPick(page, 'Scenario Colossus'));
      await panelPick(page, 'Scenario Colossus').click();
      await passStackUntil(page, page.getByRole('button', { name: /into your graveyard/ }).first());
      await page
        .getByRole('button', { name: /into your graveyard/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Colossus'));
    },
    'turn-the-earth-empties-a-graveyard': async (page) => {
      await castOnly(page, 'Turn the Earth');
      await passStackUntil(page, page.getByRole('button', { name: /Scenario Brute/ }).first());
      await page
        .getByRole('button', { name: /Scenario Brute/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /Scenario Toy/ }).first());
      await page
        .getByRole('button', { name: /Scenario Toy/ })
        .first()
        .click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '42' }));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Brute')).toHaveCount(0);
    },
    'needle-drop-follows-a-zap': async (page) => {
      await castAtSeat(page, 'Scenario Zap', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '39' }));
      await castAtSeat(page, 'Needle Drop', 'P2');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'terrifying-presence-spares-one': async (page) => {
      await castTargeting(page, 'Terrifying Presence', ['P1', 'Scenario Brute']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Terrifying Presence'));
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Brute', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'baleful-mastery-on-the-cheap': async (page) => {
      await castTargeting(page, 'Baleful Mastery', ['P2', 'Scenario Colossus']);
      await passStackUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Colossus'));
    },
    'return-to-dust-takes-two': async (page) => {
      await castTargeting(page, 'Return to Dust', ['P2', 'Scenario Toy']);
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Flag/ }).first(),
      );
      await page
        .getByRole('button', { name: /Target Scenario Flag/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Toy'));
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Flag'));
    },
    'whirlpool-whelm-wins-the-clash': async (page) => {
      await castTargeting(page, 'Whirlpool Whelm', ['P2', 'Scenario Brute']);
      await passStackUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passStackUntil(page, page.getByRole('button', { name: /Keep/ }).first());
      await page.getByRole('button', { name: /Keep/ }).first().click();
      await passStackUntil(page, page.getByRole('button', { name: /library/ }).first());
      await page
        .getByRole('button', { name: /library/ })
        .first()
        .click();
      await expect(permanent(page, 'P2', 'Scenario Brute')).toHaveCount(0);
    },
    // BEGIN79
    'abigale-eloquent-first-year-loses-and-gains': async (page) => {
      await castOnly(page, 'Abigale, Eloquent First-Year');
      const target = page.getByRole('button', { name: /Target Scenario Sprite/ }).first();
      await passStackUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await settled(page);
      await expect(keyword(page, 'P1', 'Scenario Sprite', 'lifelink')).toBeAttached();
    },
    'ancient-brass-dragon-reanimates-for-the-roll': async (page) => {
      await attack(page, [['Ancient Brass Dragon', 'P2']]);
      const target = page.getByRole('button', { name: /Target Scenario Bear/ }).first();
      await passUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(life(page, 'P2').filter({ hasText: '33' })).toHaveCount(1);
    },
    'anduril-flame-of-the-west-legendary-carrier': async (page) => {
      await equipTo(page, 'Andúril, Flame of the West', 'Scenario Chief');
      await attack(page, [['Scenario Chief', 'P2']]);
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await expect(permanent(page, 'P1', 'Spirit').first()).toBeVisible();
    },
    'brudiclad-telchor-engineer-tokens-become-copies': async (page) => {
      await castOnly(page, 'Scenario Hoard');
      const myr = panelPick(page, 'Phyrexian Myr');
      await passUntil(page, myr);
      await myr.click();
      await passUntil(page, stackedTokens(page, 'Phyrexian Myr', 3));
      await expect(permanent(page, 'P1', 'Treasure')).toHaveCount(0);
    },
    'cartographers-hawk-back-with-a-plains': async (page) => {
      await attack(page, [["Cartographer's Hawk", 'P2']]);
      const search = page.getByRole('button', { name: /^Search/ }).first();
      await passUntil(page, search);
      await search.click();
      const plains = panelPick(page, 'Plains');
      await passUntil(page, plains);
      await plains.click();
      await passUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(hand(page, "Cartographer's Hawk")).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'confounding-conundrum-second-land': async (page) => {
      await passUntil(page, permanent(page, 'P2', 'Plains'));
      await expect(permanent(page, 'P2', 'Forest')).toHaveCount(1);
      await expect(permanent(page, 'P2', 'Island')).toHaveCount(0);
    },
    'coveted-jewel-changes-hands': async (page) => {
      await passUntil(page, life(page, 'P1').filter({ hasText: '38' }));
      await passUntil(page, permanent(page, 'P2', 'Coveted Jewel'));
      await expect(permanent(page, 'P1', 'Coveted Jewel')).toHaveCount(0);
    },
    'doomsday-excruciator-six-cards-left': async (page) => {
      await castOnly(page, 'Doomsday Excruciator');
      await passStackUntil(page, permanent(page, 'P1', 'Doomsday Excruciator'));
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Face-down card').first());
      await expect(inZone(page, 'P2', 'Exile', 'Face-down card').first()).toBeAttached();
    },
    'enigma-sphinx-third-from-the-top': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Enigma Sphinx']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Doom'));
      await settled(page);
      await expect(permanent(page, 'P1', 'Enigma Sphinx')).toHaveCount(0);
      await expect(inZone(page, 'P1', 'Graveyard', 'Enigma Sphinx')).toHaveCount(0);
    },
    'eshki-temurs-roar-the-spells-power': async (page) => {
      await castOnly(page, 'Scenario Titan');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(hand(page, 'Plains')).toHaveCount(1);
      await expect(life(page, 'P4').filter({ hasText: '37' })).toHaveCount(1);
    },
    'fishing-gear-takes-the-top-card': async (page) => {
      await equipTo(page, 'Fishing Gear', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const put = page.getByRole('button', { name: /^Put onto the battlefield/ }).first();
      await passUntil(page, put);
      await put.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'flourishing-defenses-one-for-each-counter': async (page) => {
      await castTargeting(page, 'Scenario Blight', ['P1', 'Scenario Ogre']);
      await orderTriggers(page, 'Flourishing Defenses');
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      const again = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, again);
      await again.click();
      await passStackUntil(page, stackedTokens(page, 'Elf Warrior', 2));
    },
    'font-of-agonies-blood-for-life': async (page) => {
      await castOnly(page, 'Scenario Toll');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '37' }));
      await settled(page);
      await expect(permanent(page, 'P1', 'Font of Agonies')).toContainText('3');
    },
    'gisas-favorite-shovel-walker': async (page) => {
      await equipTo(page, "Gisa's Favorite Shovel", 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
      await expect(permanent(page, 'P1', 'Walker')).toHaveCount(1);
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'guidelight-pathmaker-cheap-artifact': async (page) => {
      await castOnly(page, 'Guidelight Pathmaker');
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await pickEach(page, ['Scenario Glass']);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Glass'));
    },
    'halo-forager-casts-from-a-graveyard': async (page) => {
      await castOnly(page, 'Halo Forager');
      const pay = page.getByRole('button', { name: /^Pay X=1/ }).first();
      await passStackUntil(page, pay);
      await pay.click();
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Salve')).toHaveCount(1);
    },
    'heroes-in-a-half-shell-counters-for-the-team': async (page) => {
      await attack(page, [['Heroes in a Half Shell', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passUntil(page, hand(page, 'Plains'));
    },
    'knollspine-dragon-cards-for-damage': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await castOnly(page, 'Knollspine Dragon');
      await passStackUntil(page, page.getByText(/Targets for Knollspine Dragon/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'lotuslight-dancers-three-colors': async (page) => {
      await castOnly(page, 'Lotuslight Dancers');
      await pickEach(page, ['Doomsday Excruciator']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Doomsday Excruciator'));
    },
    'merfolk-cave-diver-explored': async (page) => {
      await castOnly(page, 'Scenario Scout');
      await passStackUntil(page, page.getByText(/Targets for Scenario Scout/i).first());
      await permanent(page, 'P1', 'Scenario Scout').first().click();
      await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Merfolk Cave-Diver', '3/4'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'mutable-explorer-mutavault': async (page) => {
      await castOnly(page, 'Mutable Explorer');
      await passStackUntil(page, permanent(page, 'P1', 'Mutavault'));
      await expect(tapBadge(page, 'P1', 'Mutavault')).toBeAttached();
    },
    'neheb-dreadhorde-champion-discard-draw-mana': async (page) => {
      await attack(page, [['Neheb, Dreadhorde Champion', 'P2']]);
      const island = panelPick(page, 'Island');
      await passUntil(page, island);
      await island.click();
      const swamp = panelPick(page, 'Swamp');
      await passUntil(page, swamp);
      await swamp.click();
      await passUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Forest')).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '35' })).toHaveCount(1);
    },
    'parker-luck-traded-tops': async (page) => {
      const target = page.getByRole('button', { name: /Target P1/ }).first();
      await passUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const second = page.getByRole('button', { name: /^Target P2/ }).first();
      if (await visibleSoon(second)) await second.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
    },
    'phelia-exuberant-shepherd-returns-with-a-counter': async (page) => {
      await attack(page, [['Phelia, Exuberant Shepherd', 'P2']]);
      const target = page.getByRole('button', { name: /Target Scenario Relic/ }).first();
      await passUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, powerToughness(page, 'P1', 'Phelia, Exuberant Shepherd', '3/3'));
      await expect(permanent(page, 'P1', 'Scenario Relic')).toHaveCount(1);
    },
    'protection-racket-each-opponent-may-pay': async (page) => {
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await passUntil(page, hand(page, 'Scenario Bear'));
      await expect(hand(page, 'Scenario Ogre')).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Ogre')).toHaveCount(1);
    },
    'quartzwood-crasher-dinosaur-beast': async (page) => {
      await attack(page, [
        ['Quartzwood Crasher', 'P2'],
        ['Scenario Trampler', 'P2'],
      ]);
      await passUntil(page, powerToughness(page, 'P1', 'Dinosaur Beast', '9/9'));
      await expect(life(page, 'P2').filter({ hasText: '31' })).toHaveCount(1);
    },
    'rampaging-yao-guai-total-mana-value': async (page) => {
      await castWithX(page, 'Rampaging Yao Guai', 3);
      const target = page.getByRole('button', { name: /Target Scenario Glass/ }).first();
      await passStackUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await chooseUpTo(page, ['Scenario Trinket'], false);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Glass'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Trinket')).toHaveCount(1);
    },
    'ripples-of-undeath-pays-for-a-card': async (page) => {
      const pay = page.getByRole('button', { name: /^Pay/ }).first();
      await passUntil(page, pay);
      await pay.click();
      const ogre = panelPick(page, 'Scenario Ogre');
      await passUntil(page, ogre);
      await ogre.click();
      await passUntil(page, hand(page, 'Scenario Ogre'));
      await expect(life(page, 'P1').filter({ hasText: '37' })).toHaveCount(1);
    },
    'shriekwood-devourer-untaps-lands': async (page) => {
      await attack(page, [['Shriekwood Devourer', 'P2']]);
      const untap = cardChoice(page, 'Forest', 'Untap');
      await passUntil(page, untap);
      await untap.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await expect(tapBadge(page, 'P1', 'Forest')).toHaveCount(0);
    },
    'sword-of-hearth-and-home-both-come-in': async (page) => {
      await equipTo(page, 'Sword of Hearth and Home', 'Scenario Bear');
      await attack(page, [['Scenario Bear', 'P2']]);
      const target = page.getByRole('button', { name: /Target Scenario Bear/ }).first();
      await passUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const plains = panelPick(page, 'Plains');
      await passUntil(page, plains);
      await plains.click();
      await passUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '36' })).toHaveCount(1);
    },
    'voracious-bibliophile-draws-per-target': async (page) => {
      await castChoosing(page, 'Scenario Charm', ['Scenario Bear', 'Voracious Bibliophile'], false);
      await passStackUntil(page, hand(page, 'Plains'));
      await expect(hand(page, 'Swamp')).toHaveCount(1);
    },
    // END79
    // BEGIN80
    'astral-dragon-two-dragon-copies': async (page) => {
      await castOnly(page, 'Astral Dragon');
      await passStackUntil(page, page.getByText(/Targets for Astral Dragon/i).first());
      await permanent(page, 'P1', 'Scenario Relic').first().click();
      await confirmButton(page).click();
      await passStackUntil(page, stackedTokens(page, 'Scenario Relic', 2));
    },
    'avatar-roku-firebender-mana-for-any-attack': async (page) => {
      await attack(page, [['Avatar Roku, Firebender', 'P2']]);
      await startActivation(page, 'Avatar Roku, Firebender', /\+3/);
      await permanent(page, 'P1', 'Avatar Roku, Firebender').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await startActivation(page, 'Avatar Roku, Firebender', /\+3/);
      await permanent(page, 'P1', 'Avatar Roku, Firebender').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '28' }));
    },
    'birthing-ritual-one-more-mana': async (page) => {
      await attack(page, []);
      const card1 = cardChoice(page, 'Scenario Bear', 'Sacrifice').first();
      await passUntil(page, card1);
      await card1.click();
      const pick2 = panelPick(page, 'Scenario Trampler');
      await passUntil(page, pick2);
      await pick2.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Trampler'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'breath-of-fury-second-combat': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'bringer-of-the-last-gift-the-dead-return': async (page) => {
      await castOnly(page, 'Bringer of the Last Gift');
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'calix-guided-by-fate-copies-an-enchantment': async (page) => {
      await attack(page, [['Calix, Guided by Fate', 'P2']]);
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passUntil(page, go);
      await go.click();
      await passUntil(page, powerToughness(page, 'P1', 'Calix, Guided by Fate', '3/3'));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'carpet-of-flowers-mana-for-islands': async (page) => {
      await passUntil(page, page.getByText(/Targets for Carpet of Flowers/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passUntil(page, go);
      await go.click();
      const go3 = page.getByRole('button', { name: /[Gg]reen|\{G\}/ }).first();
      await passUntil(page, go3);
      await go3.click();
      await castOnly(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'clown-car-one-die-each': async (page) => {
      await castWithX(page, 'Clown Car', 3);
      await passStackUntil(page, stackedTokens(page, 'Clown Robot', 2));
    },
    'conformer-shuriken-matches-the-greater-power': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'danitha-benalias-hope-arrives-equipped': async (page) => {
      await castOnly(page, "Danitha, Benalia's Hope");
      await passStackUntil(page, permanent(page, 'P1', "Danitha, Benalia's Hope"));
      const blade = inZone(page, 'P1', 'Graveyard', 'Scenario Blade').first();
      await passStackUntil(page, page.getByRole('button', { name: 'Put none of them' }));
      await blade.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, powerToughness(page, 'P1', "Danitha, Benalia's Hope", '5/4'));
    },
    'descendants-fury-kin-from-the-library': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const card4 = cardChoice(page, 'Scenario Bear', 'Sacrifice').first();
      await passUntil(page, card4);
      await card4.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Cub'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'eowyn-fearless-knight-exiles-the-stronger': async (page) => {
      await castOnly(page, 'Éowyn, Fearless Knight');
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Ogre'));
    },
    'froghemoth-eats-a-graveyard': async (page) => {
      await attack(page, [['Froghemoth', 'P2']]);
      const target = page.getByRole('button', { name: /Target Scenario Bear/ }).first();
      await passUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await chooseUpTo(page, ['Scenario Salve'], false);
      await passUntil(page, powerToughness(page, 'P1', 'Froghemoth', '5/5'));
      await passUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'garnet-princess-of-alexandria-lore-for-counters': async (page) => {
      await attack(page, [['Garnet, Princess of Alexandria', 'P2']]);
      const card5 = cardChoice(page, 'Scenario Saga', 'Remove a counter').first();
      await passUntil(page, card5);
      await card5.click();
      const card6 = cardChoice(page, 'Scenario Saga', 'Remove a counter').first();
      await passUntil(page, card6);
      await card6.click();
      await passUntil(page, powerToughness(page, 'P1', 'Garnet, Princess of Alexandria', '4/4'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'gilded-drake-trades-places': async (page) => {
      await castOnly(page, 'Gilded Drake');
      const target = page.getByRole('button', { name: /Target Scenario Ogre/ }).first();
      await passStackUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P2', 'Gilded Drake')).toHaveCount(1);
    },
    'gluntch-the-bestower-three-gifts': async (page) => {
      await attack(page, []);
      await passUntil(page, panelPlayer(page, 'P1'));
      await panelPlayer(page, 'P1').click();
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passUntil(page, panelPlayer(page, 'P3'));
      await panelPlayer(page, 'P3').click();
      await passUntil(page, powerToughness(page, 'P1', 'Gluntch, the Bestower', '2/7'));
      await expect(permanent(page, 'P3', 'Treasure')).toHaveCount(1);
    },
    'heirloom-blade-finds-kin': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passStackUntil(page, hand(page, 'Scenario Cub'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'maddening-hex-moves-on': async (page) => {
      await castAtSeat(page, 'Maddening Hex', 'P2');
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(permanent(page, 'P1', 'Maddening Hex')).toHaveCount(1);
    },
    'mirror-march-copies-for-wins': async (page) => {
      await castOnly(page, 'Scenario Bear');
      await passStackUntil(page, stackedTokens(page, 'Scenario Bear', 2));
    },
    'nahiris-resolve-away-until-upkeep': async (page) => {
      await attack(page, []);
      const card7 = cardChoice(page, 'Scenario Bear', 'Exile').first();
      await passUntil(page, card7);
      await card7.click();
      const card8 = cardChoice(page, 'Scenario Relic', 'Exile').first();
      await passUntil(page, card8);
      await card8.click();
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Relic')).toHaveCount(1);
    },
    'oblivion-sower-their-lands-yours': async (page) => {
      await castOnly(page, 'Oblivion Sower');
      await passStackUntil(page, page.getByText(/Targets for Oblivion Sower/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const pick9 = panelPick(page, 'Island');
      await passStackUntil(page, pick9);
      await pick9.click();
      const pick10 = panelPick(page, 'Swamp');
      await passStackUntil(page, pick10);
      await pick10.click();
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
      await expect(permanent(page, 'P1', 'Swamp')).toHaveCount(1);
    },
    'owlbear-cub-joins-the-attack': async (page) => {
      await attack(page, [['Owlbear Cub', 'P2']]);
      const pick11 = panelPick(page, 'Scenario Ogre');
      await passUntil(page, pick11);
      await pick11.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'palantir-of-orthanc-draw-or-lose': async (page) => {
      await passUntil(page, page.getByText(/Targets for Palantír of Orthanc/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const go12 = page.getByRole('button', { name: /^Keep .* on top/ }).first();
      await passUntil(page, go12);
      await go12.click();
      const go13 = page.getByRole('button', { name: /^Keep .* on top/ }).first();
      await passUntil(page, go13);
      await go13.click();
      const go14 = page.getByRole('button', { name: /current/i }).first();
      await passUntil(page, go14);
      await go14.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'reflector-mage-cant-be-recast': async (page) => {
      await castOnly(page, 'Reflector Mage');
      await passStackUntil(page, permanent(page, 'P1', 'Reflector Mage'));
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Bear')).toHaveCount(0);
    },
    'sovereign-okinec-ahau-keeps-the-difference': async (page) => {
      await attack(page, [['Sovereign Okinec Ahau', 'P2']]);
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/3'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '37' }));
    },
    'the-key-to-the-vault-casts-what-it-finds': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      const pick15 = panelPick(page, 'Scenario Salve');
      await passUntil(page, pick15);
      await pick15.click();
      const pick16 = panelPick(page, 'Scenario Salve');
      await passUntil(page, pick16);
      await pick16.click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
    },
    'the-lost-and-the-damned-not-from-hand': async (page) => {
      await castOnly(page, 'Scenario Growth');
      await pickEach(page, ['Plains']);
      await passStackUntil(page, permanent(page, 'P1', 'Spawn'));
      await expect(permanent(page, 'P1', 'Plains')).toHaveCount(1);
    },
    'ultron-artificial-malevolence-builds-a-robot': async (page) => {
      await castOnly(page, 'Scenario Trinket');
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Trinket', '2/2'));
    },
    'victor-valgavoths-seneschal-second-resolution': async (page) => {
      await castFirstOf(page, 'Scenario Oath');
      const go17 = page.getByRole('button', { name: /graveyard/ }).first();
      await passStackUntil(page, go17);
      await go17.click();
      const go18 = page.getByRole('button', { name: /graveyard/ }).first();
      await passStackUntil(page, go18);
      await go18.click();
      await castOnly(page, 'Scenario Oath');
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
    },
    'vraska-the-silencer-gold-statue': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Ogre']);
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(tapBadge(page, 'P1', 'Scenario Ogre')).toBeAttached();
    },
    'worldgorger-dragon-swallows-and-returns': async (page) => {
      await castOnly(page, 'Worldgorger Dragon');
      await passStackUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Worldgorger Dragon')).toHaveCount(1);
    },
    'zara-renegade-recruiter-borrowed-from-their-hand': async (page) => {
      await attack(page, [['Zara, Renegade Recruiter', 'P2']]);
      const pick19 = panelPick(page, 'Scenario Ogre');
      await passUntil(page, pick19);
      await pick19.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    // END80
    'swallowed-by-leviathan-counts-the-graveyard': async (page) => {
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Swallowed by Leviathan');
      await page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first().click();
      await confirmButton(page).click();
      await passStackUntil(page, page.getByRole('button', { name: /graveyard/ }).first());
      await page
        .getByRole('button', { name: /graveyard/ })
        .first()
        .click();
      await passStackUntil(page, page.getByRole('button', { name: /graveyard/ }).first());
      await page
        .getByRole('button', { name: /graveyard/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'repulsive-mutation-raises-the-price': async (page) => {
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Repulsive Mutation');
      const row = page.locator('.source-actions .x-group');
      if (await visibleSoon(row)) {
        await row.getByRole('spinbutton').fill('2');
        await row.getByRole('button').click();
      }
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Study Hall/ }).first(),
      );
      await page
        .getByRole('button', { name: /Target Scenario Study Hall/ })
        .first()
        .click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'ancient-excavation-turns-a-hand-over': async (page) => {
      await castOnly(page, 'Ancient Excavation');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Discard').first());
      await cardChoice(page, 'Scenario Bear', 'Discard').first().click();
      await passStackUntil(page, cardChoice(page, 'Scenario Brute', 'Discard').first());
      await cardChoice(page, 'Scenario Brute', 'Discard').first().click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Brute'));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'mutational-advantage-shrugs-off-fire': async (page) => {
      await castOnly(page, 'Mutational Advantage');
      await proliferateOne(page, 'Scenario Bear');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await castTargeting(page, 'Scenario Inferno', ['P1', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Inferno'));
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
    },
    'aether-spike-spends-energy': async (page) => {
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Aether Spike');
      await page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first().click();
      await confirmButton(page).click();
      const pay = page
        .locator('.panel-group')
        .filter({ hasText: 'Pay 3 energy' })
        .getByRole('button');
      await passStackUntil(page, pay);
      await pay.click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'dead-before-sunrise-arms-a-rogue': async (page) => {
      await castOnly(page, 'Dead Before Sunrise');
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Rogue', '3/2'));
      await activateAtPermanent(page, 'Scenario Rogue', /damage/, ['P2', 'Scenario Raptor']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Raptor'));
      await expect(tapBadge(page, 'P1', 'Scenario Rogue')).toHaveCount(1);
    },
    'chance-for-glory-is-one-last-turn': async (page) => {
      await castOnly(page, 'Chance for Glory');
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Chance for Glory'));
      await expect(keyword(page, 'P1', 'Scenario Bear', 'indestructible')).toHaveCount(1);
    },
    'commanders-insight-remembers-the-chief': async (page) => {
      const chief = page.locator('.command-zone .commander-card.actionable').first();
      await passUntil(page, chief);
      await chief.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Chief'));
      await startCast(page, "Commander's Insight");
      const row = page.locator('.source-actions .x-group');
      if (await visibleSoon(row)) {
        await row.getByRole('spinbutton').fill('1');
        await row.getByRole('button').click();
      }
      await page.locator('.human-zone > header').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', "Commander's Insight"));
    },
    'invert-polarity-takes-the-spell': async (page) => {
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Invert Polarity');
      await page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first().click();
      await confirmButton(page).click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'lethal-scheme-makes-accomplices': async (page) => {
      await castTargeting(page, 'Lethal Scheme', ['P2', 'Scenario Brute']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Brute'));
    },
    'zoyowas-justice-lets-its-owner-discover': async (page) => {
      await castTargeting(page, "Zoyowa's Justice", ['P2', 'Scenario Toy']);
      await expect(permanent(page, 'P2', 'Scenario Toy')).toHaveCount(0);
    },
    'zimones-hypothesis-keeps-the-odd-bear': async (page) => {
      await castOnly(page, "Zimone's Hypothesis");
      await passStackUntil(page, page.getByRole('button', { name: /^Put a/ }).first());
      await page
        .getByRole('button', { name: /^Put a/ })
        .first()
        .click();
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Choose'));
      await cardChoice(page, 'Scenario Bear', 'Choose').click();
      await passStackUntil(page, page.getByRole('button', { name: /^Even/ }).first());
      await page.getByRole('button', { name: /^Even/ }).first().click();
      await expect(permanent(page, 'P2', 'Scenario Brute')).toHaveCount(0);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'yunas-whistle-calls-a-brute': async (page) => {
      await castOnly(page, "Yuna's Whistle");
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
      await expect(hand(page, 'Scenario Brute')).toHaveCount(1);
    },
    'ride-down-goes-through': async (page) => {
      await attack(page, [['Scenario Brute', 'P2']]);
      await passUntil(page, hand(page, 'Ride Down').and(actionable(page)).first());
      await castTargeting(page, 'Ride Down', ['P2', 'Scenario Guard']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Guard'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'you-cannot-pass-stops-the-guard': async (page) => {
      await attack(page, [['Scenario Chief', 'P2']]);
      await passUntil(page, hand(page, 'You Cannot Pass!').and(actionable(page)).first());
      await castTargeting(page, 'You Cannot Pass!', ['P2', 'Scenario Guard']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Guard'));
    },
    'treacherous-greed-cashes-in-a-bear': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
      await passUntil(page, hand(page, 'Treacherous Greed').and(actionable(page)).first());
      await castOnly(page, 'Treacherous Greed');
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '35' }));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
    },
    'brush-off-costs-two-less': async (page) => {
      await passUntil(
        page,
        page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first(),
      );
      await startCast(page, 'Brush Off');
      await page.locator('.stack li').filter({ hasText: 'Scenario Study Hall' }).first().click();
      await confirmButton(page).click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Study Hall'));
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '40' }));
    },
    'back-for-more-picks-a-fight': async (page) => {
      await startCast(page, 'Back for More');
      await inZone(page, 'P1', 'Graveyard', 'Scenario Brute').click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passStackUntil(
        page,
        page.getByRole('button', { name: /Target Scenario Raptor/ }).first(),
      );
      await page
        .getByRole('button', { name: /Target Scenario Raptor/ })
        .first()
        .click();
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Raptor'));
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Brute'));
    },
    'isildurs-fateful-strike-trims-a-hand': async (page) => {
      await castTargeting(page, "Isildur's Fateful Strike", ['P2', 'Scenario Brute']);
      await passStackUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Brute'));
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Chief'));
    },
    'shadow-of-the-grave-gives-it-back': async (page) => {
      await castOnly(page, 'Scenario Lesson');
      await passStackUntil(page, cardChoice(page, 'Scenario Bear', 'Discard').first());
      await cardChoice(page, 'Scenario Bear', 'Discard').first().click();
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Scenario Bear'));
      await castOnly(page, 'Shadow of the Grave');
      await passStackUntil(page, hand(page, 'Scenario Bear'));
    },
    'rush-of-inspiration-paid-in-energy': async (page) => {
      await castOnly(page, 'Rush of Inspiration // Crackling Falls');
      await passStackUntil(page, page.getByRole('button', { name: /^Pay/ }).first());
      await page.getByRole('button', { name: /^Pay/ }).first().click();
      await passStackUntil(
        page,
        inZone(page, 'P1', 'Graveyard', 'Rush of Inspiration // Crackling Falls'),
      );
    },
    'battlefield-improvisation-grabs-a-blade': async (page) => {
      await attack(page, [['Scenario Bear', 'P2']]);
      await passUntil(page, hand(page, 'Battlefield Improvisation').and(actionable(page)).first());
      await castTargeting(page, 'Battlefield Improvisation', ['P1', 'Scenario Bear']);
      await passStackUntil(page, cardChoice(page, 'Scenario Blade', 'Attach'));
      await cardChoice(page, 'Scenario Blade', 'Attach').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '35' }));
    },
    // BEGIN81
    'springheart-nantuko-copy-of-the-host': async (page) => {
      const forest = hand(page, 'Forest').and(actionable(page));
      await passUntil(page, forest);
      await forest.click();
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await expect.poll(() => copies(page, 'P1', 'Scenario Bear')).toBe(2);
    },
    'deep-gnome-terramancer-a-land-not-played': async (page) => {
      const go1 = page.getByRole('button', { name: /^(Yes|Use|Search)/ }).first();
      await passUntil(page, go1);
      await go1.click();
      const pick2 = panelPick(page, 'Plains');
      await passUntil(page, pick2);
      await pick2.click();
      await passUntil(page, permanent(page, 'P1', 'Plains'));
    },
    'plargg-and-nassari-two-of-the-others': async (page) => {
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      const pick3 = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick3);
      await pick3.click();
      const pick4 = panelPick(page, 'Scenario Salve');
      await passUntil(page, pick4);
      await pick4.click();
      await passUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(1);
    },
    'arcane-bombardment-copies-an-old-spell': async (page) => {
      await castOnly(page, 'Scenario Salve');
      const pick5 = panelPick(page, 'Scenario Boon');
      await passStackUntil(page, pick5);
      await pick5.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Boon')).toHaveCount(1);
    },
    'crawling-sensation-first-land-each-turn': async (page) => {
      const go6 = page.getByRole('button', { name: /^(Yes|Use|Mill)/ }).first();
      await passUntil(page, go6);
      await go6.click();
      await passUntil(page, permanent(page, 'P1', 'Insect'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Island')).toHaveCount(1);
    },
    'irma-part-time-mutant-becomes-the-ogre': async (page) => {
      const target = page.getByRole('button', { name: /Target Scenario Ogre/ }).first();
      await passUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      await passUntil(page, powerToughness(page, 'P1', 'Irma, Part-Time Mutant', '5/5'));
    },
    'orzhov-advokist-counters-for-peace': async (page) => {
      const pick7 = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick7);
      await pick7.click();
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '4/4'));
    },
    'yedora-grave-gardener-returns-as-a-forest': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      const go8 = page.getByRole('button', { name: /^Yes/ }).first();
      await passStackUntil(page, go8);
      await go8.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(0);
    },
    'oubliette-gone-while-it-stays': async (page) => {
      await castOnly(page, 'Oubliette');
      await passStackUntil(page, permanent(page, 'P1', 'Oubliette'));
      await settled(page);
      await expect(permanent(page, 'P2', 'Scenario Ogre')).toHaveCount(0);
      await expect(inZone(page, 'P2', 'Exile', 'Scenario Ogre')).toHaveCount(0);
    },
    'slippery-bogbonder-gathers-the-counters': async (page) => {
      await castOnly(page, 'Slippery Bogbonder');
      await passStackUntil(page, page.getByText(/Targets for Slippery Bogbonder/i).first());
      await permanent(page, 'P1', 'Scenario Ogre').first().click();
      await confirmButton(page).click();
      const go9 = page.getByRole('button', { name: /^Move all 2/ }).first();
      await passStackUntil(page, go9);
      await go9.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '6/6'));
    },
    'elder-brain-takes-the-hand': async (page) => {
      await attack(page, [['Elder Brain', 'P2']]);
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2').filter({ hasText: '34' })).toHaveCount(1);
    },
    'light-paws-emperors-voice-a-second-aura': async (page) => {
      await castTargeting(page, 'Scenario Mantle', ['P1', "Light-Paws, Emperor's Voice"]);
      const go10 = page.getByRole('button', { name: /^Search/ }).first();
      await passStackUntil(page, go10);
      await go10.click();
      const pick11 = panelPick(page, 'Scenario Shroud');
      await passStackUntil(page, pick11);
      await pick11.click();
      await passStackUntil(page, powerToughness(page, 'P1', "Light-Paws, Emperor's Voice", '5/5'));
    },
    'burning-rune-demon-one-of-two': async (page) => {
      await castOnly(page, 'Burning-Rune Demon');
      const go12 = page.getByRole('button', { name: /^(Yes|Use|Search)/ }).first();
      await passStackUntil(page, go12);
      await go12.click();
      const pick13 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick13);
      await pick13.click();
      const pick14 = panelPick(page, 'Scenario Ogre');
      await passStackUntil(page, pick14);
      await pick14.click();
      await passStackUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await settled(page);
      await expect(hand(page, 'Scenario Bear').or(hand(page, 'Scenario Ogre'))).toHaveCount(1);
    },
    'faerie-artisans-only-the-latest-copy': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Scenario Bear')).toHaveCount(0);
    },
    'gilgamesh-master-at-arms-arms-from-the-library': async (page) => {
      await castOnly(page, 'Gilgamesh, Master-at-Arms');
      const pick15 = panelPick(page, 'Scenario Blade');
      await passStackUntil(page, pick15);
      await pick15.click();
      await passStackUntil(page, page.getByRole('button', { name: 'Attach none' }));
      const pick16 = panelPick(page, 'Scenario Blade');
      await passStackUntil(page, pick16);
      await pick16.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Gilgamesh, Master-at-Arms', '7/6'));
    },
    'doors-of-durin-joins-the-attack': async (page) => {
      await attack(page, [['Scenario Dwarf', 'P2']]);
      const go17 = page.getByRole('button', { name: 'Keep Scenario Ogre on top' }).first();
      await passUntil(page, go17);
      await go17.click();
      const go18 = page.getByRole('button', { name: 'Put Plains on the bottom' }).first();
      await passUntil(page, go18);
      await go18.click();
      const go19 = page.getByRole('button', { name: /^Reveal it/ }).first();
      await passUntil(page, go19);
      await go19.click();
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '34' }));
    },
    'cybership-makes-cybermen': async (page) => {
      await activateNamed(page, 'Cybership', /Crew/);
      await attack(page, [['Cybership', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '32' }));
      await passUntil(page, permanent(page, 'P1', 'Island'));
    },
    'mindblade-render-a-card-for-the-damage': async (page) => {
      await attack(page, [['Mindblade Render', 'P2']]);
      await passUntil(page, hand(page, 'Plains'));
      await expect(life(page, 'P2').filter({ hasText: '39' })).toHaveCount(1);
      await expect(life(page, 'P1').filter({ hasText: '39' })).toHaveCount(1);
    },
    'sauron-the-necromancer-a-wraith-attacks': async (page) => {
      await attack(page, [['Sauron, the Necromancer', 'P2']]);
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'esoteric-duplicator-a-copy-later': async (page) => {
      await activateOnly(page, 'Esoteric Duplicator');
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passUntil(page, permanent(page, 'P1', 'Esoteric Duplicator'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    'ochre-jelly-splits-in-half': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Ochre Jelly']);
      await passStackUntil(page, inZone(page, 'P1', 'Graveyard', 'Ochre Jelly'));
      await passUntil(page, permanent(page, 'P1', 'Ochre Jelly'));
      await expect(powerToughness(page, 'P1', 'Ochre Jelly', '2/2')).toHaveCount(1);
    },
    'fatespinner-no-combat-this-turn': async (page) => {
      await settled(page);
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'kaervek-the-punisher-crime-pays': async (page) => {
      await castAtSeat(page, 'Scenario Shock', 'P2');
      const target = page.getByRole('button', { name: /Target Scenario Hex/ }).first();
      await passStackUntil(page, target);
      await target.click();
      if (await visibleSoon(confirmButton(page))) await confirmButton(page).click();
      const pick20 = panelPick(page, 'Scenario Hex');
      await passStackUntil(page, pick20);
      await pick20.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '41' }));
      await expect(life(page, 'P2').filter({ hasText: '38' })).toHaveCount(1);
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Hex')).toHaveCount(1);
    },
    'graha-tia-scion-reborn-life-for-a-hero': async (page) => {
      await castOnly(page, 'Scenario Epic');
      const go = page.getByRole('button', { name: /^(Yes|Pay)/ }).first();
      await passStackUntil(page, go);
      await go.click();
      await passStackUntil(page, permanent(page, 'P1', 'Hero'));
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '40' }));
    },
    'black-cat-cunning-thief-steals-two-cards': async (page) => {
      await castOnly(page, 'Black Cat, Cunning Thief');
      await passStackUntil(page, page.getByText(/Targets for Black Cat, Cunning Thief/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const pick21 = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick21);
      await pick21.click();
      const pick22 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick22);
      await pick22.click();
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'fall-of-cair-andros-an-army-from-excess': async (page) => {
      await castTargeting(page, 'Scenario Reaping', ['P2', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Orc Army', '3/3'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'transcendent-dragon-their-spell-for-you': async (page) => {
      await castOnly(page, 'Transcendent Dragon');
      const pick23 = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick23);
      await pick23.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
      await expect(permanent(page, 'P1', 'Transcendent Dragon')).toHaveCount(1);
    },
    'kimahri-valiant-guardian-learns-a-form': async (page) => {
      const go24 = page.getByRole('button', { name: /^Have/ }).first();
      await passUntil(page, go24);
      await go24.click();
      await passUntil(page, powerToughness(page, 'P1', 'Kimahri, Valiant Guardian', '5/5'));
      await expect(tapBadge(page, 'P2', 'Scenario Ogre')).toBeAttached();
    },
    'hofri-ghostforge-back-as-a-spirit': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await passStackUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
      await expect(inZone(page, 'P1', 'Exile', 'Scenario Bear')).toHaveCount(1);
    },
    'krile-baldesion-same-mana-value': async (page) => {
      await castOnly(page, 'Scenario Salve');
      const go25 = page.getByRole('button', { name: /^Yes/ }).first();
      await passStackUntil(page, go25);
      await go25.click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'baral-and-kari-zev-a-smaller-sorcery': async (page) => {
      await castOnly(page, 'Scenario Epic');
      const pick26 = panelPick(page, 'Scenario Salve');
      await passStackUntil(page, pick26);
      await pick26.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '48' }));
      await expect(permanent(page, 'P1', 'Ragavan')).toHaveCount(0);
    },
    'rootweaver-druid-shared-basics': async (page) => {
      await castOnly(page, 'Rootweaver Druid');
      await passStackUntil(page, permanent(page, 'P1', 'Rootweaver Druid'));
      await settled(page);
    },
    'lazav-dimir-mastermind-wears-the-dead': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Ogre']);
      const go27 = page.getByRole('button', { name: /^Yes/ }).first();
      await passStackUntil(page, go27);
      await go27.click();
      await passStackUntil(page, powerToughness(page, 'P1', 'Lazav, Dimir Mastermind', '4/4'));
      await expect(keyword(page, 'P1', 'Lazav, Dimir Mastermind', 'hexproof')).toBeAttached();
    },
    'etrata-the-silencer-a-hit-and-gone': async (page) => {
      await attack(page, [['Etrata, the Silencer', 'P2']]);
      await passUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Etrata, the Silencer')).toHaveCount(0);
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
    },
    'sanctuary-warden-a-counter-for-a-card': async (page) => {
      await castOnly(page, 'Sanctuary Warden');
      const pick28 = panelPick(page, 'Sanctuary Warden');
      await passStackUntil(page, pick28);
      await pick28.click();
      await passStackUntil(page, permanent(page, 'P1', 'Citizen'));
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    // END81
    // BEGIN82
    'mr-foxglove-cards-for-the-difference': async (page) => {
      await attack(page, [['Mr. Foxglove', 'P2']]);
      await passUntil(page, hand(page, 'Island'));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
    },
    'phyrexian-dreadnought-enough-power': async (page) => {
      await castOnly(page, 'Phyrexian Dreadnought');
      const go1 = page.getByRole('button', { name: 'Sacrifice creatures' }).first();
      await passStackUntil(page, go1);
      await go1.click();
      const pick2 = panelPick(page, 'Scenario Mammoth');
      await passUntil(page, pick2);
      await pick2.click();
      const pick3 = panelPick(page, 'Scenario Mammoth');
      await passUntil(page, pick3);
      await pick3.click();
      const pick4 = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick4);
      await pick4.click();
      const go5 = page.getByRole('button', { name: /^(Done|Sacrifice no more)$/ }).first();
      await passUntil(page, go5);
      await go5.click();
      await passStackUntil(page, permanent(page, 'P1', 'Phyrexian Dreadnought'));
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
    },
    'hidetsugu-and-kairi-one-last-spell': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Hidetsugu and Kairi']);
      await passStackUntil(page, page.getByText(/Targets for Hidetsugu and Kairi/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const pick6 = panelPick(page, 'Scenario Epic');
      await passStackUntil(page, pick6);
      await pick6.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(life(page, 'P2').filter({ hasText: '35' })).toHaveCount(1);
    },
    'mister-negative-trades-life': async (page) => {
      await castOnly(page, 'Scenario Tribute');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '44' }));
      await castOnly(page, 'Mister Negative');
      await passStackUntil(page, page.getByText(/Targets for Mister Negative/i).first());
      await page.locator('.opponent[data-seat="P2"] > header').click();
      await confirmButton(page).click();
      const go7 = page.getByRole('button', { name: /^(Yes|Exchange)/ }).first();
      await passStackUntil(page, go7);
      await go7.click();
      await passStackUntil(page, life(page, 'P2').filter({ hasText: '44' }));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
      await expect(hand(page, 'Island')).toHaveCount(4);
    },
    'atemsis-all-seeing-six-different-values': async (page) => {
      await attack(page, [['Atemsis, All-Seeing', 'P2']]);
      const go8 = page.getByRole('button', { name: /^(Yes|Reveal)/ }).first();
      await passUntil(page, go8);
      await go8.click();
      await expect(permanent(page, 'P2', 'Island')).toHaveCount(0);
    },
    'gollum-scheming-guide-a-wrong-guess': async (page) => {
      await attack(page, [['Gollum, Scheming Guide', 'P2']]);
      const go9 = page.getByRole('button', { name: /current/i }).first();
      await passUntil(page, go9);
      await go9.click();
      const go10 = page.getByRole('button', { name: 'Choose land' }).first();
      await passUntil(page, go10);
      await go10.click();
      await passUntil(page, panelPlayer(page, 'P2'));
      await panelPlayer(page, 'P2').click();
      await passUntil(page, hand(page, 'Plains'));
      await passUntil(page, life(page, 'P2').filter({ hasText: '38' }));
    },
    'master-of-predicaments-a-wrong-guess-about-a-card': async (page) => {
      await attack(page, [['Master of Predicaments', 'P2']]);
      const pick11 = panelPick(page, 'Scenario Epic');
      await passUntil(page, pick11);
      await pick11.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
      await expect(life(page, 'P2').filter({ hasText: '36' })).toHaveCount(1);
    },
    'boreas-charger-catches-up-on-lands': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Boreas Charger']);
      const pick12 = panelPick(page, 'Plains');
      await passStackUntil(page, pick12);
      await pick12.click();
      const pick13 = panelPick(page, 'Plains');
      await passStackUntil(page, pick13);
      await pick13.click();
      const pick14 = panelPick(page, 'Plains');
      await passStackUntil(page, pick14);
      await pick14.click();
      await passStackUntil(page, permanent(page, 'P1', 'Plains'));
      await expect(hand(page, 'Plains')).toHaveCount(1);
    },
    'grave-sifter-one-type-returns': async (page) => {
      await castOnly(page, 'Grave Sifter');
      const go15 = page.getByRole('button', { name: /^Bear/ }).first();
      await passStackUntil(page, go15);
      await go15.click();
      const pick16 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick16);
      await pick16.click();
      const pick17 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick17);
      await pick17.click();
      await passStackUntil(page, hand(page, 'Scenario Bear').first());
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Ogre')).toHaveCount(1);
    },
    'wild-evocation-a-random-land': async (page) => {
      await passUntil(page, permanent(page, 'P1', 'Forest'));
    },
    'stillness-in-motion-mills-three': async (page) => {
      await passUntil(page, inZone(page, 'P1', 'Graveyard', 'Swamp'));
      await expect(permanent(page, 'P1', 'Stillness in Motion')).toHaveCount(1);
    },
    'deceiver-of-form-everyone-copies': async (page) => {
      const go18 = page.getByRole('button', { name: 'Become copies' }).first();
      await passUntil(page, go18);
      await go18.click();
      const go19 = page.getByRole('button', { name: 'Keep it on top' }).first();
      await passUntil(page, go19);
      await go19.click();
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '4/4'));
    },
    'vesuvan-drifter-copies-the-top-card': async (page) => {
      const go20 = page.getByRole('button', { name: /^Reveal it/ }).first();
      await passUntil(page, go20);
      await go20.click();
      await attack(page, [['Scenario Ogre', 'P2']]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'identity-thief-steals-a-shape': async (page) => {
      await attack(page, [['Identity Thief', 'P2']]);
      const go21 = page.getByRole('button', { name: /^Yes/ }).first();
      await passUntil(page, go21);
      await go21.click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'argentum-masticore-feeds-on-a-card': async (page) => {
      const card22 = cardChoice(page, 'Scenario Epic', 'Discard').first();
      await passUntil(page, card22);
      await card22.click();
      await passUntil(page, inZone(page, 'P2', 'Graveyard', 'Scenario Ogre'));
      await expect(permanent(page, 'P1', 'Argentum Masticore')).toHaveCount(1);
    },
    'shadow-kin-wears-a-milled-card': async (page) => {
      const pick23 = panelPick(page, 'Scenario Ogre');
      await passUntil(page, pick23);
      await pick23.click();
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Ogre', '4/4'));
    },
    'mog-moogle-warrior-a-dance-of-discards': async (page) => {
      await attack(page, []);
      const card24 = cardChoice(page, 'Scenario Bear', 'Discard').first();
      await passUntil(page, card24);
      await card24.click();
      await passUntil(page, permanent(page, 'P1', 'Moogle'));
      await expect(hand(page, 'Island')).toHaveCount(1);
    },
    'osseous-sticktwister-pay-or-bleed': async (page) => {
      await attack(page, []);
      await passUntil(page, life(page, 'P3').filter({ hasText: '38' }));
      await expect(life(page, 'P1').filter({ hasText: '44' })).toHaveCount(1);
    },
    'zoyowa-lava-tongue-descend-and-burn': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P1', 'Scenario Bear']);
      await expect(inZone(page, 'P1', 'Graveyard', 'Scenario Bear')).toHaveCount(1);
      await attack(page, []);
      await passUntil(page, life(page, 'P3').filter({ hasText: '37' }));
      await expect(life(page, 'P2').filter({ hasText: '40' })).toHaveCount(1);
    },
    'unlucky-cabbage-merchant-my-cabbages': async (page) => {
      await castOnly(page, 'Unlucky Cabbage Merchant');
      await passStackUntil(page, permanent(page, 'P1', 'Food'));
      await activateOnly(page, 'Food');
      const go25 = page.getByRole('button', { name: /^Search/ }).first();
      await passStackUntil(page, go25);
      await go25.click();
      const pick26 = panelPick(page, 'Island');
      await passStackUntil(page, pick26);
      await pick26.click();
      await passStackUntil(page, permanent(page, 'P1', 'Island'));
      await expect(permanent(page, 'P1', 'Unlucky Cabbage Merchant')).toHaveCount(0);
    },
    'furious-rise-a-card-to-keep': async (page) => {
      await attack(page, []);
      await passUntil(page, inZone(page, 'P1', 'Exile', 'Scenario Salve'));
    },
    'curse-of-misfortunes-another-curse': async (page) => {
      await castAtSeat(page, 'Curse of Misfortunes', 'P2');
      await passStackUntil(page, permanent(page, 'P1', 'Curse of Misfortunes'));
      const go27 = page.getByRole('button', { name: /^Search/ }).first();
      await passUntil(page, go27);
      await go27.click();
      const pick28 = panelPick(page, 'Scenario Curse');
      await passUntil(page, pick28);
      await pick28.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Curse'));
    },
    'radagast-the-brown-a-new-kind-of-friend': async (page) => {
      await castOnly(page, 'Scenario Ogre');
      const pick29 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick29);
      await pick29.click();
      await passStackUntil(page, hand(page, 'Scenario Bear'));
      await expect(permanent(page, 'P1', 'Scenario Ogre')).toHaveCount(1);
    },
    'cirdan-the-shipwright-a-secret-vote': async (page) => {
      await attack(page, [['Círdan the Shipwright', 'P2']]);
      await passUntil(page, panelPlayer(page, 'P1'));
      await panelPlayer(page, 'P1').click();
      await passUntil(page, permanent(page, 'P2', 'Scenario Ogre'));
      await expect(hand(page, 'Island')).toHaveCount(4);
    },
    'aurora-awakener-a-permanent-per-color': async (page) => {
      await castOnly(page, 'Aurora Awakener');
      const pick30 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick30);
      await pick30.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Bear'));
    },
    'the-cyber-controller-builds-an-army': async (page) => {
      await castWithX(page, 'The Cyber-Controller', 1);
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Ogre'));
      await expect(inZone(page, 'P2', 'Graveyard', 'Scenario Ogre')).toHaveCount(0);
    },
    'leaf-crowned-elder-kin-on-top': async (page) => {
      const go31 = page.getByRole('button', { name: /^Reveal it/ }).first();
      await passUntil(page, go31);
      await go31.click();
      const pick32 = panelPick(page, 'Scenario Treefolk');
      await passUntil(page, pick32);
      await pick32.click();
      await passUntil(page, permanent(page, 'P1', 'Scenario Treefolk'));
    },
    'call-to-the-kindred-calls-a-relative': async (page) => {
      const go33 = page.getByRole('button', { name: 'Look at them' }).first();
      await passUntil(page, go33);
      await go33.click();
      const pick34 = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick34);
      await pick34.click();
      const go35 = page.getByRole('button', { name: /current/i }).first();
      await passUntil(page, go35);
      await go35.click();
      await expect.poll(() => copies(page, 'P1', 'Scenario Bear')).toBe(2);
    },
    'starlight-spectacular-a-parade': async (page) => {
      const pick36 = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick36);
      await pick36.click();
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Ogre', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '33' }));
    },
    'enchanters-bane-sacrifice-or-burn': async (page) => {
      await passUntil(page, page.getByText(/Targets for Enchanter/i).first());
      await permanent(page, 'P2', 'Scenario Shrine').first().click();
      await confirmButton(page).click();
      await passUntil(page, life(page, 'P2').filter({ hasText: '36' }));
    },
    'aspiring-champion-ruinous-ascension': async (page) => {
      await attack(page, [['Aspiring Champion', 'P2']]);
      await passUntil(page, permanent(page, 'P1', 'Scenario Demon'));
      await expect(life(page, 'P2').filter({ hasText: '32' })).toHaveCount(1);
      await expect(life(page, 'P3').filter({ hasText: '35' })).toHaveCount(1);
    },
    'neera-wild-mage-a-surprise-instead': async (page) => {
      await castOnly(page, 'Scenario Salve');
      const go37 = page.getByRole('button', { name: 'Put it on the bottom' }).first();
      await passStackUntil(page, go37);
      await go37.click();
      const pick38 = panelPick(page, 'Scenario Epic');
      await passStackUntil(page, pick38);
      await pick38.click();
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '45' }));
    },
    'aven-courier-carries-a-counter': async (page) => {
      await attack(page, [['Aven Courier', 'P2']]);
      await passUntil(page, page.getByText(/Targets for Aven Courier/i).first());
      await permanent(page, 'P1', 'Scenario Bear').first().click();
      await confirmButton(page).click();
      await passUntil(
        page,
        permanent(page, 'P1', 'Scenario Bear').locator('.counters').filter({ hasText: 'shield' }),
      );
    },
    'scrounging-bandar-gives-its-counters': async (page) => {
      const go39 = page.getByRole('button', { name: 'Move 1' }).first();
      await passUntil(page, go39);
      await go39.click();
      await passUntil(page, powerToughness(page, 'P1', 'Scenario Bear', '3/3'));
    },
    'dead-mans-chest-whats-in-the-chest': async (page) => {
      await castTargeting(page, 'Scenario Doom', ['P2', 'Scenario Bear']);
      await passStackUntil(page, inZone(page, 'P2', 'Exile', 'Scenario Salve'));
      await castExiled(page, 'Scenario Salve');
      await passStackUntil(page, life(page, 'P1').filter({ hasText: '43' }));
    },
    'wild-pair-an-even-match': async (page) => {
      await castOnly(page, 'Scenario Bear');
      const go40 = page.getByRole('button', { name: /^Search/ }).first();
      await passStackUntil(page, go40);
      await go40.click();
      const pick41 = panelPick(page, 'Scenario Pair');
      await passStackUntil(page, pick41);
      await pick41.click();
      await passStackUntil(page, permanent(page, 'P1', 'Scenario Pair'));
    },
    'sensational-spider-man-webs-and-cards': async (page) => {
      await attack(page, [['Sensational Spider-Man', 'P2']]);
      const pick42 = panelPick(page, 'Scenario Ogre');
      await passUntil(page, pick42);
      await pick42.click();
      await passUntil(page, hand(page, 'Plains'));
      await expect(life(page, 'P2').filter({ hasText: '37' })).toHaveCount(1);
    },
    'sigardas-vanguard-different-powers': async (page) => {
      await castOnly(page, "Sigarda's Vanguard");
      const pick43 = panelPick(page, 'Scenario Bear');
      await passStackUntil(page, pick43);
      await pick43.click();
      const pick44 = panelPick(page, 'Scenario Ogre');
      await passStackUntil(page, pick44);
      await pick44.click();
      const go45 = page.getByRole('button', { name: /^(Done|Choose no more creatures)$/ }).first();
      await passStackUntil(page, go45);
      await go45.click();
      await attack(page, [
        ['Scenario Bear', 'P2'],
        ['Scenario Ogre', 'P2'],
      ]);
      await passUntil(page, life(page, 'P2').filter({ hasText: '28' }));
    },
    'portal-mage-redirects-an-attacker': async (page) => {
      await passUntil(page, page.getByText('→ P1').first());
      await castOnly(page, 'Portal Mage');
      const go46 = page.getByRole('button', { name: /^Yes/ }).first();
      await passStackUntil(page, go46);
      await go46.click();
      await passStackUntil(page, panelPlayer(page, 'P3'));
      await panelPlayer(page, 'P3').click();
      await passUntil(page, life(page, 'P3').filter({ hasText: '36' }));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'misleading-signpost-points-the-wrong-way': async (page) => {
      await passUntil(page, page.getByText('→ P1').first());
      await castOnly(page, 'Misleading Signpost');
      const go47 = page.getByRole('button', { name: /^Yes/ }).first();
      await passStackUntil(page, go47);
      await go47.click();
      await passStackUntil(page, panelPlayer(page, 'P4'));
      await panelPlayer(page, 'P4').click();
      await passUntil(page, life(page, 'P4').filter({ hasText: '36' }));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'windshaper-planetar-redirects-them-all': async (page) => {
      await passUntil(page, page.getByText('→ P1').first());
      await castOnly(page, 'Windshaper Planetar');
      await passStackUntil(page, panelPlayer(page, 'P3'));
      await panelPlayer(page, 'P3').click();
      await passStackUntil(page, panelPlayer(page, 'P4'));
      await panelPlayer(page, 'P4').click();
      await passUntil(page, life(page, 'P3').filter({ hasText: '36' }));
      await passUntil(page, life(page, 'P4').filter({ hasText: '38' }));
      await expect(life(page, 'P1').filter({ hasText: '40' })).toHaveCount(1);
    },
    'rip-spawn-hunter-survivors-find-friends': async (page) => {
      await attack(page, [['Rip, Spawn Hunter', 'P2']]);
      const pick48 = panelPick(page, 'Scenario Bear');
      await passUntil(page, pick48);
      await pick48.click();
      const pick49 = panelPick(page, 'Scenario Ogre');
      await passUntil(page, pick49);
      await pick49.click();
      await passUntil(page, hand(page, 'Scenario Ogre'));
      await expect(hand(page, 'Scenario Bear')).toHaveCount(1);
    },
    // END82
  };
}
