import { deferred } from 'src/testing/deferred';
import { QuoteSaveError } from '@shared/remote-data.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  MatDialogModule,
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialogState,
} from '@angular/material/dialog';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AddContentComponent } from './add-content.component';
import { AddContentService, EditLockLostError } from '@shared/add-content.service';
import { ChangeStreamNotification } from '@shared/changestreamnotification.model';
import { LinkType, Paragraphs } from '@model/paragraphs';
import { AppConfigService } from 'src/app/app-config.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { TagService } from '../tag.service';
import { CKEditorModule, ChangeEvent } from '@ckeditor/ckeditor5-angular';

const getConfig = () => ({});

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'ckeditor',
  template: '',
})
class CKEditorStubComponent {
  config = input<unknown>();
  editor = input<unknown>();
  data = input<string>();
}
class AddContentServiceMock {
  canResumeEdit = vi.fn();
  detachPendingHeartbeat = vi.fn();
  changeMessage = vi.fn();
  submitContent = vi.fn().mockResolvedValue(undefined);
}
function configureTestingModule(dialogData: object) {
  return TestBed.configureTestingModule({
    imports: [MatDialogModule, AddContentComponent],
    providers: [
      { provide: TagService, useValue: { tags: () => [], error: () => null } },
      { provide: MAT_DIALOG_DATA, useValue: dialogData },
      { provide: MatDialogRef, useValue: { getState: () => MatDialogState.OPEN } },
      { provide: AddContentService, useClass: AddContentServiceMock },
      { provide: AppConfigService, useValue: { getConfig } },
      provideHttpClient(withInterceptorsFromDi()),
      provideHttpClientTesting(),
    ],
  })
    .overrideComponent(AddContentComponent, {
      add: { imports: [CKEditorStubComponent] },
      remove: { imports: [CKEditorModule] },
    })
    .compileComponents();
}

function getEditorStub(fixture: ComponentFixture<AddContentComponent>) {
  return fixture.debugElement.query(By.directive(CKEditorStubComponent))
    .componentInstance as CKEditorStubComponent;
}

