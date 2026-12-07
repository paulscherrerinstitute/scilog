import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TagEditorComponent } from './tag-editor.component';
import { TagService } from '../tag.service';
import { ViewsService } from '@shared/views.service';
import { of } from 'rxjs';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatChipEditedEvent, MatChipInputEvent } from '@angular/material/chips';
import { SimpleChange } from '@angular/core';

describe('TagEditorComponent', () => {
  let component: TagEditorComponent;
  let fixture: ComponentFixture<TagEditorComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatAutocompleteModule, TagEditorComponent],
      providers: [
        {
          provide: TagService,
          useValue: {
            getTags: vi.fn().mockResolvedValue([]),
            getLastTags: vi.fn().mockResolvedValue([]),
          },
        },
        {
          provide: ViewsService,
          useValue: {
            currentWidgetConfigs: of([]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TagEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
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
