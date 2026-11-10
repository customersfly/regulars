<script lang="ts">
  import ErrorPage from '#lib/components/error-page.svelte';
</script>

<!-- For an address no route answers, and the last resort when a page's data
     request itself fails. It renders in the root layout alone, and Kit loads
     this file with every page, a guest's included, so it carries the error
     page and no header or footer, as `src/error.html` does. -->
<main class="flex min-h-svh flex-col"><ErrorPage /></main>
