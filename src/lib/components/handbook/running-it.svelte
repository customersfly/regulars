<script lang="ts">
	import Callout from './callout.svelte';
	import Topic from './topic.svelte';
</script>

<div class="flex flex-col gap-8">
	<Topic id="daily-check" title="Daily check">
		<p>
			Open <a href="/admin">/admin</a>. It says when the jobs last ran and puts restaurants with
			failed sends first; <a href="/admin/jobs">Jobs</a> has each job’s last run. Then look at recent
			signups. A drop in signups is a reason to check that the printed cards are still visible and scannable.
		</p>
		<p>
			Each job records when it last started and last succeeded, what it did, and the error of a run
			that failed. Nothing emails you when a job stops or falls behind: a last success more than an
			hour or two old is the only sign. Welcome messages send during signup and do not depend on the
			jobs. A database outage takes this page down with the rest, so check your hosting consoles
			too.
		</p>
	</Topic>

	<Topic id="the-schedule-switch" title="Turning the schedule on">
		<p>
			The follow-ups, birthdays, scheduled campaigns and the review-count refresh all hang off one
			hourly cron trigger in <code>workers/jobs/wrangler.jsonc</code>, which ships empty. Add the
			hourly trigger there and deploy the jobs Worker; it calls this app’s
			<code>/api/jobs/*</code> endpoints with the <code>JOBS_SECRET</code> both share. Turning it on
			can reach guests already inside a follow-up window on its first run. Until then,
			<strong>Run the hourly job now</strong>
			on <a href="/admin/jobs">Jobs</a> runs the same work by hand.
		</p>
	</Topic>

	<Topic id="failed-sends" title="Failed sends">
		<p>
			Each restaurant’s <strong>Failed sends</strong> page lists what did not go out, newest first and
			searchable by guest, and its tab carries the count. Nothing is retried automatically. Read the error
			before sending again: a send that timed out is recorded as failed though the message may well have
			arrived.
		</p>
		<p>
			<strong>Send again</strong> puts the failed send back through the normal sending path, which checks
			consent, the pause and whether the message is still due before anything goes out. A used offer gets
			no reminder, however it failed. A send that can no longer go out (the guest opted out, the campaign
			stopped, the gift was used) is settled as skipped and leaves the list; one held by a pause or a
			missing review link stays until that is fixed.
		</p>
	</Topic>

	<Topic id="sms-delivery" title="Text delivery and caps">
		<Callout title="Check Twilio for delivery failures">
			A sent text means Twilio accepted it. A carrier’s later failure never reaches this app, since
			there is no delivery callback. Use Twilio’s message logs and spend alerts.
		</Callout>
		<p>
			When Twilio reports that the number has opted out, the guest is marked opted out from texts
			and the send is recorded as skipped. It does not need sending again.
		</p>
		<p>
			Two daily caps hold text spend: 500 a day per restaurant (100 for the demo) and 1,500 across
			the deployment. Follow-ups wait only within their sending windows, a referral reward for up to
			30 days and a birthday until local midnight; a message that ages out of its window gets no
			later catch-up.
		</p>
	</Topic>

	<Topic id="opt-outs" title="Opt-outs">
		<ul>
			<li>
				<strong>Email:</strong> the unsubscribe link in a message removes that restaurant’s email consent.
				Signing up again sends a confirmation link instead of the welcome; the guest has to follow it
				to rejoin.
			</li>
			<li>
				<strong>Text:</strong> Twilio handles STOP across the shared sender. Signing up again with fresh
				consent clears our own record of the opt-out, but not Twilio’s block.
			</li>
		</ul>
		<p>
			Admins and owners cannot undo a guest’s STOP: the guest has to text START to the sender. Email
			and text choices stay independent. A paused restaurant sends no rejoin confirmation either.
		</p>
	</Topic>

	<Topic id="pausing" title="Pausing a restaurant">
		<p>
			Pausing stops welcome, follow-up, birthday and campaign sends. Signup still records guests,
			their consent and their offers, but guests see no offer link on screen. Links already issued
			keep working. Resuming does not send the welcomes that were missed; scheduled work keeps to
			its usual windows.
		</p>
	</Topic>

	<Topic id="broadcasts" title="One-time campaigns">
		<p>
			Use Campaigns to compose an offer drop (one tracked gift per guest) or an announcement, then
			send it now or schedule it in the restaurant’s timezone. A scheduled campaign starts on the
			hourly job, so it needs the schedule on.
		</p>
		<ul>
			<li>The audience is fixed when sending starts, including guests who already hold offers.</li>
			<li>Each guest is reached only on the channels they agreed to.</li>
			<li>
				Sending goes in batches of 20, through a queue when one is bound; each batch queues the next
				until nobody is owed, so an interrupted run picks up where it stopped. Without a queue, the
				hourly job restarts a run that has gone quiet.
			</li>
			<li>
				Stopping takes effect at the next batch. It cannot recall messages already sent or switch
				off delivered links.
			</li>
			<li>A finished campaign needs a new campaign to send again.</li>
		</ul>
		<p>A restaurant can start ten campaigns a day, each to at most 20,000 guests.</p>
	</Topic>

	<Topic id="records" title="Records">
		<p>
			Each restaurant’s <strong>Customers</strong> page shows guest history, consent and where they
			signed up. <strong>Offers</strong> shows chosen gifts, clicks, redemptions and unused offers. Both
			download as CSV, except for the demo restaurant.
		</p>
	</Topic>

	<Topic id="leads" title="Demo leads and contact messages">
		<p>
			<a href="/admin/leads">Demo leads</a> lists visitors to the demo who asked to be contacted. An
			alert goes to the addresses in <code>LEAD_NOTIFY_EMAIL</code>, once per address; the list
			shows whether it was sent. Nothing is sent to the lead.
		</p>
		<p>
			Messages from the contact form go only to the notification inbox. They are not stored and get
			no automatic reply. Reply to the email to answer the sender.
		</p>
	</Topic>

	<Topic id="developer-references" title="Developer references">
		<p>
			In the repository, <code>README.md</code> covers setup, commands and deployment;
			<code>docs/architecture.md</code> maps the modules and the rules that hold them together;
			<code>.env.example</code> explains every setting; and <code>src/lib/brand.ts</code> holds this deployment’s
			name, contact email and postal address.
		</p>
	</Topic>
</div>
