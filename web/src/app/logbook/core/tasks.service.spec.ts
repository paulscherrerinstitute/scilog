import { UserPreferencesService } from '@shared/user-preferences.service';
import { TasksComponent } from '../widgets/tasks/tasks.component';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { AuthSessionService } from '../../core/auth-services/auth-session.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TasksService } from './tasks.service';
import { setupLiveLogbook, selectBook, expectSnapshot } from 'src/testing/live-logbook';
import {
  TestSocket,
  authenticate,
  acknowledge,
  joins,
  event,
  messages,
} from 'src/testing/test-socket';

describe('TasksService', () => {
  setupLiveLogbook();
  let service: TasksService;
  const original = {
    id: 'one',
    snippetType: 'task',
    content: 'old',
    isDone: false,
    tags: ['obsolete'],
  };
  const replacement = { id: 'one', snippetType: 'task', content: 'new', isDone: true };

  beforeEach(() => {
    service = TestBed.inject(TasksService);
    TestBed.tick();
    expect(TestSocket.instances).toHaveLength(0);
  });

  it('never joins a stale logbook when an explicit selection supersedes metadata requests', async () => {
    const books = TestBed.inject(LogbookInfoService);
    const http = TestBed.inject(HttpTestingController);
    const first = books.getLogbookInfo('A');
    const old = http.expectOne('/api/logbooks/A');
    const second = books.getLogbookInfo('B');
    const pending = http.expectOne('/api/logbooks/B');
    selectBook('C');
    expect(old.cancelled).toBe(true);
    expect(pending.cancelled).toBe(true);
    await Promise.all([first, second]);
    TestBed.tick();
    expect(joins(authenticate()).map((join) => join.logbookId)).toEqual(['C']);
  });

  it('waits for registration, coalesces events during HTTP and replaces the full snapshot', async () => {
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    expect(join.logbookId).toBe('A');
    expect(join.config.filter.snippetType).toEqual(['task']);
    expect(service.loading()).toBe(true);
    TestBed.inject(HttpTestingController).expectNone(() => true);
    acknowledge(socket, join);
    const first = expectSnapshot('tasks', 'A');
    for (let n = 0; n < 5; n++) socket.receive(event(join.subscriptionId));
    expect(first.cancelled).toBe(false);
    TestBed.inject(HttpTestingController).expectNone(() => true);
    first.flush([original]);
    const second = expectSnapshot('tasks', 'A');
    second.flush([replacement]);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(service.tasks()).toEqual([replacement]);
    expect(service.numTasks()).toBe(0);
    socket.receive(event(join.subscriptionId));
    expectSnapshot('tasks', 'A').flush([original, { ...replacement, id: 'two' }]);
    expect(service.numTasks()).toBe(1);
    const replaced = event(join.subscriptionId);
    replaced.event.operationType = 'replace';
    socket.receive(replaced);
    expectSnapshot('tasks', 'A').flush([]);
    expect(service.tasks()).toEqual([]);
  });

  it('unsubscribes and cancels reads on switch and deselection, including pending refreshes', () => {
    selectBook('A');
    const socket = authenticate();
    const [first] = joins(socket);
    acknowledge(socket, first);
    const read = expectSnapshot('tasks', 'A');
    TestBed.inject(LogbookInfoService).logbookInfo = { id: 'A', name: 'renamed' };
    TestBed.tick();
    expect(joins(socket)).toHaveLength(1);
    expect(read.cancelled).toBe(false);
    socket.receive(event(first.subscriptionId));
    selectBook('B');
    expect(read.cancelled).toBe(true);
    expect(messages(socket)).toContainEqual({
      type: 'unsubscribe',
      subscriptionId: first.subscriptionId,
    });
    const second = joins(socket)[1];
    expect(second.logbookId).toBe('B');
    acknowledge(socket, second);
    const pending = expectSnapshot('tasks', 'B');
    selectBook(null);
    expect(pending.cancelled).toBe(true);
    expect(service.tasks()).toEqual([]);
    expect(service.loading()).toBe(false);
  });

  it('refetches once after re-registration and clears data on logout mid-refresh', async () => {
    vi.useFakeTimers();
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([original]);
    await vi.advanceTimersByTimeAsync(0);
    expect(service.numTasks()).toBe(1);
    socket.serverClose();
    await vi.advanceTimersByTimeAsync(10000);
    const reconnect = authenticate();
    const [again] = joins(reconnect);
    acknowledge(reconnect, again);
    expectSnapshot('tasks', 'A').flush([replacement]);
    await vi.advanceTimersByTimeAsync(0);
    expect(service.tasks()).toEqual([replacement]);
    TestBed.inject(HttpTestingController).expectNone(() => true);
    reconnect.receive(event(again.subscriptionId));
    const read = expectSnapshot('tasks', 'A');
    TestBed.inject(AuthSessionService).end();
    expect(read.cancelled).toBe(true);
    expect(service.tasks()).toEqual([]);
    expect(service.numTasks()).toBe(0);
  });

  it('cancels fallback timers on deselection and surfaces a rejected subscription', async () => {
    vi.useFakeTimers();
    selectBook('A');
    const socket = authenticate();
    selectBook(null);
    await vi.advanceTimersByTimeAsync(2000);
    TestBed.inject(HttpTestingController).expectNone(() => true);
    selectBook('B');
    const join = joins(socket)[1];
    socket.receive({
      type: 'error',
      subscriptionId: join.subscriptionId,
      code: 'SUBSCRIPTION_FAILED',
      message: 'Rejected',
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(service.error()).toMatchObject({ code: 'SUBSCRIPTION_FAILED' });
    expect(service.tasks()).toEqual([]);
  });

  it('falls back to HTTP on a delayed join and catches up after acknowledgement', async () => {
    vi.useFakeTimers();
    selectBook('A');
    const socket = authenticate();
    await vi.advanceTimersByTimeAsync(2000);
    expectSnapshot('tasks', 'A').flush([original]);
    await vi.advanceTimersByTimeAsync(0);
    expect(service.tasks()).toEqual([original]);
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([replacement]);
    expect(service.tasks()).toEqual([replacement]);
  });

  it('recovers from a failed initial read and keeps the last list during a failed refresh', async () => {
    const fixture = TestBed.createComponent(TasksComponent);
    const root: HTMLElement = fixture.nativeElement;
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    acknowledge(socket, join);
    const offline = { status: 503, statusText: 'Offline' };
    expectSnapshot('tasks', 'A').flush('failed', offline);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    expect(root.textContent).not.toContain('No tasks yet');

    const added = service.addTask({ ...original, parentId: 'A' });
    TestBed.inject(HttpTestingController).expectOne('/api/tasks').flush(original);
    await added;
    expectSnapshot('tasks', 'A').flush([original]);
    expect(service.error()).toBeUndefined();

    socket.receive(event(join.subscriptionId));
    expectSnapshot('tasks', 'A').flush('failed', offline);
    fixture.detectChanges();
    expect(root.querySelector('.task-text').textContent).toContain('old');
    expect(root.querySelector('[role=alert]')).not.toBeNull();

    socket.receive(event(join.subscriptionId));
    expectSnapshot('tasks', 'A').flush([replacement]);
    fixture.detectChanges();
    expect(root.querySelector('.task-text').textContent).toContain('new');
    expect(root.querySelector('[role=alert]')).toBeNull();
  });

  it('renders the recovered task snapshot after repeated retry requests', async () => {
    const fixture = TestBed.createComponent(TasksComponent);
    const root: HTMLElement = fixture.nativeElement;
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    fixture.detectChanges();
    expect(service.loading()).toBe(true);
    expectSnapshot('tasks', 'A').flush('failed', { status: 503, statusText: 'Offline' });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(service.error()).toMatchObject({ status: 503 });
    fixture.detectChanges();
    service.retry();
    service.retry();
    TestBed.tick();
    expect(joins(socket)).toHaveLength(2);
    acknowledge(socket, joins(socket)[1]);
    expectSnapshot('tasks', 'A').flush([replacement]);
    await TestBed.inject(ApplicationRef).whenStable();
    fixture.detectChanges();
    expect(root.querySelector('.task-text').textContent).toContain('new');
    expect(root.querySelector('.tasks__count').textContent).toContain('0 open');
    expect(service.error()).toBeUndefined();
    expect(service.tasks()).toEqual([replacement]);
  });

  it('retains a rejected draft and refreshes after retry without a socket echo', async () => {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TasksComponent);
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([]);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const input = root.querySelector('input');
    input.value = 'Measure';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const button = root.querySelector('button');
    button.click();
    button.click();
    const create = http.expectOne('/api/tasks');
    expect(create.request.method).toBe('POST');
    expect(JSON.parse(create.request.body)).toMatchObject({ parentId: 'A', content: 'Measure' });
    create.flush(null, { status: 503, statusText: 'offline' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(input.value).toBe('Measure');
    button.click();
    const saved = { ...original, content: 'Measure' };
    http.expectOne('/api/tasks').flush(saved);
    await vi.waitFor(() => expectSnapshot('tasks', 'A').flush([saved]));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(input.value).toBe('');
    expect(root.querySelector('[role=alert]')).toBeNull();
    expect(root.querySelector('.task-text').textContent).toContain('Measure');
  });

  it('isolates an in-flight create from the next logbook draft', async () => {
    const fixture = TestBed.createComponent(TasksComponent);
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([]);
    fixture.detectChanges();
    await fixture.whenStable();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.new-task');
    input.value = 'A draft';
    input.dispatchEvent(new Event('input'));
    const submitted = fixture.componentInstance.addTasks();
    const create = TestBed.inject(HttpTestingController).expectOne('/api/tasks');
    selectBook('B');
    acknowledge(socket, joins(socket)[1]);
    expectSnapshot('tasks', 'B').flush([]);
    fixture.detectChanges();
    await Promise.resolve();
    input.value = 'B draft';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    create.flush(original);
    await submitted;
    await fixture.whenStable();
    fixture.detectChanges();
    expect(input.value).toBe('B draft');
    expect(fixture.nativeElement.querySelector('[role=alert]')).toBeNull();
  });

  it('blocks conflicting task writes until delete settles, then refreshes on retry', async () => {
    const http = TestBed.inject(HttpTestingController);
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([original]);
    await TestBed.inject(ApplicationRef).whenStable();
    const first = service.deleteTask('one');
    await service.deleteTask('one');
    service.updateTask({ isDone: true }, 'one');
    const remove = http.expectOne('/api/tasks/one');
    expect(remove.request.method).toBe('DELETE');
    expect(service.deleting('one')).toBe(true);
    remove.flush(null, { status: 503, statusText: 'offline' });
    await first;
    expect(service.deleting('one')).toBe(false);
    expect(service.deleteFailed('one')).toBe(true);
    expect(service.tasks()).toEqual([original]);
    const retry = service.deleteTask('one');
    http.expectOne('/api/tasks/one').flush(null);
    await retry;
    expect(service.deleting('one')).toBe(true);
    await service.deleteTask('one');
    http.expectNone('/api/tasks/one');
    expectSnapshot('tasks', 'A').flush([]);
    expect(service.deleting('one')).toBe(false);
    expect(service.deleteFailed('one')).toBe(false);
    expect(service.tasks()).toEqual([]);
  });

  it('ignores a failed delete from the previous login', async () => {
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([original]);
    await TestBed.inject(ApplicationRef).whenStable();
    const pending = service.deleteTask('one');
    const remove = TestBed.inject(HttpTestingController).expectOne('/api/tasks/one');
    TestBed.inject(AuthSessionService).end();
    remove.flush(null, { status: 503, statusText: 'offline' });
    await pending;
    expect(service.deleting('one')).toBe(false);
    expect(service.deleteFailed('one')).toBe(false);
  });

  it('keeps the second click through a stale GET and accepts fresh remote fields', async () => {
    const fixture = TestBed.createComponent(TasksComponent);
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(UserPreferencesService).userInfo.roles = ['admin'];
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    acknowledge(socket, join);
    expectSnapshot('tasks', 'A').flush([original]);
    await fixture.whenStable();
    fixture.detectChanges();
    const checkbox = (): HTMLInputElement =>
      fixture.nativeElement.querySelector('input[type=checkbox]');
    checkbox().click();
    fixture.detectChanges();
    expect(service.numTasks()).toBe(0);
    const first = http.expectOne('/api/tasks/one');
    expect(first.request.method).toBe('PATCH');
    expect(JSON.parse(first.request.body)).toEqual({ isDone: true });
    socket.receive(event(join.subscriptionId));
    const old = expectSnapshot('tasks', 'A');
    checkbox().click();
    fixture.detectChanges();
    expect(checkbox().checked).toBe(false);
    expect(service.numTasks()).toBe(1);
    http.expectNone('/api/tasks/one');
    first.flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const last = http.expectOne('/api/tasks/one');
    expect(JSON.parse(last.request.body)).toEqual({ isDone: false });
    last.flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    old.flush([replacement]);
    expect(service.tasks()).toEqual([{ ...replacement, isDone: false }]);
    expectSnapshot('tasks', 'A').flush([{ ...replacement, isDone: false }]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(checkbox().checked).toBe(false);
    socket.receive(event(join.subscriptionId));
    expectSnapshot('tasks', 'A').flush([replacement]);
    expect(service.numTasks()).toBe(0);
  });

  it('retries a failed task independently while another save is pending and clears queued work on logout', async () => {
    const http = TestBed.inject(HttpTestingController);
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('tasks', 'A').flush([original, { ...original, id: 'two' }]);
    await TestBed.inject(ApplicationRef).whenStable();
    service.updateTask({ isDone: true }, 'one');
    service.updateTask({ isDone: false }, 'one');
    service.updateTask({ isDone: true }, 'two');
    const pending = http.expectOne('/api/tasks/one');
    http.expectOne('/api/tasks/two').flush(null, { status: 503, statusText: 'offline' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(service.writeError('two')).toMatchObject({ status: 503 });
    expect(service.tasks().map((t) => t.isDone)).toEqual([false, true]);
    service.retryTask('two');
    const retry = http.expectOne('/api/tasks/two');
    expect(JSON.parse(retry.request.body)).toEqual({ isDone: true });
    retry.flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const read = expectSnapshot('tasks', 'A');
    TestBed.inject(AuthSessionService).end();
    pending.flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(read.cancelled).toBe(true);
    expect(service.tasks()).toEqual([]);
    http.expectNone('/api/tasks/one');
  });

  it('retires an edit when the task disappears and never replays it on a restored row', async () => {
    const http = TestBed.inject(HttpTestingController);
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    acknowledge(socket, join);
    expectSnapshot('tasks', 'A').flush([original]);
    await TestBed.inject(ApplicationRef).whenStable();
    service.updateTask({ isDone: true }, 'one');
    const pending = http.expectOne('/api/tasks/one');
    service.updateTask({ isDone: false }, 'one');
    socket.receive(event(join.subscriptionId));
    expectSnapshot('tasks', 'A').flush([]);
    expect(service.tasks()).toEqual([]);
    pending.flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectNone('/api/tasks/one');
    socket.receive(event(join.subscriptionId));
    expectSnapshot('tasks', 'A').flush([replacement]);
    expect(service.tasks()).toEqual([replacement]);
  });
});
