<script lang="ts">
  import Logo from '#lib/assets/logo.svelte';

  // What we do, set as the lines of one printed service sheet.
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
    }
  ];

  // The stub below the perforation: the part the owner tears off and keeps.
  // Reconcile against the handbook's "What an owner can change" before editing.
  const yours = {
    title: 'The parts that stay yours',
    copy: 'The offers, up to five. Your ordering link, your logo and the ink colour your guests see.'
  };

  const TITLE = 'text-[1.375rem] leading-[1.05] font-bold tracking-tight text-balance';
  const COPY = 'leading-relaxed text-pretty text-muted-foreground';
</script>

<!--
  "We run it", as one printed object rather than four equal tiles: a service
  sheet with the contact form's fake header row, dashed rules between the lines,
  and a tear-off stub for the parts the owner keeps. The notches are the page's
  own ground showing through, so they follow the theme; the tile keeps the one
  hard drop on the light ground and none in the dark.
-->
<section id="included" class="px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-8">
    <div class="grid items-end gap-6 lg:grid-cols-2 lg:gap-12">
      <h2 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.88] text-balance">
        We run it. You run the restaurant.
      </h2>
      <p class="max-w-[42ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Nobody signs themselves up here. We set the account up, set it running and keep it running.
      </p>
    </div>

    <div class="rounded-3xl bg-card text-card-foreground shadow-hard">
      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b-2 border-dashed border-border px-5 pt-5 pb-4 text-caption font-bold tracking-[0.14em] text-muted-foreground uppercase sm:px-8"
      >
        <p class="flex items-center gap-2 text-foreground">
          <span class="flex" aria-hidden="true"><Logo class="size-6 translate-y-px" /></span>
          Service sheet
        </p>
        <p>Included in every account</p>
      </div>

      <!-- Three columns of the sheet from `lg`, ruled apart; one under the other below. -->
      <ul class="grid lg:grid-cols-3">
        {#each included as { title, copy }, i (title)}
          <li
            class={[
              'flex flex-col gap-2 px-5 py-6 sm:px-8 lg:gap-3 lg:py-8',
              i > 0 && 'border-t border-dashed border-border lg:border-t-0 lg:border-l'
            ]}
          >
            <h3 class={TITLE}>{title}</h3>
            <p class={COPY}>{copy}</p>
          </li>
        {/each}
      </ul>

      <!-- The perforation, as the gift ticket draws it (guest/ticket.svelte): a
           22px notch punched at each end and dashes in the ink at 30%, stopping
           5px short of each notch. -->
      <div class="relative" aria-hidden="true">
        <span
          class="absolute top-0 -left-[11px] size-[22px] -translate-y-1/2 rounded-full bg-background"
        ></span>
        <span
          class="absolute inset-x-4 top-0 -translate-y-1/2 border-t-2 border-dashed border-[color-mix(in_oklab,var(--foreground)_30%,transparent)]"
        ></span>
        <span
          class="absolute top-0 -right-[11px] size-[22px] -translate-y-1/2 rounded-full bg-background"
        ></span>
      </div>

      <!-- On the sheet's column lines: the title under the first, the copy under the rest. -->
      <div class="grid gap-2 px-5 py-6 sm:px-8 lg:grid-cols-3 lg:items-baseline lg:gap-0 lg:px-0">
        <h3 class={[TITLE, 'lg:px-8']}>{yours.title}</h3>
        <p class={[COPY, 'lg:col-span-2 lg:px-8']}>{yours.copy}</p>
      </div>
    </div>
  </div>
</section>
