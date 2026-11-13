import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { SnackbarService } from '@shared/snackbar.service';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { WidgetItemConfig } from '@model/config';
import { ChangeStreamService } from './change-stream.service';

class TestSocket {
  static instances: TestSocket[] = [];
  readyState = 0;
  onopen: () => void;
  onmessage: (event: { data: string }) => void;
  onclose: (event: { wasClean: boolean }) => void;
  send = jasmine.createSpy('send');

  constructor() {
    TestSocket.instances.push(this);
  }

  open() {
    this.readyState = 1;
    this.onopen();
  }

  receive(message: object) {
    this.onmessage({ data: JSON.stringify(message) });
  }

  close() {
    this.readyState = 3;
    this.onclose?.({ wasClean: true });
  }
}

describe('ChangeStreamService', () => {
  let service: ChangeStreamService;
  let originalSocket: typeof WebSocket;
  const plot = { filter: { snippetType: ['plot'] } } as WidgetItemConfig;
  const timeline = { filter: { snippetType: ['paragraph'] } } as WidgetItemConfig;

  beforeEach(() => {
    TestSocket.instances = [];
    originalSocket = globalThis.WebSocket;
    globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      providers: [
        ChangeStreamService,
        {
          provide: SnackbarService,
          useValue: jasmine.createSpyObj(['showServerMessage', 'hideServerMessage']),
        },
        {
          provide: ServerSettingsService,
          useValue: { getSocketAddress: () => 'ws://test.invalid' },
        },
      ],
    });
    service = TestBed.inject(ChangeStreamService);
  });

  afterEach(() => {
    globalThis.WebSocket = originalSocket;
  });

  it('rejoins with its own filter and forwards updates after reconnecting', fakeAsync(() => {
    const recovered = jasmine.createSpy('recovered');
    const next = jasmine.createSpy('next');
    const first = service.getNotification('book-a', plot, recovered).subscribe(next);
    const second = service.getNotification('book-b', timeline).subscribe();
    const [plotSocket, timelineSocket] = TestSocket.instances;
    plotSocket.open();
    timelineSocket.open();
    expect(JSON.parse(timelineSocket.send.calls.mostRecent().args[0]).message.config).toEqual(
      timeline,
    );
    plotSocket.close();
    tick(10_000);
    const reconnect = TestSocket.instances[2];
    reconnect.open();
    expect(JSON.parse(reconnect.send.calls.mostRecent().args[0]).message).toEqual(
      jasmine.objectContaining({ join: 'book-a', config: plot }),
    );
    reconnect.receive({ ping: 'ping' });
    reconnect.receive({
      'new-notification': {
        documentKey: { _id: 'plot-1' },
        operationType: 'update',
        updateDescription: { updatedFields: { name: 'Updated' } },
      },
    });
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledOnceWith({
      id: 'plot-1',
      operationType: 'update',
      content: { name: 'Updated' },
    });
    first.unsubscribe();
    second.unsubscribe();
  }));

  it('clears a closed subscription without reporting recovery', fakeAsync(() => {
    const snackbar = TestBed.inject(SnackbarService);
    const recovered = jasmine.createSpy('recovered');
    const subscription = service.getNotification('book-a', plot, recovered).subscribe();
    TestSocket.instances[0].open();
    TestSocket.instances[0].close();
    tick(10_000);
    expect(snackbar.showServerMessage).toHaveBeenCalledTimes(1);
    const [connection] = (snackbar.showServerMessage as jasmine.Spy).calls.mostRecent().args;

    subscription.unsubscribe();
    expect(snackbar.hideServerMessage).toHaveBeenCalledOnceWith(connection, false);
    expect(recovered).not.toHaveBeenCalled();
  }));

  it('cancels an outstanding reconnect when the consumer leaves', fakeAsync(() => {
    const subscription = service.getNotification('book-a', plot).subscribe();
    TestSocket.instances[0].open();
    TestSocket.instances[0].close();
    subscription.unsubscribe();
    tick(40_000);
    expect(TestSocket.instances.length).toBe(1);
  }));

  it('reconnects a silent socket and stops its watchdog after unsubscribe', fakeAsync(() => {
    const subscription = service.getNotification('book-a', plot).subscribe();
    const socket = TestSocket.instances[0];
    socket.open();
    tick(30_000);
    expect(socket.readyState).toBe(3);
    tick(10_000);
    expect(TestSocket.instances.length).toBe(2);
    subscription.unsubscribe();
    tick(60_000);
    expect(TestSocket.instances.length).toBe(2);
  }));

  it('closes sockets and cancels retries when the service is destroyed', fakeAsync(() => {
    const first = service.getNotification('book-a', plot).subscribe();
    const second = service.getNotification('book-b', timeline).subscribe();
    const [plotSocket, timelineSocket] = TestSocket.instances;
    plotSocket.open();
    timelineSocket.open();
    plotSocket.close();
    TestBed.resetTestingModule();
    expect(first.closed).toBeTrue();
    expect(second.closed).toBeTrue();
    expect(timelineSocket.readyState).toBe(3);
    tick(60_000);
    expect(TestSocket.instances.length).toBe(2);
  }));
});
