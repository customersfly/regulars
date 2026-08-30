<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  // Owned by the form from here on. A failed submit re-renders without
  // resetting, so whatever was typed stays put — no need to echo values back.
  let values = $state({
    name: '',
    slug: '',
    offerDescription: '',
    welcomePromoCode: '',
    orderingUrl: '',
    timezone: 'America/New_York',
    contactEmail: '',
    googleReviewUrl: '',
    googlePlaceId: '',
    address: ''
  });
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<Button href="/admin" variant="ghost" size="sm" class="mb-4">
  <ArrowLeftIcon />
  All restaurants
</Button>

<Card.Root>
  <Card.Header>
    <Card.Title>New restaurant</Card.Title>
    <Card.Description>
      {#if data.placesEnabled}
        Search for the restaurant on Google to fill most of this in, then adjust anything.
      {:else}
        Enter the restaurant's details.
      {/if}
    </Card.Description>
  </Card.Header>
  <Card.Content>
    <form
      method="post"
      enctype="multipart/form-data"
      use:enhance={() => {
        submitting = true;
        return async ({ update }) => {
          submitting = false;
          await update({ reset: false });
        };
      }}
    >
      <Field.FieldGroup>
        <RestaurantFields
          bind:values
          timezones={data.timezones}
          placesEnabled={data.placesEnabled}
          logoAccept={data.logoAccept}
          seedsBirthdayOffer
        />

        {#if form?.message}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{form.message}</Alert.Description>
          </Alert.Root>
        {/if}

        <Button type="submit" size="lg" disabled={submitting}>
          {#if submitting}<Spinner />{/if}
          Create restaurant
        </Button>
      </Field.FieldGroup>
    </form>
  </Card.Content>
</Card.Root>
