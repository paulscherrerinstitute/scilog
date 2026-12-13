import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { thumbnail } from './thumbnail';

it('skips empty thumbnail keys', () => {
  const load = vi.fn();
  const preview = TestBed.runInInjectionContext(() => thumbnail(load));
  preview.key.set('');
  TestBed.tick();
  expect(load).not.toHaveBeenCalled();
  expect(preview.loading()).toBe(false);
  expect(preview.url()).toBeUndefined();
});

it('cancels obsolete images and releases the current URL on destruction', async () => {
  const a = new Subject<Blob>(),
    b = new Subject<Blob>();
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:current');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  try {
    const preview = TestBed.runInInjectionContext(() => thumbnail((key) => (key === 'a' ? a : b)));
    preview.key.set('a');
    TestBed.tick();
    expect(a.observed).toBe(true);
    preview.key.set('b');
    TestBed.tick();
    expect(a.observed).toBe(false);
    const blob = new Blob(['new']);
    b.next(blob);
    await TestBed.inject(ApplicationRef).whenStable();
    TestBed.tick();
    expect(create).toHaveBeenCalledWith(blob);
    expect(preview.url()).toBe('blob:current');
    expect(revoke).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:current');
  } finally {
    create.mockRestore();
    revoke.mockRestore();
  }
});
