import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaskComponent } from './task.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { Tasks } from 'src/app/core/model/tasks';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { TasksService } from '@shared/tasks.service';
const getConfig = () => ({});
class TasksServiceMock {
  getTasksByParent() {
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

  it('should toggleTaskIsDone', () => {
    const updateTaskSpy = vi
      .spyOn(component['tasksService'], 'updateTask')
      .mockResolvedValue(undefined);

    component.toggleTaskIsDone();

    expect(updateTaskSpy).toHaveBeenCalledTimes(1);
    expect(updateTaskSpy).toHaveBeenCalledWith({ isDone: true }, '123');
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

  it('should toggleExpand and load subtasks on first expand', async () => {
    const subtask = {
      id: 'sub-1',
      content: 'Subtask 1',
      parentId: '123',
    } as Tasks;
    const loadSpy = vi
      .spyOn(component['tasksService'], 'getTasksByParent')
      .mockResolvedValue([subtask]);

    expect(component.isExpanded).toBe(false);

    component.toggleExpand();
    expect(component.isExpanded).toBe(true);

    await fixture.whenStable();

    expect(loadSpy).toHaveBeenCalledWith('123');
    expect(component.subtasks).toEqual([subtask]);
    expect(component.hasLoadedSubtasks).toBe(true);
  });

  it('should create a subtask with its parent ownership and access fields', async () => {
    vi.spyOn(component['isActionAllowed'], 'canUpdate').mockReturnValue(true);
    component.task = {
      id: '123',
      ownerGroup: 'owners',
      accessGroups: ['readers'],
      isPrivate: true,
    } as Tasks;

    const addSpy = vi
      .spyOn(component['tasksService'], 'addTask')
      .mockResolvedValue(undefined);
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
    const canUpdateSpy = vi
      .spyOn(component['isActionAllowed'], 'canUpdate')
      .mockReturnValue(false);
    const canDeleteSpy = vi
      .spyOn(component['isActionAllowed'], 'canDelete')
      .mockReturnValue(false);

    component.isAllowed();

    expect(canUpdateSpy).toHaveBeenCalledTimes(1);
    expect(canUpdateSpy).toHaveBeenCalledWith(false);
    expect(canDeleteSpy).toHaveBeenCalledTimes(1);
    expect(canDeleteSpy).toHaveBeenCalledWith(false);
  });
});