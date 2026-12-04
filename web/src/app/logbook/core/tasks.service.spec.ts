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
    const received: Tasks[][] = [];
    const subscription = service.currentTasks.subscribe((value) => received.push(value));
    selected.set({ id: 'current' });
    TestBed.tick();
    await Promise.resolve();
    expect(taskDataServiceSpy.getTasksData).toHaveBeenCalledOnceWith('current');
    expect(service.tasks).toEqual(tasks);
    expect(received).toEqual([[], tasks]);
    subscription.unsubscribe();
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
    expect(service.tasks).toEqual([task('new')]);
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
    expect(service.tasks).toEqual([]);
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
    expect(service.tasks).toEqual([]);
  });
});
