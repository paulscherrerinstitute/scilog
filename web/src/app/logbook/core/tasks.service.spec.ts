import { TestBed } from '@angular/core/testing';

import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { of } from 'rxjs';
import { Tasks } from '@model/tasks';

class LogbookInfoServiceMock {
  getLogbookInfo(id: string) {
    return;
  }

  currentLogbookInfo = of(null);
}

describe('TasksService', () => {
  let service: TasksService;
  let taskDataServiceSpy: any;

  taskDataServiceSpy = {
    getTasksData: vi.fn().mockName('TaskDataService.getTasksData'),
    addTask: vi.fn().mockName('TaskDataService.addTask'),
    patchTask: vi.fn().mockName('TaskDataService.patchTask'),
    deleteTask: vi.fn().mockName('TaskDataService.deleteTask'),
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

  describe('a change made in this browser', () => {
    const open = (id: string) => ({ id, content: `task ${id}`, isDone: false });

    it('lists a ticked task as done once the server has taken the change', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1'), open('t2')]);
      taskDataServiceSpy.patchTask.mockResolvedValue(undefined);
      await service.getTasks('book');
      const counts: number[] = [];
      const sub = service.currentTasks.subscribe(() => counts.push(service.numTasks));

      await service.updateTask({ isDone: true }, 't1');
      sub.unsubscribe();

      expect(taskDataServiceSpy.patchTask).toHaveBeenCalledWith({ isDone: true }, 't1');
      expect(service.tasks.map((task) => task.isDone)).toEqual([true, false]);
      expect(counts).toEqual([2, 1]);
    });

    it('leaves a task as it was when the server refuses the change', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1')]);
      taskDataServiceSpy.patchTask.mockRejectedValue(new Error('refused'));
      await service.getTasks('book');

      await expect(service.updateTask({ isDone: true }, 't1')).rejects.toThrow();

      expect(service.numTasks).toBe(1);
    });

    it('drops a deleted task once the server has taken the deletion', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1'), open('t2')]);
      taskDataServiceSpy.deleteTask.mockResolvedValue(undefined);
      await service.getTasks('book');
      let told = 0;
      const sub = service.currentTasks.subscribe(() => told++);

      await service.deleteTask('t1');
      sub.unsubscribe();

      expect(service.tasks.map((task) => task.id)).toEqual(['t2']);
      expect(told).toBe(2);
    });

    const lastTold = () => {
      let told: Tasks[] = [];
      const sub = service.currentTasks.subscribe(
        (tasks) => (told = tasks.map((task) => ({ ...task }))),
      );
      return () => {
        sub.unsubscribe();
        return told;
      };
    };
    const patchesWaiting = () => {
      const waiting: { resolve: () => void; reject: (error: Error) => void }[] = [];
      taskDataServiceSpy.patchTask.mockImplementation(
        () => new Promise<void>((resolve, reject) => waiting.push({ resolve, reject })),
      );
      return waiting;
    };

    it('keeps newer news of a task when the server answers late', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1')]);
      const waiting = patchesWaiting();
      await service.getTasks('book');
      const told = lastTold();

      const changing = service.updateTask({ content: 'mine' }, 't1');
      service.taskChange({ id: 't1', operationType: 'update', content: { content: 'mine' } });
      service.taskChange({ id: 't1', operationType: 'update', content: { content: 'theirs' } });
      waiting[0].resolve();
      await changing;

      expect(service.tasks[0].content).toBe('theirs');
      expect(told()[0].content).toBe('theirs');
    });

    it('keeps the later of two quick changes when the earlier answer comes last', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1')]);
      const waiting = patchesWaiting();
      await service.getTasks('book');
      const told = lastTold();

      const first = service.updateTask({ content: 'first' }, 't1');
      const second = service.updateTask({ content: 'second' }, 't1');
      waiting[1].resolve();
      await second;
      waiting[0].resolve();
      await first;

      expect(service.tasks[0].content).toBe('second');
      expect(told()[0].content).toBe('second');
    });

    it('keeps an earlier change the server took when a later one fails', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1')]);
      const waiting = patchesWaiting();
      await service.getTasks('book');
      const told = lastTold();

      const first = service.updateTask({ isDone: true }, 't1');
      const second = service.updateTask({ isDone: false }, 't1');
      waiting[1].reject(new Error('refused'));
      await expect(second).rejects.toThrow();
      waiting[0].resolve();
      await first;

      expect(service.tasks[0].isDone).toBe(true);
      expect(told()[0].isDone).toBe(true);
      expect(service.numTasks).toBe(0);
    });

    it('leaves a list loaded again meanwhile as the server sent it', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1')]);
      const waiting = patchesWaiting();
      await service.getTasks('book');

      const ticking = service.updateTask({ isDone: true }, 't1');
      taskDataServiceSpy.getTasksData.mockResolvedValue([{ ...open('t1'), content: 'again' }]);
      await service.getTasks('book');
      waiting[0].resolve();
      await ticking;

      expect(service.tasks[0]).toEqual({ ...open('t1'), content: 'again' });
    });

    it('takes the news of its own change on top without harm', async () => {
      taskDataServiceSpy.getTasksData.mockResolvedValue([open('t1'), open('t2')]);
      taskDataServiceSpy.patchTask.mockResolvedValue(undefined);
      taskDataServiceSpy.deleteTask.mockResolvedValue(undefined);
      await service.getTasks('book');

      await service.updateTask({ isDone: true }, 't1');
      service.taskChange({ id: 't1', operationType: 'update', content: { isDone: true } });
      await service.deleteTask('t2');
      service.taskChange({ id: 't2', operationType: 'update', content: { deleted: true } });

      expect(service.tasks.map((task) => `${task.id}:${task.isDone}`)).toEqual(['t1:true']);
    });
  });
});
