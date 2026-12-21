import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TagEditorComponent } from './tag-editor.component';
import { TagService } from '../tag.service';
import { of, Subject } from 'rxjs';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatChipEditedEvent, MatChipInputEvent } from '@angular/material/chips';
import { SimpleChange, signal } from '@angular/core';

describe('TagEditorComponent', () => {
  const names = signal<string[]>([]);
  let component: TagEditorComponent;
  let fixture: ComponentFixture<TagEditorComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatAutocompleteModule, TagEditorComponent],
      providers: [
        {
          provide: TagService,
          useValue: {
            tags: names,
            autoReuse: signal(false),
            error: () => undefined,
            getLastTags$: vi.fn().mockReturnValue(of([])),
          },
        },
      ],
    }).compileComponents();

    names.set([]);
    fixture = TestBed.createComponent(TagEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('recomputes autocomplete for a query typed before tags arrive', () => {
    component.tagsCtrl.setValue('RE');
    expect(component.filteredTags()).toEqual([]);
    names.set(['red', 'green']);
    expect(component.filteredTags()).toEqual([{ name: 'red' }]);
  });

  it('copies once by default and keeps tags only when explicitly enabled', async () => {
    const read = vi.mocked(TestBed.inject(TagService).getLastTags$).mockReturnValue(of(['first']));
    fixture.componentRef.setInput('config', { general: {}, filter: { targetId: 'A' }, view: {} });
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.tags__reuse');
    expect(read).not.toHaveBeenCalled();
    button.click();
    await fixture.whenStable();
    expect(component.tag).toEqual([{ name: 'first' }]);
    component.startNextEntry();
    expect(component.tag).toEqual([]);

    button.click();
    button.dispatchEvent(new MouseEvent('click', { detail: 2 }));
    await fixture.whenStable();
    expect(read).toHaveBeenCalledTimes(2);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    component.addTag({ value: 'manual' } as MatChipInputEvent);
    component.startNextEntry();
    expect(component.tagsToStrings(component.tag)).toEqual(['first', 'manual']);
    button.click();
    expect(component.tagsToStrings(component.tag)).toEqual(['first', 'manual']);
    component.startNextEntry();
    expect(component.tag).toEqual([]);
  });

  it('loads once on startup and drops a response superseded by a local edit', () => {
    const source = new Subject<string[]>();
    const read = vi.mocked(TestBed.inject(TagService).getLastTags$).mockReturnValue(source);
    TestBed.inject(TagService).autoReuse.set(true);
    const config = { general: {}, filter: { targetId: 'A' }, view: {} };
    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();
    expect(read).toHaveBeenCalledExactlyOnceWith(config);
    component.addTag({ value: 'manual' } as MatChipInputEvent);
    fixture.detectChanges();
    expect(source.observed).toBe(false);
    source.next(['late']);
    fixture.detectChanges();
    expect(component.tag).toEqual([{ name: 'manual' }]);
  });

  it('keeps manual tags on a title change and still allows explicit reuse', async () => {
    const read = vi
      .mocked(TestBed.inject(TagService).getLastTags$)
      .mockReturnValue(of(['previous']));
    TestBed.inject(TagService).autoReuse.set(true);
    const config = { general: {}, filter: { targetId: 'A' }, view: {} };
    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();
    await fixture.whenStable();
    component.addTag({ value: 'manual' } as MatChipInputEvent);
    const edited = { ...config, general: { title: 'renamed' } };
    fixture.componentRef.setInput('config', edited);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(read).toHaveBeenCalledTimes(1);
    expect(component.tag).toContainEqual({ name: 'manual' });
    component.syncWithLastEntry();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(read).toHaveBeenLastCalledWith(edited);
    expect(component.tag).toEqual([{ name: 'previous' }]);
  });

  it('only loads on demand when sync is off and applies the result once', async () => {
    const source = new Subject<string[]>();
    const read = vi.mocked(TestBed.inject(TagService).getLastTags$).mockReturnValue(source);
    const update = vi.fn();
    component.tagsUpdate.subscribe(update);
    TestBed.inject(TagService).autoReuse.set(true);
    fixture.componentRef.setInput('allowAutoReuse', false);
    fixture.componentRef.setInput('config', { general: {}, filter: { targetId: 'A' }, view: {} });
    fixture.detectChanges();
    expect(read).not.toHaveBeenCalled();
    const button = fixture.nativeElement.querySelector('.tags__reuse');
    button.click();
    button.click();
    fixture.detectChanges();
    expect(read).toHaveBeenCalledTimes(1);
    source.next(['saved']);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(update).toHaveBeenCalledExactlyOnceWith(['saved']);
    expect(fixture.nativeElement.textContent).toContain('saved');
  });

  it('cancels the old read when a widget is replaced at the same index', async () => {
    const first = new Subject<string[]>();
    const second = new Subject<string[]>();
    const read = vi
      .mocked(TestBed.inject(TagService).getLastTags$)
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    TestBed.inject(TagService).autoReuse.set(true);
    const config = { general: {}, filter: { targetId: 'A' }, view: {} };
    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();
    expect(first.observed).toBe(true);
    const replacement = { ...config, filter: { targetId: 'B' } };
    fixture.componentRef.setInput('config', replacement);
    fixture.detectChanges();
    expect(first.observed).toBe(false);
    expect(read).toHaveBeenLastCalledWith(replacement);
    second.next(['current']);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.tag).toEqual([{ name: 'current' }]);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('adds the tag still being typed', () => {
    const update = vi.fn();
    component.tagsUpdate.subscribe(update);
    component.tagInput.nativeElement.value = ' beamtime ';
    component.addTyped();
    expect(component.tag).toEqual([{ name: 'beamtime' }]);
    expect(component.tagInput.nativeElement.value).toBe('');
    expect(update).toHaveBeenCalledWith(['beamtime']);
  });

  it('adds nothing when no tag is being typed', () => {
    const update = vi.fn();
    component.tagsUpdate.subscribe(update);
    component.tagInput.nativeElement.value = '  ';
    component.addTyped();
    expect(component.tag).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });

  it('should convert strings to tags', () => {
    expect(component.stringsToTags(['tag1', 'tag2'])).toEqual([{ name: 'tag1' }, { name: 'tag2' }]);
    expect(component.stringsToTags([])).toEqual([]);
  });

  it('should update tags when the input changes', () => {
    component.ngOnChanges({
      tagIn: new SimpleChange([], ['someNew'], false),
    });

    expect(component.tag).toEqual([{ name: 'someNew' }]);
  });

  it('should sanitize an edited tag and emit the updated names', () => {
    const tag = { name: 'original' };
    component.tag = [tag];
    const emitSpy = vi.spyOn(component.tagsUpdate, 'emit');

    component.edit(tag, {
      value: ' beam, time\t2026 ',
    } as MatChipEditedEvent);

    expect(tag.name).toBe('beamtime2026');
    expect(emitSpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith(['beamtime2026']);
  });

  it('should preserve the original name when editing would create a duplicate', () => {
    const tag = { name: 'original' };
    component.tag = [tag, { name: 'existing' }];
    const emitSpy = vi.spyOn(component.tagsUpdate, 'emit');

    component.edit(tag, {
      value: ' exis, ting ',
    } as MatChipEditedEvent);

    expect(component.tagsToStrings(component.tag)).toEqual(['original', 'existing']);
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('should allow keeping the same name without emitting a change', () => {
    const tag = { name: 'existing' };
    component.tag = [tag];
    const emitSpy = vi.spyOn(component.tagsUpdate, 'emit');

    component.edit(tag, { value: 'existing' } as MatChipEditedEvent);

    expect(tag.name).toBe('existing');
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('should remove a tag when its edited name becomes empty', () => {
    const tag = { name: 'original' };
    component.tag = [tag];
    const emitSpy = vi.spyOn(component.tagsUpdate, 'emit');

    component.edit(tag, { value: ' , \t ' } as MatChipEditedEvent);

    expect(component.tag).toEqual([]);
    expect(emitSpy).toHaveBeenCalledWith([]);
  });

  it('should sanitize a new tag and clear its input', () => {
    const input = document.createElement('input');
    input.value = ' beam, time ';
    const emitSpy = vi.spyOn(component.tagsUpdate, 'emit');

    component.addTag({
      input,
      value: input.value,
    } as MatChipInputEvent);

    expect(component.tag).toEqual([{ name: 'beamtime' }]);
    expect(input.value).toBe('');
    expect(component.tagsCtrl.value).toBeNull();
    expect(emitSpy).toHaveBeenCalledWith(['beamtime']);
  });

  it('should not add a duplicate after sanitizing', () => {
    component.tag = [{ name: 'beamtime' }];
    const emitSpy = vi.spyOn(component.tagsUpdate, 'emit');

    component.addTag({
      value: ' beam, time ',
    } as MatChipInputEvent);

    expect(component.tag).toEqual([{ name: 'beamtime' }]);
    expect(emitSpy).not.toHaveBeenCalled();
  });
});
