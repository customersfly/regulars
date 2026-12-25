<script lang="ts">
  import SectionHead from './section-head.svelte';
  import WelcomeText from './welcome-text.svelte';

  // The loop in three blocks on the card, peach and lilac grounds. `text` marks the step the
  // welcome text illustrates below `lg`, where the hero drops it.
  const steps = [
    {
      n: '1',
      title: 'They scan and join',
      copy: 'The QR code on the table opens the restaurant’s own signup page. Name, email, phone and one consent box for both channels.',
      tint: 'bg-card text-card-foreground',
      text: false,
    },
    {
      n: '2',
      title: 'The offer goes out',
      copy: 'Email and text in the same minute, with the gift, its own link and a promo code for the till. Up to five gifts, and the guest picks one.',
      tint: 'bg-peach text-foreground',
      text: true,
    },
    {
      n: '3',
      title: 'They come back',
      copy: 'Online, the link opens the ordering site with the promo code ready. In store, it opens a ticket to show staff, timed so it is used once.',
      tint: 'bg-lilac text-foreground',
      text: false,
    },
  ];
</script>

<section id="how-it-works" class="px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-9">
    <SectionHead
      title="Scan, join, come back."
      lede="Every step runs on its own, from the QR code on the table to the offer in their pocket. The only person in the loop is the guest."
    />

    <ol class="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
      {#each steps as { n, title, copy, tint, text } (n)}
        <li
          class={[
            'flex flex-col justify-between gap-8 rounded-4xl p-6 sm:min-h-80 sm:p-8 lg:min-h-96',
            tint,
          ]}
        >
          <p
            class="font-display text-[6rem] leading-[0.75] sm:text-[8rem] lg:text-[10rem]"
            aria-hidden="true"
          >
            {n}
          </p>
          <div class="flex flex-col gap-2.5">
            <h3 class="font-display text-4xl leading-[0.95] text-balance">{title}</h3>
            <p class="max-w-[52ch] leading-relaxed text-pretty">{copy}</p>
            {#if text}
              <WelcomeText class="mt-4 lg:hidden" />
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>
