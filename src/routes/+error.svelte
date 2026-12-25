<script lang="ts">
  import ErrorPage from '#lib/components/error-page.svelte';
</script>

<!-- The last resort, when nothing under the root layout is standing. Kit loads this with
     every page, a guest's included, so it carries no header or footer. An unknown address
     is `(site)/[...path]`'s. -->
<main class="flex min-h-svh flex-col"><ErrorPage /></main>
