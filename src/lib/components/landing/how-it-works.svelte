<script lang="ts">
  // The loop in three blocks. Every timing named here is the one the schedules
  // actually use; reconcile against the handbook before changing them.
  //
  // `tint` is a literal value, not a token: the peach and the lilac are the two
  // colours the mock gives this row and the palette has no slot for them, so the
  // blocks carry their own ink and do not repaint in the dark. Block one is the
  // themed card, which is what keeps the row anchored to the page.
  const steps = [
    {
      n: '1',
      title: 'They scan and join',
      copy: 'The card opens your own signup page. Name, email, phone and one consent box for both channels.',
      tint: 'bg-card text-card-foreground'
    },
    {
      n: '2',
      title: 'The offer goes out',
      copy: 'Email and text in the same minute, with the gift, its tracked link and the code for your till. One reminder on day four if the link is untouched.',
      tint: 'bg-[oklch(0.88_0.08_45)] text-[oklch(0.24_0.012_60)]'
    },
    {
      n: '3',
      title: 'They come back',
      copy: 'Online, the link drops them on your ordering site, code in hand. In store, it opens a ticket to show staff. A review request follows the visit.',
      tint: 'bg-[oklch(0.87_0.07_300)] text-[oklch(0.24_0.012_60)]'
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
        Every step runs on its own, from the card on the table to the review request after the
        meal. The only person in the loop is the guest.
      </p>
    </div>

    <ol class="grid gap-4 md:grid-cols-3">
      {#each steps as { n, title, copy, tint } (n)}
        <li
          class={[
            'flex min-h-96 flex-col justify-between gap-8 rounded-[2rem] p-8',
            tint
          ]}
        >
          <p class="font-display text-[10rem] leading-[0.75]" aria-hidden="true">{n}</p>
          <div class="flex flex-col gap-2.5">
            <h3 class="font-display text-4xl leading-[0.95]">{title}</h3>
            <p class="leading-relaxed text-pretty">{copy}</p>
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>
