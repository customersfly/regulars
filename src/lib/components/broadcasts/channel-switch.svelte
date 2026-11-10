<script lang="ts">
  import type { RemoteForm } from '$app/server';
  import { toast } from 'svelte-sonner';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Switch } from '#lib/components/ui/switch/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';

  // One "also by text" switch, confirmed only when turning on (texts cost money).
  // It posts the state asked for, the opposite of the one shown, so a stale
  // page cannot turn texts on unconfirmed. On is the lamp: the switches are
  // this page's lit controls, and no tile on it is.
  let {
    form,
    on,
    label,
    hint,
    /** Who this switch would actually text, as a sentence from the server. */
    audience
  }: {
    /** The page's switch for this column. */
    form: Omit<RemoteForm<{ on: 'true' | 'false' }, { texts: boolean }>, 'for'>;
    on: boolean;
    label: string;
    hint: string;
    audience: string;
  } = $props();

  let open = $state(false);
  let element = $state<HTMLFormElement | null>(null);
  // A second tap before the row comes back would post the opposite action.
  let busy = $derived(form.pending > 0);
  let refusal = $derived(formIssue(form));
</script>

<div class="flex items-center gap-4 py-3.5">
  <div class="min-w-0 flex-1">
    <p class="text-small font-bold">{label}</p>
    <p class="mt-0.5 text-caption leading-snug text-muted-foreground" aria-live="polite">
      {busy ? 'Saving…' : hint}
    </p>
    {#if refusal}
      <Field.FieldError role="alert" class="mt-1.5">{refusal}</Field.FieldError>
    {/if}
  </div>

  <!-- One form, two ways in: the switch posts it to turn texts off, the dialog to turn them on. -->
  <form
    bind:this={element}
    {...form.enhance(async (sent) => {
      const now = on ? 'off' : 'on';
      if (await succeeded(sent)) toast.success(`${label} switched ${now}.`);
    })}
  >
    <input {...form.fields.on.as('hidden', String(!on))} />
    <!-- Controlled with a function binding whose setter drops the write, so the
         thumb stays where the server put it until the row comes back. -->
    <Switch
      bind:checked={() => on, () => {}}
      aria-label={label}
      disabled={busy}
      size="lg"
      onCheckedChange={() => {
        // Read from `on`, not the callback's argument: the binding refuses writes.
        if (on) element?.requestSubmit();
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
      <!-- Posts the row's form: the content is portalled, so it sits in no form of its own,
           and a form object attaches to one element only. -->
      <AlertDialog.Action
        variant="cta"
        size="cta-sm"
        onclick={() => {
          open = false;
          element?.requestSubmit();
        }}
      >
        Turn texts on
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
