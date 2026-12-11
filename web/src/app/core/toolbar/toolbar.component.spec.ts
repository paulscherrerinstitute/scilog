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
import { ViewsService } from '../views.service';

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
    component.showSearch = true;
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('app-search-window'))
      .triggerEventHandler('overviewSearch', 'searched');
    expect(component.searched).toEqual('searched');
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

  it('asks the open page before it changes the view', () => {
    const views = TestBed.inject(ViewsService);
    const view = (id: string) => ({
      id,
      name: id,
      configuration: { widgetConfig: [], isTemplate: false },
    });
    views.views = [view('one'), view('two')];
    views.setView(0);
    component.isLogbookOpen = true;
    const page = views.guardViewChange(() => false);
    const choose = (name: string) => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[aria-label="Views"]').click();
      fixture.detectChanges();
      const options = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      options.find((option) => option.textContent.trim() === name).click();
    };
    choose('two');
    expect(views.view.id).toBe('one');
    page.unsubscribe();
    choose('two');
    expect(views.view.id).toBe('two');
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
});
