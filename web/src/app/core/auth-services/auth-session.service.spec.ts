import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { AuthSessionService } from './auth-session.service';

describe('AuthSessionService', () => {
  let service: AuthSessionService;
  let reload: jasmine.Spy;
  let token: string | null;
  let sessionId: string | null;

  beforeEach(() => {
    token = localStorage.getItem('id_token');
    sessionId = localStorage.getItem('id_session');
    reload = jasmine.createSpy('reload');
    TestBed.configureTestingModule({
      teardown: { destroyAfterEach: true },
      providers: [{ provide: DOCUMENT, useValue: { location: { reload } } }],
    });
    service = TestBed.inject(AuthSessionService);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    for (const [key, value] of [
      ['id_token', token],
      ['id_session', sessionId],
    ]) {
      if (value === null) localStorage.removeItem(key!);
      else localStorage.setItem(key!, value!);
    }
  });

  it('publishes a new session only after both stored values are updated', () => {
    const values: (string | null)[][] = [];
    const subscription = service.changes.subscribe(() =>
      values.push([service.token, localStorage.getItem('id_session')]),
    );
    service.start('replacement-token', 'replacement-session');
    service.end();
    expect(values).toEqual([
      ['replacement-token', 'replacement-session'],
      [null, null],
    ]);
    expect(reload).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('reloads external session changes while observed', () => {
    const subscription = service.changes.subscribe();
    window.dispatchEvent(new StorageEvent('storage', { key: 'id_token' }));
    expect(reload).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
  });

  it('reloads once and notifies every observer after external credentials change', () => {
    const first = jasmine.createSpy('first'),
      second = jasmine.createSpy('second');
    const a = service.changes.subscribe(first),
      b = service.changes.subscribe(second);
    window.dispatchEvent(new StorageEvent('storage', { key: 'id_token' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    a.unsubscribe();
    b.unsubscribe();
  });

  it('ignores unrelated storage changes and reloads when storage is cleared', () => {
    const subscription = service.changes.subscribe();
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(reload).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
  });

  it('removes its external storage listener after its last observer leaves', () => {
    const subscription = service.changes.subscribe();
    subscription.unsubscribe();
    window.dispatchEvent(new StorageEvent('storage', { key: 'id_token' }));
    expect(reload).not.toHaveBeenCalled();
  });
});
