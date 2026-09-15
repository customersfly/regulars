<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  // Three rows, each one gap and the single thing that answers it. The answer
  // column is deliberately short — one clause, no verbs to spare — because it is
  // read as a rebuttal rather than as a feature, which is also why it is set as
  // plain ink under a rule rather than as a tinted tag.
  const gaps = [
    {
      title: 'No list',
      copy: 'Your guests belong to the delivery apps and to the algorithm. When they walk out the door, you have no way to reach them again.',
      answer: 'A code on the table, and the list is yours.'
    },
    {
      title: 'No reason',
      copy: 'People rarely come back on memory alone. A good offer at the right moment is what turns "we should go back there" into an order.',
      answer: 'An offer in their hand before the check is.'
    },
    {
      title: 'No proof',
      copy: 'Marketing money disappears into likes and impressions, and none of it can tell you which of those people actually ate here.',
      answer: 'One tracked link. Tapped, or not tapped.'
    }
  ];
</script>

<section class="relative py-24 sm:py-32">
  <div class="mx-auto w-full max-w-6xl px-6">
    <div class="max-w-3xl">
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        They loved dinner.<br />
        <span class="text-muted-foreground">Then they forgot you.</span>
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        Most first-time guests never come back — not because the food failed them, but because
        nothing invited them back. Their next night out goes to whoever turns up in their feed.
        Three gaps do all of that damage, and each one has an answer.
      </p>
    </div>

    <!-- Ruled rows rather than a card grid: three related claims read as a
         single argument down the page, and cards would cut them into three
         unrelated boxes. -->
    <div class="mt-14 border-t sm:mt-16">
      {#each gaps as { title, copy, answer }, i (title)}
        <div
          use:reveal={i * 90}
          class="grid items-baseline gap-x-8 gap-y-3 border-b py-8 sm:py-10 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,17rem)]"
        >
          <h3 class="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h3>

          <p class="leading-relaxed text-pretty text-muted-foreground">{copy}</p>

          <p
            class="self-center border-t border-primary-ink/25 pt-3 text-sm leading-snug font-medium text-pretty text-primary-ink lg:justify-self-end"
          >
            {answer}
          </p>
        </div>
      {/each}
    </div>
  </div>
</section>
