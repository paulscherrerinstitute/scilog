import {BindingScope, injectable} from '@loopback/core';
import {createHash} from 'node:crypto';

const HOUR = 60 * 60 * 1000;
const RETRY_DELAY = 60 * 1000;
const MAX_IMAGE_BYTES = 128 * 1024;
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

export type AvatarImage = {bytes: Buffer; contentType: string; etag: string};

type CachedAvatar = {
  image: AvatarImage | null;
  expiresAt: number;
  unavailable?: boolean;
};

/** A temporary failure; callers must not cache it as a missing image. */
export class AvatarUnavailableError extends Error {
  constructor() {
    super('Avatar lookup is temporarily unavailable');
  }
}

/** Process-local, bounded image cache shared by all requests and viewers. */
@injectable({scope: BindingScope.SINGLETON})
export class AvatarService {
  private readonly images = new Map<string, CachedAvatar>();
  private readonly pending = new Map<string, Promise<AvatarImage | null>>();
  private readonly maxEntries = 512;
  private readonly maxDownloads = 32;
  private readonly maxQueued = 128;
  private activeDownloads = 0;
  private readonly queue: Array<() => void> = [];

  lookup(author: string): Promise<AvatarImage | null> {
    const email = author.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
      return Promise.resolve(null);
    }
    const hash = createHash('sha256').update(email).digest('hex');
    const cached = this.images.get(hash);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.unavailable
        ? Promise.reject(new AvatarUnavailableError())
        : Promise.resolve(cached.image);
    }
    this.images.delete(hash);
    const pending = this.pending.get(hash);
    if (pending) return pending;
    if (
      this.activeDownloads >= this.maxDownloads &&
      this.queue.length >= this.maxQueued
    ) {
      return Promise.reject(new AvatarUnavailableError());
    }

    const request = this.reserveDownload()
      .then(() => this.fetchImage(hash))
      .then(result => {
        if (this.images.size >= this.maxEntries) {
          this.images.delete(this.images.keys().next().value!);
        }
        this.images.set(hash, result);
        if (result.unavailable) throw new AvatarUnavailableError();
        return result.image;
      })
      .finally(() => {
        this.pending.delete(hash);
        this.activeDownloads--;
        this.queue.shift()?.();
      });
    this.pending.set(hash, request);
    return request;
  }

  private reserveDownload(): Promise<void> {
    if (this.activeDownloads < this.maxDownloads) {
      this.activeDownloads++;
      return Promise.resolve();
    }
    return new Promise(resolve => {
      this.queue.push(() => {
        this.activeDownloads++;
        resolve();
      });
    });
  }

  private async fetchImage(hash: string): Promise<CachedAvatar> {
    let response: globalThis.Response | undefined;
    const unavailable = (): CachedAvatar => ({
      image: null,
      unavailable: true,
      expiresAt: Date.now() + RETRY_DELAY,
    });
    try {
      // A fixed host, size and fallback prevent this from becoming an arbitrary URL proxy.
      // No browser headers, credentials or referrers are forwarded.
      response = await fetch(
        `https://www.gravatar.com/avatar/${hash}?s=96&d=404&r=g`,
        {signal: AbortSignal.timeout(5000), redirect: 'error'},
      );
      if (response.status === 404)
        return {image: null, expiresAt: Date.now() + HOUR};
      if (!response.ok) return unavailable();
      const type = response.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase();
      if (!type || !IMAGE_TYPES.has(type) || !response.body)
        return unavailable();
      if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES)
        return unavailable();

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const {done, value} = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_IMAGE_BYTES) {
            await reader.cancel();
            return unavailable();
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      if (!size) return unavailable();
      const bytes = Buffer.concat(chunks);
      const etag = createHash('sha256')
        .update(type)
        .update('\0')
        .update(bytes)
        .digest('hex');
      return {
        image: {bytes, contentType: type, etag: `"${etag}"`},
        expiresAt: Date.now() + 24 * HOUR,
      };
    } catch {
      // Avatar failures must not prevent a logbook from being read.
      return unavailable();
    } finally {
      // Close unread error/unsupported/oversized responses instead of leaking connections.
      if (response?.body && !response.bodyUsed) {
        await response.body.cancel().catch(() => {});
      }
    }
  }
}
