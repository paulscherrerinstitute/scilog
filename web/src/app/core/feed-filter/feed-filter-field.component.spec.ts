import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { TagService } from '@shared/tag.service';
import { FeedFilterFieldComponent } from './feed-filter-field.component';
import { FeedFilterService } from './feed-filter.service';

describe('FeedFilterFieldComponent', () => {
  let fixture: ComponentFixture<FeedFilterFieldComponent>;
  let filter: FeedFilterService;
  let input: HTMLInputElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FeedFilterFieldComponent],
      providers: [
        {
          provide: TagService,
          useValue: { updateTags: async () => {}, getTags: async () => ['plan', 'handover', 'S1'] },
        },
        {
          provide: LogbookItemDataService,
          useValue: { getAuthors: async () => ['mara.keller@psi.ch', 'bec'] },
        },
      ],
    });
    fixture = TestBed.createComponent(FeedFilterFieldComponent);
    fixture.componentRef.setInput('logbookId', 'book');
    fixture.detectChanges();
    filter = TestBed.inject(FeedFilterService);
    input = fixture.nativeElement.querySelector('input');
  });

  const write = (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    tick(300);
    fixture.detectChanges();
  };
  const offered = () =>
    [...document.querySelectorAll('mat-option')].map((option) => option.textContent.trim());
  const open = () => {
    input.dispatchEvent(new Event('focusin'));
    input.dispatchEvent(new Event('focus'));
    tick();
    fixture.detectChanges();
  };

  it('filters by the words that are written', fakeAsync(() => {
    write('beam lost');
    expect(filter.filter().text).toBe('beam lost');
  }));

  it('offers the tags after # and the authors after @', fakeAsync(() => {
    open();
    write('beam #');
    expect(offered()).toEqual(['plan', 'handover', 'S1']);
    write('beam @ma');
    expect(offered()).toEqual(['mara.keller']);
    expect(filter.filter().text).toBe('beam');
  }));

  it('filters by what is picked and keeps the words before it', fakeAsync(() => {
    open();
    write('beam #hand');
    document.querySelector<HTMLElement>('mat-option').click();
    fixture.detectChanges();
    tick();
    expect(filter.filter()).toEqual({ tags: ['handover'], authors: [], text: 'beam' });
    expect(input.value).toBe('beam ');
  }));

  it('is empty once the filter is cleared elsewhere', fakeAsync(() => {
    write('beam');
    filter.clear();
    fixture.detectChanges();
    expect(input.value).toBe('');
  }));
});
