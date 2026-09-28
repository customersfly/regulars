<script lang="ts">
  import BellIcon from '@lucide/svelte/icons/bell';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import LinkIcon from '@lucide/svelte/icons/link';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareTextIcon from '@lucide/svelte/icons/message-square-text';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import StarIcon from '@lucide/svelte/icons/star';
  import UserRoundPlusIcon from '@lucide/svelte/icons/user-round-plus';
  import UsersIcon from '@lucide/svelte/icons/users';
  import type { Component } from 'svelte';
  import { sampleWelcomeSms } from '$lib/components/landing/welcome-text.svelte';
  import FakeQr from '$lib/components/pitch/fake-qr.svelte';
  import {
    BIRTHDAY,
    DOORS,
    INTRO,
    LOOP,
    MERGE,
    SAMPLE_RESTAURANT,
    SIGNUP,
    TIMELINE,
    type JourneyDoor,
    type JourneyNode
  } from './journey';
  import TextBubble from './text-bubble.svelte';

  // The guest journey as one figure: three doors converging on the signup,
  // then a timeline down a spine. Built from the tokens, not drawn: it has to
  // read at 42rem and on a phone, in both themes, and to a screen reader, so
  // every fact the drawing shows is also in its text. No literal `id="..."`
  // here: `sections.spec.ts` reads those as rail anchors. No lamp either: the
  // page's lit thing is the step chip, and amber here is ink on the rail only.

  /** A door's surface, as a tile and as the chip that names it lower down. */
  const SURFACE: Record<JourneyDoor['key'], { tile: string; chip: string }> = {
    restaurant: { tile: 'bg-card shadow-hard', chip: 'border border-border bg-card' },
    partner: { tile: 'bg-peach', chip: 'bg-peach' },
    friend: { tile: 'bg-lilac', chip: 'bg-lilac' }
  };

  const ICON: Record<JourneyNode['key'], Component> = {
    reminder: BellIcon,
    'first-use': MousePointerClickIcon,
    'referral-invite': UsersIcon,
    'review-request': StarIcon,
    'referral-reward': GiftIcon
  };

  const TILE = 'rounded-3xl bg-card px-4 py-4 shadow-hard';
  const CONDITION = 'mt-1 text-caption leading-relaxed text-muted-foreground';

  /** The doors a node does not reach, by title, for the sentence under its chips. */
  const missing = (node: JourneyNode) =>
    DOORS.filter((door) => !node.doors.includes(door.key)).map((door) => door.title);

  const welcomeSms = sampleWelcomeSms(SAMPLE_RESTAURANT);
</script>

