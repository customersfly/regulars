<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  // Every figure carries its source. Vendor numbers without a traceable study
  // ("62% discover on Google", "4.5★ = 28% more clicks") are deliberately absent.
  const groups = [
    {
      title: 'How they find you',
      stats: [
        // Toast, "How guests discover new restaurants", Oct 2025, n=1,466 US adults.
        { value: '30%', label: 'walk or drive past and come in' },
        { value: '38%', label: 'hear about you from a friend' }
      ]
    },
    {
      title: 'How they decide',
      stats: [
        // BrightLocal Local Consumer Review Survey 2026, n=1,002 US adults.
        { value: '68%', label: 'need 4 stars or better before they try you' },
        { value: '74%', label: 'want a review from the last three months' },
        // Luca, "Reviews, Reputation, and Revenue", HBS working paper 12-016:
        // the effect exists for independents and not for chains.
        { value: '+5–9%', label: 'revenue per extra star — independents only' }
      ]
    },
    {
      title: 'What tips it',
      stats: [
        // PYMNTS / Paytronix restaurant loyalty research.
        { value: '1 in 3', label: 'pick one restaurant over another for an offer' },
        // Bikky first-visit cohort data (Dave's Hot Chicken): ~18% of
        // first-time guests return unprompted.
        { value: '1 in 5', label: 'first-time guests ever come back on their own' }
      ]
    }
  ];
</script>

<div class="mx-auto w-full max-w-6xl px-6 py-16">
  <div class="max-w-2xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      Where new guests come from
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      They find you on the sidewalk. They decide on Google.
    </h2>
    <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
      Most of your next guests walk past or hear about you — and then check your reviews before
      they open the door. An exclusive offer on the window gets them in; a review request when
      they redeem it keeps the next one coming.
    </p>
  </div>

  <div class="mt-12 grid gap-5 lg:grid-cols-3">
    {#each groups as { title, stats }, g (title)}
      <div use:reveal={240 + g * 100} class="flex flex-col rounded-3xl border bg-card p-6">
        <p class="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          {title}
        </p>
        <dl class="mt-5 flex flex-col gap-5">
          {#each stats as { value, label } (label)}
            <div>
              <dt class="font-display text-4xl font-semibold tracking-tight text-primary-ink">
                {value}
              </dt>
              <dd class="mt-1 text-sm leading-snug text-muted-foreground">{label}</dd>
            </div>
          {/each}
        </dl>
      </div>
    {/each}
  </div>

  <p use:reveal={560} class="mt-6 text-xs text-muted-foreground">
    Sources: Toast, how guests discover new restaurants (2025) · BrightLocal Local Consumer Review
    Survey (2026) · Harvard Business School, Luca · PYMNTS / Paytronix · Bikky.
  </p>
</div>
