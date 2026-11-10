<script lang="ts">
  import ErrorPage from '#lib/components/error-page.svelte';
</script>

<!-- The last resort, when a page's data request itself fails and nothing under
     the root layout is standing. Kit loads this file with every page, a
     guest's included, so it carries the error page and no header or footer,
     as `src/error.html` does. An unknown address is `(site)/[...path]`'s. -->
<main class="flex min-h-svh flex-col"><ErrorPage /></main>
