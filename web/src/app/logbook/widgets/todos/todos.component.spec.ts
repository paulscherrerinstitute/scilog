import { deferred } from 'src/testing/deferred';
import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TodosComponent } from './todos.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TasksService } from '@shared/tasks.service';
import { of } from 'rxjs';
import { AppConfigService } from 'src/app/app-config.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

class TasksServiceMock {
  numTasks = () => 0;
  tasks = () => [];
  error = () => undefined;
  loading = () => false;
  addTask() {}
}

class LogbookInfoMock {
  logbookInfo = {
    id: '1234',
    ownerGroup: 'some',
    accessGroups: ['someAccess'],
    isPrivate: true,
    snippetType: 'task',
    content: 'different book content',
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
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TodosComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps text typed while the previous task is saving', async () => {
    const pending = deferred();
    const add = vi.spyOn(component['tasksService'], 'addTask').mockReturnValue(pending.promise);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.new-task');
    input.value = 'First';
    input.dispatchEvent(new Event('input'));
    const submitted = component.addTasks();
    expect(input.readOnly).toBe(false);
    input.value = 'Second';
    input.dispatchEvent(new Event('input'));
    pending.resolve();
    await submitted;
    fixture.detectChanges();
    expect(input.value).toBe('Second');
    await component.addTasks();
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ content: 'Second' }));
  });

  it('waits for composition to finish before Enter submits the completed task', async () => {
    const pending = deferred();
    const add = vi.spyOn(component['tasksService'], 'addTask').mockReturnValue(pending.promise);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.new-task');
    input.value = '仮';
    input.dispatchEvent(new InputEvent('input', { isComposing: true }));
    for (const shiftKey of [false, true]) {
      const key = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        cancelable: true,
        shiftKey,
      });
      input.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(false);
    }
    expect(add).not.toHaveBeenCalled();
    input.value = '仮説';
    input.dispatchEvent(new InputEvent('input'));
    fixture.detectChanges();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    input.dispatchEvent(new InputEvent('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    pending.resolve();
    await pending.promise;
    await fixture.whenStable();
    fixture.detectChanges();
    expect(add).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: '仮説' }));
    expect(input.value).toBe('');
  });

  it('protects a pending or failed task until the retry succeeds', async () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.new-task');
    input.value = 'unfinished task';
    input.dispatchEvent(new Event('input'));
    let finishRetry: () => void;
    const pendingRetry = new Promise<void>((resolve) => (finishRetry = resolve));
    const addTask = vi
      .spyOn(TestBed.inject(TasksService), 'addTask')
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(pendingRetry);
    const saving = component.addTasks();
    expect(component.hasDraft()).toBe(true);
    await saving;
    expect(component.hasDraft()).toBe(true);
    expect(addTask).toHaveBeenCalledTimes(1);
    const submitted = structuredClone(addTask.mock.calls[0][0]);
    expect(submitted.content).toBe('unfinished task');

    const retry = component.addTasks();
    expect(addTask).toHaveBeenCalledTimes(2);
    expect(addTask).toHaveBeenNthCalledWith(2, submitted);
    expect(component.hasDraft()).toBe(true);
    finishRetry();
    await retry;
    expect(component.hasDraft()).toBe(false);
  });

  it('submits the draft with the selected logbook permissions', async () => {
    await fixture.whenStable();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.new-task');
    input.value = '2';
    input.dispatchEvent(new Event('input'));
    const addTaskSpy = vi.spyOn(component['tasksService'], 'addTask').mockReturnValue(undefined);
    await component.addTasks();
    expect(addTaskSpy).toHaveBeenCalledTimes(1);
    expect(addTaskSpy).toHaveBeenCalledWith({
      ownerGroup: 'some',
      accessGroups: ['someAccess'],
      isPrivate: true,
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

    it('adds nothing while it is empty or holds only spaces', async () => {
      for (const text of ['', '   ']) {
        component['draft'].set({ content: text });
        await component.addTasks();
      }
      expect(add).not.toHaveBeenCalled();
    });

    it('drops the spaces around the task', async () => {
      component['draft'].set({ content: '  Check the detector ' });
      await component.addTasks();
      expect(add.mock.lastCall[0].content).toBe('Check the detector');
    });

    it('adds a task with Enter only, not with Shift and Enter', () => {
      component['draft'].set({ content: 'Check the detector' });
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
