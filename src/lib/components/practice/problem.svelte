<script lang="ts">
  import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
  import FileCheckIcon from '@lucide/svelte/icons/file-check';

  const audiences = [
    {
      icon: FileCheckIcon,
      title: 'You just registered the practice',
      copy: 'The name and the address exist. Online, there is not much to find yet.'
    },
    {
      icon: CalendarClockIcon,
      title: 'You are about to open',
      copy: 'The date is set, the site is a draft and the list of things to finish keeps growing.'
    }
  ];
</script>

<!-- The problem in the practice's own words, and the two moments it belongs to. -->
<section class="px-4 sm:px-6 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl gap-10 rounded-4xl bg-secondary px-6 py-12 sm:px-10 sm:py-14 lg:grid-cols-2 lg:items-center lg:gap-16 lg:px-16 lg:py-16"
  >
    <div class="flex flex-col gap-5">
      <h2
        class="text-[clamp(2rem,4.2vw,3rem)] leading-[1.1] font-semibold tracking-tight text-balance"
      >
        Your site is not finished, and you open in a few weeks.
      </h2>
      <p class="max-w-[46ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Opening a practice is a long list, and the website keeps slipping to the bottom of it. We
        take it off the list.
      </p>
    </div>

    <ul class="flex flex-col gap-4">
      {#each audiences as { icon: Icon, title, copy } (title)}
        <li class="flex gap-4 rounded-3xl bg-card p-5 text-card-foreground sm:p-6">
          <span
            class="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent text-primary-ink"
            aria-hidden="true"
          >
            <Icon class="size-5" />
          </span>
          <div class="flex flex-col gap-1">
            <h3 class="text-lg leading-snug font-semibold">{title}</h3>
            <p class="leading-relaxed text-pretty text-muted-foreground">{copy}</p>
          </div>
        </li>
      {/each}
    </ul>
  </div>
</section>
