<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import UserIcon from '@lucide/svelte/icons/user';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';

  const roles = [
    { icon: UserIcon, label: 'Guest', copy: 'sign up and get the offer' },
    { icon: ScanLineIcon, label: 'The link', copy: 'order like a returning guest' },
    { icon: ChartColumnIcon, label: 'Owner', copy: 'watch the click land' }
  ];
</script>

<section class="px-4 pb-24 sm:px-6 sm:pb-32">
  <!--
    A ticket, torn along its stub. The notch circles are painted in the page
    background and hung half outside the panel; the panel's `overflow-hidden`
    clips each one to the half that lands inside, which is what cuts the hole.
    They are drawn only from `lg`, where the seam is the vertical rule at a
    known offset — below that the stub sits under the body and the dashed rule
    alone carries the idea.
  -->
  <div
    use:reveal
    class="grain relative mx-auto flex max-w-6xl flex-col overflow-hidden rounded-[2.5rem] bg-primary text-primary-foreground lg:flex-row"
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
    </div>

    <div
      class="absolute top-0 right-80 z-10 hidden size-7 translate-x-1/2 -translate-y-1/2 rounded-full bg-background lg:block"
      aria-hidden="true"
    ></div>
    <div
      class="absolute right-80 bottom-0 z-10 hidden size-7 translate-x-1/2 translate-y-1/2 rounded-full bg-background lg:block"
      aria-hidden="true"
    ></div>

    <div class="relative flex-1 px-6 py-14 sm:px-12 sm:py-20 lg:py-24 lg:pl-16">
      <p class="text-sm font-semibold tracking-[0.2em] uppercase opacity-80">The live demo</p>
      <h2
        class="mt-4 max-w-2xl font-display text-[clamp(2.4rem,6vw,4.2rem)] leading-[1.02] font-semibold tracking-tight text-balance"
      >
        Play both sides.
      </h2>
      <p class="mt-6 max-w-xl text-lg leading-relaxed text-pretty opacity-85">
        Sign up as a guest at a restaurant that does not exist, use your own tracked ordering link,
        and watch the tap land on the owner's dashboard. About three minutes, and nobody calls you.
      </p>

      <div class="mt-10 flex flex-wrap items-center gap-x-3 gap-y-4">
        <a
          href="/demo"
          class="group inline-flex h-13 items-center gap-2.5 rounded-full bg-primary-foreground pr-2 pl-7 text-base font-semibold text-primary shadow-xl shadow-black/15 transition-all hover:-translate-y-0.5 hover:shadow-2xl"
        >
          Try the live demo
          <span
            class="flex size-9 items-center justify-center rounded-full bg-primary/15 transition-transform duration-300 group-hover:translate-x-0.5"
          >
            <ArrowRightIcon class="size-4" />
          </span>
        </a>
        <!-- The other door out of the page: someone who has read this far and
             would rather ask a question than click through a demo has nowhere
             else on the landing page to go. -->
        <a
          href="/contact"
          class="inline-flex h-13 items-center rounded-full border border-primary-foreground/35 px-7 text-base font-semibold transition-colors hover:bg-primary-foreground/10"
        >
          Talk to us instead
        </a>
      </div>

      <p class="mt-5 max-w-lg text-sm leading-relaxed opacity-70">
        The email and the text really are sent, to the address and number you enter. Run a
        restaurant? Say so in the demo and we'll get back to you.
      </p>
    </div>

    <div
      class="relative flex flex-col justify-center border-t border-dashed border-primary-foreground/35 px-6 py-10 sm:px-12 lg:w-80 lg:shrink-0 lg:border-t-0 lg:border-l lg:px-10 lg:py-24"
    >
      <p class="text-[0.7rem] font-semibold tracking-[0.22em] uppercase opacity-70">
        Admits one, three roles
      </p>
      <ol class="mt-6 flex flex-col gap-6 max-sm:gap-5 sm:max-lg:flex-row sm:max-lg:gap-8">
        {#each roles as { icon: Icon, label, copy }, i (label)}
          <li class="flex items-start gap-3.5 sm:max-lg:flex-1">
            <span
              class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-primary-foreground/25 bg-primary-foreground/10"
            >
              <Icon class="size-4 opacity-90" />
            </span>
            <div>
              <p class="font-semibold">
                <span class="mr-1.5 font-display italic opacity-60">{i + 1}.</span>{label}
              </p>
              <p class="mt-0.5 text-sm leading-snug opacity-75">{copy}</p>
            </div>
          </li>
        {/each}
      </ol>
    </div>
  </div>
</section>
