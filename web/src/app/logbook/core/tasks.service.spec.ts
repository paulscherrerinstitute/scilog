import { TestBed } from '@angular/core/testing';
import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { of } from 'rxjs';

class LogbookInfoServiceMock {
  currentLogbookInfo = of({});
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
        return Promise.resolve([
          { id: 'child', parentId: 'parent-1', isDone: false },
        ]);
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
});