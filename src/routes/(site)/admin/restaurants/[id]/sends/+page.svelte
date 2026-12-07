<script lang="ts">
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { formatCount, formatPhone } from '#lib/format.js';
	import { zonedDateFormat } from '#lib/wall-clock.js';
	import { formIssue } from '#lib/components/admin/issues.js';
	import ListToolbar from '#lib/components/admin/list-toolbar.svelte';
	import Pager from '#lib/components/admin/pager.svelte';
	import SectionHeading from '#lib/components/admin/section-heading.svelte';
	import Seo from '#lib/components/seo.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import MailCheckIcon from '@lucide/svelte/icons/mail-check';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MessageSquareIcon from '@lucide/svelte/icons/message-square';
	import type { MessageKind } from '#lib/server/db/schema.js';
	import { getSends, sendAgain } from './sends.remote';

	// The messages that never reached their guest. "Send again" goes through the normal claim
	// path; whatever happens, the toast says it and the list redraws.
	let id = $derived(page.params.id!);
	let query = $derived(page.url.searchParams.get('q')?.trim() ?? '');
	let pageNumber = $derived(
		Math.max(1, Math.trunc(Number(page.url.searchParams.get('page'))) || 1)
	);
	const data = $derived(await getSends({ id, q: query, page: pageNumber }));
	let list = $derived(data.sends);

	let base = $derived(`/admin/restaurants/${id}/sends`);
	let date = $derived(
		zonedDateFormat(data.timezone, {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		})
	);

	const KINDS: Record<MessageKind, string> = {
		welcome: 'Welcome',
		reminder: 'Reminder',
		'review-request': 'Review request',
		'referral-invite': 'Referral invite',
		'referral-reward': 'Referral reward',
		birthday: 'Birthday',
		broadcast: 'Campaign'
	};
</script>

<Seo title="Failed sends" description="Messages this restaurant could not deliver." noindex />

<SectionHeading title="Failed sends">
	{#snippet description()}
		{#if query}
			{formatCount(list.total)} failed {list.total === 1 ? 'send matches' : 'sends match'} “{query}”.
		{:else if list.total}
			{formatCount(list.total)}
			{list.total === 1 ? 'message' : 'messages'} did not reach their guest, newest first. Sending again
			reuses the same record, so nobody gets it twice.
		{/if}
	{/snippet}
</SectionHeading>

{#if list.total || query}
	<ListToolbar search={{ query, clearHref: base }} />
{/if}

{#if list.rows.length}
	<Card.Root class="py-0">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Guest</Table.Head>
					<Table.Head>Why it failed</Table.Head>
					<Table.Head>Message</Table.Head>
					<Table.Head class="text-right"><span class="sr-only">Send again</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each list.rows as row (row.id)}
					{@const again = sendAgain.for(row.id)}
					<Table.Row>
						<Table.Cell>
							<div class="flex flex-col">
								<span class="font-semibold">{row.name}</span>
								<span class="text-caption text-muted-foreground tabular-nums">
									{row.channel === 'sms' ? formatPhone(row.recipient) : row.recipient}
								</span>
							</div>
						</Table.Cell>
						<!-- The reason leads: it decides whether sending again can help. The table
						     primitive sets nowrap, and a reason is prose. -->
						<Table.Cell class="max-w-sm whitespace-normal">
							<p class="text-sm">{row.reason}</p>
							<p class="mt-1 text-caption text-muted-foreground tabular-nums">
								{date.format(row.createdAt)}
								{#if row.sentAt}· accepted, then returned{/if}
							</p>
						</Table.Cell>
						<Table.Cell>
							<div class="flex flex-col gap-1">
								<span class="flex items-center gap-1.5">
									{#if row.channel === 'sms'}
										<MessageSquareIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
									{:else}
										<MailIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
									{/if}
									<span class="sr-only">{row.channel === 'sms' ? 'Text' : 'Email'}:</span>
									{KINDS[row.kind]}
								</span>
								<span class="text-caption text-muted-foreground">{row.campaignName}</span>
							</div>
						</Table.Cell>
						<Table.Cell class="text-right">
							<form
								{...again.enhance(async ({ submit }) => {
									if (!(await submit()) || !again.result) {
										toast.error(formIssue(again) ?? 'That did not go through. Try again.');
										return;
									}
									const { result, message } = again.result;
									if (result === 'sent') toast.success(message);
									else if (result === 'failed') toast.error(message);
									else toast(message);
								})}
							>
								<input {...again.fields.restaurantId.as('hidden', id)} />
								<Button
									type="submit"
									variant="cta-outline"
									size="cta-sm"
									pending={again.pending > 0}
								>
									{#if again.pending > 0}<Spinner data-icon="inline-start" />{/if}
									Send again<span class="sr-only">: {row.name}</span>
								</Button>
							</form>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Card.Root>

	<div class="mt-6">
		<Pager total={list.total} page={list.page} perPage={list.perPage} />
	</div>
{:else if list.total || query}
	<Card.Root>
		<Empty.Root>
			<Empty.Header>
				<Empty.Title>
					{list.total ? 'Nothing on this page' : 'No failed send matches that'}
				</Empty.Title>
				<Empty.Description>
					{list.total
						? 'That page number is past the end of the list.'
						: `No guest with a failed send has “${query}” in their name, email or phone.`}
				</Empty.Description>
			</Empty.Header>
			<Empty.Content>
				<Button href={base} variant="cta-outline" size="cta-sm">
					{query ? 'Clear the search' : 'Back to the first page'}
				</Button>
			</Empty.Content>
		</Empty.Root>
	</Card.Root>
{:else}
	<!-- The healthy state is empty, and healthy should read as quiet. -->
	<Card.Root>
		<Empty.Root>
			<Empty.Header>
				<Empty.Media variant="icon"><MailCheckIcon aria-hidden="true" /></Empty.Media>
				<Empty.Title>Nothing has failed</Empty.Title>
				<Empty.Description>
					A message that cannot reach its guest waits here for someone to send it again.
				</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	</Card.Root>
{/if}
