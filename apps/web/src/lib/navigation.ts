/**
 * The places in the top bar's ruler and the phone menu (redesign plan, phase 2), grouped as in
 * the Decktank mockups: I. New game, II. Records, III. Workshop. Pure data, so the order, the
 * dev-only places and which place counts as "here" are unit-tested without a router.
 */

/** The Import report: a production route (ADR 0054). */
export const IMPORT_REPORT_PATH = '/workshop/import-report';

export type NavGroup = 'I' | 'II' | 'III';

export interface NavPlace {
  key: string;
  group: NavGroup;
  label: string;
  to: string;
  /** One line for the phone menu. */
  description: string;
  /** The route names that count as being at this place. */
  routes: readonly string[];
}

export const NAV_GROUP_NAMES: Readonly<Record<NavGroup, string>> = {
  I: 'New game',
  II: 'Records',
  III: 'Workshop',
};

export interface NavOptions {
  /** Dev-only places (Deals, and the Card lab's scenarios) exist only in a dev build, matching `router.ts`. */
  dev: boolean;
  /** A game is running, so the board can be returned to. */
  gameRunning: boolean;
  /**
   * A local-games build (`lib/localMode.ts`): Stats and Batch need the server's database, so they
   * say they are coming soon, and Debug, which reads the server's logs, is left out.
   */
  local?: boolean;
}

const SOON = 'Coming soon';

export function navPlaces(options: NavOptions): NavPlace[] {
  const places: NavPlace[] = [
    {
      key: 'setup',
      group: 'I',
      label: 'New game',
      to: '/',
      description: 'Play, watch or batch a four-seat table',
      routes: ['setup'],
    },
  ];
  if (options.gameRunning) {
    places.push({
      key: 'game',
      group: 'I',
      label: 'Return to game',
      to: '/game',
      description: 'Back to the board of the game in progress',
      routes: ['game'],
    });
  }
  places.push(
    {
      key: 'stats',
      group: 'II',
      label: 'Stats',
      to: '/stats',
      description: options.local ? SOON : 'Standings, matchups and how each deck fares',
      routes: ['stats'],
    },
    {
      key: 'batch',
      group: 'II',
      label: 'Batch runs',
      to: '/batch',
      description: options.local ? SOON : 'Past batch runs and their results',
      routes: ['batch', 'batch-results', 'batch-new'],
    },
  );
  // The Card lab is the Import report in a production build, and the dev-only scenario lab in a
  // dev build. The report is a place of its own in both, so "Card lab" stays lit there. The report
  // asks the server about each card, so a local-games build without the dev lab leaves it out.
  if (options.dev || !options.local)
    places.push({
      key: 'card-test-lab',
      group: 'III',
      label: 'Card lab',
      to: options.dev ? '/card-test-lab' : IMPORT_REPORT_PATH,
      description: options.dev
        ? 'Put single cards through the rules engine'
        : 'Which cards of a refused import still need work',
      routes: ['card-test-lab', 'import-report'],
    });
  if (options.dev) {
    places.push({
      key: 'deals-preview',
      group: 'III',
      label: 'Deals',
      to: '/deals-preview',
      description: 'The deal panel with sample data',
      routes: ['deals-preview'],
    });
  }
  if (options.local) return places;
  places.push({
    key: 'debug',
    group: 'III',
    label: 'Debug',
    to: '/debug',
    description: 'Engine log, AI calls and seeds',
    routes: ['debug'],
  });
  return places;
}

/** Index of the place the route belongs to, or -1 (no warm tick) for a route with no place. */
export function currentPlaceIndex(
  places: readonly NavPlace[],
  routeName: string | null | undefined,
): number {
  if (routeName === null || routeName === undefined) return -1;
  return places.findIndex((place) => place.routes.includes(routeName));
}

/** True for the first place of each group: it carries the group numeral and a tall tick. */
export function startsGroup(places: readonly NavPlace[], index: number): boolean {
  return index === 0 || places[index - 1]?.group !== places[index]?.group;
}

const PAGE_NAMES: Readonly<Record<string, string>> = {
  game: 'Game',
  stats: 'Stats',
  batch: 'Batch runs',
  'batch-results': 'Batch runs',
  'batch-new': 'New batch',
  debug: 'Debug',
  'import-report': 'Import report',
  'card-test-lab': 'Card lab',
  'deals-preview': 'Deals',
  'table-home': 'Multiplayer',
  table: 'Table',
  'not-found': 'Page not found',
};

/** The browser tab's title, so tabs and history entries can be told apart. */
export function documentTitle(routeName: string | null | undefined): string {
  const page = routeName === null || routeName === undefined ? undefined : PAGE_NAMES[routeName];
  return page === undefined ? 'Decktank' : `${page} · Decktank`;
}
