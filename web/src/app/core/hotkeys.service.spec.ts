import { TestBed } from '@angular/core/testing';

import { Hotkeys } from './hotkeys.service';
import {
  MatDialogModule,
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialog,
} from '@angular/material/dialog';

describe('Hotkeys', () => {
  let service: Hotkeys;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        // { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: MatDialog, useValue: {} },
      ],
      imports: [MatDialogModule],
    });
    service = TestBed.inject(Hotkeys);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('lists a shortcut that is handled elsewhere until it is gone', () => {
    const description = { label: 'Send the entry', group: 'Logbook' };
    const listed = service.listShortcut('meta.enter', description);
    expect(service.hotkeys.get('meta.enter')).toEqual(description);
    listed.unsubscribe();
    expect(service.hotkeys.has('meta.enter')).toBe(false);
  });

  it('keeps a listed shortcut while another logbook still uses it', () => {
    const description = { label: 'Submit content', group: 'Logbook' };
    const first = service.listShortcut('meta.enter', description);
    const second = service.listShortcut('meta.enter', description);
    first.unsubscribe();
    expect(service.hotkeys.get('meta.enter')).toEqual(description);
    second.unsubscribe();
    expect(service.hotkeys.has('meta.enter')).toBe(false);
  });
});
