<script lang="ts">
  import { Badge } from '$lib/components/ui/badge';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();
</script>

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div class="mb-8 flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="font-display text-3xl font-semibold">CustomersFly admin</h1>
      <p class="text-sm text-muted-foreground">Signed in as {data.admin.email}</p>
    </div>
    <Badge variant="secondary" class="rounded-full">Administrator</Badge>
  </div>

  {@render children()}
</div>
