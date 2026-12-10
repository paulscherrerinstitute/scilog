import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Tasks } from '@model/tasks';

describe('TasksService', () => {
  let service: TasksService;
  let data: any;
  let books: BehaviorSubject<any>;
  beforeEach(() => {
    books = new BehaviorSubject(null);
    data = { getTasksData: vi.fn(), addTask: vi.fn(), patchTask: vi.fn(), deleteTask: vi.fn() };
    data.getTasksData.mockResolvedValue([]);
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskDataService, useValue: data },
        { provide: LogbookInfoService, useValue: { currentLogbookInfo: books } },
      ],
    });
    service = TestBed.inject(TasksService);
  });
  it('discards old logbook responses and clears tasks when switching', async () => {
    let finish: (tasks: Tasks[]) => void;
    data.getTasksData.mockImplementation((id) =>
      id === 'old'
        ? new Promise((resolve) => (finish = resolve))
        : Promise.resolve([{ id: 'new' } as Tasks]),
    );
    books.next({ id: 'old' });
    books.next({ id: 'new' });
    await Promise.resolve();
    finish([{ id: 'old' } as Tasks]);
    await Promise.resolve();
    expect(service.tasks.map((task) => task.id)).toEqual(['new']);
    books.next(null);
    expect(service.tasks).toEqual([]);
  });
  it('reloads nested changes without retaining duplicate rows', async () => {
    books.next({ id: 'book' });
    await Promise.resolve();
    data.getTasksData.mockResolvedValue([
      { id: 'root', isDone: false } as Tasks,
      { id: 'child', parentId: 'root', isDone: true } as Tasks,
    ]);
    service.taskChange({ id: 'child', operationType: 'insert', content: { snippetType: 'task' } });
    await Promise.resolve();
    expect(service.tasks.length).toBe(2);
    expect(service.numTasks).toBe(1);
    service.taskChange({ id: 'child', operationType: 'update', content: { isDone: false } });
    await Promise.resolve();
    expect(service.tasks.length).toBe(2);
  });
  it('deletes a parent through one API operation and refreshes the tree', async () => {
    books.next({ id: 'book' });
    await service.deleteTask('root');
    expect(data.deleteTask).toHaveBeenCalledExactlyOnceWith('root');
    expect(data.getTasksData).toHaveBeenCalledWith('book');
  });
  it('reloads authoritative state after a delayed PATCH instead of replaying its payload', async () => {
    let serverDone = false;
    data.getTasksData.mockImplementation(async () => [
      { id: 'task', parentId: 'book', isDone: serverDone },
    ]);
    books.next({ id: 'book' });
    await Promise.resolve();
    let finish!: () => void;
    data.patchTask.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const request = service.updateTask({ isDone: true }, 'task');
    serverDone = true;
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: true } });
    serverDone = false;
    service.taskChange({ id: 'task', operationType: 'update', content: { isDone: false } });
    await Promise.resolve();
    finish();
    await request;
    expect(service.tasks[0].isDone).toBe(false);
  });
});
