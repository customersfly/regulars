<script lang="ts">
	import { page } from '$app/state';
	import { formatCount, formatPhone } from '#lib/format.js';
	import { zonedDateFormat } from '#lib/wall-clock.js';
	import ListToolbar from '#lib/components/admin/list-toolbar.svelte';
	import Pager from '#lib/components/admin/pager.svelte';
	import SectionHeading from '#lib/components/admin/section-heading.svelte';
	import Seo from '#lib/components/seo.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import BanIcon from '@lucide/svelte/icons/ban';
	import CakeIcon from '@lucide/svelte/icons/cake';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { getCustomers } from './customers.remote';

	// One restaurant's guests with each channel's consent: an opted-out guest explains a quiet send.
	let id = $derived(page.params.id!);
	let query = $derived(page.url.searchParams.get('q')?.trim() ?? '');
	let pageNumber = $derived(
		Math.max(1, Math.trunc(Number(page.url.searchParams.get('page'))) || 1)
	);
	const data = $derived(await getCustomers({ id, q: query, page: pageNumber }));
	let list = $derived(data.customers);

	let base = $derived(`/admin/restaurants/${id}/customers`);
	// The restaurant's zone, so SSR and the browser agree on which day a guest joined.
	let date = $derived(
		zonedDateFormat(data.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
	);

	const BIRTHDAY = zonedDateFormat('UTC', { month: 'short', day: 'numeric' });
	function birthday(guest: { birthdayMonth: number | null; birthdayDay: number | null }) {
		if (guest.birthdayMonth === null || guest.birthdayDay === null) return null;
		// A leap year, or 29 February would roll over; the label never shows the year.
		return BIRTHDAY.format(Date.UTC(2000, guest.birthdayMonth - 1, guest.birthdayDay));
	}
</script>

<Seo title="Customers" description="Guests who joined this restaurant’s VIP list." noindex />

<SectionHeading title="Customers">
	{#snippet description()}
		{#if query}
			{formatCount(list.total)} {list.total === 1 ? 'guest matches' : 'guests match'} “{query}”.
		{:else}
			{formatCount(list.total)}
			{list.total === 1 ? 'guest has' : 'guests have'} joined the VIP list, newest first.
		{/if}
	{/snippet}
</SectionHeading>

<ListToolbar
	search={{ query, clearHref: base }}
	exportHref={list.total && !data.isDemo ? `${base}/export` : null}
/>

{#if list.rows.length}
	<Card.Root class="py-0">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Guest</Table.Head>
					<Table.Head>Email</Table.Head>
					<Table.Head>Phone</Table.Head>
					<Table.Head>Joined</Table.Head>
					<Table.Head>Partner</Table.Head>
					<Table.Head class="text-right">Gifts used</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each list.rows as guest (guest.id)}
					{@const born = birthday(guest)}
					{@const used = [
						guest.clicked ? `${guest.clicked} clicked` : '',
						guest.redeemed ? `${guest.redeemed} in store` : ''
					].filter(Boolean)}
					<Table.Row>
						<!-- The birthday rides on the name: most guests have none, so it earns no column. -->
						<Table.Cell>
							<span class="flex items-center gap-2">
								<span class="font-semibold">{guest.name}</span>
								{#if born}
									<span class="flex items-center gap-1 text-caption text-muted-foreground">
										<CakeIcon class="size-3.5" aria-hidden="true" />
										<span class="sr-only">Birthday</span>
										{born}
									</span>
								{/if}
							</span>
						</Table.Cell>
						<!-- Each channel says its own state, because guests opt out of them apart. -->
						<Table.Cell>
							<span class="flex items-center gap-2">
								<a href="mailto:{guest.email}" class="underline-offset-2 hover:underline">
									{guest.email}
								</a>
								{#if guest.emailOptedOutAt}
									<Badge size="sm" variant="off"><BanIcon />Opted out</Badge>
								{/if}
							</span>
						</Table.Cell>
						<Table.Cell>
							<span class="flex items-center gap-2 tabular-nums">
								{formatPhone(guest.phone)}
								{#if guest.smsOptedOutAt}
									<Badge size="sm" variant="off"><BanIcon />Stopped</Badge>
								{:else if !guest.smsConsentAt}
									<Badge size="sm" variant="off">No text consent</Badge>
								{/if}
							</span>
						</Table.Cell>
						<Table.Cell class="text-muted-foreground tabular-nums">
							{date.format(guest.createdAt)}
						</Table.Cell>
						<!-- The partner code they scanned; blank for the restaurant's own tables. -->
						<Table.Cell>
							{#if guest.partnerName}{guest.partnerName}{:else}<span class="sr-only">
									Direct
								</span>{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if used.length}{used.join(' · ')}{:else}<span class="sr-only">None used</span>{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Card.Root>

	<div class="mt-6">
		<Pager total={list.total} page={list.page} perPage={list.perPage} />
	</div>
{:else}
	<!-- A page past the end is an empty page, not an empty restaurant. -->
	<Card.Root>
		<Empty.Root>
			<Empty.Header>
				<Empty.Media variant="icon"><UsersIcon aria-hidden="true" /></Empty.Media>
				<Empty.Title>
					{list.total
						? 'No guests on this page'
						: query
							? 'No guest matches that'
							: 'No guests yet'}
				</Empty.Title>
				<Empty.Description>
					{#if list.total}
						That page number is past the end of the list.
					{:else if query}
						Nobody’s name, email or phone contains “{query}”.
					{:else}
						Guests appear here as they scan the table card and sign up.
					{/if}
				</Empty.Description>
			</Empty.Header>
			{#if list.total || query}
				<Empty.Content>
					<Button href={base} variant="cta-outline" size="cta-sm">
						{query ? 'Clear the search' : 'Back to the first page'}
					</Button>
				</Empty.Content>
			{/if}
		</Empty.Root>
	</Card.Root>
{/if}
