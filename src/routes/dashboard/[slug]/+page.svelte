<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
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

<div class="mx-auto w-full max-w-6xl px-4 pb-14 sm:px-6 sm:pb-20">
  <!-- The restaurant is named in the layout's header band; what belongs here
       is the one thing that changes what this page means. A pause is stated
       twice on purpose — as a status up there, as its consequence down here —
       because "paused" beside the name does not say that the numbers below
       have stopped moving. -->
  {#if data.paused}
    <Alert.Root class="mt-7 rounded-xl">
      <CirclePauseIcon />
      <Alert.Title>Automated messages are paused</Alert.Title>
      <Alert.Description>
        Nothing is going out: no welcome offers, no reminders, no birthday treats. Your signup page
        is still live and still collecting VIPs, so signups below keep climbing while clicks will
        not.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <Results stats={data.stats} activity={data.activity} />

  <!--
    The two printed things, side by side: the card an owner puts on a table and
    the code it is made from. Download only, because the card is designed
    outside the app and uploaded by an admin.
  -->
  <div class="mt-4 grid gap-4 lg:grid-cols-2">
    <Card.Root class="h-full gap-0 ring-0 shadow-hard">
      <Card.Content
        class="grid grid-cols-[6rem_minmax(0,1fr)] gap-5 sm:grid-cols-[7.5rem_minmax(0,1fr)]"
      >
        <!--
          The sheet's shape, not its artwork. A PDF cannot be rendered here (no
          PDF library runs on workerd, the constraint the whole feature is built
          around), and a mocked-up front would be a picture of a card nobody
          designed. Half-Letter is 5.5 × 8.5in, which is the aspect ratio drawn.
        -->
        <div
          class="flex aspect-[5.5/8.5] flex-col items-center justify-center gap-2 self-start rounded-[0.875rem] border-2 border-dashed border-border"
          aria-hidden="true"
        >
          <FileTextIcon class="size-6 text-muted-foreground" />
          <span class="text-[0.65rem] font-medium text-muted-foreground">5.5 × 8.5 in</span>
        </div>

        <div class="flex min-w-0 flex-col items-start gap-2.5">
          <h2 class="text-lg font-bold">Printable table card</h2>
          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            {#if data.card.ready}
              The card your guests scan. Reprint it whenever one goes missing or gets stained; the
              code on it never changes. Print it at half-Letter, or hand the file to a print shop.
            {:else}
              We design one for each restaurant: a half-Letter card for the table, carrying your
              signup code and your welcome offer. Yours isn't ready yet.
            {/if}
          </p>

          {#if data.card.ready}
            <Button
              href="/dashboard/{data.slug}/qr/pdf"
              download
              variant="cta-inverse"
              size="cta-sm"
              class="text-background dark:text-background"
            >
              <DownloadIcon />
              Download card PDF
            </Button>
            <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
              {#if data.card.madeAt}
                Made {day.format(new Date(data.card.madeAt))}.
              {/if}
              Want a new offer or a different look on it? Ask us and we'll make a new one.
            </p>
          {:else}
            <!-- No upload slot on purpose: an owner has nothing to upload, and
                 offering one would promise a design step that happens outside
                 the app. Asking us is the real next action. -->
            <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
              Ask us and we'll design one. The QR code beside this works on anything you print in
              the meantime.
            </p>
          {/if}
        </div>
      </Card.Content>
    </Card.Root>

    <Card.Root class="h-full gap-0 ring-0 shadow-hard">
      <Card.Content
        class="grid grid-cols-[6rem_minmax(0,1fr)] gap-5 sm:grid-cols-[7.5rem_minmax(0,1fr)]"
      >
        <!-- White backing, whatever the theme: the code is pinned dark-on-white
             and many scanners reject an inverted one. -->
        <div class="self-start rounded-[0.875rem] bg-white p-2.5 [&_svg]:block [&_svg]:size-full">
          {@html data.qrSvg}
        </div>

        <div class="flex min-w-0 flex-col items-start gap-2.5">
          <h2 class="text-lg font-bold">Your signup code</h2>
          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            Guests scan this to join your VIP club. It points at your signup page and never changes,
            so a code printed today keeps working.
          </p>

          <p
            class="max-w-full truncate rounded-[0.625rem] bg-muted px-2.5 py-1.5 font-mono text-xs text-muted-foreground"
            title={data.signupUrl}
          >
            {data.signupUrl}
          </p>

          <Button
            href="/dashboard/{data.slug}/qr"
            download
            variant="outline"
            size="cta-sm"
            class="rounded-[0.875rem] border-2 font-bold"
          >
            <DownloadIcon />
            Download PNG
          </Button>

          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            A large, print-ready image. Need a vector file for a sign printer? Ask us.
          </p>
        </div>
      </Card.Content>
    </Card.Root>
  </div>
</div>
