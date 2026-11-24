<script lang="ts">
  import ProfileMock from './profile-mock.svelte';
  import ReportMock from './report-mock.svelte';
  import SiteMock from './site-mock.svelte';
</script>

<!--
  The three things, each under a crop of its own drawing. A well is a fixed
  height and clips what it holds, so the site runs off its corner like a
  screenshot would and the two cards sit whole in the middle of theirs.
-->
{#snippet item(title: string, copy: string)}
  <div class="flex flex-col gap-2 px-1">
    <h3 class="text-xl leading-snug font-semibold tracking-tight">{title}</h3>
    <p class="leading-relaxed text-pretty text-muted-foreground">{copy}</p>
  </div>
{/snippet}

<section id="what-you-get" class="px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-10">
    <div class="flex max-w-2xl flex-col gap-4">
      <h2
        class="text-[clamp(2rem,4.2vw,3rem)] leading-[1.1] font-semibold tracking-tight text-balance"
      >
        What you get.
      </h2>
      <p class="text-lg leading-relaxed text-pretty text-muted-foreground">
        Three things, done for you and looked after once you are open.
      </p>
    </div>

    <ul class="grid gap-x-6 gap-y-10 lg:grid-cols-3">
      <li class="flex min-w-0 flex-col gap-5">
        <div class="h-60 overflow-hidden rounded-3xl bg-accent pt-6 pl-6">
          <SiteMock class="w-[30rem] rounded-br-none" />
        </div>
        {@render item(
          'A finished website',
          'Written, designed and published for your practice: who you are, what you treat, where to find you and how to call.'
        )}
      </li>
      <li class="flex min-w-0 flex-col gap-5">
        <div class="grid h-60 place-items-center overflow-hidden rounded-3xl bg-accent p-6">
          <ProfileMock class="w-full max-w-64" />
        </div>
        {@render item(
          'Google profile and listings kept current',
          'Your name, address, phone and hours, the same everywhere a patient looks. When something changes, we change it.'
        )}
      </li>
      <li class="flex min-w-0 flex-col gap-5">
        <div class="grid h-60 place-items-center overflow-hidden rounded-3xl bg-accent p-6">
          <ReportMock class="w-full max-w-56" />
        </div>
        {@render item(
          'A monthly report',
          'One page each month: what we updated and how people found you.'
        )}
      </li>
    </ul>

    <p class="text-sm text-muted-foreground">Drawn from a sample practice, not a client’s.</p>
  </div>
</section>
