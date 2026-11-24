<script lang="ts">
  import ProfileMock from './profile-mock.svelte';
  import ReportMock from './report-mock.svelte';

  const items = [
    {
      title: 'A finished website',
      copy: 'Written, designed and published for your practice: who you are, what you treat, where to find you and how to call.'
    },
    {
      title: 'Google profile and listings kept current',
      copy: 'Your name, address, phone and hours, the same everywhere a patient looks, and updated when they change.'
    },
    {
      title: 'A monthly report',
      copy: 'One page each month on what we updated and how many people found you.'
    }
  ];
</script>

<!--
  The three things as a ruled list, beside the two that go on after opening
  day: the profile and the report. The site itself is the hero's drawing. The
  two cards sit side by side only where the panel has the width for both.
-->
<section id="what-you-get" class="px-4 py-20 sm:px-6 sm:py-28 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start lg:gap-16"
  >
    <div class="flex flex-col gap-10">
      <h2
        class="text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-balance"
      >
        What you get.
      </h2>
      <ul class="flex flex-col">
        {#each items as { title, copy } (title)}
          <li class="flex flex-col gap-2 border-t py-6 last:pb-0">
            <h3 class="text-xl leading-snug font-semibold tracking-tight text-balance">{title}</h3>
            <p class="max-w-[46ch] leading-relaxed text-pretty text-muted-foreground">{copy}</p>
          </li>
        {/each}
      </ul>
    </div>

    <div class="@container flex flex-col gap-3">
      <div
        class="grid gap-4 rounded-4xl bg-accent p-4 sm:p-8 @[35rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] @[35rem]:items-start"
      >
        <ProfileMock />
        <ReportMock class="@[35rem]:mt-16" />
      </div>
      <p class="px-1 text-sm text-muted-foreground">A sample practice.</p>
    </div>
  </div>
</section>
