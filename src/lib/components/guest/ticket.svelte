<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  // The printed gift ticket every guest screen shares: the signup list, the
  // success stub, the offer page and the redeem sheet draw the same object, as
  // the email's ticket does. A body, then a dashed tear line with a notch
  // punched in each edge, then the stub. `stock` is white card in the
  // restaurant's ink; `filled` is the ticket in hand, printed in the ink with
  // cream type, and is the screen's lamp. Two parts, each masked at its own
  // corners, so the notches sit on the tear line at any height.
  let {
    tone = 'stock',
    size = 'md',
    stub,
    overlay,
    children,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLDivElement> & {
    tone?: 'stock' | 'filled';
    /** `sm` for a ticket printed inside another surface (the redeem sheet). */
    size?: 'md' | 'sm';
    stub?: Snippet;
    /** Laid over the whole ticket, outside the masked parts: a ticket that is itself a button. */
    overlay?: Snippet;
    children: Snippet;
  } = $props();

  let fill = $derived(tone === 'filled' ? 'bg-primary text-primary-foreground' : 'bg-card');
  let pad = $derived(size === 'sm' ? 'px-4' : 'px-5');
</script>

<div class={['ticket', className]} data-tone={tone} data-size={size} {...rest}>
  <div
    class={['part body', fill, pad, size === 'sm' ? 'py-3.5' : 'pt-5 pb-5']}
    data-torn={stub ? '' : undefined}
  >
    {@render children()}
  </div>
  {#if stub}
    <div class={['part stub', fill, pad, size === 'sm' ? 'pt-3 pb-3.5' : 'pt-4 pb-5']}>
      {@render stub()}
    </div>
  {/if}
  {@render overlay?.()}
</div>

<style>
  .ticket {
    --notch: 11px;
    --tear: color-mix(in oklab, var(--foreground) 30%, transparent);
    position: relative;
    display: flex;
    flex-direction: column;
  }
  .ticket[data-size='sm'] {
    --notch: 8px;
  }
  .ticket[data-tone='filled'] {
    --tear: color-mix(in oklab, var(--primary-foreground) 50%, transparent);
  }

  /* Card stock casts what the paper card casts: a hairline edge that follows
     the notches, and the one hard 2px drop in the line colour. */
  .ticket[data-tone='stock'] {
    filter: drop-shadow(0 0 0.6px color-mix(in oklab, var(--foreground) 40%, transparent))
      drop-shadow(0 2px 0 var(--border));
  }

  .part {
    position: relative;
  }
  .body {
    border-radius: var(--radius-3xl);
  }
  .ticket[data-size='sm'] .body {
    border-radius: var(--radius-2xl);
  }
  .body[data-torn] {
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    mask-image:
      radial-gradient(circle at 0 100%, #0000 var(--notch), #000 calc(var(--notch) + 0.5px)),
      radial-gradient(circle at 100% 100%, #0000 var(--notch), #000 calc(var(--notch) + 0.5px));
    mask-composite: intersect;
  }
  .stub {
    /* Overlapping by a pixel, so no seam shows between the parts. */
    margin-top: -1px;
    border-bottom-left-radius: var(--radius-3xl);
    border-bottom-right-radius: var(--radius-3xl);
    mask-image:
      radial-gradient(circle at 0 0, #0000 var(--notch), #000 calc(var(--notch) + 0.5px)),
      radial-gradient(circle at 100% 0, #0000 var(--notch), #000 calc(var(--notch) + 0.5px));
    mask-composite: intersect;
  }
  .ticket[data-size='sm'] .stub {
    border-bottom-left-radius: var(--radius-2xl);
    border-bottom-right-radius: var(--radius-2xl);
  }
  /* The perforation, running notch to notch. */
  .stub::before {
    content: '';
    position: absolute;
    top: 0;
    left: calc(var(--notch) + 5px);
    right: calc(var(--notch) + 5px);
    border-top: 2px dashed var(--tear);
    pointer-events: none;
  }
</style>
