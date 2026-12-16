import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActionsMenuComponent } from './actions-menu.component';
import { UserPreferencesService } from 'src/app/core/user-preferences.service';
import { MatMenuModule } from '@angular/material/menu';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ConfirmDialogComponent } from 'src/app/core/confirm/confirm-dialog.component';
import { Logbooks } from 'src/app/core/model/logbooks';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

describe('ActionsMenuComponent', () => {
  let component: ActionsMenuComponent;
  let fixture: ComponentFixture<ActionsMenuComponent>;
  let answer: unknown;
  const dialog = { open: vi.fn(() => ({ afterClosed: () => of(answer) })) };

  beforeEach(async () => {
    dialog.open.mockClear();
    await TestBed.configureTestingModule({
      imports: [MatMenuModule, ActionsMenuComponent],
      providers: [
        { provide: UserPreferencesService, useClass: UserPreferencesMock },
        { provide: MatDialog, useValue: dialog },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ActionsMenuComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should enableActions', () => {
    const isAllowedSpy = vi
      .spyOn(component['isAllowedService'], 'isAnyEditAllowed')
      .mockReturnValue(undefined);
    component['enableActions']();
    expect(isAllowedSpy).toHaveBeenCalledTimes(1);
  });

  describe('deleting a logbook', () => {
    let deleted: string[];

    beforeEach(() => {
      component.logbook = { id: 'lb1', name: 'Beamtime' } as Logbooks;
      deleted = [];
      component.logbookDelete.subscribe((id) => deleted.push(id));
    });

    it('asks first and deletes once the question is confirmed', async () => {
      answer = true;
      await component.deleteLogbook();
      expect(dialog.open).toHaveBeenCalledWith(
        ConfirmDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            title: 'Delete “Beamtime”?',
            confirmLabel: 'Delete logbook',
            danger: true,
          }),
        }),
      );
      expect(deleted).toEqual(['lb1']);
    });

    it('keeps the logbook when the question is cancelled or dismissed', async () => {
      answer = false;
      await component.deleteLogbook();
      answer = undefined;
      await component.deleteLogbook();
      expect(dialog.open).toHaveBeenCalledTimes(2);
      expect(deleted).toEqual([]);
    });
  });
});
