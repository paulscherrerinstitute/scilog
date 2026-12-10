import { TestBed } from '@angular/core/testing';
import { TaskComposerComponent } from './task-composer.component';
import { Tasks } from '@model/tasks';

describe('Task composer', () => {
  async function setup() {
    await TestBed.configureTestingModule({ imports: [TaskComposerComponent] }).compileComponents();
    const fixture = TestBed.createComponent(TaskComposerComponent);
    const component = fixture.componentInstance;
    component.parentId = 'book';
    component.tags = ['beamline'];
    component.sections = [
      { id: 'measurements', kind: 'section', content: 'Measurements' } as Tasks,
    ];
    component.saveTask = vi.fn().mockResolvedValue(undefined);
    fixture.detectChanges();
    await fixture.whenStable();
    return { component, fixture };
  }
  it('accepts a tag suggestion before Enter can submit a task', async () => {
    const { component } = await setup();
    component.change('Align @beam');
    const key = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.key(key);
    expect(key.defaultPrevented).toBe(true);
    expect(component.text).toBe('Align @beamline ');
    expect(component.saveTask).not.toHaveBeenCalled();
    await component.submit();
    expect(component.saveTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Align', tags: ['beamline'], parentId: 'book' }),
    );
    expect(component.text).toBe('');
  });
  it('chooses a section without losing the task title or contextual default', async () => {
    const { component } = await setup();
    component.change('Scan /Mea');
    component.accept('Measurements');
    await component.submit();
    expect(component.saveTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Scan', parentId: 'measurements' }),
    );
    expect(component.parentId).toBe('book');
  });
  it('keeps a failed draft and prevents duplicate submissions', async () => {
    const { component } = await setup();
    let fail: (error: Error) => void;
    component.saveTask = vi.fn().mockReturnValue(new Promise((_, reject) => (fail = reject)));
    component.change('Keep draft tomorrow');
    const pending = component.submit();
    await component.submit();
    expect(component.saveTask).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await pending;
    expect(component.text).toBe('Keep draft tomorrow');
    expect(component.error).toContain('draft is kept');
  });
  it('does not steal focus when only section suggestions refresh', async () => {
    const { component, fixture } = await setup();
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    fixture.componentRef.setInput('sections', [...component.sections]);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(other);
    other.remove();
  });
  it('allows Shift+Enter even with suggestions and submits multiline text on Enter', async () => {
    const { component, fixture } = await setup();
    component.change('Align @beam');
    const newline = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: true,
      cancelable: true,
    });
    component.key(newline);
    expect(newline.defaultPrevented).toBe(false);
    expect(component.text).toBe('Align @beam');
    expect(component.saveTask).not.toHaveBeenCalled();
    component.change('Align detector\nRecord reference');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.key(enter);
    await fixture.whenStable();
    expect(enter.defaultPrevented).toBe(true);
    expect(component.saveTask).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Align detector\nRecord reference' }),
    );
  });
});
