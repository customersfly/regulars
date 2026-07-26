<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import * as Table from '$lib/components/ui/table';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let inviteFor = $state<string | null>(null);
  let credentialFor = $state<string | null>(null);

  let message = $derived(form && 'message' in form ? form.message : null);
  let invited = $derived(form && 'invited' in form ? form : null);
  let credential = $derived(form && 'credential' in form ? form : null);

  function track() {
    submitting = true;
    return async ({ update }: { update: () => Promise<void> }) => {
      submitting = false;
      // Keep the dialog open so the one-time password stays on screen; the
      // result panels below have their own dismiss.
      inviteFor = null;
      credentialFor = null;
      await update();
    };
  }
</script>

<Seo title="Admin" description="CustomersFly administration." noindex />

{#if message}
  <Alert.Root variant="destructive" class="mb-6">
    <CircleAlertIcon />
    <Alert.Description>{message}</Alert.Description>
  </Alert.Root>
{/if}

{#if invited}
  <Alert.Root class="mb-6">
    <CircleCheckIcon />
    <Alert.Title>Owner account created</Alert.Title>
    <Alert.Description>
      {invited.email} can now sign in with an emailed code.
      {#if !invited.emailSent}
        The invite email could not be sent — let them know directly, or use the button again to
        retry.
      {/if}
    </Alert.Description>
  </Alert.Root>
{/if}

{#if credential}
  <Card.Root class="mb-6 border-primary/40">
    <Card.Header>
      <Card.Title>Staff password {credential.rotated ? 'rotated' : 'created'}</Card.Title>
      <Card.Description>
        This is the only time it's shown. Write it down before leaving this page — if it's lost,
        rotate it again.
        {#if credential.rotated}
          Anyone signed in with the old password has been signed out.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-2">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="text-sm text-muted-foreground">Login</span>
        <span class="font-mono text-sm">{credential.email}</span>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="text-sm text-muted-foreground">Password</span>
        <span class="font-mono text-lg font-bold tracking-[0.1em]">{credential.password}</span>
      </div>
    </Card.Content>
  </Card.Root>
{/if}

<Card.Root>
  <Card.Header>
    <Card.Title>Restaurants</Card.Title>
    <Card.Description>
      Every restaurant account, its owners, and its shared staff login.
    </Card.Description>
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Restaurant</Table.Head>
            <Table.Head>Owners</Table.Head>
            <Table.Head>Staff login</Table.Head>
            <Table.Head class="text-right">Actions</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.restaurants as r (r.id)}
            <Table.Row>
              <Table.Cell>
                <div class="flex items-center gap-2">
                  <span class="font-medium">{r.name}</span>
                  {#if r.isDemo}
                    <Badge variant="secondary" class="rounded-full">Demo</Badge>
                  {/if}
                </div>
                <a href="/{r.slug}/vip" class="text-xs text-muted-foreground hover:underline">
                  /{r.slug}/vip
                </a>
              </Table.Cell>
              <Table.Cell>
                {#if r.owners.length}
                  <ul class="flex flex-col gap-0.5 text-sm">
                    {#each r.owners as owner (owner.id)}
                      <li>{owner.email}</li>
                    {/each}
                  </ul>
                {:else}
                  <span class="text-sm text-muted-foreground">None yet</span>
                {/if}
              </Table.Cell>
              <Table.Cell>
                {#if r.hasStaffCredential}
                  <span class="font-mono text-xs">{r.staffEmail}</span>
                {:else}
                  <span class="text-sm text-muted-foreground">Not set up</span>
                {/if}
              </Table.Cell>
              <Table.Cell class="text-right whitespace-nowrap">
                <Button variant="outline" size="sm" onclick={() => (inviteFor = r.id)}>
                  <MailPlusIcon />
                  Invite owner
                </Button>
                <Button variant="outline" size="sm" onclick={() => (credentialFor = r.id)}>
                  <KeyRoundIcon />
                  {r.hasStaffCredential ? 'Rotate staff' : 'Create staff'}
                </Button>
              </Table.Cell>
            </Table.Row>
          {:else}
            <Table.Row>
              <Table.Cell colspan={4} class="text-center text-muted-foreground">
                No restaurants yet.
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </Card.Content>
</Card.Root>

{#each data.restaurants as r (r.id)}
  <Dialog.Root open={inviteFor === r.id} onOpenChange={(o) => (inviteFor = o ? r.id : null)}>
    <Dialog.Content>
      <Dialog.Header>
        <Dialog.Title>Invite an owner to {r.name}</Dialog.Title>
        <Dialog.Description>
          We'll create their account and email them a link to sign in. There's no password — they
          get a code by email each time.
        </Dialog.Description>
      </Dialog.Header>
      <form method="post" action="?/inviteOwner" use:enhance={track}>
        <input type="hidden" name="restaurantId" value={r.id} />
        <Field.FieldGroup>
          <Field.Field>
            <Field.FieldLabel for="owner-name-{r.id}">Name</Field.FieldLabel>
            <Input id="owner-name-{r.id}" name="name" autocomplete="off" required />
          </Field.Field>
          <Field.Field>
            <Field.FieldLabel for="owner-email-{r.id}">Email</Field.FieldLabel>
            <Input
              id="owner-email-{r.id}"
              name="email"
              type="email"
              autocomplete="off"
              required
            />
          </Field.Field>
          <Button type="submit" disabled={submitting}>
            {#if submitting}<Spinner />{/if}
            Create account and send invite
          </Button>
        </Field.FieldGroup>
      </form>
    </Dialog.Content>
  </Dialog.Root>

  <Dialog.Root
    open={credentialFor === r.id}
    onOpenChange={(o) => (credentialFor = o ? r.id : null)}
  >
    <Dialog.Content>
      <Dialog.Header>
        <Dialog.Title>
          {r.hasStaffCredential ? 'Rotate' : 'Create'} the staff login for {r.name}
        </Dialog.Title>
        <Dialog.Description>
          {#if r.hasStaffCredential}
            A new password is generated and shown once. Everyone currently signed in with the old
            one is signed out — plan this around a shift change.
          {:else}
            Staff sign in as <span class="font-mono">{r.staffEmail}</span> with a generated password,
            shown once here.
          {/if}
        </Dialog.Description>
      </Dialog.Header>
      <form method="post" action="?/staffCredential" use:enhance={track}>
        <input type="hidden" name="restaurantId" value={r.id} />
        <Button type="submit" disabled={submitting}>
          {#if submitting}<Spinner />{/if}
          {r.hasStaffCredential ? 'Rotate password' : 'Create staff login'}
        </Button>
      </form>
    </Dialog.Content>
  </Dialog.Root>
{/each}
