<script lang="ts">
  import { enhance } from '$app/forms';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';

  // Only what this card renders. The welcome template carries an expiry too,
  // but it is not shown here — the offer library displays expiries because a
  // broadcast picks between templates; there is only ever one welcome offer.
  let { welcome }: { welcome: { description: string } | undefined } = $props();

  // Not `reset: true`, unlike the offer library's forms: this is an edit of
  // something that already exists, and resetting would blank the box the owner
  // is looking at rather than leave their saved text in it.
  function keep() {
    return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
      await update({ reset: false });
    };
  }
</script>

<Card.Root>
  <Card.Header>
    <Card.Title class="text-base">Always on</Card.Title>
    <Card.Description>
      Runs by itself, with nobody pressing send. Guests receive these when they do something —
      not when you do.
    </Card.Description>
  </Card.Header>
  <Card.Content>
    <div class="rounded-lg border p-3">
      <div class="flex items-center justify-between gap-3">
        <p class="text-sm font-medium">Welcome offer</p>
        <Badge variant="secondary" class="rounded-full">Active</Badge>
      </div>
      <p class="mt-1 text-sm text-muted-foreground">
        Sent the moment a guest joins your VIP list.
      </p>

      <form method="post" action="?/saveWelcome" use:enhance={keep} class="mt-3">
        <Field.FieldGroup>
          <Field.Field>
            <Field.FieldLabel for="welcomeDescription">The offer</Field.FieldLabel>
            <Textarea
              id="welcomeDescription"
              name="description"
              rows={2}
              value={welcome?.description ?? ''}
              placeholder="A free tiramisù on your next visit"
              required
            />
            <Field.FieldDescription>
              Shown to guests exactly as written. Changing it changes what <em>new</em> guests
              receive — offers already sent keep the wording they were sent with.
            </Field.FieldDescription>
          </Field.Field>
          <Button type="submit" variant="outline" size="sm" class="w-fit">Save offer</Button>
        </Field.FieldGroup>
      </form>
    </div>
  </Card.Content>
</Card.Root>
