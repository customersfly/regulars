<script lang="ts">
	import { brand } from '#lib/brand.js';

	const COMMANDS = ['npm install', 'npm run dev'];
</script>

<!-- A quiet tile between the sheet and the close: the two commands and what they need. -->
<section class="px-4 pb-16 sm:px-6 sm:pb-20 lg:px-10" aria-labelledby="run-your-own">
	<div
		class="mx-auto grid w-full max-w-7xl gap-6 rounded-3xl bg-card p-6 text-card-foreground shadow-hard sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:px-10"
	>
		<div class="flex flex-col gap-3">
			<h2 id="run-your-own" class="font-display text-4xl leading-[0.95] text-balance">
				Run your own.
			</h2>
			<p class="max-w-[48ch] leading-relaxed text-pretty text-muted-foreground">
				<a class="font-medium text-primary-ink underline underline-offset-4" href={brand.repoUrl}>
					Clone the repository
				</a>, then two commands. It runs on your laptop with no accounts: a local database, two
				sample restaurants to sign in to, and every email and text printed in the terminal.
			</p>
		</div>

		<ol class="flex flex-col gap-1 rounded-xl bg-muted px-5 py-4 font-mono text-small">
			{#each COMMANDS as command (command)}
				<li class="flex gap-3 leading-loose">
					<span class="text-muted-foreground select-none" aria-hidden="true">$</span>
					<code>{command}</code>
				</li>
			{/each}
		</ol>
	</div>
</section>
