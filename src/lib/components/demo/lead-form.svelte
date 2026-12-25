<script lang="ts">
  import { tick } from 'svelte';
  import { brand } from '#lib/brand.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { askAboutIt } from './demo.remote.js';

  /**
   * The demo's one ask of a visitor who runs a restaurant: who they are, so a person can write.
   * Filled from their demo signup when there is one, so it is one tap. Never in the way: the
   * walkthrough goes on whether or not it is sent.
   */
  let { prefill = null }: { prefill?: { name: string; email: string; phone: string } | null } =
    $props();

  const lead = askAboutIt.for('demo-lead');
  const { fields } = lead;

  const saved = $derived(lead.result?.saved ? (lead.result.name.split(/\s+/)[0] ?? '') : null);
  const refusal = $derived(
    fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null,
  );
  const invalid = (field: 'name' | 'email' | 'phone') =>
    fields[field].issues() ? true : undefined;
</script>

<section
  id="lead"
  aria-labelledby="lead-heading"
  class="grid gap-6 rounded-3xl bg-card p-6 text-card-foreground shadow-hard sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-12 lg:px-10"
>
  <div class="flex flex-col gap-3">
    <h2 id="lead-heading" class="font-display text-4xl leading-[0.95] text-balance">
      Run a restaurant?
    </h2>
    <p class="max-w-[44ch] leading-relaxed text-pretty text-muted-foreground">
      Leave your details and a person will write to you about running {brand.name} for your place.
      One email, no mailing list.
    </p>
  </div>

  {#if saved !== null}
    <div class="flex flex-col items-start gap-3 self-center">
      <span class="grid size-11 place-items-center rounded-full bg-foreground text-background">
        <CheckIcon class="size-5" aria-hidden="true" />
      </span>
      <p id="lead-saved" tabindex="-1" class="text-xl font-bold text-pretty outline-none">
        {saved ? `Thanks, ${saved}.` : 'Thanks.'} We’ll be in touch.
      </p>
      <p class="text-small text-muted-foreground">Carry on with the demo meanwhile.</p>
    </div>
  {:else}
    <form
      {...lead.enhance(async ({ submit }) => {
        const ok = await submit();
        await tick();
        if (ok) document.getElementById('lead-saved')?.focus();
      })}
      novalidate
    >
      <!-- Honeypot: off-screen rather than `hidden`, which many bots skip. -->
      <div class="absolute -left-[9999px] w-px" aria-hidden="true">
        <label for="lead-website">Website</label>
        <input {...fields.website.as('text')} id="lead-website" tabindex="-1" autocomplete="off" />
      </div>

      <Field.Group>
        <div class="grid gap-3.5 sm:grid-cols-2">
          <Field.Field data-invalid={invalid('name')}>
            <Field.Label for="lead-name">Name</Field.Label>
            <Input
              {...fields.name.as('text', prefill?.name ?? '')}
              id="lead-name"
              autocomplete="name"
              required
            />
            <Field.Error errors={fields.name.issues()} />
          </Field.Field>
          <Field.Field data-invalid={invalid('email')}>
            <Field.Label for="lead-email">Email</Field.Label>
            <Input
              {...fields.email.as('email', prefill?.email ?? '')}
              id="lead-email"
              autocomplete="email"
              required
            />
            <Field.Error errors={fields.email.issues()} />
          </Field.Field>
        </div>
        <Field.Field data-invalid={invalid('phone')}>
          <Field.Label for="lead-phone">
            Phone <span class="font-normal text-muted-foreground">(optional)</span>
          </Field.Label>
          <Input
            {...fields.phone.as('tel', prefill?.phone ?? '')}
            id="lead-phone"
            autocomplete="tel"
          />
          <Field.Error errors={fields.phone.issues()} />
        </Field.Field>

        {#if refusal}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{refusal}</Alert.Description>
          </Alert.Root>
        {/if}

        <div>
          <Button
            type="submit"
            variant="cta-charcoal"
            size="cta-sm"
            class="max-sm:w-full"
            pending={lead.pending > 0}
          >
            {#if lead.pending > 0}<Spinner />{/if}
            Ask a person to write to me
          </Button>
        </div>
      </Field.Group>
    </form>
  {/if}
</section>
