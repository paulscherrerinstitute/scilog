import { WidgetItemConfig } from '@model/config';

export class TestSocket {
  static instances: TestSocket[] = [];
  readyState = 0;
  onopen: () => void;
  onmessage: (event: { data: string }) => void;
  onclose: (event: { wasClean: boolean }) => void;
  onerror: (event: Error) => void;
  send = vi.fn().mockName('send');
  close = vi
    .fn()
    .mockName('close')
    .mockImplementation(() => this.serverClose());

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
  serverClose(wasClean = true) {
    this.readyState = 3;
    this.onclose?.({ wasClean });
  }
  fail() {
    this.readyState = 3;
    this.onerror(new Error('network unavailable'));
  }
}

type Join = {
  type: 'subscribe';
  subscriptionId: string;
  logbookId: string;
  config: WidgetItemConfig;
};
export const messages = (socket: TestSocket) =>
  socket.send.mock.calls.map(([data]) => JSON.parse(data));
export const joins = (socket: TestSocket): Join[] =>
  messages(socket).filter((message) => message.type === 'subscribe');
export const authenticate = (socket = TestSocket.instances.at(-1)): TestSocket => {
  socket.open();
  socket.receive({ type: 'authenticated', version: 2 });
  return socket;
};
export const acknowledge = (socket: TestSocket, join: Join) =>
  socket.receive({
    type: 'joined',
    subscriptionId: join.subscriptionId,
    logbookId: join.logbookId,
  });
export const event = (subscriptionId: string, id = 'entry') => ({
  type: 'notification',
  subscriptionId,
  event: {
    documentKey: { _id: id },
    operationType: 'insert',
    fullDocument: { _id: id, content: 'New entry' },
  },
});
