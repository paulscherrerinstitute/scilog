import { TestBed } from '@angular/core/testing';
import { FeedFilterService } from './feed-filter.service';

describe('FeedFilterService', () => {
  let service: FeedFilterService;
  let changes: number;

  beforeEach(() => {
    service = TestBed.inject(FeedFilterService);
    changes = 0;
    service.changed$.subscribe(() => changes++);
  });

  it('collects tags, authors and words, and takes them out again', () => {
    expect(service.active()).toBeFalse();
    service.addTag('plan');
    service.addTag('plan');
    service.addAuthor('mara@psi.ch');
    service.setText(' beam ');
    expect(service.filter()).toEqual({ tags: ['plan'], authors: ['mara@psi.ch'], text: 'beam' });
    expect(changes).toBe(3);
    service.removeTag('plan');
    service.removeAuthor('mara@psi.ch');
    service.setText('');
    expect(service.active()).toBeFalse();
    expect(changes).toBe(6);
  });

  it('starts another logbook without a filter', () => {
    service.openLogbook('one');
    service.addTag('plan');
    service.openLogbook('one');
    expect(service.active()).toBeTrue();
    service.openLogbook('two');
    expect(service.active()).toBeFalse();
  });

  it('has nothing to say when there is nothing to clear', () => {
    service.clear();
    expect(changes).toBe(0);
  });
});
