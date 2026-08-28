<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import UserIcon from '@lucide/svelte/icons/user';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';

  const roles = [
    { icon: UserIcon, label: 'Guest', copy: 'sign up & get the offer' },
    { icon: ScanLineIcon, label: 'The link', copy: 'order like a returning guest' },
    { icon: ChartColumnIcon, label: 'Owner', copy: 'watch it hit the dashboard' }
  ];
</script>

<section class="px-4 pb-24 sm:px-6 sm:pb-32">
  <div
    use:reveal
    class="relative mx-auto max-w-6xl overflow-hidden rounded-[2.5rem] bg-primary px-6 py-16 text-primary-foreground sm:px-12 sm:py-24"
  >
    <!-- decorative rings -->
    <div class="pointer-events-none absolute inset-0" aria-hidden="true">
      <div
        class="absolute -top-24 -left-24 size-96 rounded-full border border-primary-foreground/15"
      ></div>
      <div
        class="absolute -top-10 -left-10 size-64 rounded-full border border-primary-foreground/10"
      ></div>
      <div
        class="absolute -right-32 -bottom-40 size-112 rounded-full border border-primary-foreground/15"
      ></div>
      <div
        class="absolute -right-16 -bottom-24 size-80 rounded-full border border-primary-foreground/10"
      ></div>
    </div>

    <div class="relative mx-auto flex max-w-2xl flex-col items-center text-center">
      <p class="text-sm font-semibold tracking-[0.2em] uppercase opacity-80">The live demo</p>
      <h2
        class="mt-4 font-display text-[clamp(2.4rem,6vw,4.2rem)] leading-[1.02] font-semibold tracking-tight text-balance"
      >
        Play both sides.
      </h2>
      <p class="mt-6 max-w-xl text-lg leading-relaxed text-pretty opacity-85">
        Sign up as a guest, use your own tracked ordering link, and watch the click land on the
        owner's dashboard. Real emails, real texts — about three minutes, no sales call.
      </p>

      <div class="mt-10 grid w-full gap-3 sm:grid-cols-3">
        {#each roles as { icon: Icon, label, copy }, i (label)}
          <div
            class="flex flex-col items-center gap-2 rounded-2xl border border-primary-foreground/20 bg-primary-foreground/8 px-4 py-5 backdrop-blur-sm"
          >
            <Icon class="size-5 opacity-90" />
            <p class="font-semibold">
              <span class="mr-1.5 font-display italic opacity-70">{i + 1}.</span>{label}
            </p>
            <p class="text-xs leading-snug opacity-75">{copy}</p>
          </div>
        {/each}
      </div>

      <a
        href="/demo"
        class="group mt-10 inline-flex h-13 items-center gap-2 rounded-full bg-primary-foreground px-7 text-base font-semibold text-primary shadow-xl shadow-black/15 transition-all hover:-translate-y-0.5 hover:shadow-2xl"
      >
        Try the live demo
        <ArrowRightIcon class="size-4.5 transition-transform group-hover:translate-x-1" />
      </a>
      <p class="mt-4 text-sm opacity-70">
        Free to try &middot; run a restaurant? Tell us in the demo and we'll reach out.
      </p>
    </div>
  </div>
</section>
