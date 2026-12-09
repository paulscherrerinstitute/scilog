import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaskComponent } from './task.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { Tasks } from 'src/app/core/model/tasks';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { TasksService } from '@shared/tasks.service';
import { BehaviorSubject } from 'rxjs';

const getConfig = () => ({});

class TasksServiceMock {
  currentTasks = new BehaviorSubject<Tasks[]>([]);

  getTasksByParent(): Promise<Tasks[]> {
    return Promise.resolve([]);
  }

  async addTask() {}
  async updateTask() {}
  async deleteTask() {}
}

describe('TaskComponent', () => {
  let component: TaskComponent;
  let fixture: ComponentFixture<TaskComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: TasksService, useClass: TasksServiceMock },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TaskComponent);
    component = fixture.componentInstance;
    component.task = { isDone: false, id: '123' } as Tasks;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should complete and then reopen a task', async () => {
    const updateTaskSpy = vi
      .spyOn(component['tasksService'], 'updateTask')
      .mockImplementation(async (payload) => {
        Object.assign(component.task, payload);
      });

    await component.toggleTaskIsDone();

    expect(component.task.isDone).toBe(true);
    expect(updateTaskSpy).toHaveBeenCalledWith({ isDone: true }, '123');

    await component.toggleTaskIsDone();

    expect(component.task.isDone).toBe(false);
    expect(updateTaskSpy).toHaveBeenCalledWith({ isDone: false }, '123');
    expect(updateTaskSpy).toHaveBeenCalledTimes(2);
  });

  it('should deleteTask and emit taskDeleted', async () => {
    const deleteTaskSpy = vi
      .spyOn(component['tasksService'], 'deleteTask')
      .mockResolvedValue(undefined);
    const emitSpy = vi.spyOn(component.taskDeleted, 'emit');

    await component.deleteTask();

    expect(deleteTaskSpy).toHaveBeenCalledTimes(1);
    expect(deleteTaskSpy).toHaveBeenCalledWith('123');
    expect(emitSpy).toHaveBeenCalled();
  });

  it('should refresh children when shared tasks change', async () => {
    await fixture.whenStable();

    const subtask = {
      id: 'sub-1',
      content: 'Subtask 1',
      parentId: '123',
    } as Tasks;

    const loadSpy = vi
      .spyOn(component['tasksService'], 'getTasksByParent')
      .mockResolvedValue([subtask]);

    const service = TestBed.inject(TasksService) as unknown as TasksServiceMock;
    service.currentTasks.next([]);

    await fixture.whenStable();

    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(loadSpy).toHaveBeenCalledWith('123');
    expect(component.subtasks).toEqual([subtask]);
    expect(component.hasLoadedSubtasks).toBe(true);
    expect(component.taskHasChildren).toBe(true);

    component.toggleExpand();
    expect(component.isExpanded).toBe(true);

    component.toggleExpand();
    expect(component.isExpanded).toBe(false);
    expect(loadSpy).toHaveBeenCalledTimes(1);
  });

  it('should create a subtask with its parent ownership and access fields', async () => {
    vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(true);

    component.task = {
      id: '123',
      ownerGroup: 'owners',
      accessGroups: ['readers'],
      isPrivate: true,
    } as Tasks;

    const addSpy = vi.spyOn(component['tasksService'], 'addTask').mockResolvedValue(undefined);
    vi.spyOn(component['tasksService'], 'getTasksByParent').mockResolvedValue([]);

    component.newSubtask = ' New sub ';

    await component.addSubtask();

    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(addSpy).toHaveBeenCalledWith({
      ownerGroup: 'owners',
      accessGroups: ['readers'],
      isPrivate: true,
      snippetType: 'task',
      content: 'New sub',
      parentId: '123',
      isDone: false,
    });
    expect(component.newSubtask).toBe('');
    expect(component.isExpanded).toBe(true);
  });

  it('should prevent subtask creation when updating is denied', async () => {
    vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(false);
    const addSpy = vi.spyOn(component['tasksService'], 'addTask');
    component.newSubtask = 'Restricted subtask';

    component.toggleSubtaskInput();
    await component.addSubtask();

    expect(component.showSubtaskInput).toBe(false);
    expect(addSpy).not.toHaveBeenCalled();
  });

  it('should isAllowed', () => {
    const canUpdateSpy = vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(false);
    const canDeleteSpy = vi.spyOn(component['isActionAllowed'], 'canDelete').mockReturnValue(false);

    component.isAllowed();

    expect(canUpdateSpy).toHaveBeenCalledTimes(1);
    expect(canUpdateSpy).toHaveBeenCalledWith(false);
    expect(canDeleteSpy).toHaveBeenCalledTimes(1);
    expect(canDeleteSpy).toHaveBeenCalledWith(false);
  });
  it('does not overwrite a newer live state after a pending update completes', async () => {
    let finish!: () => void;
    vi.spyOn(component['tasksService'], 'updateTask').mockReturnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    const request = component.toggleTaskIsDone();
    component.task.isDone = true;
    component.task.isDone = false;
    finish();
    await request;
    expect(component.task.isDone).toBe(false);
    expect(component.isUpdatingTask).toBe(false);
  });

  it('submits a pending subtask only once', async () => {
    vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(true);
    let finish!: () => void;
    const add = vi
      .spyOn(component['tasksService'], 'addTask')
      .mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    component.newSubtask = 'Child';
    const first = component.addSubtask();
    await component.addSubtask();
    expect(component.isAddingSubtask).toBe(true);
    expect(add).toHaveBeenCalledTimes(1);
    finish();
    await first;
    expect(component.isAddingSubtask).toBe(false);
    expect(component.newSubtask).toBe('');
  });

  it('keeps a failed subtask draft and allows retrying', async () => {
    vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(true);
    const warning = vi
      .spyOn(component['snackbar'], 'showSnackbarMessage')
      .mockReturnValue(undefined);
    const add = vi
      .spyOn(component['tasksService'], 'addTask')
      .mockRejectedValueOnce(new Error('offline'));
    component.newSubtask = 'Child';
    component.showSubtaskInput = true;
    await component.addSubtask();
    expect(component.newSubtask).toBe('Child');
    expect(component.showSubtaskInput).toBe(true);
    expect(component.isAddingSubtask).toBe(false);
    expect(warning).toHaveBeenCalledWith('Could not add the subtask. Please try again.', 'warning');
    add.mockResolvedValue(undefined);
    await component.addSubtask();
    expect(add).toHaveBeenCalledTimes(2);
    expect(component.newSubtask).toBe('');
  });
});
