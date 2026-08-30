<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import Results from '$lib/components/dashboard/results.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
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
        Nothing is going out — no welcome offers, no reminders, no birthday treats. Your signup
        page is still live and still collecting VIPs, so signups below keep climbing while clicks
        will not.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <Results stats={data.stats} />

  <!--
    The QR code is the only thing on this page an owner can act on today, so it
    is given the weight of a thing rather than the weight of a form field: the
    code sits on its own tinted panel at printable size, beside what to do with
    it. It used to be a 128px thumbnail in a row of body text.
  -->
  <div use:reveal class="mt-4">
    <Card.Root class="gap-0 py-0">
      <div class="grid sm:grid-cols-[auto_minmax(0,1fr)]">
        <div class="relative flex items-center justify-center overflow-hidden bg-primary/10 p-6">
          <div
            class="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-size-[22px_22px] opacity-70"
            aria-hidden="true"
          ></div>
          <!-- White backing, whatever the theme: the code is pinned dark-on-white
               and many scanners reject an inverted one. -->
          <div
            class="relative w-40 rounded-2xl bg-white p-4 shadow-lg shadow-foreground/10 ring-1 ring-foreground/10 [&_svg]:size-full"
          >
            {@html data.qrSvg}
          </div>
        </div>

        <div class="flex flex-col items-start gap-4 p-6">
          <div>
            <h2 class="font-display text-xl font-semibold tracking-tight">Your signup code</h2>
            <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
              Guests scan this to join your VIP club. It points at your signup page and never
              changes, so a code printed today keeps working — put it on the table, the counter,
              the window, a post.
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
