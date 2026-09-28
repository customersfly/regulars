<script lang="ts">
  import WelcomeText from './welcome-text.svelte';

  // The loop in three blocks. Every timing named here is the one the schedules
  // actually use; reconcile against the handbook before changing them.
  //
  // `tint` names the row's three surfaces: the card, then the peach and lilac
  // tokens, which have dark counterparts measured for the foreground.
  // `text` marks the step the welcome text illustrates: below the desktop
  // width the hero drops it to stay quiet, and it is shown here instead.
  const steps = [
    {
      n: '1',
      title: 'They scan and join',
      copy: 'The card opens your own signup page. Name, email, phone and one consent box for both channels.',
      tint: 'bg-card text-card-foreground',
      text: false
    },
    {
      n: '2',
      title: 'The offer goes out',
      copy: 'Email and text in the same minute, with the gift, its tracked link and the code for your till. One reminder on day four if the link is untouched.',
      tint: 'bg-peach text-foreground',
      text: true
    },
    {
      n: '3',
      title: 'They come back',
      copy: 'Online, the link drops them on your ordering site, code in hand. In store, it opens a ticket to show staff. A review request follows the visit.',
      tint: 'bg-lilac text-foreground',
      text: false
    }
  ];
</script>

<section id="how-it-works" class="scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-9">
    <div class="grid items-end gap-6 lg:grid-cols-2 lg:gap-12">
      <h2 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.88] text-balance">
        Scan, offer, return.
      </h2>
      <p class="max-w-[42ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Every step runs on its own, from the card on the table to the review request after the meal.
        The only person in the loop is the guest.
      </p>
    </div>

    <!-- Three across only from `xl`: a block narrower than that cannot hold the
         welcome text, and the hero only carries it from the same width. -->
    <ol class="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-3">
      {#each steps as { n, title, copy, tint, text } (n)}
        <li
          class={[
            'flex flex-col justify-between gap-8 rounded-[2rem] p-8 sm:min-h-80 xl:min-h-96',
            tint
          ]}
        >
          <p
            class="font-display text-[6rem] leading-[0.75] sm:text-[8rem] xl:text-[10rem]"
            aria-hidden="true"
          >
            {n}
          </p>
          <div class="flex flex-col gap-2.5">
            <h3 class="font-display text-4xl leading-[0.95] text-balance">{title}</h3>
            <p class="max-w-[52ch] leading-relaxed text-pretty">{copy}</p>
            {#if text}
              <WelcomeText class="mt-4 xl:hidden" />
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>
