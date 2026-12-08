import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActionsMenuComponent } from './actions-menu.component';
import { UserPreferencesService } from 'src/app/core/user-preferences.service';
import { MatMenuModule } from '@angular/material/menu';

class UserPreferencesMock {
  userInfo = {
    roles: ['roles'],
  };
}

describe('ActionsMenuComponent', () => {
  let component: ActionsMenuComponent;
  let fixture: ComponentFixture<ActionsMenuComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatMenuModule, ActionsMenuComponent],
      providers: [{ provide: UserPreferencesService, useClass: UserPreferencesMock }],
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
});
