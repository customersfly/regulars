<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Switch } from '$lib/components/ui/switch';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';

  /**
   * One "…also by text" switch, and the confirmation in front of turning it on.
   *
   * ## Only the on direction is confirmed
   *
   * Turning texts on starts spending money, one message at a time, on a channel
   * where a guest who replies STOP stops hearing from every restaurant sharing
   * our number. Turning them off stops the spending and undoes nothing that
   * cannot be redone, so a dialog there would be a click for nothing.
   *
   * ## One switch, always, and a dialog with no trigger
   *
   * The obvious shape — render a plain switch when it is on and a dialog
   * trigger when it is off — is wrong, and wrong in a way that only shows up
   * once the round trip lands. Switching off submits, the page comes back with
   * `on` false, the markup swaps to the trigger branch, and the very click that
   * turned it off lands on the newly-mounted trigger: the owner switches texts
   * off and is immediately asked whether they want to text 256 guests.
   *
   * So the switch never changes identity. `AlertDialog.Root` takes `open`
   * directly — a trigger is optional — and the switch decides which of the two
   * things to do based on where it is now.
   *
   * ## Why the switch is not a form control
   *
   * It posts an action and submits no value. The server derives the next state
   * from the stored row rather than from the body — the same shape as
   * `togglePause` — so a stale page cannot flip it the wrong way, and there is
   * nothing for a `name`/`value` pair to carry. That does mean these controls
   * need JavaScript, as the send and stop dialogs in the broadcast composer
   * already do.
   */
  let {
    action,
    on,
    label,
    hint,
    /**
     * Who this switch would actually text, as a sentence from the server.
     *
     * A sentence rather than a count, because the honest answer is not a single
     * number and the single number was wrong: the welcome text reaches nobody
     * already on the list, only guests who join after it is switched on. See
     * `smsAudience`.
     */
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
  // Between the tap and the row coming back the switch is held where it was
  // and cannot be tapped again: a second tap in that gap posted the opposite
  // action against a row that had already moved.
  let busy = $state(false);

  /**
   * Holds the switch where the server put it.
   *
   * `Switch` is uncontrolled — `checked` is `$bindable`, so bits-ui moves the
   * thumb on click and the page then disagrees with the database until it
   * reloads. Cancelling the confirmation left it reading "on" over an
   * automation that was still off, which is the one thing a confirmation
   * dialog exists to prevent.
   *
   * A binding whose setter drops the write makes it a *display* of `on` rather
   * than a control with its own opinion: the only thing that moves it is a
   * reload carrying the new row.
   */
  const held = {
    get current() {
      return on;
    },
    set current(_next: boolean) {
      /* the server decides */
    }
  };

  /**
   * Posts, then says what happened.
   *
   * `closes` dismisses the dialog as the request goes out rather than when it
   * comes back. `AlertDialog.Action` closes on click by itself, but only while
   * it *is* the button — given `type="submit"` inside a form it becomes the
   * form's submitter and that behaviour goes with it, leaving the dialog
   * sitting open over the answer.
   */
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

<div class="flex items-center justify-between gap-4 rounded-xl border px-3.5 py-3">
  <!-- The medallion matches the email row beside it, so the two channels read
       as two rows of one list rather than as a statement and a control. -->
  <div class="flex min-w-0 items-start gap-3">
    <span
      class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
      aria-hidden="true"
    >
      <MessageSquareIcon class="size-4" />
    </span>
    <div class="min-w-0">
      <p class="text-sm font-medium">{label}</p>
      <p class="text-xs leading-relaxed text-muted-foreground" aria-live="polite">
        {busy ? 'Saving…' : hint}
      </p>
    </div>
  </div>

  <form bind:this={offForm} method="post" {action} use:enhance={announce(`${label} switched off.`)}>
    <Switch
      bind:checked={() => held.current, (v) => (held.current = v)}
      aria-label={label}
      disabled={busy}
      onCheckedChange={() => {
        // Read from `on`, not from the callback's argument: the binding above
        // refuses writes, so the only trustworthy answer to "which way is this
        // going?" is where the switch currently is.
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
      <AlertDialog.Description>
        {audience}
      </AlertDialog.Description>
      <AlertDialog.Description>
        Texts cost money to send, one message at a time, and reach only the guests who ticked the
        box for them. A guest who replies STOP stops hearing from every restaurant on our number, so
        this is not a switch to flip and forget.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <!--
        Inside its own form, not the one around the switch: `AlertDialog.Content`
        is portalled to the end of the document, so a submit button in here
        belongs to no form that wraps the dialog in the markup above.
      -->
      <form method="post" {action} use:enhance={announce(`${label} switched on.`, true)}>
        <AlertDialog.Action type="submit">Turn texts on</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
