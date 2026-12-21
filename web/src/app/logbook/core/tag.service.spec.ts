import { HttpTestingController } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TasksService } from './tasks.service';
import { TagService } from './tag.service';
import { setupLiveLogbook, selectBook, expectSnapshot } from 'src/testing/live-logbook';
import { TestSocket, authenticate, acknowledge, joins, event } from 'src/testing/test-socket';

describe('TagService', () => {
  setupLiveLogbook();

  it('resets automatic reuse when leaving the current logbook', () => {
    const service = TestBed.inject(TagService);
    selectBook('A');
    expect(service.autoReuse()).toBe(false);
    service.autoReuse.set(true);
    selectBook('A');
    expect(service.autoReuse()).toBe(true);
    selectBook('B');
    expect(service.autoReuse()).toBe(false);
    selectBook('A');
    expect(service.autoReuse()).toBe(false);
  });

  it('refreshes rankings independently of tasks on the same session socket', async () => {
    const service = TestBed.inject(TagService);
    const tasks = TestBed.inject(TasksService);
    selectBook('A');
    const socket = authenticate();
    expect(TestSocket.instances).toHaveLength(1);
    const tags = joins(socket).find((join) => !join.config.filter.snippetType);
    const task = joins(socket).find((join) => join.config.filter.snippetType);
    acknowledge(socket, tags);
    acknowledge(socket, task);
    expectSnapshot('basesnippets/', 'A').flush([{ tags: ['a', 'b'] }, { tags: ['b'] }]);
    expectSnapshot('tasks', 'A').flush([{ id: 'task', isDone: false }]);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(service.tags()).toEqual(['b', 'a']);
    const insert = event(tags.subscriptionId);
    Object.assign(insert.event.fullDocument, { parentId: 'A', tags: ['a', 'c'] });
    socket.receive(insert);
    expectSnapshot('basesnippets/', 'A').flush([
      { tags: ['a', 'b'] },
      { tags: ['b'] },
      { tags: ['a', 'c'] },
    ]);
    expect(service.tags()).toEqual(['a', 'b', 'c']);
    expect(tasks.numTasks()).toBe(1);
    selectBook(null);
    expect(service.tags()).toEqual([]);
  });

  it('skips untagged inserts and unrelated edits but refreshes on tag or membership changes', async () => {
    const service = TestBed.inject(TagService);
    selectBook('A');
    const socket = authenticate();
    const join = joins(socket)[0];
    acknowledge(socket, join);
    expectSnapshot('basesnippets/', 'A').flush([{ tags: ['old'] }]);
    await TestBed.inject(ApplicationRef).whenStable();

    const update = (updatedFields: Record<string, unknown>, removedFields: string[] = []): void => {
      socket.receive({
        type: 'notification',
        subscriptionId: join.subscriptionId,
        event: {
          documentKey: { _id: 'view' },
          operationType: 'update',
          updateDescription: { updatedFields, removedFields },
        },
      });
    };
    const configuration = { widgetConfig: [] };
    const untagged = event(join.subscriptionId);
    Object.assign(untagged.event.fullDocument, { parentId: 'A', tags: [] });
    socket.receive(untagged);
    const history = event(join.subscriptionId);
    Object.assign(history.event.fullDocument, { parentId: 'history', tags: ['old'] });
    socket.receive(history);
    update({ textcontent: 'Edited', files: [], updatedAt: '2026-01-01', updatedBy: 'author' });
    update({ content: 'Edited', updatedAt: '2026-01-01', updatedBy: 'author' });
    update({ configuration });
    TestBed.inject(HttpTestingController).expectNone((req) => req.url === '/api/basesnippets/');
    expect(service.tags()).toEqual(['old']);

    update({ configuration, tags: ['new'] });
    expectSnapshot('basesnippets/', 'A').flush([{ tags: ['new'] }]);
    expect(service.tags()).toEqual(['new']);
    update({ 'tags.0': 'renamed' });
    expectSnapshot('basesnippets/', 'A').flush([{ tags: ['renamed'] }]);
    expect(service.tags()).toEqual(['renamed']);
    update({ deleted: true });
    expectSnapshot('basesnippets/', 'A').flush([]);
    expect(service.tags()).toEqual([]);
    update({ deleted: false });
    expectSnapshot('basesnippets/', 'A').flush([{ tags: ['renamed'] }]);
    expect(service.tags()).toEqual(['renamed']);
    update({ configuration }, ['tags']);
    expectSnapshot('basesnippets/', 'A').flush([]);
    expect(service.tags()).toEqual([]);
  });

  it('allows retry after failure and cancels the new read on switch', async () => {
    const service = TestBed.inject(TagService);
    selectBook('A');
    const socket = authenticate();
    acknowledge(socket, joins(socket)[0]);
    expectSnapshot('basesnippets/', 'A').flush('error', { status: 503, statusText: 'Offline' });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(service.error()).toBeTruthy();
    expect(service.tags()).toEqual([]);
    service.retry();
    TestBed.tick();
    acknowledge(socket, joins(socket)[1]);
    const retry = expectSnapshot('basesnippets/', 'A');
    selectBook('B');
    expect(retry.cancelled).toBe(true);
    acknowledge(socket, joins(socket)[2]);
    expectSnapshot('basesnippets/', 'B').flush([{ tags: ['new'] }]);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(service.tags()).toEqual(['new']);
    expect(service.error()).toBeUndefined();
  });
});
