import type { ReadOptions, StoredUpload, UploadBucket } from '#lib/server/uploads.js';

/**
 * The suite's `cloudflare:workers` (aliased in vite.config.ts): an in-memory R2 bucket and a
 * `waitUntil` that keeps what it is given. Both start empty before every test (setup.ts).
 */

interface Stored {
	bytes: ArrayBuffer;
	contentType?: string;
	etag: string;
}

export class MemoryBucket implements UploadBucket {
	readonly objects = new Map<string, Stored>();
	#version = 0;

	async get(key: string, options?: ReadOptions): Promise<StoredUpload | null> {
		const stored = this.objects.get(key);
		if (!stored) return null;
		const upload = { httpEtag: stored.etag, httpMetadata: { contentType: stored.contentType } };
		if (options?.onlyIf?.etagDoesNotMatch === stored.etag) return upload;
		return { ...upload, body: new Response(stored.bytes).body! };
	}

	async put(
		key: string,
		value: ArrayBuffer,
		options?: { httpMetadata?: { contentType?: string } }
	): Promise<void> {
		this.#version += 1;
		const contentType = options?.httpMetadata?.contentType;
		this.objects.set(key, { bytes: value, contentType, etag: `"${this.#version}"` });
	}

	async delete(key: string): Promise<void> {
		this.objects.delete(key);
	}
}

export const env: { UPLOADS: MemoryBucket; HYPERDRIVE?: { connectionString: string } } = {
	UPLOADS: new MemoryBucket()
};

/** What the code under test handed to `waitUntil`, in order. */
export const waited: Promise<unknown>[] = [];

export function waitUntil(promise: Promise<unknown>): void {
	waited.push(promise);
}

export function resetBindings(): void {
	env.UPLOADS = new MemoryBucket();
	delete env.HYPERDRIVE;
	waited.length = 0;
}
