import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { MatMenuModule } from '@angular/material/menu';

import { ToolbarComponent } from './toolbar.component';
import { AppConfigService } from 'src/app/app-config.service';
import { LogbookInfoService } from '../logbook-info.service';
import { ViewsService } from '../views.service';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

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

  it('updates the logbook title and hides it when returning to the overview', () => {
    const logbooks = TestBed.inject(LogbookInfoService);
    spyOn(TestBed.inject(ViewsService), 'getLogbookViews');
    logbooks.logbookInfo = { id: 'book', name: 'Beamtime logbook' };
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.logbook-name-tag').textContent.trim()).toBe(
      'Beamtime logbook',
    );
    logbooks.logbookInfo = { id: 'book', name: 'Renamed logbook' };
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.logbook-name-tag').textContent.trim()).toBe(
      'Renamed logbook',
    );
    logbooks.logbookInfo = null;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.logbook-name-tag')).toBeNull();
  });

  it('should setSearch', () => {
    component.showSearch.set(true);
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('app-search-window'))
      .triggerEventHandler('overviewSearch', 'searched');
    expect(component.searched).toEqual('searched');
  });
});
