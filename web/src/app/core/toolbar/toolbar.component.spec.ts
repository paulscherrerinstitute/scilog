import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { MatMenuModule } from '@angular/material/menu';

import { ToolbarComponent } from './toolbar.component';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { DashboardEditService } from '../dashboard-edit.service';

const getConfig = () => ({});

describe('ToolbarComponent', () => {
  let component: ToolbarComponent;
  let fixture: ComponentFixture<ToolbarComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule, MatDialogModule, MatMenuModule, ToolbarComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(ToolbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('the button that edits the dashboard', () => {
    const button = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector('[aria-label="Edit dashboard"]');
    let edit: DashboardEditService;

    beforeEach(() => (edit = TestBed.inject(DashboardEditService)));

    it('is there only with a dashboard that can be rearranged', () => {
      expect(button()).toBeNull();
      edit.available.set(true);
      fixture.detectChanges();
      expect(button()).not.toBeNull();
    });

    it('asks the dashboard and shows whether it is being edited', () => {
      const asked = jasmine.createSpy('asked');
      edit.toggles.subscribe(asked);
      edit.available.set(true);
      fixture.detectChanges();
      expect(button().getAttribute('aria-pressed')).toBe('false');

      button().click();
      edit.editing.set(true);
      fixture.detectChanges();

      expect(asked).toHaveBeenCalledTimes(1);
      expect(button().getAttribute('aria-pressed')).toBe('true');
    });
  });
});
