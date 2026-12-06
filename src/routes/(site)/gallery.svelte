<script lang="ts">
	// TEMPORARY: the design-system gallery the home page shows until the landing page lands.
	import { Tabs } from 'bits-ui';
	import { Button, type ButtonVariant } from '#lib/components/ui/button/index.js';
	import { Badge, type BadgeVariant } from '#lib/components/ui/badge/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { ErrorSummary } from '#lib/components/ui/error-summary/index.js';
	import StatTile from '#lib/components/stat-tile.svelte';
	import TabRail from '#lib/components/tab-rail.svelte';
	import Segmented from '#lib/components/segmented.svelte';
	import Wordmark from '#lib/components/wordmark.svelte';
	import Mark from '#lib/components/mark.svelte';
	import { consoleSections } from '#lib/navigation.js';
	import { formatCount } from '#lib/format.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

	let { scheme }: { scheme: 'light' | 'dark' } = $props();
	const uid = $props.id();

	const VARIANTS = [
		'cta',
		'cta-charcoal',
		'cta-inverse',
		'cta-outline',
		'default',
		'outline',
		'secondary',
		'ghost',
		'destructive',
		'link'
	] as const satisfies readonly ButtonVariant[];
	const BADGES: BadgeVariant[] = ['plain', 'ground', 'ink', 'alert', 'off', 'muted'];
	const SPARK = [3, 5, 2, 0, 6, 8, 4, 7, 9, 5, 11, 8, 12, 10];

	let range = $state<'7' | '30' | '90'>('30');
	let series = $state('signups');
	let consent = $state(true);
	let live = $state(true);
	let pending = $state(false);
</script>

