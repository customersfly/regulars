<script lang="ts">
	import { brand } from '#lib/brand.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
</script>

<!--
  The last door out of the page, and the second charcoal block. One flat amber disc, bottom
  right, in the one corner no line of text reaches: the copy stops at the left column and the
  buttons sit at the top of the right one.
-->
<section class="px-4 pb-10 sm:px-6 lg:px-10">
	<div
		class="relative mx-auto grid w-full max-w-7xl gap-10 overflow-hidden rounded-4xl bg-foreground px-6 py-12 text-background sm:px-10 sm:py-16 lg:min-h-[26rem] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-14 lg:px-16"
	>
		<div
			class="pointer-events-none absolute -right-24 -bottom-28 size-56 rounded-full bg-primary lg:-right-20 lg:-bottom-24 lg:size-80"
			aria-hidden="true"
		></div>

		<div class="relative flex flex-col gap-4">
			<h2 class="font-display text-[clamp(2.5rem,7vw,5.5rem)] leading-[0.85] text-balance">
				Want this on your tables?
			</h2>
			<p class="max-w-[40ch] text-lg leading-relaxed text-pretty opacity-85">
				Join the demo restaurant as a guest, then see it from the owner’s side. It takes about three
				minutes and needs no account.
			</p>
		</div>

		<div class="relative flex flex-wrap items-center gap-4 lg:justify-end lg:pt-3">
			<Button href="/demo" variant="cta" size="cta">
				Try the demo
				<ArrowRightIcon />
			</Button>
			<a
				class="px-2 font-display text-lede underline decoration-2 underline-offset-[5px] hover:decoration-primary"
				href={brand.repoUrl}
			>
				Or get the code
			</a>
		</div>
	</div>
</section>
