<script lang="ts">
  const audiences = [
    {
      title: 'You have just registered',
      copy: 'The practice has a name and an address, and not much online yet.'
    },
    {
      title: 'You are about to open',
      copy: 'The date is set and the website is still a draft.'
    }
  ];
</script>

<!--
  The problem in the practice's own words, on the page's one field of the brand
  blue, with the two moments it belongs to ruled off beneath. Navy on the blue
  throughout, at 80% for the supporting lines (5.5:1): grey would wash out on it.
-->
<section class="px-4 sm:px-6 lg:px-10">
  <div
    class="mx-auto flex w-full max-w-7xl flex-col gap-12 rounded-4xl bg-primary px-6 py-12 text-primary-foreground sm:px-10 sm:py-16 lg:gap-16 lg:px-16 lg:py-20"
  >
    <div class="flex max-w-3xl flex-col gap-5">
      <h2
        class="text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-balance"
      >
        Your site is not finished, and you open in a few weeks.
      </h2>
      <p class="max-w-[50ch] text-lg leading-relaxed text-pretty text-primary-foreground/80">
        Opening a practice is a long list, and the website keeps slipping down it. We take it off
        the list.
      </p>
    </div>

    <dl class="grid gap-x-12 gap-y-8 sm:grid-cols-2">
      {#each audiences as { title, copy } (title)}
        <div class="flex flex-col gap-2 border-t-2 border-primary-foreground pt-5">
          <dt class="text-xl leading-snug font-semibold tracking-tight">{title}</dt>
          <dd class="max-w-[40ch] leading-relaxed text-pretty text-primary-foreground/80">
            {copy}
          </dd>
        </div>
      {/each}
    </dl>
  </div>
</section>