describe('AddContentComponent', () => {
  let component: AddContentComponent;
  let fixture: ComponentFixture<AddContentComponent>;
  let notificationMock = {
    ownerGroup: 'p16298',
    accessGroups: ['slscsaxs'],
    snippetType: 'paragraph',
    isPrivate: false,
    defaultOrder: 1617025441290000,
    createdAt: '2021-03-29T13:44:01.290Z',
    createdBy: 'wakonig_k@psi.ch',
    updatedAt: '2021-03-29T13:44:01.290Z',
    updatedBy: 'wakonig_k@psi.ch',
    parentId: '602d4338daa91a637da213c4',
    tags: [],
    versionable: true,
    deleted: false,
    linkType: 'paragraph',
    textcontent: '<p>reply 2</p>',
    id: '6061d9a13587f37b851694d5',
    subsnippets: [
      {
        ownerGroup: 'p16298',
        accessGroups: ['slscsaxs'],
        snippetType: 'paragraph',
        isPrivate: false,
        defaultOrder: 1617025441332000,
        createdAt: '2021-03-29T13:44:01.332Z',
        createdBy: 'wakonig_k@psi.ch',
        updatedAt: '2021-03-29T13:44:01.332Z',
        updatedBy: 'wakonig_k@psi.ch',
        parentId: '6061d9a13587f37b851694d5',
        tags: [],
        versionable: true,
        deleted: false,
        linkType: 'quote',
        textcontent: '<p>msg 2</p>',
        files: [],
        id: '6061d9a13587f37b851694d6',
      },
    ],
  };

  beforeEach(async () => configureTestingModule({ originId: 'widget-1' }));
  beforeEach(() => {
    fixture = TestBed.createComponent(AddContentComponent);
    component = fixture.componentInstance;
    TestBed.inject(MatDialogRef).close = vi.fn();
    fixture.detectChanges();
  });

  it('retries only the quote even after another failed attachment', async () => {
    component.message = {
      parentId: 'book',
      linkType: LinkType.QUOTE,
      subsnippets: [{ id: 'source' }],
    };
    component.setupComponent();
    const retry = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const send = vi.mocked(TestBed.inject(AddContentService).changeMessage);
    send.mockRejectedValueOnce(new QuoteSaveError(retry, new Error()));
    const dialog = TestBed.inject(MatDialogRef);
    await component.addContent(null);
    expect(send.mock.lastCall[0]).toMatchObject({
      parentId: 'book',
      linkType: LinkType.PARAGRAPH,
      subsnippets: [{ linkType: LinkType.QUOTE }],
    });
    await component.addContent(null);
    fixture.detectChanges();
    expect(component['status']()).toBe('quotePending');
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
      'Reply saved',
    );
    expect(component.sendButton.nativeElement.textContent).toContain('Retry quote');
    expect(fixture.nativeElement.querySelector('mat-dialog-content').hasAttribute('inert')).toBe(
      true,
    );
    expect(dialog.close).not.toHaveBeenCalled();
    await component.addContent(null);
    expect(send).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledTimes(2);
    expect(dialog.close).toHaveBeenCalledExactlyOnceWith(true);
  });
  it('leaves a newer stored edit intact when a save completes', async () => {
    component.message = { id: 'concurrent' };
    component.setupComponent();
    component.data = '<p>original</p>';
    const save = vi.spyOn(component, 'sendMessage').mockResolvedValue(true);
    localStorage.setItem('concurrent_message', 'original');
    const pending = component.addContent(null);
    localStorage.setItem('concurrent_message', 'newer');
    await pending;
    expect(save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'concurrent', textcontent: '<p>original</p>' }),
    );
    expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledExactlyOnceWith(true);
    expect(localStorage.getItem('concurrent_message')).toBe('newer');
    localStorage.removeItem('concurrent_message');
  });

  it.each(['getItem', 'removeItem'] as const)(
    'closes a saved edit once even when draft cleanup fails at %s',
    async (operation) => {
      component.message = { id: 'cleanup' };
      component.setupComponent();
      await component['heartbeat'];
      component.data = '<p>saved</p>';
      const save = vi.mocked(TestBed.inject(AddContentService).changeMessage);
      save.mockClear().mockResolvedValueOnce(true);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = new DOMException('Access denied', 'SecurityError');
      const pending = component.addContent(null);
      const storage = vi.spyOn(Storage.prototype, operation).mockImplementationOnce(() => {
        throw error;
      });
      await pending;
      await component.addContent(null);
      expect(storage.mock.contexts[0]).toBe(localStorage);
      expect(storage.mock.calls[0][0]).toBe('cleanup_message');
      expect(warn).toHaveBeenCalledWith(expect.any(String), error);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.lastCall[0]).toMatchObject({ id: 'cleanup', textcontent: '<p>saved</p>' });
      expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledExactlyOnceWith(true);
    },
  );

  it.each([true, false])(
    'checks the entry before resuming an expired edit (unchanged %s)',
    async (unchanged) => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      try {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const service = TestBed.inject(AddContentService);
        const send = vi.mocked(service.changeMessage).mockResolvedValue({ markerId: 'mine' });
        const check = vi.mocked(service.canResumeEdit).mockResolvedValue(unchanged);
        component.message = { id: 'expired', updatedAt: 'initial' };
        component.setupComponent();
        await component['heartbeat'];
        component.data = '<p>mine</p>';
        vi.advanceTimersByTime(239000);
        send
          .mockRejectedValueOnce(new Error('offline'))
          .mockRejectedValueOnce(new Error('offline'));
        await component.addContent(null);
        await component['heartbeat'];
        vi.advanceTimersByTime(62000);
        expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
        send.mockClear();
        component.changeChain();
        expect(send).not.toHaveBeenCalled();
        await component.addContent(null);
        expect(check.mock.calls).toEqual(
          unchanged
            ? [[component.message], [component.message, { markerId: 'mine' }]]
            : [[component.message]],
        );
        if (unchanged) {
          expect(send.mock.calls.map(([entry]) => entry.snippetType ?? entry.textcontent)).toEqual([
            'edit',
            '<p>mine</p>',
          ]);
          expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledWith(true);
        } else {
          component.releaseEditLock();
          expect(send).not.toHaveBeenCalled();
          expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
          expect(component.data).toBe('<p>mine</p>');
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('rechecks an unconfirmed marker after a read failure without refreshing or releasing it', async () => {
    const service = TestBed.inject(AddContentService);
    const send = vi
      .mocked(service.changeMessage)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce({ markerId: 'mine' });
    const check = vi
      .mocked(service.canResumeEdit)
      .mockResolvedValueOnce(true)
      .mockRejectedValue(new Error('offline'));
    component.message = { id: 'entry', updatedAt: 'initial' };
    component.setupComponent();
    await component['heartbeat'];
    component.data = '<p>mine</p>';
    send.mockClear();
    await component.addContent(null);
    component.changeChain();
    await component.addContent(null);
    component.releaseEditLock();
    expect(check.mock.calls).toEqual([
      [component.message],
      [component.message, { markerId: 'mine' }],
      [component.message, { markerId: 'mine' }],
    ]);
    expect(send.mock.calls.map(([entry]) => [entry.snippetType, entry.toDelete])).toEqual([
      ['edit', false],
    ]);
    expect(component['status']()).toBe('failed');
    expect(component.data).toBe('<p>mine</p>');
    expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
  });

  it('reacquires on the next save after another editor supersedes and releases the lock', async () => {
    const service = TestBed.inject(AddContentService);
    const send = vi
      .mocked(service.changeMessage)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce({ markerId: 'old' })
      .mockResolvedValueOnce({ markerId: 'fresh' })
      .mockResolvedValueOnce(true);
    const check = vi
      .mocked(service.canResumeEdit)
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new EditLockLostError())
      .mockResolvedValue(true);
    component.message = { id: 'entry', updatedAt: 'original' };
    component.setupComponent();
    await component['heartbeat'];
    component.data = '<p>mine</p>';
    send.mockClear();
    await component.addContent(null);
    component.changeChain();
    expect(send).toHaveBeenCalledTimes(1);
    expect(component['status']()).toBe('failed');
    await component.addContent(null);
    expect(check.mock.calls.map(([, marker]) => marker?.markerId)).toEqual([
      undefined,
      'old',
      undefined,
      'fresh',
    ]);
    expect(send.mock.calls.map(([entry]) => entry.snippetType ?? entry.textcontent)).toEqual([
      'edit',
      'edit',
      '<p>mine</p>',
    ]);
    expect(component['status']()).toBe('saved');
  });

  it('keeps the draft if the entry changed during lock acquisition', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const service = TestBed.inject(AddContentService);
      const send = vi.mocked(service.changeMessage).mockResolvedValue({ markerId: 'mine' });
      component.message = { id: 'entry', updatedAt: 'initial' };
      component.setupComponent();
      await component['heartbeat'];
      component.data = '<p>mine</p>';
      vi.advanceTimersByTime(300_000);
      send.mockClear();
      const revision = deferred<boolean>();
      vi.mocked(service.canResumeEdit)
        .mockResolvedValueOnce(true)
        .mockReturnValueOnce(revision.promise);
      const saving = component.addContent(null);
      await vi.advanceTimersByTimeAsync(0);
      expect(service.canResumeEdit).toHaveBeenLastCalledWith(component.message, {
        markerId: 'mine',
      });
      component.changeChain();
      revision.resolve(false);
      await saving;
      expect(component['status']()).toBe('conflict');
      fixture.detectChanges();
      expect(component.sendButton.nativeElement.disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
        'Copy your draft',
      );
      component.changeChain();
      component.releaseEditLock();
      expect(send.mock.calls.map(([entry]) => [entry.snippetType, entry.toDelete])).toEqual([
        ['edit', false],
      ]);
      expect(component.data).toBe('<p>mine</p>');
      expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['initial', 'retry'])(
    'keeps a draft retryable when the %s lock request stalls',
    async (phase) => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      try {
        const service = TestBed.inject(AddContentService);
        const send = vi.mocked(service.changeMessage).mockResolvedValue(true);
        const check = vi.mocked(service.canResumeEdit).mockResolvedValue(true);
        const stalled = deferred<boolean>();
        component.message = { id: 'stalled', updatedAt: 'original' };
        if (phase === 'initial') send.mockReturnValueOnce(stalled.promise);
        else send.mockResolvedValueOnce(false);
        component.setupComponent();
        if (phase === 'retry') {
          await component['heartbeat'];
          send.mockReturnValueOnce(stalled.promise);
        }
        component.data = '<p>keep me</p>';
        const saving = component.addContent(null);
        await vi.advanceTimersByTimeAsync(299_999);
        expect(component['status']()).toBe('saving');
        await vi.advanceTimersByTimeAsync(1);
        expect(component['status']()).toBe('failed');
        await saving;
        expect(TestBed.inject(MatDialogRef).disableClose).toBeFalsy();
        expect(component.data).toBe('<p>keep me</p>');
        expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();

        const fresh = deferred<{ markerId: string }>();
        send.mockClear().mockReturnValueOnce(fresh.promise);
        check.mockClear();
        const retry = component.addContent(null);
        await vi.advanceTimersByTimeAsync(0);
        expect(check).toHaveBeenCalledExactlyOnceWith(component.message);
        expect(send).toHaveBeenCalledTimes(1);
        stalled.resolve(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(component['expiresAt']).toBe(0);
        expect(send).toHaveBeenCalledTimes(1);
        fresh.resolve({ markerId: 'mine' });
        await retry;
        expect(send.mock.lastCall[0]).toMatchObject({
          id: 'stalled',
          textcontent: '<p>keep me</p>',
        });
        expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledExactlyOnceWith(true);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('prevents cancellation during a save and explains a failure before retry', async () => {
    const pending = deferred<boolean>();
    vi.mocked(TestBed.inject(AddContentService).changeMessage).mockReturnValueOnce(pending.promise);
    const cancel = [...fixture.nativeElement.querySelectorAll('button')].find(
      (button: HTMLButtonElement) => button.textContent.trim() === 'Cancel',
    );
    const save = component.addContent(null);
    fixture.detectChanges();
    expect(cancel.disabled).toBe(true);
    expect(component.sendButton.nativeElement.disabled).toBe(true);
    cancel.click();
    expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
    pending.reject(new Error('offline'));
    await save;
    fixture.detectChanges();
    expect(cancel.disabled).toBe(false);
    expect(component.sendButton.nativeElement.disabled).toBe(false);
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
      'Save failed',
    );
  });

  it('does not submit a draft while an image is loading', async () => {
    component.data = '<p>preview</p>';
    component['uploading'].set(true);
    fixture.detectChanges();
    expect(component.sendButton.nativeElement.disabled).toBe(true);
    await component.addContent(null);
    expect(TestBed.inject(AddContentService).changeMessage).not.toHaveBeenCalled();
    expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
  });

  it('routes a mobile draft to its configured destination', () => {
    component.config = { filter: { targetId: 'other' } } as typeof component.config;
    component['logbookInfo'].logbookInfo = { id: 'current' };
    component.setupComponent();
    expect(component.notification.parentId).toBe('other');
  });

  it.each(['expired', 'released', 'closing', 'late renewal'])(
    'stops a pending attachment edit when its lock is %s',
    async (reason) => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      try {
        const pending = deferred<boolean>();
        const send = vi
          .mocked(component['dataService'].changeMessage)
          .mockResolvedValue({ markerId: 'mine' });
        component.message = { id: 'slow' };
        component.setupComponent();
        await component['heartbeat'];
        component.data = '<p>draft</p>';
        send.mockReturnValueOnce(pending.promise);
        const saving = component.addContent(null);
        const guard = send.mock.lastCall[2].canPatch;
        expect(guard()).toBe(true);
        if (reason === 'released') component.releaseEditLock();
        else if (reason === 'closing')
          vi.spyOn(TestBed.inject(MatDialogRef), 'getState').mockReturnValue(
            MatDialogState.CLOSING,
          );
        else if (reason === 'late renewal') {
          const late = deferred<boolean>();
          send.mockReturnValueOnce(late.promise);
          vi.advanceTimersByTime(310000);
          expect(guard()).toBe(false);
          late.resolve(true);
          await component['heartbeat'];
        } else {
          send.mockResolvedValueOnce(false);
          vi.advanceTimersByTime(240000);
          await component['heartbeat'];
          vi.advanceTimersByTime(60000);
        }
        expect(guard()).toBe(false);
        pending.reject(new Error('expired'));
        await saving;
        if (reason === 'late renewal') {
          const check = vi.mocked(component['dataService'].canResumeEdit);
          check.mockRejectedValueOnce(new Error('Entry still locked')).mockResolvedValue(true);
          await component.addContent(null);
          expect(component['status']()).toBe('failed');
          vi.advanceTimersByTime(300000);
          await component.addContent(null);
          expect(check).toHaveBeenCalledTimes(3);
          expect(component['status']()).toBe('saved');
          return;
        }
        expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('keeps the editor available for retry when a save crosses lock expiry', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const pending = deferred<boolean>();
      const send = vi.spyOn(component['dataService'], 'changeMessage').mockResolvedValue(true);
      component.message = { id: 'slow-edit' };
      component.originId = 'widget';
      component.setupComponent();
      await component['heartbeat'];
      component.data = '<p>draft</p>';
      vi.advanceTimersByTime(239000);
      send.mockReturnValueOnce(pending.promise);
      const saving = component.addContent(null);
      expect(send.mock.lastCall[0]).toMatchObject({ id: 'slow-edit', textcontent: '<p>draft</p>' });
      vi.advanceTimersByTime(1000);
      expect(send.mock.lastCall[0]).toMatchObject({
        id: 'slow-edit',
        snippetType: 'edit',
        toDelete: false,
      });
      await component['heartbeat'];
      vi.advanceTimersByTime(60000);
      pending.reject(new Error('offline'));
      await saving;
      const dialog = TestBed.inject(MatDialogRef);
      expect(dialog.close).not.toHaveBeenCalled();
      await component.addContent(null);
      expect(dialog.close).toHaveBeenCalledExactlyOnceWith(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('continues refreshing the lock after a failed edit until release', async () => {
    component.message = { id: 'retry-edit' };
    component.originId = 'widget';
    const send = vi.spyOn(component['dataService'], 'changeMessage').mockResolvedValue(true);
    send.mockClear();
    component.setupComponent();
    await component['heartbeat'];
    component.data = '<p>draft</p>';
    send.mockRejectedValueOnce(new Error('offline'));
    await component.addContent(null);
    expect(component['status']()).toBe('failed');
    expect(send.mock.lastCall[0]).toMatchObject({ snippetType: 'edit', toDelete: false });
    await component['heartbeat'];
    component.changeChain('<p>more</p>');
    expect(send.mock.lastCall[0]).toMatchObject({
      id: 'retry-edit',
      snippetType: 'edit',
      toDelete: false,
    });
    await component.addContent(null);
    component.releaseEditLock();
    component.changeChain('<p>late</p>');
    expect(send).toHaveBeenCalledTimes(6);
    expect(send.mock.lastCall[0]).toMatchObject({ toDelete: true });
  });

  it('retains the draft until a retry succeeds', async () => {
    const dialog = TestBed.inject(MatDialogRef);
    dialog.close = vi.fn();
    component.message = { id: 'retry' };
    component.setupComponent();
    await component['heartbeat'];
    component.data = '<p>draft</p>';
    localStorage.setItem('retry_message', 'draft');
    const save = vi
      .spyOn(component, 'sendMessage')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(true);
    await component.addContent(null);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(component['status']()).toBe('failed');
    expect(localStorage.getItem('retry_message')).toBe('draft');
    await component.addContent(null);
    const draft = expect.objectContaining({ id: 'retry', textcontent: '<p>draft</p>' });
    // The argument-free call renews the edit lock between the two writes.
    expect(save.mock.calls).toEqual([[draft], [], [draft]]);
    expect(dialog.close).toHaveBeenCalledExactlyOnceWith(true);
    expect(localStorage.getItem('retry_message')).toBeNull();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('saves and closes once when the shortcut is pressed twice in the editor', async () => {
    const send = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.data = '<p>note</p>';
    const dialog = TestBed.inject(MatDialogRef) as any;
    dialog._closeInteractionType = undefined;
    dialog._containerInstance = {};
    dialog.close = vi.fn();
    const editor = fixture.nativeElement.querySelector('ckeditor');
    const press = () =>
      editor.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
      );
    press();
    press();
    expect(send).toHaveBeenCalledTimes(1);
    expect(component.notification.textcontent).toContain('note');
    await fixture.whenStable();
    await component.addContent(null);
    expect(send).toHaveBeenCalledTimes(1);
    expect(dialog.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('sends the tag still being typed with the shortcut from the tag field', async () => {
    const send = vi.mocked(TestBed.inject(AddContentService).changeMessage).mockResolvedValue(true);
    component.data = '<p>note</p>';
    const dialog = TestBed.inject(MatDialogRef) as any;
    dialog._closeInteractionType = undefined;
    dialog._containerInstance = {};
    dialog.close = vi.fn();
    component.tag = ['shift'];
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('.tags__input');
    input.value = 'beamtime';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
    );
    await fixture.whenStable();
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tags: ['shift', 'beamtime'], textcontent: '<p>note</p>' }),
      'widget-1',
      undefined,
    );
    expect(dialog.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('should prepare subsnippet paragraph', () => {
    component.message = {
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      defaultOrder: 1617025441332000,
      createdAt: '2021-03-29T13:44:01.332Z',
      createdBy: 'wakonig_k@psi.ch',
      updatedAt: '2021-03-29T13:44:01.332Z',
      updatedBy: 'wakonig_k@psi.ch',
      parentId: '6061d9a13587f37b851694d5',
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'paragraph',
      textcontent: '<p>msg 2</p>',
      files: [],
      id: '6061d9a13587f37b851694d6',
    };
    vi.spyOn(component, 'sendMessage').mockResolvedValue(true);
    const setFromLocalStorageSpy = vi
      .spyOn<any, any>(component, 'setFromLocalStorage')
      .mockReturnValue(undefined);
    component.setupComponent();
    expect(component.notification.linkType).toEqual(LinkType.PARAGRAPH);
    expect(component.notification.snippetType).toEqual('edit');
    expect(component.notification.toDelete).toEqual(false);
    expect(component['labels'].action).toBe('Save changes');
    expect(component.sendMessage).toHaveBeenCalledTimes(1);
    expect(setFromLocalStorageSpy).toHaveBeenCalledTimes(1);
  });

  it.each(['offline', 'stalled'])(
    'keeps new attachment bytes when a late renewal is %s',
    async (failure) => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      try {
        const service = TestBed.inject(AddContentService);
        const send = vi.mocked(service.changeMessage).mockResolvedValue({ markerId: 'mine' });
        const check = vi.mocked(service.canResumeEdit).mockResolvedValue(true);
        component.message = { id: 'with-file', updatedAt: 'original' };
        component.setupComponent();
        await component['heartbeat'];
        await vi.advanceTimersByTimeAsync(290_000);
        const file = new File(['data'], 'measurement.txt');
        component.editor = {
          getData: () => '<p><a href="file:attachment">measurement.txt</a></p>',
          fileAttachments: [{ fileHash: 'attachment', file }],
        };
        const pending = deferred<boolean>();
        if (failure === 'offline') send.mockResolvedValueOnce(false);
        else send.mockReturnValueOnce(pending.promise);
        component.updateTags(['beam']);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
        expect(component['status']()).toBe('idle');
        pending.resolve(true);
        await component.addContent(null);
        expect(check.mock.calls).toEqual([
          [component.message],
          [component.message, { markerId: 'mine' }],
        ]);
        expect(send.mock.lastCall[0].files[0].file).toBe(file);
        expect(send.mock.lastCall[0].tags).toEqual(['beam']);
        expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledExactlyOnceWith(true);
      } finally {
        localStorage.removeItem('with-file_tags');
        vi.useRealTimers();
      }
    },
  );

  it.each(['text', 'tags', 'upload'])(
    'does not discard an unsaved %s change at lock expiry',
    async (kind) => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      try {
        component.message = { id: 'dirty' };
        component.setupComponent();
        await component['heartbeat'];
        if (kind === 'text') component.editor = { getData: () => '<p>not yet autosaved</p>' };
        if (kind === 'tags') component.tag = ['new'];
        if (kind === 'upload') component['uploading'].set(true);
        vi.advanceTimersByTime(300_000);
        expect(TestBed.inject(MatDialogRef).close).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('expires a clean editor without a mounted row only after the last heartbeat', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const dialog = TestBed.inject(MatDialogRef);
      dialog.close = vi.fn();
      component.originId = 'editor-origin-73';
      component.message = { id: 'snippet-1' };
      component.setupComponent();
      await component['heartbeat'];
      vi.advanceTimersByTime(1000);
      component.changeChain(component.initialData);
      await component['heartbeat'];
      vi.advanceTimersByTime(299999);
      expect(dialog.close).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(dialog.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should route the initial edit lock and autosave using the originating widget ID', async () => {
    component.originId = 'editor-origin-73';
    component.message = { id: 'snippet-1' };

    const changeMessageSpy = vi.spyOn(component['dataService'], 'changeMessage');
    changeMessageSpy.mockClear();

    component.setupComponent();
    await component['heartbeat'];

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(
      component.notification,
      'editor-origin-73',
      undefined,
    );

    changeMessageSpy.mockClear();
    component.changeChain('<p>autosaved</p>');

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(
      component.notification,
      'editor-origin-73',
      undefined,
    );
  });

  it('should get data from editor before sending', async () => {
    component.message = { id: '123' };
    component.originId = 'widget';
    component.setupComponent();
    component.editor = {
      getData: vi.fn().mockName('component.editor.getData'),
    };
    const localStorageSpy = vi.spyOn(Storage.prototype, 'removeItem').mockReturnValue(undefined);
    await component.addContent('');
    expect(component.editor.getData).toHaveBeenCalled();
    expect(localStorageSpy.mock.calls).toEqual([['123_message'], ['123_tags']]);
    for (const storage of localStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
  });

  it('sends the current editor content with the original entry ID when editing', async () => {
    component.message = { id: 'entry', textcontent: '<p>original</p>' };
    component.originId = 'widget';
    component.setupComponent();
    component.editor = { getData: vi.fn().mockReturnValue('<p>edited</p>') };
    const send = vi.spyOn(component, 'sendMessage').mockResolvedValue(true);
    await component.addContent('');
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'entry', textcontent: '<p>edited</p>' }),
    );
  });

  it('should prepare quote', () => {
    let quoted_snippet = {
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'quote',
      textcontent: '<p>msg 2</p>',
      files: [],
    };
    let snippet: Paragraphs = {
      parentId: '6061d9a13587f37b851694d5',
      linkType: LinkType.QUOTE,
      subsnippets: [quoted_snippet],
    };
    component.message = snippet;
    component.setupComponent();
    expect(component.notification.linkType).toEqual(LinkType.QUOTE);
    expect(component['labels'].heading).toBe('Reply');
    expect(component.notification.subsnippets).not.toBe(snippet.subsnippets);
    expect(component.notification.subsnippets).toEqual(snippet.subsnippets);
  });

  it('names what a reply answers, with the blocks of the quoted entry kept apart', () => {
    const quoted_snippet = {
      snippetType: 'paragraph',
      linkType: 'quote',
      createdBy: 'lena.fischer@psi.ch',
      textcontent:
        '<p>Before you leave, please:</p><ul><li>bring the dosimeters back to the reception</li>' +
        '<li>empty the electrolyte waste</li></ul><p>Thanks,<br>Lena</p>',
    };
    const snippet: Paragraphs = {
      parentId: '6061d9a13587f37b851694d5',
      linkType: LinkType.QUOTE,
      subsnippets: [quoted_snippet],
    };
    component.message = snippet;
    component.setupComponent();
    expect(component.quoted).toEqual({
      author: 'lena.fischer',
      text:
        'Before you leave, please: bring the dosimeters back to the reception · ' +
        'empty the electrolyte waste · Thanks, Lena',
    });
  });

  it('should prepare comment', () => {
    let snippet: Paragraphs = {
      parentId: '6061d9a13587f37b851694d5',
      linkType: LinkType.COMMENT,
    };
    component.message = snippet;
    component.setupComponent();
    expect(component.notification.linkType).toEqual(LinkType.COMMENT);
    expect(component['labels'].heading).toBe('Add comment');
  });

  it('should update tags', () => {
    component.message = { id: '123' };
    vi.spyOn(component, 'changeChain').mockReturnValue(undefined);
    let defaultTags = ['tag1', 'tag2'];
    const setStorageSpy = vi.spyOn(Storage.prototype, 'setItem').mockReturnValue(undefined);
    component.updateTags(defaultTags);
    expect(component.tag).toEqual(defaultTags);
    expect(component.changeChain).toHaveBeenCalledTimes(1);
    expect(setStorageSpy).toHaveBeenCalledTimes(1);
    for (const storage of setStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
    expect(setStorageSpy).toHaveBeenCalledWith('123_tags', JSON.stringify(defaultTags));
  });

  it('should send message', () => {
    const changeMessageSpy = vi
      .spyOn(component['dataService'], 'changeMessage')
      .mockReturnValue(undefined);

    changeMessageSpy.mockClear();
    component.originId = 'editor-origin-42';

    component.sendMessage();

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(
      component.notification,
      'editor-origin-42',
      undefined,
    );
  });

  it('should include every attached file, not just the most recent, when preparing a message', () => {
    let linkMock =
      '<p><a class="fileLink" href="file:hashA">fileA.pdf</a> <a class="fileLink" href="file:hashB">fileB.pdf</a></p>';
    component.editor = {
      fileAttachments: [{ fileHash: 'hashA' } as any, { fileHash: 'hashB' } as any],
    };
    component.prepareMessage(linkMock);
    let fileHashes = component.notification.files.map((file) => file.fileHash);
    expect(fileHashes).toEqual(['hashA', 'hashB']);
  });

  it('should send a file attached after the last change event', () => {
    const html = '<p><a href="file:hashA">fileA.pdf</a></p>';
    const editor: any = { getData: () => html };
    component.message = { parentId: 'parent', linkType: LinkType.COMMENT };
    component.setupComponent();
    component.editor = editor;
    // The insert-file plugin inserts the link, which fires a change event,
    // and only then attaches the file.
    component.onChange({ editor, event: {} as ChangeEvent['event'] });
    editor.fileAttachments = [{ fileHash: 'hashA', file: new File([], 'fileA.pdf') }];
    const changeMessageSpy = vi
      .spyOn(TestBed.inject(AddContentService), 'changeMessage')
      .mockReturnValue(undefined);
    changeMessageSpy.mockClear();
    component.addContent('');
    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(changeMessageSpy).mock.lastCall[0];
    expect(sent.files.map((file) => file.fileHash)).toEqual(['hashA']);
  });

  it('should send files attached while editing', () => {
    component.notification = notificationMock;
    component.message = { id: '123', files: [{ fileHash: 'hashA' }] };
    component.editor = { fileAttachments: [{ fileHash: 'hashB' }] };
    component.data = '<p><a href="file:hashA">fileA.pdf</a> <a href="file:hashB">fileB.pdf</a></p>';
    const sendMessageSpy = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component['sendEditMessage']();
    const files = vi.mocked(sendMessageSpy).mock.lastCall[0].files;
    expect(files.map((file) => file.fileHash)).toEqual(['hashA', 'hashB']);
  });

  it('keeps rendered attachment references when an edited entry is saved', () => {
    component.notification = notificationMock;
    const savedFile = { fileHash: 'savedHash', fileId: 'savedId' };
    component.message = { id: '123', files: [savedFile] };
    component.editor = { fileAttachments: [{ fileHash: 'newHash' }] };
    component.data = `<p><a class="fileLink" href="${new URL('download/savedId', document.baseURI).href}">saved.txt</a> <a href="file:newHash">new.txt</a></p>`;
    const sendMessage = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);

    component['sendEditMessage']();

    const sent = vi.mocked(sendMessage).mock.lastCall[0];
    expect(sent.files.map((file) => file.fileHash)).toEqual(['savedHash', 'newHash']);
    expect(sent.textcontent).toContain('href="file:savedHash"');
    expect(sent.textcontent).toContain('href="file:newHash"');
  });

  it('should prepare subsnippets container for quotes', () => {
    component.notification = notificationMock;
    component.prepareSubsnippetsQuoteContainer();
    expect(component.notification.subsnippets[0].id).toBeFalsy();
    expect(component.notification.subsnippets[0].parentId).toBeFalsy();
    expect(component.notification.subsnippets[0].updatedAt).toBeFalsy();
    expect(component.notification.subsnippets[0].updatedBy).toBeFalsy();
    expect(component.notification.subsnippets[0].createdAt).toBeFalsy();
    expect(component.notification.subsnippets[0].createdBy).toBeFalsy();
    expect(component.notification.subsnippets[0].defaultOrder).toBeFalsy();
    expect(component.notification.subsnippets[0].subsnippets).toBeFalsy();
    expect(component.notification.subsnippets[0].linkType).toBe(LinkType.QUOTE);
  });

  it('should send a message if notification is edit', async () => {
    vi.spyOn(component, 'sendMessage').mockResolvedValue(true);
    component.message = { id: '123' };
    component.setupComponent();
    await component['heartbeat'];
    vi.mocked(component.sendMessage).mockClear();
    component.changeChain('<p>draft</p>');
    expect(component.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('should not send messages if notification is not edit', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.changeChain('<p>draft</p>');
    expect(component.sendMessage).toHaveBeenCalledTimes(0);
  });

  it('should not reload the editor when autosaving', () => {
    const editor = getEditorStub(fixture);
    const contentAtOpen = editor.data();

    component.editorConfig.autosave.save({ getData: () => '<p>edited</p>' });
    fixture.detectChanges();

    expect(component.data).toBe('<p>edited</p>');
    expect(editor.data()).toBe(contentAtOpen);
  });

  it('should mark for deletion and send message', () => {
    component.message = { id: '123' };
    component.setupComponent();
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component['releaseEditLock']();
    expect(component.sendMessage).toHaveBeenCalledTimes(1);
    expect(component.notification.toDelete).toEqual(true);
  });

  it('should publish edit cleanup only once', () => {
    component.message = { id: '123' };
    component.setupComponent();
    component.originId = 'editor-origin-91';

    const changeMessageSpy = vi.spyOn(component['dataService'], 'changeMessage');
    changeMessageSpy.mockClear();

    component.releaseEditLock();
    component.releaseEditLock();

    expect(changeMessageSpy).toHaveBeenCalledTimes(1);
    expect(changeMessageSpy).toHaveBeenCalledWith(
      component.notification,
      'editor-origin-91',
      undefined,
    );
    expect(component.notification.toDelete).toBe(true);
  });

  it('should not mark for deletion and send message', () => {
    vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);
    component.releaseEditLock();
    expect(component.sendMessage).toHaveBeenCalledTimes(0);
  });

  it('should unset the logbook on destroy', () => {
    vi.spyOn(component, 'releaseEditLock').mockReturnValue(undefined);
    component.ngOnDestroy();
    expect(component.releaseEditLock).toHaveBeenCalledTimes(1);
  });

  afterEach(() => {
    localStorage.removeItem('stored-edit_message');
    localStorage.removeItem('stored-edit_tags');
  });

  it.each([
    ['sameData', '["sameData"]', false],
    ['edit', '["sameData"]', true],
    ['sameData', '["edit"]', true],
  ] as const)('offers restore only for a different draft (%s, %s)', (message, tags, visible) => {
    component.message = { id: 'stored-edit' };
    component.data = 'sameData';
    component.tag = ['sameData'];
    localStorage.setItem('stored-edit_message', message);
    localStorage.setItem('stored-edit_tags', tags);
    component.setupComponent();
    expect(component.canRestore).toBe(visible);
  });

  it('updates the restore action when CKEditor autosaves outside Angular', async () => {
    component.message = { id: 'stored-edit' };
    component.data = 'same';
    component.tag = [];
    localStorage.setItem('stored-edit_message', 'same');
    localStorage.setItem('stored-edit_tags', '[]');
    component.setupComponent();
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).not.toContain('Restore it');
    await component.editorConfig.autosave.save({ getData: () => 'different' });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Restore it');
  });

  it('should test setFromLocalStorage', () => {
    component.message = { id: '123' };
    const localStorageSpy = vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(undefined);
    component['setFromLocalStorage']();
    expect(localStorageSpy.mock.calls).toEqual([['123_message'], ['123_tags']]);
    for (const storage of localStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
  });

  [
    { input: { message: 'edit', tags: undefined }, output: { message: 'edit', tags: [] } },
    { input: { message: undefined, tags: '["edit"]' }, output: { message: 'old', tags: ['edit'] } },
    { input: { message: 'edit', tags: '["edit"]' }, output: { message: 'edit', tags: ['edit'] } },
    { input: { message: undefined, tags: undefined }, output: { message: 'old', tags: [] } },
  ].forEach((t, i) => {
    it(`should test loadLastUnsavedEdit ${i}`, () => {
      component.lastEdit = t.input;
      component.data = 'old';
      component.editor = {
        setData: vi.fn().mockName('component.editor.setData'),
      };
      component.loadLastUnsavedEdit();
      expect(component.data).toEqual(t.output.message);
      expect(component.tag).toEqual(t.output.tags);
    });
  });

  it('should test onChange', () => {
    component.message = { id: '123' };
    const editor = { getData: () => 'edit' } as ChangeEvent['editor'];
    const event = {} as ChangeEvent['event'];
    const localStorageSpy = vi.spyOn(Storage.prototype, 'setItem').mockReturnValue(undefined);
    component.onChange({ editor, event });
    expect(localStorageSpy).toHaveBeenCalledTimes(1);
    for (const storage of localStorageSpy.mock.contexts) expect(storage).toBe(localStorage);
    expect(localStorageSpy).toHaveBeenCalledWith('123_message', 'edit');
  });

  it('should include edited tags when saving an entry', () => {
    component.notification = notificationMock;
    component.data = 'abc';
    component.tag = ['renamed-tag', 'new-tag'];

    const sendMessageSpy = vi.spyOn(component, 'sendMessage').mockReturnValue(undefined);

    component['sendEditMessage']();

    expect(sendMessageSpy).toHaveBeenCalledTimes(1);
    expect(sendMessageSpy).toHaveBeenCalledWith({
      textcontent: 'abc',
      id: '6061d9a13587f37b851694d5',
      linkType: 'paragraph',
      files: [],
      tags: ['renamed-tag', 'new-tag'],
    });
  });
});

describe('AddContentComponent opened for editing', () => {
  beforeEach(async () =>
    configureTestingModule({
      snippet: { id: '123', tags: ['beam'] },
      defaultTags: ['beam'],
      content: '<p>message</p>',
      originId: 'widget-1',
    }),
  );

  it('keeps an inline tag rename open before the chip commits on blur', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const dialog = TestBed.inject(MatDialogRef);
      dialog.close = vi.fn();
      const fixture = TestBed.createComponent(AddContentComponent);
      fixture.detectChanges();
      await fixture.componentInstance['heartbeat'];
      const chip = fixture.nativeElement.querySelector('mat-chip-row');
      chip.dispatchEvent(new Event('input', { bubbles: true }));
      vi.advanceTimersByTime(300_000);
      expect(dialog.close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands nothing back when an edit is cancelled', () => {
    const dialog = TestBed.inject(MatDialogRef);
    dialog.close = vi.fn();
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();
    fixture.componentInstance.cancel();
    expect(dialog.close).toHaveBeenCalledExactlyOnceWith();
  });

  it('should give the editor the message content', () => {
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();

    expect(getEditorStub(fixture).data()).toBe('<p>message</p>');
  });
});

describe('AddContentComponent opened with a draft from the phone composer', () => {
  const picture = { file: new File(['x'], 'a.png'), fileHash: 'hash', fileExtension: 'image/png' };
  let fixture: ComponentFixture<AddContentComponent>;
  let component: AddContentComponent;
  let html: string;
  const setSelection = vi.fn();
  const editor = () =>
    ({
      ui: {
        getEditableElement: () => ({ parentElement: { insertBefore: vi.fn() } }),
        view: { toolbar: { element: {} } },
      },
      plugins: { get: () => ({ loaders: [] }) },
      listenTo: vi.fn(),
      editing: { view: { focus: vi.fn() } },
      model: {
        change: (write: (w: unknown) => void) => write({ setSelection }),
        document: { getRoot: () => 'root' },
      },
      getData: () => html,
    }) as any;

  beforeEach(async () =>
    configureTestingModule({
      content: '<p>Beam is back</p>',
      files: [picture],
      defaultTags: ['shift'],
      originId: 'widget-1',
    }),
  );
  beforeEach(() => {
    html = '<p>Beam is back</p>';
    setSelection.mockClear();
    TestBed.inject(MatDialogRef).close = vi.fn();
    fixture = TestBed.createComponent(AddContentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('starts a new entry from the draft, with the cursor at its end', () => {
    expect(fixture.nativeElement.querySelector('h2').textContent).toContain('New entry');
    expect(getEditorStub(fixture).data()).toBe('<p>Beam is back</p>');
    const ready = editor();
    component.onEditorReady(ready);
    expect(ready.fileAttachments).toEqual([picture]);
    expect(setSelection).toHaveBeenCalledExactlyOnceWith('root', 'end');
    expect(component.tag).toEqual(['shift']);
  });

  it.each([true, false])('sends the files of the draft (editor ready: %s)', async (ready) => {
    const send = vi.spyOn(component['dataService'], 'changeMessage').mockResolvedValue(true);
    component.data = html = '<p>Beam is back <a href="file:hash">a.png</a></p>';
    if (ready) component.onEditorReady(editor());
    await component.addContent(undefined);
    expect(send.mock.lastCall[0].files).toEqual([picture]);
  });

  it('hands the draft back whole on Cancel before the editor is ready', () => {
    component.cancel();
    expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledExactlyOnceWith({
      content: '<p>Beam is back</p>',
      files: [picture],
      tags: ['shift'],
    });
  });

  it('cannot be cancelled while an image is still being read', () => {
    const cancel = [...fixture.nativeElement.querySelectorAll('button')].find(
      (button: HTMLButtonElement) => button.textContent.trim() === 'Cancel',
    );
    expect(cancel.disabled).toBe(false);
    component['uploading'].set(true);
    fixture.detectChanges();
    expect(cancel.disabled).toBe(true);
    component['uploading'].set(false);
    fixture.detectChanges();
    expect(cancel.disabled).toBe(false);
  });

  it('hands what it holds back on Cancel, a tag still being typed included', () => {
    component.onEditorReady(editor());
    html = '<p>Beam is back, 400 mA</p>';
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.tags__input');
    input.value = 'beam';
    const cancel = [...fixture.nativeElement.querySelectorAll('button')].find(
      (button: HTMLButtonElement) => button.textContent.trim() === 'Cancel',
    );
    cancel.click();
    expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledExactlyOnceWith({
      content: '<p>Beam is back, 400 mA</p>',
      files: [picture],
      tags: ['shift', 'beam'],
    });
  });
});

describe('AddContentComponent window lifecycle events', () => {
  beforeEach(async () => configureTestingModule({ snippet: { id: '123' }, originId: 'widget' }));

  it('keeps renewing after cancelled navigation and releases once on pagehide', async () => {
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const send = vi.mocked(TestBed.inject(AddContentService).changeMessage);
    send.mockClear();

    await component['heartbeat'];
    const navigation = new Event('beforeunload', { cancelable: true });
    navigation.preventDefault();
    window.dispatchEvent(navigation);
    expect(send).not.toHaveBeenCalled();
    component.changeChain('<p>Still editing</p>');
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: '123', snippetType: 'edit', toDelete: false }),
      'widget',
      undefined,
    );

    const detach = vi.mocked(TestBed.inject(AddContentService).detachPendingHeartbeat);
    expect(detach).not.toHaveBeenCalled();
    send.mockClear();
    window.dispatchEvent(new Event('pagehide'));
    expect(detach).toHaveBeenCalledExactlyOnceWith('123');
    expect(send).toHaveBeenCalledTimes(1);
    expect(detach).toHaveBeenCalledBefore(send);
    expect(send.mock.lastCall[0]).toMatchObject({ id: '123', snippetType: 'edit', toDelete: true });
    fixture.destroy();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('closes an editor before the browser caches a page with a released lock', () => {
    TestBed.inject(MatDialogRef).close = vi.fn();
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();
    const send = vi.mocked(TestBed.inject(AddContentService).changeMessage);
    send.mockClear();
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: '123', snippetType: 'edit', toDelete: true }),
      'widget',
      undefined,
    );
    expect(TestBed.inject(MatDialogRef).close).toHaveBeenCalledTimes(1);
  });
});

describe('AddContentComponent without a widget origin', () => {
  const referenceEntry = {
    ownerGroup: 'source-group',
    accessGroups: ['source-access'],
    isPrivate: false,
  };

  beforeEach(async () =>
    configureTestingModule({
      snippet: { id: 'standalone-entry' },
      content: '<p>Original content</p>',
      defaultTags: [],
      config: {},
      referenceEntry,
    }),
  );

  it('should save directly without broadcasting to widgets', () => {
    const fixture = TestBed.createComponent(AddContentComponent);
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const service = TestBed.inject(AddContentService);
    const submitSpy = vi.mocked(service.submitContent);
    const changeMessageSpy = vi.mocked(service.changeMessage);
    submitSpy.mockClear();
    changeMessageSpy.mockClear();

    const message = {
      id: 'standalone-entry',
      textcontent: 'Updated content',
      linkType: LinkType.PARAGRAPH,
    };

    component.sendMessage(message);

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy).toHaveBeenCalledWith(message, {
      ...referenceEntry,
      canPatch: expect.any(Function),
    });
    expect(changeMessageSpy).not.toHaveBeenCalled();
  });

  it('bounds an in-flight renewal by the acknowledged lease', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const fixture = TestBed.createComponent(AddContentComponent);
      const expiresAt = Date.now() + 300_000;
      fixture.detectChanges();
      const component = fixture.componentInstance;
      await component['heartbeat'];
      vi.advanceTimersByTime(240_000);
      component.changeChain('<p>still editing</p>');
      const submit = vi.mocked(TestBed.inject(AddContentService).submitContent);
      expect(submit).toHaveBeenLastCalledWith(
        expect.objectContaining({ snippetType: 'edit', toDelete: false }),
        { ...referenceEntry, lockExpiresAt: expiresAt },
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not detach or release a replacement lock after the old request expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const fixture = TestBed.createComponent(AddContentComponent);
      const service = TestBed.inject(AddContentService);
      const first = deferred<void>();
      vi.mocked(service.submitContent).mockReturnValueOnce(first.promise);
      fixture.detectChanges();
      vi.advanceTimersByTime(300_000);
      fixture.componentInstance.onPageHide(new PageTransitionEvent('pagehide'));
      first.resolve();
      await fixture.componentInstance['heartbeat'];
      expect(service.detachPendingHeartbeat).not.toHaveBeenCalled();
      expect(service.submitContent).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([true, false])(
    'releases only once despite queued autosave (heartbeat settled: %s)',
    async (settled) => {
      const fixture = TestBed.createComponent(AddContentComponent);
      fixture.detectChanges();

      const component = fixture.componentInstance;
      const service = TestBed.inject(AddContentService);
      const submitSpy = vi.mocked(service.submitContent);

      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'standalone-entry',
          snippetType: 'edit',
          toDelete: false,
        }),
        { ...referenceEntry, lockExpiresAt: expect.any(Number) },
      );

      if (settled) await component['heartbeat'];
      submitSpy.mockClear();

      component.releaseEditLock();
      component.releaseEditLock();
      component.changeChain('queued autosave');

      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'standalone-entry',
          snippetType: 'edit',
          toDelete: true,
        }),
        referenceEntry,
      );
      expect(service.changeMessage).not.toHaveBeenCalled();
    },
  );
});
