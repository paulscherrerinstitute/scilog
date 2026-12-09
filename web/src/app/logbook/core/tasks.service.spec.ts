import { TestBed } from '@angular/core/testing';
import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { BehaviorSubject } from 'rxjs';

class LogbookInfoServiceMock {
  currentLogbookInfo = new BehaviorSubject<any>(null);
}

describe('TasksService', () => {
  let service: TasksService;
  let taskDataServiceSpy: {
    getTasksData: ReturnType<typeof vi.fn>;
    addTask: ReturnType<typeof vi.fn>;
    patchTask: ReturnType<typeof vi.fn>;
    deleteTask: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    taskDataServiceSpy = {
      getTasksData: vi.fn().mockResolvedValue([]),
      addTask: vi.fn().mockResolvedValue(undefined),
      patchTask: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: TaskDataService, useValue: taskDataServiceSpy },
        { provide: LogbookInfoService, useClass: LogbookInfoServiceMock },
      ],
    });

    service = TestBed.inject(TasksService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should refuse to delete a parent that still has subtasks', async () => {
    taskDataServiceSpy.getTasksData.mockResolvedValue([{ id: 'child' }]);

    await expect(service.deleteTask('parent')).rejects.toThrow(
      'Delete the subtasks before deleting this task.',
    );

    expect(taskDataServiceSpy.getTasksData).toHaveBeenCalledTimes(1);
    expect(taskDataServiceSpy.getTasksData).toHaveBeenCalledWith('parent');
    expect(taskDataServiceSpy.deleteTask).not.toHaveBeenCalled();
  });

  it('should delete a task without subtasks', async () => {
    await service.deleteTask('child');

    expect(taskDataServiceSpy.deleteTask).toHaveBeenCalledTimes(1);
    expect(taskDataServiceSpy.deleteTask).toHaveBeenCalledWith('child');
  });

  it('should load children in batches and update subtasks from notifications', async () => {
    taskDataServiceSpy.getTasksData.mockImplementation((parentIds: string[]) => {
      if (parentIds.includes('logbook')) {
        return Promise.resolve([
          { id: 'parent-1', parentId: 'logbook' },
          { id: 'parent-2', parentId: 'logbook' },
        ]);
      }

      if (parentIds.includes('parent-1')) {
        return Promise.resolve([{ id: 'child', parentId: 'parent-1', isDone: false }]);
      }

      return Promise.resolve([]);
    });

    await service.getTasks('logbook');

    expect(taskDataServiceSpy.getTasksData.mock.calls).toEqual([
      [['logbook']],
      [['parent-1', 'parent-2']],
      [['child']],
    ]);

    service.taskChange({
      id: 'child',
      operationType: 'update',
      content: { isDone: true },
    });

    const children = await service.getTasksByParent('parent-1');

    expect(children[0].isDone).toBe(true);
    expect(taskDataServiceSpy.getTasksData).toHaveBeenCalledTimes(3);
  });

  it('should preserve task notifications received before initialization', async () => {
    service.taskChange({
      id: 'early-task',
      operationType: 'insert',
      content: {
        snippetType: 'task',
        parentId: 'logbook',
        content: 'Early task',
      },
    });

    await service.getTasks('logbook');

    expect(service.tasks.map((task) => task.id)).toEqual(['early-task']);
  });
  const loadTask = async () => {
    taskDataServiceSpy.getTasksData.mockImplementation((ids: string[]) =>
      Promise.resolve(
        ids.includes('book') ? [{ id: 'task', parentId: 'book', isDone: false }] : [],
      ),
    );
    await service.getTasks('book');
  };

  it('applies a successful PATCH when no newer state has arrived', async () => {
    await loadTask();
    await service.updateTask({ isDone: true }, 'task');
    expect(service.tasks[0].isDone).toBe(true);
  });

  it('preserves a newer live update when an older PATCH completes', async () => {
    await loadTask();
    let finish!: () => void;
    taskDataServiceSpy.patchTask.mockReturnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    const request = service.updateTask({ isDone: true }, 'task');
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: true } });
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: false } });
    finish();
    await request;
    expect(service.tasks[0].isDone).toBe(false);
  });

  it('does not replace live task changes with a delayed POST response', async () => {
    await service.getTasks('book');
    let finish!: (task: any) => void;
    taskDataServiceSpy.addTask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const task = {
      id: 'new',
      parentId: 'book',
      snippetType: 'task',
      content: 'New',
      isDone: false,
    };
    const request = service.addTask(task);
    service.taskChange({ id: 'new', operationType: 'insert', content: task });
    service.taskChange({ id: 'new', operationType: 'update', content: { isDone: true } });
    finish(task);
    await request;
    expect(service.tasks).toHaveLength(1);
    expect(service.tasks[0].isDone).toBe(true);
  });

  it('clears the old hierarchy while the next logbook is loading', async () => {
    await loadTask();
    let finish!: (tasks: any[]) => void;
    taskDataServiceSpy.getTasksData.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const request = service.getTasks('other');
    expect(service.tasks).toEqual([]);
    expect(await service.getTasksByParent('book')).toEqual([]);
    finish([]);
    await request;
  });

  it('cancels an outstanding hierarchy load when the logbook is cleared', async () => {
    await loadTask();
    let finish!: (tasks: any[]) => void;
    taskDataServiceSpy.getTasksData.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const request = service.getTasks('other');
    const info = TestBed.inject(LogbookInfoService) as unknown as LogbookInfoServiceMock;
    info.currentLogbookInfo.next(null);
    finish([{ id: 'stale', parentId: 'other' }]);
    await request;
    expect(service.tasks).toEqual([]);
    expect(await service.getTasksByParent('other')).toEqual([]);
  });

  it('does not overwrite newer buffered events during a hierarchy reload', async () => {
    await loadTask();
    let finishPatch!: () => void;
    let finishLoad!: (tasks: any[]) => void;
    taskDataServiceSpy.patchTask.mockReturnValue(
      new Promise<void>((resolve) => (finishPatch = resolve)),
    );
    taskDataServiceSpy.getTasksData.mockReturnValueOnce(
      new Promise((resolve) => (finishLoad = resolve)),
    );
    const reload = service.getTasks('book');
    const patch = service.updateTask({ isDone: true }, 'task');
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: true } });
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: false } });
    finishPatch();
    await patch;
    finishLoad([{ id: 'task', parentId: 'book', isDone: false }]);
    await reload;
    expect(service.tasks[0].isDone).toBe(false);
  });
  it('applies buffered updates after a failed reload without replaying them on a later reload', async () => {
    await loadTask();
    let fail!: (error: Error) => void;
    taskDataServiceSpy.getTasksData.mockReturnValueOnce(
      new Promise((_resolve, reject) => (fail = reject)),
    );
    const reload = service.getTasks('book');
    const rejected = expect(reload).rejects.toThrow('offline');
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: true } });
    fail(new Error('offline'));
    await rejected;
    expect(service.tasks[0].isDone).toBe(true);
    await service.getTasks('book');
    expect(service.tasks[0].isDone).toBe(false);
  });
});
