<script lang="ts">
  import { enhance } from '$app/forms';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import TrashIcon from '@lucide/svelte/icons/trash-2';

  interface Template {
    id: string;
    name: string;
    description: string;
    expiryDays: number | null;
  }

  let { templates, submitting = false }: { templates: Template[]; submitting?: boolean } = $props();

  function track() {
    return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
      await update({ reset: true });
    };
  }
</script>

<Card.Root>
  <Card.Header>
    <Card.Title class="text-base">Offer library</Card.Title>
    <Card.Description>
      Offers a broadcast can attach. Your welcome offer isn't here — it's edited with the
      restaurant's settings, since changing it changes what every new guest receives.
    </Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-4">
    {#each templates as t (t.id)}
      <div class="flex items-start justify-between gap-3 rounded-lg border p-3">
        <div class="min-w-0">
          <p class="text-sm font-medium">{t.name}</p>
          <p class="text-sm text-muted-foreground">{t.description}</p>
          <p class="mt-1 text-xs text-muted-foreground">
            Expires {t.expiryDays ? `${t.expiryDays} days after sending` : "on the restaurant's default"}
          </p>
        </div>
        <form method="post" action="?/removeTemplate" use:enhance={track}>
          <input type="hidden" name="templateId" value={t.id} />
          <Button type="submit" variant="ghost" size="sm" aria-label="Delete {t.name}">
            <TrashIcon />
          </Button>
        </form>
      </div>
    {:else}
      <p class="text-sm text-muted-foreground">No offers yet. Add one to attach it to a broadcast.</p>
    {/each}

    <form method="post" action="?/addTemplate" use:enhance={track}>
      <Field.FieldGroup>
        <div class="grid gap-4 sm:grid-cols-2">
          <Field.Field>
            <Field.FieldLabel for="templateName">Name</Field.FieldLabel>
            <Input id="templateName" name="templateName" placeholder="Slow Tuesday" required />
            <Field.FieldDescription>Your label, never shown to guests.</Field.FieldDescription>
          </Field.Field>
          <Field.Field>
            <Field.FieldLabel for="templateExpiryDays">Expires after</Field.FieldLabel>
            <Input
              id="templateExpiryDays"
              name="templateExpiryDays"
              type="number"
              min="1"
              max="365"
              placeholder="14"
            />
            <Field.FieldDescription>Days. Blank uses the restaurant default.</Field.FieldDescription>
          </Field.Field>
        </div>
        <Field.Field>
          <Field.FieldLabel for="templateDescription">Offer</Field.FieldLabel>
          <Textarea
            id="templateDescription"
            name="templateDescription"
            rows={2}
            placeholder="A free starter on your next visit"
            required
          />
          <Field.FieldDescription>
            Shown to guests exactly as written.
          </Field.FieldDescription>
        </Field.Field>
        <Button type="submit" variant="outline" size="sm" class="w-fit" disabled={submitting}>
          {#if submitting}<Spinner />{/if}
          Add offer
        </Button>
      </Field.FieldGroup>
    </form>
  </Card.Content>
</Card.Root>
