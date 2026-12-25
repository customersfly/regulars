<script lang="ts">
  /** A landing section's opening row: the display title left, the muted lede right. */
  let { title, lede }: { title: string; lede: string } = $props();
</script>

<div class="grid items-end gap-6 lg:grid-cols-2 lg:gap-12">
  <h2 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.88] text-balance">
    {title}
  </h2>
  <p class="max-w-[42ch] text-lg leading-relaxed text-pretty text-muted-foreground">{lede}</p>
</div>
