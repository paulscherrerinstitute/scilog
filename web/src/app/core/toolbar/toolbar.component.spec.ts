import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';

import { ToolbarComponent } from './toolbar.component';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { SearchWindowComponent } from '../../logbook/core/search-window/search-window.component';
import { SearchRequestService } from '../search-request.service';
import { DashboardEditService } from '../dashboard-edit.service';

const getConfig = () => ({});

/** The search itself has its own tests. Here it only shows what the bar hands to it. */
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

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule, MatDialogModule, ToolbarComponent],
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
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(ToolbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should setSearch', () => {
    component.showSearch = true;
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('app-search-window'))
      .triggerEventHandler('overviewSearch', 'searched');
    expect(component.searched).toEqual('searched');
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

      expect(component.showSearch).toBeFalse();
    });
  });

  it('gives the focus back when the search closes', () => {
    component.isLogbookOpen = true;
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.searchButton');
    button.focus();
    component.openSearch();
    fixture.detectChanges();
    button.blur();
    component.closeSearch();
    expect(document.activeElement).toBe(button);
  });
});
