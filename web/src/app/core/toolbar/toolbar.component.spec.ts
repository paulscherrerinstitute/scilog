import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { MatMenuModule } from '@angular/material/menu';

import { ToolbarComponent } from './toolbar.component';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { SearchWindowComponent } from '../../logbook/core/search-window/search-window.component';
import { SearchRequestService } from '../search-request.service';
import { DashboardEditService } from '../dashboard-edit.service';

const getConfig = () => ({ lbBaseURL: 'https://api.example/api/v1/' });

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-search-window',
  template: '',
})
class SearchWindowStubComponent {
  @Input() configsArray: unknown;
  @Input() searched: string;
  @Input() query: string;
  @Output() closed = new EventEmitter<void>();
  @Output() overviewSearch = new EventEmitter<string>();
}

describe('ToolbarComponent', () => {
  let component: ToolbarComponent;
  let fixture: ComponentFixture<ToolbarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, MatDialogModule, MatMenuModule, ToolbarComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(ToolbarComponent, {
        add: { imports: [SearchWindowStubComponent] },
        remove: { imports: [SearchWindowComponent] },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ToolbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('logs out to the local login page when OAuth is not configured', () => {
    const logout = vi.spyOn(component['authService'], 'logout').mockImplementation(() => undefined);
    const token = vi.spyOn(component['cookie'], 'idToken', 'set');
    const clear = vi.spyOn(component['cookie'], 'clearIdToken').mockImplementation(() => undefined);
    const location = { href: '' };
    Object.defineProperty(component, 'location', { value: location });
    component.appConfig = {};
    component.logout();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(token).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('/login');
  });

  it('preserves the configured OAuth logout redirect', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) =>
      key === 'id_token' ? 'oauth-token' : null,
    );
    const clear = vi.spyOn(component['cookie'], 'clearIdToken').mockImplementation(() => undefined);
    const token = vi.spyOn(component['cookie'], 'idToken', 'set').mockImplementation(() => {
      expect(clear).toHaveBeenCalledTimes(1);
    });
    const logout = vi.spyOn(component['authService'], 'logout').mockImplementation(() => {
      expect(token).toHaveBeenCalledExactlyOnceWith('oauth-token');
    });
    const location = { href: '' };
    Object.defineProperty(component, 'location', { value: location });
    component.appConfig = {
      lbBaseURL: 'https://api.example/v1',
      oAuth2Endpoint: { displayText: 'Login', authURL: 'auth/oidc' },
    };
    component.logout();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(token).toHaveBeenCalledExactlyOnceWith('oauth-token');
    expect(logout).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('https://api.example/v1/auth/oidc/logout');
  });

  it('opens About from the account menu, shows the release, and returns focus on close', async () => {
    const account: HTMLButtonElement =
      fixture.nativeElement.querySelector('[aria-label="Account"]');
    account.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (button) => button.textContent.includes('About SciLog'),
    );
    expect(item).toBeDefined();
    item.click();
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('https://api.example/api/v1/health/live').flush({ releaseId: '9.8.7' });
    await fixture.whenStable();
    expect(document.querySelector('app-about .about__version').textContent.trim()).toBe(
      'Version 9.8.7',
    );

    component.openAbout();
    expect(TestBed.inject(MatDialog).openDialogs).toHaveLength(1);
    http.expectNone('https://api.example/api/v1/health/live');
    document.querySelector<HTMLButtonElement>('app-about button').click();
    await fixture.whenStable();
    expect(document.querySelector('app-about')).toBeNull();
    expect(document.activeElement).toBe(account);
  });

  it('should setSearch', () => {
    component.showSearch = true;
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('app-search-window'))
      .triggerEventHandler('overviewSearch', 'searched');
    expect(component.searched).toEqual('searched');
  });

  describe('the search over the page', () => {
    beforeEach(() => {
      component.isLogbookOpen = true;
      fixture.detectChanges();
    });

    it('keeps the keyboard inside it and gives the focus back when it closes', () => {
      const button: HTMLElement = fixture.nativeElement.querySelector('.searchButton');
      button.focus();

      component.openSearch();
      fixture.detectChanges();
      const panel: HTMLElement = fixture.nativeElement.querySelector('.search-layer__panel');
      expect(panel.getAttribute('role')).toBe('dialog');
      expect(panel.getAttribute('aria-modal')).toBe('true');
      expect(panel.previousElementSibling.classList).toContain('cdk-focus-trap-anchor');
      expect(panel.nextElementSibling.classList).toContain('cdk-focus-trap-anchor');

      component.closeSearch();
      fixture.detectChanges();
      expect(document.activeElement).toBe(button);
    });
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
      const asked = vi.fn();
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

  describe('search asked for from the page', () => {
    const search = (): SearchWindowStubComponent | undefined =>
      fixture.debugElement.query(By.css('app-search-window'))?.componentInstance;

    beforeEach(() => {
      component.isLogbookOpen = true;
    });

    it('opens the search with what to look for', () => {
      expect(search()).toBeUndefined();

      TestBed.inject(SearchRequestService).open('#handover');
      fixture.detectChanges();

      expect(search().query).toBe('#handover');
    });

    it('opens the search empty again for its button and its shortcut', () => {
      TestBed.inject(SearchRequestService).open('#handover');
      fixture.detectChanges();
      search().closed.emit();
      fixture.detectChanges();
      expect(search()).toBeUndefined();

      component.openSearch();
      fixture.detectChanges();

      expect(search().query).toBe('');
    });

    it('does not listen any more once the bar is gone', () => {
      fixture.destroy();

      TestBed.inject(SearchRequestService).open('#handover');

      expect(component.showSearch).toBe(false);
    });
  });
});
