<script lang="ts">
  import type { RemoteForm } from '$app/server';
  import { toast } from 'svelte-sonner';
  import { formIssue } from '#lib/components/admin/issues.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Switch } from '#lib/components/ui/switch/index.js';

  type Fields = { slug: string; type: string; column: string; on: string };

  /**
   * One "also by text" switch. Turning texts on is confirmed with who the next run would text,
   * counted when the dialog opens; turning them off is not. It posts the state asked for, so a
   * stale page cannot flip it the wrong way. On is the lamp: the switches are this page's lit
   * controls.
   */
  let {
    form,
    hidden,
    on,
    label,
    hint,
    count,
    audience,
  }: {
    form: Omit<RemoteForm<Fields, unknown>, 'for'>;
    /** What the form posts beside the wanted state. */
    hidden: Omit<Fields, 'on'>;
    on: boolean;
    label: string;
    hint: string;
    /** Who the next run would text, asked when the dialog opens. */
    count: () => Promise<number>;
    /** That count in words. */
    audience: (n: number) => string;
  } = $props();

  let open = $state(false);
  let element = $state<HTMLFormElement | null>(null);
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
    {...form.enhance(async ({ submit }) => {
      const now = on ? 'off' : 'on';
      if (await submit()) toast.success(`${label} switched ${now}.`);
    })}
  >
    <input {...form.fields.slug.as('hidden', hidden.slug)} />
    <input {...form.fields.type.as('hidden', hidden.type)} />
    <input {...form.fields.column.as('hidden', hidden.column)} />
    <input {...form.fields.on.as('hidden', String(!on))} />
    <!-- The setter drops the write, so the thumb stays where the server put it. -->
    <Switch
      bind:checked={() => on, () => {}}
      aria-label={label}
      disabled={busy}
      size="lg"
      onCheckedChange={() => {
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
      <AlertDialog.Description class="flex flex-col gap-2">
        {#if open}
          <span aria-live="polite">
            <!-- The boundary's pending state keeps the dialog from waiting on the count to open. -->
            <svelte:boundary>
              {audience(await count())}
              {#snippet pending()}
                <span class="inline-flex items-center gap-2">
                  <Spinner /> Counting who it would reach…
                </span>
              {/snippet}
              {#snippet failed()}
                We could not count who it would reach just now. Close this and try again.
              {/snippet}
            </svelte:boundary>
          </span>
        {/if}
        <span>
          Texts cost money to send, one message at a time, and go only to guests who ticked the box
          for them. A guest who replies STOP stops getting texts from every restaurant on this
          number.
        </span>
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Keep texts off</AlertDialog.Cancel>
      <!-- Posts the row's form: the content is portalled into no form of its own. -->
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
