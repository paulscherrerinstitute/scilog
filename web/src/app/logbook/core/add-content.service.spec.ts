import { TestBed } from '@angular/core/testing';
import { AddContentService } from './add-content.service';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { UserPreferencesService } from '@shared/user-preferences.service';

describe('AddContentService', () => {
  let service: AddContentService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: LogbookItemDataService,
          useValue: {
            uploadParagraph: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: UserPreferencesService,
          useValue: {
            userInfo: { username: 'test-user' },
          },
        },
      ],
    });

    service = TestBed.inject(AddContentService);
  });

  it('should deliver a message only to the matching widget', () => {
    const firstHandler = vi.fn();
    const secondHandler = vi.fn();
    const firstSubscription = service.handleMessages('widget-1', firstHandler);
    const secondSubscription = service.handleMessages('widget-2', secondHandler);
    const message = { textcontent: 'comment' };

    service.changeMessage(message, 'widget-2');

    expect(firstHandler).not.toHaveBeenCalled();
    expect(secondHandler).toHaveBeenCalledTimes(1);
    expect(secondHandler).toHaveBeenCalledWith(message);

    firstSubscription.unsubscribe();
    secondSubscription.unsubscribe();
  });

  it('should not replay a message to later subscribers', () => {
    const message = { textcontent: 'comment' };
    const lateHandler = vi.fn();

    service.changeMessage(message, 'widget-1');
    const subscription = service.handleMessages('widget-1', lateHandler);

    expect(lateHandler).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('should not route a message with an empty origin ID', () => {
    const handler = vi.fn();
    const subscription = service.handleMessages('widget-1', handler);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      service.changeMessage({ textcontent: 'comment' }, '');

      expect(handler).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      subscription.unsubscribe();
      warnSpy.mockRestore();
    }
  });

  it('should not route a message with an unknown origin ID', () => {
    const handler = vi.fn();
    const subscription = service.handleMessages('widget-1', handler);

    service.changeMessage({ textcontent: 'comment' }, 'unknown-widget');

    expect(handler).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('should stop routing after a widget unsubscribes', () => {
    const handler = vi.fn();
    const subscription = service.handleMessages('widget-1', handler);
    subscription.unsubscribe();

    service.changeMessage({ textcontent: 'comment' }, 'widget-1');

    expect(handler).not.toHaveBeenCalled();
  });
});
