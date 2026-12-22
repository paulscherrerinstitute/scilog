import type { CdkDragMove } from '@angular/cdk/drag-drop';
import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { TasksComponent } from './tasks.component';
import { TagSuggestions } from '@shared/tag-suggestions';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TaskComponent } from './task/task.component';
import { TaskComposerComponent } from './composer/task-composer.component';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { indexTasks } from '@shared/task-index';
import { Tasks } from '@model/tasks';

describe('TasksComponent', () => {
  let fixture: ComponentFixture<TasksComponent>;
  let component: TasksComponent;
  let service: any;
  let dialog: any;
  let tasks: WritableSignal<Tasks[]>;
  let books: BehaviorSubject<{ id: string }>;
  const allowed = { tooltips: {}, canUpdate: () => true, canDelete: () => true };

  beforeEach(async () => {
    localStorage.clear();
    books = new BehaviorSubject({ id: 'book' });
    tasks = signal([
      { id: 'root', parentId: 'book', content: 'Parent', isDone: true },
      { id: 'child', parentId: 'root', content: 'Child', isDone: false },
    ] as Tasks[]);
    service = {
      bookId: () => 'book',
      tasks,
      hierarchy: () => indexTasks(tasks()),
      sections() {
        return tasks().filter((task) => task.kind === 'section');
      },
      tags: () => [],
      sortedTags: () => [],
      loadError: () => '',

      addTask: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
      canMove: () => false,
      descendants: () => [],
      moveBefore: vi.fn().mockResolvedValue(undefined),
    };
    dialog = { open: vi.fn().mockReturnValue({ afterClosed: () => of(false) }) };
    await TestBed.configureTestingModule({
      imports: [TasksComponent],
      providers: [
        provideNoopAnimations(),
        { provide: TasksService, useValue: service },
        { provide: TagSuggestions, useValue: { names: () => [] } },
        { provide: MatDialog, useValue: dialog },
        {
          provide: LogbookInfoService,
          useValue: { currentLogbookInfo: books, logbookInfo: { id: 'book' } },
        },
      ],
    })
      .overrideComponent(TasksComponent, {
        add: { providers: [{ provide: IsAllowedService, useValue: allowed }] },
      })
      .overrideComponent(TaskComponent, {
        set: { providers: [{ provide: IsAllowedService, useValue: allowed }] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(TasksComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('widgetId', '0');
    fixture.detectChanges();
  });

  it('keeps quick entry closed until requested, rejects whitespace and trims titles', async () => {
    expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.add-task-trigger')).toHaveLength(1);
    fixture.nativeElement.querySelector('app-task-toolbar .add-task-trigger').click();
    fixture.detectChanges();
    await fixture.whenStable();
    const composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    for (const value of ['', '   ']) {
      composer.change(value);
      await composer.submit();
    }
    expect(service.addTask).not.toHaveBeenCalled();
    composer.change('  Check the detector  ');
    const field = fixture.nativeElement.querySelector('textarea');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(service.addTask).not.toHaveBeenCalled();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    expect(service.addTask).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ content: 'Check the detector', parentId: 'book' }),
    );
  });

  it('toggles completed tasks directly and independently of Display', () => {
    tasks.set([{ id: 'done', parentId: 'book', content: 'Finished', isDone: true } as Tasks]);
    fixture.detectChanges();
    const toggle = fixture.nativeElement.querySelector('[aria-label="Show completed tasks"]');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(fixture.nativeElement.querySelector('app-task')).toBeNull();
    expect(component.view.customDisplay()).toBe(false);
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.0')).showCompleted).toBe(false);
    toggle.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-task')).toBeTruthy();
  });

  it('opens one composer at its destination and restores focus on Escape', async () => {
    tasks.set([{ id: 'section', kind: 'section', parentId: 'book', content: 'Setup' } as Tasks]);
    fixture.detectChanges();
    for (const [scope, parent] of [
      ['app-task-toolbar', 'book'],
      ['.section-footer', 'section'],
    ]) {
      const trigger = () => fixture.nativeElement.querySelector(scope + ' .add-task-trigger');
      trigger().click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.composerParent()).toBe(parent);
      const field = fixture.nativeElement.querySelector('textarea');
      expect(document.activeElement).toBe(field);
      if (parent === 'book')
        expect(
          fixture.nativeElement.querySelector('.task-container').firstElementChild.contains(field),
        ).toBe(true);
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(trigger());
    }
  });

  it('keeps the section draft when its section collapses or the title changes', async () => {
    tasks.set([{ id: 'section', kind: 'section', parentId: 'book', content: 'Setup' } as Tasks]);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.section-footer button').click();
    fixture.detectChanges();
    const composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    composer.change('Calibrate');
    component.view.toggleSection('section');
    fixture.componentRef.setInput('widgetTitle', 'New title');
    fixture.detectChanges();
    await fixture.whenStable();
    const moved = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    expect(moved.text()).toBe('Calibrate');
    await moved.submit();
    expect(service.addTask).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: 'section', content: 'Calibrate' }),
    );
  });

  it('keeps quick entry and section titles independent and clears only the cancelled editor', () => {
    const one = { id: 'one', kind: 'section', parentId: 'book', content: 'First' } as Tasks;
    const two = { ...one, id: 'two', content: 'Second' };
    tasks.set([one, two]);

    component.beginAddTask(one.id);
    fixture.detectChanges();
    const composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    composer.change('Review tomorrow');
    composer.makeLiteral('date');
    component.beginAddTask(two.id);
    expect(component.entryState().value().text).toBe('');
    component.cancelAddTask(false);
    expect(component.hasDraft()).toBe(true);
    component.beginAddTask(one.id);
    expect(component.entryState().value().text).toBe('Review tomorrow');
    expect(component.entryState().value().literal).toHaveLength(1);
    component.cancelAddTask(false);
    expect(component.hasDraft()).toBe(false);

    component.editSection(one);
    component.sectionTitle().text.set('Edited');
    component.editSection(two);
    expect(component.sectionTitle().text()).toBe('Second');
    component.editSection(one);
    expect(component.sectionTitle().text()).toBe('Edited');
    component.cancelRename(one.id);
    expect(component.hasDraft()).toBe(false);
  });

  it('protects a draft through collapse and clears just the deleted branch after success', async () => {
    const section = { id: 'section', parentId: 'book', content: 'Setup', kind: 'section' } as Tasks;
    tasks.set([section, { ...tasks()[0], parentId: section.id, isDone: false }, tasks()[1]]);
    service.descendants = () => tasks().slice(1);
    component.view.setExpanded('root', true);
    fixture.detectChanges();
    const rows = fixture.debugElement.queryAll(By.directive(TaskComponent));
    const parent: TaskComponent = rows[0].componentInstance;
    const child: TaskComponent = rows[1].componentInstance;
    parent.openSubtaskInput();
    child.startEdit();
    fixture.detectChanges();
    parent.subtaskEditor().change('New subtask');
    child.editor().change('New title');
    component.view.toggleSection(section.id);
    fixture.detectChanges();
    expect(component.hasDraft()).toBe(true);
    component.view.toggleSection(section.id);
    fixture.detectChanges();
    const restored = fixture.debugElement.queryAll(By.directive(TaskComponent));
    expect(restored[0].componentInstance.subtaskEditor().text()).toBe('New subtask');
    expect(restored[1].componentInstance.editor().text()).toBe('New title');

    component.beginAddTask(section.id);
    component.entryState().value.update((value) => ({ ...value, text: 'In section' }));
    const row = component.rows()[0];
    await component.deleteTask(row);
    expect(component.hasDraft()).toBe(true);
    expect(service.deleteTask).not.toHaveBeenCalled();
    dialog.open.mockReturnValue({ afterClosed: () => of(true) });
    service.deleteTask.mockRejectedValueOnce(new Error('failed'));
    await component.deleteTask(row);
    expect(component.entryState().value().text).toBe('In section');

    component.sectionDraft.set('Unrelated');
    await component.deleteTask(row);
    expect(dialog.open).toHaveBeenCalledTimes(3);
    expect(component.composerParent()).toBeNull();
    expect(component.hasDraft()).toBe(true);
    component.cancelSection();
    expect(component.hasDraft()).toBe(false);
  });

  it('retains a pending edit and its error if its row is recreated before the save fails', async () => {
    let reject!: (error: Error) => void;
    service.updateTask = vi.fn().mockReturnValue(new Promise<void>((_, fail) => (reject = fail)));
    component.view.setExpanded('root', true);
    fixture.detectChanges();
    const child = () =>
      fixture.debugElement.queryAll(By.directive(TaskComponent))[1]
        .componentInstance as TaskComponent;
    child().startEdit();
    fixture.detectChanges();
    expect(component.hasDraft()).toBe(false);
    child().editor().change('Revised title');
    const pending = child().saveEdit();
    component.view.setExpanded('root', false);
    fixture.detectChanges();
    component.view.setExpanded('root', true);
    fixture.detectChanges();
    expect(child().editor().text()).toBe('Revised title');
    expect(child().editor().busy()).toBe(true);
    await child().saveEdit();
    expect(service.updateTask).toHaveBeenCalledTimes(1);

    reject(new Error('offline'));
    await pending;
    expect(child().editor().error()).toContain('retry');
    expect(child().editor().text()).toBe('Revised title');
    expect(component.hasDraft()).toBe(true);
    service.updateTask.mockResolvedValueOnce(undefined);
    await child().saveEdit();
    expect(service.updateTask).toHaveBeenLastCalledWith({ content: 'Revised title' }, 'child');
    expect(component.hasDraft()).toBe(false);
  });

  it('persists visibility on the standalone tasks page', () => {
    const page = TestBed.createComponent(TasksComponent);
    page.detectChanges();
    page.nativeElement.querySelector('[aria-label="Show completed tasks"]').click();
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.standalone')).showCompleted).toBe(
      false,
    );
    page.destroy();
  });

  it('exposes the unsectioned drop target during a drag', () => {
    const target = fixture.nativeElement.querySelector('[data-drop-parent="book"]');
    expect(target.querySelector('button')).toBeNull();
    component.draggedId.set('child');
    fixture.detectChanges();
    expect(target.textContent.trim()).toBe('No section');
    expect(fixture.nativeElement.querySelector('.completed').disabled).toBe(true);
  });

  it('checks move options only when the task menu opens', async () => {
    service.canMove = vi.fn().mockReturnValue(false);
    tasks.set([{ id: 'one', parentId: 'book', content: 'Only', isDone: false } as Tasks]);
    fixture.detectChanges();
    expect(service.canMove).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('[aria-label="More actions for Only"]').click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(service.canMove).toHaveBeenCalledWith(tasks()[0], 'indent');
    expect(service.canMove).toHaveBeenCalledWith(tasks()[0], 'outdent');
  });

  it('loads section actions on demand and keeps nested counts when collapsed', async () => {
    const section = { id: 's', parentId: 'book', content: 'Scans', kind: 'section' } as Tasks;
    const checkDelete = vi.spyOn(component, 'canDeleteSection');
    tasks.set([section, { ...tasks()[0], parentId: 's' }, tasks()[1]]);
    fixture.detectChanges();
    component.view.toggleSection('s');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.section-count').textContent).toBe('1');
    expect(checkDelete).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('.section-menu').click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(checkDelete).toHaveBeenCalledWith(section);
  });

  it('resets the composer when switching logbooks', () => {
    component.beginAddTask();
    component.entryState().value.update((draft) => ({ ...draft, text: 'Unsaved draft' }));
    books.next({ id: 'new-book' });
    tasks.set([
      { id: 'new-task', parentId: 'new-book', content: 'New task', isDone: false },
    ] as Tasks[]);
    fixture.detectChanges();
    expect(component.bookId()).toBe('new-book');
    expect(component.composerParent()).toBeNull();
    expect(component.entryState()).toBeUndefined();
    expect(component.rows().map((row) => row.task.id)).toEqual(['new-task']);
  });

  it('keeps a replacement visit’s section composer open when an old save finishes', async () => {
    let finish!: () => void;
    service.addTask.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    component.sectionDraft.set('Old section');
    component.showSectionInput.set(true);
    const saved = component.saveSection();
    books.next({ id: 'new-book' });
    books.next({ id: 'book' });
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.add-section-trigger') as HTMLButtonElement).click();
    component.sectionDraft.set('Replacement draft');
    finish();
    await saved;
    expect(service.addTask).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: 'book', content: 'Old section' }),
    );
    expect(component.showSectionInput()).toBe(true);
    expect(component.sectionDraft()).toBe('Replacement draft');
    expect(component.error()).toBe('');
  });

  it('keeps the second section editor open when the first rename finishes', async () => {
    const first = { id: 'one', kind: 'section', content: 'First' } as Tasks;
    const second = { ...first, id: 'two', content: 'Second' };
    service.updateTask = vi.fn().mockResolvedValue(undefined);
    component.editSection(first);
    component.sectionTitle().text.set('Renamed');
    const pending = component.renameSection(first);
    component.editSection(second);
    await pending;
    expect(service.updateTask).toHaveBeenCalledWith({ content: 'Renamed' }, 'one');
    expect(component.editingSection()).toBe('two');
    expect(component.sectionTitle().text()).toBe('Second');
  });

  it('keeps an old section failure out of the newly selected book', async () => {
    let fail!: (error: Error) => void;
    service.addTask.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    component.sectionDraft.set('Old section');
    const saved = component.saveSection();
    books.next({ id: 'new-book' });
    fail(new Error('Old book denied'));
    await saved;
    expect(component.error()).toBe('');
    expect(component.busy()).toBe(false);
  });

  it('retains parent context and remembers expanded branches and display settings', () => {
    expect(component.view.showCompleted()).toBe(true);
    expect(component.view.customDisplay()).toBe(false);
    component.view.toggleCompleted();
    expect(component.rows().map((row) => row.task.id)).toEqual(['root', 'child']);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[aria-label="Collapse Parent"]').click();
    expect(component.rows().map((row) => row.task.id)).toEqual(['root']);
    expect(component.rows()[0].contextOnly).toBe(true);
    component.view.setExpanded('root', true);
    component.view.toggleCompleted();
    expect(component.rows().map((row) => row.task.id)).toEqual(['root', 'child']);
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.0'))).toMatchObject({
      expanded: ['root'],
      showCompleted: true,
    });
  });

  it('ignores duplicate deletes and a confirmation from a previous visit', async () => {
    const answer = new Subject<boolean>();
    dialog.open.mockReturnValue({ afterClosed: () => answer });
    const row = component.rows()[0];
    const pending = component.deleteTask(row);
    await component.deleteTask(row);
    expect(dialog.open).toHaveBeenCalledTimes(1);
    books.next({ id: 'other' });
    books.next({ id: 'book' });
    answer.next(true);
    await pending;
    expect(service.deleteTask).not.toHaveBeenCalled();
    expect(component.busy()).toBe(false);
  });

  it('describes all nested tasks when deleting a section', async () => {
    const section = { id: 's', parentId: 'book', content: 'Scans', kind: 'section' } as Tasks;
    tasks.set([section, { ...tasks()[0], parentId: 's' }, tasks()[1]]);
    component.deleteSection(section);
    await fixture.whenStable();
    expect(dialog.open.mock.calls[0][1].data).toMatchObject({
      message: 'Delete “Scans” and all its tasks? This includes 2 tasks.',
      confirmLabel: 'Delete section',
      danger: true,
    });
    expect(service.deleteTask).not.toHaveBeenCalled();
  });

  it('renders display options and enables direction for non-manual sorting', async () => {
    fixture.nativeElement.querySelector('[aria-label="Task display options"]').click();
    fixture.detectChanges();
    await fixture.whenStable();
    const select = (label: string) =>
      document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
    expect(select('Group tasks by').value).toBe('section');
    expect(select('Filter task dates').value).toBe('all');
    expect(select('Filter task creation date').value).toBe('all');
    expect(select('Task sort direction').disabled).toBe(true);
    const sort = select('Sort tasks by');
    sort.value = 'name';
    sort.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.view.display().sortBy).toBe('name');
    expect(select('Task sort direction').disabled).toBe(false);
    document.querySelector<HTMLButtonElement>('.display-title button').click();
    expect(component.view.display().sortBy).toBe('manual');
    expect(document.querySelector('[aria-label="Search tasks"]')).toBeNull();
    expect(document.querySelector('[role="menuitemcheckbox"]')).toBeNull();
    document.querySelector<HTMLElement>('.cdk-overlay-backdrop').click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('[aria-label="Task display options"]'),
    );
  });

  it('confirms complete subtree deletion and respects cancellation', async () => {
    await component.deleteTask(component.rows()[0]);
    expect(service.deleteTask).not.toHaveBeenCalled();
    expect(dialog.open.mock.calls.at(-1)[1].data).toMatchObject({
      message: 'Delete “Parent” and all its subtasks? This includes 1 subtask.',
      confirmLabel: 'Delete task',
      danger: true,
    });
    dialog.open.mockReturnValue({ afterClosed: () => of(true) });
    await component.deleteTask(component.rows()[0]);
    expect(service.deleteTask).toHaveBeenCalledExactlyOnceWith('root');
  });

  it('uses the shared quick-entry composer and keeps it ready for another task', async () => {
    component.beginAddTask();
    fixture.detectChanges();
    await fixture.whenStable();
    const composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    composer.change('Check detector tomorrow 14:00 #beamline');
    composer.confirmDate();
    await composer.submit();
    expect(service.addTask).toHaveBeenCalledWith(
      expect.objectContaining({
        parentId: 'book',
        content: 'Check detector',
        tags: ['beamline'],
      }),
    );
    expect(composer.text()).toBe('');
    expect(component.composerParent()).toBe('book');
  });

  it('renders sections as headings, excludes them from remaining counts and preserves root grouping', () => {
    tasks.set([
      { id: 'section', parentId: 'book', kind: 'section', content: 'Preparation', isDone: false },
      { id: 'nested', parentId: 'section', content: 'In section', isDone: false },
      { id: 'late-root', parentId: 'book', content: 'Outside section', isDone: false },
    ] as Tasks[]);
    fixture.detectChanges();
    expect(component.numTasks()).toBe(2);
    expect(component.groups()[0].rows.map((row) => row.task.id)).toEqual(['late-root']);
    expect(component.groups()[1].rows.map((row) => row.task.id)).toEqual(['nested']);
    component.view.toggleSection('section');
    expect(component.groups()[1].rows).toEqual([]);
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.0')).collapsedSections).toEqual([
      'section',
    ]);
  });

  it('filters by tag while retaining the matching task’s ancestors', () => {
    tasks.set([
      { id: 'root', parentId: 'book', content: 'Parent', isDone: false },
      { id: 'child', parentId: 'root', content: 'Child', isDone: false, tags: ['beamline'] },
    ] as Tasks[]);
    component.view.setExpanded('root', true);
    component.view.selectTag('beamline');
    expect(component.rows().map((row) => row.task.id)).toEqual(['root', 'child']);
  });

  it('uses the rendered row and section footer to distinguish drop targets', () => {
    const source = { id: 'source', parentId: 'book', content: 'Sample' } as Tasks;
    tasks.set([
      source,
      { id: 'other', parentId: 'book', content: 'Reference' },
      { id: 'prep', kind: 'section', parentId: 'book', content: 'Preparation' },
    ] as Tasks[]);
    component.draggedId.set(source.id);
    component.draggingIds.set(new Set([source.id]));
    fixture.detectChanges();

    const measure = (selector: string, top: number, height: number) => {
      const element: HTMLElement = fixture.nativeElement.querySelector(selector);
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 400, height));
      Object.defineProperty(element, 'offsetHeight', { value: height });
    };

    measure('.task-container', 0, 300);
    measure('[data-row-id="other"]', 80, 40);
    measure('[data-drop-parent="prep"]', 160, 40);

    const moveTo = (y: number) =>
      component.dragMoved({
        source: { data: source },
        pointerPosition: { x: 10, y },
      } as CdkDragMove<Tasks>);

    moveTo(90);
    expect(component.dropHint()).toMatchObject({ mode: 'before', beforeId: 'other' });
    moveTo(180);
    expect(component.dropHint()?.text).toBe('Move to Preparation');
    moveTo(310);
    expect(component.dropHint()).toBeNull();
  });

  it('retains the drop projection until CDK delivers its dropped event', async () => {
    component.draggedId.set('root');
    component.draggingIds.set(new Set(['root']));
    component.dropHint.set({
      parentId: 'book',
      targetId: 'child',
      beforeId: 'child',
      mode: 'before',
      text: 'Move before Child',
    });
    component.endDrag();
    expect(component.dropHint()).not.toBeNull();
    await component.drop({ item: { data: tasks()[0] }, isPointerOverContainer: true } as any);
    expect(service.moveBefore).toHaveBeenCalledWith(tasks()[0], 'book', 'child');
    expect(component.draggedId()).toBeNull();
  });

  it('cancels an outside-container drop without writing an order change', async () => {
    component.draggedId.set('root');
    component.dropHint.set({ parentId: 'book', targetId: 'child', mode: 'inside', text: 'Move' });
    await component.drop({ item: { data: tasks()[0] }, isPointerOverContainer: false } as any);
    expect(service.moveBefore).not.toHaveBeenCalled();
    expect(component.draggedId()).toBeNull();
  });

  it('keeps an unsaved draft and its plain-text date when switching grouping', async () => {
    component.beginAddTask();
    fixture.detectChanges();
    await fixture.whenStable();
    let composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    composer.change('Review tomorrow #beam');
    composer.makeLiteral('date');
    component.view.changeDisplay({ groupBy: 'date' });
    fixture.detectChanges();
    await fixture.whenStable();
    composer = fixture.debugElement.query(By.directive(TaskComposerComponent)).componentInstance;
    expect(composer.text()).toBe('Review tomorrow #beam');
    expect(composer.draft().dueAt).toBeUndefined();
    expect(composer.draft().content).toBe('Review tomorrow');
    expect(component.canMove(component.tasks()[0])).toBe(false);
    expect(service.moveBefore).not.toHaveBeenCalled();
    component.view.resetDisplay();
    fixture.detectChanges();
    await fixture.whenStable();
    composer = fixture.debugElement.query(By.directive(TaskComposerComponent)).componentInstance;
    expect(composer.text()).toBe('Review tomorrow #beam');
    expect(component.view.manualOrder()).toBe(true);
  });

  it('ignores a tag returned by the previous widget’s details dialog', () => {
    const answer = new Subject<string>();
    dialog.open.mockReturnValue({ afterClosed: () => answer });
    component.openDetails('root');
    fixture.componentRef.setInput('widgetId', '1');
    fixture.detectChanges();
    answer.next('old');
    expect(component.view.display().tags).toEqual([]);
    expect(localStorage.getItem('scilog.tasks.book.1')).toBeNull();
  });

  it('restores each widget when the dashboard reuses a component instance', () => {
    component.view.changeDisplay({ sortBy: 'name' });
    fixture.componentRef.setInput('widgetId', '1');
    fixture.detectChanges();
    expect(component.view.display().sortBy).toBe('manual');
    component.view.toggleSection('scans');
    fixture.componentRef.setInput('widgetId', '0');
    fixture.detectChanges();
    expect(component.view.display().sortBy).toBe('name');
    expect(component.view.collapsedSections().size).toBe(0);
  });

  it('falls back to defaults for corrupt preferences and restores the previous book', () => {
    component.view.toggleCompleted();
    component.view.setExpanded('root', true);
    localStorage.setItem('scilog.tasks.other.0', '{');
    books.next({ id: 'other' });
    expect(component.view.showCompleted()).toBe(true);
    expect(component.view.expanded().size).toBe(0);
    books.next({ id: 'book' });
    expect(component.view.showCompleted()).toBe(false);
    expect(component.view.expanded().has('root')).toBe(true);
  });

  it('stores independent display preferences per widget and restores them', () => {
    component.view.toggleCompleted();
    component.view.changeDisplay({ groupBy: 'date' });
    const other = TestBed.createComponent(TasksComponent);
    other.componentRef.setInput('widgetId', '1');
    other.detectChanges();
    expect(other.componentInstance.view.display().groupBy).toBe('section');
    other.componentInstance.view.changeDisplay({ sortBy: 'name' });
    expect(component.view.display().sortBy).toBe('manual');
    const restored = TestBed.createComponent(TasksComponent);
    restored.componentRef.setInput('widgetId', '0');
    restored.detectChanges();
    expect(restored.componentInstance.view.display().groupBy).toBe('date');
    expect(restored.componentInstance.view.showCompleted()).toBe(false);
    restored.componentInstance.view.resetDisplay();
    expect(restored.componentInstance.view.showCompleted()).toBe(false);
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.1')).display.sortBy).toBe('name');
    other.destroy();
    restored.destroy();
  });
});
