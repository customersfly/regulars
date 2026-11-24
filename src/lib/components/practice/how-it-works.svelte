<script lang="ts">
  // In the order a practice lives it: each step is named for when it happens.
  const steps = [
    {
      n: '01',
      when: 'Before you open',
      title: 'Tell us about the practice',
      copy: 'One conversation: who you are, what you treat and when you open.'
    },
    {
      n: '02',
      when: 'While you get ready',
      title: 'We build it',
      copy: 'We write and build the site, and set up your Google profile and listings. You read it before it goes live.'
    },
    {
      n: '03',
      when: 'Every month after',
      title: 'We keep it current',
      copy: 'Hours, people and details change. We update them and send your report each month.'
    }
  ];
</script>

<section id="how-it-works" class="px-4 pb-16 sm:px-6 sm:pb-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-10">
    <div class="flex max-w-2xl flex-col gap-4">
      <h2
        class="text-[clamp(2rem,4.2vw,3rem)] leading-[1.1] font-semibold tracking-tight text-balance"
      >
        How it works.
      </h2>
      <p class="text-lg leading-relaxed text-pretty text-muted-foreground">
        Three steps, and only the first one needs you.
      </p>
    </div>

    <ol class="grid gap-4 lg:grid-cols-3">
      {#each steps as { n, when, title, copy } (n)}
        <li class="flex flex-col gap-8 rounded-3xl border bg-card p-6 text-card-foreground sm:p-8">
          <div class="flex items-center justify-between gap-4">
            <p
              class="text-5xl leading-none font-semibold tracking-tight text-primary-ink tabular-nums"
              aria-hidden="true"
            >
              {n}
            </p>
            <p class="rounded-full bg-accent px-3 py-1.5 text-caption font-semibold">{when}</p>
          </div>
          <div class="flex flex-col gap-2">
            <h3 class="text-xl leading-snug font-semibold tracking-tight">{title}</h3>
            <p class="leading-relaxed text-pretty text-muted-foreground">{copy}</p>
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>