<!-- Which channels a message goes out on, said in words: colour alone would not do. -->
{#snippet channels(text: 'on' | 'off')}
  <p class="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
    <span class="inline-flex items-center gap-1">
      <MailIcon class="size-3.5" aria-hidden="true" />
      Email
    </span>
    <span class="inline-flex items-center gap-1">
      <MessageSquareTextIcon class="size-3.5" aria-hidden="true" />
      Text &middot; {text} by default
    </span>
  </p>
{/snippet}

<!-- The rail label: the figure in the ink, its clock beneath. Beside the tile
     from `sm`; above it on a phone, where there is no rail. -->
{#snippet rail(when: string, clock: string)}
  <p class="mb-1.5 sm:absolute sm:top-1.5 sm:right-full sm:mr-9 sm:mb-0 sm:w-20 sm:text-right">
    <span class="font-display text-[22px] leading-none text-primary-ink">{when}</span>
    <span class="block text-[12px] leading-snug text-muted-foreground">{clock}</span>
  </p>
{/snippet}

{#snippet heading(Icon: Component, title: string)}
  <p class="flex items-center gap-2 text-sm font-bold">
    <Icon class="size-4 shrink-0" aria-hidden="true" />
    {title}
  </p>
{/snippet}

<figure class="my-2 flex flex-col gap-5">
  <figcaption class="text-caption leading-relaxed text-muted-foreground">{INTRO}</figcaption>

  <!-- An `ol`, so the page's bulleted-list rule leaves it alone. -->
  <ol class="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Three ways in">
    {#each DOORS as door (door.key)}
      <li class={['flex flex-col gap-2 rounded-3xl p-4', SURFACE[door.key].tile]}>
        {#if door.key === 'friend'}
          <LinkIcon class="size-9 p-1.5" aria-hidden="true" />
        {:else}
          <!-- Its own label says "offer"; the tile's text names the code. -->
          <span aria-hidden="true"><FakeQr class="size-9" /></span>
        {/if}
        <p class="text-sm font-bold">{door.title}</p>
        <code class="text-[12px] break-all">{door.path}</code>
        <!-- On a peach or lilac tile the caption grey falls under 4.5:1 (it is
             measured on the ground), so a tinted tile sets its text in the ink. -->
        <p
          class={[
            'text-caption leading-relaxed',
            door.key === 'restaurant' ? 'text-muted-foreground' : 'text-foreground/80'
          ]}
        >
          {door.detail}
        </p>
      </li>
    {/each}
  </ol>

  <!-- The three doors converging: stubs down, a bar across, one stub on. -->
  <div aria-hidden="true" class="-my-2">
    <div class="hidden sm:grid sm:grid-cols-3 sm:gap-3">
      {#each DOORS as door (door.key)}
        <span class="mx-auto block h-4 w-px bg-border"></span>
      {/each}
    </div>
    <div class="hidden h-px bg-border sm:mx-[calc(16.667%-4px)] sm:block"></div>
    <div class="mx-auto h-4 w-px bg-border"></div>
  </div>
  <p class="text-center text-caption leading-relaxed text-muted-foreground">{MERGE}</p>

  <div class={TILE}>
    {@render heading(UserRoundPlusIcon, SIGNUP.title)}
    <p class={CONDITION}>{SIGNUP.body}</p>
    {@render channels(SIGNUP.channels.text)}
    <TextBubble class="mt-3" restaurant={SAMPLE_RESTAURANT} text={welcomeSms} />
    <ol class="mt-3 flex flex-col gap-1 text-caption leading-relaxed text-muted-foreground">
      {#each SIGNUP.notes as note (note)}
        <li>{note}</li>
      {/each}
    </ol>
  </div>

  <!-- The spine: a rule down the left from `sm`, with a dot per node. -->
  <ol class="relative flex flex-col gap-5 sm:ml-32 sm:border-l sm:border-border sm:pl-6">
    {#each TIMELINE as node (node.key)}
      {@const Icon = ICON[node.key]}
      {@const pivot = node.key === 'first-use'}
      <li class="relative">
        {@render rail(node.when, node.clock)}
        <span
          aria-hidden="true"
          class={[
            'absolute top-4 -left-6 hidden size-2.5 -translate-x-1/2 rounded-full border-2 sm:block',
            pivot ? 'border-foreground bg-foreground' : 'border-border bg-background'
          ]}
        ></span>
        {#if pivot}
          <!-- Not a message: an outline at control radius, no card, no shadow. -->
          <div class="rounded-xl border border-dashed border-border px-4 py-3">
            {@render heading(Icon, node.title)}
            <p class={CONDITION}>{node.condition}</p>
          </div>
        {:else}
          <div class={TILE}>
            {@render heading(Icon, node.title)}
            <p class={CONDITION}>{node.condition}</p>
            {#if node.doors.length < DOORS.length}
              <p class="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                {#each DOORS.filter((door) => node.doors.includes(door.key)) as door (door.key)}
                  <span class={['rounded-md px-1.5 py-0.5', SURFACE[door.key].chip]}>
                    {door.title}
                  </span>
                {/each}
                <span class="text-muted-foreground"
                  >Not for {missing(node).join(' or ')} guests.</span
                >
              </p>
            {/if}
            {#if node.channels}
              {@render channels(node.channels.text)}
            {/if}
            {#if node.sample}
              <TextBubble class="mt-3" restaurant={SAMPLE_RESTAURANT} text={node.sample} />
            {/if}
            {#if node.key === 'referral-reward'}
              <p class="mt-3 text-caption leading-relaxed text-muted-foreground">{LOOP}</p>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ol>

  <!-- A side branch: its own clock, so a dashed rule rather than the spine. -->
  <aside
    class="relative sm:ml-32 sm:border-l sm:border-dashed sm:border-border sm:pl-6"
    aria-label="Birthday, a side branch"
  >
    {@render rail(BIRTHDAY.when, BIRTHDAY.clock)}
    <span
      aria-hidden="true"
      class="absolute top-4 -left-6 hidden size-2.5 -translate-x-1/2 rounded-full border-2 border-border bg-background sm:block"
    ></span>
    <div class={TILE}>
      {@render heading(CakeIcon, BIRTHDAY.title)}
      <p class={CONDITION}>{BIRTHDAY.condition}</p>
      {@render channels(BIRTHDAY.channels.text)}
      <TextBubble class="mt-3" restaurant={SAMPLE_RESTAURANT} text={BIRTHDAY.sample} />
    </div>
  </aside>
</figure>
