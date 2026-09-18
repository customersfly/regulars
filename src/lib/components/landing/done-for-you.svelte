<script lang="ts">
  const included = [
    {
      title: 'Your signup page, code and table cards',
      copy: 'Built, printed and handed over. The address behind the code never changes.'
    },
    {
      title: 'Every message written, sent and watched',
      copy: 'Welcome, nudge, review request, birthdays and any one-off. A failed send lands on our worklist, not yours.'
    },
    {
      title: 'Nothing to install',
      copy: 'No hardware, no POS integration, no training day. Your promo code, honoured by your own till.'
    },
    {
      // Reconcile against the handbook's "What an owner can change" before editing.
      title: 'The parts that stay yours',
      copy: 'The offers, up to five. Your ordering link, your logo and the ink colour your guests see.'
    }
  ];
</script>

<section id="included" class="scroll-mt-24 px-4 pb-16 sm:px-6 sm:pb-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-8">
    <div class="grid items-end gap-6 lg:grid-cols-2 lg:gap-12">
      <h2 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.88] text-balance">
        We run it. You run the restaurant.
      </h2>
      <p class="max-w-[42ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Nobody signs themselves up here. We set the account up, set it running and keep it running.
      </p>
    </div>

    <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {#each included as { title, copy } (title)}
        <li class="flex flex-col gap-2 rounded-3xl bg-card p-6 shadow-hard">
          <h3 class="text-[1.375rem] leading-[1.05] font-bold tracking-tight">{title}</h3>
          <p class="text-[0.9375rem] leading-relaxed text-pretty text-muted-foreground">{copy}</p>
        </li>
      {/each}
    </ul>
  </div>
</section>
