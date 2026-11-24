<script lang="ts">
  // In the order a practice lives it. `open` marks what comes after opening day:
  // the line is dashed up to it and solid from there.
  const steps = [
    {
      when: 'Before you open',
      title: 'Tell us about the practice',
      copy: 'One conversation about the practice, your patients and your opening date.',
      open: false
    },
    {
      when: 'While you get ready',
      title: 'We build it',
      copy: 'We write and build the site, and set up your Google profile and listings. You read it before it goes live.',
      open: false
    },
    {
      when: 'From opening day',
      title: 'We keep it current',
      copy: 'Hours, people and details change. We update them and send your report each month.',
      open: true
    }
  ];
</script>

<!--
  A timeline: each step hangs from a line that runs toward opening day and past
  it, with its moment written on the line beside its dot. The line goes across
  from `lg` and down the side below, where the steps stack.
-->
<section id="how-it-works" class="px-4 pb-20 sm:px-6 sm:pb-28 lg:px-10">
  <div class="mx-auto flex w-full max-w-6xl flex-col gap-12">
    <h2
      class="text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-balance"
    >
      How it works.
    </h2>

    <ol class="grid lg:grid-cols-3">
      {#each steps as { when, title, copy, open } (when)}
        <li
          class={[
            'relative flex flex-col gap-3 border-l-2 pb-10 pl-6 last:pb-0 lg:border-t-2 lg:border-l-0 lg:pt-9 lg:pr-10 lg:pb-0 lg:pl-0',
            open ? 'border-primary-ink' : 'border-dashed border-input'
          ]}
        >
          <span
            class="absolute top-0 -left-[7px] size-3 rounded-full bg-primary-ink lg:-top-[7px] lg:left-0"
            aria-hidden="true"
          ></span>
          <p
            class="text-small leading-none font-semibold text-primary-ink lg:absolute lg:-top-2 lg:left-5 lg:bg-background lg:px-2"
          >
            {when}
          </p>
          <h3 class="text-2xl leading-snug font-semibold tracking-tight">{title}</h3>
          <p class="max-w-[42ch] leading-relaxed text-pretty text-muted-foreground">{copy}</p>
        </li>
      {/each}
    </ol>
  </div>
</section>
