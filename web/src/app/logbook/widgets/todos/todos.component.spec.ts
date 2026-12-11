import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TodosComponent } from './todos.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TasksService } from '@shared/tasks.service';
import { of } from 'rxjs';
import { ChangeStreamService } from '@shared/change-stream.service';
import { AppConfigService } from 'src/app/app-config.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ViewsService } from '@shared/views.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

class ChangeStreamServiceMock {
  getNotification(id: string) {
    return of({});
  }
}

class TasksServiceMock {
  numTasks = 0;
  currentTasks = of([{}]);
  taskChange(data: any) {}
  addTask() {}
}

class ViewsServiceMock {
  currentWidgetConfigs = of([{ config: { filter: {} } }]);
}

class LogbookInfoMock {
  logbookInfo = {
    id: '1234',
    ownerGroup: 'some',
    accessGroups: ['someAccess'],
    isPrivate: false,
    snippetType: 'task',
    content: '2',
    isDone: false,
  };
  currentLogbookInfo = of({});
}

const getConfig = () => ({});

describe('TodosComponent', () => {
  let component: TodosComponent;
  let fixture: ComponentFixture<TodosComponent>;
  let isActionAllowedServiceSpy;

  beforeEach(async () => {
    isActionAllowedServiceSpy = {
      canUpdate: vi.fn().mockName('IsAllowedService.canUpdate'),
      canDelete: vi.fn().mockName('IsAllowedService.canDelete'),
    };
    isActionAllowedServiceSpy.tooltips = { update: '', delete: '' };
    await TestBed.configureTestingModule({
      imports: [TodosComponent],
      providers: [
        { provide: LogbookInfoService, useClass: LogbookInfoMock },
        { provide: TasksService, useClass: TasksServiceMock },
        { provide: ChangeStreamService, useClass: ChangeStreamServiceMock },
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: ViewsService, useClass: ViewsServiceMock },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TodosComponent);
    component = fixture.componentInstance;
    component.configIndex = 0;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should addTask', () => {
    component.newTask = '2';
    const addTaskSpy = vi.spyOn(component['tasksService'], 'addTask').mockReturnValue(undefined);
    component.addTasks();
    expect(addTaskSpy).toHaveBeenCalledTimes(1);
    expect(addTaskSpy).toHaveBeenCalledWith({
      ownerGroup: 'some',
      accessGroups: ['someAccess'],
      isPrivate: false,
      parentId: '1234',
      snippetType: 'task',
      content: '2',
      isDone: false,
    });
  });

  describe('the field for a new task', () => {
    let add: MockInstance;
    const field = (): HTMLInputElement =>
      fixture.nativeElement.querySelector('input[aria-label="Add task"]');

    beforeEach(() => {
      add = vi.spyOn(component['tasksService'], 'addTask').mockReturnValue(undefined);
    });

    it('adds nothing while it is empty or holds only spaces', () => {
      for (const text of ['', '   ']) {
        component.newTask = text;
        component.addTasks();
      }
      expect(add).not.toHaveBeenCalled();
    });

    it('drops the spaces around the task', () => {
      component.newTask = '  Check the detector ';
      component.addTasks();
      expect(add.mock.lastCall[0].content).toBe('Check the detector');
    });

    it('adds a task with Enter only, not with Shift and Enter', () => {
      component.newTask = 'Check the detector';
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
      expect(add).not.toHaveBeenCalled();
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(add).toHaveBeenCalledTimes(1);
    });

    it('does not take the cursor when the logbook opens', () => {
      expect(field().hasAttribute('autofocus')).toBe(false);
    });
  });
});
