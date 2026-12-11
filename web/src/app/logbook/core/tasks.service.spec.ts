import { TestBed } from '@angular/core/testing';

import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Tasks } from '@model/tasks';
import { BehaviorSubject } from 'rxjs';
import { Logbooks } from '@model/logbooks';

class LogbookInfoServiceMock {
  currentLogbookInfo = new BehaviorSubject<Logbooks>(null);

  get logbookInfo() {
    return this.currentLogbookInfo.value;
  }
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

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('shows the tasks of the open logbook, also when those of another one come late', async () => {
    const answers: Record<string, (tasks: Tasks[]) => void> = {};
    taskDataServiceSpy.getTasksData.mockImplementation(
      (id: string) => new Promise((resolve) => (answers[id] = resolve)),
    );
    const { currentLogbookInfo } = TestBed.inject(
      LogbookInfoService,
    ) as unknown as LogbookInfoServiceMock;
    const shown = vi.fn();
    service.currentTasks.subscribe(shown);
    currentLogbookInfo.next({ id: 'A' });
    currentLogbookInfo.next({ id: 'B' });
    const ofB = [{ id: 'b', content: 'Fill the dewar', isDone: false }];
    answers['B'](ofB);
    await vi.waitFor(() => expect(shown).toHaveBeenLastCalledWith(ofB));
    answers['A']([{ id: 'a', content: 'Check the pump', isDone: false }]);
    await new Promise((resolve) => setTimeout(resolve));
    expect(shown).toHaveBeenLastCalledWith(ofB);
    expect(service.tasks).toEqual(ofB);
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
