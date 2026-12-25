import { createContext, untrack } from 'svelte';

/**
 * The ids of a `Field`'s description and error, which its control reads as
 * `aria-describedby`, so a hint or an error is announced with the field without
 * every caller wiring it.
 */
class FieldState {
  #ids = $state<string[]>([]);

  /** Registers an id and returns its removal. Called from an effect, so the list is read untracked. */
  describe(id: string): () => void {
    this.#ids = [...untrack(() => this.#ids), id];
    return () => {
      this.#ids = untrack(() => this.#ids).filter((other) => other !== id);
    };
  }

  get describedBy(): string | undefined {
    return this.#ids.length ? this.#ids.join(' ') : undefined;
  }
}

const [getContext, setContext, hasContext] = createContext<FieldState>();

export function setFieldContext(): FieldState {
  return setContext(new FieldState());
}

/** The enclosing field, or undefined for a control used on its own. */
export function getFieldContext(): FieldState | undefined {
  return hasContext() ? getContext() : undefined;
}

/**
 * A control's `aria-describedby`: its own value followed by what its field
 * registered. `false` from a `cond && id` expression counts as none.
 */
export function describedBy(own: unknown, field: FieldState | undefined): string | undefined {
  const ids = new Set(
    [typeof own === 'string' ? own : '', field?.describedBy ?? '']
      .join(' ')
      .split(' ')
      .filter(Boolean),
  );
  return ids.size ? [...ids].join(' ') : undefined;
}
