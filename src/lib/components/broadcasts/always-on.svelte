<script lang="ts">
  import AutomationRow from './automation-row.svelte';
  import * as Card from '$lib/components/ui/card';

  interface Automation {
    description: string;
    status: string;
    /** Whether this automation's own message also goes out by text. */
    texts: boolean;
    /** Welcome only: whether the reminder and review request also text. */
    sequenceTexts: boolean;
  }

  // Both optional: a restaurant provisioned before an automation existed has
  // no row for it until the admin form's self-heal runs. Rendering nothing is
  // the honest answer — better than an empty box that saves into the void.
  let {
    welcome,
    birthday
  }: { welcome: Automation | undefined; birthday: Automation | undefined } = $props();
</script>

<Card.Root>
  <Card.Header>
    <Card.Title class="text-base">Always on</Card.Title>
    <Card.Description>
      Runs by itself, with nobody pressing send. Guests receive these when they do something —
      not when you do.
    </Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-3">
    {#if welcome}
      <AutomationRow
        id="welcomeDescription"
        title="Welcome offer"
        subtitle="Sent the moment a guest joins your VIP list."
        description={welcome.description}
        placeholder="A free tiramisù on your next visit"
        saveAction="?/saveWelcome"
        textToggles={[
          { action: '?/toggleWelcomeText', label: 'Welcome text', on: welcome.texts },
          {
            // The reminder and the review request are stages of this same
            // campaign, so they have their own switch: a welcome text is asked
            // for at the moment a guest hands over their number, while these
            // arrive days later unprompted.
            action: '?/toggleSequenceText',
            label: 'Reminder & review texts',
            on: welcome.sequenceTexts
          }
        ]}
      />
    {/if}

    {#if birthday}
      <AutomationRow
        id="birthdayDescription"
        title="Birthday offer"
        subtitle="Sent on a guest's birthday, in the morning."
        description={birthday.description}
        placeholder="A free dessert to celebrate your birthday"
        saveAction="?/saveBirthday"
        toggleAction="?/toggleBirthday"
        active={birthday.status === 'active'}
        textToggles={[
          { action: '?/toggleBirthdayText', label: 'Birthday text', on: birthday.texts }
        ]}
      />
    {/if}
  </Card.Content>
</Card.Root>
