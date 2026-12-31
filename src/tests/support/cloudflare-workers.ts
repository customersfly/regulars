import type { SendBatchMessage, SendsQueue } from '#lib/server/queue.js';
import type { StoredUpload, UploadBucket } from '#lib/server/uploads.js';

/**
 * The suite's `cloudflare:workers` (aliased in vite.config.ts): an in-memory R2 bucket, an
 * optional queue and a `waitUntil` that keeps what it is given. All start empty before every
 * test (setup.ts); a spec binds the queue with `env.SENDS = new MemoryQueue()`.
 */

interface Stored {
  bytes: ArrayBuffer;
  contentType?: string;
}

export class MemoryBucket implements UploadBucket {
  readonly objects = new Map<string, Stored>();

  async get(key: string): Promise<StoredUpload | null> {
    const stored = this.objects.get(key);
    if (!stored) return null;
    return {
      httpEtag: '"1"',
      httpMetadata: { contentType: stored.contentType },
      body: new Response(stored.bytes).body!,
    };
  }

  async put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<void> {
    this.objects.set(key, { bytes: value, contentType: options?.httpMetadata?.contentType });
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

/** A `SENDS` queue that keeps what it is sent; nothing consumes it. */
export class MemoryQueue implements SendsQueue {
  readonly sent: { body: SendBatchMessage; delaySeconds?: number }[] = [];

  async send(body: SendBatchMessage, options?: { delaySeconds?: number }): Promise<void> {
    this.sent.push({ body, delaySeconds: options?.delaySeconds });
  }
}

export const env: {
  UPLOADS: MemoryBucket;
  SENDS?: MemoryQueue;
} = {
  UPLOADS: new MemoryBucket(),
};

/** What the code under test handed to `waitUntil`, in order. */
export const waited: Promise<unknown>[] = [];

export function waitUntil(promise: Promise<unknown>): void {
  waited.push(promise);
}

export function resetBindings(): void {
  env.UPLOADS = new MemoryBucket();
  delete env.SENDS;
  waited.length = 0;
}
