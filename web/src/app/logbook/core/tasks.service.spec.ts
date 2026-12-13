import { TestBed } from '@angular/core/testing';

import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { BehaviorSubject } from 'rxjs';
import { deferred } from 'src/testing/deferred';

class LogbookInfoServiceMock {
  getLogbookInfo(id: string) {
    return;
  }

  currentLogbookInfo = new BehaviorSubject<{ id: string } | null>(null);
}

describe('TasksService', () => {
  let service: TasksService;
  let taskDataServiceSpy: any;

  taskDataServiceSpy = {
    getTasksData: vi.fn().mockName('TaskDataService.getTasksData'),
    addTask: vi.fn().mockName('TaskDataService.addTask'),
    patchTask: vi.fn().mockName('TaskDataService.patchTask'),
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskDataService, useValue: taskDataServiceSpy },
        { provide: LogbookInfoService, useClass: LogbookInfoServiceMock },
      ],
    });
    service = TestBed.inject(TasksService);
  });

  it('discards a task snapshot after switching logbooks', async () => {
    const previous = deferred<{ id: string }[]>();
    const books = TestBed.inject(LogbookInfoService) as unknown as LogbookInfoServiceMock;
    taskDataServiceSpy.getTasksData
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce([{ id: 'new' }]);
    books.currentLogbookInfo.next({ id: 'A' });
    books.currentLogbookInfo.next({ id: 'B' });
    await Promise.resolve();
    expect(service.tasks).toEqual([{ id: 'new' }]);
    expect(taskDataServiceSpy.getTasksData.mock.calls).toEqual([['A'], ['B']]);
    previous.resolve([{ id: 'old' }]);
    await previous.promise;
    expect(service.tasks).toEqual([{ id: 'new' }]);
    books.currentLogbookInfo.next(null);
    expect(service.tasks).toEqual([]);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
  it('replaces a task exactly once and removes fields absent from the new document', () => {
    service.tasks = [{ id: 'one', content: 'old', isDone: false, tags: ['obsolete'] }];
    const replacement = { id: 'one', snippetType: 'task', content: 'new', isDone: true };
    service.taskChange({ id: 'one', operationType: 'replace', content: replacement });
    expect(service.tasks).toEqual([replacement]);
    expect(service.tasks[0].tags).toBeUndefined();
  });

  it('adds a replacement task that was not in the current list', () => {
    const replacement = { id: 'one', snippetType: 'task', content: 'new', isDone: false };
    service.taskChange({ id: 'one', operationType: 'replace', content: replacement });
    expect(service.tasks).toEqual([replacement]);
  });

  for (const replacement of [
    { id: 'one', snippetType: 'paragraph' },
    { id: 'one', snippetType: 'task', deleted: true },
  ]) {
    it(`removes a replaced task with type ${replacement.snippetType} and deleted=${replacement.deleted}`, () => {
      service.tasks = [{ id: 'one', content: 'old', isDone: false }];
      service.taskChange({ id: 'one', operationType: 'replace', content: replacement });
      expect(service.tasks).toEqual([]);
    });
  }
});
