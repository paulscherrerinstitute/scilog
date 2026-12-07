import { TestBed } from '@angular/core/testing';

import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { of } from 'rxjs';

class LogbookInfoServiceMock {
  getLogbookInfo(id: string) {
    return;
  }

  currentLogbookInfo = of({});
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
