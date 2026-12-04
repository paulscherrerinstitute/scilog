import { signal } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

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
  callbacks?: { onReady?: () => void };
  getNotification(id: string, config?: unknown, callbacks?: { onReady?: () => void }) {
    this.callbacks = callbacks;
    return of({});
  }
}

class TasksServiceMock {
  numTasks = signal(0);
  currentTasks = signal([]);
  getTasks(id: string, refresh?: boolean) {}
  taskChange(data: any) {}
  addTask() {}
}

class ViewsServiceMock {
  widgets = signal([{ config: { filter: {} } }]);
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
  currentLogbookInfo = signal(this.logbookInfo);
}

const getConfig = () => ({});

describe('TodosComponent', () => {
  let component: TodosComponent;
  let fixture: ComponentFixture<TodosComponent>;
  let isActionAllowedServiceSpy;

  beforeEach(waitForAsync(() => {
    isActionAllowedServiceSpy = jasmine.createSpyObj('IsAllowedService', [
      'canUpdate',
      'canDelete',
    ]);
    isActionAllowedServiceSpy.tooltips = { update: '', delete: '' };
    TestBed.configureTestingModule({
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
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(TodosComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('configIndex', 0);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('refreshes the task snapshot after server registration', () => {
    const load = spyOn(component['tasksService'], 'getTasks');
    const transport = TestBed.inject(ChangeStreamService) as unknown as ChangeStreamServiceMock;
    transport.callbacks.onReady();
    expect(load).toHaveBeenCalledOnceWith('1234', true);
  });

  it('should addTask', () => {
    component.newTask = '2';
    const addTaskSpy = spyOn(component['tasksService'], 'addTask');
    component.addTasks();
    expect(addTaskSpy).toHaveBeenCalledOnceWith({
      ownerGroup: 'some',
      accessGroups: ['someAccess'],
      isPrivate: false,
      parentId: '1234',
      snippetType: 'task',
      content: '2',
      isDone: false,
    });
  });
});
