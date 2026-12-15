import { effect, signal, Signal, WritableSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, of } from 'rxjs';

/** Cancel obsolete thumbnail reads and release the object URL on replacement or teardown. */
export function thumbnail(load: (key: string) => Observable<Blob>): {
  key: WritableSignal<string | Blob | undefined>;
  url: Signal<string | undefined>;
  loading: Signal<boolean>;
} {
  const key = signal<string | Blob | undefined>(undefined);
  const image = rxResource({
    params: () => key() || undefined,
    stream: ({ params }) => (typeof params === 'string' ? load(params) : of(params)),
  });
  const url = signal<string | undefined>(undefined);
  effect((onCleanup) => {
    const src = image.hasValue() && image.value() ? URL.createObjectURL(image.value()) : undefined;
    url.set(src);
    if (src) onCleanup(() => URL.revokeObjectURL(src));
  });
  return { key, url: url.asReadonly(), loading: image.isLoading };
}
