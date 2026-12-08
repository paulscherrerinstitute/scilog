import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaskComponent } from './task.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { Tasks } from 'src/app/core/model/tasks';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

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
      .mockReturnValue(undefined);
    component.toggleTaskIsDone();
    expect(updateTaskSpy).toHaveBeenCalledTimes(1);
    expect(updateTaskSpy).toHaveBeenCalledWith({ isDone: true }, '123');
  });

  it('should deleteTask', () => {
    const deleteTaskSpy = vi
      .spyOn(component['tasksService'], 'deleteTask')
      .mockReturnValue(undefined);
    component.deleteTask();
    expect(deleteTaskSpy).toHaveBeenCalledTimes(1);
    expect(deleteTaskSpy).toHaveBeenCalledWith('123');
  });

  it('should deleteTask', () => {
    const deleteTaskSpy = vi
      .spyOn(component['tasksService'], 'deleteTask')
      .mockReturnValue(undefined);
    component.deleteTask();
    expect(deleteTaskSpy).toHaveBeenCalledTimes(1);
    expect(deleteTaskSpy).toHaveBeenCalledWith('123');
  });

  it('should isAllowed', () => {
    const canUpdateSpy = vi
      .spyOn(component['isActionAllowed'], 'canUpdate')
      .mockReturnValue(undefined);
    const canDeleteSpy = vi
      .spyOn(component['isActionAllowed'], 'canDelete')
      .mockReturnValue(undefined);
    component.isAllowed();
    expect(canUpdateSpy).toHaveBeenCalledTimes(1);
    expect(canUpdateSpy).toHaveBeenCalledWith(false);
    expect(canDeleteSpy).toHaveBeenCalledTimes(1);
    expect(canDeleteSpy).toHaveBeenCalledWith(false);
  });
});
