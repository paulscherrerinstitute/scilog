import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TagService } from './tag.service';
import { matchingTags, tagName, TagSuggestions } from './tag-suggestions';
import { TasksService } from './tasks.service';

describe('tag suggestions', () => {
  it.each([
    ['beamline', 'beamline'],
    ['#beamline', 'beamline'],
    [' ##beamline ', 'beamline'],
    ['# dark frames', 'dark frames'],
    ['C#', 'C#'],
    ['#', ''],
    [undefined, ''],
  ])('reads %j as the tag %j', (typed, name) => {
    expect(tagName(typed)).toBe(name);
  });

  it('matches by prefix, with the exact name first and the given order otherwise', () => {
    const names = ['beamline', 'Beam', 'xray', 'beam', '#beamstop'];
    expect(matchingTags(names, '#beam')).toEqual(['beam', 'Beam', 'beamline', '#beamstop']);
    expect(matchingTags(names, '')).toEqual(names);
  });

  it('lists the tags of entries and tasks once and follows both', () => {
    const entries = signal(['beamline', 'sample']);
    const tasks = signal(['sample', 'nested']);
    TestBed.configureTestingModule({
      providers: [
        { provide: TagService, useValue: { tags: entries } },
        { provide: TasksService, useValue: { tags: tasks } },
      ],
    });
    const { names } = TestBed.inject(TagSuggestions);
    expect(names()).toEqual(['beamline', 'sample', 'nested']);
    tasks.set([]);
    entries.set(['new']);
    expect(names()).toEqual(['new']);
  });
});
