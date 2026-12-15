import { deferred } from 'src/testing/deferred';
import { LatestState } from './latest-state';

describe('LatestState', () => {
  it('writes the first and latest snapshots in order, including nested mutable inputs', async () => {
    const first = deferred();
    const last = deferred();
    const persist = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise);
    const state = new LatestState<{ items: number[] }>(persist);
    const value = { items: [1] };
    state.save(value);
    for (let i = 2; i <= 5; i++) {
      value.items[0] = i;
      state.save(value);
    }
    value.items[0] = 6;
    state.retry();
    expect(persist.mock.calls).toEqual([[{ items: [1] }]]);
    expect(state.dirty()).toBe(true);
    expect(state.saving()).toBe(true);
    first.resolve();
    await first.promise;
    expect(persist.mock.calls).toEqual([[{ items: [1] }], [{ items: [5] }]]);
    expect(state.saving()).toBe(true);
    last.resolve();
    await state.whenIdle();
    expect(state.saving()).toBe(false);
    expect(state.dirty()).toBe(false);
  });

  it('continues past a superseded failure and retains a failed latest value for retry', async () => {
    const error = new Error('offline');
    const persist = vi.fn().mockRejectedValueOnce(new Error()).mockRejectedValueOnce(error);
    const state = new LatestState<number>(persist);
    state.save(1);
    state.save(0);
    await state.whenIdle();
    expect(state.error()).toBe(error);
    expect(state.saving()).toBe(false);
    expect(state.dirty()).toBe(true);
    state.retry();
    await state.whenIdle();
    state.retry();
    expect(persist.mock.calls).toEqual([[1], [0], [0]]);
    expect(state.error()).toBeNull();
    expect(state.dirty()).toBe(false);
  });

  it('replaces a failed snapshot on the next save even after a synchronous exception', async () => {
    const persist = vi.fn().mockImplementationOnce(() => {
      throw new Error('offline');
    });
    const state = new LatestState<string | null>(persist);
    state.save('old');
    await state.whenIdle();
    state.save(null);
    await state.whenIdle();
    expect(persist.mock.calls).toEqual([['old'], [null]]);
    expect(state.dirty()).toBe(false);
  });

  it('restores only failed writes and isolates the retry payload from display mutations', async () => {
    const error = new Error('offline');
    const initial = new LatestState<number[]>(async () => {
      throw error;
    });
    initial.save([3]);
    await initial.whenIdle();
    initial.snapshot()[0] = 8;
    const persist = vi.fn().mockResolvedValue(undefined);
    const restored = new LatestState(persist, initial);
    expect(restored.error()).toBe(error);
    expect(restored.snapshot()).toEqual([3]);
    expect(persist).not.toHaveBeenCalled();
    restored.retry();
    await restored.whenIdle();
    expect(persist).toHaveBeenCalledExactlyOnceWith([3]);
    expect(restored.snapshot()).toEqual([3]);
    const fresh = new LatestState(persist, restored);
    expect(fresh.snapshot()).toBeUndefined();
    expect(fresh.dirty()).toBe(false);
  });
});
