import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HANDBOOK_SECTIONS } from './sections';
import { HANDBOOK_TOPICS } from './topics';

// Static guards over the handbook: read the files, assert what the type system
// cannot. Every failure below is silent in production.

const DIR = 'src/lib/components/admin/handbook';

/** The section components, where topic headings are written. */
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
    // Section ids are excluded: the page renders those headings from the registry itself.
    const named = HANDBOOK_SECTIONS.flatMap((section) =>
      section.topics.map((topic) => topic.id)
    ).sort();

    const written = PROSE.flatMap((file) => [...read(file).matchAll(/\bid="([a-z0-9-]+)"/g)])
      .map((match) => match[1])
      .sort();

    expect(written).toEqual(named);
  });

  it('names each topic once, so the contents and the headings say the same words', () => {
    // `Topic` and `Step` print the registry's title for their id (`topics.ts`);
    // a `title` written in the prose would be a second name that could drift.
    const retitled = PROSE.filter((file) => /<(?:Topic|Step)\b[^>]*\btitle=/.test(read(file)));
    expect(retitled).toEqual([]);

    for (const topic of HANDBOOK_SECTIONS.flatMap((section) => section.topics)) {
      expect(topic.title).toBe(HANDBOOK_TOPICS[topic.id]);
    }
    // Every registered heading is in the contents, and nothing else is.
    expect(HANDBOOK_SECTIONS.flatMap((section) => section.topics.map((t) => t.id)).sort()).toEqual(
      Object.keys(HANDBOOK_TOPICS).sort()
    );
  });

  it('writes anchors only in the prose', () => {
    // A literal id anywhere else (a figure, a primitive) would be a heading the
    // rail cannot reach. The primitives take theirs as a prop, written `{id}`.
    const stray = readdirSync(DIR)
      .filter((file) => file.endsWith('.svelte') && !PROSE.includes(file))
      .filter((file) => /\bid="[a-z0-9-]+"/.test(read(file)));

    expect(stray).toEqual([]);
  });

  it('has a unique id for every anchor', () => {
    // DOM ids, `#hash` targets and `{#each}` keys at once.
    const ids = HANDBOOK_SECTIONS.flatMap((section) => [
      section.id,
      ...section.topics.map((topic) => topic.id)
    ]);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it('links only routes that still exist', () => {
    // In-page anchors (`#topic`) are covered above, and templated paths carry
    // a `{`; both are excluded by the pattern.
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
