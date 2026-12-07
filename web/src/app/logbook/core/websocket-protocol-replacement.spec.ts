import { parseNotification, parseServerMessage } from './websocket-protocol';

describe('WebSocket full-document notifications', () => {
  for (const operationType of ['insert', 'replace'] as const) {
    it(`preserves the complete ${operationType} document and normalizes its ID`, () => {
      const frame = parseServerMessage(
        JSON.stringify({
          type: 'notification',
          subscriptionId: 'one',
          event: {
            operationType,
            documentKey: { _id: 'snippet' },
            fullDocument: { _id: 'snippet', textcontent: 'new', metadata: { custom: [1, 'two'] } },
          },
        }),
      );
      if (frame.type !== 'notification') throw new Error('Expected notification');
      expect(parseNotification(frame.event)).toEqual({
        id: 'snippet',
        operationType,
        content: { id: 'snippet', textcontent: 'new', metadata: { custom: [1, 'two'] } },
      });
    });
  }
});
