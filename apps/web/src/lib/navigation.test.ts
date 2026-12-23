import { describe, expect, it } from 'vitest';
import { currentPlaceIndex, documentTitle, navPlaces, startsGroup } from './navigation';

describe('navigation places', () => {
  it('lists the production places in group order', () => {
    const labels = navPlaces({ dev: false, gameRunning: false }).map((p) => p.label);
    expect(labels).toEqual(['New game', 'Stats', 'Batch runs', 'Card lab', 'Debug']);
  });

  it('adds the dev-only places and the way back to a running game', () => {
    const labels = navPlaces({ dev: true, gameRunning: true }).map((p) => p.label);
    expect(labels).toEqual([
      'New game',
      'Return to game',
      'Stats',
      'Batch runs',
      'Card lab',
      'Deals',
      'Debug',
    ]);
  });

  it('shows Stats and Batch as coming soon and leaves Debug out of a local-games build', () => {
    const places = navPlaces({ dev: false, gameRunning: false, local: true });
    expect(places.map((p) => [p.label, p.description])).toEqual([
      ['New game', 'Play, watch or batch a four-seat table'],
      ['Stats', 'Coming soon'],
      ['Batch runs', 'Coming soon'],
    ]);
  });

  it('finds the current place by route name, including batch results', () => {
    const places = navPlaces({ dev: false, gameRunning: false });
    expect(currentPlaceIndex(places, 'stats')).toBe(1);
    expect(currentPlaceIndex(places, 'batch-results')).toBe(2);
    expect(currentPlaceIndex(places, 'batch-new')).toBe(2);
    expect(currentPlaceIndex(places, 'batch')).toBe(2);
    expect(currentPlaceIndex(places, 'game')).toBe(-1);
    expect(currentPlaceIndex(places, undefined)).toBe(-1);
  });

  it('lights the Card lab on the Import report, which is its page in a production build', () => {
    const production = navPlaces({ dev: false, gameRunning: false });
    const here = currentPlaceIndex(production, 'import-report');
    expect(production[here]).toMatchObject({ label: 'Card lab', to: '/workshop/import-report' });
    const dev = navPlaces({ dev: true, gameRunning: false });
    expect(dev[currentPlaceIndex(dev, 'import-report')]).toMatchObject({
      label: 'Card lab',
      to: '/card-test-lab',
    });
  });

  it('marks the first place of each group', () => {
    const places = navPlaces({ dev: true, gameRunning: false });
    const starts = places.map((_, i) => startsGroup(places, i));
    // New game | Stats, Batch runs | Card lab, Deals, Debug
    expect(starts).toEqual([true, true, false, true, false, false]);
  });
});

describe('documentTitle', () => {
  it('names the page, and leaves the front page as the site', () => {
    expect(documentTitle('stats')).toBe('Stats · Decktank');
    expect(documentTitle('setup')).toBe('Decktank');
    expect(documentTitle(undefined)).toBe('Decktank');
  });

  it('names every place in the ruler but the front page', () => {
    const routes = navPlaces({ dev: true, gameRunning: true }).flatMap((place) => place.routes);
    for (const route of routes.filter((name) => name !== 'setup'))
      expect(documentTitle(route)).toMatch(/ · Decktank$/);
  });
});
