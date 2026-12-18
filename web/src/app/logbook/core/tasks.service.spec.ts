import { ApplicationRef } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { setupLiveLogbook, selectBook } from 'src/testing/live-logbook';
import { authenticate, acknowledge, joins, event } from 'src/testing/test-socket';
import { TestBed } from '@angular/core/testing';
import { ChangeStreamService } from './change-stream.service';
import { BehaviorSubject, Subject, from } from 'rxjs';
import { TasksService } from './tasks.service';
import { TaskDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { Tasks } from '@model/tasks';

describe('Task tree refresh', () => {
  setupLiveLogbook();
  let service: TasksService;
  const original = { id: 'one', snippetType: 'task', content: 'old', isDone: false };
  const replacement = { ...original, content: 'new', isDone: true };

  beforeEach(() => {
    service = TestBed.inject(TasksService);
  });

  function batch(parent: string) {
    return TestBed.inject(HttpTestingController).expectOne(
      (req) =>
        req.url === '/api/tasks' &&
        JSON.parse(req.params.get('filter')).where.parentId.inq[0] === parent,
    );
  }

  it('publishes each completed tree and catches up with partial updates during loading', async () => {
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    acknowledge(socket, join);
    for (const isDone of [false, true, false]) {
      batch('A').flush([{ ...original, isDone }]);
      socket.receive({
        type: 'notification',
        subscriptionId: join.subscriptionId,
        event: {
          operationType: 'update',
          documentKey: { _id: original.id },
          updateDescription: { updatedFields: { isDone: !isDone }, removedFields: [] },
        },
      });
      batch(original.id).flush([]);
      await TestBed.inject(ApplicationRef).whenStable();
      expect(service.tasks()[0].isDone).toBe(isDone);
    }
    batch('A').flush([replacement]);
    batch(original.id).flush([]);
    expect(service.numTasks()).toBe(0);
  });

  it('keeps HTTP loading and explicit refresh available when the socket rejects the join', async () => {
    vi.useFakeTimers();
    selectBook('A');
    const socket = authenticate();
    socket.receive({
      type: 'error',
      subscriptionId: joins(socket)[0].subscriptionId,
      code: 'SUBSCRIPTION_FAILED',
      message: 'Rejected',
    });
    await vi.advanceTimersByTimeAsync(2000);
    batch('A').flush([original]);
    batch(original.id).flush([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(service.numTasks()).toBe(1);
    const retry = service.getTasks('A');
    batch('A').flush([replacement]);
    batch(original.id).flush([]);
    await retry;
    expect(service.numTasks()).toBe(0);
  });

  it('keeps the last tree after a failed read and recovers on retry', async () => {
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    acknowledge(socket, join);
    batch('A').flush([original]);
    batch(original.id).flush([]);
    await TestBed.inject(ApplicationRef).whenStable();
    socket.receive(event(join.subscriptionId));
    batch('A').flush(null, { status: 503, statusText: 'Offline' });
    expect(service.tasks()).toEqual([original]);
    expect(service.loadError()).toContain('retry');
    const retry = service.getTasks('A');
    batch('A').flush([replacement]);
    batch(original.id).flush([]);
    await retry;
    expect(service.tasks()).toEqual([replacement]);
    expect(service.loadError()).toBe('');
  });

  it('waits for a post-write traversal even if an older read is in flight', async () => {
    selectBook('A');
    const socket = authenticate();
    const [join] = joins(socket);
    acknowledge(socket, join);
    batch('A').flush([original]);
    batch(original.id).flush([]);
    await TestBed.inject(ApplicationRef).whenStable();
    socket.receive(event(join.subscriptionId));
    const older = batch('A');
    const done = vi.fn();
    const saving = service.deleteTask(original.id).then(done);
    TestBed.inject(HttpTestingController)
      .expectOne({ method: 'DELETE', url: '/api/tasks/one' })
      .flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    older.flush([original]);
    batch(original.id).flush([]);
    const newer = batch('A');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(done).not.toHaveBeenCalled();
    newer.flush([]);
    await saving;
    expect(done).toHaveBeenCalledTimes(1);
    expect(service.tasks()).toEqual([]);
  });

  it('cancels child requests and releases queued refreshes on a book switch', async () => {
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    batch('A').flush([original]);
    const children = batch(original.id);
    const queued = service.getTasks('A');
    selectBook('B');
    await queued;
    expect(children.cancelled).toBe(true);
    expect(service.tasks()).toEqual([]);
    expect(joins(socket)[1].logbookId).toBe('B');
  });
});

describe('Nested task edits', () => {
  let channel: Subject<any>;
  let service: TasksService;
  let data: any;
  const load = vi.fn<(id: string) => Promise<Partial<Tasks>[]>>();
  let books: BehaviorSubject<any>;

  beforeEach(() => {
    channel = new Subject();
    books = new BehaviorSubject(null);
    load.mockReset().mockResolvedValue([]);
    data = {
      getTaskTree$: (id: string) => from(load(id)),
      addTask: vi.fn(),
      patchTask: vi.fn(),
      deleteTask: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ChangeStreamService,
          useValue: {
            getNotification: (_id, _config, { onReady }) => {
              onReady();
              return channel;
            },
          },
        },
        { provide: TaskDataService, useValue: data },
        { provide: LogbookInfoService, useValue: { currentLogbookInfo: books } },
      ],
    });
    service = TestBed.inject(TasksService);
  });

  async function openBook(id = 'book') {
    books.next({ id });
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
  }

  it('discards old logbook responses and clears tasks when switching', async () => {
    let finish: (tasks: Tasks[]) => void;
    load.mockImplementation((id) =>
      id === 'old'
        ? new Promise<Tasks[]>((resolve) => (finish = resolve))
        : Promise.resolve([{ id: 'new' } as Tasks]),
    );
    books.next({ id: 'old' });
    TestBed.tick();
    await openBook('new');
    finish([{ id: 'old' } as Tasks]);
    await Promise.resolve();
    expect(service.tasks().map((task) => task.id)).toEqual(['new']);
    books.next(null);
    expect(service.tasks()).toEqual([]);
  });

  it('coalesces a burst into one trailing load and publishes the latest snapshot', async () => {
    let finish!: (tasks: Tasks[]) => void;
    load
      .mockReturnValueOnce(new Promise<Tasks[]>((resolve) => (finish = resolve)))
      .mockResolvedValueOnce([{ id: 'fresh' }]);
    books.next({ id: 'book' });
    TestBed.tick();
    for (let i = 0; i < 10; i++)
      channel.next({ id: 'one', operationType: 'insert', content: { snippetType: 'task' } });

    expect(load).toHaveBeenCalledTimes(1);
    finish([{ id: 'stale' } as Tasks]);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(load).toHaveBeenCalledTimes(2);
    expect(service.tasks().map((item) => item.id)).toEqual(['fresh']);
  });

  it('reloads nested changes without retaining duplicate rows', async () => {
    await openBook();
    load.mockResolvedValue([
      { id: 'root', isDone: false } as Tasks,
      { id: 'child', parentId: 'root', isDone: true } as Tasks,
    ]);
    channel.next({ id: 'child', operationType: 'insert', content: { snippetType: 'task' } });
    await Promise.resolve();
    expect(service.tasks().length).toBe(2);
    expect(service.numTasks()).toBe(1);
    load.mockResolvedValue([
      { id: 'root', isDone: false },
      { id: 'child', parentId: 'root', isDone: false },
    ]);
    channel.next({ id: 'child', operationType: 'update', content: { isDone: false } });
    await Promise.resolve();
    expect(service.tasks().length).toBe(2);
    expect(service.numTasks()).toBe(2);
  });

  it('deletes a parent through one API operation and refreshes the tree', async () => {
    load.mockResolvedValueOnce([
      { id: 'root', parentId: 'book' },
      { id: 'child', parentId: 'root' },
    ]);
    await openBook();
    expect(service.tasks().map((task) => task.id)).toEqual(['child', 'root']);
    load.mockClear();
    await service.deleteTask('root');
    expect(data.deleteTask).toHaveBeenCalledExactlyOnceWith('root');
    expect(load).toHaveBeenCalledExactlyOnceWith('book');
    expect(service.tasks()).toEqual([]);
  });

  it('reloads authoritative state after a delayed PATCH instead of replaying its payload', async () => {
    let serverDone = false;
    load.mockImplementation(async () => [{ id: 'task', parentId: 'book', isDone: serverDone }]);
    await openBook();
    let finish!: () => void;
    data.patchTask.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const request = service.updateTask({ isDone: true }, 'task');
    serverDone = true;
    channel.next({ id: 'task', operationType: 'update', content: { isDone: true } });
    serverDone = false;
    channel.next({ id: 'task', operationType: 'update', content: { isDone: false } });
    await Promise.resolve();
    finish();
    await request;
    expect(service.tasks()[0].isDone).toBe(false);
  });

  it('refreshes replacement snapshots, including new tasks, type changes and deletions', async () => {
    load.mockResolvedValueOnce([{ id: 'one', content: 'Old', tags: ['obsolete'] } as Tasks]);
    await openBook();
    const replacement = { id: 'one', snippetType: 'task', content: 'New', isDone: false } as Tasks;
    load.mockResolvedValue([replacement]);
    channel.next({ id: 'one', operationType: 'replace', content: replacement });
    await Promise.resolve();
    expect(service.tasks()).toEqual([replacement]);
    expect(service.tasks()[0].tags).toBeUndefined();
    const added = { ...replacement, id: 'two' };
    load.mockResolvedValue([replacement, added]);
    channel.next({ id: 'two', operationType: 'replace', content: added });
    await Promise.resolve();
    expect(service.tasks()).toEqual([replacement, added]);
    load.mockResolvedValue([added]);
    channel.next({
      id: 'one',
      operationType: 'replace',
      content: { id: 'one', snippetType: 'paragraph' },
    });
    await Promise.resolve();
    expect(service.tasks()).toEqual([added]);
    load.mockResolvedValue([]);
    channel.next({
      id: 'two',
      operationType: 'replace',
      content: { ...added, deleted: true },
    });
    await Promise.resolve();
    expect(service.tasks()).toEqual([]);
  });

  it('renumbers equal ranks before inserting a task between its siblings', async () => {
    const rows = ['a', 'b', 'c'].map((id) => ({
      id,
      parentId: 'book',
      content: id,
      defaultOrder: 0,
    }));
    load.mockImplementation(async () => structuredClone(rows));
    data.patchTask.mockImplementation(async (patch: Partial<Tasks>, id: string) => {
      Object.assign(
        rows.find((row) => row.id === id),
        patch,
      );
    });
    await openBook();
    await service.moveBefore(service.hierarchy().byId.get('c'), 'book', 'b');
    expect(service.tasks().map((row) => row.id)).toEqual(['a', 'c', 'b']);
    expect(service.tasks().map((row) => row.defaultOrder)).toEqual([1000, 1500, 2000]);
  });

  it('stops renumbering after leaving and reopening the same book', async () => {
    load.mockResolvedValue(
      ['a', 'b', 'c'].map((id) => ({ id, parentId: 'book', content: id, defaultOrder: 0 })),
    );
    await openBook();
    let finish: () => void;
    data.patchTask.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    const moving = service.moveBefore(service.hierarchy().byId.get('c'), 'book', 'b');
    expect(data.patchTask).toHaveBeenCalledExactlyOnceWith({ defaultOrder: 1000 }, 'a');
    books.next({ id: 'other' });
    await openBook();
    finish();
    await moving;
    expect(data.patchTask).toHaveBeenCalledTimes(1);
  });
});
