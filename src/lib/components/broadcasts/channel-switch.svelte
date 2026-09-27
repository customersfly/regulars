<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Switch } from '$lib/components/ui/switch';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import type { SubmitFunction } from '@sveltejs/kit';

  // One "also by text" switch, confirmed only when turning on (texts cost money).
  // It submits no value: the server flips the stored column. In charcoal, since
  // a page can hold three of these and none of them is its one lamp.
  let {
    action,
    on,
    label,
    hint,
    /** Who this switch would actually text, as a sentence from the server. */
    audience
  }: {
    action: string;
    on: boolean;
    label: string;
    hint: string;
    audience: string;
  } = $props();

  let open = $state(false);
  let offForm = $state<HTMLFormElement | null>(null);
  // A second tap before the row comes back would post the opposite action.
  let busy = $state(false);

  // `closes` dismisses the dialog itself: an `AlertDialog.Action` given
  // `type="submit"` no longer closes on click.
  function announce(message: string, closes = false): SubmitFunction {
    return () => {
      if (closes) open = false;
      busy = true;
      return async ({ result, update }) => {
        await update({ reset: false });
        busy = false;
        if (result.type === 'success') toast.success(message);
      };
    };
  }
</script>

<div class="flex items-center gap-4 py-3.5">
  <div class="min-w-0 flex-1">
    <p class="text-[15px] font-bold">{label}</p>
    <p class="mt-0.5 text-[13px] leading-snug text-muted-foreground" aria-live="polite">
      {busy ? 'Saving…' : hint}
    </p>
  </div>

  <form bind:this={offForm} method="post" {action} use:enhance={announce(`${label} switched off.`)}>
    <!-- Controlled with a function binding whose setter drops the write, so the
         thumb stays where the server put it until the row comes back. -->
    <Switch
      bind:checked={() => on, () => {}}
      aria-label={label}
      disabled={busy}
      size="lg"
      variant="ink"
      onCheckedChange={() => {
        // Read from `on`, not the callback's argument: the binding refuses writes.
        if (on) offForm?.requestSubmit();
        else open = true;
      }}
    />
  </form>
</div>

<AlertDialog.Root bind:open>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Turn on {label.toLowerCase()}?</AlertDialog.Title>
      <!-- One description: the dialog points aria-describedby at a single element. -->
      <AlertDialog.Description class="flex flex-col gap-2">
        <span>{audience}</span>
        <span>
          Texts cost money to send, one message at a time, and reach only the guests who ticked the
          box for them. A guest who replies STOP stops hearing from every restaurant on our number,
          so this is not a switch to flip and forget.
        </span>
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Cancel</AlertDialog.Cancel>
      <!-- Its own form: `AlertDialog.Content` is portalled, so a button in here is in no wrapping form. -->
      <form method="post" {action} use:enhance={announce(`${label} switched on.`, true)}>
        <AlertDialog.Action type="submit" variant="cta" size="cta-sm">
          Turn texts on
        </AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
