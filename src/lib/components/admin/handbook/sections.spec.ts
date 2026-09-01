import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HANDBOOK_SECTIONS } from './sections';

/**
 * Static guards over the handbook, in the shape `src/tests/meta.spec.ts` uses:
 * read the files, assert something the type system cannot.
 *
 * The page itself cannot be rendered — this suite has no component project —
 * and it has no load to drive, which is the point of it. What is left is worth
 * guarding anyway, because every failure below is silent in production: a rail
 * row that scrolls nowhere and a link that 404s both look fine until somebody
 * clicks them, and nobody clicks every row of a reference page.
 */

const DIR = 'src/lib/components/admin/handbook';

/** The section components — the files where topic headings are written. */
const PROSE = [
  'how-it-works.svelte',
  'onboarding.svelte',
  'owner-dashboard.svelte',
  'running-it.svelte'
];

function read(file: string): string {
  return readFileSync(join(DIR, file), 'utf8');
}

describe('the handbook', () => {
  it('gives every rail row a heading to land on, and every heading a rail row', () => {
    // The rail is built from `sections.ts` and the headings are written in
    // prose, so the two can drift in either direction and neither one fails a
    // build. A row naming an anchor nobody wrote scrolls nowhere; a heading no
    // row names is a topic reachable only by scrolling past it.
    //
    // Section ids are excluded: the page renders those headings from the
    // registry itself, so they cannot disagree.
    const named = HANDBOOK_SECTIONS.flatMap((section) =>
      section.topics.map((topic) => topic.id)
    ).sort();

    const written = PROSE.flatMap((file) => [...read(file).matchAll(/\bid="([a-z0-9-]+)"/g)])
      .map((match) => match[1])
      .sort();

    expect(written).toEqual(named);
  });

  it('has a unique id for every anchor', () => {
    // They are DOM ids, `#hash` targets and `{#each}` keys all at once, so a
    // duplicate breaks three things at different moments.
    const ids = HANDBOOK_SECTIONS.flatMap((section) => [
      section.id,
      ...section.topics.map((topic) => topic.id)
    ]);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it('links only routes that still exist', () => {
    // The page's likeliest defect, and an invisible one — a hard-coded link
    // rots the moment a route is renamed, and nothing else in the suite reads a
    // .svelte file's hrefs.
    //
    // In-page anchors (`#topic`) are covered by the parity test above, and the
    // templated paths carry a `{` because they need an id this page cannot
    // have; both are excluded by the pattern rather than by a list.
    const hrefs = readdirSync(DIR)
      .filter((file) => file.endsWith('.svelte'))
      .flatMap((file) => [...read(file).matchAll(/href="(\/[^"#{]*)"/g)])
      .map((match) => match[1]);

    const dead = [...new Set(hrefs)].filter((href) => {
      const dir = join('src/routes', ...href.split('/').filter(Boolean));
      return !statSync(join(dir, '+page.svelte'), { throwIfNoEntry: false })?.isFile();
    });

    expect(dead).toEqual([]);
  });
});
