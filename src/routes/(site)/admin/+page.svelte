<script lang="ts">
	import { countOf } from '#lib/format.js';
	import { zonedDateFormat } from '#lib/wall-clock.js';
	import RestaurantCard from '#lib/components/restaurant-card.svelte';
	import SectionHeading from '#lib/components/admin/section-heading.svelte';
	import Seo from '#lib/components/seo.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import { getConsole } from './admin.remote';

	const { restaurants, jobs } = $derived(await getConsole());

	let needAttention = $derived(
		restaurants.filter((r) => r.setup?.some((check) => check.missing)).length
	);

	// UTC, so the server and the browser print the same line.
	const stamp = zonedDateFormat('UTC', {
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	const when = (date: Date | null) => (date ? `${stamp.format(date)} UTC` : 'Never');
</script>

<Seo title="Restaurants" description="Restaurant administration." noindex />

<SectionHeading title="Restaurants" level={1}>
	{#snippet description()}
		{#if needAttention > 0}
			{countOf(needAttention, 'restaurant')} still {needAttention === 1 ? 'needs' : 'need'} something
			before {needAttention === 1 ? 'it is' : 'they’re'} fully set up.
		{:else if restaurants.length}
			Every restaurant is fully set up.
		{/if}
	{/snippet}
	{#snippet actions()}
		<Button href="/admin/restaurants/new" variant="cta" size="cta">
			New restaurant
			<ArrowRightIcon data-icon="inline-end" />
		</Button>
	{/snippet}
</SectionHeading>

{#if restaurants.length}
	<div class="grid gap-4 lg:grid-cols-2">
		{#each restaurants as restaurant (restaurant.id)}
			<RestaurantCard {restaurant} />
		{/each}
	</div>
{:else}
	<Card.Root>
		<Empty.Root>
			<Empty.Header>
				<Empty.Title>No restaurants yet</Empty.Title>
				<Empty.Description>
					The first one you create gets a signup page, a QR code and a welcome offer.
				</Empty.Description>
			</Empty.Header>
			<!-- Charcoal, not the lamp: the heading already carries the lit "New restaurant". -->
			<Empty.Content>
				<Button href="/admin/restaurants/new" variant="cta-charcoal" size="cta-sm">
					New restaurant
					<ArrowRightIcon data-icon="inline-end" />
				</Button>
			</Empty.Content>
		</Empty.Root>
	</Card.Root>
{/if}

<section aria-labelledby="jobs-heading" class="mt-10">
	<Card.Root class="gap-4 p-6">
		<Card.Title id="jobs-heading">Scheduled jobs</Card.Title>
		<p class="text-small text-pretty text-muted-foreground">
			Schedules are off until they are turned on in <code class="font-mono">
				workers/jobs/wrangler.jsonc
			</code>. Each job writes a line here when it runs.
		</p>
		{#if jobs.length}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Job</Table.Head>
						<Table.Head>Last started</Table.Head>
						<Table.Head>Last succeeded</Table.Head>
						<Table.Head>Last error</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each jobs as job (job.job)}
						<Table.Row>
							<Table.Cell class="font-medium">{job.job}</Table.Cell>
							<Table.Cell class="tabular-nums">{when(job.lastStartedAt)}</Table.Cell>
							<Table.Cell class="tabular-nums">{when(job.lastSucceededAt)}</Table.Cell>
							<Table.Cell class="whitespace-normal">{job.lastError ?? 'None'}</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{:else}
			<p class="text-small font-medium">Never ran: no job has written a line yet.</p>
		{/if}
	</Card.Root>
</section>
