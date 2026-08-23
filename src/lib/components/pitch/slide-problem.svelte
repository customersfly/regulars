<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  const gaps = [
    {
      number: '01',
      title: 'No hook',
      copy: 'People walk past your window and order from an app. Nothing ever puts a reason to try you in front of them — and when they do come, they belong to the app, not to you.'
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

<div class="mx-auto w-full max-w-6xl px-6 py-16">
  <div class="mx-auto max-w-3xl text-center">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      The problem
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      They walk right past.<br />
      <span class="text-muted-foreground">The ones who come in forget you.</span>
    </h2>
    <p
      use:reveal={160}
      class="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground"
    >
      Thousands of people pass your door every week and most never come in. Of those who do,
      most never come back — not because the food failed them, but because nothing invited
      them.
    </p>
  </div>

  <div class="mt-12 grid gap-5 sm:grid-cols-3">
    {#each gaps as { number, title, copy }, i (number)}
      <div use:reveal={240 + i * 100} class="rounded-3xl border bg-card p-7">
        <p class="font-display text-5xl font-semibold text-primary-ink/40">{number}</p>
        <h3 class="mt-5 font-display text-2xl font-semibold tracking-tight">{title}</h3>
        <p class="mt-2.5 leading-relaxed text-muted-foreground">{copy}</p>
      </div>
    {/each}
  </div>
</div>
