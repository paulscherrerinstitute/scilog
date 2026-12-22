import { WidgetItemConfig } from '@model/config';
import { FeedTagFilter, withTags } from './feed-tag-filter';
import { matchesFeed } from './logbook-feed';
import { entryTagClauses } from '@shared/tag-filter';

describe('FeedTagFilter', () => {
  let filter: FeedTagFilter;
  let changes: number;

  beforeEach(() => {
    filter = new FeedTagFilter();
    changes = 0;
    filter.changed.subscribe(() => changes++);
  });

  it('collects tags once each and tells the feed', () => {
    filter.add('plan');
    filter.add('S1');
    filter.add('plan');

    expect(filter.tags()).toEqual(['plan', 'S1']);
    expect(filter.active()).toBe(true);
    expect(changes).toBe(2);
  });

  it('removes and clears only what is there', () => {
    filter.clear();
    filter.remove('plan');
    expect(changes).toBe(0);

    filter.add('plan');
    filter.add('S1');
    filter.remove('plan');
    expect(filter.tags()).toEqual(['S1']);
    filter.clear();
    expect(filter.active()).toBe(false);
    expect(changes).toBe(4);
  });

  it('names the entry a tag was picked on', () => {
    const entries: (string | undefined)[] = [];
    filter.changed.subscribe((entry) => entries.push(entry));

    filter.add('plan', 'entry-1');
    filter.remove('plan');

    expect(entries).toEqual(['entry-1', undefined]);
  });

  it('forgets the tags quietly on reset', () => {
    filter.add('plan');
    filter.reset();

    expect(filter.tags()).toEqual([]);
    expect(changes).toBe(1);
  });
});

describe('withTags', () => {
  const config = (filter: WidgetItemConfig['filter']): WidgetItemConfig => ({
    general: {},
    filter: { targetId: 'book', ...filter },
    view: {},
  });

  it('leaves the view as it is without tags', () => {
    const view = config({ tags: ['ops'] });
    expect(withTags(view, [])).toBe(view);
  });

  it('asks entries for every picked tag on top of the view and keeps the view unchanged', () => {
    const view = config({ tags: ['ops', 'beam'], excludeTags: ['draft'] });
    const narrowed = withTags(view, ['plan', 'S1']);

    expect(view.filter.entryTags).toBeUndefined();
    expect(narrowed.filter).toEqual({ ...view.filter, entryTags: ['plan', 'S1'] });
    expect(entryTagClauses(narrowed.filter)).toHaveLength(4);
    const shown = (tags: string[]) => matchesFeed(narrowed.filter, { parentId: 'book', tags });
    expect(shown(['ops', 'plan', 'S1'])).toBe(true);
    expect(shown(['ops', 'plan'])).toBe(false);
    expect(shown(['plan', 'S1'])).toBe(false);
    expect(shown(['ops', 'plan', 'S1', 'draft'])).toBe(false);
  });

  it.each(['comment', 'quote'] as const)(
    'keeps a %s without the picked tags, as long as the view shows it',
    (linkType) => {
      const narrowed = withTags(config({ tags: ['ops'] }), ['plan']);
      const shown = (tags: string[]) =>
        matchesFeed(narrowed.filter, { parentId: 'entry', linkType, tags });

      expect(shown(['ops'])).toBe(true);
      expect(shown(['plan'])).toBe(false);
    },
  );
});
