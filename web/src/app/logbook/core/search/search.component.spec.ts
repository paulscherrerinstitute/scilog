import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchComponent } from './search.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('SearchComponent', () => {
  let component: SearchComponent;
  let fixture: ComponentFixture<SearchComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BrowserAnimationsModule, SearchComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SearchComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('sends each search jump once to the currently mounted feed', () => {
    component.config = { general: { title: 'Beam' }, filter: { targetId: 'A' }, view: {} };
    const service = component['scrollToElementService'];
    const first = vi.fn();
    const next = vi.fn();
    const closed = vi.spyOn(component.closed, 'emit');
    const initial = service.$selectedItem.subscribe(first);
    component.selectedSnippet({ id: 'one' });
    expect(first).toHaveBeenCalledExactlyOnceWith({
      event: { id: 'one' },
      config: component.config,
    });
    expect(closed).toHaveBeenCalledOnce();
    initial.unsubscribe();
    const remounted = service.$selectedItem.subscribe(next);
    expect(next).not.toHaveBeenCalled();
    component.selectedSnippet({ id: 'two' });
    expect(next).toHaveBeenCalledExactlyOnceWith({
      event: { id: 'two' },
      config: component.config,
    });
    remounted.unsubscribe();
  });
});
