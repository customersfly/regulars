<script lang="ts">
  import { toast } from 'svelte-sonner';
  import { Switch } from '#lib/components/ui/switch/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { succeeded, type Keyed } from '#lib/remote-forms.js';
  import type { AutomationType } from '#lib/server/automations.js';

  // One "also by text" switch, confirmed only when turning on (texts cost money).
  // It submits no value: the server flips the stored column. On is the lamp:
  // the switches are this page's lit controls, and no tile on it is.
  let {
    form,
    slug,
    type,
    on,
    label,
    hint,
    /** Who this switch would actually text, as a sentence from the server. */
    audience,
    onrefusal
  }: {
    /**
     * The automation's own switch for this message: one form each, never a posted
     * column, keyed by the page to the restaurant and automation.
     */
    form: Keyed<{ slug: string; type: AutomationType }, { texts: boolean }>;
    slug: string;
    type: AutomationType;
    on: boolean;
    label: string;
    hint: string;
    audience: string;
    /** The switch's refusal for the page's alert, or null once one goes through. */
    onrefusal: (message: string | null) => void;
  } = $props();

  const formId = $props.id();
  let open = $state(false);
  // A second tap before the row comes back would post the opposite flip.
  let busy = $derived(form.pending > 0);

  // One form for both directions: the dialog's button, portalled out of it,
  // submits it through `form=`. Turning on closes the dialog as it posts: an
  // `AlertDialog.Action` given `type="submit"` no longer closes on click.
  const flip: Parameters<typeof form.enhance>[0] = async (posted) => {
    const turningOn = !on;
    open = false;
    const flipped = await succeeded(posted);
    onrefusal(flipped ? null : (posted.fields.allIssues()?.[0]?.message ?? null));
    if (flipped) toast.success(`${label} switched ${turningOn ? 'on' : 'off'}.`);
  };
</script>

<div class="flex items-center gap-4 py-3.5">
  <div class="min-w-0 flex-1">
    <p class="text-small font-bold">{label}</p>
    <p class="mt-0.5 text-caption leading-snug text-muted-foreground" aria-live="polite">
      {busy ? 'Saving…' : hint}
    </p>
  </div>

  <form id={formId} {...form.enhance(flip)}>
    <input {...form.fields.slug.as('hidden', slug)} />
    <input {...form.fields.type.as('hidden', type)} />
    <!-- Controlled with a function binding whose setter drops the write, so the
         thumb stays where the server put it until the row comes back. -->
    <Switch
      bind:checked={() => on, () => {}}
      aria-label={label}
      disabled={busy}
      size="lg"
      onCheckedChange={() => {
        // Read from `on`, not the callback's argument: the binding refuses writes.
        if (on) form.element?.requestSubmit();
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
      <AlertDialog.Action type="submit" form={formId} variant="cta" size="cta-sm">
        Turn texts on
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
