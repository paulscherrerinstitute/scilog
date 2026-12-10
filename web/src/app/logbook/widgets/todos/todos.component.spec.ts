import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, of } from 'rxjs';
import { TodosComponent } from './todos.component';
import { TasksService } from '@shared/tasks.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { ViewsService } from '@shared/views.service';
import { TaskComponent } from '../../core/task/task.component';
import { TaskComposerComponent } from '../../core/task/task-composer.component';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { Tasks } from '@model/tasks';

describe('TodosComponent', () => {
  let fixture: ComponentFixture<TodosComponent>;
  let component: TodosComponent;
  let service: any;
  let dialog: any;
  let tasks: BehaviorSubject<Tasks[]>;
  const allowed = { tooltips: {}, canUpdate: () => true, canDelete: () => true };
  beforeEach(async () => {
    localStorage.clear();
    tasks = new BehaviorSubject([
      { id: 'root', parentId: 'book', content: 'Parent', isDone: true },
      { id: 'child', parentId: 'root', content: 'Child', isDone: false },
    ] as Tasks[]);
    service = {
      currentTasks: tasks,
      errors: of(''),
      get tasks() {
        return tasks.value;
      },
      addTask: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
      taskChange: vi.fn(),
      canMove: () => false,
      descendants: () => [],
      moveBefore: vi.fn().mockResolvedValue(undefined),
    };
    dialog = { open: vi.fn().mockReturnValue({ afterClosed: () => of(false) }) };
    await TestBed.configureTestingModule({
      imports: [TodosComponent],
      providers: [
        provideNoopAnimations(),
        { provide: TasksService, useValue: service },
        { provide: MatDialog, useValue: dialog },
        {
          provide: LogbookInfoService,
          useValue: { currentLogbookInfo: of({ id: 'book' }), logbookInfo: { id: 'book' } },
        },
        { provide: ChangeStreamService, useValue: { getNotification: () => of({}) } },
        {
          provide: ViewsService,
          useValue: { currentWidgetConfigs: of([{ config: { filter: { targetId: 'book' } } }]) },
        },
      ],
    })
      .overrideComponent(TodosComponent, {
        set: { providers: [{ provide: IsAllowedService, useValue: allowed }] },
      })
      .overrideComponent(TaskComponent, {
        set: { providers: [{ provide: IsAllowedService, useValue: allowed }] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(TodosComponent);
    component = fixture.componentInstance;
    component.configIndex = 0;
    fixture.detectChanges();
  });
  it('retains parent context and remembers expanded branches and display settings', () => {
    expect(component.rows.map((row) => row.task.id)).toEqual(['root', 'child']);
    component.toggleExpanded('root');
    expect(component.rows.map((row) => row.task.id)).toEqual(['root']);
    expect(component.rows[0].contextOnly).toBe(true);
    component.expand('root');
    component.setFilter('all');
    expect(component.rows.map((row) => row.task.id)).toEqual(['root', 'child']);
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.0'))).toMatchObject({
      expanded: ['root'],
      showCompleted: true,
    });
  });
  it('confirms complete subtree deletion and respects cancellation', async () => {
    await component.deleteTask(component.rows[0]);
    expect(service.deleteTask).not.toHaveBeenCalled();
    expect(dialog.open.mock.calls.at(-1)[1].data).toEqual({ content: 'Parent', count: 1 });
    dialog.open.mockReturnValue({ afterClosed: () => of(true) });
    await component.deleteTask(component.rows[0]);
    expect(service.deleteTask).toHaveBeenCalledExactlyOnceWith('root');
  });
  it('uses the shared quick-entry composer and keeps it ready for another task', async () => {
    component.beginAddTask();
    fixture.detectChanges();
    await fixture.whenStable();
    const composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    composer.change('Check detector tomorrow 14:00 @beamline p2');
    await composer.submit();
    expect(service.addTask).toHaveBeenCalledWith(
      expect.objectContaining({
        parentId: 'book',
        content: 'Check detector',
        tags: ['beamline'],
        priority: 2,
      }),
    );
    expect(composer.text).toBe('');
    expect(component.composerParent).toBe('book');
  });
  it('renders sections as headings, excludes them from remaining counts and preserves root grouping', () => {
    tasks.next([
      { id: 'section', parentId: 'book', kind: 'section', content: 'Preparation', isDone: false },
      { id: 'nested', parentId: 'section', content: 'In section', isDone: false },
      { id: 'late-root', parentId: 'book', content: 'Outside section', isDone: false },
    ] as Tasks[]);
    fixture.detectChanges();
    expect(component.numTasks).toBe(2);
    expect(component.groups[0].rows.map((row) => row.task.id)).toEqual(['late-root']);
    expect(component.groups[1].rows.map((row) => row.task.id)).toEqual(['nested']);
    component.toggleSection('section');
    expect(component.groups[1].rows).toEqual([]);
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.0')).collapsedSections).toEqual([
      'section',
    ]);
  });
  it('filters by tag while retaining the matching task’s ancestors', () => {
    tasks.next([
      { id: 'root', parentId: 'book', content: 'Parent', isDone: false },
      { id: 'child', parentId: 'root', content: 'Child', isDone: false, tags: ['beamline'] },
    ] as Tasks[]);
    component.expand('root');
    component.selectTag('beamline');
    expect(component.rows.map((row) => row.task.id)).toEqual(['root', 'child']);
  });
  it('retains the drop projection until CDK delivers its dropped event', async () => {
    component.draggedId = 'root';
    component.draggingIds = new Set(['root']);
    component.dropHint = {
      parentId: 'book',
      targetId: 'child',
      beforeId: 'child',
      mode: 'before',
      text: 'Move before Child',
    };
    component.endDrag();
    expect(component.dropHint).not.toBeNull();
    await component.drop({ item: { data: tasks.value[0] }, isPointerOverContainer: true } as any);
    expect(service.moveBefore).toHaveBeenCalledWith(tasks.value[0], 'book', 'child');
    expect(component.draggedId).toBeNull();
  });
  it('cancels an outside-container drop without writing an order change', async () => {
    component.draggedId = 'root';
    component.dropHint = { parentId: 'book', targetId: 'child', mode: 'inside', text: 'Move' };
    await component.drop({ item: { data: tasks.value[0] }, isPointerOverContainer: false } as any);
    expect(service.moveBefore).not.toHaveBeenCalled();
    expect(component.draggedId).toBeNull();
  });
  it('keeps an unsaved draft and its plain-text date when switching grouping', async () => {
    service.taskChange.mockClear();
    component.beginAddTask();
    fixture.detectChanges();
    await fixture.whenStable();
    let composer = fixture.debugElement.query(By.directive(TaskComposerComponent))
      .componentInstance as TaskComposerComponent;
    composer.change('Review tomorrow @beam');
    composer.makeLiteral('date');
    component.display.groupBy = 'priority';
    component.changeDisplay();
    fixture.detectChanges();
    await fixture.whenStable();
    composer = fixture.debugElement.query(By.directive(TaskComposerComponent)).componentInstance;
    expect(composer.text).toBe('Review tomorrow @beam');
    expect(composer.draft.dueAt).toBeUndefined();
    expect(composer.draft.content).toBe('Review tomorrow');
    expect(component.canMove(component.tasks[0])).toBe(false);
    expect(service.moveBefore).not.toHaveBeenCalled();
    expect(service.taskChange).not.toHaveBeenCalled();
    component.resetDisplay();
    fixture.detectChanges();
    await fixture.whenStable();
    composer = fixture.debugElement.query(By.directive(TaskComposerComponent)).componentInstance;
    expect(composer.text).toBe('Review tomorrow @beam');
    expect(component.manualOrder).toBe(true);
  });
  it('stores independent display preferences per widget and restores them', () => {
    component.display.groupBy = 'priority';
    component.changeDisplay();
    const other = TestBed.createComponent(TodosComponent);
    other.componentInstance.configIndex = 1;
    other.detectChanges();
    expect(other.componentInstance.display.groupBy).toBe('section');
    other.componentInstance.display.sortBy = 'name';
    other.componentInstance.changeDisplay();
    expect(component.display.sortBy).toBe('manual');
    const restored = TestBed.createComponent(TodosComponent);
    restored.componentInstance.configIndex = 0;
    restored.detectChanges();
    expect(restored.componentInstance.display.groupBy).toBe('priority');
    expect(JSON.parse(localStorage.getItem('scilog.tasks.book.1')).display.sortBy).toBe('name');
    other.destroy();
    restored.destroy();
  });
});
