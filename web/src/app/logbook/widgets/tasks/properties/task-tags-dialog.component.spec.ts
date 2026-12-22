import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { TaskTagsDialogComponent } from './task-tags-dialog.component';

describe('TaskTagsDialogComponent', () => {
  function open(available: string[]) {
    TestBed.configureTestingModule({
      imports: [TaskTagsDialogComponent],
      providers: [{ provide: MAT_DIALOG_DATA, useValue: { selected: [], available } }],
    });
    return TestBed.createComponent(TaskTagsDialogComponent).componentInstance;
  }

  it('selects the existing tag when it is typed with a #', () => {
    const dialog = open(['beamline', 'other']);
    dialog.search.set('#beamline');
    expect(dialog.choices()).toEqual(['beamline']);
    expect(dialog.canAdd()).toBe(false);
    dialog.add();
    expect(dialog.selected()).toEqual(['beamline']);
    expect(dialog.choices()).toEqual(['beamline', 'other']);
  });

  it('creates a tag without the # and keeps spaces', () => {
    const dialog = open([]);
    dialog.search.set('#');
    expect(dialog.canAdd()).toBeFalsy();
    dialog.add();
    expect(dialog.selected()).toEqual([]);
    dialog.search.set('#dark frames');
    dialog.add();
    expect(dialog.selected()).toEqual(['dark frames']);
  });
});