<section class={[scheme, 'flex flex-col gap-10 bg-background px-6 py-10 text-foreground sm:px-10']}>
	<header class="flex flex-col gap-3">
		<p class="text-caption text-muted-foreground">{scheme === 'light' ? 'Light' : 'Dark'}</p>
		<h1 class="font-display text-5xl">The Lamp, in pieces</h1>
		<p class="max-w-prose text-lede text-pretty text-muted-foreground">
			Every customised component in its states, on the ground, a card and a charcoal block. A
			<a class="font-medium text-primary-ink underline underline-offset-4" href="#{uid}-buttons">
				link in the amber ink
			</a>.
		</p>
		<div class="flex flex-wrap items-center gap-6">
			<Wordmark />
			<Mark class="size-12" title="The regulars mark" />
			<span class="text-small">text-small</span>
			<span class="text-caption">text-caption</span>
			<span class="font-display text-6xl">1,204</span>
		</div>
	</header>

	<div id="{uid}-buttons" class="flex flex-col gap-4">
		<h2 class="font-display text-3xl">Buttons</h2>
		<div class="flex flex-wrap items-center gap-3">
			{#each VARIANTS as variant (variant)}
				<Button {variant} size={variant.startsWith('cta') ? 'cta' : 'default'}>
					{variant}
					{#if variant.startsWith('cta')}<ArrowRightIcon />{/if}
				</Button>
			{/each}
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<Button variant="cta" size="cta-sm">Small call to action</Button>
			<Button variant="cta-outline" size="cta-sm">Sign in</Button>
			<Button variant="cta-charcoal" size="cta-sm" {pending} onclick={() => (pending = !pending)}>
				{#if pending}<Spinner />{/if}
				{pending ? 'Saving the offer' : 'Press to set pending'}
			</Button>
			<Button variant="outline" disabled>Disabled</Button>
			<Button variant="ghost" size="icon" aria-label="Inbox"><InboxIcon /></Button>
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<Button variant="cta" size="guest">Show my gift</Button>
			<Button variant="guest-outline" size="guest">Call the restaurant</Button>
		</div>
	</div>

	<div class="flex flex-col gap-4 rounded-4xl bg-foreground p-8 text-background">
		<h2 class="font-display text-3xl">On a charcoal block</h2>
		<div class="flex flex-wrap items-center gap-3">
			<Button variant="cta" size="cta">Talk to us <ArrowRightIcon /></Button>
			<Button variant="cta-inverse" size="cta">cta-inverse</Button>
			<Mark mono class="size-10 text-primary" />
		</div>
	</div>

	<div class="flex flex-col gap-4 rounded-4xl bg-primary p-8 text-primary-foreground">
		<h2 class="font-display text-3xl">A filled ticket</h2>
		<div class="flex flex-wrap items-center gap-3">
			<Button variant="guest-inverse" size="guest">Order online</Button>
			<Button variant="guest-inverse-outline" size="guest">Call to order</Button>
		</div>
	</div>

	<div class="flex flex-col gap-4">
		<h2 class="font-display text-3xl">Badges</h2>
		<div class="flex flex-wrap items-center gap-2">
			{#each BADGES as variant (variant)}
				<Badge {variant}>{variant}</Badge>
			{/each}
			<Badge variant="ground" lit>Live</Badge>
			<Badge variant="ink" size="sm">Sending</Badge>
		</div>
		<Card.Root class="p-4">
			<div class="flex flex-wrap items-center gap-2">
				{#each BADGES as variant (variant)}
					<Badge {variant} size="sm">{variant} on a card</Badge>
				{/each}
				<Badge lit>On</Badge>
			</div>
		</Card.Root>
	</div>

	<div class="flex flex-col gap-4">
		<h2 class="font-display text-3xl">Results</h2>
		<div class="flex flex-wrap items-center justify-between gap-4">
			<TabRail label="Console" tabs={consoleSections('/admin/leads')} />
			<Segmented
				label="Range"
				options={[
					{ key: '7', label: '7 days' },
					{ key: '30', label: '30 days' },
					{ key: '90', label: '90 days' }
				]}
				bind:value={range}
			/>
		</div>
		<Tabs.Root bind:value={series} class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
			<Tabs.List class="contents">
				<StatTile
					label="Guests who came back"
					value={formatCount(412)}
					frame="all time"
					change="38 in the last 30 days, up 12% on the 30 before"
					lit
					tab="returns"
					spark={SPARK}
				/>
				<StatTile
					label="Signups"
					value={formatCount(1204)}
					frame="all time"
					change="108 in the last 30 days, up 54% on the 30 before"
					color="var(--chart-1)"
					tab="signups"
					spark={SPARK}
				/>
				<StatTile
					label="Offers used"
					value="37%"
					sub="Of the offers sent this month"
					color="var(--chart-2)"
					tab="used"
					meter={0.37}
				/>
				<StatTile
					label="Reviews"
					value="96"
					frame="on Google"
					color="var(--chart-3)"
					tab="reviews"
					spark={SPARK.slice(0, 10)}
					sparkForm="line"
				/>
			</Tabs.List>
		</Tabs.Root>
		<Card.Root>
			<Card.Header>
				<Card.Title>Signups this month</Card.Title>
				<Card.Description>A card title is a heading at level 2 by default.</Card.Description>
			</Card.Header>
			<Card.Content class="flex flex-col gap-4">
				<div class="flex items-end gap-6">
					{#each ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'] as color (color)}
						<span class="h-12 w-8 rounded-md" style:background-color={color}></span>
					{/each}
				</div>
				<StatTile
					label="No figure yet"
					value=""
					empty="Nothing to count yet"
					color="var(--chart-4)"
				/>
			</Card.Content>
		</Card.Root>
	</div>

	<div class="grid gap-6 lg:grid-cols-2">
		<Card.Root>
			<Card.Header>
				<Card.Title>Fields</Card.Title>
			</Card.Header>
			<Card.Content>
				<form class="flex flex-col gap-6" novalidate onsubmit={(event) => event.preventDefault()}>
					<ErrorSummary
						errors={[
							[`${uid}-name`, 'Enter the restaurant’s name'],
							[`${uid}-email`, 'Enter an email address like name@example.com']
						]}
					/>
					<Field.Group>
						<Field.Field data-invalid>
							<Field.Label for="{uid}-name">Restaurant name</Field.Label>
							<Input id="{uid}-name" aria-invalid="true" />
							<Field.Error>Enter the restaurant’s name</Field.Error>
						</Field.Field>
						<Field.Field>
							<Field.Label for="{uid}-email">Email</Field.Label>
							<Input id="{uid}-email" type="email" placeholder="name@example.com" />
							<Field.Description>Where the sign-in code goes.</Field.Description>
						</Field.Field>
						<Field.Field>
							<Field.Label for="{uid}-note">Note</Field.Label>
							<Textarea id="{uid}-note" placeholder="Anything we should know" />
						</Field.Field>
						<Field.Field>
							<Field.Label for="{uid}-mode">Redemption</Field.Label>
							<NativeSelect.Root id="{uid}-mode" size="lg" class="w-full">
								<NativeSelect.Option value="store">In store</NativeSelect.Option>
								<NativeSelect.Option value="online">Online</NativeSelect.Option>
							</NativeSelect.Root>
						</Field.Field>
						<Field.Field orientation="horizontal">
							<Checkbox id="{uid}-consent" size="lg" bind:checked={consent} />
							<Field.Label for="{uid}-consent">Text me offers</Field.Label>
						</Field.Field>
						<Field.Field orientation="horizontal">
							<Switch id="{uid}-live" size="lg" bind:checked={live} />
							<Field.Label for="{uid}-live">Campaign is on</Field.Label>
						</Field.Field>
					</Field.Group>
					<Button type="submit" variant="cta" size="cta">Save the restaurant</Button>
				</form>
			</Card.Content>
		</Card.Root>

		<div class="flex flex-col gap-6">
			<Alert.Root role="status">
				<CircleCheckIcon />
				<Alert.Title>Offer sent</Alert.Title>
				<Alert.Description>412 guests will get it in the next hour.</Alert.Description>
			</Alert.Root>
			<Alert.Root variant="destructive">
				<CircleAlertIcon />
				<Alert.Title>Sending is paused</Alert.Title>
				<Alert.Description>Turn the restaurant back on to send again.</Alert.Description>
			</Alert.Root>

			<Empty.Root class="rounded-3xl bg-card shadow-hard">
				<Empty.Header>
					<Empty.Media variant="icon"><InboxIcon /></Empty.Media>
					<Empty.Title>No failed sends</Empty.Title>
					<Empty.Description>
						Anything that fails to send waits here for you. <a href="#{uid}-buttons">Read how</a>.
					</Empty.Description>
				</Empty.Header>
			</Empty.Root>

			<div class="flex flex-wrap gap-3">
				<Dialog.Root>
					<Dialog.Trigger>
						{#snippet child({ props })}
							<Button variant="cta-outline" size="cta-sm" {...props}>Open a dialog</Button>
						{/snippet}
					</Dialog.Trigger>
					<Dialog.Content>
						<Dialog.Header>
							<Dialog.Title>Edit the offer</Dialog.Title>
							<Dialog.Description>Changes reach guests on the next send.</Dialog.Description>
						</Dialog.Header>
						<Dialog.Footer>
							<Dialog.Close>
								{#snippet child({ props })}
									<Button variant="cta-charcoal" size="cta-sm" {...props}>Save the offer</Button>
								{/snippet}
							</Dialog.Close>
						</Dialog.Footer>
					</Dialog.Content>
				</Dialog.Root>

				<AlertDialog.Root>
					<AlertDialog.Trigger>
						{#snippet child({ props })}
							<Button variant="destructive" size="cta-sm" {...props}>Retire the gift</Button>
						{/snippet}
					</AlertDialog.Trigger>
					<AlertDialog.Content size="sheet">
						<AlertDialog.Header>
							<AlertDialog.Title>Retire this gift?</AlertDialog.Title>
							<AlertDialog.Description>
								Guests who picked it keep it. Nobody new can choose it.
							</AlertDialog.Description>
						</AlertDialog.Header>
						<AlertDialog.Footer>
							<AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
							<AlertDialog.Action>Retire the gift</AlertDialog.Action>
						</AlertDialog.Footer>
					</AlertDialog.Content>
				</AlertDialog.Root>

				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button variant="outline" {...props}>A menu</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content>
						<DropdownMenu.Label>Restaurant</DropdownMenu.Label>
						<DropdownMenu.Item>Open the dashboard</DropdownMenu.Item>
						<DropdownMenu.Item>Download the QR card</DropdownMenu.Item>
						<DropdownMenu.Separator />
						<DropdownMenu.Item variant="destructive">Pause sending</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	</div>

	<div class="flex flex-col gap-4">
		<h2 class="font-display text-3xl">Table</h2>
		<Card.Root class="py-0">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Guest</Table.Head>
						<Table.Head>Joined</Table.Head>
						<Table.Head>Status</Table.Head>
						<Table.Head class="text-right">Visits</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each [['Ana Lopez', 'May 2', 'ink', 'Subscribed', 4], ['Sam Reed', 'Apr 28', 'alert', 'Opted out', 1], ['Priya Shah', 'Apr 19', 'off', 'Email only', 2]] as const as [name, joined, badge, status, visits] (name)}
						<Table.Row>
							<Table.Cell class="font-medium">{name}</Table.Cell>
							<Table.Cell>{joined}</Table.Cell>
							<Table.Cell><Badge variant={badge} size="sm">{status}</Badge></Table.Cell>
							<Table.Cell class="text-right">{visits}</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card.Root>
	</div>
</section>
