<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Switch } from '$lib/components/ui/switch';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import {
    DIALOG,
    DIALOG_FOOT,
    DIALOG_HEAD,
    DIALOG_TEXT,
    DIALOG_TITLE,
    HINT,
    OUTLINE_BTN,
    ROW,
    SWITCH
  } from './lamp';

  // One "also by text" switch, confirmed only when turning on (texts cost money).
  // The switch never changes identity: rendering a plain switch when on and a
  // dialog trigger when off means the click that switched it off lands on the
  // freshly-mounted trigger. The switch submits no value; the server derives
  // the next state from the stored row.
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

  // `Switch` is uncontrolled (bits-ui moves the thumb on click), so a binding
  // whose setter drops the write keeps it where the server put it; cancelling
  // the dialog would otherwise leave it reading "on".
  const held = {
    get current() {
      return on;
    },
    set current(_next: boolean) {
      /* the server decides */
    }
  };

  // `closes` dismisses the dialog itself: an `AlertDialog.Action` given
  // `type="submit"` no longer closes on click.
  function announce(message: string, closes = false) {
    return () => {
      if (closes) open = false;
      busy = true;
      return async ({
        result,
        update
      }: {
        result: { type: string };
        update: (opts?: { reset?: boolean }) => Promise<void>;
      }) => {
        await update({ reset: false });
        busy = false;
        if (result.type === 'success') toast.success(message);
      };
    };
  }
</script>

<div class="flex items-center gap-4 {ROW}">
  <div class="min-w-0 flex-1">
    <p class="text-[15px] font-bold">{label}</p>
    <p class="mt-0.5 {HINT}" aria-live="polite">
      {busy ? 'Saving…' : hint}
    </p>
  </div>

  <form bind:this={offForm} method="post" {action} use:enhance={announce(`${label} switched off.`)}>
    <Switch
      bind:checked={() => held.current, (v) => (held.current = v)}
      aria-label={label}
      disabled={busy}
      class={SWITCH}
      onCheckedChange={() => {
        // Read from `on`, not the callback's argument: the binding refuses writes.
        if (on) offForm?.requestSubmit();
        else open = true;
      }}
    />
  </form>
</div>

<AlertDialog.Root bind:open>
  <AlertDialog.Content class={DIALOG}>
    <AlertDialog.Header class={DIALOG_HEAD}>
      <AlertDialog.Title class={DIALOG_TITLE}>Turn on {label.toLowerCase()}?</AlertDialog.Title>
      <AlertDialog.Description class={DIALOG_TEXT}>
        {audience}
      </AlertDialog.Description>
      <AlertDialog.Description class={DIALOG_TEXT}>
        Texts cost money to send, one message at a time, and reach only the guests who ticked the
        box for them. A guest who replies STOP stops hearing from every restaurant on our number, so
        this is not a switch to flip and forget.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer class={DIALOG_FOOT}>
      <AlertDialog.Cancel size="cta-sm" class={OUTLINE_BTN}>Cancel</AlertDialog.Cancel>
      <!-- Its own form: `AlertDialog.Content` is portalled, so a button in here is in no wrapping form. -->
      <form method="post" {action} use:enhance={announce(`${label} switched on.`, true)}>
        <!-- The lamp: turning texts on is the one lit action in this dialog. -->
        <AlertDialog.Action type="submit" variant="cta" size="cta-sm">
          Turn texts on
        </AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
