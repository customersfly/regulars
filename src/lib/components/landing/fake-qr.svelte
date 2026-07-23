<script lang="ts">
  interface Props {
    class?: string;
  }

  let { class: className }: Props = $props();

  // Deterministic pseudo-random fill so the QR looks real but renders identically on server and client.
  const SIZE = 13;
  const cells: boolean[] = [];
  let seed = 42;
  for (let i = 0; i < SIZE * SIZE; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    cells.push(seed % 100 < 46);
  }

  const inFinder = (x: number, y: number) =>
    (x < 4 && y < 4) || (x >= SIZE - 4 && y < 4) || (x < 4 && y >= SIZE - 4);
</script>

<svg viewBox="0 0 {SIZE} {SIZE}" class={className} role="img" aria-label="Offer QR code">
  {#each cells as filled, i (i)}
    {@const x = i % SIZE}
    {@const y = Math.floor(i / SIZE)}
    {#if filled && !inFinder(x, y)}
      <rect {x} {y} width="1.05" height="1.05" fill="currentColor" />
    {/if}
  {/each}
  <!-- finder squares -->
  {#each [[0, 0], [SIZE - 3.5, 0], [0, SIZE - 3.5]] as [fx, fy] (`${fx}-${fy}`)}
    <rect
      x={fx}
      y={fy}
      width="3.5"
      height="3.5"
      fill="none"
      stroke="currentColor"
      stroke-width="0.9"
    />
    <rect x={fx + 1.15} y={fy + 1.15} width="1.2" height="1.2" fill="currentColor" />
  {/each}
</svg>
