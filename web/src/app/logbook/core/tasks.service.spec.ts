import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Logbooks } from '@model/logbooks';
import { Tasks } from '@model/tasks';

describe('TasksService', () => {
  let service: TasksService;
  let taskDataServiceSpy: jasmine.SpyObj<TaskDataService>;
  let selected = signal<Logbooks>(null);
  const task = (id: string): Tasks => ({ id, content: id, isDone: false });

  beforeEach(() => {
    selected = signal<Logbooks>(null);
    taskDataServiceSpy = jasmine.createSpyObj('TaskDataService', [
      'getTasksData',
      'addTask',
      'patchTask',
    ]);
    taskDataServiceSpy.getTasksData.and.resolveTo([]);
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      providers: [
        { provide: TaskDataService, useValue: taskDataServiceSpy },
        { provide: LogbookInfoService, useValue: { currentLogbookInfo: selected.asReadonly() } },
      ],
    });
    service = TestBed.inject(TasksService);
  });

  it('does not load tasks without a selected logbook', () => {
    TestBed.tick();
    expect(taskDataServiceSpy.getTasksData).not.toHaveBeenCalled();
  });

  it('publishes tasks for the selected logbook', async () => {
    const tasks = [task('current')];
    taskDataServiceSpy.getTasksData.and.resolveTo(tasks);
    selected.set({ id: 'current' });
    TestBed.tick();
    await Promise.resolve();
    expect(taskDataServiceSpy.getTasksData).toHaveBeenCalledOnceWith('current');
    expect(service.currentTasks()).toEqual(tasks);
  });

  it('ignores old task responses after switching logbooks', async () => {
    let resolveOld: (tasks: Tasks[]) => void;
    taskDataServiceSpy.getTasksData.and.returnValues(
      new Promise<Tasks[]>((resolve) => (resolveOld = resolve)),
      Promise.resolve([task('new')]),
    );
    selected.set({ id: 'old' });
    TestBed.tick();
    selected.set({ id: 'new' });
    TestBed.tick();
    await Promise.resolve();
    resolveOld([task('old')]);
    await Promise.resolve();
    expect(service.currentTasks()).toEqual([task('new')]);
  });

  it('ignores a response immediately after clearing the logbook', async () => {
    let resolveTasks: (tasks: Tasks[]) => void;
    taskDataServiceSpy.getTasksData.and.returnValue(
      new Promise<Tasks[]>((resolve) => (resolveTasks = resolve)),
    );
    selected.set({ id: 'old' });
    TestBed.tick();
    selected.set(null);
    resolveTasks([task('old')]);
    await Promise.resolve();
    expect(service.currentTasks()).toEqual([]);
  });

  it('ignores pending task responses after destruction', async () => {
    let resolveTasks: (tasks: Tasks[]) => void;
    taskDataServiceSpy.getTasksData.and.returnValue(
      new Promise<Tasks[]>((resolve) => (resolveTasks = resolve)),
    );
    selected.set({ id: 'old' });
    TestBed.tick();
    TestBed.resetTestingModule();
    resolveTasks([task('old')]);
    await Promise.resolve();
    expect(service.currentTasks()).toEqual([]);
  });
  it('replays ordered events after the snapshot and deduplicates inserts', async () => {
    let resolveTasks: (tasks: Tasks[]) => void;
    taskDataServiceSpy.getTasksData.and.returnValue(
      new Promise<Tasks[]>((resolve) => (resolveTasks = resolve)),
    );
    selected.set({ id: 'book' });
    TestBed.tick();
    const entry: Tasks = { ...task('one'), parentId: 'book', snippetType: 'task' };
    service.taskChange({ id: entry.id, operationType: 'insert', content: entry }, 'book');
    service.taskChange({ id: entry.id, operationType: 'insert', content: entry }, 'book');
    service.taskChange(
      { id: entry.id, operationType: 'update', content: { isDone: true } },
      'book',
    );
    resolveTasks([entry]);
    await Promise.resolve();
    expect(service.currentTasks()).toEqual([{ ...entry, isDone: true }]);
    expect(service.numTasks()).toBe(0);
    expect(entry.isDone).toBeFalse();
    service.taskChange({ id: entry.id, operationType: 'delete' }, 'book');
    expect(service.currentTasks()).toEqual([]);
  });

  it('rejects notifications from the previously selected logbook', async () => {
    selected.set({ id: 'new' });
    TestBed.tick();
    await Promise.resolve();
    service.taskChange(
      {
        id: 'old-task',
        operationType: 'insert',
        content: { ...task('old-task'), parentId: 'old', snippetType: 'task' },
      },
      'old',
    );
    expect(service.currentTasks()).toEqual([]);
  });

  it('clears published tasks when the logbook is cleared', async () => {
    taskDataServiceSpy.getTasksData.and.resolveTo([task('one')]);
    selected.set({ id: 'book' });
    TestBed.tick();
    await Promise.resolve();
    expect(service.numTasks()).toBe(1);
    selected.set(null);
    TestBed.tick();
    expect(service.currentTasks()).toEqual([]);
    expect(service.numTasks()).toBe(0);
  });
});
