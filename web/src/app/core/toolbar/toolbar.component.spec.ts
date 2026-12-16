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
import { DashboardState } from '../dashboard-state';
import { SearchWindowComponent } from '../../logbook/core/search-window/search-window.component';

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
  @Input() feed: unknown;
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
        DashboardState,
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
    component.showSearch.set(true);
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('app-search-window'))
      .triggerEventHandler('overviewSearch', 'searched');
    expect(component.searched).toEqual('searched');
  });

  it('closes the old search when navigation reuses the toolbar for a different book', () => {
    const books = component['logbookService'];
    books.logbookInfo = { id: 'a', name: 'A' };
    Object.assign(component['viewService'], {
      view: () => ({ configuration: { widgetConfig: [] } }),
    });
    component.openSearch();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-search-window')).toBeTruthy();
    books.logbookInfo = { id: 'b', name: 'B' };
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-search-window')).toBeNull();
  });

  it('opens another view only when the dashboard lets this one go', () => {
    const open = vi.spyOn(component['viewService'], 'setView').mockImplementation(() => undefined);
    vi.spyOn(component['viewService'], 'canSelectView').mockReturnValue(true);
    const mayChange = vi.spyOn(TestBed.inject(DashboardState), 'mayChangeView');
    mayChange.mockReturnValue(false);
    component.loadView(1);
    expect(open).not.toHaveBeenCalled();
    mayChange.mockReturnValue(true);
    component.loadView(1);
    expect(open).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('does not ask about a draft for a view that cannot be opened yet', () => {
    vi.spyOn(component['viewService'], 'canSelectView').mockReturnValue(false);
    const mayChange = vi.spyOn(TestBed.inject(DashboardState), 'mayChangeView');
    component.loadView(0);
    expect(mayChange).not.toHaveBeenCalled();
  });

  describe('the search for logbooks', () => {
    let searches: string[];
    const field = (): HTMLInputElement =>
      fixture.nativeElement.querySelector('input[aria-label="Search logbooks"]');
    const type = (text: string) => {
      field().value = text;
      field().dispatchEvent(new Event('input'));
    };

    beforeEach(() => {
      vi.useFakeTimers();
      searches = [];
      component.overviewSearch.subscribe((search) => searches.push(search));
    });

    afterEach(() => vi.useRealTimers());

    it('searches once the typing pauses, without Enter, and drops the spaces around', async () => {
      type(' bea');
      await vi.advanceTimersByTimeAsync(100);
      type(' beam ');
      await vi.advanceTimersByTimeAsync(200);
      expect(searches).toEqual([]);
      await vi.advanceTimersByTimeAsync(100);
      expect(searches).toEqual(['beam']);
      expect(component.searched).toBe('beam');
    });

    it('drops a search still waiting when the field is cleared with Escape', async () => {
      type('beam');
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await vi.advanceTimersByTimeAsync(300);
      expect(searches).toEqual([]);
      expect(field().value).toBe('');
    });

    it('drops a search still waiting when the bar goes away', async () => {
      type('beam');
      fixture.destroy();
      await vi.advanceTimersByTimeAsync(300);
      expect(searches).toEqual([]);
    });
  });

  describe('the search over the page', () => {
    beforeEach(() => {
      component['logbookService'].logbookInfo = { name: 'Book' };
      fixture.detectChanges();
    });

    it('allows book-scoped search after a view load failure', () => {
      Object.assign(component['viewService'], {
        view: () => null,
        loadError: () => new Error('offline'),
      });
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      const button: HTMLButtonElement = fixture.nativeElement.querySelector('.searchButton');
      expect(button.disabled).toBe(false);
      component.openSearch();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.search-layer__panel')).toBeTruthy();
    });

    it('keeps the keyboard inside it and gives the focus back when it closes', () => {
      Object.assign(component['viewService'], {
        view: () => ({ configuration: { widgetConfig: [] } }),
      });
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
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

  describe('search asked for from the page', () => {
    const search = (): SearchWindowStubComponent | undefined =>
      fixture.debugElement.query(By.css('app-search-window'))?.componentInstance;

    beforeEach(() => {
      component['logbookService'].logbookInfo = { name: 'Book' };
      Object.assign(component['viewService'], {
        view: () => ({ configuration: { widgetConfig: [] } }),
      });
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
    });

    const feed = { general: { title: 'Shift' }, filter: {}, view: {} };

    it('opens the search with what to look for and the feed to look in', () => {
      expect(search()).toBeUndefined();

      TestBed.inject(DashboardState).searchRequests.next({ query: '#handover', feed });
      fixture.detectChanges();

      expect(search().query).toBe('#handover');
      expect(search().feed).toBe(feed);
    });

    const button = (): HTMLElement =>
      fixture.nativeElement.querySelector('.bar__search[aria-label="Search this logbook"]');
    const shortcut = () =>
      document.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'F', shiftKey: true, ctrlKey: true }),
      );

    for (const [name, press] of [
      ['button', () => button().click()],
      ['shortcut', shortcut],
    ] as const) {
      it(`opens the search empty again, in no feed of its own, for its ${name}`, () => {
        TestBed.inject(DashboardState).searchRequests.next({ query: '#handover', feed });
        fixture.detectChanges();
        search().closed.emit();
        fixture.detectChanges();
        expect(search()).toBeUndefined();

        press();
        fixture.detectChanges();

        expect(search().query).toBe('');
        expect(search().feed).toBeUndefined();
      });
    }

    it('does not listen any more once the bar is gone', () => {
      fixture.destroy();

      TestBed.inject(DashboardState).searchRequests.next({ query: '#handover' });

      expect(component.showSearch()).toBe(false);
    });
  });
});
