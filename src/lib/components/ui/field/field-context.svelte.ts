import { getContext, setContext } from 'svelte';

/**
 * What a `Field` knows about the text around its control: the ids of its
 * description and error, which the control reads as `aria-describedby`, so a
 * hint or an error is announced with the field without every caller wiring it.
 */
class FieldState {
  #ids = $state<string[]>([]);

  /** Registers one element's id; the returned function removes it again. */
  describe(id: string): () => void {
    this.#ids = [...this.#ids, id];
    return () => {
      this.#ids = this.#ids.filter((other) => other !== id);
    };
  }

  get describedBy(): string | undefined {
    return this.#ids.length ? this.#ids.join(' ') : undefined;
  }
}

const KEY = Symbol('field');

export function setFieldContext(): FieldState {
  return setContext(KEY, new FieldState());
}

export function getFieldContext(): FieldState | undefined {
  return getContext<FieldState | undefined>(KEY);
}

/**
 * A control's `aria-describedby`: its own value (an explicit error id, say)
 * followed by whatever its field registered. `false` from a `cond && id`
 * expression counts as none.
 */
export function describedBy(own: unknown, field: FieldState | undefined): string | undefined {
  const parts = [typeof own === 'string' && own ? own : null, field?.describedBy ?? null];
  const joined = [...new Set(parts.filter(Boolean).join(' ').split(' '))].filter(Boolean);
  return joined.length ? joined.join(' ') : undefined;
}
