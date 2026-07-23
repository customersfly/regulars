<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  const gaps = [
    {
      number: '01',
      title: 'No list',
      copy: 'Your guests belong to the delivery apps and the algorithm. When they leave, you have no way to reach them again.'
    },
    {
      number: '02',
      title: 'No reason',
      copy: 'People rarely come back on memory alone. A good offer at the right moment is what turns "we should go back" into a booking.'
    },
    {
      number: '03',
      title: 'No proof',
      copy: 'Marketing money disappears into likes and impressions. You deserve to see the visits and dollars it actually produced.'
    }
  ];
</script>

<section class="relative py-24 sm:py-32">
  <div class="mx-auto w-full max-w-6xl px-6">
    <div class="mx-auto max-w-3xl text-center">
      <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
        The problem
      </p>
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        They loved dinner.<br />
        <span class="text-muted-foreground">Then they forgot you.</span>
      </h2>
      <p
        use:reveal={160}
        class="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground"
      >
        Most first-time guests never come back — not because the food failed them, but because
        nothing invited them back. Their next night out goes to whoever shows up in their feed.
        CustomersFly makes sure that's you.
      </p>
    </div>

    <div class="mt-16 grid gap-5 sm:grid-cols-3">
      {#each gaps as { number, title, copy }, i (number)}
        <div
          use:reveal={i * 100}
          class="group relative overflow-hidden rounded-3xl border bg-card p-7 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-foreground/5"
        >
          <p
            class="font-display text-5xl font-semibold text-border transition-colors duration-300 group-hover:text-primary-ink/40"
          >
            {number}
          </p>
          <h3 class="mt-5 font-display text-2xl font-semibold tracking-tight">{title}</h3>
          <p class="mt-2.5 leading-relaxed text-muted-foreground">{copy}</p>
        </div>
      {/each}
    </div>
  </div>
</section>
