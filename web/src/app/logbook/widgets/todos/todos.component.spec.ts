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
import { LogbookItemDataService } from '@shared/remote-data.service';
import { Tasks } from '@model/tasks';
import { IsAllowedService } from 'src/app/overview/is-allowed.service';
import { SnackbarService } from '@shared/snackbar.service';

class ChangeStreamServiceMock {
  getNotification(id: string) {
    return of({});
  }
}

class TasksServiceMock {
  numTasks = 0;
  currentTasks = of([]);

  taskChange(data: any) {}

  addTask() {}

  getTasksByParent(parentId: string): Promise<Tasks[]> {
    return Promise.resolve([]);
  }
}

class ViewsServiceMock {
  currentWidgetConfigs = of([{ config: { filter: {} } }]);
}

class LogbookItemDataServiceMock {
  uploadParagraph = vi.fn().mockResolvedValue(undefined);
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

  currentLogbookInfo = of(this.logbookInfo);
}

class SnackbarServiceMock {
  showSnackbarMessage = vi.fn();
}

const getConfig = () => ({});

describe('TodosComponent', () => {
  let component: TodosComponent;
  let fixture: ComponentFixture<TodosComponent>;
  let isActionAllowedServiceSpy: {
    canUpdate: ReturnType<typeof vi.fn>;
    canDelete: ReturnType<typeof vi.fn>;
    tooltips: { update: string; delete: string };
  };

  const getUploadSpy = () =>
    TestBed.inject(LogbookItemDataService) as unknown as LogbookItemDataServiceMock;

  beforeEach(async () => {
    isActionAllowedServiceSpy = {
      canUpdate: vi.fn().mockReturnValue(true),
      canDelete: vi.fn().mockReturnValue(true),
      tooltips: { update: '', delete: '' },
    };

    await TestBed.configureTestingModule({
      imports: [TodosComponent],
      providers: [
        { provide: LogbookInfoService, useClass: LogbookInfoMock },
        { provide: TasksService, useClass: TasksServiceMock },
        { provide: ChangeStreamService, useClass: ChangeStreamServiceMock },
        { provide: LogbookItemDataService, useClass: LogbookItemDataServiceMock },
        { provide: AppConfigService, useValue: { getConfig } },
        { provide: ViewsService, useClass: ViewsServiceMock },
        { provide: SnackbarService, useClass: SnackbarServiceMock },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(TodosComponent, {
        set: {
          providers: [{ provide: IsAllowedService, useValue: isActionAllowedServiceSpy }],
        },
      })
      .compileComponents();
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
    const addTaskSpy = vi
      .spyOn(component['tasksService'], 'addTask')
      .mockResolvedValue(undefined);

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

  it('should buildTaskTree recursively', async () => {
    const parentTask = {
      id: 'task-1',
      content: 'Parent task',
      isDone: false,
    } as Tasks;

    const childTask = {
      id: 'task-2',
      content: 'Child task',
      isDone: true,
      parentId: 'task-1',
    } as Tasks;

    vi.spyOn(component['tasksService'], 'getTasksByParent').mockImplementation(
      (id: string) => Promise.resolve(id === 'task-1' ? [childTask] : []),
    );

    const html = await component.buildTaskTree(parentTask);

    expect(html).toContain('Parent task');
    expect(html).toContain('&nbsp;&nbsp;&nbsp;&nbsp;');
    expect(html).toContain('Child task');
    expect(html.indexOf('Parent task')).toBeLessThan(html.indexOf('Child task'));
  });

  it('should post tasks directly without a logbook widget', async () => {
    const uploadSpy = getUploadSpy().uploadParagraph;
    component.tasks = [{ id: '1', content: 'Task 1', isDone: false } as Tasks];

    await component.exportTasksToLogbook();

    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(uploadSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        snippetType: 'paragraph',
        parentId: '1234',
        linkType: 'paragraph',
        ownerGroup: 'some',
        accessGroups: ['someAccess'],
        isPrivate: false,
      }),
    );
  });

  it('should prevent overlapping task posts', async () => {
    let finishTree!: (html: string) => void;
    const pendingTree = new Promise<string>((resolve) => {
      finishTree = resolve;
    });

    vi.spyOn(component, 'buildTaskTree').mockReturnValue(pendingTree);

    const uploadSpy = getUploadSpy().uploadParagraph;
    component.tasks = [{ id: '1', content: 'Task 1' } as Tasks];

    const firstPost = component.exportTasksToLogbook();
    await component.exportTasksToLogbook();

    expect(component.isPostingTasks).toBe(true);

    finishTree('Task 1');
    await firstPost;

    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(component.isPostingTasks).toBe(false);
  });

  it('should not post tasks when write permission is denied', async () => {
    isActionAllowedServiceSpy.canUpdate.mockReturnValue(false);
    const uploadSpy = getUploadSpy().uploadParagraph;
    component.tasks = [{ id: '1', content: 'Task 1' } as Tasks];

    await component.exportTasksToLogbook();

    expect(uploadSpy).not.toHaveBeenCalled();
  });

  it('should report a failed post and allow retrying', async () => {
    const uploadSpy = getUploadSpy().uploadParagraph;
    uploadSpy.mockRejectedValueOnce(new Error('Upload failed'));
    component.tasks = [{ id: '1', content: 'Task 1' } as Tasks];

    await component.exportTasksToLogbook();

    expect(TestBed.inject(SnackbarService).showSnackbarMessage).toHaveBeenCalledWith(
      'Could not post tasks to logbook. Please try again.',
      'warning',
    );
    expect(component.isPostingTasks).toBe(false);

    await component.exportTasksToLogbook();

    expect(uploadSpy).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(SnackbarService).showSnackbarMessage).toHaveBeenCalledWith(
      'Tasks posted to logbook.',
      'resolved',
    );
    expect(component.isPostingTasks).toBe(false);
  });

  it('should handle missing task content and escape special characters', async () => {
    const emptyHtml = await component.buildTaskTree({ id: 'empty' } as Tasks);
    const textHtml = await component.buildTaskTree({
      id: 'text',
      content: '<sample> & comparison',
    } as Tasks);

    expect(emptyHtml).not.toContain('undefined');
    expect(textHtml).toContain('&lt;sample&gt; &amp; comparison');
  });
});