import { ResizedDirective } from '@shared/directives/resized.directive';
import { ResizedStubDirective } from 'src/testing/resized-stub.directive';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { Event, NavigationCancel, NavigationEnd, NavigationSkipped, Router } from '@angular/router';
import { AppConfigService } from '../app-config.service';

import { LogbookComponent } from './logbook.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('LogbookComponent', () => {
  const originalWidth = window.innerWidth;
  const originalHeight = window.innerHeight;
  afterEach(() => {
    window.innerWidth = originalWidth;
    window.innerHeight = originalHeight;
  });

  let component: LogbookComponent;
  let fixture: ComponentFixture<LogbookComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, LogbookComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(LogbookComponent, {
        remove: { imports: [ResizedDirective] },
        add: { imports: [ResizedStubDirective] },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(LogbookComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should set mobile true', () => {
    window.innerWidth = 10;
    component['setMobileDependentOptions']();
    expect(component.mobile).toEqual(true);
    expect(component.sidenavOpened).toEqual(false);
    expect(component.sidenavOver).toEqual('over');
  });

  it('uses the phone menu from the same width as the layout', () => {
    window.innerWidth = 959;
    component['setMobileDependentOptions']();
    expect(component.mobile).toBe(true);
    window.innerWidth = 960;
    component['setMobileDependentOptions']();
    expect(component.mobile).toBe(false);
  });

  it('should set mobile false', () => {
    window.innerWidth = 2000;
    component['setMobileDependentOptions']();
    expect(component.mobile).toEqual(false);
    expect(component.sidenavOpened).toEqual(true);
    expect(component.sidenavOver).toEqual('side');
  });

  describe('on a phone', () => {
    let rail: HTMLElement;

    beforeEach(() => {
      window.innerWidth = 10;
      component.onResized();
      fixture.detectChanges();
      rail = fixture.nativeElement.querySelector('#logbook-menu');
    });

    it('keeps the menu closed until the menu button opens it', () => {
      expect(rail.classList).not.toContain('rail--open');
      component.openMenu();
      fixture.detectChanges();
      expect(rail.classList).toContain('rail--open');
      expect(fixture.nativeElement.querySelector('.shell__scrim')).toBeTruthy();
    });

    it('closes the menu with Escape, a tap beside it or the menu button', () => {
      for (const close of [
        () => rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
        () => fixture.nativeElement.querySelector('.shell__scrim').click(),
        () => component.openMenu(),
      ]) {
        component.openMenu();
        fixture.detectChanges();
        close();
        fixture.detectChanges();
        expect(rail.classList).not.toContain('rail--open');
      }
    });

    it('closes the menu after a choice, also of the open page or when the reader stays', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: 'refused', canActivate: [() => false], children: [] }]);
      let last: Event;
      router.events.subscribe((event) => (last = event));
      for (const [url, end] of [
        ['/', NavigationEnd],
        ['/', NavigationSkipped],
        ['/refused', NavigationCancel],
      ] as const) {
        component.openMenu();
        await router.navigateByUrl(url);
        expect(last).toBeInstanceOf(end);
        fixture.detectChanges();
        expect(rail.classList).not.toContain('rail--open');
      }
    });

    it('keeps the menu open when the browser only changes its height', () => {
      component.openMenu();
      window.innerHeight = originalHeight - 200;
      component.onResized();
      expect(component.sidenavOpened).toBe(true);
    });
  });

  it('opens the logbook of its address, also when another one is still open', async () => {
    const info = component['logbookInfo'];
    const load = vi.spyOn(info, 'getLogbookInfo').mockResolvedValue(undefined);
    vi.spyOn(info, 'updateViews').mockReturnValue(undefined);
    vi.spyOn(component['tags'], 'updateTags').mockResolvedValue(undefined);
    component.logbookId = 'first';
    info.logbookInfo = { id: 'first' };
    await component.updateLogbookInfo();
    expect(load).not.toHaveBeenCalled();

    info.logbookInfo = { id: 'second' };
    await component.updateLogbookInfo();
    expect(load.mock.calls).toEqual([['first']]);
    expect(info.logbookInfo, 'nothing of the second one is left meanwhile').toBeNull();
  });

  it('should call touchLogbook on init', () => {
    const logbookDataServiceSpy = vi.spyOn(component['logbookDataService'], 'touchLogbook');
    component.ngOnInit();
    expect(logbookDataServiceSpy).toHaveBeenCalledWith(component.logbookId);
  });
});
