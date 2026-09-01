<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import Results from '$lib/components/dashboard/results.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // The restaurant's zone, like every other date on this page: an owner
  // checking in from another timezone should still read their own calendar.
  let day = $derived(
    zonedDateFormat(data.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );
</script>

<Seo title="Your results" description="How your VIP club is performing." noindex />

<div class="mx-auto w-full max-w-5xl px-4 pb-14 sm:pb-20">
  <!-- The restaurant is named in the layout's header band; what belongs here
       is the one thing that changes what this page means. A pause is stated
       twice on purpose — as a status up there, as its consequence down here —
       because "paused" beside the name does not say that the numbers below
       have stopped moving. -->
  {#if data.paused}
    <Alert.Root class="mt-8">
      <CirclePauseIcon />
      <Alert.Title>Automated messages are paused</Alert.Title>
      <Alert.Description>
        Nothing is going out — no welcome offers, no reminders, no birthday treats. Your signup page
        is still live and still collecting VIPs, so signups below keep climbing while clicks will
        not.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <Results stats={data.stats} />

  <!--
    The printable card leads, and the QR code follows: the card is the thing an
    owner puts on a table, and the code is the ingredient it is made from — the
    same order the admin page states for the same reason.

    Download only. The card is designed outside the app and uploaded by an
    admin (decisions.md §41), so an owner has nothing to upload and no way to
    replace one; what they were missing was the finished file, which they had
    to ask us for every time a card got spilled on.
  -->
  <div use:reveal class="mt-4">
    <Card.Root class="gap-0 py-0">
      <div class="grid sm:grid-cols-[auto_minmax(0,1fr)]">
        <div
          class="relative flex items-center justify-center overflow-hidden bg-primary/10 p-6 sm:w-52"
        >
          <div
            class="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-size-[22px_22px] opacity-70"
            aria-hidden="true"
          ></div>
          <!--
            The sheet's shape, not its artwork. A PDF cannot be rendered here
            (no PDF library runs on workerd — the constraint the whole feature
            is built around), and a mocked-up front would be a picture of a
            card nobody designed. Half-Letter is 5.5 × 8.5in, which is the
            aspect ratio drawn, and the label says so.
          -->
          <div
            class="relative flex h-40 w-[6.5rem] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-primary-ink/30 bg-card shadow-sm"
            aria-hidden="true"
          >
            <FileTextIcon class="size-7 text-primary-ink" />
            <span class="text-[0.65rem] font-medium text-muted-foreground">5.5 × 8.5 in</span>
          </div>
        </div>

        <div class="flex flex-col items-start gap-4 p-6">
          <div>
            <h2 class="font-display text-xl font-semibold tracking-tight">Printable table card</h2>
            <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
              {#if data.card.ready}
                Your card, made for you and kept here so you can reprint it whenever one gets
                spilled on. It carries your signup code, your welcome offer and your name — print it
                at half-Letter, or hand the file to a print shop.
              {:else}
                We design one for each restaurant: a half-Letter card for the table, carrying your
                signup code and your welcome offer. Yours isn't ready yet.
              {/if}
            </p>
          </div>

          {#if data.card.ready}
            <Button href="/dashboard/{data.slug}/qr/pdf" download>
              <DownloadIcon />
              Download card PDF
            </Button>
            <p class="text-xs text-muted-foreground">
              {#if data.card.madeAt}
                Made {day.format(new Date(data.card.madeAt))}.
              {/if}
              Want it changed — a new offer, a different look? Ask us and we'll make a new one.
            </p>
          {:else}
            <!-- No upload slot on purpose: an owner has nothing to upload, and
                 offering one would promise a design step that happens outside
                 the app. Asking us is the real next action. -->
            <p class="text-xs text-muted-foreground">
              Ask us and we'll design one. The QR code below works on anything you print in the
              meantime.
            </p>
          {/if}
        </div>
      </div>
    </Card.Root>
  </div>

  <!--
    The code sits on its own tinted panel at printable size, beside what to do
    with it. It used to be a 128px thumbnail in a row of body text. The panel
    is pinned to the same width as the card's above it — the two stack, and two
    tinted columns of different widths read as a mistake.
  -->
  <div use:reveal class="mt-4">
    <Card.Root class="gap-0 py-0">
      <div class="grid sm:grid-cols-[auto_minmax(0,1fr)]">
        <div
          class="relative flex items-center justify-center overflow-hidden bg-primary/10 p-6 sm:w-52"
        >
          <div
            class="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-size-[22px_22px] opacity-70"
            aria-hidden="true"
          ></div>
          <!-- White backing, whatever the theme: the code is pinned dark-on-white
               and many scanners reject an inverted one. -->
          <div
            class="relative w-40 rounded-2xl bg-white p-4 shadow-lg ring-1 shadow-foreground/10 ring-foreground/10 [&_svg]:size-full"
          >
            {@html data.qrSvg}
          </div>
        </div>

        <div class="flex flex-col items-start gap-4 p-6">
          <div>
            <h2 class="font-display text-xl font-semibold tracking-tight">Your signup code</h2>
            <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
              Guests scan this to join your VIP club. It points at your signup page and never
              changes, so a code printed today keeps working — put it on the table, the counter, the
              window, a post.
            </p>
          </div>

          <p
            class="max-w-full truncate rounded-lg bg-muted px-3 py-1.5 font-mono text-xs text-muted-foreground"
            title={data.signupUrl}
          >
            {data.signupUrl}
          </p>

          <Button href="/dashboard/{data.slug}/qr" download variant="outline" size="sm">
            <DownloadIcon />
            Download PNG
          </Button>

          <p class="text-xs text-muted-foreground">
            A large, print-ready image. Need a vector file for a sign printer? Ask us.
          </p>
        </div>
      </div>
    </Card.Root>
  </div>
</div>
