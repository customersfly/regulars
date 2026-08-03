<script lang="ts">
  import { enhance } from '$app/forms';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Field from '$lib/components/ui/field';

  interface Props {
    /** Stable per row: it ties the label to its textarea. */
    id: string;
    title: string;
    /** When this one sends, in the guest's terms. */
    subtitle: string;
    description: string;
    placeholder: string;
    /** The form action that saves the text, e.g. `?/saveWelcome`. */
    saveAction: string;
    /**
     * Absent for an automation that cannot be switched off. The welcome offer
     * is one: a restaurant that stopped sending it would take signups and
     * silently give nothing back, which is not a state worth offering.
     */
    toggleAction?: string;
    active?: boolean;
    /**
     * The text switches for this automation — one per message it can send.
     * Separate from `toggleAction`, which turns the automation off entirely:
     * these only decide whether it also texts the guests who consented.
     */
    textToggles?: { action: string; label: string; on: boolean }[];
  }

  let {
    id,
    title,
    subtitle,
    description,
    placeholder,
    saveAction,
    toggleAction,
    active = true,
    textToggles = []
  }: Props = $props();

  // `reset: false`, unlike the offer library's add form: this edits something
  // that already exists, and resetting would blank the box the owner is
  // looking at rather than leave their saved text in it.
  function keep() {
    return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
      await update({ reset: false });
    };
  }
</script>

<div class="rounded-lg border p-3">
  <div class="flex items-center justify-between gap-3">
    <p class="text-sm font-medium">{title}</p>
    <div class="flex items-center gap-2">
      <Badge variant={active ? 'secondary' : 'outline'} class="rounded-full">
        {active ? 'Active' : 'Draft'}
      </Badge>
      {#if toggleAction}
        <form method="post" action={toggleAction} use:enhance={keep}>
          <Button type="submit" variant="ghost" size="sm">
            {active ? 'Turn off' : 'Turn on'}
          </Button>
        </form>
      {/if}
    </div>
  </div>
  <p class="mt-1 text-sm text-muted-foreground">
    {subtitle}
    {#if !active && toggleAction}
      <span class="text-foreground">Nothing is sent until you turn it on.</span>
    {/if}
  </p>

  {#if textToggles.length > 0}
    <div class="mt-2 flex flex-wrap items-center gap-2">
      {#each textToggles as toggle (toggle.action)}
        <form method="post" action={toggle.action} use:enhance={keep}>
          <Button type="submit" variant={toggle.on ? 'secondary' : 'outline'} size="sm">
            {toggle.label}: {toggle.on ? 'on' : 'off'}
          </Button>
        </form>
      {/each}
    </div>
    <p class="mt-1 text-xs text-muted-foreground">
      Texts reach only the guests who ticked the box for them, and cost money to send.
    </p>
  {/if}

  <form method="post" action={saveAction} use:enhance={keep} class="mt-3">
    <Field.FieldGroup>
      <Field.Field>
        <Field.FieldLabel for={id}>The offer</Field.FieldLabel>
        <Textarea {id} name="description" rows={2} value={description} {placeholder} required />
        <Field.FieldDescription>
          Shown to guests exactly as written. Changing it changes what <em>new</em> guests receive —
          offers already sent keep the wording they were sent with.
        </Field.FieldDescription>
      </Field.Field>
      <Button type="submit" variant="outline" size="sm" class="w-fit">Save offer</Button>
    </Field.FieldGroup>
  </form>
</div>
