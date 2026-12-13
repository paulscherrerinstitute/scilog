import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { MatMenuModule } from '@angular/material/menu';

import { ToolbarComponent } from './toolbar.component';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { SearchWindowComponent } from '../../logbook/core/search-window/search-window.component';
import { DashboardEditService } from '../dashboard-edit.service';

const getConfig = () => ({});

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-search-window',
  template: '',
})
class SearchWindowStubComponent {
  @Input() configsArray: unknown;
  @Input() searched: string;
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

  describe('the button that edits the dashboard', () => {
    const button = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector('[aria-label="Edit dashboard"]');
    let edit: DashboardEditService;

    beforeEach(() => (edit = TestBed.inject(DashboardEditService)));

    it('keeps views available while editing the dashboard', () => {
      component['logbookService'].logbookInfo = { name: 'Book' };
      const select = vi
        .spyOn(component['viewService'], 'setView')
        .mockImplementation(() => undefined);
      edit.editing.set(true);
      fixture.detectChanges();
      const views: HTMLButtonElement = fixture.nativeElement.querySelector('[aria-label="Views"]');
      expect(views.disabled).toBe(false);
      component.loadView(0);
      expect(select).toHaveBeenCalledExactlyOnceWith(0);
    });

    it('is there only with a dashboard that can be rearranged', () => {
      expect(button()).toBeNull();
      edit.available.set(true);
      fixture.detectChanges();
      expect(button()).not.toBeNull();
    });

    it('asks the dashboard and shows whether it is being edited', () => {
      const asked = vi.fn();
      edit.toggles.subscribe(asked);
      Object.assign(component['viewService'], {
        view: () => ({ configuration: { widgetConfig: [] } }),
      });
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
